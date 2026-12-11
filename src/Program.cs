using System.Diagnostics;
using System.Drawing;
using System.Reflection;
using System.Text;
using System.Security.Cryptography;
using System.Text.Json;
using Photino.NET;

public record Prefs(string? Theme, string? Lang, int Indent);
record UpdateChoice(bool On);
record Download(string Name, string Text, bool Crlf, bool Bom);

public static class Program
{
    const string Site = "https://badnite.tech";

    static bool headless; // tests must not launch other programs
    static bool unsaved; // the page has changes that are not on disk
    static int requests; // lets browser mode notice that its tab is gone

    // The Windows web view needs a single-threaded apartment, hence no top-level statements.
    [STAThread]
    public static int Main(string[] args)
    {
        if (args.Contains("--self-test")) return SelfTest.Run();
        headless = args.Contains("--headless");

        // Settings must never come from whatever folder the app was started in.
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { ContentRootPath = AppContext.BaseDirectory });
        builder.WebHost.UseUrls("http://127.0.0.1:0"); // local only, free port
        var app = builder.Build();
        var data = DataFolder();
        var files = new Files(data);
        // "Open with" and the command line: files and folders given as arguments
        var opened = args.Where(a => !a.StartsWith("--")).SelectMany(a => Open(files, a)).ToArray();
        // Only our own window learns the token: a URL fragment is never sent to the server.
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
        var updater = new Updater("Confcrow", "Badnite-Tech-Games/confcrow", typeof(Program).Assembly.GetName().Version!, data);
        if (!headless) _ = Task.Run(updater.Check);
        Map(app, files, data, opened, token);
        // settings live here: the page's own storage is lost because the port changes every start
        var prefs = Path.Combine(data, "prefs.json");
        app.MapGet("/api/prefs", () => Results.Content(File.Exists(prefs) ? File.ReadAllText(prefs) : "{}", "application/json"));
        app.MapPost("/api/prefs", (Prefs p) => { lock (token) { Directory.CreateDirectory(data); File.WriteAllText(prefs, JsonSerializer.Serialize(p with { Indent = Math.Clamp(p.Indent, 2, 8) }, JsonSerializerOptions.Web)); } }); // two quick clicks must not collide
        app.MapGet("/api/update", () => new { possible = Updater.Possible, on = updater.On, ready = updater.Ready });
        app.MapPost("/api/update", (UpdateChoice c) => { updater.On = c.On; if (c.On) _ = Task.Run(updater.Check); });
        // The browser fallback puts its address on a command line other users can read, so that one works only once.
        string? once = null;
        var onceGate = new Lock();
        app.MapPost("/session", (HttpContext context) =>
        {
            lock (onceGate)
            {
                if (once is null || context.Request.Headers["X-Once"] != once || !Peer.IsOurUser(context.Connection.RemoteIpAddress, context.Connection.RemotePort, context.Connection.LocalPort)) return Results.StatusCode(403);
                once = null;
                return Results.Ok(new { token });
            }
        });
        app.StartAsync().GetAwaiter().GetResult();
        var url = app.Urls.First() + "/#" + token;

        // --headless: server only (tests). --browser: no native window.
        if (headless) { Console.WriteLine(url); app.WaitForShutdown(); }
        else if (args.Contains("--browser") || !TryShowWindow(url, files, data))
        {
            once = Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
            Launch(app.Urls.First() + "/#once-" + once);
            _ = QuitWhenPageGone(app);
            app.WaitForShutdown();
        }

