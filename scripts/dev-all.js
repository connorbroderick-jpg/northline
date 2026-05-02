import { spawn } from 'node:child_process'

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const children = []

function startProcess(scriptName) {
  const child = spawn(npmCommand, ['run', scriptName], {
    stdio: 'inherit',
    shell: false,
  })

  children.push(child)

  child.on('exit', (code) => {
    if (code && code !== 0) {
      process.exitCode = code
    }
  })
}

function shutdown() {
  for (const child of children) {
    if (!child.killed) {
      child.kill()
    }
  }
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

startProcess('server')
startProcess('dev')
