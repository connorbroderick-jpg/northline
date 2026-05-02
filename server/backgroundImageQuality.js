export const PEXELS_BACKGROUND_QUALITY_VERSION = 2
export const PEXELS_DESKTOP_IMAGE_WIDTH = 2400

export function getSafeImageUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return ''
  }

  try {
    const url = new URL(value)

    if (url.protocol === 'https:' || url.protocol === 'http:') {
      return url.toString()
    }
  } catch {
    const url = String(value).trim()

    if (url.startsWith('/') && !url.startsWith('//')) {
      return url
    }
  }

  return ''
}

export function normalizePexelsSource(src = {}) {
  return {
    original: getSafeImageUrl(src.original),
    large2x: getSafeImageUrl(src.large2x),
    large: getSafeImageUrl(src.large),
    landscape: getSafeImageUrl(src.landscape),
  }
}

export function buildPexelsDesktopImageUrl(originalUrl, width = PEXELS_DESKTOP_IMAGE_WIDTH) {
  const safeOriginalUrl = getSafeImageUrl(originalUrl)

  if (!safeOriginalUrl) {
    return ''
  }

  try {
    const url = new URL(safeOriginalUrl)

    if (url.hostname !== 'images.pexels.com' || !url.pathname.startsWith('/photos/')) {
      return ''
    }

    const desktopUrl = new URL(url.pathname, 'https://images.pexels.com')
    desktopUrl.searchParams.set('auto', 'compress')
    desktopUrl.searchParams.set('cs', 'tinysrgb')
    desktopUrl.searchParams.set('w', String(width))

    return desktopUrl.toString()
  } catch {
    return ''
  }
}

export function isLowQualityPexelsImageUrl(value) {
  const safeUrl = getSafeImageUrl(value)

  if (!safeUrl) {
    return false
  }

  try {
    const url = new URL(safeUrl)

    if (url.hostname !== 'images.pexels.com') {
      return false
    }

    const width = Number(url.searchParams.get('w'))
    const height = Number(url.searchParams.get('h'))

    return (
      (Number.isFinite(width) && width > 0 && width < 2000) ||
      (Number.isFinite(height) && height > 0 && height < 1000)
    )
  } catch {
    return false
  }
}

export function selectPexelsBackgroundImageUrl(
  src,
  {
    currentDesktopImageUrl = '',
    currentImageUrl = '',
    preferCurrentWhenNoDesktop = false,
  } = {},
) {
  const safeSource = normalizePexelsSource(src)
  const desktopImageUrl =
    buildPexelsDesktopImageUrl(safeSource.original) || getSafeImageUrl(currentDesktopImageUrl)
  const currentUrl = getSafeImageUrl(currentImageUrl)
  const highQualityImageUrl = desktopImageUrl || safeSource.original

  if (highQualityImageUrl) {
    return {
      desktopImageUrl,
      imageUrl: highQualityImageUrl,
      imageWidthTarget: desktopImageUrl ? PEXELS_DESKTOP_IMAGE_WIDTH : null,
      qualityVersion: PEXELS_BACKGROUND_QUALITY_VERSION,
      src: safeSource,
    }
  }

  return {
    desktopImageUrl: '',
    imageUrl: preferCurrentWhenNoDesktop
      ? currentUrl || safeSource.large2x || safeSource.landscape || safeSource.large
      : safeSource.large2x || safeSource.landscape || safeSource.large || currentUrl,
    imageWidthTarget: null,
    qualityVersion: null,
    src: safeSource,
  }
}
