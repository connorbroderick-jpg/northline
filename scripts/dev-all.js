import { spawn } from 'node:child_process'

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const children = []

function buildChildEnv() {
  const env = {}
  const seenKeys = new Set()

  for (const [key, value] of Object.entries(process.env)) {
    const normalizedKey = String(key || '').toUpperCase()

    if (!key || key.includes('=') || seenKeys.has(normalizedKey) || value === undefined || value === null) {
      continue
    }

    seenKeys.add(normalizedKey)
    env[key] = String(value)
  }

  return env
}

function quoteWindowsArg(value) {
  const text = String(value)

  if (!text) {
    return '""'
  }

  if (!/[ \t"&|<>^]/.test(text)) {
    return text
  }

  return `"${text.replace(/(["&|<>^])/g, '^$1')}"`
}

function getSpawnCommand(scriptName) {
  const args = ['run', scriptName]

  if (process.platform !== 'win32') {
    return {
      command: npmCommand,
      args,
    }
  }

  return {
    command: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', [npmCommand, ...args].map(quoteWindowsArg).join(' ')],
  }
}

function startProcess(scriptName) {
  const spawnCommand = getSpawnCommand(scriptName)
  const child = spawn(spawnCommand.command, spawnCommand.args, {
    env: buildChildEnv(),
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
