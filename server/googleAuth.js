import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import { resolveRuntimeConfigPath } from './runtimePaths.js'

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
}

function signJwt({ clientEmail, privateKey, scope }) {
  const nowSeconds = Math.floor(Date.now() / 1000)
  const header = {
    alg: 'RS256',
    typ: 'JWT',
  }
  const payload = {
    iss: clientEmail,
    scope,
    aud: GOOGLE_TOKEN_URL,
    exp: nowSeconds + 3600,
    iat: nowSeconds,
  }
  const encodedHeader = base64UrlEncode(JSON.stringify(header))
  const encodedPayload = base64UrlEncode(JSON.stringify(payload))
  const unsignedToken = `${encodedHeader}.${encodedPayload}`
  const signer = crypto.createSign('RSA-SHA256')

  signer.update(unsignedToken)
  signer.end()

  const signature = signer
    .sign(privateKey, 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')

  return `${unsignedToken}.${signature}`
}

async function readServiceAccountCredentials() {
  const keyPath = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH

  if (!keyPath) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_KEY_PATH is not configured')
  }

  const resolvedPath = resolveRuntimeConfigPath(keyPath, 'credentials')
  const credentials = JSON.parse(await fs.readFile(resolvedPath, 'utf8'))

  if (!credentials.client_email || !credentials.private_key) {
    throw new Error('Google service account key is missing client_email or private_key')
  }

  return {
    clientEmail: credentials.client_email,
    privateKey: credentials.private_key,
  }
}

export async function getGoogleAccessToken(scope) {
  const credentials = await readServiceAccountCredentials()
  const assertion = signJwt({ ...credentials, scope })
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })

  if (!response.ok) {
    throw new Error(`Google auth request failed with ${response.status}`)
  }

  const tokenBody = await response.json()

  if (!tokenBody.access_token) {
    throw new Error('Google auth response did not include an access token')
  }

  return tokenBody.access_token
}
