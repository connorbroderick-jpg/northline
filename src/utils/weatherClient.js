import { loadWeatherCache, saveWeatherCache } from './dashboardStorage.js'

const CACHE_MAX_AGE_MS = 30 * 60 * 1000
const WEATHER_CACHE_VERSION = 2
const WEATHER_TIMEZONE = 'America/New_York'
const WEATHER_LOCATION_STORAGE_KEY = 'signal-weather-location-v1'
const FALLBACK_LOCATION = {
  latitude: 43.2081,
  longitude: -71.5376,
  label: 'Concord, NH',
  locationKey: 'concord nh',
  requestedLocationString: 'Concord, NH',
  resolvedName: 'Concord',
  resolvedAdmin1: 'New Hampshire',
  resolvedCountry: 'United States',
  timezone: WEATHER_TIMEZONE,
}
const HOURS_IN_OUTLOOK = 24
const MIN_HOURLY_OUTLOOK = 12
const DAILY_OUTLOOK_DAYS = 7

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

function isFiniteNumber(value) {
  return Number.isFinite(Number(value))
}

function roundOptional(value) {
  return isFiniteNumber(value) ? Math.round(Number(value)) : undefined
}

function parseWeatherLocalDate(value) {
  if (!value) {
    return null
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }

  const text = String(value).trim()
  const localDateTime = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})T(\d{1,2}):(\d{2})(?::(\d{2}))?$/)

  if (localDateTime) {
    const date = new Date(
      Number(localDateTime[1]),
      Number(localDateTime[2]) - 1,
      Number(localDateTime[3]),
      Number(localDateTime[4]),
      Number(localDateTime[5]),
      Number(localDateTime[6] ?? 0),
    )

    return Number.isNaN(date.getTime()) ? null : date
  }

  const dateOnly = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)

  if (dateOnly) {
    const date = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    return Number.isNaN(date.getTime()) ? null : date
  }

  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date
}

function withDefined(values) {
  return Object.entries(values).reduce((result, [key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      result[key] = value
    }

    return result
  }, {})
}

function getPrecipitationType({ weatherCode, rain, showers, snowfall, precipitation }) {
  const weatherCodeInfo = getWeatherCodeInfo(weatherCode)
  const condition = weatherCodeInfo.label.toLowerCase()

  if (/thunder|storm/.test(condition)) {
    return 'storm'
  }

  if (/snow|ice|freezing/.test(condition) || Number(snowfall) > 0) {
    return 'snow'
  }

  if (/rain|drizzle|shower/.test(condition) || Number(rain) > 0 || Number(showers) > 0) {
    return 'rain'
  }

  if (Number(precipitation) > 0) {
    return 'precipitation'
  }

  return undefined
}

function formatLocalHour(value) {
  if (!value) {
    return ''
  }

  const normalizedValue = String(value).includes('T') ? value : `${value}T00:00`
  const date = parseWeatherLocalDate(normalizedValue)

  if (!date || Number.isNaN(date.getTime())) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
  }).format(date)
}

function formatLocalDateLabel(value, index) {
  const date = parseWeatherLocalDate(`${value}T00:00`)

  if (!date || Number.isNaN(date.getTime())) {
    return value || ''
  }

  if (index === 0) {
    return 'Today'
  }

  if (index === 1) {
    return 'Tomorrow'
  }

  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
  }).format(date)
}

function buildDailySummary(day) {
  const parts = [
    day.condition,
    day.precipitationChance !== undefined
      ? `${day.precipitationChance}% ${day.precipitationType || 'precip'}`
      : '',
    day.windSpeed !== undefined && day.windSpeed >= 20 ? `${day.windSpeed} mph wind` : '',
  ].filter(Boolean)

  return parts.join(' · ')
}

function getRainLabel(precipitationChance) {
  const chance = Number(precipitationChance)

  if (!Number.isFinite(chance) || chance < 25) {
    return ''
  }

  return chance >= 50 ? 'rain likely' : 'rain possible'
}

