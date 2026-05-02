import { loadWeatherCache, saveWeatherCache } from './dashboardStorage.js'

const CACHE_MAX_AGE_MS = 30 * 60 * 1000
const WEATHER_LOCATION_STORAGE_KEY = 'signal-weather-location-v1'
const FALLBACK_LOCATION = {
  latitude: 43.2081,
  longitude: -71.5376,
  label: 'Concord, NH',
  locationKey: 'concord nh',
}

const US_STATE_ABBREVIATIONS = {
  Alabama: 'AL',
  Alaska: 'AK',
  Arizona: 'AZ',
  Arkansas: 'AR',
  California: 'CA',
  Colorado: 'CO',
  Connecticut: 'CT',
  Delaware: 'DE',
  Florida: 'FL',
  Georgia: 'GA',
  Hawaii: 'HI',
  Idaho: 'ID',
  Illinois: 'IL',
  Indiana: 'IN',
  Iowa: 'IA',
  Kansas: 'KS',
  Kentucky: 'KY',
  Louisiana: 'LA',
  Maine: 'ME',
  Maryland: 'MD',
  Massachusetts: 'MA',
  Michigan: 'MI',
  Minnesota: 'MN',
  Mississippi: 'MS',
  Missouri: 'MO',
  Montana: 'MT',
  Nebraska: 'NE',
  Nevada: 'NV',
  'New Hampshire': 'NH',
  'New Jersey': 'NJ',
  'New Mexico': 'NM',
  'New York': 'NY',
  'North Carolina': 'NC',
  'North Dakota': 'ND',
  Ohio: 'OH',
  Oklahoma: 'OK',
  Oregon: 'OR',
  Pennsylvania: 'PA',
  'Rhode Island': 'RI',
  'South Carolina': 'SC',
  'South Dakota': 'SD',
  Tennessee: 'TN',
  Texas: 'TX',
  Utah: 'UT',
  Vermont: 'VT',
  Virginia: 'VA',
  Washington: 'WA',
  'West Virginia': 'WV',
  Wisconsin: 'WI',
  Wyoming: 'WY',
  'District of Columbia': 'DC',
}

const WEATHER_CODE_MAP = {
  0: { label: 'Clear sky', accent: 'clear' },
  1: { label: 'Mostly clear', accent: 'clear' },
  2: { label: 'Partly cloudy', accent: 'cloudy' },
  3: { label: 'Overcast', accent: 'cloudy' },
  45: { label: 'Fog', accent: 'fog' },
  48: { label: 'Freezing fog', accent: 'fog' },
  51: { label: 'Light drizzle', accent: 'rain' },
  53: { label: 'Drizzle', accent: 'rain' },
  55: { label: 'Dense drizzle', accent: 'rain' },
  56: { label: 'Freezing drizzle', accent: 'rain' },
  57: { label: 'Heavy freezing drizzle', accent: 'rain' },
  61: { label: 'Light rain', accent: 'rain' },
  63: { label: 'Rain', accent: 'rain' },
  65: { label: 'Heavy rain', accent: 'rain' },
  66: { label: 'Freezing rain', accent: 'rain' },
  67: { label: 'Heavy freezing rain', accent: 'rain' },
  71: { label: 'Light snow', accent: 'snow' },
  73: { label: 'Snow', accent: 'snow' },
  75: { label: 'Heavy snow', accent: 'snow' },
  77: { label: 'Snow grains', accent: 'snow' },
  80: { label: 'Rain showers', accent: 'rain' },
  81: { label: 'Heavy showers', accent: 'rain' },
  82: { label: 'Violent showers', accent: 'rain' },
  85: { label: 'Snow showers', accent: 'snow' },
  86: { label: 'Heavy snow showers', accent: 'snow' },
  95: { label: 'Thunderstorm', accent: 'storm' },
  96: { label: 'Thunderstorm with hail', accent: 'storm' },
  99: { label: 'Severe thunderstorm', accent: 'storm' },
}

function getWeatherCodeInfo(weatherCode) {
  return WEATHER_CODE_MAP[weatherCode] ?? { label: 'Changeable weather', accent: 'cloudy' }
}

function normalizeLocationKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function formatWeatherLocationLabel(locationName) {
  const parts = String(locationName ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  const [city, region, country] = parts

  if (!city) {
    return ''
  }

  if (/^(us|usa|united states)$/i.test(country ?? '') && region) {
    const stateLabel = US_STATE_ABBREVIATIONS[region] || region.toUpperCase()

    return stateLabel.length <= 3 ? `${city}, ${stateLabel}` : city
  }

  if (region && US_STATE_ABBREVIATIONS[region]) {
    return `${city}, ${US_STATE_ABBREVIATIONS[region]}`
  }

  if (region && /^[A-Z]{2}$/.test(region)) {
    return `${city}, ${region}`
  }

  if (country) {
    return `${city}, ${country.toUpperCase()}`
  }

  return parts.slice(0, 2).join(', ')
}

function loadSavedWeatherLocation() {
  if (typeof window === 'undefined') {
    return ''
  }

  try {
    return String(window.localStorage.getItem(WEATHER_LOCATION_STORAGE_KEY) ?? '').trim()
  } catch {
    return ''
  }
}

export function getSavedWeatherLocation() {
  return loadSavedWeatherLocation()
}

export function saveWeatherLocation(locationName) {
  if (typeof window === 'undefined') {
    return
  }

  const normalizedLocation = String(locationName ?? '').replace(/\s+/g, ' ').trim()

  try {
    if (normalizedLocation) {
      window.localStorage.setItem(WEATHER_LOCATION_STORAGE_KEY, normalizedLocation)
    } else {
      window.localStorage.removeItem(WEATHER_LOCATION_STORAGE_KEY)
    }
  } catch {
    // Weather location is a local convenience preference; ignore storage failures.
  }
}

function isFreshCache(cacheEntry, locationKey) {
  if (!cacheEntry?.fetchedAt) {
    return false
  }

  const cacheLocationKey =
    cacheEntry.locationKey ?? normalizeLocationKey(cacheEntry.weather?.location)

  return (
    cacheLocationKey === locationKey &&
    Date.now() - new Date(cacheEntry.fetchedAt).getTime() < CACHE_MAX_AGE_MS
  )
}

function formatGeocodedLocation(result) {
  const city = String(result.name ?? '').trim()
  const admin = String(result.admin1 ?? '').trim()
  const countryCode = String(result.country_code ?? '').trim().toUpperCase()
  const stateAbbreviation = US_STATE_ABBREVIATIONS[admin]

  if (city && countryCode === 'US' && stateAbbreviation) {
    return formatWeatherLocationLabel(`${city}, ${stateAbbreviation}`)
  }

  if (city && countryCode === 'US') {
    return city
  }

  if (city && countryCode) {
    return formatWeatherLocationLabel(`${city}, ${countryCode}`)
  }

  return formatWeatherLocationLabel([city, admin].filter(Boolean).join(', '))
}

async function resolveCoordinates(locationName) {
  const requestedLocation = String(locationName || loadSavedWeatherLocation() || FALLBACK_LOCATION.label)
    .replace(/\s+/g, ' ')
    .trim()
  const requestedLocationKey = normalizeLocationKey(requestedLocation)

  if (!requestedLocation || requestedLocationKey === FALLBACK_LOCATION.locationKey) {
    return {
      ...FALLBACK_LOCATION,
      usedFallbackLocation: false,
      locationKey: FALLBACK_LOCATION.locationKey,
    }
  }

  const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.searchParams.set('name', requestedLocation)
  url.searchParams.set('count', '1')
  url.searchParams.set('language', 'en')
  url.searchParams.set('format', 'json')

  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(`Weather location lookup failed with ${response.status}`)
  }

  const payload = await response.json()
  const result = Array.isArray(payload.results) ? payload.results[0] : null

  if (!result || !Number.isFinite(result.latitude) || !Number.isFinite(result.longitude)) {
    throw new Error(`Weather location not found: ${requestedLocation}`)
  }

  return {
    latitude: result.latitude,
    longitude: result.longitude,
    label: formatGeocodedLocation(result) || requestedLocation,
    usedFallbackLocation: false,
    locationKey: requestedLocationKey,
  }
}

async function fetchWeatherForLocation(location) {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude', String(location.latitude))
  url.searchParams.set('longitude', String(location.longitude))
  url.searchParams.set('current', 'temperature_2m,weather_code')
  url.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min')
  url.searchParams.set('temperature_unit', 'fahrenheit')
  url.searchParams.set('timezone', 'auto')
  url.searchParams.set('forecast_days', '1')

  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(`Weather request failed with ${response.status}`)
  }

  const payload = await response.json()
  const current = payload.current
  const daily = payload.daily

  if (!current || !daily?.temperature_2m_max?.length || !daily?.temperature_2m_min?.length) {
    throw new Error('Weather response was incomplete')
  }

  const weatherCodeInfo = getWeatherCodeInfo(current.weather_code)

  return {
    weather: {
      location: location.label,
      temperature: Math.round(current.temperature_2m),
      condition: weatherCodeInfo.label,
      high: Math.round(daily.temperature_2m_max[0]),
      low: Math.round(daily.temperature_2m_min[0]),
      accent: weatherCodeInfo.accent,
      isFallbackLocation: location.usedFallbackLocation,
    },
    fetchedAt: new Date().toISOString(),
    isLive: true,
    locationKey: location.locationKey,
  }
}

export async function getWeatherSnapshot({ forceRefresh = false, fallbackWeather, locationName = '' }) {
  const cachedWeather = loadWeatherCache()
  const requestedLocation = String(locationName || loadSavedWeatherLocation() || FALLBACK_LOCATION.label)
    .replace(/\s+/g, ' ')
    .trim()
  const locationKey = normalizeLocationKey(requestedLocation)

  if (!forceRefresh && isFreshCache(cachedWeather, locationKey)) {
    return {
      weather: cachedWeather.weather,
      fetchedAt: cachedWeather.fetchedAt,
      isLive: true,
      isCached: true,
      error: '',
    }
  }

  try {
    const location = await resolveCoordinates(requestedLocation)
    const weatherSnapshot = await fetchWeatherForLocation(location)

    saveWeatherCache(weatherSnapshot)

    return {
      weather: weatherSnapshot.weather,
      fetchedAt: weatherSnapshot.fetchedAt,
      isLive: true,
      isCached: false,
      error: '',
    }
  } catch (error) {
    return {
      weather: cachedWeather?.weather ?? fallbackWeather,
      fetchedAt: cachedWeather?.fetchedAt ?? null,
      isLive: Boolean(cachedWeather?.weather),
      isCached: false,
      error:
        error instanceof Error
          ? error.message
          : 'Unable to load live weather right now.',
    }
  }
}
