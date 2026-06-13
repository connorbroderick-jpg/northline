import { getBrownDiningSnapshot } from './brownDining.js'
import { getBrownEventsSnapshot } from './brownEvents.js'
import { getGoogleCalendarSnapshot } from './googleCalendar.js'
import { getGoogleSheetsSnapshot } from './googleSheets.js'
import { getTodoistTasksSnapshot } from './todoistTasks.js'
import { getWhoopConfiguration, getWhoopSnapshot } from './whoop.js'

const MAX_SAMPLE_COUNT = 5
const DAY_IN_MS = 24 * 60 * 60 * 1000
const SOURCE_STALE_MS = 6 * 60 * 60 * 1000
const WHOOP_STALE_MS = 24 * 60 * 60 * 1000
const WEATHER_STALE_MS = 2 * 60 * 60 * 1000
const WEATHER_HOURLY_COUNT = 24
const WEATHER_DAILY_COUNT = 7

const EXPECTED_SHEET_TABS = [
  {
    key: 'assignments',
    titleKey: 'assignment',
    dateKeys: ['dueDate'],
    statusKeys: ['status'],
    sampleKeys: ['assignment', 'course', 'status', 'dueDate', 'priority'],
  },
  {
    key: 'exams',
    titleKey: 'title',
    dateKeys: ['date'],
    statusKeys: ['status'],
    sampleKeys: ['title', 'course', 'type', 'date', 'location', 'status', 'priority'],
  },
  {
    key: 'topics',
    titleKey: 'topic',
    dateKeys: ['learnedDate', 'reviewDate'],
    statusKeys: ['status'],
    levelKeys: ['level'],
    sampleKeys: ['topic', 'course', 'level', 'reviewDate', 'priority'],
  },
  {
    key: 'projects',
    titleKey: 'project',
    dateKeys: ['deadline', 'lastWork'],
    statusKeys: ['status'],
    sampleKeys: ['project', 'category', 'status', 'deadline', 'lastWork', 'priority', 'nextStep'],
  },
  {
    key: 'applications',
    titleKey: 'company',
    dateKeys: ['deadline'],
    statusKeys: ['status'],
    sampleKeys: ['company', 'position', 'deadline', 'status', 'nextAction'],
  },
  {
    key: 'admin',
    titleKey: 'item',
    dateKeys: ['deadline'],
    statusKeys: ['status'],
    sampleKeys: ['item', 'area', 'deadline', 'status', 'priority', 'waitingOn'],
  },
  {
    key: 'settings',
    titleKey: 'setting',
    dateKeys: [],
    statusKeys: [],
    sampleKeys: ['setting', 'value', 'notes'],
  },
]

const WEATHER_FALLBACK_LOCATION = {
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
  0: 'Clear sky',
  1: 'Mostly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Freezing fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Dense drizzle',
  56: 'Freezing drizzle',
  57: 'Heavy freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Heavy freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Rain showers',
  81: 'Heavy showers',
  82: 'Violent showers',
  85: 'Snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Severe thunderstorm',
}

function hasEnvValue(name) {
  return Boolean(String(process.env[name] ?? '').trim())
}

function getTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York'
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function normalizeMode(snapshot) {
  const mode = String(snapshot?.mode ?? '').trim()

  return ['live', 'error', 'not_connected', 'unavailable', 'mock'].includes(mode)
    ? mode
    : snapshot
      ? 'unknown'
      : 'missing'
}

function getStatusFromMode(mode) {
  if (mode === 'live') {
    return 'ok'
  }

  if (mode === 'error' || mode === 'missing') {
    return 'error'
  }

  return 'warning'
}

function sanitizeText(value, maxLength = 180) {
  const normalizedValue = String(value ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\b(authorization|access_token|refresh_token|client_secret|api_key|token|secret)\b\s*[:=]\s*[^,\s}]+/gi, '$1=[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .trim()

  if (normalizedValue.length <= maxLength) {
    return normalizedValue
  }

  return `${normalizedValue.slice(0, maxLength - 3).trimEnd()}...`
}

function sanitizeList(values, maxItems = MAX_SAMPLE_COUNT, maxLength = 120) {
  return [...new Set((Array.isArray(values) ? values : []).map((value) => sanitizeText(value, maxLength)).filter(Boolean))]
    .slice(0, maxItems)
}

function parseDate(value) {
  if (!value) {
    return null
  }

  const parsedDate = value instanceof Date ? value : new Date(value)

  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate
}

function parseLocalDate(value) {
  if (!value) {
    return null
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }

  const normalizedValue = String(value).trim()
  const isoDateParts = normalizedValue.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)

  if (isoDateParts) {
    const date = new Date(
      Number(isoDateParts[1]),
      Number(isoDateParts[2]) - 1,
      Number(isoDateParts[3]),
    )

    return Number.isNaN(date.getTime()) ? null : date
  }

  const slashParts = normalizedValue.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?)?$/i)

  if (slashParts) {
    const year = slashParts[3].length === 2 ? Number(`20${slashParts[3]}`) : Number(slashParts[3])
    const date = new Date(year, Number(slashParts[1]) - 1, Number(slashParts[2]))

    return Number.isNaN(date.getTime()) ? null : date
  }

  const parsedDate = new Date(normalizedValue)

  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate
}

function startOfLocalDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addDays(date, days) {
  const nextDate = new Date(date)
  nextDate.setDate(nextDate.getDate() + days)
  return nextDate
}

