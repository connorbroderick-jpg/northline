import { randomBytes, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { getRuntimeDataPath } from './runtimePaths.js'

const WHOOP_AUTHORIZATION_URL = 'https://api.prod.whoop.com/oauth/oauth2/auth'
const WHOOP_TOKEN_URL = 'https://api.prod.whoop.com/oauth/oauth2/token'
const WHOOP_API_BASE_URL = 'https://api.prod.whoop.com/developer/v2'
const WHOOP_READ_SCOPES = ['read:recovery', 'read:sleep', 'read:cycles', 'read:workout']
const EXPECTED_LOCAL_WHOOP_REDIRECT_URI = 'http://localhost:3001/api/whoop/auth/callback'
const WHOOP_TOKEN_PATH = getRuntimeDataPath('tokens', 'whoop-token.json')
const WHOOP_STATE_PATH = getRuntimeDataPath('tokens', 'whoop-oauth-state.json')
const TOKEN_REFRESH_WINDOW_MS = 5 * 60 * 1000
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000
const DAY_IN_MS = 24 * 60 * 60 * 1000
const KILOJOULE_PER_CALORIE = 4.184
const SENSITIVE_WHOOP_FIELDS = new Set([
  'access_token',
  'authorization',
  'client_id',
  'client_secret',
  'code',
  'id_token',
  'refresh_token',
  'token',
])
const SENSITIVE_WHOOP_FIELD_PATTERN = [...SENSITIVE_WHOOP_FIELDS]
  .map((fieldName) => fieldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|')

function hasEnvValue(name) {
  return Boolean(String(process.env[name] ?? '').trim())
}

function getEnvValue(name) {
  return String(process.env[name] ?? '').trim()
}

function isEnvFlagEnabled(name, defaultValue = false) {
  const value = getEnvValue(name).toLowerCase()

  if (!value) {
    return defaultValue
  }

  return ['1', 'true', 'yes', 'on'].includes(value)
}

export function isWhoopDebugEnabled() {
  return isEnvFlagEnabled('WHOOP_DEBUG', false)
}

function shouldRequestOfflineScope() {
  return isEnvFlagEnabled('WHOOP_REQUEST_OFFLINE', true)
}

export function getWhoopScopeList() {
  return [
    ...(shouldRequestOfflineScope() ? ['offline'] : []),
    ...WHOOP_READ_SCOPES,
  ]
}

export function getWhoopScopeString() {
  return getWhoopScopeList().join(' ')
}

export function getWhoopConfiguration() {
  const clientIdConfigured = hasEnvValue('WHOOP_CLIENT_ID')
  const clientSecretConfigured = hasEnvValue('WHOOP_CLIENT_SECRET')
  const redirectUriConfigured = hasEnvValue('WHOOP_REDIRECT_URI')

  return {
    configured: clientIdConfigured && clientSecretConfigured && redirectUriConfigured,
    clientIdConfigured,
    clientSecretConfigured,
    redirectUriConfigured,
    requestOffline: shouldRequestOfflineScope(),
  }
}

function shouldExposeWhoopRuntimeDiagnostics() {
  if (isEnvFlagEnabled('NORTHLINE_RUNTIME_DIAGNOSTICS', false)) {
    return true
  }

  return process.env.NODE_ENV !== 'production' && !isEnvFlagEnabled('NORTHLINE_PACKAGED', false)
}

function getWhoopSafeRuntimeDiagnostics(token = null, configuration = getWhoopConfiguration(), overrides = {}) {
  const hasAccessToken = Boolean(token?.access_token)
  const hasRefreshToken = Boolean(token?.refresh_token)
  const expiresAt = token?.expires_at ?? token?.expiresAt ?? null
  const lastSyncedAt = token?.last_synced_at ?? token?.lastSyncedAt ?? null
  const connected = overrides.connected ?? Boolean(hasAccessToken || hasRefreshToken)

  return {
    tokenPath: WHOOP_TOKEN_PATH,
    hasAccessToken,
    hasRefreshToken,
    expiresAt,
    lastSyncedAt,
    configured: configuration.configured,
    connected,
    reauthRequired: Boolean(
      configuration.configured &&
        (!connected || (!hasRefreshToken && (!hasAccessToken || isTokenExpiringSoon(token)))),
    ),
  }
}

function withWhoopRuntimeDiagnostics(snapshot, token = null, overrides = {}) {
  if (!shouldExposeWhoopRuntimeDiagnostics()) {
    return snapshot
  }

  return {
    ...snapshot,
    ...getWhoopSafeRuntimeDiagnostics(token, getWhoopConfiguration(), {
      connected: snapshot?.connected,
      ...overrides,
    }),
  }
}

export function getWhoopRedirectUriWarnings() {
  const redirectUri = getEnvValue('WHOOP_REDIRECT_URI')
  const warnings = []

  if (!redirectUri) {
    return ['WHOOP_REDIRECT_URI is missing.']
  }

  if (redirectUri !== EXPECTED_LOCAL_WHOOP_REDIRECT_URI) {
    warnings.push(
      `WHOOP_REDIRECT_URI differs from expected local value ${EXPECTED_LOCAL_WHOOP_REDIRECT_URI}. The WHOOP dashboard redirect URI must match exactly.`,
    )
  }

  try {
    const parsedRedirectUri = new URL(redirectUri)

    if (parsedRedirectUri.hostname === '127.0.0.1') {
      warnings.push('Redirect URI uses 127.0.0.1; WHOOP may require the dashboard value to match localhost exactly.')
    }

    if (parsedRedirectUri.protocol !== 'http:') {
      warnings.push('Redirect URI protocol differs from the expected local http value.')
    }

    if (parsedRedirectUri.port !== '3001') {
      warnings.push('Redirect URI port differs from the expected local backend port 3001.')
    }

    if (parsedRedirectUri.pathname !== '/api/whoop/auth/callback') {
      warnings.push('Redirect URI callback path differs from /api/whoop/auth/callback.')
    }

    if (redirectUri.endsWith('/')) {
      warnings.push('Redirect URI has a trailing slash; the WHOOP dashboard value must match that exactly.')
    }
  } catch {
    warnings.push('WHOOP_REDIRECT_URI is not a valid URL.')
  }

  return [...new Set(warnings)]
}

export function getWhoopAuthStartDiagnostics() {
  const authorizationUrl = new URL(WHOOP_AUTHORIZATION_URL)

  return {
    authorizationHost: authorizationUrl.host,
    authorizationPath: authorizationUrl.pathname,
    redirectUri: getEnvValue('WHOOP_REDIRECT_URI') || null,
    requestedScopes: getWhoopScopeList(),
    clientIdPresent: hasEnvValue('WHOOP_CLIENT_ID'),
    requestOffline: shouldRequestOfflineScope(),
    redirectUriWarnings: getWhoopRedirectUriWarnings(),
  }
}

function buildSafeWhoopStateDiagnostics({
  valid = false,
  reason = null,
  callbackState = '',
  storedState = null,
  stateAgeSeconds = null,
} = {}) {
  return {
    statePresent: Boolean(callbackState),
    stateLength: String(callbackState ?? '').length,
    expectedStatePresent: Boolean(storedState?.state),
    stateValid: Boolean(valid),
    stateAgeSeconds,
    ...(reason ? { reason } : {}),
  }
}

function getStoredStateAgeSeconds(storedState, now = Date.now()) {
  const createdAtTime = new Date(storedState?.createdAt ?? '').getTime()

  if (Number.isNaN(createdAtTime)) {
    return null
  }

  return Math.max(0, Math.round((now - createdAtTime) / 1000))
}

function timingSafeStateEquals(leftValue, rightValue) {
  const left = Buffer.from(String(leftValue ?? ''))
  const right = Buffer.from(String(rightValue ?? ''))

  if (left.length !== right.length) {
    return false
  }

  return timingSafeEqual(left, right)
}

function buildNotConnectedSnapshot(message = 'WHOOP is not connected.') {
  const configuration = getWhoopConfiguration()

  return withWhoopRuntimeDiagnostics({
    mode: 'not_connected',
    configured: configuration.configured,
    connected: false,
    syncedAt: new Date().toISOString(),
    message,
  }, null, { connected: false })
}

function buildErrorSnapshot(message, token = null) {
  const configuration = getWhoopConfiguration()

  return withWhoopRuntimeDiagnostics({
    mode: 'error',
    configured: configuration.configured,
    connected: true,
    syncedAt: new Date().toISOString(),
    message: message || 'Unable to load WHOOP snapshot.',
  }, token, { connected: true })
}

function parseScopes(scopeValue) {
  return String(scopeValue ?? '')
    .split(/\s+/)
    .map((scope) => scope.trim())
    .filter(Boolean)
}

function getTokenExpiresAt(token) {
  const expiresAt = token?.expires_at ?? token?.expiresAt

  if (!expiresAt) {
    return null
  }

  const expiresAtTime = new Date(expiresAt).getTime()

  return Number.isNaN(expiresAtTime) ? null : new Date(expiresAtTime)
}

function isTokenExpiringSoon(token, now = new Date()) {
  const expiresAt = getTokenExpiresAt(token)

  if (!expiresAt) {
    return true
  }

  return expiresAt.getTime() - now.getTime() <= TOKEN_REFRESH_WINDOW_MS
}

function redactSensitiveText(value) {
  return String(value ?? '')
    .replace(
      new RegExp(`\\b(${SENSITIVE_WHOOP_FIELD_PATTERN})(=|%3D)([^&\\s]+)`, 'gi'),
      (_match, key, separator) => `${key}${separator}[redacted]`,
    )
    .replace(
      new RegExp(`(["']?)(\\b(?:${SENSITIVE_WHOOP_FIELD_PATTERN})\\b)\\1\\s*:\\s*(["'])?[^"',}\\s]+\\3?`, 'gi'),
      (_match, quote, key) => `${quote}${key}${quote}:[redacted]`,
    )
}

function sanitizeWhoopErrorMessage(value) {
  const redactedValue = redactSensitiveText(value)

  return redactedValue
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220)
}

function redactSensitiveValue(key, value) {
  if (SENSITIVE_WHOOP_FIELDS.has(String(key ?? '').toLowerCase())) {
    return '[redacted]'
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveValue(key, item))
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        redactSensitiveValue(childKey, childValue),
      ]),
    )
  }

  if (typeof value === 'string') {
    return sanitizeWhoopErrorMessage(value)
  }

  return value
}

