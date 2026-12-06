import { spawnSync } from 'node:child_process'
import { cp, mkdir, rm } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

const build = resolve('release/host-build')
const stage = resolve('release/windows')
const args = ['build', 'src/host/Jianye.csproj', '--configuration', 'Release', '--output', build, '-p:RestoreLockedMode=true']
const result = spawnSync(process.env.JIANYE_DOTNET || 'dotnet', args, { stdio: 'inherit' })
if (result.error) throw result.error
if (result.status !== 0) throw new Error(`Native host build failed with exit code ${result.status}.`)

await rm(stage, { recursive: true, force: true })
await mkdir(stage, { recursive: true })
const files = [
  'Jianye Reader.exe',
  'Jianye Reader.exe.config',
  'Microsoft.Web.WebView2.Core.dll',
  'Microsoft.Web.WebView2.WinForms.dll',
  'runtimes/win-x64/native/WebView2Loader.dll',
  'WebView2-LICENSE.txt',
  'WebView2-NOTICE.txt',
]
for (const file of files) {
  const destination = resolve(stage, file)
  await mkdir(dirname(destination), { recursive: true })
  await cp(resolve(build, file), destination)
}
await cp('dist/renderer', resolve(stage, 'renderer'), { recursive: true })
