import {
  APPLICATION_PLANNING_STATES,
  getApplicationPlanningLabel,
  getApplicationPlanningState,
} from './applicationPlanning.js'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const DEFAULTS = {
  wakeTime: '7:00 AM',
  sleepTime: '10:30 PM',
  minimumUsefulWorkBlock: 30,
  idealDeepWorkBlock: 90,
  dailyFocusGoalMinutes: 90,
  fallbackEventDurationMinutes: 60,
  preferredWorkoutTime: '',
  lunchWindow: { label: 'Lunch window', start: '11:30 AM', end: '1:30 PM', meal: 'lunch' },
  dinnerWindow: { label: 'Dinner window', start: '5:30 PM', end: '7:30 PM', meal: 'dinner' },
}

function cleanText(value, maxLength = 160) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > maxLength ? `${text.slice(0, maxLength - 3).trimEnd()}...` : text
}

function parseDate(value) {
  if (!value) {
    return null
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }

  const text = String(value).trim()
  const dateOnly = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)

  if (dateOnly) {
    const date = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    return Number.isNaN(date.getTime()) ? null : date
  }

  const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?)?$/i)

  if (slash) {
    const year = slash[3].length === 2 ? Number(`20${slash[3]}`) : Number(slash[3])
    const date = new Date(year, Number(slash[1]) - 1, Number(slash[2]))
    return Number.isNaN(date.getTime()) ? null : date
  }

  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date
}

function getWorkoutStartedAt(workout) {
  return workout?.startedAt ??
    workout?.start ??
    workout?.startTime ??
    workout?.start_time ??
    workout?.created_at ??
    workout?.createdAt ??
    null
}

function getLocalDateKey(value) {
  const date = parseDate(value)

  if (!date) {
    return ''
  }

  return getDateKey(date)
}

function getExplicitWorkoutRecords(workouts = {}) {
  const arrayCandidates = [
    workouts.records,
    workouts.items,
    workouts.recent,
    workouts.recentWorkouts,
    workouts.todayWorkouts,
    workouts.workoutRecords,
    workouts.workouts,
  ].filter(Array.isArray)
  const singleCandidates = [
    workouts.latestWorkoutToday,
    workouts.latestToday,
    workouts.latestWorkout,
  ].filter(Boolean)
  const seen = new Set()

  return [...arrayCandidates.flat(), ...singleCandidates]
    .filter((workout) => workout && getWorkoutStartedAt(workout))
    .filter((workout) => {
      const key = [
        getWorkoutStartedAt(workout),
        workout.sportName ?? workout.sport_name ?? workout.type ?? workout.name ?? '',
      ].join('|')

      if (seen.has(key)) {
        return false
      }

      seen.add(key)
      return true
    })
}

function startOfLocalDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addDays(date, days) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function getDateKey(date = new Date()) {
  return [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

function getAllDayEventEndExclusiveDate(end) {
  if (!(end instanceof Date) || Number.isNaN(end.getTime())) {
    return null
  }

  const endDay = startOfLocalDay(end)

  return end.getTime() === endDay.getTime()
    ? endDay
    : addDays(endDay, 1)
}

function getAllDayExpandedDates(start, end) {
  if (!(start instanceof Date) || Number.isNaN(start.getTime()) || !(end instanceof Date) || Number.isNaN(end.getTime())) {
    return []
  }

  const dates = []
  const cursor = startOfLocalDay(start)
  const exclusiveEnd = getAllDayEventEndExclusiveDate(end) ?? addDays(cursor, 1)
  const safeExclusiveEnd = exclusiveEnd <= cursor ? addDays(cursor, 1) : exclusiveEnd

  while (cursor < safeExclusiveEnd && dates.length < 31) {
    dates.push(getDateKey(cursor))
    cursor.setDate(cursor.getDate() + 1)
  }

  return dates
}

function eventOccursOnLocalDay(event, date) {
  if (!event?.isAllDay) {
    return isSameLocalDay(event?.start, date)
  }

  const dateKey = getDateKey(startOfLocalDay(date))
  return Array.isArray(event.expandedDates) && event.expandedDates.includes(dateKey)
}

function isSameLocalDay(value, date) {
  const parsed = parseDate(value)
  return Boolean(parsed && startOfLocalDay(parsed).getTime() === startOfLocalDay(date).getTime())
}

function getDaysUntil(value, now) {
  const parsed = parseDate(value)
  if (!parsed) {
    return null
  }

  return Math.ceil((startOfLocalDay(parsed).getTime() - startOfLocalDay(now).getTime()) / DAY_IN_MS)
}

function parseClockTime(value, fallbackValue = '7:00 AM') {
  const text = cleanText(value || fallbackValue, 40)
  const match = text.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i)

  if (!match) {
    return parseClockTime(fallbackValue, '7:00 AM')
  }

  let hour = Number(match[1])
  const minute = Number(match[2] ?? 0)
  const meridiem = String(match[3] ?? '').toLowerCase()

  if (meridiem === 'pm' && hour < 12) {
    hour += 12
  } else if (meridiem === 'am' && hour === 12) {
    hour = 0
  }

  if (!Number.isFinite(hour) || hour < 0 || hour > 23 || !Number.isFinite(minute) || minute < 0 || minute > 59) {
    return parseClockTime(fallbackValue, '7:00 AM')
  }

  return { hour, minute }
}

function dateAtClock(day, value, fallbackValue) {
  const { hour, minute } = parseClockTime(value, fallbackValue)
  const date = new Date(day)
  date.setHours(hour, minute, 0, 0)
  return date
}

function roundDateForDisplay(date) {
  const rounded = new Date(date)
  const minutes = rounded.getMinutes()
  const roundedMinutes = Math.round(minutes / 10) * 10
  rounded.setMinutes(roundedMinutes, 0, 0)
  return rounded
}

export function formatScheduleTime(value) {
  const date = parseDate(value)
  if (!date) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(roundDateForDisplay(date))
}

export function formatScheduleRange(start, end) {
  const startLabel = formatScheduleTime(start)
  const endLabel = formatScheduleTime(end)
  return startLabel && endLabel ? `${startLabel}-${endLabel}` : startLabel || endLabel
}

function formatExactScheduleTime(value) {
  const date = parseDate(value)
  if (!date) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function formatExactScheduleRange(start, end) {
  const startLabel = formatExactScheduleTime(start)
  const endLabel = formatExactScheduleTime(end)
  return startLabel && endLabel ? `${startLabel}-${endLabel}` : startLabel || endLabel
}

function formatCalendarEventDisplayTimeText(event) {
  if (!event) {
    return ''
  }

  if (event.usedFallbackEnd) {
    return event.startLocal || formatExactScheduleTime(event.start)
  }

  if (event.startLocal && event.endLocal) {
    return `${event.startLocal}–${event.endLocal}`
  }

  return event.localRange || event.startLocal || formatExactScheduleTime(event.start)
}

function formatDiagnosticLocalDateTime(value) {
  const date = parseDate(value)

  if (!date) {
    return ''
  }

  return `${getDateKey(date)} ${formatExactScheduleTime(date)}`
}

function formatLocalDateTimeValue(value) {
  const date = parseDate(value)

  if (!date) {
    return null
  }

  return `${getDateKey(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`
}

function parseSheetDateOnly(value) {
  if (!value) {
    return null
  }

  const text = cleanText(value, 40)
  const isoDateParts = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/)

  if (isoDateParts) {
    const date = new Date(Number(isoDateParts[1]), Number(isoDateParts[2]) - 1, Number(isoDateParts[3]))
    return Number.isNaN(date.getTime()) ? null : date
  }

  const slashDateParts = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?)?$/i)

  if (!slashDateParts) {
    return null
  }

  const year = slashDateParts[3].length === 2 ? Number(`20${slashDateParts[3]}`) : Number(slashDateParts[3])
  const date = new Date(year, Number(slashDateParts[1]) - 1, Number(slashDateParts[2]))
  return Number.isNaN(date.getTime()) ? null : date
}

function parseSheetTimeParts(value) {
  const text = cleanText(value, 40).toLowerCase()

  if (!text) {
    return null
  }

  if (text === 'midnight') {
    return { hour: 0, minute: 0 }
  }

  if (text === 'noon') {
    return { hour: 12, minute: 0 }
  }

  const twelveHour = text.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i)

  if (twelveHour) {
    let hour = Number(twelveHour[1])
    const minute = Number(twelveHour[2] ?? 0)

    if (twelveHour[3].toLowerCase() === 'am') {
      hour = hour === 12 ? 0 : hour
    } else if (hour !== 12) {
      hour += 12
    }

    return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 ? { hour, minute } : null
  }

  const twentyFourHour = text.match(/^(\d{1,2}):(\d{2})$/)

  if (!twentyFourHour) {
    return null
  }

  const hour = Number(twentyFourHour[1])
  const minute = Number(twentyFourHour[2])
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 ? { hour, minute } : null
}

function combineLocalDateAndTime(date, timeParts) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime()) || !timeParts) {
    return null
  }

  const combined = new Date(date)
  combined.setHours(timeParts.hour, timeParts.minute, 0, 0)
  return Number.isNaN(combined.getTime()) ? null : combined
}

function getRoundedHoursFromMinutes(minutes) {
  if (!Number.isFinite(minutes)) {
    return null
  }

  return Math.max(1, Math.round(Math.abs(minutes) / 60))
}

function formatAssignmentDueLabel(model) {
  if (model.isOverdue) {
    if (model.hasDueTime && Number.isFinite(model.minutesUntilDue) && Math.abs(model.minutesUntilDue) < DAY_IN_MS / 60000) {
      const overdueHours = getRoundedHoursFromMinutes(model.minutesUntilDue)
      return `${overdueHours} hour${overdueHours === 1 ? '' : 's'} overdue`
    }

    const overdueDays = Math.max(1, Math.abs(model.lookAheadDayOffset ?? 0))
    return `${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue`
  }

  if (model.isDueAtMidnightTonight) {
    return 'Due at midnight tonight'
  }

  if (model.isDueToday) {
    if (model.hasDueTime) {
      const timeLabel = formatExactScheduleTime(model.parsedDueDateTimeLocal)
      const isTonight = model.parsedDueDateTimeLocal.getHours() >= 17
      return timeLabel ? `${isTonight ? 'due tonight' : 'due today'} · ${timeLabel}` : isTonight ? 'due tonight' : 'due today'
    }

    return 'due today'
  }

  if (model.isDueTomorrow) {
    return model.hasDueTime
      ? `due tomorrow · ${formatExactScheduleTime(model.parsedDueDateTimeLocal)}`
      : 'due tomorrow'
  }

  if (model.hasDueTime && model.parsedDueDateTimeLocal) {
    return `due ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(model.parsedDueDateLocal)} · ${formatExactScheduleTime(model.parsedDueDateTimeLocal)}`
  }

  return model.parsedDueDateLocal
    ? `due ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(model.parsedDueDateLocal)}`
    : 'soon'
}

