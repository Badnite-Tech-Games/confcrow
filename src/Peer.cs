/// Who is on the other end of a loopback connection. Linux shows other users the browser's command line,
/// and with it the one-time key, so the key is only exchanged with our own user.
static class Peer
{
    public static bool IsOurUser(int peerPort, int serverPort)
    {
        // Windows does not let ordinary users read each other's command lines.
        if (!OperatingSystem.IsLinux()) return true;
        try
        {
            var ours = File.ReadLines("/proc/self/status").First(l => l.StartsWith("Uid:")).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)[1];
            return Owner(File.ReadLines("/proc/net/tcp"), peerPort, serverPort) == ours;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException) { return false; }
    }

    /// The user id of the socket that goes from peerPort to serverPort, in the format of /proc/net/tcp.
    public static string? Owner(IEnumerable<string> table, int peerPort, int serverPort) => table
        .Select(l => l.Split(' ', StringSplitOptions.RemoveEmptyEntries))
        .FirstOrDefault(f => f.Length > 7 && f[1].EndsWith($":{peerPort:X4}") && f[2].EndsWith($":{serverPort:X4}"))?[7];
}
