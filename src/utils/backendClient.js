export function getApiBaseUrl() {
  if (typeof window === 'undefined') {
    return ''
  }

  const desktopApi = window.northlineDesktop

  if (!desktopApi?.isDesktop) {
    return ''
  }

  if (window.location?.protocol !== 'northline:') {
    return ''
  }

  return String(desktopApi.apiBaseUrl || desktopApi.backendUrl || 'http://127.0.0.1:3001')
    .replace(/\/+$/, '')
}

export function apiUrl(path) {
  const normalizedPath = String(path ?? '').startsWith('/') ? String(path) : `/${path}`
  const apiBaseUrl = getApiBaseUrl()

  return `${apiBaseUrl}${normalizedPath}`
}

export async function fetchBackendHealth() {
  const response = await fetch(apiUrl('/api/health'))

  if (!response.ok) {
    throw new Error(`Backend health request failed with ${response.status}`)
  }

  return response.json()
}

export async function fetchDailyBackground() {
  const response = await fetch(apiUrl('/api/background/today'))

  if (!response.ok) {
    throw new Error(`Daily background request failed with ${response.status}`)
  }

  return response.json()
}

export async function fetchDailyBackgroundRefresh() {
  const response = await fetch(apiUrl('/api/background/refresh'), {
    method: 'POST',
  })

  if (!response.ok) {
    throw new Error(`Daily background refresh failed with ${response.status}`)
  }

  return response.json()
}

export async function fetchAiSuggestion(context) {
  const response = await fetch(apiUrl('/api/ai/suggestions'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(context),
  })

  if (!response.ok) {
    let errorMessage = `AI suggestion request failed with ${response.status}`

    try {
      const errorBody = await response.json()
      errorMessage = errorBody.error || errorMessage
    } catch {
      // Ignore JSON parse errors and keep the status-based message.
    }

    throw new Error(errorMessage)
  }

  return response.json()
}

export async function fetchDailyBriefing(context) {
  const response = await fetch(apiUrl('/api/briefing/daily'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(context),
  })

  if (!response.ok) {
    let errorMessage = `Daily briefing request failed with ${response.status}`

    try {
      const errorBody = await response.json()
      errorMessage = errorBody.error || errorMessage
    } catch {
      // Ignore JSON parse errors and keep the status-based message.
    }

    throw new Error(errorMessage)
  }

  return response.json()
}

export async function fetchNotificationInsights(context) {
  const response = await fetch(apiUrl('/api/ai/notification-insights'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(context),
  })

  if (!response.ok) {
    let errorMessage = `Notification insight request failed with ${response.status}`
    let errorDiagnostic = null

    try {
      const errorBody = await response.json()
      errorMessage = errorBody.error || errorMessage
      errorDiagnostic = errorBody.diagnostic && typeof errorBody.diagnostic === 'object'
        ? errorBody.diagnostic
        : null
    } catch {
      // Keep the status-based message if the backend did not return JSON.
    }

    const error = new Error(errorMessage)
    error.diagnostic = errorDiagnostic
      ? { ...errorDiagnostic, endpointStatus: response.status }
      : { endpointStatus: response.status }
    throw error
  }

  const body = await response.json()

  return {
    ...body,
    endpointStatus: response.status,
    diagnostic: body?.diagnostic && typeof body.diagnostic === 'object'
      ? { ...body.diagnostic, endpointStatus: response.status }
      : { endpointStatus: response.status },
  }
}

export async function fetchWeekAheadForecast(context) {
  const response = await fetch(apiUrl('/api/forecast/week'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(context),
  })

  if (!response.ok) {
    let errorMessage = `Week Ahead Forecast request failed with ${response.status}`

    try {
      const errorBody = await response.json()
      errorMessage = errorBody.error || errorMessage
    } catch {
      // Ignore JSON parse errors and keep the status-based message.
    }

    throw new Error(errorMessage)
  }

  return response.json()
}

export async function fetchTodoistTasks() {
  const response = await fetch(apiUrl('/api/todoist/tasks'))

  if (!response.ok) {
    let errorMessage = `Todoist task request failed with ${response.status}`

    try {
      const errorBody = await response.json()
      errorMessage = errorBody.error || errorMessage
    } catch {
      // Ignore JSON parse errors and keep the status-based message.
    }

    throw new Error(errorMessage)
  }

  return response.json()
}

export async function fetchGoogleSheetsSnapshot() {
  const response = await fetch(apiUrl('/api/google-sheets/snapshot'))

  if (!response.ok) {
    let errorMessage = `Google Sheets request failed with ${response.status}`

    try {
      const errorBody = await response.json()
      errorMessage = errorBody.error || errorMessage
    } catch {
      // Ignore JSON parse errors and keep the status-based message.
    }

    throw new Error(errorMessage)
  }

  const body = await response.json()

  return {
    ...body,
    __httpStatus: response.status,
  }
}

export async function fetchGoogleCalendarSnapshot() {
  const response = await fetch(apiUrl('/api/google-calendar/snapshot'))

  if (!response.ok) {
    let errorMessage = `Google Calendar request failed with ${response.status}`

    try {
      const errorBody = await response.json()
      errorMessage = errorBody.error || errorMessage
    } catch {
      // Ignore JSON parse errors and keep the status-based message.
    }

    throw new Error(errorMessage)
  }

  return response.json()
}

export async function fetchBrownEventsSnapshot() {
  const response = await fetch(apiUrl('/api/brown-events/snapshot'))

  if (!response.ok) {
    let errorMessage = `Brown Events request failed with ${response.status}`

    try {
      const errorBody = await response.json()
      errorMessage = errorBody.error || errorMessage
    } catch {
      // Ignore JSON parse errors and keep the status-based message.
    }

    throw new Error(errorMessage)
  }

  return response.json()
}

export async function fetchBrownDiningSnapshot() {
  const response = await fetch(apiUrl('/api/brown-dining/snapshot'))

  if (!response.ok) {
    let errorMessage = `Brown Dining request failed with ${response.status}`

    try {
      const errorBody = await response.json()
      errorMessage = errorBody.error || errorMessage
    } catch {
      // Ignore JSON parse errors and keep the status-based message.
    }

    throw new Error(errorMessage)
  }

  return response.json()
}

export async function fetchWhoopStatus() {
  const response = await fetch(apiUrl('/api/whoop/status'))

  if (!response.ok) {
    let errorMessage = `WHOOP status request failed with ${response.status}`

    try {
      const errorBody = await response.json()
      errorMessage = errorBody.error || errorMessage
    } catch {
      // Ignore JSON parse errors and keep the status-based message.
    }

    throw new Error(errorMessage)
  }

  return response.json()
}

export async function fetchWhoopSnapshot() {
  const response = await fetch(apiUrl('/api/whoop/snapshot'))

  if (!response.ok) {
    let errorMessage = `WHOOP snapshot request failed with ${response.status}`

    try {
      const errorBody = await response.json()
      errorMessage = errorBody.error || errorMessage
    } catch {
      // Ignore JSON parse errors and keep the status-based message.
    }

    throw new Error(errorMessage)
  }

  return response.json()
}

export async function disconnectWhoop() {
  const response = await fetch(apiUrl('/api/whoop/disconnect'), {
    method: 'POST',
  })

  if (!response.ok) {
    let errorMessage = `WHOOP disconnect request failed with ${response.status}`

    try {
      const errorBody = await response.json()
      errorMessage = errorBody.error || errorMessage
    } catch {
      // Ignore JSON parse errors and keep the status-based message.
    }

    throw new Error(errorMessage)
  }

  return response.json()
}
