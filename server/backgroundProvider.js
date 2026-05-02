import {
  getCachedBackground,
  getCachedBackgroundEntry,
  getLatestFreshBackground,
  saveBackgroundCacheEntry,
} from './backgroundCache.js'
import {
  normalizePexelsSource,
  selectPexelsBackgroundImageUrl,
} from './backgroundImageQuality.js'

const PEXELS_SEARCH_ENDPOINT = 'https://api.pexels.com/v1/search'
const DEFAULT_PROVIDER = 'pexels'
const DEFAULT_QUERY = 'nature landscape mountains forest ocean'
const DEFAULT_ORIENTATION = 'landscape'
const DEFAULT_CACHE_HOURS = 24
const PEXELS_PER_PAGE = 15
const PEXELS_MAX_DETERMINISTIC_PAGE = 5
const PEXELS_TIMEOUT_MS = 6500
const MANUAL_REFRESH_COOLDOWN_MS = 45 * 1000
const FALLBACK_IMAGE_URL = '/backgrounds/signal-dark.jpg'
const FALLBACK_AVG_COLOR = '#05101d'
const manualRefreshAttemptsByDate = new Map()

function getDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function parsePositiveNumber(value, fallbackValue) {
  const numericValue = Number(value)

  return Number.isFinite(numericValue) && numericValue > 0 ? numericValue : fallbackValue
}

function getBackgroundProviderName() {
  return String(process.env.NORTHLINE_BACKGROUND_PROVIDER || DEFAULT_PROVIDER)
    .trim()
    .toLowerCase()
}

function getBackgroundQuery() {
  return String(process.env.NORTHLINE_BACKGROUND_QUERY || DEFAULT_QUERY)
    .replace(/\s+/g, ' ')
    .trim() || DEFAULT_QUERY
}

function getBackgroundOrientation() {
  const orientation = String(process.env.NORTHLINE_BACKGROUND_ORIENTATION || DEFAULT_ORIENTATION)
    .trim()
    .toLowerCase()

  return ['landscape', 'portrait', 'square'].includes(orientation)
    ? orientation
    : DEFAULT_ORIENTATION
}

function getCacheHours() {
  return parsePositiveNumber(process.env.NORTHLINE_BACKGROUND_CACHE_HOURS, DEFAULT_CACHE_HOURS)
}

function getExpiresAt(fetchedAt, cacheHours) {
  return new Date(fetchedAt.getTime() + cacheHours * 60 * 60 * 1000).toISOString()
}

function parseOptionalDate(value) {
  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? null : date
}

function hashString(value) {
  let hash = 2166136261

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }

  return hash >>> 0
}

function getSafeUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return ''
  }

  try {
    const url = new URL(value)

    if (url.protocol === 'https:' || url.protocol === 'http:') {
      return url.toString()
    }
  } catch {
    // Relative fallback URLs are handled separately and external URLs must parse cleanly.
  }

  return ''
}

function getSafeRelativeUrl(value) {
  const url = String(value ?? '').trim()

  return url.startsWith('/') && !url.startsWith('//') ? url : ''
}

function getSafeHexColor(value) {
  const color = String(value ?? '').trim()

  return /^#[0-9a-f]{6}$/i.test(color) ? color : FALLBACK_AVG_COLOR
}

function truncateSingleLine(value, maxLength = 220) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
}

function getSafeErrorMessage(error, fallbackMessage = 'Daily background is using a safe fallback.') {
  if (typeof error === 'string') {
    return truncateSingleLine(error, 180)
  }

  if (error?.name === 'AbortError') {
    return 'Pexels request timed out.'
  }

  return fallbackMessage
}