        app.StopAsync().GetAwaiter().GetResult();
        updater.Apply();
        return 0;
    }

    static OpenedFile[] Open(Files files, string path) =>
        Directory.Exists(path) ? files.AddFolder(path) : File.Exists(path) ? [files.Add(path)] : [];

    /// Next to the program when a file named "portable" is there, otherwise in the user's profile.
    public static string DataFolder() => File.Exists(Path.Combine(AppContext.BaseDirectory, "portable"))
        ? Path.Combine(AppContext.BaseDirectory, "data")
        : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData, Environment.SpecialFolderOption.Create), "Confcrow");

    /// A closed tab cannot say goodbye. A hidden one may only poll once a minute, so wait three.
    static async Task QuitWhenPageGone(WebApplication app)
    {
        var seen = 0;
        for (var quiet = 0; quiet < 12; quiet = requests == seen ? quiet + 1 : 0)
        {
            seen = requests;
            await Task.Delay(TimeSpan.FromSeconds(15));
        }
        app.Lifetime.StopApplication();
    }

    static bool TryShowWindow(string url, Files files, string data)
    {
        try
        {
            var window = new PhotinoWindow()
                .SetTitle("Confcrow")
                // our own web view folder: a shared one fails while another app uses it with other settings
                .SetTemporaryFilesPath(Path.Combine(data, "webview"))
                .SetUseOsDefaultSize(false)
                .SetSize(new Size(1280, 840))
                .SetMinSize(880, 600)
                .Center()
                .SetContextMenuEnabled(true) // copy and paste in the editor
                .SetDevToolsEnabled(false)
                .SetLogVerbosity(0);
            window.RegisterWebMessageReceivedHandler((_, message) => Dialog(window, files, message));
            // true keeps the window open
            window.RegisterWindowClosingHandler((_, _) => unsaved && window.ShowMessage("Confcrow",
                System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "tr" ? "Kaydedilmemiş değişiklikler var. Yine de kapatılsın mı?" : "There are unsaved changes. Close anyway?",
                PhotinoDialogButtons.YesNo, PhotinoDialogIcon.Warning) != PhotinoDialogResult.Yes);
            var icon = Path.Combine(AppContext.BaseDirectory, OperatingSystem.IsWindows() ? "confcrow.ico" : "confcrow.png");
            if (File.Exists(icon)) window.SetIconFile(icon);
            window.Load(new Uri(url));
            window.WaitForClose();
            return true;
        }
        catch (Exception e) // e.g. Linux without WebKitGTK: use the browser instead
        {
            Console.Error.WriteLine("No native window, opening the browser: " + e.Message);
            return false;
        }
    }

    /// The page asks for a system dialog; these run on the window's own thread.
    static void Dialog(PhotinoWindow window, Files files, string message)
    {
        var request = JsonSerializer.Deserialize<JsonElement>(message);
        var kind = request.GetProperty("type").GetString();
        object? reply = null;
        try
        {
            if (kind == "dirty") unsaved = request.GetProperty("value").GetBoolean();
            else if (kind == "open") reply = new { type = "opened", files = (window.ShowOpenFile(multiSelect: true) ?? []).Where(File.Exists).Select(files.Add).ToArray() };
            else if (kind == "folder")
            {
                var folder = (window.ShowOpenFolder() ?? []).FirstOrDefault(Directory.Exists);
                reply = new { type = "opened", files = folder is null ? [] : files.AddFolder(folder) };
            }
            else if (kind == "saveAs")
            {
                var path = window.ShowSaveFile(defaultPath: request.GetProperty("name").GetString());
                if (string.IsNullOrEmpty(path)) reply = new { type = "saved" };
                else
                {
                    var file = files.Add(path);
                    var (backup, stamp, problem) = files.Save(file.Id, new SaveRequest(request.GetProperty("text").GetString()!,
                        request.GetProperty("crlf").GetBoolean(), request.GetProperty("bom").GetBoolean(), null));
                    reply = new { type = "saved", file, backup, stamp, problem };
                }
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { reply = new { type = "failed", problem = "denied" }; }
        if (reply is not null) window.SendWebMessage(JsonSerializer.Serialize(reply, JsonSerializerOptions.Web));
    }

    static void Launch(string target)
    {
        if (headless) return;
        // On Linux shell execute would run a file that happens to be marked executable.
        var start = OperatingSystem.IsWindows() ? new ProcessStartInfo(target) { UseShellExecute = true } : new ProcessStartInfo("xdg-open") { ArgumentList = { target } };
        try { Process.Start(start); }
        catch (System.ComponentModel.Win32Exception e) { Console.Error.WriteLine($"Open this yourself: {target} ({e.Message})"); }
    }

    static string Asset(string name)
    {
        using var reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("ui." + name)!);
        return reader.ReadToEnd();
    }

    static void Map(WebApplication app, Files files, string data, OpenedFile[] opened, string token)
    {
        // This API reads and writes files, so only our own page may call it.
        app.Use(async (context, next) =>
        {
            // The Host check blocks DNS rebinding.
            var local = context.Request.Host.Host == "127.0.0.1" && System.Net.IPAddress.IsLoopback(context.Connection.RemoteIpAddress!);
            var api = context.Request.Path.StartsWithSegments("/api");
            if (!local || (api && !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(context.Request.Headers["X-Token"].ToString()), Encoding.UTF8.GetBytes(token))))
            {
                context.Response.StatusCode = 403;
                return;
            }
            context.Response.Headers.XContentTypeOptions = "nosniff";
            // the editor adds its own style sheets; scripts only ever come from us
            context.Response.Headers.ContentSecurityPolicy = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'";
            context.Response.Headers.CacheControl = "no-store";
            if (api) Interlocked.Increment(ref requests); // only our own page keeps the browser mode alive
            await next();
        });

        app.MapGet("/", () => Results.Content(Asset("index.html"), "text/html; charset=utf-8"));
        foreach (var (file, type) in new[] { ("app.js", "text/javascript"), ("style.css", "text/css"), ("logo.svg", "image/svg+xml"), ("badnite.svg", "image/svg+xml") })
            app.MapGet("/" + file, () => Results.Content(Asset(file), type + "; charset=utf-8"));

        app.MapGet("/api/info", () => new { app = typeof(Program).Assembly.GetName().Version!.ToString(3), backups = files.Backups, opened });
        app.MapGet("/api/files/{id}", (string id) =>
        {
            var (content, problem) = files.Read(id);
            return content is not null ? Results.Ok(content) : Results.BadRequest(new { error = problem });
        });
        app.MapPost("/api/files/{id}", (string id, SaveRequest r) =>
        {
            if (r.Text is null || r.Text.Length > Files.Limit) return Results.BadRequest(new { error = "large" });
            var (backup, stamp, problem) = files.Save(id, r);
            return problem is null ? Results.Ok(new { backup, stamp }) : Results.BadRequest(new { error = problem });
        });
        // Without a native window there is no save dialog: write into our own folder.
        app.MapPost("/api/download", (Download d) =>
        {
            var name = Path.GetFileName(d.Name ?? "");
            if (name is "" or "." or ".." || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || d.Text is null || d.Text.Length > Files.Limit)
                return Results.BadRequest(new { error = "name" });
            var folder = Path.Combine(data, "saved");
            Directory.CreateDirectory(folder);
            var path = Path.Combine(folder, $"{DateTime.Now:yyyyMMdd-HHmmss}-{name}");
            File.WriteAllBytes(path, Files.Encode(new SaveRequest(d.Text, d.Crlf, d.Bom, null)));
            return Results.Ok(new { path });
        });
        app.MapPost("/api/backups", () => { Directory.CreateDirectory(files.Backups); Launch(files.Backups); });
        app.MapPost("/api/site", () => Launch(Site));
        app.MapPost("/api/ping", () => { });
    }
}
