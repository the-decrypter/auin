using System;
using System.Collections.Generic;
using System.Drawing;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal sealed class IsoSetup : Form
{
    private const string Image = "AUIN-boot-install-amd64.iso";
    private const string StandaloneImage = "AUIN-Standalone-Setup.img";
    private const string UniversalImage = "AUIN-Universal-Setup.img";
    private const string SetupVersion = "0.3.3";
    private const string PreviewImage = "AUIN-Standalone-Preview.img";
    private const string SetupAsset = "AUIN-ISO-Downloader.exe";
    private const string Auin = "the-decrypter/auin";
    private static readonly Color Ink = Color.FromArgb(23, 25, 22);
    private static readonly Color Paper = Color.FromArgb(236, 232, 219);
    private static readonly Color Signal = Color.FromArgb(231, 181, 93);
    private static readonly HttpClient Web = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
    private readonly Label status = new Label();
    private readonly ProgressBar meter = new ProgressBar();
    private readonly Button browse = new Button();
    private readonly LinkLabel update = new LinkLabel();
    private Release updateRelease;
    private Asset updateAsset;
    private readonly Button download = new Button();
    private readonly Button flash = new Button();
    private readonly Button cancel = new Button();
    private CancellationTokenSource operation;
    private string imagePath;
    private string imageHash;

    public sealed class Release
    {
        public string tag_name { get; set; }
        public bool prerelease { get; set; }
        public override string ToString()
        {
            if (assets.Any(asset => asset.name == UniversalImage)) return tag_name + "  ·  Install or upgrade";
            if (assets.Any(asset => asset.name == StandaloneImage)) return tag_name + "  ·  Standalone AUIN";
            if (assets.Any(asset => asset.name == PreviewImage)) return tag_name + "  ·  Standalone preview";
            return tag_name + "  ·  Legacy installer" + (prerelease ? " (prerelease)" : "");
        }
        public Asset[] assets { get; set; }
    }

    public sealed class Asset
    {
        public string name { get; set; }
        public string browser_download_url { get; set; }
        public string digest { get; set; }
        public long size { get; set; }
    }

    [STAThread]
    private static void Main()
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        Web.DefaultRequestHeaders.UserAgent.ParseAdd("AUIN-OS-Setup/" + SetupVersion);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new IsoSetup());
    }

    private IsoSetup()
    {
        Text = "AUIN OS Setup";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Font;
        Font = new Font("Segoe UI", 10);
        BackColor = Ink;
        ForeColor = Paper;
        ClientSize = new Size(630, 408);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;

        var mark = new PictureBox { Image = Icon.ToBitmap(), SizeMode = PictureBoxSizeMode.CenterImage };
        mark.SetBounds(28, 21, 39, 38);
        var product = new Label { Text = "AUIN OS", ForeColor = Signal, AutoSize = true, Location = new Point(75, 31) };
        var heading = new Label { Text = "Make an AUIN USB", AutoSize = true, Font = new Font("Georgia", 28), Location = new Point(27, 58) };
        var instructions = new Label { Text = "Make a bootable USB for a 64-bit UEFI PC. The USB is erased. With an upgrade-capable image, choose your existing AUIN system disk to keep AUINMODELS." };
        instructions.SetBounds(32, 125, 566, 58);
        status.SetBounds(32, 190, 566, 54);
        status.Text = "Ready to download";
        meter.SetBounds(32, 252, 566, 12);
        AddButton(download, "Download image", 32, true);
        AddButton(browse, "Open image", 166, false);
        AddButton(flash, "Write USB", 300, false);
        AddButton(cancel, "Cancel", 434, false);
        update.SetBounds(32, 354, 566, 30);
        update.LinkColor = Signal;
        update.Text = "Check for Windows Setup updates";
        var guide = new LinkLabel { Text = "Installation and upgrade guide", LinkColor = Signal };
        guide.SetBounds(32, 379, 566, 24);
        guide.LinkClicked += delegate { Process.Start("https://www.skinteractive.online/install.html"); };
        flash.Enabled = false;
        cancel.Enabled = false;
        Controls.AddRange(new Control[] { mark, product, heading, instructions, status, meter, download, browse, flash, cancel, update, guide });

        download.Click += ChooseDestination;
        browse.Click += ChooseLocalImage;
        update.LinkClicked += async delegate
        {
            if (updateAsset == null) await RunOperation(CheckSetupUpdate);
            else await RunOperation(SaveSetupUpdate);
        };
        Shown += async delegate
        {
            await RunOperation(CheckSetupUpdate);
            if (updateAsset == null || operation != null) return;
            bool launched = false;
            await RunOperation(async token =>
            {
                string folder = Path.Combine(Path.GetTempPath(), "AUIN-Setup-" + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(folder);
                string destination = Path.Combine(folder, SetupAsset);
                await SaveVerifiedReleaseAsset(updateRelease, updateAsset, destination, token);
                using (var process = Process.Start(new ProcessStartInfo(destination) { UseShellExecute = false, WorkingDirectory = folder }))
                    if (process == null) throw new IOException("The verified update could not start.");
                launched = true;
            });
            if (launched) Close();
        };
        flash.Click += async delegate { await RunOperation(WriteUsb); };
        cancel.Click += delegate { if (operation != null) operation.Cancel(); };
        FormClosing += delegate(object sender, FormClosingEventArgs e)
        {
            if (operation == null) return;
            e.Cancel = true;
            if (cancel.Enabled) operation.Cancel();
        };
    }

    private void AddButton(Button button, string title, int left, bool primary)
    {
        button.Text = title;
        button.SetBounds(left, 291, 128, 42);
        button.FlatStyle = FlatStyle.Flat;
        button.BackColor = primary ? Signal : Ink;
        button.ForeColor = primary ? Ink : Paper;
        button.FlatAppearance.BorderColor = Signal;
    }

    private async void ChooseDestination(object sender, EventArgs e)
    {
        await RunOperation(async token =>
        {
            status.Text = "Finding published installer versions…";
            var release = await ChooseRelease(token);
            if (release == null)
            {
                status.Text = "Choose Download image to select a version.";
                return;
            }
            var raw = release.assets.FirstOrDefault(asset => asset.name == UniversalImage) ??
                release.assets.FirstOrDefault(asset => asset.name == StandaloneImage) ??
                release.assets.FirstOrDefault(asset => asset.name == PreviewImage);
            using (var dialog = new SaveFileDialog
            {
                Title = raw == null ? "Save legacy AUIN installer" : "Save standalone AUIN installer",
                FileName = raw == null ? Image : raw.name,
                Filter = raw == null ? "ISO image (*.iso)|*.iso" : "Disk image (*.img)|*.img"
            })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK)
                {
                    status.Text = "Download cancelled.";
                    return;
                }
                if (raw == null) await DownloadImage(dialog.FileName, release, token);
                else await SaveVerifiedReleaseAsset(release, raw, dialog.FileName, token);
                if (raw != null)
                {
                    imagePath = dialog.FileName;
                    imageHash = DigestFor(raw);
                    status.Text = "Standalone image verified. Plug in your USB drive, then choose Write USB.";
                }
            }
        });
    }

    private async Task<Release> ChooseRelease(CancellationToken token)
    {
        var uri = new Uri("https://api.github.com/repos/" + Auin + "/releases?per_page=30");
        var releases = new JavaScriptSerializer().Deserialize<Release[]>(await ReadText(uri, token));
        var available = releases.Where(release => release.assets != null &&
            (release.assets.Any(asset => asset.name == UniversalImage || asset.name == StandaloneImage || asset.name == PreviewImage) ||
             new[] { ".part-00", ".part-01", ".sha256" }.All(suffix =>
                 release.assets.Any(asset => asset.name == Image + suffix))))
            .OrderBy(release => release.prerelease).ToArray();
        if (available.Length == 0) throw new IOException("GitHub has no published AUIN installer images.");

        using (var picker = new Form
        {
            Text = "Choose an AUIN image",
            StartPosition = FormStartPosition.CenterParent,
            FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox = false,
            MinimizeBox = false,
            BackColor = Ink,
            ForeColor = Paper,
            Font = Font,
            ClientSize = new Size(490, 160)
        })
        {
            var label = new Label { Text = "Which version do you want to put on USB?" };
            label.SetBounds(20, 19, 450, 26);
            var list = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList };
            list.SetBounds(20, 56, 448, 29);
            list.Items.AddRange(available);
            list.SelectedIndex = 0;
            var next = new Button { Text = "Continue", DialogResult = DialogResult.OK };
            var back = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel };
            next.SetBounds(253, 104, 100, 34);
            back.SetBounds(367, 104, 100, 34);
            picker.AcceptButton = next;
            picker.CancelButton = back;
            picker.Controls.AddRange(new Control[] { label, list, next, back });
            return picker.ShowDialog(this) == DialogResult.OK ? (Release)list.SelectedItem : null;
        }
    }

    private async void ChooseLocalImage(object sender, EventArgs e)
    {
        using (var dialog = new OpenFileDialog
        {
            Title = "Open AUIN system image",
            Filter = "AUIN images (*.img;*.iso)|*.img;*.iso"
        })
        {
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            await RunOperation(async token =>
            {
                string path = dialog.FileName;
                string name = Path.GetFileName(path);
                if (name != UniversalImage && name != StandaloneImage && name != PreviewImage && name != Image)
                    throw new IOException("Select an original AUIN setup image.");
                string checksum = File.ReadAllText(path + ".sha256");
                var match = Regex.Match(checksum, @"\A([a-fA-F0-9]{64})[ \t]+\*?" + Regex.Escape(name) + @"\s*\z");
                if (!match.Success) throw new IOException("The adjacent SHA-256 file does not match the image name.");
                status.Text = "Verifying the selected image…";
                await VerifyFile(path, match.Groups[1].Value, token);
                imagePath = path;
                imageHash = match.Groups[1].Value;
                meter.Value = 100;
                status.Text = name + " verified. Plug in your USB drive, then choose Write USB.";
            });
        }
    }

    private async Task CheckSetupUpdate(CancellationToken token)
    {
        try
        {
            var release = await Latest(Auin, token);
            Version installed = new Version(SetupVersion);
            Version offered;
            if (!Version.TryParse(release.tag_name.TrimStart('v'), out offered) || offered <= installed)
            {
                updateAsset = null;
                update.Text = "Windows Setup " + SetupVersion + " is current";
            }
            else
            {
                var asset = Find(release, SetupAsset);
                DigestFor(asset);
                updateRelease = release;
                updateAsset = asset;
                update.Text = "Download verified Windows Setup update · " + release.tag_name;
            }
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception)
        {
            update.Text = "Windows Setup update check unavailable. Retry";
        }
    }

    private async Task SaveSetupUpdate(CancellationToken token)
    {
        using (var dialog = new SaveFileDialog { Title = "Save updated Windows Setup", FileName = "AUIN-Setup-Update.exe", Filter = "Windows app (*.exe)|*.exe" })
        {
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            await SaveVerifiedReleaseAsset(updateRelease, updateAsset, dialog.FileName, token);
            status.Text = "Update verified and saved. Close this window and open the new EXE.";
        }
    }

    private static string DigestFor(Asset asset)
    {
        if (asset.digest == null || !Regex.IsMatch(asset.digest, @"\Asha256:[a-fA-F0-9]{64}\z"))
            throw new IOException("GitHub did not provide a SHA-256 digest for " + asset.name + ".");
        return asset.digest.Substring(7);
    }

    private async Task SaveVerifiedReleaseAsset(Release release, Asset asset, string destination, CancellationToken token)
    {
        if (String.Equals(Path.GetFullPath(destination), Application.ExecutablePath, StringComparison.OrdinalIgnoreCase))
            throw new IOException("Choose a different filename for this download.");
        string digest = DigestFor(asset);
        string temporary = destination + "." + Guid.NewGuid().ToString("N") + ".partial";
        long received = 0;
        status.Text = "Downloading " + asset.name + "…";
        try
        {
            await SaveAsset(Auin, release, asset, temporary, token, count =>
            {
                received += count;
                meter.Value = (int)Math.Min(100, received * 100 / Math.Max(1, asset.size));
            });
            status.Text = "Verifying SHA-256…";
            await VerifyFile(temporary, digest, token);
            token.ThrowIfCancellationRequested();
            if (File.Exists(destination)) File.Replace(temporary, destination, null);
            else File.Move(temporary, destination);
        }
        finally
        {
            try { File.Delete(temporary); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    private async Task RunOperation(Func<CancellationToken, Task> action)
    {
        if (operation != null) return;
        operation = new CancellationTokenSource();
        download.Enabled = browse.Enabled = flash.Enabled = update.Enabled = false;
        cancel.Enabled = true;
        meter.Value = 0;
        try { await action(operation.Token); }
        catch (OperationCanceledException) { status.Text = "Operation cancelled."; }
        catch (Exception error) { status.Text = error.Message; }
        finally
        {
            operation.Dispose();
            operation = null;
            download.Enabled = browse.Enabled = update.Enabled = true;
            flash.Enabled = imagePath != null && File.Exists(imagePath);
            cancel.Enabled = false;
        }
    }

    private async Task DownloadImage(string destination, Release release, CancellationToken token)
    {
        status.Text = "Preparing the legacy AUIN installer…";
        var parts = new[] { Find(release, Image + ".part-00"), Find(release, Image + ".part-01") };
        var manifest = Find(release, Image + ".sha256");
        long size = parts.Sum(part => part.size);
        if (size <= 0) throw new IOException("GitHub returned an empty ISO.");
        if (new DriveInfo(Path.GetPathRoot(destination)).AvailableFreeSpace < size * 2)
            throw new IOException("Choose a destination with at least " + Math.Ceiling(size * 2.0 / 1073741824) + " GB free.");

        string prefix = destination + "." + Guid.NewGuid().ToString("N");
        string[] staging = { prefix + ".00", prefix + ".01" };
        string assembled = prefix + ".partial";
        try
        {
            var progress = new long[2];
            status.Text = "Downloading " + release.tag_name + " from GitHub…";
            using (var timer = new System.Windows.Forms.Timer { Interval = 200 })
            {
                timer.Tick += delegate
                {
                    long received = Interlocked.Read(ref progress[0]) + Interlocked.Read(ref progress[1]);
                    meter.Value = (int)Math.Min(100, received * 100 / size);
                    status.Text = release.tag_name + "  ·  " + (received / 1048576) + " of " + (size / 1048576) + " MiB";
                };
                timer.Start();
                await Task.WhenAll(parts.Select((part, i) =>
                    SaveAsset(Auin, release, part, staging[i], token, bytes => Interlocked.Add(ref progress[i], bytes))));
            }

            status.Text = "Joining the two parts and verifying the ISO…";
            string checksum = await ReadText(AssetUri(Auin, release, manifest), token);
            var match = Regex.Match(checksum, @"\A([a-fA-F0-9]{64})[ \t]+\*?AUIN-boot-install-amd64\.iso\s*\z");
            if (!match.Success) throw new IOException("The release checksum file has an unexpected format.");
            using (var output = new FileStream(assembled, FileMode.CreateNew, FileAccess.Write, FileShare.None, 1048576, true))
                foreach (string path in staging)
                    using (var input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 1048576, true))
                        await input.CopyToAsync(output, 1048576, token);

            await VerifyFile(assembled, match.Groups[1].Value, token);
            token.ThrowIfCancellationRequested();
            if (File.Exists(destination)) File.Replace(assembled, destination, null);
            else File.Move(assembled, destination);
            imagePath = destination;
            imageHash = match.Groups[1].Value;
            meter.Value = 100;
            status.Text = "ISO verified and saved. Plug in your USB drive, then choose Write USB.";
        }
        finally
        {
            foreach (string path in staging.Concat(new[] { assembled }))
                try { File.Delete(path); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    private async Task WriteUsb(CancellationToken token)
    {
        status.Text = "Checking the saved image and looking for USB drives…";
        await VerifyFile(imagePath, imageHash, token);
        var devices = await Task.Run(() => UsbWriter.Discover(), token);
        token.ThrowIfCancellationRequested();

        UsbWriter.Disk target;
        using (var chooser = new Form
        {
            Text = "Choose the USB drive to erase",
            StartPosition = FormStartPosition.CenterParent,
            FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox = false,
            MinimizeBox = false,
            BackColor = Ink,
            ForeColor = Paper,
            Font = Font,
            ClientSize = new Size(540, 152)
        })
        {
            var label = new Label { Text = "All existing data on the selected USB drive will be erased." };
            label.SetBounds(18, 18, 502, 32);
            var list = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList };
            list.SetBounds(18, 54, 502, 29);
            foreach (var device in devices) list.Items.Add(device);
            var start = new Button { Text = "Erase and write", DialogResult = DialogResult.OK };
            var back = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel };
            start.Enabled = false;
            start.SetBounds(260, 102, 125, 32);
            back.SetBounds(395, 102, 125, 32);
            list.SelectedIndexChanged += delegate { start.Enabled = list.SelectedItem != null; };
            if (devices.Count == 0) label.Text = "No writable USB drive found. Plug one in, then try again.";
            chooser.CancelButton = back;
            chooser.Controls.AddRange(new Control[] { label, list, start, back });
            if (chooser.ShowDialog(this) != DialogResult.OK)
            {
                status.Text = "ISO ready. Plug in a USB drive and choose Write USB.";
                return;
            }
            target = (UsbWriter.Disk)list.SelectedItem;
        }

        token.ThrowIfCancellationRequested();
        cancel.Enabled = false;
        status.Text = "Writing the bootable USB. Keep it connected.";
        var progress = new Progress<int>(value =>
        {
            meter.Value = value;
            if (value >= 50) status.Text = "Reading back the USB to verify the image…";
        });
        await Task.Run(() => UsbWriter.WriteImage(target, imagePath, imageHash, progress));
        meter.Value = 100;
        status.Text = "USB verified. Safely eject it, then boot the worker from the USB.";
    }

    private static Task<Release> Latest(string repo, CancellationToken token)
    {
        return ReadRelease(repo, "latest", token);
    }

    private static async Task<Release> ReadRelease(string repo, string selector, CancellationToken token)
    {
        string json = await ReadText(new Uri("https://api.github.com/repos/" + repo + "/releases/" + selector), token);
        var release = new JavaScriptSerializer().Deserialize<Release>(json);
        if (release == null || String.IsNullOrEmpty(release.tag_name) || release.assets == null)
            throw new IOException("GitHub did not return a usable release.");
        return release;
    }

    private static Asset Find(Release release, string name)
    {
        var asset = release.assets.SingleOrDefault(a => a.name == name);
        if (asset == null) throw new IOException(release.tag_name + " is missing " + name + ".");
        return asset;
    }

    private static Uri AssetUri(string repo, Release release, Asset asset)
    {
        var expected = new Uri("https://github.com/" + repo + "/releases/download/" +
            Uri.EscapeDataString(release.tag_name) + "/" + Uri.EscapeDataString(asset.name));
        if (asset.browser_download_url != expected.AbsoluteUri)
            throw new IOException("GitHub returned an unexpected asset URL.");
        return expected;
    }

    private static async Task<string> ReadText(Uri uri, CancellationToken token)
    {
        using (var response = await Web.GetAsync(uri, token))
        {
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadAsStringAsync();
        }
    }

    private static async Task SaveAsset(string repo, Release release, Asset asset, string path,
        CancellationToken token, Action<int> report)
    {
        using (var response = await Web.GetAsync(AssetUri(repo, release, asset), HttpCompletionOption.ResponseHeadersRead, token))
        {
            response.EnsureSuccessStatusCode();
            using (var input = await response.Content.ReadAsStreamAsync())
            using (token.Register(input.Dispose))
            using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, 1048576, true))
            {
                byte[] block = new byte[1048576];
                try
                {
                    int count;
                    while ((count = await input.ReadAsync(block, 0, block.Length, token)) != 0)
                    {
                        await output.WriteAsync(block, 0, count, token);
                        if (report != null) report(count);
                    }
                }
                catch (Exception) { token.ThrowIfCancellationRequested(); throw; }
                if (output.Length != asset.size) throw new IOException("GitHub sent an incomplete copy of " + asset.name + ".");
            }
        }
    }

    private static Task VerifyFile(string path, string expected, CancellationToken token)
    {
        return Task.Run(() =>
        {
            using (var stream = File.OpenRead(path))
            using (var sha = SHA256.Create())
            {
                byte[] buffer = new byte[1048576];
                int count;
                while ((count = stream.Read(buffer, 0, buffer.Length)) != 0)
                {
                    token.ThrowIfCancellationRequested();
                    sha.TransformBlock(buffer, 0, count, buffer, 0);
                }
                sha.TransformFinalBlock(buffer, 0, 0);
                string hash = BitConverter.ToString(sha.Hash).Replace("-", "");
                if (!String.Equals(hash, expected, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("SHA-256 verification failed for " + Path.GetFileName(path) + ".");
            }
        }, token);
    }
}