export function sanitizeWhoopErrorPayload(value) {
  const rawValue = String(value ?? '').trim()

  if (!rawValue) {
    return ''
  }

  try {
    return JSON.stringify(redactSensitiveValue('', JSON.parse(rawValue))).slice(0, 1000)
  } catch {
    return sanitizeWhoopErrorMessage(rawValue)
  }
}

function buildWhoopTokenRequestError(status, errorText) {
  const safeBody = sanitizeWhoopErrorPayload(errorText)
  const error = new Error(
    safeBody
      ? `WHOOP token request failed with ${status}: ${safeBody}`
      : `WHOOP token request failed with ${status}`,
  )

  error.status = status
  error.safeBody = safeBody
  error.safeMessage = sanitizeWhoopErrorMessage(error.message)
  return error
}

function normalizeTokenPayload(payload, previousToken = {}) {
  const savedAt = new Date().toISOString()
  const expiresIn = Number(payload.expires_in ?? payload.expiresIn ?? previousToken.expires_in)
  const expiresAt = Number.isFinite(expiresIn) && expiresIn > 0
    ? new Date(Date.now() + expiresIn * 1000).toISOString()
    : payload.expires_at ?? payload.expiresAt ?? previousToken.expires_at ?? null

  return {
    access_token: payload.access_token ?? previousToken.access_token ?? null,
    refresh_token: payload.refresh_token ?? previousToken.refresh_token ?? null,
    expires_at: expiresAt,
    expires_in: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : null,
    scope: payload.scope ?? previousToken.scope ?? getWhoopScopeString(),
    token_type: payload.token_type ?? previousToken.token_type ?? 'Bearer',
    saved_at: savedAt,
    last_synced_at: previousToken.last_synced_at ?? previousToken.lastSyncedAt ?? null,
  }
}

