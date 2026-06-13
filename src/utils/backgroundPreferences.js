const PREFERENCES_STORAGE_KEY = 'northline-background-preferences-v1'

export const BACKGROUND_MODE_OPTIONS = [
  { id: 'daily', label: 'Daily image', icon: 'backgroundDaily' },
  { id: 'static', label: 'Static fallback', icon: 'backgroundStatic' },
  { id: 'gradient', label: 'Gradient fallback', icon: 'backgroundGradient' },
]

const WALLPAPER_MODE_OPTIONS = new Set(['daily', 'pinned'])

export const DEFAULT_BACKGROUND_PREFERENCES = {
  mode: 'daily',
  overlayStrength: 62,
  blurStrength: 1,
  wallpaperMode: 'daily',
  pinnedWallpaperId: '',
  currentWallpaperId: '',
  savedWallpapers: [],
  lastDailyRefreshDate: '',
}

function normalizeUrl(value) {
  const url = String(value ?? '').trim()

  if (!url) {
    return ''
  }

  if (url.startsWith('/') && !url.startsWith('//')) {
    return url
  }

  try {
    const parsedUrl = new URL(url)

    if (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') {
      return parsedUrl.toString()
    }
  } catch {
    return ''
  }

  return ''
}

function sanitizeText(value, maximum = 180) {
  return String(value ?? '').trim().slice(0, maximum)
}

function buildWallpaperId(value) {
  const provider = sanitizeText(value.provider, 40).toLowerCase() || 'wallpaper'
  const photoId = sanitizeText(value.photoId, 80)
  const imageUrl =
    normalizeUrl(value.imageUrl) ||
    normalizeUrl(value.url) ||
    normalizeUrl(value.desktopImageUrl) ||
    normalizeUrl(value.src?.large2x) ||
    normalizeUrl(value.src?.large) ||
    normalizeUrl(value.src?.landscape) ||
    normalizeUrl(value.src?.original)

  if (photoId) {
    return `${provider}:${photoId}`
  }

  if (imageUrl) {
    return `${provider}:${imageUrl}`
  }

  return ''
}

export function normalizeSavedWallpaper(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const imageUrl =
    normalizeUrl(value.imageUrl) ||
    normalizeUrl(value.url) ||
    normalizeUrl(value.desktopImageUrl) ||
    normalizeUrl(value.src?.large2x) ||
    normalizeUrl(value.src?.large) ||
    normalizeUrl(value.src?.landscape) ||
    normalizeUrl(value.src?.original)

  if (!imageUrl) {
    return null
  }

  const thumbnailUrl =
    normalizeUrl(value.thumbnailUrl) ||
    normalizeUrl(value.previewUrl) ||
    normalizeUrl(value.src?.landscape) ||
    normalizeUrl(value.src?.large) ||
    imageUrl

  const wallpaper = {
    id: sanitizeText(value.id, 220) || buildWallpaperId(value),
    imageUrl,
    thumbnailUrl,
    provider: sanitizeText(value.provider, 40).toLowerCase() || 'saved',
    photoId: sanitizeText(value.photoId, 80),
    sourceUrl: normalizeUrl(value.sourceUrl) || normalizeUrl(value.photoUrl),
    photographer: sanitizeText(value.photographer, 120),
    photographerUrl: normalizeUrl(value.photographerUrl),
    credit:
      sanitizeText(value.credit, 160) ||
      sanitizeText(value.photographer, 120) ||
      sanitizeText(value.provider, 40),
    alt: sanitizeText(value.alt, 220),
    avgColor: /^#[0-9a-f]{6}$/i.test(String(value.avgColor ?? '')) ? String(value.avgColor) : '#05101d',
    dateKey: /^\d{4}-\d{2}-\d{2}$/.test(String(value.dateKey ?? '')) ? String(value.dateKey) : '',
    savedAt: sanitizeText(value.savedAt, 80) || new Date().toISOString(),
    status: ['live', 'cached', 'fallback', 'saved'].includes(value.status) ? value.status : 'saved',
  }

  if (!wallpaper.id) {
    return null
  }

  return wallpaper
}

export function createSavedWallpaperFromBackground(background, savedAt = new Date().toISOString()) {
  const normalized = normalizeSavedWallpaper({
    ...background,
    id: sanitizeText(background?.id, 220) || buildWallpaperId(background),
    thumbnailUrl:
      background?.src?.landscape ||
      background?.src?.large ||
      background?.desktopImageUrl ||
      background?.imageUrl,
    sourceUrl: background?.photoUrl,
    credit: background?.photographer || background?.provider || 'Saved wallpaper',
    savedAt,
    status: 'saved',
  })

  return normalized
}