function getForecastFlags(entry = {}) {
  const flags = new Set()
  const condition = String(entry.condition ?? '').toLowerCase()
  const precipitationType = String(entry.precipitationType ?? '').toLowerCase()
  const precipitationChance = Number(entry.precipitationChance)
  const windSpeed = Number(entry.windSpeed)
  const high = Number(entry.high ?? entry.temperature)
  const low = Number(entry.low ?? entry.temperature)
  const temperature = Number(entry.temperature ?? entry.high)
  const badPrecip =
    Number.isFinite(precipitationChance) && precipitationChance >= 50
  const snowOrIce = /snow|ice|freezing/.test(`${condition} ${precipitationType}`)
  const storm = /thunder|storm/.test(`${condition} ${precipitationType}`)
  const highWind = Number.isFinite(windSpeed) && windSpeed >= 20
  const veryHot =
    Number.isFinite(high) ? high >= 90 : Number.isFinite(temperature) && temperature >= 90
  const veryCold =
    Number.isFinite(low) ? low <= 20 : Number.isFinite(temperature) && temperature <= 20

  if (badPrecip) {
    flags.add('rain_likely')
  } else if (Number.isFinite(precipitationChance) && precipitationChance >= 25 && precipitationChance < 50) {
    flags.add('rain_possible')
  }

  if (snowOrIce) {
    flags.add('snow_or_ice')
  }

  if (highWind) {
    flags.add('high_wind')
  }

  if (veryHot) {
    flags.add('very_hot')
  }

  if (veryCold) {
    flags.add('very_cold')
  }

  if (storm || highWind || snowOrIce || badPrecip) {
    flags.add('travel_caution')
  }

  const outdoorBad =
    flags.has('rain_likely') ||
    flags.has('snow_or_ice') ||
    flags.has('high_wind') ||
    flags.has('very_hot') ||
    flags.has('very_cold') ||
    storm

  if (outdoorBad) {
    flags.add('outdoor_bad')
  } else if (
    Number.isFinite(temperature) &&
    temperature >= 50 &&
    temperature <= 82 &&
    (!Number.isFinite(precipitationChance) || precipitationChance < 30) &&
    (!Number.isFinite(windSpeed) || windSpeed < 15)
  ) {
    flags.add('outdoor_good')
  }

  return [...flags]
}

function mergeImpactFlags(entries) {
  const flags = new Set()

  entries.forEach((entry) => {
    getForecastFlags(entry).forEach((flag) => flags.add(flag))
  })

  return [...flags]
}

function buildWeatherImpacts({ current, hourly, daily }) {
  const todayDate = daily[0]?.date
  const todayHourly = todayDate
    ? hourly.filter((entry) => String(entry.time ?? '').startsWith(todayDate))
    : hourly.slice(0, MIN_HOURLY_OUTLOOK)

  return {
    today: mergeImpactFlags([current, ...todayHourly, daily[0]].filter(Boolean)),
    next24Hours: mergeImpactFlags([current, ...hourly.slice(0, HOURS_IN_OUTLOOK)].filter(Boolean)),
    next7Days: mergeImpactFlags(daily.slice(0, DAILY_OUTLOOK_DAYS)),
  }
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
    cacheEntry.version === WEATHER_CACHE_VERSION &&
    cacheLocationKey === locationKey &&
    Date.now() - new Date(cacheEntry.fetchedAt).getTime() < CACHE_MAX_AGE_MS
  )
}

function getCacheAgeMinutes(cacheEntry) {
  const fetchedAt = cacheEntry?.fetchedAt ? new Date(cacheEntry.fetchedAt) : null

  if (!fetchedAt || Number.isNaN(fetchedAt.getTime())) {
    return null
  }

  return Math.max(0, Math.round((Date.now() - fetchedAt.getTime()) / 60000))
}