function getAssignmentDueTiming(item, now = new Date()) {
  const rawDueDate = cleanText(item?.dueDate, 40) || null
  const rawDueTime = cleanText(item?.dueTime, 40) || null
  const parsedDueDateLocal = parseSheetDateOnly(rawDueDate)
  const parsedTimeParts = parseSheetTimeParts(rawDueTime)
  const parsedDueDateTimeLocal = parsedDueDateLocal && parsedTimeParts
    ? combineLocalDateAndTime(parsedDueDateLocal, parsedTimeParts)
    : null
  const hasDueTime = Boolean(parsedDueDateTimeLocal)
  const lookAheadDayOffset = parsedDueDateLocal ? getDaysUntil(parsedDueDateLocal, now) : null
  const lookAheadDayBucket = parsedDueDateLocal ? getDateKey(parsedDueDateLocal) : null
  const tomorrow = addDays(startOfLocalDay(now), 1)
  const tomorrowKey = getDateKey(tomorrow)
  const minutesUntilDue = parsedDueDateTimeLocal
    ? Math.round((parsedDueDateTimeLocal.getTime() - now.getTime()) / 60000)
    : null
  const isOverdue = hasDueTime
    ? minutesUntilDue < 0
    : lookAheadDayOffset !== null && lookAheadDayOffset < 0
  const isDueAtMidnightTonight = Boolean(
    hasDueTime &&
      lookAheadDayBucket === tomorrowKey &&
      parsedDueDateTimeLocal.getHours() === 0 &&
      parsedDueDateTimeLocal.getMinutes() === 0 &&
      !isOverdue
  )
  const isDueToday = Boolean(
    !isOverdue &&
      parsedDueDateLocal &&
      (lookAheadDayBucket === getDateKey(now) || isDueAtMidnightTonight)
  )
  const isDueTomorrow = Boolean(
    !isOverdue &&
      parsedDueDateLocal &&
      lookAheadDayBucket === tomorrowKey &&
      !isDueAtMidnightTonight
  )

  return {
    rawDueDate,
    rawDueTime,
    parsedDueDateLocal,
    parsedDueDateTimeLocal,
    hasDueTime,
    isDueToday,
    isDueTomorrow,
    isDueAtMidnightTonight,
    isOverdue,
    dueLabel: formatAssignmentDueLabel({
      parsedDueDateLocal,
      parsedDueDateTimeLocal,
      hasDueTime,
      isDueToday,
      isDueTomorrow,
      isDueAtMidnightTonight,
      isOverdue,
      minutesUntilDue,
      lookAheadDayOffset,
    }),
    minutesUntilDue,
    hoursUntilDue: hasDueTime && Number.isFinite(minutesUntilDue) ? getRoundedHoursFromMinutes(minutesUntilDue) : null,
    lookAheadDayBucket,
    lookAheadDayOffset,
  }
}

function shiftDateByDays(date, days) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return null
  }

  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function rawDueDateContainsTime(value) {
  const text = cleanText(value, 60)
  return /(?:t|\s)\d{1,2}:\d{2}(?::\d{2})?/i.test(text)
}

function getDueTimePartsFromDateTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return null
  }

  return {
    hour: date.getHours(),
    minute: date.getMinutes(),
  }
}

function formatAssignmentPracticalLabel(model) {
  if (model.isOverdue) {
    if (model.hasDueTime && Number.isFinite(model.minutesUntilDue) && Math.abs(model.minutesUntilDue) < DAY_IN_MS / 60000) {
      const overdueHours = getRoundedHoursFromMinutes(model.minutesUntilDue)
      return `${overdueHours} hour${overdueHours === 1 ? '' : 's'} overdue`
    }

    const overdueDays = Math.max(1, Math.abs(model.lookAheadDayOffset ?? 0))
    return `${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue`
  }

  if (model.isDueAtMidnightTonight) {
    return 'Due at midnight tonight'
  }

  if (model.isDueOnPracticalToday) {
    if (model.hasDueTime) {
      const timeLabel = formatExactScheduleTime(model.actualDueDateTimeLocal)

      if (model.actualDueDateOffset === 1 && model.actualDueDateTimeLocal.getHours() < 12) {
        return `due tomorrow morning · ${timeLabel}`
      }

      const isTonight = model.actualDueDateTimeLocal.getHours() >= 17
      return timeLabel ? `${isTonight ? 'due tonight' : 'due today'} · ${timeLabel}` : isTonight ? 'due tonight' : 'due today'
    }

    return 'due today'
  }

  if (model.isDueOnPracticalTomorrow) {
    return model.hasDueTime
      ? `due tomorrow · ${formatExactScheduleTime(model.actualDueDateTimeLocal)}`
      : 'due tomorrow'
  }

  if (model.hasDueTime && model.actualDueDateTimeLocal) {
    return `due ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(model.actualDueDateLocal)} · ${formatExactScheduleTime(model.actualDueDateTimeLocal)}`
  }

  return model.actualDueDateLocal
    ? `due ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(model.actualDueDateLocal)}`
    : 'soon'
}

function getAssignmentPracticalDueTiming(item, now = new Date()) {
  const rawDueDate = cleanText(item?.dueDate, 40) || null
  const rawDueTime = cleanText(item?.dueTime, 40) || null
  const embeddedDueDateTimeLocal = !rawDueTime && rawDueDateContainsTime(rawDueDate)
    ? parseDate(rawDueDate)
    : null
  const actualDueDateLocal = embeddedDueDateTimeLocal ?? parseSheetDateOnly(rawDueDate)
  const parsedTimeParts = parseSheetTimeParts(rawDueTime) || getDueTimePartsFromDateTime(embeddedDueDateTimeLocal)
  const actualDueDateTimeLocal = embeddedDueDateTimeLocal || (actualDueDateLocal && parsedTimeParts
    ? combineLocalDateAndTime(actualDueDateLocal, parsedTimeParts)
    : null)
  const hasDueTime = Boolean(actualDueDateTimeLocal)
  const practicalDueDate = hasDueTime && parsedTimeParts.hour < 12
    ? shiftDateByDays(actualDueDateLocal, -1)
    : actualDueDateLocal
  const practicalDueDateReason = !hasDueTime
    ? 'date_only_no_due_time'
    : !rawDueTime && embeddedDueDateTimeLocal && parsedTimeParts.hour < 12
      ? 'embedded_early_day_due_time_in_due_date_shifted_to_previous_workday'
      : !rawDueTime && embeddedDueDateTimeLocal
        ? 'embedded_afternoon_or_evening_due_time_in_due_date_kept_on_actual_date'
        : parsedTimeParts.hour < 12
      ? 'early_day_due_time_shifted_to_previous_workday'
      : 'afternoon_or_evening_due_time_kept_on_actual_date'
  const actualDueDateOffset = actualDueDateLocal ? getDaysUntil(actualDueDateLocal, now) : null
  const lookAheadDayOffset = practicalDueDate ? getDaysUntil(practicalDueDate, now) : null
  const lookAheadDayBucket = practicalDueDate ? getDateKey(practicalDueDate) : null
  const tomorrow = addDays(startOfLocalDay(now), 1)
  const tomorrowKey = getDateKey(tomorrow)
  const actualDueDateKey = getDateKey(actualDueDateLocal)
  const minutesUntilDue = actualDueDateTimeLocal
    ? Math.round((actualDueDateTimeLocal.getTime() - now.getTime()) / 60000)
    : null
  const isOverdue = hasDueTime
    ? minutesUntilDue < 0
    : lookAheadDayOffset !== null && lookAheadDayOffset < 0
  const isDueAtMidnightTonight = Boolean(
    hasDueTime &&
      actualDueDateKey === tomorrowKey &&
      actualDueDateTimeLocal.getHours() === 0 &&
      actualDueDateTimeLocal.getMinutes() === 0 &&
      !isOverdue
  )
  const isDueOnPracticalToday = Boolean(
    !isOverdue &&
      practicalDueDate &&
      lookAheadDayBucket === getDateKey(now)
  )
  const isDueOnPracticalTomorrow = Boolean(
    !isOverdue &&
      practicalDueDate &&
      lookAheadDayBucket === tomorrowKey
  )
  const isActualDueToday = Boolean(
    !isOverdue &&
      actualDueDateLocal &&
      actualDueDateKey === getDateKey(now)
  )

  return {
    rawDueDate,
    rawDueTime,
    actualDueDateLocal,
    actualDueDateTimeLocal,
    hasDueTime,
    practicalDueDate,
    practicalDueDateReason,
    isDueOnPracticalToday,
    isDueOnPracticalTomorrow,
    isActualDueToday,
    isOverdue,
    dueLabel: formatAssignmentPracticalLabel({
      actualDueDateLocal,
      actualDueDateTimeLocal,
      hasDueTime,
      practicalDueDate,
      isDueOnPracticalToday,
      isDueOnPracticalTomorrow,
      isDueAtMidnightTonight,
      isOverdue,
      minutesUntilDue,
      lookAheadDayOffset,
      actualDueDateOffset,
    }),
    minutesUntilDue,
    hoursUntilDue: hasDueTime && Number.isFinite(minutesUntilDue) ? getRoundedHoursFromMinutes(minutesUntilDue) : null,
    lookAheadDayBucket,
    lookAheadDayOffset,
  }
}

