using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class Launcher
{
    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        using (var window = new Form { Text = "AUIN", Width = 380, Height = 250, StartPosition = FormStartPosition.CenterScreen })
        using (var actions = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, Padding = new Padding(20), WrapContents = false })
        {
            actions.Controls.Add(Button("Open online chat", () => Open("https://skinteractive.online/online.html")));
            actions.Controls.Add(Button("Open local AUIN", () => Run("Start-AUIN.cmd")));
            actions.Controls.Add(Button("Download AUIN installer ISO", DownloadIso));
            actions.Controls.Add(Button("Open Rufus website", () => Open("https://rufus.ie/")));
            window.Controls.Add(actions);
            Application.Run(window);
        }
    }

    private static Button Button(string label, Action action)
    {
        var button = new Button { Text = label, Width = 315, Height = 37 };
        button.Click += (sender, args) =>
        {
            try { action(); }
            catch (Exception error) { MessageBox.Show(error.Message, "AUIN"); }
        };
        return button;
    }

    private static void Open(string url)
    {
        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
    }

    private static void DownloadIso()
    {
        string path = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "Prepare-USB.ps1");
        if (!File.Exists(path)) throw new FileNotFoundException("Extract the complete AUIN ZIP first.");
        Process.Start(new ProcessStartInfo("powershell.exe", "-NoProfile -NoExit -STA -File \"" + path + "\"")
        {
            UseShellExecute = true
        });
    }

    private static void Run(string name)
    {
        string folder = AppDomain.CurrentDomain.BaseDirectory;
        string file = Path.Combine(folder, name);
        if (!File.Exists(file)) throw new FileNotFoundException("Extract the complete AUIN ZIP before opening the launcher.");
        Process.Start(new ProcessStartInfo(file) { WorkingDirectory = folder, UseShellExecute = true });
    }
}
