import fs from 'node:fs/promises'
import path from 'node:path'
import {
  PEXELS_BACKGROUND_QUALITY_VERSION,
  getSafeImageUrl,
  isLowQualityPexelsImageUrl,
  normalizePexelsSource,
  selectPexelsBackgroundImageUrl,
} from './backgroundImageQuality.js'
import { getRuntimeDataPath } from './runtimePaths.js'

const CACHE_DIRECTORY = getRuntimeDataPath('cache')
const CACHE_FILE = path.join(CACHE_DIRECTORY, 'background-cache.json')
const CACHE_VERSION = 1
const MAX_CACHE_ENTRIES = 14

function createEmptyCache() {
  return {
    version: CACHE_VERSION,
    entries: {},
  }
}

function parseDateValue(value) {
  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? null : date
}

function normalizeBackgroundResponse(response, dateKey) {
  const provider = response.provider === 'pexels' ? 'pexels' : 'fallback'
  const src = normalizePexelsSource(response.src)

  if (provider === 'pexels') {
    const imageSelection = selectPexelsBackgroundImageUrl(src, {
      currentDesktopImageUrl: response.desktopImageUrl,
      currentImageUrl: response.imageUrl,
      preferCurrentWhenNoDesktop: true,
    })
    const qualityVersion =
      imageSelection.qualityVersion ??
      (Number.isFinite(Number(response.qualityVersion))
        ? Math.max(0, Math.round(Number(response.qualityVersion)))
        : null)

    return {
      ...response,
      provider,
      dateKey,
      desktopImageUrl: imageSelection.desktopImageUrl || '',
      imageUrl: imageSelection.imageUrl,
      imageWidthTarget: imageSelection.imageWidthTarget,
      qualityVersion,
      src,
    }
  }

  const fallbackImageUrl =
    getSafeImageUrl(response.imageUrl) ||
    src.large2x ||
    src.large ||
    src.landscape ||
    src.original

  return {
    ...response,
    provider,
    dateKey,
    desktopImageUrl: getSafeImageUrl(response.desktopImageUrl),
    imageUrl: fallbackImageUrl,
    src,
  }
}

function shouldRewriteCacheEntry(originalEntry, normalizedEntry) {
  const originalResponse = originalEntry?.response ?? {}
  const normalizedResponse = normalizedEntry?.response ?? {}

  return Boolean(
    normalizedResponse.provider === 'pexels' &&
      normalizedResponse.qualityVersion === PEXELS_BACKGROUND_QUALITY_VERSION &&
      (
        originalResponse.qualityVersion !== PEXELS_BACKGROUND_QUALITY_VERSION ||
        originalResponse.imageUrl !== normalizedResponse.imageUrl ||
        originalResponse.desktopImageUrl !== normalizedResponse.desktopImageUrl ||
        originalResponse.imageWidthTarget !== normalizedResponse.imageWidthTarget ||
        isLowQualityPexelsImageUrl(originalResponse.imageUrl)
      ),
  )
}

function isFreshEntry(entry, now = new Date()) {
  const expiresAt = parseDateValue(entry?.response?.expiresAt ?? entry?.expiresAt)

  return Boolean(entry?.response?.imageUrl && expiresAt && expiresAt.getTime() > now.getTime())
}

function normalizeCacheEntry(entry) {
  if (!entry?.response || typeof entry.response !== 'object' || Array.isArray(entry.response)) {
    return null
  }

  const dateKey = String(entry.response.dateKey ?? entry.dateKey ?? '')

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return null
  }

  return {
    dateKey,
    cachedAt: typeof entry.cachedAt === 'string' ? entry.cachedAt : new Date().toISOString(),
    expiresAt:
      typeof entry.expiresAt === 'string'
        ? entry.expiresAt
        : typeof entry.response.expiresAt === 'string'
          ? entry.response.expiresAt
          : null,
    refreshCount: Number.isFinite(Number(entry.refreshCount))
      ? Math.max(0, Math.round(Number(entry.refreshCount)))
      : 0,
    lastManualRefreshAt:
      typeof entry.lastManualRefreshAt === 'string' ? entry.lastManualRefreshAt : null,
    response: normalizeBackgroundResponse(entry.response, dateKey),
  }
}