async function ensureWhoopTokenDirectory() {
  await fs.mkdir(path.dirname(WHOOP_TOKEN_PATH), { recursive: true })
}

export async function readWhoopToken() {
  try {
    const tokenJson = await fs.readFile(WHOOP_TOKEN_PATH, 'utf8')
    return JSON.parse(tokenJson)
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return null
    }

    throw new Error('WHOOP token file could not be read.', { cause: error })
  }
}

export async function saveWhoopToken(token) {
  await ensureWhoopTokenDirectory()
  await fs.writeFile(`${WHOOP_TOKEN_PATH}.tmp`, `${JSON.stringify(token, null, 2)}\n`, 'utf8')
  await fs.rename(`${WHOOP_TOKEN_PATH}.tmp`, WHOOP_TOKEN_PATH)
  return token
}

export async function deleteWhoopToken() {
  await fs.rm(WHOOP_TOKEN_PATH, { force: true })
}

function generateWhoopOAuthState() {
  return randomBytes(24).toString('hex')
}

export async function readWhoopOAuthState() {
  try {
    const stateJson = await fs.readFile(WHOOP_STATE_PATH, 'utf8')
    return JSON.parse(stateJson)
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return null
    }

    throw new Error('WHOOP OAuth state file could not be read.', { cause: error })
  }
}

export async function saveWhoopOAuthState(state) {
  const stateRecord = {
    state,
    createdAt: new Date().toISOString(),
  }

  await ensureWhoopTokenDirectory()
  await fs.writeFile(`${WHOOP_STATE_PATH}.tmp`, `${JSON.stringify(stateRecord, null, 2)}\n`, 'utf8')
  await fs.rename(`${WHOOP_STATE_PATH}.tmp`, WHOOP_STATE_PATH)

  return stateRecord
}

export async function deleteWhoopOAuthState() {
  await fs.rm(WHOOP_STATE_PATH, { force: true })
}

export async function createWhoopOAuthState() {
  return saveWhoopOAuthState(generateWhoopOAuthState())
}

