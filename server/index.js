import fs from 'node:fs'
import express from 'express'
import { getEnvLoadStatus, loadLocalEnv } from './loadEnv.js'
import { getOpenAiModelRoutingDiagnostic } from './openAiRouteConfig.js'
import {
  getNorthlineUserDataDirectory,
  resolveRuntimeConfigPath,
} from './runtimePaths.js'

loadLocalEnv()

const [
  backgroundProvider,
  aiSuggestions,
  brownDining,
  brownEvents,
  combinedContextDiagnostic,
  dailyBriefing,
  googleCalendar,
  googleSheets,
  notificationInsights,
  parsingFilteringDiagnostic,
  routingDiagnostic,
  sourceSnapshotDiagnostic,
  templateDiagnostic,
  todoistTasks,
  weekAheadForecast,
  whoop,
] = await Promise.all([
  import('./backgroundProvider.js'),
  import('./aiSuggestions.js'),
  import('./brownDining.js'),
  import('./brownEvents.js'),
  import('./combinedContextDiagnostic.js'),
  import('./dailyBriefing.js'),
  import('./googleCalendar.js'),
  import('./googleSheets.js'),
  import('./notificationInsights.js'),
  import('./parsingFilteringDiagnostic.js'),
  import('./routingDiagnostic.js'),
  import('./sourceSnapshotDiagnostic.js'),
  import('./templateDiagnostic.js'),
  import('./todoistTasks.js'),
  import('./weekAheadForecast.js'),
  import('./whoop.js'),
])

const {
  buildErrorFallbackBackground,
  getBackgroundConfiguration,
  getDailyBackground,
  refreshDailyBackground,
} = backgroundProvider
const { generateAiSuggestion } = aiSuggestions
const { getBrownDiningSnapshot } = brownDining
const { getBrownEventsSnapshot } = brownEvents
const {
  buildCombinedContextDiagnostic,
  isCombinedContextDiagnosticEnabled,
  renderCombinedContextDiagnostic,
} = combinedContextDiagnostic
const { generateDailyBriefing } = dailyBriefing
const { getGoogleCalendarSnapshot } = googleCalendar
const { getGoogleSheetsSnapshot } = googleSheets
const { generateNotificationInsights } = notificationInsights
const {
  buildParsingFilteringDiagnostic,
  isParsingFilteringDiagnosticEnabled,
  renderParsingFilteringDiagnostic,
} = parsingFilteringDiagnostic
const {
  buildRoutingDiagnostic,
  isRoutingDiagnosticEnabled,
  renderRoutingDiagnostic,
} = routingDiagnostic
const {
  buildSourceSnapshotDiagnostic,
  isSourceSnapshotDiagnosticEnabled,
  renderSourceSnapshotDiagnostic,
} = sourceSnapshotDiagnostic
const {
  buildTemplateDiagnostic,
  isTemplateDiagnosticEnabled,
  renderTemplateDiagnostic,
} = templateDiagnostic
const { getTodoistTasksSnapshot } = todoistTasks
const { generateWeekAheadForecast } = weekAheadForecast
const {
  buildWhoopAuthorizationUrl,
  createWhoopOAuthState,
  deleteWhoopToken,
  exchangeWhoopCodeForToken,
  getWhoopAuthStartDiagnostics,
  getWhoopConfiguration,
  getWhoopOAuthDiagnostic,
  getWhoopRedirectUriWarnings,
  getWhoopSnapshot,
  getWhoopStatus,
  isWhoopOAuthDiagnosticEnabled,
  isWhoopDebugEnabled,
  sanitizeWhoopErrorPayload,
  validateWhoopOAuthState,
  whoopTokenPath,
} = whoop

const app = express()
const port = Number(process.env.PORT || 3001)

function getAllowedCorsOrigin(origin) {
  const normalizedOrigin = String(origin ?? '').trim()

  if (!normalizedOrigin) {
    return ''
  }

  if (
    normalizedOrigin === 'northline://app' ||
    normalizedOrigin === 'http://127.0.0.1:5173' ||
    normalizedOrigin === 'http://localhost:5173'
  ) {
    return normalizedOrigin
  }

  return ''
}

