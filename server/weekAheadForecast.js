import { gatherBriefingSourceSnapshots } from './dailyBriefing.js'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const WEEK_LOOKAHEAD_DAYS = 7
const WEEK_FORECAST_CONTEXT_CHAR_BUDGET = 7600
const WEEK_FORECAST_MAX_OUTPUT_TOKENS = 7000
const DEFAULT_OPENAI_WEEK_FORECAST_MODEL = 'gpt-5-mini'
const DEFAULT_OPENAI_WEEK_FORECAST_REASONING_LEVEL = 'low'
const MAX_OPENAI_ERROR_MESSAGE_LENGTH = 240
const MAX_FEEDBACK_SUMMARY_CHARS = 700
const MAX_AI_PREFERENCE_SUMMARY_CHARS = 1000
const MAX_MANUAL_READINESS_CHARS = 420
const WEEK_FORECAST_SOURCE = 'Week Ahead Forecast'
const WEEK_FORECAST_CATEGORY = 'Weekly Forecast'
const REQUIRED_WEEK_CARD_TYPES = [
  'week_shape',
  'top_priorities',
  'deadline_risk_radar',
  'project_study_plan',
  'what_can_wait',
]
const WEEK_CARD_TYPE_LABELS = {
  week_shape: 'Week Shape',
  top_priorities: 'Top Priorities',
  deadline_risk_radar: 'Deadline/Risk Radar',
  project_study_plan: 'Project/Study Plan',
  what_can_wait: 'What Can Wait',
  best_focus_windows: 'Best Focus Windows',
  admin_application_followups: 'Admin/Application Follow-ups',
  events_worth_considering: 'Events Worth Considering',
  weather_logistics: 'Weather/Logistics',
  recovery_training_caution: 'Recovery/Training Caution',
  data_quality_issues: 'Data Quality Issues',
  one_first_step: 'One First Step',
}

function startOfLocalDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addDays(date, days) {
  const nextDate = new Date(date)
  nextDate.setDate(nextDate.getDate() + days)
  return nextDate
}

function parseDate(value) {
  if (!value) {
    return null
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }

  const normalizedValue = String(value).trim()
  const dateOnlyMatch = normalizedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/)

  if (dateOnlyMatch) {
    return new Date(
      Number(dateOnlyMatch[1]),
      Number(dateOnlyMatch[2]) - 1,
      Number(dateOnlyMatch[3]),
    )
  }

  const parsedDate = new Date(normalizedValue)

  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate
}

function getDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function getDaysUntil(value, now) {
  const date = parseDate(value)

  if (!date) {
    return null
  }

  return Math.ceil(
    (startOfLocalDay(date).getTime() - startOfLocalDay(now).getTime()) / DAY_IN_MS,
  )
}

function isWithinWeek(value, now, { includeOverdue = false } = {}) {
  const daysUntil = getDaysUntil(value, now)

  if (daysUntil === null) {
    return false
  }

  return includeOverdue
    ? daysUntil <= WEEK_LOOKAHEAD_DAYS
    : daysUntil >= 0 && daysUntil <= WEEK_LOOKAHEAD_DAYS
}

function isSameLocalDay(value, date) {
  const parsedDate = parseDate(value)

  if (!parsedDate) {
    return false
  }

  return startOfLocalDay(parsedDate).getTime() === startOfLocalDay(date).getTime()
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value))
}

function toSingleLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function truncateText(value, maxLength = 220) {
  const normalizedValue = toSingleLine(value)

  if (normalizedValue.length <= maxLength) {
    return normalizedValue
  }

  return `${normalizedValue.slice(0, maxLength - 3).trimEnd()}...`
}

function normalizeOptionalText(value, maxLength = 220) {
  const normalizedValue = truncateText(value, maxLength)
  return normalizedValue || null
}

function normalizeStringList(value, maxItems = 5, maxItemLength = 80) {
  if (!Array.isArray(value)) {
    return []
  }

  return [...new Set(value.map((item) => normalizeOptionalText(item, maxItemLength)).filter(Boolean))]
    .slice(0, maxItems)
}

function truncateCardText(value, maxLength = 220) {
  if (value.length <= maxLength) {
    return value
  }

  return `${value.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`
}

function stripBulletPrefix(value) {
  return String(value ?? '')
    .replace(/^\s*(?:[-*]|\u2022|\d+[.)])\s+/, '')
    .trim()
}

function normalizeBulletList(value, maxItems = 5, maxItemLength = 160) {
  const values = Array.isArray(value) ? value : value ? [value] : []
  const items = values.flatMap((item) => {
    if (Array.isArray(item)) {
      return normalizeBulletList(item, maxItems, maxItemLength)
    }

    return String(item ?? '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map(stripBulletPrefix)
      .filter(Boolean)
  })

  return [...new Set(items.map((item) => truncateCardText(item.replace(/\s+/g, ' ').trim(), maxItemLength)).filter(Boolean))]
    .slice(0, maxItems)
}

function normalizeCardText(value, maxLength = 220) {
  if (Array.isArray(value)) {
    const bullets = normalizeBulletList(value, 8, Math.min(220, maxLength))

    return bullets.length ? bullets.join('\n') : null
  }

  const normalizedValue = String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return normalizedValue ? truncateCardText(normalizedValue, maxLength) : null
}

function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/&amp;/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72)
}

function normalizeUrgency(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return clamp(Math.round(value), 1, 5)
  }

  const numericValue = Number(value)

  if (Number.isFinite(numericValue)) {
    return clamp(Math.round(numericValue), 1, 5)
  }

  const searchText = String(value ?? '').toLowerCase()

  if (searchText.includes('urgent') || searchText.includes('overdue') || searchText.includes('critical')) {
    return 5
  }

  if (searchText.includes('important') || searchText.includes('high')) {
    return 4
  }

  if (searchText.includes('soon') || searchText.includes('active')) {
    return 3
  }

  if (searchText.includes('optional') || searchText.includes('background') || searchText.includes('low')) {
    return 1
  }

  return 2
}

function getPriorityValue(row) {
  return typeof row?.priorityValue === 'number' ? row.priorityValue : Number(row?.priority) || 1
}

function isOpenStatus(status) {
  const normalizedStatus = String(status ?? '').toLowerCase()

  return !['done', 'complete', 'completed', 'submitted', 'closed', 'archived'].some((closedStatus) =>
    normalizedStatus.includes(closedStatus),
  )
}

function isActiveProjectStatus(status) {
  const normalizedStatus = String(status ?? '').toLowerCase()

  return ['active', 'in progress', 'current', 'ongoing', 'working'].some((activeStatus) =>
    normalizedStatus.includes(activeStatus),
  )
}

function isCheckedValue(value) {
  if (value === true) {
    return true
  }

  if (value === false) {
    return false
  }

  return ['1', 'checked', 'true', 'x', 'yes'].includes(String(value ?? '').trim().toLowerCase())
}

function sortByDate(left, right) {
  return (parseDate(left.start ?? left.dueDate ?? left.deadline ?? left.reviewDate ?? left.date)?.getTime() ?? Infinity) -
    (parseDate(right.start ?? right.dueDate ?? right.deadline ?? right.reviewDate ?? right.date)?.getTime() ?? Infinity)
}

function sortByDateThenPriority(left, right) {
  const leftDate = parseDate(left.dueDate ?? left.deadline ?? left.reviewDate ?? left.date)?.getTime() ?? Infinity
  const rightDate = parseDate(right.dueDate ?? right.deadline ?? right.reviewDate ?? right.date)?.getTime() ?? Infinity

  if (leftDate !== rightDate) {
    return leftDate - rightDate
  }

  return (right.priority ?? 0) - (left.priority ?? 0)
}

function compactFeedbackSummary(value) {
  return normalizeOptionalText(value, MAX_FEEDBACK_SUMMARY_CHARS)
}

function compactAiPreferenceSummary(value) {
  return normalizeOptionalText(value, MAX_AI_PREFERENCE_SUMMARY_CHARS)
}

function compactManualReadiness(value) {
  return normalizeOptionalText(value, MAX_MANUAL_READINESS_CHARS)
}

function getEnvString(name, fallbackValue) {
  const rawValue = process.env[name]

  if (typeof rawValue !== 'string') {
    return fallbackValue
  }

  const normalizedValue = rawValue.trim()

  return normalizedValue || fallbackValue
}

function isEnvFlagEnabled(name) {
  const value = getEnvString(name, '')
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase())
}

function sanitizeSensitiveErrorText(value) {
  return String(value ?? '')
    .replace(/\bsk-[a-zA-Z0-9_-]+\b/g, '[redacted-api-key]')
    .replace(/\bproj_[a-zA-Z0-9]+\b/g, '[redacted-project]')
}

function truncateForError(value, maxLength = MAX_OPENAI_ERROR_MESSAGE_LENGTH) {
  const normalizedValue = toSingleLine(sanitizeSensitiveErrorText(value))

  if (normalizedValue.length <= maxLength) {
    return normalizedValue
  }

  return `${normalizedValue.slice(0, maxLength - 3).trimEnd()}...`
}

function getEventDurationMinutes(event) {
  if (event?.isAllDay) {
    return 0
  }

  const start = parseDate(event?.start)
  const end = parseDate(event?.end)

  if (!start || !end) {
    return 0
  }

  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000))
}

