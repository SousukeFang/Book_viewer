import { spawn } from 'node:child_process'
import { resolve } from 'node:path'

if (process.platform !== 'win32') throw new Error('The desktop app requires Windows 11.')
const child = spawn(resolve('release/windows/Jianye Reader.exe'), [], {
  env: { ...process.env, JIANYE_LIBRARY: process.env.JIANYE_LIBRARY || resolve('.local-library') },
  stdio: 'inherit',
})
child.on('exit', code => { process.exitCode = code ?? 1 })
