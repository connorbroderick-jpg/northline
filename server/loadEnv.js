import fs from 'node:fs'
import { getEnvFileCandidates } from './runtimePaths.js'

let lastEnvLoadStatus = {
  envPathChecked: '',
  envPathExists: false,
  loaded: false,
  error: '',
}

export function loadLocalEnv() {
  const envPathCandidates = getEnvFileCandidates()
  const envPath = envPathCandidates.find((candidatePath) => fs.existsSync(candidatePath))
  const envPathChecked = envPath ?? envPathCandidates[0] ?? ''

  lastEnvLoadStatus = {
    envPathChecked,
    envPathExists: Boolean(envPath),
    loaded: false,
    error: '',
  }

  if (!envPath) {
    return getEnvLoadStatus()
  }

  let envContents

  try {
    envContents = fs.readFileSync(envPath, 'utf8')
  } catch (error) {
    lastEnvLoadStatus = {
      ...lastEnvLoadStatus,
      error: error?.code || 'read_error',
    }

    return getEnvLoadStatus()
  }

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
  }

  lastEnvLoadStatus = {
    ...lastEnvLoadStatus,
    loaded: true,
  }

  return getEnvLoadStatus()
}

export function getEnvLoadStatus() {
  return { ...lastEnvLoadStatus }
}
