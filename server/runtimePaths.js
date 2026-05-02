import os from 'node:os'
import path from 'node:path'

const APP_DATA_DIRECTORY_NAME = 'Northline'

export function getNorthlineUserDataDirectory() {
  const configuredDirectory = String(process.env.NORTHLINE_USER_DATA_DIR ?? '').trim()

  if (configuredDirectory) {
    return path.resolve(configuredDirectory)
  }

  if (process.env.APPDATA) {
    return path.join(process.env.APPDATA, APP_DATA_DIRECTORY_NAME)
  }

  return path.join(os.homedir(), '.northline')
}

export function hasNorthlineUserDataDirectory() {
  return Boolean(String(process.env.NORTHLINE_USER_DATA_DIR ?? '').trim())
}

export function getRuntimeDataPath(directoryName, ...segments) {
  if (hasNorthlineUserDataDirectory()) {
    return path.join(getNorthlineUserDataDirectory(), directoryName, ...segments)
  }

  return path.resolve(process.cwd(), 'server', directoryName, ...segments)
}

export function getEnvFileCandidates() {
  const candidates = []
  const explicitEnvPath = String(process.env.NORTHLINE_ENV_PATH ?? '').trim()

  if (explicitEnvPath) {
    candidates.push(path.resolve(explicitEnvPath))
  }

  if (hasNorthlineUserDataDirectory()) {
    candidates.push(path.join(getNorthlineUserDataDirectory(), '.env'))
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