app.use((request, response, next) => {
  const allowedOrigin = getAllowedCorsOrigin(request.headers.origin)

  if (allowedOrigin) {
    response.setHeader('Access-Control-Allow-Origin', allowedOrigin)
    response.setHeader('Vary', 'Origin')
    response.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  }

  if (request.method === 'OPTIONS') {
    response.status(allowedOrigin ? 204 : 403).end()
    return
  }

  next()
})

app.use(express.json())

function hasEnvValue(name) {
  return Boolean(String(process.env[name] ?? '').trim())
}

function pathExists(filePath) {
  if (!filePath) {
    return null
  }

  try {
    return fs.existsSync(filePath)
  } catch {
    return false
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function getQueryStringValue(query, name) {
  const value = query?.[name]

  if (Array.isArray(value)) {
    return String(value[0] ?? '').trim()
  }

  return String(value ?? '').trim()
}

function sanitizeDiagnosticErrorMessage(value) {
  return String(value ?? '')
    .replace(/\b(authorization|access_token|refresh_token|client_secret|api_key|token|secret)\b\s*[:=]\s*[^,\s}]+/gi, '$1=[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240)
}

function renderWhoopPage({ title, heading, paragraphs = [], details = [] }) {
  const detailList = details.length
    ? `<dl>${details
        .map(
          ({ label, value }) =>
            `<dt><strong>${escapeHtml(label)}</strong></dt><dd>${escapeHtml(value)}</dd>`,
        )
        .join('')}</dl>`
    : ''

  return `
    <!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <title>${escapeHtml(title)}</title>
        <style>
          body { font-family: system-ui, sans-serif; margin: 3rem; line-height: 1.5; max-width: 46rem; }
          dd { margin: 0 0 1rem; }
        </style>
      </head>
      <body>
        <h1>${escapeHtml(heading)}</h1>
        ${paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('')}
        ${detailList}
      </body>
    </html>
  `
}

function getSafeWhoopStateDetails(stateValidation) {
  return [
    { label: 'state present', value: stateValidation.statePresent ? 'true' : 'false' },
    { label: 'state length', value: stateValidation.stateLength },
    { label: 'state valid', value: stateValidation.stateValid ? 'true' : 'false' },
    ...(Number.isFinite(stateValidation.stateAgeSeconds)
      ? [{ label: 'state age seconds', value: stateValidation.stateAgeSeconds }]
      : []),
    ...(stateValidation.reason ? [{ label: 'state failure reason', value: stateValidation.reason }] : []),
  ]
}

async function validateWhoopCallbackState(callbackState) {
  try {
    return await validateWhoopOAuthState(callbackState)
  } catch (error) {
    return {
      statePresent: Boolean(callbackState),
      stateLength: String(callbackState ?? '').length,
      expectedStatePresent: false,
      stateValid: false,
      stateAgeSeconds: null,
      reason:
        error instanceof Error
          ? sanitizeWhoopErrorPayload(error.message)
          : 'unable_to_validate_state',
    }
  }
}

function getIntegrationConfiguration() {
  const googleServiceAccountKeyPathConfigured = hasEnvValue('GOOGLE_SERVICE_ACCOUNT_KEY_PATH')
  const googleSheetsSpreadsheetIdConfigured = hasEnvValue('GOOGLE_SHEETS_SPREADSHEET_ID')
  const googleCalendarIdConfigured = hasEnvValue('GOOGLE_CALENDAR_ID')

  return {
    openAi: {
      configured: hasEnvValue('OPENAI_API_KEY'),
      modelRouting: getOpenAiModelRoutingDiagnostic(),
    },
    todoist: {
      configured: hasEnvValue('TODOIST_API_TOKEN'),
    },
    googleSheets: {
      configured: googleSheetsSpreadsheetIdConfigured && googleServiceAccountKeyPathConfigured,
      spreadsheetIdConfigured: googleSheetsSpreadsheetIdConfigured,
      serviceAccountKeyPathConfigured: googleServiceAccountKeyPathConfigured,
    },
    googleCalendar: {
      configured: googleCalendarIdConfigured,
      calendarIdConfigured: googleCalendarIdConfigured,
      serviceAccountKeyPathConfigured: googleServiceAccountKeyPathConfigured,
    },
    brownEvents: {
      configured: hasEnvValue('BROWN_EVENTS_SOURCE_URL'),
    },
    brownDining: {
      configured: hasEnvValue('BROWN_DINING_SOURCE_URL'),
    },
    whoop: getWhoopConfiguration(),
    weather: {
      enabled: true,
    },
    focus: {
      enabled: true,
    },
    background: getBackgroundConfiguration(),
  }
}

function getGoogleServiceAccountPathExists() {
  const configuredPath = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH

  if (!String(configuredPath ?? '').trim()) {
    return null
  }

  return pathExists(resolveRuntimeConfigPath(configuredPath, 'credentials'))
}

function getConfiguredIntegrationFlags() {
  const googleServiceAccountPathExists = getGoogleServiceAccountPathExists()
  const whoopConfiguration = getWhoopConfiguration()

  return {
    openai: hasEnvValue('OPENAI_API_KEY'),
    todoist: hasEnvValue('TODOIST_API_TOKEN'),
    googleSheets:
      hasEnvValue('GOOGLE_SHEETS_SPREADSHEET_ID') &&
      googleServiceAccountPathExists === true,
    googleCalendar:
      hasEnvValue('GOOGLE_CALENDAR_ID') &&
      googleServiceAccountPathExists === true,
    whoop: whoopConfiguration.configured,
    pexels: hasEnvValue('PEXELS_API_KEY'),
    brownEvents: hasEnvValue('BROWN_EVENTS_SOURCE_URL'),
    brownDining: hasEnvValue('BROWN_DINING_SOURCE_URL'),
  }
}

function getConfigStatus() {
  const currentEnvStatus = getEnvLoadStatus()

  return {
    service: 'northline-backend',
    env: {
      envPathChecked: currentEnvStatus.envPathChecked,
      envPathExists: currentEnvStatus.envPathExists,
      userDataDir: getNorthlineUserDataDirectory(),
      loaded: currentEnvStatus.loaded,
      ...(currentEnvStatus.error ? { error: currentEnvStatus.error } : {}),
    },
    configured: getConfiguredIntegrationFlags(),
    files: {
      googleServiceAccountPathExists: getGoogleServiceAccountPathExists(),
      whoopTokenPathExists: pathExists(whoopTokenPath),
    },
  }
}

function logStartupConfiguration() {
  const configStatus = getConfigStatus()
  const configuredSummary = Object.entries(configStatus.configured)
    .map(([name, configured]) => `${name}=${configured}`)
    .join(' ')

  console.log(`Northline env path checked: ${configStatus.env.envPathChecked || 'none'}`)
  console.log(`Northline env file exists: ${configStatus.env.envPathExists}`)
  console.log(`Northline env loaded: ${configStatus.env.loaded}`)
  console.log(`Northline configured integrations: ${configuredSummary}`)
}

logStartupConfiguration()

app.get('/api/health', (_request, response) => {
  response.json({
    status: 'ok',
    service: 'northline-backend',
    timestamp: new Date().toISOString(),
    environment: 'local',
    integrations: getIntegrationConfiguration(),
  })
})

app.get('/api/config/status', (_request, response) => {
  response.json(getConfigStatus())
})

app.get('/api/dev/source-snapshot-diagnostic', async (request, response) => {
  if (!isSourceSnapshotDiagnosticEnabled()) {
    response.status(404).json({
      error: 'Source snapshot diagnostics are available only in development.',
    })
    return
  }

  try {
    const diagnostic = await buildSourceSnapshotDiagnostic({
      weatherLocation:
        getQueryStringValue(request.query, 'weatherLocation') ||
        getQueryStringValue(request.query, 'location'),
    })
    const format = getQueryStringValue(request.query, 'format').toLowerCase()

    if (format === 'text') {
      response.type('text/plain').send(renderSourceSnapshotDiagnostic(diagnostic))
      return
    }

    response.json(diagnostic)
  } catch (error) {
    response.status(500).json({
      error:
        error instanceof Error
          ? sanitizeDiagnosticErrorMessage(error.message)
          : 'Unable to build source snapshot diagnostic.',
    })
  }
})

app.get('/api/dev/parsing-filtering-diagnostic', async (request, response) => {
  if (!isParsingFilteringDiagnosticEnabled()) {
    response.status(404).json({
      error: 'Parsing/filtering diagnostics are available only in development.',
    })
    return
  }

  try {
    const diagnostic = await buildParsingFilteringDiagnostic({
      weatherLocation:
        getQueryStringValue(request.query, 'weatherLocation') ||
        getQueryStringValue(request.query, 'location'),
    })
    const format = getQueryStringValue(request.query, 'format').toLowerCase()

    if (format === 'text') {
      response.type('text/plain').send(renderParsingFilteringDiagnostic(diagnostic))
      return
    }

    response.json(diagnostic)
  } catch (error) {
    response.status(500).json({
      error:
        error instanceof Error
          ? sanitizeDiagnosticErrorMessage(error.message)
          : 'Unable to build parsing/filtering diagnostic.',
    })
  }
})

app.get('/api/dev/combined-context-diagnostic', async (request, response) => {
  if (!isCombinedContextDiagnosticEnabled()) {
    response.status(404).json({
      error: 'Combined context diagnostics are available only in development.',
    })
    return
  }

  try {
    const diagnostic = await buildCombinedContextDiagnostic({
      weatherLocation:
        getQueryStringValue(request.query, 'weatherLocation') ||
        getQueryStringValue(request.query, 'location'),
    })
    const format = getQueryStringValue(request.query, 'format').toLowerCase()

    if (format === 'text') {
      response.type('text/plain').send(renderCombinedContextDiagnostic(diagnostic))
      return
    }

    response.json(diagnostic)
  } catch (error) {
    response.status(500).json({
      error:
        error instanceof Error
          ? sanitizeDiagnosticErrorMessage(error.message)
          : 'Unable to build combined context diagnostic.',
    })
  }
})

app.get('/api/dev/template-diagnostic', async (request, response) => {
  if (!isTemplateDiagnosticEnabled()) {
    response.status(404).json({
      error: 'Template diagnostics are available only in development.',
    })
    return
  }

  try {
    const diagnostic = await buildTemplateDiagnostic({
      weatherLocation:
        getQueryStringValue(request.query, 'weatherLocation') ||
        getQueryStringValue(request.query, 'location'),
    })
    const format = getQueryStringValue(request.query, 'format').toLowerCase()

    if (format === 'text') {
      response.type('text/plain').send(renderTemplateDiagnostic(diagnostic))
      return
    }

    response.json(diagnostic)
  } catch (error) {
    response.status(500).json({
      error:
        error instanceof Error
          ? sanitizeDiagnosticErrorMessage(error.message)
          : 'Unable to build template diagnostic.',
    })
  }
})

app.get('/api/dev/routing-diagnostic', async (request, response) => {
  if (!isRoutingDiagnosticEnabled()) {
    response.status(404).json({
      error: 'Routing diagnostics are available only in development.',
    })
    return
  }

  try {
    const diagnostic = await buildRoutingDiagnostic({
      weatherLocation:
        getQueryStringValue(request.query, 'weatherLocation') ||
        getQueryStringValue(request.query, 'location'),
    })
    const format = getQueryStringValue(request.query, 'format').toLowerCase()

    if (format === 'text') {
      response.type('text/plain').send(renderRoutingDiagnostic(diagnostic))
      return
    }

    response.json(diagnostic)
  } catch (error) {
    response.status(500).json({
      error:
        error instanceof Error
          ? sanitizeDiagnosticErrorMessage(error.message)
          : 'Unable to build routing diagnostic.',
    })
  }
})

app.get('/api/dev/whoop-oauth-diagnostic', async (_request, response) => {
  if (!isWhoopOAuthDiagnosticEnabled()) {
    response.status(404).json({
      error: 'WHOOP OAuth diagnostics are available only in development.',
    })
    return
  }

  try {
    response.json(await getWhoopOAuthDiagnostic())
  } catch (error) {
    response.status(500).json({
      error:
        error instanceof Error
          ? sanitizeDiagnosticErrorMessage(error.message)
          : 'Unable to build WHOOP OAuth diagnostic.',
    })
  }
})

app.get('/api/background/today', async (_request, response) => {
  try {
    response.json(await getDailyBackground())
  } catch {
    response.json(buildErrorFallbackBackground())
  }
})

app.post('/api/background/refresh', async (_request, response) => {
  try {
    response.json(await refreshDailyBackground())
  } catch {
    response.json(buildErrorFallbackBackground())
  }
})

app.post('/api/ai/suggestions', async (request, response) => {
  try {
    const context = {
      currentDate: request.body?.currentDate ?? new Date().toISOString(),
      weatherSummary: request.body?.weatherSummary ?? 'Weather unavailable',
      focusTotal: request.body?.focusTotal ?? 0,
      visibleSuggestions: Array.isArray(request.body?.visibleSuggestions)
        ? request.body.visibleSuggestions
        : [],
      sourceContext:
        request.body?.sourceContext &&
        typeof request.body.sourceContext === 'object' &&
        !Array.isArray(request.body.sourceContext)
          ? request.body.sourceContext
          : {},
      promptText: request.body?.promptText ?? '',
      manualReadiness:
        typeof request.body?.manualReadiness === 'string'
          ? request.body.manualReadiness.slice(0, 500)
          : '',
      feedbackSummary:
        typeof request.body?.feedbackSummary === 'string'
          ? request.body.feedbackSummary.slice(0, 900)
          : '',
      aiPreferenceSummary:
        typeof request.body?.aiPreferenceSummary === 'string'
          ? request.body.aiPreferenceSummary.slice(0, 1000)
          : '',
    }

    const suggestion = await generateAiSuggestion(context)
    response.json(suggestion)
  } catch (error) {
    response.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to generate AI suggestion',
    })
  }
})