function withWeatherCacheDiagnostic(weather, { cacheHit, cacheAgeMinutes, fetchedAt }) {
  const staleWeatherWarning =
    Number.isFinite(cacheAgeMinutes) && cacheAgeMinutes * 60 * 1000 > CACHE_MAX_AGE_MS

  return {
    ...weather,
    diagnostics: {
      ...(weather?.diagnostics ?? {}),
      cacheHit,
      cacheAgeMinutes,
      snapshotGeneratedAt: weather?.diagnostics?.snapshotGeneratedAt ?? weather?.generatedAt ?? fetchedAt ?? null,
      staleWeatherWarning,
      weatherLocationDiagnostic: {
        ...(weather?.diagnostics?.weatherLocationDiagnostic ?? {}),
        snapshotGeneratedAt: weather?.diagnostics?.snapshotGeneratedAt ?? weather?.generatedAt ?? fetchedAt ?? null,
        cacheHit,
        cacheAgeMinutes,
      },
    },
  }
}

function getWeatherLocalDateKey(value) {
  return String(value ?? '').slice(0, 10)
}

function getWeatherLocalHourNumber(value) {
  const match = String(value ?? '').match(/T(\d{1,2}):/)
  return match ? Number(match[1]) : null
}

function getDailyRainLabel(precipitationChance) {
  const label = getRainLabel(precipitationChance)
  return label ? label.replace(/^r/, 'R') : ''
}

