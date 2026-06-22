import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { getEnvValueSource } from './loadEnv.js'
import { getNorthlineUserDataDirectory, getRuntimeDataPath } from './runtimePaths.js'

const WHOOP_AUTHORIZATION_URL = 'https://api.prod.whoop.com/oauth/oauth2/auth'
const WHOOP_TOKEN_URL = 'https://api.prod.whoop.com/oauth/oauth2/token'
const WHOOP_API_BASE_URL = 'https://api.prod.whoop.com/developer/v2'
const WHOOP_READ_SCOPES = ['read:recovery', 'read:sleep', 'read:cycles', 'read:workout']
const EXPECTED_LOCAL_WHOOP_REDIRECT_URI = 'http://localhost:3001/api/whoop/auth/callback'
const WHOOP_TOKEN_PATH = getRuntimeDataPath('tokens', 'whoop-token.json')
const WHOOP_STATE_PATH = getRuntimeDataPath('tokens', 'whoop-oauth-state.json')
const WHOOP_REFRESH_LOCK_PATH = getRuntimeDataPath('tokens', 'whoop-token-refresh.lock')
const WHOOP_TOKEN_WRITE_LOCK_PATH = getRuntimeDataPath('tokens', 'whoop-token-write.lock')
const TOKEN_REFRESH_WINDOW_MS = 5 * 60 * 1000
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000
const WHOOP_LOCK_STALE_MS = 2 * 60 * 1000
const WHOOP_LOCK_WAIT_MS = 15 * 1000
const WHOOP_PROCESS_CONFLICT_WINDOW_MS = 15 * 60 * 1000
const DAY_IN_MS = 24 * 60 * 60 * 1000
const KILOJOULE_PER_CALORIE = 4.184
const WHOOP_CODE_TOKEN_FIELDS = ['grant_type', 'code', 'redirect_uri', 'client_id', 'client_secret']
const WHOOP_REFRESH_TOKEN_FIELDS = ['grant_type', 'client_id', 'client_secret', 'scope', 'refresh_token']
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

let activeWhoopRefreshPromise = null
let activeWhoopRefreshStartedAt = null
const whoopRefreshDiagnostics = {
  lastRefreshAttemptAt: null,
  lastRefreshHttpStatus: null,
  lastRefreshErrorType: null,
  lastRefreshRequestShapeValid: null,
  lastSuccessfulRefreshAt: null,
  lastSuccessfulSnapshotAt: null,
  tokenSavedAfterRefresh: null,
  refreshTokenUpdatedAfterRefresh: null,
  tokenWriteAtomic: true,
  possibleMultipleProcessConflict: false,
  reauthRequired: false,
}

function hasEnvValue(name) {
  return Boolean(String(process.env[name] ?? '').trim())
}

function getEnvValue(name) {
  return String(process.env[name] ?? '').trim()
}

function getSafeEnvValueSource(name) {
  return getEnvValueSource(name) || (hasEnvValue(name) ? 'process.env' : null)
}

function pathExistsSafe(filePath) {
  try {
    return existsSync(filePath)
  } catch {
    return false
  }
}

function getPathModifiedAtSafe(filePath) {
  try {
    return statSync(filePath).mtime.toISOString()
  } catch {
    return null
  }
}

function getProcessMode() {
  if (isEnvFlagEnabled('NORTHLINE_PACKAGED', false)) {
    return 'packaged'
  }

  return process.env.NODE_ENV === 'production' ? 'production' : 'development'
}

function getRuntimeConfigPath() {
  return getNorthlineUserDataDirectory() || path.resolve(process.cwd(), 'server')
}

function isRecentIsoTimestamp(value, windowMs = WHOOP_PROCESS_CONFLICT_WINDOW_MS) {
  const timestamp = new Date(value ?? '').getTime()

  return Number.isFinite(timestamp) && Date.now() - timestamp <= windowMs
}

function getPossibleMultipleProcessConflict(token = null) {
  const savedByPid = Number(token?.saved_by_pid ?? token?.last_refresh_pid)
  const savedAt = token?.saved_at ?? token?.synced_at ?? token?.last_successful_refresh_at

  return Boolean(
    pathExistsSafe(WHOOP_REFRESH_LOCK_PATH) ||
      pathExistsSafe(WHOOP_TOKEN_WRITE_LOCK_PATH) ||
      (Number.isFinite(savedByPid) && savedByPid !== process.pid && isRecentIsoTimestamp(savedAt)),
  )
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function readJsonFileSafe(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'))
  } catch {
    return null
  }
}

