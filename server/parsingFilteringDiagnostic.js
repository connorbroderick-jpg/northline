import { getBrownDiningSnapshot } from './brownDining.js'
import { getBrownEventsSnapshot } from './brownEvents.js'
import { getGoogleCalendarSnapshot } from './googleCalendar.js'
import { getGoogleSheetsSnapshot } from './googleSheets.js'
import { getTodoistTasksSnapshot } from './todoistTasks.js'
import { getWhoopSnapshot } from './whoop.js'
import { buildCompactBriefingContext } from './dailyBriefing.js'
import { buildScheduleContext, buildScheduleEngine } from './scheduleEngine.js'
import { getWeatherSnapshotForDiagnostic, isSourceSnapshotDiagnosticEnabled } from './sourceSnapshotDiagnostic.js'
import { buildCompactWeekAheadContext } from './weekAheadForecast.js'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const MAX_SAMPLE_COUNT = 5
const NEXT_ACTION_FALLBACK = 'Clarify next action'
const LAST_WORK_FALLBACK = 'No recent update'
const SOON_DAYS = 3
const WEEK_DAYS = 7
const SOURCE_NAMES = {
  calendar: 'Google Calendar',
  sheets: 'Google Sheets',
  todoist: 'Todoist',
  whoop: 'WHOOP',
  weather: 'Weather',
  dining: 'Brown Dining',
  brownEvents: 'Brown Events',
  settings: 'Settings',
}
const ENTITY_GROUPS = [
  ['CalendarEvent', 'calendarEvents'],
  ['SheetAssignment', 'assignments'],
  ['SheetExam', 'exams'],
  ['Topic', 'topics'],
  ['Project', 'projects'],
  ['Application', 'applications'],
  ['AdminItem', 'adminItems'],
  ['TodoistTask', 'todoistTasks'],
  ['WorkoutStatus', 'workoutStatus'],
  ['WeatherSnapshot', 'weatherSnapshot'],
  ['DiningMeal', 'diningMeals'],
  ['CampusEvent', 'campusEvents'],
  ['Settings', 'settings'],
]
const SHEET_STATUS_FIELDS = {
  assignments: 'status',
  exams: 'status',
  topics: 'status',
  projects: 'status',
  applications: 'status',
  adminItems: 'status',
}
const SHEET_LEVEL_FIELDS = {
  topics: 'level',
}

function getTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York'
}

function sanitizeText(value, maxLength = 180) {
  const normalizedValue = String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b(authorization|access_token|refresh_token|client_secret|api_key|token|secret)\b\s*[:=]\s*[^,\s}]+/gi, '$1=[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .trim()

  if (normalizedValue.length <= maxLength) {
    return normalizedValue
  }

  return `${normalizedValue.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`
}

function sanitizeError(value) {
  return sanitizeText(value, 240)
}

function sanitizeList(values, maxItems = MAX_SAMPLE_COUNT, maxLength = 120) {
  return [...new Set((Array.isArray(values) ? values : []).map((value) => sanitizeText(value, maxLength)).filter(Boolean))]
    .slice(0, maxItems)
}

function sanitizeSamples(values, maxItems = MAX_SAMPLE_COUNT, maxLength = 120) {
  return (Array.isArray(values) ? values : [])
    .map((value) => sanitizeText(value, maxLength))
    .filter(Boolean)
    .slice(0, maxItems)
}

function startOfLocalDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function getLocalDateKey(date = new Date()) {
  return [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

function parseLocalDate(value) {
  if (!value) {
    return null
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }

  const normalizedValue = String(value).trim()
  const isoDateOnly = normalizedValue.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)

  if (isoDateOnly) {
    const date = new Date(
      Number(isoDateOnly[1]),
      Number(isoDateOnly[2]) - 1,
      Number(isoDateOnly[3]),
    )

    return Number.isNaN(date.getTime()) ? null : date
  }

  const slashDate = normalizedValue.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?)?$/i)

  if (slashDate) {
    const year = slashDate[3].length === 2 ? Number(`20${slashDate[3]}`) : Number(slashDate[3])
    const date = new Date(year, Number(slashDate[1]) - 1, Number(slashDate[2]))

    return Number.isNaN(date.getTime()) ? null : date
  }

  const parsedDate = new Date(normalizedValue)

  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate
}

