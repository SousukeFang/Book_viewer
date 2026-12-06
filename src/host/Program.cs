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
        [DllImport("shell32.dll", CharSet = CharSet.Unicode)] private static extern int SetCurrentProcessExplicitAppUserModelID(string id);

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

                SetCurrentProcessExplicitAppUserModelID("com.sousukefang.jianye");
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                var folder = AppDomain.CurrentDomain.BaseDirectory;
                var renderer = Path.Combine(folder, "renderer");
                var directory = Environment.GetEnvironmentVariable("JIANYE_LIBRARY");
                if (string.IsNullOrWhiteSpace(directory)) directory = Path.Combine(folder, "Library");
                try
                {
                    var library = new Library(Path.GetFullPath(directory), Path.Combine(renderer, "guide.pdf"));
                    using (var form = new ReaderWindow(library, renderer))
                        Application.Run(form);
                }
                catch (Exception error)
                {
                    MessageBox.Show(error.Message + Environment.NewLine + directory,
                        "无法打开简页", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }
    }
}
