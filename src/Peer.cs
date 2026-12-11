/// Who is on the other end of a loopback connection. Linux shows other users the browser's command line,
/// and with it the one-time key, so the key is only exchanged with our own user.
static class Peer
{
    const string Loopback = "0100007F"; // 127.0.0.1 as /proc writes it

    public static bool IsOurUser(System.Net.IPAddress? address, int peerPort, int serverPort)
    {
        // Windows does not let ordinary users read each other's command lines.
        if (OperatingSystem.IsWindows()) return true; // anywhere else, no /proc means no
        if (!System.Net.IPAddress.Loopback.Equals(address)) return false;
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
        // both whole addresses: another user can reuse the port number from 127.0.0.2
        .FirstOrDefault(f => f.Length > 9 && f[3] == "01" && f[9] != "0" // a live socket: a closing one reads as root
            && f[1] == $"{Loopback}:{peerPort:X4}" && f[2] == $"{Loopback}:{serverPort:X4}")?[7];
}
