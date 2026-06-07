const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, protocol, shell, net, utilityProcess } = require('electron')
const { spawn, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const APP_NAME = 'Northline'
const BACKEND_HOST = '127.0.0.1'
const BACKEND_PORT = 3001
const BACKEND_URL = `http://${BACKEND_HOST}:${BACKEND_PORT}`
const HEALTH_URL = `${BACKEND_URL}/api/health`
const VITE_DEV_URL = process.env.ELECTRON_VITE_URL || 'http://127.0.0.1:5173'
const APP_USER_MODEL_ID = 'com.northline.app'

app.setName(APP_NAME)

if (process.platform === 'win32') {
  app.setAppUserModelId(APP_USER_MODEL_ID)
}

const isDev = process.env.ELECTRON_DEV === 'true' || !app.isPackaged
const appRoot = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..')

let mainWindow = null
let tray = null
let backendProcess = null
let backendStartedByElectron = false
let backendStatus = {
  status: 'checking',
  url: BACKEND_URL,
  startedByElectron: false,
  message: 'Checking backend',
}
let isQuitting = false
let backendCleanupStarted = false

function configureAppIdentity() {
  app.setName(APP_NAME)

  if (process.platform === 'win32') {
    app.setAppUserModelId(APP_USER_MODEL_ID)
  }

  const userDataDirectory = path.join(app.getPath('appData'), APP_NAME)

  fs.mkdirSync(userDataDirectory, { recursive: true })
  app.setPath('userData', userDataDirectory)
}

configureAppIdentity()

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'northline',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
])

function requestJson(url, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const request = http.get(url, { timeout: timeoutMs }, (response) => {
      let body = ''

      response.setEncoding('utf8')
      response.on('data', (chunk) => {
        body += chunk
      })
      response.on('end', () => {
        let json = null

        try {
          json = JSON.parse(body)
        } catch {
          // A response without JSON still means the port is occupied.
        }

        resolve({
          reachable: true,
          statusCode: response.statusCode ?? 0,
          json,
        })
      })
    })

    request.on('timeout', () => {
      request.destroy()
      resolve({ reachable: false, statusCode: 0, json: null, timedOut: true })
    })

    request.on('error', (error) => {
      resolve({
        reachable: false,
        statusCode: 0,
        json: null,
        code: error?.code ?? 'request_error',
      })
    })
  })
}

function isNorthlineHealth(healthResult) {
  return (
    healthResult.reachable &&
    healthResult.statusCode === 200 &&
    healthResult.json?.status === 'ok' &&
    healthResult.json?.service === 'northline-backend'
  )
}

async function waitForBackend(timeoutMs = 18000) {
  const startedAt = Date.now()

  while (Date.now() - startedAt < timeoutMs) {
    const healthResult = await requestJson(HEALTH_URL)

    if (isNorthlineHealth(healthResult)) {
      return healthResult
    }

    if (healthResult.reachable) {
      return healthResult
    }

    await new Promise((resolve) => setTimeout(resolve, 350))
  }

  return requestJson(HEALTH_URL)
}

function showSafeNotification({ title = APP_NAME, body = '' }) {
  if (!Notification.isSupported()) {
    logDev('native notifications are not supported')
    return false
  }

  const safeTitle = String(title || APP_NAME).replace(/\s+/g, ' ').trim().slice(0, 80) || APP_NAME
  const safeBody = String(body || '').replace(/\s+/g, ' ').trim().slice(0, 220)

  try {
    new Notification({
      title: safeTitle,
      body: safeBody,
    }).show()
  } catch (error) {
    logDev(`native notification failed: ${error instanceof Error ? error.message : 'unknown error'}`)
    return false
  }

  return true
}

