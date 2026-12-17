using System;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Windows.Forms;

internal static class IsoDownloader
{
    private const string Image = "AUIN-boot-install-amd64.iso";
    private const string BaseUrl = "https://github.com/the-decrypter/auin/releases/download/auin-os-50058386299/";
    private const string ChecksumFileHash = "15e1d02815b0c30ee52f13d1afa5df488180865cfc0524b77a8397aa6a358588";

    [STAThread]
    private static int Main()
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        using (var dialog = new SaveFileDialog())
        {
            dialog.Title = "Save AUIN OS installer";
            dialog.FileName = Image;
            dialog.Filter = "ISO images (*.iso)|*.iso";
            dialog.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (dialog.ShowDialog() != DialogResult.OK)
                return 0;

            string destination = dialog.FileName;
            string temporary = destination + "." + Guid.NewGuid().ToString("N") + ".partial";
            try
            {
                if (File.Exists(destination))
                    throw new IOException("Choose a filename that does not already exist.");

                using (var web = new WebClient())
                using (var sha = SHA256.Create())
                {
                    web.Headers[HttpRequestHeader.UserAgent] = "AUIN-ISO-Downloader";
                    byte[] manifest = web.DownloadData(BaseUrl + Image + ".sha256");
                    if (!String.Equals(Hex(sha.ComputeHash(manifest)), ChecksumFileHash, StringComparison.Ordinal))
                        throw new IOException("The release checksum file did not match.");

                    var match = Regex.Match(System.Text.Encoding.ASCII.GetString(manifest),
                        @"\A([a-fA-F0-9]{64})[ \t]+\*?AUIN-boot-install-amd64\.iso\s*\z");
                    if (!match.Success)
                        throw new IOException("The release checksum file was invalid.");

                    using (var output = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write))
                    {
                        var buffer = new byte[1024 * 1024];
                        foreach (string suffix in new[] { "00", "01" })
                        {
                            Console.WriteLine("Downloading ISO part " + suffix + "...");
                            using (var input = web.OpenRead(BaseUrl + Image + ".part-" + suffix))
                            {
                                int read;
                                long total = 0;
                                long nextUpdate = 64L * buffer.Length;
                                while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                                {
                                    output.Write(buffer, 0, read);
                                    total += read;
                                    if (total >= nextUpdate)
                                    {
                                        Console.WriteLine("Downloaded " + total / buffer.Length + " MiB of this part.");
                                        nextUpdate += 64L * buffer.Length;
                                    }
                                }
                            }
                        }
                    }

                    Console.WriteLine("Verifying the assembled ISO...");
                    using (var iso = File.OpenRead(temporary))
                    {
                        if (!String.Equals(Hex(sha.ComputeHash(iso)), match.Groups[1].Value, StringComparison.OrdinalIgnoreCase))
                            throw new IOException("The assembled ISO did not pass SHA-256 verification.");
                    }
                }

                File.Move(temporary, destination);
                MessageBox.Show("Verified ISO saved to:\n" + destination, "AUIN OS Downloader");
                return 0;
            }
            catch (Exception error)
            {
                MessageBox.Show(error.Message, "AUIN download failed", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
            finally
            {
                try { File.Delete(temporary); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }
    }

    private static string Hex(byte[] digest)
    {
        return BitConverter.ToString(digest).Replace("-", "").ToLowerInvariant();
    }
}
