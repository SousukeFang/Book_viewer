using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace Jianye
{
    // These DTOs keep their JSON property names for on-disk and renderer compatibility.
    internal sealed class Book
    {
        public string id { get; set; } = "";
        public string title { get; set; } = "";
        public string format { get; set; } = "";
        public string? author { get; set; }
        public long addedAt { get; set; }
        public string? hash { get; set; }
        public object Public() => new { id, title, format, author, addedAt };
    }

    internal sealed class Settings
    {
        public string theme { get; set; } = "system";
        public string hdr { get; set; } = "auto";
        public string layout { get; set; } = "auto";
        public string turn { get; set; } = "curl";
        public string libraryView { get; set; } = "grid";
        public string reminder { get; set; } = "";
    }

    internal sealed class Locator
    {
        public int chapter { get; set; }
        public int offset { get; set; }
        [ScriptIgnore] public bool IsValid => chapter >= 0 && offset >= 0;
        public bool Matches(Locator? other) => other != null && chapter == other.chapter && offset == other.offset;
    }

    internal sealed class Bookmark
    {
        public string id { get; set; } = "";
        public string label { get; set; } = "";
        public Locator locator { get; set; } = new Locator();
    }

    internal sealed class Reading
    {
        public Locator? locator { get; set; }
        public double progress { get; set; }
        public long openedAt { get; set; }
        public List<Bookmark> bookmarks { get; set; } = new List<Bookmark>();
    }

    internal sealed class ReadingAction
    {
        public string kind { get; set; } = "";
        public string? id { get; set; }
        public Locator? locator { get; set; }
        public double? progress { get; set; }
        public string? label { get; set; }
    }

    internal sealed class Index
    {
        public int version { get; set; } = 1;
        public List<Book> books { get; set; } = new List<Book>();
        public Dictionary<string, Reading> reading { get; set; } = new Dictionary<string, Reading>();
        public Settings settings { get; set; } = new Settings();
    }

    internal sealed class Library
    {
        private static readonly Book Guide = new Book
        {
            id = "guide", title = "在简页读书", format = "pdf", author = "简页使用指南"
        };
        private static readonly Dictionary<string, long> Limits = new Dictionary<string, long>
        {
            ["pdf"] = 2L * 1024 * 1024 * 1024,
            ["epub"] = 96L * 1024 * 1024,
            ["txt"] = 12L * 1024 * 1024
        };

        private readonly object gate = new object();
        private readonly string indexPath;
        private readonly string booksPath;
        private readonly string guidePath;
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        private Index state;
        public string DirectoryPath { get; }

        public Library(string directory, string guide)
        {
            DirectoryPath = directory;
            guidePath = guide;
            booksPath = Path.Combine(directory, "Books");
            indexPath = Path.Combine(directory, "library.json");
            Directory.CreateDirectory(booksPath);
            if (!File.Exists(indexPath))
            {
                state = new Index();
                Write(state);
                return;
            }
            state = json.Deserialize<Index>(File.ReadAllText(indexPath));
            if (state == null || state.version != 1 || state.books == null || state.reading == null || state.settings == null)
                throw new InvalidDataException("无法读取书库索引，请检查 Library/library.json。");
        }

        private void Write(Index next)
        {
            var temporary = Path.Combine(DirectoryPath, ".library-" + Guid.NewGuid() + ".tmp");
            try
            {
                using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    var bytes = Encoding.UTF8.GetBytes(json.Serialize(next));
                    stream.Write(bytes, 0, bytes.Length);
                    stream.Flush(true);
                }
                if (File.Exists(indexPath)) File.Replace(temporary, indexPath, null);
                else File.Move(temporary, indexPath);
            }
            finally
            {
                if (File.Exists(temporary)) File.Delete(temporary);
            }
        }

        private Index Copy() => json.Deserialize<Index>(json.Serialize(state));
        private long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

        public object Snapshot()
        {
            lock (gate) return new
            {
                directory = DirectoryPath,
                books = state.books.Select(book => book.Public()).Concat(new[] { Guide.Public() }).ToArray(),
                reading = state.reading,
                settings = state.settings
            };
        }

        private string BookFile(Book book)
        {
            if (!Guid.TryParseExact(book.id, "D", out _) || !Limits.ContainsKey(book.format))
                throw new InvalidDataException("书籍记录无效。");
            return Path.Combine(booksPath, book.id + "." + book.format);
        }

        private string BookPath(string id)
        {
            if (id == Guide.id) return guidePath;
            lock (gate)
            {
                var book = state.books.Find(entry => entry.id == id);
                if (book == null) throw new FileNotFoundException("书库中找不到这本书。");
                return BookFile(book);
            }
        }

        public long Size(string id) => new FileInfo(BookPath(id)).Length;

        public Stream Read(string id, long start, long end)
        {
            if (start < 0 || end <= start || end - start > 2 * 1024 * 1024)
                throw new InvalidDataException("无效的读取范围。");
            using (var file = File.OpenRead(BookPath(id)))
            {
                if (end > file.Length) throw new IOException("读取时书籍文件已发生变化。");
                file.Seek(start, SeekOrigin.Begin);
                var bytes = new byte[(int)(end - start)];
                var sent = 0;
                while (sent < bytes.Length)
                {
                    var count = file.Read(bytes, sent, bytes.Length - sent);
                    if (count == 0) throw new EndOfStreamException();
                    sent += count;
                }
                return new MemoryStream(bytes, false);
            }
        }

        public object Import(string source)
        {
            var format = Path.GetExtension(source).TrimStart('.').ToLowerInvariant();
            if (!Limits.TryGetValue(format, out var maximum))
                throw new InvalidDataException("文件格式不受支持。");
            var id = Guid.NewGuid().ToString();
            var temporary = Path.Combine(booksPath, "." + id + ".import");
            string fingerprint;
            try
            {
                using (var input = File.OpenRead(source))
                using (var output = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                using (var sha = SHA256.Create())
                {
                    if (input.Length == 0 || input.Length > maximum)
                        throw new InvalidDataException("文件为空或超过导入大小上限。");
                    var buffer = new byte[128 * 1024];
                    long copied = 0;
                    int count;
                    while ((count = input.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        copied += count;
                        if (copied > maximum) throw new InvalidDataException("文件超过导入大小上限。");
                        sha.TransformBlock(buffer, 0, count, buffer, 0);
                        output.Write(buffer, 0, count);
                    }
                    sha.TransformFinalBlock(Array.Empty<byte>(), 0, 0);
                    fingerprint = BitConverter.ToString(sha.Hash).Replace("-", "").ToLowerInvariant();
                    output.Flush(true);
                }

                lock (gate)
                {
                    var existing = state.books.Find(book => book.hash == fingerprint && book.format == format);
                    if (existing != null)
                    {
                        var oldFile = BookFile(existing);
                        var duplicate = File.Exists(oldFile);
                        if (!duplicate) File.Move(temporary, oldFile);
                        return new { book = existing.Public(), duplicate };
                    }

                    var title = Path.GetFileNameWithoutExtension(source).Trim();
                    var item = new Book
                    {
                        id = id, title = title.Length == 0 ? "未命名" : title, format = format,
                        hash = fingerprint, addedAt = Now()
                    };
                    var next = Copy();
                    next.books.Insert(0, item);
                    var destination = BookFile(item);
                    File.Move(temporary, destination);
                    try { Write(next); }
                    catch { File.Delete(destination); throw; }
                    state = next;
                    return new { book = item.Public(), duplicate = false };
                }
            }
            finally
            {
                if (File.Exists(temporary)) File.Delete(temporary);
            }
        }

        public Reading UpdateReading(string id, ReadingAction action)
        {
            lock (gate)
            {
                BookPath(id);
                var next = Copy();
                if (!next.reading.TryGetValue(id, out var entry))
                {
                    entry = new Reading();
                    next.reading[id] = entry;
                }
                var position = action.locator;
                if (action.kind == "position" && position != null && position.IsValid &&
                    action.progress.HasValue && !double.IsNaN(action.progress.Value) && !double.IsInfinity(action.progress.Value))
                {
                    entry.locator = position;
                    entry.progress = Math.Min(100, Math.Max(0, action.progress.Value));
                    entry.openedAt = Now();
                }
                else if (action.kind == "add" && position != null && position.IsValid && action.label != null)
                {
                    if (!entry.bookmarks.Any(mark => mark.locator.Matches(position)))
                        entry.bookmarks.Insert(0, new Bookmark
                        {
                            id = Guid.NewGuid().ToString(),
                            locator = position,
                            label = action.label.Substring(0, Math.Min(action.label.Length, 160))
                        });
                }
                else if (action.kind == "remove") entry.bookmarks.RemoveAll(mark => mark.id == action.id);
                else throw new ArgumentException("无效的阅读操作。");

                Write(next);
                state = next;
                return entry;
            }
        }

        public Settings SaveSettings(Dictionary<string, string> values)
        {
            lock (gate)
            {
                var next = Copy();
                if (values.TryGetValue("theme", out var theme) && (theme == "system" || theme == "dark" || theme == "light"))
                    next.settings.theme = theme;
                if (values.TryGetValue("hdr", out var hdr) && (hdr == "auto" || hdr == "off"))
                    next.settings.hdr = hdr;
                if (values.TryGetValue("layout", out var layout) && (layout == "auto" || layout == "single" || layout == "spread"))
                    next.settings.layout = layout;
                if (values.TryGetValue("turn", out var turn) && (turn == "curl" || turn == "slide" || turn == "fade" || turn == "instant"))
                    next.settings.turn = turn;
                if (values.TryGetValue("libraryView", out var view) && (view == "grid" || view == "list"))
                    next.settings.libraryView = view;
                if (values.TryGetValue("reminder", out var time) &&
                    (time.Length == 0 || System.Text.RegularExpressions.Regex.IsMatch(time, @"\A(?:[01]\d|2[0-3]):[0-5]\d\z")))
                    next.settings.reminder = time;
                Write(next);
                state = next;
                return next.settings;
            }
        }

        public string ReminderTime
        {
            get { lock (gate) return state.settings.reminder; }
        }
    }
}