function getFocusCompleteNotificationBody(payload = {}) {
  const label = String(payload.label || '').replace(/\s+/g, ' ').trim().slice(0, 120)
  const category = String(payload.category || '').replace(/\s+/g, ' ').trim().slice(0, 40)
  const minutes = Number(payload.minutes)
  const durationLabel = Number.isFinite(minutes) && minutes > 0
    ? `${Math.round(minutes)} min`
    : ''

  if (label && durationLabel) {
    return `${label} (${durationLabel})`
  }

  if (label) {
    return label
  }

  if (durationLabel && category) {
    return `${durationLabel} ${category} session saved.`
  }

  if (durationLabel) {
    return `${durationLabel} session saved.`
  }

  return 'Nice work. Session saved.'
}

function showFocusCompleteNotification(payload = {}) {
  return showSafeNotification({
    title: 'Focus session complete',
    body: getFocusCompleteNotificationBody(payload),
  })
}

function showBackendFailure(message) {
  backendStatus = {
    status: 'error',
    url: BACKEND_URL,
    startedByElectron: backendStartedByElectron,
    message,
  }

  showSafeNotification({
    title: 'Northline backend',
    body: message,
  })

  dialog.showErrorBox('Northline backend', message)
}

function logDev(message) {
  if (isDev) {
    console.log(`[northline-electron] ${message}`)
  }
}

function firstExistingPath(paths) {
  return paths.find((candidatePath) => candidatePath && fs.existsSync(candidatePath)) || ''
}

function getWindowIconCandidates() {
  if (process.platform === 'win32') {
    return [
      app.isPackaged ? path.join(process.resourcesPath, 'icon.ico') : '',
      app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : '',
      path.join(appRoot, 'build', 'icon.ico'),
      path.join(appRoot, 'build', 'icon.png'),
      path.join(appRoot, 'public', 'pwa-192x192.png'),
    ]
  }

  return [
    app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : '',
    app.isPackaged ? path.join(process.resourcesPath, 'icon.ico') : '',
    path.join(appRoot, 'build', 'icon.png'),
    path.join(appRoot, 'build', 'icon.ico'),
    path.join(appRoot, 'public', 'pwa-192x192.png'),
  ]
}

function getTrayIconCandidates() {
  return [
    app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : '',
    app.isPackaged ? path.join(process.resourcesPath, 'icon.ico') : '',
    path.join(appRoot, 'build', 'icon.png'),
    path.join(appRoot, 'build', 'icon.ico'),
    path.join(appRoot, 'public', 'pwa-192x192.png'),
  ]
}

function resolveNativeIcon(candidates) {
  const existingPath = firstExistingPath(candidates)

  for (const candidatePath of candidates) {
    if (!candidatePath || !fs.existsSync(candidatePath)) {
      continue
    }

    const image = nativeImage.createFromPath(candidatePath)

    if (!image.isEmpty()) {
      return {
        iconPath: candidatePath,
        iconImage: image,
      }
    }
  }

  return {
    iconPath: existingPath,
    iconImage: null,
  }
}

function logIconDiagnostic(label, iconPath, iconImage = null) {
  if (!isDev && process.env.NORTHLINE_ICON_DEBUG !== 'true') {
    return
  }

  console.log(`[northline-electron] ${label} icon diagnostic`, {
    appUserModelId: APP_USER_MODEL_ID,
    isPackaged: app.isPackaged,
    resourcesPath: app.isPackaged ? process.resourcesPath : '',
    iconPath: iconPath || '',
    iconExists: Boolean(iconPath && fs.existsSync(iconPath)),
    nativeImageEmpty: !iconImage || iconImage.isEmpty(),
  })
}

function configureApplicationMenu() {
  if (app.isPackaged) {
    Menu.setApplicationMenu(null)
  }
}

function getBackendEntryPath() {
  if (!app.isPackaged) {
    return path.join(appRoot, 'server', 'index.js')
  }

  const unpackedServerEntry = path.join(process.resourcesPath, 'app.asar.unpacked', 'server', 'index.js')

  if (fs.existsSync(unpackedServerEntry)) {
    return unpackedServerEntry
  }

  return path.join(app.getAppPath(), 'server', 'index.js')
}

function getBackendBootstrapPath() {
  return path.join(app.getAppPath(), 'electron', 'backend-bootstrap.cjs')
}