function getLocalDateKey(value) {
  const date = parseLocalDate(value)

  if (!date) {
    return ''
  }

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

function formatLocalTime(value) {
  const date = parseDate(value)

  if (!date) {
    return null
  }

  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function isSameLocalDay(value, referenceDate = new Date()) {
  const date = parseLocalDate(value)

  return Boolean(date && startOfLocalDay(date).getTime() === startOfLocalDay(referenceDate).getTime())
}

function isWithinRange(value, startsAt, endsAt) {
  const date = parseDate(value)

  return Boolean(date && date >= startsAt && date < endsAt)
}

function appendWarning(warnings, message) {
  const safeMessage = sanitizeText(message, 260)

  if (safeMessage && !warnings.includes(safeMessage)) {
    warnings.push(safeMessage)
  }
}

function appendSourceModeWarnings(warnings, label, mode, snapshot, configured = true) {
  const snapshotCreated = Boolean(
    snapshot && (!isPlainObject(snapshot) || Object.keys(snapshot).length > 0),
  )

  if (!snapshotCreated) {
    appendWarning(warnings, `${label}: source missing entirely or loader failed before a snapshot was created.`)

    if (!configured) {
      appendWarning(warnings, `${label}: source is not configured.`)
    }

    if (mode === 'error') {
      appendWarning(warnings, `${label}: source fetch failed.`)
    }

    return
  }

  if (!configured) {
    appendWarning(warnings, `${label}: source is not configured.`)
  }

  if (mode === 'error') {
    appendWarning(warnings, `${label}: source fetch failed${snapshot.message ? ` (${snapshot.message})` : ''}.`)
  }

  if (mode === 'mock') {
    appendWarning(warnings, `${label}: snapshot is using explicit mock fallback data, not live source data.`)
  }

  if (mode === 'unavailable') {
    appendWarning(warnings, `${label}: source returned unavailable.`)
  }
}

function appendStaleWarning(warnings, label, timestamp, staleMs = SOURCE_STALE_MS) {
  const date = parseDate(timestamp)

  if (!date) {
    return
  }

  if (Date.now() - date.getTime() > staleMs) {
    appendWarning(warnings, `${label}: source data looks stale; last timestamp was ${date.toISOString()}.`)
  }
}

async function settleSnapshot(label, loader) {
  try {
    const snapshot = await loader()

    return {
      label,
      snapshot,
      mode: normalizeMode(snapshot),
      error: '',
    }
  } catch (error) {
    return {
      label,
      snapshot: null,
      mode: 'error',
      error: error instanceof Error ? sanitizeText(error.message, 220) : `Unable to load ${label}.`,
    }
  }
}

function buildCalendarSample(event) {
  const start = parseDate(event.start)
  const end = parseDate(event.end)
  const allDay = Boolean(event.allDay ?? event.isAllDay)

  return {
    title: sanitizeText(event.title || event.summary || 'Untitled event', 120),
    start: start ? start.toISOString() : null,
    end: end ? end.toISOString() : null,
    localDate: start ? getLocalDateKey(start) : null,
    localTime: allDay ? 'all day' : formatLocalTime(start),
    location: event.location ? sanitizeText(event.location, 120) : '',
    allDay,
  }
}

function buildCalendarDiagnostic(result, warnings, now = new Date()) {
  const snapshot = result.snapshot ?? {}
  const mode = result.mode
  const runtimeDiagnostic = snapshot.runtimeDiagnostic ?? null
  const configured = runtimeDiagnostic?.calendarConfigured ??
    (hasEnvValue('GOOGLE_CALENDAR_ID') && hasEnvValue('GOOGLE_SERVICE_ACCOUNT_KEY_PATH'))
  const events = Array.isArray(snapshot.events) ? snapshot.events : []
  const todayStart = startOfLocalDay(now)
  const tomorrowStart = addDays(todayStart, 1)
  const next7DaysEnd = addDays(todayStart, 8)
  const rangeStart = parseDate(snapshot.window?.startsAt)
  const rangeEnd = parseDate(snapshot.window?.endsAt)
  const totalFetchedEventCount = events.length
  const todayEventCount = Number.isFinite(snapshot.summary?.eventsToday)
    ? snapshot.summary.eventsToday
    : events.filter((event) => isWithinRange(event.start, todayStart, tomorrowStart)).length
  const next7DaysEventCount = Number.isFinite(snapshot.summary?.eventsNext7Days)
    ? snapshot.summary.eventsNext7Days
    : events.filter((event) => isWithinRange(event.start, todayStart, next7DaysEnd)).length

  appendSourceModeWarnings(warnings, 'Google Calendar', mode, snapshot, configured)
  appendStaleWarning(warnings, 'Google Calendar', snapshot.syncedAt)

  if (snapshot.window && Number(snapshot.window.lookaheadDays) < 7) {
    appendWarning(warnings, 'Google Calendar: Calendar snapshot only covers today; next 7 days unavailable.')
  }

  if (mode === 'live' && totalFetchedEventCount === 0) {
    appendWarning(warnings, 'Google Calendar: live lookahead returned zero events; verify if that is expected.')
  }

  for (const event of events.slice(0, 12)) {
    if (!event.title && !event.summary) {
      appendWarning(warnings, 'Google Calendar: an event is missing a title.')
    }

    if (!event.start) {
      appendWarning(warnings, `Google Calendar: event "${sanitizeText(event.title || 'untitled', 80)}" is missing a start date/time.`)
    } else if (!parseDate(event.start)) {
      appendWarning(warnings, `Google Calendar: event "${sanitizeText(event.title || 'untitled', 80)}" has malformed start date/time.`)
    }
  }

  return {
    status: getStatusFromMode(mode),
    mode,
    configured,
    connected: mode === 'live',
    authenticated: mode === 'live',
    fetchSucceeded: mode === 'live',
    rangeStart: rangeStart ? rangeStart.toISOString() : snapshot.window?.startsAt ?? null,
    rangeEnd: rangeEnd ? rangeEnd.toISOString() : snapshot.window?.endsAt ?? null,
    timezone: getTimezone(),
    todayEventCount,
    next7DaysEventCount,
    totalFetchedEventCount,
    syncedAt: snapshot.syncedAt ?? null,
    message: sanitizeText(result.error || snapshot.message || '', 220),
    samples: events.slice(0, MAX_SAMPLE_COUNT).map(buildCalendarSample),
    calendarRuntimeDiagnostic: runtimeDiagnostic,
    calendarSourceMode: runtimeDiagnostic?.calendarSourceMode ?? mode,
    sampleEventSources: (runtimeDiagnostic?.sampleEvents ?? events.slice(0, MAX_SAMPLE_COUNT).map((event) => ({
      title: event.title ?? event.summary ?? '',
      source: mode === 'live' ? 'live' : mode === 'mock' ? 'fixture' : mode === 'error' ? 'error' : 'fallback',
    }))),
  }
}

function normalizeValueForDiagnostic(value) {
  if (typeof value === 'boolean') {
    return value
  }

  if (value === undefined || value === null) {
    return ''
  }

  return sanitizeText(value, 120)
}

function isUnusableActionValue(value) {
  const normalizedValue = String(value ?? '').trim().toLowerCase()

  return !normalizedValue || ['-', 'n/a', 'na', 'none', 'null', 'todo', 'tbd', 'unknown'].includes(normalizedValue)
}

function getDiagnosticCellValue(row, key) {
  if (key === 'nextStep' || key === 'nextAction') {
    return isUnusableActionValue(row[key]) ? 'Clarify next action' : row[key]
  }

  if (key === 'lastWork') {
    return parseLocalDate(row[key]) ? row[key] : 'No recent update'
  }

  return row[key]
}

function buildSheetSample(row, definition) {
  return definition.sampleKeys.reduce((sample, key) => {
    const value = normalizeValueForDiagnostic(getDiagnosticCellValue(row, key))

    if (value !== '') {
      sample[key] = value
    }

    return sample
  }, {})
}

function getObservedValues(rows, keys) {
  return sanitizeList(
    (Array.isArray(rows) ? rows : []).flatMap((row) =>
      keys.map((key) => String(row[key] ?? '').trim().toLowerCase()).filter(Boolean),
    ),
    20,
    80,
  )
}

function getSheetTitle(row, definition) {
  if (definition.key === 'applications') {
    return [row.company, row.position].map((value) => sanitizeText(value, 80)).filter(Boolean).join(' - ')
  }

  return sanitizeText(row[definition.titleKey], 120)
}

function buildSheetsDiagnostic(result, warnings) {
  const snapshot = result.snapshot ?? {}
  const mode = result.mode
  const configured = hasEnvValue('GOOGLE_SHEETS_SPREADSHEET_ID') && hasEnvValue('GOOGLE_SERVICE_ACCOUNT_KEY_PATH')
  const tabs = isPlainObject(snapshot.tabs) ? snapshot.tabs : {}
  const tabDiagnostics = isPlainObject(snapshot.tabDiagnostics) ? snapshot.tabDiagnostics : {}
  const tabResults = {}
  const missingTabs = []
  const statusValues = {}
  const levelValues = {}

  appendSourceModeWarnings(warnings, 'Google Sheets', mode, snapshot, configured)
  appendStaleWarning(warnings, 'Google Sheets', snapshot.syncedAt)

  for (const definition of EXPECTED_SHEET_TABS) {
    const rows = Array.isArray(tabs[definition.key]) ? tabs[definition.key] : []
    const diagnostic = isPlainObject(tabDiagnostics[definition.key])
      ? tabDiagnostics[definition.key]
      : {}
    const exists = typeof diagnostic.exists === 'boolean'
      ? diagnostic.exists
      : mode === 'live'
        ? Array.isArray(tabs[definition.key])
        : rows.length > 0
    const headers = Array.isArray(diagnostic.headers)
      ? diagnostic.headers.map((header) => sanitizeText(header, 80)).filter(Boolean)
      : []
    const observedStatuses = getObservedValues(rows, definition.statusKeys ?? [])
    const observedLevels = getObservedValues(rows, definition.levelKeys ?? [])

    if (mode === 'live' && !exists) {
      missingTabs.push(definition.key)
      appendWarning(warnings, `Google Sheets: expected tab missing: ${definition.key}.`)
    }

    for (const row of rows.slice(0, 20)) {
      const title = getSheetTitle(row, definition)

      if (!title && definition.key !== 'settings') {
        appendWarning(warnings, `Google Sheets ${definition.key}: row ${row.rowNumber ?? '?'} is missing a title/name field.`)
      }

      for (const dateKey of definition.dateKeys) {
        const value = row[dateKey]

        if (value && !parseLocalDate(value)) {
          const fallbackNote = dateKey === 'lastWork' ? '; using No recent update' : ''
          appendWarning(warnings, `Google Sheets ${definition.key}: row "${title || row.rowNumber || '?'}" has malformed ${dateKey}${fallbackNote}.`)
        }
      }
    }

    if (observedStatuses.length) {
      statusValues[definition.key] = observedStatuses
    }

    if (observedLevels.length) {
      levelValues[definition.key] = observedLevels
    }

    tabResults[definition.key] = {
      exists,
      rowCount: rows.length,
      rawRowCount: Number(diagnostic.rawRowCount) || null,
      rawDataRowCount: Number(diagnostic.rawDataRowCount) || rows.length,
      headers,
      samples: rows.slice(0, 3).map((row) => buildSheetSample(row, definition)),
      sampleTitles: rows.slice(0, 5).map((row) => getSheetTitle(row, definition)).filter(Boolean),
      ...(observedStatuses.length ? { statusValues: observedStatuses } : {}),
      ...(observedLevels.length ? { levelValues: observedLevels } : {}),
      ...(diagnostic.error ? { error: sanitizeText(diagnostic.error, 180) } : {}),
    }
  }

  if (mode === 'live') {
    const loadedRowCount = Object.values(tabResults).reduce((total, tab) => total + tab.rowCount, 0)

    if (loadedRowCount === 0) {
      appendWarning(warnings, 'Google Sheets: live snapshot returned zero rows across all expected tabs.')
    }
  }

  return {
    status: getStatusFromMode(mode),
    mode,
    configured,
    connected: mode === 'live',
    fetchSucceeded: mode === 'live',
    syncedAt: snapshot.syncedAt ?? null,
    message: sanitizeText(result.error || snapshot.message || '', 220),
    tabs: tabResults,
    missingTabs,
    statusValues,
    levelValues,
  }
}

function isWaitingOrFollowUpTask(task) {
  const searchText = [
    task.content,
    task.description,
    ...(Array.isArray(task.labels) ? task.labels : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  return /\b(waiting|follow[-\s]?up|blocked|waiting on)\b/.test(searchText)
}

function getTodoistDueDate(task) {
  return task.dueDate || task.due?.date || task.due?.datetime || null
}

function getTodoistDateState(task, now = new Date()) {
  const dueDate = getTodoistDueDate(task)
  const parsedDueDate = parseLocalDate(dueDate)

  if (!dueDate || !parsedDueDate) {
    return {
      dueDate: dueDate ?? null,
      isToday: false,
      dueToday: false,
      overdue: false,
      upcoming: false,
      malformedDueDate: Boolean(dueDate),
    }
  }

  const todayStart = startOfLocalDay(now)
  const dueStart = startOfLocalDay(parsedDueDate)
  const dayDelta = Math.round((dueStart.getTime() - todayStart.getTime()) / DAY_IN_MS)

  return {
    dueDate,
    isToday: dayDelta === 0,
    dueToday: dayDelta === 0,
    overdue: dayDelta < 0,
    upcoming: dayDelta > 0,
    malformedDueDate: false,
  }
}

function hasActionableTodoistLabels(task) {
  return normalizeLabelsForDiagnostic(task).some((label) =>
    /\b(waiting|wait|follow[-\s]?up|blocked|quick|today|next|action|call|email)\b/i.test(label),
  )
}

function normalizeLabelsForDiagnostic(task) {
  return Array.isArray(task.labels) ? task.labels.map((label) => sanitizeText(label, 80)).filter(Boolean) : []
}

function buildTodoistDiagnostic(result, warnings, now = new Date()) {
  const snapshot = result.snapshot ?? {}
  const mode = result.mode
  const configured = hasEnvValue('TODOIST_API_TOKEN')
  const tasks = Array.isArray(snapshot.tasks) ? snapshot.tasks : []
  const projectNames = sanitizeList(tasks.map((task) => task.projectName), 20, 80)
  const labels = sanitizeList(tasks.flatMap((task) => (Array.isArray(task.labels) ? task.labels : [])), 30, 80)

  appendSourceModeWarnings(warnings, 'Todoist', mode, snapshot, configured)
  appendStaleWarning(warnings, 'Todoist', snapshot.syncedAt)

  if (mode === 'live' && tasks.length === 0) {
    appendWarning(warnings, 'Todoist: live snapshot returned zero active tasks; verify if that is expected.')
  }

  const enrichedTasks = tasks.map((task) => {
    const dateState = getTodoistDateState(task, now)
    const waitingOrFollowUp = isWaitingOrFollowUpTask(task)
    const isActionable =
      dateState.dueToday ||
      dateState.overdue ||
      dateState.upcoming ||
      waitingOrFollowUp ||
      hasActionableTodoistLabels(task)

    return {
      ...task,
      diagnosticDateState: dateState,
      diagnosticWaitingOrFollowUp: waitingOrFollowUp,
      diagnosticIsActionable: isActionable,
    }
  })

  for (const task of enrichedTasks.slice(0, 20)) {
    if (!task.content) {
      appendWarning(warnings, 'Todoist: a task is missing a title/content field.')
    }

    if (task.diagnosticDateState.malformedDueDate) {
      appendWarning(warnings, `Todoist: task "${sanitizeText(task.content || 'untitled', 80)}" has malformed due date/time.`)
    }
  }

  return {
    status: getStatusFromMode(mode),
    mode,
    configured,
    connected: mode === 'live',
    fetchSucceeded: mode === 'live',
    syncedAt: snapshot.syncedAt ?? null,
    message: sanitizeText(result.error || snapshot.message || '', 220),
    totalTaskCount: enrichedTasks.length,
    dueTodayCount: enrichedTasks.filter((task) => task.diagnosticDateState.dueToday).length,
    overdueCount: enrichedTasks.filter((task) => task.diagnosticDateState.overdue).length,
    upcomingCount: enrichedTasks.filter((task) => task.diagnosticDateState.upcoming).length,
    waitingFollowUpCount: enrichedTasks.filter((task) => task.diagnosticWaitingOrFollowUp).length,
    actionableCount: enrichedTasks.filter((task) => task.diagnosticIsActionable).length,
    projectNames,
    labels,
    samples: enrichedTasks.slice(0, MAX_SAMPLE_COUNT).map((task) => ({
      title: sanitizeText(task.content || 'Untitled task', 120),
      due: task.diagnosticDateState.dueDate,
      isToday: task.diagnosticDateState.isToday,
      dueToday: task.diagnosticDateState.dueToday,
      overdue: task.diagnosticDateState.overdue,
      upcoming: task.diagnosticDateState.upcoming,
      isActionable: task.diagnosticIsActionable,
      labels: normalizeLabelsForDiagnostic(task).slice(0, 8),
      projectName: task.projectName ? sanitizeText(task.projectName, 100) : null,
      priority: Number.isFinite(Number(task.priority)) ? Number(task.priority) : null,
      status: sanitizeText(task.status || 'active', 40),
    })),
  }
}

function hasUsefulWhoopObject(value) {
  return Boolean(
    value &&
      typeof value === 'object' &&
      Object.values(value).some((entry) => entry !== null && entry !== undefined && entry !== ''),
  )
}

function buildWhoopDiagnostic(result, warnings) {
  const snapshot = result.snapshot ?? {}
  const mode = result.mode
  const configuration = getWhoopConfiguration()
  const hasRecoveryData = hasUsefulWhoopObject(snapshot.recovery)
  const hasSleepData = hasUsefulWhoopObject(snapshot.sleep)
  const hasStrainData = hasUsefulWhoopObject(snapshot.strain)
  const hasWorkoutToday = Boolean(snapshot.workouts?.loggedToday)

  appendSourceModeWarnings(warnings, 'WHOOP', mode, snapshot, configuration.configured)
  appendStaleWarning(warnings, 'WHOOP', snapshot.syncedAt ?? snapshot.lastSyncedAt, WHOOP_STALE_MS)

  if (configuration.configured && !snapshot.connected) {
    appendWarning(warnings, 'WHOOP: configured but not connected.')
  }

  if (mode === 'live') {
    if (!hasRecoveryData) {
      appendWarning(warnings, 'WHOOP: recovery data is unavailable in the current snapshot.')
    }

    if (!hasSleepData) {
      appendWarning(warnings, 'WHOOP: sleep data is unavailable in the current snapshot.')
    }

    if (!hasStrainData) {
      appendWarning(warnings, 'WHOOP: strain/cycle data is unavailable in the current snapshot.')
    }
  }

  const expiresAt = parseDate(snapshot.expiresAt)

  if (expiresAt && expiresAt.getTime() <= Date.now()) {
    appendWarning(warnings, 'WHOOP: exposed token expiration timestamp is in the past; reconnect or refresh may be needed.')
  }

  return {
    status: getStatusFromMode(mode),
    mode,
    configured: configuration.configured,
    connected: Boolean(snapshot.connected),
    fetchSucceeded: mode === 'live',
    syncedAt: snapshot.syncedAt ?? snapshot.lastSyncedAt ?? null,
    hasRecoveryData,
    hasSleepData,
    hasStrainCycleData: hasStrainData,
    hasWorkoutToday,
    scopes: Array.isArray(snapshot.scopes) ? sanitizeList(snapshot.scopes, 12, 80) : [],
    expiresAt: snapshot.expiresAt ?? null,
    stale: (() => {
      const timestamp = parseDate(snapshot.syncedAt ?? snapshot.lastSyncedAt)
      return timestamp ? Date.now() - timestamp.getTime() > WHOOP_STALE_MS : false
    })(),
    sample: {
      recoveryAvailable: hasRecoveryData,
      sleepAvailable: hasSleepData,
      workoutToday: hasWorkoutToday,
      recoveryBand: sanitizeText(snapshot.recovery?.statusLabel ?? '', 60) || null,
      strainBand: sanitizeText(snapshot.strain?.statusLabel ?? '', 60) || null,
      readinessBand: sanitizeText(snapshot.readiness?.label ?? '', 60) || null,
    },
    message: sanitizeText(result.error || snapshot.message || '', 220),
  }
}

function normalizeLocationKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function formatWeatherLocationLabel(locationName) {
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

function getWeatherCodeLabel(weatherCode) {
  return WEATHER_CODE_MAP[weatherCode] ?? 'Changeable weather'
}

function roundOptional(value) {
  const numericValue = Number(value)

  return Number.isFinite(numericValue) ? Math.round(numericValue) : null
}

function getDiagnosticRainLabel(precipitationChance) {
  const chance = Number(precipitationChance)

  if (!Number.isFinite(chance) || chance < 25) {
    return ''
  }

  return chance >= 50 ? 'Rain likely' : 'Rain possible'
}

function getPrecipitationType({ condition, rain, showers, snowfall, precipitation }) {
  const searchText = String(condition ?? '').toLowerCase()

  if (/thunder|storm/.test(searchText)) {
    return 'storm'
  }

  if (/snow|ice|freezing/.test(searchText) || Number(snowfall) > 0) {
    return 'snow'
  }

  if (/rain|drizzle|shower/.test(searchText) || Number(rain) > 0 || Number(showers) > 0) {
    return 'rain'
  }

  if (Number(precipitation) > 0) {
    return 'precipitation'
  }

  return ''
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
  const precipitationLikely = Number.isFinite(precipitationChance) && precipitationChance >= 50
  const snowOrIce = /snow|ice|freezing/.test(`${condition} ${precipitationType}`)
  const storm = /thunder|storm/.test(`${condition} ${precipitationType}`)
  const highWind = Number.isFinite(windSpeed) && windSpeed >= 20

  if (precipitationLikely) {
    flags.add('rain_likely')
  } else if (Number.isFinite(precipitationChance) && precipitationChance >= 25) {
    flags.add('rain_possible')
  }

  if (snowOrIce) {
    flags.add('snow_or_ice')
  }

  if (highWind) {
    flags.add('high_wind')
  }

  if (Number.isFinite(high) ? high >= 90 : Number.isFinite(temperature) && temperature >= 90) {
    flags.add('very_hot')
  }

  if (Number.isFinite(low) ? low <= 20 : Number.isFinite(temperature) && temperature <= 20) {
    flags.add('very_cold')
  }

  if (storm || highWind || snowOrIce || precipitationLikely) {
    flags.add('travel_caution')
  }

  if (flags.size) {
    flags.add('outdoor_bad')
  }

  return [...flags]
}

function mergeImpactFlags(entries) {
  return [...new Set(entries.flatMap((entry) => getForecastFlags(entry)))]
}

async function resolveWeatherLocation(locationName) {
  const requestedLocation = sanitizeText(
    locationName || process.env.NORTHLINE_WEATHER_LOCATION || process.env.WEATHER_LOCATION || WEATHER_FALLBACK_LOCATION.label,
    120,
  )
  const requestedLocationKey = normalizeLocationKey(requestedLocation)

  if (!requestedLocation || requestedLocationKey === WEATHER_FALLBACK_LOCATION.locationKey) {
    return {
      ...WEATHER_FALLBACK_LOCATION,
      usedFallbackLocation: false,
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

  const admin = String(result.admin1 ?? '').trim()
  const countryCode = String(result.country_code ?? '').trim().toUpperCase()
  const stateAbbreviation = US_STATE_ABBREVIATIONS[admin]
  const label = formatWeatherLocationLabel(
    [
      result.name,
      countryCode === 'US' && stateAbbreviation ? stateAbbreviation : admin || countryCode,
      countryCode,
    ]
      .filter(Boolean)
      .join(', '),
  )

  return {
    latitude: result.latitude,
    longitude: result.longitude,
    label: label || requestedLocation,
    usedFallbackLocation: false,
    locationKey: requestedLocationKey,
  }
}

export async function getWeatherSnapshotForDiagnostic(locationName = '') {
  const location = await resolveWeatherLocation(locationName)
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
  url.searchParams.set('timezone', 'auto')
  url.searchParams.set('forecast_days', String(WEATHER_DAILY_COUNT))

  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(`Weather request failed with ${response.status}`)
  }

  const payload = await response.json()
  const current = payload.current
  const hourly = payload.hourly
  const daily = payload.daily

  if (!current || !hourly || !daily) {
    throw new Error('Weather response was incomplete')
  }

  const currentTime = current.time ? new Date(current.time).getTime() : Date.now()
  const hourlyTimes = Array.isArray(hourly.time) ? hourly.time : []
  const nextHourlyStartIndex = hourlyTimes.findIndex((time) => {
    const parsedTime = new Date(time).getTime()

    return Number.isFinite(parsedTime) && parsedTime >= currentTime
  })
  const hourlyStartIndex = Math.max(0, nextHourlyStartIndex)
  const hourlySamples = hourlyTimes
    .slice(hourlyStartIndex, hourlyStartIndex + WEATHER_HOURLY_COUNT)
    .map((time, offset) => {
      const index = hourlyStartIndex + offset
      const condition = getWeatherCodeLabel(hourly.weather_code?.[index])

      return {
        time,
        localTime: formatLocalTime(time),
        condition,
        temperature: roundOptional(hourly.temperature_2m?.[index]),
        precipitationChance: roundOptional(hourly.precipitation_probability?.[index]),
        precipitationProbabilityRaw: hourly.precipitation_probability?.[index] ?? null,
        precipitationAmountRaw: hourly.precipitation?.[index] ?? null,
        precipitationType: getPrecipitationType({
          condition,
          rain: hourly.rain?.[index],
          showers: hourly.showers?.[index],
          snowfall: hourly.snowfall?.[index],
          precipitation: hourly.precipitation?.[index],
        }),
        wind: roundOptional(hourly.wind_speed_10m?.[index]),
        humidity: roundOptional(hourly.relative_humidity_2m?.[index]),
        cloudCover: roundOptional(hourly.cloud_cover?.[index]),
      }
    })
  const dailySamples = (Array.isArray(daily.time) ? daily.time : [])
    .slice(0, WEATHER_DAILY_COUNT)
    .map((date, index) => {
      const condition = getWeatherCodeLabel(daily.weather_code?.[index])
      const precipitationType = getPrecipitationType({
        condition,
        rain: daily.rain_sum?.[index],
        snowfall: daily.snowfall_sum?.[index],
        precipitation: daily.precipitation_sum?.[index],
      })
      const day = {
        date,
        condition,
        high: roundOptional(daily.temperature_2m_max?.[index]),
        low: roundOptional(daily.temperature_2m_min?.[index]),
        precipitationChance: roundOptional(daily.precipitation_probability_max?.[index]),
        precipitationProbabilityRaw: daily.precipitation_probability_max?.[index] ?? null,
        precipitationAmountRaw: daily.precipitation_sum?.[index] ?? null,
        precipitationType,
        wind: roundOptional(daily.wind_speed_10m_max?.[index]),
      }

      return {
        ...day,
        displayedPrecipProbability: day.precipitationChance,
        displayedRainLabel: getDiagnosticRainLabel(day.precipitationChance),
        notableFlags: getForecastFlags(day),
      }
    })
  const currentCondition = getWeatherCodeLabel(current.weather_code)
  const currentSnapshot = {
    condition: currentCondition,
    temperature: roundOptional(current.temperature_2m),
    feelsLike: roundOptional(current.apparent_temperature),
    high: dailySamples[0]?.high ?? null,
    low: dailySamples[0]?.low ?? null,
    precipitationChance: hourlySamples[0]?.precipitationChance ?? null,
    wind: roundOptional(current.wind_speed_10m),
    humidity: roundOptional(current.relative_humidity_2m),
    cloudCover: roundOptional(current.cloud_cover),
  }
  const impacts = {
    today: mergeImpactFlags([currentSnapshot, ...hourlySamples.slice(0, 12), dailySamples[0]].filter(Boolean)),
    next24Hours: mergeImpactFlags([currentSnapshot, ...hourlySamples].filter(Boolean)),
    next7Days: mergeImpactFlags(dailySamples),
  }

  return {
    mode: 'live',
    location: location.label,
    updatedAt: new Date().toISOString(),
    current: currentSnapshot,
    hourly: hourlySamples,
    daily: dailySamples,
    impacts,
    diagnostics: {
      provider: 'Open-Meteo',
      source: 'open-meteo',
      snapshotGeneratedAt: new Date().toISOString(),
      cacheHit: false,
      cacheAgeMinutes: 0,
      currentLocalTime: new Date().toLocaleString(),
      currentCondition,
      currentTemp: currentSnapshot.temperature,
      hourlySampleFirst12: hourlySamples.slice(0, 12).map((entry) => ({
        localTime: entry.localTime ?? '',
        temp: entry.temperature ?? null,
        condition: entry.condition ?? '',
        precipitationProbabilityRaw: entry.precipitationProbabilityRaw ?? null,
        precipitationAmountRaw: entry.precipitationAmountRaw ?? null,
        humidity: entry.humidity ?? null,
        cloudCover: entry.cloudCover ?? null,
      })),
      dailySampleNext7: dailySamples.slice(0, 7).map((entry) => ({
        localDate: entry.date ?? '',
        high: entry.high ?? null,
        low: entry.low ?? null,
        condition: entry.condition ?? '',
        precipitationProbabilityRaw: entry.precipitationProbabilityRaw ?? null,
        precipitationAmountRaw: entry.precipitationAmountRaw ?? null,
        displayedPrecipProbability: entry.displayedPrecipProbability ?? null,
        displayedRainLabel: entry.displayedRainLabel ?? '',
        reasonIncludedAsNotable: Array.isArray(entry.notableFlags) ? entry.notableFlags.join(', ') : '',
      })),
      fieldMapping: {
        precipitationProbability: {
          hourly: 'hourly.precipitation_probability',
          daily: 'daily.precipitation_probability_max',
        },
        precipitationAmount: {
          hourly: 'hourly.precipitation',
          daily: 'daily.precipitation_sum',
        },
        condition: 'weather_code',
      },
      staleWeatherWarning: false,
    },
    usedFallbackLocation: location.usedFallbackLocation,
  }
}

function getSettingValue(settingsRows, patterns) {
  const row = (Array.isArray(settingsRows) ? settingsRows : []).find((settingRow) => {
    const settingName = String(settingRow.setting ?? '').toLowerCase()

    return patterns.some((pattern) => pattern.test(settingName))
  })

  return row?.value ? sanitizeText(row.value, 160) : null
}

function getWeatherLocationFromSettings(settingsRows) {
  return getSettingValue(settingsRows, [
    /weather.*location/,
    /location/,
    /city/,
    /home.*base/,
  ])
}

function buildWeatherDiagnostic(result, warnings) {
  const snapshot = result.snapshot ?? {}
  const mode = result.mode
  const hourly = Array.isArray(snapshot.hourly) ? snapshot.hourly : []
  const daily = Array.isArray(snapshot.daily) ? snapshot.daily : []
  const impactFlags = isPlainObject(snapshot.impacts)
    ? {
        today: sanitizeList(snapshot.impacts.today, 12, 80),
        next24Hours: sanitizeList(snapshot.impacts.next24Hours, 12, 80),
        next7Days: sanitizeList(snapshot.impacts.next7Days, 12, 80),
      }
    : { today: [], next24Hours: [], next7Days: [] }

  appendSourceModeWarnings(warnings, 'Weather', mode, snapshot, true)
  appendStaleWarning(warnings, 'Weather', snapshot.updatedAt, WEATHER_STALE_MS)

  if (mode === 'live' && !snapshot.current) {
    appendWarning(warnings, 'Weather: current weather is unavailable.')
  }

  if (mode === 'live' && hourly.length === 0) {
    appendWarning(warnings, 'Weather: weather hourly unavailable.')
  }

  if (mode === 'live' && daily.length === 0) {
    appendWarning(warnings, 'Weather: weather daily unavailable.')
  }

  for (const entry of [...hourly.slice(0, 12), ...daily.slice(0, 7)]) {
    const dateValue = entry.time ?? entry.date

    if (!dateValue) {
      appendWarning(warnings, 'Weather: forecast entry is missing a date/time field.')
    } else if (!parseDate(dateValue)) {
      appendWarning(warnings, `Weather: forecast entry has malformed date/time: ${sanitizeText(dateValue, 80)}.`)
    }
  }

  return {
    status: getStatusFromMode(mode),
    mode,
    configured: true,
    connected: mode === 'live',
    fetchSucceeded: mode === 'live',
    location: snapshot.location ?? null,
    updatedAt: snapshot.updatedAt ?? null,
    hasCurrent: Boolean(snapshot.current),
    hourlyCount: hourly.length,
    dailyCount: daily.length,
    impactFlags,
    hourlySamples: hourly.slice(0, 4).map((entry) => ({
      localTime: entry.localTime ?? null,
      condition: sanitizeText(entry.condition, 80),
      temperature: entry.temperature ?? null,
      precipitationChance: entry.precipitationChance ?? null,
      wind: entry.wind ?? null,
    })),
    dailySamples: daily.slice(0, 4).map((entry) => ({
      date: entry.date ?? null,
      condition: sanitizeText(entry.condition, 80),
      high: entry.high ?? null,
      low: entry.low ?? null,
      precipitationChance: entry.precipitationChance ?? null,
      notableFlags: Array.isArray(entry.notableFlags) ? sanitizeList(entry.notableFlags, 8, 80) : [],
    })),
    weatherProbabilityDiagnostic: snapshot.diagnostics ?? {
      provider: 'Open-Meteo',
      source: 'open-meteo',
      location: snapshot.location ?? null,
      snapshotGeneratedAt: snapshot.updatedAt ?? null,
      cacheHit: false,
      cacheAgeMinutes: 0,
      currentLocalTime: new Date().toLocaleString(),
      currentCondition: snapshot.current?.condition ?? null,
      currentTemp: snapshot.current?.temperature ?? null,
      hourlySampleFirst12: hourly.slice(0, 12).map((entry) => ({
        localTime: entry.localTime ?? null,
        temp: entry.temperature ?? null,
        condition: sanitizeText(entry.condition, 80),
        precipitationProbabilityRaw: entry.precipitationProbabilityRaw ?? entry.precipitationChance ?? null,
        precipitationAmountRaw: entry.precipitationAmountRaw ?? null,
        humidity: entry.humidity ?? null,
        cloudCover: entry.cloudCover ?? null,
      })),
      dailySampleNext7: daily.slice(0, 7).map((entry) => ({
        localDate: entry.date ?? null,
        high: entry.high ?? null,
        low: entry.low ?? null,
        condition: sanitizeText(entry.condition, 80),
        precipitationProbabilityRaw: entry.precipitationProbabilityRaw ?? entry.precipitationChance ?? null,
        precipitationAmountRaw: entry.precipitationAmountRaw ?? null,
        displayedPrecipProbability: entry.displayedPrecipProbability ?? entry.precipitationChance ?? null,
        displayedRainLabel: entry.displayedRainLabel ?? getDiagnosticRainLabel(entry.precipitationChance),
        reasonIncludedAsNotable: Array.isArray(entry.notableFlags) ? sanitizeList(entry.notableFlags, 8, 80).join(', ') : '',
      })),
      fieldMapping: {
        precipitationProbability: {
          hourly: 'hourly.precipitation_probability',
          daily: 'daily.precipitation_probability_max',
        },
        precipitationAmount: {
          hourly: 'hourly.precipitation',
          daily: 'daily.precipitation_sum',
        },
        condition: 'weather_code',
      },
      staleWeatherWarning: false,
    },
    message: sanitizeText(result.error || snapshot.message || '', 220),
  }
}

function isTodayMeal(meal, now = new Date()) {
  return isSameLocalDay(meal.date, now)
}

function isMealNamed(meal, pattern) {
  return pattern.test(String(meal.meal ?? '').toLowerCase())
}

function countMealItems(meals) {
  return meals.reduce((count, meal) => count + (Array.isArray(meal.items) ? meal.items.length : 0), 0)
}

function getMealItemSamples(meals) {
  return sanitizeList(meals.flatMap((meal) => (Array.isArray(meal.items) ? meal.items : [])), MAX_SAMPLE_COUNT, 100)
}

function buildDiningDiagnostic(result, warnings, now = new Date()) {
  const snapshot = result.snapshot ?? {}
  const mode = result.mode
  const configured = hasEnvValue('BROWN_DINING_SOURCE_URL')
  const meals = Array.isArray(snapshot.meals) ? snapshot.meals : []
  const todayMeals = meals.filter((meal) => isTodayMeal(meal, now))
  const lunchMeals = todayMeals.filter((meal) => isMealNamed(meal, /lunch/))
  const dinnerMeals = todayMeals.filter((meal) => isMealNamed(meal, /dinner/))
  const diningHalls = sanitizeList(todayMeals.map((meal) => meal.diningHall), 12, 100)

  appendSourceModeWarnings(warnings, 'Brown Dining', mode, snapshot, configured)
  appendStaleWarning(warnings, 'Brown Dining', snapshot.syncedAt)

  if (mode === 'live' && meals.length === 0) {
    appendWarning(warnings, 'Brown Dining: live source returned zero meals.')
  }

  if (mode === 'live' && lunchMeals.length === 0) {
    appendWarning(warnings, 'Brown Dining: lunch menu unavailable for today.')
  }

  if (mode === 'live' && dinnerMeals.length === 0) {
    appendWarning(warnings, 'Brown Dining: dinner menu unavailable for today.')
  }

  for (const meal of meals.slice(0, 20)) {
    if (!meal.date || !parseDate(meal.date)) {
      appendWarning(warnings, `Brown Dining: meal "${sanitizeText(meal.meal || meal.diningHall || 'unknown', 80)}" has malformed or missing date.`)
    }
  }

  return {
    status: getStatusFromMode(mode),
    mode,
    configured,
    connected: mode === 'live',
    fetchSucceeded: mode === 'live',
    date: getLocalDateKey(now),
    diningHalls,
    syncedAt: snapshot.syncedAt ?? null,
    lunchExists: lunchMeals.length > 0,
    dinnerExists: dinnerMeals.length > 0,
    lunchOptionCount: countMealItems(lunchMeals),
    dinnerOptionCount: countMealItems(dinnerMeals),
    lunchSamples: getMealItemSamples(lunchMeals),
    dinnerSamples: getMealItemSamples(dinnerMeals),
    mealCount: meals.length,
    todayMealCount: todayMeals.length,
    message: sanitizeText(result.error || snapshot.message || '', 220),
  }
}

function buildBrownEventSample(event) {
  const start = parseDate(event.start ?? event.date)

  return {
    title: sanitizeText(event.title || 'Brown event', 120),
    date: event.date ?? (start ? getLocalDateKey(start) : null),
    time: event.time ?? (start ? formatLocalTime(start) : null),
    location: event.location ? sanitizeText(event.location, 120) : '',
  }
}

function buildBrownEventsDiagnostic(result, warnings, now = new Date()) {
  const snapshot = result.snapshot ?? {}
  const mode = result.mode
  const configured = hasEnvValue('BROWN_EVENTS_SOURCE_URL')
  const events = Array.isArray(snapshot.events) ? snapshot.events : []
  const todayStart = startOfLocalDay(now)
  const next7DaysEnd = addDays(todayStart, 8)
  const diagnosticSamples = Array.isArray(snapshot.diagnostics?.samples)
    ? snapshot.diagnostics.samples
    : events
  const next7DaysEventCount = Number.isFinite(snapshot.diagnostics?.next7DaysEventCount)
    ? snapshot.diagnostics.next7DaysEventCount
    : events.filter((event) => isWithinRange(event.start, todayStart, next7DaysEnd)).length
  const upcomingEventCount = Number.isFinite(snapshot.summary?.windowEvents)
    ? snapshot.summary.windowEvents
    : events.length

  appendSourceModeWarnings(warnings, 'Brown Events', mode, snapshot, configured)
  appendStaleWarning(warnings, 'Brown Events', snapshot.syncedAt)

  if (mode === 'live' && upcomingEventCount === 0) {
    appendWarning(warnings, 'Brown Events: live source returned zero upcoming campus events.')
  }

  if (snapshot.summary?.sourceIssue) {
    appendWarning(warnings, `Brown Events: ${snapshot.summary.sourceIssue}`)
  }

  for (const event of events.slice(0, 20)) {
    if (!event.title) {
      appendWarning(warnings, 'Brown Events: an event is missing a title.')
    }

    if (!event.start) {
      appendWarning(warnings, `Brown Events: event "${sanitizeText(event.title || 'untitled', 80)}" is missing a date/time.`)
    } else if (!parseDate(event.start)) {
      appendWarning(warnings, `Brown Events: event "${sanitizeText(event.title || 'untitled', 80)}" has malformed date/time.`)
    }
  }

  return {
    status: getStatusFromMode(mode),
    mode,
    configured,
    connected: mode === 'live',
    fetchSucceeded: mode === 'live',
    syncedAt: snapshot.syncedAt ?? null,
    upcomingEventCount,
    next7DaysEventCount,
    relevantEventCount: events.length,
    sourceScope: snapshot.summary?.sourceScope ?? null,
    samples: diagnosticSamples.slice(0, MAX_SAMPLE_COUNT).map(buildBrownEventSample),
    message: sanitizeText(result.error || snapshot.message || '', 220),
  }
}

function buildSettingsDiagnostic(sheetsDiagnostic, settingsRows, warnings) {
  const settingsTab = sheetsDiagnostic.tabs?.settings ?? {}
  const exists = Boolean(settingsTab.exists || settingsRows.length > 0)
  const notificationRows = settingsRows.filter((row) =>
    /notification|notify|alert/i.test(String(row.setting ?? '')),
  )
  const enabledSourcesValue = getSettingValue(settingsRows, [
    /enabled.*sources?/,
    /sources?.*enabled/,
    /active.*sources?/,
  ])

  if (sheetsDiagnostic.mode === 'live' && !exists) {
    appendWarning(warnings, 'Settings: Google Sheets settings tab is missing or empty.')
  }

  return {
    status: exists ? 'ok' : 'warning',
    exists,
    source: 'google_sheets_settings_tab',
    rowCount: settingsRows.length,
    wakeTime: getSettingValue(settingsRows, [/wake/]),
    sleepTime: getSettingValue(settingsRows, [/sleep/, /bedtime/]),
    preferredFocusBlockSize: getSettingValue(settingsRows, [
      /focus.*block/,
      /deep.*work.*block/,
      /minimum.*work.*block/,
      /ideal.*work.*block/,
    ]),
    location: getWeatherLocationFromSettings(settingsRows),
    enabledSources: enabledSourcesValue
      ? enabledSourcesValue.split(/[,;]/).map((value) => sanitizeText(value, 80)).filter(Boolean)
      : [],
    notificationPreferences: notificationRows.slice(0, 5).map((row) => ({
      setting: sanitizeText(row.setting, 100),
      value: sanitizeText(row.value, 120),
    })),
    samples: settingsRows.slice(0, 5).map((row) => ({
      setting: sanitizeText(row.setting, 100),
      value: sanitizeText(row.value, 120),
    })),
  }
}

function getOverallStatus(sources, warnings) {
  const statuses = Object.values(sources).map((source) => source?.status).filter(Boolean)

  if (statuses.includes('error')) {
    return 'error'
  }

  if (warnings.length || statuses.includes('warning')) {
    return 'warning'
  }

  return 'ok'
}

export function isSourceSnapshotDiagnosticEnabled() {
  const diagnosticsFlag = String(process.env.NORTHLINE_RUNTIME_DIAGNOSTICS ?? '').toLowerCase()
  const packagedFlag = String(process.env.NORTHLINE_PACKAGED ?? '').toLowerCase()

  return (
    ['1', 'true', 'yes', 'on'].includes(diagnosticsFlag) ||
    (process.env.NODE_ENV !== 'production' && !['1', 'true', 'yes', 'on'].includes(packagedFlag))
  )
}

export async function buildSourceSnapshotDiagnostic(options = {}) {
  const generatedAt = new Date().toISOString()
  const warnings = []
  const now = new Date(generatedAt)
  const [
    todoistResult,
    sheetsResult,
    calendarResult,
    brownEventsResult,
    diningResult,
    whoopResult,
  ] = await Promise.all([
    settleSnapshot('Todoist', getTodoistTasksSnapshot),
    settleSnapshot('Google Sheets', getGoogleSheetsSnapshot),
    settleSnapshot('Google Calendar', getGoogleCalendarSnapshot),
    settleSnapshot('Brown Events', getBrownEventsSnapshot),
    settleSnapshot('Brown Dining', getBrownDiningSnapshot),
    settleSnapshot('WHOOP', getWhoopSnapshot),
  ])
  const sheets = buildSheetsDiagnostic(sheetsResult, warnings)
  const settingsRows = Array.isArray(sheetsResult.snapshot?.tabs?.settings)
    ? sheetsResult.snapshot.tabs.settings
    : []
  const settings = buildSettingsDiagnostic(sheets, settingsRows, warnings)
  const requestedWeatherLocation = sanitizeText(options.weatherLocation, 120) || getWeatherLocationFromSettings(settingsRows)
  const weatherResult = await settleSnapshot(
    'Weather',
    () => getWeatherSnapshotForDiagnostic(requestedWeatherLocation),
  )
  const sources = {
    calendar: buildCalendarDiagnostic(calendarResult, warnings, now),
    sheets,
    todoist: buildTodoistDiagnostic(todoistResult, warnings, now),
    whoop: buildWhoopDiagnostic(whoopResult, warnings),
    weather: buildWeatherDiagnostic(weatherResult, warnings),
    dining: buildDiningDiagnostic(diningResult, warnings, now),
    brownEvents: buildBrownEventsDiagnostic(brownEventsResult, warnings, now),
    settings,
    combinedDashboardSnapshot: {
      status: 'warning',
      exists: false,
      apiEndpoint: null,
      note: 'No backend combined dashboard snapshot endpoint is currently present; the frontend combines source refreshes in App.jsx.',
    },
  }

  return {
    status: getOverallStatus(sources, warnings),
    generatedAt,
    timezone: getTimezone(),
    sources,
    warnings,
  }
}

function formatCount(value) {
  return Number.isFinite(Number(value)) ? String(Number(value)) : '0'
}

function formatSampleLine(parts) {
  return parts.map((part) => sanitizeText(part, 120)).filter(Boolean).join(' · ')
}

function renderSamples(samples, formatter) {
  if (!samples.length) {
    return ['samples: none']
  }

  return [
    'samples:',
    ...samples.map((sample) => `* ${formatter(sample)}`),
  ]
}

export function renderSourceSnapshotDiagnostic(diagnostic) {
  const { sources, warnings } = diagnostic
  const lines = [
    'Source Snapshot Diagnostic',
    `generatedAt: ${diagnostic.generatedAt}`,
    `timezone: ${diagnostic.timezone}`,
    `overallStatus: ${diagnostic.status}`,
    '',
    'Calendar',
    `status: ${sources.calendar.status}`,
    `mode: ${sources.calendar.mode}`,
    `range: ${sources.calendar.rangeStart ?? 'unknown'} -> ${sources.calendar.rangeEnd ?? 'unknown'}`,
    `todayEvents: ${formatCount(sources.calendar.todayEventCount)}`,
    `next7DaysEvents: ${formatCount(sources.calendar.next7DaysEventCount)}`,
    `totalFetchedEvents: ${formatCount(sources.calendar.totalFetchedEventCount)}`,
    ...renderSamples(
      sources.calendar.samples,
      (sample) => formatSampleLine([sample.title, sample.localDate, sample.localTime, sample.location]),
    ),
    '',
    'Sheets',
    `status: ${sources.sheets.status}`,
    `mode: ${sources.sheets.mode}`,
    ...EXPECTED_SHEET_TABS.map((definition) =>
      `${definition.key}: ${formatCount(sources.sheets.tabs?.[definition.key]?.rowCount)}${sources.sheets.tabs?.[definition.key]?.exists === false ? ' (missing)' : ''}`,
    ),
    `missingTabs: ${sources.sheets.missingTabs.length ? sources.sheets.missingTabs.join(', ') : 'none'}`,
    `statusValues: ${Object.entries(sources.sheets.statusValues).map(([key, values]) => `${key}=${values.join(', ')}`).join('; ') || 'none'}`,
    '',
    'Todoist',
    `status: ${sources.todoist.status}`,
    `mode: ${sources.todoist.mode}`,
    `totalTasks: ${formatCount(sources.todoist.totalTaskCount)}`,
    `dueToday: ${formatCount(sources.todoist.dueTodayCount)}`,
    `overdue: ${formatCount(sources.todoist.overdueCount)}`,
    `upcoming: ${formatCount(sources.todoist.upcomingCount)}`,
    `waitingFollowUp: ${formatCount(sources.todoist.waitingFollowUpCount)}`,
    `actionable: ${formatCount(sources.todoist.actionableCount)}`,
    ...renderSamples(
      sources.todoist.samples,
      (sample) => formatSampleLine([
        sample.title,
        sample.due,
        sample.dueToday ? 'dueToday' : sample.overdue ? 'overdue' : sample.upcoming ? 'upcoming' : '',
        sample.isActionable ? 'actionable' : '',
        sample.projectName,
        sample.labels.join(', '),
      ]),
    ),
    '',
    'Weather',
    `status: ${sources.weather.status}`,
    `location: ${sources.weather.location ?? 'unknown'}`,
    `current: ${sources.weather.hasCurrent ? 'yes' : 'no'}`,
    `hourly: ${formatCount(sources.weather.hourlyCount)}`,
    `daily: ${formatCount(sources.weather.dailyCount)}`,
    `impacts: ${[...sources.weather.impactFlags.today, ...sources.weather.impactFlags.next24Hours, ...sources.weather.impactFlags.next7Days].length ? [...new Set([...sources.weather.impactFlags.today, ...sources.weather.impactFlags.next24Hours, ...sources.weather.impactFlags.next7Days])].join(', ') : 'none'}`,
    '',
    'WHOOP',
    `status: ${sources.whoop.status}`,
    `connected: ${sources.whoop.connected}`,
    `workoutToday: ${sources.whoop.hasWorkoutToday}`,
    `recoveryAvailable: ${sources.whoop.hasRecoveryData}`,
    `sleepAvailable: ${sources.whoop.hasSleepData}`,
    `strainAvailable: ${sources.whoop.hasStrainCycleData}`,
    `recoveryBand: ${sources.whoop.sample.recoveryBand ?? 'none'}`,
    `strainBand: ${sources.whoop.sample.strainBand ?? 'none'}`,
    '',
    'Brown Dining',
    `status: ${sources.dining.status}`,
    `date: ${sources.dining.date}`,
    `diningHalls: ${sources.dining.diningHalls.length ? sources.dining.diningHalls.join(', ') : 'none'}`,
    `lunch: ${sources.dining.lunchExists ? 'yes' : 'no'} (${formatCount(sources.dining.lunchOptionCount)} options)`,
    `dinner: ${sources.dining.dinnerExists ? 'yes' : 'no'} (${formatCount(sources.dining.dinnerOptionCount)} options)`,
    '',
    'Brown Events',
    `status: ${sources.brownEvents.status}`,
    `upcomingEvents: ${formatCount(sources.brownEvents.upcomingEventCount)}`,
    `next7DaysEvents: ${formatCount(sources.brownEvents.next7DaysEventCount)}`,
    ...renderSamples(
      sources.brownEvents.samples,
      (sample) => formatSampleLine([sample.title, sample.date, sample.time, sample.location]),
    ),
    '',
    'Settings',
    `exists: ${sources.settings.exists}`,
    `rows: ${formatCount(sources.settings.rowCount)}`,
    `wakeTime: ${sources.settings.wakeTime ?? 'none'}`,
    `sleepTime: ${sources.settings.sleepTime ?? 'none'}`,
    `focusBlock: ${sources.settings.preferredFocusBlockSize ?? 'none'}`,
    `location: ${sources.settings.location ?? 'none'}`,
    `enabledSources: ${sources.settings.enabledSources.length ? sources.settings.enabledSources.join(', ') : 'none'}`,
    `notificationPreferences: ${sources.settings.notificationPreferences.length}`,
    '',
    'Warnings',
    ...(warnings.length ? warnings.map((warning) => `* ${warning}`) : ['* none']),
  ]

  return `${lines.join('\n')}\n`
}
