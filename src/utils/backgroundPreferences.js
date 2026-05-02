const PREFERENCES_STORAGE_KEY = 'northline-background-preferences-v1'

export const BACKGROUND_MODE_OPTIONS = [
  { id: 'daily', label: 'Daily image', icon: 'backgroundDaily' },
  { id: 'static', label: 'Static fallback', icon: 'backgroundStatic' },
  { id: 'gradient', label: 'Gradient fallback', icon: 'backgroundGradient' },
]

export const DEFAULT_BACKGROUND_PREFERENCES = {
  mode: 'daily',
  overlayStrength: 62,
  blurStrength: 1,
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