function getOutlierReason(day) {
  const high = Number(day.high)
  const low = Number(day.low)
  const windSpeed = Number(day.windSpeed)
  const displayedProbability = Number(day.displayedPrecipProbability ?? day.precipitationChance)
  const condition = String(day.condition ?? '').toLowerCase()

  if (/\b(thunder|storm)\b/.test(condition)) {
    return 'Storms'
  }

  if (Number.isFinite(displayedProbability) && displayedProbability >= 50) {
    return 'Rain likely'
  }

  if (Number.isFinite(high) && high >= 90) {
    return 'Hot'
  }

  if (Number.isFinite(low) && low <= 20) {
    return 'Cold'
  }

  if (Number.isFinite(windSpeed) && windSpeed >= 20) {
    return 'Windy'
  }

  if (Number.isFinite(high) && Number.isFinite(low) && high - low >= 28) {
    return 'Large temperature swing'
  }

  if (Number.isFinite(displayedProbability) && displayedProbability >= 25) {
    return 'Rain possible'
  }

  return ''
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

function getCachedResolvedLocation(cacheEntry, requestedLocation, locationKey) {
  const diagnostic = cacheEntry?.weather?.diagnostics?.weatherLocationDiagnostic ?? {}
  const latitude = Number(cacheEntry?.location?.latitude ?? diagnostic.latitude)
  const longitude = Number(cacheEntry?.location?.longitude ?? diagnostic.longitude)
  const cacheLocationKey = cacheEntry?.locationKey ?? normalizeLocationKey(cacheEntry?.weather?.location)

  if (
    cacheEntry?.version !== WEATHER_CACHE_VERSION ||
    cacheLocationKey !== locationKey ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return null
  }

  return {
    latitude,
    longitude,
    label: cacheEntry?.weather?.location || formatWeatherLocationLabel(requestedLocation) || requestedLocation,
    usedFallbackLocation: false,
    locationKey,
    requestedLocationString: requestedLocation,
    resolvedName: diagnostic.resolvedName ?? cacheEntry?.location?.resolvedName ?? '',
    resolvedAdmin1: diagnostic.resolvedAdmin1 ?? cacheEntry?.location?.resolvedAdmin1 ?? '',
    resolvedCountry: diagnostic.resolvedCountry ?? cacheEntry?.location?.resolvedCountry ?? '',
    timezone: diagnostic.timezone ?? cacheEntry?.location?.timezone ?? WEATHER_TIMEZONE,
  }
}

async function resolveCoordinates(locationName) {
  const requestedLocation = String(locationName || loadSavedWeatherLocation() || FALLBACK_LOCATION.label)
    .replace(/\s+/g, ' ')
    .trim()
  const requestedLocationKey = normalizeLocationKey(requestedLocation)

  if (!requestedLocation || requestedLocationKey === FALLBACK_LOCATION.locationKey) {
    return {
      ...FALLBACK_LOCATION,
      requestedLocationString: requestedLocation || FALLBACK_LOCATION.label,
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
    requestedLocationString: requestedLocation,
    resolvedName: String(result.name ?? '').trim(),
    resolvedAdmin1: String(result.admin1 ?? '').trim(),
    resolvedCountry: String(result.country ?? result.country_code ?? '').trim(),
    timezone: String(result.timezone ?? WEATHER_TIMEZONE).trim() || WEATHER_TIMEZONE,
  }
}

async function fetchWeatherForLocation(location) {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude', String(location.latitude))
  url.searchParams.set('longitude', String(location.longitude))
  url.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,cloud_cover',
  )
  url.searchParams.set(
    'hourly',
    [
      'temperature_2m',
      'apparent_temperature',
      'relative_humidity_2m',
      'cloud_cover',
      'precipitation_probability',
      'precipitation',
      'rain',
      'showers',
      'snowfall',
      'weather_code',
      'wind_speed_10m',
    ].join(','),
  )
  url.searchParams.set(
    'daily',
    [
      'weather_code',
      'temperature_2m_max',
      'temperature_2m_min',
      'precipitation_probability_max',
      'precipitation_sum',
      'rain_sum',
      'snowfall_sum',
      'wind_speed_10m_max',
    ].join(','),
  )
  url.searchParams.set('temperature_unit', 'fahrenheit')
  url.searchParams.set('wind_speed_unit', 'mph')
  const timezoneParam = location.timezone || WEATHER_TIMEZONE
  url.searchParams.set('timezone', timezoneParam)
  url.searchParams.set('forecast_days', String(DAILY_OUTLOOK_DAYS))
  const weatherRequestUrl = url.toString()

  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(`Weather request failed with ${response.status}`)
  }

  const payload = await response.json()
  const current = payload.current
  const daily = payload.daily
  const hourly = payload.hourly

  if (!current || !daily?.temperature_2m_max?.length || !daily?.temperature_2m_min?.length) {
    throw new Error('Weather response was incomplete')
  }

  const weatherCodeInfo = getWeatherCodeInfo(current.weather_code)
  const currentTime = current.time ? parseWeatherLocalDate(current.time)?.getTime() : Date.now()
  const hourlyTimes = Array.isArray(hourly?.time) ? hourly.time : []
  const nextHourlyStartIndex = hourlyTimes.findIndex((time) => {
    const parsedTime = parseWeatherLocalDate(time)?.getTime()

    return Number.isFinite(parsedTime) && parsedTime >= currentTime
  })
  const safeHourlyStartIndex = Math.max(0, nextHourlyStartIndex)
  const allHourly = hourlyTimes
    .map((time, index) => {
      const hourlyCodeInfo = getWeatherCodeInfo(hourly.weather_code?.[index])
      const precipitationType = getPrecipitationType({
        weatherCode: hourly.weather_code?.[index],
        rain: hourly.rain?.[index],
        showers: hourly.showers?.[index],
        snowfall: hourly.snowfall?.[index],
        precipitation: hourly.precipitation?.[index],
      })

      return withDefined({
        time,
        timeLocal: formatLocalHour(time),
        condition: hourlyCodeInfo.label,
        temperature: roundOptional(hourly.temperature_2m?.[index]),
        precipitationChance: roundOptional(hourly.precipitation_probability?.[index]),
        precipitationProbabilityRaw: hourly.precipitation_probability?.[index],
        precipitationAmountRaw: hourly.precipitation?.[index],
        precipitationType,
        windSpeed: roundOptional(hourly.wind_speed_10m?.[index]),
        feelsLike: roundOptional(hourly.apparent_temperature?.[index]),
        humidity: roundOptional(hourly.relative_humidity_2m?.[index]),
        cloudCover: roundOptional(hourly.cloud_cover?.[index]),
      })
    })
  const hourlyOutlook = allHourly.slice(safeHourlyStartIndex, safeHourlyStartIndex + HOURS_IN_OUTLOOK)
  const currentHourly =
    hourlyOutlook[0] ??
    (safeHourlyStartIndex >= 0
      ? withDefined({
          precipitationChance: roundOptional(hourly?.precipitation_probability?.[safeHourlyStartIndex]),
          precipitationType: getPrecipitationType({
            weatherCode: hourly?.weather_code?.[safeHourlyStartIndex],
            rain: hourly?.rain?.[safeHourlyStartIndex],
            showers: hourly?.showers?.[safeHourlyStartIndex],
            snowfall: hourly?.snowfall?.[safeHourlyStartIndex],
            precipitation: hourly?.precipitation?.[safeHourlyStartIndex],
          }),
        })
      : {})
  const dailyOutlook = (Array.isArray(daily.time) ? daily.time : [])
    .slice(0, DAILY_OUTLOOK_DAYS)
    .map((date, index) => {
      const dailyCodeInfo = getWeatherCodeInfo(daily.weather_code?.[index])
      const precipitationType = getPrecipitationType({
        weatherCode: daily.weather_code?.[index],
        rain: daily.rain_sum?.[index],
        snowfall: daily.snowfall_sum?.[index],
        precipitation: daily.precipitation_sum?.[index],
      })
      const dayHourly = allHourly.filter((entry) => getWeatherLocalDateKey(entry.time) === date)
      const activeHourly = dayHourly.filter((entry) => {
        const hour = getWeatherLocalHourNumber(entry.time)
        return Number.isFinite(hour) && hour >= 7 && hour <= 23
      })
      const hourlyProbabilitiesActiveHours = activeHourly
        .map((entry) => entry.precipitationProbabilityRaw ?? entry.precipitationChance)
        .filter((value) => Number.isFinite(Number(value)))
        .map((value) => Math.round(Number(value)))
      const allDayProbabilities = dayHourly
        .map((entry) => entry.precipitationProbabilityRaw ?? entry.precipitationChance)
        .filter((value) => Number.isFinite(Number(value)))
        .map((value) => Math.round(Number(value)))
      const maxHourlyProbabilityActiveHours = hourlyProbabilitiesActiveHours.length
        ? Math.max(...hourlyProbabilitiesActiveHours)
        : undefined
      const maxHourlyProbabilityAllDay = allDayProbabilities.length
        ? Math.max(...allDayProbabilities)
        : undefined
      const providerDailyProbabilityRaw = daily.precipitation_probability_max?.[index]
      const displayedProbability = maxHourlyProbabilityActiveHours ?? roundOptional(providerDailyProbabilityRaw)
      const day = withDefined({
        date,
        label: formatLocalDateLabel(date, index),
        condition: dailyCodeInfo.label,
        high: roundOptional(daily.temperature_2m_max?.[index]),
        low: roundOptional(daily.temperature_2m_min?.[index]),
        precipitationChance: displayedProbability,
        precipitationProbabilityRaw: displayedProbability,
        providerDailyProbabilityRaw,
        precipitationAmountRaw: daily.precipitation_sum?.[index],
        precipitationType,
        windSpeed: roundOptional(daily.wind_speed_10m_max?.[index]),
        hourlyProbabilitiesActiveHours,
        maxHourlyProbabilityActiveHours,
        maxHourlyProbabilityAllDay,
      })
      const reasonIncludedAsOutlier = getOutlierReason({
        ...day,
        displayedPrecipProbability: displayedProbability,
      })

      return withDefined({
        ...day,
        displayedPrecipProbability: displayedProbability,
        displayedRainLabel: getDailyRainLabel(displayedProbability),
        reasonIncludedAsOutlier,
        summary: buildDailySummary(day),
      })
    })
  const updatedAt = new Date().toISOString()
  const currentSnapshot = withDefined({
    condition: weatherCodeInfo.label,
    temperature: roundOptional(current.temperature_2m),
    feelsLike: roundOptional(current.apparent_temperature),
    high: roundOptional(daily.temperature_2m_max[0]),
    low: roundOptional(daily.temperature_2m_min[0]),
    precipitationChance: currentHourly.precipitationChance,
    windSpeed: roundOptional(current.wind_speed_10m),
    humidity: roundOptional(current.relative_humidity_2m),
    cloudCover: roundOptional(current.cloud_cover),
  })
  const impacts = buildWeatherImpacts({
    current: currentSnapshot,
    hourly: hourlyOutlook,
    daily: dailyOutlook,
  })
  const diagnostics = {
    provider: 'Open-Meteo',
    source: 'open-meteo',
    location: location.label,
    snapshotGeneratedAt: updatedAt,
    sourceTimestamp: current.time ?? null,
    cacheHit: false,
    cacheAgeMinutes: 0,
    currentLocalTime: current.time ?? new Date().toLocaleString(),
    currentCondition: currentSnapshot.condition,
    currentTemp: currentSnapshot.temperature ?? null,
    hourlySampleFirst12: hourlyOutlook.slice(0, 12).map((entry) => ({
      localTime: entry.timeLocal ?? entry.time ?? '',
      temp: entry.temperature ?? null,
      condition: entry.condition ?? '',
      precipitationProbabilityRaw: entry.precipitationProbabilityRaw ?? null,
      precipitationAmountRaw: entry.precipitationAmountRaw ?? null,
      humidity: entry.humidity ?? null,
      cloudCover: entry.cloudCover ?? null,
    })),
    dailySampleNext7: dailyOutlook.slice(0, 7).map((entry) => ({
      localDate: entry.date ?? '',
      high: entry.high ?? null,
      low: entry.low ?? null,
      condition: entry.condition ?? '',
      providerDailyProbabilityRaw: entry.providerDailyProbabilityRaw ?? null,
      hourlyProbabilitiesActiveHours: entry.hourlyProbabilitiesActiveHours ?? [],
      maxHourlyProbabilityActiveHours: entry.maxHourlyProbabilityActiveHours ?? null,
      maxHourlyProbabilityAllDay: entry.maxHourlyProbabilityAllDay ?? null,
      precipitationProbabilityRaw: entry.providerDailyProbabilityRaw ?? null,
      precipitationAmountRaw: entry.precipitationAmountRaw ?? null,
      displayedProbability: entry.displayedPrecipProbability ?? null,
      displayedPrecipProbability: entry.displayedPrecipProbability ?? null,
      displayedRainLabel: entry.displayedRainLabel ?? '',
      reasonIncludedAsOutlier: entry.reasonIncludedAsOutlier ?? '',
      reasonIncludedAsNotable: entry.reasonIncludedAsOutlier ?? '',
    })),
    fieldMapping: {
      precipitationProbability: {
        hourly: 'hourly.precipitation_probability',
        daily: 'daily.precipitation_probability_max (provider max; diagnostic only)',
        displayedDaily: 'max hourly.precipitation_probability during 7 AM-11 PM local active hours',
        current: 'nearest hourly.precipitation_probability',
      },
      precipitationAmount: {
        hourly: 'hourly.precipitation',
        daily: 'daily.precipitation_sum',
      },
      condition: {
        current: 'current.weather_code',
        hourly: 'hourly.weather_code',
        daily: 'daily.weather_code',
      },
    },
    weatherLocationDiagnostic: {
      requestedLocationString: location.requestedLocationString ?? location.label ?? '',
      resolvedName: location.resolvedName ?? location.label ?? '',
      resolvedAdmin1: location.resolvedAdmin1 ?? '',
      resolvedCountry: location.resolvedCountry ?? '',
      latitude: location.latitude,
      longitude: location.longitude,
      timezone: timezoneParam,
      weatherRequestUrl,
      timezoneParam,
      currentWeatherLocalTime: current.time ?? null,
      snapshotGeneratedAt: updatedAt,
      cacheHit: false,
      cacheAgeMinutes: 0,
    },
    staleWeatherWarning: false,
  }

  return {
    weather: {
      location: location.label,
      updatedAt,
      source: 'Open-Meteo',
      provider: 'Open-Meteo',
      generatedAt: updatedAt,
      sourceTimestamp: current.time ?? null,
      current: currentSnapshot,
      hourly: hourlyOutlook,
      hourlyAll: allHourly,
      daily: dailyOutlook,
      impacts,
      temperature: currentSnapshot.temperature,
      condition: currentSnapshot.condition,
      feelsLike: currentSnapshot.feelsLike,
      high: currentSnapshot.high,
      low: currentSnapshot.low,
      precipitationChance: currentSnapshot.precipitationChance,
      windSpeed: currentSnapshot.windSpeed,
      humidity: currentSnapshot.humidity,
      cloudCover: currentSnapshot.cloudCover,
      accent: weatherCodeInfo.accent,
      isFallbackLocation: location.usedFallbackLocation,
      diagnostics,
    },
    fetchedAt: updatedAt,
    isLive: true,
    locationKey: location.locationKey,
    location,
    version: WEATHER_CACHE_VERSION,
  }
}

