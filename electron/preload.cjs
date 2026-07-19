const { contextBridge, ipcRenderer } = require('electron')

const BACKEND_URL = 'http://127.0.0.1:3001'

function getInitialBackendDiagnostic() {
  try {
    return ipcRenderer.sendSync('desktop:get-backend-diagnostic-sync')
  } catch (error) {
    return {
      isElectron: true,
      isPackaged: false,
      backendManagedByElectron: false,
      backendStarted: false,
      backendPid: null,
      backendPort: 3001,
      backendHealthUrl: `${BACKEND_URL}/api/health`,
      backendHealthOk: false,
      backendLastError: error instanceof Error ? error.message : 'Unable to read backend diagnostic.',
    }
  }
}

function normalizeNotification(notification = {}) {
  return {
    title: String(notification.title || 'Northline').replace(/\s+/g, ' ').trim().slice(0, 80),
    body: String(notification.body || '').replace(/\s+/g, ' ').trim().slice(0, 220),
  }
}

function normalizeFocusCompletePayload(payload = {}) {
  const minutes = Number(payload.minutes)

  return {
    label: String(payload.label || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    category: String(payload.category || '').replace(/\s+/g, ' ').trim().slice(0, 40),
    minutes: Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : null,
  }
}

contextBridge.exposeInMainWorld('northlineDesktop', Object.freeze({
  isDesktop: true,
  apiBaseUrl: BACKEND_URL,
  backendUrl: BACKEND_URL,
  getDesktopInfo: () => ipcRenderer.invoke('desktop:get-info'),
  getStartupEnabled: () => ipcRenderer.invoke('desktop:get-startup-enabled'),
  setStartupEnabled: (enabled) =>
    ipcRenderer.invoke('desktop:set-startup-enabled', Boolean(enabled)),
  getBackendStatus: () => ipcRenderer.invoke('desktop:get-backend-status'),
  getBackendDiagnostic: () => ipcRenderer.invoke('desktop:get-backend-diagnostic'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggle-maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  showNotification: (notification) =>
    ipcRenderer.invoke('notify:show', normalizeNotification(notification)),
  notifyFocusComplete: (payload) =>
    ipcRenderer.invoke('notify:focus-complete', normalizeFocusCompletePayload(payload)),
}))

contextBridge.exposeInMainWorld(
  '__NORTHLINE_DESKTOP_BACKEND_DIAGNOSTIC__',
  Object.freeze(getInitialBackendDiagnostic()),
)
