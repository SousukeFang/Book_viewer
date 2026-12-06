# 开发与发布

## 开发

准备 Windows 11、Node.js 24、npm 和 .NET SDK 8。SDK 只用于开发构建，用户端使用 Windows 11 自带的 .NET Framework 和 WebView2。

```bash
npm ci
npm start
```

`JIANYE_WINDOWED=1` 可以在窗口模式下启动。用 `JIANYE_LIBRARY` 指向一个独立测试书库。应用打包后默认全屏，图书和阅读进度写到安装目录内的 `Library`。

原生文件、权限和 Windows 调用留在 `src/host`。阅读引擎通过 `DocumentReader` 接入界面。图书存储结构变更需兼容旧索引。面向用户的界面和帮助使用简体中文。

```bash
npm run build
npm test
```

`npm test` 在 Windows 运行书库持久化测试，在其他系统只编译测试。随附指南和图标可用 `python packaging/create-art.py` 重新生成，需要 Pillow 和 ReportLab。

## 打包 Windows x64 安装程序

准备 NSIS 3.11，并把 `makensis` 加到 PATH，或把环境变量 `MAKENSIS` 指向该程序。解压 [NSIS 插件资源 3.4.1](https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis-resources-3.4.1/nsis-resources-3.4.1.7z)，SHA-256 为 `593a9a92ef958321293ac6a2ee61e64bf1bd543142a5bd6b3d310709cc924103`。将 `JIANYE_NSIS_PLUGINS` 指向解压后的 `plugins/x86-unicode`，供 NSIS 给 Windows 快捷方式设置应用标识。

```powershell
$env:MAKENSIS = 'C:\Program Files (x86)\NSIS\makensis.exe'
$env:JIANYE_NSIS_PLUGINS = 'C:\Tools\nsis-resources\plugins\x86-unicode'
npm ci
npm run dist:win
```

构建生成 `release/Jianye-Reader-<版本>-win-x64-Setup.exe` 和它的 `.sha256` 校验文件。打包脚本按清单保留原生主程序、WebView2 SDK 桥接库和阅读资源，可执行的系统 WebView2、编译符号和开发测试工具不进包。卸载时删除应用文件，保留用户的 `Library`。

## 发布

在 `main` 更新 `package.json`、锁文件、`src/host/Jianye.csproj` 和 README 下载链接。在 `docs/releases/v<版本>.md` 准备发布说明。直接 push `main`，运行 `Windows Release` 工作流并填写版本号。

工作流在 Linux runner 上交叉打包，并在 Windows runner 上检查自选目录、覆盖升级、原生窗口中的双页 PDF、跨进程恢复的进度和书签、卸载后书库保留以及校验值，然后上传 Release 的两个文件。在目标设备检查 Windows 通知和真实 HDR 输出。