function getAssignmentActualSortTime(item) {
  const exactDueTime = item?.actualDueDateTimeLocal?.getTime?.()

  if (Number.isFinite(exactDueTime)) {
    return exactDueTime
  }

  const dateOnlyTime = item?.actualDueDateLocal?.getTime?.()
  return Number.isFinite(dateOnlyTime) ? dateOnlyTime : Number.POSITIVE_INFINITY
}

function normalizeSettings(settingsInput = {}) {
  const rows = Array.isArray(settingsInput)
    ? settingsInput
    : Array.isArray(settingsInput?.rows)
      ? settingsInput.rows
      : []
  const objectSettings = settingsInput && typeof settingsInput === 'object' && !Array.isArray(settingsInput)
    ? settingsInput
    : {}
  const findRow = (patterns) => {
    const match = rows.find((row) => {
      const name = cleanText(row?.setting ?? row?.name ?? row?.key, 100).toLowerCase()
      return patterns.every((pattern) => name.includes(pattern))
    })
    return cleanText(match?.value ?? match?.settingValue ?? '', 120)
  }
  const numberFrom = (value, fallback) => {
    const match = String(value ?? '').match(/\d+/)
    const number = match ? Number(match[0]) : Number(value)
    return Number.isFinite(number) && number > 0 ? number : fallback
  }

  return {
    timezone: objectSettings.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York',
    wakeTime:
      objectSettings.wakeTime ||
      objectSettings.preferredWakeTime ||
      findRow(['wake']) ||
      DEFAULTS.wakeTime,
    sleepTime:
      objectSettings.sleepTime ||
      objectSettings.preferredSleepTime ||
      findRow(['sleep']) ||
      DEFAULTS.sleepTime,
    dailyFocusGoalMinutes: numberFrom(
      objectSettings.dailyFocusGoalMinutes || objectSettings.focusGoal || findRow(['focus', 'goal']),
      DEFAULTS.dailyFocusGoalMinutes,
    ),
    minimumUsefulWorkBlock: numberFrom(
      objectSettings.minimumUsefulWorkBlock || findRow(['minimum', 'work', 'block']),
      DEFAULTS.minimumUsefulWorkBlock,
    ),
    idealDeepWorkBlock: numberFrom(
      objectSettings.idealDeepWorkBlock || findRow(['deep', 'work', 'block']),
      DEFAULTS.idealDeepWorkBlock,
    ),
    preferredWorkoutTime:
      objectSettings.preferredWorkoutTime ||
      findRow(['workout', 'time']) ||
      DEFAULTS.preferredWorkoutTime,
    planningStyle: objectSettings.planningStyle || findRow(['planning', 'style']) || null,
    riskTolerance: objectSettings.riskTolerance || findRow(['risk']) || null,
    diningPriorities: objectSettings.diningPriorities || findRow(['dining']) || null,
    campusEventInterests: objectSettings.campusEventInterests || findRow(['event']) || null,
  }
}

function isOpenStatus(status) {
  const text = cleanText(status, 80).toLowerCase()
  return !['done', 'complete', 'completed', 'submitted', 'closed', 'archived'].some((closed) => text.includes(closed))
}

function getPriorityValue(item) {
  const numeric = Number(item?.priorityValue ?? item?.priority)
  if (Number.isFinite(numeric)) {
    return numeric
  }

  const text = cleanText(item?.priority, 40).toLowerCase()
  if (['urgent', 'critical', 'high'].includes(text)) {
    return 3
  }
  if (['medium', 'normal'].includes(text)) {
    return 2
  }
  return 1
}

function normalizeAssignments(tabs = {}, now = new Date()) {
  return (Array.isArray(tabs.assignments) ? tabs.assignments : [])
    .filter((item) => item?.assignment && isOpenStatus(item.status))
    .map((item) => {
      const dueTiming = getAssignmentPracticalDueTiming(item, now)
      return {
        id: item.id ?? item.assignment,
        title: cleanText(item.assignment, 100),
        course: cleanText(item.course, 60) || null,
        status: cleanText(item.status, 60) || null,
        dueDate: dueTiming.hasDueTime
          ? formatLocalDateTimeValue(dueTiming.actualDueDateTimeLocal)
          : dueTiming.rawDueDate || null,
        daysUntilDue: dueTiming.lookAheadDayOffset,
        priority: getPriorityValue(item),
        estimatedMinutes: inferMinutes(item.estimatedTimeCommitment || item.estimatedTime || item.timeLeft, 90),
        source: 'Assignments',
        ...dueTiming,
      }
    })
    .sort((left, right) => {
      if ((left.daysUntilDue ?? 99) !== (right.daysUntilDue ?? 99)) {
        return (left.daysUntilDue ?? 99) - (right.daysUntilDue ?? 99)
      }

      if (getAssignmentActualSortTime(left) !== getAssignmentActualSortTime(right)) {
        return getAssignmentActualSortTime(left) - getAssignmentActualSortTime(right)
      }

      return right.priority - left.priority
    })
}

function normalizeExams(tabs = {}, now = new Date()) {
  return (Array.isArray(tabs.exams) ? tabs.exams : [])
    .filter((item) => (item?.title || item?.exam || item?.name) && isOpenStatus(item.status))
    .map((item) => {
      const date = item.date || item.dueDate
      const daysUntilExam = item.daysUntilExam ?? getDaysUntil(date, now)
      return {
        id: item.id ?? item.title ?? item.exam,
        title: cleanText(item.title || item.exam || item.name, 100),
        course: cleanText(item.course, 60) || null,
        type: cleanText(item.type, 40) || 'Exam',
        date,
        daysUntilExam,
        status: cleanText(item.status, 60) || null,
        priority: getPriorityValue(item),
        source: 'Exams',
      }
    })
}

function normalizeProjects(tabs = {}, now = new Date()) {
  return (Array.isArray(tabs.projects) ? tabs.projects : [])
    .filter((item) => item?.project && isOpenStatus(item.status))
    .map((item) => ({
      id: item.id ?? item.project,
      title: cleanText(item.project, 100),
      status: cleanText(item.status, 60) || null,
      deadline: item.deadline || null,
      daysUntilDeadline: item.daysUntilDeadline ?? getDaysUntil(item.deadline, now),
      priority: getPriorityValue(item),
      nextStep: cleanText(item.nextStep, 120) || null,
      estimatedMinutes: inferMinutes(
        item.estimatedHours ??
          item.estimatedTimeCommitment ??
          item.estimatedTime ??
          item.timeLeft ??
          item.weeklyMinimum ??
          item.weeklyMinimumHours,
        120,
      ),
      weeklyMinimumMinutes: inferMinutes(item.weeklyMinimum ?? item.weeklyMinimumHours, 0),
      source: 'Projects',
    }))
}

function normalizeAdmin(tabs = {}, now = new Date()) {
  return (Array.isArray(tabs.admin) ? tabs.admin : [])
    .filter((item) => item?.item && isOpenStatus(item.status))
    .map((item) => ({
      id: item.id ?? item.item,
      title: cleanText(item.item, 100),
      area: cleanText(item.area, 60) || null,
      deadline: item.deadline || null,
      daysUntilDeadline: item.daysUntilDeadline ?? getDaysUntil(item.deadline, now),
      priority: getPriorityValue(item),
      estimatedMinutes: inferMinutes(item.estimatedTimeCommitment || item.estimatedTime || item.timeLeft, 30),
      source: 'Admin',
    }))
}

function normalizeApplications(tabs = {}, now = new Date()) {
  return (Array.isArray(tabs.applications) ? tabs.applications : [])
    .filter((item) => item?.company)
    .map((item) => {
      const rawStatus = cleanText(item.status, 60) || null
      const applicationPlanningState = getApplicationPlanningState(rawStatus)

      return {
        id: item.id ?? `${item.company}-${item.position}`,
        title: cleanText([item.company, item.position].filter(Boolean).join(' '), 100),
        company: cleanText(item.company, 80),
        position: cleanText(item.position, 80) || null,
        status: rawStatus,
        applicationPlanningState,
        planningStateLabel: getApplicationPlanningLabel(rawStatus),
        deadline: item.deadline || null,
        daysUntilDeadline: item.daysUntilDeadline ?? getDaysUntil(item.deadline, now),
        priority: getPriorityValue(item),
        estimatedMinutes: inferMinutes(item.estimatedTimeCommitment || item.estimatedTime || item.timeLeft, 45),
        source: 'Applications',
      }
    })
    .filter((item) => item.applicationPlanningState !== APPLICATION_PLANNING_STATES.completed)
}

function isApplicationSchedulable(item) {
  return [
    APPLICATION_PLANNING_STATES.activeDeadline,
    APPLICATION_PLANNING_STATES.interviewPrep,
    APPLICATION_PLANNING_STATES.decisionNeeded,
  ].includes(item?.applicationPlanningState)
}

function getTodoistDueDate(task) {
  return task?.dueDate || task?.due?.date || task?.due?.datetime || null
}

function normalizeTodoistLabels(task) {
  return Array.isArray(task?.labels)
    ? task.labels.map((label) => cleanText(label, 80)).filter(Boolean)
    : []
}

function isWaitingTodoistTask(task) {
  const labels = normalizeTodoistLabels(task).map((label) => label.toLowerCase())

  return labels.some((label) =>
    ['waiting', 'wait', 'blocked', 'on hold', 'follow-up', 'follow up'].includes(label),
  )
}

function getTodoistDurationLabel(task) {
  const labels = normalizeTodoistLabels(task)
  const durationLabel = labels.find((label) =>
    /^(very quick|quick|moderate|long|very long)$/i.test(label),
  )

  if (!durationLabel) {
    return null
  }

  return durationLabel
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase())
}

function getTodoistDurationMinutes(label) {
  switch (label) {
    case 'Very Quick':
      return 15
    case 'Quick':
      return 30
    case 'Moderate':
      return 60
    case 'Long':
      return 120
    case 'Very Long':
      return 180
    default:
      return 30
  }
}

