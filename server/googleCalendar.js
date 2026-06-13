import { getGoogleAccessToken } from './googleAuth.js'
import { getEnvLoadStatus } from './loadEnv.js'
import { getNorthlineUserDataDirectory, resolveRuntimeConfigPath } from './runtimePaths.js'

const GOOGLE_CALENDAR_EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars'
const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly'
const MIN_FREE_BLOCK_MINUTES = 30
const LOOKAHEAD_DAYS = 7
const WAKING_DAY_START_HOUR = 7
const WAKING_DAY_END_HOUR = 23
const FALLBACK_EVENT_DURATION_MINUTES = 60

function startOfLocalDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addDays(date, days) {
  const nextDate = new Date(date)
  nextDate.setDate(nextDate.getDate() + days)
  return nextDate
}

function getSnapshotWindow(now = new Date()) {
  const todayStart = startOfLocalDay(now)
  const tomorrowStart = addDays(todayStart, 1)
  const dayAfterTomorrowStart = addDays(todayStart, 2)
  const lookaheadEnd = addDays(todayStart, LOOKAHEAD_DAYS + 1)

  return {
    todayStart,
    tomorrowStart,
    dayAfterTomorrowStart,
    lookaheadEnd,
    timeMin: todayStart.toISOString(),
    timeMax: lookaheadEnd.toISOString(),
  }
}

function getWakingWindow(todayStart) {
  const start = new Date(todayStart)
  const end = new Date(todayStart)

  start.setHours(WAKING_DAY_START_HOUR, 0, 0, 0)
  end.setHours(WAKING_DAY_END_HOUR, 0, 0, 0)

  return { start, end }
}

function parseCalendarDateTime(value) {
  if (!value) {
    return null
  }

  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? null : date
}

function parseAllDayDate(value, isEndDate = false) {
  if (!value) {
    return null
  }

  const dateParts = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)

  if (!dateParts) {
    return parseCalendarDateTime(value)
  }

  const date = new Date(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3]))

  if (isEndDate) {
    date.setMilliseconds(date.getMilliseconds() - 1)
  }

  return date
}

function normalizeCalendarEvent(event) {
  const isAllDay = Boolean(event.start?.date) && !event.start?.dateTime
  const startDate = isAllDay
    ? parseAllDayDate(event.start?.date)
    : parseCalendarDateTime(event.start?.dateTime)
  const endDate = isAllDay
    ? parseAllDayDate(event.end?.date, true)
    : parseCalendarDateTime(event.end?.dateTime)

  return {
    id: String(event.id ?? event.iCalUID ?? `calendar-event-${Date.now()}`),
    title: event.summary || 'Untitled event',
    start: startDate?.toISOString() ?? null,
    end: endDate?.toISOString() ?? null,
    isAllDay,
    location: event.location || '',
    description: event.description || '',
    htmlLink: event.htmlLink || '',
    source: 'Google Calendar',
    transparency: event.transparency || '',
  }
}

