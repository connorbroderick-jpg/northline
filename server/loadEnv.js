import fs from 'node:fs'
import { getEnvFileCandidates } from './runtimePaths.js'

let lastEnvLoadStatus = {
  envPathChecked: '',
  envPathExists: false,
  loaded: false,
  loadedPaths: [],
  error: '',
}
const loadedEnvValueSources = {}

export function loadLocalEnv() {
  const envPathCandidates = getEnvFileCandidates()
  const existingEnvPaths = envPathCandidates.filter((candidatePath) => {
    try {
      return fs.existsSync(candidatePath)
    } catch {
      return false
    }
  })
  const envPathChecked = envPathCandidates.join('; ')

  lastEnvLoadStatus = {
    envPathChecked,
    envPathExists: existingEnvPaths.length > 0,
    loaded: false,
    loadedPaths: [],
    error: '',
  }

  if (!existingEnvPaths.length) {
    return getEnvLoadStatus()
  }

  const loadErrors = []
  const loadedPaths = []

  for (const envPath of existingEnvPaths) {
    let envContents

    try {
      envContents = fs.readFileSync(envPath, 'utf8')
    } catch (error) {
      loadErrors.push(`${envPath}: ${error?.code || 'read_error'}`)
      continue
    }

    loadedPaths.push(envPath)

    for (const line of envContents.split(/\r?\n/)) {
      const trimmedLine = line.trim()

      if (!trimmedLine || trimmedLine.startsWith('#')) {
        continue
      }

      const separatorIndex = trimmedLine.indexOf('=')

      if (separatorIndex === -1) {
        continue
      }

      const key = trimmedLine.slice(0, separatorIndex).trim()
      const value = trimmedLine.slice(separatorIndex + 1).trim()

      if (!key || process.env[key] !== undefined) {
        continue
      }

      process.env[key] = value
      loadedEnvValueSources[key] = envPath
    }
  }

  lastEnvLoadStatus = {
    ...lastEnvLoadStatus,
    loaded: loadedPaths.length > 0,
    loadedPaths,
    error: loadErrors.join('; '),
  }

  return getEnvLoadStatus()
}

export function getEnvLoadStatus() {
  return { ...lastEnvLoadStatus }
}

export function getEnvValueSource(name) {
  const envName = String(name ?? '').trim()

  if (!envName || process.env[envName] === undefined) {
    return ''
  }

  return loadedEnvValueSources[envName] ?? 'process.env'
}
