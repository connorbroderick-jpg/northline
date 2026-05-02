const { spawn } = require('node:child_process')
const http = require('node:http')
const path = require('node:path')

const projectRoot = path.resolve(__dirname, '..')
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const viteUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173'
const children = new Set()

let shuttingDown = false

function buildChildEnv(extraEnv = {}) {
  const env = {}

  for (const [key, value] of Object.entries(process.env)) {
    if (!key || key.includes('=') || value === undefined || value === null) {
      continue
    }

    env[key] = String(value)
  }

  for (const [key, value] of Object.entries(extraEnv)) {
    if (!key || key.includes('=') || value === undefined || value === null) {
      continue
    }

    env[key] = String(value)
  }

  return env
}

function createLineWriter(label, stream) {
  let pending = ''

  return {
    write(chunk) {
      pending += chunk.toString()

      const lines = pending.split(/\r?\n/)
      pending = lines.pop() ?? ''

      for (const line of lines) {
        if (line) {
          stream.write(`[${label}] ${line}\n`)
        }
      }
    },
    flush() {
      if (pending) {
        stream.write(`[${label}] ${pending}\n`)
        pending = ''
      }
    },
  }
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

function getSpawnCommand(args) {
  if (process.platform !== 'win32') {
    return {
      command: npmCommand,
      args,
      display: `${npmCommand} ${args.join(' ')}`,
    }
  }

  const commandLine = [npmCommand, ...args].map(quoteWindowsArg).join(' ')

  return {
    command: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', commandLine],
    display: commandLine,
  }
}

function startProcess(label, args, extraEnv = {}) {
  const spawnCommand = getSpawnCommand(args)

  console.log(`[desktop] starting ${label}: ${spawnCommand.display}`)

  const child = spawn(spawnCommand.command, spawnCommand.args, {
    cwd: projectRoot,
    env: buildChildEnv(extraEnv),
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: false,
  })
  const stdout = createLineWriter(label, process.stdout)
  const stderr = createLineWriter(label, process.stderr)

  children.add(child)

  child.stdout?.on('data', (chunk) => stdout.write(chunk))
  child.stderr?.on('data', (chunk) => stderr.write(chunk))

  child.on('error', (error) => {
    console.error(`[desktop] ${label} failed to spawn: ${error.message}`)
    process.exitCode = 1
    shutdown()
  })

  child.on('exit', (code, signal) => {
    children.delete(child)
    stdout.flush()
    stderr.flush()

    if (shuttingDown) {
      return
    }

    console.log(
      `[desktop] ${label} exited${code === null ? '' : ` with code ${code}`}${
        signal ? ` (${signal})` : ''
      }`,
    )
    process.exitCode = code && code !== 0 ? code : 0
    shutdown()
  })

  return child
}

function stopChild(child) {
  if (!child.pid || child.killed) {
    return
  }

  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      cwd: projectRoot,
      stdio: 'ignore',
      windowsHide: true,
    })
    return
  }

  child.kill('SIGTERM')
}

function shutdown() {
  if (!shuttingDown) {
    shuttingDown = true
  }

  for (const child of children) {
    stopChild(child)
  }
}

function checkUrl(url, timeoutMs = 1200) {
  return new Promise((resolve) => {
    const request = http.get(url, { timeout: timeoutMs }, (response) => {
      response.resume()
      response.on('end', () => resolve(true))
    })

    request.on('timeout', () => {
      request.destroy()
      resolve(false)
    })

    request.on('error', () => resolve(false))
  })
}

async function waitForUrl(url, timeoutMs = 20000) {
  const startedAt = Date.now()

  while (Date.now() - startedAt < timeoutMs) {
    if (await checkUrl(url)) {
      return true
    }

    await new Promise((resolve) => setTimeout(resolve, 350))
  }

  return false
}

async function main() {
  const viteAlreadyRunning = await checkUrl(viteUrl)

  if (viteAlreadyRunning) {
    console.log(`[desktop] reusing Vite dev server at ${viteUrl}`)
  } else {
    startProcess('vite', [
      'run',
      'dev',
      '--',
      '--host',
      '127.0.0.1',
      '--port',
      '5173',
      '--strictPort',
    ])

    if (!(await waitForUrl(viteUrl))) {
      console.error(`[desktop] Vite did not become reachable at ${viteUrl}`)
      process.exitCode = 1
      shutdown()
      return
    }
  }

  startProcess('electron', ['run', 'electron'], {
    ELECTRON_DEV: 'true',
    ELECTRON_VITE_URL: viteUrl,
    VITE_DEV_SERVER_URL: viteUrl,
  })
}

process.on('SIGINT', () => {
  shutdown()
})

process.on('SIGTERM', () => {
  shutdown()
})

main().catch((error) => {
  console.error('[desktop] launcher failed:', error)
  process.exitCode = 1
  shutdown()
})