function formatLocalTime(value) {
  const date = parseLocalDate(value)

  if (!date) {
    return null
  }

  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function formatLocalDate(value) {
  const date = parseLocalDate(value)

  if (!date) {
    return null
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date)
}

function formatLocalDateTime(value) {
  const date = parseLocalDate(value)

  if (!date) {
    return null
  }

  return `${formatLocalDate(date)} ${formatLocalTime(date)}`
}

function getDaysUntil(value, now = new Date()) {
  const date = parseLocalDate(value)

  if (!date) {
    return null
  }

  return Math.ceil(
    (startOfLocalDay(date).getTime() - startOfLocalDay(now).getTime()) / DAY_IN_MS,
  )
}

function getTimingFlags(value, now = new Date()) {
  const daysUntil = getDaysUntil(value, now)

  return {
    daysUntil,
    isToday: daysUntil === 0,
    isTomorrow: daysUntil === 1,
    isNext7Days: daysUntil !== null && daysUntil >= 0 && daysUntil <= WEEK_DAYS,
  }
}

function addWarning(warnings, message) {
  const sanitizedMessage = sanitizeText(message, 280)

  if (sanitizedMessage && !warnings.includes(sanitizedMessage)) {
    warnings.push(sanitizedMessage)
  }
}

async function settleSnapshot(sourceName, loader) {
  try {
    const snapshot = await loader()
    const mode = String(snapshot?.mode ?? snapshot?.status ?? 'unknown')

    return {
      sourceName,
      mode,
      snapshot: snapshot ?? {},
      error: '',
    }
  } catch (error) {
    return {
      sourceName,
      mode: 'error',
      snapshot: {
        mode: 'error',
        message:
          error instanceof Error
            ? sanitizeError(error.message)
            : `Unable to load ${sourceName}.`,
      },
      error:
        error instanceof Error
          ? sanitizeError(error.message)
          : `Unable to load ${sourceName}.`,
    }
  }
}

function getSourceExists(result, key) {
  const snapshot = result.snapshot ?? {}

  if (key === 'sheets') {
    return Boolean(snapshot.tabs && typeof snapshot.tabs === 'object')
  }

  if (key === 'calendar') {
    return Array.isArray(snapshot.events)
  }

  if (key === 'todoist') {
    return Array.isArray(snapshot.tasks)
  }

  if (key === 'dining') {
    return Array.isArray(snapshot.meals)
  }

  if (key === 'brownEvents') {
    return Array.isArray(snapshot.events)
  }

  if (key === 'weather') {
    return Boolean(snapshot.current || snapshot.hourly || snapshot.daily)
  }

  return Boolean(snapshot && typeof snapshot === 'object')
}

function buildSourceSummary(result, key, rawCount, parsedCount) {
  const mode = result.mode

  return {
    exists: getSourceExists(result, key),
    mode,
    fetchSucceeded: mode === 'live' || mode === 'mock',
    rawCount,
    parsedCount,
    message: sanitizeText(result.error || result.snapshot?.message || '', 220),
  }
}

function normalizeEnumText(value) {
  return sanitizeText(value, 80)
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeStatus(value) {
  const normalizedValue = normalizeEnumText(value)

  return normalizedValue ? normalizedValue.replace(/\s+/g, '_') : null
}

function normalizePriority(value) {
  const numericValue = Number(value)

  if (Number.isFinite(numericValue)) {
    return Math.max(1, Math.min(5, Math.round(numericValue)))
  }

  const normalizedValue = normalizeEnumText(value)

  if (['urgent', 'critical'].includes(normalizedValue)) {
    return 5
  }

  if (normalizedValue === 'high') {
    return 4
  }

  if (['medium', 'normal'].includes(normalizedValue)) {
    return 3
  }

  if (normalizedValue === 'low') {
    return 1
  }

  return null
}

function getPriorityValue(row) {
  const priority = normalizePriority(row?.priorityValue ?? row?.priority)

  return priority ?? 1
}

function isOpenSheetStatus(status) {
  const normalizedStatus = normalizeEnumText(status)

  return !['done', 'complete', 'completed', 'submitted', 'closed', 'archived', 'declined', 'withdrawn'].some((closedStatus) =>
    normalizedStatus.includes(closedStatus),
  )
}

function isActiveProjectStatus(status) {
  const normalizedStatus = normalizeEnumText(status)

  return ['active', 'in progress', 'current', 'ongoing', 'working'].some((activeStatus) =>
    normalizedStatus.includes(activeStatus),
  )
}

function isActiveApplicationStatus(status) {
  const normalizedStatus = normalizeEnumText(status)

  return [
    'active',
    'considering',
    'in progress',
    'working',
    'drafting',
    'follow up',
    'follow-up',
    'reviewing',
    'interviewing',
    'interview',
    'offered',
    'waiting',
    'pending',
  ].some((activeStatus) => normalizedStatus.includes(activeStatus))
}

function normalizeBoolean(value) {
  if (value === true) {
    return true
  }

  if (value === false) {
    return false
  }

  return ['1', 'checked', 'true', 'x', 'yes'].includes(String(value ?? '').trim().toLowerCase())
}

function isUnusableActionText(value) {
  const normalizedValue = normalizeEnumText(value)

  return !normalizedValue ||
    ['none', 'n/a', 'na', 'tbd', 'todo', 'unknown', '-', '--'].includes(normalizedValue) ||
    normalizedValue.includes('choose the next concrete action')
}

function getNextActionText(value) {
  return isUnusableActionText(value) ? NEXT_ACTION_FALLBACK : sanitizeText(value, 140)
}

function getLastWorkText(value) {
  return parseLocalDate(value) ? sanitizeText(value, 100) : LAST_WORK_FALLBACK
}

function getRowNumber(row, index) {
  return Number(row?.rowNumber) || index + 2
}

function getRawTitle(row, keys) {
  for (const key of keys) {
    const value = sanitizeText(row?.[key], 140)

    if (value) {
      return value
    }
  }

  return ''
}

function buildBaseEntity({
  source,
  entityType,
  title,
  rawDateTime = null,
  parsedDate = null,
  normalizedStatus = null,
  normalizedPriority = null,
  urgency = 1,
  isActionable = false,
  isContextOnly = false,
  includeInDirectCards = false,
  includeInCombinedContext = false,
  hidden = false,
  reason = '',
  now,
}) {
  const timing = getTimingFlags(parsedDate, now)

  return {
    source,
    entityType,
    title: sanitizeText(title || '(missing title)', 140),
    rawDateTime,
    parsedLocalDate: parsedDate ? getLocalDateKey(parseLocalDate(parsedDate)) : null,
    parsedLocalTime: parsedDate ? formatLocalTime(parsedDate) : null,
    normalizedStatus,
    normalizedPriority,
    urgency,
    isToday: timing.isToday,
    isTomorrow: timing.isTomorrow,
    isNext7Days: timing.isNext7Days,
    isActionable,
    isContextOnly,
    includeInDirectCards,
    includeInCombinedContext,
    hidden,
    reason: sanitizeText(reason, 220),
  }
}

function buildCalendarEntities(snapshot = {}, now = new Date(), warnings = []) {
  const events = Array.isArray(snapshot.events) ? snapshot.events : []

  return events.map((event, index) => {
    const title = sanitizeText(event.title || event.summary, 140)
    const start = parseLocalDate(event.start)
    const end = parseLocalDate(event.end)
    const timing = getTimingFlags(start, now)
    const hidden = !title || !start || !end
    const includeInTodaySchedule = timing.isToday && !hidden
    const includeInWeekForecast = timing.isNext7Days && !hidden

    if (!title) {
      addWarning(warnings, `Google Calendar event ${index + 1} is missing a title.`)
    }

    if (!event.start || !start) {
      addWarning(warnings, `Google Calendar event "${title || 'untitled'}" has malformed or missing start time.`)
    }

    if (!event.end || !end) {
      addWarning(warnings, `Google Calendar event "${title || 'untitled'}" has malformed or missing end time.`)
    }

    if (timing.isNext7Days && !includeInWeekForecast) {
      addWarning(warnings, `Google Calendar event "${title || 'untitled'}" is in the next 7 days but is not included in WeekForecast.`)
    }

    return {
      ...buildBaseEntity({
        source: SOURCE_NAMES.calendar,
        entityType: 'calendar_event',
        title,
        rawDateTime: {
          start: sanitizeText(event.start, 80),
          end: sanitizeText(event.end, 80),
        },
        parsedDate: start,
        urgency: timing.isToday ? 3 : timing.isNext7Days ? 2 : 1,
        isActionable: false,
        isContextOnly: true,
        includeInDirectCards: false,
        includeInCombinedContext: includeInWeekForecast,
        hidden,
        reason: hidden
          ? 'Hidden because title or start/end time is missing or malformed.'
          : includeInTodaySchedule
            ? 'Included in TodaySchedule and WeekForecast calendar context.'
            : includeInWeekForecast
              ? 'Included in WeekForecast calendar context.'
              : 'Outside the current calendar context window.',
        now,
      }),
      id: sanitizeText(event.id ?? `${title}-${index}`, 100),
      startLocal: formatLocalDateTime(start),
      endLocal: formatLocalDateTime(end),
      localDate: start ? getLocalDateKey(start) : null,
      localTime: start ? formatLocalTime(start) : null,
      allDay: Boolean(event.isAllDay),
      location: sanitizeText(event.location, 120),
      includeInTodaySchedule,
      includeInWeekForecast,
    }
  })
}

function warnMalformedDate(warnings, sourceLabel, title, fieldName, value) {
  if (sanitizeText(value) && !parseLocalDate(value)) {
    addWarning(warnings, `${sourceLabel}: "${title || 'untitled'}" has malformed ${fieldName}; fallback or null parsing used.`)
  }
}

function warnMissingTitle(warnings, sourceLabel, row, index, titleKey = 'title/name') {
  addWarning(warnings, `${sourceLabel} row ${getRowNumber(row, index)} missing ${titleKey}; row was dropped from parsed actionable entities.`)
}

function buildSheetEntity({
  row,
  index,
  group,
  entityType,
  titleKeys,
  dateKey,
  sourceLabel,
  directRule,
  combinedRule,
  contextOnly = false,
  warnings,
  now,
}) {
  const title = getRawTitle(row, titleKeys)
  const rawDate = dateKey ? sanitizeText(row?.[dateKey], 80) : ''
  const parsedDate = rawDate ? parseLocalDate(rawDate) : null
  const rawStatus = sanitizeText(row?.status, 80)
  const normalizedStatus = normalizeStatus(rawStatus)
  const rawPriority = sanitizeText(row?.priority ?? row?.priorityValue, 60)
  const normalizedPriority = getPriorityValue(row)
  const open = isOpenSheetStatus(rawStatus)
  const daysUntil = parsedDate ? getDaysUntil(parsedDate, now) : null
  const rawNextStep = sanitizeText(row?.nextStep ?? row?.nextAction ?? row?.next ?? row?.action, 160)
  const parsedNextStep = getNextActionText(rawNextStep)
  const rawLastWork = sanitizeText(row?.lastWork ?? row?.lastStep ?? row?.lastWorked, 100)
  const parsedLastWork = getLastWorkText(rawLastWork)
  const malformedLastWork = Boolean(rawLastWork && !parseLocalDate(rawLastWork))
  const dropped = !title
  const direct = !dropped && Boolean(directRule({
    row,
    title,
    open,
    parsedDate,
    daysUntil,
    priority: normalizedPriority,
    rawStatus,
    rawNextStep,
  }))
  const combined = !dropped && Boolean(combinedRule({
    row,
    title,
    open,
    parsedDate,
    daysUntil,
    priority: normalizedPriority,
    rawStatus,
    rawNextStep,
  }))
  const hidden = dropped || (!direct && !combined && !contextOnly)
  const fallbackNotes = [
    !rawNextStep || parsedNextStep === NEXT_ACTION_FALLBACK ? `next action fallback: ${NEXT_ACTION_FALLBACK}` : '',
    parsedLastWork === LAST_WORK_FALLBACK ? `last work fallback: ${LAST_WORK_FALLBACK}` : '',
  ].filter(Boolean)

  if (dropped) {
    warnMissingTitle(warnings, sourceLabel, row, index, titleKeys.join('/'))
  }

  if (rawDate) {
    warnMalformedDate(warnings, sourceLabel, title, dateKey, rawDate)
  }

  if (malformedLastWork) {
    addWarning(warnings, `${sourceLabel} row ${getRowNumber(row, index)} "${title || 'untitled'}" has malformed lastWork; using ${LAST_WORK_FALLBACK}. Row remains eligible if other fields qualify.`)
  }

  return {
    ...buildBaseEntity({
      source: SOURCE_NAMES.sheets,
      entityType,
      title,
      rawDateTime: rawDate || null,
      parsedDate,
      normalizedStatus,
      normalizedPriority,
      urgency:
        daysUntil !== null && daysUntil < 0
          ? 5
          : daysUntil !== null && daysUntil <= 1
            ? 4
            : normalizedPriority >= 4
              ? 3
              : 2,
      isActionable: !dropped && open && (direct || combined),
      isContextOnly: contextOnly || (!direct && combined),
      includeInDirectCards: direct,
      includeInCombinedContext: combined,
      hidden,
      reason: dropped
        ? 'Dropped because title/name is missing.'
        : !open
          ? `Hidden because status is closed/noise: ${rawStatus || 'blank'}.`
          : direct
            ? `Direct card candidate${combined ? ' and combined context contribution' : ''}. ${fallbackNotes.join('; ')}`.trim()
            : combined
              ? `Combined context contribution. ${fallbackNotes.join('; ')}`.trim()
              : `No current direct/context signal. ${fallbackNotes.join('; ')}`.trim(),
      now,
    }),
    group,
    rowNumber: getRowNumber(row, index),
    rawStatus,
    rawPriority,
    rawNextStep,
    parsedNextStep,
    rawLastWork,
    parsedLastWork,
    fallbackUsed: {
      nextStep: parsedNextStep === NEXT_ACTION_FALLBACK,
      lastWork: parsedLastWork === LAST_WORK_FALLBACK,
    },
    malformed: {
      date: Boolean(rawDate && !parsedDate),
      lastWork: malformedLastWork,
    },
    dropped,
  }
}

function buildAssignmentEntities(rows, now, warnings) {
  return rows.map((row, index) =>
    buildSheetEntity({
      row,
      index,
      group: 'assignments',
      entityType: 'assignment',
      titleKeys: ['assignment', 'title', 'name'],
      dateKey: 'dueDate',
      sourceLabel: 'Google Sheets assignments',
      directRule: ({ open, daysUntil, priority, row: assignment }) => {
        const estimatedText = `${assignment.estimatedTimeCommitment ?? ''} ${assignment.timeLeft ?? ''}`.toLowerCase()
        const hasHighWorkload = /\b([4-9]|1\d)\s*(h|hr|hrs|hour|hours)\b/.test(estimatedText) || estimatedText.includes('high')

        return open && (
          (daysUntil !== null && daysUntil <= WEEK_DAYS) ||
          priority >= 3 ||
          hasHighWorkload
        )
      },
      combinedRule: ({ open, daysUntil }) => open && daysUntil !== null && daysUntil <= WEEK_DAYS,
      warnings,
      now,
    }),
  )
}

function buildExamEntities(rows, now, warnings) {
  return rows.map((row, index) =>
    buildSheetEntity({
      row,
      index,
      group: 'exams',
      entityType: 'exam',
      titleKeys: ['title', 'exam', 'name'],
      dateKey: 'date',
      sourceLabel: 'Google Sheets exams',
      directRule: ({ open, daysUntil, priority }) =>
        open && (
          (daysUntil !== null && daysUntil >= 0 && daysUntil <= WEEK_DAYS) ||
          priority >= 3
        ),
      combinedRule: ({ open, daysUntil }) => open && daysUntil !== null && daysUntil >= 0 && daysUntil <= WEEK_DAYS,
      warnings,
      now,
    }),
  )
}

function buildTopicEntities(rows, now, warnings) {
  return rows.map((row, index) => {
    const topicEntity = buildSheetEntity({
      row,
      index,
      group: 'topics',
      entityType: 'topic',
      titleKeys: ['topic', 'title', 'name'],
      dateKey: 'reviewDate',
      sourceLabel: 'Google Sheets topics',
      directRule: ({ open, daysUntil, priority, row: topic }) => {
        const level = normalizeEnumText(topic.level ?? topic.understanding ?? topic.mastery)
        const lowUnderstanding = ['basic', 'shaky', 'low', 'weak', 'unclear'].some((term) => level.includes(term))

        return open && (
          (daysUntil !== null && daysUntil <= 1) ||
          priority >= 3 ||
          lowUnderstanding
        )
      },
      combinedRule: ({ open, daysUntil, row: topic }) =>
        open &&
        !normalizeBoolean(topic.obsidian) &&
        daysUntil !== null &&
        daysUntil >= 0 &&
        daysUntil <= WEEK_DAYS,
      warnings,
      now,
    })
    const rawLevel = sanitizeText(row?.level ?? row?.understanding ?? row?.mastery, 80)

    return {
      ...topicEntity,
      rawLevel,
      normalizedLevel: normalizeStatus(rawLevel),
    }
  })
}

function buildProjectEntities(rows, now, warnings) {
  return rows.map((row, index) =>
    buildSheetEntity({
      row,
      index,
      group: 'projects',
      entityType: 'project',
      titleKeys: ['project', 'title', 'name'],
      dateKey: 'deadline',
      sourceLabel: 'Google Sheets projects',
      directRule: ({ rawStatus }) => isActiveProjectStatus(rawStatus),
      combinedRule: ({ open }) => open,
      warnings,
      now,
    }),
  )
}

function buildApplicationEntities(rows, now, warnings) {
  return rows.map((row, index) =>
    buildSheetEntity({
      row,
      index,
      group: 'applications',
      entityType: 'application',
      titleKeys: ['company', 'position', 'title', 'name'],
      dateKey: 'deadline',
      sourceLabel: 'Google Sheets applications',
      directRule: ({ rawStatus, rawNextStep, daysUntil }) =>
        isActiveApplicationStatus(rawStatus) ||
        !isUnusableActionText(rawNextStep) ||
        (daysUntil !== null && daysUntil <= 14),
      combinedRule: ({ open, daysUntil, rawStatus }) =>
        open &&
        (
          isActiveApplicationStatus(rawStatus) ||
          (daysUntil !== null && daysUntil <= 14)
        ),
      warnings,
      now,
    }),
  )
}

function buildAdminEntities(rows, now, warnings) {
  return rows.map((row, index) =>
    buildSheetEntity({
      row,
      index,
      group: 'admin',
      entityType: 'admin_item',
      titleKeys: ['item', 'title', 'name'],
      dateKey: 'deadline',
      sourceLabel: 'Google Sheets admin',
      directRule: ({ open, daysUntil, priority, row: adminItem }) =>
        open && (
          priority >= 3 ||
          (daysUntil !== null && daysUntil <= SOON_DAYS) ||
          Boolean(sanitizeText(adminItem.waitingOn, 120))
        ),
      combinedRule: ({ open, daysUntil, priority, row: adminItem }) =>
        open && (
          (daysUntil !== null && daysUntil <= WEEK_DAYS) ||
          priority >= 3 ||
          Boolean(sanitizeText(adminItem.waitingOn, 120))
        ),
      warnings,
      now,
    }),
  )
}

function collectDistinctValues(rows, field) {
  const raw = sanitizeList(rows.map((row) => row?.[field]), 20, 80)

  return {
    raw,
    normalized: sanitizeList(raw.map(normalizeStatus), 20, 80),
  }
}

function buildSheetsEntities(snapshot = {}, now = new Date(), warnings = []) {
  const tabs = snapshot.tabs ?? {}
  const assignments = buildAssignmentEntities(Array.isArray(tabs.assignments) ? tabs.assignments : [], now, warnings)
  const exams = buildExamEntities(Array.isArray(tabs.exams) ? tabs.exams : [], now, warnings)
  const topics = buildTopicEntities(Array.isArray(tabs.topics) ? tabs.topics : [], now, warnings)
  const projects = buildProjectEntities(Array.isArray(tabs.projects) ? tabs.projects : [], now, warnings)
  const applications = buildApplicationEntities(Array.isArray(tabs.applications) ? tabs.applications : [], now, warnings)
  const adminItems = buildAdminEntities(Array.isArray(tabs.admin) ? tabs.admin : [], now, warnings)
  const statusValues = Object.fromEntries(
    Object.entries(SHEET_STATUS_FIELDS).map(([group, field]) => [
      group,
      collectDistinctValues(
        Array.isArray(tabs[group === 'adminItems' ? 'admin' : group]) ? tabs[group === 'adminItems' ? 'admin' : group] : [],
        field,
      ),
    ]),
  )
  const levelValues = Object.fromEntries(
    Object.entries(SHEET_LEVEL_FIELDS).map(([group, field]) => [
      group,
      collectDistinctValues(Array.isArray(tabs[group]) ? tabs[group] : [], field),
    ]),
  )
  const fallbackSummary = [
    ...assignments,
    ...projects,
    ...applications,
    ...adminItems,
  ].reduce(
    (summary, entity) => ({
      nextActionFallbackCount: summary.nextActionFallbackCount + Number(entity.fallbackUsed.nextStep),
      lastWorkFallbackCount: summary.lastWorkFallbackCount + Number(entity.fallbackUsed.lastWork),
      malformedLastWorkCount: summary.malformedLastWorkCount + Number(entity.malformed.lastWork),
      droppedCount: summary.droppedCount + Number(entity.dropped),
    }),
    {
      nextActionFallbackCount: 0,
      lastWorkFallbackCount: 0,
      malformedLastWorkCount: 0,
      droppedCount: 0,
    },
  )

  for (const [tabName, diagnostics] of Object.entries(snapshot.tabDiagnostics ?? {})) {
    if (!diagnostics?.exists) {
      addWarning(warnings, `Google Sheets expected tab missing: ${tabName}.`)
    }
  }

  return {
    assignments,
    exams,
    topics,
    projects,
    applications,
    adminItems,
    settingsRows: Array.isArray(tabs.settings) ? tabs.settings : [],
    statusValues,
    levelValues,
    fallbackSummary,
  }
}

function normalizeTodoistLabels(task) {
  return Array.isArray(task?.labels)
    ? task.labels.map((label) => sanitizeText(label, 80)).filter(Boolean)
    : []
}

function getTodoistDueDate(task) {
  return task?.dueDate || task?.due?.date || task?.due?.datetime || null
}

function isWaitingTodoistTask(task) {
  const labels = normalizeTodoistLabels(task).map((label) => label.toLowerCase())

  return labels.some((label) => ['waiting', 'wait', 'blocked', 'on hold', 'follow-up', 'follow up'].includes(label))
}

function hasActionableTodoistLabel(task) {
  const labels = normalizeTodoistLabels(task).map((label) => label.toLowerCase())

  return labels.some((label) => ['waiting', 'wait', 'blocked', 'on hold', 'follow-up', 'follow up', 'next', 'action'].includes(label))
}

function buildTodoistEntities(snapshot = {}, now = new Date(), warnings = []) {
  const tasks = Array.isArray(snapshot.tasks) ? snapshot.tasks : []
  const todayKey = getLocalDateKey(now)

  return tasks.map((task, index) => {
    const title = sanitizeText(task.content || task.title, 140)
    const due = getTodoistDueDate(task)
    const parsedDue = due ? parseLocalDate(due) : null
    const daysUntil = parsedDue ? getDaysUntil(parsedDue, now) : null
    const isToday = daysUntil === 0
    const isOverdue = daysUntil !== null ? daysUntil < 0 : Boolean(task.isOverdue)
    const isUpcoming = daysUntil !== null && daysUntil > 0
    const isWaiting = isWaitingTodoistTask(task)
    const isActionable = Boolean(title && (parsedDue || isWaiting || hasActionableTodoistLabel(task)))
    const includeInDirectCards = Boolean(
      isActionable &&
      (
        isToday ||
        isOverdue ||
        (daysUntil !== null && daysUntil >= 0 && daysUntil <= SOON_DAYS) ||
        Number(task.priority ?? 0) >= 4 ||
        isWaiting
      ),
    )
    const includeInCombinedContext = Boolean(
      isActionable &&
      (
        isToday ||
        isOverdue ||
        (daysUntil !== null && daysUntil >= 0 && daysUntil <= WEEK_DAYS) ||
        Number(task.priority ?? 0) >= 4 ||
        isWaiting
      ),
    )
    const hidden = !title || !isActionable

    if (!title) {
      addWarning(warnings, `Todoist task ${index + 1} is missing a title.`)
    }

    if (due && !parsedDue) {
      addWarning(warnings, `Todoist task "${title || 'untitled'}" has malformed due date: ${sanitizeText(due, 80)}.`)
    }

    if (due === todayKey && !isToday) {
      addWarning(warnings, `Todoist task "${title || 'untitled'}" has due.date ${todayKey} but was not counted as due today.`)
    }

    return {
      ...buildBaseEntity({
        source: SOURCE_NAMES.todoist,
        entityType: 'todoist_task',
        title,
        rawDateTime: due ? sanitizeText(due, 80) : null,
        parsedDate: parsedDue,
        normalizedStatus: sanitizeText(task.status ?? (task.completed ? 'completed' : 'open'), 80).toLowerCase(),
        normalizedPriority: normalizePriority(task.priority),
        urgency: isOverdue ? 5 : isToday ? 4 : Number(task.priority ?? 0) >= 4 ? 3 : 2,
        isActionable,
        isContextOnly: includeInCombinedContext && !includeInDirectCards,
        includeInDirectCards,
        includeInCombinedContext,
        hidden,
        reason: hidden
          ? 'Hidden because task has no due date or actionable/waiting label.'
          : includeInDirectCards
            ? 'Direct Todoist card candidate from due date, waiting label, priority, or overdue status.'
            : 'Combined context contribution from Todoist due date or label.',
        now,
      }),
      rawDueDate: due ? sanitizeText(due, 80) : null,
      parsedLocalDate: parsedDue ? getLocalDateKey(parsedDue) : null,
      isOverdue,
      isUpcoming,
      isWaiting,
      dueToday: isToday,
      dueTodayCounted: isToday,
      labels: normalizeTodoistLabels(task),
      projectName: sanitizeText(task.projectName, 100),
      priority: task.priority ?? null,
      status: sanitizeText(task.status ?? (task.completed ? 'completed' : 'open'), 80),
    }
  })
}

function getRecoveryBand(whoopSnapshot = {}) {
  return whoopSnapshot.recovery?.statusLabel ?? whoopSnapshot.readiness?.label ?? null
}

function getStrainBand(whoopSnapshot = {}) {
  return whoopSnapshot.strain?.statusLabel ?? whoopSnapshot.energy?.planningSignal ?? null
}

function buildWhoopEntity(snapshot = {}, now = new Date()) {
  const recoveryAvailable = Boolean(snapshot.recovery)
  const sleepAvailable = Boolean(snapshot.sleep)
  const strainAvailable = Boolean(snapshot.strain)
  const workoutToday = Boolean(snapshot.workouts?.loggedToday)
  const include = snapshot.mode === 'live' && (
    recoveryAvailable ||
    sleepAvailable ||
    strainAvailable ||
    workoutToday
  )

  return {
    ...buildBaseEntity({
      source: SOURCE_NAMES.whoop,
      entityType: 'workout_status',
      title: 'WHOOP status',
      normalizedStatus: snapshot.mode ?? 'unknown',
      urgency: include ? 2 : 1,
      isActionable: false,
      isContextOnly: true,
      includeInDirectCards: include,
      includeInCombinedContext: include,
      hidden: !include,
      reason: include
        ? 'WHOOP readiness, recovery, sleep, strain, or workout presence is available.'
        : 'WHOOP data is not live or has no usable health context.',
      now,
    }),
    connected: Boolean(snapshot.connected),
    recoveryAvailable,
    sleepAvailable,
    strainAvailable,
    workoutToday,
    recoveryBand: sanitizeText(getRecoveryBand(snapshot), 80) || null,
    strainBand: sanitizeText(getStrainBand(snapshot), 80) || null,
    includeInHealthCard: include,
    includeInScheduleContext: include,
    includeInAIContext: include,
  }
}

function getWeatherImpactFlags(snapshot = {}) {
  const impacts = snapshot.impacts && typeof snapshot.impacts === 'object'
    ? snapshot.impacts
    : {}

  return {
    today: sanitizeList(impacts.today, 12, 80),
    next24Hours: sanitizeList(impacts.next24Hours, 12, 80),
    next7Days: sanitizeList(impacts.next7Days, 12, 80),
  }
}

function buildWeatherEntity(snapshot = {}, now = new Date(), warnings = []) {
  const hourly = Array.isArray(snapshot.hourly) ? snapshot.hourly : []
  const daily = Array.isArray(snapshot.daily) ? snapshot.daily : []
  const impactFlags = getWeatherImpactFlags(snapshot)
  const hasCurrent = Boolean(snapshot.current)
  const include = snapshot.mode === 'live' && hasCurrent

  if (snapshot.mode === 'live' && hourly.length === 0) {
    addWarning(warnings, 'Weather hourly unavailable.')
  }

  if (snapshot.mode === 'live' && daily.length === 0) {
    addWarning(warnings, 'Weather daily unavailable.')
  }

  return {
    ...buildBaseEntity({
      source: SOURCE_NAMES.weather,
      entityType: 'weather_snapshot',
      title: snapshot.location ? `Weather: ${snapshot.location}` : 'Weather snapshot',
      normalizedStatus: snapshot.mode ?? 'unknown',
      urgency: impactFlags.today.length || impactFlags.next24Hours.length ? 2 : 1,
      isActionable: false,
      isContextOnly: true,
      includeInDirectCards: include,
      includeInCombinedContext: include,
      hidden: !include,
      reason: include
        ? 'Weather snapshot can feed weather card and schedule/AI context.'
        : 'Weather snapshot is missing live current conditions.',
      now,
    }),
    location: sanitizeText(snapshot.location, 120) || null,
    updatedAt: snapshot.updatedAt ?? null,
    hasCurrent,
    hourlyCount: hourly.length,
    dailyCount: daily.length,
    impactFlags,
    hourlySamples: hourly.slice(0, 4).map((entry) => ({
      localTime: entry.localTime ?? entry.timeLocal ?? null,
      condition: sanitizeText(entry.condition, 80),
      temperature: entry.temperature ?? null,
      precipitationChance: entry.precipitationChance ?? null,
      wind: entry.wind ?? entry.windSpeed ?? null,
    })),
    dailySamples: daily.slice(0, 4).map((entry) => ({
      date: entry.date ?? null,
      condition: sanitizeText(entry.condition, 80),
      high: entry.high ?? null,
      low: entry.low ?? null,
      precipitationChance: entry.precipitationChance ?? null,
      notableFlags: sanitizeList(entry.notableFlags, 8, 80),
    })),
    includeInWeatherCard: include,
    includeInScheduleContext: include,
    includeInAIContext: include,
  }
}

function isMealToday(meal, now) {
  const parsedDate = parseLocalDate(meal?.date)

  return Boolean(parsedDate && getLocalDateKey(parsedDate) === getLocalDateKey(now))
}

function buildDiningEntities(snapshot = {}, now = new Date(), warnings = []) {
  const meals = Array.isArray(snapshot.meals) ? snapshot.meals : []
  const todayMeals = meals.filter((meal) => isMealToday(meal, now))
  const lunchMeals = todayMeals.filter((meal) => /lunch/i.test(String(meal.meal ?? '')))
  const dinnerMeals = todayMeals.filter((meal) => /dinner/i.test(String(meal.meal ?? '')))

  if (snapshot.mode === 'live' && !lunchMeals.length) {
    addWarning(warnings, 'Brown Dining lunch unavailable for today.')
  }

  if (snapshot.mode === 'live' && !dinnerMeals.length) {
    addWarning(warnings, 'Brown Dining dinner unavailable for today.')
  }

  return todayMeals.map((meal, index) => {
    const title = [meal.meal, meal.diningHall].map((part) => sanitizeText(part, 80)).filter(Boolean).join(' at ')
    const itemCount = Array.isArray(meal.items) ? meal.items.length : 0
    const include = snapshot.mode === 'live' && itemCount > 0

    if (!meal.date || !parseLocalDate(meal.date)) {
      addWarning(warnings, `Brown Dining meal "${title || index + 1}" has malformed or missing date.`)
    }

    return {
      ...buildBaseEntity({
        source: SOURCE_NAMES.dining,
        entityType: 'dining_meal',
        title: title || 'Brown Dining meal',
        rawDateTime: sanitizeText(meal.date, 80) || null,
        parsedDate: parseLocalDate(meal.date),
        normalizedStatus: snapshot.mode ?? 'unknown',
        urgency: 1,
        isActionable: false,
        isContextOnly: false,
        includeInDirectCards: include,
        includeInCombinedContext: include,
        hidden: !include,
        reason: include
          ? 'Dining meal has menu items and can become a dining card/context item.'
          : 'Dining meal has no usable item list.',
        now,
      }),
      diningHall: sanitizeText(meal.diningHall, 100),
      meal: sanitizeText(meal.meal, 80),
      optionCount: itemCount,
      optionSamples: sanitizeList(meal.items, 5, 100),
      lunchExists: lunchMeals.length > 0,
      dinnerExists: dinnerMeals.length > 0,
      lunchOptionCount: lunchMeals.reduce((count, lunch) => count + (Array.isArray(lunch.items) ? lunch.items.length : 0), 0),
      dinnerOptionCount: dinnerMeals.reduce((count, dinner) => count + (Array.isArray(dinner.items) ? dinner.items.length : 0), 0),
      includeInDiningCards: include,
      includeInAIContext: include,
    }
  })
}

function buildBrownEventEntities(snapshot = {}, now = new Date(), warnings = []) {
  const events = Array.isArray(snapshot.events) ? snapshot.events : []

  return events.map((event, index) => {
    const title = sanitizeText(event.title, 140)
    const start = parseLocalDate(event.start ?? event.date)
    const timing = getTimingFlags(start, now)
    const hidden = !title || !start
    const include = !hidden && timing.isNext7Days && snapshot.mode === 'live'

    if (!title) {
      addWarning(warnings, `Brown Events event ${index + 1} is missing a title.`)
    }

    if (!event.start || !start) {
      addWarning(warnings, `Brown Events event "${title || 'untitled'}" has malformed or missing date/time.`)
    }

    return {
      ...buildBaseEntity({
        source: SOURCE_NAMES.brownEvents,
        entityType: 'campus_event',
        title,
        rawDateTime: sanitizeText(event.start ?? event.date, 80) || null,
        parsedDate: start,
        normalizedStatus: snapshot.mode ?? 'unknown',
        normalizedPriority: normalizePriority(event.relevanceScore),
        urgency: timing.isToday || timing.isTomorrow ? 2 : 1,
        isActionable: include,
        isContextOnly: false,
        includeInDirectCards: include,
        includeInCombinedContext: include,
        hidden,
        reason: hidden
          ? 'Hidden because Brown event title or date/time is missing.'
          : include
            ? 'Brown public campus event remains distinct from Google Calendar and can feed campus cards/context.'
            : 'Brown public campus event is outside the next-7-day window or source is not live.',
        now,
      }),
      date: start ? getLocalDateKey(start) : null,
      time: start ? formatLocalTime(start) : null,
      location: sanitizeText(event.location, 120),
      category: sanitizeText(event.category, 80),
      includeAsContextCard: include,
      includeInWeekForecast: include,
    }
  })
}

function getSettingValue(settingsRows, patterns) {
  const row = (Array.isArray(settingsRows) ? settingsRows : []).find((settingRow) => {
    const settingName = String(settingRow?.setting ?? settingRow?.name ?? settingRow?.key ?? '').toLowerCase()

    return patterns.some((pattern) => pattern.test(settingName))
  })

  return sanitizeText(row?.value ?? row?.settingValue ?? '', 160) || null
}

function getSettingsLocation(settingsRows) {
  return getSettingValue(settingsRows, [
    /weather.*location/,
    /location/,
    /city/,
    /home.*base/,
  ])
}

function buildSettingsEntity(settingsRows = [], now = new Date()) {
  const notificationPreferences = settingsRows
    .filter((row) => /notification|notify|alert/i.test(String(row.setting ?? row.name ?? '')))
    .slice(0, 5)
    .map((row) => ({
      setting: sanitizeText(row.setting ?? row.name, 100),
      value: sanitizeText(row.value ?? row.settingValue, 120),
    }))
  const enabledSourcesValue = getSettingValue(settingsRows, [
    /enabled.*sources?/,
    /sources?.*enabled/,
    /active.*sources?/,
  ])
  const exists = settingsRows.length > 0

  return {
    ...buildBaseEntity({
      source: SOURCE_NAMES.settings,
      entityType: 'settings',
      title: 'Settings/preferences',
      normalizedStatus: exists ? 'available' : 'missing',
      urgency: 1,
      isActionable: false,
      isContextOnly: true,
      includeInDirectCards: false,
      includeInCombinedContext: exists,
      hidden: !exists,
      reason: exists
        ? 'Settings/preferences rows are available for schedule/context defaults.'
        : 'Settings/preferences were not loaded as a source.',
      now,
    }),
    exists,
    wakeTime: getSettingValue(settingsRows, [/wake/]),
    sleepTime: getSettingValue(settingsRows, [/sleep/, /bedtime/]),
    preferredFocusBlockSize: getSettingValue(settingsRows, [
      /focus.*block/,
      /deep.*work.*block/,
      /minimum.*work.*block/,
      /ideal.*work.*block/,
    ]),
    location: getSettingsLocation(settingsRows),
    enabledSources: enabledSourcesValue
      ? enabledSourcesValue.split(/[,;]/).map((value) => sanitizeText(value, 80)).filter(Boolean)
      : [],
    notificationPreferences,
  }
}

function normalizeWeatherForWeekContext(snapshot = {}) {
  return {
    ...snapshot,
    hourly: (Array.isArray(snapshot.hourly) ? snapshot.hourly : []).map((entry) => ({
      ...entry,
      timeLocal: entry.timeLocal ?? entry.localTime ?? null,
      windSpeed: entry.windSpeed ?? entry.wind ?? null,
    })),
    daily: (Array.isArray(snapshot.daily) ? snapshot.daily : []).map((entry) => ({
      ...entry,
      windSpeed: entry.windSpeed ?? entry.wind ?? null,
    })),
    current: snapshot.current
      ? {
          ...snapshot.current,
          windSpeed: snapshot.current.windSpeed ?? snapshot.current.wind ?? null,
        }
      : null,
  }
}

function summarizeTodaySchedule(engine = {}, scheduleContext = {}) {
  const todaySchedule = engine.todaySchedule ?? null
  const contextToday = scheduleContext.today ?? {}
  const fixedEvents = Array.isArray(todaySchedule?.fixedCalendarEvents)
    ? todaySchedule.fixedCalendarEvents
    : []
  const deadlines = Array.isArray(todaySchedule?.deadlinesTodayTomorrow)
    ? todaySchedule.deadlinesTodayTomorrow
    : []
  const todayExams = (Array.isArray(todaySchedule?.examsTodayTomorrowSoon) ? todaySchedule.examsTodayTomorrowSoon : [])
    .filter((exam) => exam.daysUntilExam === 0)
  const assignmentsDueOrOverdue = deadlines
    .filter((item) => item.type === 'assignment' && Number(item.daysUntilDue) <= 0)
  const todoistDueToday = Array.isArray(todaySchedule?.todoistDueToday)
    ? todaySchedule.todoistDueToday
    : []

  return {
    todayScheduleExists: Boolean(todaySchedule),
    todayCalendarEventCount: fixedEvents.length,
    todayCalendarEventTitles: sanitizeList(fixedEvents.map((event) => event.title), 12, 120),
    openBlockCount: Array.isArray(todaySchedule?.candidateWorkBlocks)
      ? todaySchedule.candidateWorkBlocks.length
      : Array.isArray(contextToday.openBlocks)
        ? contextToday.openBlocks.length
        : 0,
    examTodayCount: todayExams.length,
    examsTodayTitles: sanitizeList(todayExams.map((exam) => exam.title), 12, 120),
    assignmentDueOrOverdueCount: assignmentsDueOrOverdue.length,
    assignmentDueOrOverdueTitles: sanitizeList(assignmentsDueOrOverdue.map((item) => item.title), 12, 120),
    todoistDueTodayCount: todoistDueToday.length,
    todoistDueTodayTitles: sanitizeList(todoistDueToday.map((task) => task.title), 12, 120),
    workoutStatusIncluded: Boolean(todaySchedule?.workoutStatus || contextToday.workoutStatus),
    mealWindowsIncluded: Array.isArray(todaySchedule?.mealWindows)
      ? todaySchedule.mealWindows.length > 0
      : Array.isArray(contextToday.mealWindows) && contextToday.mealWindows.length > 0,
  }
}

function summarizeLookAhead(engine = {}) {
  const lookAhead = engine.lookAheadSchedule ?? null
  const days = Array.isArray(lookAhead?.days) ? lookAhead.days : []
  const calendarEvents = days.flatMap((day) => Array.isArray(day.calendarEvents) ? day.calendarEvents : [])
  const actualObjects = calendarEvents.filter((event) => event && typeof event === 'object')

  return {
    lookAheadExists: Boolean(lookAhead),
    lookAheadCalendarEventCount: calendarEvents.length,
    lookAheadCalendarEventTitles: sanitizeList(calendarEvents.map((event) => event?.title), 20, 120),
    lookAheadExamCount: days.reduce((count, day) => count + (Array.isArray(day.exams) ? day.exams.length : 0), 0),
    lookAheadAssignmentDeadlineCount: days.reduce((count, day) => count + (Array.isArray(day.assignments) ? day.assignments.length : 0), 0),
    lookAheadAdminDeadlineCount: days.reduce((count, day) => count + (Array.isArray(day.adminDeadlines) ? day.adminDeadlines.length : 0), 0),
    lookAheadTodoistCount: days.reduce((count, day) => count + (Array.isArray(day.todoistTasks) ? day.todoistTasks.length : 0), 0),
    storesActualObjects: actualObjects.length > 0 || calendarEvents.length === 0,
    onlyStoresCounts: false,
  }
}

function groupTitlesByDate(items, dateKey, titleKeys) {
  return (Array.isArray(items) ? items : []).reduce((groups, item) => {
    const dateValue = typeof dateKey === 'function' ? dateKey(item) : item?.[dateKey]
    const parsedDate = parseLocalDate(dateValue)
    const key = parsedDate ? getLocalDateKey(parsedDate) : 'undated'
    const title = getRawTitle(item, Array.isArray(titleKeys) ? titleKeys : [titleKeys])

    if (!title) {
      return groups
    }

    groups[key] = [...(groups[key] ?? []), title]
    return groups
  }, {})
}

function groupWeatherImpactsByDay(weatherContext = {}) {
  const daily = Array.isArray(weatherContext.daily) ? weatherContext.daily : []
  const groups = groupTitlesByDate(
    daily.flatMap((day) =>
      (Array.isArray(day.impacts) ? day.impacts : Array.isArray(day.notableFlags) ? day.notableFlags : [])
        .map((impact) => ({
          date: day.date,
          title: impact,
        })),
    ),
    'date',
    'title',
  )

  if (!Object.keys(groups).length) {
    const impacts = weatherContext.impacts ?? {}
    const todayFlags = Array.isArray(impacts.today) ? impacts.today : []
    const next7Flags = Array.isArray(impacts.next7Days) ? impacts.next7Days : []

    if (todayFlags.length) {
      groups.today = sanitizeSamples(todayFlags, 12, 80)
    }

    if (next7Flags.length) {
      groups.next7Days = sanitizeSamples(next7Flags, 12, 80)
    }
  }

  return groups
}

function summarizeWeekForecast(weekContext = {}, warnings = []) {
  const googleCalendar = weekContext.googleCalendar ?? {}
  const calendarDays = Array.isArray(googleCalendar.days) ? googleCalendar.days : []
  const dailyCalendarEvents = calendarDays.flatMap((day) =>
    (Array.isArray(day.calendarEvents) ? day.calendarEvents : []).map((event) => ({
      ...event,
      date: day.date,
    })),
  )
  const importantEvents = calendarDays.flatMap((day) => Array.isArray(day.importantEvents) ? day.importantEvents : [])
  const majorFixedEvents = Array.isArray(googleCalendar.majorFixedEvents) ? googleCalendar.majorFixedEvents : []
  const storedEventObjects = [...dailyCalendarEvents, ...majorFixedEvents, ...importantEvents].filter((event) => event && typeof event === 'object')
  const eventCount = Number(googleCalendar.eventCount) || 0
  const actualCalendarEventCount = dailyCalendarEvents.length || storedEventObjects.length
  const storesActualObjects = actualCalendarEventCount > 0 || eventCount === 0
  const onlyStoresCounts = eventCount > 0 && actualCalendarEventCount === 0
  const weekExams = weekContext.googleSheets?.exams?.thisWeek ?? weekContext.googleSheets?.exams?.dueThisWeek ?? []
  const assignmentDeadlines = [
    ...(weekContext.googleSheets?.assignments?.overdue ?? []),
    ...(weekContext.googleSheets?.assignments?.dueThisWeek ?? []),
  ]
  const adminDeadlines = weekContext.googleSheets?.admin?.deadlinesThisWeek ?? []
  const todoistUpcoming = weekContext.todoist?.dueThisWeek ?? []
  const brownEvents = weekContext.brownEvents?.relevantEvents ?? []
  const weatherContext = weekContext.weather ?? {}
  const weatherImpactsByDay = groupWeatherImpactsByDay(weatherContext)
  const weatherImpactCount = Object.values(weatherImpactsByDay).reduce(
    (count, impacts) => count + (Array.isArray(impacts) ? impacts.length : 0),
    0,
  )

  if (onlyStoresCounts) {
    addWarning(warnings, 'WeekForecast stores counts only; Look Ahead cannot render event names.')
  } else if (eventCount > actualCalendarEventCount) {
    addWarning(warnings, 'WeekForecast compact calendar stores selected event objects plus counts; some calendar event names may be omitted from WeekForecast context.')
  }

  return {
    weekForecastExists: Boolean(weekContext.googleCalendar),
    startDate: weekContext.window?.startsAt ? getLocalDateKey(parseLocalDate(weekContext.window.startsAt)) : null,
    endDate: weekContext.window?.endsAt ? getLocalDateKey(parseLocalDate(weekContext.window.endsAt)) : null,
    dayCount: calendarDays.length,
    weekForecastCalendarEventCount: eventCount,
    weekForecastCalendarEventTitles: sanitizeSamples(storedEventObjects.map((event) => event.title), 30, 120),
    calendarEventTitlesByDay: groupTitlesByDate(dailyCalendarEvents, 'date', 'title'),
    weekForecastExamCount: weekExams.length,
    examTitlesByDay: groupTitlesByDate(weekExams, 'date', ['exam', 'title', 'name']),
    weekForecastAssignmentDeadlineCount: assignmentDeadlines.length,
    assignmentTitlesByDay: groupTitlesByDate(assignmentDeadlines, 'dueDate', ['assignment', 'title', 'name']),
    weekForecastAdminDeadlineCount: adminDeadlines.length,
    adminTitlesByDay: groupTitlesByDate(adminDeadlines, 'deadline', ['item', 'title', 'name']),
    weekForecastTodoistUpcomingCount: todoistUpcoming.length,
    todoistTitlesByDay: groupTitlesByDate(todoistUpcoming, 'dueDate', ['title', 'content']),
    weekForecastWeatherImpactCount: weatherImpactCount,
    weatherImpactsByDay,
    weekForecastBrownEventCount: brownEvents.length,
    brownEventTitlesByDay: groupTitlesByDate(brownEvents, 'start', ['title']),
    storesActualObjects,
    onlyStoresCounts,
    storedCalendarEventObjectCount: actualCalendarEventCount,
  }
}

function summarizeAiContext(aiContext = {}) {
  const schedule = aiContext.schedule ?? {}
  const googleSheets = aiContext.googleSheets ?? {}
  const weather = aiContext.weather ?? null
  const whoop = aiContext.whoop ?? null
  const riskCandidates = Array.isArray(aiContext.riskCandidates) ? aiContext.riskCandidates : []

  return {
    aiContextExists: Boolean(aiContext && Object.keys(aiContext).length),
    receivesTodaySchedule: Boolean(schedule.todaySchedule),
    receivesWeekForecast: false,
    receivesLookAhead: Boolean(schedule.lookAheadSchedule),
    receivesCompactWeatherImpacts: Boolean(weather?.impacts || weather?.daily?.length),
    receivesWorkoutStatus: Boolean(schedule.todaySchedule?.workoutStatus || whoop),
    receivesTopDirectCardCandidates: riskCandidates.length > 0,
    receivesDeadlines: Boolean(
      (Array.isArray(googleSheets.assignments) && googleSheets.assignments.length) ||
        (Array.isArray(googleSheets.adminDeadlines) && googleSheets.adminDeadlines.length) ||
        (Array.isArray(schedule.todaySchedule?.deadlinesTodayTomorrow) && schedule.todaySchedule.deadlinesTodayTomorrow.length),
    ),
    receivesExams: Boolean(
      (Array.isArray(googleSheets.exams) && googleSheets.exams.length) ||
        (Array.isArray(schedule.todaySchedule?.examsTodayTomorrowSoon) && schedule.todaySchedule.examsTodayTomorrowSoon.length),
    ),
    buildsSeparateWeekContextFromRenderedCards: false,
    note: 'Daily AI briefing builds compact source/schedule context directly; this diagnostic does not alter AI generation.',
  }
}

function buildContextDiagnostics({
  todoistResult,
  calendarResult,
  sheetsResult,
  diningResult,
  whoopResult,
  brownEventsResult,
  weatherResult,
  now,
  warnings,
}) {
  const calendarSnapshot = calendarResult.snapshot ?? {}
  const todoistSnapshot = todoistResult.snapshot ?? {}
  const sheetsSnapshot = sheetsResult.snapshot ?? {}
  const sheetsTabs = sheetsSnapshot.tabs ?? {}
  const diningSnapshot = diningResult.snapshot ?? {}
  const whoopSnapshot = whoopResult.snapshot ?? {}
  const brownEventsSnapshot = brownEventsResult.snapshot ?? {}
  const weatherSnapshot = weatherResult.snapshot ?? {}
  const engine = buildScheduleEngine({
    calendarSnapshot,
    sheetsTabs,
    settings: sheetsTabs.settings,
    diningSnapshot,
    whoopSnapshot,
    brownEventsSnapshot,
    todoistSnapshot,
    now,
  })
  const scheduleContext = buildScheduleContext({
    calendarSnapshot,
    sheetsTabs,
    settings: sheetsTabs.settings,
    diningSnapshot,
    whoopSnapshot,
    brownEventsSnapshot,
    todoistSnapshot,
    now,
  })
  const weekContext = buildCompactWeekAheadContext({
    body: {
      currentDate: now.toISOString(),
      weather: normalizeWeatherForWeekContext(weatherSnapshot),
    },
    sourceSnapshots: {
      Todoist: todoistResult,
      'Google Sheets': sheetsResult,
      'Google Calendar': calendarResult,
      'Brown Events': brownEventsResult,
      WHOOP: whoopResult,
    },
    now,
  })
  const aiContext = buildCompactBriefingContext({
    body: {
      currentDate: now.toISOString(),
      weather: normalizeWeatherForWeekContext(weatherSnapshot),
    },
    sourceSnapshots: {
      Todoist: todoistResult,
      'Google Sheets': sheetsResult,
      'Google Calendar': calendarResult,
      'Brown Events': brownEventsResult,
      'Brown Dining': diningResult,
      WHOOP: whoopResult,
    },
    now,
  })

  return {
    todaySchedule: summarizeTodaySchedule(engine, scheduleContext),
    lookAhead: summarizeLookAhead(engine),
    weekForecast: summarizeWeekForecast(weekContext, warnings),
    aiContext: summarizeAiContext(aiContext),
    scheduleContextDebug: {
      calendarEventsTodayCount: scheduleContext.debug?.calendarEventsTodayCount ?? null,
      calendarEventsNext7DaysCount: scheduleContext.debug?.calendarEventsNext7DaysCount ?? null,
      assignmentsIncludedCount: scheduleContext.debug?.assignmentsIncludedCount ?? null,
      examsIncludedCount: scheduleContext.debug?.examsIncludedCount ?? null,
      sourceWarnings: scheduleContext.debug?.sourceWarnings ?? [],
    },
  }
}

function buildFilteringSummary(entityGroups) {
  const entities = Object.values(entityGroups).flat()
  const directEntities = entities.filter((entity) => entity.includeInDirectCards)
  const combinedEntities = entities.filter((entity) => entity.includeInCombinedContext)
  const hiddenEntities = entities.filter((entity) => entity.hidden)
  const byEntityType = entities.reduce((summary, entity) => {
    const current = summary[entity.entityType] ?? {
      total: 0,
      directCardCount: 0,
      combinedContextContributionCount: 0,
      hiddenCount: 0,
    }

    current.total += 1
    current.directCardCount += Number(entity.includeInDirectCards)
    current.combinedContextContributionCount += Number(entity.includeInCombinedContext)
    current.hiddenCount += Number(entity.hidden)
    summary[entity.entityType] = current
    return summary
  }, {})

  return {
    directCardCount: directEntities.length,
    combinedContextContributionCount: combinedEntities.length,
    hiddenCount: hiddenEntities.length,
    byEntityType,
    examples: {
      directCardCandidates: directEntities.slice(0, MAX_SAMPLE_COUNT).map(formatEntityExample),
      combinedContextContributions: combinedEntities.slice(0, MAX_SAMPLE_COUNT).map(formatEntityExample),
      hiddenOrNoise: hiddenEntities.slice(0, MAX_SAMPLE_COUNT).map(formatEntityExample),
    },
  }
}

function formatEntityExample(entity) {
  return {
    source: entity.source,
    entityType: entity.entityType,
    title: entity.title,
    reason: entity.reason,
  }
}

function buildEntityCounts(entityGroups) {
  return Object.fromEntries(
    ENTITY_GROUPS.map(([label, key]) => [label, Array.isArray(entityGroups[key]) ? entityGroups[key].length : 0]),
  )
}

function sampleEntities(entities, count = MAX_SAMPLE_COUNT) {
  return (Array.isArray(entities) ? entities : []).slice(0, count)
}

function buildCalendarVerification(calendarEntities, contexts, warnings) {
  const next7CalendarEntities = calendarEntities.filter((entity) => entity.isNext7Days && !entity.hidden)
  const missingIncludeFlag = next7CalendarEntities.filter((entity) => !entity.includeInWeekForecast)
  const lookAheadTitles = new Set(contexts.lookAhead.lookAheadCalendarEventTitles)
  const weekForecastTitles = new Set(contexts.weekForecast.weekForecastCalendarEventTitles)
  const missingFromLookAhead = next7CalendarEntities
    .filter((entity) => !lookAheadTitles.has(entity.title))
    .map((entity) => entity.title)
  const missingFromWeekForecastNames = next7CalendarEntities
    .filter((entity) => !weekForecastTitles.has(entity.title))
    .map((entity) => entity.title)

  if (missingIncludeFlag.length) {
    addWarning(warnings, `Calendar next-7-day events missing includeInWeekForecast=true: ${missingIncludeFlag.map((entity) => entity.title).join(', ')}.`)
  }

  if (missingFromLookAhead.length) {
    addWarning(warnings, `Schedule LookAhead is missing next-7-day calendar event names: ${missingFromLookAhead.slice(0, 5).join(', ')}.`)
  }

  if (missingFromWeekForecastNames.length) {
    addWarning(warnings, `WeekForecast compact context is missing next-7-day calendar event names: ${missingFromWeekForecastNames.slice(0, 5).join(', ')}.`)
  }

  return {
    next7CalendarEventCount: next7CalendarEntities.length,
    allNext7CalendarEventsIncludeInWeekForecast: missingIncludeFlag.length === 0,
    next7CalendarEventTitles: next7CalendarEntities.map((entity) => entity.title),
    missingFromLookAhead,
    missingFromWeekForecast: missingFromWeekForecastNames,
    brownEventsDistinctFromGoogleCalendar: true,
  }
}

function buildTodoistVerification(todoistEntities, now, warnings) {
  const todayKey = getLocalDateKey(now)
  const todayDueTasks = todoistEntities.filter((entity) => entity.rawDueDate === todayKey)
  const notCounted = todayDueTasks.filter((entity) => !entity.dueTodayCounted)

  for (const task of notCounted) {
    addWarning(warnings, `Todoist task "${task.title}" has due.date ${todayKey} but is not counted dueToday; parsedLocalDate=${task.parsedLocalDate ?? 'null'}.`)
  }

  return {
    localDate: todayKey,
    todayDueTaskCount: todayDueTasks.length,
    todayDueTaskTitles: todayDueTasks.map((task) => task.title),
    todayDueTasksCounted: todayDueTasks.filter((task) => task.dueTodayCounted).length,
    localDateOnlyRuleApplied: true,
  }
}

function addCombinedContextSurvivalWarnings({ sheetsEntities, contexts, warnings }) {
  const next7Exams = sheetsEntities.exams.filter((exam) => exam.includeInCombinedContext && !exam.hidden)
  const next7Assignments = sheetsEntities.assignments.filter((assignment) => assignment.includeInCombinedContext && !assignment.hidden)
  const next7AdminItems = sheetsEntities.adminItems.filter((item) => item.isNext7Days && !item.hidden)

  if (next7Exams.length > 0 && contexts.weekForecast.weekForecastExamCount === 0) {
    addWarning(warnings, `WeekForecast compact context has ${next7Exams.length} parsed next-7-day Sheet exam(s), but weekForecastExamCount is 0; forecast context may not carry exam names yet.`)
  }

  if (
    next7Assignments.length > 0 &&
    contexts.weekForecast.weekForecastAssignmentDeadlineCount === 0
  ) {
    addWarning(warnings, `WeekForecast compact context has ${next7Assignments.length} parsed next-7-day assignment deadline(s), but assignment deadline count is 0.`)
  }

  if (
    next7AdminItems.length > 0 &&
    contexts.weekForecast.weekForecastAdminDeadlineCount === 0
  ) {
    addWarning(warnings, `WeekForecast compact context has ${next7AdminItems.length} parsed next-7-day admin item(s), but admin deadline count is 0.`)
  }
}

function countMealOptions(entities, mealName) {
  return entities
    .filter((entity) => new RegExp(mealName, 'i').test(entity.meal))
    .reduce((count, entity) => count + entity.optionCount, 0)
}

function buildParsedOutput(entityGroups, sheetsEntities) {
  return {
    calendarEvents: {
      count: entityGroups.calendarEvents.length,
      samples: sampleEntities(entityGroups.calendarEvents),
    },
    sheets: {
      assignments: {
        count: sheetsEntities.assignments.length,
        samples: sampleEntities(sheetsEntities.assignments),
      },
      exams: {
        count: sheetsEntities.exams.length,
        samples: sampleEntities(sheetsEntities.exams),
      },
      topics: {
        count: sheetsEntities.topics.length,
        samples: sampleEntities(sheetsEntities.topics),
      },
      projects: {
        count: sheetsEntities.projects.length,
        samples: sampleEntities(sheetsEntities.projects),
      },
      applications: {
        count: sheetsEntities.applications.length,
        samples: sampleEntities(sheetsEntities.applications),
      },
      adminItems: {
        count: sheetsEntities.adminItems.length,
        samples: sampleEntities(sheetsEntities.adminItems),
      },
      statusValues: sheetsEntities.statusValues,
      levelValues: sheetsEntities.levelValues,
      fallbackSummary: sheetsEntities.fallbackSummary,
    },
    todoistTasks: {
      count: entityGroups.todoistTasks.length,
      dueTodayCount: entityGroups.todoistTasks.filter((task) => task.dueToday).length,
      overdueCount: entityGroups.todoistTasks.filter((task) => task.isOverdue).length,
      upcomingCount: entityGroups.todoistTasks.filter((task) => task.isUpcoming).length,
      waitingCount: entityGroups.todoistTasks.filter((task) => task.isWaiting).length,
      samples: sampleEntities(entityGroups.todoistTasks),
    },
    whoop: {
      count: entityGroups.workoutStatus.length,
      sample: entityGroups.workoutStatus[0] ?? null,
    },
    weather: {
      count: entityGroups.weatherSnapshot.length,
      sample: entityGroups.weatherSnapshot[0] ?? null,
    },
    dining: {
      count: entityGroups.diningMeals.length,
      lunchExists: entityGroups.diningMeals.some((entity) => /lunch/i.test(entity.meal)),
      dinnerExists: entityGroups.diningMeals.some((entity) => /dinner/i.test(entity.meal)),
      lunchOptionCount: countMealOptions(entityGroups.diningMeals, 'lunch'),
      dinnerOptionCount: countMealOptions(entityGroups.diningMeals, 'dinner'),
      samples: sampleEntities(entityGroups.diningMeals),
    },
    brownEvents: {
      count: entityGroups.campusEvents.length,
      next7DaysCount: entityGroups.campusEvents.filter((event) => event.isNext7Days).length,
      includeAsContextCardsCount: entityGroups.campusEvents.filter((event) => event.includeAsContextCard).length,
      includeInWeekForecastCount: entityGroups.campusEvents.filter((event) => event.includeInWeekForecast).length,
      samples: sampleEntities(entityGroups.campusEvents),
    },
    settings: {
      count: entityGroups.settings.length,
      sample: entityGroups.settings[0] ?? null,
    },
  }
}

function getOverallStatus(warnings, sources) {
  if (Object.values(sources).some((source) => source.mode === 'error')) {
    return 'error'
  }

  if (warnings.length) {
    return 'warning'
  }

  return 'ok'
}

function addSourceWarnings(results, warnings) {
  for (const result of Object.values(results)) {
    if (result.mode === 'error') {
      addWarning(warnings, `${result.sourceName}: source fetch failed${result.error ? `: ${result.error}` : '.'}`)
    } else if (result.mode === 'not_connected' || result.mode === 'unavailable') {
      addWarning(warnings, `${result.sourceName}: source missing or not connected.`)
    }
  }

  const calendarEvents = results.calendar.snapshot?.events
  const todoistTasks = results.todoist.snapshot?.tasks
  const diningMeals = results.dining.snapshot?.meals
  const brownEvents = results.brownEvents.snapshot?.events

  if (results.calendar.mode === 'live' && Array.isArray(calendarEvents) && !calendarEvents.length) {
    addWarning(warnings, 'Google Calendar live source returned zero events in the lookahead window.')
  }

  if (results.todoist.mode === 'live' && Array.isArray(todoistTasks) && !todoistTasks.length) {
    addWarning(warnings, 'Todoist live source returned zero tasks.')
  }

  if (results.dining.mode === 'live' && Array.isArray(diningMeals) && !diningMeals.length) {
    addWarning(warnings, 'Brown Dining live source returned zero meals.')
  }

  if (results.brownEvents.mode === 'live' && Array.isArray(brownEvents) && !brownEvents.length) {
    addWarning(warnings, 'Brown Events live source returned zero relevant campus events.')
  }
}

export function isParsingFilteringDiagnosticEnabled() {
  return isSourceSnapshotDiagnosticEnabled()
}

export async function buildParsingFilteringDiagnostic(options = {}) {
  const generatedAt = new Date().toISOString()
  const now = new Date(generatedAt)
  const warnings = []
  const [
    todoistResult,
    sheetsResult,
    calendarResult,
    brownEventsResult,
    diningResult,
    whoopResult,
  ] = await Promise.all([
    settleSnapshot(SOURCE_NAMES.todoist, getTodoistTasksSnapshot),
    settleSnapshot(SOURCE_NAMES.sheets, getGoogleSheetsSnapshot),
    settleSnapshot(SOURCE_NAMES.calendar, getGoogleCalendarSnapshot),
    settleSnapshot(SOURCE_NAMES.brownEvents, getBrownEventsSnapshot),
    settleSnapshot(SOURCE_NAMES.dining, getBrownDiningSnapshot),
    settleSnapshot(SOURCE_NAMES.whoop, getWhoopSnapshot),
  ])
  const sheetsRows = sheetsResult.snapshot?.tabs ?? {}
  const settingsRows = Array.isArray(sheetsRows.settings) ? sheetsRows.settings : []
  const weatherLocation = sanitizeText(options.weatherLocation, 120) || getSettingsLocation(settingsRows)
  const weatherResult = await settleSnapshot(
    SOURCE_NAMES.weather,
    () => getWeatherSnapshotForDiagnostic(weatherLocation),
  )
  const results = {
    calendar: calendarResult,
    sheets: sheetsResult,
    todoist: todoistResult,
    whoop: whoopResult,
    weather: weatherResult,
    dining: diningResult,
    brownEvents: brownEventsResult,
  }

  addSourceWarnings(results, warnings)

  const calendarEvents = buildCalendarEntities(calendarResult.snapshot, now, warnings)
  const sheetsEntities = buildSheetsEntities(sheetsResult.snapshot, now, warnings)
  const todoistTasks = buildTodoistEntities(todoistResult.snapshot, now, warnings)
  const workoutStatus = [buildWhoopEntity(whoopResult.snapshot, now)]
  const weatherSnapshot = [buildWeatherEntity(weatherResult.snapshot, now, warnings)]
  const diningMeals = buildDiningEntities(diningResult.snapshot, now, warnings)
  const campusEvents = buildBrownEventEntities(brownEventsResult.snapshot, now, warnings)
  const settings = [buildSettingsEntity(settingsRows, now)]
  const entityGroups = {
    calendarEvents,
    assignments: sheetsEntities.assignments,
    exams: sheetsEntities.exams,
    topics: sheetsEntities.topics,
    projects: sheetsEntities.projects,
    applications: sheetsEntities.applications,
    adminItems: sheetsEntities.adminItems,
    todoistTasks,
    workoutStatus,
    weatherSnapshot,
    diningMeals,
    campusEvents,
    settings,
  }
  const contexts = buildContextDiagnostics({
    todoistResult,
    calendarResult,
    sheetsResult,
    diningResult,
    whoopResult,
    brownEventsResult,
    weatherResult,
    now,
    warnings,
  })
  addCombinedContextSurvivalWarnings({ sheetsEntities, contexts, warnings })
  const sources = {
    calendar: buildSourceSummary(calendarResult, 'calendar', Array.isArray(calendarResult.snapshot?.events) ? calendarResult.snapshot.events.length : 0, calendarEvents.length),
    sheets: buildSourceSummary(sheetsResult, 'sheets', Object.values(sheetsRows).reduce((count, rows) => count + (Array.isArray(rows) ? rows.length : 0), 0), sheetsEntities.assignments.length + sheetsEntities.exams.length + sheetsEntities.topics.length + sheetsEntities.projects.length + sheetsEntities.applications.length + sheetsEntities.adminItems.length + settings.length),
    todoist: buildSourceSummary(todoistResult, 'todoist', Array.isArray(todoistResult.snapshot?.tasks) ? todoistResult.snapshot.tasks.length : 0, todoistTasks.length),
    whoop: buildSourceSummary(whoopResult, 'whoop', whoopResult.snapshot ? 1 : 0, workoutStatus.length),
    weather: buildSourceSummary(weatherResult, 'weather', weatherResult.snapshot ? 1 : 0, weatherSnapshot.length),
    dining: buildSourceSummary(diningResult, 'dining', Array.isArray(diningResult.snapshot?.meals) ? diningResult.snapshot.meals.length : 0, diningMeals.length),
    brownEvents: buildSourceSummary(brownEventsResult, 'brownEvents', Array.isArray(brownEventsResult.snapshot?.events) ? brownEventsResult.snapshot.events.length : 0, campusEvents.length),
    settings: {
      exists: settings[0]?.exists ?? false,
      mode: settings[0]?.exists ? 'available' : 'missing',
      fetchSucceeded: settings[0]?.exists ?? false,
      rawCount: settingsRows.length,
      parsedCount: settings.length,
      message: '',
    },
  }
  const filtering = buildFilteringSummary(entityGroups)
  const verification = {
    calendar: buildCalendarVerification(calendarEvents, contexts, warnings),
    todoist: buildTodoistVerification(todoistTasks, now, warnings),
    sheetsFallbacks: sheetsEntities.fallbackSummary,
  }

  return {
    status: getOverallStatus(warnings, sources),
    generatedAt,
    timezone: getTimezone(),
    sources,
    entityCounts: buildEntityCounts(entityGroups),
    parsed: buildParsedOutput(entityGroups, sheetsEntities),
    contexts,
    filtering,
    verification,
    warnings,
  }
}

function formatCount(value) {
  return Number.isFinite(Number(value)) ? String(Number(value)) : '0'
}

function formatSampleLine(parts) {
  return parts.map((part) => sanitizeText(part, 140)).filter(Boolean).join(' | ')
}

function renderEntitySamples(samples, formatter) {
  if (!samples.length) {
    return ['samples: none']
  }

  return [
    'samples:',
    ...samples.map((sample) => `* ${formatter(sample)}`),
  ]
}

function renderTodoistSamples(samples) {
  return renderEntitySamples(
    samples,
    (sample) => formatSampleLine([
      sample.title,
      `rawDue=${sample.rawDueDate ?? 'none'}`,
      `parsedLocal=${sample.parsedLocalDate ?? 'none'}`,
      `isToday=${sample.isToday}`,
      `dueToday=${sample.dueToday}`,
      `isOverdue=${sample.isOverdue}`,
      `isUpcoming=${sample.isUpcoming}`,
      `isWaiting=${sample.isWaiting}`,
      `isActionable=${sample.isActionable}`,
    ]),
  )
}

function renderSheetSamples(samples) {
  return renderEntitySamples(
    samples,
    (sample) => formatSampleLine([
      sample.title,
      `rawStatus=${sample.rawStatus || 'blank'}`,
      `normalizedStatus=${sample.normalizedStatus ?? 'none'}`,
      `rawNextStep=${sample.rawNextStep || 'blank'}`,
      `parsedNextStep=${sample.parsedNextStep}`,
      `rawLastWork=${sample.rawLastWork || 'blank'}`,
      `parsedLastWork=${sample.parsedLastWork}`,
      `direct=${sample.includeInDirectCards}`,
      `combined=${sample.includeInCombinedContext}`,
      `hidden=${sample.hidden}`,
    ]),
  )
}

export function renderParsingFilteringDiagnostic(diagnostic) {
  const { parsed, contexts, filtering, verification, warnings } = diagnostic
  const lines = [
    'Parsing + Filtering Diagnostic',
    `generatedAt: ${diagnostic.generatedAt}`,
    `timezone: ${diagnostic.timezone}`,
    `overallStatus: ${diagnostic.status}`,
    '',
    'Entity Counts',
    ...Object.entries(diagnostic.entityCounts).map(([name, count]) => `${name}: ${formatCount(count)}`),
    '',
    'CalendarEvent',
    `count: ${formatCount(parsed.calendarEvents.count)}`,
    ...renderEntitySamples(
      parsed.calendarEvents.samples,
      (sample) => formatSampleLine([
        sample.title,
        sample.startLocal,
        `isToday=${sample.isToday}`,
        `isTomorrow=${sample.isTomorrow}`,
        `isNext7Days=${sample.isNext7Days}`,
        `includeInTodaySchedule=${sample.includeInTodaySchedule}`,
        `includeInWeekForecast=${sample.includeInWeekForecast}`,
      ]),
    ),
    '',
    'WeekForecast',
    `exists: ${contexts.weekForecast.weekForecastExists}`,
    `calendarEventCount: ${formatCount(contexts.weekForecast.weekForecastCalendarEventCount)}`,
    `calendarEventTitles: ${contexts.weekForecast.weekForecastCalendarEventTitles.length ? contexts.weekForecast.weekForecastCalendarEventTitles.join(', ') : 'none'}`,
    `examCount: ${formatCount(contexts.weekForecast.weekForecastExamCount)}`,
    `assignmentDeadlineCount: ${formatCount(contexts.weekForecast.weekForecastAssignmentDeadlineCount)}`,
    `adminDeadlineCount: ${formatCount(contexts.weekForecast.weekForecastAdminDeadlineCount)}`,
    `brownEventCount: ${formatCount(contexts.weekForecast.weekForecastBrownEventCount)}`,
    `storesActualObjects: ${contexts.weekForecast.storesActualObjects}`,
    `onlyStoresCounts: ${contexts.weekForecast.onlyStoresCounts}`,
    '',
    'LookAhead',
    `exists: ${contexts.lookAhead.lookAheadExists}`,
    `calendarEventCount: ${formatCount(contexts.lookAhead.lookAheadCalendarEventCount)}`,
    `calendarEventTitles: ${contexts.lookAhead.lookAheadCalendarEventTitles.length ? contexts.lookAhead.lookAheadCalendarEventTitles.join(', ') : 'none'}`,
    `storesActualObjects: ${contexts.lookAhead.storesActualObjects}`,
    '',
    'TodaySchedule',
    `exists: ${contexts.todaySchedule.todayScheduleExists}`,
    `todayCalendarEventCount: ${formatCount(contexts.todaySchedule.todayCalendarEventCount)}`,
    `todayCalendarEventTitles: ${contexts.todaySchedule.todayCalendarEventTitles.length ? contexts.todaySchedule.todayCalendarEventTitles.join(', ') : 'none'}`,
    `openBlockCount: ${formatCount(contexts.todaySchedule.openBlockCount)}`,
    `examTodayCount: ${formatCount(contexts.todaySchedule.examTodayCount)}`,
    `assignmentDueOrOverdueCount: ${formatCount(contexts.todaySchedule.assignmentDueOrOverdueCount)}`,
    `workoutStatusIncluded: ${contexts.todaySchedule.workoutStatusIncluded}`,
    `mealWindowsIncluded: ${contexts.todaySchedule.mealWindowsIncluded}`,
    '',
    'TodoistTask',
    `count: ${formatCount(parsed.todoistTasks.count)}`,
    `dueToday: ${formatCount(parsed.todoistTasks.dueTodayCount)}`,
    `overdue: ${formatCount(parsed.todoistTasks.overdueCount)}`,
    `upcoming: ${formatCount(parsed.todoistTasks.upcomingCount)}`,
    `waiting: ${formatCount(parsed.todoistTasks.waitingCount)}`,
    ...renderTodoistSamples(parsed.todoistTasks.samples),
    '',
    'Sheets',
    `assignments: ${formatCount(parsed.sheets.assignments.count)}`,
    `exams: ${formatCount(parsed.sheets.exams.count)}`,
    `topics: ${formatCount(parsed.sheets.topics.count)}`,
    `projects: ${formatCount(parsed.sheets.projects.count)}`,
    `applications: ${formatCount(parsed.sheets.applications.count)}`,
    `adminItems: ${formatCount(parsed.sheets.adminItems.count)}`,
    `nextActionFallbacks: ${formatCount(parsed.sheets.fallbackSummary.nextActionFallbackCount)}`,
    `lastWorkFallbacks: ${formatCount(parsed.sheets.fallbackSummary.lastWorkFallbackCount)}`,
    `malformedLastWork: ${formatCount(parsed.sheets.fallbackSummary.malformedLastWorkCount)}`,
    'project samples:',
    ...renderSheetSamples(parsed.sheets.projects.samples).slice(1),
    'application samples:',
    ...renderSheetSamples(parsed.sheets.applications.samples).slice(1),
    '',
    'Weather',
    `hasCurrent: ${parsed.weather.sample?.hasCurrent ?? false}`,
    `hourlyCount: ${formatCount(parsed.weather.sample?.hourlyCount)}`,
    `dailyCount: ${formatCount(parsed.weather.sample?.dailyCount)}`,
    `impactFlags: ${parsed.weather.sample ? [...parsed.weather.sample.impactFlags.today, ...parsed.weather.sample.impactFlags.next24Hours, ...parsed.weather.sample.impactFlags.next7Days].join(', ') || 'none' : 'none'}`,
    `includeInWeatherCard: ${parsed.weather.sample?.includeInWeatherCard ?? false}`,
    `includeInScheduleContext: ${parsed.weather.sample?.includeInScheduleContext ?? false}`,
    '',
    'WHOOP',
    `connected: ${parsed.whoop.sample?.connected ?? false}`,
    `recoveryAvailable: ${parsed.whoop.sample?.recoveryAvailable ?? false}`,
    `sleepAvailable: ${parsed.whoop.sample?.sleepAvailable ?? false}`,
    `strainAvailable: ${parsed.whoop.sample?.strainAvailable ?? false}`,
    `workoutToday: ${parsed.whoop.sample?.workoutToday ?? false}`,
    `recoveryBand: ${parsed.whoop.sample?.recoveryBand ?? 'none'}`,
    `strainBand: ${parsed.whoop.sample?.strainBand ?? 'none'}`,
    '',
    'Brown Dining',
    `lunchExists: ${parsed.dining.lunchExists}`,
    `dinnerExists: ${parsed.dining.dinnerExists}`,
    `lunchOptionCount: ${formatCount(parsed.dining.lunchOptionCount)}`,
    `dinnerOptionCount: ${formatCount(parsed.dining.dinnerOptionCount)}`,
    ...renderEntitySamples(
      parsed.dining.samples,
      (sample) => formatSampleLine([
        sample.title,
        `options=${sample.optionCount}`,
        sample.optionSamples.join(', '),
      ]),
    ),
    '',
    'Brown Events',
    `CampusEvent count: ${formatCount(parsed.brownEvents.count)}`,
    `next7Days count: ${formatCount(parsed.brownEvents.next7DaysCount)}`,
    `includeAsContextCards count: ${formatCount(parsed.brownEvents.includeAsContextCardsCount)}`,
    `includeInWeekForecast count: ${formatCount(parsed.brownEvents.includeInWeekForecastCount)}`,
    ...renderEntitySamples(
      parsed.brownEvents.samples,
      (sample) => formatSampleLine([
        sample.title,
        sample.date,
        sample.time,
        sample.location,
        `source=${sample.source}`,
      ]),
    ),
    '',
    'Settings',
    `exists: ${parsed.settings.sample?.exists ?? false}`,
    `wakeTime: ${parsed.settings.sample?.wakeTime ?? 'none'}`,
    `sleepTime: ${parsed.settings.sample?.sleepTime ?? 'none'}`,
    `focusBlockSize: ${parsed.settings.sample?.preferredFocusBlockSize ?? 'none'}`,
    `location: ${parsed.settings.sample?.location ?? 'none'}`,
    `enabledSources: ${parsed.settings.sample?.enabledSources?.length ? parsed.settings.sample.enabledSources.join(', ') : 'none'}`,
    `notificationPreferences: ${parsed.settings.sample?.notificationPreferences?.length ?? 0}`,
    '',
    'Initial Filtering',
    `directCardCount: ${formatCount(filtering.directCardCount)}`,
    `combinedContextContributionCount: ${formatCount(filtering.combinedContextContributionCount)}`,
    `hiddenCount: ${formatCount(filtering.hiddenCount)}`,
    `directExamples: ${filtering.examples.directCardCandidates.map((item) => item.title).join(', ') || 'none'}`,
    `combinedExamples: ${filtering.examples.combinedContextContributions.map((item) => item.title).join(', ') || 'none'}`,
    `hiddenExamples: ${filtering.examples.hiddenOrNoise.map((item) => item.title).join(', ') || 'none'}`,
    '',
    'Verification',
    `calendarNext7: ${formatCount(verification.calendar.next7CalendarEventCount)}`,
    `allNext7CalendarEventsIncludeInWeekForecast: ${verification.calendar.allNext7CalendarEventsIncludeInWeekForecast}`,
    `missingFromLookAhead: ${verification.calendar.missingFromLookAhead.length ? verification.calendar.missingFromLookAhead.join(', ') : 'none'}`,
    `missingFromWeekForecast: ${verification.calendar.missingFromWeekForecast.length ? verification.calendar.missingFromWeekForecast.join(', ') : 'none'}`,
    `todoistTodayDueTasks: ${verification.todoist.todayDueTaskTitles.length ? verification.todoist.todayDueTaskTitles.join(', ') : 'none'}`,
    `todoistTodayDueTasksCounted: ${formatCount(verification.todoist.todayDueTasksCounted)}`,
    `brownEventsDistinctFromGoogleCalendar: ${verification.calendar.brownEventsDistinctFromGoogleCalendar}`,
    '',
    'Warnings',
    ...(warnings.length ? warnings.map((warning) => `* ${warning}`) : ['* none']),
  ]

  return lines.join('\n')
}