function getBackendWorkingDirectory() {
  if (!app.isPackaged) {
    return appRoot
  }

  return process.resourcesPath
}

function getBackendLaunchFailureMessage(error) {
  const detail = error instanceof Error ? error.message : String(error || 'unknown error')

  return `Northline could not start the local backend. ${detail}`
}

function attachBackendProcessHandlers() {
  if (isDev && backendProcess.stdout) {
    backendProcess.stdout.on('data', (chunk) => {
      process.stdout.write(`[northline-backend] ${chunk}`)
    })
  }

  if (isDev && backendProcess.stderr) {
    backendProcess.stderr.on('data', (chunk) => {
      process.stderr.write(`[northline-backend] ${chunk}`)
    })
  }

  backendProcess.on('exit', (code, signal) => {
    const wasQuitting = isQuitting

    backendProcess = null

    if (!wasQuitting) {
      backendStatus = {
        status: 'stopped',
        url: BACKEND_URL,
        startedByElectron: true,
        message: `Backend stopped${code !== null ? ` with code ${code}` : signal ? ` by ${signal}` : ''}.`,
      }
    }
  })
}

function spawnBackend() {
  const serverEntry = getBackendEntryPath()
  const backendBootstrap = app.isPackaged ? getBackendBootstrapPath() : ''
  const backendCwd = getBackendWorkingDirectory()
  const backendEnv = {
    ...process.env,
    PORT: String(BACKEND_PORT),
    NORTHLINE_PACKAGED: app.isPackaged ? 'true' : 'false',
  }

  if (!fs.existsSync(serverEntry)) {
    showBackendFailure(`Northline backend entry was not found at ${serverEntry}.`)
    return false
  }

  if (backendBootstrap && !fs.existsSync(backendBootstrap)) {
    showBackendFailure(`Northline backend bootstrap was not found at ${backendBootstrap}.`)
    return false
  }

  if (!fs.existsSync(backendCwd)) {
    showBackendFailure(`Northline backend working directory was not found at ${backendCwd}.`)
    return false
  }

  if (app.isPackaged) {
    const userDataDirectory = app.getPath('userData')

    process.env.NORTHLINE_USER_DATA_DIR = userDataDirectory
    process.env.NORTHLINE_ENV_PATH = process.env.NORTHLINE_ENV_PATH || path.join(userDataDirectory, '.env')
    backendEnv.NORTHLINE_USER_DATA_DIR = userDataDirectory
    backendEnv.NORTHLINE_ENV_PATH = process.env.NORTHLINE_ENV_PATH
  } else {
    backendEnv.ELECTRON_RUN_AS_NODE = '1'
  }

  backendStatus = {
    status: 'starting',
    url: BACKEND_URL,
    startedByElectron: true,
    message: 'Starting backend',
  }

  try {
    if (app.isPackaged) {
      logDev(`starting packaged backend from ${serverEntry}`)
      backendProcess = utilityProcess.fork(backendBootstrap, [serverEntry], {
        cwd: backendCwd,
        env: backendEnv,
        serviceName: 'Northline Backend',
        stdio: isDev ? 'pipe' : 'ignore',
      })
    } else {
      backendProcess = spawn(process.execPath, [serverEntry], {
        cwd: backendCwd,
        env: backendEnv,
        stdio: isDev ? ['ignore', 'pipe', 'pipe'] : 'ignore',
        windowsHide: true,
      })

      backendProcess.on('error', (error) => {
        if (isQuitting) {
          return
        }

        showBackendFailure(getBackendLaunchFailureMessage(error))
      })
    }
  } catch (error) {
    backendProcess = null
    backendStartedByElectron = false
    showBackendFailure(getBackendLaunchFailureMessage(error))
    return false
  }

  backendStartedByElectron = true

  if (app.isPackaged) {
    backendProcess.on('spawn', () => {
      logDev(`packaged backend spawned pid ${backendProcess?.pid ?? 'unknown'}`)
    })

    backendProcess.on('error', (type, location) => {
      if (isQuitting) {
        return
      }

      const locationLabel = location ? ` at ${location}` : ''
      showBackendFailure(`Northline backend utility process failed: ${type}${locationLabel}.`)
    })
  }

  attachBackendProcessHandlers()
  return true
}

