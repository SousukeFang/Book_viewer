# 架构

简页使用 Electron 作为 Windows 应用外壳，界面用 TypeScript、Vite 与原生 DOM。PDF.js 在独立 Worker 中解析 PDF。Windows 安装包由 NSIS 生成。

```mermaid
flowchart LR
    UI[书库和阅读界面] --> Bridge[Sandbox preload]
    Bridge --> Main[Electron 主进程]
    Main --> Store[安装目录 Library]
    UI --> PDF[PDF.js Worker]
    UI --> Text[EPUB 与 TXT 分页]
    PDF --> GPU[SDR 或 WebGPU HDR 书页]
```

## 进程与数据

- [src/main/index.cjs](../src/main/index.cjs) 建立全屏窗口、处理文件选择与 Windows 通知。渲染页面由只读的 `jianye://app` 协议提供。IPC 校验当前窗口、顶层框架及 URL。
- [src/main/preload.cjs](../src/main/preload.cjs) 是隔离的最小 IPC 接口。渲染器可以按图书 ID 读取有限长度的字节，文件路径只由主进程解析。
- [src/main/library.cjs](../src/main/library.cjs) 管理索引和图书副本。图书文件使用 UUID 命名，按内容哈希去重。串行队列避免进度和书签并发覆盖，索引通过同目录内的临时文件替换。索引包含 `version`，扩展字段时需要考虑向后兼容。
- Windows 正式版将 `Library` 存在可执行文件旁。开发版使用 `.local-library`，也可用 `JIANYE_LIBRARY` 指定隔离的测试目录。

## 阅读和显示

- [src/renderer/model.ts](../src/renderer/model.ts) 定义阅读器契约。每个引擎根据文字位置与窗口尺寸返回当前书页、可前进和后退的位置以及阅读进度。PDF 位置是零基页码，EPUB 和 TXT 位置是章节索引加文字偏移。
- [src/renderer/pdf.ts](../src/renderer/pdf.ts) 按需读取 PDF 字节，在 Worker 中解码书页，按屏幕像素密度调整栅格尺寸，缓存最近访问的页并预热下一跨页。
- [src/renderer/reflow.ts](../src/renderer/reflow.ts) 按 EPUB spine 顺序解析本地章节，用自己的排版与文字位置分页。只将提取后的文本和位图放入界面。
- [src/renderer/hdr.ts](../src/renderer/hdr.ts) 在高动态范围显示和可用 GPU 上生成 `rgba16float` WebGPU 画布，设置 `extended` 色调映射并提升高光。GPU 初始化失败时回退到 SDR。PDF.js 的输入栅格保留 SDR 特性，未来若要保留原始 HDR 图像信息，需要扩展解码与颜色管理。
- [src/renderer/app.ts](../src/renderer/app.ts) 实现书库、阅读控制、边缘显示和 3D 翻页。系统主题、HDR 信号和尺寸变化会触发书页刷新。

新增格式时先扩展主进程的文件类型与大小限制，然后实现 `DocumentReader`，最后接入书库与帮助文档。当前第一版采用本地索引，无同步服务。