app.post('/api/briefing/daily', async (request, response) => {
  try {
    const briefing = await generateDailyBriefing({
      body: request.body ?? {},
    })

    response.json(briefing)
  } catch (error) {
    response.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to generate Daily AI Briefing',
    })
  }
})

app.post('/api/ai/notification-insights', async (request, response) => {
  try {
    const insights = await generateNotificationInsights({
      body: request.body ?? {},
    })

    response.json(insights)
  } catch (error) {
    response.status(500).json({
      error:
        error instanceof Error
          ? sanitizeDiagnosticErrorMessage(error.message)
          : 'Unable to generate notification AI insights',
      diagnostic:
        error && typeof error === 'object' && error.diagnostic && typeof error.diagnostic === 'object'
          ? error.diagnostic
          : undefined,
    })
  }
})

app.post('/api/forecast/week', async (request, response) => {
  try {
    const forecast = await generateWeekAheadForecast({
      body: request.body ?? {},
    })

    response.json(forecast)
  } catch (error) {
    response.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to generate Week Ahead Forecast',
    })
  }
})

app.get('/api/todoist/tasks', async (_request, response) => {
  try {
    const snapshot = await getTodoistTasksSnapshot()
    response.json(snapshot)
  } catch (error) {
    response.status(502).json({
      error: error instanceof Error ? error.message : 'Unable to load Todoist tasks',
    })
  }
})

