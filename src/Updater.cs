using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

/// Installed Windows copies fetch a newer release from GitHub and install it when the app closes.
/// Only installers signed with the maker's own key are run. Nothing about the user is sent.
sealed class Updater(string app, string repo, Version current, string data)
{
    const string PublicKey = """
        -----BEGIN PUBLIC KEY-----
        MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEmXSprx6P1D69arLAVwKfh34ffJlY
        S1LJDcsaJ7sEu2dU9jq1RtDdFLQOXK/91KxQeZYPTbfItn3oMkLL+4Ta/w==
        -----END PUBLIC KEY-----
        """;
    const long Limit = 300 * 1024 * 1024;
    string? installer;
    byte[] signature = [];
    int checking; // switching the setting on again must not start a second download

    /// The version waiting to be installed.
    public string? Ready { get; private set; }

    /// Portable and unpacked copies are left alone: only the installer leaves an uninstaller behind.
    public static bool Possible => OperatingSystem.IsWindows() && File.Exists(Path.Combine(AppContext.BaseDirectory, "uninstall.exe"));

    string Off => Path.Combine(data, "no-update");
    public bool On
    {
        get => !File.Exists(Off);
        set { Directory.CreateDirectory(data); if (value) File.Delete(Off); else File.WriteAllText(Off, ""); }
    }

    public async Task Check()
    {
        if (!Possible || !On || installer is not null || Interlocked.Exchange(ref checking, 1) == 1) return;
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10), MaxResponseContentBufferSize = Limit };
            http.DefaultRequestHeaders.UserAgent.ParseAdd(app);
            using var release = JsonDocument.Parse(await http.GetStringAsync($"https://api.github.com/repos/{repo}/releases/latest"));
            var tag = release.RootElement.GetProperty("tag_name").GetString()!.TrimStart('v');
            if (!Newer(tag, current)) return;
            // the version is part of the signed name, so an old installer cannot pose as a new one
            var name = $"{app}-{tag}-windows-x64-setup.exe";
            var assets = release.RootElement.GetProperty("assets").EnumerateArray()
                .ToDictionary(a => a.GetProperty("name").GetString()!, a => a.GetProperty("browser_download_url").GetString()!);
            if (!assets.TryGetValue(name, out var url) || !assets.TryGetValue(name + ".sig", out var sig)) return;
            var bytes = await http.GetByteArrayAsync(url);
            var signed = await http.GetByteArrayAsync(sig);
            if (!Verify(PublicKey, name, bytes, signed)) return;
            var folder = Directory.CreateDirectory(Path.Combine(data, "update")).FullName;
            foreach (var old in Directory.GetFiles(folder, $"{app}-*-setup.exe")) File.Delete(old); // earlier installers pile up otherwise
            var file = Path.Combine(folder, name);
            await File.WriteAllBytesAsync(file, bytes);
            (installer, signature, Ready) = (file, signed, tag);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException or IOException or UnauthorizedAccessException or KeyNotFoundException or InvalidOperationException)
        {
            Console.Error.WriteLine("Update check failed: " + e.Message); // offline is normal; try again next start
        }
        finally { checking = 0; }
    }

    /// Call after the window has closed: the installer waits for the program file to become free.
    public void Apply()
    {
        if (installer is null || !On) return;
        try
        {
            // held open for reading only, so nothing can swap the file between the check and the start
            using var held = new FileStream(installer, FileMode.Open, FileAccess.Read, FileShare.Read);
            var bytes = new byte[held.Length];
            held.ReadExactly(bytes);
            if (!Verify(PublicKey, Path.GetFileName(installer), bytes, signature)) return;
            Process.Start(new ProcessStartInfo(installer, "/S") { UseShellExecute = false });
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.ComponentModel.Win32Exception)
        {
            Console.Error.WriteLine("Update not installed: " + e.Message);
        }
    }

    public static bool Newer(string tag, Version current) =>
        Version.TryParse(tag, out var v) && v.Revision < 0 && v > new Version(current.Major, current.Minor, Math.Max(0, current.Build));

    public static bool Verify(string publicKey, string name, byte[] file, byte[] signature)
    {
        using var key = ECDsa.Create();
        key.ImportFromPem(publicKey);
        return key.VerifyData(Signed(name, file), signature, HashAlgorithmName.SHA256);
    }

    public static byte[] Signed(string name, byte[] file) => [.. Encoding.UTF8.GetBytes(name + "\n"), .. file];
}
