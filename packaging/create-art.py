"""Regenerate the included guide and application icon with Pillow and ReportLab."""
from pathlib import Path

from PIL import Image, ImageDraw
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[1]
pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
paper = canvas.Canvas(str(ROOT / "assets/guide.pdf"), pagesize=(540, 740), invariant=True)
paper.setTitle("在简页读书")
paper.setAuthor("简页")

pages = [
    ("在简页读书", "双页、书签和专注阅读", (
        "这是随应用附带的使用指南。",
        "用方向键翻页，或把鼠标移到屏幕的上边缘和下边缘。",
    )),
    ("从书库开始", "导入并阅读你的第一本书", (
        "点击导入书籍，选择 PDF、EPUB 或 TXT。",
        "简页会在安装目录中保留一份副本。你可以在书库里搜索书名或按格式筛选。",
        "点击一本书即可开始阅读。有进度的书会从上次的位置接着打开。",
    )),
    ("阅读与翻页", "把操作留在屏幕边缘", (
        "用左、右方向键或 Page Up、Page Down 翻页。空格向后翻，Shift + 空格向前翻。",
        "把鼠标移到屏幕上方，可以返回书库、管理书签或打开设置。",
        "把鼠标移到屏幕下方，可以查看进度和翻页。按 Esc 回到书库。",
    )),
    ("留一个书签", "给想重读的地方做个记号", (
        "按 B 为当前书页添加或移除书签。按 M 打开书签列表。",
        "点选一个书签即可跳转。即使关闭简页，书签和阅读进度也会保留。",
        "你可以备份安装目录中的 Library 文件夹，同时保留书籍和阅读状态。",
    )),
    ("显示与主题", "让书页适应你的屏幕", (
        "在设置中切换单页或双页，也可以让简页随窗口宽度自动选择。",
        "在浅色主题中，支持 HDR 的 Windows 显示器可以增强 PDF 的高光。",
        "夜间模式会降低纸面亮度。选择跟随系统，即可沿用 Windows 的显示主题。",
    )),
    ("下次接着读", "设置你的阅读时间", (
        "在设置中打开每日阅读提醒，并选择时间。简页运行时会按本机时间发送通知。",
        "按 Ctrl + Q 退出应用。下次打开，在书库顶部点击继续阅读。",
    )),
]

def draw_text(text, x, y, size, color="#19263a"):
    paper.setFont("STSong-Light", size)
    paper.setFillColor(HexColor(color))
    paper.drawString(x, y, text)

for index, (title, subtitle, lines) in enumerate(pages):
    paper.setFillColor(HexColor("#f8faff"))
    paper.rect(0, 0, 540, 740, fill=1, stroke=0)
    paper.setFillColor(HexColor("#e5edff"))
    paper.roundRect(36, 499, 468, 202, 25, fill=1, stroke=0)
    paper.setStrokeColor(HexColor("#a8bee9"))
    for step in range(3):
        dx = step * 15
        paper.arc(348 + dx, 534, 476 + dx, 658, startAng=35, extent=270)
    draw_text(title, 61, 612, 41, "#213e70")
    draw_text(subtitle, 64, 569, 18, "#405983")
    top = 444
    for line in lines:
        remaining = line
        while remaining:
            end = len(remaining)
            while pdfmetrics.stringWidth(remaining[:end], "STSong-Light", 17) > 398:
                end -= 1
            if end < len(remaining) and remaining[end] in "。，、；：！？）》" and end > 1:
                end -= 1
            draw_text(remaining[:end], 64, top, 17)
            remaining = remaining[end:]
            top -= 30
        top -= 26
    paper.setStrokeColor(HexColor("#d6e1f2"))
    paper.line(64, 87, 476, 87)
    draw_text("简页使用指南", 64, 58, 12, "#405983")
    draw_text(str(index + 1), 460, 58, 12, "#405983")
    paper.showPage()
paper.save()

icon = Image.new("RGBA", (512, 512))
draw = ImageDraw.Draw(icon)
draw.rounded_rectangle((20, 20, 492, 492), radius=112, fill="#2757a9")
draw.polygon([(104, 148), (214, 148), (256, 176), (298, 148), (408, 148),
              (408, 334), (304, 334), (256, 365), (208, 334), (104, 334)], fill="#edf4ff")
draw.line((256, 182, 256, 350), fill="#7095d0", width=10)
for x in (133, 284):
    for y in (218, 252, 286):
        draw.rounded_rectangle((x, y, x + 90, y + 9), radius=4, fill="#7198d7")
icon.resize((256, 256), Image.Resampling.LANCZOS).save(ROOT / "assets/app-icon.png")
icon.resize((256, 256), Image.Resampling.LANCZOS).save(
    ROOT / "packaging/jianye.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
