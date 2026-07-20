import {
  buildScheduleContext,
} from '../../server/scheduleEngine.js'
import {
  APPLICATION_PLANNING_STATES,
  getApplicationPlanningLabel,
  getApplicationPlanningState,
} from './applicationPlanning.js'
import {
  APP_LOCAL_TIMEZONE,
  getDateKey as getSharedLocalDateKey,
} from './dashboardStorage.js'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const SOON_DAYS = 3
const STALE_TASK_DAYS = 7
const SOURCE_STALE_AFTER_MS = 6 * 60 * 60 * 1000
const NEXT_ACTION_FALLBACK = 'Clarify next action'
const LAST_WORK_FALLBACK = 'No recent update'
const MEAL_WINDOW_RELEVANCE_GRACE_MS = 15 * 60 * 1000

const SOURCE_URL_DENYLIST_HOSTS = new Set([
  'api.openai.com',
  'api.todoist.com',
  'api.prod.whoop.com',
  'www.googleapis.com',
])

const SOURCE_URL_SECRET_PATTERN =
  /(?:access_token|api[_-]?key|client_secret|refresh_token|id_token|authorization)=/i
const TODOIST_DURATION_LABEL_RANGES = Object.freeze({
  'very quick': 'under 15 min',
  quick: '15-30 min',
  moderate: '30-60 min',
  long: '1-3 hr',
  'very long': 'over 3 hr',
})

const CARD_TEMPLATE_DEFINITIONS = {
  today_schedule: {
    templateName: 'TodayScheduleTemplate',
    cardType: 'today_schedule',
    tags: ['Schedule', 'Today'],
    icon: 'calendar-days',
    sourceLabel: 'Google Calendar',
  },
  lookahead_schedule: {
    templateName: 'WeekForecastTemplate',
    cardType: 'lookahead_schedule',
    tags: ['Look Ahead', 'Week'],
    icon: 'calendar-range',
    sourceLabel: 'Google Calendar',
  },
  focus_block: {
    templateName: 'FocusBlockTemplate',
    cardType: 'focus_block',
    tags: ['Focus Block', 'Schedule'],
    icon: 'clock',
    sourceLabel: 'Google Calendar',
  },
  travel_conflict: {
    templateName: 'TravelConflictTemplate',
    cardType: 'travel_conflict',
    tags: ['Conflict', 'Schedule'],
    icon: 'route',
    sourceLabel: 'Google Calendar',
  },
  exam_conflict: {
    templateName: 'ExamConflictTemplate',
    cardType: 'exam_conflict',
    tags: ['Conflict', 'Exam'],
    icon: 'alert-triangle',
    sourceLabel: 'Google Calendar + Sheets',
  },
  assignment: {
    templateName: 'AssignmentTemplate',
    cardType: 'assignment',
    tags: ['Upcoming', 'Assignment'],
    icon: 'clipboard-list',
    sourceLabel: 'Google Sheets',
  },
  exam: {
    templateName: 'ExamTemplate',
    cardType: 'exam',
    tags: ['Upcoming', 'Exam'],
    icon: 'graduation-cap',
    sourceLabel: 'Google Sheets',
  },
  topic: {
    templateName: 'TopicTemplate',
    cardType: 'topic',
    tags: ['Review', 'Topic'],
    icon: 'book-open',
    sourceLabel: 'Google Sheets',
  },
  project: {
    templateName: 'ProjectTemplate',
    cardType: 'project',
    tags: ['Maintenance', 'Project'],
    icon: 'folder-kanban',
    sourceLabel: 'Google Sheets',
  },
  admin: {
    templateName: 'AdminTemplate',
    cardType: 'admin',
    tags: ['Upcoming', 'Admin'],
    icon: 'inbox',
    sourceLabel: 'Google Sheets',
  },
  application: {
    templateName: 'ApplicationTemplate',
    cardType: 'application',
    tags: ['In Progress', 'Application'],
    icon: 'briefcase',
    sourceLabel: 'Google Sheets',
  },
  task: {
    templateName: 'TodoistTaskTemplate',
    cardType: 'task',
    tags: ['Today', 'Task'],
    icon: 'check-square',
    sourceLabel: 'Todoist',
  },
  weather: {
    templateName: 'WeatherTemplate',
    cardType: 'weather',
    tags: ['Info', 'Weather'],
    icon: 'cloud-sun',
    sourceLabel: 'Weather',
  },
  dining: {
    templateName: 'DiningTemplate',
    cardType: 'dining',
    tags: ['Dining'],
    icon: 'utensils',
    sourceLabel: 'Brown Dining',
  },
  health: {
    templateName: 'HealthTemplate',
    cardType: 'health',
    tags: ['Health'],
    icon: 'activity',
    sourceLabel: 'WHOOP',
  },
  brown_event: {
    templateName: 'BrownEventTemplate',
    cardType: 'brown_event',
    tags: ['Upcoming', 'Event'],
    icon: 'map-pin',
    sourceLabel: 'Brown Events',
  },
  data_issue: {
    templateName: 'DataIssueTemplate',
    cardType: 'data_issue',
    tags: ['Issue', 'Data'],
    icon: 'database-alert',
    sourceLabel: 'Source',
  },
  generic: {
    templateName: 'GenericTemplate',
    cardType: null,
    tags: ['Info'],
    icon: 'sparkles',
    sourceLabel: 'Northline',
  },
}

const TEMPLATE_CATEGORY_KEYS = {
  Assignment: 'assignment',
  Exam: 'exam',
  Projects: 'project',
  Project: 'project',
  Admin: 'admin',
  Todoist: 'task',
  Weather: 'weather',
  Food: 'dining',
  Health: 'health',
  Campus: 'brown_event',
  Data: 'data_issue',
  School: 'topic',
}

const TEMPLATE_SOURCE_KEYS = {
  todoist: 'task',
  weather: 'weather',
  whoop: 'health',
  'brown dining': 'dining',
  'brown events': 'brown_event',
}

function cleanText(value, maxLength = null) {
  const text = String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()

  if (!maxLength || text.length <= maxLength) {
    return text
  }

  return `${text.slice(0, maxLength - 3).trimEnd()}...`
}

function isUnusableActionText(value) {
  const normalizedValue = cleanText(value).toLowerCase()

  return !normalizedValue || ['-', 'n/a', 'na', 'none', 'null', 'todo', 'tbd', 'unknown'].includes(normalizedValue)
}

function getNextActionText(value) {
  return isUnusableActionText(value) ? NEXT_ACTION_FALLBACK : cleanText(value, 120)
}

function getLastWorkText(value) {
  return parseLocalDate(value) ? cleanText(value, 80) : LAST_WORK_FALLBACK
}

function shortenTitle(value, maxLength = 60) {
  return cleanText(value, maxLength)
}

function parseLocalDate(value) {
  if (!value) {
    return null
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }

  const normalizedValue = String(value).trim()
  const isoDateParts = normalizedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const isoLocalDateTimeParts = normalizedValue.match(/^(\d{4})-(\d{1,2})-(\d{1,2})T(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
  const date = isoDateParts
    ? new Date(Number(isoDateParts[1]), Number(isoDateParts[2]) - 1, Number(isoDateParts[3]))
    : isoLocalDateTimeParts
      ? new Date(
          Number(isoLocalDateTimeParts[1]),
          Number(isoLocalDateTimeParts[2]) - 1,
          Number(isoLocalDateTimeParts[3]),
          Number(isoLocalDateTimeParts[4]),
          Number(isoLocalDateTimeParts[5]),
          Number(isoLocalDateTimeParts[6] ?? 0),
        )
    : new Date(normalizedValue)

  return Number.isNaN(date.getTime()) ? null : date
}

function getLocalDateKey(value, timeZone = APP_LOCAL_TIMEZONE) {
  const date = parseLocalDate(value)

  if (!date) {
    return ''
  }

  return getSharedLocalDateKey(date, timeZone)
}

function formatDate(value) {
  if (!value) {
    return ''
  }

  const date = parseLocalDate(value)

  if (!date) {
    return String(value)
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date)
}

function formatTime(value) {
  if (!value) {
    return ''
  }

  const date = value instanceof Date ? value : new Date(value)

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function formatRange(start, end) {
  const startLabel = formatTime(start)
  const endLabel = formatTime(end)

  return startLabel && endLabel ? `${startLabel}-${endLabel}` : startLabel || ''
}

function formatDaysPhrase(days) {
  if (days === null || days === undefined) {
    return ''
  }

  if (days < 0) {
    return `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`
  }

  if (days === 0) {
    return 'due today'
  }

  return `due in ${days} day${days === 1 ? '' : 's'}`
}

function capitalizeWords(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
}

function formatStatusLabel(value, fallback = '') {
  const text = cleanText(value || fallback)

  if (!text) {
    return ''
  }

  const normalizedText = text.toLowerCase().replace(/\s+/g, ' ').trim()
  const statusLabels = {
    'not started': 'Not started',
    'early stages': 'Early stages',
    'in progress': 'In progress',
    reviewing: 'Reviewing',
    submitted: 'Submitted',
    studying: 'Studying',
    ready: 'Ready',
    completed: 'Completed',
    considering: 'Considering',
    interviewing: 'Interviewing',
    offered: 'Offered',
    withdrawn: 'Withdrawn',
    declined: 'Declined',
    unknown: 'Unknown',
  }

  return statusLabels[normalizedText] ?? capitalizeWords(text)
}

function formatPriorityLabel(value) {
  const numericValue = Number(value)

  if (!Number.isFinite(numericValue)) {
    return ''
  }

  if (numericValue >= 4) {
    return 'High priority'
  }

  if (numericValue >= 3) {
    return 'Medium priority'
  }

  return ''
}

function normalizeTodoistPriority(rawPriority) {
  const raw = Number(rawPriority)
  const safeRaw = Number.isFinite(raw) ? Math.min(4, Math.max(1, Math.round(raw))) : 1
  const rank = 5 - safeRaw
  const userFacingPriority =
    safeRaw >= 4 ? 'Urgent'
      : safeRaw === 3 ? 'High priority'
        : safeRaw === 2 ? 'Medium priority'
          : 'Low priority'

  return {
    rawPriority: safeRaw,
    normalizedPriority: `P${rank}`,
    userFacingPriority,
    rank,
    isHighPriority: rank === 1,
  }
}

function formatTodoistRankPriorityLabel(priority) {
  const rank = Number(priority)

  if (!Number.isFinite(rank)) {
    return ''
  }

  if (rank <= 1) return 'Urgent'
  if (rank === 2) return 'High priority'
  if (rank === 3) return 'Medium priority'
  return 'Low priority'
}

function formatDueFragment(days, absoluteDate = null) {
  if (days === null || days === undefined) {
    return absoluteDate ? `Due ${formatDate(absoluteDate)}` : ''
  }

  if (days < 0) {
    return `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`
  }

  if (days === 0) {
    return 'Due today'
  }

  if (days === 1) {
    return 'Due tomorrow'
  }

  return `Due in ${days} day${days === 1 ? '' : 's'}`
}

function formatLocalDateTimeValue(value) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    return null
  }

  return `${formatLocalDateOnly(value)}T${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}:${String(value.getSeconds()).padStart(2, '0')}`
}

function formatDiagnosticLocalDateTime(value) {
  const date = parseLocalDate(value)

  if (!date) {
    return null
  }

  return `${formatLocalDateOnly(date)} ${formatTime(date)}`
}

function parseSheetTimeParts(value) {
  const text = cleanText(value, 40)

  if (!text) {
    return null
  }

  const lowered = text.toLowerCase()

  if (lowered === 'midnight') {
    return { hour: 0, minute: 0 }
  }

  if (lowered === 'noon') {
    return { hour: 12, minute: 0 }
  }

  const twelveHour = lowered.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i)

  if (twelveHour) {
    let hour = Number(twelveHour[1])
    const minute = Number(twelveHour[2] ?? 0)

    if (hour < 1 || hour > 12 || minute < 0 || minute > 59) {
      return null
    }

    if (twelveHour[3].toLowerCase() === 'am') {
      hour = hour === 12 ? 0 : hour
    } else if (hour !== 12) {
      hour += 12
    }

    return { hour, minute }
  }

  const twentyFourHour = lowered.match(/^(\d{1,2}):(\d{2})$/)

  if (!twentyFourHour) {
    return null
  }

  const hour = Number(twentyFourHour[1])
  const minute = Number(twentyFourHour[2])

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null
  }

  return { hour, minute }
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

function getWaitingSummary(value) {
  const text = cleanText(value, 90)

  if (!text) {
    return ''
  }

  if (/email/i.test(text)) {
    return 'waiting on email'
  }

  return `waiting on ${text.charAt(0).toLowerCase()}${text.slice(1)}`
}

function joinFragments(parts) {
  return parts.filter(Boolean).join(' \u00b7 ')
}

function formatWorkloadFragment(value) {
  const text = cleanText(value, 80)

  if (!text) {
    return ''
  }

  return /^\d+$/.test(text) ? `${text} tasks` : text
}

function formatAssignmentEstimatedHours(value) {
  const text = cleanText(value, 80)

  if (!text) {
    return ''
  }

  const numericMatch = text.match(/^\d+(?:\.\d+)?$/)

  if (numericMatch) {
    return `${numericMatch[0]} hr`
  }

  const hoursMatch = text.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)$/i)

  if (hoursMatch) {
    return `${hoursMatch[1]} hr`
  }

  return text
}

function getTodoistDateTitlePrefix(task) {
  if (!task.dueDate) {
    return 'Stale Task'
  }

  if (task.daysUntilDue === 0) {
    return 'Do today'
  }

  if (task.daysUntilDue === 1) {
    return 'Do tomorrow'
  }

  return `Scheduled for ${formatDate(task.dueDate)}`
}

function getTodoistDateSignal(task) {
  if (!task.dueDate) {
    return ''
  }

  if (task.daysUntilDue === 0) {
    return 'Due today'
  }

  if (task.daysUntilDue === 1) {
    return 'Due tomorrow'
  }

  return `Due ${formatDate(task.dueDate)}`
}

function getTodoistDateDetailLabel(task) {
  if (task.daysUntilDue === 0) {
    return 'Do today'
  }

  if (task.daysUntilDue === 1) {
    return 'Do tomorrow'
  }

  return 'Scheduled for'
}

function formatReviewPhrase(days) {
  if (days === null || days === undefined) {
    return ''
  }

  if (days < 0) {
    return `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue for review`
  }

  if (days === 0) {
    return 'due for review today'
  }

  return `due for review in ${days} day${days === 1 ? '' : 's'}`
}

function getUpcomingExamTopicNames(exams = [], now = new Date()) {
  const names = new Set()

  for (const exam of Array.isArray(exams) ? exams : []) {
    const examDate = parseSheetDateOnly(exam.date || exam.dueDate)
    const daysUntilExam = examDate ? getDaysUntil(examDate, now) : null
    const status = normalizeLookupKey(exam.status)

    if (status.includes('complete') || status.includes('done') || daysUntilExam === null || daysUntilExam < 0) {
      continue
    }

    splitListLikeValue(exam.topics).forEach((topicName) => {
      const normalizedName = normalizeLookupKey(topicName)

      if (normalizedName) {
        names.add(normalizedName)
      }
    })
  }

  return names
}

function parseSheetDate(value) {
  if (!value) {
    return null
  }

  const normalizedValue = String(value).trim()
  const isoDateParts = normalizedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/)

  if (isoDateParts) {
    return new Date(Number(isoDateParts[1]), Number(isoDateParts[2]) - 1, Number(isoDateParts[3]))
  }

  const parsedTime = new Date(normalizedValue).getTime()

  if (!Number.isNaN(parsedTime)) {
    return new Date(parsedTime)
  }

  const dateParts = normalizedValue.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)

  if (!dateParts) {
    return null
  }

  const month = Number(dateParts[1]) - 1
  const day = Number(dateParts[2])
  const year =
    dateParts[3].length === 2 ? Number(`20${dateParts[3]}`) : Number(dateParts[3])
  const date = new Date(year, month, day)

  return Number.isNaN(date.getTime()) ? null : date
}

function parseSheetDateOnly(value) {
  if (!value) {
    return null
  }

  const normalizedValue = String(value).trim()
  const isoDateParts = normalizedValue.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/)

  if (isoDateParts) {
    const date = new Date(Number(isoDateParts[1]), Number(isoDateParts[2]) - 1, Number(isoDateParts[3]))
    return Number.isNaN(date.getTime()) ||
      date.getFullYear() !== Number(isoDateParts[1]) ||
      date.getMonth() !== Number(isoDateParts[2]) - 1 ||
      date.getDate() !== Number(isoDateParts[3])
      ? null
      : date
  }

  const slashDateParts = normalizedValue.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?)?$/i)

  if (!slashDateParts) {
    return null
  }

  const year =
    slashDateParts[3].length === 2 ? Number(`20${slashDateParts[3]}`) : Number(slashDateParts[3])
  const month = Number(slashDateParts[1]) - 1
  const day = Number(slashDateParts[2])
  const date = new Date(year, month, day)

  return Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
    ? null
    : date
}

function formatLocalDateOnly(value) {
  if (!value) {
    return null
  }

  return [
    String(value.getFullYear()).padStart(4, '0'),
    String(value.getMonth() + 1).padStart(2, '0'),
    String(value.getDate()).padStart(2, '0'),
  ].join('-')
}

function getDaysUntil(date, now) {
  if (!date) {
    return null
  }

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

  return Math.ceil((startOfTarget - startOfToday) / DAY_IN_MS)
}

function shiftLocalDateByDays(date, days) {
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

function getRawSheetAssignmentValue(header, assignment) {
  const normalizedHeader = cleanText(header, 80).toLowerCase()

  if (normalizedHeader.includes('assignment')) {
    return assignment.assignment ?? ''
  }
  if (normalizedHeader.includes('status')) {
    return assignment.status ?? ''
  }
  if (normalizedHeader.includes('deadline') || normalizedHeader.includes('due date') || normalizedHeader === 'due') {
    return assignment.dueDate ?? ''
  }
  if (normalizedHeader.includes('due time') || normalizedHeader.includes('time due')) {
    return assignment.dueTime ?? ''
  }
  if (normalizedHeader.includes('time left')) {
    return assignment.timeLeft ?? ''
  }
  if (normalizedHeader.includes('course')) {
    return assignment.course ?? ''
  }
  if (normalizedHeader.includes('priority')) {
    return assignment.priority ?? ''
  }
  if (normalizedHeader === 'type') {
    return assignment.type ?? ''
  }
  if (normalizedHeader.includes('hour') || normalizedHeader.includes('estimated time')) {
    return assignment.estimatedTimeCommitment ?? ''
  }
  if (normalizedHeader.includes('note')) {
    return assignment.notes ?? ''
  }

  return ''
}

function buildAssignmentDeadlineTracePayload(assignment, dueTiming, options = {}) {
  const headers = Array.isArray(options.tabDiagnostics?.assignments?.headers)
    ? options.tabDiagnostics.assignments.headers
    : []
  const rowValues = headers.map((header) => getRawSheetAssignmentValue(header, assignment))
  const rawSheetRow = {
    headers,
    rowValues,
    headerValuePairs: headers.map((header, index) => ({ header, value: rowValues[index] ?? '' })),
  }
  const sourceFieldNamesUsed = dueTiming.hasDueTime && !dueTiming.rawDueTime && rawDueDateContainsTime(dueTiming.rawDueDate)
    ? ['dueDate']
    : dueTiming.hasDueTime
      ? ['dueDate', 'dueTime']
      : ['dueDate']

  return {
    rawSheetRow,
    parsedAssignment: {
      title: assignment.assignment ?? '',
      dueDate: assignment.dueDate ?? '',
      dueTime: assignment.dueTime ?? '',
      deadline: assignment.dueDate ?? '',
      date: assignment.dueDate ?? '',
      time: assignment.dueTime ?? '',
      sourceFieldNamesUsed,
      embeddedDueTimeInDueDate: rawDueDateContainsTime(dueTiming.rawDueDate),
    },
    normalizedAssignment: {
      title: assignment.assignment ?? '',
      rawDueDate: dueTiming.rawDueDate,
      rawDueTime: dueTiming.rawDueTime,
      parsedDueDateLocal: dueTiming.actualDueDateLocalLabel,
      parsedDueDateTimeLocal: dueTiming.actualDueDateTimeLocalLabel,
      hasDueTime: dueTiming.hasDueTime,
      actualDueDateTimeLocal: dueTiming.actualDueDateTimeLocalLabel,
      practicalDueDate: dueTiming.practicalDueDateLabel,
      practicalDueDateReason: dueTiming.practicalDueDateReason,
      dueLabel: dueTiming.dueLabel,
      isDueToday: dueTiming.isDueOnPracticalToday || dueTiming.isActualDueToday,
      isDueTomorrow: dueTiming.isDueOnPracticalTomorrow,
      isOverdue: dueTiming.isOverdue,
      lookAheadDayBucket: dueTiming.lookAheadDayBucket,
    },
  }
}

function formatAssignmentPracticalDueLabel(model) {
  if (!model) {
    return ''
  }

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
      const timeLabel = formatTime(model.actualDueDateTimeLocal)

      if (model.actualDueDateOffset === 1 && model.actualDueDateTimeLocal.getHours() < 12) {
        return `Due tomorrow morning · ${timeLabel}`
      }

      const isTonight = model.actualDueDateTimeLocal.getHours() >= 17
      return timeLabel ? `${isTonight ? 'Due tonight' : 'Due today'} · ${timeLabel}` : isTonight ? 'Due tonight' : 'Due today'
    }

    return 'Due today'
  }

  if (model.isDueOnPracticalTomorrow) {
    return model.hasDueTime
      ? `Due tomorrow · ${formatTime(model.actualDueDateTimeLocal)}`
      : 'Due tomorrow'
  }

  if (model.hasDueTime && model.actualDueDateTimeLocal) {
    return `Due ${formatDate(model.actualDueDateLocal)} · ${formatTime(model.actualDueDateTimeLocal)}`
  }

  return model.actualDueDateLocal ? `Due ${formatDate(model.actualDueDateLocal)}` : ''
}

function getAssignmentPracticalTimingModel(assignment, now = new Date()) {
  const rawDueDate = cleanText(assignment?.dueDate, 40) || null
  const rawDueTime = cleanText(assignment?.dueTime, 40) || null
  const embeddedDueDateTimeLocal = !rawDueTime && rawDueDateContainsTime(rawDueDate)
    ? parseSheetDate(rawDueDate)
    : null
  const actualDueDateLocal = embeddedDueDateTimeLocal ?? parseSheetDateOnly(rawDueDate)
  const parsedTimeParts = parseSheetTimeParts(rawDueTime) || getDueTimePartsFromDateTime(embeddedDueDateTimeLocal)
  const actualDueDateTimeLocal = embeddedDueDateTimeLocal || (actualDueDateLocal && parsedTimeParts
    ? combineLocalDateAndTime(actualDueDateLocal, parsedTimeParts)
    : null)
  const hasDueTime = Boolean(actualDueDateTimeLocal)
  const practicalDueDate = hasDueTime && parsedTimeParts.hour < 12
    ? shiftLocalDateByDays(actualDueDateLocal, -1)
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
  const lookAheadDayBucket = practicalDueDate ? formatLocalDateOnly(practicalDueDate) : null
  const todayDateKey = formatLocalDateOnly(now)
  const tomorrowDate = shiftLocalDateByDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), 1)
  const tomorrowDateKey = formatLocalDateOnly(tomorrowDate)
  const actualDueDateKey = formatLocalDateOnly(actualDueDateLocal)
  const minutesUntilDue = actualDueDateTimeLocal
    ? Math.round((actualDueDateTimeLocal.getTime() - now.getTime()) / 60000)
    : null
  const isOverdue = hasDueTime
    ? minutesUntilDue < 0
    : lookAheadDayOffset !== null && lookAheadDayOffset < 0
  const isDueAtMidnightTonight = Boolean(
    hasDueTime &&
      actualDueDateKey === tomorrowDateKey &&
      actualDueDateTimeLocal.getHours() === 0 &&
      actualDueDateTimeLocal.getMinutes() === 0 &&
      !isOverdue
  )
  const isDueOnPracticalToday = Boolean(
    !isOverdue &&
      practicalDueDate &&
      lookAheadDayBucket === todayDateKey
  )
  const isDueOnPracticalTomorrow = Boolean(
    !isOverdue &&
      practicalDueDate &&
      lookAheadDayBucket === tomorrowDateKey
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
    isOverdue,
    dueLabel: formatAssignmentPracticalDueLabel({
      actualDueDateLocal,
      actualDueDateTimeLocal,
      hasDueTime,
      practicalDueDate,
      isDueOnPracticalToday,
      isDueOnPracticalTomorrow,
      isOverdue,
      isDueAtMidnightTonight,
      minutesUntilDue,
      lookAheadDayOffset,
      actualDueDateOffset,
    }),
    minutesUntilDue,
    hoursUntilDue: hasDueTime && Number.isFinite(minutesUntilDue)
      ? getRoundedHoursFromMinutes(minutesUntilDue)
      : null,
    lookAheadDayBucket,
    lookAheadDayOffset,
    actualDueDateLocalLabel: formatLocalDateOnly(actualDueDateLocal),
    actualDueDateTimeLocalLabel: formatDiagnosticLocalDateTime(actualDueDateTimeLocal),
    practicalDueDateLabel: formatLocalDateOnly(practicalDueDate),
    currentLocalTime: formatDiagnosticLocalDateTime(now),
  }
}

function getAssignmentActualSortTime(assignment) {
  const exactDueTime = assignment?.actualDueDateTimeLocal?.getTime?.()

  if (Number.isFinite(exactDueTime)) {
    return exactDueTime
  }

  const dateOnlyTime = assignment?.actualDueDateLocal?.getTime?.()
  return Number.isFinite(dateOnlyTime) ? dateOnlyTime : Number.POSITIVE_INFINITY
}