function normalizeSavedWallpaperList(value) {
  if (!Array.isArray(value)) {
    return []
  }

  const seenKeys = new Set()

  return value
    .map((entry) => normalizeSavedWallpaper(entry))
    .filter((entry) => {
      if (!entry) {
        return false
      }

      const dedupeKey = entry.id || entry.imageUrl

      if (seenKeys.has(dedupeKey)) {
        return false
      }

      seenKeys.add(dedupeKey)
      return true
    })
}

export function upsertSavedWallpaper(savedWallpapers, wallpaper) {
  const normalizedWallpaper = normalizeSavedWallpaper(wallpaper)

  if (!normalizedWallpaper) {
    return normalizeSavedWallpaperList(savedWallpapers)
  }

  const normalizedList = normalizeSavedWallpaperList(savedWallpapers)
  const existingIndex = normalizedList.findIndex(
    (entry) =>
      entry.id === normalizedWallpaper.id ||
      entry.imageUrl === normalizedWallpaper.imageUrl,
  )

  if (existingIndex === -1) {
    return [normalizedWallpaper, ...normalizedList]
  }

  const nextList = [...normalizedList]
  nextList[existingIndex] = {
    ...nextList[existingIndex],
    ...normalizedWallpaper,
  }

  return nextList
}

export function getSavedWallpaperById(savedWallpapers, wallpaperId) {
  const normalizedId = sanitizeText(wallpaperId, 220)

  if (!normalizedId) {
    return null
  }

  return normalizeSavedWallpaperList(savedWallpapers).find((entry) => entry.id === normalizedId) ?? null
}

function clampNumber(value, minimum, maximum, fallbackValue) {
  const numericValue = Number(value)

  if (!Number.isFinite(numericValue)) {
    return fallbackValue
  }

  return Math.min(maximum, Math.max(minimum, Math.round(numericValue)))
}

export function normalizeBackgroundPreferences(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return DEFAULT_BACKGROUND_PREFERENCES
  }

  const mode = BACKGROUND_MODE_OPTIONS.some((option) => option.id === value.mode)
    ? value.mode
    : DEFAULT_BACKGROUND_PREFERENCES.mode

  const savedWallpapers = normalizeSavedWallpaperList(value.savedWallpapers)
  const pinnedWallpaperId = sanitizeText(value.pinnedWallpaperId, 220)
  const pinnedWallpaperExists = savedWallpapers.some((entry) => entry.id === pinnedWallpaperId)
  const wallpaperMode =
    WALLPAPER_MODE_OPTIONS.has(value.wallpaperMode) && pinnedWallpaperExists
      ? value.wallpaperMode
      : 'daily'
  const currentWallpaperId = sanitizeText(value.currentWallpaperId, 220)
  const currentWallpaperExists = savedWallpapers.some((entry) => entry.id === currentWallpaperId)

  return {
    mode,
    overlayStrength: clampNumber(
      value.overlayStrength,
      0,
      100,
      DEFAULT_BACKGROUND_PREFERENCES.overlayStrength,
    ),
    blurStrength: clampNumber(
      value.blurStrength,
      0,
      12,
      DEFAULT_BACKGROUND_PREFERENCES.blurStrength,
    ),
    wallpaperMode,
    pinnedWallpaperId: pinnedWallpaperExists ? pinnedWallpaperId : '',
    currentWallpaperId: currentWallpaperExists ? currentWallpaperId : '',
    savedWallpapers,
    lastDailyRefreshDate: /^\d{4}-\d{2}-\d{2}$/.test(String(value.lastDailyRefreshDate ?? ''))
      ? String(value.lastDailyRefreshDate)
      : '',
  }
}

export function loadBackgroundPreferences() {
  if (typeof window === 'undefined') {
    return DEFAULT_BACKGROUND_PREFERENCES
  }

  try {
    const storedValue = window.localStorage.getItem(PREFERENCES_STORAGE_KEY)
    return normalizeBackgroundPreferences(storedValue ? JSON.parse(storedValue) : null)
  } catch {
    return DEFAULT_BACKGROUND_PREFERENCES
  }
}

export function saveBackgroundPreferences(preferences) {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify(normalizeBackgroundPreferences(preferences)),
    )
  } catch {
    // Background preferences are visual-only; storage failures should not affect the dashboard.
  }
}
