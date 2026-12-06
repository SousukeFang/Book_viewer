const { app, BrowserWindow, dialog, ipcMain, Menu, net, Notification, protocol, shell } = require('electron')
const { dirname, join, resolve, sep } = require('node:path')
const { pathToFileURL } = require('node:url')
const { Library } = require('./library.cjs')

const scheme = 'jianye'
const rendererRoot = join(__dirname, '../../dist/renderer')
const origin = `${scheme}://app`
protocol.registerSchemesAsPrivileged([{
  scheme,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, codeCache: true },
}])

let library
let mainWindow
let reminderTimer
let lastReminder = ''
let closing = false
const startDirectory = process.platform === 'win32' && app.isPackaged
  ? join(dirname(app.getPath('exe')), 'Library')
  : process.env.JIANYE_LIBRARY || join(app.getAppPath(), '.local-library')

function handle(channel, callback) {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame
    if (event.sender !== mainWindow?.webContents || frame !== event.sender.mainFrame ||
        !frame.url.startsWith(`${origin}/`)) throw new Error('请求来源无效。')
    return callback(...args)
  })
}

function addHandlers() {
  handle('library:list', () => library.snapshot())
  handle('library:import', async () => {
    const selection = await dialog.showOpenDialog(mainWindow, {
      title: '导入书籍',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '电子书', extensions: ['pdf', 'epub', 'txt'] }],
    })
    const imported = []
    const errors = []
    for (const file of selection.filePaths) {
      try {
        imported.push(await library.importFile(file))
      } catch (error) {
        errors.push({ name: require('node:path').basename(file), message: error.message })
      }
    }
    return { imported, errors, snapshot: library.snapshot() }
  })
  handle('library:folder', async () => {
    const error = await shell.openPath(library.directory)
    if (error) throw new Error(error)
  })
  handle('book:info', id => library.info(id))
  handle('book:read', (id, start, end) => library.read(id, start, end))
  handle('book:reading', (id, action) => library.updateReading(id, action))
  handle('settings:save', patch => library.saveSettings(patch))
  handle('window:fullscreen', () => mainWindow.setFullScreen(!mainWindow.isFullScreen()))
  handle('window:quit', () => app.quit())
}

function checkReminder() {
  const { reminder } = library.snapshot().settings
  if (!reminder || !Notification.isSupported()) return
  const now = new Date()
  const time = [now.getHours(), now.getMinutes()].map(value => String(value).padStart(2, '0')).join(':')
  const date = now.toDateString()
  if (reminder !== time || lastReminder === date) return
  lastReminder = date
  const notification = new Notification({ title: '简页', body: '到阅读时间了。打开简页继续读。' })
  notification.on('click', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore()
    mainWindow?.focus()
  })
  notification.show()
}

async function start() {
  app.setAppUserModelId('com.sousukefang.jianye')
  library = new Library(startDirectory, join(rendererRoot, 'guide.pdf'))
  try {
    await library.initialize()
  } catch (error) {
    dialog.showErrorBox('无法打开简页书库', `${error.message}\n\n${startDirectory}\n\n请检查安装目录的写入权限和可用空间。`)
    app.exit(1)
    return
  }
  protocol.handle(scheme, request => {
    const url = new URL(request.url)
    if (url.hostname !== 'app') return new Response(null, { status: 404 })
    const path = resolve(rendererRoot, `.${decodeURIComponent(url.pathname)}`)
    if (!path.startsWith(rendererRoot + sep)) return new Response(null, { status: 404 })
    return net.fetch(pathToFileURL(path).href)
  })
  Menu.setApplicationMenu(null)
  mainWindow = new BrowserWindow({
    title: '简页',
    width: 1360,
    height: 920,
    minWidth: 640,
    minHeight: 480,
    fullscreen: app.isPackaged || process.env.JIANYE_WINDOWED !== '1',
    backgroundColor: '#f5f7fc',
    icon: join(rendererRoot, 'app-icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  })
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', event => event.preventDefault())
  mainWindow.webContents.session.setPermissionRequestHandler((_contents, _permission, respond) => respond(false))
  mainWindow.once('ready-to-show', () => mainWindow.show())
  addHandlers()
  await mainWindow.loadURL(`${origin}/index.html`)
  reminderTimer = setInterval(checkReminder, 15_000)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore()
    mainWindow?.show()
    mainWindow?.focus()
  })
  app.whenReady().then(start).catch(error => {
    dialog.showErrorBox('启动简页失败', error.message)
    app.exit(1)
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', event => {
    clearInterval(reminderTimer)
    if (!library || closing) return
    event.preventDefault()
    closing = true
    library.pending.finally(() => app.quit())
  })
}