async function ensureBackend() {
  const currentHealth = await requestJson(HEALTH_URL)

  if (isNorthlineHealth(currentHealth)) {
    backendStatus = {
      status: 'connected',
      url: BACKEND_URL,
      startedByElectron: false,
      message: 'Using existing Northline backend',
      health: currentHealth.json,
    }
    return true
  }

  if (currentHealth.reachable) {
    showBackendFailure(`Port ${BACKEND_PORT} is already in use, but it does not look like the Northline backend.`)
    return false
  }

  if (!spawnBackend()) {
    return false
  }

  const startedHealth = await waitForBackend()

  if (isNorthlineHealth(startedHealth)) {
    backendStatus = {
      status: 'connected',
      url: BACKEND_URL,
      startedByElectron: true,
      message: 'Started Northline backend',
      health: startedHealth.json,
    }
    return true
  }

  if (startedHealth.reachable) {
    showBackendFailure(`Port ${BACKEND_PORT} became reachable, but it is not returning the Northline backend health check.`)
    return false
  }

  showBackendFailure('Northline could not start the local backend. The desktop app will open, but live integrations may be unavailable.')
  return false
}

async function waitForVite(timeoutMs = 20000) {
  const startedAt = Date.now()

  while (Date.now() - startedAt < timeoutMs) {
    const result = await requestJson(VITE_DEV_URL, 1200)

    if (result.reachable) {
      return true
    }

    await new Promise((resolve) => setTimeout(resolve, 350))
  }

  return false
}

function getStartupEnabled() {
  return app.getLoginItemSettings(getLoginItemOptions()).openAtLogin
}

function getLoginItemOptions() {
  if (app.isPackaged) {
    return {}
  }

  return {
    args: [app.getAppPath()],
  }
}

function setStartupEnabled(enabled) {
  app.setLoginItemSettings({
    ...getLoginItemOptions(),
    openAtLogin: Boolean(enabled),
    openAsHidden: false,
  })

  return getStartupEnabled()
}

function createTray() {
  const { iconPath, iconImage } = resolveNativeIcon(getTrayIconCandidates())

  logIconDiagnostic('tray', iconPath, iconImage)

  if (!iconImage) {
    return
  }

  const image = iconImage.resize({ width: 16, height: 16 })

  tray = new Tray(image)
  tray.setToolTip(APP_NAME)
  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: 'Show Northline',
      click: () => {
        mainWindow?.show()
        mainWindow?.focus()
      },
    },
    {
      label: 'Hide Northline',
      click: () => {
        mainWindow?.hide()
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        logDev('tray quit clicked')
        isQuitting = true
        cleanupBackend()
        destroyTray()
        destroyMainWindow()
        app.quit()
      },
    },
  ]))

  tray.on('double-click', () => {
    mainWindow?.show()
    mainWindow?.focus()
  })
}

function destroyTray() {
  if (!tray) {
    return
  }

  tray.destroy()
  tray = null
}

function destroyMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return
  }

  mainWindow.removeAllListeners('close')
  mainWindow.destroy()
  mainWindow = null
}

function isAllowedAppNavigation(url) {
  if (isDev) {
    return url.startsWith(VITE_DEV_URL)
  }

  return url.startsWith('northline://app/')
}

function openExternalUrl(url) {
  try {
    const parsedUrl = new URL(url)

    if (parsedUrl.pathname === '/api/whoop/auth/start') {
      shell.openExternal(`${BACKEND_URL}/api/whoop/auth/start`)
      return
    }

    if (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') {
      shell.openExternal(url)
    }
  } catch {
    // Ignore malformed navigation attempts.
  }
}