export async function validateWhoopOAuthState(callbackState) {
  const stateValue = String(callbackState ?? '').trim()
  let storedState
  let stateAgeSeconds

  try {
    storedState = await readWhoopOAuthState()
    stateAgeSeconds = getStoredStateAgeSeconds(storedState)
  } catch (error) {
    await deleteWhoopOAuthState()

    return buildSafeWhoopStateDiagnostics({
      reason: error instanceof Error ? sanitizeWhoopErrorMessage(error.message) : 'unable_to_read_state',
      callbackState: stateValue,
      storedState: null,
    })
  }

  await deleteWhoopOAuthState()

  if (!storedState?.state) {
    return buildSafeWhoopStateDiagnostics({
      reason: 'missing_expected_state',
      callbackState: stateValue,
      storedState,
      stateAgeSeconds,
    })
  }

  if (!stateValue) {
    return buildSafeWhoopStateDiagnostics({
      reason: 'missing_callback_state',
      callbackState: stateValue,
      storedState,
      stateAgeSeconds,
    })
  }

  if (stateValue.length < 8) {
    return buildSafeWhoopStateDiagnostics({
      reason: 'callback_state_too_short',
      callbackState: stateValue,
      storedState,
      stateAgeSeconds,
    })
  }

  if (stateAgeSeconds === null || stateAgeSeconds > OAUTH_STATE_TTL_MS / 1000) {
    return buildSafeWhoopStateDiagnostics({
      reason: 'state_expired',
      callbackState: stateValue,
      storedState,
      stateAgeSeconds,
    })
  }

  if (!timingSafeStateEquals(stateValue, storedState.state)) {
    return buildSafeWhoopStateDiagnostics({
      reason: 'state_mismatch',
      callbackState: stateValue,
      storedState,
      stateAgeSeconds,
    })
  }

  return buildSafeWhoopStateDiagnostics({
    valid: true,
    callbackState: stateValue,
    storedState,
    stateAgeSeconds,
  })
}

export function buildWhoopAuthorizationUrl({ state } = {}) {
  const clientId = getEnvValue('WHOOP_CLIENT_ID')
  const redirectUri = getEnvValue('WHOOP_REDIRECT_URI')

  if (!clientId || !redirectUri) {
    throw new Error('WHOOP_CLIENT_ID and WHOOP_REDIRECT_URI must be configured before connecting WHOOP.')
  }

  const url = new URL(WHOOP_AUTHORIZATION_URL)
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', getWhoopScopeString())

  if (state) {
    url.searchParams.set('state', state)
  }

  return url.toString()
}

async function requestWhoopToken(formFields) {
  const response = await fetch(WHOOP_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams(formFields),
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw buildWhoopTokenRequestError(response.status, errorText)
  }

  return response.json()
}

export async function exchangeWhoopCodeForToken(code) {
  const clientId = getEnvValue('WHOOP_CLIENT_ID')
  const clientSecret = getEnvValue('WHOOP_CLIENT_SECRET')
  const redirectUri = getEnvValue('WHOOP_REDIRECT_URI')

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error('WHOOP OAuth is not fully configured.')
  }

  const payload = await requestWhoopToken({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    client_secret: clientSecret,
  })
  const token = normalizeTokenPayload(payload)

  if (!token.access_token) {
    throw new Error('WHOOP did not return an access token.')
  }

  await saveWhoopToken(token)

  return {
    mode: 'live',
    configured: true,
    connected: true,
    scopes: parseScopes(token.scope),
    expiresAt: token.expires_at,
    refreshAvailable: Boolean(token.refresh_token),
  }
}

export async function refreshWhoopTokenIfNeeded(token = null, options = {}) {
  const currentToken = token ?? await readWhoopToken()

  if (!currentToken) {
    return {
      ok: false,
      mode: 'not_connected',
      message: 'WHOOP is not connected.',
    }
  }

  if (!options.force && !isTokenExpiringSoon(currentToken)) {
    return {
      ok: true,
      token: currentToken,
      refreshed: false,
    }
  }

  const clientId = getEnvValue('WHOOP_CLIENT_ID')
  const clientSecret = getEnvValue('WHOOP_CLIENT_SECRET')

  if (!clientId || !clientSecret) {
    return {
      ok: false,
      mode: 'not_connected',
      message: 'WHOOP_CLIENT_ID and WHOOP_CLIENT_SECRET must be configured to refresh tokens.',
    }
  }

  if (!currentToken.refresh_token) {
    return {
      ok: false,
      mode: 'error',
      message: 'WHOOP refresh token is missing. Reconnect WHOOP after the access token expires.',
    }
  }

  try {
    const payload = await requestWhoopToken({
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: currentToken.refresh_token,
      scope: 'offline',
    })
    const nextToken = normalizeTokenPayload(payload, currentToken)

    if (!nextToken.access_token || !nextToken.refresh_token) {
      return {
        ok: false,
        mode: 'error',
        message: 'WHOOP token refresh did not return a usable token pair.',
      }
    }

    await saveWhoopToken(nextToken)

    return {
      ok: true,
      token: nextToken,
      refreshed: true,
    }
  } catch (error) {
    return {
      ok: false,
      mode: 'error',
      status: error?.status ?? null,
      safeBody: error?.safeBody ?? '',
      message:
        error instanceof Error
          ? sanitizeWhoopErrorMessage(error.safeMessage ?? error.message)
          : 'WHOOP token refresh failed.',
    }
  }
}

