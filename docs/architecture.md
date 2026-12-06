# 架构

简页的 Windows 外壳使用 WinForms 和 Windows 11 内置的 .NET Framework。界面由系统共享的 WebView2 显示，使用 TypeScript、Vite 与原生 DOM。安装包只包含简页可执行文件、WebView2 的 SDK 桥接文件和阅读资源。PDF.js 在独立 Worker 中解析 PDF。

```mermaid
flowchart LR
    UI[书库和阅读界面] --> Bridge[WebView2 消息与分段读取]
    Bridge --> Host[WinForms 主程序]
    Host --> Library[安装目录 Library]
    UI --> PDF[PDF.js Worker]
    UI --> Text[EPUB 与 TXT 分页]
    PDF --> GPU[SDR 或 WebGPU HDR 书页]
```

## 原生外壳与数据

- [src/host/ReaderWindow.cs](../src/host/ReaderWindow.cs) 管理全屏窗口、文件选择、系统通知和本地资源。界面资源通过 WebView2 映射到 `https://reader.jianye.test`。窗口只允许加载应用界面。
- [src/renderer/bridge.ts](../src/renderer/bridge.ts) 将读书操作发给主程序。图书读取通过 WebView2 本地资源处理器限长分段传输二进制，只有应用界面可读取响应。文件路径由主程序解析。
- [src/host/Library.cs](../src/host/Library.cs) 管理索引和图书副本。图书文件使用 UUID 命名，按内容哈希去重。索引写入采用同目录临时文件替换，保留版本字段。
- 正式版将 `Library` 存在可执行文件旁。开发版默认使用 `.local-library`。WebView2 共用系统引擎，其应用缓存留在当前账户的本地 AppData。

## 阅读和显示

- [src/renderer/model.ts](../src/renderer/model.ts) 定义阅读引擎契约。PDF 位置使用零基页码，EPUB 和 TXT 使用章节索引加文字偏移。
- [src/renderer/pdf.ts](../src/renderer/pdf.ts) 按需读取 PDF 文件，使用 Worker 解码，按窗口的实际像素密度渲染。可见页并行准备，并预热下一跨页。页面缓存同时限制页数和总像素数。
- [src/renderer/reflow.ts](../src/renderer/reflow.ts) 按 EPUB 的 spine 顺序解析章节，使用本地文字位置重新分页。界面只显示提取的文字和位图。
- [src/renderer/hdr.ts](../src/renderer/hdr.ts) 在高动态范围显示器和可用 GPU 上使用 `rgba16float` 画布与 `extended` 色调映射。GPU 出错时自动回退 SDR。输入为 PDF.js 的 SDR 栅格，原始 HDR 图像解码尚未实现。
- [src/renderer/app.ts](../src/renderer/app.ts) 实现书库、阅读控制和边缘显示。系统主题、HDR 信号和尺寸变化会刷新书页。

- [motion.ts](../src/renderer/motion.ts) 按圆柱卷纸几何投影轻量条带，实现双向卷页。纸面纹理按需生成并在翻动结束后释放。开合书和其他转场通过 Web Animations 实现。
- [covers.ts](../src/renderer/covers.ts) 按可见性排队渲染 PDF 首页封面，内存缓存有上限。书名根据卡片的实际可用宽度测量。

新增图书格式时，在原生书库中声明格式、导入筛选及大小限制，再实现 `DocumentReader`，最后更新界面和文档。
