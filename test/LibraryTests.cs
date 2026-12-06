using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Jianye;

internal static class LibraryTests
{
    private static void Check(bool condition, string detail)
    {
        if (!condition) throw new Exception(detail);
    }

    private static void Main()
    {
        var root = Path.Combine(Path.GetTempPath(), "jianye-test-" + Guid.NewGuid());
        var directory = Path.Combine(root, "Library");
        var guide = Path.Combine(root, "guide.pdf");
        try
        {
            var library = new Library(directory, guide);
            var novel = Path.Combine(root, "小说.txt");
            var duplicate = Path.Combine(root, "复制品.txt");
            File.WriteAllText(novel, "本地阅读", new UTF8Encoding(false));
            File.Copy(novel, duplicate);
            library.Import(novel);
            library.Import(duplicate);
            var serializer = new JavaScriptSerializer();
            Index IndexFile() => serializer.Deserialize<Index>(File.ReadAllText(Path.Combine(directory, "library.json")));
            var imported = IndexFile().books.Single();
            Check(imported.title == "小说", "Deduplicate by content");
            File.Delete(Path.Combine(directory, "Books", imported.id + ".txt"));
            library.Import(duplicate);
            Check(IndexFile().books.Single().id == imported.id, "Restore missing copy under its existing ID");
            using (var read = new StreamReader(library.Read(imported.id, 0, 6), Encoding.UTF8))
                Check(read.ReadToEnd() == "本地", "Read bounded range");

            Parallel.Invoke(
                () => library.UpdateReading(imported.id, new ReadingAction
                {
                    kind = "position", locator = new Locator { chapter = 0, offset = 2 }, progress = 55
                }),
                () => library.UpdateReading(imported.id, new ReadingAction
                {
                    kind = "add", locator = new Locator { chapter = 0, offset = 1 }, label = "测试书签"
                }),
                () => library.SaveSettings(new Dictionary<string, string> { ["theme"] = "dark", ["reminder"] = "19:30" }));
            var restarted = new Library(directory, guide);
            var index = IndexFile();
            Check(index.reading[imported.id].locator?.offset == 2, "Persist position across restart");
            Check(index.reading[imported.id].bookmarks.Single().locator.offset == 1, "Keep bookmark with concurrent position update");
            Check(index.settings.theme == "dark" && restarted.ReminderTime == "19:30", "Persist settings");
            Console.WriteLine("Library import, bounded reads, deduplication, concurrent saves and restart passed.");
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, true);
        }
    }
}