export async function getValidWhoopAccessToken() {
  const token = await readWhoopToken()
  const refreshResult = await refreshWhoopTokenIfNeeded(token)

  if (!refreshResult.ok) {
    return refreshResult
  }

  if (!refreshResult.token.access_token) {
    return {
      ok: false,
      mode: 'error',
      message: 'WHOOP access token is missing. Reconnect WHOOP.',
    }
  }

  return {
    ok: true,
    accessToken: refreshResult.token.access_token,
    token: refreshResult.token,
    refreshed: refreshResult.refreshed,
  }
}

export async function getWhoopStatus() {
  const configuration = getWhoopConfiguration()

  try {
    const token = await readWhoopToken()
    const connected = Boolean(token?.access_token || token?.refresh_token)
    const refreshAvailable = Boolean(token?.refresh_token)

    return withWhoopRuntimeDiagnostics({
      configured: configuration.configured,
      connected,
      mode: configuration.configured && connected ? 'live' : 'not_connected',
      scopes: connected ? parseScopes(token.scope) : [],
      expiresAt: connected ? token.expires_at ?? null : null,
      lastSyncedAt: connected ? token.last_synced_at ?? null : null,
      savedAt: connected ? token.saved_at ?? null : null,
      refreshAvailable,
      refreshStatus: connected
        ? refreshAvailable
          ? 'available'
          : 'unavailable_reconnect_required_after_expiration'
        : 'not_connected',
    }, token, { connected })
  } catch (error) {
    return withWhoopRuntimeDiagnostics({
      configured: configuration.configured,
      connected: true,
      mode: 'error',
      scopes: [],
      expiresAt: null,
      lastSyncedAt: null,
      message:
        error instanceof Error
          ? sanitizeWhoopErrorMessage(error.message)
          : 'Unable to read WHOOP status.',
    }, null, { connected: true })
  }
}

function addDays(date, days) {
  return new Date(date.getTime() + days * DAY_IN_MS)
}