function isSameLocalDay(date, comparisonDate) {
  return (
    date.getFullYear() === comparisonDate.getFullYear() &&
    date.getMonth() === comparisonDate.getMonth() &&
    date.getDate() === comparisonDate.getDate()
  )
}

function isOpenSheetStatus(status) {
  const normalizedStatus = String(status ?? '').toLowerCase()

  return !['done', 'complete', 'completed', 'submitted', 'closed', 'archived'].some((closedStatus) =>
    normalizedStatus.includes(closedStatus),
  )
}

function isActiveProjectStatus(status) {
  return ['in progress', 'active', 'working'].includes(String(status ?? '').trim().toLowerCase())
}

function formatWeeklyMinimum(value) {
  const text = cleanText(value)

  if (!text) {
    return ''
  }

  if (/\b(h|hr|hrs|hour|hours|per week|wk)\b/i.test(text)) {
    return text
  }

  return `${text} hr`
}

function formatWeeklyMinimumReason(value) {
  const text = cleanText(value)
  const numericValue = Number(text)

  if (Number.isFinite(numericValue) && numericValue > 0) {
    return `${numericValue} hour${numericValue === 1 ? '' : 's'}`
  }

  return formatWeeklyMinimum(text)
}

function isActiveApplicationStatus(status) {
  return getApplicationPlanningState(status) === APPLICATION_PLANNING_STATES.activeDeadline
}

function isSchedulableApplicationPlanningState(state) {
  return [
    APPLICATION_PLANNING_STATES.activeDeadline,
    APPLICATION_PLANNING_STATES.interviewPrep,
    APPLICATION_PLANNING_STATES.decisionNeeded,
  ].includes(state)
}

function getPriorityValue(row) {
  return typeof row.priorityValue === 'number' ? row.priorityValue : 1
}

function normalizeBoolean(value) {
  if (value === true) {
    return true
  }

  if (value === false) {
    return false
  }

  return ['1', 'checked', 'true', 'x', 'yes'].includes(
    String(value ?? '').trim().toLowerCase(),
  )
}

function isIgnoredTopic(topic) {
  if (!isOpenSheetStatus(topic.status)) {
    return true
  }

  const searchText = `${topic.status ?? ''} ${topic.notes ?? ''}`.toLowerCase()

  return /\b(ignore|ignored|skip|skipped|archived?)\b/.test(searchText)
}

function isMasteredTopic(topic) {
  const masteryText = normalizeLookupKey([
    topic.mastery,
    topic.understanding,
    topic.level,
    topic.status,
  ].filter(Boolean).join(' '))
  const masteryPercent = getTopicMasteryPercent(topic.mastery ?? topic.understanding ?? topic.level)

  return masteryText.includes('mastered') || masteryPercent >= 95
}

function getAdminClusterKey(item) {
  const text = normalizeLookupKey([item.area, item.item, item.notes].filter(Boolean).join(' '))
  const deadlineKey = parseSheetDate(item.deadline) ? formatLocalDateOnly(parseSheetDate(item.deadline)) : ''

  if (/\b(health|immunization|tb|medical|vaccine|patient|portal)\b/.test(text)) {
    return `brown-health:${deadlineKey || 'no-date'}`
  }

  if (!deadlineKey || !item.area) {
    return ''
  }

  return `${normalizeLookupKey(item.area)}:${deadlineKey}`
}

function getAdminClusterTitle(cluster) {
  const firstText = normalizeLookupKey(cluster.items[0]?.item)

  if (cluster.groupId.startsWith('brown-health') || /\b(health|immunization|tb|medical)\b/.test(firstText)) {
    return 'Brown health forms'
  }

  return cleanText(cluster.items[0]?.area, 60) || 'Admin deadline group'
}

function getAdminClusterNextMove(cluster) {
  if (cluster.groupId.startsWith('brown-health')) {
    return 'Start with the item that may require outside records, then complete the remaining health forms in one sitting.'
  }

  return 'Batch these related admin items in one sitting, starting with the item that may unlock the rest.'
}

function buildAdminClusters(adminItems, now) {
  const grouped = new Map()

  for (const item of adminItems) {
    const groupId = getAdminClusterKey(item)

    if (!groupId) {
      continue
    }

    const currentGroup = grouped.get(groupId) ?? []
    currentGroup.push(item)
    grouped.set(groupId, currentGroup)
  }

  return [...grouped.entries()]
    .map(([groupId, items]) => ({
      groupId,
      items,
      deadlineObject: items
        .map((item) => parseSheetDate(item.deadline))
        .filter(Boolean)
        .sort((left, right) => left.getTime() - right.getTime())[0] ?? null,
      priority: Math.max(...items.map((item) => getPriorityValue(item))),
    }))
    .filter((cluster) => cluster.items.length >= 2)
    .map((cluster) => ({
      ...cluster,
      title: getAdminClusterTitle(cluster),
      daysUntilDeadline: cluster.deadlineObject ? getDaysUntil(cluster.deadlineObject, now) : null,
    }))
}

function formatTopicDigitizationDetail(topic) {
  return [
    cleanText(topic.topic, 90),
    topic.course ? `Course: ${cleanText(topic.course, 60)}` : '',
    topic.level ? `Level: ${cleanText(topic.level, 60)}` : '',
    topic.learnedDate ? `Last reviewed: ${formatDate(topic.learnedDate)}` : '',
    topic.reviewDateObject ? `Review: ${formatDate(topic.reviewDateObject)}` : '',
    topic.hasPriority ? formatPriorityLabel(topic.priority) : '',
  ]
    .filter(Boolean)
    .join(' / ')
}

function getTopicDigitizationUrgency(topics) {
  const highPriorityCount = topics.filter((topic) => topic.priority >= 3).length
  const reviewDueSoonCount = topics.filter(
    (topic) => topic.daysUntilReview !== null && topic.daysUntilReview <= SOON_DAYS,
  ).length
  const highPriorityDueSoonCount = topics.filter(
    (topic) =>
      topic.priority >= 3 &&
      topic.daysUntilReview !== null &&
      topic.daysUntilReview <= SOON_DAYS,
  ).length

  if (highPriorityDueSoonCount >= 3) {
    return 4
  }

  if (highPriorityCount > 0 || reviewDueSoonCount > 0) {
    return 3
  }

  return 2
}

function getSourceStatus(mode, liveLabel) {
  if (mode === 'live') {
    return liveLabel
  }

  if (mode === 'error') {
    return 'Error'
  }

  if (mode === 'unavailable') {
    return 'Unavailable'
  }

  return 'Not connected'
}