function formatTime(date) {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function getRecommendedUse(durationMinutes) {
  if (durationMinutes >= 120) {
    return 'Deep project work'
  }

  if (durationMinutes >= 75) {
    return 'Study or workout window'
  }

  if (durationMinutes >= 45) {
    return 'Focused task block'
  }

  return 'Admin reset'
}

function normalizeFreeBlock(start, end, index) {
  const durationMinutes = Math.floor((end.getTime() - start.getTime()) / 60000)

  return {
    id: `calendar-free-${index + 1}-${start.getTime()}`,
    start: start.toISOString(),
    end: end.toISOString(),
    durationMinutes,
    label: `${formatTime(start)} - ${formatTime(end)}`,
    recommendedUse: getRecommendedUse(durationMinutes),
  }
}

function getEventBusyEnd(event, start) {
  const end = parseCalendarDateTime(event.end)

  if (end) {
    return {
      end,
      usedFallbackEnd: false,
    }
  }

  return {
    end: new Date(start.getTime() + FALLBACK_EVENT_DURATION_MINUTES * 60 * 1000),
    usedFallbackEnd: true,
  }
}

function computeFreeBlocks(events, now = new Date()) {
  const todayStart = startOfLocalDay(now)
  const { start: wakingStart, end: wakingEnd } = getWakingWindow(todayStart)
  const busyBlocks = events
    .filter((event) => {
      if (!event.start || event.transparency === 'transparent') {
        return false
      }

      if (!event.isAllDay) {
        return true
      }

      return event.transparency === 'opaque'
    })
    .map((event) => {
      const start = parseCalendarDateTime(event.start)
      const { end, usedFallbackEnd } = start
        ? getEventBusyEnd(event, start)
        : { end: null, usedFallbackEnd: false }

      return {
        start,
        end,
        usedFallbackEnd,
      }
    })
    .filter((block) => block.start && block.end)
    .filter((block) => block.end > wakingStart && block.start < wakingEnd)
    .map((block) => ({
      start: new Date(Math.max(block.start.getTime(), wakingStart.getTime())),
      end: new Date(Math.min(block.end.getTime(), wakingEnd.getTime())),
    }))
    .filter((block) => block.end > block.start)
    .sort((left, right) => left.start.getTime() - right.start.getTime())

  const mergedBusyBlocks = []

  for (const block of busyBlocks) {
    const lastBlock = mergedBusyBlocks.at(-1)

    if (lastBlock && block.start <= lastBlock.end) {
      lastBlock.end = new Date(Math.max(lastBlock.end.getTime(), block.end.getTime()))
    } else {
      mergedBusyBlocks.push({ ...block })
    }
  }

  const freeBlocks = []
  let cursor = new Date(Math.max(now.getTime(), wakingStart.getTime()))

  if (cursor >= wakingEnd) {
    return []
  }

  for (const block of mergedBusyBlocks) {
    if (block.end <= cursor) {
      continue
    }

    if (block.start > cursor) {
      const durationMinutes = Math.floor((block.start.getTime() - cursor.getTime()) / 60000)

      if (durationMinutes >= MIN_FREE_BLOCK_MINUTES) {
        freeBlocks.push(normalizeFreeBlock(cursor, block.start, freeBlocks.length))
      }
    }

    cursor = new Date(Math.max(cursor.getTime(), block.end.getTime()))
  }

  if (wakingEnd > cursor) {
    const durationMinutes = Math.floor((wakingEnd.getTime() - cursor.getTime()) / 60000)

    if (durationMinutes >= MIN_FREE_BLOCK_MINUTES) {
      freeBlocks.push(normalizeFreeBlock(cursor, wakingEnd, freeBlocks.length))
    }
  }

  return freeBlocks
}

function buildMockCalendarEvents(now = new Date()) {
  const todayStart = startOfLocalDay(now)
  const tomorrowStart = addDays(todayStart, 1)
  const laterThisWeek = addDays(todayStart, 4)
  const busiestMockDay = addDays(todayStart, 5)
  const makeDate = (baseDate, hour, minute = 0) => {
    const date = new Date(baseDate)
    date.setHours(hour, minute, 0, 0)
    return date
  }

  return [
    {
      id: 'mock-calendar-class',
      title: 'Algorithms lecture',
      start: makeDate(todayStart, 9, 30).toISOString(),
      end: makeDate(todayStart, 10, 50).toISOString(),
      isAllDay: false,
      location: 'Engineering 101',
      description: 'Regular class meeting.',
      source: 'Google Calendar',
    },
    {
      id: 'mock-calendar-office-hours',
      title: 'Advisor office hours',
      start: makeDate(todayStart, 13).toISOString(),
      end: makeDate(todayStart, 13, 45).toISOString(),
      isAllDay: false,
      location: 'Campus center',
      description: 'Bring one question about the week.',
      source: 'Google Calendar',
    },
    {
      id: 'mock-calendar-team-sync',
      title: 'Project sync',
      start: makeDate(todayStart, 16).toISOString(),
      end: makeDate(todayStart, 16, 30).toISOString(),
      isAllDay: false,
      location: '',
      description: 'Short check-in.',
      source: 'Google Calendar',
    },
    {
      id: 'mock-calendar-tomorrow-lab',
      title: 'Lab section',
      start: makeDate(tomorrowStart, 11).toISOString(),
      end: makeDate(tomorrowStart, 12, 30).toISOString(),
      isAllDay: false,
      location: 'Science Center',
      description: '',
      source: 'Google Calendar',
    },
    {
      id: 'mock-calendar-tomorrow-review',
      title: 'Exam review session',
      start: makeDate(tomorrowStart, 15).toISOString(),
      end: makeDate(tomorrowStart, 16).toISOString(),
      isAllDay: false,
      location: '',
      description: 'Optional but useful.',
      source: 'Google Calendar',
    },
    {
      id: 'mock-calendar-career-chat',
      title: 'Career coffee chat',
      start: makeDate(laterThisWeek, 14).toISOString(),
      end: makeDate(laterThisWeek, 14, 45).toISOString(),
      isAllDay: false,
      location: 'Downtown cafe',
      description: 'Bring two questions and a quick intro.',
      source: 'Google Calendar',
    },
    {
      id: 'mock-calendar-busy-lecture',
      title: 'Guest lecture',
      start: makeDate(busiestMockDay, 10).toISOString(),
      end: makeDate(busiestMockDay, 11).toISOString(),
      isAllDay: false,
      location: '',
      description: '',
      source: 'Google Calendar',
    },
    {
      id: 'mock-calendar-busy-lab',
      title: 'Research lab block',
      start: makeDate(busiestMockDay, 12).toISOString(),
      end: makeDate(busiestMockDay, 14).toISOString(),
      isAllDay: false,
      location: 'Lab',
      description: '',
      source: 'Google Calendar',
    },
    {
      id: 'mock-calendar-busy-dinner',
      title: 'Mentor dinner',
      start: makeDate(busiestMockDay, 18).toISOString(),
      end: makeDate(busiestMockDay, 19, 30).toISOString(),
      isAllDay: false,
      location: '',
      description: '',
      source: 'Google Calendar',
    },
  ]
}

function isMockSourceFallbackEnabled() {
  return ['1', 'true', 'yes', 'on'].includes(
    String(process.env.ENABLE_MOCK_SOURCE_FALLBACKS ?? '').toLowerCase(),
  )
}

function hasEnvValue(name) {
  return Boolean(String(process.env[name] ?? '').trim())
}

function getCalendarSourceMode(mode) {
  if (mode === 'live') {
    return 'live'
  }

  if (mode === 'mock') {
    return 'fixture'
  }

  if (mode === 'error') {
    return 'error'
  }

  return 'fallback'
}

function buildCalendarRuntimeDiagnostic({ mode, events }) {
  const envStatus = getEnvLoadStatus()
  const serviceAccountPath = resolveRuntimeConfigPath(
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH,
    'credentials',
  )
  const calendarIdConfigured = hasEnvValue('GOOGLE_CALENDAR_ID')
  const serviceAccountKeyPathConfigured = hasEnvValue('GOOGLE_SERVICE_ACCOUNT_KEY_PATH')
  const calendarSourceMode = getCalendarSourceMode(mode)

  return {
    backendEnvironment: {
      nodeEnv: process.env.NODE_ENV ?? '',
      cwd: process.cwd(),
      envPathChecked: envStatus.envPathChecked,
      envPathExists: envStatus.envPathExists,
      envLoaded: Boolean(envStatus.loaded),
      userDataDir: getNorthlineUserDataDirectory(),
      envError: envStatus.error ?? '',
    },
    runtimeConfigPath: serviceAccountPath,
    calendarConfigured: calendarIdConfigured && serviceAccountKeyPathConfigured,
    calendarIdConfigured,
    serviceAccountKeyPathConfigured,
    calendarSourceMode,
    rawEventCount: Array.isArray(events) ? events.length : 0,
    sampleEvents: (Array.isArray(events) ? events : []).slice(0, 8).map((event) => ({
      title: event.title ?? '',
      start: event.start ?? null,
      end: event.end ?? null,
      source: calendarSourceMode,
    })),
  }
}

async function fetchLiveCalendarEvents(calendarId, accessToken, now = new Date()) {
  const window = getSnapshotWindow(now)
  const url = new URL(
    `${GOOGLE_CALENDAR_EVENTS_URL}/${encodeURIComponent(calendarId)}/events`,
  )

  url.searchParams.set('timeMin', window.timeMin)
  url.searchParams.set('timeMax', window.timeMax)
  url.searchParams.set('singleEvents', 'true')
  url.searchParams.set('orderBy', 'startTime')
  url.searchParams.set('maxResults', '100')

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

  if (timeZone) {
    url.searchParams.set('timeZone', timeZone)
  }

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  })

  if (!response.ok) {
    throw new Error(`Google Calendar request failed with ${response.status}`)
  }

  const payload = await response.json()
  const items = Array.isArray(payload.items) ? payload.items : []

  return items
    .filter((event) => event.status !== 'cancelled')
    .map((event) => normalizeCalendarEvent(event))
}

