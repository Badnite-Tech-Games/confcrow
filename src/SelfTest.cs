/// `confcrow --self-test`: reading and saving must never damage a file.
public static class SelfTest
{
    public static int Run()
    {
        var folder = Path.Combine(Path.GetTempPath(), "confcrow-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(folder, "sub"));
        var failed = 0;
        void Check(bool ok, string what) { if (!ok) { Console.WriteLine("FAILED: " + what); failed++; } }
        try
        {
            var files = new Files(Path.Combine(folder, "data"));
            var path = Path.Combine(folder, "a.conf");
            byte[] original = [0xEF, 0xBB, 0xBF, .. "a=1\r\nb=ç\r\n"u8];
            File.WriteAllBytes(path, original);
            var file = files.Add(path);
            var (content, _) = files.Read(file.Id);
            Check(content is { Crlf: true, Bom: true, Text: "a=1\nb=ç\n" }, "read keeps text and style");

            var save = new SaveRequest(content!.Text, content.Crlf, content.Bom, content.Stamp);
            var (backup, stamp, problem) = files.Save(file.Id, save);
            Check(problem is null && File.ReadAllBytes(path).SequenceEqual(original), "saving unchanged text gives the same bytes");
            Check(backup is not null && File.ReadAllBytes(backup).SequenceEqual(original) && backup.StartsWith(files.Backups), "backup is kept in our own folder");

            File.WriteAllText(path, "edited elsewhere");
            Check(files.Save(file.Id, save with { Stamp = stamp }).Problem == "changed" && File.ReadAllText(path) == "edited elsewhere", "outside edits are not overwritten");

            File.WriteAllBytes(path, [1, 0, 2]);
            Check(files.Read(file.Id).Problem == "binary", "binary files are refused");
            File.WriteAllBytes(path, [0x61, 0xFF, 0x62]);
            Check(files.Read(file.Id).Problem == "encoding", "other encodings are refused");
            Check(files.Read("nope").Problem == "unknown" && files.Save("nope", save).Problem == "unknown", "only picked files");

            File.WriteAllText(Path.Combine(folder, "sub", "b.yml"), "a: 1\n");
            File.WriteAllBytes(Path.Combine(folder, "sub", "c.bin"), [0, 0]);
            var names = new Files(folder).AddFolder(folder).Select(f => f.Name).ToArray();
            Check(names.Contains("b.yml") && !names.Contains("c.bin"), "folder scan takes text files only");
        }
        finally { Directory.Delete(folder, true); }
        using (var key = System.Security.Cryptography.ECDsa.Create(System.Security.Cryptography.ECCurve.NamedCurves.nistP256))
        {
            var sig = key.SignData(Updater.Signed("a-2.0.0.exe", [1, 2, 3]), System.Security.Cryptography.HashAlgorithmName.SHA256);
            var pub = key.ExportSubjectPublicKeyInfoPem();
            Check(Updater.Verify(pub, "a-2.0.0.exe", [1, 2, 3], sig), "a signed update is accepted");
            Check(!Updater.Verify(pub, "a-2.0.0.exe", [1, 2, 4], sig) && !Updater.Verify(pub, "a-3.0.0.exe", [1, 2, 3], sig), "a changed or renamed update is refused");
            var tcp = new[] { "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid", "   0: 0100007F:C350 0100007F:1F90 01 00000000:00000000 00:00000000 00000000  1001 0 5 1" };
            Check(Peer.Owner(tcp, 50000, 8080) == "1001" && Peer.Owner(tcp, 50001, 8080) is null, "peer owner");
            Check(Updater.Newer("0.4.4", new Version(0, 4, 3, 0)) && !Updater.Newer("0.4.3", new Version(0, 4, 3, 0)) && !Updater.Newer("x", new Version(1, 0)), "version order");
        }
        Console.WriteLine(failed == 0 ? "self-test OK" : $"self-test: {failed} failed");
        return failed == 0 ? 0 : 1;
    }
}