function normalizeTodoistTasks(todoistSnapshot = {}, now = new Date()) {
  return (Array.isArray(todoistSnapshot.tasks) ? todoistSnapshot.tasks : [])
    .map((task) => {
      const title = cleanText(task.content || task.title, 100)
      const dueDate = getTodoistDueDate(task)
      const daysUntilDue = dueDate ? getDaysUntil(dueDate, now) : null
      const labels = normalizeTodoistLabels(task)
      const durationLabel = getTodoistDurationLabel(task)
      const isWaiting = isWaitingTodoistTask(task)
      const isDueToday = daysUntilDue === 0
      const isOverdue = daysUntilDue !== null && daysUntilDue < 0

      if (!title) {
        return null
      }

      return {
        id: task.id ?? title,
        title,
        dueDate,
        daysUntilDue,
        isDueToday,
        isOverdue,
        isWaiting,
        labels,
        todoistDurationLabel: durationLabel,
        estimatedMinutes: getTodoistDurationMinutes(durationLabel),
        projectName: cleanText(task.projectName, 80) || null,
        priority: Number(task.priority ?? 1) || 1,
        status: cleanText(task.status ?? 'open', 60) || 'open',
        source: 'Todoist',
      }
    })
    .filter(Boolean)
}

function inferMinutes(value, fallback = 60) {
  const text = cleanText(value, 80).toLowerCase()
  const decimalMatch = text.match(/\d+(?:\.\d+)?/)
  const number = Number(decimalMatch?.[0])
  if (!Number.isFinite(number) || number <= 0) {
    return fallback
  }
  if (text.includes('hour') || text.includes('hr')) {
    return number * 60
  }
  return number
}

function normalizeEvents(calendarSnapshot = {}) {
  return (Array.isArray(calendarSnapshot.events) ? calendarSnapshot.events : [])
    .map((event) => {
      const start = parseDate(event.start)
      const parsedEnd = parseDate(event.end)
      const usedFallbackEnd = Boolean(start && !parsedEnd && !event.isAllDay)
      const end = parsedEnd ?? (start && !event.isAllDay
        ? new Date(start.getTime() + DEFAULTS.fallbackEventDurationMinutes * 60 * 1000)
        : null)
      if (!start || !end) {
        return null
      }
      const isAllDay = Boolean(event.isAllDay)
      const expandedDates = isAllDay ? getAllDayExpandedDates(start, end) : [getDateKey(start)]
      const localEndDateExclusive = isAllDay
        ? getDateKey(getAllDayEventEndExclusiveDate(end) ?? end)
        : null
      return {
        id: event.id ?? `${event.title}-${event.start}`,
        title: cleanText(event.title || event.summary || 'Untitled event', 100),
        start: start.toISOString(),
        end: end.toISOString(),
        startLocal: formatScheduleTime(start),
        endLocal: formatScheduleTime(end),
        startLocalDateTime: formatDiagnosticLocalDateTime(start),
        endLocalDateTime: formatDiagnosticLocalDateTime(end),
        localRange: formatScheduleRange(start, end),
        durationMinutes: Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000)),
        usedFallbackDuration: usedFallbackEnd,
        usedFallbackEnd,
        isAllDay,
        localStartDate: getDateKey(start),
        localEndDateExclusive,
        expandedDates,
        transparency: cleanText(event.transparency, 40) || '',
        location: cleanText(event.location, 100) || '',
        htmlLink: event.htmlLink || '',
        source: 'Google Calendar',
      }
    })
    .filter(Boolean)
}

function normalizeContextEvents(calendarSnapshot = {}) {
  return (Array.isArray(calendarSnapshot.events) ? calendarSnapshot.events : [])
    .map((event) => {
      const start = parseDate(event.start)
      const parsedEnd = parseDate(event.end)
      const usedFallbackEnd = Boolean(start && !parsedEnd && !event.isAllDay)
      const end = parsedEnd ?? (start && !event.isAllDay
        ? new Date(start.getTime() + DEFAULTS.fallbackEventDurationMinutes * 60 * 1000)
        : null)
      if (!start || !end) {
        return null
      }
      const isAllDay = Boolean(event.isAllDay)
      const expandedDates = isAllDay ? getAllDayExpandedDates(start, end) : [getDateKey(start)]
      const localEndDateExclusive = isAllDay
        ? getDateKey(getAllDayEventEndExclusiveDate(end) ?? end)
        : null

      return {
        id: event.id ?? `${event.title}-${event.start}`,
        title: cleanText(event.title || event.summary || 'Untitled event', 100),
        start: start.toISOString(),
        end: end.toISOString(),
        startLocal: formatExactScheduleTime(start),
        endLocal: formatExactScheduleTime(end),
        startLocalDateTime: formatDiagnosticLocalDateTime(start),
        endLocalDateTime: formatDiagnosticLocalDateTime(end),
        localRange: formatExactScheduleRange(start, end),
        durationMinutes: Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000)),
        usedFallbackDuration: usedFallbackEnd,
        usedFallbackEnd,
        isAllDay,
        localStartDate: getDateKey(start),
        localEndDateExclusive,
        expandedDates,
        transparency: cleanText(event.transparency, 40) || '',
        location: cleanText(event.location, 100) || '',
        source: 'Google Calendar',
      }
    })
    .filter(Boolean)
}

function overlapMinutes(left, right) {
  const start = Math.max(left.start.getTime(), right.start.getTime())
  const end = Math.min(left.end.getTime(), right.end.getTime())
  return Math.max(0, Math.round((end - start) / 60000))
}

function mergeBusyBlocks(blocks) {
  const sorted = blocks
    .filter((block) => block.start < block.end)
    .sort((left, right) => left.start.getTime() - right.start.getTime())
  const merged = []

  for (const block of sorted) {
    const last = merged.at(-1)
    if (last && block.start <= last.end) {
      last.end = new Date(Math.max(last.end.getTime(), block.end.getTime()))
    } else {
      merged.push({ start: new Date(block.start), end: new Date(block.end) })
    }
  }

  return merged
}

function formatBusyInterval(block) {
  return {
    start: block.start.toISOString(),
    end: block.end.toISOString(),
    startLocal: formatScheduleTime(block.start),
    endLocal: formatScheduleTime(block.end),
    localRange: formatScheduleRange(block.start, block.end),
    durationMinutes: Math.max(0, Math.round((block.end.getTime() - block.start.getTime()) / 60000)),
  }
}

function formatStableBlockBoundaryForId(value) {
  const date = parseDate(value)

  if (!date) {
    return 'unknown'
  }

  return [
    getDateKey(date),
    String(date.getHours()).padStart(2, '0'),
    String(date.getMinutes()).padStart(2, '0'),
  ].join('-')
}

function getStableScheduleBlockId(prefix, index, start, end) {
  return [
    prefix,
    index + 1,
    formatStableBlockBoundaryForId(start),
    formatStableBlockBoundaryForId(end),
  ].join('-')
}

function computeOpenBlocks({ dayStart, dayEnd, busyBlocks, now, minMinutes }) {
  const openBlocks = []
  const mergedBusy = mergeBusyBlocks(busyBlocks)
  let cursor = new Date(Math.max(dayStart.getTime(), now.getTime()))
  let cursorBoundary = new Date(dayStart)

  for (const busy of mergedBusy) {
    if (busy.start >= dayEnd) {
      break
    }

    if (busy.end <= cursor) {
      cursorBoundary = new Date(Math.max(cursorBoundary.getTime(), busy.end.getTime()))
      continue
    }

    if (busy.start > cursor) {
      const gapEnd = new Date(Math.min(busy.start.getTime(), dayEnd.getTime()))
      const durationMinutes = Math.floor((gapEnd.getTime() - cursor.getTime()) / 60000)
      if (durationMinutes >= minMinutes) {
        openBlocks.push(normalizeBlock(cursor, gapEnd, openBlocks.length, {
          stableStart: cursorBoundary,
          stableEnd: gapEnd,
        }))
      }
    }

    cursor = new Date(Math.max(cursor.getTime(), busy.end.getTime()))
    cursorBoundary = new Date(Math.max(cursorBoundary.getTime(), busy.end.getTime()))

    if (cursor >= dayEnd) {
      break
    }
  }

  if (dayEnd > cursor) {
    const durationMinutes = Math.floor((dayEnd.getTime() - cursor.getTime()) / 60000)
    if (durationMinutes >= minMinutes) {
      openBlocks.push(normalizeBlock(cursor, dayEnd, openBlocks.length, {
        stableStart: cursorBoundary,
        stableEnd: dayEnd,
      }))
    }
  }

  return openBlocks
}

function blockOverlapsBusyInterval(block, busy) {
  const blockStart = parseDate(block.start)
  const blockEnd = parseDate(block.end)

  if (!blockStart || !blockEnd) {
    return false
  }

  return blockStart < busy.end && blockEnd > busy.start
}

function getBlockBusyOverlap(block, busyBlocks) {
  return busyBlocks.find((busy) => blockOverlapsBusyInterval(block, busy)) ?? null
}

function rejectOverlappingBlocks(blocks, busyBlocks) {
  const usableBlocks = []
  let rejectedCount = 0

  for (const block of blocks) {
    if (getBlockBusyOverlap(block, busyBlocks)) {
      rejectedCount += 1
    } else {
      usableBlocks.push(block)
    }
  }

  return {
    usableBlocks,
    rejectedCount,
  }
}

function normalizeBlock(start, end, index, options = {}) {
  const stableStart = options.stableStart ?? start
  const stableEnd = options.stableEnd ?? end

  return {
    id: getStableScheduleBlockId('schedule-block', index, stableStart, stableEnd),
    start: start.toISOString(),
    end: end.toISOString(),
    stableStart: stableStart.toISOString(),
    stableEnd: stableEnd.toISOString(),
    startLocal: formatScheduleTime(start),
    endLocal: formatScheduleTime(end),
    localRange: formatScheduleRange(start, end),
    durationMinutes: Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60000)),
  }
}

function getBlockStatus(start, end, now) {
  if (end <= now) {
    return 'passed'
  }
  if (start <= now && end > now) {
    return 'active'
  }
  return 'upcoming'
}

function getDeterministicUse(durationMinutes, type = 'work') {
  if (type === 'workout') {
    return durationMinutes >= 45 ? 'Workout window' : 'Short movement window'
  }
  if (durationMinutes > 90) {
    return 'Deep work block'
  }
  if (durationMinutes >= 45) {
    return 'Focused progress'
  }
  if (durationMinutes >= 15) {
    return 'Small task or status update'
  }
  return 'Wrap up or reschedule'
}