function summarizeEvents(events, now = new Date()) {
  const { todayStart, tomorrowStart, dayAfterTomorrowStart, lookaheadEnd } =
    getSnapshotWindow(now)
  const eventsByDay = new Map()
  const datedEvents = events
    .map((event) => ({
      ...event,
      startDate: event.start ? new Date(event.start) : null,
    }))
    .filter((event) => event.startDate && !Number.isNaN(event.startDate.getTime()))
    .sort((left, right) => left.startDate.getTime() - right.startDate.getTime())

  for (const event of datedEvents) {
    const dayKey = startOfLocalDay(event.startDate).toISOString()
    const currentCount = eventsByDay.get(dayKey) ?? 0
    eventsByDay.set(dayKey, currentCount + 1)
  }

  const busiestDay = Array.from(eventsByDay.entries())
    .map(([date, eventCount]) => ({ date, eventCount }))
    .sort((left, right) => {
      if (right.eventCount !== left.eventCount) {
        return right.eventCount - left.eventCount
      }

      return new Date(left.date).getTime() - new Date(right.date).getTime()
    })[0] ?? null
  const nextEvent =
    datedEvents.find((event) => event.startDate >= now && event.startDate < lookaheadEnd) ?? null

  return {
    eventsToday: datedEvents.filter(
      (event) => event.startDate >= todayStart && event.startDate < tomorrowStart,
    ).length,
    eventsTomorrow: datedEvents.filter(
      (event) => event.startDate >= tomorrowStart && event.startDate < dayAfterTomorrowStart,
    ).length,
    eventsNext7Days: datedEvents.filter(
      (event) => event.startDate >= todayStart && event.startDate < lookaheadEnd,
    ).length,
    busiestDay,
    nextEvent: nextEvent
      ? {
          id: nextEvent.id,
          title: nextEvent.title,
          start: nextEvent.start,
          end: nextEvent.end,
          isAllDay: nextEvent.isAllDay,
          location: nextEvent.location,
        }
      : null,
  }
}

