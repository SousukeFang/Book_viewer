# 简页

简页是 Windows 11 上的本地电子书阅读器。双击即进入全屏书库，适合在 27 寸 2K 显示器上双页阅读。书籍、书签和阅读进度都保存在所选安装目录内。简页使用 Windows 11 自带的 .NET Framework 和共享 WebView2，安装包不内置或下载浏览器。

[下载简页 v0.2.2 · Windows 11 x64 安装包](https://github.com/SousukeFang/Book_viewer/releases/download/v0.2.2/Jianye-Reader-0.2.2-win-x64-Setup.exe) · [发布说明及 SHA-256 校验文件](https://github.com/SousukeFang/Book_viewer/releases/tag/v0.2.2)

## 安装

1. 下载并运行 `Jianye-Reader-0.2.2-win-x64-Setup.exe`。个人发布的安装包未做代码签名，Windows 可能提示发布者未知。可用发布页的 SHA-256 校验下载文件。
2. 已安装简页时，安装包会直接更新原目录并重新打开简页。首次安装时选择当前 Windows 账户可写的目录。
3. 双击桌面上的「简页」，也可以从开始菜单启动。用内置指南试读，或点「导入书籍」选择 PDF、EPUB 或 TXT。

导入会复制原文件到安装目录下的 `Library\Books`。备份或迁移时先关闭简页，再复制整个 `Library` 文件夹。卸载程序保留这个文件夹。

## 开始阅读

- 书库按最近阅读时间排序，支持搜索、筛选和封面／列表切换。PDF 的第一页直接铺满封面预览区。封面视图会为长书名换行，仍放不下时显示首尾。鼠标悬停可查看全名。
- 阅读时鼠标与操作栏自动隐藏。把鼠标移到上缘可返回书库、管理书签或打开设置。把鼠标移到下缘可翻页和查看进度。
- 书页默认等比例贴齐屏幕上下边缘。上方工具栏、`Ctrl` + 滚轮和 `+`／`-` 可缩放。按 `0` 恢复满高。放大后可拖动查看超出视窗的内容。
- 用方向键或 `Page Up`、`Page Down` 翻页，按 `B` 添加或移除书签，按 `M` 查看书签。按 `Esc` 回书库，按 `Ctrl+Q` 退出。
- 设置里可以选择书页卷起、平滑滑动、淡入淡出或直接切换，也可切换单页、双页与显示主题。也可以设定每日提醒时间，简页运行时发送通知。

## HDR 和格式支持

在 Windows「设置 → 系统 → 屏幕 → HDR」中为正在阅读的显示器开启「使用 HDR」，然后在简页设置中选用浅色主题和「PDF HDR 显示 → 自动」。将鼠标移到阅读页上缘检查 `HDR` 或 `SDR` 状态。

HDR 模式将 PDF 的 SDR 栅格高光映射到支持 HDR 的显示器。实际输出取决于 Windows、显示器和显卡驱动。夜间模式保留 PDF 书页原色。书库、阅读背景和 EPUB／TXT 使用深色配色。夜间模式下使用 SDR。简页支持普通 PDF、口令加密 PDF、无 DRM 的可重排 EPUB 和 TXT。[HDR 原理](https://developer.chrome.com/blog/new-in-webgpu-129#hdr_support_with_canvas_tone_mapping_mode)

## 文档与开发

- [使用帮助与故障排查](docs/help.md)
- [架构与扩展点](docs/architecture.md)
- [开发约定与打包发布](docs/development.md)
- [AGENTS.md](AGENTS.md)

开发需要 Windows 11、.NET SDK 8、Node.js 24 和 npm。运行 `npm ci`，再运行 `npm start` 启动开发版。运行 `npm test` 测试书库持久化，运行 `npm run build` 校验类型并构建前端。

<details>
<summary>界面预览</summary>

![简页封面书库](docs/images/library.png)

![简页列表书库](docs/images/library-list.png)

![满高 PDF 双页阅读](docs/images/reader.png)

</details>