function isImportantCalendarEvent(event) {
  const searchText = [
    event?.title,
    event?.description,
    event?.location,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  return [
    'exam',
    'quiz',
    'interview',
    'presentation',
    'deadline',
    'office hours',
    'advisor',
    'lab',
    'review',
    'flight',
    'doctor',
    'appointment',
    'meeting',
    'class',
  ].some((word) => searchText.includes(word)) || getEventDurationMinutes(event) >= 120
}

function compactCalendarEvent(event) {
  return {
    title: normalizeOptionalText(event.title, 100),
    start: normalizeOptionalText(event.start, 40),
    end: normalizeOptionalText(event.end, 40),
    location: normalizeOptionalText(event.location, 80),
    isAllDay: Boolean(event.isAllDay),
    durationMinutes: getEventDurationMinutes(event),
  }
}

function compactWeeklyCalendar(snapshot = {}, now = new Date()) {
  const events = Array.isArray(snapshot.events) ? snapshot.events : []
  const freeBlocksToday = Array.isArray(snapshot.freeBlocksToday) ? snapshot.freeBlocksToday : []
  const windowEvents = events
    .filter((event) => isWithinWeek(event.start, now))
    .sort(sortByDate)
  const days = Array.from({ length: WEEK_LOOKAHEAD_DAYS + 1 }, (_, index) => {
    const date = addDays(startOfLocalDay(now), index)
    const dayEvents = windowEvents.filter((event) => isSameLocalDay(event.start, date))
    const busyMinutes = dayEvents.reduce((total, event) => total + getEventDurationMinutes(event), 0)

    return {
      date: getDateKey(date),
      weekday: new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(date),
      eventCount: dayEvents.length,
      timedEventCount: dayEvents.filter((event) => !event.isAllDay).length,
      allDayCount: dayEvents.filter((event) => event.isAllDay).length,
      busyMinutes,
      calendarEvents: dayEvents.map(compactCalendarEvent),
      importantEvents: dayEvents.filter(isImportantCalendarEvent).slice(0, 3).map(compactCalendarEvent),
      shape:
        busyMinutes >= 360 || dayEvents.length >= 4
          ? 'dense'
          : busyMinutes <= 120 && dayEvents.length <= 1
            ? 'open'
            : 'moderate',
    }
  })
  const majorFixedEvents = windowEvents
    .filter(isImportantCalendarEvent)
    .slice(0, 8)
    .map(compactCalendarEvent)

  return {
    status: snapshot.mode ?? 'not_connected',
    eventCount: windowEvents.length,
    days,
    denseDays: days.filter((day) => day.shape === 'dense').slice(0, 4),
    openishDays: days.filter((day) => day.shape === 'open').slice(0, 4),
    majorFixedEvents,
    nextEvent: snapshot.summary?.nextEvent
      ? compactCalendarEvent(snapshot.summary.nextEvent)
      : null,
    openBlocksToday: freeBlocksToday
      .slice()
      .sort((left, right) => (right.durationMinutes ?? 0) - (left.durationMinutes ?? 0))
      .slice(0, 4)
      .map((block) => ({
        label: normalizeOptionalText(block.label, 80),
        start: normalizeOptionalText(block.start, 40),
        end: normalizeOptionalText(block.end, 40),
        durationMinutes: block.durationMinutes ?? null,
        recommendedUse: normalizeOptionalText(block.recommendedUse, 80),
      })),
  }
}

function compactAssignment(assignment, now) {
  const daysUntilDue = getDaysUntil(assignment.dueDate, now)

  return {
    assignment: normalizeOptionalText(assignment.assignment, 110),
    course: normalizeOptionalText(assignment.course, 50),
    status: normalizeOptionalText(assignment.status, 50),
    dueDate: normalizeOptionalText(assignment.dueDate, 40),
    daysUntilDue,
    priority: getPriorityValue(assignment),
    type: normalizeOptionalText(assignment.type, 50),
    estimatedTime: normalizeOptionalText(assignment.estimatedTimeCommitment, 50),
    note: normalizeOptionalText(assignment.notes, 110),
  }
}

function compactExam(exam, now) {
  const date = exam.date ?? exam.examDate ?? exam.dueDate ?? null
  const daysUntilExam = getDaysUntil(date, now)

  return {
    exam: normalizeOptionalText(exam.title ?? exam.exam ?? exam.name, 110),
    course: normalizeOptionalText(exam.course, 50),
    type: normalizeOptionalText(exam.type, 50),
    date: normalizeOptionalText(date, 40),
    daysUntilExam,
    status: normalizeOptionalText(exam.status, 50) ?? 'Unknown',
    priority: getPriorityValue(exam),
    location: normalizeOptionalText(exam.location, 80),
    topics: normalizeOptionalText(exam.topics, 120),
    note: normalizeOptionalText(exam.notes, 110),
  }
}

function compactTopic(topic, now) {
  return {
    topic: normalizeOptionalText(topic.topic, 100),
    course: normalizeOptionalText(topic.course, 50),
    level: normalizeOptionalText(topic.level ?? topic.understanding ?? topic.mastery, 50),
    learnedDate: normalizeOptionalText(topic.learnedDate, 40),
    reviewDate: normalizeOptionalText(topic.reviewDate, 40),
    daysUntilReview: getDaysUntil(topic.reviewDate, now),
    priority: getPriorityValue(topic),
    obsidian: isCheckedValue(topic.obsidian),
    note: normalizeOptionalText(topic.notes, 100),
  }
}

function compactProject(project, now) {
  const deadline = project.deadline || null
  const lastWorkDate = parseDate(project.lastWork)
  const daysSinceWork = lastWorkDate
    ? Math.max(0, Math.floor((startOfLocalDay(now).getTime() - startOfLocalDay(lastWorkDate).getTime()) / DAY_IN_MS))
    : null

  return {
    project: normalizeOptionalText(project.project, 100),
    category: normalizeOptionalText(project.category, 50),
    status: normalizeOptionalText(project.status, 50),
    priority: getPriorityValue(project),
    hoursPerWeek: normalizeOptionalText(project.hoursPerWeek, 40),
    deadline: normalizeOptionalText(deadline, 40),
    daysUntilDeadline: getDaysUntil(deadline, now),
    lastWork: normalizeOptionalText(project.lastWork, 40),
    daysSinceWork,
    nextStep: normalizeOptionalText(project.nextStep, 120),
    note: normalizeOptionalText(project.notes, 110),
  }
}

function compactAdminItem(item, now) {
  return {
    item: normalizeOptionalText(item.item, 110),
    area: normalizeOptionalText(item.area, 50),
    deadline: normalizeOptionalText(item.deadline, 40),
    daysUntilDeadline: getDaysUntil(item.deadline, now),
    status: normalizeOptionalText(item.status, 50),
    priority: getPriorityValue(item),
    waitingOn: normalizeOptionalText(item.waitingOn, 90),
    note: normalizeOptionalText(item.notes, 100),
  }
}

function compactApplication(application, now) {
  return {
    company: normalizeOptionalText(application.company, 80),
    position: normalizeOptionalText(application.position, 90),
    deadline: normalizeOptionalText(application.deadline, 40),
    daysUntilDeadline: getDaysUntil(application.deadline, now),
    status: normalizeOptionalText(application.status, 60),
    nextAction: normalizeOptionalText(application.nextAction, 110),
    type: normalizeOptionalText(application.type, 60),
    note: normalizeOptionalText(application.notes, 100),
  }
}

function isIgnoredTopic(topic) {
  const searchText = `${topic.status ?? ''} ${topic.notes ?? ''}`.toLowerCase()

  return !isOpenStatus(topic.status) || /\b(ignore|ignored|skip|skipped|archived?)\b/.test(searchText)
}

function isActionableApplication(application) {
  const searchText = `${application.status ?? ''} ${application.nextAction ?? ''} ${application.notes ?? ''}`.toLowerCase()

  return [
    'active',
    'apply',
    'draft',
    'follow',
    'follow-up',
    'interview',
    'next action',
    'pending',
    'waiting',
    'portal',
  ].some((term) => searchText.includes(term))
}

function compactWeeklySheets(tabs = {}, now = new Date()) {
  const assignments = Array.isArray(tabs.assignments) ? tabs.assignments : []
  const exams = Array.isArray(tabs.exams) ? tabs.exams : []
  const topics = Array.isArray(tabs.topics) ? tabs.topics : []
  const projects = Array.isArray(tabs.projects) ? tabs.projects : []
  const admin = Array.isArray(tabs.admin) ? tabs.admin : []
  const applications = Array.isArray(tabs.applications) ? tabs.applications : []
  const settings = Array.isArray(tabs.settings) ? tabs.settings : []
  const activeProjects = projects
    .filter((project) => project.project && isOpenStatus(project.status) && isActiveProjectStatus(project.status))
    .map((project) => compactProject(project, now))
    .sort((left, right) => {
      if ((left.daysUntilDeadline ?? 99) !== (right.daysUntilDeadline ?? 99)) {
        return (left.daysUntilDeadline ?? 99) - (right.daysUntilDeadline ?? 99)
      }

      if ((right.priority ?? 0) !== (left.priority ?? 0)) {
        return (right.priority ?? 0) - (left.priority ?? 0)
      }

      return (right.daysSinceWork ?? 0) - (left.daysSinceWork ?? 0)
    })
  const fallbackOpenProjects = activeProjects.length
    ? []
    : projects
        .filter((project) => project.project && isOpenStatus(project.status))
        .map((project) => compactProject(project, now))
        .sort((left, right) => (right.priority ?? 0) - (left.priority ?? 0))
        .slice(0, 3)

  return {
    status: tabs ? 'available' : 'unavailable',
    assignments: {
      overdue: assignments
        .filter((assignment) => assignment.assignment && isOpenStatus(assignment.status))
        .map((assignment) => compactAssignment(assignment, now))
        .filter((assignment) => typeof assignment.daysUntilDue === 'number' && assignment.daysUntilDue < 0)
        .sort(sortByDateThenPriority)
        .slice(0, 5),
      dueThisWeek: assignments
        .filter((assignment) => assignment.assignment && isOpenStatus(assignment.status))
        .map((assignment) => compactAssignment(assignment, now))
        .filter((assignment) => typeof assignment.daysUntilDue === 'number' && assignment.daysUntilDue >= 0 && assignment.daysUntilDue <= WEEK_LOOKAHEAD_DAYS)
        .sort(sortByDateThenPriority)
        .slice(0, 8),
      highPriorityAfterWindow: assignments
        .filter((assignment) => assignment.assignment && isOpenStatus(assignment.status))
        .map((assignment) => compactAssignment(assignment, now))
        .filter((assignment) => typeof assignment.daysUntilDue === 'number' && assignment.daysUntilDue > WEEK_LOOKAHEAD_DAYS && assignment.daysUntilDue <= 14 && assignment.priority >= 3)
        .sort(sortByDateThenPriority)
        .slice(0, 3),
    },
    exams: {
      thisWeek: exams
        .filter((exam) => (exam.title || exam.exam || exam.name) && isOpenStatus(exam.status))
        .map((exam) => compactExam(exam, now))
        .filter((exam) => typeof exam.daysUntilExam === 'number' && exam.daysUntilExam >= 0 && exam.daysUntilExam <= WEEK_LOOKAHEAD_DAYS)
        .sort(sortByDateThenPriority)
        .slice(0, 8),
      overdueNeedsReview: exams
        .filter((exam) => (exam.title || exam.exam || exam.name) && isOpenStatus(exam.status))
        .map((exam) => compactExam(exam, now))
        .filter((exam) => typeof exam.daysUntilExam === 'number' && exam.daysUntilExam < 0)
        .sort(sortByDateThenPriority)
        .slice(0, 4),
    },
    topics: {
      reviewThisWeek: topics
        .filter((topic) => topic.topic && !isIgnoredTopic(topic))
        .map((topic) => compactTopic(topic, now))
        .filter((topic) => typeof topic.daysUntilReview === 'number' && topic.daysUntilReview >= 0 && topic.daysUntilReview <= WEEK_LOOKAHEAD_DAYS)
        .sort((left, right) => {
          if ((left.daysUntilReview ?? 99) !== (right.daysUntilReview ?? 99)) {
            return (left.daysUntilReview ?? 99) - (right.daysUntilReview ?? 99)
          }

          return (right.priority ?? 0) - (left.priority ?? 0)
        })
        .slice(0, 6),
      undigitizedRisks: topics
        .filter((topic) => topic.topic && !isIgnoredTopic(topic) && !isCheckedValue(topic.obsidian))
        .map((topic) => compactTopic(topic, now))
        .filter((topic) =>
          (typeof topic.daysUntilReview === 'number' && topic.daysUntilReview <= WEEK_LOOKAHEAD_DAYS) ||
          topic.priority >= 3,
        )
        .sort((left, right) => (left.daysUntilReview ?? 99) - (right.daysUntilReview ?? 99))
        .slice(0, 5),
    },
    projects: {
      active: activeProjects.slice(0, 6),
      lowerRiskActive: activeProjects
        .filter((project) =>
          project.priority <= 2 &&
          (project.daysUntilDeadline === null || project.daysUntilDeadline > WEEK_LOOKAHEAD_DAYS) &&
          !project.nextStep,
        )
        .slice(0, 3),
      fallbackOpen: fallbackOpenProjects,
    },
    admin: {
      deadlinesThisWeek: admin
        .filter((item) => item.item && isOpenStatus(item.status))
        .map((item) => compactAdminItem(item, now))
        .filter((item) => typeof item.daysUntilDeadline === 'number' && item.daysUntilDeadline <= WEEK_LOOKAHEAD_DAYS)
        .sort(sortByDateThenPriority)
        .slice(0, 6),
      waitingOn: admin
        .filter((item) => item.item && isOpenStatus(item.status) && item.waitingOn)
        .map((item) => compactAdminItem(item, now))
        .filter((item) =>
          (typeof item.daysUntilDeadline === 'number' && item.daysUntilDeadline <= WEEK_LOOKAHEAD_DAYS) ||
          item.priority >= 3,
        )
        .sort(sortByDateThenPriority)
        .slice(0, 4),
    },
    applications: {
      deadlinesThisWeek: applications
        .filter((application) => application.company && isOpenStatus(application.status))
        .map((application) => compactApplication(application, now))
        .filter((application) => typeof application.daysUntilDeadline === 'number' && application.daysUntilDeadline <= WEEK_LOOKAHEAD_DAYS)
        .sort(sortByDateThenPriority)
        .slice(0, 6),
      nextActions: applications
        .filter((application) => application.company && isOpenStatus(application.status) && isActionableApplication(application))
        .map((application) => compactApplication(application, now))
        .sort(sortByDateThenPriority)
        .slice(0, 5),
    },
    preferences: settings
      .filter((setting) => setting.setting && setting.value)
      .filter((setting) => {
        const searchText = `${setting.setting} ${setting.notes}`.toLowerCase()

        return [
          'deep work',
          'project',
          'study',
          'review',
          'wake',
          'sleep',
          'risk',
          'event',
          'planning',
        ].some((keyword) => searchText.includes(keyword))
      })
      .slice(0, 8)
      .map((setting) => ({
        setting: normalizeOptionalText(setting.setting, 80),
        value: normalizeOptionalText(setting.value, 100),
        note: normalizeOptionalText(setting.notes, 100),
      })),
  }
}

function isWaitingTask(task) {
  const searchText = [
    task?.content,
    task?.description,
    task?.projectName,
    ...(Array.isArray(task?.labels) ? task.labels : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  return ['waiting', 'blocked', 'follow up', 'follow-up', 'awaiting', 'on hold', 'pending reply']
    .some((term) => searchText.includes(term))
}

function isTimeSensitiveWaitingTask(task, now) {
  const daysUntilDue = getDaysUntil(task.dueDate, now)
  const searchText = `${task.description ?? ''} ${(task.labels ?? []).join(' ')}`.toLowerCase()

  return (
    task.isOverdue ||
    (typeof daysUntilDue === 'number' && daysUntilDue <= WEEK_LOOKAHEAD_DAYS) ||
    (task.priority >= 4 && ['follow up', 'follow-up', 'portal', 'status'].some((term) => searchText.includes(term)))
  )
}

function compactTask(task, now) {
  return {
    title: normalizeOptionalText(task.content, 110),
    project: normalizeOptionalText(task.projectName, 60),
    labels: normalizeStringList(task.labels, 5, 40),
    priority: task.priority,
    dueDate: normalizeOptionalText(task.dueDate, 40),
    todoistDateMeaning: task.dueDate
      ? 'scheduled/planned Todoist date, not a hard deadline unless task text explicitly says deadline or due'
      : null,
    daysUntilDue: getDaysUntil(task.dueDate, now),
    isOverdue: Boolean(task.isOverdue),
    ageDays: typeof task.ageDays === 'number' ? task.ageDays : null,
    note: normalizeOptionalText(task.description, 110),
    waiting: isWaitingTask(task),
  }
}

function compactWeeklyTodoist(tasks = [], now = new Date()) {
  const actionableTasks = tasks.filter((task) => !isWaitingTask(task))
  const waitingTasks = tasks.filter((task) => isWaitingTask(task))

  return {
    overdue: actionableTasks
      .filter((task) => task.isOverdue)
      .map((task) => compactTask(task, now))
      .sort(sortByDateThenPriority)
      .slice(0, 5),
    dueThisWeek: actionableTasks
      .filter((task) => isWithinWeek(task.dueDate, now))
      .map((task) => compactTask(task, now))
      .sort(sortByDateThenPriority)
      .slice(0, 8),
    highPriority: actionableTasks
      .filter((task) => task.priority >= 4 && !task.isOverdue)
      .map((task) => compactTask(task, now))
      .sort(sortByDateThenPriority)
      .slice(0, 5),
    timeSensitiveWaiting: waitingTasks
      .filter((task) => isTimeSensitiveWaitingTask(task, now))
      .map((task) => compactTask(task, now))
      .sort(sortByDateThenPriority)
      .slice(0, 4),
    waitingExcludedCount: waitingTasks.filter((task) => !isTimeSensitiveWaitingTask(task, now)).length,
  }
}

function compactBrownEvent(event, now) {
  return {
    title: normalizeOptionalText(event.title, 110),
    start: normalizeOptionalText(event.start, 40),
    end: normalizeOptionalText(event.end, 40),
    location: normalizeOptionalText(event.location, 80),
    category: normalizeOptionalText(event.category, 50),
    relevanceScore: Number(event.relevanceScore) || 0,
    daysUntilEvent: getDaysUntil(event.start, now),
    relevanceReasons: normalizeStringList(event.relevanceReasons, 4, 60),
    highlights: normalizeOptionalText(event.description, 130),
  }
}

function compactWeeklyBrownEvents(snapshot = {}, now = new Date()) {
  const events = Array.isArray(snapshot.events) ? snapshot.events : []
  const athleticEvents = Array.isArray(snapshot.athleticEvents) ? snapshot.athleticEvents : []
  const windowEvents = events
    .filter((event) => getDaysUntil(event.start, now) !== null && isWithinWeek(event.start, now))
  const relevantEvents = windowEvents
    .filter((event) => (Number(event.relevanceScore) || 0) > 0)
    .sort((left, right) => {
      if ((right.relevanceScore ?? 0) !== (left.relevanceScore ?? 0)) {
        return (right.relevanceScore ?? 0) - (left.relevanceScore ?? 0)
      }

      return sortByDate(left, right)
    })
  const campusFallbackEvents = windowEvents
    .filter((event) => (Number(event.relevanceScore) || 0) <= 0)
    .filter((event) => !String(event.category ?? '').toLowerCase().includes('athletic'))
    .sort(sortByDate)
  const mixedRelevantEvents = [...relevantEvents]

  for (const event of campusFallbackEvents) {
    if (mixedRelevantEvents.length >= 5) {
      break
    }

    if (!mixedRelevantEvents.some((selectedEvent) => selectedEvent.id === event.id)) {
      mixedRelevantEvents.push(event)
    }
  }

  return {
    relevantEvents: mixedRelevantEvents.slice(0, 5).map((event) => compactBrownEvent(event, now)),
    athleticEvents: athleticEvents
      .filter((event) => isWithinWeek(event.start, now))
      .sort(sortByDate)
      .slice(0, 3)
      .map((event) => compactBrownEvent(event, now)),
    optionalLowPriorityEvents: [...relevantEvents, ...campusFallbackEvents]
      .filter((event) => (Number(event.relevanceScore) || 0) <= 2)
      .slice(0, 3)
      .map((event) => compactBrownEvent(event, now)),
  }
}

function compactWeather(weather) {
  if (!weather || typeof weather !== 'object') {
    return null
  }

  const current = weather.current && typeof weather.current === 'object' ? weather.current : weather
  const hourly = Array.isArray(weather.hourly) ? weather.hourly : []
  const daily = Array.isArray(weather.daily) ? weather.daily : []
  const impacts = weather.impacts && typeof weather.impacts === 'object'
    ? {
        today: Array.isArray(weather.impacts.today) ? weather.impacts.today.slice(0, 8) : [],
        next24Hours: Array.isArray(weather.impacts.next24Hours)
          ? weather.impacts.next24Hours.slice(0, 8)
          : [],
        next7Days: Array.isArray(weather.impacts.next7Days) ? weather.impacts.next7Days.slice(0, 8) : [],
      }
    : { today: [], next24Hours: [], next7Days: [] }
  const condition = String(current.condition ?? weather.condition ?? '').toLowerCase()
  const temperature = Number(current.temperature ?? weather.temperature)
  const high = Number(current.high ?? weather.high)
  const low = Number(current.low ?? weather.low)
  const riskFlags = new Set([
    ...impacts.today,
    ...impacts.next24Hours,
    ...impacts.next7Days,
  ])
  const affectsPlanning =
    condition.includes('rain') ||
    condition.includes('storm') ||
    condition.includes('snow') ||
    condition.includes('ice') ||
    condition.includes('wind') ||
    (Number.isFinite(temperature) && (temperature <= 35 || temperature >= 88)) ||
    (Number.isFinite(low) && low <= 32) ||
    (Number.isFinite(high) && high >= 88) ||
    riskFlags.has('rain_likely') ||
    riskFlags.has('snow_or_ice') ||
    riskFlags.has('high_wind') ||
    riskFlags.has('very_hot') ||
    riskFlags.has('very_cold') ||
    riskFlags.has('outdoor_good')

  return {
    currentOnly: !daily.length && !hourly.length,
    location: normalizeOptionalText(weather.location, 80),
    condition: normalizeOptionalText(current.condition ?? weather.condition, 80),
    temperature: Number.isFinite(temperature) ? temperature : null,
    high: Number.isFinite(high) ? high : null,
    low: Number.isFinite(low) ? low : null,
    feelsLike: Number.isFinite(Number(current.feelsLike)) ? Number(current.feelsLike) : null,
    precipitationChance: Number.isFinite(Number(current.precipitationChance))
      ? Number(current.precipitationChance)
      : null,
    windSpeed: Number.isFinite(Number(current.windSpeed)) ? Number(current.windSpeed) : null,
    affectsPlanning,
    hourlyRisks: hourly
      .filter((entry) => {
        const entryCondition = `${entry?.condition ?? ''} ${entry?.precipitationType ?? ''}`.toLowerCase()
        const precipitationChance = Number(entry?.precipitationChance)
        const windSpeed = Number(entry?.windSpeed)

        return (
          (Number.isFinite(precipitationChance) && precipitationChance >= 50) ||
          (Number.isFinite(windSpeed) && windSpeed >= 20) ||
          /(rain|drizzle|shower|storm|snow|ice|freezing|wind)/.test(entryCondition)
        )
      })
      .slice(0, 6)
      .map((entry) => ({
        timeLocal: entry.timeLocal || null,
        condition: normalizeOptionalText(entry.condition, 80),
        precipitationChance: Number.isFinite(Number(entry.precipitationChance))
          ? Number(entry.precipitationChance)
          : null,
        precipitationType: normalizeOptionalText(entry.precipitationType, 40),
        windSpeed: Number.isFinite(Number(entry.windSpeed)) ? Number(entry.windSpeed) : null,
      })),
    daily: daily.slice(0, 7).map((entry) => ({
      date: entry.date || null,
      label: normalizeOptionalText(entry.label, 20),
      condition: normalizeOptionalText(entry.condition, 80),
      high: Number.isFinite(Number(entry.high)) ? Number(entry.high) : null,
      low: Number.isFinite(Number(entry.low)) ? Number(entry.low) : null,
      precipitationChance: Number.isFinite(Number(entry.precipitationChance))
        ? Number(entry.precipitationChance)
        : null,
      precipitationType: normalizeOptionalText(entry.precipitationType, 40),
      windSpeed: Number.isFinite(Number(entry.windSpeed)) ? Number(entry.windSpeed) : null,
      summary: normalizeOptionalText(entry.summary, 140),
    })),
    impacts,
    planningSignal:
      riskFlags.has('rain_likely') ||
      riskFlags.has('snow_or_ice') ||
      condition.includes('rain') ||
      condition.includes('storm') ||
      condition.includes('snow')
        ? 'Weather may affect travel or outdoor plans.'
        : riskFlags.has('outdoor_good')
          ? 'There may be a good outdoor window.'
          : 'Temperature may affect planning.',
  }
}

function compactFocus(focus = {}) {
  const todayMinutes = Number(focus.todayMinutes ?? focus.minutesComplete ?? focus.focusTotal ?? 0)
  const weeklyMinutes = Number(focus.weeklyMinutes ?? 0)
  const dailyGoalMinutes = Number(focus.dailyGoalMinutes ?? focus.goalMinutes ?? 0)

  return {
    todayMinutes: Number.isFinite(todayMinutes) ? todayMinutes : 0,
    weeklyMinutes: Number.isFinite(weeklyMinutes) ? weeklyMinutes : 0,
    dailyGoalMinutes: Number.isFinite(dailyGoalMinutes) ? dailyGoalMinutes : 0,
    sessionsToday: Number(focus.sessionsToday ?? 0) || 0,
    weeklySessions: Number(focus.weeklySessions ?? 0) || 0,
    streakDays: Number(focus.streakDays ?? 0) || 0,
  }
}

function compactWhoop(snapshot = {}) {
  if (snapshot.mode !== 'live') {
    return null
  }

  return {
    status: 'live',
    recovery: snapshot.recovery
      ? {
          score: snapshot.recovery.score ?? null,
          label: normalizeOptionalText(snapshot.recovery.statusLabel, 48),
          measuredAt: normalizeOptionalText(snapshot.recovery.measuredAt, 40),
        }
      : null,
    sleep: snapshot.sleep
      ? {
          durationHours: snapshot.sleep.durationHours ?? null,
          sleepPerformancePercentage: snapshot.sleep.sleepPerformancePercentage ?? null,
          label: normalizeOptionalText(snapshot.sleep.statusLabel, 48),
          measuredAt: normalizeOptionalText(snapshot.sleep.measuredAt, 40),
        }
      : null,
    strain: snapshot.strain
      ? {
          today: snapshot.strain.today ?? null,
          yesterday: snapshot.strain.yesterday ?? null,
          label: normalizeOptionalText(snapshot.strain.statusLabel, 48),
          measuredAt: normalizeOptionalText(snapshot.strain.measuredAt, 40),
        }
      : null,
    workouts: snapshot.workouts
      ? {
          recentCount: Number(snapshot.workouts.recentCount) || 0,
          loggedToday: Boolean(snapshot.workouts.loggedToday),
          todayCount: Number(snapshot.workouts.todayCount) || 0,
          latestWorkoutToday: snapshot.workouts.latestWorkoutToday
            ? {
                sportName: normalizeOptionalText(snapshot.workouts.latestWorkoutToday.sportName, 64),
                strain: snapshot.workouts.latestWorkoutToday.strain ?? null,
                durationMinutes: snapshot.workouts.latestWorkoutToday.durationMinutes ?? null,
                startedAt: normalizeOptionalText(snapshot.workouts.latestWorkoutToday.startedAt, 40),
              }
            : null,
        }
      : null,
    readiness: snapshot.readiness
      ? {
          label: normalizeOptionalText(snapshot.readiness.label, 48),
          trainingSuggestion: normalizeOptionalText(snapshot.readiness.trainingSuggestion, 140),
          workSuggestion: normalizeOptionalText(snapshot.readiness.workSuggestion, 140),
        }
      : null,
    syncedAt: normalizeOptionalText(snapshot.syncedAt, 40),
  }
}

function buildDataQuality(sourceSnapshots = {}, body = {}) {
  const backendQuality = Object.entries(sourceSnapshots)
    .filter(([source]) => source !== 'Brown Dining')
    .filter(([, result]) => result?.mode !== 'live' && result?.mode !== 'mock')
    .map(([source, result]) => ({
      source,
      status: result?.mode ?? 'unknown',
      message: normalizeOptionalText(result?.message, 120),
    }))
  const frontendFailures = Array.isArray(body.sourceRefreshFailures)
    ? body.sourceRefreshFailures
        .map((source) => normalizeOptionalText(source, 80))
        .filter(Boolean)
        .map((source) => ({
          source,
          status: 'frontend_refresh_failed',
          message: 'The pre-forecast source refresh did not complete.',
        }))
    : []

  return [...backendQuality, ...frontendFailures].slice(0, 8)
}

function measureContextSize(context) {
  return JSON.stringify(context).length
}

function cloneContext(context) {
  return JSON.parse(JSON.stringify(context))
}

function applyWeekContextBudget(context) {
  if (measureContextSize(context) <= WEEK_FORECAST_CONTEXT_CHAR_BUDGET) {
    return context
  }

  const trimmedContext = cloneContext(context)

  trimmedContext.googleCalendar.majorFixedEvents = trimmedContext.googleCalendar.majorFixedEvents.slice(0, 5)
  trimmedContext.googleCalendar.days = trimmedContext.googleCalendar.days.map((day) => ({
    ...day,
    importantEvents: day.importantEvents.slice(0, 1),
  }))
  trimmedContext.googleCalendar.openBlocksToday = trimmedContext.googleCalendar.openBlocksToday.slice(0, 2)
  trimmedContext.googleSheets.assignments.dueThisWeek =
    trimmedContext.googleSheets.assignments.dueThisWeek.slice(0, 5)
  trimmedContext.googleSheets.exams.thisWeek =
    trimmedContext.googleSheets.exams.thisWeek.slice(0, 5)
  trimmedContext.googleSheets.exams.overdueNeedsReview =
    trimmedContext.googleSheets.exams.overdueNeedsReview.slice(0, 2)
  trimmedContext.googleSheets.topics.reviewThisWeek =
    trimmedContext.googleSheets.topics.reviewThisWeek.slice(0, 4)
  trimmedContext.googleSheets.topics.undigitizedRisks =
    trimmedContext.googleSheets.topics.undigitizedRisks.slice(0, 3)
  trimmedContext.googleSheets.projects.active = trimmedContext.googleSheets.projects.active.slice(0, 4)
  trimmedContext.googleSheets.admin.deadlinesThisWeek =
    trimmedContext.googleSheets.admin.deadlinesThisWeek.slice(0, 4)
  trimmedContext.googleSheets.applications.deadlinesThisWeek =
    trimmedContext.googleSheets.applications.deadlinesThisWeek.slice(0, 4)
  trimmedContext.googleSheets.applications.nextActions =
    trimmedContext.googleSheets.applications.nextActions.slice(0, 3)
  trimmedContext.todoist.dueThisWeek = trimmedContext.todoist.dueThisWeek.slice(0, 5)
  trimmedContext.todoist.highPriority = trimmedContext.todoist.highPriority.slice(0, 3)
  trimmedContext.brownEvents.relevantEvents = trimmedContext.brownEvents.relevantEvents.slice(0, 3)
  trimmedContext.brownEvents.athleticEvents = trimmedContext.brownEvents.athleticEvents.slice(0, 2)
  trimmedContext.googleSheets.preferences = trimmedContext.googleSheets.preferences.slice(0, 4)

  if (measureContextSize(trimmedContext) <= WEEK_FORECAST_CONTEXT_CHAR_BUDGET) {
    return trimmedContext
  }

  trimmedContext.googleSheets.preferences = []
  trimmedContext.googleSheets.assignments.highPriorityAfterWindow =
    trimmedContext.googleSheets.assignments.highPriorityAfterWindow.slice(0, 1)
  trimmedContext.brownEvents.optionalLowPriorityEvents =
    trimmedContext.brownEvents.optionalLowPriorityEvents.slice(0, 1)
  trimmedContext.dataQuality = trimmedContext.dataQuality.slice(0, 4)

  return trimmedContext
}

export function buildCompactWeekAheadContext({ body = {}, sourceSnapshots = {}, now = new Date() }) {
  const todoist = sourceSnapshots.Todoist?.snapshot ?? {}
  const googleSheets = sourceSnapshots['Google Sheets']?.snapshot ?? {}
  const googleCalendar = sourceSnapshots['Google Calendar']?.snapshot ?? {}
  const brownEvents = sourceSnapshots['Brown Events']?.snapshot ?? {}
  const whoop = sourceSnapshots.WHOOP?.snapshot ?? {}
  const windowStartsAt = startOfLocalDay(now)
  const windowEndsAt = addDays(windowStartsAt, WEEK_LOOKAHEAD_DAYS + 1)
  const aiPreferenceSummary =
    compactAiPreferenceSummary(body.aiPreferenceSummary) ||
    compactFeedbackSummary(body.feedbackSummary)
  const compactContext = applyWeekContextBudget({
    currentDate: body.currentDate ?? now.toISOString(),
    forecastDateKey: getDateKey(now),
    window: {
      startsAt: windowStartsAt.toISOString(),
      endsAt: windowEndsAt.toISOString(),
      lookaheadDays: WEEK_LOOKAHEAD_DAYS,
      includesToday: true,
    },
    sourceModes: Object.fromEntries(
      Object.entries(sourceSnapshots).map(([name, result]) => [name, result.mode]),
    ),
    dataQuality: buildDataQuality(sourceSnapshots, body),
    googleCalendar: compactWeeklyCalendar(googleCalendar, now),
    googleSheets: compactWeeklySheets(googleSheets.tabs, now),
    todoist: compactWeeklyTodoist(todoist.tasks, now),
    brownEvents: compactWeeklyBrownEvents(brownEvents, now),
    weather: compactWeather(body.weather),
    whoop: compactWhoop(whoop),
    manualReadiness: compactManualReadiness(body.manualReadiness),
    focus: compactFocus(body.focus),
    settings: {
      modelPreference: normalizeOptionalText(body.settings?.modelPreference, 40),
      reasoningLevel: normalizeOptionalText(body.settings?.reasoningLevel, 40),
    },
    ...(aiPreferenceSummary ? { aiPreferenceSummary } : {}),
  })

  if (isEnvFlagEnabled('DEBUG_WEEK_FORECAST_CONTEXT')) {
    console.log('Week Ahead Forecast context summary', {
      inputChars: measureContextSize(compactContext),
      sourceModes: compactContext.sourceModes,
      dataQualityIssues: compactContext.dataQuality.length,
      calendar: {
        eventCount: compactContext.googleCalendar.eventCount,
        denseDays: compactContext.googleCalendar.denseDays.length,
        openishDays: compactContext.googleCalendar.openishDays.length,
        majorFixedEvents: compactContext.googleCalendar.majorFixedEvents.length,
      },
      sheets: {
        overdueAssignments: compactContext.googleSheets.assignments.overdue.length,
        assignmentsDueThisWeek: compactContext.googleSheets.assignments.dueThisWeek.length,
        examsThisWeek: compactContext.googleSheets.exams.thisWeek.length,
        topicsForReview: compactContext.googleSheets.topics.reviewThisWeek.length,
        activeProjects: compactContext.googleSheets.projects.active.length,
        adminDeadlines: compactContext.googleSheets.admin.deadlinesThisWeek.length,
        applicationDeadlines: compactContext.googleSheets.applications.deadlinesThisWeek.length,
      },
      todoist: {
        overdue: compactContext.todoist.overdue.length,
        dueThisWeek: compactContext.todoist.dueThisWeek.length,
        highPriority: compactContext.todoist.highPriority.length,
        timeSensitiveWaiting: compactContext.todoist.timeSensitiveWaiting.length,
      },
      brownEvents: compactContext.brownEvents.relevantEvents.length,
      weatherIncluded: Boolean(compactContext.weather),
      whoopIncluded: Boolean(compactContext.whoop),
      manualReadinessIncluded: Boolean(compactContext.manualReadiness),
    })
  }

  return compactContext
}

function describeDateDistance(daysUntil) {
  if (daysUntil === null || daysUntil === undefined) {
    return ''
  }

  if (daysUntil < 0) {
    return 'overdue'
  }

  if (daysUntil === 0) {
    return 'today'
  }

  if (daysUntil === 1) {
    return 'tomorrow'
  }

  return `in ${daysUntil} days`
}

function itemLabel(item, titleKey, dateKey = 'dueDate') {
  const title = item?.[titleKey]

  if (!title) {
    return ''
  }

  const daysText = describeDateDistance(
    item.daysUntilDue ?? item.daysUntilDeadline ?? item.daysUntilReview ?? item.daysUntilEvent,
  )
  const date = item[dateKey]

  return [title, daysText || date].filter(Boolean).join(' ')
}

function collectTopPriorityLabels(context) {
  return [
    ...context.googleSheets.assignments.overdue.map((item) => itemLabel(item, 'assignment')),
    ...context.todoist.overdue.map((item) =>
      [item.title, item.dueDate ? `past Todoist date ${item.dueDate}` : 'past Todoist date'].filter(Boolean).join(' '),
    ),
    ...context.googleSheets.assignments.dueThisWeek.map((item) => itemLabel(item, 'assignment')),
    ...context.googleSheets.admin.deadlinesThisWeek.map((item) => itemLabel(item, 'item', 'deadline')),
    ...context.googleSheets.applications.deadlinesThisWeek.map((item) => itemLabel(item, 'company', 'deadline')),
    ...context.googleSheets.projects.active
      .filter((project) => project.priority >= 3 || (project.daysUntilDeadline !== null && project.daysUntilDeadline <= WEEK_LOOKAHEAD_DAYS))
      .map((project) => itemLabel(project, 'project', 'deadline')),
    ...context.todoist.highPriority.map((item) => itemLabel(item, 'title')),
  ]
    .filter(Boolean)
    .slice(0, 5)
}

function collectRiskLabels(context) {
  return [
    ...context.googleSheets.assignments.overdue.map((item) => `${item.assignment} is overdue`),
    ...context.todoist.overdue.map((item) => `${item.title} has a past Todoist date`),
    ...context.googleSheets.assignments.dueThisWeek
      .filter((item) => item.daysUntilDue <= 2 || item.priority >= 3)
      .map((item) => itemLabel(item, 'assignment')),
    ...context.googleSheets.admin.waitingOn.map((item) =>
      `${item.item}${item.waitingOn ? ` is waiting on ${item.waitingOn}` : ' is waiting'}`,
    ),
    ...context.googleSheets.applications.deadlinesThisWeek.map((item) =>
      `${[item.company, item.position].filter(Boolean).join(' ')} deadline ${describeDateDistance(item.daysUntilDeadline)}`.trim(),
    ),
    ...context.todoist.timeSensitiveWaiting.map((item) => `${item.title} needs a status check`),
  ]
    .filter(Boolean)
    .slice(0, 6)
}

function buildDeterministicCard(context, type, fields = {}, mode = 'mock', createdAt = new Date().toISOString()) {
  return normalizeWeekForecastCard(
    {
      id: `week-forecast-${context.forecastDateKey}-${type}`,
      cardType: type,
      category: WEEK_FORECAST_CATEGORY,
      decisionLabel: WEEK_CARD_TYPE_LABELS[type] ?? 'Weekly Forecast',
      source: WEEK_FORECAST_SOURCE,
      sourcesUsed: ['Google Calendar', 'Google Sheets', 'Todoist', 'Brown Events', 'WHOOP', 'Weather']
        .filter((source) => context.sourceModes[source] === 'live' || source === 'Weather'),
      createdAt,
      ...fields,
    },
    0,
    mode,
    context,
    createdAt,
  )
}

function buildDeterministicWeekForecastCards(context, mode = 'mock') {
  const createdAt = new Date().toISOString()
  const denseDays = context.googleCalendar.denseDays.map((day) => `${day.weekday} (${day.eventCount} events)`)
  const openDays = context.googleCalendar.openishDays.map((day) => day.weekday)
  const fixedEvents = context.googleCalendar.majorFixedEvents.map((event) => event.title).filter(Boolean)
  const topPriorities = collectTopPriorityLabels(context)
  const riskLabels = collectRiskLabels(context)
  const activeProjects = context.googleSheets.projects.active.length
    ? context.googleSheets.projects.active
    : context.googleSheets.projects.fallbackOpen
  const projectPlanItems = activeProjects
    .slice(0, 4)
    .map((project) =>
      [
        project.project,
        project.hoursPerWeek ? `${project.hoursPerWeek}/week minimum` : '',
        project.nextStep ? `next: ${project.nextStep}` : '',
      ]
        .filter(Boolean)
        .join(' - '),
    )
  const studyItems = [
    ...context.googleSheets.topics.reviewThisWeek.map((topic) => itemLabel(topic, 'topic', 'reviewDate')),
    ...context.googleSheets.topics.undigitizedRisks.map((topic) => `${topic.topic} not digitized`),
  ].slice(0, 4)
  const waitItems = [
    ...context.googleSheets.assignments.highPriorityAfterWindow.map((item) => item.assignment),
    ...context.googleSheets.projects.lowerRiskActive.map((project) => project.project),
    ...context.brownEvents.optionalLowPriorityEvents.map((event) => event.title),
  ]
    .filter(Boolean)
    .slice(0, 4)
  const dataQuality = context.dataQuality.map((issue) => `${issue.source}: ${issue.status}`)

  return [
    buildDeterministicCard(context, 'week_shape', {
      title: 'Week Shape',
      short: denseDays.length
        ? `Dense days: ${denseDays.join(', ')}.`
        : openDays.length
          ? `The week has usable space on ${openDays.join(', ')}.`
          : 'No unusually dense or open day stands out from the compact calendar context.',
      details: [
        fixedEvents.length ? `Major fixed events: ${fixedEvents.slice(0, 4).join(', ')}.` : '',
        openDays.length ? `Open or lighter days: ${openDays.join(', ')}.` : '',
        context.googleCalendar.openBlocksToday.length
          ? `Today has ${context.googleCalendar.openBlocksToday.length} visible open block(s) from Calendar.`
          : '',
      ]
        .filter(Boolean),
      why: 'The forecast starts with fixed schedule pressure before choosing work priorities.',
      recommendedAction: 'Protect the lighter days for deep work and keep dense days for smaller tasks.',
      urgency: denseDays.length ? 3 : 2,
    }, mode, createdAt),
    buildDeterministicCard(context, 'top_priorities', {
      title: 'Top Priorities',
      short: topPriorities.length
        ? `Keep the list tight: ${topPriorities.slice(0, 3).join('; ')}.`
        : 'No hard top priority surfaced from assignments, Todoist, admin, applications, or projects.',
      details: topPriorities.length
        ? topPriorities.slice(0, 5).map((priority) => `Priority: ${priority}`)
        : ['Use open time for active project minimums and review only after checking whether source data is current.'],
      why: 'These items combine deadline pressure, priority, or active project risk within the next 7 days.',
      recommendedAction: topPriorities[0] ? `Start with ${topPriorities[0]}.` : 'Refresh sources or choose one active project next step.',
      urgency: topPriorities.some((item) => item.includes('overdue') || item.includes('today') || item.includes('tomorrow')) ? 5 : topPriorities.length ? 4 : 2,
    }, mode, createdAt),
    buildDeterministicCard(context, 'deadline_risk_radar', {
      title: 'Deadline/Risk Radar',
      short: riskLabels.length
        ? `${riskLabels.length} planning risk${riskLabels.length === 1 ? '' : 's'} need attention.`
        : 'No major deadline or bottleneck risk was visible in the compact context.',
      details: riskLabels.length
        ? riskLabels.map((risk) => `Risk: ${risk}`)
        : ['Risk: stale or missing source data rather than a named deadline.'],
      why: 'Overdue work, near deadlines, waiting-on blockers, and time-sensitive follow-ups can become problems fastest.',
      recommendedAction: riskLabels[0] ? `Clear or schedule the first risk: ${riskLabels[0]}.` : 'Use the first open block to verify source data.',
      urgency: riskLabels.some((item) => item.includes('overdue') || item.includes('today') || item.includes('tomorrow')) ? 5 : riskLabels.length ? 4 : 2,
    }, mode, createdAt),
    buildDeterministicCard(context, 'project_study_plan', {
      title: 'Project/Study Plan',
      short: projectPlanItems.length || studyItems.length
        ? 'Allocate project minimums first, then layer review work around them.'
        : 'No active project or review plan was visible in Sheets.',
      details: [
        projectPlanItems.length ? `Projects: ${projectPlanItems.join('; ')}.` : '',
        studyItems.length ? `Study/review: ${studyItems.join('; ')}.` : '',
      ]
        .filter(Boolean).length
        ? [
            projectPlanItems.length ? `Projects: ${projectPlanItems.join('; ')}.` : '',
            studyItems.length ? `Study/review: ${studyItems.join('; ')}.` : '',
          ].filter(Boolean)
        : ['If this is wrong, update Projects and Topics so the weekly forecast can plan around them.'],
      why: 'Projects Hours is treated as a weekly minimum, while Topics review dates and Learned Date indicate study freshness.',
      recommendedAction: projectPlanItems[0]
        ? `Block time for ${projectPlanItems[0].split(' - ')[0]} before adding lower-priority work.`
        : studyItems[0]
          ? `Review ${studyItems[0]} in the first workable study block.`
          : 'Update active projects or review dates before relying on this plan.',
      urgency: projectPlanItems.length || studyItems.length ? 3 : 2,
    }, mode, createdAt),
    buildDeterministicCard(context, 'what_can_wait', {
      title: 'What Can Wait',
      short: waitItems.length
        ? `${waitItems.slice(0, 3).join(', ')} can stay behind the main priorities.`
        : 'Optional events, routine dining choices, and non-deadline cleanup can stay secondary this week.',
      details: waitItems.length
        ? [
            ...waitItems.map((item) => `Can wait: ${item}`),
            'Do not let these compete with deadlines, active project minimums, or time-sensitive follow-ups.',
          ]
        : ['Keep unscheduled optional items behind deadlines and active project minimums.'],
      why: 'A useful weekly plan needs explicit tradeoffs, not a bigger urgent list.',
      recommendedAction: 'Do the named can-wait items only after the top priorities have a calendar block.',
      urgency: 1,
    }, mode, createdAt),
    ...(dataQuality.length
      ? [
          buildDeterministicCard(context, 'data_quality_issues', {
            title: 'Data Quality Issues',
            short: `${dataQuality.length} source issue${dataQuality.length === 1 ? '' : 's'} may limit the forecast.`,
            details: dataQuality.map((issue) => `Check: ${issue}`),
            why: 'Missing source context can hide deadlines, events, or follow-ups.',
            recommendedAction: 'Fix or refresh the unavailable source before treating the forecast as complete.',
            urgency: 2,
          }, mode, createdAt),
        ]
      : []),
  ].filter(Boolean)
}

function normalizeWeekCardType(value, title = '') {
  const explicitType = slugify(value).replace(/-/g, '_')

  if (explicitType) {
    return explicitType
  }

  const normalizedTitle = String(title ?? '').toLowerCase()

  if (normalizedTitle.includes('week shape')) {
    return 'week_shape'
  }

  if (normalizedTitle.includes('top priorit')) {
    return 'top_priorities'
  }

  if (normalizedTitle.includes('risk') || normalizedTitle.includes('deadline')) {
    return 'deadline_risk_radar'
  }

  if (normalizedTitle.includes('project') || normalizedTitle.includes('study')) {
    return 'project_study_plan'
  }

  if (normalizedTitle.includes('wait')) {
    return 'what_can_wait'
  }

  return 'weekly_signal'
}

function normalizeDueDate(value) {
  const date = parseDate(value)

  return date ? date.toISOString() : null
}

function getFirstSentence(value, maxLength = 180) {
  const normalizedValue = normalizeOptionalText(value, 1200)

  if (!normalizedValue) {
    return null
  }

  const sentenceMatch = normalizedValue.match(/^(.+?[.!?])(\s|$)/)
  const firstSentence = sentenceMatch?.[1] ?? normalizedValue

  return truncateText(firstSentence, maxLength)
}

function calibrateWeekUrgency(cardType, card, urgency) {
  const searchText = [
    card.title,
    card.short,
    card.details,
    card.why,
    card.recommendedAction,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  const isExplicitNoMajorRisk =
    searchText.includes('no major') ||
    searchText.includes('no hard top priority') ||
    searchText.includes('no active project or review plan')
  const hasUrgentDeadline =
    searchText.includes('overdue') ||
    searchText.includes('due today') ||
    searchText.includes('today') && searchText.includes('deadline') ||
    searchText.includes('due tomorrow')

  if (isExplicitNoMajorRisk) {
    return Math.min(2, urgency)
  }

  if (cardType === 'what_can_wait') {
    return Math.min(2, urgency)
  }

  if (cardType === 'events_worth_considering' || cardType === 'weather_logistics') {
    return Math.min(3, urgency)
  }

  if (cardType === 'recovery_training_caution') {
    return Math.min(hasUrgentDeadline ? 4 : 3, urgency)
  }

  if (hasUrgentDeadline) {
    return Math.max(4, urgency)
  }

  return urgency
}

function normalizeWeekForecastCard(rawCard, index, mode, context, createdAt) {
  if (!rawCard || typeof rawCard !== 'object') {
    return null
  }

  const cardType = normalizeWeekCardType(rawCard.cardType ?? rawCard.type, rawCard.title)
  const fallbackTitle = WEEK_CARD_TYPE_LABELS[cardType] ?? 'Weekly Forecast'
  const title = normalizeOptionalText(rawCard.title, 180) || fallbackTitle
  const summaryBullets = normalizeBulletList([rawCard.summaryBullets, rawCard.shortBullets].filter(Boolean), 2, 140)
  const detailsBullets = normalizeBulletList(
    [rawCard.detailsBullets, rawCard.detailBullets, Array.isArray(rawCard.details) ? rawCard.details : null].filter(Boolean),
    5,
    180,
  )
  const whyBullets = normalizeBulletList(
    [rawCard.whyBullets, rawCard.reasonBullets, Array.isArray(rawCard.why) ? rawCard.why : null].filter(Boolean),
    2,
    180,
  )
  const actionBullets = normalizeBulletList(
    [
      rawCard.actionBullets,
      rawCard.actions,
      rawCard.recommendedActions,
      Array.isArray(rawCard.recommendedAction) ? rawCard.recommendedAction : null,
      Array.isArray(rawCard.action) ? rawCard.action : null,
      Array.isArray(rawCard.actionLabel) ? rawCard.actionLabel : null,
    ].filter(Boolean),
    3,
    180,
  )
  const details =
    normalizeCardText(rawCard.details, 1200) ||
    normalizeCardText(rawCard.detail, 1200) ||
    detailsBullets.join('\n') ||
    normalizeOptionalText(rawCard.description, 1200)
  const why =
    normalizeCardText(rawCard.why, 500) ||
    normalizeCardText(rawCard.reason, 500) ||
    whyBullets.join('\n')
  const short =
    normalizeOptionalText(rawCard.short, 260) ||
    normalizeOptionalText(rawCard.summary, 260) ||
    summaryBullets[0] ||
    getFirstSentence(details, 180) ||
    getFirstSentence(why, 180)
  const recommendedAction =
    (!Array.isArray(rawCard.recommendedAction) ? normalizeOptionalText(rawCard.recommendedAction, 280) : null) ||
    (!Array.isArray(rawCard.action) ? normalizeOptionalText(rawCard.action, 280) : null) ||
    (!Array.isArray(rawCard.actionLabel) ? normalizeOptionalText(rawCard.actionLabel, 280) : null) ||
    actionBullets[0] ||
    'Use this card to plan the next 7 days.'

  if (!title || !(short || details || why || recommendedAction)) {
    return null
  }

  const normalizedCreatedAt = normalizeDueDate(rawCard.createdAt) || createdAt
  const stableSubject = REQUIRED_WEEK_CARD_TYPES.includes(cardType)
    ? cardType
    : `${cardType}-${slugify(title || `card-${index + 1}`)}`
  const stableId = `week-forecast-${context.forecastDateKey}-${stableSubject}`
  const normalizedCore = {
    title,
    short,
    details,
    why,
    recommendedAction,
  }
  const urgency = calibrateWeekUrgency(
    cardType,
    normalizedCore,
    normalizeUrgency(rawCard.urgency ?? 3),
  )

  return {
    id: stableId,
    category: normalizeOptionalText(rawCard.category, 48) || WEEK_FORECAST_CATEGORY,
    decisionLabel:
      normalizeOptionalText(rawCard.decisionLabel ?? rawCard.label, 64) ||
      WEEK_CARD_TYPE_LABELS[cardType] ||
      'Weekly Forecast',
    title,
    short: short || getFirstSentence(details, 140) || 'Review this weekly forecast card.',
    summary: short || getFirstSentence(details, 140) || 'Review this weekly forecast card.',
    details: details || short || why || recommendedAction,
    detail: details || short || why || recommendedAction,
    why: why || 'This affects next-7-day planning.',
    recommendedAction,
    summaryBullets,
    detailsBullets,
    whyBullets,
    actionBullets,
    urgency,
    source: WEEK_FORECAST_SOURCE,
    sourcesUsed: normalizeStringList(rawCard.sourcesUsed, 8, 48).length
      ? normalizeStringList(rawCard.sourcesUsed, 8, 48)
      : ['Weekly source context'],
    dueDate: normalizeDueDate(rawCard.dueDate),
    estimatedTime: normalizeOptionalText(rawCard.estimatedTime, 48),
    createdAt: normalizedCreatedAt,
    cardGroup: 'weekly_forecast',
    cardType,
    issueKey: `week-forecast:${context.forecastDateKey}:${stableSubject}`,
    tone: 'Weekly forecast',
    sourceStatus:
      mode === 'live'
        ? 'Live Week Ahead Forecast'
        : mode === 'fallback'
          ? 'Safe fallback Week Ahead Forecast'
          : 'Mock Week Ahead Forecast',
    actionLabel: recommendedAction,
    integrationMode: mode,
    isUserGenerated: false,
    forecastDateKey: context.forecastDateKey,
    forecastWindow: context.window,
  }
}

function getWeekCardOrder(card) {
  const requiredIndex = REQUIRED_WEEK_CARD_TYPES.indexOf(card.cardType)

  if (requiredIndex !== -1) {
    return requiredIndex
  }

  return REQUIRED_WEEK_CARD_TYPES.length + 10
}

function normalizeWeekForecastCards(rawCards, mode, context, createdAt = new Date().toISOString()) {
  const seenKeys = new Set()
  const inputCards = Array.isArray(rawCards) ? rawCards : rawCards ? [rawCards] : []

  return inputCards
    .map((card, index) => normalizeWeekForecastCard(card, index, mode, context, createdAt))
    .filter(Boolean)
    .filter((card) => {
      if (seenKeys.has(card.issueKey)) {
        return false
      }

      seenKeys.add(card.issueKey)
      return true
    })
    .sort((left, right) => {
      const orderDifference = getWeekCardOrder(left) - getWeekCardOrder(right)

      if (orderDifference !== 0) {
        return orderDifference
      }

      return (right.urgency ?? 0) - (left.urgency ?? 0)
    })
    .slice(0, 8)
}

function ensureRequiredWeekCards(context, cards, mode, createdAt = new Date().toISOString()) {
  const existingTypes = new Set(cards.map((card) => card.cardType))
  const fallbackCards = buildDeterministicWeekForecastCards(context, mode)
  const missingCards = REQUIRED_WEEK_CARD_TYPES
    .filter((cardType) => !existingTypes.has(cardType))
    .map((cardType) => fallbackCards.find((card) => card.cardType === cardType))
    .filter(Boolean)

  return normalizeWeekForecastCards([...cards, ...missingCards], mode, context, createdAt)
}

function buildWeekForecastResponse({
  mode,
  status,
  cards,
  message,
  summary,
  syncedAt,
  sourceStatuses,
  contextSummary,
}) {
  const normalizedCards = Array.isArray(cards) ? cards : cards ? [cards] : []

  console.log('Week Ahead Forecast response card summary', {
    mode,
    status,
    cardCount: normalizedCards.length,
    sourceStatuses,
    contextSummary,
  })

  return {
    mode,
    status,
    cards: normalizedCards,
    summary: summary || message,
    message: message || summary || '',
    syncedAt,
    refreshedAt: syncedAt,
    sourceStatuses,
    forecastDateKey: contextSummary?.forecastDateKey ?? null,
    window: contextSummary?.window ?? null,
  }
}

function getWeekForecastInstructions() {
  const exampleCard = {
    id: 'week-forecast-2026-05-01-week_shape',
    cardGroup: 'weekly_forecast',
    cardType: 'week_shape',
    category: 'Weekly Forecast',
    decisionLabel: 'Week Shape',
    title: 'Week Shape',
    short: 'Monday and Wednesday are dense; Tuesday is the best deep-work day.',
    details: 'Major fixed events are a lab meeting Monday and an interview Wednesday. Keep admin on dense days and protect Tuesday for deadline work.',
    why: 'The calendar shape determines where project and study work can realistically fit.',
    recommendedAction: 'Block Tuesday for the highest-risk assignment before adding optional events.',
    summaryBullets: ['Monday and Wednesday are dense.', 'Tuesday is the best deep-work day.'],
    whyBullets: ['Calendar shape determines realistic project and study placement.'],
    actionBullets: ['Block Tuesday for the highest-risk assignment.', 'Keep dense days for smaller tasks.'],
    urgency: 3,
    source: 'Week Ahead Forecast',
    sourcesUsed: ['Google Calendar', 'Google Sheets'],
    dueDate: '',
    estimatedTime: '',
    createdAt: '2026-05-01T14:00:00.000Z',
  }

  return [
    'You are Northline, a private weekly planning assistant.',
    'Generate a Week Ahead Forecast for the next 7 days using only the provided source context.',
    'Return valid JSON only. No markdown. No prose outside JSON.',
    'Produce concise planning cards, not a wall of text.',
    'Return a top-level JSON object with a cards array.',
    'Every card must use these fields: id, cardGroup, cardType, category, decisionLabel, title, short, details, why, recommendedAction, urgency, source, sourcesUsed, dueDate, estimatedTime, createdAt.',
    'You may also include summaryBullets, detailsBullets, whyBullets, and actionBullets arrays for scan-friendly rendering.',
    `Example card shape: ${JSON.stringify(exampleCard)}.`,
    'Use source "Week Ahead Forecast" and category "Weekly Forecast".',
    'Create 5 to 8 cards total. More than 8 is too many.',
    'Required card types: week_shape, top_priorities, deadline_risk_radar, project_study_plan, what_can_wait.',
    'Optional card types: best_focus_windows, admin_application_followups, events_worth_considering, weather_logistics, recovery_training_caution, data_quality_issues, one_first_step.',
    'Required card title wording should be: Week Shape, Top Priorities, Deadline/Risk Radar, Project/Study Plan, What Can Wait.',
    'Focus on major constraints, deadlines, project and study priorities, applications/admin follow-ups, and realistic tradeoffs.',
    'Use only provided facts. Do not invent deadlines, events, tasks, commitments, source data, or preferences.',
    'Mention uncertainty or data gaps when source data is missing, but do not fail the forecast because one source is unavailable.',
    'Do not mention internal source dumps or the feedback system.',
    'Do not summarize source by source.',
    'Do not create a generic motivation plan.',
    'Make clear tradeoffs. Include what can wait.',
    'Use short grouped bullets instead of weekly essay paragraphs.',
    'Keep each bullet short, concrete, and non-nested.',
    'Prefer Summary 1-2 bullets, Why 1-2 bullets, and Action 1-3 bullets when useful.',
    'When using bullet arrays, keep details, why, and recommendedAction as concise fallback text; do not duplicate full bullets.',
    'Do not repeat source context; write the planning conclusion and exact next move.',
    'Do not make everything urgent.',
    'Urgency scale: 1 = background or optional; 2 = useful but not time-sensitive; 3 = should consider soon; 4 = important, due soon, or planning risk; 5 = urgent, overdue, due today, or due tomorrow.',
    'Use urgency 5 sparingly. Overdue or due today/tomorrow can be 5. Due within 3-5 days or high planning risk is usually 4. Optional events, dining, and weather are usually 1-2 unless they affect logistics.',
    'Todoist dates are usually scheduled/planned/available-on/follow-up dates, not hard deadlines. Say scheduled, dated, planned, available on, or follow up on for Todoist unless the task text explicitly says deadline, due, submit, application, or another hard-deadline signal. Google Sheets deadlines remain real due dates/deadlines.',
    'Waiting items are blocked or pending someone else. Include waiting items only if time-sensitive, and recommend follow-up/status-check actions rather than deep work.',
    'Projects Hours means minimum hours per week. Use it when planning active or in-progress projects.',
    'Avoid inactive projects unless no active projects are present.',
    'Topics review dates are review needs. Learned Date is last reviewed context. Obsidian false/not digitized matters only when it affects study planning.',
    'Brown Events and athletic events are optional unless highly relevant and schedule-compatible. Do not over-prioritize random events.',
    'Brown Dining is not in this weekly context unless planning logistics require it. Do not create major dining sections.',
    'Weather should appear only if it changes logistics, travel, or outdoor planning. Do not make weather a major section unless it matters.',
    'WHOOP is current readiness/training context only. Do not predict future recovery. Do not give medical advice, diagnoses, nutrition claims, or calorie prescriptions.',
    'Manual readiness is current subjective state only, not a prediction for the whole week. Use it to adjust scope, intensity, or first steps only when relevant.',
    'Use aiPreferenceSummary to tune card selection, tone, specificity, event selectivity, and task intensity. Do not mention the preference system. Prefer concrete, non-generic recommendations. For events, recommend a varied and relevant mix based on source data and explicit interests; do not default to athletics.',
    'Week Shape should summarize structure: dense days, open days, and major fixed events.',
    'Top Priorities should list only 3 to 5 priorities maximum. Include deadlines, high-risk work, and important projects, not everything.',
    'Deadline/Risk Radar should identify deadlines, overdue items, bottlenecks, follow-ups, or what could become a problem.',
    'Project/Study Plan should allocate active projects and study/review work. Use weekly minimum hours from Projects Hours where relevant.',
    'What Can Wait must explicitly name lower-priority items that do not need attention this week when available.',
    'Keep title short, short one sentence, details 1 to 5 grouped bullets or 1 to 2 concise sentences, why 1 to 2 short bullets, recommendedAction one concrete action.',
    'Use stable ids based on card type and subject, but the backend may replace ids.',
    'If dueDate or estimatedTime is unknown, use an empty string.',
  ].join(' ')
}

function buildOpenAiRequestBody(context, options) {
  const contextInputText = [
    'Return JSON only.',
    'Use only this compact next-7-day source context.',
    JSON.stringify(context),
  ].join('\n')

  const requestBody = {
    model: options.model,
    instructions: getWeekForecastInstructions(),
    input: [
      {
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: contextInputText,
          },
        ],
      },
    ],
    max_output_tokens: WEEK_FORECAST_MAX_OUTPUT_TOKENS,
  }

  if (options.includeReasoning) {
    requestBody.reasoning = {
      effort: options.reasoningLevel,
    }
  }

  return requestBody
}

function summarizeRequestBodyForLogs(requestBody) {
  return {
    model: requestBody.model,
    hasReasoning: Boolean(requestBody.reasoning),
    reasoningEffort: requestBody.reasoning?.effort ?? null,
    maxOutputTokens: requestBody.max_output_tokens ?? null,
    instructionChars: String(requestBody.instructions ?? '').length,
    inputTextChars: String(requestBody.input?.[0]?.content?.[0]?.text ?? '').length,
  }
}

function parseOpenAiErrorPayload(errorText) {
  try {
    return JSON.parse(errorText)
  } catch {
    return null
  }
}

function summarizeOpenAiError(status, errorText) {
  const errorPayload = parseOpenAiErrorPayload(errorText)
  const error = errorPayload?.error ?? {}
  const fallbackMessage = errorText ? truncateForError(errorText) : `HTTP ${status}`

  return {
    status,
    message: truncateForError(error.message || fallbackMessage),
    type: error.type || null,
    code: error.code || null,
    param: error.param || null,
  }
}

function buildOpenAiErrorSearchText(summary) {
  return [summary.message, summary.type, summary.code, summary.param]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function isReasoningCompatibilityError(summary) {
  const searchText = buildOpenAiErrorSearchText(summary)

  return summary.param === 'reasoning' || summary.param?.startsWith('reasoning.') || searchText.includes('reasoning')
}

function buildOpenAiRequestError(summary) {
  const detail = summary.message ? `: ${summary.message}` : ''

  return new Error(`OpenAI week forecast request failed with ${summary.status}${detail}`)
}

function readTextCandidate(value) {
  if (typeof value === 'string') {
    return value.trim()
  }

  if (value && typeof value === 'object') {
    if (typeof value.value === 'string') {
      return value.value.trim()
    }

    if (typeof value.text === 'string') {
      return value.text.trim()
    }

    if (value.text && typeof value.text === 'object' && typeof value.text.value === 'string') {
      return value.text.value.trim()
    }
  }

  return ''
}

function extractResponsesText(responseBody) {
  const topLevelOutputText = readTextCandidate(responseBody?.output_text)

  if (topLevelOutputText) {
    return topLevelOutputText
  }

  for (const outputItem of responseBody?.output ?? []) {
    const outputItemText = readTextCandidate(outputItem?.text)

    if (outputItemText) {
      return outputItemText
    }

    for (const contentItem of outputItem?.content ?? []) {
      const candidates = [
        contentItem?.text,
        contentItem?.message_text,
        contentItem?.output_text,
        contentItem?.value,
      ]

      if (typeof contentItem?.text === 'object' && contentItem.text) {
        candidates.push(contentItem.text.value)
      }

      for (const candidate of candidates) {
        const text = readTextCandidate(candidate)

        if (text) {
          return text
        }
      }
    }
  }

  return ''
}

function stripJsonCodeFence(outputText) {
  const trimmedOutput = outputText.trim()
  const fencedMatch = trimmedOutput.match(/```(?:json)?\s*([\s\S]*?)\s*```/)

  return fencedMatch ? fencedMatch[1].trim() : trimmedOutput
}

function parseJsonOutput(outputText) {
  return JSON.parse(stripJsonCodeFence(outputText))
}

async function requestOpenAiWeekForecast(context, options) {
  const requestBody = buildOpenAiRequestBody(context, options)
  const requestSummary = summarizeRequestBodyForLogs(requestBody)
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify(requestBody),
  })

  if (!response.ok) {
    const errorText = await response.text()
    const summary = summarizeOpenAiError(response.status, errorText)

    console.error('OpenAI Week Ahead Forecast request failed', {
      request: requestSummary,
      error: summary,
    })

    const error = buildOpenAiRequestError(summary)
    error.summary = summary
    throw error
  }

  const responseBody = await response.json()
  const outputText = extractResponsesText(responseBody)

  if (!outputText) {
    console.error('OpenAI Week Ahead Forecast response had no extractable text', {
      request: requestSummary,
      responseKeys: Object.keys(responseBody ?? {}).sort(),
    })
    throw new Error('OpenAI week forecast response did not contain text output')
  }

  let normalizedOutput

  try {
    normalizedOutput = parseJsonOutput(outputText)
  } catch (error) {
    console.error('OpenAI Week Ahead Forecast JSON parse failed', {
      request: requestSummary,
      error: {
        message: error instanceof Error ? truncateForError(error.message) : 'Unknown parse error',
        textLength: outputText.length,
        preview: truncateForError(stripJsonCodeFence(outputText), 180),
      },
    })
    throw new Error('OpenAI week forecast response did not contain valid JSON', { cause: error })
  }

  const rawCards = Array.isArray(normalizedOutput.cards)
    ? normalizedOutput.cards
    : Array.isArray(normalizedOutput.requiredCards) || Array.isArray(normalizedOutput.optionalCards)
      ? [
          ...(Array.isArray(normalizedOutput.requiredCards) ? normalizedOutput.requiredCards : []),
          ...(Array.isArray(normalizedOutput.optionalCards) ? normalizedOutput.optionalCards : []),
        ]
      : Array.isArray(normalizedOutput)
        ? normalizedOutput
        : normalizedOutput.card
          ? [normalizedOutput.card]
          : []

  if (!rawCards.length) {
    return ensureRequiredWeekCards(context, [
      buildDeterministicCard(context, 'data_quality_issues', {
        title: 'Data Quality Issues',
        short: 'OpenAI did not return an actionable weekly forecast card set.',
        details: 'Northline kept a safe fallback rather than accepting an empty forecast.',
        why: 'A weekly forecast needs at least the required planning cards.',
        recommendedAction: 'Review source data and try Week Ahead again after the cooldown.',
        urgency: 2,
      }, 'live'),
    ], 'live')
  }

  const acceptedCards = normalizeWeekForecastCards(rawCards, 'live', context)

  if (!acceptedCards.length) {
    return ensureRequiredWeekCards(context, buildDeterministicWeekForecastCards(context, 'live'), 'live')
  }

  return ensureRequiredWeekCards(context, acceptedCards, 'live')
}

async function generateLiveWeekForecast(context) {
  const fallbackModel = getEnvString('OPENAI_BRIEFING_MODEL', DEFAULT_OPENAI_WEEK_FORECAST_MODEL)
  const fallbackReasoningLevel = getEnvString(
    'OPENAI_REASONING_LEVEL',
    DEFAULT_OPENAI_WEEK_FORECAST_REASONING_LEVEL,
  )
  const model = getEnvString('OPENAI_WEEK_FORECAST_MODEL', fallbackModel)
  const reasoningLevel = getEnvString('OPENAI_WEEK_FORECAST_REASONING_LEVEL', fallbackReasoningLevel)

  try {
    return await requestOpenAiWeekForecast(context, {
      model,
      reasoningLevel,
      includeReasoning: true,
    })
  } catch (error) {
    const summary = error?.summary

    if (summary && isReasoningCompatibilityError(summary)) {
      return requestOpenAiWeekForecast(context, {
        model,
        reasoningLevel,
        includeReasoning: false,
      })
    }

    throw error
  }
}

function buildContextSummary(context) {
  return {
    forecastDateKey: context.forecastDateKey,
    window: context.window,
    inputChars: measureContextSize(context),
    dataQualityIssues: context.dataQuality.length,
  }
}

export async function generateWeekAheadForecast({ body = {} } = {}) {
  const now = parseDate(body.currentDate) ?? new Date()
  const sourceSnapshots = await gatherBriefingSourceSnapshots()
  const compactContext = buildCompactWeekAheadContext({
    body,
    sourceSnapshots,
    now,
  })
  const syncedAt = new Date().toISOString()
  const contextSummary = buildContextSummary(compactContext)

  if (!process.env.OPENAI_API_KEY) {
    return buildWeekForecastResponse({
      mode: 'mock',
      status: 'mock',
      cards: ensureRequiredWeekCards(
        compactContext,
        buildDeterministicWeekForecastCards(compactContext, 'mock'),
        'mock',
        syncedAt,
      ),
      syncedAt,
      sourceStatuses: compactContext.sourceModes,
      summary: 'Week Ahead Forecast is using mock cards because no OpenAI key is configured.',
      message: 'OPENAI_API_KEY is not configured, so the backend returned a compact mock Week Ahead Forecast.',
      contextSummary,
    })
  }

  try {
    const liveCards = await generateLiveWeekForecast(compactContext)

    return buildWeekForecastResponse({
      mode: 'live',
      status: 'live',
      cards: liveCards,
      syncedAt,
      sourceStatuses: compactContext.sourceModes,
      summary:
        liveCards.length > 0
          ? 'Week Ahead Forecast refreshed.'
          : 'Week Ahead Forecast found no strong planning cards.',
      message: 'Week Ahead Forecast generated with a backend-only OpenAI request.',
      contextSummary,
    })
  } catch (error) {
    return buildWeekForecastResponse({
      mode: 'fallback',
      status: 'error',
      cards: ensureRequiredWeekCards(
        compactContext,
        buildDeterministicWeekForecastCards(compactContext, 'fallback'),
        'fallback',
        syncedAt,
      ),
      syncedAt,
      sourceStatuses: compactContext.sourceModes,
      summary: 'Week Ahead Forecast fell back to deterministic cards after a live request issue.',
      message:
        error instanceof Error
          ? `${error.message}. Returned a safe fallback Week Ahead Forecast.`
          : 'OpenAI week forecast failed. Returned a safe fallback Week Ahead Forecast.',
      contextSummary,
    })
  }
}