function getMealWindows(day, settings) {
  return [DEFAULTS.lunchWindow, DEFAULTS.dinnerWindow].map((mealWindow) => {
    const start = dateAtClock(day, mealWindow.start, mealWindow.start)
    const end = dateAtClock(day, mealWindow.end, mealWindow.end)
    return {
      ...mealWindow,
      start: start.toISOString(),
      end: end.toISOString(),
      startLocal: formatScheduleTime(start),
      endLocal: formatScheduleTime(end),
      localRange: formatScheduleRange(start, end),
      durationMinutes: Math.round((end.getTime() - start.getTime()) / 60000),
      diningPriorities: settings.diningPriorities || null,
    }
  })
}

function getTravelBufferMinutes(leftLocation, rightLocation) {
  const left = cleanText(leftLocation, 80).toLowerCase()
  const right = cleanText(rightLocation, 80).toLowerCase()
  if (!left || !right || left === right) {
    return left && right ? 5 : 0
  }
  const offCampus = /\b(downtown|airport|station|boston|train|bus|off campus|off-campus|cafe|coffee)\b/
  const campus = /\b(campus|center|hall|lab|lecture|library|engineering|science|brown)\b/
  if ((offCampus.test(left) && campus.test(right)) || (campus.test(left) && offCampus.test(right))) {
    return 30
  }
  return 15
}

function buildTravelWarnings(events) {
  const timed = events.filter((event) => !event.isAllDay).sort((left, right) => parseDate(left.start) - parseDate(right.start))
  const warnings = []

  for (let index = 0; index < timed.length - 1; index += 1) {
    const current = timed[index]
    const next = timed[index + 1]
    const currentEnd = parseDate(current.end)
    const nextStart = parseDate(next.start)
    if (!currentEnd || !nextStart) {
      continue
    }
    const currentLocation = cleanText(current.location, 80).toLowerCase()
    const nextLocation = cleanText(next.location, 80).toLowerCase()
    if (!currentLocation || !nextLocation || currentLocation === nextLocation) {
      continue
    }
    const gapMinutes = Math.round((nextStart.getTime() - currentEnd.getTime()) / 60000)
    const requiredBufferMinutes = Math.max(15, getTravelBufferMinutes(current.location, next.location))
    if (gapMinutes >= 0 && gapMinutes < requiredBufferMinutes) {
      warnings.push({
        id: `travel-${current.id}-${next.id}`,
        title: 'Tight move between events',
        from: current.title,
        to: next.title,
        gapMinutes,
        requiredBufferMinutes,
        start: current.end,
        end: next.start,
        summary: `Only ${gapMinutes} min between different locations`,
      })
    }
  }

  return warnings
}

function blockHasTravelRisk(block, travelWarnings) {
  const start = parseDate(block.start)
  const end = parseDate(block.end)
  return travelWarnings.find((warning) => {
    const warningStart = parseDate(warning.start)
    const warningEnd = parseDate(warning.end)
    return warningStart && warningEnd && start < warningEnd && end > warningStart
  }) ?? null
}

function buildCandidateBlocks({ openBlocks, mealWindows, travelWarnings, sleepTime, now, settings, type = 'work' }) {
  return openBlocks
    .map((block) => {
      const start = parseDate(block.start)
      const end = parseDate(block.end)
      if (!start || !end) {
        return null
      }

      const overlapsMeal = mealWindows.some((meal) => {
        const mealStart = parseDate(meal.start)
        const mealEnd = parseDate(meal.end)
        return mealStart && mealEnd && overlapMinutes({ start, end }, { start: mealStart, end: mealEnd }) > 0
      })
      const travelWarning = blockHasTravelRisk(block, travelWarnings)
      const durationMinutes = block.durationMinutes
      const candidateType = type === 'workout'
        ? 'workout'
        : durationMinutes >= settings.idealDeepWorkBlock
          ? 'work'
          : durationMinutes >= 45
            ? 'review'
            : 'admin'

      return {
        ...block,
        status: getBlockStatus(start, end, now),
        type: candidateType,
        isBeforeSleepCutoff: end <= sleepTime,
        overlapsMeal,
        travelRisk: travelWarning
          ? {
              gapMinutes: travelWarning.gapMinutes,
              requiredBufferMinutes: travelWarning.requiredBufferMinutes,
              summary: travelWarning.summary,
            }
          : null,
        label: `${getDeterministicUse(durationMinutes, candidateType)} ${block.localRange}`,
        recommendedUse: getDeterministicUse(durationMinutes, candidateType),
      }
    })
    .filter(Boolean)
}

function splitBlocksAroundMeals(openBlocks, mealWindows, minMinutes) {
  const mealBusy = mealWindows
    .map((meal) => ({ start: parseDate(meal.start), end: parseDate(meal.end) }))
    .filter((meal) => meal.start && meal.end)
  const split = []

  for (const block of openBlocks) {
    const start = parseDate(block.start)
    const end = parseDate(block.end)
    if (!start || !end) {
      continue
    }
    const pieces = computeOpenBlocks({
      dayStart: start,
      dayEnd: end,
      busyBlocks: mealBusy,
      now: start,
      minMinutes,
    })
    split.push(...(pieces.length
      ? pieces.map((piece) => ({
          ...piece,
          stableStart: piece.start === block.start ? block.stableStart ?? block.start : piece.stableStart ?? piece.start,
          stableEnd: piece.stableEnd ?? piece.end,
        }))
      : [block]))
  }

  return split.map((block, index) => ({
    ...block,
    id: getStableScheduleBlockId(
      'meal-protected',
      index,
      block.stableStart ?? block.start,
      block.stableEnd ?? block.end,
    ),
  }))
}

function itemTimingLabel(days) {
  if (days === null || days === undefined) {
    return 'soon'
  }
  if (days < 0) {
    return 'overdue'
  }
  if (days === 0) {
    return 'today'
  }
  if (days === 1) {
    return 'tomorrow'
  }
  return `in ${days} days`
}

function getPriorityLabel(value) {
  return value === null || value === undefined ? null : String(value)
}

function getDueDateForRankedItem(item, sourceType) {
  if (sourceType === 'assignment') {
    return item.dueDate ?? item.rawDueDate ?? null
  }
  if (['project', 'admin', 'application'].includes(sourceType)) {
    return item.deadline ?? null
  }
  if (sourceType === 'exam' || sourceType === 'topic') {
    return item.date ?? item.dueDate ?? item.studyBy ?? null
  }
  if (sourceType === 'todoist') {
    return item.dueDate ?? null
  }
  return null
}

function getDaysUntilForRankedItem(item, sourceType) {
  if (sourceType === 'assignment') {
    return item.daysUntilDue ?? item.lookAheadDayOffset ?? null
  }
  if (['project', 'admin', 'application'].includes(sourceType)) {
    return item.daysUntilDeadline ?? null
  }
  if (sourceType === 'exam') {
    return item.daysUntilExam ?? null
  }
  if (sourceType === 'topic') {
    return item.daysUntilReview ?? item.daysUntilDue ?? null
  }
  if (sourceType === 'todoist') {
    return item.daysUntilDue ?? null
  }
  return null
}

function getUrgencyTier({ item, sourceType }) {
  const daysUntilDue = getDaysUntilForRankedItem(item, sourceType)
  const priority = Number(item.priority ?? 0)

  if (sourceType === 'calendar') {
    return 0
  }

  if (sourceType === 'todoist') {
    if (priority <= 1) {
      return 1
    }
    if (priority === 2) {
      return 2
    }
    if (priority === 3) {
      return 3
    }
    return 4
  }

  if (sourceType === 'exam') {
    return daysUntilDue !== null && daysUntilDue >= 0 && daysUntilDue <= 1 ? 1 : 2
  }

  if (daysUntilDue !== null && daysUntilDue <= 0) {
    return 1
  }
  if (daysUntilDue !== null && daysUntilDue <= 3) {
    return 2
  }
  if (sourceType === 'project' && Number(item.weeklyMinimumMinutes) >= 60) {
    return 2
  }
  if (daysUntilDue !== null && daysUntilDue <= 14) {
    return 3
  }
  if (priority >= 3) {
    return 3
  }
  return 4
}

function getRecommendedMinutesForRankedItem(item, sourceType, urgencyTier) {
  const estimate = Number(item.estimatedMinutes)
  const safeEstimate = Number.isFinite(estimate) && estimate > 0 ? estimate : null

  if (sourceType === 'calendar') {
    return Number(item.durationMinutes) || 0
  }
  if (sourceType === 'exam') {
    return 30
  }
  if (sourceType === 'todoist') {
    return getTodoistDurationMinutes(item.todoistDurationLabel)
  }
  if (sourceType === 'topic') {
    return 20
  }
  if (safeEstimate !== null && safeEstimate <= 30) {
    return Math.max(20, safeEstimate)
  }
  if (safeEstimate !== null && safeEstimate <= 120) {
    return urgencyTier <= 2 ? safeEstimate : Math.min(safeEstimate, 60)
  }
  if (safeEstimate !== null) {
    return urgencyTier <= 1 ? 120 : urgencyTier === 2 ? 90 : 60
  }
  return urgencyTier <= 1 ? 60 : 45
}

function getRankReason({ item, sourceType, urgencyTier, scheduledMinutes }) {
  const daysUntilDue = getDaysUntilForRankedItem(item, sourceType)
  const estimate = Number(item.estimatedMinutes)
  const parts = []

  if (urgencyTier === 0) {
    parts.push('Locked calendar time.')
  } else if (daysUntilDue !== null && daysUntilDue < 0) {
    parts.push(`${Math.abs(daysUntilDue)} day${Math.abs(daysUntilDue) === 1 ? '' : 's'} overdue.`)
  } else if (daysUntilDue === 0) {
    parts.push('Due today.')
  } else if (daysUntilDue !== null && daysUntilDue <= 3) {
    parts.push(`Due in ${daysUntilDue} day${daysUntilDue === 1 ? '' : 's'}.`)
  } else if (sourceType === 'todoist') {
    parts.push(`Todoist P${item.priority}; ${urgencyTier === 1 ? 'must schedule if feasible' : 'schedule only after stronger source-backed work'}.`)
  } else {
    parts.push(urgencyTier >= 4 ? 'Can wait unless extra time remains.' : 'Useful after urgent work has coverage.')
  }

  if (Number.isFinite(estimate) && estimate > 0) {
    parts.push(`${Math.round(estimate)} min estimate informs a ${scheduledMinutes} min target.`)
  }

  if (sourceType === 'exam') {
    parts.push('Schedule review/prep only unless a timed Calendar event locks the exam.')
  }

  return parts.join(' ')
}