function isLockStale(lockInfo, now = Date.now()) {
  const createdAt = new Date(lockInfo?.createdAt ?? '').getTime()

  return !Number.isFinite(createdAt) || now - createdAt > WHOOP_LOCK_STALE_MS
}

async function tryAcquireWhoopLock(lockPath, purpose) {
  await fs.mkdir(path.dirname(lockPath), { recursive: true })

  const lockId = `${process.pid}-${Date.now()}-${randomBytes(6).toString('hex')}`
  let handle

  try {
    handle = await fs.open(lockPath, 'wx')
    await handle.writeFile(JSON.stringify({
      lockId,
      purpose,
      pid: process.pid,
      processMode: getProcessMode(),
      runtimeConfigPath: getRuntimeConfigPath(),
      createdAt: new Date().toISOString(),
    }, null, 2))
    await handle.close()
    handle = null

    return async () => {
      const lockInfo = await readJsonFileSafe(lockPath)

      if (!lockInfo || lockInfo.lockId === lockId) {
        await fs.rm(lockPath, { force: true })
      }
    }
  } catch (error) {
    if (handle) {
      try {
        await handle.close()
      } catch {
        // Best effort handle cleanup.
      }
    }

    if (error?.code === 'EEXIST') {
      return null
    }

    throw error
  }
}