export async function getWeatherSnapshot({ forceRefresh = false, fallbackWeather, locationName = '' }) {
  const cachedWeather = loadWeatherCache()
  const requestedLocation = String(locationName || loadSavedWeatherLocation() || FALLBACK_LOCATION.label)
    .replace(/\s+/g, ' ')
    .trim()
  const locationKey = normalizeLocationKey(requestedLocation)

  if (!forceRefresh && isFreshCache(cachedWeather, locationKey)) {
    const cacheAgeMinutes = getCacheAgeMinutes(cachedWeather)

    return {
      weather: withWeatherCacheDiagnostic(cachedWeather.weather, {
        cacheHit: true,
        cacheAgeMinutes,
        fetchedAt: cachedWeather.fetchedAt,
      }),
      fetchedAt: cachedWeather.fetchedAt,
      isLive: true,
      isCached: true,
      error: '',
      cacheAgeMinutes,
    }
  }

  try {
    const location = getCachedResolvedLocation(cachedWeather, requestedLocation, locationKey) ??
      await resolveCoordinates(requestedLocation)
    const weatherSnapshot = await fetchWeatherForLocation(location)

    saveWeatherCache(weatherSnapshot)

    return {
      weather: withWeatherCacheDiagnostic(weatherSnapshot.weather, {
        cacheHit: false,
        cacheAgeMinutes: 0,
        fetchedAt: weatherSnapshot.fetchedAt,
      }),
      fetchedAt: weatherSnapshot.fetchedAt,
      isLive: true,
      isCached: false,
      error: '',
      cacheAgeMinutes: 0,
    }
  } catch (error) {
    const cacheAgeMinutes = getCacheAgeMinutes(cachedWeather)

    return {
      weather: cachedWeather?.weather
        ? withWeatherCacheDiagnostic(cachedWeather.weather, {
            cacheHit: true,
            cacheAgeMinutes,
            fetchedAt: cachedWeather.fetchedAt,
          })
        : fallbackWeather,
      fetchedAt: cachedWeather?.fetchedAt ?? null,
      isLive: Boolean(cachedWeather?.weather),
      isCached: Boolean(cachedWeather?.weather),
      error:
        error instanceof Error
          ? error.message
          : 'Unable to load live weather right now.',
      cacheAgeMinutes,
    }
  }
}