function buildRankedSchedulingItems({ events, assignments, projects, adminDeadlines, applications, exams, todoistTasks }) {
  const sourceItems = [
    ...events
      .filter((event) => !event.isAllDay)
      .map((event) => ({ item: event, sourceType: 'calendar' })),
    ...assignments.map((item) => ({ item, sourceType: 'assignment' })),
    ...projects.map((item) => ({ item, sourceType: 'project' })),
    ...adminDeadlines.map((item) => ({ item, sourceType: 'admin' })),
    ...applications
      .filter(isApplicationSchedulable)
      .map((item) => ({ item, sourceType: 'application' })),
    ...exams.map((item) => ({ item, sourceType: 'exam' })),
    ...todoistTasks
      .filter((item) => !item.isWaiting)
      .map((item) => ({ item, sourceType: 'todoist' })),
  ]

  return sourceItems
    .map(({ item, sourceType }) => {
      const daysUntilDue = getDaysUntilForRankedItem(item, sourceType)
      const urgencyTier = getUrgencyTier({ item, sourceType })
      const scheduledMinutes = getRecommendedMinutesForRankedItem(item, sourceType, urgencyTier)
      const overdueDays = daysUntilDue !== null && daysUntilDue < 0 ? Math.abs(daysUntilDue) : null

      return {
        id: String(item.id ?? item.title ?? item.project ?? ''),
        title: cleanText(item.title || item.project || item.item || item.company || 'Untitled', 100),
        sourceType,
        applicationPlanningState: sourceType === 'application' ? item.applicationPlanningState ?? null : null,
        urgencyTier,
        dueDate: getDueDateForRankedItem(item, sourceType),
        daysUntilDue,
        overdueDays,
        estimateMinutes: Number.isFinite(Number(item.estimatedMinutes)) ? Math.round(Number(item.estimatedMinutes)) : null,
        todoistDurationLabel: item.todoistDurationLabel ?? null,
        urgentTodoist: sourceType === 'todoist' && Number(item.priority) <= 1,
        priority: getPriorityLabel(sourceType === 'todoist' ? `P${item.priority}` : item.priority),
        scheduledMinutes,
        reason: getRankReason({ item, sourceType, urgencyTier, scheduledMinutes }),
        nextStep: item.nextStep ?? null,
      }
    })
    .filter((item) => item.id && item.title)
    .sort((left, right) => {
      if (left.urgencyTier !== right.urgencyTier) {
        return left.urgencyTier - right.urgencyTier
      }
      if ((left.daysUntilDue ?? 999) !== (right.daysUntilDue ?? 999)) {
        return (left.daysUntilDue ?? 999) - (right.daysUntilDue ?? 999)
      }
      if ((right.estimateMinutes ?? 0) !== (left.estimateMinutes ?? 0)) {
        return (right.estimateMinutes ?? 0) - (left.estimateMinutes ?? 0)
      }
      return String(left.title).localeCompare(String(right.title))
    })
}

function getWorkoutStatus(whoopSnapshot = {}, now = new Date()) {
  const workouts = whoopSnapshot.workouts ?? {}
  const todayKey = getLocalDateKey(now)
  const workoutLoggedToday = getExplicitWorkoutRecords(workouts)
    .some((workout) => getLocalDateKey(getWorkoutStartedAt(workout)) === todayKey)
  return {
    workoutLoggedToday,
    label: workoutLoggedToday ? 'Workout logged today' : 'No workout logged today',
    recoveryOnly: workoutLoggedToday,
    latestWorkoutToday: workouts.latestWorkoutToday ?? null,
    readiness: whoopSnapshot.readiness ?? null,
    recovery: whoopSnapshot.recovery ?? null,
  }
}

function classifyWorkload(day) {
  const hardItems =
    day.assignments.filter((item) => item.daysUntilDue !== null && item.daysUntilDue <= 1).length +
    day.exams.filter((item) => item.daysUntilExam !== null && item.daysUntilExam <= 1).length +
    day.adminDeadlines.filter((item) => item.daysUntilDeadline !== null && item.daysUntilDeadline <= 1).length +
    day.majorProjectDeadlines.filter((item) => item.daysUntilDeadline !== null && item.daysUntilDeadline <= 3).length
  const eventMinutes = day.calendarEvents.reduce((total, event) => total + (event.isAllDay ? 0 : event.durationMinutes), 0)

  if (hardItems >= 3 || eventMinutes >= 360 || (hardItems >= 1 && eventMinutes >= 240)) {
    return 'heavy'
  }
  if (hardItems === 0 && eventMinutes < 120 && day.assignments.length <= 1 && day.exams.length === 0) {
    return 'light'
  }
  return 'normal'
}

function buildLookAhead({ now, events, assignments, exams, projects, adminDeadlines, applications, todoistTasks }) {
  const today = startOfLocalDay(now)
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(today, index)
    const dateKey = getDateKey(date)
    const day = {
      date: dateKey,
      label: new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(date),
      calendarEvents: events.filter((event) => eventOccursOnLocalDay(event, date)).slice(0, 5),
      assignments: assignments.filter((item) => item.lookAheadDayOffset === index),
      exams: exams.filter((item) => item.daysUntilExam === index),
      adminDeadlines: adminDeadlines.filter((item) => item.daysUntilDeadline === index),
      applicationFollowUps: applications.filter((item) => isApplicationSchedulable(item) && item.daysUntilDeadline === index),
      majorProjectDeadlines: projects.filter((item) => item.daysUntilDeadline === index),
      todoistTasks: todoistTasks.filter((item) => item.daysUntilDue === index),
      workloadLevel: 'normal',
    }
    day.workloadLevel = classifyWorkload(day)
    return day
  })

  const heavyDays = days.filter((day) => day.workloadLevel === 'heavy')
  const lightDays = days.filter((day) => day.workloadLevel === 'light')
  const tomorrowExam = days[1]?.exams?.[0]

  return {
    days,
    summary: [
      tomorrowExam ? `${tomorrowExam.title} tomorrow` : '',
      `${adminDeadlines.filter((item) => item.daysUntilDeadline !== null && item.daysUntilDeadline >= 0 && item.daysUntilDeadline <= 7).length} admin deadline${adminDeadlines.length === 1 ? '' : 's'}`,
      heavyDays.length ? `${heavyDays.length} heavy day${heavyDays.length === 1 ? '' : 's'}` : '',
      lightDays.length ? `${lightDays[0].label} looks light` : '',
    ].filter(Boolean).join(' - ') || 'No major load spike found.',
  }
}

function getCalendarMode(calendarSnapshot = {}) {
  return calendarSnapshot.status || calendarSnapshot.mode || 'not_connected'
}

