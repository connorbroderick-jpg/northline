const PENDING_STATUSES = new Set(['checking', 'idle', 'loading'])
const BLOCKING_STATUSES = new Set(['error', 'mock', 'not_connected', 'offline', 'unavailable'])

function normalizeSourceStatus(status) {
  if (status === 'connected') {
    return 'live'
  }

  if (status === 'checking') {
    return 'loading'
  }

  if (!status) {
    return 'idle'
  }

  return status
}

function getBackendHealthCheck(backendStatus = {}) {
  const status =
    backendStatus.status === 'connected'
      ? 'live'
      : backendStatus.status === 'checking'
        ? 'loading'
        : 'error'

  return {
    name: 'Local backend',
    status,
    expected: true,
    configured: true,
    core: true,
    message: backendStatus.error || backendStatus.label || '',
  }
}

function getSourceHealthCheck(source) {
  const health = source.health ?? {}

  return {
    name: source.displayName ?? source.name,
    status: normalizeSourceStatus(source.status),
    expected: Boolean(health.expected),
    configured: Boolean(health.configured),
    core: Boolean(health.core),
    message: source.error || source.description || '',
  }
}

function isBlockingHealthCheck(check) {
  return check.expected && BLOCKING_STATUSES.has(check.status)
}

function isPendingHealthCheck(check) {
  return check.expected && PENDING_STATUSES.has(check.status)
}

export function computeOverallIntegrationHealth({ backendStatus, sources = [] }) {
  const checks = [
    getBackendHealthCheck(backendStatus),
    ...sources.map(getSourceHealthCheck),
  ]
  const expectedChecks = checks.filter((check) => check.expected)
  const blockingIssues = expectedChecks.filter(isBlockingHealthCheck)
  const pendingChecks = expectedChecks.filter(isPendingHealthCheck)
  const configuredExternalCount = expectedChecks.filter(
    (check) => check.configured && !check.core,
  ).length
  const optionalWarnings = checks.filter(
    (check) => !check.expected && BLOCKING_STATUSES.has(check.status),
  )

  if (blockingIssues.length) {
    return {
      status: 'error',
      checks,
      blockingIssues,
      optionalWarnings,
      pendingChecks,
      configuredExternalCount,
    }
  }

  if (pendingChecks.length || configuredExternalCount === 0) {
    return {
      status: 'warning_optional',
      checks,
      blockingIssues,
      optionalWarnings,
      pendingChecks,
      configuredExternalCount,
    }
  }

  return {
    status: 'healthy',
    checks,
    blockingIssues,
    optionalWarnings,
    pendingChecks,
    configuredExternalCount,
  }
}

export function getIntegrationHealthIndicatorClasses(status) {
  if (status === 'error') {
    return 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.8)]'
  }

  if (status === 'healthy') {
    return 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.72)]'
  }

  return 'bg-white/35'
}

export function getIntegrationHealthLabel(health) {
  if (health.status === 'error') {
    const names = health.blockingIssues.map((issue) => issue.name).join(', ')
    return `Integration issue: ${names}`
  }

  if (health.pendingChecks.length) {
    const names = health.pendingChecks.map((check) => check.name).join(', ')
    return `Checking source health: ${names}`
  }

  if (health.configuredExternalCount === 0) {
    return 'Core sources healthy; no external integrations are configured'
  }

  return 'Configured integrations healthy'
}
