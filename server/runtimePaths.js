import os from 'node:os'
import path from 'node:path'

const APP_DATA_DIRECTORY_NAME = 'Northline'

function getConfiguredUserDataDirectory() {
  const configuredDirectory = String(
    process.env.NORTHLINE_USER_DATA_DIR ?? process.env.NORTHLINE_CONFIG_DIR ?? '',
  ).trim()

  if (configuredDirectory) {
    return path.resolve(configuredDirectory)
  }

  return ''
}

function getDefaultUserDataDirectory() {
  if (process.platform === 'win32' && process.env.APPDATA) {
    return path.join(process.env.APPDATA, APP_DATA_DIRECTORY_NAME)
  }

  const homeDirectory = os.homedir()

  if (!homeDirectory) {
    return ''
  }

  if (process.platform === 'darwin') {
    return path.join(homeDirectory, 'Library', 'Application Support', APP_DATA_DIRECTORY_NAME)
  }

  if (process.env.XDG_CONFIG_HOME) {
    return path.join(process.env.XDG_CONFIG_HOME, APP_DATA_DIRECTORY_NAME)
  }

  return path.join(homeDirectory, '.config', APP_DATA_DIRECTORY_NAME)
}

function getRepoRuntimeDataPath(directoryName, ...segments) {
  return path.resolve(process.cwd(), 'server', directoryName, ...segments)
}

export function getNorthlineUserDataDirectory() {
  return getConfiguredUserDataDirectory() || getDefaultUserDataDirectory() || ''
}

export function hasNorthlineUserDataDirectory() {
  return Boolean(getNorthlineUserDataDirectory())
}

export function getRuntimeDataPath(directoryName, ...segments) {
  const userDataDirectory = getNorthlineUserDataDirectory()

  if (userDataDirectory) {
    return path.join(userDataDirectory, directoryName, ...segments)
  }

  return getRepoRuntimeDataPath(directoryName, ...segments)
}

export function getEnvFileCandidates() {
  const candidates = []
  const explicitEnvPath = String(process.env.NORTHLINE_ENV_PATH ?? '').trim()
  const userDataDirectory = getNorthlineUserDataDirectory()

  candidates.push(path.resolve(process.cwd(), '.env.local'))

  if (explicitEnvPath) {
    candidates.push(path.resolve(explicitEnvPath))
  }

  if (userDataDirectory) {
    candidates.push(path.join(path.dirname(userDataDirectory), `${APP_DATA_DIRECTORY_NAME}.env`))
    candidates.push(path.join(userDataDirectory, '.env'))
  }

  candidates.push(path.resolve(process.cwd(), '.env'))

  return [...new Set(candidates)]
}

export function resolveRuntimeConfigPath(configuredPath, fallbackDirectory = 'credentials') {
  const normalizedPath = String(configuredPath ?? '').trim()

  if (!normalizedPath) {
    return ''
  }

  if (path.isAbsolute(normalizedPath) || !hasNorthlineUserDataDirectory()) {
    return path.resolve(process.cwd(), normalizedPath)
  }

  const userDataDirectory = getNorthlineUserDataDirectory()
  const withoutServerPrefix = normalizedPath.replace(/^server[\\/]/, '')

  if (
    withoutServerPrefix === fallbackDirectory ||
    withoutServerPrefix.startsWith(`${fallbackDirectory}/`) ||
    withoutServerPrefix.startsWith(`${fallbackDirectory}\\`)
  ) {
    return path.resolve(userDataDirectory, withoutServerPrefix)
  }

  if (!withoutServerPrefix.includes('/') && !withoutServerPrefix.includes('\\')) {
    return path.resolve(userDataDirectory, fallbackDirectory, withoutServerPrefix)
  }

  return path.resolve(userDataDirectory, withoutServerPrefix)
}
