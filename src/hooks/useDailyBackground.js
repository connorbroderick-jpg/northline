import { useCallback, useEffect, useRef, useState } from 'react'
import {
  fetchDailyBackground,
  fetchDailyBackgroundRefresh,
} from '../utils/backendClient.js'

const BACKGROUND_CACHE_STORAGE_KEY = 'northline-daily-background-cache-v1'
const BACKGROUND_MANUAL_REFRESH_THROTTLE_MS = 1500
const BACKGROUND_SUPPRESSED_REASON_LIMIT = 20

export function getDailyBackgroundDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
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

export function normalizeBackgroundResponse(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const dateKey = String(value.dateKey ?? '')
  const provider = value.provider === 'pexels' ? 'pexels' : 'fallback'
  const src = {
    original: normalizeUrl(value.src?.original),
    large2x: normalizeUrl(value.src?.large2x),
    large: normalizeUrl(value.src?.large),
    landscape: normalizeUrl(value.src?.landscape),
  }
  const desktopImageUrl = normalizeUrl(value.desktopImageUrl)
  const responseImageUrl = normalizeUrl(value.imageUrl)
  const imageUrl = provider === 'pexels'
    ? desktopImageUrl || responseImageUrl || src.original || src.large2x || src.landscape || src.large
    : responseImageUrl || src.large2x || src.large || src.landscape || src.original

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !imageUrl) {
    return null
  }

  return {
    status: ['live', 'cached', 'fallback', 'error'].includes(value.status)
      ? value.status
      : 'fallback',
    provider,
    dateKey,
    photoId: String(value.photoId ?? '').slice(0, 80),
    desktopImageUrl,
    imageUrl,
    imageWidthTarget: Number.isFinite(Number(value.imageWidthTarget))
      ? Math.max(0, Math.round(Number(value.imageWidthTarget)))
      : null,
    qualityVersion: Number.isFinite(Number(value.qualityVersion))
      ? Math.max(0, Math.round(Number(value.qualityVersion)))
      : null,
    src,
    photographer: String(value.photographer ?? '').slice(0, 120),
    photographerUrl: normalizeUrl(value.photographerUrl),
    photoUrl: normalizeUrl(value.photoUrl),
    alt: String(value.alt ?? '').slice(0, 220),
    avgColor: /^#[0-9a-f]{6}$/i.test(String(value.avgColor ?? '')) ? value.avgColor : '#05101d',
    query: String(value.query ?? '').slice(0, 160),
    fetchedAt: typeof value.fetchedAt === 'string' ? value.fetchedAt : '',
    expiresAt: typeof value.expiresAt === 'string' ? value.expiresAt : '',
    error: typeof value.error === 'string' ? value.error.slice(0, 180) : '',
    cooldownSecondsRemaining: Number.isFinite(Number(value.cooldownSecondsRemaining))
      ? Math.max(0, Math.round(Number(value.cooldownSecondsRemaining)))
      : 0,
    refreshAvailableAt:
      typeof value.refreshAvailableAt === 'string' ? value.refreshAvailableAt : '',
  }
}

function loadCachedBackground() {
  if (typeof window === 'undefined') {
    return null
  }

  try {
    const storedValue = window.localStorage.getItem(BACKGROUND_CACHE_STORAGE_KEY)
    const parsedValue = storedValue ? JSON.parse(storedValue) : null
    const background = normalizeBackgroundResponse(parsedValue?.background)

    return background?.dateKey === getDailyBackgroundDateKey() ? background : null
  } catch {
    return null
  }
}

function saveCachedBackground(background) {
  if (typeof window === 'undefined') {
    return
  }

  const normalizedBackground = normalizeBackgroundResponse(background)

  if (!normalizedBackground) {
    return
  }

  try {
    window.localStorage.setItem(
      BACKGROUND_CACHE_STORAGE_KEY,
      JSON.stringify({
        dateKey: normalizedBackground.dateKey,
        background: normalizedBackground,
      }),
    )
  } catch {
    // The image URL is a convenience cache only; ignore quota or privacy-mode failures.
  }
}

function hasValidDailyBackground(background, date = new Date()) {
  const normalizedBackground = normalizeBackgroundResponse(background)

  return Boolean(
    normalizedBackground?.imageUrl &&
      normalizedBackground.dateKey === getDailyBackgroundDateKey(date),
  )
}

function getNextDailyBackgroundRefreshAt(date = new Date()) {
  const nextRefreshDate = new Date(date)

  nextRefreshDate.setHours(24, 0, 0, 0)

  return nextRefreshDate.toISOString()
}

function writeBackgroundDiagnosticDom(diagnostic) {
  if (typeof document === 'undefined' || !document.body) {
    return
  }

  let output = document.querySelector('[data-background-diagnostic]')

  if (!output) {
    output = document.createElement('output')
    output.hidden = true
    output.setAttribute('aria-hidden', 'true')
    output.setAttribute('data-background-diagnostic', '')
    document.body.appendChild(output)
  }

  output.textContent = JSON.stringify(diagnostic)
}

