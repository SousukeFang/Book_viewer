import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
run(process.env.JIANYE_DOTNET || 'dotnet', [
  'build', 'test/LibraryTests.csproj', '--configuration', 'Release', '--output', 'release/tests',
])
if (process.platform === 'win32') run(resolve('release/tests/LibraryTests.exe'), [])
else console.log('Windows .NET Framework tests compiled. Execution requires Windows.')
