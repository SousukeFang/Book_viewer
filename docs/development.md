# 开发与发布

## 开发

安装 Node.js 24 与 npm。克隆仓库后安装依赖并启动 Electron。

```bash
npm ci
npm start
```

可设置 `JIANYE_WINDOWED=1` 以窗口模式启动开发版。可设置 `JIANYE_LIBRARY` 指向独立测试书库。应用发布后会使用安装目录中的 `Library`，并默认全屏。

变更时把持久化、文件权限和 Windows 原生调用留在主进程。阅读格式通过统一接口接入，窗口尺寸与主题的变化由阅读界面处理。面向用户的界面和帮助使用简体中文。运行以下命令检查修改。

```bash
npm test
npm run build
```

随附指南和图标可以用 `python packaging/create-art.py` 重新生成，需要 Pillow 和 ReportLab。

## 打包 Windows x64 安装程序

安装 NSIS 3.11 或更新的 3.x 版本，并将 `makensis` 放进 PATH，或把环境变量 `MAKENSIS` 指向它。下载并解压 [electron-builder NSIS 插件资源 3.4.1](https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis-resources-3.4.1/nsis-resources-3.4.1.7z)。它的 SHA-256 是 `593a9a92ef958321293ac6a2ee61e64bf1bd543142a5bd6b3d310709cc924103`。将 `JIANYE_NSIS_PLUGINS` 指向其中含 `WinShell.dll` 的 `plugins/x86-unicode` 目录。该插件给 Windows 快捷方式设置通知身份。

在 PowerShell 中运行以下命令，按实际路径调整环境变量。

```powershell
$env:MAKENSIS = 'C:\Program Files (x86)\NSIS\makensis.exe'
$env:JIANYE_NSIS_PLUGINS = 'C:\Tools\nsis-resources\plugins\x86-unicode'
npm ci
npm run dist:win
```

构建生成 `release/Jianye-Reader-<版本>-win-x64-Setup.exe` 和配套 `.sha256` 校验文件。安装和卸载清单由 Windows 包的实际文件生成，不递归删除用户书库。发布包可以在 Linux 生成，Windows 安装、通知和实际 HDR 输出需要在相应系统及硬件上验收。

若 Electron 下载环境只支持代理，可从 Electron Releases 下载对应 Windows x64 ZIP，核对官方 SHA-256 后传给 `electron-builder --win --x64 --dir --publish never --config.electronDist=<完整ZIP路径>`。前端先运行 `npm run build`，打包目录生成后运行 `node scripts/build-installer.mjs`。

## 发布

在 `main` 更新 `package.json`、锁文件、README 下载链接和发布说明。提交前核对安装包版本和 SHA-256，确认书库、PDF 与 EPUB 能打开、双页可翻动、书签在重启后保留。可用的 Windows 测试机上再检查自定义目录、升级和卸载保留书库、系统主题、通知及 HDR。

直接 push `main`，从已推送的提交创建 `v<版本>` Release，并上传安装包和校验文件。发布后访问下载地址复核文件大小与校验值。

也可以调用仓库的 `Windows Release` 工作流，从 `main` 构建指定版本。在 `docs/releases/v<版本>.md` 准备发布说明。工作流在 GitHub 的 Windows runner 上检查自定义安装路径和卸载后的书库保留情况，随后创建 Release。