export function useDailyBackground(options = {}) {
  const {
    enabled = true,
    onBackgroundChange,
  } = options
  const [background, setBackground] = useState(loadCachedBackground)
  const [isLoading, setIsLoading] = useState(!background)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [refreshMessage, setRefreshMessage] = useState('')
  const [refreshError, setRefreshError] = useState('')
  const [refreshCooldownUntil, setRefreshCooldownUntil] = useState('')
  const [cooldownTick, setCooldownTick] = useState(0)
  const [readyImageUrl, setReadyImageUrl] = useState('')
  const [imageError, setImageError] = useState({
    imageUrl: '',
    message: '',
  })
  const [requestError, setRequestError] = useState('')
  const backgroundRef = useRef(background)
  const enabledRef = useRef(enabled)
  const onBackgroundChangeRef = useRef(onBackgroundChange)
  const requestInFlightRef = useRef(false)
  const pendingStartupRequestRef = useRef(null)
  const lastManualRefreshAtRef = useRef(0)
  const refreshCooldownUntilRef = useRef(refreshCooldownUntil)
  const activeIntervalsRef = useRef(0)
  const diagnosticRef = useRef({
    requestCountSinceLoad: 0,
    lastRequestAt: null,
    lastRequestReason: null,
    inFlight: false,
    pinnedWallpaperActive: !enabled,
    dailyRefreshEnabled: enabled,
    nextAllowedRefreshAt: enabled ? getNextDailyBackgroundRefreshAt() : null,
    suppressedRequestCount: 0,
    suppressedReasons: [],
    activeIntervals: 0,
  })
  const refreshCooldownUntilDate = new Date(refreshCooldownUntil)
  const refreshCooldownSeconds =
    refreshCooldownUntil && !Number.isNaN(refreshCooldownUntilDate.getTime())
      ? Math.max(0, Math.ceil((refreshCooldownUntilDate.getTime() - cooldownTick) / 1000))
      : 0

  const publishDiagnostic = useCallback((updates = {}) => {
    const nextDiagnostic = {
      ...diagnosticRef.current,
      ...updates,
      inFlight: requestInFlightRef.current,
      pinnedWallpaperActive: !enabledRef.current,
      dailyRefreshEnabled: enabledRef.current,
      nextAllowedRefreshAt:
        refreshCooldownUntilRef.current ||
        (enabledRef.current ? getNextDailyBackgroundRefreshAt() : null),
      activeIntervals: activeIntervalsRef.current,
    }

    diagnosticRef.current = nextDiagnostic

    if (typeof window !== 'undefined') {
      const backgroundDiagnostic = {
        ...nextDiagnostic,
        suppressedReasons: [...nextDiagnostic.suppressedReasons],
      }

      window.__NORTHLINE_BACKGROUND_DIAGNOSTIC__ = backgroundDiagnostic
      writeBackgroundDiagnosticDom(backgroundDiagnostic)
    }
  }, [])

  const suppressRequest = useCallback((reason) => {
    const reasons = [
      ...diagnosticRef.current.suppressedReasons,
      String(reason || 'suppressed'),
    ].slice(-BACKGROUND_SUPPRESSED_REASON_LIMIT)

    publishDiagnostic({
      suppressedRequestCount: diagnosticRef.current.suppressedRequestCount + 1,
      suppressedReasons: reasons,
    })
  }, [publishDiagnostic])

  const beginBackgroundRequest = useCallback((reason) => {
    if (requestInFlightRef.current) {
      suppressRequest(`${reason}: request already in flight`)
      return false
    }

    requestInFlightRef.current = true
    publishDiagnostic({
      requestCountSinceLoad: diagnosticRef.current.requestCountSinceLoad + 1,
      lastRequestAt: new Date().toISOString(),
      lastRequestReason: reason,
    })

    return true
  }, [publishDiagnostic, suppressRequest])

  const finishBackgroundRequest = useCallback(() => {
    requestInFlightRef.current = false
    publishDiagnostic()
  }, [publishDiagnostic])

  useEffect(() => {
    backgroundRef.current = background
    publishDiagnostic()
  }, [background, publishDiagnostic])

  useEffect(() => {
    enabledRef.current = enabled
    publishDiagnostic()
  }, [enabled, publishDiagnostic])

  useEffect(() => {
    onBackgroundChangeRef.current = onBackgroundChange
  }, [onBackgroundChange])

  useEffect(() => {
    refreshCooldownUntilRef.current = refreshCooldownUntil
    publishDiagnostic()
  }, [publishDiagnostic, refreshCooldownUntil])

  useEffect(() => {
    if (!enabled) {
      setIsLoading(false)
      suppressRequest('startup skipped: pinned wallpaper active')
      return undefined
    }

    if (hasValidDailyBackground(backgroundRef.current)) {
      setIsLoading(false)
      suppressRequest('startup skipped: valid current background loaded')
      return undefined
    }

    let isCancelled = false

    const loadBackground = async () => {
      let requestPromise = pendingStartupRequestRef.current
      let ownsRequest = false

      if (!requestPromise) {
        if (!beginBackgroundRequest('startup missing or invalid background')) {
          setIsLoading(false)
          return
        }

        requestPromise = fetchDailyBackground()
        pendingStartupRequestRef.current = requestPromise
        ownsRequest = true
      } else {
        suppressRequest('startup reused: request already in flight')
      }

      if (!requestPromise) {
        setIsLoading(false)
        return
      }

      try {
        const nextBackground = normalizeBackgroundResponse(await requestPromise)

        if (isCancelled) {
          return
        }

        if (nextBackground) {
          setBackground(nextBackground)
          saveCachedBackground(nextBackground)
          setRequestError('')
          onBackgroundChangeRef.current?.(nextBackground)
        } else {
          setRequestError('Daily background response was malformed.')
        }
      } catch (error) {
        if (!isCancelled) {
          setRequestError(
            error instanceof Error
              ? error.message
              : 'Unable to load the daily background.',
          )
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false)
        }
        if (ownsRequest && pendingStartupRequestRef.current === requestPromise) {
          pendingStartupRequestRef.current = null
          finishBackgroundRequest()
        }
      }
    }

    void loadBackground()

    return () => {
      isCancelled = true
    }
  }, [beginBackgroundRequest, enabled, finishBackgroundRequest, suppressRequest])

  useEffect(() => {
    if (!refreshCooldownUntil) {
      return undefined
    }

    setCooldownTick(Date.now())
    activeIntervalsRef.current += 1
    publishDiagnostic()

    const intervalId = window.setInterval(() => {
      setCooldownTick(Date.now())
    }, 1000)

    return () => {
      window.clearInterval(intervalId)
      activeIntervalsRef.current = Math.max(0, activeIntervalsRef.current - 1)
      publishDiagnostic()
    }
  }, [publishDiagnostic, refreshCooldownUntil])

  useEffect(() => {
    if (!background?.imageUrl || background.provider !== 'pexels') {
      return undefined
    }

    let isCancelled = false
    const image = new Image()
    const imageUrl = background.imageUrl

    image.onload = () => {
      if (!isCancelled) {
        setReadyImageUrl(imageUrl)
        setImageError({
          imageUrl: '',
          message: '',
        })
      }
    }
    image.onerror = () => {
      if (!isCancelled) {
        setImageError({
          imageUrl,
          message: 'Daily background image failed to load.',
        })
      }
    }
    image.src = imageUrl

    return () => {
      isCancelled = true
      image.onload = null
      image.onerror = null
    }
  }, [background?.imageUrl, background?.provider])

  const refreshBackground = async () => {
    if (!enabled) {
      setRefreshMessage('')
      setRefreshError('Pinned wallpaper is active. Unpin to resume daily refresh.')
      suppressRequest('manual refresh skipped: pinned wallpaper active')
      return null
    }

    if (requestInFlightRef.current) {
      suppressRequest('manual refresh skipped: request already in flight')
      return null
    }

    const manualRefreshRequestedAt = Date.now()

    if (
      lastManualRefreshAtRef.current &&
      manualRefreshRequestedAt - lastManualRefreshAtRef.current <
        BACKGROUND_MANUAL_REFRESH_THROTTLE_MS
    ) {
      suppressRequest('manual refresh skipped: throttled')
      return null
    }

    if (isRefreshing || refreshCooldownSeconds > 0) {
      suppressRequest('manual refresh skipped: cooldown active')
      return null
    }

    if (!beginBackgroundRequest('manual refresh')) {
      return null
    }

    lastManualRefreshAtRef.current = manualRefreshRequestedAt
    setIsRefreshing(true)
    setRefreshMessage('')
    setRefreshError('')

    try {
      const nextBackground = normalizeBackgroundResponse(await fetchDailyBackgroundRefresh())

      if (!nextBackground) {
        setRefreshError('Background refresh returned an unreadable response.')
        return
      }

      if (nextBackground.refreshAvailableAt) {
        setRefreshCooldownUntil(nextBackground.refreshAvailableAt)
        setCooldownTick(Date.now())
      }

      if (nextBackground.provider === 'pexels' && !nextBackground.error) {
        setBackground(nextBackground)
        saveCachedBackground(nextBackground)
        setRefreshMessage('Background refreshed.')
        setRequestError('')
        onBackgroundChangeRef.current?.(nextBackground)
        return nextBackground
      }

      if (!background) {
        setBackground(nextBackground)
        saveCachedBackground(nextBackground)
      }

      setRefreshError(nextBackground.error || 'Unable to refresh the background.')
      return nextBackground
    } catch (error) {
      setRefreshError(
        error instanceof Error
          ? error.message
          : 'Unable to refresh the background.',
      )
      return null
    } finally {
      setIsRefreshing(false)
      finishBackgroundRequest()
    }
  }

  return {
    background,
    isImageReady: Boolean(background?.imageUrl && readyImageUrl === background.imageUrl),
    isLoading: enabled ? isLoading : false,
    isRefreshing,
    refreshBackground,
    refreshCooldownSeconds,
    refreshError,
    refreshMessage,
    error:
      (imageError.imageUrl === background?.imageUrl ? imageError.message : '') ||
      requestError ||
      background?.error ||
      '',
  }
}