async function withWhoopLock(lockPath, purpose, operation, { waitMs = WHOOP_LOCK_WAIT_MS } = {}) {
  const startedAt = Date.now()
  let observedConflict = false

  while (Date.now() - startedAt <= waitMs) {
    const releaseLock = await tryAcquireWhoopLock(lockPath, purpose)

    if (releaseLock) {
      try {
        return await operation({ observedConflict })
      } finally {
        await releaseLock()
      }
    }

    observedConflict = true
    whoopRefreshDiagnostics.possibleMultipleProcessConflict = true

    const lockInfo = await readJsonFileSafe(lockPath)

    if (isLockStale(lockInfo)) {
      await fs.rm(lockPath, { force: true })
      continue
    }

    await sleep(250)
  }

  const error = new Error(`WHOOP ${purpose} lock timed out.`)
  error.errorType = 'lock_timeout'
  error.safeMessage = sanitizeWhoopErrorMessage(error.message)
  throw error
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
  const currentTime = new Date().toISOString()
  const connected = overrides.connected ?? Boolean(hasAccessToken || hasRefreshToken)
  const reauthRequired = overrides.reauthRequired ?? isWhoopReauthRequired(token, configuration, {
    connected,
    now: new Date(currentTime),
  })

  return {
    tokenPath: WHOOP_TOKEN_PATH,
    tokenFileExists: pathExistsSafe(WHOOP_TOKEN_PATH),
    tokenFileModifiedAt: getPathModifiedAtSafe(WHOOP_TOKEN_PATH),
    hasAccessToken,
    hasRefreshToken,
    expiresAt,
    currentTime,
    tokenExpired: isTokenExpired(token, new Date(currentTime)),
    refreshRequestShapeValid: whoopRefreshDiagnostics.lastRefreshRequestShapeValid,
    refreshInProgress: Boolean(activeWhoopRefreshPromise),
    refreshStartedAt: activeWhoopRefreshStartedAt,
    lastRefreshAttemptAt: whoopRefreshDiagnostics.lastRefreshAttemptAt,
    lastRefreshHttpStatus: whoopRefreshDiagnostics.lastRefreshHttpStatus,
    lastRefreshErrorType: whoopRefreshDiagnostics.lastRefreshErrorType,
    lastSuccessfulRefreshAt: whoopRefreshDiagnostics.lastSuccessfulRefreshAt,
    lastSuccessfulSnapshotAt: whoopRefreshDiagnostics.lastSuccessfulSnapshotAt,
    tokenSavedAfterRefresh: Boolean(whoopRefreshDiagnostics.tokenSavedAfterRefresh),
    refreshTokenUpdatedAfterRefresh: Boolean(whoopRefreshDiagnostics.refreshTokenUpdatedAfterRefresh),
    tokenWriteAtomic: true,
    possibleMultipleProcessConflict:
      Boolean(whoopRefreshDiagnostics.possibleMultipleProcessConflict) ||
      getPossibleMultipleProcessConflict(token),
    runtimeConfigPath: getRuntimeConfigPath(),
    processMode: getProcessMode(),
    lastSyncedAt,
    configured: configuration.configured,
    connected,
    clientIdPresent: hasEnvValue('WHOOP_CLIENT_ID'),
    clientSecretPresent: hasEnvValue('WHOOP_CLIENT_SECRET'),
    reauthRequired,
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

function buildErrorSnapshot(message, token = null, overrides = {}) {
  const configuration = getWhoopConfiguration()
  const reauthRequired = Boolean(overrides.reauthRequired)
  const connected = overrides.connected ?? !reauthRequired

  return withWhoopRuntimeDiagnostics({
    mode: 'error',
    configured: configuration.configured,
    connected,
    reauthRequired,
    syncedAt: new Date().toISOString(),
    message: message || 'Unable to load WHOOP snapshot.',
  }, token, { connected, reauthRequired })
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

function isTokenExpired(token, now = new Date()) {
  const expiresAt = getTokenExpiresAt(token)

  if (!expiresAt) {
    return false
  }

  return expiresAt.getTime() <= now.getTime()
}

function getStoredWhoopReauthRequired(token) {
  return Boolean(token?.reauth_required ?? token?.reauthRequired)
}

function isWhoopReauthRequired(
  token,
  configuration = getWhoopConfiguration(),
  { connected = Boolean(token?.access_token || token?.refresh_token), now = new Date() } = {},
) {
  if (!configuration.configured) {
    return false
  }

  const hasAccessToken = Boolean(token?.access_token)
  const hasRefreshToken = Boolean(token?.refresh_token)

  return Boolean(
    getStoredWhoopReauthRequired(token) ||
      (whoopRefreshDiagnostics.reauthRequired && hasRefreshToken) ||
      (!connected && Boolean(token)) ||
      (!hasRefreshToken && (!hasAccessToken || isTokenExpired(token, now))),
  )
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

function normalizeTokenRequestEntries(formFields) {
  const entries = formFields instanceof URLSearchParams
    ? Array.from(formFields.entries())
    : Array.isArray(formFields)
      ? formFields
      : Object.entries(formFields ?? {})

  return entries.map(([key, value]) => [String(key ?? '').trim(), value])
}

function validateWhoopTokenRequestShape(formFields, { requiredFields = [], exactFields = false } = {}) {
  const entries = normalizeTokenRequestEntries(formFields)
  const requiredFieldSet = new Set(requiredFields)
  const fieldCounts = new Map()
  const emptyFields = new Set()
  const unexpectedFields = new Set()
  let hasBlankFieldName = false

  for (const [fieldName, value] of entries) {
    if (!fieldName) {
      hasBlankFieldName = true
      continue
    }

    fieldCounts.set(fieldName, (fieldCounts.get(fieldName) ?? 0) + 1)

    if (value === undefined || value === null || String(value).trim() === '') {
      emptyFields.add(fieldName)
    }

    if (exactFields && !requiredFieldSet.has(fieldName)) {
      unexpectedFields.add(fieldName)
    }
  }

  const missingFields = requiredFields.filter((fieldName) => !fieldCounts.has(fieldName))
  const duplicateFields = [...fieldCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([fieldName]) => fieldName)
  const valid = !hasBlankFieldName &&
    missingFields.length === 0 &&
    duplicateFields.length === 0 &&
    emptyFields.size === 0 &&
    unexpectedFields.size === 0

  return {
    valid,
    missingFields,
    duplicateFields,
    emptyFields: [...emptyFields],
    unexpectedFields: [...unexpectedFields],
    hasBlankFieldName,
  }
}

function describeTokenRequestShapeFailure(validation) {
  const reasons = []

  if (validation.hasBlankFieldName) {
    reasons.push('blank field name')
  }

  if (validation.missingFields.length) {
    reasons.push(`missing fields: ${validation.missingFields.join(', ')}`)
  }

  if (validation.duplicateFields.length) {
    reasons.push(`duplicate fields: ${validation.duplicateFields.join(', ')}`)
  }

  if (validation.emptyFields.length) {
    reasons.push(`empty fields: ${validation.emptyFields.join(', ')}`)
  }

  if (validation.unexpectedFields.length) {
    reasons.push(`unexpected fields: ${validation.unexpectedFields.join(', ')}`)
  }

  return reasons.join('; ') || 'unknown request shape issue'
}

function buildWhoopTokenRequestShapeError(validation) {
  const error = new Error(`WHOOP token request shape is invalid: ${describeTokenRequestShapeFailure(validation)}`)

  error.errorType = 'invalid_request_shape'
  error.safeMessage = sanitizeWhoopErrorMessage(error.message)
  return error
}

function buildUrlEncodedTokenRequestBody(formFields, validationOptions) {
  const entries = normalizeTokenRequestEntries(formFields)
  const validation = validateWhoopTokenRequestShape(entries, validationOptions)

  if (!validation.valid) {
    throw buildWhoopTokenRequestShapeError(validation)
  }

  const body = new URLSearchParams()

  for (const [fieldName, value] of entries) {
    body.append(fieldName, String(value).trim())
  }

  return {
    body,
    validation,
  }
}

function getWhoopRefreshRequestFields({ clientId, clientSecret, refreshToken }) {
  return [
    ['grant_type', 'refresh_token'],
    ['client_id', clientId],
    ['client_secret', clientSecret],
    ['scope', 'offline'],
    ['refresh_token', refreshToken],
  ]
}

function getWhoopRefreshRequestShape({ clientId, clientSecret, refreshToken }) {
  return validateWhoopTokenRequestShape(
    getWhoopRefreshRequestFields({ clientId, clientSecret, refreshToken }),
    { requiredFields: WHOOP_REFRESH_TOKEN_FIELDS, exactFields: true },
  )
}

function getWhoopTokenErrorType(status, errorText) {
  const safeBody = sanitizeWhoopErrorPayload(errorText)

  try {
    const parsedBody = JSON.parse(String(errorText ?? ''))
    const parsedError = String(parsedBody?.error ?? parsedBody?.error_type ?? '').trim()

    if (parsedError) {
      return sanitizeWhoopErrorMessage(parsedError).toLowerCase()
    }
  } catch {
    // WHOOP may return plain text error bodies.
  }

  if (/invalid_request/i.test(safeBody)) {
    return 'invalid_request'
  }

  if (/invalid_grant/i.test(safeBody)) {
    return 'invalid_grant'
  }

  return status ? `http_${status}` : 'request_failed'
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
  error.errorType = getWhoopTokenErrorType(status, errorText)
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
    synced_at: savedAt,
    last_synced_at: previousToken.last_synced_at ?? previousToken.lastSyncedAt ?? null,
    reauth_required: false,
    reauth_reason: null,
    last_refresh_failed_at: null,
  }
}

async function writeJsonFileAtomically(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true })

  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${randomBytes(6).toString('hex')}.tmp`

  try {
    await fs.writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    await fs.rename(tempPath, filePath)
  } catch (error) {
    try {
      await fs.rm(tempPath, { force: true })
    } catch {
      // Best effort cleanup for failed atomic writes.
    }

    throw error
  }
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

function annotateWhoopTokenWrite(token, extra = {}) {
  const now = new Date().toISOString()

  return {
    ...token,
    saved_at: token?.saved_at ?? now,
    saved_by_pid: process.pid,
    saved_process_mode: getProcessMode(),
    token_write_atomic: true,
    ...extra,
  }
}

export async function saveWhoopToken(token) {
  return withWhoopLock(WHOOP_TOKEN_WRITE_LOCK_PATH, 'token-write', async ({ observedConflict }) => {
    const tokenToSave = annotateWhoopTokenWrite(token)

    whoopRefreshDiagnostics.tokenWriteAtomic = true
    whoopRefreshDiagnostics.possibleMultipleProcessConflict =
      Boolean(whoopRefreshDiagnostics.possibleMultipleProcessConflict) || observedConflict

    await writeJsonFileAtomically(WHOOP_TOKEN_PATH, tokenToSave)
    return tokenToSave
  }, { waitMs: 5000 })
}

async function updateStoredWhoopToken(updater) {
  return withWhoopLock(WHOOP_TOKEN_WRITE_LOCK_PATH, 'token-update', async ({ observedConflict }) => {
    const currentToken = await readWhoopToken()
    const nextToken = await updater(currentToken)

    whoopRefreshDiagnostics.possibleMultipleProcessConflict =
      Boolean(whoopRefreshDiagnostics.possibleMultipleProcessConflict) || observedConflict

    if (!nextToken) {
      return currentToken
    }

    const tokenToSave = annotateWhoopTokenWrite(nextToken)

    await writeJsonFileAtomically(WHOOP_TOKEN_PATH, tokenToSave)
    return tokenToSave
  }, { waitMs: 5000 })
}

export async function deleteWhoopToken() {
  if (activeWhoopRefreshPromise) {
    try {
      await activeWhoopRefreshPromise
    } catch {
      // Deleting the token should still proceed after a failed in-flight refresh.
    }
  }

  whoopRefreshDiagnostics.reauthRequired = false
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

  await writeJsonFileAtomically(WHOOP_STATE_PATH, stateRecord)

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

async function requestWhoopToken(formFields, validationOptions = {}) {
  const { body } = buildUrlEncodedTokenRequestBody(formFields, validationOptions)
  const response = await fetch(WHOOP_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body,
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

  const payload = await requestWhoopToken([
    ['grant_type', 'authorization_code'],
    ['code', code],
    ['redirect_uri', redirectUri],
    ['client_id', clientId],
    ['client_secret', clientSecret],
  ], { requiredFields: WHOOP_CODE_TOKEN_FIELDS, exactFields: true })
  const token = normalizeTokenPayload(payload)

  if (!token.access_token) {
    throw new Error('WHOOP did not return an access token.')
  }

  await saveWhoopToken(token)
  updateWhoopRefreshDiagnostics({
    lastRefreshHttpStatus: null,
    lastRefreshErrorType: null,
    lastRefreshRequestShapeValid: null,
    tokenSavedAfterRefresh: null,
    refreshTokenUpdatedAfterRefresh: null,
    possibleMultipleProcessConflict: false,
    reauthRequired: false,
  })

  return {
    mode: 'live',
    configured: true,
    connected: true,
    scopes: parseScopes(token.scope),
    expiresAt: token.expires_at,
    refreshAvailable: Boolean(token.refresh_token),
  }
}

function updateWhoopRefreshDiagnostics(update) {
  Object.assign(whoopRefreshDiagnostics, update)
}

function getWhoopRefreshErrorType(error) {
  return String(error?.errorType ?? '').trim() ||
    (error?.status ? `http_${error.status}` : 'request_failed')
}

function isWhoopRefreshReconnectRequired(error) {
  return error?.status === 400 && ['invalid_grant', 'invalid_request'].includes(getWhoopRefreshErrorType(error))
}

async function markWhoopTokenReauthRequired(currentToken, reason) {
  try {
    await updateStoredWhoopToken((latestToken) => {
      const tokenToSave = latestToken ?? currentToken

      if (!tokenToSave) {
        return null
      }

      if (
        latestToken?.refresh_token &&
        currentToken?.refresh_token &&
        latestToken.refresh_token !== currentToken.refresh_token
      ) {
        whoopRefreshDiagnostics.possibleMultipleProcessConflict = true
        return null
      }

      return {
        ...tokenToSave,
        reauth_required: true,
        reauth_reason: reason,
        last_refresh_failed_at: new Date().toISOString(),
      }
    })
  } catch {
    // Snapshot/status responses still carry in-memory diagnostics if metadata could not be persisted.
  }
}

async function performWhoopTokenRefresh(currentToken) {
  const clientId = getEnvValue('WHOOP_CLIENT_ID')
  const clientSecret = getEnvValue('WHOOP_CLIENT_SECRET')

  if (!clientId || !clientSecret) {
    return {
      ok: false,
      mode: 'not_connected',
      reauthRequired: false,
      message: 'WHOOP_CLIENT_ID and WHOOP_CLIENT_SECRET must be configured to refresh tokens.',
    }
  }

  if (!currentToken.refresh_token) {
    updateWhoopRefreshDiagnostics({
      lastRefreshErrorType: 'missing_refresh_token',
      lastRefreshRequestShapeValid: false,
      reauthRequired: true,
    })

    return {
      ok: false,
      mode: 'error',
      reauthRequired: true,
      message: 'WHOOP refresh token is missing. Reconnect WHOOP.',
    }
  }

  const requestFields = getWhoopRefreshRequestFields({
    clientId,
    clientSecret,
    refreshToken: currentToken.refresh_token,
  })
  const requestShape = getWhoopRefreshRequestShape({
    clientId,
    clientSecret,
    refreshToken: currentToken.refresh_token,
  })

  updateWhoopRefreshDiagnostics({
    lastRefreshAttemptAt: new Date().toISOString(),
    lastRefreshHttpStatus: null,
    lastRefreshErrorType: requestShape.valid ? null : 'invalid_request_shape',
    lastRefreshRequestShapeValid: requestShape.valid,
  })

  try {
    const payload = await requestWhoopToken(requestFields, {
      requiredFields: WHOOP_REFRESH_TOKEN_FIELDS,
      exactFields: true,
    })
    const refreshTokenUpdatedAfterRefresh = Boolean(
      payload.refresh_token &&
        currentToken.refresh_token &&
        payload.refresh_token !== currentToken.refresh_token,
    )
    const nextToken = normalizeTokenPayload(payload, currentToken)

    if (!nextToken.access_token || !nextToken.refresh_token) {
      updateWhoopRefreshDiagnostics({
        lastRefreshHttpStatus: 200,
        lastRefreshErrorType: 'missing_token_pair',
        tokenSavedAfterRefresh: false,
        refreshTokenUpdatedAfterRefresh: false,
        reauthRequired: true,
      })
      await markWhoopTokenReauthRequired(currentToken, 'missing_token_pair')

      return {
        ok: false,
        mode: 'error',
        reauthRequired: true,
        message: 'WHOOP token refresh did not return a usable token pair. Reconnect WHOOP.',
      }
    }

    const savedToken = await saveWhoopToken({
      ...nextToken,
      last_successful_refresh_at: new Date().toISOString(),
      last_refresh_pid: process.pid,
    })
    const persistedToken = await readWhoopToken()
    const tokenSavedAfterRefresh = Boolean(
      persistedToken?.access_token === savedToken.access_token &&
        persistedToken?.refresh_token === savedToken.refresh_token &&
        persistedToken?.expires_at === savedToken.expires_at,
    )

    updateWhoopRefreshDiagnostics({
      lastRefreshHttpStatus: 200,
      lastRefreshErrorType: null,
      lastRefreshRequestShapeValid: true,
      lastSuccessfulRefreshAt: savedToken.last_successful_refresh_at,
      tokenSavedAfterRefresh,
      refreshTokenUpdatedAfterRefresh,
      reauthRequired: false,
    })

    return {
      ok: true,
      token: savedToken,
      refreshed: true,
    }
  } catch (error) {
    const errorType = getWhoopRefreshErrorType(error)
    const reauthRequired = isWhoopRefreshReconnectRequired(error)

    updateWhoopRefreshDiagnostics({
      lastRefreshHttpStatus: error?.status ?? null,
      lastRefreshErrorType: errorType,
      tokenSavedAfterRefresh: false,
      reauthRequired,
    })

    if (reauthRequired) {
      await markWhoopTokenReauthRequired(currentToken, errorType)
    }

    return {
      ok: false,
      mode: 'error',
      status: error?.status ?? null,
      safeBody: error?.safeBody ?? '',
      errorType,
      reauthRequired,
      message: reauthRequired
        ? 'WHOOP refresh failed. Reconnect WHOOP.'
        : error instanceof Error
          ? sanitizeWhoopErrorMessage(error.safeMessage ?? error.message)
          : 'WHOOP token refresh failed.',
    }
  }
}

export async function refreshWhoopTokenIfNeeded(token = null, options = {}) {
  const currentToken = token ?? await readWhoopToken()

  if (!currentToken) {
    return {
      ok: false,
      mode: 'not_connected',
      reauthRequired: false,
      message: 'WHOOP is not connected.',
    }
  }

  if (getStoredWhoopReauthRequired(currentToken)) {
    return {
      ok: false,
      mode: 'error',
      reauthRequired: true,
      message: 'WHOOP refresh previously failed. Reconnect WHOOP.',
    }
  }

  if (!options.force && !isTokenExpiringSoon(currentToken)) {
    return {
      ok: true,
      token: currentToken,
      refreshed: false,
    }
  }

  if (activeWhoopRefreshPromise) {
    return activeWhoopRefreshPromise
  }

  activeWhoopRefreshStartedAt = new Date().toISOString()
  activeWhoopRefreshPromise = withWhoopLock(
    WHOOP_REFRESH_LOCK_PATH,
    'token-refresh',
    async ({ observedConflict }) => {
      const latestToken = await readWhoopToken()
      const tokenForRefresh = latestToken ?? currentToken

      whoopRefreshDiagnostics.possibleMultipleProcessConflict =
        Boolean(whoopRefreshDiagnostics.possibleMultipleProcessConflict) || observedConflict

      if (!tokenForRefresh) {
        return {
          ok: false,
          mode: 'not_connected',
          reauthRequired: false,
          message: 'WHOOP is not connected.',
        }
      }

      if (getStoredWhoopReauthRequired(tokenForRefresh)) {
        return {
          ok: false,
          mode: 'error',
          reauthRequired: true,
          message: 'WHOOP refresh previously failed. Reconnect WHOOP.',
        }
      }

      if (
        latestToken?.refresh_token &&
        currentToken?.refresh_token &&
        latestToken.refresh_token !== currentToken.refresh_token
      ) {
        whoopRefreshDiagnostics.possibleMultipleProcessConflict = true
      }

      if (!options.force && !isTokenExpiringSoon(tokenForRefresh)) {
        return {
          ok: true,
          token: tokenForRefresh,
          refreshed: false,
        }
      }

      return performWhoopTokenRefresh(tokenForRefresh)
    },
  ).catch((error) => {
    const errorType = getWhoopRefreshErrorType(error)

    updateWhoopRefreshDiagnostics({
      lastRefreshErrorType: errorType,
      tokenSavedAfterRefresh: false,
      reauthRequired: false,
    })

    return {
      ok: false,
      mode: 'error',
      reauthRequired: false,
      errorType,
      message: error instanceof Error
        ? sanitizeWhoopErrorMessage(error.safeMessage ?? error.message)
        : 'WHOOP token refresh failed.',
    }
  })

  try {
    return await activeWhoopRefreshPromise
  } finally {
    activeWhoopRefreshPromise = null
    activeWhoopRefreshStartedAt = null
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
      reauthRequired: true,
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
    const rawConnected = Boolean(token?.access_token || token?.refresh_token)
    const reauthRequired = isWhoopReauthRequired(token, configuration, { connected: rawConnected })
    const connected = rawConnected && !reauthRequired
    const refreshAvailable = Boolean(token?.refresh_token)
    const mode = configuration.configured && connected
      ? 'live'
      : reauthRequired
        ? 'error'
        : 'not_connected'

    return withWhoopRuntimeDiagnostics({
      configured: configuration.configured,
      connected,
      mode,
      reauthRequired,
      scopes: rawConnected ? parseScopes(token.scope) : [],
      expiresAt: rawConnected ? token.expires_at ?? null : null,
      lastSyncedAt: rawConnected ? token.last_synced_at ?? null : null,
      savedAt: rawConnected ? token.saved_at ?? null : null,
      message: reauthRequired ? 'WHOOP refresh failed. Reconnect WHOOP.' : undefined,
      refreshAvailable,
      refreshStatus: rawConnected
        ? refreshAvailable
          ? reauthRequired
            ? 'reconnect_required'
            : 'available'
          : 'unavailable_reconnect_required_after_expiration'
        : 'not_connected',
    }, token, { connected, reauthRequired })
  } catch (error) {
    return withWhoopRuntimeDiagnostics({
      configured: configuration.configured,
      connected: false,
      mode: 'error',
      reauthRequired: true,
      scopes: [],
      expiresAt: null,
      lastSyncedAt: null,
      message:
        error instanceof Error
          ? sanitizeWhoopErrorMessage(error.message)
          : 'Unable to read WHOOP status.',
    }, null, { connected: false, reauthRequired: true })
  }
}

export function isWhoopOAuthDiagnosticEnabled() {
  return shouldExposeWhoopRuntimeDiagnostics()
}

export async function getWhoopOAuthDiagnostic() {
  const configuration = getWhoopConfiguration()
  const currentTime = new Date().toISOString()
  let token = null
  let tokenReadError = ''

  try {
    token = await readWhoopToken()
  } catch (error) {
    tokenReadError = error instanceof Error
      ? sanitizeWhoopErrorMessage(error.message)
      : 'Unable to read WHOOP token.'
  }

  const clientId = getEnvValue('WHOOP_CLIENT_ID')
  const clientSecret = getEnvValue('WHOOP_CLIENT_SECRET')
  const requestShape = getWhoopRefreshRequestShape({
    clientId,
    clientSecret,
    refreshToken: token?.refresh_token,
  })
  const rawConnected = Boolean(token?.access_token || token?.refresh_token)
  const reauthRequired = isWhoopReauthRequired(token, configuration, {
    connected: rawConnected,
    now: new Date(currentTime),
  })

  return {
    whoopOAuthDiagnostic: {
      configured: configuration.configured,
      tokenPath: WHOOP_TOKEN_PATH,
      tokenFileExists: pathExistsSafe(WHOOP_TOKEN_PATH),
      tokenFileModifiedAt: getPathModifiedAtSafe(WHOOP_TOKEN_PATH),
      hasAccessToken: Boolean(token?.access_token),
      hasRefreshToken: Boolean(token?.refresh_token),
      expiresAt: token?.expires_at ?? token?.expiresAt ?? null,
      currentTime,
      tokenExpired: isTokenExpired(token, new Date(currentTime)),
      clientIdPresent: hasEnvValue('WHOOP_CLIENT_ID'),
      clientSecretPresent: hasEnvValue('WHOOP_CLIENT_SECRET'),
      clientIdSource: getSafeEnvValueSource('WHOOP_CLIENT_ID'),
      refreshRequestShapeValid: requestShape.valid,
      refreshInProgress: Boolean(activeWhoopRefreshPromise),
      refreshStartedAt: activeWhoopRefreshStartedAt,
      lastRefreshAttemptAt: whoopRefreshDiagnostics.lastRefreshAttemptAt,
      lastRefreshHttpStatus: whoopRefreshDiagnostics.lastRefreshHttpStatus,
      lastRefreshErrorType: whoopRefreshDiagnostics.lastRefreshErrorType,
      lastSuccessfulRefreshAt: whoopRefreshDiagnostics.lastSuccessfulRefreshAt,
      lastSuccessfulSnapshotAt: whoopRefreshDiagnostics.lastSuccessfulSnapshotAt,
      tokenSavedAfterRefresh: Boolean(whoopRefreshDiagnostics.tokenSavedAfterRefresh),
      refreshTokenUpdatedAfterRefresh: Boolean(whoopRefreshDiagnostics.refreshTokenUpdatedAfterRefresh),
      tokenWriteAtomic: true,
      possibleMultipleProcessConflict:
        Boolean(whoopRefreshDiagnostics.possibleMultipleProcessConflict) ||
        getPossibleMultipleProcessConflict(token),
      runtimeConfigPath: getRuntimeConfigPath(),
      processMode: getProcessMode(),
      reauthRequired,
      ...(tokenReadError ? { tokenReadError } : {}),
    },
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
      retryError.reauthRequired = Boolean(refreshResult.reauthRequired)
      throw retryError
    }

    return fetchWhoopCollections(refreshResult.token.access_token)
  }
}

async function markWhoopSyncedAt(syncedAt) {
  try {
    await updateStoredWhoopToken((token) => {
      if (!token) {
        return null
      }

      return {
        ...token,
        last_synced_at: syncedAt,
      }
    })
    updateWhoopRefreshDiagnostics({
      lastSuccessfulSnapshotAt: syncedAt,
    })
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
    const reauthRequired = Boolean(accessTokenResult.reauthRequired)
    const connected = Boolean(token?.access_token || token?.refresh_token) && !reauthRequired

    return {
      ...buildErrorSnapshot(accessTokenResult.message, token, { connected, reauthRequired }),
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
        {
          connected: !error?.reauthRequired,
          reauthRequired: Boolean(error?.reauthRequired),
        },
      ),
      scopes: parseScopes(accessTokenResult.token?.scope),
      expiresAt: accessTokenResult.token?.expires_at ?? null,
      lastSyncedAt: accessTokenResult.token?.last_synced_at ?? null,
    }
  }
}

export const whoopTokenPath = WHOOP_TOKEN_PATH
export const whoopScope = getWhoopScopeString()
