using System.Collections.Concurrent;
using System.Text;

public record OpenedFile(string Id, string Name, string Path);
public record Content(string Text, bool Crlf, bool Bom, string Stamp);
public record SaveRequest(string Text, bool Crlf, bool Bom, string? Stamp);

/// The files the user picked. The page refers to them by id, so it can never name a path of its own.
public class Files(string data)
{
    public const int Limit = 2 * 1024 * 1024;
    const int FolderLimit = 400;
    static readonly UTF8Encoding Strict = new(false, true);
    static readonly string[] Skip = [".git", "node_modules", "bin", "obj", ".venv", "__pycache__"];

    readonly ConcurrentDictionary<string, string> paths = new();
    readonly ConcurrentDictionary<string, string> targets = new(); // where each path led when it was opened

    /// The real place of a path: links in the folders above count too.
    static string Target(string path)
    {
        if (System.IO.Path.GetDirectoryName(path) is not { } parent) return path;
        var here = System.IO.Path.Combine(Target(parent), System.IO.Path.GetFileName(path));
        FileSystemInfo info = Directory.Exists(here) ? new DirectoryInfo(here) : new FileInfo(here);
        try { return info.ResolveLinkTarget(returnFinalTarget: true)?.FullName ?? here; }
        catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException) { return here; } // saving may create it again
    }

    public string Backups => System.IO.Path.Combine(data, "backups");

    public OpenedFile Add(string path)
    {
        path = System.IO.Path.GetFullPath(path);
        var id = paths.FirstOrDefault(p => p.Value == path).Key ?? Guid.NewGuid().ToString("N");
        try { targets[id] = Target(path); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { targets[id] = path; } // Read says why
        paths[id] = path; // last: whoever finds the path also finds its target
        return new(id, System.IO.Path.GetFileName(path), path);
    }

    /// Every readable text file below a folder, up to a limit.
    public OpenedFile[] AddFolder(string folder)
    {
        var options = new EnumerationOptions { IgnoreInaccessible = true, AttributesToSkip = FileAttributes.System };
        var found = new List<OpenedFile>();
        var queue = new Queue<(string Path, int Depth)>([(folder, 0)]);
        while (queue.Count > 0 && found.Count < FolderLimit)
        {
            var (current, depth) = queue.Dequeue();
            foreach (var file in Directory.EnumerateFiles(current, "*", options).Order())
            {
                if (found.Count >= FolderLimit) break;
                // a link that points out of the chosen folder is not part of it
                if (!LeadsOutside(file, folder) && LooksLikeText(file)) found.Add(Add(file));
            }
            if (depth >= 5) continue;
            foreach (var sub in Directory.EnumerateDirectories(current, "*", options).Order())
                // a link could lead back up and never end
                if (!Skip.Contains(System.IO.Path.GetFileName(sub)) && new DirectoryInfo(sub).LinkTarget is null) queue.Enqueue((sub, depth + 1));
        }
        return [.. found];
    }

    static bool LeadsOutside(string file, string folder)
    {
        try
        {
            if (new FileInfo(file).ResolveLinkTarget(returnFinalTarget: true) is not { } target) return false;
            return System.IO.Path.GetRelativePath(System.IO.Path.GetFullPath(folder), target.FullName) is var path
                && (path.StartsWith("..") || System.IO.Path.IsPathRooted(path));
        }
        catch (IOException) { return true; }
    }

    static bool LooksLikeText(string path)
    {
        try
        {
            var info = new FileInfo(path);
            if (info.Length > Limit) return false;
            using var stream = info.OpenRead();
            var head = new byte[4096];
            var length = stream.Read(head);
            return !head.AsSpan(0, length).Contains((byte)0);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return false; }
    }

    /// Returns the text with plain newlines, and how the file was written so saving can keep it so.
    public (Content? Content, string? Problem) Read(string id)
    {
        if (!paths.TryGetValue(id, out var path)) return (null, "unknown");
        try
        {
            if (new FileInfo(path).Length > Limit) return (null, "large");
            var bytes = File.ReadAllBytes(path);
            if (bytes.AsSpan().Contains((byte)0)) return (null, "binary");
            var bom = bytes.AsSpan().StartsWith(Encoding.UTF8.Preamble);
            var text = Strict.GetString(bytes, bom ? 3 : 0, bytes.Length - (bom ? 3 : 0));
            var crlf = text.Contains("\r\n");
            return (new(text.Replace("\r\n", "\n"), crlf, bom, Stamp(bytes)), null);
        }
        catch (DecoderFallbackException) { return (null, "encoding"); } // saving would damage it
        catch (UnauthorizedAccessException) { return (null, "denied"); }
        catch (IOException) { return (null, "missing"); }
    }

    static string Stamp(byte[] bytes) => Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes));

    public static byte[] Encode(SaveRequest r)
    {
        var text = r.Text.Replace("\r\n", "\n");
        if (r.Crlf) text = text.Replace("\n", "\r\n");
        var body = Encoding.UTF8.GetBytes(text);
        return r.Bom ? [.. Encoding.UTF8.Preamble, .. body] : body;
    }

    /// Writes a file the user opened, after keeping a copy of what was there.
    public (string? Backup, string? Stamp, string? Problem) Save(string id, SaveRequest r)
    {
        if (!paths.TryGetValue(id, out var path)) return (null, null, "unknown");
        try
        {
            if (Target(path) != targets[id]) return (null, null, "changed"); // someone turned it into a link
            var bytes = Encode(r);
            if (bytes.Length > Limit || File.Exists(path) && new FileInfo(path).Length > Limit) return (null, null, "large");
            string? backup = null;
            if (File.Exists(path))
            {
                var before = File.ReadAllBytes(path);
                if (r.Stamp is not null && Stamp(before) != r.Stamp) return (null, null, "changed"); // someone else edited it
                // Kept away from the original: nginx and friends read every file in their folders.
                Directory.CreateDirectory(Backups);
                // copies of root-only files must not be readable by other users
                if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(Backups, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
                backup = System.IO.Path.Combine(Backups, $"{DateTime.Now:yyyyMMdd-HHmmss-fff}-{System.IO.Path.GetFileName(path)}");
                File.WriteAllBytes(backup, before);
            }
            File.WriteAllBytes(path, bytes); // in place, so permissions and links survive
            return (backup, Stamp(bytes), null);
        }
        catch (UnauthorizedAccessException) { return (null, null, "denied"); }
        catch (IOException) { return (null, null, "io"); }
    }
}