function hasLikelyPersonSubject(photo) {
  const searchText = [
    photo?.alt,
    photo?.photographer,
    photo?.url,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  return /\b(person|people|portrait|face|woman|man|girl|boy|child|couple|crowd|model|human)\b/.test(searchText)
}

function getPhotoId(value) {
  const photoId = String(value ?? '').trim()

  return photoId ? photoId.slice(0, 80) : ''
}

function getPhotoUrlCandidates(photo) {
  return [
    photo?.url,
    photo?.src?.large2x,
    photo?.src?.large,
    photo?.src?.landscape,
    photo?.src?.original,
  ]
    .map(getSafeUrl)
    .filter(Boolean)
}

function isSamePexelsPhoto(photo, background) {
  if (!photo || !background) {
    return false
  }

  const photoId = getPhotoId(photo.id)
  const backgroundPhotoId = getPhotoId(background.photoId)

  if (photoId && backgroundPhotoId && photoId === backgroundPhotoId) {
    return true
  }

  const backgroundUrls = new Set(
    [
      background.photoUrl,
      background.imageUrl,
      background.src?.large2x,
      background.src?.large,
      background.src?.landscape,
      background.src?.original,
    ]
      .map(getSafeUrl)
      .filter(Boolean),
  )

  return getPhotoUrlCandidates(photo).some((url) => backgroundUrls.has(url))
}

function buildFallbackResponse({
  dateKey = getDateKey(),
  error = '',
  fetchedAt = new Date(),
  query = getBackgroundQuery(),
  status = 'fallback',
} = {}) {
  const fetchedAtIso = fetchedAt.toISOString()

  return {
    status,
    provider: 'fallback',
    dateKey,
    imageUrl: FALLBACK_IMAGE_URL,
    src: {
      original: FALLBACK_IMAGE_URL,
      large2x: FALLBACK_IMAGE_URL,
      large: FALLBACK_IMAGE_URL,
      landscape: FALLBACK_IMAGE_URL,
    },
    photographer: '',
    photographerUrl: '',
    photoUrl: '',
    alt: 'Northline scenic fallback background',
    avgColor: FALLBACK_AVG_COLOR,
    query,
    fetchedAt: fetchedAtIso,
    expiresAt: getExpiresAt(fetchedAt, getCacheHours()),
    ...(error ? { error: getSafeErrorMessage(error) } : {}),
  }
}

function normalizePexelsPhoto(photo, { dateKey, fetchedAt, query, cacheHours }) {
  if (!photo || typeof photo !== 'object' || Array.isArray(photo)) {
    return null
  }

  const src = normalizePexelsSource(photo.src)
  const imageSelection = selectPexelsBackgroundImageUrl(src)
  const imageUrl = imageSelection.imageUrl

  if (!imageUrl) {
    return null
  }

  return {
    status: 'live',
    provider: 'pexels',
    dateKey,
    photoId: getPhotoId(photo.id),
    desktopImageUrl: imageSelection.desktopImageUrl,
    imageUrl,
    imageWidthTarget: imageSelection.imageWidthTarget,
    qualityVersion: imageSelection.qualityVersion,
    src,
    photographer: truncateSingleLine(photo.photographer, 120),
    photographerUrl: getSafeUrl(photo.photographer_url),
    photoUrl: getSafeUrl(photo.url),
    alt: truncateSingleLine(photo.alt || 'Daily Northline background image', 220),
    avgColor: getSafeHexColor(photo.avg_color),
    query,
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: getExpiresAt(fetchedAt, cacheHours),
  }
}

async function searchPexels({ apiKey, dateKey, orientation, query, refreshSeed = 'daily' }) {
  const seed = hashString(`${dateKey}:${query}:${orientation}:${refreshSeed}`)
  const page = (seed % PEXELS_MAX_DETERMINISTIC_PAGE) + 1
  const searchParams = new URLSearchParams({
    query,
    orientation,
    per_page: String(PEXELS_PER_PAGE),
    page: String(page),
  })
  const response = await fetch(`${PEXELS_SEARCH_ENDPOINT}?${searchParams.toString()}`, {
    headers: {
      Authorization: apiKey,
    },
    signal: AbortSignal.timeout(PEXELS_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw new Error(`Pexels request failed with status ${response.status}.`)
  }

  const payload = await response.json()
  const photos = Array.isArray(payload?.photos) ? payload.photos : []

  if (photos.length || page === 1) {
    return {
      photos,
      seed,
    }
  }

  const firstPageParams = new URLSearchParams({
    query,
    orientation,
    per_page: String(PEXELS_PER_PAGE),
    page: '1',
  })
  const firstPageResponse = await fetch(`${PEXELS_SEARCH_ENDPOINT}?${firstPageParams.toString()}`, {
    headers: {
      Authorization: apiKey,
    },
    signal: AbortSignal.timeout(PEXELS_TIMEOUT_MS),
  })

  if (!firstPageResponse.ok) {
    throw new Error(`Pexels request failed with status ${firstPageResponse.status}.`)
  }

  const firstPagePayload = await firstPageResponse.json()

  return {
    photos: Array.isArray(firstPagePayload?.photos) ? firstPagePayload.photos : [],
    seed,
  }
}

async function fetchPexelsBackground({
  apiKey,
  cacheHours,
  dateKey,
  excludedBackground = null,
  orientation,
  query,
  refreshSeed = 'daily',
}) {
  if (
    typeof fetch !== 'function' ||
    typeof AbortSignal === 'undefined' ||
    typeof AbortSignal.timeout !== 'function'
  ) {
    throw new Error('Backend fetch support is unavailable.')
  }

  const { photos, seed } = await searchPexels({
    apiKey,
    dateKey,
    orientation,
    query,
    refreshSeed,
  })

  if (!photos.length) {
    throw new Error('Pexels returned no background photos.')
  }

  const filteredPhotos = photos.filter((photo) => !hasLikelyPersonSubject(photo))
  const baseCandidatePhotos = filteredPhotos.length ? filteredPhotos : photos
  const alternatePhotos = baseCandidatePhotos.filter(
    (photo) => !isSamePexelsPhoto(photo, excludedBackground),
  )
  const candidatePhotos = alternatePhotos.length ? alternatePhotos : baseCandidatePhotos
  const selectedPhoto = candidatePhotos[seed % candidatePhotos.length]
  const normalizedPhoto = normalizePexelsPhoto(selectedPhoto, {
    cacheHours,
    dateKey,
    fetchedAt: new Date(),
    query,
  })

  if (!normalizedPhoto) {
    throw new Error('Pexels returned a malformed background photo.')
  }

  return normalizedPhoto
}

function withCachedStatus(response, error = '') {
  return {
    ...response,
    status: 'cached',
    ...(error ? { error: getSafeErrorMessage(error) } : {}),
  }
}

function getManualRefreshCooldown(dateKey, now = new Date(), cacheEntry = null) {
  const runtimeAttempt = manualRefreshAttemptsByDate.get(dateKey)
  const runtimeAttemptDate = parseOptionalDate(runtimeAttempt?.lastAttemptAt)
  const cacheAttemptDate = parseOptionalDate(cacheEntry?.lastManualRefreshAt)
  const lastAttemptDate =
    runtimeAttemptDate && cacheAttemptDate
      ? runtimeAttemptDate.getTime() > cacheAttemptDate.getTime()
        ? runtimeAttemptDate
        : cacheAttemptDate
      : runtimeAttemptDate ?? cacheAttemptDate

  if (!lastAttemptDate) {
    return {
      cooldownSecondsRemaining: 0,
      refreshAvailableAt: null,
    }
  }

  const refreshAvailableAt = new Date(lastAttemptDate.getTime() + MANUAL_REFRESH_COOLDOWN_MS)
  const remainingMs = refreshAvailableAt.getTime() - now.getTime()

  return {
    cooldownSecondsRemaining: Math.max(0, Math.ceil(remainingMs / 1000)),
    refreshAvailableAt: refreshAvailableAt.toISOString(),
  }
}

function markManualRefreshAttempt(dateKey, now = new Date()) {
  manualRefreshAttemptsByDate.set(dateKey, {
    lastAttemptAt: now.toISOString(),
  })
}

function buildRefreshCooldownResponse({
  cacheEntry,
  dateKey,
  now,
  query,
}) {
  const cooldown = getManualRefreshCooldown(dateKey, now, cacheEntry)
  const error = cooldown.cooldownSecondsRemaining > 0
    ? `Refresh background is cooling down. Try again in ${cooldown.cooldownSecondsRemaining} seconds.`
    : 'Refresh background is cooling down.'
  const response = cacheEntry?.response?.provider === 'pexels'
    ? withCachedStatus(cacheEntry.response, error)
    : buildFallbackResponse({
        dateKey,
        error,
        fetchedAt: now,
        query,
      })

  return {
    ...response,
    cooldownSecondsRemaining: cooldown.cooldownSecondsRemaining,
    refreshAvailableAt: cooldown.refreshAvailableAt,
  }
}

export function getBackgroundConfiguration() {
  const provider = getBackgroundProviderName()

  return {
    provider,
    configured: provider === 'pexels' ? Boolean(String(process.env.PEXELS_API_KEY ?? '').trim()) : true,
    cacheHours: getCacheHours(),
    orientation: getBackgroundOrientation(),
  }
}

export function buildErrorFallbackBackground() {
  return buildFallbackResponse({
    status: 'error',
    error: 'Unable to load the daily background.',
  })
}

export async function getDailyBackground() {
  const now = new Date()
  const dateKey = getDateKey(now)
  const provider = getBackgroundProviderName()
  const query = getBackgroundQuery()
  const orientation = getBackgroundOrientation()
  const cacheHours = getCacheHours()

  if (provider !== 'pexels') {
    return buildFallbackResponse({
      dateKey,
      fetchedAt: now,
      query,
    })
  }

  const apiKey = String(process.env.PEXELS_API_KEY ?? '').trim()

  if (!apiKey) {
    return buildFallbackResponse({
      dateKey,
      error: 'Pexels API key is not configured.',
      fetchedAt: now,
      query,
    })
  }

  const cachedForToday = await getCachedBackground(dateKey, now)

  if (cachedForToday?.provider === 'pexels') {
    return withCachedStatus(cachedForToday)
  }

  try {
    const liveBackground = await fetchPexelsBackground({
      apiKey,
      cacheHours,
      dateKey,
      orientation,
      query,
    })

    await saveBackgroundCacheEntry(dateKey, liveBackground)

    return liveBackground
  } catch (error) {
    const safeError = getSafeErrorMessage(
      error,
      'Pexels is unavailable; Northline is using a safe fallback.',
    )
    const latestFreshBackground = await getLatestFreshBackground(now)

    if (latestFreshBackground?.provider === 'pexels') {
      return withCachedStatus(latestFreshBackground, safeError)
    }

    return buildFallbackResponse({
      dateKey,
      error: safeError,
      fetchedAt: now,
      query,
    })
  }
}

export async function refreshDailyBackground() {
  const now = new Date()
  const dateKey = getDateKey(now)
  const provider = getBackgroundProviderName()
  const query = getBackgroundQuery()
  const orientation = getBackgroundOrientation()
  const cacheHours = getCacheHours()
  const currentCacheEntry = await getCachedBackgroundEntry(dateKey, now)

  if (provider !== 'pexels') {
    return buildFallbackResponse({
      dateKey,
      error: 'Daily image provider is not enabled.',
      fetchedAt: now,
      query,
    })
  }

  const apiKey = String(process.env.PEXELS_API_KEY ?? '').trim()

  if (!apiKey) {
    return buildFallbackResponse({
      dateKey,
      error: 'Pexels API key is not configured.',
      fetchedAt: now,
      query,
    })
  }

  const cooldown = getManualRefreshCooldown(dateKey, now, currentCacheEntry)

  if (cooldown.cooldownSecondsRemaining > 0) {
    return buildRefreshCooldownResponse({
      cacheEntry: currentCacheEntry,
      dateKey,
      now,
      query,
    })
  }

  markManualRefreshAttempt(dateKey, now)

  try {
    const refreshCount = (currentCacheEntry?.refreshCount ?? 0) + 1
    const liveBackground = await fetchPexelsBackground({
      apiKey,
      cacheHours,
      dateKey,
      excludedBackground: currentCacheEntry?.response ?? null,
      orientation,
      query,
      refreshSeed: `manual:${refreshCount}:${now.getTime()}`,
    })

    await saveBackgroundCacheEntry(dateKey, liveBackground, {
      refreshCount,
      lastManualRefreshAt: now.toISOString(),
    })

    return {
      ...liveBackground,
      cooldownSecondsRemaining: Math.ceil(MANUAL_REFRESH_COOLDOWN_MS / 1000),
      refreshAvailableAt: new Date(now.getTime() + MANUAL_REFRESH_COOLDOWN_MS).toISOString(),
    }
  } catch (error) {
    const safeError = getSafeErrorMessage(
      error,
      'Pexels is unavailable; Northline kept the current background.',
    )

    if (currentCacheEntry?.response?.provider === 'pexels') {
      return {
        ...withCachedStatus(currentCacheEntry.response, safeError),
        ...getManualRefreshCooldown(dateKey, new Date(), currentCacheEntry),
      }
    }

    return {
      ...buildFallbackResponse({
        dateKey,
        error: safeError,
        fetchedAt: now,
        query,
      }),
      ...getManualRefreshCooldown(dateKey, new Date(), currentCacheEntry),
    }
  }
}

export function isSafeBackgroundUrl(value) {
  return Boolean(getSafeUrl(value) || getSafeRelativeUrl(value))
}