function toIso(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

function parseDate(value) {
  if (!value) {
    return null
  }

  const parsedDate = new Date(value)
  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate
}

function getDateKey(value) {
  const date = value instanceof Date ? value : parseDate(value)

  if (!date) {
    return ''
  }

  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function roundNumber(value, digits = 1) {
  const numericValue = Number(value)

  if (!Number.isFinite(numericValue)) {
    return null
  }

  const factor = 10 ** digits
  return Math.round(numericValue * factor) / factor
}

function kilojoulesToCalories(kilojoule) {
  const numericKilojoule = Number(kilojoule)

  if (!Number.isFinite(numericKilojoule)) {
    return null
  }

  return Math.round(numericKilojoule / KILOJOULE_PER_CALORIE)
}

function getRecordTimestamp(record) {
  return (
    record?.end ??
    record?.updated_at ??
    record?.created_at ??
    record?.start ??
    record?.measuredAt ??
    null
  )
}

function sortRecordsByRecent(records = []) {
  return [...records].sort((left, right) => {
    const leftTime = parseDate(getRecordTimestamp(left))?.getTime() ?? 0
    const rightTime = parseDate(getRecordTimestamp(right))?.getTime() ?? 0

    return rightTime - leftTime
  })
}

function getLatestScoredRecord(records = [], options = {}) {
  const candidates = sortRecordsByRecent(records).filter((record) => {
    if (options.excludeNaps && record.nap) {
      return false
    }

    return record?.score_state === 'SCORED' && record?.score
  })

  return candidates[0] ?? null
}

function getRecoveryLabel(score) {
  if (!Number.isFinite(score)) {
    return null
  }

  if (score >= 67) {
    return 'recovery high'
  }

  if (score >= 34) {
    return 'recovery medium'
  }

  return 'recovery low'
}

function getSleepLabel(performancePercentage, durationHours) {
  if (!Number.isFinite(performancePercentage) && !Number.isFinite(durationHours)) {
    return null
  }

  if (performancePercentage >= 85 || durationHours >= 7.5) {
    return 'sleep good'
  }

  if (performancePercentage >= 70 || durationHours >= 6.5) {
    return 'sleep okay'
  }

  return 'sleep poor'
}

function getStrainLabel(strain) {
  if (!Number.isFinite(strain)) {
    return null
  }

  if (strain >= 14) {
    return 'strain high'
  }

  if (strain >= 8) {
    return 'strain moderate'
  }

  return 'strain low'
}

function getSleepDurationMillis(sleepRecord) {
  const stageSummary = sleepRecord?.score?.stage_summary ?? {}
  const stageDuration =
    Number(stageSummary.total_light_sleep_time_milli ?? 0) +
    Number(stageSummary.total_slow_wave_sleep_time_milli ?? 0) +
    Number(stageSummary.total_rem_sleep_time_milli ?? 0)

  if (stageDuration > 0) {
    return stageDuration
  }

  const inBedTime = Number(stageSummary.total_in_bed_time_milli)

  if (!Number.isFinite(inBedTime)) {
    return null
  }

  const awakeTime = Number(stageSummary.total_awake_time_milli ?? 0)
  const noDataTime = Number(stageSummary.total_no_data_time_milli ?? 0)

  return Math.max(0, inBedTime - awakeTime - noDataTime)
}

function getSleepNeedMillis(sleepRecord) {
  const sleepNeeded = sleepRecord?.score?.sleep_needed ?? {}
  const totalMillis =
    Number(sleepNeeded.baseline_milli ?? 0) +
    Number(sleepNeeded.need_from_sleep_debt_milli ?? 0) +
    Number(sleepNeeded.need_from_recent_strain_milli ?? 0) +
    Number(sleepNeeded.need_from_recent_nap_milli ?? 0)

  return totalMillis > 0 ? totalMillis : null
}

function millisToHours(value) {
  const numericValue = Number(value)

  if (!Number.isFinite(numericValue)) {
    return null
  }

  return roundNumber(numericValue / 60 / 60 / 1000, 1)
}

function getCycleForDate(cycles, date) {
  const dateKey = getDateKey(date)

  return sortRecordsByRecent(cycles).find((cycle) => getDateKey(cycle.start ?? cycle.end) === dateKey) ?? null
}

function isRecordFromLocalDate(record, date = new Date()) {
  return getDateKey(record?.start ?? record?.created_at ?? record?.end) === getDateKey(date)
}

function normalizeRecovery(records) {
  const latestRecovery = getLatestScoredRecord(records)
  const score = Number(latestRecovery?.score?.recovery_score)

  return {
    score: Number.isFinite(score) ? score : null,
    hrv: roundNumber(latestRecovery?.score?.hrv_rmssd_milli, 1),
    restingHeartRate: roundNumber(latestRecovery?.score?.resting_heart_rate, 0),
    statusLabel: getRecoveryLabel(score),
    measuredAt: getRecordTimestamp(latestRecovery),
  }
}

function normalizeSleep(records) {
  const latestSleep = getLatestScoredRecord(records, { excludeNaps: true }) ?? getLatestScoredRecord(records)
  const durationHours = millisToHours(getSleepDurationMillis(latestSleep))
  const sleepNeedHours = millisToHours(getSleepNeedMillis(latestSleep))
  const performance = Number(latestSleep?.score?.sleep_performance_percentage)
  const efficiency = Number(latestSleep?.score?.sleep_efficiency_percentage)

  return {
    durationHours,
    sleepPerformancePercentage: Number.isFinite(performance) ? Math.round(performance) : null,
    sleepNeedHours,
    sleepEfficiencyPercentage: Number.isFinite(efficiency) ? Math.round(efficiency) : null,
    statusLabel: getSleepLabel(performance, durationHours),
    measuredAt: getRecordTimestamp(latestSleep),
  }
}

function normalizeStrain(cycles, now = new Date()) {
  const todayCycle = getCycleForDate(cycles, now)
  const yesterdayCycle = getCycleForDate(cycles, addDays(now, -1))
  const latestCycle = getLatestScoredRecord(cycles)
  const todayStrain = Number(todayCycle?.score?.strain)
  const yesterdayStrain = Number(yesterdayCycle?.score?.strain)
  const fallbackStrain = Number(latestCycle?.score?.strain)
  const strainForLabel = Number.isFinite(todayStrain)
    ? todayStrain
    : Number.isFinite(yesterdayStrain)
      ? yesterdayStrain
      : fallbackStrain

  return {
    today: Number.isFinite(todayStrain) ? roundNumber(todayStrain, 1) : null,
    yesterday: Number.isFinite(yesterdayStrain) ? roundNumber(yesterdayStrain, 1) : null,
    statusLabel: getStrainLabel(strainForLabel),
    measuredAt: getRecordTimestamp(todayCycle ?? yesterdayCycle ?? latestCycle),
  }
}

function normalizeLatestWorkout(workout) {
  if (!workout) {
    return null
  }

  const start = parseDate(workout.start)
  const end = parseDate(workout.end)
  const durationMinutes = start && end && end > start
    ? Math.round((end.getTime() - start.getTime()) / 60000)
    : null
  const kilojoule = roundNumber(workout.score?.kilojoule, 1)

  return {
    sportName: workout.sport_name ?? workout.sportName ?? 'workout',
    strain: roundNumber(workout.score?.strain, 1),
    kilojoule,
    estimatedCalories: kilojoulesToCalories(kilojoule),
    startedAt: workout.start ?? null,
    endedAt: workout.end ?? null,
    durationMinutes,
  }
}

function getWhoopEnergyPlanningLabels({ estimatedCalories, todayWorkoutEstimatedCalories, workouts, readiness }) {
  const labels = []
  const readinessLabel = String(readiness?.label ?? '').toLowerCase()

  if (workouts?.loggedToday) {
    labels.push('workout already logged')
  }

  if (
    (Number.isFinite(estimatedCalories) && estimatedCalories >= 3000) ||
    (Number.isFinite(todayWorkoutEstimatedCalories) && todayWorkoutEstimatedCalories >= 450)
  ) {
    labels.push('high output day')
  }

  if (readinessLabel.includes('low')) {
    labels.push('recovery-focused day')
  }

  if (!labels.length) {
    labels.push('normal output')
  }

  return labels
}

function normalizeEnergy(cycles, workouts, workoutSummary, readiness) {
  const latestCycle = getLatestScoredRecord(cycles)
  const todayWorkouts = workouts.filter((workout) => isRecordFromLocalDate(workout))
  const cycleKilojoule = roundNumber(latestCycle?.score?.kilojoule, 1)
  const workoutKilojouleRecent = roundNumber(
    workouts.reduce((total, workout) => total + (Number(workout?.score?.kilojoule) || 0), 0),
    1,
  )
  const todayWorkoutKilojoule = todayWorkouts.length
    ? roundNumber(
        todayWorkouts.reduce((total, workout) => total + (Number(workout?.score?.kilojoule) || 0), 0),
        1,
      )
    : null
  const estimatedCalories = kilojoulesToCalories(cycleKilojoule)
  const todayWorkoutEstimatedCalories = kilojoulesToCalories(todayWorkoutKilojoule)
  const planningLabels = getWhoopEnergyPlanningLabels({
    estimatedCalories,
    todayWorkoutEstimatedCalories,
    workouts: workoutSummary,
    readiness,
  })

  return {
    cycleKilojoule,
    estimatedCalories,
    workoutKilojouleRecent,
    workoutEstimatedCaloriesRecent: kilojoulesToCalories(workoutKilojouleRecent),
    todayWorkoutKilojoule,
    todayWorkoutEstimatedCalories,
    outputLabel: planningLabels[0],
    planningLabels,
    label: 'WHOOP estimated calories burned from kilojoule energy data; useful for planning context, not an exact nutrition measure.',
  }
}

function normalizeWorkouts(records, now = new Date()) {
  const recentWorkouts = sortRecordsByRecent(records)
  const todayWorkouts = recentWorkouts.filter((record) => isRecordFromLocalDate(record, now))

  return {
    recentCount: recentWorkouts.length,
    todayCount: todayWorkouts.length,
    loggedToday: todayWorkouts.length > 0,
    latestWorkoutToday: normalizeLatestWorkout(todayWorkouts[0]),
    latestWorkout: normalizeLatestWorkout(recentWorkouts[0]),
  }
}

function buildReadiness({ recovery, sleep, strain }) {
  const recoveryLabel = String(recovery.statusLabel ?? '')
  const sleepLabel = String(sleep.statusLabel ?? '')
  const strainLabel = String(strain.statusLabel ?? '')
  const lowReadiness =
    recoveryLabel.includes('low') ||
    sleepLabel.includes('poor') ||
    (recoveryLabel.includes('medium') && strainLabel.includes('high'))
  const highReadiness =
    recoveryLabel.includes('high') &&
    (sleepLabel.includes('good') || !sleepLabel) &&
    !strainLabel.includes('high')
  const label = lowReadiness ? 'readiness low' : highReadiness ? 'readiness high' : 'readiness medium'

  if (label === 'readiness low') {
    return {
      label,
      trainingSuggestion: 'Keep training lighter or technique-focused if schedule allows.',
      workSuggestion: 'Favor admin, review, and clear next steps before demanding deep work.',
      notes: [
        'Use WHOOP as a planning signal only.',
        'Do not overrule hard deadlines solely because readiness is low.',
      ],
    }
  }

  if (label === 'readiness high') {
    return {
      label,
      trainingSuggestion: 'A harder workout can fit if the calendar and commitments support it.',
      workSuggestion: 'Good day for deeper work blocks if deadlines and schedule align.',
      notes: ['Use the higher-readiness signal to place intensity intentionally, not to add filler.'],
    }
  }

  return {
    label,
    trainingSuggestion: 'Normal training is reasonable if the rest of the day supports it.',
    workSuggestion: 'Use normal work intensity and keep recovery-sensitive tasks timed thoughtfully.',
    notes: ['Treat WHOOP as context for timing and intensity, not medical advice.'],
  }
}

function normalizeWhoopSnapshot({ recoveryRecords, sleepRecords, cycleRecords, workoutRecords, syncedAt }) {
  const recovery = normalizeRecovery(recoveryRecords)
  const sleep = normalizeSleep(sleepRecords)
  const strain = normalizeStrain(cycleRecords)
  const workouts = normalizeWorkouts(workoutRecords)
  const readiness = buildReadiness({ recovery, sleep, strain })
  const energy = normalizeEnergy(cycleRecords, workoutRecords, workouts, readiness)

  return {
    mode: 'live',
    configured: true,
    connected: true,
    recovery,
    sleep,
    strain,
    energy,
    workouts,
    readiness,
    syncedAt,
  }
}

async function fetchWhoopApi(pathname, accessToken, params = {}) {
  const url = new URL(`${WHOOP_API_BASE_URL}${pathname}`)

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, value)
    }
  }

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  })

  if (!response.ok) {
    const error = new Error(`WHOOP ${pathname} request failed with ${response.status}`)
    error.status = response.status
    throw error
  }

  return response.json()
}