function buildCalendarSnapshot({ mode, events, syncedAt, message = '' }) {
  const now = new Date()
  const freeBlocksToday = mode === 'live' ? computeFreeBlocks(events, now) : []
  const summary = summarizeEvents(events, now)

  return {
    mode,
    events,
    freeBlocksToday,
    syncedAt,
    message,
    window: {
      startsAt: getSnapshotWindow(now).timeMin,
      endsAt: getSnapshotWindow(now).timeMax,
      freeBlockDayStartHour: WAKING_DAY_START_HOUR,
      freeBlockDayEndHour: WAKING_DAY_END_HOUR,
      minimumFreeBlockMinutes: MIN_FREE_BLOCK_MINUTES,
      lookaheadDays: LOOKAHEAD_DAYS,
    },
    summary: {
      ...summary,
      freeBlocksToday: freeBlocksToday.length,
      bestFreeBlockToday: freeBlocksToday
        .slice()
        .sort((left, right) => right.durationMinutes - left.durationMinutes)[0] ?? null,
    },
    runtimeDiagnostic: buildCalendarRuntimeDiagnostic({ mode, events }),
  }
}

function isMissingCredentialsError(error) {
  if (!(error instanceof Error)) {
    return false
  }

  return (
    error.message.includes('GOOGLE_SERVICE_ACCOUNT_KEY_PATH is not configured') ||
    error.message.includes('missing client_email or private_key') ||
    error.message.includes('ENOENT')
  )
}

export async function getGoogleCalendarSnapshot() {
  const calendarId = process.env.GOOGLE_CALENDAR_ID

  if (!calendarId || !process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH) {
    if (isMockSourceFallbackEnabled()) {
      return buildCalendarSnapshot({
        mode: 'mock',
        events: buildMockCalendarEvents(),
        syncedAt: new Date().toISOString(),
        message: 'Calendar is not configured; explicit mock source fallback is enabled',
      })
    }

    return buildCalendarSnapshot({
      mode: 'not_connected',
      events: [],
      syncedAt: new Date().toISOString(),
      message: !calendarId
        ? 'GOOGLE_CALENDAR_ID is not configured'
        : 'GOOGLE_SERVICE_ACCOUNT_KEY_PATH is not configured',
    })
  }

  try {
    const accessToken = await getGoogleAccessToken(GOOGLE_CALENDAR_SCOPE)
    const events = await fetchLiveCalendarEvents(calendarId, accessToken)

    return buildCalendarSnapshot({
      mode: 'live',
      events,
      syncedAt: new Date().toISOString(),
    })
  } catch (error) {
    if (isMissingCredentialsError(error)) {
      if (isMockSourceFallbackEnabled()) {
        return buildCalendarSnapshot({
          mode: 'mock',
          events: buildMockCalendarEvents(),
          syncedAt: new Date().toISOString(),
          message:
            error instanceof Error
              ? `${error.message}. Explicit mock source fallback is enabled.`
              : 'Google credentials are unavailable. Explicit mock source fallback is enabled.',
        })
      }

      return buildCalendarSnapshot({
        mode: 'not_connected',
        events: [],
        syncedAt: new Date().toISOString(),
        message:
          error instanceof Error
            ? error.message
            : 'Google credentials are unavailable.',
      })
    }

    return buildCalendarSnapshot({
      mode: 'error',
      events: [],
      syncedAt: new Date().toISOString(),
      message:
        error instanceof Error
          ? error.message
          : 'Unable to load Google Calendar events.',
    })
  }
}
