import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { posix, resolve } from 'node:path'

const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const unpacked = resolve('release/windows')
const working = resolve('release/nsis-input')
const installer = resolve(`release/Jianye-Reader-${version}-win-x64-Setup.exe`)
const plugins = process.env.JIANYE_NSIS_PLUGINS
if (!plugins) throw new Error('Set JIANYE_NSIS_PLUGINS to the NSIS x86-unicode directory containing WinShell.dll.')
await access(resolve(plugins, 'WinShell.dll'))
await access(resolve(unpacked, 'Jianye Reader.exe'))
await mkdir(working, { recursive: true })

const windowsPath = path => path ? '\\' + path.replaceAll('/', '\\') : ''
const escaped = value => value.replaceAll('$', '$$$$').replaceAll('"', '$\\"')
const adding = []
const deleting = []

async function appendManifest(relative = '') {
  const entries = await readdir(resolve(unpacked, relative), { withFileTypes: true })
  entries.sort((a, b) => a.name.localeCompare(b.name, 'en'))
  const renderer = relative === 'renderer' || relative.startsWith('renderer/')
  const base = renderer ? '$NextRenderer' : '$INSTDIR'
  adding.push(`SetOutPath "${base}${escaped(windowsPath(renderer ? relative.slice(9) : relative))}"`)
  for (const file of entries.filter(entry => entry.isFile())) {
    const path = posix.join(relative, file.name)
    adding.push(`File "${escaped(resolve(unpacked, path))}"`)
    deleting.push(`Delete "$INSTDIR${escaped(windowsPath(path))}"`)
  }
  for (const folder of entries.filter(entry => entry.isDirectory())) {
    if (folder.name.toLowerCase() === 'library') throw new Error('The release payload must never contain a library.')
    await appendManifest(posix.join(relative, folder.name))
  }
  if (relative) deleting.push(`RMDir "$INSTDIR${escaped(windowsPath(relative))}"`)
}

await appendManifest()
const addPath = resolve(working, 'install.nsh')
const removePath = resolve(working, 'remove.nsh')
await Promise.all([
  writeFile(addPath, adding.join('\n') + '\n'),
  writeFile(removePath, deleting.join('\n') + '\n'),
])
const defines = {
  APP_VERSION: version,
  SETUP_PATH: installer,
  ICON_PATH: resolve('packaging/jianye.ico'),
  PLUGINS: resolve(plugins),
  INSTALL_MANIFEST: addPath,
  REMOVE_MANIFEST: removePath,
}
const prefix = process.platform === 'win32' ? '/' : '-'
const result = spawnSync(process.env.MAKENSIS || 'makensis', [
  `${prefix}INPUTCHARSET`, 'UTF8', `${prefix}V2`,
  ...Object.entries(defines).map(([name, value]) => `${prefix}D${name}=${value}`),
  resolve('packaging/installer.nsi'),
], { stdio: 'inherit' })
if (result.error) throw result.error
if (result.status !== 0) throw new Error(`NSIS failed with exit code ${result.status}.`)
const hash = createHash('sha256')
for await (const bytes of createReadStream(installer)) hash.update(bytes)
await writeFile(`${installer}.sha256`, `${hash.digest('hex')}  ${posix.basename(installer.replaceAll('\\', '/'))}\n`)
console.log(installer)