app.get('/api/google-sheets/snapshot', async (_request, response) => {
  try {
    const snapshot = await getGoogleSheetsSnapshot()
    response.json(snapshot)
  } catch (error) {
    response.status(502).json({
      error: error instanceof Error ? error.message : 'Unable to load Google Sheets data',
    })
  }
})

app.get('/api/google-calendar/snapshot', async (_request, response) => {
  try {
    const snapshot = await getGoogleCalendarSnapshot()
    response.json(snapshot)
  } catch (error) {
    response.status(502).json({
      error: error instanceof Error ? error.message : 'Unable to load Google Calendar data',
    })
  }
})

app.get('/api/brown-events/snapshot', async (_request, response) => {
  try {
    const snapshot = await getBrownEventsSnapshot()
    response.json(snapshot)
  } catch (error) {
    response.status(502).json({
      error: error instanceof Error ? error.message : 'Unable to load Brown Events data',
    })
  }
})

app.get('/api/brown-dining/snapshot', async (_request, response) => {
  try {
    const snapshot = await getBrownDiningSnapshot()
    response.json(snapshot)
  } catch (error) {
    response.status(502).json({
      error: error instanceof Error ? error.message : 'Unable to load Brown Dining data',
    })
  }
})

app.get('/api/whoop/auth/start', async (_request, response) => {
  try {
    const diagnostics = getWhoopAuthStartDiagnostics()

    if (diagnostics.redirectUriWarnings.length) {
      console.warn('WHOOP OAuth redirect URI warning', {
        redirectUri: diagnostics.redirectUri,
        warnings: diagnostics.redirectUriWarnings,
        commonMismatches: [
          'localhost vs 127.0.0.1',
          'http vs https',
          'missing port',
          'trailing slash',
          'different callback path',
        ],
      })
    }

    if (!diagnostics.clientIdPresent || !diagnostics.redirectUri) {
      throw new Error('WHOOP_CLIENT_ID and WHOOP_REDIRECT_URI must be configured before connecting WHOOP.')
    }

    const stateRecord = await createWhoopOAuthState()
    const stateDiagnostics = {
      statePresent: true,
      stateLength: String(stateRecord.state ?? '').length,
    }

    if (isWhoopDebugEnabled()) {
      console.log('WHOOP OAuth auth/start diagnostics', {
        ...diagnostics,
        state: stateDiagnostics,
      })
    }

    response.redirect(buildWhoopAuthorizationUrl({ state: stateRecord.state }))
  } catch (error) {
    response.status(400).json({
      error:
        error instanceof Error
          ? error.message
          : 'WHOOP OAuth is not configured.',
    })
  }
})

