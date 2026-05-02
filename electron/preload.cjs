const { contextBridge, ipcRenderer } = require('electron')

const BACKEND_URL = 'http://127.0.0.1:3001'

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
  showNotification: (notification) =>
    ipcRenderer.invoke('notify:show', normalizeNotification(notification)),
  notifyFocusComplete: (payload) =>
    ipcRenderer.invoke('notify:focus-complete', normalizeFocusCompletePayload(payload)),
}))