function getRelativeDayLabel(date, now) {
  const daysUntil = getDaysUntil(date, now)
  if (daysUntil === 0) {
    return 'Today'
  }
  if (daysUntil === 1) {
    return 'Tomorrow'
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(parseDate(date) ?? date)
}

function normalizeSearchText(value) {
  return cleanText(value, 160)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function isCalendarExamDuplicate(event, examsForDay = []) {
  const eventText = normalizeSearchText([event.title, event.location].filter(Boolean).join(' '))

  if (!eventText || !/\b(exam|quiz|midterm|final|test)\b/.test(eventText)) {
    return false
  }

  return examsForDay.some((exam) => {
    const titleText = normalizeSearchText(exam.title)
    const courseText = normalizeSearchText(exam.course)
    return (titleText && eventText.includes(titleText)) ||
      (courseText && eventText.includes(courseText) && /\b(exam|quiz|midterm|final|test)\b/.test(eventText))
  })
}

function buildSourceWarnings(calendarSnapshot = {}, sheetsTabs = {}) {
  const warnings = []
  const calendarMode = getCalendarMode(calendarSnapshot)

  if (calendarMode !== 'live') {
    warnings.push({
      source: 'Google Calendar',
      message: calendarSnapshot.message || 'Calendar lookahead is unavailable.',
      severity: calendarMode === 'error' ? 'error' : 'warning',
    })
  } else if (Number(calendarSnapshot.window?.lookaheadDays ?? 0) < 7) {
    warnings.push({
      source: 'Google Calendar',
      message: 'Calendar snapshot did not include a full 7-day lookahead window.',
      severity: 'warning',
    })
  }

  if (sheetsTabs.tabErrors?.exams) {
    warnings.push({
      source: 'Google Sheets Exams',
      message: sheetsTabs.tabErrors.exams,
      severity: 'warning',
    })
  }

  return warnings
}

function normalizeOpenBlockForContext(block) {
  return {
    id: block.id,
    start: block.start,
    end: block.end,
    startLocal: block.startLocal,
    endLocal: block.endLocal,
    localRange: block.localRange,
    durationMinutes: block.durationMinutes,
    status: block.status,
    type: block.type,
    isBeforeSleepCutoff: block.isBeforeSleepCutoff,
    overlapsMeal: block.overlapsMeal,
    travelRisk: null,
    label: block.label,
    recommendedUse: block.recommendedUse,
  }
}

export function buildScheduleContext({
  calendarSnapshot = {},
  sheetsTabs = {},
  settings: rawSettings = null,
  diningSnapshot = {},
  whoopSnapshot = {},
  brownEventsSnapshot = {},
  todoistSnapshot = {},
  now = new Date(),
} = {}) {
  const engine = buildScheduleEngine({
    calendarSnapshot,
    sheetsTabs,
    settings: rawSettings,
    diningSnapshot,
    whoopSnapshot,
    brownEventsSnapshot,
    todoistSnapshot,
    now,
  })
  const settings = normalizeSettings(rawSettings ?? sheetsTabs.settings ?? {})
  const today = startOfLocalDay(now)
  const wakeTime = dateAtClock(today, settings.wakeTime, DEFAULTS.wakeTime)
  const sleepTime = dateAtClock(today, settings.sleepTime, DEFAULTS.sleepTime)
  if (sleepTime <= wakeTime) {
    sleepTime.setDate(sleepTime.getDate() + 1)
  }

  const contextEvents = normalizeContextEvents(calendarSnapshot)
  const assignments = normalizeAssignments(sheetsTabs, now)
  const exams = normalizeExams(sheetsTabs, now)
  const projects = normalizeProjects(sheetsTabs, now)
  const adminDeadlines = normalizeAdmin(sheetsTabs, now)
  const applications = normalizeApplications(sheetsTabs, now)
  const todoistTasks = normalizeTodoistTasks(todoistSnapshot, now)
  const sourceWarnings = buildSourceWarnings(calendarSnapshot, sheetsTabs)
  const todayEvents = contextEvents
    .filter((event) => eventOccursOnLocalDay(event, now))
    .sort((left, right) => parseDate(left.start) - parseDate(right.start))
  const todayAssignments = assignments
    .filter((item) => item.isOverdue || item.isDueOnPracticalToday || item.isActualDueToday)
    .map((item) => ({ ...item, timing: item.dueLabel || itemTimingLabel(item.daysUntilDue), type: 'assignment' }))
  const todayAdminDeadlines = adminDeadlines
    .filter((item) => item.daysUntilDeadline !== null && item.daysUntilDeadline <= 1)
    .map((item) => ({ ...item, timing: itemTimingLabel(item.daysUntilDeadline), type: 'admin' }))
  const todayExams = exams
    .filter((item) => item.daysUntilExam === 0)
    .map((item) => ({ ...item, timing: itemTimingLabel(item.daysUntilExam), type: 'exam' }))
  const todayProjectDeadlines = projects
    .filter((item) => item.daysUntilDeadline !== null && item.daysUntilDeadline <= 1)
    .map((item) => ({ ...item, timing: itemTimingLabel(item.daysUntilDeadline), type: 'project' }))
  const todayApplications = applications
    .filter((item) => isApplicationSchedulable(item) && item.daysUntilDeadline !== null && item.daysUntilDeadline <= 1)
    .map((item) => ({ ...item, timing: itemTimingLabel(item.daysUntilDeadline), type: 'application' }))
  const rankedSchedulingItems = buildRankedSchedulingItems({
    events: todayEvents,
    assignments,
    projects,
    adminDeadlines,
    applications,
    exams,
    todoistTasks,
  })
  const openBlocks = (engine.todaySchedule?.candidateWorkBlocks ?? []).map(normalizeOpenBlockForContext)
  const baseLookaheadOffsets = Array.from({ length: 7 }, (_, offset) => offset + 1)
  const lookaheadOffsetSet = new Set(baseLookaheadOffsets)
  const baseLookaheadDateKeys = new Set(baseLookaheadOffsets.map((daysUntil) => getDateKey(addDays(today, daysUntil))))

  for (const event of contextEvents.filter((candidate) => candidate.isAllDay)) {
    const expandedDates = Array.isArray(event.expandedDates) ? event.expandedDates : []
    const intersectsBaseWindow = expandedDates.some((dateKey) => baseLookaheadDateKeys.has(dateKey))

    if (!intersectsBaseWindow) {
      continue
    }

    for (const dateKey of expandedDates) {
      const daysUntil = getDaysUntil(dateKey, now)

      if (daysUntil !== null && daysUntil > 0 && daysUntil <= 14) {
        lookaheadOffsetSet.add(daysUntil)
      }
    }
  }

  const lookaheadDays = [...lookaheadOffsetSet].sort((left, right) => left - right).map((daysUntil) => {
    const date = addDays(today, daysUntil)
    const dateKey = getDateKey(date)
    const examsForDay = exams.filter((item) => item.daysUntilExam === daysUntil)
    const calendarEvents = contextEvents
      .filter((event) => eventOccursOnLocalDay(event, date))
      .filter((event) => !isCalendarExamDuplicate(event, examsForDay))
      .sort((left, right) => parseDate(left.start) - parseDate(right.start))
      .slice(0, 6)
    const day = {
      date: dateKey,
      label: getRelativeDayLabel(date, now),
      calendarEvents,
      assignmentsDue: assignments
        .filter((item) => item.lookAheadDayOffset === daysUntil)
        .map((item) => ({ ...item, timing: item.dueLabel || itemTimingLabel(item.daysUntilDue) })),
      exams: examsForDay,
      adminDeadlines: adminDeadlines.filter((item) => item.daysUntilDeadline === daysUntil),
      projectDeadlines: projects.filter((item) => item.daysUntilDeadline === daysUntil && item.priority >= 3),
      applications: applications.filter((item) => isApplicationSchedulable(item) && item.daysUntilDeadline === daysUntil),
      todoistTasks: todoistTasks.filter((item) => item.daysUntilDue === daysUntil),
      workloadLevel: 'normal',
    }

    day.workloadLevel = classifyWorkload({
      calendarEvents: day.calendarEvents,
      assignments: day.assignmentsDue,
      exams: day.exams,
      adminDeadlines: day.adminDeadlines,
      majorProjectDeadlines: day.projectDeadlines,
    })

    return day
  })
  const adminDeadlinesWithin30Days = adminDeadlines
    .filter((item) => item.daysUntilDeadline !== null && item.daysUntilDeadline >= 0 && item.daysUntilDeadline <= 30)
    .sort((left, right) => (left.daysUntilDeadline ?? 99) - (right.daysUntilDeadline ?? 99))
    .slice(0, 5)

  const scheduleContext = {
    today: {
      date: getDateKey(today),
      timezone: settings.timezone,
      wakeTime: wakeTime.toISOString(),
      sleepTime: sleepTime.toISOString(),
      wakeTimeLocal: formatScheduleTime(wakeTime),
      sleepTimeLocal: formatScheduleTime(sleepTime),
      fixedEvents: todayEvents,
      openBlocks,
      deadlines: [...todayAssignments, ...todayAdminDeadlines].slice(0, 6),
      projectDeadlines: todayProjectDeadlines.slice(0, 4),
      applications: todayApplications.slice(0, 4),
      exams: todayExams.slice(0, 4),
      todoistDueToday: engine.todaySchedule?.todoistDueToday ?? [],
      todoistActionableToday: engine.todaySchedule?.todoistActionableToday ?? [],
      rankedSchedulingItems,
      mealWindows: engine.todaySchedule?.mealWindows ?? [],
      workoutStatus: engine.todaySchedule?.workoutStatus ?? getWorkoutStatus(whoopSnapshot, now),
      workloadLevel: engine.todaySchedule?.workloadLevel ?? 'normal',
      travelWarnings: buildTravelWarnings(todayEvents),
    },
    lookahead: {
      days: lookaheadDays,
      adminDeadlinesWithin30Days,
    },
    debug: {
      calendarEventsTodayCount: todayEvents.length,
      calendarEventsNext7DaysCount: lookaheadDays.reduce((count, day) => count + day.calendarEvents.length, 0),
      lookaheadDaysCount: lookaheadDays.length,
      openBlocksCount: openBlocks.length,
      scheduleDurationDiagnostic: engine.todaySchedule?.scheduleDiagnostics ?? null,
      calendarRuntimeDiagnostic: calendarSnapshot.runtimeDiagnostic ?? null,
      calendarEventDisplayDiagnostic: engine.todaySchedule?.scheduleDiagnostics?.calendarEventDisplayDiagnostic ?? [],
      scheduleBlockDiagnostic: {
        busyIntervals: engine.todaySchedule?.scheduleDiagnostics?.busyIntervalsAfterMerge ?? [],
        usableBlocks: engine.todaySchedule?.scheduleDiagnostics?.generatedUsableBlocks ?? [],
        overlapCount: (engine.todaySchedule?.scheduleDiagnostics?.generatedUsableBlocks ?? [])
          .filter((block) => block.overlapsBusyInterval).length,
        focusBlockSelected: engine.todaySchedule?.scheduleDiagnostics?.focusBlockSelected ?? null,
      },
      scheduleEventDurations: engine.todaySchedule?.scheduleDiagnostics?.normalizedCalendarEvents ?? [],
      busyIntervalsBeforeMerge: engine.todaySchedule?.scheduleDiagnostics?.busyIntervalsBeforeMerge ?? [],
      busyIntervalsAfterMerge: engine.todaySchedule?.scheduleDiagnostics?.busyIntervalsAfterMerge ?? [],
      generatedUsableBlocks: engine.todaySchedule?.scheduleDiagnostics?.generatedUsableBlocks ?? [],
      blocksRejectedForOverlap: engine.todaySchedule?.scheduleDiagnostics?.blocksRejectedForOverlap ?? 0,
      blocksExcludedBecauseOverlapEvent: engine.todaySchedule?.scheduleDiagnostics?.blocksRejectedForOverlap ?? 0,
      assignmentsIncludedCount: assignments.filter((item) => item.daysUntilDue !== null && item.daysUntilDue <= 7).length,
      examsIncludedCount: exams.filter((item) => item.daysUntilExam !== null && item.daysUntilExam >= 0 && item.daysUntilExam <= 7).length,
      todoistDueTodayCount: todoistTasks.filter((item) => item.isDueToday).length,
      rankedSchedulingItems: rankedSchedulingItems.slice(0, 16),
      sourceWarnings,
    },
  }

  return scheduleContext
}

export function buildScheduleEngine({
  calendarSnapshot = {},
  sheetsTabs = {},
  settings: rawSettings = null,
  diningSnapshot = {},
  whoopSnapshot = {},
  brownEventsSnapshot = {},
  todoistSnapshot = {},
  now = new Date(),
} = {}) {
  const settings = normalizeSettings(rawSettings ?? sheetsTabs.settings ?? {})
  const today = startOfLocalDay(now)
  const wakeTime = dateAtClock(today, settings.wakeTime, DEFAULTS.wakeTime)
  const sleepTime = dateAtClock(today, settings.sleepTime, DEFAULTS.sleepTime)
  if (sleepTime <= wakeTime) {
    sleepTime.setDate(sleepTime.getDate() + 1)
  }

  const events = normalizeEvents(calendarSnapshot)
  const fixedCalendarEvents = events
    .filter((event) => {
      const start = parseDate(event.start)
      const end = parseDate(event.end)

      return start && end && start < sleepTime && end > wakeTime && eventOccursOnLocalDay(event, now)
    })
    .sort((left, right) => parseDate(left.start) - parseDate(right.start))
  const mealWindows = getMealWindows(today, settings)
  const travelWarnings = buildTravelWarnings(fixedCalendarEvents)
  const busyBlocks = events
    .filter((event) => !event.isAllDay && event.transparency !== 'transparent')
    .map((event) => ({
      title: event.title,
      start: parseDate(event.start),
      end: parseDate(event.end),
    }))
    .filter((block) => block.start && block.end)
    .filter((block) => block.start < sleepTime && block.end > wakeTime)
  const mergedBusyBlocks = mergeBusyBlocks(busyBlocks)
  const openBlocks = computeOpenBlocks({
    dayStart: wakeTime,
    dayEnd: sleepTime,
    busyBlocks,
    now,
    minMinutes: settings.minimumUsefulWorkBlock,
  })
  const blocksExcludedBecauseOverlapEvent = openBlocks
    .filter((block) => getBlockBusyOverlap(block, mergedBusyBlocks))
    .length
  const mealProtectedOpenBlocks = splitBlocksAroundMeals(openBlocks, mealWindows, settings.minimumUsefulWorkBlock)
  const assignments = normalizeAssignments(sheetsTabs, now)
  const exams = normalizeExams(sheetsTabs, now)
  const projects = normalizeProjects(sheetsTabs, now)
  const adminDeadlines = normalizeAdmin(sheetsTabs, now)
  const applications = normalizeApplications(sheetsTabs, now)
  const todoistTasks = normalizeTodoistTasks(todoistSnapshot, now)
  const lookAheadSchedule = buildLookAhead({
    now,
    events,
    assignments,
    exams,
    projects,
    adminDeadlines,
    applications,
    todoistTasks,
  })
  const todayLookahead = lookAheadSchedule.days[0] ?? { workloadLevel: 'normal' }
  const workoutStatus = getWorkoutStatus(whoopSnapshot, now)
  const rawCandidateWorkBlocks = buildCandidateBlocks({
    openBlocks: mealProtectedOpenBlocks,
    mealWindows,
    travelWarnings,
    sleepTime,
    now,
    settings,
    type: 'work',
  })
  const candidateWorkBlockValidation = rejectOverlappingBlocks(rawCandidateWorkBlocks, mergedBusyBlocks)
  const candidateWorkBlocks = candidateWorkBlockValidation.usableBlocks
  const workoutAllowed = !workoutStatus.workoutLoggedToday && todayLookahead.workloadLevel !== 'heavy'
  const rawCandidateWorkoutBlocks = workoutAllowed
    ? buildCandidateBlocks({
        openBlocks: mealProtectedOpenBlocks.filter((block) => block.durationMinutes >= 30),
        mealWindows,
        travelWarnings,
        sleepTime,
        now,
        settings,
        type: 'workout',
      }).slice(0, 3)
    : []
  const candidateWorkoutBlocks = rejectOverlappingBlocks(rawCandidateWorkoutBlocks, mergedBusyBlocks).usableBlocks

  const deadlinesTodayTomorrow = [
    ...assignments
      .filter((item) => item.isOverdue || item.isDueOnPracticalToday || item.isActualDueToday)
      .map((item) => ({ ...item, timing: item.dueLabel || itemTimingLabel(item.daysUntilDue), type: 'assignment' })),
    ...adminDeadlines
      .filter((item) => item.daysUntilDeadline === 0 || item.daysUntilDeadline === 1 || item.daysUntilDeadline < 0)
      .map((item) => ({ ...item, timing: itemTimingLabel(item.daysUntilDeadline), type: 'admin' })),
  ].slice(0, 6)
  const examsTodayTomorrowSoon = exams
    .filter((item) => item.daysUntilExam !== null && item.daysUntilExam >= 0 && item.daysUntilExam <= 7)
    .map((item) => ({ ...item, timing: itemTimingLabel(item.daysUntilExam), type: 'exam' }))
    .slice(0, 6)
  const todoistDueToday = todoistTasks
    .filter((item) => item.isDueToday && Number(item.priority) <= 1)
    .map((item) => ({ ...item, timing: 'today', type: 'todoist' }))
    .slice(0, 6)
  const todoistActionableToday = todoistTasks
    .filter((item) => Number(item.priority) <= 1 || item.isWaiting)
    .map((item) => ({
      ...item,
      timing: item.isWaiting ? 'waiting' : `P${item.priority}`,
      type: 'todoist',
    }))
    .slice(0, 8)

  return {
    todaySchedule: {
      date: getDateKey(today),
      timezone: settings.timezone,
      wakeTime: wakeTime.toISOString(),
      sleepTime: sleepTime.toISOString(),
      wakeTimeLocal: formatScheduleTime(wakeTime),
      sleepTimeLocal: formatScheduleTime(sleepTime),
      settings,
      mealWindows,
      fixedCalendarEvents,
      openBlocks,
      candidateWorkBlocks,
      candidateWorkoutBlocks,
      deadlinesTodayTomorrow,
      examsTodayTomorrowSoon,
      todoistDueToday,
      todoistActionableToday,
      travelWarnings,
      workoutStatus,
      workloadLevel: todayLookahead.workloadLevel,
      scheduleDiagnostics: {
        localToday: getDateKey(today),
        todayLocalDate: getDateKey(today),
        currentLocalTime: formatDiagnosticLocalDateTime(now),
        sleepCutoffLocal: formatDiagnosticLocalDateTime(sleepTime),
        rawCalendarEventsCount: Array.isArray(calendarSnapshot.events) ? calendarSnapshot.events.length : 0,
        normalizedCalendarEvents: fixedCalendarEvents.map((event) => ({
          title: event.title,
          startLocal: event.startLocalDateTime,
          endLocal: event.endLocalDateTime,
          displayTimeText: formatCalendarEventDisplayTimeText(event),
          durationMinutes: event.durationMinutes,
          usedFallbackEnd: Boolean(event.usedFallbackEnd),
        })),
        events: fixedCalendarEvents.map((event) => ({
          title: event.title,
          startLocal: event.startLocalDateTime,
          endLocal: event.endLocalDateTime,
          displayTimeText: formatCalendarEventDisplayTimeText(event),
          durationMinutes: event.durationMinutes,
          usedFallbackEnd: Boolean(event.usedFallbackEnd),
        })),
        calendarRuntimeDiagnostic: calendarSnapshot.runtimeDiagnostic ?? null,
        calendarEventDisplayDiagnostic: fixedCalendarEvents.map((event) => ({
          title: event.title,
          startLocal: event.startLocalDateTime,
          endLocal: event.endLocalDateTime,
          displayTimeText: formatCalendarEventDisplayTimeText(event),
          usedFallbackEnd: Boolean(event.usedFallbackEnd),
        })),
        busyIntervalsBeforeMerge: busyBlocks.map(formatBusyInterval),
        busyIntervalsAfterMerge: mergedBusyBlocks.map(formatBusyInterval),
        generatedUsableBlocks: candidateWorkBlocks.map((block) => ({
          startLocal: formatDiagnosticLocalDateTime(block.start),
          endLocal: formatDiagnosticLocalDateTime(block.end),
          localRange: block.localRange,
          durationMinutes: block.durationMinutes,
          overlapsBusyInterval: Boolean(getBlockBusyOverlap(block, mergedBusyBlocks)),
        })),
        blocksRejectedForOverlap: blocksExcludedBecauseOverlapEvent + candidateWorkBlockValidation.rejectedCount,
        blocksExcludedBecauseOverlapEvent: blocksExcludedBecauseOverlapEvent + candidateWorkBlockValidation.rejectedCount,
        focusBlockSelected: candidateWorkBlocks[0]
          ? {
              startLocal: formatDiagnosticLocalDateTime(candidateWorkBlocks[0].start),
              endLocal: formatDiagnosticLocalDateTime(candidateWorkBlocks[0].end),
              durationMinutes: candidateWorkBlocks[0].durationMinutes,
              localRange: candidateWorkBlocks[0].localRange,
            }
          : null,
        scheduleSummaryText: [
          `${fixedCalendarEvents.filter((event) => !event.isAllDay).length} timed event${fixedCalendarEvents.filter((event) => !event.isAllDay).length === 1 ? '' : 's'}`,
          `${candidateWorkBlocks.length} usable block${candidateWorkBlocks.length === 1 ? '' : 's'}`,
        ].join(' - '),
      },
      sourceFreshness: {
        calendar: calendarSnapshot.syncedAt ?? null,
        sheets: sheetsTabs.syncedAt ?? null,
        dining: diningSnapshot.syncedAt ?? null,
        whoop: whoopSnapshot.syncedAt ?? null,
        brownEvents: brownEventsSnapshot.syncedAt ?? null,
      },
    },
    lookAheadSchedule,
  }
}

export function getLiveScheduleSubtitle(blockInput, now = new Date()) {
  const block = blockInput?.sourcePayload?.scheduleCandidateBlock ??
    blockInput?.sourcePayload?.aiScheduleBlock ??
    blockInput
  const start = parseDate(block?.start)
  const end = parseDate(block?.end)

  if (!start || !end || end <= start) {
    return ''
  }

  const durationMinutes = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000))
  const startsInMinutes = Math.ceil((start.getTime() - now.getTime()) / 60000)
  const minutesLeft = Math.ceil((end.getTime() - now.getTime()) / 60000)
  const workLabel = getDeterministicUse(startsInMinutes > 0 ? durationMinutes : minutesLeft)

  if (startsInMinutes > 0) {
    return `Starts in ${startsInMinutes} min - ${durationMinutes} min planned`
  }
  if (minutesLeft > 10 && minutesLeft <= 15) {
    return `${minutesLeft} min left - wrap up or record progress`
  }
  if (minutesLeft > 0) {
    return `${minutesLeft} min left - ${workLabel.toLowerCase()}`
  }
  return 'Block passed - reschedule or mark progress'
}
