const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, protocol, shell, net } = require('electron')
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
const APP_USER_MODEL_ID = 'com.connorbroderick.northline'
const PACKAGED_ICON_FILE = 'icon.ico'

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
  port: BACKEND_PORT,
  healthUrl: HEALTH_URL,
  startedByElectron: false,
  pid: null,
  healthOk: false,
  lastError: null,
  message: 'Checking backend',
}
let isQuitting = false
let backendCleanupStarted = false
let backendLaunchAttempted = false
let backendLastError = null
let backendLastHealthResult = null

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

function rememberBackendHealth(healthResult) {
  backendLastHealthResult = healthResult
  return healthResult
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
    const healthResult = rememberBackendHealth(await requestJson(HEALTH_URL))

    if (isNorthlineHealth(healthResult)) {
      return healthResult
    }

    if (healthResult.reachable) {
      return healthResult
    }

    await new Promise((resolve) => setTimeout(resolve, 350))
  }

  return rememberBackendHealth(await requestJson(HEALTH_URL))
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

function getDesktopBackendDiagnostic() {
  const backendHealthOk = isNorthlineHealth(backendLastHealthResult ?? {})

  return {
    isElectron: true,
    isPackaged: app.isPackaged,
    backendManagedByElectron: backendStartedByElectron,
    backendStarted: Boolean(backendStartedByElectron && backendProcess?.pid),
    backendPid: backendProcess?.pid ?? null,
    backendPort: BACKEND_PORT,
    backendHealthUrl: HEALTH_URL,
    backendHealthOk,
    backendLastError,
  }
}

function updateBackendStatus(nextStatus) {
  const diagnostic = getDesktopBackendDiagnostic()

  backendStatus = {
    ...backendStatus,
    ...nextStatus,
    url: BACKEND_URL,
    port: BACKEND_PORT,
    healthUrl: HEALTH_URL,
    startedByElectron: backendStartedByElectron,
    pid: diagnostic.backendPid,
    healthOk: diagnostic.backendHealthOk,
    lastError: backendLastError,
    launchAttempted: backendLaunchAttempted,
  }
}

function showBackendFailure(message) {
  backendLastError = message
  backendStatus = {
    status: 'error',
    url: BACKEND_URL,
    port: BACKEND_PORT,
    healthUrl: HEALTH_URL,
    startedByElectron: backendStartedByElectron,
    pid: backendProcess?.pid ?? null,
    healthOk: isNorthlineHealth(backendLastHealthResult ?? {}),
    lastError: backendLastError,
    launchAttempted: backendLaunchAttempted,
    message: `Backend failed to start. Check logs. ${message}`,
  }

  showSafeNotification({
    title: 'Northline backend',
    body: backendStatus.message,
  })

  dialog.showErrorBox('Northline backend', backendStatus.message)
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
      app.isPackaged ? path.join(process.resourcesPath, PACKAGED_ICON_FILE) : '',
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
  if (app.isPackaged) {
    const unpackedBootstrap = path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'backend-bootstrap.cjs')

    if (fs.existsSync(unpackedBootstrap)) {
      return unpackedBootstrap
    }
  }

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
  if (backendProcess.stdout) {
    backendProcess.stdout.on('data', (chunk) => {
      if (isDev) {
        process.stdout.write(`[northline-backend] ${chunk}`)
      }
    })
  }

  if (backendProcess.stderr) {
    backendProcess.stderr.on('data', (chunk) => {
      backendLastError = chunk.toString().replace(/\s+/g, ' ').trim().slice(0, 1000) || backendLastError

      if (isDev) {
        process.stderr.write(`[northline-backend] ${chunk}`)
      }
    })
  }

  backendProcess.on('exit', (code, signal) => {
    const wasQuitting = isQuitting

    if (!wasQuitting && (code || signal)) {
      backendLastError = `Backend exited${code !== null ? ` with code ${code}` : signal ? ` by ${signal}` : ''}.`
    }

    backendProcess = null

    if (!wasQuitting) {
      updateBackendStatus({
        status: 'stopped',
        message: `Backend stopped${code !== null ? ` with code ${code}` : signal ? ` by ${signal}` : ''}.`,
      })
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

  backendLaunchAttempted = true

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

  updateBackendStatus({
    status: 'starting',
    message: 'Starting backend',
  })

  try {
    if (app.isPackaged) {
      logDev(`starting packaged backend from ${serverEntry}`)
      backendProcess = spawn(process.execPath, [backendBootstrap, serverEntry], {
        cwd: backendCwd,
        env: {
          ...backendEnv,
          ELECTRON_RUN_AS_NODE: '1',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } else {
      backendProcess = spawn(process.execPath, [serverEntry], {
        cwd: backendCwd,
        env: backendEnv,
        stdio: isDev ? ['ignore', 'pipe', 'pipe'] : 'ignore',
        windowsHide: true,
      })
    }
  } catch (error) {
    backendProcess = null
    backendStartedByElectron = false
    showBackendFailure(getBackendLaunchFailureMessage(error))
    return false
  }

  backendStartedByElectron = true
  updateBackendStatus({
    status: 'starting',
    message: `Starting backend on port ${BACKEND_PORT}`,
  })

  backendProcess.on('spawn', () => {
    logDev(`backend spawned pid ${backendProcess?.pid ?? 'unknown'}`)
    updateBackendStatus({
      status: 'starting',
      message: `Backend process started on port ${BACKEND_PORT}`,
    })
  })

  backendProcess.on('error', (error) => {
      if (isQuitting) {
        return
      }

    showBackendFailure(getBackendLaunchFailureMessage(error))
  })

  attachBackendProcessHandlers()
  return true
}

async function ensureBackend() {
  const currentHealth = rememberBackendHealth(await requestJson(HEALTH_URL))

  if (isNorthlineHealth(currentHealth)) {
    backendStartedByElectron = false
    updateBackendStatus({
      status: 'connected',
      message: 'Using existing Northline backend',
      health: currentHealth.json,
    })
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
    updateBackendStatus({
      status: 'connected',
      message: 'Started Northline backend',
      health: startedHealth.json,
    })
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
  const windowIcon = process.platform === 'win32'
    ? iconPath
    : iconImage || iconPath

  logIconDiagnostic('window', iconPath, iconImage)

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: APP_NAME,
    backgroundColor: '#101826',
    frame: false,
    icon: windowIcon || undefined,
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

  mainWindow.maximize()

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

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      event.preventDefault()
      mainWindow.setFullScreen(!mainWindow.isFullScreen())
    }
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

  ipcMain.handle('desktop:get-backend-diagnostic', () => getDesktopBackendDiagnostic())

  ipcMain.on('desktop:get-backend-diagnostic-sync', (event) => {
    event.returnValue = getDesktopBackendDiagnostic()
  })

  ipcMain.handle('notify:show', (_event, notification) => showSafeNotification({
    title: notification?.title || APP_NAME,
    body: notification?.body || '',
  }))

  ipcMain.handle('notify:focus-complete', (_event, payload) =>
    showFocusCompleteNotification(payload))

  ipcMain.handle('window:minimize', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })

  ipcMain.handle('window:toggle-maximize', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)

    if (!window) {
      return false
    }

    if (window.isMaximized()) {
      window.unmaximize()
      return false
    }

    window.maximize()
    return true
  })

  ipcMain.handle('window:close', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })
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
