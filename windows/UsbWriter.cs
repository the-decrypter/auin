using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Linq;
using System.Management;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using Microsoft.Win32.SafeHandles;

internal static class UsbWriter
{
    private const string Storage = @"root\Microsoft\Windows\Storage";
    private const uint Read = 0x80000000;
    private const uint Write = 0x40000000;
    private const uint LockVolume = 0x00090018;
    private const uint DismountVolume = 0x00090020;

    internal sealed class Disk
    {
        internal uint Number;
        internal string Name;
        internal string Identity;
        internal ulong Size;
        internal uint Sector;

        public override string ToString()
        {
            return String.Format("{0} · Disk {1} · {2:F1} GB", Name, Number, Size / 1000000000.0);
        }
    }

    internal static List<Disk> Discover()
    {
        var disks = new List<Disk>();
        using (var query = new ManagementObjectSearcher(Storage,
            "SELECT * FROM MSFT_Disk WHERE BusType = 7 AND IsBoot = FALSE AND IsSystem = FALSE AND IsReadOnly = FALSE AND IsOffline = FALSE"))
        using (var results = query.Get())
        {
            foreach (ManagementObject item in results)
            using (item)
            {
                string identity = Convert.ToString(item["Path"]);
                if (String.IsNullOrWhiteSpace(identity)) continue;
                disks.Add(new Disk
                {
                    Number = Convert.ToUInt32(item["Number"]),
                    Name = Convert.ToString(item["FriendlyName"]),
                    Identity = identity,
                    Size = Convert.ToUInt64(item["Size"]),
                    Sector = Convert.ToUInt32(item["LogicalSectorSize"])
                });
            }
        }
        return disks;
    }

    internal static void WriteImage(Disk target, string image, string expected, IProgress<int> progress)
    {
        using (var input = File.OpenRead(image))
        {
            if (input.Length <= 0 || target.Sector == 0 || input.Length % target.Sector != 0 || (ulong)input.Length > target.Size)
                throw new IOException("The image does not fit this USB drive or its sector size.");
            RequireSameDisk(target);
            using (var disk = Open(@"\\.\PhysicalDrive" + target.Number))
            {
                RequireSameDisk(target);
                var locks = new List<SafeFileHandle>();
                try
                {
                    foreach (string path in VolumePaths(target.Number))
                    {
                        var volume = Open(path.TrimEnd('\\'));
                        locks.Add(volume);
                        Control(volume, LockVolume);
                    }

                    RequireSameDisk(target);
                    foreach (var volume in locks) Control(volume, DismountVolume);
                    using (var output = new FileStream(disk, FileAccess.ReadWrite, 1048576, false))
                    {
                        var buffer = new byte[1048576];
                        int count;
                        while ((count = input.Read(buffer, 0, buffer.Length)) > 0)
                        {
                            output.Write(buffer, 0, count);
                            progress.Report((int)(input.Position * 50 / input.Length));
                        }
                        output.Flush(true);
                        output.Position = 0;
                        Verify(output, input.Length, expected, progress);
                    }
                }
                finally
                {
                    foreach (var volume in locks) volume.Dispose();
                }
            }
        }
    }

    private static void RequireSameDisk(Disk target)
    {
        if (!Discover().Any(d => d.Number == target.Number && d.Identity == target.Identity &&
            d.Size == target.Size && d.Sector == target.Sector))
            throw new IOException("The selected USB drive changed. Select it again.");
    }

    private static List<string> VolumePaths(uint disk)
    {
        var paths = new List<string>();
        using (var query = new ManagementObjectSearcher(Storage,
            "SELECT AccessPaths FROM MSFT_Partition WHERE DiskNumber = " + disk))
        using (var results = query.Get())
        {
            foreach (ManagementObject item in results)
            using (item)
            {
                var access = item["AccessPaths"] as string[] ?? new string[0];
                var volume = access.FirstOrDefault(p => p.StartsWith(@"\\?\Volume{", StringComparison.OrdinalIgnoreCase));
                if (volume != null) paths.Add(volume);
                else if (access.Length != 0) throw new IOException("Windows could not identify a mounted volume on this USB drive.");
            }
        }
        return paths.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    private static void Verify(Stream device, long length, string expected, IProgress<int> progress)
    {
        using (var sha = SHA256.Create())
        {
            var buffer = new byte[1048576];
            long read = 0;
            while (read < length)
            {
                int count = device.Read(buffer, 0, (int)Math.Min(buffer.Length, length - read));
                if (count == 0) throw new IOException("The USB read-back ended early.");
                sha.TransformBlock(buffer, 0, count, buffer, 0);
                read += count;
                progress.Report(50 + (int)(read * 50 / length));
            }
            sha.TransformFinalBlock(buffer, 0, 0);
            string actual = BitConverter.ToString(sha.Hash).Replace("-", "");
            if (!String.Equals(actual, expected, StringComparison.OrdinalIgnoreCase))
                throw new IOException("USB verification failed. Write the image again before booting.");
        }
    }

    private static SafeFileHandle Open(string path)
    {
        var handle = CreateFile(path, Read | Write, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
        if (!handle.IsInvalid) return handle;
        int error = Marshal.GetLastWin32Error();
        handle.Dispose();
        throw new IOException("Cannot open the selected USB drive. Close files and windows using it.", new Win32Exception(error));
    }

    private static void Control(SafeFileHandle volume, uint code)
    {
        uint returned;
        if (!DeviceIoControl(volume, code, IntPtr.Zero, 0, IntPtr.Zero, 0, out returned, IntPtr.Zero))
            throw new IOException("Windows could not lock or dismount the USB. Close files and windows using it.",
                new Win32Exception(Marshal.GetLastWin32Error()));
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFile(string path, uint access, uint share, IntPtr security,
        uint disposition, uint flags, IntPtr template);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DeviceIoControl(SafeFileHandle device, uint code, IntPtr input,
        uint inputLength, IntPtr output, uint outputLength, out uint returned, IntPtr overlapped);
}