function registerAppProtocol() {
  protocol.handle('northline', async (request) => {
    const requestUrl = new URL(request.url)
    const pathname = decodeURIComponent(requestUrl.pathname === '/' ? '/index.html' : requestUrl.pathname)

    if (pathname.startsWith('/api/')) {
      return net.fetch(`${BACKEND_URL}${pathname}${requestUrl.search}`, {
        method: request.method,
        headers: request.headers,
        body: request.body,
      })
    }

    const distRoot = path.join(appRoot, 'dist')
    const requestedPath = path.normalize(path.join(distRoot, pathname))
    const filePath = requestedPath.startsWith(distRoot)
      ? requestedPath
      : path.join(distRoot, 'index.html')
    const resolvedPath = fs.existsSync(filePath) && fs.statSync(filePath).isFile()
      ? filePath
      : path.join(distRoot, 'index.html')

    return net.fetch(pathToFileURL(resolvedPath).toString())
  })
}

async function createWindow() {
  const { iconPath, iconImage } = resolveNativeIcon(getWindowIconCandidates())

  logIconDiagnostic('window', iconPath, iconImage)

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 960,
    minHeight: 680,
    title: APP_NAME,
    backgroundColor: '#101826',
    icon: iconImage || undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
    },
  })

  if (iconImage && typeof mainWindow.setIcon === 'function') {
    mainWindow.setIcon(iconImage)
  }

  if (app.isPackaged) {
    mainWindow.setMenu(null)
    mainWindow.setMenuBarVisibility(false)
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isAllowedAppNavigation(url)) {
      return
    }

    event.preventDefault()
    openExternalUrl(url)
  })

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      logDev('window close hidden to tray')
      event.preventDefault()
      mainWindow.hide()
      return
    }

    logDev('window close allowed')
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (isDev) {
    await waitForVite()
    await mainWindow.loadURL(VITE_DEV_URL)
  } else {
    await mainWindow.loadURL('northline://app/index.html')
  }
}

function registerIpc() {
  ipcMain.handle('desktop:get-info', () => ({
    isDesktop: true,
    appName: APP_NAME,
    platform: process.platform,
    backendUrl: BACKEND_URL,
    isPackaged: app.isPackaged,
  }))

  ipcMain.handle('desktop:get-startup-enabled', () => getStartupEnabled())

  ipcMain.handle('desktop:set-startup-enabled', (_event, enabled) => setStartupEnabled(enabled))

  ipcMain.handle('desktop:get-backend-status', () => backendStatus)

  ipcMain.handle('notify:show', (_event, notification) => showSafeNotification({
    title: notification?.title || APP_NAME,
    body: notification?.body || '',
  }))

  ipcMain.handle('notify:focus-complete', (_event, payload) =>
    showFocusCompleteNotification(payload))
}

function cleanupBackend() {
  if (backendCleanupStarted) {
    return
  }

  backendCleanupStarted = true
  logDev('cleanupBackend called')

  if (!backendStartedByElectron || !backendProcess) {
    logDev('no Electron-started backend to stop')
    return
  }

  const backendPid = backendProcess.pid

  if (!backendPid) {
    backendProcess.kill()
    return
  }

  if (process.platform === 'win32') {
    logDev(`stopping backend process tree pid ${backendPid}`)
    spawnSync('taskkill', ['/pid', String(backendPid), '/T', '/F'], {
      stdio: isDev ? 'pipe' : 'ignore',
      windowsHide: true,
    })
    return
  }

  logDev(`stopping backend pid ${backendPid}`)
  backendProcess.kill('SIGTERM')
}

app.whenReady().then(async () => {
  configureAppIdentity()
  configureApplicationMenu()
  registerIpc()
  registerAppProtocol()
  createTray()
  await ensureBackend()
  await createWindow()
})

app.on('before-quit', () => {
  logDev('before-quit')
  isQuitting = true
  cleanupBackend()
  destroyTray()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createWindow()
  } else {
    mainWindow?.show()
  }
})

app.on('will-quit', () => {
  logDev('will-quit')
  cleanupBackend()
})