async function fetchWhoopCollection(pathname, accessToken, { days, limit = 10 }) {
  const now = new Date()
  const start = toIso(addDays(now, -days))
  const end = toIso(now)
  const records = []
  let nextToken = null

  for (let pageIndex = 0; pageIndex < 2; pageIndex += 1) {
    const payload = await fetchWhoopApi(pathname, accessToken, {
      start,
      end,
      limit,
      nextToken,
    })
    const pageRecords = Array.isArray(payload?.records) ? payload.records : []

    records.push(...pageRecords)
    nextToken = payload?.next_token ?? payload?.nextToken ?? null

    if (!nextToken || records.length >= limit) {
      break
    }
  }

  return records.slice(0, limit)
}

async function fetchWhoopCollections(accessToken) {
  const [recoveryRecords, sleepRecords, cycleRecords, workoutRecords] = await Promise.all([
    fetchWhoopCollection('/recovery', accessToken, { days: 7, limit: 10 }),
    fetchWhoopCollection('/activity/sleep', accessToken, { days: 7, limit: 10 }),
    fetchWhoopCollection('/cycle', accessToken, { days: 7, limit: 10 }),
    fetchWhoopCollection('/activity/workout', accessToken, { days: 14, limit: 15 }),
  ])

  return {
    recoveryRecords,
    sleepRecords,
    cycleRecords,
    workoutRecords,
  }
}

