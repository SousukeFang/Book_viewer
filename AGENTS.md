# 简页

面向 Windows 11 的全屏本地阅读器。应用支持 PDF、可重排 EPUB 和 TXT，生产书库位于安装目录的 `Library`。

- 需求、安装和快捷键见 [README](README.md) 和[使用帮助](docs/help.md)。
- 进程边界、阅读位置和渲染见[架构文档](docs/architecture.md)。
- 开发、测试、NSIS 打包及主分支发布见[开发文档](docs/development.md)。
- WinForms 原生外壳和书库位于 `src/host`，界面与阅读引擎位于 `src/renderer`。
- 保持电子书和书库索引在本地。改变持久化结构时处理旧数据，升级和卸载时保留 `Library`。

维护者直接在 `main` 开发和发布。提交前运行 `npm test` 和 `npm run build`。涉及 Windows 或 HDR 行为时记录实际验证环境。
