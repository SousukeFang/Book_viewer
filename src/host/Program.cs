using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace Jianye
{
    internal static class Program
    {
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr FindWindow(string? className, string title);
        [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr window, int command);
        [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        private static extern int SetCurrentProcessExplicitAppUserModelID(string id);

        internal static void Report(string detail)
        {
            var report = Environment.GetEnvironmentVariable("JIANYE_STARTUP_REPORT");
            if (!string.IsNullOrWhiteSpace(report))
                File.AppendAllText(report, detail + Environment.NewLine);
        }

        [STAThread]
        private static void Main()
        {
            using (var mutex = new Mutex(true, @"Local\SousukeFang.JianyeReader", out var first))
            {
                if (!first)
                {
                    var window = FindWindow(null, "简页");
                    if (window != IntPtr.Zero)
                    {
                        if (IsIconic(window)) ShowWindow(window, 9);
                        SetForegroundWindow(window);
                    }
                    return;
                }

                var folder = AppDomain.CurrentDomain.BaseDirectory;
                var renderer = Path.Combine(folder, "renderer");
                var directory = Environment.GetEnvironmentVariable("JIANYE_LIBRARY");
                if (string.IsNullOrWhiteSpace(directory)) directory = Path.Combine(folder, "Library");
                try
                {
                    Report("Starting Windows application");
                    SetCurrentProcessExplicitAppUserModelID("com.sousukefang.jianye");
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    var library = new Library(Path.GetFullPath(directory), Path.Combine(renderer, "guide.pdf"));
                    using (var form = new ReaderWindow(library, renderer))
                        Application.Run(form);
                }
                catch (Exception error)
                {
                    Report(error.ToString());
                    MessageBox.Show(error.Message + Environment.NewLine + directory,
                        "无法打开简页", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }
    }
}