async function fetchWhoopCollectionsWithRefresh(accessToken) {
  try {
    return await fetchWhoopCollections(accessToken)
  } catch (error) {
    if (error?.status !== 401) {
      throw error
    }

    const refreshResult = await refreshWhoopTokenIfNeeded(null, { force: true })

    if (!refreshResult.ok || !refreshResult.token?.access_token) {
      const retryError = new Error(refreshResult.message || 'WHOOP token refresh failed after an unauthorized request.')
      retryError.status = 401
      throw retryError
    }

    return fetchWhoopCollections(refreshResult.token.access_token)
  }
}

async function markWhoopSyncedAt(syncedAt) {
  try {
    const token = await readWhoopToken()

    if (token) {
      await saveWhoopToken({
        ...token,
        last_synced_at: syncedAt,
      })
    }
  } catch {
    // Snapshot delivery should not fail just because the safe sync timestamp could not be saved.
  }
}

export async function getWhoopSnapshot() {
  const configuration = getWhoopConfiguration()

  if (!configuration.configured) {
    return buildNotConnectedSnapshot('WHOOP OAuth is not fully configured.')
  }

  let token

  try {
    token = await readWhoopToken()
  } catch (error) {
    return buildErrorSnapshot(
      error instanceof Error ? sanitizeWhoopErrorMessage(error.message) : 'Unable to read WHOOP token.',
      null,
    )
  }

  if (!token) {
    return buildNotConnectedSnapshot('WHOOP is not connected.')
  }

  const accessTokenResult = await getValidWhoopAccessToken()

  if (!accessTokenResult.ok) {
    return {
      ...buildErrorSnapshot(accessTokenResult.message, token),
      scopes: parseScopes(token.scope),
      expiresAt: token.expires_at ?? null,
      lastSyncedAt: token.last_synced_at ?? null,
    }
  }

  try {
    const syncedAt = new Date().toISOString()
    const collections = await fetchWhoopCollectionsWithRefresh(accessTokenResult.accessToken)
    const snapshot = normalizeWhoopSnapshot({
      ...collections,
      syncedAt,
    })
    const latestStatus = await getWhoopStatus()

    await markWhoopSyncedAt(syncedAt)

    return withWhoopRuntimeDiagnostics({
      ...snapshot,
      scopes: latestStatus.scopes,
      expiresAt: latestStatus.expiresAt,
      lastSyncedAt: syncedAt,
    }, {
      ...accessTokenResult.token,
      last_synced_at: syncedAt,
    }, { connected: true })
  } catch (error) {
    return {
      ...buildErrorSnapshot(
        error instanceof Error
          ? sanitizeWhoopErrorMessage(error.message)
          : 'Unable to load WHOOP snapshot.',
        accessTokenResult.token,
      ),
      scopes: parseScopes(accessTokenResult.token?.scope),
      expiresAt: accessTokenResult.token?.expires_at ?? null,
      lastSyncedAt: accessTokenResult.token?.last_synced_at ?? null,
    }
  }
}

export const whoopTokenPath = WHOOP_TOKEN_PATH
export const whoopScope = getWhoopScopeString()