function extractUrl(value) {
  const match = String(value ?? '').match(/https?:\/\/[^\s<>"')]+/i)

  return match ? match[0].replace(/[.,;:!?]+$/, '') : ''
}

function getSafeSourceUrl(value) {
  const candidate = typeof value === 'string' && value.startsWith('http')
    ? value
    : extractUrl(value)

  if (!candidate || SOURCE_URL_SECRET_PATTERN.test(candidate)) {
    return null
  }

  try {
    const url = new URL(candidate)
    const hostname = url.hostname.toLowerCase()

    if (!['http:', 'https:'].includes(url.protocol)) {
      return null
    }

    if (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      SOURCE_URL_DENYLIST_HOSTS.has(hostname)
    ) {
      return null
    }

    return url.toString()
  } catch {
    return null
  }
}

function normalizeSourceHealth(mode, lastRefreshedAt, now = new Date()) {
  if (mode === 'error') {
    return 'error'
  }

  if (mode === 'unavailable' || mode === 'not_connected' || mode === 'idle') {
    return 'unavailable'
  }

  if (mode === 'loading' || mode === 'mock') {
    return 'warning'
  }

  if (mode === 'live') {
    const refreshedAtDate = lastRefreshedAt ? new Date(lastRefreshedAt) : null

    if (
      refreshedAtDate &&
      !Number.isNaN(refreshedAtDate.getTime()) &&
      now.getTime() - refreshedAtDate.getTime() > SOURCE_STALE_AFTER_MS
    ) {
      return 'stale'
    }

    return 'healthy'
  }

  return 'warning'
}

function normalizeEvidenceFields(fields) {
  return (Array.isArray(fields) ? fields : [])
    .map((field) => {
      if (!field) {
        return null
      }

      if (typeof field === 'string') {
        return cleanText(field, 96)
      }

      const label = cleanText(field.label ?? field.key, 36)
      const value = cleanText(field.value, 96)

      if (!label || !value) {
        return null
      }

      return { label, value }
    })
    .filter(Boolean)
}

function buildSourceMetadata({
  sourceType = 'unknown',
  sourceName,
  sourceDetail,
  groupName,
  lastRefreshedAt = null,
  mode = 'live',
  sourceHealth = null,
  sourceUrl = null,
  inclusionReason = '',
  evidenceFields = [],
}, now = new Date()) {
  const refreshedDate = lastRefreshedAt ? new Date(lastRefreshedAt) : null
  const normalizedLastRefreshedAt =
    refreshedDate && !Number.isNaN(refreshedDate.getTime())
      ? refreshedDate.toISOString()
      : null
  const metadata = {
    sourceType,
    sourceName: cleanText(sourceName || sourceDetail || 'Unknown source', 48),
    sourceDetail: cleanText(sourceDetail || sourceName || 'Unknown', 48),
    groupName: cleanText(groupName || 'Other', 48),
    sourceHealth: sourceHealth ?? normalizeSourceHealth(mode, normalizedLastRefreshedAt, now),
    inclusionReason: cleanText(inclusionReason, 180),
    evidenceFields: normalizeEvidenceFields(evidenceFields),
  }
  const safeUrl = getSafeSourceUrl(sourceUrl)

  if (normalizedLastRefreshedAt) {
    metadata.lastRefreshedAt = normalizedLastRefreshedAt
  }

  if (safeUrl) {
    metadata.sourceUrl = safeUrl
  }

  return metadata
}

function getOptionTimestamp(options, fallbackTimestamp = null) {
  return options?.lastRefreshedAt ?? options?.syncedAt ?? fallbackTimestamp
}

function buildSheetMetadata({
  sourceDetail,
  groupName,
  inclusionReason,
  evidenceFields,
  options = {},
  sourceUrl = null,
}, now) {
  return buildSourceMetadata({
    sourceType: 'sheets',
    sourceName: 'Google Sheets',
    sourceDetail,
    groupName,
    lastRefreshedAt: getOptionTimestamp(options),
    mode: options.mode ?? 'live',
    sourceUrl,
    inclusionReason,
    evidenceFields,
  }, now)
}

function splitListLikeValue(value) {
  if (Array.isArray(value)) {
    return value.flatMap(splitListLikeValue)
  }

  const text = cleanText(value)

  if (!text) {
    return []
  }

  return [...new Set(
    text
      .replace(/^\[|\]$/g, '')
      .split(/[,;\n|]+/)
      .map((item) => cleanText(item.replace(/^["']|["']$/g, ''), 80))
      .filter(Boolean),
  )]
}

function normalizeLookupKey(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function normalizeTopicStatusLabel(value) {
  const normalizedStatus = normalizeLookupKey(value)
  const labels = {
    'not started': 'Not started',
    studying: 'Studying',
    ready: 'Ready',
    completed: 'Completed',
  }

  return labels[normalizedStatus] ?? formatStatusLabel(value, '')
}

function normalizeTopicLevelLabel(value) {
  const normalizedLevel = normalizeLookupKey(value)
  const labels = {
    basic: 'Basic',
    intermediate: 'Intermediate',
    advanced: 'Advanced',
    mastered: 'Mastered',
  }

  return labels[normalizedLevel] ?? formatStatusLabel(value, '')
}

function getTopicMasteryPercent(value) {
  const text = cleanText(value, 40)

  if (!text) {
    return null
  }

  const numericMatch = text.match(/(\d{1,3})(?:\s*%)?/)
  const numericValue = numericMatch ? Number(numericMatch[1]) : Number.NaN

  if (Number.isFinite(numericValue)) {
    return Math.max(0, Math.min(100, numericValue))
  }

  const normalizedLevel = normalizeLookupKey(text)
  const values = {
    basic: 25,
    intermediate: 50,
    advanced: 75,
    mastered: 100,
  }

  return values[normalizedLevel] ?? null
}

function isLowTopicMastery(value) {
  const normalizedLevel = normalizeLookupKey(value)

  return ['basic', 'low', 'weak', 'shaky', 'unclear', 'not started'].some((level) => normalizedLevel.includes(level))
}

function buildTopicLookup(topics = []) {
  const lookup = new Map()

  for (const topic of Array.isArray(topics) ? topics : []) {
    const title = cleanText(topic.topic ?? topic.title ?? topic.name, 100)

    if (!title) {
      continue
    }

    const normalizedTopic = {
      id: topic.id ?? null,
      title,
      status: normalizeTopicStatusLabel(topic.status),
      level: normalizeTopicLevelLabel(topic.level),
      rawMasteryOrUnderstanding: cleanText(topic.mastery ?? topic.understanding ?? topic.level, 40),
      masteryPercent: getTopicMasteryPercent(topic.mastery ?? topic.understanding ?? topic.level),
      studyBy: topic.reviewDate || topic.learnedDate || '',
      reviewDate: topic.reviewDate || '',
      learnedDate: topic.learnedDate || '',
      notes: cleanText(topic.notes, 90),
    }
    const keys = [
      topic.id,
      topic.topic,
      topic.title,
      topic.name,
      title,
    ].map(normalizeLookupKey).filter(Boolean)

    for (const key of keys) {
      if (!lookup.has(key)) {
        lookup.set(key, normalizedTopic)
      }
    }
  }

  return lookup
}

function resolveExamTopics(rawTopicsValue, topicLookup) {
  const parsedTopicNames = splitListLikeValue(rawTopicsValue)

  return parsedTopicNames.map((topicName) => {
    const match = topicLookup.get(normalizeLookupKey(topicName)) ?? null

    return {
      rawName: topicName,
      matched: Boolean(match),
      topic: match,
    }
  })
}

function formatExamTopicLine(resolvedTopic) {
  if (!resolvedTopic.matched) {
    return `${resolvedTopic.rawName} \u00b7 details missing`
  }

  const topic = resolvedTopic.topic
  const dateLabel = topic.reviewDate
    ? `Review by ${formatDate(topic.reviewDate)}`
    : topic.studyBy
      ? `Study by ${formatDate(topic.studyBy)}`
      : ''

  return [
    topic.title || resolvedTopic.rawName,
    topic.status,
    topic.level,
    dateLabel,
    topic.notes && topic.notes.length <= 70 ? topic.notes : '',
  ].filter(Boolean).join(' \u00b7 ')
}

function normalizeExamStatus(status) {
  const normalizedStatus = String(status ?? '').trim().toLowerCase()

  if (['not started', 'not-started', 'not_started', 'todo', 'to do'].includes(normalizedStatus)) {
    return 'not_started'
  }

  if (['studying', 'study', 'in progress', 'reviewing'].includes(normalizedStatus)) {
    return 'studying'
  }

  if (['ready', 'prepared'].includes(normalizedStatus)) {
    return 'ready'
  }

  if (['completed', 'complete', 'done'].includes(normalizedStatus)) {
    return 'completed'
  }

  return ''
}

function normalizeExamPriorityLabel(row) {
  const numericPriority = getPriorityValue(row)
  const rawPriority = String(row?.priority ?? '').trim().toLowerCase()

  if (numericPriority >= 3 || rawPriority === 'high') {
    return 'high'
  }

  if (numericPriority === 2 || rawPriority === 'medium') {
    return 'medium'
  }

  if (numericPriority === 1 || rawPriority === 'low') {
    return 'low'
  }

  return ''
}

function normalizeExamLocation(value) {
  const normalizedLocation = cleanText(value).toLowerCase().replace(/[-_]+/g, ' ')

  if (normalizedLocation.includes('online')) {
    return 'online'
  }

  if (normalizedLocation.includes('in person') || normalizedLocation.includes('person')) {
    return 'in person'
  }

  return ''
}

function getExamTimingLabel(daysUntilExam) {
  if (daysUntilExam === null) {
    return 'Needs Review'
  }

  if (daysUntilExam < 0) {
    return 'Needs Review'
  }

  if (daysUntilExam === 0) {
    return 'Today'
  }

  if (daysUntilExam === 1) {
    return 'Tomorrow'
  }

  return 'Upcoming'
}

function getExamStatusText(exam) {
  if (exam.daysUntilExam === 0) {
    return 'Exam is today.'
  }

  if (exam.daysUntilExam === 1) {
    return 'Exam is tomorrow.'
  }

  if (exam.daysUntilExam > 1 && exam.dateObject) {
    return `Exam is on ${formatDate(exam.dateObject)}.`
  }

  if (exam.daysUntilExam < 0) {
    return 'Exam date has passed but status is not completed.'
  }

  return 'Exam needs review.'
}

function getExamNextStep(status) {
  if (status === 'not_started') {
    return 'Schedule a review block.'
  }

  if (status === 'studying') {
    return 'Continue review.'
  }

  if (status === 'ready') {
    return 'Do a short final check.'
  }

  return 'Fix the missing exam fields.'
}

function isHighPriorityExam(exam) {
  return exam.priority >= 3 || exam.priorityKey === 'high' || String(exam.priorityRaw ?? '').toLowerCase() === 'high'
}

function getExamSortBucket(exam) {
  if (exam.daysUntilExam === 0 || exam.daysUntilExam === 1) {
    return 0
  }

  if (exam.needsReview) {
    return 1
  }

  if (exam.highPriorityWithin7) {
    return 2
  }

  return 3
}

function getExamDiagnostics(parsedExams, visibleExams, visibleCards) {
  return {
    rawExamRowCount: parsedExams.length,
    parsedExamCount: parsedExams.length,
    visibleExamNotificationCount: visibleCards.length,
    visibleExamCandidateCount: visibleExams.length,
    reasonCounts: parsedExams.reduce(
      (counts, exam) => {
        if (exam.completed) {
          counts.completed += 1
        }

        if (exam.invalidDate || !exam.date) {
          counts.invalidOrMissingDate += 1
        }

        if (!exam.title) {
          counts.missingTitle += 1
        }

        if (exam.unclearStatus || !exam.status) {
          counts.unclearOrMissingStatus += 1
        }

        if (typeof exam.daysUntilExam === 'number' && exam.daysUntilExam < 0 && !exam.completed) {
          counts.pastStale += 1
        }

        return counts
      },
      {
        completed: 0,
        invalidOrMissingDate: 0,
        missingTitle: 0,
        unclearOrMissingStatus: 0,
        pastStale: 0,
      },
    ),
  }
}

function logExamNotificationDiagnostics(parsedExams, visibleExams, visibleCards) {
  if (!import.meta.env?.DEV || !parsedExams.length) {
    return
  }

  const diagnostics = getExamDiagnostics(parsedExams, visibleExams, visibleCards)
  const filteredCount = parsedExams.length - visibleExams.length

  if (!filteredCount && visibleCards.length === parsedExams.length) {
    return
  }

  const logMethod = visibleCards.length ? console.debug : console.warn

  logMethod('Northline Google Sheets Exams notification diagnostics.', diagnostics)
}

function buildExamCards(exams, topics, now, metadataOptions, sourceStatus, createdAt) {
  const topicLookup = buildTopicLookup(topics)
  const parsedExams = exams.map((exam) => {
      const dateObject = parseSheetDateOnly(exam.date)
      const daysUntilExam = dateObject ? getDaysUntil(dateObject, now) : null
      const status = normalizeExamStatus(exam.status)
      const completed = status === 'completed'
      const missingFields = [
        exam.title ? '' : 'missing title',
        exam.date ? '' : 'missing date',
        exam.status ? '' : 'missing status',
      ].filter(Boolean)
      const invalidDate = Boolean(exam.date) && !dateObject
      const unclearStatus = Boolean(exam.status) && !status
      const priority = getPriorityValue(exam)
      const priorityKey = normalizeExamPriorityLabel(exam)
      const topicMatches = resolveExamTopics(exam.topics, topicLookup)
      const renderedTopicLines = topicMatches.map(formatExamTopicLine)
      const unmatchedTopicNames = topicMatches
        .filter((topic) => !topic.matched)
        .map((topic) => topic.rawName)
      const highPriorityWithin7 =
        (priority >= 3 || priorityKey === 'high') &&
        daysUntilExam !== null &&
        daysUntilExam >= 0 &&
        daysUntilExam <= 7
      const needsReview =
        missingFields.length > 0 ||
        invalidDate ||
        unclearStatus ||
        (typeof daysUntilExam === 'number' && daysUntilExam < 0 && !completed)

      return {
        ...exam,
        dateObject,
        daysUntilExam,
        statusKey: status,
        completed,
        invalidDate,
        unclearStatus,
        needsReview,
        reviewReasons: [
          ...missingFields,
          invalidDate ? 'invalid date' : '',
          unclearStatus ? 'unclear status' : '',
          typeof daysUntilExam === 'number' && daysUntilExam < 0 && !completed ? 'past exam not completed' : '',
        ].filter(Boolean),
        priority,
        priorityKey,
        priorityRaw: exam.priority,
        highPriorityWithin7,
        locationLabel: normalizeExamLocation(exam.location),
        topicsList: splitListLikeValue(exam.topics),
        topicMatches,
        renderedTopicLines,
        topicDiagnostics: {
          examTitle: cleanText(exam.title || exam.exam || exam.name, 100),
          rawTopicsValue: cleanText(exam.topics, 160),
          parsedTopicNames: splitListLikeValue(exam.topics),
          matchedTopicCount: topicMatches.filter((topic) => topic.matched).length,
          unmatchedTopicNames,
          renderedTopicCount: renderedTopicLines.length,
        },
      }
    })

  const visibleExams = parsedExams
    .filter((exam) => !exam.completed)
    .filter((exam) => {
      if (exam.needsReview) {
        return true
      }

      if (exam.daysUntilExam === 0 || exam.daysUntilExam === 1) {
        return true
      }

      if (isHighPriorityExam(exam) && exam.daysUntilExam !== null && exam.daysUntilExam >= 0 && exam.daysUntilExam <= 7) {
        return true
      }

      return exam.daysUntilExam !== null && exam.daysUntilExam > 1
    })
    .sort((left, right) => {
      const leftBucket = getExamSortBucket(left)
      const rightBucket = getExamSortBucket(right)

      if (leftBucket !== rightBucket) {
        return leftBucket - rightBucket
      }

      return (left.daysUntilExam ?? 999) - (right.daysUntilExam ?? 999)
    })

  const visibleCards = visibleExams
    .slice(0, 4)
    .map((exam) => {
      const title = exam.title ? cleanText(exam.title, 64) : 'Untitled exam'
      const timingLabel = exam.needsReview ? 'Needs Review' : getExamTimingLabel(exam.daysUntilExam)
      const highPriorityWithin7 = isHighPriorityExam(exam) && exam.daysUntilExam !== null && exam.daysUntilExam >= 0 && exam.daysUntilExam <= 7
      const dateLabel = exam.dateObject ? formatDate(exam.dateObject) : ''
      const subtitle = exam.needsReview
        ? exam.reviewReasons.join(', ')
        : [exam.daysUntilExam > 1 ? dateLabel : '', exam.course, exam.locationLabel].filter(Boolean).join(' / ')
      const whyShown = exam.needsReview
        ? exam.reviewReasons.join(', ')
        : [
            exam.daysUntilExam === 0 ? 'exam today' : '',
            exam.daysUntilExam === 1 ? 'exam tomorrow' : '',
            highPriorityWithin7 ? 'high priority within 7 days' : '',
            exam.daysUntilExam > 1 ? 'future exam context' : '',
          ].filter(Boolean).join(', ')
      const evidenceFields = [
        exam.course ? { label: 'Course', value: exam.course } : null,
        exam.type ? { label: 'Type', value: exam.type } : null,
        exam.dateObject ? { label: 'Date', value: formatDate(exam.dateObject) } : null,
        exam.locationLabel ? { label: 'Location', value: exam.locationLabel } : null,
        exam.status ? { label: 'Status', value: exam.status } : null,
        exam.priority ? { label: 'Priority', value: exam.priority } : null,
      ].filter(Boolean)

      return buildCard({
        id: `sheets-exam-${exam.id}`,
        cardType: 'exam',
        category: 'Exam',
        decisionLabel: timingLabel,
        tone: 'Exam',
        urgency: exam.needsReview ? 2 : exam.daysUntilExam <= 1 ? 4 : isHighPriorityExam(exam) && exam.daysUntilExam <= 7 ? 3 : 1,
        title,
        summary: subtitle || 'Exam needs review.',
        detailSections: [
          {
            title: 'When',
            items: [exam.dateObject ? [formatDate(exam.dateObject), exam.locationLabel].filter(Boolean).join(' / ') : 'Date needs review'],
          },
          exam.course ? { title: 'Course', items: [exam.course] } : null,
          { title: 'Status', items: [getExamStatusText(exam)] },
          exam.renderedTopicLines.length ? { title: 'Topics', items: exam.renderedTopicLines } : null,
          exam.notes ? { title: 'Notes', items: [cleanText(exam.notes, 140)] } : null,
          { title: 'Next move', items: [getExamNextStep(exam.statusKey)] },
          { title: 'Source', items: ['Google Sheets Exams tab'] },
        ].filter(Boolean),
        actionLabel: exam.needsReview ? 'Review exam row' : 'Review exam plan',
        source: 'Google Sheets',
        sourceStatus,
        estimatedTime: subtitle,
        dueDate: formatLocalDateOnly(exam.dateObject),
        createdAt,
        inclusionReason: whyShown || 'Exam row needs review.',
        evidenceFields,
        sourceMetadata: buildSheetMetadata({
          sourceDetail: 'Exams',
          groupName: 'Exams',
          inclusionReason: whyShown || 'Exam row needs review.',
          evidenceFields,
          options: metadataOptions,
        }, now),
        sourcePayload: {
          sheetExamId: exam.id,
          title,
          dateOnly: exam.date,
          course: exam.course,
          location: exam.locationLabel,
          daysUntilExam: exam.daysUntilExam,
          highPriorityWithin7,
          priority: exam.priorityKey,
          status: exam.statusKey,
          topics: exam.topicsList,
          topicDiagnostics: exam.topicDiagnostics,
          topicMatches: exam.topicMatches.map((topic) => ({
            name: topic.rawName,
            matched: topic.matched,
            title: topic.topic?.title ?? null,
            status: topic.topic?.status ?? null,
            level: topic.topic?.level ?? null,
            rawMasteryOrUnderstanding: topic.topic?.rawMasteryOrUnderstanding ?? null,
            masteryPercent: topic.topic?.masteryPercent ?? null,
            studyBy: topic.topic?.studyBy ?? null,
          })),
          needsReview: exam.needsReview,
        },
      })
    })

  logExamNotificationDiagnostics(parsedExams, visibleExams, visibleCards)

  return visibleCards
}

function buildDetailText(sections) {
  return sections
    .map((section) => {
      const body = Array.isArray(section.items)
        ? section.items.filter(Boolean).join(' ')
        : section.body
      return [section.title, body].filter(Boolean).join(': ')
    })
    .filter(Boolean)
    .join(' ')
}

function normalizeCardType(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function getTemplateKeyForCard(card) {
  const explicitType = normalizeCardType(card.cardType)

  if (explicitType && CARD_TEMPLATE_DEFINITIONS[explicitType]) {
    return explicitType
  }

  const categoryKey = TEMPLATE_CATEGORY_KEYS[card.category]

  if (categoryKey) {
    return categoryKey
  }

  const sourceKey = TEMPLATE_SOURCE_KEYS[String(card.source ?? '').toLowerCase()]

  if (sourceKey) {
    return sourceKey
  }

  return 'generic'
}

function getTemplateUpdatedAt(card) {
  return card.sourceMetadata?.lastRefreshedAt || card.createdAt || new Date().toISOString()
}

function applyCardTemplate(card) {
  const templateKey = getTemplateKeyForCard(card)
  const template = CARD_TEMPLATE_DEFINITIONS[templateKey] ?? CARD_TEMPLATE_DEFINITIONS.generic
  const cardType = card.cardType ?? template.cardType ?? null
  const tags = Array.isArray(card.tags) && card.tags.length ? card.tags : template.tags
  const sourceLabel =
    card.sourceLabel ||
    card.sourceMetadata?.sourceDetail ||
    card.sourceMetadata?.sourceName ||
    template.sourceLabel ||
    card.source
  const updatedAt = getTemplateUpdatedAt(card)
  const subtitle = cleanText(card.subtitle || card.summary, 180)
  const collapsed = {
    title: card.title,
    subtitle,
    tags,
    icon: card.icon || template.icon,
    sourceLabel,
    updatedAt,
  }
  const expanded = {
    sections: card.detailSections,
    actionLabel: card.actionLabel,
    source: sourceLabel,
  }

  return {
    ...card,
    cardType,
    subtitle,
    tags,
    icon: card.icon || template.icon,
    sourceLabel,
    updatedAt,
    collapsed,
    expanded,
    templateName: template.templateName,
    genericTemplateUsed: templateKey === 'generic',
  }
}

function buildCard({
  id,
  cardType = null,
  category,
  tone,
  urgency,
  title,
  summary,
  detailSections,
  actionLabel,
  source,
  sourceStatus,
  estimatedTime = null,
  dueDate = null,
  createdAt,
  sourceUrl = null,
  sourcePayload = null,
  decisionLabel = null,
  issueKey = null,
  inclusionReason = '',
  evidenceFields = [],
  sourceMetadata = null,
}) {
  const normalizedSections = detailSections.filter((section) => {
    if (!section) {
      return false
    }

    if (Array.isArray(section.items)) {
      return section.items.filter(Boolean).length > 0
    }

    return Boolean(section.body)
  })
  const normalizedEvidenceFields = normalizeEvidenceFields(
    evidenceFields.length ? evidenceFields : sourceMetadata?.evidenceFields,
  )
  const normalizedInclusionReason =
    cleanText(inclusionReason || sourceMetadata?.inclusionReason || '', 180)
  const safeSourceUrl = getSafeSourceUrl(sourceUrl)
  const normalizedSourceMetadata = sourceMetadata
    ? buildSourceMetadata({
        ...sourceMetadata,
        sourceUrl: safeSourceUrl ?? sourceMetadata.sourceUrl,
        inclusionReason: normalizedInclusionReason,
        evidenceFields: normalizedEvidenceFields,
      }, createdAt ? new Date(createdAt) : new Date())
    : null

  return applyCardTemplate({
    id,
    cardType,
    category,
    decisionLabel,
    tone,
    urgency,
    title: shortenTitle(title),
    summary: cleanText(summary, 180),
    detail: buildDetailText(normalizedSections) || cleanText(summary, 180),
    detailSections: normalizedSections,
    actionLabel,
    source,
    sourceStatus,
    estimatedTime,
    dueDate,
    createdAt,
    sourceUrl: safeSourceUrl,
    inclusionReason: normalizedInclusionReason,
    evidenceFields: normalizedEvidenceFields,
    sourceMetadata: normalizedSourceMetadata,
    issueKey:
      issueKey ??
      [source, id, category, dueDate ? String(dueDate).slice(0, 10) : '']
        .filter(Boolean)
        .join('|')
        .toLowerCase(),
    sourcePayload,
  })
}

function inferTodoistCategory(task) {
  const searchText = `${task.content} ${task.description}`.toLowerCase()

  if (
    searchText.includes('email') ||
    searchText.includes('onboarding') ||
    searchText.includes('admin')
  ) {
    return 'Admin'
  }

  if (
    searchText.includes('class') ||
    searchText.includes('study') ||
    searchText.includes('notes')
  ) {
    return 'School'
  }

  if (
    searchText.includes('workout') ||
    searchText.includes('walk') ||
    searchText.includes('recovery')
  ) {
    return 'Health'
  }

  return 'Projects'
}

function getTodoistDueDate(task) {
  return task.dueDate || task.due?.date || task.due?.datetime || null
}

function getTodoistDaysUntil(task, now) {
  const dueDate = getTodoistDueDate(task)

  if (!dueDate) {
    return null
  }

  const parsedDueDate = parseLocalDate(dueDate)

  return parsedDueDate ? getDaysUntil(parsedDueDate, now) : null
}

function normalizeTodoistLabels(task) {
  return Array.isArray(task.labels)
    ? task.labels.map((label) => String(label).trim()).filter(Boolean)
    : []
}

function getTodoistDurationLabel(task) {
  return normalizeTodoistLabels(task).find((label) =>
    Boolean(TODOIST_DURATION_LABEL_RANGES[label.toLowerCase()]),
  ) ?? ''
}

function getTodoistDurationDisplay(label) {
  const normalizedLabel = cleanText(label)
  const range = TODOIST_DURATION_LABEL_RANGES[normalizedLabel.toLowerCase()]

  return normalizedLabel && range ? `${normalizedLabel} \u00b7 ${range}` : ''
}

function getTodoistNextMove(task, durationDisplay = '') {
  const title = cleanText(task.content || task.title, 70)

  if (task.isStale) {
    return 'Clarify, defer, or close the task.'
  }

  if (/\bbrown\b/i.test(title)) {
    return 'Use the scheduled admin block to clear one Brown admin item, not just review the task.'
  }

  if (durationDisplay) {
    return title
      ? `Use the scheduled block to complete the first concrete step for ${title}.`
      : 'Start with the first subtask or write one concrete next step before the block starts.'
  }

  return title
    ? `Write one concrete next step for ${title}, then do that first.`
    : 'Write one concrete next step, then do that first.'
}

function isWaitingTodoistTask(task) {
  const waitingLabels = ['waiting', 'wait', 'blocked', 'on hold']

  return normalizeTodoistLabels(task).some((label) => {
    const normalizedLabel = label.toLowerCase()
    return waitingLabels.some((waitingLabel) => normalizedLabel === waitingLabel)
  })
}

function formatWaitingTaskDetail(task) {
  const projectName = cleanText(task.projectName, 80)
  const showProject = projectName && !/^inbox$/i.test(projectName)

  return [
    cleanText(task.content, 90),
    task.dueDate ? `due ${formatDate(task.dueDate)}` : '',
    typeof task.ageDays === 'number' ? `waiting ${task.ageDays} days` : '',
    showProject ? projectName : '',
    task.url ? `URL: ${task.url}` : '',
  ]
    .filter(Boolean)
    .join(' \u00b7 ')
}

function getWaitingTaskSummary(waitingTasks = []) {
  const count = waitingTasks.length
  const datedCount = waitingTasks.filter((task) => task.dueDate).length
  const oldestAge = waitingTasks
    .map((task) => Number(task.ageDays))
    .filter((age) => Number.isFinite(age))
    .sort((left, right) => right - left)[0]
  const nextDatedTask = waitingTasks
    .filter((task) => task.dueDate)
    .sort((left, right) => (left.daysUntilDue ?? 99) - (right.daysUntilDue ?? 99))[0]
  const parts = [
    `${count} waiting`,
    datedCount ? `${datedCount} dated follow-up${datedCount === 1 ? '' : 's'}` : '',
    nextDatedTask?.dueDate && datedCount === 1 ? formatDate(nextDatedTask.dueDate) : '',
    Number.isFinite(oldestAge) ? `oldest ${oldestAge} days` : '',
  ].filter(Boolean)

  return parts.slice(0, 3).join(' \u00b7 ')
}

function isUsefulTodoistProjectName(value) {
  const projectName = cleanText(value, 80)

  return Boolean(projectName && !/^inbox$/i.test(projectName))
}

function getWaitingTaskUrgency(task) {
  if (task.isOverdue || (typeof task.daysUntilDue === 'number' && task.daysUntilDue <= 1)) {
    return 5
  }

  if (
    (typeof task.ageDays === 'number' && task.ageDays > 14) ||
    (typeof task.daysUntilDue === 'number' && task.daysUntilDue >= 0 && task.daysUntilDue <= 7)
  ) {
    return 4
  }

  if (typeof task.ageDays === 'number' && task.ageDays > STALE_TASK_DAYS) {
    return 3
  }

  return 2
}

export function buildTodoistSuggestionCards(tasks, mode, now = new Date(), options = {}) {
  if (mode !== 'live' || !tasks.length) {
    return []
  }

  const createdAt = new Date().toISOString()
  const sourceStatus = getSourceStatus(mode, 'Live read-only sync')
  const metadataOptions = { ...options, mode }
  const enrichedTasks = tasks.map((task) => {
    const daysUntilDue = getTodoistDaysUntil(task, now)
    const isOverdue = Boolean(task.isOverdue) || (daysUntilDue !== null && daysUntilDue < 0)
    const isDueSoon = daysUntilDue !== null && daysUntilDue >= 0 && daysUntilDue <= SOON_DAYS
    const priorityModel = normalizeTodoistPriority(task.priority)
    const isHighPriority = priorityModel.isHighPriority
    const isStale =
      typeof task.ageDays === 'number' && task.ageDays >= STALE_TASK_DAYS && !isOverdue
    const isWaiting = isWaitingTodoistTask(task)

    return {
      ...task,
      dueDate: getTodoistDueDate(task),
      daysUntilDue,
      isOverdue,
      isDueSoon,
      isHighPriority,
      rawPriority: priorityModel.rawPriority,
      normalizedPriority: priorityModel.normalizedPriority,
      userFacingPriority: priorityModel.userFacingPriority,
      normalizedPriorityRank: priorityModel.rank,
      isStale,
      isWaiting,
      isOverdueForFollowUp: isWaiting && isOverdue,
      signalScore:
        Number(isOverdue) * 100 +
        Number(isDueSoon) * 60 +
        Number(isHighPriority) * 35 +
        Number(isStale) * 25 +
        (5 - priorityModel.rank),
    }
  })
  const waitingTasks = enrichedTasks.filter((task) => task.isWaiting)
  const waitingSubtitle = getWaitingTaskSummary(waitingTasks)
  const waitingReason =
    'Included because these Todoist tasks are labeled waiting, blocked, wait, or on hold.'
  const waitingCard = waitingTasks.length
    ? buildCard({
        id: `todoist-waiting-${createdAt.slice(0, 10)}`,
        cardType: 'task',
        category: 'Todoist',
        tone: 'Waiting on',
        urgency: Math.max(...waitingTasks.map(getWaitingTaskUrgency)),
        title: 'Waiting items',
        summary: waitingSubtitle || `${waitingTasks.length} waiting`,
        detailSections: [
          {
            title: 'Tasks',
            items: waitingTasks.slice(0, 6).map(formatWaitingTaskDetail),
          },
          {
            title: 'Next move',
            items: ['Follow up only if an item is old, time-sensitive, or has a date that needs attention.'],
          },
          { title: 'Labels', items: ['waiting, blocked, wait, or on hold'] },
          { title: 'Source', items: ['Todoist read-only task sync'] },
        ],
        actionLabel: 'Review waiting items',
        source: 'Todoist',
        sourceStatus,
        estimatedTime: '5 min',
        dueDate: waitingTasks.find((task) => task.dueDate)?.dueDate ?? null,
        createdAt,
        inclusionReason: waitingReason,
        evidenceFields: [
          { label: 'Waiting items', value: waitingTasks.length },
          {
            label: 'Overdue follow-ups',
            value: waitingTasks.filter((task) => task.isOverdueForFollowUp).length,
          },
          {
            label: 'Source rule',
            value: 'waiting/blocked labels',
          },
        ],
        sourceMetadata: buildSourceMetadata({
          sourceType: 'todoist',
          sourceName: 'Todoist',
          sourceDetail: 'Todoist',
          groupName: 'Tasks',
          lastRefreshedAt: getOptionTimestamp(metadataOptions),
          mode,
          inclusionReason: waitingReason,
          evidenceFields: [
            { label: 'Waiting items', value: waitingTasks.length },
            {
              label: 'Overdue follow-ups',
              value: waitingTasks.filter((task) => task.isOverdueForFollowUp).length,
            },
          ],
        }, now),
        sourcePayload: {
          waitingSubtitle,
          waitingCount: waitingTasks.length,
          datedFollowUpCount: waitingTasks.filter((task) => task.dueDate).length,
          oldestWaitingAgeDays: waitingTasks
            .map((task) => Number(task.ageDays))
            .filter((age) => Number.isFinite(age))
            .sort((left, right) => right - left)[0] ?? null,
          inboxProjectHiddenCount: waitingTasks.filter((task) =>
            task.projectName && !isUsefulTodoistProjectName(task.projectName),
          ).length,
        },
      })
    : null
  const candidates = enrichedTasks
    .filter((task) => !task.isWaiting || task.isOverdueForFollowUp)
    .map((task) => {
      return {
        ...task,
        isStale: task.isWaiting ? false : task.isStale,
      }
    })
    .filter((task) => task.isOverdue || task.isDueSoon || task.isHighPriority || task.isStale)
    .sort((left, right) => {
      if (right.signalScore !== left.signalScore) {
        return right.signalScore - left.signalScore
      }

      return (left.daysUntilDue ?? 99) - (right.daysUntilDue ?? 99)
    })
    .slice(0, 4)

  const signalCards = candidates.map((task) => {
    const titlePrefix = task.dueDate ? getTodoistDateTitlePrefix(task) : 'Stale Task'
    const todoistDurationLabel = getTodoistDurationLabel(task)
    const todoistDurationDisplay = getTodoistDurationDisplay(todoistDurationLabel)
    const taskFragments = [
      task.isOverdue || task.isDueSoon ? getTodoistDateSignal(task) : '',
      task.isWaiting ? 'waiting' : '',
      task.isHighPriority ? task.userFacingPriority : '',
      task.isStale ? `open for ${task.ageDays} days` : '',
    ]
      .filter(Boolean)
    const whyFlagged = taskFragments.join(', ')
    const inclusionReason = `Included because this Todoist task is ${whyFlagged || 'dated soon, stale, or priority-tagged'}.`
    const evidenceFields = [
      isUsefulTodoistProjectName(task.projectName) ? { label: 'Project', value: task.projectName } : null,
      task.dueDate ? { label: getTodoistDateDetailLabel(task), value: formatDate(task.dueDate) } : null,
      { label: 'Priority', value: task.userFacingPriority },
      todoistDurationDisplay ? { label: 'Duration', value: todoistDurationDisplay } : null,
      typeof task.ageDays === 'number' ? { label: 'Age', value: `${task.ageDays} days` } : null,
    ].filter(Boolean)

    return buildCard({
      id: `todoist-${titlePrefix.toLowerCase().replace(/\s+/g, '-')}-${task.id}`,
      cardType: 'task',
      category: 'Todoist',
      tone: 'Todoist signal',
      urgency: task.isOverdue || task.isHighPriority ? 3 : task.isDueSoon ? 2 : 1,
      title: task.content,
      summary: joinFragments(taskFragments) || 'Needs attention',
      detailSections: [
        { title: 'Task', items: [cleanText(task.content, 120)] },
        { title: 'Due', items: [task.dueDate ? formatDate(task.dueDate) : 'No date'] },
        normalizeTodoistLabels(task).length ? { title: 'Labels', items: normalizeTodoistLabels(task) } : null,
        {
          title: 'Details',
          items: [
            isUsefulTodoistProjectName(task.projectName) ? `Project: ${task.projectName}` : '',
            task.userFacingPriority,
            typeof task.ageDays === 'number' ? `Age: ${task.ageDays} days` : '',
          ],
        },
        {
          title: 'Next move',
          items: [
            getTodoistNextMove(task, todoistDurationDisplay),
          ],
        },
        { title: 'Source', items: ['Todoist read-only task sync'] },
      ].filter(Boolean),
      actionLabel: 'Review in Todoist',
      source: 'Todoist',
      sourceStatus,
      estimatedTime: todoistDurationDisplay || (task.isStale ? '8 min' : '10 min'),
      dueDate: task.dueDate,
      createdAt,
      sourceUrl: task.url ?? null,
      inclusionReason,
      evidenceFields,
      sourceMetadata: buildSourceMetadata({
        sourceType: 'todoist',
        sourceName: 'Todoist',
        sourceDetail: 'Todoist',
        groupName: 'Tasks',
        lastRefreshedAt: getOptionTimestamp(metadataOptions),
        mode,
        sourceUrl: task.url ?? null,
        inclusionReason,
        evidenceFields,
      }, now),
      sourcePayload: {
        taskId: task.id,
        url: task.url ?? null,
        labels: normalizeTodoistLabels(task),
        rawPriority: task.rawPriority,
        normalizedPriority: task.normalizedPriority,
        userFacingPriority: task.userFacingPriority,
        normalizedPriorityRank: task.normalizedPriorityRank,
        todoistDurationLabel,
        todoistDurationRange: TODOIST_DURATION_LABEL_RANGES[todoistDurationLabel.toLowerCase()] ?? '',
        todoistCategory: inferTodoistCategory(task),
        projectName: task.projectName ?? null,
        inboxProjectHidden: Boolean(task.projectName && !isUsefulTodoistProjectName(task.projectName)),
      },
    })
  })

  return [waitingCard, ...signalCards].filter(Boolean)
}

export function buildDataIssueSuggestionCards(failures = [], now = new Date()) {
  const normalizedFailures = (Array.isArray(failures) ? failures : [])
    .map((failure) => {
      if (!failure) {
        return null
      }

      if (typeof failure === 'string') {
        return { source: cleanText(failure, 64), message: 'Source failed to load.' }
      }

      return {
        source: cleanText(failure.source || failure.name || failure.label, 64),
        message: cleanText(failure.message || failure.error || failure.reason, 160) || 'Source failed to load.',
      }
    })
    .filter((failure) => failure?.source || failure?.message)

  if (!normalizedFailures.length) {
    return []
  }

  const createdAt = new Date().toISOString()
  const affectsExams = normalizedFailures.some((failure) =>
    /exams?/i.test(`${failure.source} ${failure.message}`),
  )
  const affectsAssignments = normalizedFailures.some((failure) =>
    !affectsExams && /google sheets|assignments|sheets/i.test(`${failure.source} ${failure.message}`),
  )
  const title = affectsExams
    ? 'Exams did not load'
    : affectsAssignments
      ? 'Assignments did not load'
      : `${normalizedFailures[0].source || 'Source'} did not load`
  const summary = affectsAssignments
    ? "Today's plan may be missing deadlines"
    : affectsExams
      ? 'Plan may be missing exams'
    : 'Source data failed to refresh'
  const sourceNames = normalizedFailures.map((failure) => failure.source).filter(Boolean)

  return [
    buildCard({
      id: `data-issue-${createdAt.slice(0, 10)}-${sourceNames.join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'source'}`,
      cardType: 'data_issue',
      category: 'Data',
      decisionLabel: 'Issue',
      tone: 'Data issue',
      urgency: affectsAssignments ? 5 : 4,
      title,
      summary,
      detailSections: [
        { title: 'Status', items: [summary] },
        { title: 'Last step', items: normalizedFailures.map((failure) => `${failure.source || 'Source'}: ${failure.message}`) },
        { title: 'Next step', items: ['Refresh sources or fix the failing integration before trusting the plan completely.'] },
        { title: 'Why shown', items: ['Planning can miss deadlines when source data fails to load.'] },
        { title: 'Source', items: ['Source refresh status'] },
      ],
      actionLabel: 'Check source sync',
      source: sourceNames[0] || 'Source status',
      sourceStatus: 'Sync failed',
      estimatedTime: 'Source check',
      dueDate: now.toISOString(),
      createdAt,
      inclusionReason: 'Included because a planning source failed to refresh.',
      evidenceFields: normalizedFailures.map((failure) => ({
        label: failure.source || 'Source',
        value: failure.message,
      })),
      sourceMetadata: buildSourceMetadata({
        sourceType: 'data_issue',
        sourceName: sourceNames[0] || 'Source status',
        sourceDetail: 'Source refresh',
        groupName: 'Data Issue',
        lastRefreshedAt: createdAt,
        mode: 'error',
        sourceHealth: 'error',
        inclusionReason: 'Included because a planning source failed to refresh.',
        evidenceFields: normalizedFailures.map((failure) => ({
          label: failure.source || 'Source',
          value: failure.message,
        })),
      }, now),
    }),
  ]
}

export function buildGoogleSheetsSuggestionCards(tabs, mode, now, options = {}) {
  if (mode !== 'live') {
    return []
  }

  const sourceStatus = getSourceStatus(mode, 'Live read-only sync')
  const createdAt = new Date().toISOString()
  const metadataOptions = { ...options, mode }
  const cards = []
  const assignments = Array.isArray(tabs.assignments) ? tabs.assignments : []
  const topics = Array.isArray(tabs.topics) ? tabs.topics : []
  const exams = Array.isArray(tabs.exams) ? tabs.exams : []
  const projects = Array.isArray(tabs.projects) ? tabs.projects : []
  const adminItems = Array.isArray(tabs.admin) ? tabs.admin : []
  const applications = Array.isArray(tabs.applications) ? tabs.applications : []
  const upcomingExamTopicNames = getUpcomingExamTopicNames(exams, now)

  const undigitizedTopics = topics
    .filter((topic) =>
      topic.topic &&
      !isIgnoredTopic(topic) &&
      !normalizeBoolean(topic.obsidian) &&
      (!isMasteredTopic(topic) || upcomingExamTopicNames.has(normalizeLookupKey(topic.topic))),
    )
    .map((topic) => {
      const reviewDate = parseSheetDate(topic.reviewDate)

      return {
        ...topic,
        reviewDateObject: reviewDate,
        daysUntilReview: getDaysUntil(reviewDate, now),
        priority: getPriorityValue(topic),
        hasPriority: Boolean(topic.priority || typeof topic.priorityValue === 'number'),
      }
    })
    .sort((left, right) => {
      if ((left.daysUntilReview ?? 99) !== (right.daysUntilReview ?? 99)) {
        return (left.daysUntilReview ?? 99) - (right.daysUntilReview ?? 99)
      }

      return right.priority - left.priority
    })

  if (undigitizedTopics.length) {
    const nearestReviewDate = undigitizedTopics.find((topic) => topic.reviewDateObject)?.reviewDateObject
    const inclusionReason =
      'Included because these topics are not digitized in Obsidian.'
    const evidenceFields = [
      { label: 'Topics', value: undigitizedTopics.length },
      {
        label: 'High priority',
        value: undigitizedTopics.filter((topic) => topic.priority >= 3).length,
      },
      nearestReviewDate ? { label: 'Nearest review', value: formatDate(nearestReviewDate) } : null,
    ].filter(Boolean)

    cards.push(
      buildCard({
        id: 'topics-obsidian-missing',
        cardType: 'topic',
        category: 'School',
        decisionLabel: 'Review',
        tone: 'Review admin',
        urgency: getTopicDigitizationUrgency(undigitizedTopics),
        title: `Topics to Digitize: ${undigitizedTopics.length}`,
        summary: `${undigitizedTopics.length} topic${undigitizedTopics.length === 1 ? '' : 's'} still need paper notes rewritten in Obsidian.`,
        detailSections: [
          {
            title: 'Topics',
            items: undigitizedTopics.map(formatTopicDigitizationDetail),
          },
          {
            title: 'Why flagged',
            items: [
              'These topics are not marked as digitized in the Obsidian column, so they may be harder to review later.',
            ],
          },
          {
            title: 'Suggested action',
            items: [
              'Batch these into one light admin/review block, starting with the highest priority or nearest review date.',
            ],
          },
          { title: 'Source', items: ['Google Sheets Topics tab'] },
        ],
        actionLabel: 'Digitize notes',
        source: 'Google Sheets',
        sourceStatus,
        estimatedTime: `${undigitizedTopics.length} topic${undigitizedTopics.length === 1 ? '' : 's'}`,
        dueDate: nearestReviewDate?.toISOString() ?? null,
        createdAt,
        issueKey: 'topics:obsidian-missing',
        inclusionReason,
        evidenceFields,
        sourceMetadata: buildSheetMetadata({
          sourceDetail: 'Topics',
          groupName: 'Topics',
          inclusionReason,
          evidenceFields,
          options: metadataOptions,
        }, now),
        sourcePayload: {
          undigitizedTopicCount: undigitizedTopics.length,
          highPriorityCount: undigitizedTopics.filter((topic) => topic.priority >= 3).length,
        },
      }),
    )
  }

  cards.push(...buildExamCards(exams, topics, now, metadataOptions, sourceStatus, createdAt))

  const openAssignments = assignments
    .filter((assignment) => assignment.assignment && isOpenSheetStatus(assignment.status))
    .map((assignment) => {
      const dueTiming = getAssignmentPracticalTimingModel(assignment, now)
      const priority = getPriorityValue(assignment)
      const estimatedText = `${assignment.estimatedTimeCommitment} ${assignment.timeLeft}`.toLowerCase()
      const assignmentSearchText = `${assignment.assignment} ${assignment.type} ${assignment.notes}`.toLowerCase()
      const hasHighWorkload =
        /\b([4-9]|1\d)\s*(h|hr|hrs|hour|hours)\b/.test(estimatedText) ||
        estimatedText.includes('high')
      const looksLikeExam = /\b(quiz|exam|test|midterm|final|assessment)\b/.test(assignmentSearchText)

      return {
        ...assignment,
        dueDateObject: dueTiming.practicalDueDate,
        actualDueDateObject: dueTiming.actualDueDateLocal,
        dueDateTimeObject: dueTiming.actualDueDateTimeLocal,
        daysUntilDue: dueTiming.lookAheadDayOffset,
        priority,
        hasHighWorkload,
        looksLikeExam,
        ...dueTiming,
      }
    })
  const signalAssignments = openAssignments
    .filter(
      (assignment) =>
        (assignment.daysUntilDue !== null && assignment.daysUntilDue <= 7) ||
        assignment.priority >= 3 ||
        assignment.hasHighWorkload,
    )
    .sort((left, right) => {
      if ((left.daysUntilDue ?? 99) !== (right.daysUntilDue ?? 99)) {
        return (left.daysUntilDue ?? 99) - (right.daysUntilDue ?? 99)
      }

      if (getAssignmentActualSortTime(left) !== getAssignmentActualSortTime(right)) {
        return getAssignmentActualSortTime(left) - getAssignmentActualSortTime(right)
      }

      return right.priority - left.priority
    })
    .slice(0, 2)
  const assignmentCandidates = signalAssignments.length
    ? signalAssignments
    : openAssignments
        .sort((left, right) => {
          if ((left.daysUntilDue ?? 99) !== (right.daysUntilDue ?? 99)) {
            return (left.daysUntilDue ?? 99) - (right.daysUntilDue ?? 99)
          }

          if (getAssignmentActualSortTime(left) !== getAssignmentActualSortTime(right)) {
            return getAssignmentActualSortTime(left) - getAssignmentActualSortTime(right)
          }

          return right.priority - left.priority
        })
        .slice(0, 2)

  for (const assignment of assignmentCandidates) {
    const isOverdue = Boolean(assignment.isOverdue)
    const normalizedEstimatedHours = formatAssignmentEstimatedHours(assignment.estimatedTimeCommitment)
    const assignmentWorkload =
      normalizedEstimatedHours ||
      formatWorkloadFragment(assignment.estimatedTimeCommitment || assignment.timeLeft)
    const assignmentFragments = [
      assignment.dueLabel || (assignment.daysUntilDue !== null ? formatDueFragment(assignment.daysUntilDue, assignment.dueDateObject) : ''),
      assignmentWorkload,
      assignment.course || '',
      assignment.priority >= 3 ? formatPriorityLabel(assignment.priority) : '',
      assignment.hasHighWorkload ? 'high estimated workload' : '',
    ]
      .filter(Boolean)
    const whyFlagged = assignmentFragments.join(', ')
    const inclusionReason = `Included because this assignment is ${whyFlagged || 'due soon, overdue, or marked high priority'}.`
    const evidenceFields = [
      assignment.course ? { label: 'Course', value: assignment.course } : null,
      assignment.type ? { label: 'Type', value: assignment.type } : null,
      assignment.status ? { label: 'Status', value: assignment.status } : null,
      assignment.dueLabel ? { label: 'Due', value: assignment.dueLabel } : null,
      normalizedEstimatedHours
        ? { label: 'Estimated time', value: normalizedEstimatedHours }
        : assignment.estimatedTimeCommitment
          ? { label: 'Estimated time', value: assignment.estimatedTimeCommitment }
        : null,
      { label: 'Priority', value: assignment.priority },
    ].filter(Boolean)

    cards.push(
      buildCard({
        id: `sheets-assignment-${assignment.id}`,
        cardType: assignment.looksLikeExam ? 'exam' : 'assignment',
        category: assignment.looksLikeExam ? 'Exam' : 'Assignment',
        tone: 'Sheets deadline',
        urgency: isOverdue || (typeof assignment.daysUntilDue === 'number' && assignment.daysUntilDue <= 1) || assignment.priority >= 3 ? 3 : 2,
        title: assignment.assignment,
        summary: joinFragments(assignmentFragments) || 'Assignment needs attention',
        detailSections: [
          { title: 'Progress', items: [formatStatusLabel(assignment.status, 'Not started')] },
          { title: 'Next move', items: [NEXT_ACTION_FALLBACK] },
          { title: 'Last moved', items: [LAST_WORK_FALLBACK] },
          {
            title: 'Details',
            items: [
              assignment.course ? `Course: ${assignment.course}` : '',
              assignment.type ? `Type: ${assignment.type}` : '',
              assignment.dueLabel ? `Due: ${assignment.dueLabel}` : '',
              assignmentWorkload
                ? `Estimated time: ${assignmentWorkload}`
                : '',
              formatPriorityLabel(assignment.priority),
            ],
          },
          { title: 'Source', items: ['Google Sheets Assignments tab'] },
        ],
        actionLabel: 'Plan the assignment',
        source: 'Google Sheets',
        sourceStatus,
        estimatedTime: normalizedEstimatedHours || assignment.estimatedTimeCommitment || '30 min',
        dueDate: assignment.hasDueTime
          ? formatLocalDateTimeValue(assignment.dueDateTimeObject)
          : assignment.rawDueDate,
        createdAt,
        inclusionReason,
        evidenceFields,
        sourceMetadata: buildSheetMetadata({
          sourceDetail: 'Assignments',
          groupName: 'Assignments',
          inclusionReason,
          evidenceFields,
          options: metadataOptions,
        }, now),
        sourcePayload: {
          assignmentDeadlineTrace: buildAssignmentDeadlineTracePayload(assignment, assignment, options),
          assignment: assignment.assignment,
          course: assignment.course ?? '',
          status: assignment.status ?? '',
          priority: assignment.priority,
          rawEstimateFieldName: 'estimatedTimeCommitment',
          rawEstimateValue: assignment.estimatedTimeCommitment ?? '',
          normalizedEstimatedHours,
          rawDueDate: assignment.rawDueDate,
          rawDueTime: assignment.rawDueTime,
          actualDueDateLocal: assignment.actualDueDateLocalLabel,
          actualDueDateTimeLocal: assignment.actualDueDateTimeLocalLabel,
          hasDueTime: assignment.hasDueTime,
          practicalDueDate: assignment.practicalDueDateLabel,
          practicalDueDateReason: assignment.practicalDueDateReason,
          isDueOnPracticalToday: assignment.isDueOnPracticalToday,
          isDueOnPracticalTomorrow: assignment.isDueOnPracticalTomorrow,
          isActualDueToday: assignment.isActualDueToday,
          isOverdue: assignment.isOverdue,
          dueLabel: assignment.dueLabel,
          minutesUntilDue: assignment.minutesUntilDue,
          hoursUntilDue: assignment.hoursUntilDue,
          lookAheadDayBucket: assignment.lookAheadDayBucket,
          progressBarMeaning: 'assignment progress',
        },
      }),
    )
  }

  const examTopicNames = upcomingExamTopicNames
  const reviewTopic = topics
    .filter((topic) => topic.topic && isOpenSheetStatus(topic.status))
    .map((topic) => {
      const learnedDate = parseSheetDate(topic.learnedDate)
      const reviewDate = parseSheetDate(topic.reviewDate)
      const daysUntilReview = getDaysUntil(reviewDate, now)
      const priority = getPriorityValue(topic)
      const level = String(topic.level ?? '').toLowerCase()
      const rawMasteryOrUnderstanding = topic.mastery ?? topic.understanding ?? topic.level ?? ''
      const masteryPercent = getTopicMasteryPercent(rawMasteryOrUnderstanding)
      const normalizedTopicName = normalizeLookupKey(topic.topic)
      const mastered = isMasteredTopic(topic)
      const hasLowUnderstanding =
        level.includes('shaky') ||
        level.includes('low') ||
        level.includes('weak') ||
        level.includes('unclear') ||
        isLowTopicMastery(level)
      const linkedToUpcomingExam = examTopicNames.has(normalizedTopicName)

      return {
        ...topic,
        learnedDateObject: learnedDate,
        reviewDateObject: reviewDate,
        daysUntilReview,
        priority,
        rawMasteryOrUnderstanding,
        masteryPercent,
        mastered,
        hasLowUnderstanding,
        linkedToUpcomingExam,
      }
    })
    .filter(
      (topic) =>
        topic.linkedToUpcomingExam ||
        (!topic.mastered && (
          (topic.daysUntilReview !== null && topic.daysUntilReview <= 0) ||
          (topic.daysUntilReview !== null && topic.daysUntilReview <= SOON_DAYS && topic.hasLowUnderstanding) ||
          topic.priority >= 3
        )),
    )
    .sort((left, right) => {
      if ((left.daysUntilReview ?? 99) !== (right.daysUntilReview ?? 99)) {
        return (left.daysUntilReview ?? 99) - (right.daysUntilReview ?? 99)
      }

      return right.priority - left.priority
    })[0]

  if (reviewTopic) {
    const whyFlagged = [
      reviewTopic.daysUntilReview !== null ? formatReviewPhrase(reviewTopic.daysUntilReview) : '',
      reviewTopic.hasLowUnderstanding ? `understanding: ${reviewTopic.level || 'unclear'}` : '',
      reviewTopic.linkedToUpcomingExam ? 'linked to upcoming exam' : '',
      reviewTopic.priority >= 3 ? formatPriorityLabel(reviewTopic.priority) : '',
    ]
      .filter(Boolean)
      .join(', ')
    const inclusionReason = `Included because this topic is ${whyFlagged || 'due for review'}.`
    const evidenceFields = [
      reviewTopic.course ? { label: 'Course', value: reviewTopic.course } : null,
      reviewTopic.level ? { label: 'Understanding', value: reviewTopic.level } : null,
      reviewTopic.masteryPercent !== null ? { label: 'Mastery', value: `${reviewTopic.masteryPercent}%` } : null,
      reviewTopic.learnedDateObject
        ? { label: 'Last reviewed', value: formatDate(reviewTopic.learnedDateObject) }
        : null,
      reviewTopic.reviewDateObject
        ? { label: 'Review date', value: formatDate(reviewTopic.reviewDateObject) }
        : null,
      { label: 'Priority', value: reviewTopic.priority },
      { label: 'Linked exam topic', value: reviewTopic.linkedToUpcomingExam ? 'Yes' : 'No' },
      { label: 'Obsidian', value: normalizeBoolean(reviewTopic.obsidian) ? 'Yes' : 'No' },
    ].filter(Boolean)

    cards.push(
      buildCard({
        id: `sheets-topic-${reviewTopic.id}`,
        cardType: 'topic',
        category: 'Topic',
        tone: 'Review signal',
        urgency: reviewTopic.daysUntilReview < 0 || reviewTopic.priority >= 3 ? 3 : 2,
        title: reviewTopic.topic,
        summary: joinFragments([
          reviewTopic.reviewDateObject ? `Review ${formatDate(reviewTopic.reviewDateObject)}` : '',
          reviewTopic.rawMasteryOrUnderstanding || reviewTopic.level,
          formatPriorityLabel(reviewTopic.priority),
        ]),
        detailSections: [
          { title: 'Status', items: [formatStatusLabel(reviewTopic.status, 'Studying')] },
          {
            title: 'Key details',
            items: [
              reviewTopic.course ? `Course: ${reviewTopic.course}` : '',
              reviewTopic.level ? `Understanding: ${reviewTopic.level}` : '',
              reviewTopic.learnedDateObject
                ? `Last reviewed: ${formatDate(reviewTopic.learnedDateObject)}`
                : '',
              reviewTopic.reviewDateObject ? `Review date: ${formatDate(reviewTopic.reviewDateObject)}` : '',
              reviewTopic.linkedToUpcomingExam ? 'Linked to upcoming exam' : '',
              `Obsidian: ${normalizeBoolean(reviewTopic.obsidian) ? 'Yes' : 'No'}`,
              formatPriorityLabel(reviewTopic.priority),
            ],
          },
          { title: 'Suggested action', items: ['Do one active-recall pass.'] },
          { title: 'Source', items: ['Google Sheets Topics tab'] },
        ],
        actionLabel: 'Review the topic',
        source: 'Google Sheets',
        sourceStatus,
        estimatedTime: '20 min',
        dueDate: reviewTopic.reviewDateObject?.toISOString() ?? null,
        createdAt,
        inclusionReason,
        evidenceFields,
        sourceMetadata: buildSheetMetadata({
          sourceDetail: 'Topics',
          groupName: 'Topics',
          inclusionReason,
          evidenceFields,
          options: metadataOptions,
        }, now),
        sourcePayload: {
          topic: reviewTopic.topic,
          status: reviewTopic.status,
          level: reviewTopic.level,
          rawMasteryOrUnderstanding: reviewTopic.rawMasteryOrUnderstanding,
          masteryPercent: reviewTopic.masteryPercent,
          reviewDate: reviewTopic.reviewDateObject?.toISOString() ?? null,
          learnedDate: reviewTopic.learnedDateObject?.toISOString() ?? null,
          course: reviewTopic.course ?? '',
          priority: reviewTopic.priority,
          linkedToUpcomingExam: reviewTopic.linkedToUpcomingExam,
          actionableTopic: true,
        },
      }),
    )
  }

  const activeProjects = projects
    .filter((project) => project.project && isActiveProjectStatus(project.status))
    .map((project) => {
      const deadline = parseSheetDate(project.deadline)
      const lastWork = parseSheetDate(project.lastWork)
      const daysUntilDeadline = getDaysUntil(deadline, now)
      const daysSinceWork = lastWork ? Math.max(0, -getDaysUntil(lastWork, now)) : null
      const priority = getPriorityValue(project)
      const hasExplicitNextStep = !isUnusableActionText(project.nextStep)

      return {
        ...project,
        deadlineObject: deadline,
        daysUntilDeadline,
        daysSinceWork,
        priority,
        displayLastWork: getLastWorkText(project.lastWork),
        displayNextStep: getNextActionText(project.nextStep),
        hasExplicitNextStep,
        riskScore:
          priority * 5 +
          (daysUntilDeadline !== null ? Math.max(0, 14 - daysUntilDeadline) : 0) +
          (daysSinceWork ?? 0) +
          (hasExplicitNextStep ? 2 : 0),
      }
    })
    .sort((left, right) => right.riskScore - left.riskScore)

  if (activeProjects.length > 0) {
    for (const project of activeProjects.slice(0, 2)) {
      const projectFragments = [
        formatStatusLabel(project.status, 'In progress'),
        project.daysUntilDeadline !== null ? formatDueFragment(project.daysUntilDeadline, project.deadlineObject) : '',
        project.hasExplicitNextStep ? project.displayNextStep : NEXT_ACTION_FALLBACK,
        project.priority >= 4 ? formatPriorityLabel(project.priority) : '',
        !project.hasExplicitNextStep && project.displayLastWork === LAST_WORK_FALLBACK ? LAST_WORK_FALLBACK : '',
      ]
        .filter(Boolean)
      const weeklyMinimum = formatWeeklyMinimum(project.hoursPerWeek)
      const weeklyMinimumReason = formatWeeklyMinimumReason(project.hoursPerWeek)
      const inclusionReason = weeklyMinimum
        ? `Included because this project is active and has a ${weeklyMinimumReason} weekly minimum.`
        : 'Included because this project is active, in progress, or working.'
      const evidenceFields = [
        project.status ? { label: 'Status', value: project.status } : null,
        weeklyMinimum ? { label: 'Weekly minimum', value: weeklyMinimum } : null,
        project.deadlineObject ? { label: 'Deadline', value: formatDate(project.deadlineObject) } : null,
        { label: 'Last work', value: project.displayLastWork },
        { label: 'Next step', value: project.displayNextStep },
        { label: 'Priority', value: project.priority },
      ].filter(Boolean)

      cards.push(
        buildCard({
          id: `sheets-project-${project.id}`,
          cardType: 'project',
          category: 'Projects',
          tone: 'Project pacing',
          urgency:
            project.priority >= 3 ||
            (project.daysUntilDeadline !== null && project.daysUntilDeadline <= 5)
              ? 3
              : 2,
          title: project.project,
          summary: joinFragments(projectFragments) || 'Project needs a next move',
          detailSections: [
            { title: 'Progress', items: [formatStatusLabel(project.status, 'In progress')] },
            { title: 'Next move', items: [project.displayNextStep || NEXT_ACTION_FALLBACK] },
            { title: 'Last moved', items: [project.displayLastWork || LAST_WORK_FALLBACK] },
            {
              title: 'Details',
              items: [
                project.deadlineObject ? `Deadline: ${formatDate(project.deadlineObject)}` : '',
                weeklyMinimum ? `Weekly minimum: ${weeklyMinimum}` : '',
                formatPriorityLabel(project.priority),
              ],
            },
            { title: 'Source', items: ['Google Sheets Projects tab'] },
          ],
          actionLabel: 'Move the project',
          source: 'Google Sheets',
          sourceStatus,
          estimatedTime: weeklyMinimum ? `${weeklyMinimum} weekly min` : '25 min',
          dueDate: project.deadlineObject?.toISOString() ?? null,
          createdAt,
          inclusionReason,
          evidenceFields,
          sourceMetadata: buildSheetMetadata({
            sourceDetail: 'Projects',
            groupName: 'Projects',
            inclusionReason,
            evidenceFields,
            options: metadataOptions,
          }, now),
          sourcePayload: {
            project: project.project,
            status: project.status,
            weeklyMinimum,
            deadline: project.deadlineObject?.toISOString() ?? null,
            daysUntilDeadline: project.daysUntilDeadline,
            lastWork: project.displayLastWork,
            nextStep: project.displayNextStep,
            priority: project.priority,
          },
        }),
      )
    }
  } else if (projects.length > 0) {
    const inclusionReason =
      'Included because no Projects row is marked In Progress, Active, or Working.'
    const evidenceFields = [
      { label: 'Projects checked', value: projects.length },
      { label: 'Required status', value: 'In Progress, Active, or Working' },
    ]

    cards.push(
      buildCard({
        id: 'sheets-project-choice-needed',
        cardType: 'project',
        category: 'Projects',
        tone: 'Project status',
        urgency: 1,
        title: 'Project Choice Needed',
        summary: 'No project is marked In progress',
        detailSections: [
          { title: 'Progress', items: ['No project is marked In progress, Active, or Working.'] },
          { title: 'Next move', items: ['Mark one project as In Progress in the Projects sheet.'] },
          { title: 'Details', items: [`Projects checked: ${projects.length}`] },
          { title: 'Source', items: ['Google Sheets Projects tab'] },
        ],
        actionLabel: 'Choose a project',
        source: 'Google Sheets',
        sourceStatus,
        estimatedTime: '5 min',
        createdAt,
        inclusionReason,
        evidenceFields,
        sourceMetadata: buildSheetMetadata({
          sourceDetail: 'Projects',
          groupName: 'Projects',
          inclusionReason,
          evidenceFields,
          options: metadataOptions,
        }, now),
      }),
    )
  }

  const adminClusters = buildAdminClusters(
    adminItems.filter((item) => item.item && isOpenSheetStatus(item.status)),
    now,
  ).filter(
    (cluster) =>
      cluster.priority >= 3 ||
      (cluster.daysUntilDeadline !== null && cluster.daysUntilDeadline <= 30),
  )
  const groupedAdminIds = new Set(adminClusters.flatMap((cluster) =>
    cluster.items.map((item) => String(item.id ?? item.item)),
  ))

  for (const cluster of adminClusters.slice(0, 1)) {
    const clusterFragments = [
      cluster.deadlineObject ? `Due ${formatDate(cluster.deadlineObject)}` : '',
      `${cluster.items.length} items`,
      cluster.priority >= 4 ? formatPriorityLabel(cluster.priority) : '',
    ].filter(Boolean)
    const inclusionReason =
      'Included because related admin tasks share an area, deadline, and completion context.'
    const evidenceFields = [
      cluster.deadlineObject ? { label: 'Deadline', value: formatDate(cluster.deadlineObject) } : null,
      { label: 'Items', value: cluster.items.length },
      { label: 'Grouped because', value: cluster.groupId.startsWith('brown-health') ? 'Brown health forms' : 'same area and deadline' },
    ].filter(Boolean)

    cards.push(
      buildCard({
        id: `sheets-admin-cluster-${cluster.groupId}`,
        cardType: 'admin',
        category: 'Admin',
        tone: 'Admin cluster',
        urgency: cluster.daysUntilDeadline !== null && cluster.daysUntilDeadline <= 7 ? 3 : 2,
        title: cluster.title,
        summary: joinFragments(clusterFragments) || `${cluster.items.length} related items`,
        detailSections: [
          { title: 'Items', items: cluster.items.map((item) => cleanText(item.item, 90)) },
          { title: 'Next move', items: [getAdminClusterNextMove(cluster)] },
          {
            title: 'Details',
            items: [
              cluster.deadlineObject ? `Deadline: ${formatDate(cluster.deadlineObject)}` : '',
              formatPriorityLabel(cluster.priority),
            ],
          },
          { title: 'Source', items: ['Google Sheets Admin tab'] },
        ],
        actionLabel: 'Clear grouped admin',
        source: 'Google Sheets',
        sourceStatus,
        estimatedTime: `${cluster.items.length} items`,
        dueDate: cluster.deadlineObject?.toISOString() ?? null,
        createdAt,
        inclusionReason,
        evidenceFields,
        sourceMetadata: buildSheetMetadata({
          sourceDetail: 'Admin',
          groupName: 'Admin',
          inclusionReason,
          evidenceFields,
          options: metadataOptions,
        }, now),
        sourcePayload: {
          groupId: cluster.groupId,
          groupTitle: cluster.title,
          groupSourceType: 'admin',
          groupedCard: true,
          deterministicGroup: true,
          aiGenerated: false,
          groupedMemberIds: cluster.items.map((item) => String(item.id ?? item.item)),
          reasonGrouped: inclusionReason,
        },
      }),
    )
  }

  const adminRisk = adminItems
    .filter((item) => item.item && isOpenSheetStatus(item.status))
    .filter((item) => !groupedAdminIds.has(String(item.id ?? item.item)))
    .map((item) => {
      const deadline = parseSheetDate(item.deadline)
      const daysUntilDeadline = getDaysUntil(deadline, now)
      const priority = getPriorityValue(item)

      return {
        ...item,
        deadlineObject: deadline,
        daysUntilDeadline,
        priority,
        hasWaitingOn: Boolean(cleanText(item.waitingOn)),
      }
    })
    .filter(
      (item) =>
        item.priority >= 3 ||
        (item.daysUntilDeadline !== null && item.daysUntilDeadline <= SOON_DAYS) ||
        item.hasWaitingOn,
    )
    .sort((left, right) => {
      if ((left.daysUntilDeadline ?? 99) !== (right.daysUntilDeadline ?? 99)) {
        return (left.daysUntilDeadline ?? 99) - (right.daysUntilDeadline ?? 99)
      }

      return right.priority - left.priority
    })[0]

  if (adminRisk) {
    const isOverdue = adminRisk.daysUntilDeadline !== null && adminRisk.daysUntilDeadline < 0
    const hasImminentDeadline =
      adminRisk.daysUntilDeadline !== null && adminRisk.daysUntilDeadline <= 1
    const adminFragments = [
      adminRisk.status ? formatStatusLabel(adminRisk.status) : '',
      adminRisk.daysUntilDeadline !== null ? formatDueFragment(adminRisk.daysUntilDeadline, adminRisk.deadlineObject) : '',
      getWaitingSummary(adminRisk.waitingOn),
      adminRisk.priority >= 4 ? formatPriorityLabel(adminRisk.priority) : '',
    ]
      .filter(Boolean)
    const whyFlagged = adminFragments.join(', ')
    const inclusionReason = adminRisk.waitingOn
      ? `Included because this item is waiting on ${cleanText(adminRisk.waitingOn, 80)}.`
      : `Included because this admin item has ${whyFlagged || 'an upcoming deadline or high priority'}.`
    const evidenceFields = [
      adminRisk.area ? { label: 'Area', value: adminRisk.area } : null,
      adminRisk.deadlineObject ? { label: 'Deadline', value: formatDate(adminRisk.deadlineObject) } : null,
      adminRisk.status ? { label: 'Status', value: adminRisk.status } : null,
      adminRisk.waitingOn ? { label: 'Waiting on', value: adminRisk.waitingOn } : null,
      { label: 'Priority', value: adminRisk.priority },
    ].filter(Boolean)
    const adminSourceUrl = getSafeSourceUrl(adminRisk.link)

    cards.push(
      buildCard({
        id: `sheets-admin-${adminRisk.id}`,
        cardType: 'admin',
        category: isOverdue || hasImminentDeadline ? 'Urgent' : 'Admin',
        tone: 'Admin signal',
        urgency: isOverdue || hasImminentDeadline || adminRisk.priority >= 3 ? 3 : 2,
        title: adminRisk.item,
        summary: joinFragments(adminFragments) || 'Admin item needs attention',
        detailSections: [
          { title: 'Status', items: [formatStatusLabel(adminRisk.status, 'Not started')] },
          { title: 'Next move', items: [adminRisk.waitingOn ? getWaitingSummary(adminRisk.waitingOn) : NEXT_ACTION_FALLBACK] },
          {
            title: 'Details',
            items: [
              adminRisk.area ? `Area: ${adminRisk.area}` : '',
              adminRisk.deadlineObject ? `Deadline: ${formatDate(adminRisk.deadlineObject)}` : '',
              adminRisk.waitingOn ? `Waiting on: ${cleanText(adminRisk.waitingOn, 90)}` : '',
              formatPriorityLabel(adminRisk.priority),
            ],
          },
          { title: 'Source', items: ['Google Sheets Admin tab'] },
        ],
        actionLabel: 'Clear the admin item',
        source: 'Google Sheets',
        sourceStatus,
        estimatedTime: '12 min',
        dueDate: adminRisk.deadlineObject?.toISOString() ?? null,
        createdAt,
        sourceUrl: adminSourceUrl,
        inclusionReason,
        evidenceFields,
        sourceMetadata: buildSheetMetadata({
          sourceDetail: 'Admin',
          groupName: 'Admin',
          inclusionReason,
          evidenceFields,
          options: metadataOptions,
          sourceUrl: adminSourceUrl,
        }, now),
      }),
    )
  }

  const applicationRisk = applications
    .filter((application) => application.company || application.position)
    .map((application) => {
      const deadline = parseSheetDate(application.deadline)
      const daysUntilDeadline = getDaysUntil(deadline, now)
      const priority = getPriorityValue(application)
      const hasNextAction = !isUnusableActionText(application.nextAction)
      const applicationPlanningState = getApplicationPlanningState(application.status)
      const isActive = isActiveApplicationStatus(application.status)

      return {
        ...application,
        deadlineObject: deadline,
        daysUntilDeadline,
        priority,
        hasNextAction,
        isActive,
        applicationPlanningState,
        planningStateLabel: getApplicationPlanningLabel(application.status),
        displayNextAction: getNextActionText(application.nextAction),
      }
    })
    .filter(
      (application) => {
        if (application.applicationPlanningState === APPLICATION_PLANNING_STATES.completed) {
          return false
        }

        if (application.applicationPlanningState === APPLICATION_PLANNING_STATES.waiting) {
          return application.hasNextAction || application.priority >= 3
        }

        if (application.applicationPlanningState === APPLICATION_PLANNING_STATES.activeDeadline) {
          return application.hasNextAction ||
            (application.deadlineObject && application.daysUntilDeadline !== null && application.daysUntilDeadline <= 14)
        }

        return application.hasNextAction ||
          (application.deadlineObject && application.daysUntilDeadline !== null && application.daysUntilDeadline <= 14)
      },
    )
    .sort((left, right) => {
      if ((left.daysUntilDeadline ?? 99) !== (right.daysUntilDeadline ?? 99)) {
        return (left.daysUntilDeadline ?? 99) - (right.daysUntilDeadline ?? 99)
      }

      if (Number(right.hasNextAction) !== Number(left.hasNextAction)) {
        return Number(right.hasNextAction) - Number(left.hasNextAction)
      }

      return right.priority - left.priority
    })[0]

  if (applicationRisk) {
    const name = [applicationRisk.company, applicationRisk.position].filter(Boolean).join(' - ')
    const planningState = applicationRisk.applicationPlanningState
    const isWaitingPlanningState = planningState === APPLICATION_PLANNING_STATES.waiting
    const isInterviewPrep = planningState === APPLICATION_PLANNING_STATES.interviewPrep
    const isDecisionNeeded = planningState === APPLICATION_PLANNING_STATES.decisionNeeded
    const canUseDeadline = isSchedulableApplicationPlanningState(planningState)
    const isUpcomingDeadline =
      canUseDeadline &&
        applicationRisk.deadlineObject &&
        applicationRisk.daysUntilDeadline !== null &&
        applicationRisk.daysUntilDeadline <= 14
    const reasonParts = [
      isUpcomingDeadline ? `an upcoming deadline (${formatDaysPhrase(applicationRisk.daysUntilDeadline)})` : '',
      applicationRisk.hasNextAction ? 'a next action' : '',
      isWaitingPlanningState ? 'waiting status' : '',
      applicationRisk.isActive ? `active status ${applicationRisk.status}` : '',
      isInterviewPrep ? 'interview-prep status' : '',
      isDecisionNeeded ? 'offer decision status' : '',
    ].filter(Boolean)
    const inclusionReason = `Included because this application has ${reasonParts.join(' and ') || 'an active status and needs follow-up'}.`
    const evidenceFields = [
      applicationRisk.company ? { label: 'Company', value: applicationRisk.company } : null,
      applicationRisk.position ? { label: 'Position', value: applicationRisk.position } : null,
      applicationRisk.type ? { label: 'Type', value: applicationRisk.type } : null,
      applicationRisk.deadlineObject && canUseDeadline ? { label: 'Deadline', value: formatDate(applicationRisk.deadlineObject) } : null,
      applicationRisk.status ? { label: 'Status', value: applicationRisk.status } : null,
      { label: 'Planning state', value: planningState },
      { label: 'Next action', value: applicationRisk.displayNextAction },
    ].filter(Boolean)
    const displayStatusLabel = isInterviewPrep
      ? 'Interview prep'
      : isDecisionNeeded
        ? 'Decision needed'
        : formatStatusLabel(applicationRisk.status, 'Unknown')
    const applicationTone = isInterviewPrep
      ? 'Interview prep'
      : isDecisionNeeded
        ? 'Offer decision'
        : isWaitingPlanningState
          ? 'Application waiting'
          : 'Application follow-up'
    const actionLabel = isInterviewPrep
      ? 'Prep for interview'
      : isDecisionNeeded
        ? 'Review offer'
        : isWaitingPlanningState
          ? 'Track waiting status'
          : 'Review application'

    cards.push(
      buildCard({
        id: `sheets-application-${applicationRisk.id}`,
        cardType: 'application',
        category: 'Application',
        tone: applicationTone,
        urgency: isUpcomingDeadline || isInterviewPrep || isDecisionNeeded ? 2 : 1,
        title: name,
        summary: joinFragments([
          displayStatusLabel,
          isWaitingPlanningState
            ? 'waiting on response'
            : '',
          applicationRisk.deadlineObject && canUseDeadline
            ? formatDueFragment(applicationRisk.daysUntilDeadline, applicationRisk.deadlineObject)
            : '',
        ]) || 'Application needs follow-up',
        detailSections: [
          { title: 'Status', items: [displayStatusLabel] },
          {
            title: 'Next move',
            items: [
              isWaitingPlanningState
                ? 'Wait for a response unless a follow-up date is set.'
                : applicationRisk.displayNextAction || NEXT_ACTION_FALLBACK,
            ],
          },
          {
            title: 'Details',
            items: [
              applicationRisk.company ? `Company: ${applicationRisk.company}` : '',
              applicationRisk.position ? `Position: ${applicationRisk.position}` : '',
              applicationRisk.type ? `Type: ${applicationRisk.type}` : '',
              applicationRisk.location ? `Location: ${applicationRisk.location}` : '',
              applicationRisk.deadlineObject && canUseDeadline ? `Deadline: ${formatDate(applicationRisk.deadlineObject)}` : '',
              `Planning state: ${planningState}`,
              applicationRisk.notes ? `Notes: ${cleanText(applicationRisk.notes, 120)}` : '',
            ],
          },
          { title: 'Source', items: ['Google Sheets Applications tab'] },
        ],
        actionLabel,
        source: 'Google Sheets',
        sourceStatus,
        estimatedTime: '10 min',
        dueDate: canUseDeadline ? applicationRisk.deadlineObject?.toISOString() ?? null : null,
        createdAt,
        inclusionReason,
        evidenceFields,
        sourceMetadata: buildSheetMetadata({
          sourceDetail: 'Applications',
          groupName: 'Applications',
          inclusionReason,
          evidenceFields,
          options: metadataOptions,
        }, now),
        sourcePayload: {
          applicationPlanningState: planningState,
          normalizedPlanningState: planningState,
          rawStatus: applicationRisk.status ?? null,
          status: applicationRisk.status ?? null,
          company: applicationRisk.company ?? '',
          position: applicationRisk.position ?? '',
          deadline: canUseDeadline ? applicationRisk.deadlineObject?.toISOString() ?? null : null,
          daysUntilDeadline: canUseDeadline ? applicationRisk.daysUntilDeadline : null,
          nextAction: applicationRisk.displayNextAction,
        },
      }),
    )
  }

  return cards
}

function buildScheduleMetadata({ sourceDetail, groupName, inclusionReason, evidenceFields, metadataOptions, calendarSourceUrl, snapshot }, now) {
  return buildSourceMetadata({
    sourceType: 'calendar',
    sourceName: 'Google Calendar',
    sourceDetail,
    groupName,
    lastRefreshedAt: getOptionTimestamp(metadataOptions, snapshot.syncedAt),
    mode: snapshot.status,
    sourceUrl: calendarSourceUrl,
    inclusionReason,
    evidenceFields,
  }, now)
}

function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`
}

function formatOpenBlockSummary(block) {
  if (!block) {
    return ''
  }

  return `${block.localRange} \u00b7 ${block.durationMinutes} min usable`
}

function withOverflow(items, maxItems = 8) {
  const filteredItems = items.filter(Boolean)

  if (filteredItems.length <= maxItems) {
    return filteredItems
  }

  return [
    ...filteredItems.slice(0, maxItems),
    `+${filteredItems.length - maxItems} more`,
  ]
}

function formatCalendarEventSignal(event) {
  return [
    cleanText(event?.title, 56),
    getCalendarEventDisplayTimeText(event) ? cleanText(getCalendarEventDisplayTimeText(event), 32) : '',
  ].filter(Boolean).join(' ')
}

function getCalendarEventDisplayTimeText(event) {
  if (!event) {
    return ''
  }

  if (event.isAllDay) {
    return ''
  }

  if (event.usedFallbackEnd) {
    return event.startLocal || ''
  }

  if (event.startLocal && event.endLocal) {
    return `${event.startLocal}–${event.endLocal}`
  }

  return event.localRange || event.startLocal || ''
}

function getTodayScheduleSummary(scheduleContext) {
  const timedEvents = scheduleContext.today.fixedEvents.filter((event) => !event.isAllDay)
  const blockCount = scheduleContext.today.openBlocks.length
  const firstExam = scheduleContext.today.exams[0]
  const firstEvent = timedEvents[0]
  const parts = [
    firstExam?.title ? `${cleanText(firstExam.title, 56)} today` : '',
    firstEvent ? formatCalendarEventSignal(firstEvent) : 'No timed events today',
    pluralize(blockCount, 'usable block'),
  ].filter(Boolean)

  return parts.join(' \u00b7 ')
}

// eslint-disable-next-line no-unused-vars
function getDaySignalLabels(day) {
  return [
    ...day.calendarEvents.map((event) => `${event.title}${getCalendarEventDisplayTimeText(event) ? ` \u00b7 ${getCalendarEventDisplayTimeText(event)}` : ''}`),
    ...day.exams.map((exam) => exam.title),
    ...day.assignmentsDue.map((assignment) => [assignment.title, assignment.timing].filter(Boolean).join(' · ')),
    ...day.adminDeadlines.map((deadline) => `${deadline.title} due`),
    ...day.projectDeadlines.map((project) => `${project.title} deadline`),
    ...(day.applications ?? []).map((application) => `${application.title} deadline`),
    ...(day.todoistTasks ?? []).map((task) => `${task.title} due`),
  ].filter(Boolean)
}

function getLookaheadTemplateDays(scheduleContext) {
  const today = scheduleContext.today ?? {}
  const todayDay = {
    date: today.date,
    label: 'Today',
    calendarEvents: today.fixedEvents ?? [],
    assignmentsDue: (today.deadlines ?? []).filter((item) => item.type === 'assignment'),
    exams: today.exams ?? [],
    adminDeadlines: (today.deadlines ?? []).filter((item) => item.type === 'admin'),
    projectDeadlines: today.projectDeadlines ?? [],
    applications: today.applications ?? [],
    todoistTasks: today.todoistDueToday ?? today.todoistActionableToday ?? [],
  }

  return [
    todayDay,
    ...(scheduleContext.lookahead?.days ?? []),
  ]
}

function getLookaheadSummary(scheduleContext) {
  const days = getLookaheadTemplateDays(scheduleContext)
  const firstExam = days.flatMap((day) => day.exams.map((exam) => ({ day, exam })))[0]
  const firstEvent = days.flatMap((day) => day.calendarEvents.map((event) => ({ day, event })))[0]
  const firstAssignment = days.flatMap((day) => day.assignmentsDue.map((assignment) => ({ day, assignment })))[0]
  const firstTodoist = days.flatMap((day) => (day.todoistTasks ?? []).map((task) => ({ day, task })))[0]
  const calendarEventCount = days.reduce((count, day) => count + day.calendarEvents.length, 0)
  const examCount = days.reduce((count, day) => count + day.exams.length, 0)
  const todoistCount = days.reduce((count, day) => count + (day.todoistTasks?.length ?? 0), 0)
  const adminDeadlineCount = scheduleContext.lookahead.adminDeadlinesWithin30Days.length
  const formatDaySignal = (label) => ['Today', 'Tomorrow'].includes(label) ? label.toLowerCase() : label
  const primarySignal = firstExam
    ? `${firstExam.exam.title} ${formatDaySignal(firstExam.day.label)}`
    : firstEvent
      ? `${firstEvent.event.title} ${formatDaySignal(firstEvent.day.label)}`
      : firstAssignment
        ? `${firstAssignment.assignment.title} ${formatDaySignal(firstAssignment.day.label)}`
        : ''
  const secondarySignal = firstEvent && firstEvent.event.title !== firstExam?.exam?.title
    ? `${firstEvent.event.title} ${formatDaySignal(firstEvent.day.label)}`
    : firstTodoist
      ? `${firstTodoist.task.title} ${formatDaySignal(firstTodoist.day.label)}`
      : ''

  return [
    primarySignal,
    secondarySignal,
    calendarEventCount ? pluralize(calendarEventCount, 'calendar event') : '',
    examCount ? pluralize(examCount, 'exam') : '',
    todoistCount ? pluralize(todoistCount, 'task') : '',
    adminDeadlineCount ? pluralize(adminDeadlineCount, 'admin deadline') : '',
  ].filter(Boolean).slice(0, 3).join(' \u00b7 ') || 'No major schedule items in the next 7 days'
}

function getLookaheadDetailLines(scheduleContext) {
  const templateDays = getLookaheadTemplateDays(scheduleContext)
  return templateDays
    .map((day) => {
      const eventLabels = withOverflow(
        day.calendarEvents.map((event) => `${event.title}${getCalendarEventDisplayTimeText(event) ? ` ${getCalendarEventDisplayTimeText(event)}` : ''}`),
        3,
      )
      const deadlineLabels = withOverflow([
        ...day.assignmentsDue.map((assignment) => assignment.title),
        ...day.adminDeadlines.map((deadline) => deadline.title),
        ...day.projectDeadlines.map((project) => project.title),
        ...(day.applications ?? []).map((application) => application.title),
      ], 3)
      const todoistLabels = withOverflow((day.todoistTasks ?? []).map((task) => task.title), 2)
      const parts = [
        eventLabels.length ? `Events: ${eventLabels.join(', ')}.` : '',
        deadlineLabels.length ? `Deadlines: ${deadlineLabels.join(', ')}.` : '',
        todoistLabels.length ? `Todoist: ${todoistLabels.join(', ')}.` : '',
      ].filter(Boolean)

      if (!parts.length) {
        return ''
      }

      return `${day.label}: ${parts.join(' ')}`
    })
    .filter(Boolean)
}

function getFocusUseTitle(value, maxLength = 38) {
  return cleanText(value, maxLength)
    .replace(/^(project|assignment|review|exam|quiz)\s*:\s*/i, '')
    .trim()
}

function isMealWindowRelevantToday(mealWindow, now = new Date()) {
  const end = parseLocalDate(mealWindow?.end)

  if (!end) {
    return true
  }

  return end.getTime() >= now.getTime() - MEAL_WINDOW_RELEVANCE_GRACE_MS
}

function getFocusBlockUseLabel(scheduleContext) {
  const deadlines = scheduleContext.today.deadlines ?? []
  const exams = scheduleContext.today.exams ?? []
  const assignment = deadlines.find((item) => item.type === 'assignment') ?? deadlines[0]
  const exam = exams.find((item) => item.daysUntilExam === 0) ?? exams.find((item) => item.daysUntilExam === 1) ?? exams[0]
  const parts = []

  if (assignment?.title) {
    parts.push(`${getFocusUseTitle(assignment.title)} first`)
  }

  if (exam?.title) {
    parts.push(`${getFocusUseTitle(exam.title)} review next`)
  }

  return parts.slice(0, 2).join(', ') || 'choose one focused task'
}

function buildCalendarSourceWarningCard(snapshot, now, options = {}) {
  const createdAt = new Date().toISOString()
  const localDateKey = getLocalDateKey(now, APP_LOCAL_TIMEZONE)
  const sourceStatus = getSourceStatus(snapshot.status, 'Live read-only sync')
  const message = snapshot.message || snapshot.error || 'Calendar lookahead is unavailable.'
  const inclusionReason = 'Included because schedule context cannot verify today and the next 7 days without Calendar.'
  const evidenceFields = [
    { label: 'Status', value: sourceStatus },
    { label: 'Issue', value: message },
  ]

  return buildCard({
    id: `calendar-lookahead-warning-${localDateKey}`,
    cardType: 'data_issue',
    category: 'Data',
    tone: 'Source warning',
    urgency: snapshot.status === 'error' ? 4 : 2,
    title: 'Calendar lookahead unavailable',
    summary: message,
    detailSections: [
      { title: 'Status', items: [message] },
      { title: 'Suggested action', items: ['Refresh Calendar or check the Calendar source connection before trusting the schedule.'] },
      { title: 'Source', items: ['Google Calendar read-only snapshot'] },
    ],
    actionLabel: 'Check Calendar',
    source: 'Google Calendar',
    sourceStatus,
    estimatedTime: 'Needs review',
    dueDate: null,
    createdAt,
    inclusionReason,
    evidenceFields,
    sourceMetadata: buildSourceMetadata({
      sourceType: 'calendar',
      sourceName: 'Google Calendar',
      sourceDetail: 'Calendar',
      groupName: 'Data Issues',
      lastRefreshedAt: getOptionTimestamp(options, snapshot.syncedAt),
      mode: snapshot.status,
      inclusionReason,
      evidenceFields,
    }, now),
  })
}

function normalizeExamMatchText(value) {
  return cleanText(value, 140)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(exam|quiz|test|midterm|final|assessment)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function getExamDateKey(value) {
  const date = parseLocalDate(value)
  return date ? formatLocalDateOnly(date) : ''
}

function getRelativeDateSourceLabel(dateKey, now) {
  const date = parseLocalDate(dateKey)
  const days = date ? getDaysUntil(date, now) : null

  if (days === 0) {
    return 'today'
  }

  if (days === 1) {
    return 'tomorrow'
  }

  if (days === -1) {
    return 'yesterday'
  }

  return date ? formatDate(date) : 'unknown date'
}

function getExamTokenOverlap(left, right) {
  const leftTokens = new Set(normalizeExamMatchText(left).split(' ').filter((token) => token.length > 2))
  const rightTokens = normalizeExamMatchText(right).split(' ').filter((token) => token.length > 2)

  return rightTokens.filter((token) => leftTokens.has(token)).length
}

function isCalendarEventExamLike(event) {
  return /\b(exam|quiz|test|midterm|final|assessment)\b/i.test(`${event?.title ?? ''} ${event?.location ?? ''}`)
}

function isSimilarCalendarAndSheetExam(event, exam) {
  const eventText = normalizeExamMatchText([event.title, event.location].filter(Boolean).join(' '))
  const sheetTitle = normalizeExamMatchText(exam.title || exam.exam || exam.name)
  const courseText = normalizeExamMatchText(exam.course)

  if (!eventText) {
    return false
  }

  if (sheetTitle && (eventText.includes(sheetTitle) || sheetTitle.includes(eventText))) {
    return true
  }

  if (courseText && eventText.includes(courseText)) {
    return true
  }

  return sheetTitle ? getExamTokenOverlap(eventText, sheetTitle) >= 2 : false
}

function buildExamConflictCards({ scheduleContext, sheetsTabs, sourceStatus, metadataOptions, calendarSourceUrl, snapshot, now, createdAt }) {
  const sheetExams = (Array.isArray(sheetsTabs?.exams) ? sheetsTabs.exams : [])
    .filter((exam) => exam?.title || exam?.exam || exam?.name)
    .map((exam) => ({
      ...exam,
      title: cleanText(exam.title || exam.exam || exam.name, 80),
      dateKey: getExamDateKey(exam.date || exam.dueDate),
    }))
    .filter((exam) => exam.dateKey)
  const calendarExamEvents = [
    ...(scheduleContext.today.fixedEvents ?? []),
    ...(scheduleContext.lookahead.days ?? []).flatMap((day) => day.calendarEvents ?? []),
  ]
    .filter(isCalendarEventExamLike)
  const conflicts = []
  const seenKeys = new Set()

  for (const event of calendarExamEvents) {
    const eventDateKey = getExamDateKey(event.start)

    if (!eventDateKey) {
      continue
    }

    const sheetExam = sheetExams.find((exam) =>
      exam.dateKey !== eventDateKey && isSimilarCalendarAndSheetExam(event, exam),
    )

    if (!sheetExam) {
      continue
    }

    const conflictKey = `${event.id || event.title}:${sheetExam.id || sheetExam.title}:${eventDateKey}:${sheetExam.dateKey}`

    if (seenKeys.has(conflictKey)) {
      continue
    }

    seenKeys.add(conflictKey)
    conflicts.push({ event, sheetExam, eventDateKey, sheetDateKey: sheetExam.dateKey, conflictKey })
  }

  return conflicts.slice(0, 2).map(({ event, sheetExam, eventDateKey, sheetDateKey, conflictKey }) => {
    const calendarLabel = getRelativeDateSourceLabel(eventDateKey, now)
    const sheetsLabel = getRelativeDateSourceLabel(sheetDateKey, now)
    const examTitle = cleanText(sheetExam.title || event.title || 'Exam', 56)
    const summary = `Calendar says ${calendarLabel} \u00b7 Sheets says ${sheetsLabel}`
    const inclusionReason =
      'Included because Calendar and Google Sheets appear to refer to the same exam with different dates.'

    return buildCard({
      id: `exam-conflict-${conflictKey.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 96)}`,
      cardType: 'exam_conflict',
      category: 'Exam',
      decisionLabel: 'Conflict',
      tone: 'Exam conflict',
      urgency: 4,
      title: `${examTitle} date mismatch`,
      summary,
      detailSections: [
        { title: 'Status', items: [summary] },
        {
          title: 'Key details',
          items: [
            `Calendar: ${cleanText(event.title, 80)} - ${calendarLabel}${getCalendarEventDisplayTimeText(event) ? ` at ${getCalendarEventDisplayTimeText(event)}` : ''}`,
            `Sheets: ${examTitle} - ${sheetsLabel}`,
          ],
        },
        { title: 'Suggested action', items: ['Fix one source before treating either date as authoritative.'] },
        { title: 'Source', items: ['Google Calendar and Google Sheets Exams tab'] },
      ],
      actionLabel: 'Resolve exam date',
      source: 'Google Calendar',
      sourceStatus,
      estimatedTime: 'Needs review',
      dueDate: event.start,
      createdAt,
      sourceUrl: calendarSourceUrl,
      issueKey: `exam-conflict:${conflictKey}`,
      inclusionReason,
      evidenceFields: [
        { label: 'Calendar date', value: calendarLabel },
        { label: 'Sheets date', value: sheetsLabel },
      ],
      sourceMetadata: buildScheduleMetadata({
        sourceDetail: 'Exam Conflict',
        groupName: 'Exams',
        inclusionReason,
        evidenceFields: [
          { label: 'Calendar date', value: calendarLabel },
          { label: 'Sheets date', value: sheetsLabel },
        ],
        metadataOptions,
        calendarSourceUrl,
        snapshot,
      }, now),
      sourcePayload: {
        scheduleKind: 'exam-conflict',
        calendarEventId: event.id ?? null,
        sheetExamId: sheetExam.id ?? null,
        suppressedCardIds: [`sheets-exam-${sheetExam.id}`],
      },
    })
  })
}

export function buildGoogleCalendarSuggestionCards(snapshot, now, options = {}) {
  if (snapshot.status !== 'live') {
    return [buildCalendarSourceWarningCard(snapshot, now, options)]
  }

  const sourceStatus = getSourceStatus(snapshot.status, 'Live read-only sync')
  const createdAt = new Date().toISOString()
  const localDateKey = getLocalDateKey(now, APP_LOCAL_TIMEZONE)
  const metadataOptions = { ...options, mode: snapshot.status }
  const scheduleContext = buildScheduleContext({
    calendarSnapshot: snapshot,
    sheetsTabs: options.sheetsTabs ?? {},
    settings: options.settings ?? options.sheetsTabs?.settings ?? {},
    diningSnapshot: options.diningSnapshot ?? {},
    whoopSnapshot: options.whoopSnapshot ?? {},
    brownEventsSnapshot: options.brownEventsSnapshot ?? {},
    todoistSnapshot: options.todoistSnapshot ?? {},
    now,
  })
  const todaySchedule = scheduleContext.today
  const lookahead = scheduleContext.lookahead
  const timedEventsToday = todaySchedule.fixedEvents.filter((event) => !event.isAllDay)
  const allDayEventsToday = todaySchedule.fixedEvents.filter((event) => event.isAllDay)
  const eventLines = timedEventsToday
    .slice(0, 6)
    .map((event) =>
      [
        cleanText(event.title, 70),
        getCalendarEventDisplayTimeText(event),
        event.location ? cleanText(event.location, 40) : '',
      ]
        .filter(Boolean)
        .join(' \u00b7 '),
    )
  const relevantMealWindows = todaySchedule.mealWindows.filter((meal) => isMealWindowRelevantToday(meal, now))
  const hiddenPassedMealWindowsCount = Math.max(0, todaySchedule.mealWindows.length - relevantMealWindows.length)
  const workoutTrustDiagnostic = getWhoopWorkoutTrustDiagnostic(
    (options.whoopSnapshot ?? {}).workouts ?? {},
    now,
    APP_LOCAL_TIMEZONE,
  )
  const workoutLoggedToday = workoutTrustDiagnostic.workoutTodayDerivedFromExplicitWorkout
  const candidateBlock = todaySchedule.openBlocks.find((block) => block.status === 'active') ??
    todaySchedule.openBlocks.find((block) => block.status === 'upcoming') ??
    todaySchedule.openBlocks[0] ??
    null
  const focusUseLabel = getFocusBlockUseLabel(scheduleContext)
  const candidateBlockUseLabel = candidateBlock?.recommendedUse || focusUseLabel
  const shouldShowFocusBlock = Boolean(
    candidateBlock &&
      candidateBlockUseLabel &&
      !/^choose one focused task$/i.test(candidateBlockUseLabel),
  )
  const workTimeLines = todaySchedule.openBlocks
    .slice(0, 4)
    .map((block) =>
      [
        formatOpenBlockSummary(block),
        (block.recommendedUse || focusUseLabel) ? `Best use: ${block.recommendedUse || focusUseLabel}` : '',
      ].filter(Boolean).join(' / '),
    )
  const summaryText = getTodayScheduleSummary(scheduleContext)
  const alsoTodayLines = withOverflow([
    ...todaySchedule.exams.map((exam) => cleanText(exam.title, 80)),
    ...todaySchedule.deadlines.map((deadline) => `${cleanText(deadline.title, 80)} ${deadline.timing}`),
    ...(todaySchedule.projectDeadlines ?? []).map((project) => `${cleanText(project.title, 80)} ${project.timing}`),
    ...(todaySchedule.applications ?? []).map((application) => `${cleanText(application.title, 80)} ${application.timing}`),
    ...(todaySchedule.todoistDueToday ?? []).map((task) =>
      `${cleanText(task.title, 80)} ${task.userFacingPriority || formatTodoistRankPriorityLabel(task.priority) || task.timing}`,
    ),
    workoutLoggedToday ? 'Workout logged' : '',
    ...relevantMealWindows.map((meal) => `${meal.label}: ${meal.localRange}`),
  ], 8)
  const inclusionReason =
    "Included because calendar events affect today's schedule or available work blocks."
  const evidenceFields = [
    { label: 'Timed events today', value: timedEventsToday.length },
    { label: 'Usable blocks today', value: todaySchedule.openBlocks.length },
    candidateBlock ? { label: 'Next usable block', value: candidateBlock.localRange } : null,
  ].filter(Boolean)
  const calendarSourceUrl = getSafeSourceUrl(
    timedEventsToday.find((event) => event.htmlLink)?.htmlLink,
  )
  const calendarRuntimeDiagnostic = scheduleContext.debug?.calendarRuntimeDiagnostic ?? snapshot.runtimeDiagnostic ?? null
  const calendarEventDisplayDiagnostic = timedEventsToday.map((event) => ({
    title: event.title,
    startLocal: event.startLocalDateTime || event.startLocal || '',
    endLocal: event.endLocalDateTime || event.endLocal || '',
    displayTimeText: getCalendarEventDisplayTimeText(event),
    usedFallbackEnd: Boolean(event.usedFallbackEnd),
  }))
  const scheduleBlockDiagnostic = {
    busyIntervals: scheduleContext.debug?.busyIntervalsAfterMerge ?? [],
    usableBlocks: scheduleContext.debug?.generatedUsableBlocks ?? [],
    overlapCount: scheduleContext.debug?.generatedUsableBlocks?.filter((block) => block.overlapsBusyInterval).length ?? 0,
    focusBlockSelected: scheduleContext.debug?.scheduleDurationDiagnostic?.focusBlockSelected ?? null,
  }
  const cards = [
    buildCard({
      id: `schedule-today-${localDateKey}`,
      cardType: 'today_schedule',
      category: 'Calendar',
      tone: 'Schedule',
      urgency: timedEventsToday.length >= 4 || todaySchedule.workloadLevel === 'heavy' ? 3 : 2,
      title: "Today's schedule",
      summary: summaryText,
      detailSections: [
        {
          title: 'Events',
          items: eventLines.length ? eventLines : ['No timed events today'],
        },
        {
          title: 'Work time',
          items: workTimeLines.length ? workTimeLines : ['No usable work block remains before sleep cutoff.'],
        },
        alsoTodayLines.length ? { title: 'Also today', items: alsoTodayLines } : null,
        {
          title: 'Source',
          items: [
            'Google Calendar read-only events',
            `Wake/sleep: ${todaySchedule.wakeTimeLocal}-${todaySchedule.sleepTimeLocal}`,
          ],
        },
      ].filter(Boolean),
      actionLabel: 'Review schedule',
      source: 'Google Calendar',
      sourceStatus,
      estimatedTime: candidateBlock ? `${candidateBlock.durationMinutes} min usable` : 'Today',
      dueDate: candidateBlock?.start ?? null,
      createdAt,
      sourceUrl: calendarSourceUrl,
      inclusionReason,
      evidenceFields,
      sourceMetadata: buildScheduleMetadata({
        sourceDetail: 'Calendar',
        groupName: "Today's Schedule",
        inclusionReason,
        evidenceFields,
        metadataOptions,
        calendarSourceUrl,
        snapshot,
      }, now),
      sourcePayload: {
        scheduleKind: 'today',
        scheduleContext,
        todayScheduleSummary: {
          eventCount: timedEventsToday.length,
          allDayEventCount: allDayEventsToday.length,
          usableBlockCount: todaySchedule.openBlocks.length,
          workloadLevel: todaySchedule.workloadLevel,
          hiddenPassedMealWindowsCount,
        },
        workoutTrustDiagnostic,
        scheduleContextDebug: scheduleContext.debug,
        rankedSchedulingItems: todaySchedule.rankedSchedulingItems ?? [],
        calendarRuntimeDiagnostic,
        calendarEventDisplayDiagnostic,
        scheduleBlockDiagnostic,
      },
    }),
  ]
  const examConflictCards = buildExamConflictCards({
    scheduleContext,
    sheetsTabs: options.sheetsTabs ?? {},
    sourceStatus,
    metadataOptions,
    calendarSourceUrl,
    snapshot,
    now,
    createdAt,
  })

  if (shouldShowFocusBlock) {
    const blockSubtitle = formatOpenBlockSummary(candidateBlock)
    const focusTitle = /^next focus:/i.test(candidateBlockUseLabel)
      ? candidateBlockUseLabel
      : `Next focus: ${candidateBlockUseLabel}`

    cards.push(buildCard({
      id: `schedule-focus-${candidateBlock.id}`,
      cardType: 'focus_block',
      category: 'Calendar',
      tone: 'Focus Block',
      urgency: !candidateBlock.isBeforeSleepCutoff ? 4 : 3,
      title: focusTitle,
      summary: blockSubtitle,
      detailSections: [
        { title: 'Status', items: [blockSubtitle] },
        {
          title: 'Suggested action',
          items: [
            candidateBlockUseLabel,
            candidateBlock.overlapsMeal ? 'Meal overlap: keep this lighter or split it.' : '',
            !candidateBlock.isBeforeSleepCutoff ? 'Past sleep cutoff: use a shorter pass or reschedule.' : '',
          ].filter(Boolean),
        },
        { title: 'Source', items: ['Calendar open space with wake, sleep, and meal checks.'] },
      ],
      actionLabel: 'Use this block',
      source: 'Google Calendar',
      sourceStatus,
      estimatedTime: `${candidateBlock.durationMinutes} min`,
      dueDate: candidateBlock.start,
      createdAt,
      sourceUrl: calendarSourceUrl,
      inclusionReason,
      evidenceFields: [
        { label: 'Open block', value: candidateBlock.localRange },
        { label: 'Duration', value: `${candidateBlock.durationMinutes} min` },
      ],
      sourceMetadata: buildScheduleMetadata({
        sourceDetail: 'Open Block',
        groupName: "Today's Schedule",
        inclusionReason,
        evidenceFields: [
          { label: 'Open block', value: candidateBlock.localRange },
          { label: 'Duration', value: `${candidateBlock.durationMinutes} min` },
        ],
        metadataOptions,
        calendarSourceUrl,
        snapshot,
      }, now),
      sourcePayload: {
        scheduleKind: 'candidate-block',
        scheduleCandidateBlock: candidateBlock,
        scheduleFocusUse: candidateBlockUseLabel,
      },
    }))
  }

  cards.push(...examConflictCards)

  const travelWarning = todaySchedule.travelWarnings[0]

  if (travelWarning) {
    cards.push(buildCard({
      id: `schedule-travel-${travelWarning.id}`,
      cardType: 'travel_conflict',
      category: 'Calendar',
      tone: 'Travel',
      urgency: 4,
      title: travelWarning.title,
      summary: travelWarning.summary,
      detailSections: [
        { title: 'Status', items: [travelWarning.summary] },
        { title: 'Suggested action', items: ['Treat the gap as a conflict unless the locations are actually the same.'] },
        { title: 'Source', items: ['Calendar event locations with simple travel buffers.'] },
      ],
      actionLabel: 'Check movement',
      source: 'Google Calendar',
      sourceStatus,
      estimatedTime: `${travelWarning.gapMinutes} min gap`,
      dueDate: travelWarning.start,
      createdAt,
      inclusionReason: 'Included because the gap between calendar events is tighter than the travel buffer.',
      evidenceFields: [
        { label: 'Gap', value: `${travelWarning.gapMinutes} min` },
        { label: 'Needed', value: `${travelWarning.requiredBufferMinutes} min` },
      ],
      sourceMetadata: buildScheduleMetadata({
        sourceDetail: 'Travel',
        groupName: "Today's Schedule",
        inclusionReason: 'Included because the gap between calendar events is tighter than the travel buffer.',
        evidenceFields: [{ label: 'Gap', value: `${travelWarning.gapMinutes} min` }],
        metadataOptions,
        calendarSourceUrl,
        snapshot,
      }, now),
      sourcePayload: {
        scheduleKind: 'travel-warning',
      },
    }))
  }

  const lookaheadSummary = getLookaheadSummary(scheduleContext)
  const lookaheadDetailLines = getLookaheadDetailLines(scheduleContext)

  cards.push(buildCard({
    id: `schedule-lookahead-${localDateKey}`,
    cardType: 'lookahead_schedule',
    category: 'Calendar',
    tone: 'Look Ahead',
    urgency: lookahead.days.some((day) => day.workloadLevel === 'heavy') ? 3 : 2,
    title: 'Next 7 days',
    summary: lookaheadSummary,
    detailSections: [
      {
        title: 'Next 7 days',
        items: lookaheadDetailLines.length ? lookaheadDetailLines : ['No major schedule items in the next 7 days.'],
      },
      lookahead.adminDeadlinesWithin30Days.length
        ? {
            title: 'Also upcoming',
            items: withOverflow(
              lookahead.adminDeadlinesWithin30Days
                .filter((deadline) => !lookahead.days.some((day) =>
                  day.adminDeadlines.some((dayDeadline) => dayDeadline.id === deadline.id),
                ))
                .map((deadline) => `${formatDate(deadline.deadline)}: ${deadline.title} due`),
              4,
            ),
          }
        : null,
      { title: 'Source', items: ['Calendar plus assignments, exams, admin, projects, applications, and Todoist tasks.'] },
    ].filter(Boolean),
    actionLabel: 'Check week',
    source: 'Google Calendar',
    sourceStatus,
    estimatedTime: 'Next 7 days',
    dueDate: null,
    createdAt,
    inclusionReason: 'Included because the next week changes what today should protect.',
    evidenceFields: [{ label: 'Week workload', value: lookaheadSummary }],
    sourceMetadata: buildScheduleMetadata({
      sourceDetail: 'Lookahead',
      groupName: "Today's Schedule",
      inclusionReason: 'Included because the next week changes what today should protect.',
      evidenceFields: [{ label: 'Week workload', value: lookaheadSummary }],
      metadataOptions,
      calendarSourceUrl,
      snapshot,
    }, now),
    sourcePayload: {
      scheduleKind: 'lookahead',
      scheduleContext,
    },
  }))

  if (import.meta.env?.DEV) {
    console.debug('Northline ScheduleContext v1 diagnostics', scheduleContext.debug)
  }

  return cards
}

function getWeatherCurrent(weather) {
  return weather?.current && typeof weather.current === 'object' ? weather.current : weather
}

function getWeatherFlagSet(weather) {
  return new Set([
    ...(Array.isArray(weather?.impacts?.today) ? weather.impacts.today : []),
    ...(Array.isArray(weather?.impacts?.next24Hours) ? weather.impacts.next24Hours : []),
    ...(Array.isArray(weather?.impacts?.next7Days) ? weather.impacts.next7Days : []),
  ])
}

function formatWeatherTemperature(value) {
  return Number.isFinite(Number(value)) ? `${Math.round(Number(value))}\u00b0` : ''
}

function formatWeatherPrecipitation(entry) {
  if (!Number.isFinite(Number(entry?.precipitationChance))) {
    return ''
  }

  const chance = Math.round(Number(entry.precipitationChance))
  const type = entry.precipitationType || 'precip'

  return `${chance}% ${type}`
}

function getWeatherPrecipitationChance(entry) {
  const candidate = Number(entry?.precipitationChance)

  return Number.isFinite(candidate) ? candidate : undefined
}

function getWeatherRainLabel(entry) {
  const precipitationChance = getWeatherPrecipitationChance(entry)

  if (!Number.isFinite(precipitationChance) || precipitationChance < 25) {
    return ''
  }

  return precipitationChance >= 50 ? 'Rain likely' : 'Rain possible'
}

function getWeatherEntryTime(entry) {
  const parsedTime = entry?.time ? parseLocalDate(entry.time) : null

  if (parsedTime && !Number.isNaN(parsedTime.getTime())) {
    return parsedTime.getTime()
  }

  const fallback = parseWeatherWindowTime(entry)
  return fallback ? fallback.getTime() : Number.POSITIVE_INFINITY
}

function sortWeatherEntriesChronologically(entries = []) {
  return [...entries].sort((left, right) => getWeatherEntryTime(left) - getWeatherEntryTime(right))
}

function isMeaningfulWeatherDay(entry) {
  const condition = String(entry?.condition ?? entry?.summary ?? '').toLowerCase()
  const precipitationChance = getWeatherPrecipitationChance(entry)
  const high = Number(entry?.high)
  const low = Number(entry?.low)
  const windSpeed = Number(entry?.windSpeed ?? entry?.wind)

  return Boolean(
    (Number.isFinite(precipitationChance) && precipitationChance >= 50) ||
      (Number.isFinite(precipitationChance) && precipitationChance >= 25 && /\b(rain|drizzle|shower|storm)\b/.test(condition)) ||
      Number.isFinite(windSpeed) && windSpeed >= 20 ||
      Number.isFinite(high) && high >= 90 ||
      Number.isFinite(low) && low <= 20 ||
      (Number.isFinite(high) && Number.isFinite(low) && high - low >= 28) ||
      /\b(storm|snow|ice|freezing|wind|heat|cold)\b/.test(condition) ||
      /\bheavy\b.*\brain\b|\brain\b.*\bheavy\b/.test(condition),
  )
}

function getWeatherNotableReasons(entry) {
  const reasons = []
  const precipitationChance = getWeatherPrecipitationChance(entry)
  const high = Number(entry?.high ?? entry?.temperature)
  const low = Number(entry?.low)
  const windSpeed = Number(entry?.windSpeed ?? entry?.wind)
  const condition = String(entry?.condition ?? entry?.summary ?? '').toLowerCase()

  if (Number.isFinite(precipitationChance) && precipitationChance >= 50) {
    reasons.push('rain_likely')
  } else if (Number.isFinite(precipitationChance) && precipitationChance >= 25 && /\b(rain|drizzle|shower)\b/.test(condition)) {
    reasons.push('rain_possible')
  }

  if (Number.isFinite(high) && high >= 90) {
    reasons.push('hot')
  }

  if (Number.isFinite(low) && low <= 20) {
    reasons.push('cold')
  }

  if (Number.isFinite(windSpeed) && windSpeed >= 20) {
    reasons.push('wind')
  }

  if (/\b(storm|snow|ice|freezing)\b/.test(condition)) {
    reasons.push('winter_or_storm')
  }

  return reasons
}

function getUsefulHourlyWeatherPoints(hourly = []) {
  const chronological = sortWeatherEntriesChronologically(hourly)
  const notable = chronological.filter((entry, index, entries) => {
    const precipitationChance = getWeatherPrecipitationChance(entry)
    const previousTemperature = Number(entries[index - 1]?.temperature)
    const temperature = Number(entry?.temperature)
    const windSpeed = Number(entry?.windSpeed ?? entry?.wind)
    const condition = String(entry?.condition ?? entry?.precipitationType ?? '').toLowerCase()

    return Boolean(
      index < 4 ||
        (Number.isFinite(precipitationChance) && precipitationChance >= 40) ||
        (Number.isFinite(windSpeed) && windSpeed >= 18) ||
        (Number.isFinite(temperature) && Number.isFinite(previousTemperature) && Math.abs(temperature - previousTemperature) >= 6) ||
        /\b(rain|shower|storm|snow|ice|wind)\b/.test(condition),
    )
  })

  return (notable.length ? notable : chronological).slice(0, 6)
}

function getLikelyHourlyImpact(hourly = []) {
  return hourly.find((entry) => {
    const condition = String(entry?.condition ?? '').toLowerCase()
    const precipitationType = String(entry?.precipitationType ?? '').toLowerCase()
    const precipitationChance = Number(entry?.precipitationChance)
    const windSpeed = Number(entry?.windSpeed)

    return (
      (Number.isFinite(precipitationChance) && precipitationChance >= 50) ||
      (Number.isFinite(windSpeed) && windSpeed >= 20) ||
      /(rain|drizzle|shower|storm|snow|ice|freezing|wind)/.test(`${condition} ${precipitationType}`)
    )
  })
}

function getGoodOutdoorWindow(hourly = [], now = new Date(), settings = []) {
  return hourly.find((entry) => {
    const temperature = Number(entry?.temperature)
    const precipitationChance = Number(entry?.precipitationChance)
    const windSpeed = Number(entry?.windSpeed)
    const windowTime = parseWeatherWindowTime(entry, now)

    return (
      Number.isFinite(temperature) &&
      temperature >= 50 &&
      temperature <= 82 &&
      (!Number.isFinite(precipitationChance) || precipitationChance < 30) &&
      (!Number.isFinite(windSpeed) || windSpeed < 15) &&
      isBeforeSleepBuffer(windowTime, now, settings)
    )
  })
}

function parseWeatherWindowTime(entry, now = new Date()) {
  const parsedTime = entry?.time ? parseLocalDate(entry.time) : null

  if (parsedTime && !Number.isNaN(parsedTime.getTime())) {
    return parsedTime
  }

  const localTime = cleanText(entry?.timeLocal)
  const timeMatch = localTime.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i)

  if (!timeMatch) {
    return null
  }

  const date = new Date(now)
  let hour = Number(timeMatch[1])
  const minute = Number(timeMatch[2] ?? 0)
  const meridiem = String(timeMatch[3] ?? '').toLowerCase()

  if (meridiem === 'pm' && hour < 12) {
    hour += 12
  } else if (meridiem === 'am' && hour === 12) {
    hour = 0
  }

  date.setHours(hour, minute, 0, 0)

  if (date < now) {
    date.setDate(date.getDate() + 1)
  }

  return date
}

function getSleepTimeForWeather(now = new Date(), settings = []) {
  const sleepSetting = getSettingsValue(
    settings,
    (settingName) => settingName.includes('sleep') && settingName.includes('time'),
  )
  const sleepMatch = cleanText(sleepSetting).match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i)

  if (!sleepMatch) {
    return null
  }

  const date = new Date(now)
  let hour = Number(sleepMatch[1])
  const minute = Number(sleepMatch[2] ?? 0)
  const meridiem = String(sleepMatch[3] ?? '').toLowerCase()

  if (meridiem === 'pm' && hour < 12) {
    hour += 12
  } else if (meridiem === 'am' && hour === 12) {
    hour = 0
  }

  date.setHours(hour, minute, 0, 0)

  if (date <= now) {
    date.setDate(date.getDate() + 1)
  }

  return date
}

function isBeforeSleepBuffer(windowTime, now = new Date(), settings = []) {
  if (!windowTime) {
    return true
  }

  const sleepTime = getSleepTimeForWeather(now, settings)

  if (!sleepTime) {
    return true
  }

  const bufferMs = 90 * 60 * 1000

  return windowTime.getTime() < sleepTime.getTime() - bufferMs
}

function getNeutralWeatherSummary(weather) {
  const current = getWeatherCurrent(weather)
  const condition = String(current.condition ?? weather?.condition ?? '').toLowerCase()

  if (/clear|sun/.test(condition)) {
    return 'clear tonight'
  }

  if (/cloud|overcast/.test(condition)) {
    return 'no weather issue tonight'
  }

  return 'no clear schedule impact'
}

function getWeatherNearTermSummary(weather, now = new Date(), settings = []) {
  const hourly = Array.isArray(weather?.hourly) ? weather.hourly : []
  const impactHour = getLikelyHourlyImpact(hourly)

  if (impactHour?.timeLocal) {
    const condition = String(impactHour.condition ?? impactHour.precipitationType ?? 'weather').toLowerCase()
    const precipitationType = String(impactHour.precipitationType ?? '').toLowerCase()
    const precipitationChance = Number(impactHour.precipitationChance)
    const isPrecipitation = /\b(rain|drizzle|shower|storm|snow|ice|freezing)\b/.test(`${condition} ${precipitationType}`)
    const isLikelyPrecipitation = Number.isFinite(precipitationChance) && precipitationChance >= 50
    const isPossiblePrecipitation = Number.isFinite(precipitationChance) && precipitationChance >= 25
    const riskLabel =
      isLikelyPrecipitation && impactHour.precipitationType
        ? `${impactHour.precipitationType} likely`
        : condition

    if (isPrecipitation && isPossiblePrecipitation && !isLikelyPrecipitation) {
      return 'rain possible overnight'
    }

    if (isPrecipitation && !isPossiblePrecipitation) {
      return getNeutralWeatherSummary(weather)
    }

    return `${riskLabel} after ${impactHour.timeLocal}`
  }

  const outdoorWindow = getGoodOutdoorWindow(hourly, now, settings)

  if (outdoorWindow?.timeLocal) {
    return `good outdoor window near ${outdoorWindow.timeLocal}`
  }

  return getNeutralWeatherSummary(weather)
}

function getWeatherScheduleImpactSummary(weather) {
  const flags = getWeatherFlagSet(weather)

  if (flags.has('snow_or_ice')) {
    return 'Snow or ice; leave extra travel time.'
  }

  if (flags.has('rain_likely')) {
    return 'Rain likely; have an indoor backup.'
  }

  if (flags.has('high_wind')) {
    return 'High wind; keep outdoor plans flexible.'
  }

  if (flags.has('very_hot')) {
    return 'Heat today; keep outdoor blocks short.'
  }

  if (flags.has('very_cold')) {
    return 'Cold today; keep outdoor blocks short.'
  }

  if (flags.has('outdoor_good')) {
    return 'Weather looks usable for an outdoor reset if the schedule has room.'
  }

  return 'No strong weather constraint is visible in the current snapshot.'
}

function getWeatherUrgency(weather) {
  const current = getWeatherCurrent(weather)
  const condition = String(current?.condition ?? weather?.condition ?? '').toLowerCase()
  const flags = getWeatherFlagSet(weather)

  if (
    /(thunder|storm|snow|ice|freezing|heavy|fog|rain)/i.test(condition) ||
    flags.has('rain_likely') ||
    flags.has('snow_or_ice') ||
    flags.has('high_wind') ||
    flags.has('very_hot') ||
    flags.has('very_cold')
  ) {
    return 2
  }

  return 1
}

export function buildWeatherSuggestionCards(snapshot, now, options = {}) {
  if (!snapshot?.isLive || !snapshot.weather) {
    return []
  }

  const weather = snapshot.weather
  const current = getWeatherCurrent(weather)
  const hourly = sortWeatherEntriesChronologically(Array.isArray(weather.hourly) ? weather.hourly : [])
  const daily = Array.isArray(weather.daily) ? weather.daily : []
  const nearTermSummary = getWeatherNearTermSummary(weather, now, options.settings)
  const scheduleImpactSummary = getWeatherScheduleImpactSummary(weather)
  const createdAt = new Date().toISOString()
  const localDateKey = getLocalDateKey(now, APP_LOCAL_TIMEZONE)
  const inclusionReason =
    "Included because today's weather may affect schedule, travel, or outdoor timing."
  const evidenceFields = [
    weather.location ? { label: 'Location', value: weather.location } : null,
    current.condition ? { label: 'Condition', value: current.condition } : null,
    Number.isFinite(Number(current.temperature))
      ? { label: 'Current', value: `${current.temperature} deg` }
      : null,
    Number.isFinite(Number(current.high)) && Number.isFinite(Number(current.low))
      ? { label: 'Range', value: `${current.low}-${current.high} deg` }
      : null,
    nearTermSummary ? { label: 'Near term', value: nearTermSummary } : null,
    scheduleImpactSummary ? { label: 'Schedule impact', value: scheduleImpactSummary } : null,
    weather.updatedAt ? { label: 'Updated', value: weather.updatedAt } : null,
  ].filter(Boolean)
  const hourlyItems = getUsefulHourlyWeatherPoints(hourly).map((entry) => {
    const details = [
      String(entry.condition ?? '').toLowerCase(),
      formatWeatherTemperature(entry.temperature),
      formatWeatherPrecipitation(entry),
      Number.isFinite(Number(entry.windSpeed)) ? `${Math.round(Number(entry.windSpeed))} mph wind` : '',
    ].filter(Boolean)

    return `${entry.timeLocal || entry.time}: ${details.join(' / ')}`
  })
  const dailyItems = daily.filter(isMeaningfulWeatherDay).slice(0, 5).map((entry) => {
    const range =
      Number.isFinite(Number(entry.high)) && Number.isFinite(Number(entry.low))
        ? `${Math.round(Number(entry.high))}\u00b0/${Math.round(Number(entry.low))}\u00b0`
        : ''
    const precipitationChance = getWeatherPrecipitationChance(entry)
    const high = Number(entry.high)
    const low = Number(entry.low)
    const windSpeed = Number(entry.windSpeed ?? entry.wind)
    const rainLabel = getWeatherRainLabel(entry)
    const note = Number.isFinite(high) && high >= 90
      ? 'Hot'
      : Number.isFinite(low) && low <= 20
        ? 'Cold'
        : Number.isFinite(windSpeed) && windSpeed >= 20
          ? 'Windy'
          : rainLabel
            ? `${rainLabel} \u00b7 ${Math.round(precipitationChance)}% rain`
            : entry.summary || entry.condition
    const details = [
      range,
      note,
    ].filter(Boolean)

    return `${entry.label || entry.date}: ${details.join(' / ')}`
  })
  const impactFlags = weather.impacts ?? {}
  const todayFlags = Array.isArray(impactFlags.today) ? impactFlags.today : []
  const next24HourFlags = Array.isArray(impactFlags.next24Hours) ? impactFlags.next24Hours : []
  const next7DayFlags = Array.isArray(impactFlags.next7Days) ? impactFlags.next7Days : []
  const hasOutdoorConflict = [...todayFlags, ...next24HourFlags, ...next7DayFlags].includes('outdoor_bad')
  const cleanFlags = (flags) => flags.filter((flag) => !(hasOutdoorConflict && flag === 'outdoor_good'))
  const impactItems = [
    scheduleImpactSummary,
    cleanFlags(todayFlags).length ? `Today: ${cleanFlags(todayFlags).join(', ')}` : '',
    cleanFlags(next24HourFlags).length ? `Next 24 hours: ${cleanFlags(next24HourFlags).join(', ')}` : '',
    cleanFlags(next7DayFlags).length ? `Next 7 days: ${cleanFlags(next7DayFlags).join(', ')}` : '',
  ].filter(Boolean)
  const detailSections = [
    {
      title: 'Current',
      items: [
        [
          current.condition,
          formatWeatherTemperature(current.temperature),
          Number.isFinite(Number(current.feelsLike))
            ? `feels like ${Math.round(Number(current.feelsLike))} deg`
            : '',
          Number.isFinite(Number(current.humidity))
            ? `${Math.round(Number(current.humidity))}% humidity`
            : '',
          Number.isFinite(Number(current.windSpeed))
            ? `${Math.round(Number(current.windSpeed))} mph wind`
            : '',
        ].filter(Boolean).join(' / '),
      ],
    },
    hourlyItems.length ? { title: 'Hourly', items: hourlyItems } : null,
    dailyItems.length ? { title: 'Weather of note', items: dailyItems } : null,
    impactItems.length ? { title: 'Schedule impact', items: impactItems } : null,
    { title: 'Source', items: ['Open-Meteo weather snapshot'] },
  ].filter(Boolean)
  const weatherDiagnostic = {
    provider: weather.provider ?? weather.source ?? 'Open-Meteo',
    source: weather.source ?? 'Open-Meteo',
    location: weather.location ?? '',
    weatherLocationDiagnostic: weather.diagnostics?.weatherLocationDiagnostic ?? null,
    snapshotGeneratedAt: weather.diagnostics?.snapshotGeneratedAt ?? weather.updatedAt ?? snapshot.fetchedAt ?? createdAt,
    cacheHit: Boolean(weather.diagnostics?.cacheHit ?? snapshot.isCached),
    cacheAgeMinutes: weather.diagnostics?.cacheAgeMinutes ?? snapshot.cacheAgeMinutes ?? null,
    currentLocalTime: weather.diagnostics?.currentLocalTime ?? new Date().toLocaleString(),
    currentCondition: current.condition ?? '',
    currentTemp: current.temperature ?? null,
    hourlySampleFirst12: hourly.slice(0, 12).map((entry) => ({
      localTime: entry.timeLocal || entry.time || '',
      temp: entry.temperature ?? null,
      condition: entry.condition ?? '',
      precipitationProbabilityRaw: entry.precipitationProbabilityRaw ?? entry.precipitationChance ?? null,
      precipitationAmountRaw: entry.precipitationAmountRaw ?? null,
      humidity: entry.humidity ?? null,
      cloudCover: entry.cloudCover ?? null,
    })),
    hourlyCount: hourly.length,
    first6HourlyTimestampsLocal: hourly.slice(0, 6).map((entry) => entry.timeLocal || entry.time || ''),
    hourlyChronological: hourly.every((entry, index) => index === 0 || getWeatherEntryTime(entry) >= getWeatherEntryTime(hourly[index - 1])),
    dailySampleNext7: daily.slice(0, 7).map((entry) => {
      const label = getWeatherRainLabel(entry)
      const reasons = getWeatherNotableReasons(entry)

      return {
        dateLocal: entry.date ?? '',
        localDate: entry.date ?? '',
        high: entry.high ?? null,
        low: entry.low ?? null,
        condition: entry.condition ?? '',
        providerDailyProbabilityRaw: entry.providerDailyProbabilityRaw ?? entry.precipitationProbabilityRaw ?? null,
        hourlyProbabilitiesActiveHours: entry.hourlyProbabilitiesActiveHours ?? [],
        maxHourlyProbabilityActiveHours: entry.maxHourlyProbabilityActiveHours ?? null,
        maxHourlyProbabilityAllDay: entry.maxHourlyProbabilityAllDay ?? null,
        precipitationProbabilityRaw: entry.providerDailyProbabilityRaw ?? entry.precipitationProbabilityRaw ?? null,
        precipitationAmountRaw: entry.precipitationAmountRaw ?? null,
        displayedProbability: entry.displayedPrecipProbability ?? getWeatherPrecipitationChance(entry) ?? null,
        displayedPrecipProbability: entry.displayedPrecipProbability ?? getWeatherPrecipitationChance(entry) ?? null,
        displayedRainLabel: label,
        reasonIncludedAsOutlier: entry.reasonIncludedAsOutlier ?? reasons.join(', '),
        reasonIncludedAsNotable: entry.reasonIncludedAsOutlier ?? reasons.join(', '),
      }
    }),
    dailyCount: daily.length,
    notableWeatherReasons: [
      ...new Set([
        ...getWeatherNotableReasons(current),
        ...daily.flatMap(getWeatherNotableReasons),
        ...hourly.slice(0, 12).flatMap(getWeatherNotableReasons),
      ]),
    ],
    fieldMapping: weather.diagnostics?.fieldMapping ?? {
      precipitationProbability: {
        hourly: 'hourly.precipitation_probability -> precipitationChance',
        daily: 'daily.precipitation_probability_max -> providerDailyProbabilityRaw',
        displayedDaily: 'max hourly.precipitation_probability during 7 AM-11 PM local active hours -> precipitationChance/displayedPrecipProbability',
      },
      precipitationAmount: {
        hourly: 'hourly.precipitation -> precipitationAmountRaw',
        daily: 'daily.precipitation_sum -> precipitationAmountRaw',
      },
      condition: 'weather_code -> condition label',
    },
    staleWeatherWarning: Boolean(weather.diagnostics?.staleWeatherWarning),
    sourceStatus: snapshot.isCached ? 'cached' : 'live',
  }

  return [
    buildCard({
      id: `weather-today-${localDateKey}`,
      cardType: 'weather',
      category: 'Weather',
      tone: 'Weather context',
      urgency: getWeatherUrgency(weather),
      title: weather.location ? `${current.condition} in ${weather.location}` : `${current.condition}`,
      summary: joinFragments([formatWeatherTemperature(current.temperature), nearTermSummary]),
      detailSections,
      actionLabel: 'Review weather',
      source: 'Weather',
      sourceStatus: snapshot.isCached ? 'Cached live weather' : 'Live weather',
      estimatedTime: 'Weather',
      dueDate: null,
      createdAt,
      inclusionReason,
      evidenceFields,
      sourceMetadata: buildSourceMetadata({
        sourceType: 'weather',
        sourceName: 'Weather',
        sourceDetail: 'Weather',
        groupName: 'Weather',
        lastRefreshedAt: snapshot.fetchedAt,
        mode: 'live',
        inclusionReason,
        evidenceFields,
      }, now),
      sourcePayload: {
        sourceType: 'weather',
        weather,
        current,
        hourly,
        hourlyAll: weather.hourlyAll ?? [],
        daily,
        impacts: weather.impacts ?? { today: [], next24Hours: [], next7Days: [] },
        nearTermSummary,
        scheduleImpactSummary,
        weatherDiagnostic,
      },
    }),
  ]
}

function formatWhoopNumber(value, suffix = '') {
  if (value === null || value === undefined || value === '') {
    return ''
  }

  const numericValue = Number(value)

  if (!Number.isFinite(numericValue)) {
    return ''
  }

  return `${numericValue}${suffix}`
}

function getWhoopBandValue(value, prefix) {
  return cleanText(value, 40).replace(new RegExp(`^${prefix}\\s+`, 'i'), '')
}

function getSettingsValue(settings, matcher) {
  const rows = Array.isArray(settings) ? settings : []

  for (const row of rows) {
    const settingName = cleanText(row.setting).toLowerCase()

    if (matcher(settingName)) {
      const value = cleanText(row.value || row.notes, 120)

      if (value) {
        return value
      }
    }
  }

  return ''
}

function getWorkoutSplitSetting(settings) {
  return getSettingsValue(
    settings,
    (settingName) => settingName.includes('workout') && settingName.includes('split'),
  )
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

function getWhoopWorkoutTrustDiagnostic(workouts = {}, now = new Date(), timeZone = APP_LOCAL_TIMEZONE) {
  const todayKey = getLocalDateKey(now, timeZone)
  const explicitRecords = getExplicitWorkoutRecords(workouts)
  const workoutDatesLocal = explicitRecords
    .map((workout) => getLocalDateKey(getWorkoutStartedAt(workout), timeZone))
    .filter(Boolean)
  const rawWorkoutCountToday = explicitRecords
    .filter((workout) => getLocalDateKey(getWorkoutStartedAt(workout), timeZone) === todayKey)
    .length

  return {
    rawWorkoutCountToday,
    workoutTodayDerivedFromExplicitWorkout: rawWorkoutCountToday > 0,
    workoutDatesLocal: [...new Set(workoutDatesLocal)],
    snapshotWorkoutTodayCount: Number.isFinite(Number(workouts.todayCount)) ? Number(workouts.todayCount) : null,
  }
}

function getWorkoutPlanningContext(options = {}, now = new Date()) {
  const scheduleContext = options.scheduleContext ??
    (Array.isArray(options.scheduleSuggestionCards)
      ? options.scheduleSuggestionCards.find((card) => card?.sourcePayload?.scheduleContext)?.sourcePayload?.scheduleContext
      : null)
  const openBlocks = Array.isArray(scheduleContext?.today?.openBlocks)
    ? scheduleContext.today.openBlocks
    : []
  const usableWorkoutBlocks = openBlocks.filter((block) => {
    const end = parseLocalDate(block.end)
    const durationMinutes = Number(block.durationMinutes)

    return (
      end &&
      end > now &&
      Number.isFinite(durationMinutes) &&
      durationMinutes >= 30 &&
      block.status !== 'passed' &&
      block.isBeforeSleepCutoff !== false
    )
  })
  const usableWorkoutMinutesBeforeSleep = usableWorkoutBlocks.reduce(
    (total, block) => total + (Number(block.durationMinutes) || 0),
    0,
  )

  return {
    enoughTimeForWorkout: usableWorkoutBlocks.length > 0,
    usableWorkoutBlockCount: usableWorkoutBlocks.length,
    usableWorkoutMinutesBeforeSleep,
    firstWorkoutBlock: usableWorkoutBlocks[0] ?? null,
  }
}

function getWhoopCandidateCards(snapshot, createdAt, workoutTrustDiagnostic, workoutPlanningContext) {
  const readinessLabel = String(snapshot.readiness?.label ?? '').toLowerCase()
  const recoveryLabel = String(snapshot.recovery?.statusLabel ?? '').toLowerCase()
  const sleepLabel = String(snapshot.sleep?.statusLabel ?? '').toLowerCase()
  const strainLabel = String(snapshot.strain?.statusLabel ?? '').toLowerCase()
  const candidates = []
  const recoveryScore = Number(snapshot.recovery?.score)
  const sleepPerformance = Number(snapshot.sleep?.sleepPerformancePercentage)
  const yesterdayStrain = Number(snapshot.strain?.yesterday)
  const todayStrain = Number(snapshot.strain?.today)
  const latestWorkout = snapshot.workouts?.latestWorkout ?? null
  const latestWorkoutToday = snapshot.workouts?.latestWorkoutToday ?? null
  const latestWorkoutStrain = Number(latestWorkout?.strain)
  const energyLabels = Array.isArray(snapshot.energy?.planningLabels) ? snapshot.energy.planningLabels : []
  const workoutLoggedToday = Boolean(workoutTrustDiagnostic?.workoutTodayDerivedFromExplicitWorkout)
  const enoughTimeForWorkout = Boolean(workoutPlanningContext?.enoughTimeForWorkout)

  if (workoutLoggedToday) {
    candidates.push({
      id: `whoop-workout-today-${createdAt.slice(0, 10)}`,
      priority: 60,
      urgency: 2,
      title: 'Good workout today',
      summary: [
        snapshot.recovery?.statusLabel ? `Recovery ${getWhoopBandValue(snapshot.recovery.statusLabel, 'recovery').toLowerCase()}` : '',
        snapshot.strain?.statusLabel ? `strain ${getWhoopBandValue(snapshot.strain.statusLabel, 'strain').toLowerCase()}` : '',
      ].filter(Boolean).join(' \u00b7 ') || 'Training is covered today',
      action: 'Training is covered. Keep later activity light: walking, mobility, or stretching.',
      details: [
        latestWorkoutToday?.sportName || latestWorkoutToday?.type || latestWorkoutToday?.name
          ? cleanText(latestWorkoutToday.sportName || latestWorkoutToday.type || latestWorkoutToday.name, 60)
          : '',
        latestWorkoutToday?.durationMinutes ? `${latestWorkoutToday.durationMinutes} min` : '',
        latestWorkoutToday?.strain ? `Strain: ${latestWorkoutToday.strain}` : '',
      ],
    })
  }

  if (!workoutLoggedToday && enoughTimeForWorkout) {
    candidates.push({
      id: `whoop-workout-window-${createdAt.slice(0, 10)}`,
      priority: 46,
      urgency: 2,
      title: 'WHOOP: Workout window available',
      summary: 'No workout logged today; schedule has a usable open block.',
      action: 'Choose a normal workout, climb, lift, walk, or mobility block based on time available.',
      details: [
        workoutPlanningContext.firstWorkoutBlock?.localRange
          ? `Open block: ${workoutPlanningContext.firstWorkoutBlock.localRange}`
          : '',
      ],
    })
  }

  if (!workoutLoggedToday && !enoughTimeForWorkout) {
    candidates.push({
      id: `whoop-recovery-context-${createdAt.slice(0, 10)}`,
      priority: 35,
      urgency: 1,
      title: 'WHOOP: Recovery context',
      summary: 'No workout logged today; no normal workout block remains.',
      action: 'Too late for a normal workout. Mobility, stretching, or a short walk only if useful.',
      details: [],
    })
  }

  if (readinessLabel.includes('low') || recoveryLabel.includes('low')) {
    candidates.push({
      id: `whoop-low-recovery-${createdAt.slice(0, 10)}`,
      priority: 50,
      urgency: 3,
      title: 'WHOOP: Low recovery',
      summary: `WHOOP shows ${snapshot.readiness?.label ?? snapshot.recovery?.statusLabel ?? 'lower readiness'}${Number.isFinite(recoveryScore) ? ` with recovery ${recoveryScore}%` : ''}.`,
      action: snapshot.readiness?.workSuggestion || 'Keep intensity realistic around hard commitments.',
      details: [
        snapshot.recovery?.statusLabel ? `Recovery: ${snapshot.recovery.statusLabel}` : '',
        snapshot.sleep?.statusLabel ? `Sleep: ${snapshot.sleep.statusLabel}` : '',
        snapshot.strain?.statusLabel ? `Strain: ${snapshot.strain.statusLabel}` : '',
      ],
    })
  }

  if (sleepLabel.includes('poor') || (Number.isFinite(sleepPerformance) && sleepPerformance < 70)) {
    candidates.push({
      id: `whoop-sleep-debt-${createdAt.slice(0, 10)}`,
      priority: 44,
      urgency: 3,
      title: 'WHOOP: Sleep debt',
      summary: `WHOOP sleep looks light${Number.isFinite(sleepPerformance) ? ` with ${sleepPerformance}% performance` : ''}.`,
      action: 'Favor a lighter workout or admin/review block where the schedule allows.',
      details: [
        formatWhoopNumber(snapshot.sleep?.durationHours, ' hr sleep'),
        formatWhoopNumber(snapshot.sleep?.sleepNeedHours, ' hr need'),
        snapshot.sleep?.sleepEfficiencyPercentage
          ? `${snapshot.sleep.sleepEfficiencyPercentage}% efficiency`
          : '',
      ],
    })
  }

  if (
    strainLabel.includes('high') ||
    (Number.isFinite(todayStrain) && todayStrain >= 14) ||
    (Number.isFinite(yesterdayStrain) && yesterdayStrain >= 14)
  ) {
    const highStrainWhen = Number.isFinite(todayStrain) && todayStrain >= 14 ? 'today' : 'yesterday'
    const highStrainValue = highStrainWhen === 'today' ? todayStrain : yesterdayStrain

    candidates.push({
      id: `whoop-high-strain-${createdAt.slice(0, 10)}`,
      priority: 40,
      urgency: 2,
      title: highStrainWhen === 'today' ? 'WHOOP: High strain today' : 'WHOOP: High strain yesterday',
      summary: `WHOOP strain was high${Number.isFinite(highStrainValue) ? ` ${highStrainWhen} at ${highStrainValue}` : ''}.`,
      action: 'Use this as planning context before stacking another demanding workout or late work block.',
      details: [
        snapshot.strain?.today !== null && snapshot.strain?.today !== undefined
          ? `Today strain: ${snapshot.strain.today}`
          : '',
        snapshot.strain?.yesterday !== null && snapshot.strain?.yesterday !== undefined
          ? `Yesterday strain: ${snapshot.strain.yesterday}`
          : '',
      ],
    })
  }

  if (
    Number.isFinite(latestWorkoutStrain) && latestWorkoutStrain >= 10
  ) {
    const workoutLoadDetails = [
      Number.isFinite(latestWorkoutStrain) ? `${latestWorkoutStrain} strain` : '',
    ].filter(Boolean).join(' and ') || 'a notable workout load'

    candidates.push({
      id: `whoop-workout-load-${createdAt.slice(0, 10)}`,
      priority: 34,
      urgency: 2,
      title: 'WHOOP: Recent workout load',
      summary: `${cleanText(latestWorkout?.sportName || 'Recent workout', 60)} logged ${workoutLoadDetails}.`,
      action: 'Treat the workout load as planning context for today, not an exact calorie target.',
      details: [
        latestWorkout?.durationMinutes ? `${latestWorkout.durationMinutes} min` : '',
        latestWorkout?.kilojoule ? `${latestWorkout.kilojoule} kJ` : '',
      ],
    })
  }

  if (energyLabels.includes('high output day') && !workoutLoggedToday) {
    candidates.push({
      id: `whoop-high-output-${createdAt.slice(0, 10)}`,
      priority: 32,
      urgency: 2,
      title: 'WHOOP: High output day',
      summary: 'WHOOP energy estimates point to a higher-output day.',
      action: 'Use the energy estimate as broad planning context for workload and meals.',
      details: [
        snapshot.energy?.outputLabel ? `Label: ${snapshot.energy.outputLabel}` : '',
      ],
    })
  }

  if (readinessLabel.includes('high')) {
    candidates.push({
      id: `whoop-high-readiness-${createdAt.slice(0, 10)}`,
      priority: 22,
      urgency: 1,
      title: 'WHOOP: High readiness',
      summary: workoutLoggedToday
        ? 'WHOOP readiness is high, and a workout is already logged today, so place intensity into work only if the schedule supports it.'
        : 'WHOOP readiness is high, so use it for focused work first when deadlines or a long shift are in the plan.',
      action: workoutLoggedToday
        ? 'Avoid defaulting to another workout; use the signal for deep work or recovery-aware planning.'
        : 'Workout is optional if it does not crowd the main plan.',
      details: [
        snapshot.recovery?.statusLabel ? `Recovery: ${snapshot.recovery.statusLabel}` : '',
        snapshot.sleep?.statusLabel ? `Sleep: ${snapshot.sleep.statusLabel}` : '',
      ],
    })
  }

  return candidates
}

export function buildWhoopSuggestionCards(snapshot, now, options = {}) {
  if (snapshot.status !== 'live') {
    return []
  }

  const createdAt = new Date().toISOString()
  const workoutTrustDiagnostic = getWhoopWorkoutTrustDiagnostic(
    snapshot.workouts ?? {},
    now,
    APP_LOCAL_TIMEZONE,
  )
  const workoutPlanningContext = getWorkoutPlanningContext(options, now)
  const workoutLoggedToday = workoutTrustDiagnostic.workoutTodayDerivedFromExplicitWorkout
  const candidate = getWhoopCandidateCards(snapshot, createdAt, workoutTrustDiagnostic, workoutPlanningContext)
    .sort((left, right) => right.priority - left.priority)[0]

  if (!candidate) {
    return []
  }

  const workoutSplit = getWorkoutSplitSetting(options.settings)
  const latestWorkoutToday = snapshot.workouts?.latestWorkoutToday ?? snapshot.workouts?.latestToday ?? null
  const healthSectionsRendered = [
    'Training',
    snapshot.recovery?.statusLabel ? 'Recovery' : '',
    snapshot.strain?.statusLabel ? 'Strain' : '',
    snapshot.sleep?.statusLabel || snapshot.sleep?.durationHours ? 'Sleep' : '',
    latestWorkoutToday ? 'Latest workout' : '',
    'Today\'s use',
  ].filter(Boolean)
  const inclusionReason =
    'Included because WHOOP readiness, sleep, strain, workout, or recovery data is available today.'
  const evidenceFields = [
    snapshot.readiness?.label ? { label: 'Readiness', value: snapshot.readiness.label } : null,
    snapshot.recovery?.statusLabel ? { label: 'Recovery', value: snapshot.recovery.statusLabel } : null,
    snapshot.sleep?.statusLabel ? { label: 'Sleep', value: snapshot.sleep.statusLabel } : null,
    snapshot.strain?.statusLabel ? { label: 'Strain', value: snapshot.strain.statusLabel } : null,
    workoutLoggedToday ? { label: 'Workout today', value: 'Logged' } : null,
    workoutSplit ? { label: 'Workout split', value: workoutSplit } : null,
  ].filter(Boolean)

  return [
    buildCard({
      id: candidate.id,
      cardType: 'health',
      category: 'Health',
      decisionLabel: 'Plan around this',
      tone: 'WHOOP readiness',
      urgency: candidate.urgency,
      title: candidate.title,
      summary: candidate.summary,
      detailSections: [
        { title: 'Training', items: [workoutLoggedToday ? 'Workout logged today.' : 'No workout logged today.'] },
        snapshot.recovery?.statusLabel ? { title: 'Recovery', items: [snapshot.recovery.statusLabel] } : null,
        snapshot.strain?.statusLabel ? { title: 'Strain', items: [snapshot.strain.statusLabel] } : null,
        snapshot.sleep?.statusLabel || snapshot.sleep?.durationHours
          ? {
              title: 'Sleep',
              items: [
                snapshot.sleep?.statusLabel || '',
                formatWhoopNumber(snapshot.sleep?.durationHours, ' hr sleep'),
              ].filter(Boolean),
            }
          : null,
        latestWorkoutToday
          ? {
              title: 'Latest workout',
              items: [
                latestWorkoutToday.sportName || latestWorkoutToday.type || latestWorkoutToday.name || '',
                latestWorkoutToday.durationMinutes ? `${latestWorkoutToday.durationMinutes} min` : '',
              ].filter(Boolean),
            }
          : null,
        workoutSplit ? { title: 'Plan context', items: [`Workout split: ${workoutSplit}`] } : null,
        { title: "Today's use", items: [candidate.action] },
        { title: 'Source', items: ['WHOOP read-only OAuth snapshot'] },
      ].filter(Boolean),
      actionLabel: 'Plan intensity',
      source: 'WHOOP',
      sourceStatus: getSourceStatus(snapshot.status, 'Live read-only sync'),
      estimatedTime: workoutLoggedToday ? 'Workout logged \u00b7 recovery only' : snapshot.readiness?.label || 'Readiness',
      dueDate: null,
      createdAt,
      inclusionReason,
      evidenceFields,
      sourceMetadata: buildSourceMetadata({
        sourceType: 'whoop',
        sourceName: 'WHOOP',
        sourceDetail: 'WHOOP',
        groupName: 'Health and Readiness',
        lastRefreshedAt: getOptionTimestamp(options, snapshot.syncedAt ?? snapshot.lastSyncedAt),
        mode: snapshot.status,
        inclusionReason,
        evidenceFields,
      }, now),
      sourcePayload: {
        recovery: snapshot.recovery,
        sleep: snapshot.sleep,
        strain: snapshot.strain,
        readiness: snapshot.readiness,
        energy: snapshot.energy,
        workouts: snapshot.workouts,
        workoutTrustDiagnostic,
        workoutPlanning: workoutPlanningContext,
        healthDiagnostic: {
          workoutToday: workoutLoggedToday,
          explicitWorkoutCountToday: workoutTrustDiagnostic.rawWorkoutCountToday,
          recoveryBand: snapshot.recovery?.statusLabel ?? '',
          strainBand: snapshot.strain?.statusLabel ?? '',
          sleepIncluded: Boolean(snapshot.sleep?.statusLabel || snapshot.sleep?.durationHours),
          latestWorkoutIncluded: Boolean(latestWorkoutToday),
          renderedHealthSections: healthSectionsRendered,
        },
      },
    }),
  ]
}

function getEventDaysUntil(event, now) {
  if (!event?.start) {
    return null
  }

  const eventDate = new Date(event.start)

  if (Number.isNaN(eventDate.getTime())) {
    return null
  }

  return getDaysUntil(eventDate, now)
}

function formatDaysUntilEvent(daysUntilEvent) {
  if (daysUntilEvent === 0) {
    return 'today'
  }

  if (daysUntilEvent === 1) {
    return 'tomorrow'
  }

  return `in ${daysUntilEvent} days`
}

function cleanEventName(title) {
  return shortenTitle(
    cleanText(title)
      .replace(/\s*[-|]\s*Brown University.*$/i, '')
      .replace(/\s*\|\s*Events.*$/i, ''),
    44,
  )
}

function cleanEventDescription(value, maxLength = 180) {
  const text = cleanText(value)
    .replace(/\uFFFD/g, '')
    .replace(/\u00c3[\u0080-\u00bf]?/g, ' ')
    .replace(/\u00c2[\u0080-\u00bf]?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!text) {
    return ''
  }

  const cleanSentences = text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !/[\u00c2\u00c3]/.test(sentence))
  const description = cleanSentences.length
    ? cleanSentences.slice(0, 2).join(' ')
    : text

  return cleanText(description, maxLength)
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function textMatchesKeyword(searchText, keyword) {
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(keyword)}([^a-z0-9]|$)`, 'i').test(searchText)
}

const BROWN_EVENT_INTEREST_TERMS = [
  'engineering',
  'undergraduate research',
  'research symposium',
  'symposium',
  'technology',
  'tech',
  'computer science',
  'design',
  'entrepreneurship',
  'startup',
  'innovation',
  'career',
  'networking',
  'sustainability',
  'climate',
  'energy',
  'lecture',
  'workshop',
  'research',
  'maker',
  'robotics',
  'electrical',
  'systems',
  'ai',
  'data science',
  'campus',
  'community',
]

const BROWN_EVENT_ATHLETIC_TERMS = [
  'athletics',
  'athletic',
  'sports',
  'sport',
  'baseball',
  'basketball',
  'hockey',
  'football',
  'soccer',
  'lacrosse',
  'tennis',
  'track',
  'softball',
  'volleyball',
  'wrestling',
  'crew',
  'rowing',
  'swimming',
  'diving',
  'golf',
  'rugby',
  'squash',
  'water polo',
  'game',
  'match',
  'meet',
  'tournament',
  'brown bears',
]
const BROWN_EVENT_PRIORITY_TERMS = BROWN_EVENT_INTEREST_TERMS.filter(
  (term) => !['campus', 'community'].includes(term),
)
const BROWN_EVENT_STRONG_TERM_SCORES = new Map([
  ['undergraduate research', 12],
  ['research symposium', 12],
  ['engineering', 10],
  ['symposium', 8],
  ['computer science', 8],
  ['technology', 7],
  ['innovation', 7],
  ['research', 7],
  ['robotics', 7],
  ['design', 6],
  ['entrepreneurship', 6],
  ['startup', 6],
  ['sustainability', 6],
  ['career', 6],
  ['networking', 6],
  ['workshop', 6],
  ['climate', 6],
  ['energy', 6],
  ['maker', 6],
  ['electrical', 6],
  ['systems', 5],
  ['lecture', 5],
  ['tech', 5],
  ['ai', 5],
  ['data science', 5],
])

function getBrownEventSearchText(event) {
  return [
    event.category,
    event.title,
    event.description,
    event.location,
    ...(event.relevanceReasons ?? []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function getBrownEventInterestTerms(settings) {
  const interestText = getSettingsValue(
    settings,
    (settingName) =>
      settingName.includes('event') ||
      settingName.includes('campus') ||
      settingName.includes('interest'),
  )

  return cleanText(interestText)
    .split(/[,;/\n]+/)
    .map((term) => term.trim().toLowerCase())
    .filter(Boolean)
}

function isAthleticBrownEvent(event) {
  const searchText = getBrownEventSearchText(event)

  return (
    String(event.category ?? '').toLowerCase().includes('athletic') ||
    BROWN_EVENT_ATHLETIC_TERMS.some((term) => textMatchesKeyword(searchText, term))
  )
}

function isInterestBrownEvent(event, terms = BROWN_EVENT_INTEREST_TERMS) {
  const searchText = getBrownEventSearchText(event)

  return terms.some((term) => textMatchesKeyword(searchText, term))
}

function isPriorityInterestBrownEvent(event, terms = BROWN_EVENT_PRIORITY_TERMS) {
  if (isAthleticBrownEvent(event)) {
    return false
  }

  return isInterestBrownEvent(event, terms)
}

function getBrownEventInterestScore(event, terms = BROWN_EVENT_INTEREST_TERMS) {
  const searchText = getBrownEventSearchText(event)

  return terms.reduce((score, term) => {
    if (!textMatchesKeyword(searchText, term)) {
      return score
    }

    return score + (BROWN_EVENT_STRONG_TERM_SCORES.get(term) ?? 2)
  }, 0)
}

function getBrownEventSelectionScore(
  event,
  scoringTerms = BROWN_EVENT_INTEREST_TERMS,
  priorityTerms = BROWN_EVENT_PRIORITY_TERMS,
) {
  const interestScore = getBrownEventInterestScore(event, scoringTerms)
  const priorityBoost = isPriorityInterestBrownEvent(event, priorityTerms) ? 20 : 0

  return (Number(event.relevanceScore) || 0) + interestScore + priorityBoost
}

export function getBrownEventSuppressionReason(event, settings = null) {
  const searchText = getBrownEventSearchText(event)
  const explicitInterestTerms = getBrownEventInterestTerms(settings)
  const interestTerms = [...new Set([...explicitInterestTerms, ...BROWN_EVENT_INTEREST_TERMS])]
  const priorityTerms = [...new Set([...explicitInterestTerms, ...BROWN_EVENT_PRIORITY_TERMS])]
  const relevanceScore = Number(event.relevanceScore) || 0
  const interestScore = getBrownEventInterestScore(event, interestTerms)

  if (/online and professional master'?s programs/.test(searchText)) {
    return 'Suppressed because it is Online and Professional Masters registration noise for an incoming undergraduate.'
  }

  if (event.isAllDay && relevanceScore <= 0 && interestScore <= 0) {
    return 'Suppressed because all-day campus-feed items are context only without relevance or actionability.'
  }

  if (
    relevanceScore <= 0 &&
    interestScore <= 0 &&
    !isAthleticBrownEvent(event) &&
    !isPriorityInterestBrownEvent(event, priorityTerms)
  ) {
    return 'Suppressed because this Brown event has no strong relevance, interest, or actionable fit signal.'
  }

  return ''
}

function pickUnchosenEvent(events, chosenEvents) {
  const chosenIds = new Set(chosenEvents.map((event) => event.id))

  return events.find((event) => !chosenIds.has(event.id)) ?? null
}

function chooseBalancedBrownEvents(sortedEvents, settings) {
  const explicitInterestTerms = getBrownEventInterestTerms(settings)
  const interestTerms = [...new Set([...explicitInterestTerms, ...BROWN_EVENT_INTEREST_TERMS])]
  const priorityTerms = [...new Set([...explicitInterestTerms, ...BROWN_EVENT_PRIORITY_TERMS])]
  const rankedEvents = [...sortedEvents]
    .filter((event) => !getBrownEventSuppressionReason(event, settings))
    .sort((left, right) => {
      const leftScore = getBrownEventSelectionScore(left, interestTerms, priorityTerms)
      const rightScore = getBrownEventSelectionScore(right, interestTerms, priorityTerms)

      if (rightScore !== leftScore) {
        return rightScore - leftScore
      }

      return new Date(left.start).getTime() - new Date(right.start).getTime()
    })
  const chosenEvents = []
  const interestEvent = pickUnchosenEvent(
    rankedEvents.filter((event) => isPriorityInterestBrownEvent(event, priorityTerms)),
    chosenEvents,
  )

  if (interestEvent) {
    chosenEvents.push(interestEvent)
  }

  const athleticEvent = pickUnchosenEvent(
    rankedEvents.filter((event) => isAthleticBrownEvent(event)),
    chosenEvents,
  )

  if (athleticEvent) {
    chosenEvents.push(athleticEvent)
  }

  while (chosenEvents.length < 3) {
    const fallbackEvent = pickUnchosenEvent(rankedEvents, chosenEvents)

    if (!fallbackEvent) {
      break
    }

    chosenEvents.push(fallbackEvent)
  }

  return chosenEvents
}

export function buildBrownEventsSuggestionCards(snapshot, now, options = {}) {
  if (snapshot.status !== 'live') {
    return []
  }

  const events = Array.isArray(snapshot.events) ? snapshot.events : []
  const sourceStatus = getSourceStatus(snapshot.status, 'Live public events feed')
  const createdAt = new Date().toISOString()
  const metadataOptions = { ...options, mode: snapshot.status }
  const sourceScopeIssue = snapshot.summary?.sourceIssue || ''
  const sortedEvents = events
    .filter((event) => getEventDaysUntil(event, now) !== null)
    .sort((left, right) => {
      if (right.relevanceScore !== left.relevanceScore) {
        return right.relevanceScore - left.relevanceScore
      }

      return new Date(left.start).getTime() - new Date(right.start).getTime()
    })
  const chosenEvents = chooseBalancedBrownEvents(sortedEvents, options.settings)

  const issueCard = sourceScopeIssue
    ? buildCard({
        id: `brown-events-source-scope-${createdAt.slice(0, 10)}`,
        cardType: 'data_issue',
        category: 'Campus',
        tone: 'Event source scope',
      urgency: 2,
      title: 'Brown Events source looks athletics-heavy',
      summary: 'The current Brown Events feed returned an athletic-heavy mix, so Northline may not be able to show the campus variety you expect from this source yet.',
        detailSections: [
          { title: 'Why flagged', items: [sourceScopeIssue] },
          {
            title: 'Key details',
            items: [
              `Window events: ${snapshot.summary?.windowEvents ?? 0}`,
              `Athletic events: ${snapshot.summary?.athleticEvents ?? 0}`,
              `Non-athletic events: ${snapshot.summary?.nonAthleticWindowEvents ?? 0}`,
            ],
          },
          { title: 'Suggested action', items: ['Point BROWN_EVENTS_SOURCE_URL at a broader public Events@Brown calendar feed.'] },
          { title: 'Source', items: ['Brown Events public feed'] },
        ],
        actionLabel: 'Check Brown Events source',
        source: 'Brown Events',
        sourceStatus,
        estimatedTime: 'Source check',
        dueDate: now.toISOString(),
        createdAt,
        inclusionReason: sourceScopeIssue,
        evidenceFields: [
          { label: 'Source scope', value: snapshot.summary?.sourceScope ?? 'athletics-heavy' },
          { label: 'Window events', value: snapshot.summary?.windowEvents ?? 0 },
          { label: 'Non-athletic events', value: snapshot.summary?.nonAthleticWindowEvents ?? 0 },
        ],
        sourceMetadata: buildSourceMetadata({
          sourceType: 'brown_events',
          sourceName: 'Brown Events',
          sourceDetail: 'Brown Events',
          groupName: 'Events',
          lastRefreshedAt: getOptionTimestamp(metadataOptions, snapshot.syncedAt),
          mode: snapshot.status,
          sourceHealth: 'warning',
          inclusionReason: sourceScopeIssue,
          evidenceFields: [
            { label: 'Source scope', value: snapshot.summary?.sourceScope ?? 'athletics-heavy' },
            { label: 'Window events', value: snapshot.summary?.windowEvents ?? 0 },
            { label: 'Non-athletic events', value: snapshot.summary?.nonAthleticWindowEvents ?? 0 },
          ],
        }, now),
      })
    : null

  const eventCards = chosenEvents.map((event) => {
    const daysUntilEvent = getEventDaysUntil(event, now)
    const eventName = cleanEventName(event.title)
    const eventWhenLabel = daysUntilEvent === 0
      ? 'Today'
      : daysUntilEvent === 1
        ? 'Tomorrow'
        : event.start
          ? formatDate(event.start)
          : ''
    const eventTimeLabel = event.start ? formatRange(event.start, event.end) : ''
    const relevanceReasons = (event.relevanceReasons ?? []).slice(0, 3)
    const description = cleanEventDescription(event.description, 180)
    const inclusionReason = relevanceReasons.length
      ? `Included because this Brown event matches ${relevanceReasons.join(', ')}.`
      : 'Included because this Brown event is upcoming and relevant to the current event filters.'
    const evidenceFields = [
      event.start ? { label: 'When', value: `${formatDate(event.start)} ${formatRange(event.start, event.end)}` } : null,
      event.location ? { label: 'Location', value: cleanText(event.location, 90) } : null,
      event.category ? { label: 'Category', value: event.category } : null,
      relevanceReasons.length ? { label: 'Matches', value: relevanceReasons.join(', ') } : null,
    ].filter(Boolean)

    return buildCard({
      id: `brown-event-${event.id}`,
      cardType: 'brown_event',
      category: 'Campus',
      tone: 'Campus event',
      urgency: daysUntilEvent <= 2 ? 2 : 1,
      title: eventName,
      summary: joinFragments([
        [eventWhenLabel, eventTimeLabel].filter(Boolean).join(' '),
        event.location ? cleanText(event.location, 70) : '',
      ]) || formatDaysUntilEvent(daysUntilEvent),
      detailSections: [
        {
          title: 'When',
          items: [event.start ? `${formatDate(event.start)} ${formatRange(event.start, event.end)}` : ''],
        },
        event.location
          ? {
              title: 'Location',
              items: [cleanText(event.location, 90)],
            }
          : null,
        {
          title: "Why it's here",
          items: [
            relevanceReasons.length
              ? `Matches ${relevanceReasons.join(', ')}`
              : `Category: ${event.category || 'Campus'}`,
          ],
        },
        description ? { title: 'Summary', items: [description] } : null,
        { title: 'Action', items: ['Open event'] },
        { title: 'Source', items: ['Brown Events public feed'] },
      ].filter(Boolean),
      actionLabel: 'Open event',
      source: 'Brown Events',
      sourceStatus,
      estimatedTime: '10 min review',
      dueDate: event.start,
      createdAt,
      sourceUrl: event.url ?? null,
      inclusionReason,
      evidenceFields,
      sourceMetadata: buildSourceMetadata({
        sourceType: 'brown_events',
        sourceName: 'Brown Events',
        sourceDetail: 'Brown Events',
        groupName: 'Events',
        lastRefreshedAt: getOptionTimestamp(metadataOptions, snapshot.syncedAt),
        mode: snapshot.status,
        sourceUrl: event.url ?? null,
        inclusionReason,
        evidenceFields,
      }, now),
      sourcePayload: {
        eventId: event.id,
        start: event.start,
        end: event.end,
        url: event.url ?? null,
      },
    })
  })

  return [issueCard, ...eventCards].filter(Boolean)
}

const HALL_ALIASES = {
  'sharpe refectory': 'Ratty',
  ratty: 'Ratty',
  'verney-woolley': 'V-Dub',
  'verney woolley': 'V-Dub',
  'v-dub': 'V-Dub',
  vdub: 'V-Dub',
  "josiah's": "Jo\u2019s",
  'josiah\u2019s': "Jo\u2019s",
  josiahs: "Jo\u2019s",
  "jo's": "Jo\u2019s",
  'jo\u2019s': "Jo\u2019s",
  'andrews commons': 'Andrews',
  andrews: 'Andrews',
  'ivy room': 'Ivy',
  ivy: 'Ivy',
}

const MEAL_HALLS = {
  Lunch: ['Ratty', 'V-Dub', 'Ivy', 'Andrews'],
  Dinner: ['Ratty', 'V-Dub', 'Andrews', "Jo\u2019s"],
}

const HALL_EXCLUDE_TERMS = {
  Andrews: ['deli andrews', 'sandwich bar', 'salad bar', 'condiment', 'pizza'],
  Ratty: ['salad bar', 'kosher-dairy', 'kosher-meat', 'pasta', 'pizza', 'allergen aware', 'deli', 'special'],
  Ivy: ['grab and go', 'smoothie', 'deli'],
  'V-Dub': ['salad bar', 'deli', 'waffles', 'condiment', 'accompaniments'],
  "Jo\u2019s": ['salad bar', 'sweets', 'milkshake', 'panini', 'condiment'],
}

const GENERIC_DINING_EXCLUDES = [
  'beverage',
  'dessert',
  'bakery',
  'fruit',
  'cereal',
  'yogurt bar',
  'toast',
  'bagel',
  'sauce',
  'toppings',
  'all day',
  'grab & go',
  'grab and go',
]

function normalizeDiningHallAlias(value) {
  const normalized = cleanText(value).toLowerCase()

  return HALL_ALIASES[normalized] ?? cleanText(value)
}

function splitSettingsList(value) {
  return cleanText(value)
    .split(/[,;/\n]+/)
    .map((item) => normalizeDiningHallAlias(item))
    .filter(Boolean)
}

function getSettingsList(settings, matcher) {
  const rows = Array.isArray(settings) ? settings : []

  return rows.flatMap((row) => {
    const settingName = cleanText(row.setting).toLowerCase()

    if (!matcher(settingName)) {
      return []
    }

    return splitSettingsList([row.value, row.notes].filter(Boolean).join(','))
  })
}

function uniqueDiningHalls(halls) {
  return [...new Set(halls.filter(Boolean))]
}

function getDiningHallPreferences(settings) {
  const lunchHalls = getSettingsList(
    settings,
    (settingName) => settingName.includes('lunch') && settingName.includes('hall'),
  )
  const diningHalls = getSettingsList(
    settings,
    (settingName) =>
      (settingName.includes('dining') || settingName.includes('dinner')) &&
      settingName.includes('hall'),
  )

  return {
    Lunch: uniqueDiningHalls(lunchHalls),
    Dinner: uniqueDiningHalls(diningHalls),
  }
}

function orderDiningHallsForMeal(targetMeal, preferences) {
  return uniqueDiningHalls([
    ...(preferences?.[targetMeal] ?? []),
    ...MEAL_HALLS[targetMeal],
  ])
}

function isMealName(meal, targetMeal) {
  return cleanText(meal.meal).toLowerCase().includes(targetMeal.toLowerCase())
}

function getTodayDiningMeals(meals, now) {
  return meals.filter((meal) => {
    if (!meal.date) {
      return false
    }

    const mealDate = new Date(meal.date)

    return !Number.isNaN(mealDate.getTime()) && isSameLocalDay(mealDate, now)
  })
}

function diningTextIncludes(text, terms) {
  const normalizedText = cleanText(text).toLowerCase()

  return terms.some((term) => normalizedText.includes(term))
}

function isExcludedDiningItem(alias, item) {
  const station = item.station || ''
  const itemText = item.item || item
  const excludedTerms = [...(HALL_EXCLUDE_TERMS[alias] ?? []), ...GENERIC_DINING_EXCLUDES]

  return diningTextIncludes(station, excludedTerms) || diningTextIncludes(itemText, GENERIC_DINING_EXCLUDES)
}

function getMealItemDetails(meal) {
  if (Array.isArray(meal.itemDetails) && meal.itemDetails.length > 0) {
    return meal.itemDetails
      .map((item) => ({
        item: cleanText(item.item ?? item.name ?? item.title),
        station: cleanText(item.station),
      }))
      .filter((item) => item.item)
  }

  return (Array.isArray(meal.items) ? meal.items : []).map((item) => ({
    item: cleanText(item),
    station: '',
  }))
}

function extractMainOptions(meal, alias) {
  const seenItems = new Set()
  const options = getMealItemDetails(meal)
    .filter((item) => !isExcludedDiningItem(alias, item))
    .filter((item) => {
      const key = item.item.toLowerCase()

      if (seenItems.has(key)) {
        return false
      }

      seenItems.add(key)
      return true
    })
    .slice(0, 5)

  return options.length
    ? options
    : [{ item: 'No clear main option found', station: '' }]
}

function buildDiningMealCard(targetMeal, todayMeals, sourceStatus, createdAt, options = {}) {
  const halls = orderDiningHallsForMeal(targetMeal, options.preferences)
  const hallSummaries = halls
    .map((alias) => {
      const meal = todayMeals.find(
        (candidate) => normalizeDiningHallAlias(candidate.diningHall) === alias && isMealName(candidate, targetMeal),
      )

      if (!meal) {
        return null
      }

      return {
        hall: alias,
        meal: targetMeal,
        options: extractMainOptions(meal, alias),
        sourceMealId: meal.id,
      }
    })
    .filter(Boolean)

  if (!hallSummaries.length) {
    return null
  }

  const hallNames = hallSummaries.map((hall) => hall.hall).join(', ')
  const preferredHalls = options.preferences?.[targetMeal] ?? []
  const usedPreferredHalls = hallSummaries
    .map((hall) => hall.hall)
    .filter((hall) => preferredHalls.includes(hall))
  const inclusionReason =
    `Included because dining data is available for today's ${targetMeal.toLowerCase()}.`
  const optionNames = hallSummaries.flatMap((hall) => hall.options.map((option) => option.item))
  const hasVegetarianOption = optionNames.some((item) =>
    /\b(vegan|vegetarian|tofu|lentil|bean|chickpea|vegetable|salad)\b/i.test(item),
  )
  const hasProteinOption = optionNames.some((item) =>
    /\b(chicken|beef|pork|turkey|fish|salmon|egg|tofu|bean|lentil|chickpea)\b/i.test(item),
  )
  const diningNotes = [
    hasProteinOption ? 'Protein options available' : '',
    hasVegetarianOption ? 'Vegetarian option available' : '',
  ].filter(Boolean)
  const evidenceFields = [
    { label: 'Meal', value: targetMeal },
    { label: 'Halls', value: hallNames },
    usedPreferredHalls.length
      ? { label: 'Preferred halls first', value: usedPreferredHalls.join(', ') }
      : null,
  ].filter(Boolean)

  return buildCard({
    id: `brown-dining-${targetMeal.toLowerCase()}-${createdAt.slice(0, 10)}`,
    cardType: 'dining',
    category: 'Food',
    tone: 'Dining menu',
    urgency: 1,
    title: `${hallSummaries[0].hall} ${targetMeal.toLowerCase()}`,
    summary: 'Main options available.',
    detailSections: [
      {
        title: 'Options',
        items: hallSummaries.flatMap((hall) =>
          hall.options.map((option) =>
            option.station ? `${hall.hall}: ${option.item} (${option.station})` : `${hall.hall}: ${option.item}`,
          ),
        ),
      },
      diningNotes.length ? { title: 'Notes', items: diningNotes } : null,
      { title: 'Source', items: ['Brown Dining public menu source'] },
    ].filter(Boolean),
    actionLabel: 'Review menu',
    source: 'Brown Dining',
    sourceStatus,
    estimatedTime: 'Main options available',
    dueDate: null,
    createdAt,
    inclusionReason,
    evidenceFields,
    sourceMetadata: buildSourceMetadata({
      sourceType: 'brown_dining',
      sourceName: 'Brown Dining',
      sourceDetail: 'Brown Dining',
      groupName: 'Dining',
      lastRefreshedAt: getOptionTimestamp(options, options.syncedAt),
      mode: options.mode ?? 'live',
      inclusionReason,
      evidenceFields,
    }, new Date(createdAt)),
    sourcePayload: {
      meal: targetMeal,
      halls: hallSummaries.map((hall) => ({
        hall: hall.hall,
        meal: hall.meal,
        mainOptions: hall.options.map((option) => option.item),
        stations: [...new Set(hall.options.map((option) => option.station).filter(Boolean))],
        sourceMealId: hall.sourceMealId,
      })),
    },
  })
}

export function buildBrownDiningSuggestionCards(snapshot, now, options = {}) {
  if (snapshot.status !== 'live') {
    return []
  }

  const meals = Array.isArray(snapshot.meals) ? snapshot.meals : []
  const todayMeals = getTodayDiningMeals(meals, now)
  const sourceStatus = getSourceStatus(snapshot.status, 'Live public menu source')
  const createdAt = new Date().toISOString()
  const diningOptions = {
    ...options,
    mode: snapshot.status,
    syncedAt: getOptionTimestamp(options, snapshot.syncedAt),
    preferences: getDiningHallPreferences(options.settings),
  }

  return [
    buildDiningMealCard('Lunch', todayMeals, sourceStatus, createdAt, diningOptions),
    buildDiningMealCard('Dinner', todayMeals, sourceStatus, createdAt, diningOptions),
  ].filter(Boolean)
}
