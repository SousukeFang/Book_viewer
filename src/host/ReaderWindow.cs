using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Jianye
{
    internal sealed class Request
    {
        public int id { get; set; }
        public string method { get; set; } = "";
        public string? book { get; set; }
        public ReadingAction? action { get; set; }
        public Dictionary<string, string>? settings { get; set; }
    }

    internal sealed class ReaderWindow : Form
    {
        private const string Host = "reader.jianye.test";
        private const string Origin = "https://" + Host;
        private const string BookOrigin = "https://books.jianye.test";
        private const string BookHeaders = "Access-Control-Allow-Origin: " + Origin + "\r\nCache-Control: no-store";
        private readonly Library library;
        private readonly string renderer;
        private readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill };
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        private readonly Timer timer = new Timer { Interval = 15_000 };
        private readonly NotifyIcon notification = new NotifyIcon { Text = "简页" };
        private readonly System.Threading.SemaphoreSlim commands = new System.Threading.SemaphoreSlim(1);
        private Rectangle windowBounds;
        private bool fullscreen;
        private int activeRequests;
        private bool closeRequested;
        private DateTime lastReminder = DateTime.MinValue;

        public ReaderWindow(Library library, string renderer)
        {
            this.library = library;
            this.renderer = renderer;
            Text = "简页";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            BackColor = Color.FromArgb(245, 247, 252);
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(1360, 920);
            MinimumSize = new Size(640, 480);
            Controls.Add(web);
            timer.Tick += CheckReminder;
            notification.Icon = Icon;
            notification.BalloonTipClicked += (_, __) =>
            {
                if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                Activate();
            };
            Shown += Initialize;
            FormClosing += (_, eventArgs) =>
            {
                if (activeRequests == 0) return;
                closeRequested = true;
                eventArgs.Cancel = true;
            };
        }

        private async void Initialize(object sender, EventArgs eventArgs)
        {
            if (Environment.GetEnvironmentVariable("JIANYE_WINDOWED") != "1") ToggleFullscreen();
            try
            {
                var loader = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "runtimes", "win-x64", "native");
                CoreWebView2Environment.SetLoaderDllFolderPath(loader);
                Program.Report("Available WebView2 runtime " + CoreWebView2Environment.GetAvailableBrowserVersionString());
                var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "JianyeReader", "WebView2");
                var browserArguments = Environment.GetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS");
                var options = string.IsNullOrWhiteSpace(browserArguments) ? null : new CoreWebView2EnvironmentOptions(browserArguments);
                var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: profile, options: options);
                Program.Report("WebView2 environment created");
                await web.EnsureCoreWebView2Async(environment);
                Program.Report("WebView2 window initialized");
                var core = web.CoreWebView2;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.IsGeneralAutofillEnabled = false;
                core.Settings.IsPasswordAutosaveEnabled = false;
                core.SetVirtualHostNameToFolderMapping(Host, renderer, CoreWebView2HostResourceAccessKind.DenyCors);
                core.NavigationStarting += (_, args) =>
                {
                    if (args.Uri != Origin + "/index.html") args.Cancel = true;
                };
                core.NewWindowRequested += (_, args) => args.Handled = true;
                core.PermissionRequested += (_, args) => args.State = CoreWebView2PermissionState.Deny;
                // A virtual-host folder mapping takes precedence over resource handlers on that host.
                core.AddWebResourceRequestedFilter(BookOrigin + "/*", CoreWebView2WebResourceContext.All,
                    CoreWebView2WebResourceRequestSourceKinds.All);
                core.WebResourceRequested += ReadBook;
                core.WebMessageReceived += Receive;
                core.NavigationCompleted += (_, args) => Program.Report(args.IsSuccess ? "Reader interface loaded" :
                    "Reader interface failed to load (" + args.WebErrorStatus + ")");
                core.Navigate(Origin + "/index.html");
                timer.Start();
            }
            catch (WebView2RuntimeNotFoundException error)
            {
                Program.Report(error.ToString());
                MessageBox.Show(this, "此 Windows 缺少系统 WebView2 组件。请通过 Windows 更新恢复组件后再打开简页。",
                    "无法打开简页", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
            catch (Exception error)
            {
                Program.Report(error.ToString());
                MessageBox.Show(this, error.Message, "无法打开简页", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        }

        private void ToggleFullscreen()
        {
            if (fullscreen)
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                Bounds = windowBounds;
            }
            else
            {
                var screen = Screen.FromControl(this);
                windowBounds = Bounds;
                WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.None;
                Bounds = screen.Bounds;
            }
            fullscreen = !fullscreen;
        }

        private async void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs eventArgs)
        {
            if (eventArgs.Source != Origin + "/index.html" || closeRequested) return;
            var request = json.Deserialize<Request>(eventArgs.WebMessageAsJson);
            if (request == null) return;
            activeRequests++;
            await commands.WaitAsync();
            try
            {
                var value = await Dispatch(request);
                web.CoreWebView2.PostWebMessageAsJson(json.Serialize(new { request.id, value }));
            }
            catch (Exception error)
            {
                web.CoreWebView2.PostWebMessageAsJson(json.Serialize(new { request.id, error = error.Message }));
            }
            finally
            {
                commands.Release();
                activeRequests--;
                if (closeRequested && activeRequests == 0) Close();
            }
        }

        private async Task<object?> Dispatch(Request request)
        {
            var book = request.book ?? "";
            switch (request.method)
            {
                case "list": return library.Snapshot();
                case "import": return await ImportBooks();
                case "folder":
                    Process.Start(new ProcessStartInfo(library.DirectoryPath) { UseShellExecute = true })?.Dispose();
                    return null;
                case "info": return await Task.Run(() => new { size = library.Size(book) });
                case "reading": return await Task.Run(() => library.UpdateReading(book,
                    request.action ?? throw new ArgumentException("无效的阅读操作。")));
                case "settings": return await Task.Run(() => library.SaveSettings(
                    request.settings ?? throw new ArgumentException("无效的设置。")));
                case "fullscreen": ToggleFullscreen(); return null;
                case "quit": closeRequested = true; return null;
                default: throw new ArgumentException("操作无效。");
            }
        }

        private async Task<object> ImportBooks()
        {
            using (var selection = new OpenFileDialog
            {
                Title = "导入书籍", Filter = "电子书 (*.pdf;*.epub;*.txt)|*.pdf;*.epub;*.txt",
                Multiselect = true, CheckFileExists = true, RestoreDirectory = true
            })
            {
                var imported = new List<object>();
                var errors = new List<object>();
                if (selection.ShowDialog(this) == DialogResult.OK)
                {
                    var files = selection.FileNames;
                    await Task.Run(() =>
                    {
                        foreach (var path in files)
                        {
                            try { imported.Add(library.Import(path)); }
                            catch (Exception error) { errors.Add(new { name = Path.GetFileName(path), message = error.Message }); }
                        }
                    });
                }
                return new { imported, errors, snapshot = library.Snapshot() };
            }
        }

        private async void ReadBook(object sender, CoreWebView2WebResourceRequestedEventArgs eventArgs)
        {
            var core = web.CoreWebView2;
            var uri = new Uri(eventArgs.Request.Uri);
            var parameters = uri.Query.TrimStart('?').Split('&');
            if (eventArgs.Request.Method != "GET" || parameters.Length != 2 ||
                !parameters[0].StartsWith("start=", StringComparison.Ordinal) ||
                !parameters[1].StartsWith("end=", StringComparison.Ordinal) ||
                !long.TryParse(parameters[0].Substring(6), NumberStyles.None, CultureInfo.InvariantCulture, out var start) ||
                !long.TryParse(parameters[1].Substring(4), NumberStyles.None, CultureInfo.InvariantCulture, out var end))
            {
                eventArgs.Response = core.Environment.CreateWebResourceResponse(null, 400, "Bad Request", BookHeaders);
                return;
            }
            var id = uri.AbsolutePath.Substring(1);
            using (eventArgs.GetDeferral())
            {
                try
                {
                    var contents = await Task.Run(() => library.Read(id, start, end));
                    eventArgs.Response = core.Environment.CreateWebResourceResponse(contents, 200, "OK",
                        BookHeaders + "\r\nContent-Type: application/octet-stream\r\nContent-Length: " + contents.Length);
                }
                catch (Exception)
                {
                    eventArgs.Response = core.Environment.CreateWebResourceResponse(null, 404, "File unavailable", BookHeaders);
                }
            }
        }

        private void CheckReminder(object sender, EventArgs args)
        {
            var time = library.ReminderTime;
            var now = DateTime.Now;
            if (time.Length == 0 && notification.Visible) notification.Visible = false;
            if (time != now.ToString("HH:mm", CultureInfo.InvariantCulture) || lastReminder.Date == now.Date) return;
            lastReminder = now.Date;
            notification.Visible = true;
            notification.ShowBalloonTip(5000, "简页", "到阅读时间了。打开简页继续读。", ToolTipIcon.None);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                timer.Dispose();
                notification.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