async function readBackgroundCache() {
  try {
    const cacheText = await fs.readFile(CACHE_FILE, 'utf8')
    const parsedCache = JSON.parse(cacheText)

    if (!parsedCache || typeof parsedCache !== 'object' || Array.isArray(parsedCache)) {
      return createEmptyCache()
    }

    const rawEntries = parsedCache.entries ?? {}
    let shouldRewriteCache = false
    const entries = Object.entries(rawEntries).reduce((nextEntries, [dateKey, entry]) => {
      const normalizedEntry = normalizeCacheEntry({
        ...entry,
        dateKey,
      })

      if (normalizedEntry) {
        if (shouldRewriteCacheEntry(entry, normalizedEntry)) {
          shouldRewriteCache = true
        }

        nextEntries[normalizedEntry.dateKey] = normalizedEntry
      }

      return nextEntries
    }, {})

    const cache = {
      version: CACHE_VERSION,
      entries,
    }

    if (shouldRewriteCache) {
      try {
        await writeBackgroundCache(cache)
      } catch {
        console.warn('Northline background cache quality upgrade could not be saved', {
          message: 'The upgraded background URL will still be returned for this request.',
        })
      }
    }

    return cache
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.warn('Northline background cache read failed', {
        message: 'Cache could not be read; continuing with a safe fallback.',
      })
    }

    return createEmptyCache()
  }
}

async function writeBackgroundCache(cache) {
  const normalizedEntries = Object.values(cache?.entries ?? {})
    .map(normalizeCacheEntry)
    .filter(Boolean)
    .sort((left, right) => {
      const rightTime = parseDateValue(right.cachedAt)?.getTime() ?? 0
      const leftTime = parseDateValue(left.cachedAt)?.getTime() ?? 0

      return rightTime - leftTime
    })
    .slice(0, MAX_CACHE_ENTRIES)
    .reduce((entries, entry) => {
      entries[entry.dateKey] = entry
      return entries
    }, {})

  await fs.mkdir(CACHE_DIRECTORY, { recursive: true })
  await fs.writeFile(
    CACHE_FILE,
    `${JSON.stringify(
      {
        version: CACHE_VERSION,
        entries: normalizedEntries,
      },
      null,
      2,
    )}\n`,
    'utf8',
  )
}

export async function getCachedBackground(dateKey, now = new Date()) {
  const cache = await readBackgroundCache()
  const entry = cache.entries[dateKey]

  return isFreshEntry(entry, now) ? entry.response : null
}

export async function getCachedBackgroundEntry(dateKey, now = new Date()) {
  const cache = await readBackgroundCache()
  const entry = cache.entries[dateKey]

  return isFreshEntry(entry, now) ? entry : null
}

export async function getLatestFreshBackground(now = new Date()) {
  const cache = await readBackgroundCache()

  return Object.values(cache.entries)
    .filter((entry) => isFreshEntry(entry, now))
    .sort((left, right) => {
      const rightTime = parseDateValue(right.cachedAt)?.getTime() ?? 0
      const leftTime = parseDateValue(left.cachedAt)?.getTime() ?? 0

      return rightTime - leftTime
    })[0]?.response ?? null
}

export async function saveBackgroundCacheEntry(dateKey, response, metadata = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey ?? '')) || !response?.imageUrl) {
    return
  }

  const cache = await readBackgroundCache()
  const currentEntry = cache.entries[dateKey]
  const now = new Date().toISOString()
  const safeResponse = {
    ...response,
    dateKey,
  }

  cache.entries[dateKey] = {
    dateKey,
    cachedAt: now,
    expiresAt: safeResponse.expiresAt ?? null,
    refreshCount: Number.isFinite(Number(metadata.refreshCount))
      ? Math.max(0, Math.round(Number(metadata.refreshCount)))
      : currentEntry?.refreshCount ?? 0,
    lastManualRefreshAt:
      typeof metadata.lastManualRefreshAt === 'string'
        ? metadata.lastManualRefreshAt
        : currentEntry?.lastManualRefreshAt ?? null,
    response: safeResponse,
  }

  await writeBackgroundCache(cache)
}