app.get('/api/whoop/auth/callback', async (request, response) => {
  const errorCode = getQueryStringValue(request.query, 'error')
  const callbackState = getQueryStringValue(request.query, 'state')
  const stateValidation = await validateWhoopCallbackState(callbackState)

  if (isWhoopDebugEnabled()) {
    console.log('WHOOP OAuth callback state diagnostics', stateValidation)
  }

  if (errorCode) {
    const safeCallbackError = {
      error: sanitizeWhoopErrorPayload(errorCode),
      errorDescription: sanitizeWhoopErrorPayload(
        getQueryStringValue(request.query, 'error_description'),
      ),
      errorUri: sanitizeWhoopErrorPayload(getQueryStringValue(request.query, 'error_uri')),
      state: callbackState ? 'present' : 'missing',
      stateValidation,
      redirectUriWarnings: getWhoopRedirectUriWarnings(),
    }

    console.warn('WHOOP OAuth callback error', safeCallbackError)

    response.status(400).type('html').send(renderWhoopPage({
      title: 'WHOOP authorization failed',
      heading: 'WHOOP authorization failed',
      paragraphs: [
        'WHOOP returned an authorization error before Northline received an OAuth code.',
        'No secrets, tokens, or authorization code values are shown on this page.',
        'Verify the WHOOP dashboard redirect URI exactly matches the backend redirect URI.',
      ],
      details: [
        { label: 'error', value: safeCallbackError.error || 'unknown' },
        ...(safeCallbackError.errorDescription
          ? [{ label: 'error_description', value: safeCallbackError.errorDescription }]
          : []),
        ...(safeCallbackError.errorUri
          ? [{ label: 'error_uri', value: safeCallbackError.errorUri }]
          : []),
        { label: 'state', value: safeCallbackError.state },
        ...getSafeWhoopStateDetails(stateValidation),
        ...(safeCallbackError.redirectUriWarnings.length
          ? [{ label: 'redirect URI warnings', value: safeCallbackError.redirectUriWarnings.join(' ') }]
          : []),
      ],
    }))
    return
  }

  if (!stateValidation.stateValid) {
    console.warn('WHOOP OAuth state validation failed', stateValidation)

    response.status(400).type('html').send(renderWhoopPage({
      title: 'WHOOP state validation failed',
      heading: 'WHOOP authorization failed',
      paragraphs: [
        'Northline rejected the OAuth callback because its state value was missing, expired, or did not match the state created at authorization start.',
        'No secrets, tokens, or authorization code values are shown on this page.',
        'Start the WHOOP connection again from Northline.',
      ],
      details: getSafeWhoopStateDetails(stateValidation),
    }))
    return
  }

  const code = getQueryStringValue(request.query, 'code')

  if (!code) {
    console.warn('WHOOP OAuth callback missing code', {
      errorPresent: Boolean(getQueryStringValue(request.query, 'error')),
      state: callbackState ? 'present' : 'missing',
      stateValidation,
      redirectUriWarnings: getWhoopRedirectUriWarnings(),
    })

    response.status(400).type('html').send(renderWhoopPage({
      title: 'WHOOP connection missing code',
      heading: 'WHOOP was not connected',
      paragraphs: [
        'The callback did not include an OAuth code or an explicit WHOOP error.',
        'No authorization code values were logged or shown.',
      ],
      details: getWhoopRedirectUriWarnings().length
        ? [
            ...getSafeWhoopStateDetails(stateValidation),
            { label: 'redirect URI warnings', value: getWhoopRedirectUriWarnings().join(' ') },
          ]
        : getSafeWhoopStateDetails(stateValidation),
    }))
    return
  }

  try {
    await exchangeWhoopCodeForToken(code)
    response.type('html').send(renderWhoopPage({
      title: 'WHOOP connected',
      heading: 'WHOOP connected',
      paragraphs: ['You can return to Northline. Tokens were saved on the backend only.'],
    }))
  } catch (error) {
    const safeTokenError = {
      status: error?.status ?? null,
      message:
        error instanceof Error
          ? sanitizeWhoopErrorPayload(error.safeMessage ?? error.message)
          : 'WHOOP token exchange failed.',
      body: sanitizeWhoopErrorPayload(error?.safeBody ?? ''),
      redirectUriWarnings: getWhoopRedirectUriWarnings(),
    }

    console.error('WHOOP OAuth token exchange failed', safeTokenError)

    response.status(502).type('html').send(renderWhoopPage({
      title: 'WHOOP connection failed',
      heading: 'WHOOP token exchange failed',
      paragraphs: [
        'Northline received an OAuth callback, but the backend could not exchange it for tokens.',
        'No client secret, authorization code, access token, or refresh token values were logged or shown.',
      ],
      details: [
        ...(safeTokenError.status ? [{ label: 'HTTP status', value: safeTokenError.status }] : []),
        { label: 'safe message', value: safeTokenError.message },
        ...(safeTokenError.body ? [{ label: 'safe WHOOP response', value: safeTokenError.body }] : []),
        ...(safeTokenError.redirectUriWarnings.length
          ? [{ label: 'redirect URI warnings', value: safeTokenError.redirectUriWarnings.join(' ') }]
          : []),
      ],
    }))
  }
})

app.post('/api/whoop/disconnect', async (_request, response) => {
  await deleteWhoopToken()
  response.json({
    mode: 'not_connected',
    configured: getWhoopConfiguration().configured,
    connected: false,
  })
})

app.get('/api/whoop/status', async (_request, response) => {
  response.json(await getWhoopStatus())
})

app.get('/api/whoop/snapshot', async (_request, response) => {
  response.json(await getWhoopSnapshot())
})

app.listen(port, () => {
  console.log(`Northline backend listening on http://127.0.0.1:${port}`)
})
