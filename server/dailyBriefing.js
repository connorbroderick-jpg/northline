import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { getBrownDiningSnapshot } from './brownDining.js'
import { getBrownEventsSnapshot } from './brownEvents.js'
import { getGoogleCalendarSnapshot } from './googleCalendar.js'
import { getGoogleSheetsSnapshot } from './googleSheets.js'
import { getTodoistTasksSnapshot } from './todoistTasks.js'
import { getWhoopSnapshot } from './whoop.js'
import { getRuntimeDataPath } from './runtimePaths.js'
import { buildScheduleEngine } from './scheduleEngine.js'
import { getOpenAiRouteConfig } from './openAiRouteConfig.js'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const BRIEFING_MAX_OUTPUT_TOKENS = 2200
const BRIEFING_CONTEXT_CHAR_BUDGET = 8500
const DEFAULT_OPENAI_BRIEFING_MODEL = 'gpt-5-mini'
const DEFAULT_OPENAI_REASONING_LEVEL = 'low'
const BRIEFING_PROMPT_VERSION = 'daily-briefing-v2.0'
const AI_BRIEFING_CACHE_PATH = getRuntimeDataPath('cache', 'daily-ai-briefing-v2-cache.json')
const AI_BRIEFING_HISTORY_PATH = getRuntimeDataPath('cache', 'daily-ai-briefing-v2-history.json')
const AI_BRIEFING_HISTORY_LIMIT = 14
const DEFAULT_AI_CACHE_MINUTES = 60
const DEFAULT_AI_DAILY_GENERATION_LIMIT = 4
const MAX_AI_BRIEFING_CARDS = 4
const MAX_OPENAI_ERROR_MESSAGE_LENGTH = 240
const MAX_FEEDBACK_SUMMARY_CHARS = 900
const MAX_AI_PREFERENCE_SUMMARY_CHARS = 1000
const WAITING_FOLLOW_UP_THRESHOLD_DAYS = 7
const WAITING_DUE_SOON_DAYS = 3
const DEFAULT_AI_BRIEFING_CATEGORY = 'AI'
const DEFAULT_AI_BRIEFING_DECISION_LABEL = 'Insight'
const DEFAULT_AI_BRIEFING_SOURCE = 'AI Briefing'
const MAX_MANUAL_READINESS_CHARS = 500
const AI_BRIEFING_V2_TYPES = [
  'plan',
  'focus',
  'risk',
  'review',
  'progress',
  'schedule',
  'workout',
  'recovery',
  'event',
  'food',
  'ignore',
  'conflict',
  'cleanup',
]
const AI_BRIEFING_V2_LABELS = {
  plan: 'Plan',
  focus: 'Focus',
  risk: 'Risk',
  review: 'Review',
  progress: 'Progress',
  schedule: 'Schedule',
  workout: 'Workout',
  recovery: 'Recovery',
  event: 'Event',
  food: 'Food',
  ignore: 'Ignore',
  conflict: 'Conflict',
  cleanup: 'Cleanup',
}
const AI_BRIEFING_V2_CARD_ORDER = [
  'plan',
  'schedule',
  'focus',
  'risk',
  'conflict',
  'review',
  'progress',
  'workout',
  'recovery',
  'event',
  'food',
  'ignore',
  'cleanup',
]
const AI_BRIEFING_V2_ALLOWED_CONFIDENCE = ['low', 'medium', 'high']
const REQUIRED_CARD_TYPES = [
  'todays_move',
  'best_block',
  'constraint',
  'cleanup',
  'ignore_today',
]
const CARD_GROUPS = ['required', 'optional']
const DECISION_LABELS = [
  'Next best action',
  'At risk',
  'Use this block',
  'Review before it fades',
  'Plan around this',
  'Food pick',
  'Campus opportunity',
  'Can wait',
  'Waiting on',
  'Daily plan',
  'One-off signal',
  'Weekly load',
  'Focus check',
  "Today's Move",
  'Best Block',
  'Constraint',
  'Cleanup',
  'Ignore Today',
]

function startOfLocalDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addDays(date, days) {
  const nextDate = new Date(date)
  nextDate.setDate(nextDate.getDate() + days)
  return nextDate
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60000)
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

function getDaysUntil(value, now) {
  const date = parseDate(value)

  if (!date) {
    return null
  }

  const todayStart = startOfLocalDay(now).getTime()
  const targetStart = startOfLocalDay(date).getTime()

  return Math.ceil((targetStart - todayStart) / DAY_IN_MS)
}

function isSameLocalDay(value, now) {
  const date = parseDate(value)

  if (!date) {
    return false
  }

  return startOfLocalDay(date).getTime() === startOfLocalDay(now).getTime()
}

function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function getMinutesUntil(value, now) {
  const date = parseDate(value)

  if (!date) {
    return null
  }

  return Math.round((date.getTime() - now.getTime()) / 60000)
}

function sortByDate(left, right) {
  return (parseDate(left.start ?? left.dueDate)?.getTime() ?? Infinity) -
    (parseDate(right.start ?? right.dueDate)?.getTime() ?? Infinity)
}

function truncateText(value, maxLength = 240) {
  const normalizedValue = String(value ?? '').replace(/\s+/g, ' ').trim()

  if (normalizedValue.length <= maxLength) {
    return normalizedValue
  }

  return `${normalizedValue.slice(0, maxLength - 3).trimEnd()}...`
}

function compactFeedbackSummary(value) {
  return truncateText(value, MAX_FEEDBACK_SUMMARY_CHARS)
}

function compactAiPreferenceSummary(value) {
  return truncateText(value, MAX_AI_PREFERENCE_SUMMARY_CHARS)
}

function compactManualReadiness(value) {
  return normalizeOptionalText(value, MAX_MANUAL_READINESS_CHARS)
}

function compactSourceFailures(body = {}, sourceSnapshots = {}) {
  const frontendFailures = Array.isArray(body.sourceRefreshFailures)
    ? body.sourceRefreshFailures
    : Array.isArray(body.failedSources)
      ? body.failedSources
      : []
  const backendFailures = Object.entries(sourceSnapshots)
    .filter(([, result]) => result?.mode === 'error')
    .map(([name, result]) => ({
      source: name,
      message: result?.error || result?.snapshot?.message || 'Source failed to load.',
    }))

  return [...frontendFailures, ...backendFailures]
    .map((failure) => {
      if (typeof failure === 'string') {
        return { source: normalizeOptionalText(failure, 64), message: 'Source refresh failed.' }
      }

      return {
        source: normalizeOptionalText(failure?.source || failure?.name || failure?.label, 64),
        message: normalizeOptionalText(failure?.message || failure?.reason || failure?.error, 160) || 'Source refresh failed.',
      }
    })
    .filter((failure) => failure.source || failure.message)
    .slice(0, 5)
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

function toSingleLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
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

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value))
}

function normalizeOptionalText(value, maxLength = 240) {
  const normalizedValue = toSingleLine(value)
  return normalizedValue ? truncateText(normalizedValue, maxLength) : null
}

function normalizeStringList(value, maxItems = 6, maxItemLength = 80) {
  if (!Array.isArray(value)) {
    return []
  }

  return [...new Set(value.map((item) => normalizeOptionalText(item, maxItemLength)).filter(Boolean))].slice(
    0,
    maxItems,
  )
}

function truncateCardText(value, maxLength = 240) {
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

function normalizeBulletList(value, maxItems = 4, maxItemLength = 160) {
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

function normalizeCardText(value, maxLength = 240) {
  if (Array.isArray(value)) {
    const bullets = normalizeBulletList(value, 8, Math.min(240, maxLength))

    return bullets.length ? bullets.join('\n') : null
  }

  const normalizedValue = String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return normalizedValue ? truncateCardText(normalizedValue, maxLength) : null
}

function isValidIsoDateTime(value) {
  return Boolean(value) && !Number.isNaN(new Date(value).getTime())
}

function isOpenStatus(status) {
  const normalizedStatus = String(status ?? '').toLowerCase()

  return !['done', 'complete', 'completed', 'submitted', 'closed', 'archived'].some((closedStatus) =>
    normalizedStatus.includes(closedStatus),
  )
}

function getPriorityValue(row) {
  return typeof row?.priorityValue === 'number' ? row.priorityValue : Number(row?.priority) || 1
}

function compactTask(task) {
  return {
    title: task.content,
    project: task.projectName || null,
    labels: normalizeStringList(task.labels, 5, 40),
    priority: task.priority,
    dueDate: task.dueDate || null,
    todoistDateMeaning: task.dueDate
      ? 'scheduled/planned Todoist date, not a hard deadline unless the task text explicitly says deadline or due'
      : null,
    ageDays: typeof task.ageDays === 'number' ? task.ageDays : null,
    url: task.url || null,
    note: truncateText(task.description, 120) || null,
  }
}

function getTaskSearchText(task) {
  return [
    task.content,
    task.description,
    task.projectName,
    ...(Array.isArray(task.labels) ? task.labels : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function isWaitingTask(task) {
  const searchText = getTaskSearchText(task)
  return [
    'waiting',
    'blocked',
    'follow up',
    'follow-up',
    'awaiting',
    'on hold',
    'pending reply',
  ].some((term) => searchText.includes(term))
}

function getWaitingReason(task, now) {
  const reasons = []
  const daysUntilDue = getDaysUntil(task.dueDate, now)
  const ageDays = typeof task.ageDays === 'number' ? task.ageDays : null
  const searchText = getTaskSearchText(task)

  if (task.isOverdue || (typeof daysUntilDue === 'number' && daysUntilDue < 0)) {
    reasons.push('past dated follow-up')
  } else if (typeof daysUntilDue === 'number' && daysUntilDue <= 1) {
    reasons.push('dated today or tomorrow')
  } else if (typeof daysUntilDue === 'number' && daysUntilDue <= WAITING_DUE_SOON_DAYS) {
    reasons.push(`dated within ${WAITING_DUE_SOON_DAYS} days`)
  }

  if (typeof ageDays === 'number' && ageDays > 14) {
    reasons.push('waiting more than 14 days')
  } else if (typeof ageDays === 'number' && ageDays > WAITING_FOLLOW_UP_THRESHOLD_DAYS) {
    reasons.push(`waiting more than ${WAITING_FOLLOW_UP_THRESHOLD_DAYS} days`)
  }

  if (['follow up', 'follow-up', 'check status', 'status email', 'portal'].some((term) => searchText.includes(term))) {
    reasons.push('notes suggest follow-up')
  }

  if (['deadline', 'application', 'interview', 'opportunity', 'tryout', 'walk on', 'walk-on'].some((term) =>
    searchText.includes(term),
  )) {
    reasons.push('time-sensitive opportunity')
  }

  return [...new Set(reasons)]
}

function getWaitingAiInclusion(task, now) {
  const daysUntilDue = getDaysUntil(task.dueDate, now)

  if (task.isOverdue || (typeof daysUntilDue === 'number' && daysUntilDue < 0)) {
    return {
      timeSensitive: true,
      reasonIncluded: 'overdue',
    }
  }

  if (typeof daysUntilDue === 'number' && daysUntilDue === 0) {
    return {
      timeSensitive: true,
      reasonIncluded: 'dated today',
    }
  }

  if (typeof daysUntilDue === 'number' && daysUntilDue === 1) {
    return {
      timeSensitive: true,
      reasonIncluded: 'dated tomorrow',
    }
  }

  if (typeof daysUntilDue === 'number' && daysUntilDue >= 2 && daysUntilDue <= WAITING_DUE_SOON_DAYS) {
    return {
      timeSensitive: true,
      reasonIncluded: 'dated within 3 days',
    }
  }

  const explicitFollowUpText = [
    task.description,
    task.note,
    task.notes,
    ...(Array.isArray(task.labels) ? task.labels : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  if (['follow up', 'follow-up', 'followup', 'check status', 'status email', 'portal'].some((term) =>
    explicitFollowUpText.includes(term),
  )) {
    return {
      timeSensitive: true,
      reasonIncluded: 'follow-up needed',
    }
  }

  return {
    timeSensitive: false,
    reasonIncluded: null,
  }
}

function compactWaitingTask(task, now) {
  const reasons = getWaitingReason(task, now)
  const daysUntilDue = getDaysUntil(task.dueDate, now)
  const aiInclusion = getWaitingAiInclusion(task, now)

  return {
    ...compactTask(task),
    type: 'waiting',
    waiting: true,
    blocked: true,
    timeSensitive: aiInclusion.timeSensitive,
    reasonIncluded: aiInclusion.reasonIncluded,
    followUpNeeded: aiInclusion.timeSensitive,
    daysUntilDue,
    reason: reasons.join(', ') || 'waiting label/status; blocked until external response',
  }
}

function sortTaskSignals(left, right) {
  if ((right.priority ?? 0) !== (left.priority ?? 0)) {
    return (right.priority ?? 0) - (left.priority ?? 0)
  }

  if ((left.ageDays ?? -1) !== (right.ageDays ?? -1)) {
    return (right.ageDays ?? -1) - (left.ageDays ?? -1)
  }

  return (parseDate(left.dueDate)?.getTime() ?? Infinity) - (parseDate(right.dueDate)?.getTime() ?? Infinity)
}

function compactTodoist(tasks = [], now = new Date()) {
  const dueSoonLimit = addDays(startOfLocalDay(now), 4)
  const waitingTasks = tasks.filter(isWaitingTask)
  const compactedWaitingTasks = waitingTasks.sort(sortTaskSignals).map((task) => compactWaitingTask(task, now))
  const aiIncludedWaitingTasks = compactedWaitingTasks.filter((task) => task.timeSensitive)
  const waitingDueSoonTasks = aiIncludedWaitingTasks.filter(
    (task) => typeof task.daysUntilDue === 'number' && task.daysUntilDue >= 0 && task.daysUntilDue <= WAITING_DUE_SOON_DAYS,
  )
  const followUpNeededTasks = aiIncludedWaitingTasks.filter((task) => task.followUpNeeded)
  const actionableTasks = tasks.filter((task) => !isWaitingTask(task))
  const dueSoonTasks = actionableTasks.filter((task) => {
    const dueDate = parseDate(task.dueDate)

    return dueDate && dueDate >= startOfLocalDay(now) && dueDate < dueSoonLimit
  })
  const dueTodayTasks = actionableTasks.filter((task) => isSameLocalDay(task.dueDate, now))
  const overdue = actionableTasks.filter((task) => task.isOverdue).sort(sortTaskSignals).slice(0, 4).map(compactTask)
  const dueToday = dueTodayTasks.sort(sortTaskSignals).slice(0, 4).map(compactTask)
  const highPriority = actionableTasks
    .filter((task) => task.priority >= 4 && !task.isOverdue)
    .sort(sortTaskSignals)
    .slice(0, 3)
    .map(compactTask)
  const stale = actionableTasks
    .filter((task) => typeof task.ageDays === 'number' && task.ageDays >= 7 && !task.isOverdue)
    .sort(sortTaskSignals)
    .slice(0, 2)
    .map(compactTask)
  const dueSoon = dueSoonTasks
    .filter((task) => task.priority >= 2 || task.projectName || task.description)
    .sort(sortTaskSignals)
    .slice(0, 3)
    .map(compactTask)
  const normalFallback =
    overdue.length + dueToday.length + highPriority.length + stale.length + dueSoon.length + waitingTasks.length <= 2
      ? actionableTasks
          .filter((task) => !task.isOverdue && task.priority <= 2)
          .sort(sortTaskSignals)
          .slice(0, 2)
          .map(compactTask)
      : []

  return {
    overdue,
    dueToday,
    highPriority,
    stale,
    dueSoon,
    waitingTasksFound: waitingTasks.length,
    waitingTasksExcludedFromAi: Math.max(0, waitingTasks.length - aiIncludedWaitingTasks.length),
    waitingTasksIncludedDueToExceptions: aiIncludedWaitingTasks.length,
    waitingCount: aiIncludedWaitingTasks.length,
    waitingTasks: aiIncludedWaitingTasks.slice(0, 5),
    waiting: aiIncludedWaitingTasks.slice(0, 5),
    oldWaitingTasks: [],
    waitingDueSoonTasks: waitingDueSoonTasks.slice(0, 3),
    followUpNeededTasks: followUpNeededTasks.slice(0, 3),
    lowPriorityFallback: normalFallback,
  }
}

function compactAssignment(row, now) {
  const daysUntilDue = getDaysUntil(row.dueDate, now)
  const estimatedMinutes = inferEstimatedMinutes(row.estimatedTimeCommitment)

  return {
    assignment: row.assignment,
    course: row.course || null,
    status: row.status || null,
    priority: getPriorityValue(row),
    type: row.type || null,
    dueDate: row.dueDate || null,
    daysUntilDue,
    isOverdue: typeof daysUntilDue === 'number' && daysUntilDue < 0,
    isDueToday: typeof daysUntilDue === 'number' && daysUntilDue === 0,
    estimatedTime: row.estimatedTimeCommitment || null,
    estimatedMinutes,
    isHighEstimatedTime: typeof estimatedMinutes === 'number' && estimatedMinutes >= 90,
    note: truncateText(row.notes, 120) || null,
  }
}

function compactExam(row, now) {
  const daysUntilExam = getDaysUntil(row.date ?? row.examDate ?? row.dueDate, now)

  return {
    exam: row.title ?? row.exam ?? row.name ?? null,
    course: row.course || null,
    status: row.status || null,
    priority: getPriorityValue(row),
    type: row.type || null,
    date: row.date ?? row.examDate ?? row.dueDate ?? null,
    daysUntilExam,
    topics: normalizeOptionalText(row.topics, 140),
    note: truncateText(row.notes, 120) || null,
  }
}

function inferEstimatedMinutes(value) {
  const normalizedValue = String(value ?? '').toLowerCase()

  if (!normalizedValue) {
    return null
  }

  const hourMatch = normalizedValue.match(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours)/)
  const minuteMatch = normalizedValue.match(/(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes)/)
  const hours = hourMatch ? Number(hourMatch[1]) * 60 : 0
  const minutes = minuteMatch ? Number(minuteMatch[1]) : 0
  const totalMinutes = hours + minutes

  if (totalMinutes > 0) {
    return Math.round(totalMinutes)
  }

  const plainNumber = Number(normalizedValue)
  return Number.isFinite(plainNumber) && plainNumber > 0 ? Math.round(plainNumber) : null
}

function isActiveProjectStatus(status) {
  const normalizedStatus = String(status ?? '').toLowerCase()

  return ['active', 'in progress', 'current', 'ongoing'].some((activeStatus) =>
    normalizedStatus.includes(activeStatus),
  )
}

function isRelevantSetting(setting) {
  const searchText = `${setting.setting} ${setting.notes}`.toLowerCase()

  return [
    'wake',
    'sleep',
    'deep work',
    'workout',
    'focus goal',
    'risk tolerance',
    'stale threshold',
    'project stale',
    'dining',
    'campus event',
    'event interest',
    'insight style',
    'require why',
    'why shown',
  ].some((keyword) => searchText.includes(keyword))
}

function compactWaitingApplication(application) {
  const searchText = `${application.status} ${application.notes}`.toLowerCase()
  const reasons = []

  if (['follow up', 'follow-up', 'check status', 'portal', 'status email'].some((term) => searchText.includes(term))) {
    reasons.push('notes suggest follow-up')
  }

  if (['deadline', 'interview', 'offer'].some((term) => searchText.includes(term))) {
    reasons.push('time-sensitive opportunity')
  }

  return {
    company: application.company,
    position: application.position || null,
    status: application.status || null,
    location: application.location || null,
    type: 'waiting',
    blocked: true,
    followUpNeeded: reasons.length > 0,
    reason: reasons.join(', ') || 'waiting status; blocked until external response',
    note: truncateText(application.notes, 100) || null,
  }
}

function getUnderstandingSignal(topic) {
  const candidates = [topic.level, topic.understanding, topic.mastery, topic.confidence]
    .map((value) => normalizeOptionalText(value, 48))
    .filter(Boolean)

  return candidates[0] ?? null
}

function normalizeCheckboxValue(value) {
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
  if (!isOpenStatus(topic.status)) {
    return true
  }

  const searchText = `${topic.status ?? ''} ${topic.notes ?? ''}`.toLowerCase()

  return /\b(ignore|ignored|skip|skipped|archived?)\b/.test(searchText)
}

function compactUndigitizedTopic(topic, now = new Date()) {
  return {
    topic: normalizeOptionalText(topic.topic, 80),
    course: normalizeOptionalText(topic.course, 50),
    level: getUnderstandingSignal(topic),
    priority: getPriorityValue(topic),
    reviewDate: normalizeOptionalText(topic.reviewDate, 40),
    daysUntilReview: getDaysUntil(topic.reviewDate, now),
  }
}

function buildTopicDigitizationSignal(topics = [], now = new Date()) {
  const undigitizedTopics = topics
    .filter((topic) => topic.topic && !isIgnoredTopic(topic) && !normalizeCheckboxValue(topic.obsidian))
    .map((topic) => compactUndigitizedTopic(topic, now))
    .sort((left, right) => {
      if ((left.daysUntilReview ?? 99) !== (right.daysUntilReview ?? 99)) {
        return (left.daysUntilReview ?? 99) - (right.daysUntilReview ?? 99)
      }

      return right.priority - left.priority
    })

  return {
    undigitizedTopicCount: undigitizedTopics.length,
    highPriorityUndigitizedTopics: undigitizedTopics
      .filter((topic) => topic.priority >= 3)
      .slice(0, 3),
    reviewDueUndigitizedTopics: undigitizedTopics
      .filter((topic) => topic.daysUntilReview !== null && topic.daysUntilReview <= 3)
      .slice(0, 3),
  }
}

function compactSheets(tabs = {}, now = new Date()) {
  const assignments = Array.isArray(tabs.assignments) ? tabs.assignments : []
  const exams = Array.isArray(tabs.exams) ? tabs.exams : []
  const topics = Array.isArray(tabs.topics) ? tabs.topics : []
  const projects = Array.isArray(tabs.projects) ? tabs.projects : []
  const admin = Array.isArray(tabs.admin) ? tabs.admin : []
  const applications = Array.isArray(tabs.applications) ? tabs.applications : []
  const settings = Array.isArray(tabs.settings) ? tabs.settings : []
  const actionableStatuses = [
    'active',
    'applied',
    'draft',
    'follow',
    'follow-up',
    'interview',
    'in progress',
    'next step',
    'pending',
    'waiting',
  ]
  const relevantPreferences = settings
    .filter((setting) => setting.setting && setting.value && isRelevantSetting(setting))
    .slice(0, 12)
    .map((setting) => ({
      setting: setting.setting,
      value: setting.value,
      note: truncateText(setting.notes, 80) || null,
    }))
  const projectStaleThreshold =
    relevantPreferences
      .map((setting) =>
        String(setting.setting).toLowerCase().includes('project') &&
        String(setting.setting).toLowerCase().includes('stale')
          ? Number(String(setting.value).match(/\d+/)?.[0])
          : null,
      )
      .find((value) => Number.isFinite(value) && value > 0) ?? 4
  const activeProjects = projects
    .filter((project) => project.project && isOpenStatus(project.status) && isActiveProjectStatus(project.status))
    .map((project) => {
      const daysUntilDeadline = getDaysUntil(project.deadline, now)
      const lastWorkDate = parseDate(project.lastWork)
      const daysSinceWork = lastWorkDate
        ? Math.max(0, Math.floor((startOfLocalDay(now).getTime() - startOfLocalDay(lastWorkDate).getTime()) / DAY_IN_MS))
        : null

      return {
        project: project.project,
        category: project.category || null,
        status: project.status || null,
        priority: getPriorityValue(project),
        deadline: project.deadline || null,
        daysUntilDeadline,
        daysSinceWork,
        isStale: typeof daysSinceWork === 'number' && daysSinceWork >= projectStaleThreshold,
        hoursPerWeek: project.hoursPerWeek || null,
        nextStep: truncateText(project.nextStep, 100) || null,
        note: truncateText(project.notes, 120) || null,
      }
    })
    .sort((left, right) => {
      if ((left.daysUntilDeadline ?? 99) !== (right.daysUntilDeadline ?? 99)) {
        return (left.daysUntilDeadline ?? 99) - (right.daysUntilDeadline ?? 99)
      }

      if ((right.priority ?? 0) !== (left.priority ?? 0)) {
        return (right.priority ?? 0) - (left.priority ?? 0)
      }

      return (right.daysSinceWork ?? 0) - (left.daysSinceWork ?? 0)
    })

  const topicDigitizationSignal = buildTopicDigitizationSignal(topics, now)

  return {
    assignments: assignments
      .filter((assignment) => assignment.assignment && isOpenStatus(assignment.status))
      .map((assignment) => compactAssignment(assignment, now))
      .filter(
        (assignment) =>
          (assignment.daysUntilDue !== null && assignment.daysUntilDue <= 7) ||
          assignment.priority >= 3 ||
          assignment.isHighEstimatedTime,
      )
      .sort((left, right) => {
        if ((left.daysUntilDue ?? 99) !== (right.daysUntilDue ?? 99)) {
          return (left.daysUntilDue ?? 99) - (right.daysUntilDue ?? 99)
        }

        return right.priority - left.priority
      })
      .slice(0, 5),
    topicsForReview: topics
      .filter((topic) => topic.topic && isOpenStatus(topic.status))
      .map((topic) => ({
        topic: topic.topic,
        course: topic.course || null,
        understandingSignal: getUnderstandingSignal(topic),
        priority: getPriorityValue(topic),
        reviewDate: topic.reviewDate || null,
        daysUntilReview: getDaysUntil(topic.reviewDate, now),
        note: truncateText(topic.notes, 120) || null,
      }))
      .filter(
        (topic) =>
          (topic.daysUntilReview !== null && topic.daysUntilReview <= 2) ||
          topic.priority >= 3 ||
          String(topic.understandingSignal).toLowerCase().includes('shaky') ||
          String(topic.understandingSignal).toLowerCase().includes('low'),
      )
      .sort((left, right) => {
        if ((left.daysUntilReview ?? 99) !== (right.daysUntilReview ?? 99)) {
          return (left.daysUntilReview ?? 99) - (right.daysUntilReview ?? 99)
        }

        return right.priority - left.priority
      })
      .slice(0, 3),
    exams: exams
      .filter((exam) => (exam.title || exam.exam || exam.name) && isOpenStatus(exam.status))
      .map((exam) => compactExam(exam, now))
      .filter(
        (exam) =>
          (exam.daysUntilExam !== null && exam.daysUntilExam >= 0 && exam.daysUntilExam <= 7) ||
          exam.priority >= 3,
      )
      .sort((left, right) => {
        if ((left.daysUntilExam ?? 99) !== (right.daysUntilExam ?? 99)) {
          return (left.daysUntilExam ?? 99) - (right.daysUntilExam ?? 99)
        }

        return right.priority - left.priority
      })
      .slice(0, 4),
    undigitizedTopicCount: topicDigitizationSignal.undigitizedTopicCount,
    highPriorityUndigitizedTopics: topicDigitizationSignal.highPriorityUndigitizedTopics,
    reviewDueUndigitizedTopics: topicDigitizationSignal.reviewDueUndigitizedTopics,
    activeProjects: activeProjects.slice(0, 4),
    projectsAtRisk: activeProjects
      .filter(
        (project) =>
          (project.daysUntilDeadline !== null && project.daysUntilDeadline <= 14) ||
          project.priority >= 3 ||
          project.isStale,
      )
      .slice(0, 4),
    projectSummary: {
      activeProjectCount: activeProjects.length,
      hasActiveProjects: activeProjects.length > 0,
      noActiveProjects: activeProjects.length === 0,
      staleThresholdDays: projectStaleThreshold,
    },
    adminDeadlines: admin
      .filter((item) => item.item && isOpenStatus(item.status))
      .map((item) => ({
        item: item.item,
        area: item.area || null,
        status: item.status || null,
        priority: getPriorityValue(item),
        deadline: item.deadline || null,
        daysUntilDeadline: getDaysUntil(item.deadline, now),
        note: truncateText(item.notes, 100) || null,
      }))
      .filter(
        (item) =>
          (item.daysUntilDeadline !== null && item.daysUntilDeadline <= 7) ||
          item.priority >= 3,
      )
      .sort((left, right) => {
        if ((left.daysUntilDeadline ?? 99) !== (right.daysUntilDeadline ?? 99)) {
          return (left.daysUntilDeadline ?? 99) - (right.daysUntilDeadline ?? 99)
        }

        return right.priority - left.priority
      })
      .slice(0, 4),
    applicationsNeedingFollowUp: applications
      .filter((application) => {
        const searchText = `${application.status} ${application.notes}`.toLowerCase()

        return application.company && actionableStatuses.some((status) => searchText.includes(status))
      })
      .map((application) => ({
        company: application.company,
        position: application.position || null,
        status: application.status || null,
        location: application.location || null,
        note: truncateText(application.notes, 100) || null,
      }))
      .slice(0, 2),
    waitingApplications: applications
      .filter((application) => {
        const searchText = `${application.status} ${application.notes}`.toLowerCase()

        return (
          application.company &&
          ['waiting', 'blocked', 'awaiting', 'pending reply', 'follow-up', 'follow up'].some((status) =>
            searchText.includes(status),
          )
        )
      })
      .map(compactWaitingApplication)
      .filter((application) => application.followUpNeeded)
      .slice(0, 2),
    preferences: relevantPreferences,
  }
}

function compactEvent(event) {
  return {
    title: event.title,
    start: event.start,
    end: event.end || null,
    location: event.location || null,
    url: event.url || null,
    isAllDay: Boolean(event.isAllDay),
    note: truncateText(event.description, 100) || null,
  }
}

function formatBriefingTime(date) {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function getDaypart(date) {
  const hour = date.getHours()

  if (hour < 12) {
    return 'morning'
  }

  if (hour < 17) {
    return 'afternoon'
  }

  return 'evening'
}

function buildWindowSuggestion(block, suggestedUse, minutes, offsetMinutes = 0) {
  const blockStart = parseDate(block.start)
  const blockEnd = parseDate(block.end)

  if (!blockStart || !blockEnd) {
    return null
  }

  const start = addMinutes(blockStart, offsetMinutes)
  const end = addMinutes(start, minutes)

  if (end > blockEnd) {
    return null
  }

  const isLargeBlock = (block.durationMinutes ?? 0) >= 180
  const daypart = getDaypart(start)
  const activityType =
    suggestedUse === 'Recovery block'
      ? 'recovery'
      : suggestedUse === 'Workout block'
        ? 'workout'
        : suggestedUse === 'Light admin block'
          ? 'light_admin'
          : suggestedUse === 'Deep work block'
            ? 'deep_work'
            : 'focused_task'

  return {
    suggestedUse,
    activityType,
    activitySuggestion: activityType === 'recovery' ? 'mobility, walk, stretch, or light movement' : null,
    label: isLargeBlock
      ? `Large open ${daypart}: ${formatBriefingTime(start)} - ${formatBriefingTime(end)}`
      : `${formatBriefingTime(start)} - ${formatBriefingTime(end)}`,
    start: start.toISOString(),
    end: end.toISOString(),
    estimatedMinutes: minutes,
    sourceBlockLabel: block.label || null,
  }
}

function buildUsableWindows(freeBlocksToday = [], options = {}) {
  const windows = []
  const workoutLoggedToday = Boolean(options.workoutLoggedToday)

  for (const block of freeBlocksToday) {
    const durationMinutes = Number(block.durationMinutes ?? 0)

    if (durationMinutes >= 120) {
      windows.push(buildWindowSuggestion(block, 'Deep work block', Math.min(120, durationMinutes - 15)))
    } else if (durationMinutes >= 75) {
      windows.push(buildWindowSuggestion(block, 'Deep work block', 60))
    } else if (durationMinutes >= 45) {
      windows.push(buildWindowSuggestion(block, 'Focused task block', 45))
    } else if (durationMinutes >= 30) {
      windows.push(buildWindowSuggestion(block, 'Light admin block', 25))
    }

    if (durationMinutes >= 180) {
      windows.push(
        buildWindowSuggestion(
          block,
          workoutLoggedToday ? 'Recovery block' : 'Workout block',
          workoutLoggedToday ? 30 : 45,
          Math.min(150, Math.max(75, durationMinutes - 90)),
        ),
      )
      windows.push(buildWindowSuggestion(block, 'Light admin block', 25, Math.max(0, durationMinutes - 35)))
    }
  }

  return windows.filter(Boolean).slice(0, 5)
}

function compactCalendar(snapshot = {}, now = new Date(), options = {}) {
  const events = Array.isArray(snapshot.events) ? snapshot.events : []
  const freeBlocksToday = Array.isArray(snapshot.freeBlocksToday) ? snapshot.freeBlocksToday : []
  const workoutLoggedToday = Boolean(options.whoop?.workouts?.loggedToday)
  const todayEvents = events
    .filter((event) => isSameLocalDay(event.start, now))
    .sort(sortByDate)
  const timedTodayEvents = todayEvents.filter((event) => !event.isAllDay && event.start && event.end)
  const importantWords = [
    'exam',
    'interview',
    'presentation',
    'deadline',
    'office hours',
    'advisor',
    'lab',
    'review',
    'flight',
    'doctor',
    'meeting',
  ]
  const todayBusyMinutes = timedTodayEvents.reduce((totalMinutes, event) => {
    const start = parseDate(event.start)
    const end = parseDate(event.end)

    if (!start || !end) {
      return totalMinutes
    }

    return totalMinutes + Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60000))
  }, 0)
  const importantEventsWithin7Days = events
    .filter((event) => {
      const daysUntilEvent = getDaysUntil(event.start, now)
      const searchText = `${event.title} ${event.description} ${event.location}`.toLowerCase()

      return (
        daysUntilEvent !== null &&
        daysUntilEvent >= 0 &&
        daysUntilEvent <= 7 &&
        importantWords.some((word) => searchText.includes(word))
      )
    })
    .sort(sortByDate)
    .slice(0, 3)
    .map(compactEvent)
  const todayAnchorEvents = todayEvents
    .filter((event, index) => {
      const searchText = `${event.title} ${event.description} ${event.location}`.toLowerCase()
      return index === 0 || importantWords.some((word) => searchText.includes(word))
    })
    .slice(0, 2)
    .map(compactEvent)
  const todayTimedEvents = timedTodayEvents.slice(0, 8).map(compactEvent)
  const usableWindowsToday = buildUsableWindows(freeBlocksToday, { workoutLoggedToday })
  const bestDeepWorkBlock =
    usableWindowsToday.find((window) => window.suggestedUse === 'Deep work block') ?? null
  const workoutBlock =
    workoutLoggedToday
      ? null
      : usableWindowsToday.find((window) => window.suggestedUse === 'Workout block') ?? null
  const recoveryBlock =
    workoutLoggedToday
      ? usableWindowsToday.find((window) => window.suggestedUse === 'Recovery block') ?? null
      : null
  const lightAdminBlock =
    usableWindowsToday.find((window) => window.suggestedUse === 'Light admin block') ?? null

  return {
    todayScheduleSummary: {
      eventCount: todayEvents.length,
      allDayCount: todayEvents.filter((event) => event.isAllDay).length,
      freeBlocksCount: freeBlocksToday.length,
      totalBusyMinutes: todayBusyMinutes,
      firstEventStart: todayEvents[0]?.start ?? null,
      lastEventEnd: todayEvents.at(-1)?.end ?? null,
      dayShape:
        todayBusyMinutes >= 360
          ? 'busy scheduled day'
          : usableWindowsToday.some((window) => window.suggestedUse === 'Deep work block')
            ? 'large open block available'
            : 'fragmented or light schedule',
    },
    todayTimedEvents,
    usableWindowsToday,
    bestDeepWorkBlock,
    workoutBlock,
    recoveryBlock,
    lightAdminBlock,
    bestUsableWindowToday: usableWindowsToday[0] ?? null,
    nextEvent: snapshot.summary?.nextEvent ?? null,
    busiestDayNext7Days: snapshot.summary?.busiestDay ?? null,
    todayAnchorEvents,
    importantEventsWithin7Days,
  }
}

function compactBrownEvents(events = [], now = new Date()) {
  return events
    .filter((event) => event.relevanceScore > 0 && getDaysUntil(event.start, now) !== null)
    .sort((left, right) => {
      if (right.relevanceScore !== left.relevanceScore) {
        return right.relevanceScore - left.relevanceScore
      }

      return sortByDate(left, right)
    })
    .slice(0, 4)
    .map((event) => ({
      title: event.title,
      start: event.start,
      end: event.end || null,
      location: event.location || null,
      url: event.url || null,
      category: event.category || 'Campus',
      relevanceReasons: (event.relevanceReasons ?? []).slice(0, 4),
      daysUntilEvent: getDaysUntil(event.start, now),
      highlights: truncateText(event.description, 160) || null,
    }))
}

const PRIMARY_DINING_HALLS = [
  { canonical: 'Ratty', mealNames: ['lunch', 'dinner'], aliases: ['ratty', 'sharpe', 'sharpe refectory'] },
  { canonical: 'V-Dub', mealNames: ['lunch', 'dinner'], aliases: ['v-dub', 'vdub', 'verney', 'verney-woolley'] },
  { canonical: 'Ivy', mealNames: ['lunch'], aliases: ['ivy', 'ivy room'] },
  { canonical: 'Andrews', mealNames: ['lunch', 'dinner'], aliases: ['andrews'] },
  { canonical: "Jo's", mealNames: ['dinner'], aliases: ["jo's", 'jos', 'jo’s', 'joes'] },
]

function getDiningHallConfig(diningHall) {
  const normalizedHall = String(diningHall ?? '').toLowerCase()

  return PRIMARY_DINING_HALLS.find((hall) =>
    hall.aliases.some((alias) => normalizedHall.includes(alias)),
  ) ?? null
}

function isMealName(meal, targetMeal) {
  return String(meal.meal ?? '').toLowerCase().includes(targetMeal)
}

function compactMeal(meal, hallConfig) {
  return {
    diningHall: hallConfig?.canonical ?? meal.diningHall,
    sourceDiningHall: meal.diningHall,
    meal: meal.meal,
    date: meal.date,
    mealHours:
      meal.hoursStart || meal.hoursEnd
        ? `${meal.hoursStart || 'open'} - ${meal.hoursEnd || 'close'}`
        : null,
    mainOptions: normalizeStringList(
      (meal.recommendedItems ?? []).length ? meal.recommendedItems : meal.items,
      4,
      70,
    ),
    proteinOptions: normalizeStringList(meal.proteinOptions, 4, 70),
    lessIdealOptions: normalizeStringList(meal.avoidItems, 3, 70),
    fitScore: meal.fitScore ?? null,
  }
}

function compactDining(snapshot = {}, now = new Date()) {
  const meals = Array.isArray(snapshot.meals) ? snapshot.meals : []
  const todayMeals = meals.filter((meal) => isSameLocalDay(meal.date, now))
  const mealsByPeriod = ['lunch', 'dinner'].reduce((periods, mealName) => {
    const primaryMeals = todayMeals
      .map((meal) => ({ meal, hallConfig: getDiningHallConfig(meal.diningHall) }))
      .filter(({ meal, hallConfig }) => hallConfig && hallConfig.mealNames.includes(mealName) && isMealName(meal, mealName))
      .sort((left, right) => {
        const leftIndex = PRIMARY_DINING_HALLS.findIndex((hall) => hall.canonical === left.hallConfig.canonical)
        const rightIndex = PRIMARY_DINING_HALLS.findIndex((hall) => hall.canonical === right.hallConfig.canonical)

        if ((right.meal.fitScore ?? 0) !== (left.meal.fitScore ?? 0)) {
          return (right.meal.fitScore ?? 0) - (left.meal.fitScore ?? 0)
        }

        return leftIndex - rightIndex
      })
      .map(({ meal, hallConfig }) => compactMeal(meal, hallConfig))

    periods[mealName] = primaryMeals
    return periods
  }, {})

  return {
    orientation: 'Main-meal choices only; cafes and grab-and-go should not dominate unless the day clearly needs quick food.',
    lunch: mealsByPeriod.lunch ?? [],
    dinner: mealsByPeriod.dinner ?? [],
    bestMainMealToday: [...(mealsByPeriod.lunch ?? []), ...(mealsByPeriod.dinner ?? [])]
      .slice()
      .sort((left, right) => (right.fitScore ?? 0) - (left.fitScore ?? 0))[0] ?? null,
    primaryHallsIncluded: PRIMARY_DINING_HALLS.map((hall) => hall.canonical),
    availablePrimaryMealCount: [...(mealsByPeriod.lunch ?? []), ...(mealsByPeriod.dinner ?? [])].length,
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
  const hourlyRisks = hourly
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
      condition: entry.condition || null,
      precipitationChance: Number.isFinite(Number(entry.precipitationChance))
        ? Number(entry.precipitationChance)
        : null,
      precipitationType: entry.precipitationType || null,
      windSpeed: Number.isFinite(Number(entry.windSpeed)) ? Number(entry.windSpeed) : null,
    }))
  const dailySummaries = daily.slice(0, 7).map((entry) => ({
    date: entry.date || null,
    label: entry.label || null,
    condition: entry.condition || null,
    high: Number.isFinite(Number(entry.high)) ? Number(entry.high) : null,
    low: Number.isFinite(Number(entry.low)) ? Number(entry.low) : null,
    precipitationChance: Number.isFinite(Number(entry.precipitationChance))
      ? Number(entry.precipitationChance)
      : null,
    precipitationType: entry.precipitationType || null,
    windSpeed: Number.isFinite(Number(entry.windSpeed)) ? Number(entry.windSpeed) : null,
    summary: entry.summary || null,
  }))
  const hasOutdoorWindow =
    riskFlags.has('outdoor_good') ||
    ((condition.includes('clear') || condition.includes('sun')) &&
    Number.isFinite(temperature) &&
    temperature >= 48 &&
    temperature <= 82)
  const affectsPlanning =
    condition.includes('rain') ||
    condition.includes('storm') ||
    condition.includes('snow') ||
    condition.includes('ice') ||
    condition.includes('wind') ||
    temperature <= 35 ||
    temperature >= 88 ||
    low <= 32 ||
    high >= 88 ||
    riskFlags.has('rain_likely') ||
    riskFlags.has('snow_or_ice') ||
    riskFlags.has('high_wind') ||
    riskFlags.has('very_hot') ||
    riskFlags.has('very_cold') ||
    hasOutdoorWindow

  return {
    location: weather.location || null,
    condition: current.condition || weather.condition || null,
    temperature: Number.isFinite(temperature) ? temperature : null,
    high: Number.isFinite(high) ? high : null,
    low: Number.isFinite(low) ? low : null,
    feelsLike: Number.isFinite(Number(current.feelsLike)) ? Number(current.feelsLike) : null,
    precipitationChance: Number.isFinite(Number(current.precipitationChance))
      ? Number(current.precipitationChance)
      : null,
    windSpeed: Number.isFinite(Number(current.windSpeed)) ? Number(current.windSpeed) : null,
    hasOutdoorWindow,
    affectsPlanning,
    hourlyRisks,
    daily: dailySummaries,
    impacts,
    planningSignal:
      riskFlags.has('rain_likely') ||
      riskFlags.has('snow_or_ice') ||
      condition.includes('rain') ||
      condition.includes('storm') ||
      condition.includes('snow')
        ? 'Weather may affect travel or outdoor plans.'
        : hasOutdoorWindow
          ? 'There may be a good outdoor window.'
        : 'Temperature may affect planning.',
  }
}

function compactFocus(focus = {}) {
  const todayTotal = Number(focus.todayMinutes ?? focus.minutesComplete ?? focus.focusTotal ?? 0)
  const weeklyTotal = Number(focus.weeklyMinutes ?? 0)
  const dailyGoal = Number(focus.dailyGoalMinutes ?? focus.goalMinutes ?? 0)
  const safeTodayTotal = Number.isFinite(todayTotal) ? todayTotal : 0
  const safeDailyGoal = Number.isFinite(dailyGoal) ? dailyGoal : 0
  const minutesRemainingToGoal = safeDailyGoal > 0 ? Math.max(0, safeDailyGoal - safeTodayTotal) : null
  const minutesAheadOfGoal = safeDailyGoal > 0 ? Math.max(0, safeTodayTotal - safeDailyGoal) : null

  return {
    todayMinutes: safeTodayTotal,
    weeklyMinutes: Number.isFinite(weeklyTotal) ? weeklyTotal : 0,
    dailyGoalMinutes: safeDailyGoal,
    sessionsToday: Number(focus.sessionsToday ?? 0) || 0,
    weeklySessions: Number(focus.weeklySessions ?? 0) || 0,
    streakDays: Number(focus.streakDays ?? 0) || 0,
    minutesRemainingToGoal,
    minutesAheadOfGoal,
    behindDailyGoal:
      safeDailyGoal > 0 ? safeTodayTotal < safeDailyGoal : false,
    aheadDailyGoal:
      safeDailyGoal > 0 ? safeTodayTotal > safeDailyGoal : false,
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
          hrv: snapshot.recovery.hrv ?? null,
          restingHeartRate: snapshot.recovery.restingHeartRate ?? null,
          label: normalizeOptionalText(snapshot.recovery.statusLabel, 48),
          measuredAt: normalizeOptionalText(snapshot.recovery.measuredAt, 40),
        }
      : null,
    sleep: snapshot.sleep
      ? {
          durationHours: snapshot.sleep.durationHours ?? null,
          sleepPerformancePercentage: snapshot.sleep.sleepPerformancePercentage ?? null,
          sleepNeedHours: snapshot.sleep.sleepNeedHours ?? null,
          sleepEfficiencyPercentage: snapshot.sleep.sleepEfficiencyPercentage ?? null,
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
                kilojoule: snapshot.workouts.latestWorkoutToday.kilojoule ?? null,
                estimatedCalories: snapshot.workouts.latestWorkoutToday.estimatedCalories ?? null,
                startedAt: normalizeOptionalText(snapshot.workouts.latestWorkoutToday.startedAt, 40),
                endedAt: normalizeOptionalText(snapshot.workouts.latestWorkoutToday.endedAt, 40),
                durationMinutes: snapshot.workouts.latestWorkoutToday.durationMinutes ?? null,
              }
            : null,
          latestWorkout: snapshot.workouts.latestWorkout
            ? {
                sportName: normalizeOptionalText(snapshot.workouts.latestWorkout.sportName, 64),
                strain: snapshot.workouts.latestWorkout.strain ?? null,
                kilojoule: snapshot.workouts.latestWorkout.kilojoule ?? null,
                estimatedCalories: snapshot.workouts.latestWorkout.estimatedCalories ?? null,
                startedAt: normalizeOptionalText(snapshot.workouts.latestWorkout.startedAt, 40),
                endedAt: normalizeOptionalText(snapshot.workouts.latestWorkout.endedAt, 40),
                durationMinutes: snapshot.workouts.latestWorkout.durationMinutes ?? null,
              }
            : null,
        }
      : null,
    energy: snapshot.energy
      ? {
          cycleKilojoule: snapshot.energy.cycleKilojoule ?? null,
          estimatedCalories: snapshot.energy.estimatedCalories ?? null,
          workoutKilojouleRecent: snapshot.energy.workoutKilojouleRecent ?? null,
          workoutEstimatedCaloriesRecent: snapshot.energy.workoutEstimatedCaloriesRecent ?? null,
          todayWorkoutEstimatedCalories: snapshot.energy.todayWorkoutEstimatedCalories ?? null,
          outputLabel: normalizeOptionalText(snapshot.energy.outputLabel, 48),
          planningLabels: normalizeStringList(snapshot.energy.planningLabels, 4, 48),
          label: normalizeOptionalText(snapshot.energy.label, 180),
        }
      : null,
    readiness: snapshot.readiness
      ? {
          label: normalizeOptionalText(snapshot.readiness.label, 48),
          trainingSuggestion: normalizeOptionalText(snapshot.readiness.trainingSuggestion, 140),
          workSuggestion: normalizeOptionalText(snapshot.readiness.workSuggestion, 140),
          notes: normalizeStringList(snapshot.readiness.notes, 3, 100),
        }
      : null,
    syncedAt: normalizeOptionalText(snapshot.syncedAt, 40),
  }
}

function compactSettings(settings = {}) {
  return {
    modelPreference: settings.modelPreference ?? null,
    aiEnabled: settings.aiEnabled ?? true,
    model: normalizeOptionalText(settings.model, 80),
    maxAiRefreshesPerDay: Number.isFinite(settings.maxAiRefreshesPerDay)
      ? settings.maxAiRefreshesPerDay
      : Number.isFinite(settings.briefingDailyLimit)
        ? settings.briefingDailyLimit
        : null,
    aiCacheMinutes: Number.isFinite(settings.aiCacheMinutes)
      ? settings.aiCacheMinutes
      : Number.isFinite(settings.briefingCacheMinutes)
        ? settings.briefingCacheMinutes
        : null,
    reasoningLevel: settings.reasoningLevel ?? null,
    autoRefreshEnabled: Boolean(settings.autoRefreshEnabled),
    sleepTime: normalizeOptionalText(settings.sleepTime, 48),
    focusGoal: normalizeOptionalText(settings.focusGoal, 64),
    planningStyle: normalizeOptionalText(settings.planningStyle, 80),
    riskTolerance: normalizeOptionalText(settings.riskTolerance, 80),
  }
}

function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }

  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(',')}}`
  }

  return JSON.stringify(value)
}

function createSha256Hash(value) {
  return crypto.createHash('sha256').update(stableStringify(value)).digest('hex')
}

async function readJsonFile(filePath, fallbackValue) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'))
  } catch {
    return fallbackValue
  }
}

async function writeJsonFile(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

function getLocalDateKey(value = new Date()) {
  const date = parseDate(value) ?? new Date()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${date.getFullYear()}-${month}-${day}`
}

function stripEmptyValues(value) {
  if (Array.isArray(value)) {
    return value.map(stripEmptyValues).filter((item) => {
      if (item === null || item === undefined || item === '') {
        return false
      }

      if (Array.isArray(item)) {
        return item.length > 0
      }

      if (typeof item === 'object') {
        return Object.keys(item).length > 0
      }

      return true
    })
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .map(([key, nestedValue]) => [key, stripEmptyValues(nestedValue)])
        .filter(([, nestedValue]) => {
          if (nestedValue === null || nestedValue === undefined || nestedValue === '') {
            return false
          }

          if (Array.isArray(nestedValue)) {
            return nestedValue.length > 0
          }

          if (typeof nestedValue === 'object') {
            return Object.keys(nestedValue).length > 0
          }

          return true
        }),
    )
  }

  return value
}

function compactNamedItem(item, fallbackType = 'item') {
  const name = normalizeOptionalText(
    item.assignment ?? item.title ?? item.project ?? item.item ?? item.company ?? item.topic ?? item.diningHall,
    100,
  )

  if (!name) {
    return null
  }

  return stripEmptyValues({
    id: normalizeOptionalText(item.id ?? item.sourceId ?? name, 120),
    type: fallbackType,
    name,
    course: normalizeOptionalText(item.course, 64),
    priority: item.priority ?? null,
    status: normalizeOptionalText(item.status, 64),
    dueDate: item.dueDate ?? item.deadline ?? item.reviewDate ?? null,
    daysUntilDue: item.daysUntilDue ?? item.daysUntilDeadline ?? item.daysUntilReview ?? null,
    overdue: Boolean(item.isOverdue),
    estimatedTime: normalizeOptionalText(item.estimatedTime, 48),
    lastWork: normalizeOptionalText(item.lastWork ?? item.daysSinceWork, 80),
    nextStep: normalizeOptionalText(item.nextStep, 140),
    weeklyGoal: normalizeOptionalText(item.hoursPerWeek, 80),
    note: normalizeOptionalText(item.note, 140),
  })
}

function getAssignmentStatusSummary(context) {
  const assignments = context.googleSheets?.assignments ?? []
  const projects = context.googleSheets?.activeProjects ?? []

  return {
    overdueAssignments: assignments.filter((assignment) => assignment.isOverdue).map((assignment) => assignment.assignment).slice(0, 5),
    dueSoonAssignments: assignments
      .filter((assignment) => isNumber(assignment.daysUntilDue) && assignment.daysUntilDue >= 0 && assignment.daysUntilDue <= 3)
      .map((assignment) => assignment.assignment)
      .slice(0, 5),
    activeProjects: projects.map((project) => ({
      project: project.project,
      status: project.status,
      deadline: project.deadline,
      nextStep: project.nextStep,
      daysSinceWork: project.daysSinceWork,
    })).slice(0, 6),
  }
}

function buildHistoryPatternSummary(historyEntries = [], context = {}) {
  const recentEntries = historyEntries.slice(-7)
  const repeatedCards = new Map()
  const repeatedProjectSteps = []
  const staleAssignments = []
  const currentAssignments = new Set((context.googleSheets?.assignments ?? []).map((item) => item.assignment).filter(Boolean))

  for (const entry of recentEntries) {
    for (const title of entry.cardTitles ?? []) {
      const normalizedTitle = String(title ?? '').toLowerCase()
      repeatedCards.set(normalizedTitle, (repeatedCards.get(normalizedTitle) ?? 0) + 1)
    }
  }

  for (const assignment of currentAssignments) {
    const appearances = recentEntries.filter((entry) =>
      JSON.stringify(entry.statusSnapshot ?? {}).toLowerCase().includes(String(assignment).toLowerCase()),
    ).length

    if (appearances >= 2) {
      staleAssignments.push(`${assignment} appeared in ${appearances} recent briefings`)
    }
  }

  const previousSnapshots = recentEntries.map((entry) => entry.statusSnapshot?.activeProjects ?? []).flat()

  for (const project of context.googleSheets?.activeProjects ?? []) {
    if (!project.project || !project.nextStep) {
      continue
    }

    const unchangedCount = previousSnapshots.filter((snapshotProject) =>
      snapshotProject?.project === project.project &&
      snapshotProject?.nextStep === project.nextStep
    ).length

    if (unchangedCount >= 2) {
      repeatedProjectSteps.push(`${project.project} next step unchanged for ${unchangedCount} briefings`)
    }
  }

  return stripEmptyValues({
    recentTopRecommendedItems: recentEntries.map((entry) => entry.topRecommendedItem).filter(Boolean).slice(-5),
    repeatedCardTitles: [...repeatedCards.entries()]
      .filter(([, count]) => count >= 2)
      .map(([title, count]) => ({ title, count }))
      .slice(0, 5),
    staleAssignments: staleAssignments.slice(0, 5),
    unchangedProjectNextSteps: repeatedProjectSteps.slice(0, 5),
  })
}

function getWhoopBand(label, score = null) {
  const normalizedLabel = String(label ?? '').toLowerCase()

  if (normalizedLabel.includes('low') || normalizedLabel.includes('poor') || normalizedLabel.includes('red')) {
    return 'low'
  }

  if (normalizedLabel.includes('high') || normalizedLabel.includes('good') || normalizedLabel.includes('green')) {
    return 'high'
  }

  if (isNumber(score)) {
    if (score < 34) {
      return 'low'
    }

    if (score >= 67) {
      return 'high'
    }
  }

  return label || score !== null ? 'medium' : null
}

function getPlanningTimezone(settings = {}) {
  const candidates = [
    normalizeOptionalText(settings.timezone, 80),
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    'America/New_York',
  ].filter(Boolean)

  for (const candidate of candidates) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date())
      return candidate
    } catch {
      // Ignore invalid timezone settings and continue to the fallback.
    }
  }

  return 'America/New_York'
}

function getZonedDateParts(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  }
}

function getTimeZoneOffsetMinutes(timezone, date) {
  const parts = getZonedDateParts(date, timezone)
  const zonedAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )

  return Math.round((zonedAsUtc - date.getTime()) / 60000)
}

function makeDateInTimezone({ year, month, day, hour, minute }, timezone) {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0)
  const firstGuess = new Date(utcGuess)
  const firstOffset = getTimeZoneOffsetMinutes(timezone, firstGuess)
  const secondGuess = new Date(utcGuess - firstOffset * 60000)
  const secondOffset = getTimeZoneOffsetMinutes(timezone, secondGuess)

  return new Date(utcGuess - secondOffset * 60000)
}

function parseClockTime(value) {
  const normalizedValue = String(value ?? '').trim()
  const match = normalizedValue.match(/\b(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\b/i)

  if (!match) {
    return null
  }

  let hour = Number(match[1])
  const minute = Number(match[2] ?? 0)
  const meridiem = String(match[3] ?? '').toUpperCase()

  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute < 0 || minute > 59) {
    return null
  }

  if (meridiem === 'PM' && hour < 12) {
    hour += 12
  } else if (meridiem === 'AM' && hour === 12) {
    hour = 0
  }

  if (hour < 0 || hour > 23) {
    return null
  }

  return { hour, minute }
}

function getSleepCutoffSetting(context) {
  const candidates = [
    context.settings?.sleepTime,
    ...((context.googleSheets?.preferences ?? [])
      .filter((item) => /\bsleep|bedtime|bed time|cutoff/i.test(`${item.setting ?? ''} ${item.note ?? ''}`))
      .map((item) => item.value)),
  ].filter(Boolean)

  return candidates.find((candidate) => parseClockTime(candidate)) || '10:30 PM'
}

function getSleepCutoff({ context, now, timezone }) {
  const clockTime = parseClockTime(getSleepCutoffSetting(context)) ?? { hour: 22, minute: 30 }
  const todayParts = getZonedDateParts(now, timezone)

  return {
    label: formatLocalTime(
      makeDateInTimezone({
        year: todayParts.year,
        month: todayParts.month,
        day: todayParts.day,
        hour: clockTime.hour,
        minute: clockTime.minute,
      }, timezone),
      timezone,
      { round: false },
    ),
    date: makeDateInTimezone({
      year: todayParts.year,
      month: todayParts.month,
      day: todayParts.day,
      hour: clockTime.hour,
      minute: clockTime.minute,
    }, timezone),
  }
}

function roundDateToNearestMinutes(date, minutes = 5) {
  const intervalMs = minutes * 60000

  return new Date(Math.round(date.getTime() / intervalMs) * intervalMs)
}

function formatLocalTime(value, timezone, options = {}) {
  const date = parseDate(value)

  if (!date) {
    return ''
  }

  const displayDate = options.round === false ? date : roundDateToNearestMinutes(date, 5)

  return new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(displayDate)
}

function formatLocalDate(value, timezone) {
  const date = parseDate(value)

  if (!date) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(date)
}

function getDueState(daysUntil) {
  if (!isNumber(daysUntil)) {
    return null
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

  if (daysUntil <= 7) {
    return 'soon'
  }

  return 'later'
}

function getEstimatedMinutesFromItem(item, fallbackMinutes = 60) {
  return item?.estimatedMinutes ??
    inferEstimatedMinutes(item?.estimatedTime) ??
    inferEstimatedMinutes(item?.hoursPerWeek) ??
    fallbackMinutes
}

function buildPriorityCandidate({ item, type, tier, title, reason, estimatedMinutes, daysUntil, source }) {
  if (!title) {
    return null
  }

  return stripEmptyValues({
    type,
    title: normalizeOptionalText(title, 100),
    reason: normalizeOptionalText(reason, 180),
    estimatedMinutes: Math.max(15, Math.min(300, Number(estimatedMinutes) || 60)),
    dueState: getDueState(daysUntil),
    dueDate: item?.dueDate ?? item?.deadline ?? item?.date ?? null,
    priority: item?.priority ?? null,
    source,
    tier,
  })
}

function buildPriorityCandidates(context) {
  const assignments = context.googleSheets?.assignments ?? []
  const exams = context.googleSheets?.exams ?? []
  const projects = context.googleSheets?.projectsAtRisk ?? context.googleSheets?.activeProjects ?? []
  const adminItems = context.googleSheets?.adminDeadlines ?? []
  const candidates = []

  for (const assignment of assignments) {
    const days = assignment.daysUntilDue
    const estimatedMinutes = getEstimatedMinutesFromItem(assignment, 90)

    if (assignment.isOverdue) {
      candidates.push(buildPriorityCandidate({
        item: assignment,
        type: 'assignment',
        tier: 1,
        title: assignment.assignment,
        reason: 'Overdue assignment not completed.',
        estimatedMinutes,
        daysUntil: days,
        source: 'Assignments',
      }))
    } else if (days === 0 || days === 1) {
      candidates.push(buildPriorityCandidate({
        item: assignment,
        type: 'assignment',
        tier: 3,
        title: assignment.assignment,
        reason: days === 0 ? 'Assignment is due today.' : 'Assignment is due tomorrow.',
        estimatedMinutes,
        daysUntil: days,
        source: 'Assignments',
      }))
    } else if (isNumber(days) && days <= 7) {
      candidates.push(buildPriorityCandidate({
        item: assignment,
        type: 'assignment',
        tier: 6,
        title: assignment.assignment,
        reason: `Assignment is due in ${days} days.`,
        estimatedMinutes,
        daysUntil: days,
        source: 'Assignments',
      }))
    }
  }

  for (const exam of exams) {
    const days = exam.daysUntilExam

    if (days === 0 || days === 1) {
      candidates.push(buildPriorityCandidate({
        item: exam,
        type: 'exam',
        tier: 2,
        title: exam.exam,
        reason: days === 0 ? 'Exam is today.' : 'Exam is tomorrow.',
        estimatedMinutes: 60,
        daysUntil: days,
        source: 'Exams',
      }))
    } else if ((exam.priority ?? 0) >= 3 && isNumber(days) && days >= 0 && days <= 7) {
      candidates.push(buildPriorityCandidate({
        item: exam,
        type: 'exam',
        tier: 4,
        title: exam.exam,
        reason: `High-priority exam is in ${days} days.`,
        estimatedMinutes: 60,
        daysUntil: days,
        source: 'Exams',
      }))
    }
  }

  for (const project of projects) {
    const days = project.daysUntilDeadline
    const highPriorityNearDeadline = (project.priority ?? 0) >= 3 && (days === null || days <= 14)

    candidates.push(buildPriorityCandidate({
      item: project,
      type: 'project',
      tier: highPriorityNearDeadline ? 5 : 7,
      title: project.project,
      reason: highPriorityNearDeadline
        ? 'High-priority project has a near deadline or stale momentum.'
        : project.isStale
          ? 'Project next step has gone stale.'
          : 'General active project.',
      estimatedMinutes: getEstimatedMinutesFromItem(project, 60),
      daysUntil: days,
      source: 'Projects',
    }))
  }

  for (const item of adminItems) {
    const days = item.daysUntilDeadline

    if (days === null || days <= 7 || (item.priority ?? 0) >= 3) {
      candidates.push(buildPriorityCandidate({
        item,
        type: 'admin',
        tier: 6,
        title: item.item,
        reason: isNumber(days) ? `Admin deadline is ${getDueState(days) || 'soon'}.` : 'High-priority admin item.',
        estimatedMinutes: 30,
        daysUntil: days,
        source: 'Admin',
      }))
    }
  }

  return candidates
    .filter(Boolean)
    .sort((left, right) => {
      if (left.tier !== right.tier) {
        return left.tier - right.tier
      }

      if ((left.dueDate ? parseDate(left.dueDate)?.getTime() ?? Infinity : Infinity) !==
        (right.dueDate ? parseDate(right.dueDate)?.getTime() ?? Infinity : Infinity)) {
        return (left.dueDate ? parseDate(left.dueDate)?.getTime() ?? Infinity : Infinity) -
          (right.dueDate ? parseDate(right.dueDate)?.getTime() ?? Infinity : Infinity)
      }

      return (right.priority ?? 0) - (left.priority ?? 0)
    })
}

function getBlockStatus(block, now) {
  const start = parseDate(block.start)
  const end = parseDate(block.end)

  if (!start || !end) {
    return 'passed'
  }

  if (end <= now) {
    return 'passed'
  }

  if (start <= now && end > now) {
    return 'active'
  }

  return 'upcoming'
}

function buildPreplannedUsableBlocks(context, { now, timezone, sleepCutoffDate }) {
  const scheduleBlocks = context.schedule?.todaySchedule?.candidateWorkBlocks
  const sourceBlocks = Array.isArray(scheduleBlocks) && scheduleBlocks.length
    ? scheduleBlocks.map((block) => ({
        ...block,
        suggestedUse: block.recommendedUse,
        estimatedMinutes: block.durationMinutes,
        warning: [
          block.travelRisk?.summary,
          block.overlapsMeal ? 'Meal overlap. Use a lighter pass or split the block.' : '',
          block.isBeforeSleepCutoff === false ? 'This block is late. Use a shorter pass or reschedule.' : '',
        ].filter(Boolean).join(' ') || null,
      }))
    : (context.googleCalendar?.usableWindowsToday ?? [])

  return sourceBlocks
    .map((block) => {
      const start = parseDate(block.start)
      const end = parseDate(block.end)

      if (!start || !end || end <= now) {
        return null
      }

      const effectiveStart = start < now ? now : start
      const effectiveEnd = end
      const durationMinutes = Math.max(0, Math.floor((effectiveEnd.getTime() - effectiveStart.getTime()) / 60000))

      if (durationMinutes < 20) {
        return null
      }

      return {
        start,
        end,
        effectiveStart,
        effectiveEnd,
        startLocal: block.startLocal ?? formatLocalTime(effectiveStart, timezone),
        endLocal: block.endLocal ?? formatLocalTime(effectiveEnd, timezone),
        durationMinutes,
        isBeforeSleepCutoff: effectiveEnd <= sleepCutoffDate,
        status: getBlockStatus({ start, end }, now),
        travelRisk: block.travelRisk ?? null,
        overlapsMeal: Boolean(block.overlapsMeal),
        recommendedUse: block.recommendedUse ?? block.suggestedUse ?? null,
        warning: block.warning ?? null,
      }
    })
    .filter(Boolean)
    .sort((left, right) => {
      if (left.isBeforeSleepCutoff !== right.isBeforeSleepCutoff) {
        return left.isBeforeSleepCutoff ? -1 : 1
      }

      return left.effectiveStart.getTime() - right.effectiveStart.getTime()
    })
    .slice(0, 4)
}

function buildSelectedWorkBlock(usableBlocks, topPriority, sleepCutoffDate, timezone) {
  const candidateBlock = usableBlocks.find((block) => block.isBeforeSleepCutoff) ?? usableBlocks[0] ?? null

  if (!candidateBlock || !topPriority) {
    return null
  }

  const preferredMinutes = Math.min(120, Math.max(25, topPriority.estimatedMinutes ?? 60))
  const hardEnd = candidateBlock.isBeforeSleepCutoff
    ? candidateBlock.effectiveEnd
    : new Date(Math.min(candidateBlock.effectiveEnd.getTime(), sleepCutoffDate.getTime()))
  const plannedEnd = new Date(Math.min(
    candidateBlock.effectiveStart.getTime() + preferredMinutes * 60000,
    hardEnd.getTime(),
  ))
  const durationMinutes = Math.max(0, Math.floor((plannedEnd.getTime() - candidateBlock.effectiveStart.getTime()) / 60000))

  if (durationMinutes < 20) {
    return {
      start: candidateBlock.effectiveStart.toISOString(),
      end: candidateBlock.effectiveEnd.toISOString(),
      startLocal: candidateBlock.startLocal,
      endLocal: candidateBlock.endLocal,
      durationMinutes: candidateBlock.durationMinutes,
      isBeforeSleepCutoff: candidateBlock.isBeforeSleepCutoff,
      status: candidateBlock.status,
      warning: candidateBlock.warning || 'This block is late. Use a shorter pass or reschedule.',
    }
  }

  const warning = [
    candidateBlock.warning,
    candidateBlock.travelRisk?.summary,
    candidateBlock.overlapsMeal ? 'Meal overlap. Use a lighter pass or split the block.' : '',
    plannedEnd > sleepCutoffDate ? 'This block is late. Use a shorter pass or reschedule.' : '',
  ].filter(Boolean).join(' ') || null

  return {
    start: candidateBlock.effectiveStart.toISOString(),
    end: plannedEnd.toISOString(),
    startLocal: formatLocalTime(candidateBlock.effectiveStart, timezone),
    endLocal: formatLocalTime(plannedEnd, timezone),
    durationMinutes,
    isBeforeSleepCutoff: plannedEnd <= sleepCutoffDate,
    status: candidateBlock.status,
    warning,
  }
}

function getBlockWorkFit(block, priority) {
  const availableMinutes = Number(block?.durationMinutes ?? 0)
  const estimatedMinutes = Number(priority?.estimatedMinutes ?? 0)

  if (!availableMinutes || !estimatedMinutes) {
    return 'unknown'
  }

  if (availableMinutes < Math.min(45, estimatedMinutes * 0.35)) {
    return 'triage'
  }

  if (availableMinutes < estimatedMinutes * 0.8) {
    return 'progress'
  }

  return 'finish'
}

function isUrgentExamCandidate(candidate) {
  return candidate?.type === 'exam' &&
    (candidate.dueState === 'today' || candidate.dueState === 'tomorrow')
}

function buildIgnoreToday(context, secondaryPriority) {
  const ignoreItems = []

  if (secondaryPriority) {
    ignoreItems.push(`${secondaryPriority.title} until the main priority moves`)
  }

  if (context.brownDining?.lunch?.length || context.brownDining?.dinner?.length) {
    ignoreItems.push('dining scan unless it reduces friction')
  }

  if (context.brownEvents?.relevantEvents?.length) {
    ignoreItems.push('optional events')
  }

  if (context.weather) {
    ignoreItems.push('weather unless it changes travel')
  }

  return ignoreItems.length ? ignoreItems.slice(0, 5) : ['optional context until the main priority moves']
}

function buildDeterministicPrePlan(context, historyEntries = [], now = new Date()) {
  const timezone = getPlanningTimezone(context.settings)
  const sleepCutoff = getSleepCutoff({ context, now, timezone })
  const priorityCandidates = buildPriorityCandidates(context)
  const topPriority = priorityCandidates[0] ?? null
  const urgentExamPriority = priorityCandidates.find((candidate) =>
    candidate.title !== topPriority?.title && isUrgentExamCandidate(candidate),
  )
  const secondaryPriority =
    urgentExamPriority ??
    priorityCandidates.find((candidate) => candidate.title !== topPriority?.title) ??
    null
  const usableBlocks = buildPreplannedUsableBlocks(context, {
    now,
    timezone,
    sleepCutoffDate: sleepCutoff.date,
  })
  const selectedWorkBlock = buildSelectedWorkBlock(usableBlocks, topPriority, sleepCutoff.date, timezone)
  const workoutLoggedToday = Boolean(context.whoop?.workouts?.loggedToday)

  return stripEmptyValues({
    localDate: formatLocalDate(now, timezone),
    localTime: formatLocalTime(now, timezone, { round: false }),
    timezone,
    sleepCutoff: sleepCutoff.label,
    wakeTime: context.schedule?.todaySchedule?.wakeTimeLocal ?? null,
    mealWindows: (context.schedule?.todaySchedule?.mealWindows ?? []).map((meal) => ({
      meal: meal.meal,
      label: meal.label,
      startLocal: meal.startLocal,
      endLocal: meal.endLocal,
      localRange: meal.localRange,
    })),
    todaySchedule: context.schedule?.todaySchedule
      ? {
          eventCount: context.schedule.todaySchedule.fixedCalendarEvents?.length ?? 0,
          workloadLevel: context.schedule.todaySchedule.workloadLevel,
          fixedCalendarEvents: (context.schedule.todaySchedule.fixedCalendarEvents ?? []).slice(0, 5).map((event) => ({
            title: event.title,
            localRange: event.localRange,
            location: event.location || null,
          })),
          deadlinesTodayTomorrow: (context.schedule.todaySchedule.deadlinesTodayTomorrow ?? []).slice(0, 5).map((item) => ({
            type: item.type,
            title: item.title,
            timing: item.timing,
            estimatedMinutes: item.estimatedMinutes ?? null,
          })),
          examsTodayTomorrowSoon: (context.schedule.todaySchedule.examsTodayTomorrowSoon ?? []).slice(0, 5).map((item) => ({
            title: item.title,
            timing: item.timing,
            course: item.course ?? null,
          })),
          travelWarnings: (context.schedule.todaySchedule.travelWarnings ?? []).slice(0, 3),
          workoutStatus: context.schedule.todaySchedule.workoutStatus,
          sourceFreshness: context.schedule.todaySchedule.sourceFreshness,
        }
      : null,
    lookAheadSchedule: context.schedule?.lookAheadSchedule
      ? {
          summary: context.schedule.lookAheadSchedule.summary,
          days: (context.schedule.lookAheadSchedule.days ?? []).map((day) => ({
            label: day.label,
            date: day.date,
            workloadLevel: day.workloadLevel,
            exams: (day.exams ?? []).map((item) => item.title).slice(0, 2),
            assignments: (day.assignments ?? []).map((item) => item.title).slice(0, 2),
            adminDeadlines: (day.adminDeadlines ?? []).map((item) => item.title).slice(0, 2),
            projectDeadlines: (day.majorProjectDeadlines ?? []).map((item) => item.title).slice(0, 1),
            events: (day.calendarEvents ?? []).map((event) => event.title).slice(0, 2),
          })),
        }
      : null,
    usableBlocks: usableBlocks.map((block) => ({
      startLocal: block.startLocal,
      endLocal: block.endLocal,
      durationMinutes: block.durationMinutes,
      isBeforeSleepCutoff: block.isBeforeSleepCutoff,
      status: block.status,
      overlapsMeal: block.overlapsMeal,
      travelRisk: block.travelRisk,
      recommendedUse: block.recommendedUse,
    })),
    validCandidateBlocks: usableBlocks.map((block) => ({
      start: block.effectiveStart.toISOString(),
      end: block.effectiveEnd.toISOString(),
      startLocal: block.startLocal,
      endLocal: block.endLocal,
      durationMinutes: block.durationMinutes,
      status: block.status,
      type: block.recommendedUse ?? 'work',
      isBeforeSleepCutoff: block.isBeforeSleepCutoff,
      overlapsMeal: block.overlapsMeal,
      travelRisk: block.travelRisk,
      recommendedUse: block.recommendedUse,
    })),
    validWorkoutBlocks: (context.schedule?.todaySchedule?.candidateWorkoutBlocks ?? []).slice(0, 3).map((block) => ({
      start: block.start,
      end: block.end,
      startLocal: block.startLocal,
      endLocal: block.endLocal,
      durationMinutes: block.durationMinutes,
      status: block.status,
      isBeforeSleepCutoff: block.isBeforeSleepCutoff,
      overlapsMeal: block.overlapsMeal,
      travelRisk: block.travelRisk,
      recommendedUse: block.recommendedUse,
    })),
    selectedWorkBlock: selectedWorkBlock
      ? {
          start: selectedWorkBlock.start,
          end: selectedWorkBlock.end,
          startLocal: selectedWorkBlock.startLocal,
          endLocal: selectedWorkBlock.endLocal,
          durationMinutes: selectedWorkBlock.durationMinutes,
          isBeforeSleepCutoff: selectedWorkBlock.isBeforeSleepCutoff,
          status: selectedWorkBlock.status,
          workFit: getBlockWorkFit(selectedWorkBlock, topPriority),
          warning: selectedWorkBlock.warning,
        }
      : null,
    topPriority,
    secondaryPriority,
    priorityRules: [
      'overdue assignments',
      'exams today/tomorrow',
      'assignments due today/tomorrow',
      'high-priority exams within 7 days',
      'high-priority projects with near deadlines',
      'admin deadlines due soon',
      'general projects',
      'dining/weather/events/context',
    ],
    workoutLoggedToday,
    recoveryGuidance: workoutLoggedToday ? 'recovery-only' : context.whoop ? 'use readiness only as pacing context' : null,
    ignoreToday: buildIgnoreToday(context, secondaryPriority),
    progressPatterns: buildHistoryPatternSummary(historyEntries, context),
    sourceFailures: context.sourceFailures,
  })
}

function buildCompactAiContextV2(context, historyEntries = [], now = new Date()) {
  const prePlan = buildDeterministicPrePlan(context, historyEntries, now)
  const assignments = context.googleSheets?.assignments ?? []
  const whoop = context.whoop ?? null
  const diningOptions = [
    ...(context.brownDining?.lunch ?? []).slice(0, 2),
    ...(context.brownDining?.dinner ?? []).slice(0, 2),
  ]

  return stripEmptyValues({
    plan: prePlan,
    evidence: {
      overdueAssignments: assignments
        .filter((assignment) => assignment.isOverdue)
        .map((assignment) => compactNamedItem(assignment, 'assignment'))
        .filter(Boolean)
        .slice(0, 4),
      dueAssignments: assignments
        .filter((assignment) => isNumber(assignment.daysUntilDue) && assignment.daysUntilDue >= 0 && assignment.daysUntilDue <= 7)
        .map((assignment) => compactNamedItem(assignment, 'assignment'))
        .filter(Boolean)
        .slice(0, 5),
    },
    whoop: whoop
      ? {
          workoutLoggedToday: Boolean(whoop.workouts?.loggedToday),
          recoveryBand: getWhoopBand(whoop.recovery?.label, whoop.recovery?.score),
          sleepBand: getWhoopBand(whoop.sleep?.label, whoop.sleep?.sleepPerformancePercentage),
          strainBand: getWhoopBand(whoop.strain?.label, whoop.strain?.today),
          workoutType: whoop.workouts?.latestWorkoutToday?.sportName ?? null,
        }
      : null,
    diningOptions: diningOptions.map((meal) => ({
      meal: meal.meal,
      hall: meal.diningHall,
      usefulOptions: normalizeStringList(meal.proteinOptions?.length ? meal.proteinOptions : meal.mainOptions, 3, 80),
      hours: meal.mealHours,
    })),
  })
}

function compactActiveInsights(activeInsights = []) {
  if (!Array.isArray(activeInsights)) {
    return []
  }

  return activeInsights
    .filter((insight) => insight && typeof insight === 'object' && insight.title)
    .slice(0, 12)
    .map((insight) => ({
      issueKey: normalizeOptionalText(insight.issueKey, 96),
      cardType: normalizeOptionalText(insight.cardType, 48),
      title: normalizeOptionalText(insight.title, 96),
      source: normalizeOptionalText(insight.source, 64),
      short: normalizeOptionalText(insight.short ?? insight.summary, 180),
      dueDate: normalizeOptionalText(insight.dueDate, 40),
      recommendedAction: normalizeOptionalText(insight.recommendedAction, 180),
      urgency: normalizeUrgency(insight.urgency ?? 3),
    }))
}

function buildRiskCandidates(context) {
  const risks = []

  for (const assignment of context.googleSheets.assignments ?? []) {
    const riskReasons = [
      assignment.isOverdue ? 'overdue' : '',
      assignment.isDueToday ? 'due today' : '',
      assignment.daysUntilDue === 1 ? 'due tomorrow' : '',
      typeof assignment.daysUntilDue === 'number' && assignment.daysUntilDue > 1 && assignment.daysUntilDue <= 7
        ? `due in ${assignment.daysUntilDue} days`
        : '',
      assignment.isHighEstimatedTime ? 'high estimated time' : '',
      assignment.priority >= 3 ? 'high priority' : '',
    ].filter(Boolean)

    if (riskReasons.length) {
      risks.push({
        type: 'assignment',
        title: assignment.assignment,
        course: assignment.course,
        dueDate: assignment.dueDate,
        urgencyHint: assignment.isOverdue || (isNumber(assignment.daysUntilDue) && assignment.daysUntilDue <= 1)
          ? 5
          : isNumber(assignment.daysUntilDue) && assignment.daysUntilDue <= 5
            ? 4
            : 3,
        reasons: riskReasons,
      })
    }
  }

  for (const item of context.googleSheets.adminDeadlines ?? []) {
    risks.push({
      type: 'admin',
      title: item.item,
      dueDate: item.deadline,
      urgencyHint: isNumber(item.daysUntilDeadline) && item.daysUntilDeadline <= 1
        ? 5
        : (isNumber(item.daysUntilDeadline) && item.daysUntilDeadline <= 5) || item.priority >= 3
          ? 4
          : 3,
      reasons: [
        typeof item.daysUntilDeadline === 'number' ? `deadline in ${item.daysUntilDeadline} days` : '',
        item.priority >= 3 ? 'high priority' : '',
      ].filter(Boolean),
    })
  }

  for (const project of context.googleSheets.projectsAtRisk ?? []) {
    risks.push({
      type: 'project',
      title: project.project,
      dueDate: project.deadline,
      urgencyHint: isNumber(project.daysUntilDeadline) && project.daysUntilDeadline <= 1
        ? 5
        : (isNumber(project.daysUntilDeadline) && project.daysUntilDeadline <= 7) || project.isStale
          ? 4
          : 3,
      reasons: [
        typeof project.daysUntilDeadline === 'number' ? `deadline in ${project.daysUntilDeadline} days` : '',
        project.isStale ? `stale for ${project.daysSinceWork} days` : '',
        project.priority >= 3 ? 'high priority' : '',
      ].filter(Boolean),
      nextStep: project.nextStep || null,
    })
  }

  for (const topic of context.googleSheets.topicsForReview ?? []) {
    risks.push({
      type: 'topic_review',
      title: topic.topic,
      course: topic.course,
      dueDate: topic.reviewDate,
      urgencyHint: isNumber(topic.daysUntilReview) && topic.daysUntilReview <= 0 ? 4 : 3,
      reasons: [
        typeof topic.daysUntilReview === 'number' ? `review timing ${topic.daysUntilReview} days` : '',
        topic.understandingSignal ? `understanding: ${topic.understandingSignal}` : '',
        topic.priority >= 3 ? 'high priority' : '',
      ].filter(Boolean),
    })
  }

  for (const task of [...(context.todoist.overdue ?? []), ...(context.todoist.highPriority ?? [])]) {
    risks.push({
      type: 'todoist',
      title: task.title,
      dueDate: task.dueDate,
      urgencyHint: task.isOverdue ? 4 : 3,
      reasons: [
        task.dueDate ? `Todoist date ${task.dueDate}` : '',
        task.priority >= 4 ? 'high priority' : '',
        typeof task.ageDays === 'number' ? `age ${task.ageDays} days` : '',
      ].filter(Boolean),
    })
  }

  for (const task of context.todoist.followUpNeededTasks ?? []) {
    risks.push({
      type: 'waiting_follow_up',
      title: task.title,
      dueDate: task.dueDate,
      urgencyHint: getWaitingUrgency(task),
      reasons: [task.reasonIncluded || task.reason].filter(Boolean),
    })
  }

  if (context.whoop?.readiness?.label === 'readiness low') {
    risks.push({
      type: 'whoop_readiness',
      title: 'Low WHOOP readiness',
      dueDate: null,
      urgencyHint: 3,
      reasons: [
        context.whoop.recovery?.label,
        context.whoop.sleep?.label,
        context.whoop.strain?.label,
      ].filter(Boolean),
    })
  }

  return risks
    .sort((left, right) => {
      if ((right.urgencyHint ?? 0) !== (left.urgencyHint ?? 0)) {
        return (right.urgencyHint ?? 0) - (left.urgencyHint ?? 0)
      }

      return (parseDate(left.dueDate)?.getTime() ?? Infinity) - (parseDate(right.dueDate)?.getTime() ?? Infinity)
    })
    .slice(0, 8)
}

function measureContextSize(context) {
  return JSON.stringify(context).length
}

function cloneContext(context) {
  return JSON.parse(JSON.stringify(context))
}

function stripKeys(item, keys) {
  if (!item || typeof item !== 'object') {
    return item
  }

  const nextItem = { ...item }

  for (const key of keys) {
    delete nextItem[key]
  }

  return nextItem
}

function stripNotes(items = []) {
  return items.map((item) => stripKeys(item, ['note']))
}

function applyBriefingContextBudget(compactContext) {
  if (measureContextSize(compactContext) <= BRIEFING_CONTEXT_CHAR_BUDGET) {
    return compactContext
  }

  const trimmedContext = cloneContext(compactContext)

  trimmedContext.todoist.overdue = stripNotes(trimmedContext.todoist.overdue.slice(0, 2))
  trimmedContext.todoist.dueToday = stripNotes(trimmedContext.todoist.dueToday.slice(0, 2))
  trimmedContext.todoist.highPriority = stripNotes(trimmedContext.todoist.highPriority.slice(0, 2))
  trimmedContext.todoist.stale = stripNotes(trimmedContext.todoist.stale.slice(0, 1))
  trimmedContext.todoist.dueSoon = stripNotes(trimmedContext.todoist.dueSoon.slice(0, 2))
  trimmedContext.todoist.waitingTasks = stripNotes(trimmedContext.todoist.waitingTasks.slice(0, 3))
  trimmedContext.todoist.waiting = stripNotes(trimmedContext.todoist.waiting.slice(0, 3))
  trimmedContext.todoist.oldWaitingTasks = stripNotes(trimmedContext.todoist.oldWaitingTasks.slice(0, 2))
  trimmedContext.todoist.waitingDueSoonTasks = stripNotes(
    trimmedContext.todoist.waitingDueSoonTasks.slice(0, 2),
  )
  trimmedContext.todoist.followUpNeededTasks = stripNotes(
    trimmedContext.todoist.followUpNeededTasks.slice(0, 2),
  )
  trimmedContext.todoist.lowPriorityFallback = stripNotes(
    trimmedContext.todoist.lowPriorityFallback.slice(0, 1),
  )

  trimmedContext.googleSheets.assignments = stripNotes(trimmedContext.googleSheets.assignments.slice(0, 3))
  trimmedContext.googleSheets.topicsForReview = stripNotes(
    trimmedContext.googleSheets.topicsForReview.slice(0, 2),
  )
  trimmedContext.googleSheets.highPriorityUndigitizedTopics =
    trimmedContext.googleSheets.highPriorityUndigitizedTopics.slice(0, 2)
  trimmedContext.googleSheets.reviewDueUndigitizedTopics =
    trimmedContext.googleSheets.reviewDueUndigitizedTopics.slice(0, 2)
  trimmedContext.googleSheets.projectsAtRisk = stripNotes(
    trimmedContext.googleSheets.projectsAtRisk.slice(0, 2),
  )
  trimmedContext.googleSheets.activeProjects = stripNotes(
    trimmedContext.googleSheets.activeProjects.slice(0, 2),
  )
  trimmedContext.googleSheets.adminDeadlines = stripNotes(
    trimmedContext.googleSheets.adminDeadlines.slice(0, 2),
  )
  trimmedContext.googleSheets.applicationsNeedingFollowUp = stripNotes(
    trimmedContext.googleSheets.applicationsNeedingFollowUp.slice(0, 1),
  )
  trimmedContext.googleSheets.waitingApplications = stripNotes(
    trimmedContext.googleSheets.waitingApplications.slice(0, 1),
  )
  trimmedContext.googleSheets.preferences = trimmedContext.googleSheets.preferences.slice(0, 2)

  trimmedContext.googleCalendar.todayAnchorEvents = stripNotes(
    trimmedContext.googleCalendar.todayAnchorEvents.slice(0, 1),
  )
  trimmedContext.googleCalendar.todayTimedEvents = stripNotes(
    trimmedContext.googleCalendar.todayTimedEvents.slice(0, 5),
  )
  trimmedContext.googleCalendar.usableWindowsToday =
    trimmedContext.googleCalendar.usableWindowsToday.slice(0, 3)
  trimmedContext.googleCalendar.bestDeepWorkBlock = trimmedContext.googleCalendar.bestDeepWorkBlock ?? null
  trimmedContext.googleCalendar.workoutBlock = trimmedContext.googleCalendar.workoutBlock ?? null
  trimmedContext.googleCalendar.recoveryBlock = trimmedContext.googleCalendar.recoveryBlock ?? null
  trimmedContext.googleCalendar.lightAdminBlock = trimmedContext.googleCalendar.lightAdminBlock ?? null
  trimmedContext.googleCalendar.importantEventsWithin7Days = stripNotes(
    trimmedContext.googleCalendar.importantEventsWithin7Days.slice(0, 2),
  )
  if (trimmedContext.schedule?.todaySchedule) {
    trimmedContext.schedule.todaySchedule.fixedCalendarEvents =
      stripNotes((trimmedContext.schedule.todaySchedule.fixedCalendarEvents ?? []).slice(0, 5))
    trimmedContext.schedule.todaySchedule.openBlocks =
      (trimmedContext.schedule.todaySchedule.openBlocks ?? []).slice(0, 4)
    trimmedContext.schedule.todaySchedule.candidateWorkBlocks =
      (trimmedContext.schedule.todaySchedule.candidateWorkBlocks ?? []).slice(0, 4)
    trimmedContext.schedule.todaySchedule.candidateWorkoutBlocks =
      (trimmedContext.schedule.todaySchedule.candidateWorkoutBlocks ?? []).slice(0, 2)
    trimmedContext.schedule.todaySchedule.deadlinesTodayTomorrow =
      stripNotes((trimmedContext.schedule.todaySchedule.deadlinesTodayTomorrow ?? []).slice(0, 4))
    trimmedContext.schedule.todaySchedule.examsTodayTomorrowSoon =
      stripNotes((trimmedContext.schedule.todaySchedule.examsTodayTomorrowSoon ?? []).slice(0, 4))
    trimmedContext.schedule.todaySchedule.travelWarnings =
      (trimmedContext.schedule.todaySchedule.travelWarnings ?? []).slice(0, 2)
  }
  if (trimmedContext.schedule?.lookAheadSchedule?.days) {
    trimmedContext.schedule.lookAheadSchedule.days = trimmedContext.schedule.lookAheadSchedule.days.map((day) => ({
      ...day,
      calendarEvents: stripNotes((day.calendarEvents ?? []).slice(0, 3)),
      assignments: stripNotes((day.assignments ?? []).slice(0, 2)),
      exams: stripNotes((day.exams ?? []).slice(0, 2)),
      adminDeadlines: stripNotes((day.adminDeadlines ?? []).slice(0, 2)),
      applicationFollowUps: stripNotes((day.applicationFollowUps ?? []).slice(0, 1)),
      majorProjectDeadlines: stripNotes((day.majorProjectDeadlines ?? []).slice(0, 1)),
    }))
  }
  trimmedContext.riskCandidates = trimmedContext.riskCandidates.slice(0, 6)
  trimmedContext.brownEvents.relevantEvents = stripNotes(
    trimmedContext.brownEvents.relevantEvents.slice(0, 2),
  )
  for (const mealName of ['lunch', 'dinner']) {
    trimmedContext.brownDining[mealName] = trimmedContext.brownDining[mealName]
      .slice(0, 3)
      .map((meal) => ({
        ...meal,
        mainOptions: (meal.mainOptions ?? []).slice(0, 3),
        proteinOptions: (meal.proteinOptions ?? []).slice(0, 3),
        lessIdealOptions: (meal.lessIdealOptions ?? []).slice(0, 2),
      }))
  }

  if (measureContextSize(trimmedContext) <= BRIEFING_CONTEXT_CHAR_BUDGET) {
    return trimmedContext
  }

  trimmedContext.googleSheets.preferences = []
  trimmedContext.googleCalendar.todayAnchorEvents = []
  trimmedContext.googleCalendar.todayTimedEvents = trimmedContext.googleCalendar.todayTimedEvents.slice(0, 3)
  trimmedContext.googleCalendar.usableWindowsToday = trimmedContext.googleCalendar.usableWindowsToday.slice(0, 2)
  trimmedContext.googleCalendar.importantEventsWithin7Days =
    trimmedContext.googleCalendar.importantEventsWithin7Days.slice(0, 1)
  if (trimmedContext.schedule?.todaySchedule) {
    trimmedContext.schedule.todaySchedule.fixedCalendarEvents =
      (trimmedContext.schedule.todaySchedule.fixedCalendarEvents ?? []).slice(0, 3)
    trimmedContext.schedule.todaySchedule.openBlocks =
      (trimmedContext.schedule.todaySchedule.openBlocks ?? []).slice(0, 2)
    trimmedContext.schedule.todaySchedule.candidateWorkBlocks =
      (trimmedContext.schedule.todaySchedule.candidateWorkBlocks ?? []).slice(0, 3)
    trimmedContext.schedule.todaySchedule.candidateWorkoutBlocks =
      (trimmedContext.schedule.todaySchedule.candidateWorkoutBlocks ?? []).slice(0, 1)
    trimmedContext.schedule.todaySchedule.deadlinesTodayTomorrow =
      (trimmedContext.schedule.todaySchedule.deadlinesTodayTomorrow ?? []).slice(0, 3)
    trimmedContext.schedule.todaySchedule.examsTodayTomorrowSoon =
      (trimmedContext.schedule.todaySchedule.examsTodayTomorrowSoon ?? []).slice(0, 3)
  }
  trimmedContext.riskCandidates = trimmedContext.riskCandidates.slice(0, 4)
  trimmedContext.brownEvents.relevantEvents = trimmedContext.brownEvents.relevantEvents.slice(0, 1)
  trimmedContext.brownDining.lunch = trimmedContext.brownDining.lunch.slice(0, 2)
  trimmedContext.brownDining.dinner = trimmedContext.brownDining.dinner.slice(0, 2)
  trimmedContext.weather = trimmedContext.weather
    ? stripKeys(trimmedContext.weather, ['planningSignal'])
    : null

  return trimmedContext
}

function getSnapshotMode(snapshot) {
  if (['live', 'error', 'not_connected', 'unavailable', 'mock'].includes(snapshot?.mode)) {
    return snapshot.mode
  }

  return 'not_connected'
}

async function settleSnapshot(name, loader) {
  try {
    const snapshot = await loader()

    return {
      name,
      snapshot,
      mode: getSnapshotMode(snapshot),
      message: snapshot?.message ?? '',
    }
  } catch (error) {
    return {
      name,
      snapshot: null,
      mode: 'error',
      message: error instanceof Error ? error.message : `Unable to load ${name}`,
    }
  }
}

export async function gatherBriefingSourceSnapshots() {
  const results = await Promise.all([
    settleSnapshot('Todoist', getTodoistTasksSnapshot),
    settleSnapshot('Google Sheets', getGoogleSheetsSnapshot),
    settleSnapshot('Google Calendar', getGoogleCalendarSnapshot),
    settleSnapshot('Brown Events', getBrownEventsSnapshot),
    settleSnapshot('Brown Dining', getBrownDiningSnapshot),
    settleSnapshot('WHOOP', getWhoopSnapshot),
  ])

  return results.reduce((snapshots, result) => {
    snapshots[result.name] = result
    return snapshots
  }, {})
}

export function buildCompactBriefingContext({ body = {}, sourceSnapshots = {}, now = new Date() }) {
  const todoist = sourceSnapshots.Todoist?.snapshot ?? {}
  const googleSheets = sourceSnapshots['Google Sheets']?.snapshot ?? {}
  const googleCalendar = sourceSnapshots['Google Calendar']?.snapshot ?? {}
  const brownEvents = sourceSnapshots['Brown Events']?.snapshot ?? {}
  const brownDining = sourceSnapshots['Brown Dining']?.snapshot ?? {}
  const whoop = sourceSnapshots.WHOOP?.snapshot ?? {}
  const compactWhoopSnapshot = compactWhoop(whoop)
  const scheduleEngine = buildScheduleEngine({
    calendarSnapshot: googleCalendar,
    sheetsTabs: { ...(googleSheets.tabs ?? {}), syncedAt: googleSheets.syncedAt ?? null },
    settings: googleSheets.tabs?.settings ?? body.settings ?? {},
    diningSnapshot: brownDining,
    whoopSnapshot: whoop,
    brownEventsSnapshot: brownEvents,
    todoistSnapshot: todoist,
    now,
  })
  const aiPreferenceSummary =
    compactAiPreferenceSummary(body.aiPreferenceSummary) ||
    compactFeedbackSummary(body.feedbackSummary)
  const rawCompactContext = {
    currentDate: body.currentDate ?? now.toISOString(),
    sourceModes: Object.fromEntries(
      Object.entries(sourceSnapshots).map(([name, result]) => [name, result.mode]),
    ),
    sourceFailures: compactSourceFailures(body, sourceSnapshots),
    todoist: compactTodoist(todoist.tasks, now),
    googleSheets: compactSheets(googleSheets.tabs, now),
    googleCalendar: compactCalendar(googleCalendar, now, { whoop: compactWhoopSnapshot }),
    brownEvents: {
      relevantEvents: compactBrownEvents(brownEvents.events, now),
    },
    brownDining: compactDining(brownDining, now),
    whoop: compactWhoopSnapshot,
    schedule: scheduleEngine,
    weather: compactWeather(body.weather),
    focus: compactFocus(body.focus),
    manualReadiness: compactManualReadiness(body.manualReadiness),
    activeInsights: compactActiveInsights(body.activeInsights),
    settings: compactSettings(body.settings),
  }
  if (aiPreferenceSummary) {
    rawCompactContext.aiPreferenceSummary = aiPreferenceSummary
  }
  rawCompactContext.riskCandidates = buildRiskCandidates(rawCompactContext)
  const compactContext = applyBriefingContextBudget(rawCompactContext)

  if (isEnvFlagEnabled('DEBUG_BRIEFING_CONTEXT')) {
    console.log('Daily AI Briefing context summary', {
      inputChars: measureContextSize(compactContext),
      sourceModes: compactContext.sourceModes,
      todoist: {
        overdue: compactContext.todoist.overdue.length,
        dueToday: compactContext.todoist.dueToday.length,
        highPriority: compactContext.todoist.highPriority.length,
        stale: compactContext.todoist.stale.length,
        dueSoon: compactContext.todoist.dueSoon.length,
        waitingTasksFound: compactContext.todoist.waitingTasksFound,
        waitingTasksExcludedFromAi: compactContext.todoist.waitingTasksExcludedFromAi,
        waitingTasksIncludedDueToExceptions: compactContext.todoist.waitingTasksIncludedDueToExceptions,
        waitingTasks: compactContext.todoist.waitingTasks.length,
        oldWaitingTasks: compactContext.todoist.oldWaitingTasks.length,
        waitingDueSoonTasks: compactContext.todoist.waitingDueSoonTasks.length,
        followUpNeededTasks: compactContext.todoist.followUpNeededTasks.length,
        lowPriorityFallback: compactContext.todoist.lowPriorityFallback.length,
      },
      googleSheets: {
        assignments: compactContext.googleSheets.assignments.length,
        topicsForReview: compactContext.googleSheets.topicsForReview.length,
        undigitizedTopicCount: compactContext.googleSheets.undigitizedTopicCount,
        highPriorityUndigitizedTopics: compactContext.googleSheets.highPriorityUndigitizedTopics.length,
        reviewDueUndigitizedTopics: compactContext.googleSheets.reviewDueUndigitizedTopics.length,
        activeProjects: compactContext.googleSheets.activeProjects.length,
        projectsAtRisk: compactContext.googleSheets.projectsAtRisk.length,
        hasActiveProjects: compactContext.googleSheets.projectSummary.hasActiveProjects,
        adminDeadlines: compactContext.googleSheets.adminDeadlines.length,
        applicationsNeedingFollowUp: compactContext.googleSheets.applicationsNeedingFollowUp.length,
        waitingApplications: compactContext.googleSheets.waitingApplications.length,
        preferences: compactContext.googleSheets.preferences.length,
      },
      googleCalendar: {
        todayTimedEvents: compactContext.googleCalendar.todayTimedEvents.length,
        todayAnchorEvents: compactContext.googleCalendar.todayAnchorEvents.length,
        importantEventsWithin7Days: compactContext.googleCalendar.importantEventsWithin7Days.length,
        freeBlocksCount: compactContext.googleCalendar.todayScheduleSummary.freeBlocksCount,
        usableWindowsToday: compactContext.googleCalendar.usableWindowsToday.length,
        hasBestDeepWorkBlock: Boolean(compactContext.googleCalendar.bestDeepWorkBlock),
        hasWorkoutBlock: Boolean(compactContext.googleCalendar.workoutBlock),
        hasRecoveryBlock: Boolean(compactContext.googleCalendar.recoveryBlock),
        hasManualReadiness: Boolean(compactContext.manualReadiness),
        hasLightAdminBlock: Boolean(compactContext.googleCalendar.lightAdminBlock),
        eventCountToday: compactContext.googleCalendar.todayScheduleSummary.eventCount,
        hasNextEvent: Boolean(compactContext.googleCalendar.nextEvent),
        hasBestUsableWindowToday: Boolean(compactContext.googleCalendar.bestUsableWindowToday),
        hasBusiestDayNext7Days: Boolean(compactContext.googleCalendar.busiestDayNext7Days),
      },
      brownEvents: {
        relevantEvents: compactContext.brownEvents.relevantEvents.length,
      },
      brownDining: {
        lunch: compactContext.brownDining.lunch.length,
        dinner: compactContext.brownDining.dinner.length,
        hasLunchContext: compactContext.brownDining.lunch.length > 0,
        hasDinnerContext: compactContext.brownDining.dinner.length > 0,
        hasBestMainMealToday: Boolean(compactContext.brownDining.bestMainMealToday),
      },
      whoop: compactContext.whoop
        ? {
            readiness: compactContext.whoop.readiness?.label,
            recovery: compactContext.whoop.recovery?.label,
            sleep: compactContext.whoop.sleep?.label,
            strain: compactContext.whoop.strain?.label,
            recentWorkouts: compactContext.whoop.workouts?.recentCount,
          }
        : null,
      riskCandidates: compactContext.riskCandidates.length,
      weatherIncluded: Boolean(compactContext.weather),
      focus: {
        todayMinutes: compactContext.focus.todayMinutes,
        dailyGoalMinutes: compactContext.focus.dailyGoalMinutes,
        sessionsToday: compactContext.focus.sessionsToday,
        behindDailyGoal: compactContext.focus.behindDailyGoal,
        aheadDailyGoal: compactContext.focus.aheadDailyGoal,
      },
    })
  }

  return compactContext
}

function normalizeUrgency(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return clamp(Math.round(value), 1, 5)
  }

  const numericValue = Number(value)

  if (!Number.isNaN(numericValue) && Number.isFinite(numericValue)) {
    return clamp(Math.round(numericValue), 1, 5)
  }

  const normalizedValue = String(value ?? '').toLowerCase()

  if (normalizedValue.includes('not urgent') || normalizedValue.includes('non-urgent')) {
    return 2
  }

  if (normalizedValue.includes('critical') || normalizedValue.includes('highest')) {
    return 5
  }

  if (normalizedValue.includes('urgent') || normalizedValue.includes('important') || normalizedValue.includes('high')) {
    return 4
  }

  if (normalizedValue.includes('active') || normalizedValue.includes('medium')) {
    return 3
  }

  if (
    normalizedValue.includes('background') ||
    normalizedValue.includes('optional') ||
    normalizedValue.includes('nice')
  ) {
    return 1
  }

  if (normalizedValue.includes('low') || normalizedValue.includes('warm')) {
    return 2
  }

  return 1
}

function getCardSearchText(card) {
  return [
    card.category,
    card.decisionLabel,
    card.title,
    card.short,
    card.details,
    card.why,
    card.recommendedAction,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function calibrateBriefingUrgency(card, urgency) {
  const decisionLabel = String(card.decisionLabel ?? '').toLowerCase()
  const category = String(card.category ?? '').toLowerCase()
  const searchText = getCardSearchText(card)
  const hasHardDeadlineSignal =
    searchText.includes('overdue') ||
    searchText.includes('due today') ||
    searchText.includes('due tomorrow') ||
    searchText.includes('same-day') ||
    searchText.includes('hard deadline')

  if (decisionLabel === 'food pick' || category === 'food') {
    return hasHardDeadlineSignal ? Math.min(3, urgency) : Math.min(2, urgency)
  }

  if (decisionLabel === 'campus opportunity' || category === 'campus') {
    if (hasHardDeadlineSignal || searchText.includes('critical')) {
      return Math.min(4, urgency)
    }

    return Math.min(3, urgency)
  }

  if (decisionLabel === 'focus check') {
    return hasHardDeadlineSignal ? Math.min(4, urgency) : Math.min(3, urgency)
  }

  if (decisionLabel === 'waiting on' || searchText.includes('waiting')) {
    if (hasHardDeadlineSignal || searchText.includes('overdue follow-up')) {
      return urgency
    }

    if (searchText.includes('more than 14') || searchText.includes('within 7 days')) {
      return Math.min(4, urgency)
    }

    if (searchText.includes('more than 7') || searchText.includes('31 days')) {
      return Math.min(4, Math.max(3, urgency))
    }

    return Math.min(2, urgency)
  }

  if (category === 'projects' || category === 'project') {
    if (hasHardDeadlineSignal || searchText.includes('severe risk')) {
      return urgency
    }

    if (searchText.match(/\b(8|9|10|11|12|13|14) days?\b/) || searchText.includes('may 8')) {
      return Math.min(3, urgency)
    }
  }

  return urgency
}

function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 64)
}

function buildIssueKey({ source, sourceId, cardType, title, dueDate }, fallback = 'briefing') {
  const parts = [source, sourceId, cardType, title, dueDate ? String(dueDate).slice(0, 10) : '']
    .map(slugify)
    .filter(Boolean)

  return parts.length ? parts.join(':') : fallback
}

function normalizeDecisionLabel(value) {
  const normalizedValue = normalizeOptionalText(value, 64)

  if (!normalizedValue) {
    return DEFAULT_AI_BRIEFING_DECISION_LABEL
  }

  const matchingLabel = DECISION_LABELS.find(
    (label) => label.toLowerCase() === normalizedValue.toLowerCase(),
  )

  return matchingLabel ?? normalizedValue
}

function normalizeCardType(value, decisionLabel = '', title = '') {
  const normalizedValue = normalizeOptionalText(value, 80)

  if (normalizedValue) {
    return slugify(normalizedValue).replace(/-/g, '_')
  }

  const label = String(decisionLabel).toLowerCase()
  const titleText = String(title).toLowerCase()

  if (label === "today's move" || titleText.includes("today's move")) {
    return 'todays_move'
  }

  if (label === 'best block' || titleText.includes('best block')) {
    return 'best_block'
  }

  if (label === 'constraint' || titleText.includes('constraint')) {
    return 'constraint'
  }

  if (label === 'cleanup' || titleText.includes('cleanup')) {
    return 'cleanup'
  }

  if (label === 'ignore today' || titleText.includes('ignore today')) {
    return 'ignore_today'
  }

  if (titleText.includes('daily schedule') || titleText.includes('daily plan')) {
    return 'daily_schedule'
  }

  if (titleText.includes('risk radar')) {
    return 'risk_radar'
  }

  if (titleText.startsWith('lunch') || titleText.includes(' lunch')) {
    return 'lunch'
  }

  if (titleText.startsWith('dinner') || titleText.includes(' dinner')) {
    return 'dinner'
  }

  if (label === 'daily plan') {
    return 'daily_schedule'
  }

  if (label === 'next best action') {
    return 'next_best_action'
  }

  if (label === 'food pick') {
    return 'food_pick'
  }

  return 'insight'
}

function normalizeCardGroup(value, cardType) {
  const normalizedValue = String(value ?? '').trim().toLowerCase()

  if (CARD_GROUPS.includes(normalizedValue)) {
    return normalizedValue
  }

  return REQUIRED_CARD_TYPES.includes(cardType) ? 'required' : 'optional'
}

function getCardOrder(card) {
  const requiredIndex = REQUIRED_CARD_TYPES.indexOf(card.cardType)

  if (requiredIndex !== -1) {
    return requiredIndex
  }

  return REQUIRED_CARD_TYPES.length + (card.cardGroup === 'required' ? 0 : 20)
}

function getRequiredCardTypesForContext() {
  return REQUIRED_CARD_TYPES
}

function isRequiredSourceAvailable(_context, cardType) {
  return REQUIRED_CARD_TYPES.includes(cardType)
}

function normalizeDueDate(value) {
  return isValidIsoDateTime(value) ? new Date(value).toISOString() : null
}

function getFirstSentence(value, maxLength = 220) {
  const normalizedValue = normalizeOptionalText(value, 1600)

  if (!normalizedValue) {
    return null
  }

  const sentenceMatch = normalizedValue.match(/^(.+?[.!?])(\s|$)/)
  const firstSentence = sentenceMatch?.[1] ?? normalizedValue

  return truncateText(firstSentence, maxLength)
}

function getDescriptionFields(description) {
  const normalizedDescription = normalizeOptionalText(description, 1600)

  if (!normalizedDescription) {
    return {
      shortFromDescription: null,
      detailsFromDescription: null,
    }
  }

  return {
    shortFromDescription:
      normalizedDescription.length <= 220
        ? normalizedDescription
        : getFirstSentence(normalizedDescription, 220),
    detailsFromDescription: normalizedDescription,
  }
}

// eslint-disable-next-line no-unused-vars
function buildBriefingFallbackInsightCard(message, mode, createdAt = new Date().toISOString()) {
  return normalizeBriefingCard(
    {
      id: `briefing-insight-${mode}`,
      category: DEFAULT_AI_BRIEFING_CATEGORY,
      decisionLabel: DEFAULT_AI_BRIEFING_DECISION_LABEL,
      title: 'No strong new insight was found',
      short: message,
      details: message,
      why: 'Signal did not find a stronger actionable recommendation in the returned briefing.',
      recommendedAction: 'Review the All tab or refresh again later if your source data changes.',
      urgency: 2,
      source: DEFAULT_AI_BRIEFING_SOURCE,
      sourcesUsed: ['AI Briefing'],
      dueDate: '',
      estimatedTime: '',
      createdAt,
    },
    0,
    mode,
  )
}

function normalizeBriefingCard(rawCard, index, mode) {
  const { shortFromDescription, detailsFromDescription } = getDescriptionFields(rawCard.description)
  const summaryBullets = normalizeBulletList([rawCard.summaryBullets, rawCard.shortBullets].filter(Boolean), 2, 140)
  const detailsBullets = normalizeBulletList(
    [rawCard.detailsBullets, rawCard.detailBullets, Array.isArray(rawCard.details) ? rawCard.details : null].filter(Boolean),
    4,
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
      (Array.isArray(rawCard.action) ? rawCard.action : null),
      (Array.isArray(rawCard.actionLabel) ? rawCard.actionLabel : null),
    ].filter(Boolean),
    3,
    180,
  )
  const explicitRecommendedAction =
    (!Array.isArray(rawCard.recommendedAction) ? normalizeOptionalText(rawCard.recommendedAction, 320) : null) ||
    (!Array.isArray(rawCard.action) ? normalizeOptionalText(rawCard.action, 320) : null) ||
    (!Array.isArray(rawCard.actionLabel) ? normalizeOptionalText(rawCard.actionLabel, 320) : null) ||
    actionBullets[0]
  const recommendedAction =
    explicitRecommendedAction ||
    'Review this signal and decide whether to act today.'
  const explicitDecisionLabel = rawCard.decisionLabel || rawCard.label || rawCard.actionLabel
  const decisionLabel = normalizeDecisionLabel(
    explicitDecisionLabel,
  )
  const title =
    normalizeOptionalText(rawCard.title, 220) ||
    (explicitRecommendedAction && explicitDecisionLabel
      ? `${decisionLabel}: ${truncateText(recommendedAction, 180)}`
      : null)
  const details =
    normalizeCardText(rawCard.details, 1600) ||
    normalizeCardText(rawCard.detail, 1600) ||
    detailsBullets.join('\n') ||
    detailsFromDescription ||
    null
  const why =
    normalizeCardText(rawCard.why, 800) ||
    normalizeCardText(rawCard.reason, 800) ||
    whyBullets.join('\n') ||
    null
  const short =
    normalizeOptionalText(rawCard.short, 320) ||
    normalizeOptionalText(rawCard.summary, 320) ||
    summaryBullets[0] ||
    shortFromDescription ||
    getFirstSentence(details, 220) ||
    getFirstSentence(why, 220)
  const hasUsefulContent = Boolean(short || details || why || explicitRecommendedAction)

  if (!title || !hasUsefulContent) {
    return null
  }

  const createdAt = normalizeDueDate(rawCard.createdAt) || new Date().toISOString()
  const category = normalizeOptionalText(rawCard.category, 48) || DEFAULT_AI_BRIEFING_CATEGORY
  const normalizedId = normalizeOptionalText(rawCard.id, 80)
  const stableId = [
    'briefing',
    slugify(category || 'card'),
    slugify(decisionLabel),
    slugify(title || `card-${index + 1}`),
  ]
    .filter(Boolean)
    .join('-')
  const sourcesUsed = normalizeStringList(rawCard.sourcesUsed, 6, 48)
  const cardType = normalizeCardType(rawCard.cardType ?? rawCard.type, decisionLabel, title)
  const cardGroup = normalizeCardGroup(rawCard.cardGroup ?? rawCard.group, cardType)
  const normalizedCore = {
    category,
    decisionLabel,
    title,
    short,
    details,
    why,
    recommendedAction,
  }
  const urgency = calibrateBriefingUrgency(
    normalizedCore,
    normalizeUrgency(rawCard.urgency ?? 3),
  )

  return {
    id: mode === 'live' ? stableId : normalizedId || stableId,
    category,
    decisionLabel,
    title,
    short: short || getFirstSentence(details, 140) || getFirstSentence(why, 140) || 'Review this insight.',
    details: details || short || why || recommendedAction,
    why: why || 'This changes what should get attention today or soon.',
    recommendedAction,
    summaryBullets,
    detailsBullets,
    whyBullets,
    actionBullets,
    urgency,
    source: normalizeOptionalText(rawCard.source, 64) || DEFAULT_AI_BRIEFING_SOURCE,
    sourcesUsed: sourcesUsed.length ? sourcesUsed : [DEFAULT_AI_BRIEFING_SOURCE],
    dueDate: normalizeDueDate(rawCard.dueDate),
    estimatedTime: normalizeOptionalText(rawCard.estimatedTime, 48),
    createdAt,
    cardGroup,
    cardType,
    issueKey:
      normalizeOptionalText(rawCard.issueKey, 120) ||
      buildIssueKey({
        source: normalizeOptionalText(rawCard.source, 64) || DEFAULT_AI_BRIEFING_SOURCE,
        sourceId: rawCard.sourceId,
        cardType,
        title,
        dueDate: rawCard.dueDate,
      }, stableId),
    summary: short || getFirstSentence(details, 140) || getFirstSentence(why, 140) || 'Review this insight.',
    detail: details || short || why || recommendedAction,
    tone: normalizeOptionalText(rawCard.tone, 64) || decisionLabel,
    sourceStatus:
      mode === 'live'
        ? 'Live Daily AI Briefing'
        : mode === 'fallback'
          ? 'Safe fallback briefing'
          : 'Mock Daily AI Briefing',
    actionLabel: recommendedAction,
    integrationMode: mode,
    isUserGenerated: false,
  }
}

function getBriefingCardRepairReasons(rawCard) {
  if (!rawCard || typeof rawCard !== 'object') {
    return []
  }

  const repairs = []
  const hasDetails = Boolean(rawCard.details || rawCard.detail)
  const descriptionFields = getDescriptionFields(rawCard.description)
  const explicitAction = rawCard.recommendedAction || rawCard.action || rawCard.actionLabel
  const explicitLabel = rawCard.decisionLabel || rawCard.label || rawCard.actionLabel

  if (!rawCard.short && rawCard.summary) {
    repairs.push('summary_to_short')
  }

  if (!rawCard.details && !rawCard.detail && descriptionFields.detailsFromDescription) {
    repairs.push('description_to_details')
  }

  if (!rawCard.short && descriptionFields.shortFromDescription) {
    repairs.push('description_to_short')
  }

  if (!rawCard.recommendedAction && rawCard.action) {
    repairs.push('action_to_recommendedAction')
  }

  if (!rawCard.why && rawCard.reason) {
    repairs.push('reason_to_why')
  }

  if (!rawCard.decisionLabel && rawCard.label) {
    repairs.push('label_to_decisionLabel')
  }

  if (!rawCard.title && explicitLabel && explicitAction) {
    repairs.push('generated_title_from_action')
  }

  if (!rawCard.short && (hasDetails || rawCard.description || rawCard.why || rawCard.reason)) {
    repairs.push('generated_short')
  }

  if (!rawCard.recommendedAction && !rawCard.action && !rawCard.actionLabel) {
    repairs.push('default_recommendedAction')
  }

  if (!rawCard.id) {
    repairs.push('generated_id')
  }

  if (!rawCard.createdAt) {
    repairs.push('generated_createdAt')
  }

  return repairs
}

function getBriefingCardRejectionReason(rawCard) {
  if (!rawCard || typeof rawCard !== 'object') {
    return 'invalid_card'
  }

  const explicitAction = rawCard.recommendedAction || rawCard.action || rawCard.actionLabel
  const explicitLabel = rawCard.decisionLabel || rawCard.label || rawCard.actionLabel
  const hasTitle = Boolean(normalizeOptionalText(rawCard.title, 120))
  const canGenerateTitle = Boolean(explicitLabel && explicitAction)
  const hasUsefulContent = Boolean(
    normalizeOptionalText(rawCard.short, 180) ||
      normalizeOptionalText(rawCard.summary, 180) ||
      normalizeOptionalText(rawCard.description, 420) ||
      normalizeCardText(rawCard.details, 420) ||
      normalizeCardText(rawCard.detail, 420) ||
      normalizeCardText(rawCard.why, 320) ||
      normalizeCardText(rawCard.reason, 320) ||
      normalizeBulletList(rawCard.summaryBullets, 2, 140).length ||
      normalizeBulletList(rawCard.detailsBullets ?? rawCard.detailBullets, 4, 180).length ||
      normalizeBulletList(rawCard.whyBullets, 2, 180).length ||
      normalizeBulletList(rawCard.actionBullets ?? rawCard.actions ?? rawCard.recommendedActions, 3, 180).length ||
      normalizeOptionalText(explicitAction, 180),
  )

  if (!hasTitle && !canGenerateTitle) {
    return 'missing_title'
  }

  if (!hasUsefulContent) {
    return 'missing_useful_content'
  }

  return 'normalization_failed'
}

function normalizeBriefingCards(rawCards, mode) {
  const seenKeys = new Set()
  const rejectionReasons = []
  const inputCards = Array.isArray(rawCards) ? rawCards : rawCards ? [rawCards] : []
  let repairedCardCount = 0
  const acceptedCards = inputCards
    .map((card, index) => {
      const repairReasons = getBriefingCardRepairReasons(card)
      const normalizedCard = normalizeBriefingCard(card, index, mode)

      if (!normalizedCard) {
        rejectionReasons.push(getBriefingCardRejectionReason(card))
      } else if (repairReasons.length > 0) {
        repairedCardCount += 1
      }

      return normalizedCard
    })
    .filter(Boolean)
    .filter((card) => {
      const dedupeKey = `${card.id}|${card.title.toLowerCase()}`

      if (seenKeys.has(dedupeKey)) {
        rejectionReasons.push('duplicate_card')
        return false
      }

      seenKeys.add(dedupeKey)
      return true
    })
    .sort((left, right) => {
      const orderDifference = getCardOrder(left) - getCardOrder(right)

      if (orderDifference !== 0) {
        return orderDifference
      }

      return (right.urgency ?? 0) - (left.urgency ?? 0)
    })

  const rejectionCounts = rejectionReasons.reduce((counts, reason) => {
    counts[reason] = (counts[reason] ?? 0) + 1
    return counts
  }, {})
  const urgencyDistribution = acceptedCards.reduce(
    (counts, card) => {
      const urgencyKey = String(card.urgency)
      counts[urgencyKey] = (counts[urgencyKey] ?? 0) + 1
      return counts
    },
    { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  )
  const decisionLabelCounts = acceptedCards.reduce((counts, card) => {
    const label = card.decisionLabel || 'Unlabeled'
    counts[label] = (counts[label] ?? 0) + 1
    return counts
  }, {})
  const cardGroupCounts = acceptedCards.reduce((counts, card) => {
    const group = card.cardGroup || 'optional'
    counts[group] = (counts[group] ?? 0) + 1
    return counts
  }, {})

  console.log('Daily AI Briefing card normalization summary', {
    rawCardCount: inputCards.length,
    repairedCardCount,
    acceptedCardCount: acceptedCards.length,
    rejectedCardCount: Math.max(0, inputCards.length - acceptedCards.length),
    rejectionReasons: rejectionCounts,
    urgencyDistribution,
    decisionLabelCounts,
    requiredCardCount: cardGroupCounts.required ?? 0,
    optionalCardCount: cardGroupCounts.optional ?? 0,
  })

  return acceptedCards
}

function makeFallbackCard(card) {
  return card
}

function pickFirst(...items) {
  return items.find(Boolean) ?? null
}

function getWaitingUrgency(task) {
  if (!task) {
    return 2
  }

  if (
    String(task.reason ?? '').includes('overdue') ||
    (typeof task.daysUntilDue === 'number' && task.daysUntilDue <= 1)
  ) {
    return 5
  }

  if (
    (typeof task.ageDays === 'number' && task.ageDays > 14) ||
    (typeof task.daysUntilDue === 'number' && task.daysUntilDue <= WAITING_DUE_SOON_DAYS)
  ) {
    return 4
  }

  if (typeof task.ageDays === 'number' && task.ageDays > WAITING_FOLLOW_UP_THRESHOLD_DAYS) {
    return 3
  }

  return 2
}

function pickMealOption(meals = []) {
  return meals
    .slice()
    .sort((left, right) => (right.fitScore ?? 0) - (left.fitScore ?? 0))[0] ?? null
}

function getMealItems(meal) {
  return normalizeStringList(
    meal?.proteinOptions?.length ? meal.proteinOptions : meal?.mainOptions,
    3,
    80,
  )
}

function getWhoopMealPlanningReason(whoop) {
  if (!whoop) {
    return ''
  }

  if (whoop.workouts?.loggedToday) {
    return 'Since WHOOP shows a workout already logged today, choose the more substantial protein-forward option without treating calories as a target.'
  }

  if (
    whoop.energy?.outputLabel === 'high output day' ||
    whoop.energy?.planningLabels?.includes('high output day')
  ) {
    return 'Since WHOOP shows a higher-output day, favor a substantial balanced option without calculating calorie targets.'
  }

  return ''
}

function buildMealCard({ meal, mealPeriod, createdAt, whoop = null }) {
  if (!meal) {
    return null
  }

  const mealItems = getMealItems(meal)
  const backupOptions = []
  const whoopMealReason = getWhoopMealPlanningReason(whoop)

  return {
    id: `briefing-${mealPeriod.toLowerCase()}`,
    cardGroup: 'required',
    cardType: mealPeriod.toLowerCase(),
    category: 'Food',
    decisionLabel: 'Food pick',
    title: `${mealPeriod}: ${meal.diningHall}`,
    short: whoopMealReason
      ? `${meal.diningHall}: ${mealItems.join(', ') || 'choose the strongest listed options'}.`
      : `Best fit: ${mealItems.join(', ') || 'review the main meal options'}.`,
    details: [
      `Recommended: ${meal.diningHall}: ${(meal.mainOptions ?? []).slice(0, 4).join(', ') || 'no specific items listed'}`,
      backupOptions.length ? `Backup: ${backupOptions.join('; ')}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    why: [whoopMealReason, meal.mealHours ? `Meal hours: ${meal.mealHours}.` : 'Main dining hall pick; keep the decision simple.']
      .filter(Boolean)
      .join(' '),
    recommendedAction: `Go to ${meal.diningHall} for ${mealItems.join(', ') || String(meal.meal).toLowerCase()}.`,
    urgency: 2,
    source: 'Daily AI Briefing',
    sourcesUsed: ['Brown Dining'],
    dueDate: meal.date,
    estimatedTime: '30 min',
    createdAt,
  }
}

function buildRiskRadarCard(context, createdAt) {
  const risks = context.riskCandidates ?? []
  const topRisks = risks.slice(0, 4)

  if (!topRisks.length) {
    return {
      id: 'briefing-risk-radar',
      cardGroup: 'required',
      cardType: 'risk_radar',
      category: 'Planning',
      decisionLabel: 'At risk',
      title: 'Risk Radar',
      short: 'No major risks stand out from the current source context.',
      details: 'Use the best open block for planned work instead of chasing source noise.',
      why: 'Risk Radar is included daily so a calm day is explicit, not assumed.',
      recommendedAction: 'Follow the daily schedule and keep optional items optional.',
      urgency: 2,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Todoist', 'Google Sheets', 'Google Calendar'],
      dueDate: null,
      estimatedTime: '3 min',
      createdAt,
    }
  }

  return {
    id: 'briefing-risk-radar',
    cardGroup: 'required',
    cardType: 'risk_radar',
    category: 'Planning',
    decisionLabel: 'At risk',
    title: 'Risk Radar',
    short: `${topRisks[0].title} is the top risk to keep visible.`,
    details: topRisks
      .map((risk) => `${risk.title}: ${(risk.reasons ?? []).join(', ') || risk.type}`)
      .join('\n'),
    why: 'These are the strongest deadline, stale-work, follow-up, or review risks in the compact context.',
    recommendedAction: 'Handle the highest-risk item before adding optional work.',
    urgency: Math.min(5, Math.max(...topRisks.map((risk) => risk.urgencyHint ?? 3))),
    source: 'Daily AI Briefing',
    sourcesUsed: ['Todoist', 'Google Sheets', 'Google Calendar'],
    dueDate: topRisks.find((risk) => risk.dueDate)?.dueDate ?? null,
    estimatedTime: '5 min',
    createdAt,
  }
}

function buildDailyScheduleCard({ context, nextWork, workWindow, lunchMeal, dinnerMeal, event, createdAt }) {
  const scheduleLines = []
  const workoutLoggedToday = Boolean(context.whoop?.workouts?.loggedToday)

  if (workWindow && nextWork) {
    scheduleLines.push(`${workWindow.label}: ${nextWork.assignment || nextWork.title || nextWork.project} first pass`)
  } else if (workWindow) {
    scheduleLines.push(`${workWindow.label}: protect this as the main useful block`)
  }

  if (context.googleCalendar.lightAdminBlock) {
    scheduleLines.push(`${context.googleCalendar.lightAdminBlock.label}: light admin or source cleanup`)
  }

  if (workoutLoggedToday && context.googleCalendar.recoveryBlock) {
    scheduleLines.push(
      `${context.googleCalendar.recoveryBlock.label}: recovery (${context.googleCalendar.recoveryBlock.activitySuggestion || 'mobility, walk, stretch, or light movement'})`,
    )
  } else if (context.googleCalendar.workoutBlock) {
    const workoutPlan =
      context.whoop?.readiness?.label === 'readiness low'
        ? 'lighter workout or recovery-friendly movement'
        : context.whoop?.readiness?.label === 'readiness high'
          ? 'harder workout window if the schedule supports it'
          : 'workout window'
    scheduleLines.push(`${context.googleCalendar.workoutBlock.label}: ${workoutPlan}`)
  }

  if (lunchMeal) {
    scheduleLines.push(`Lunch: ${lunchMeal.diningHall} for ${getMealItems(lunchMeal).join(', ') || 'the best main options'}`)
  }

  if (dinnerMeal) {
    scheduleLines.push(`Dinner: ${dinnerMeal.diningHall} for ${getMealItems(dinnerMeal).join(', ') || 'the best main options'}`)
  }

  if (event) {
    scheduleLines.push(`${event.title}: optional; only attend if the main work block is protected`)
  }

  if (!scheduleLines.length && context.googleCalendar.todayTimedEvents.length) {
    scheduleLines.push(...context.googleCalendar.todayTimedEvents.slice(0, 4).map((eventItem) => `${eventItem.title}: ${eventItem.start}`))
  }

  if (!scheduleLines.length) {
    return null
  }

  return {
    id: 'briefing-daily-schedule',
    cardGroup: 'required',
    cardType: 'daily_schedule',
    category: 'Calendar',
    decisionLabel: 'Daily plan',
    title: 'Daily Schedule',
    short: nextWork
      ? `Use the best block for ${nextWork.assignment || nextWork.title || nextWork.project}, then keep meals and optional items simple.`
      : 'Use the day around the clearest available blocks and keep optional items optional.',
    details: scheduleLines.map((line) => `- ${line}`).join('\n'),
    why: 'This turns calendar availability, work pressure, meals, and optional events into a usable day plan.',
    recommendedAction: 'Follow this order before adding new commitments.',
    urgency: nextWork ? 3 : 2,
    source: 'Daily AI Briefing',
    sourcesUsed: [
      'Google Calendar',
      'Todoist',
      'Google Sheets',
      'Brown Dining',
      'Brown Events',
      ...(context.whoop ? ['WHOOP'] : []),
    ],
    dueDate: workWindow?.start ?? null,
    estimatedTime: 'Daily plan',
    createdAt,
  }
}

function getFallbackCardSourceData(context) {
  const assignment = context.googleSheets.assignments[0]
  const overdueTask = context.todoist.overdue[0]
  const highPriorityTask = context.todoist.highPriority[0]
  const project = context.googleSheets.projectsAtRisk[0]
  const admin = context.googleSheets.adminDeadlines[0]
  const workWindow =
    context.googleCalendar.bestDeepWorkBlock ??
    context.googleCalendar.usableWindowsToday.find((window) => window.suggestedUse === 'Deep work block') ??
    context.googleCalendar.bestUsableWindowToday

  return {
    assignment,
    overdueTask,
    highPriorityTask,
    project,
    admin,
    workWindow,
    event: context.brownEvents.relevantEvents[0],
    lunchMeal: pickMealOption(context.brownDining.lunch),
    dinnerMeal: pickMealOption(context.brownDining.dinner),
    nextWork: pickFirst(assignment, overdueTask, highPriorityTask, project, admin),
  }
}

function buildFallbackDailyScheduleCard(context, createdAt = new Date().toISOString()) {
  const sourceData = getFallbackCardSourceData(context)

  return buildDailyScheduleCard({
    context,
    nextWork: sourceData.nextWork,
    workWindow: sourceData.workWindow,
    lunchMeal: sourceData.lunchMeal,
    dinnerMeal: sourceData.dinnerMeal,
    event: sourceData.event,
    createdAt,
  })
}

function buildFallbackNextBestActionCard(context, createdAt = new Date().toISOString()) {
  const { assignment, overdueTask, highPriorityTask, project, admin, workWindow, nextWork } =
    getFallbackCardSourceData(context)

  const title = assignment
    ? `Start ${assignment.assignment}`
    : overdueTask
      ? `Clear ${overdueTask.title}`
      : project
        ? `Move ${project.project}`
        : admin
          ? `Clear ${admin.item}`
          : highPriorityTask
            ? `Start ${highPriorityTask.title}`
            : 'Choose the first useful block'
  const dueDate = assignment?.dueDate || overdueTask?.dueDate || project?.deadline || admin?.deadline || highPriorityTask?.dueDate || null
  const urgency =
    overdueTask ||
    assignment?.isOverdue ||
    (isNumber(assignment?.daysUntilDue) && assignment.daysUntilDue <= 1) ||
    (isNumber(admin?.daysUntilDeadline) && admin.daysUntilDeadline <= 1)
      ? 5
      : assignment || admin || highPriorityTask || project?.isStale
        ? 4
        : 3

  return {
    id: 'briefing-next-best-action',
    cardGroup: 'required',
    cardType: 'next_best_action',
    category: assignment ? 'School' : overdueTask || admin ? 'Urgent' : 'Projects',
    decisionLabel: 'Next best action',
    title,
    short: nextWork
      ? 'This is the highest-leverage immediate action in the current source context.'
      : 'No single task dominates, so protect the first useful block instead of adding noise.',
    details:
      assignment?.note ||
      overdueTask?.note ||
      project?.nextStep ||
      admin?.note ||
      highPriorityTask?.note ||
      'The source context does not show a stronger task, so the first useful block should stay simple.',
    why: nextWork
      ? 'Signal picked this over optional signals because it most directly changes the day.'
      : 'Next Best Action is included daily so a calm source state still becomes an actionable plan.',
    recommendedAction: workWindow
      ? `Use ${workWindow.label} for the first concrete pass.`
      : nextWork
        ? 'Start the smallest concrete first step now.'
        : 'Keep the next 25 minutes focused on the simplest planned task.',
    urgency,
    source: 'Daily AI Briefing',
    sourcesUsed: ['Todoist', 'Google Sheets', 'Google Calendar'],
    dueDate,
    estimatedTime: assignment?.estimatedTime || (workWindow?.estimatedMinutes ? `${workWindow.estimatedMinutes} min` : '30 min'),
    createdAt,
  }
}

function buildFallbackRiskRadarCard(context, createdAt = new Date().toISOString()) {
  return buildRiskRadarCard(context, createdAt)
}

function getPlanSubject(item) {
  return item?.assignment || item?.title || item?.project || item?.item || item?.company || null
}

function buildPlanSectionCard(context, cardType, createdAt = new Date().toISOString()) {
  const sourceData = getFallbackCardSourceData(context)
  const nextWork = sourceData.nextWork
  const workWindow = sourceData.workWindow
  const workoutLoggedToday = Boolean(context.whoop?.workouts?.loggedToday)
  const waitingCount =
    Number(context.todoist.waitingTasksFound ?? 0) +
    Number(context.googleSheets.waitingApplications?.length ?? 0)
  const optionalContext = [
    context.brownDining.lunch.length || context.brownDining.dinner.length ? 'dining' : '',
    context.weather ? 'mild weather' : '',
    waitingCount ? 'waiting items with no overdue follow-up' : '',
    context.brownEvents.relevantEvents.length ? 'low-priority events' : '',
  ].filter(Boolean)

  if (cardType === 'todays_move') {
    const subject = getPlanSubject(nextWork)

    return {
      id: 'briefing-todays-move',
      cardGroup: 'required',
      cardType,
      category: 'Plan',
      decisionLabel: "Today's Move",
      title: "Today's Move",
      short: subject
        ? `Use the best available block for ${subject}.`
        : 'Choose one concrete work outcome before opening optional context.',
      details: subject
        ? `${subject} is the most useful action surfaced by tasks, sheets, and schedule context.`
        : 'No single deadline dominates, so the move is to keep the day intentionally narrow.',
      why: 'The brief should name the main move instead of repeating every card.',
      recommendedAction: workWindow
        ? `Use ${workWindow.label} for the first focused pass.`
        : 'Start with a 25-minute concrete pass.',
      urgency: nextWork ? 4 : 3,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Todoist', 'Google Sheets', 'Google Calendar'],
      dueDate: nextWork?.dueDate || nextWork?.deadline || workWindow?.start || null,
      estimatedTime: workWindow?.estimatedMinutes ? `${Math.min(workWindow.estimatedMinutes, 120)} min` : '25 min',
      createdAt,
    }
  }

  if (cardType === 'best_block') {
    return {
      id: 'briefing-best-block',
      cardGroup: 'required',
      cardType,
      category: 'Schedule',
      decisionLabel: 'Best Block',
      title: 'Best Block',
      short: workWindow ? `${workWindow.label} is the cleanest block to protect.` : 'Use the first clean 25-minute opening.',
      details: workWindow
        ? `Treat it as ${String(workWindow.suggestedUse || 'focused work').toLowerCase()}.`
        : 'The calendar does not show a stronger named block.',
      why: 'A short brief needs one protected time decision.',
      recommendedAction: workWindow ? 'Name the outcome before the block starts.' : 'Start a small block when the day opens.',
      urgency: workWindow ? 3 : 2,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Google Calendar'],
      dueDate: workWindow?.start ?? null,
      estimatedTime: workWindow?.estimatedMinutes ? `${Math.min(workWindow.estimatedMinutes, 120)} min` : '25 min',
      createdAt,
    }
  }

  if (cardType === 'constraint') {
    return {
      id: 'briefing-constraint',
      cardGroup: 'required',
      cardType,
      category: workoutLoggedToday ? 'Health' : 'Plan',
      decisionLabel: 'Constraint',
      title: 'Constraint',
      short: workoutLoggedToday
        ? 'Workout already logged today. Keep movement recovery-only.'
        : 'Do not let optional context compete with the main work block.',
      details: workoutLoggedToday
        ? 'Recovery, mobility, walking, stretching, or rest are the default movement options.'
        : 'Dining, events, and mild context should stay behind the main move.',
      why: 'Constraints prevent the brief from becoming a duplicate card feed.',
      recommendedAction: workoutLoggedToday
        ? 'Use recovery-only movement unless you explicitly choose otherwise.'
        : 'Protect the main block before checking optional items.',
      urgency: workoutLoggedToday ? 2 : 3,
      source: 'Daily AI Briefing',
      sourcesUsed: workoutLoggedToday ? ['WHOOP', 'Google Calendar'] : ['Google Calendar', 'Brown Events', 'Brown Dining'],
      dueDate: null,
      estimatedTime: '',
      createdAt,
    }
  }

  if (cardType === 'cleanup') {
    const dataIssue = (context.sourceFailures ?? [])[0]
    const cleanupText = dataIssue
      ? `${dataIssue.source || 'A source'} failed to refresh; today's plan may be incomplete.`
      : waitingCount
        ? `${waitingCount} waiting item${waitingCount === 1 ? '' : 's'} can stay in review unless a follow-up is overdue.`
        : 'No cleanup needs to outrank the main move.'

    return {
      id: 'briefing-cleanup',
      cardGroup: 'required',
      cardType,
      category: dataIssue ? 'Data Issue' : 'Admin',
      decisionLabel: 'Cleanup',
      title: 'Cleanup',
      short: cleanupText,
      details: cleanupText,
      why: dataIssue ? 'Planning depends on complete source data.' : 'Cleanup is useful only if it reduces drift.',
      recommendedAction: dataIssue ? 'Refresh or fix the source before trusting the plan completely.' : 'Review waiting items only after the main block.',
      urgency: dataIssue ? 5 : waitingCount ? 2 : 1,
      source: 'Daily AI Briefing',
      sourcesUsed: dataIssue ? ['Source status'] : ['Todoist', 'Google Sheets'],
      dueDate: null,
      estimatedTime: dataIssue ? 'Source check' : '5 min',
      createdAt,
    }
  }

  if (cardType === 'ignore_today') {
    return {
      id: 'briefing-ignore-today',
      cardGroup: 'required',
      cardType,
      category: 'Plan',
      decisionLabel: 'Ignore Today',
      title: 'Ignore Today',
      short: optionalContext.length
        ? `${optionalContext.join(', ')} can stay out of the main plan.`
        : 'Do not hunt for extra work if the main move is clear.',
      details: optionalContext.length
        ? `Ignore ${optionalContext.join(', ')} unless one becomes pinned, due today, or clearly high relevance.`
        : 'The brief is intentionally short; source cards remain available in Context.',
      why: 'This keeps weather, dining, events, and waiting noise from crowding real work.',
      recommendedAction: 'Leave optional context in the source feed until the main move is protected.',
      urgency: 1,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Brown Dining', 'Brown Events', 'Weather', 'Todoist', 'Google Sheets'],
      dueDate: null,
      estimatedTime: '',
      createdAt,
    }
  }

  return null
}

function buildFallbackDiningCard(context, mealPeriod, createdAt = new Date().toISOString()) {
  const meal = pickMealOption(context.brownDining[String(mealPeriod).toLowerCase()])

  return buildMealCard({
    meal,
    mealPeriod: String(mealPeriod).toLowerCase() === 'dinner' ? 'Dinner' : 'Lunch',
    createdAt,
    whoop: context.whoop,
  })
}

// eslint-disable-next-line no-unused-vars
function buildDeterministicBriefingCards(context, mode = 'mock') {
  const createdAt = new Date().toISOString()
  const cards = []
  const assignment = context.googleSheets.assignments[0]
  const overdueTask = context.todoist.overdue[0]
  const highPriorityTask = context.todoist.highPriority[0]
  const waitingTask =
    context.todoist.followUpNeededTasks[0] ??
    context.todoist.oldWaitingTasks[0] ??
    context.todoist.waitingDueSoonTasks[0] ??
    context.todoist.waitingTasks[0]
  const waitingApplication = context.googleSheets.waitingApplications[0]
  const reviewTopic = context.googleSheets.topicsForReview[0]
  const project = context.googleSheets.projectsAtRisk[0]
  const admin = context.googleSheets.adminDeadlines[0]
  const workWindow =
    context.googleCalendar.usableWindowsToday.find((window) => window.suggestedUse === 'Deep work block') ??
    context.googleCalendar.bestUsableWindowToday
  const event = context.brownEvents.relevantEvents[0]
  const lunchMeal = pickMealOption(context.brownDining.lunch)
  const dinnerMeal = pickMealOption(context.brownDining.dinner)
  const nextEvent = context.googleCalendar.nextEvent
  const whoopReadiness = context.whoop?.readiness ?? null

  const nextWork = pickFirst(assignment, overdueTask, highPriorityTask, project)
  const topWorkUrgency =
    overdueTask ||
    assignment?.isOverdue ||
    (isNumber(assignment?.daysUntilDue) && assignment.daysUntilDue <= 1) ||
    (isNumber(admin?.daysUntilDeadline) && admin.daysUntilDeadline <= 1)
      ? 5
      : assignment || highPriorityTask || project?.isStale
        ? 4
        : 3

  const dailyScheduleCard = buildDailyScheduleCard({
    context,
    nextWork,
    workWindow,
    lunchMeal,
    dinnerMeal,
    event,
    createdAt,
  })

  if (dailyScheduleCard) {
    cards.push(dailyScheduleCard)
  }

  if (nextWork) {
    const title = assignment
      ? `Protect time for ${assignment.assignment}`
      : overdueTask
        ? `Clear the overdue task: ${overdueTask.title}`
        : project
          ? `Move ${project.project} before it slips`
          : `Start ${highPriorityTask.title}`

    cards.push(
      makeFallbackCard({
        id: 'briefing-next-best-action',
        cardGroup: 'required',
        cardType: 'next_best_action',
        category: assignment ? 'School' : overdueTask ? 'Urgent' : 'Projects',
        decisionLabel: overdueTask ? 'At risk' : 'Next best action',
        title,
        short: 'This is the clearest work item that can change the shape of the day.',
        details:
          assignment?.note ||
          overdueTask?.note ||
          project?.nextStep ||
          highPriorityTask?.note ||
          'It has the strongest combination of timing, priority, and momentum pressure.',
        why:
          'The briefing picked this over lower-priority source data because it has either deadline pressure, overdue pressure, or project pacing risk.',
        recommendedAction: workWindow
          ? `Use ${workWindow.label} for a focused pass.`
          : 'Schedule the next concrete work block now.',
        urgency: topWorkUrgency,
        source: 'Daily AI Briefing',
        sourcesUsed: ['Todoist', 'Google Sheets', 'Google Calendar'],
        dueDate: assignment?.dueDate || overdueTask?.dueDate || project?.deadline || highPriorityTask?.dueDate || null,
        estimatedTime: assignment?.estimatedTime || (workWindow?.estimatedMinutes ? `${workWindow.estimatedMinutes} min` : '30 min'),
        createdAt,
      }),
    )
  }

  const lunchCard = buildMealCard({ meal: lunchMeal, mealPeriod: 'Lunch', createdAt, whoop: context.whoop })
  const dinnerCard = buildMealCard({ meal: dinnerMeal, mealPeriod: 'Dinner', createdAt, whoop: context.whoop })

  if (lunchCard) {
    cards.push(lunchCard)
  }

  if (dinnerCard) {
    cards.push(dinnerCard)
  }

  cards.push(buildRiskRadarCard(context, createdAt))

  if (workWindow) {
    cards.push({
      id: 'briefing-protect-block',
      cardGroup: 'optional',
      cardType: 'protect_this_block',
      category: workWindow.suggestedUse === 'Light admin block' ? 'Admin' : 'Calendar',
      decisionLabel: 'Use this block',
      title: 'Protect this block',
      short: `${workWindow.label} is the cleanest planning window in the calendar context.`,
      details: `Treat it as a ${String(workWindow.suggestedUse).toLowerCase()} instead of a vague open stretch.`,
      why: 'Calendar availability is useful only when it becomes a realistic work, workout, or admin window.',
      recommendedAction: 'Name the outcome for that block before it starts.',
      urgency: nextWork ? 3 : 2,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Google Calendar', 'Todoist', 'Google Sheets'],
      dueDate: workWindow.start,
      estimatedTime: `${workWindow.estimatedMinutes} min`,
      createdAt,
    })
  }

  if (waitingTask) {
    cards.push({
      id: 'briefing-waiting-on',
      category: 'Admin',
      decisionLabel: 'Waiting on',
      title: `Monitor ${waitingTask.title}`,
      short: 'This is marked waiting or blocked, so it should be tracked without becoming scheduled work.',
      details: waitingTask.note || `${waitingTask.project || 'Todoist'} has a waiting item that may need follow-up.`,
      why: waitingTask.followUpNeeded
        ? `It is blocked, but ${waitingTask.reason} means a small follow-up may prevent drift.`
        : 'Waiting items belong in a monitoring lane unless a follow-up is due.',
      recommendedAction: waitingTask.followUpNeeded
        ? 'Send or schedule one follow-up.'
        : 'Leave it unscheduled and review it later.',
      urgency: getWaitingUrgency(waitingTask),
      source: 'Daily AI Briefing',
      sourcesUsed: ['Todoist'],
      dueDate: waitingTask.dueDate,
      estimatedTime: '5 min',
      createdAt,
    })
  }

  if (!waitingTask && waitingApplication) {
    cards.push({
      id: 'briefing-waiting-on-application',
      category: 'Admin',
      decisionLabel: 'Waiting on',
      title: `Monitor ${waitingApplication.company}`,
      short: 'This application is in a waiting or follow-up state, so it should be monitored without taking over the day.',
      details: waitingApplication.note || `${waitingApplication.position || 'The role'} is not active work unless a follow-up is due.`,
      why: 'Sheets waiting items are included to prevent quiet follow-ups from disappearing without turning them into deep-work tasks.',
      recommendedAction: 'Check whether a follow-up is due, then leave it unscheduled if not.',
      urgency: 2,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Google Sheets'],
      dueDate: null,
      estimatedTime: '5 min',
      createdAt,
    })
  }

  if (reviewTopic) {
    cards.push({
      id: 'briefing-review-topic',
      category: 'School',
      decisionLabel: 'Review before it fades',
      title: `${reviewTopic.topic} is ready for a short recall pass`,
      short: 'This is a small study action that can prevent a larger catch-up later.',
      details:
        reviewTopic.note ||
        `${reviewTopic.understandingSignal || 'The topic'} is marked as review-worthy now.`,
      why: 'The topic is due for review, high priority, or shaky enough to matter before it becomes deadline work.',
      recommendedAction: 'Do a 20-minute active recall pass and write one proof-of-understanding sentence.',
      urgency: reviewTopic.daysUntilReview !== null && reviewTopic.daysUntilReview <= 0 ? 4 : 3,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Google Sheets'],
      dueDate: reviewTopic.reviewDate,
      estimatedTime: '20 min',
      createdAt,
    })
  }

  if (admin) {
    cards.push({
      id: 'briefing-admin-checklist',
      category: admin.daysUntilDeadline <= 1 ? 'Urgent' : 'Admin',
      decisionLabel: admin.daysUntilDeadline <= 1 ? 'At risk' : 'Next best action',
      title: `Clear ${admin.item} before it becomes noisy`,
      short: 'This admin item is small enough to handle, but close enough to create friction if ignored.',
      details: admin.note || `${admin.area || 'Admin'} has a deadline or high priority signal.`,
      why: 'The briefing includes this because a short admin pass can protect deeper work from interruption later.',
      recommendedAction: 'Clear it in one short pass or capture the blocker.',
      urgency: admin.daysUntilDeadline <= 1 ? 5 : 4,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Google Sheets'],
      dueDate: admin.deadline,
      estimatedTime: '12 min',
      createdAt,
    })
  }

  if (event) {
    cards.push({
      id: 'briefing-campus-event',
      cardGroup: 'optional',
      cardType: topWorkUrgency >= 4 ? 'skip_this' : 'worth_attending',
      category: 'Campus',
      decisionLabel: 'Campus opportunity',
      title: `${event.title} is worth a quick yes/no`,
      short: `It matches ${event.relevanceReasons.slice(0, 2).join(' / ') || event.category}.`,
      details: event.highlights || 'This is optional, but timely enough to decide before the week fills up.',
      why: 'The event is included because it matches stated interest areas and is close enough to affect planning.',
      recommendedAction:
        topWorkUrgency >= 4
          ? 'Consider it only after the urgent work block is protected.'
          : 'Decide whether it deserves a calendar hold; skip it cleanly if it would fragment focus.',
      urgency: topWorkUrgency >= 4 ? 2 : 3,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Brown Events', 'Google Calendar'],
      dueDate: event.start,
      estimatedTime: '5 min review',
      createdAt,
    })
  }

  if (context.weather) {
    cards.push({
      id: 'briefing-weather-note',
      cardGroup: 'optional',
      cardType: context.weather.hasOutdoorWindow ? 'outdoor_window' : 'weather_timing',
      category: 'Health',
      decisionLabel: 'Plan around this',
      title: 'Weather should shape one small planning choice',
      short: `${context.weather.condition || 'Today'} in ${context.weather.location || 'your area'} may affect timing.`,
      details: context.weather.planningSignal,
      why: 'Weather is only included when it can change travel, outdoor timing, or energy planning.',
      recommendedAction: context.weather.planningSignal.includes('outdoor')
        ? 'Use a clear outdoor window for a walk or reset if it fits.'
        : 'Add buffer around travel or outdoor plans.',
      urgency: context.weather.planningSignal.includes('affect travel') ? 2 : 1,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Weather', 'Google Calendar'],
      dueDate: null,
      estimatedTime: '5 min',
      createdAt,
    })
  }

  if (whoopReadiness?.label === 'readiness low' || whoopReadiness?.label === 'readiness high') {
    const lowReadiness = whoopReadiness.label === 'readiness low'
    const workoutLoggedToday = Boolean(context.whoop?.workouts?.loggedToday)
    const recoveryAlreadyScheduled = workoutLoggedToday && Boolean(context.googleCalendar.recoveryBlock)
    const sleepPoor = String(context.whoop?.sleep?.label ?? '').includes('poor')
    const strainHigh =
      String(context.whoop?.strain?.label ?? '').includes('high') ||
      (isNumber(context.whoop?.strain?.today) && context.whoop.strain.today >= 14) ||
      (isNumber(context.whoop?.strain?.yesterday) && context.whoop.strain.yesterday >= 14)
    const hasExtraWhoopWarning = lowReadiness || sleepPoor || strainHigh

    if (!recoveryAlreadyScheduled || hasExtraWhoopWarning) {
      cards.push({
        id: workoutLoggedToday
          ? 'briefing-whoop-workout-already-logged'
          : lowReadiness ? 'briefing-whoop-readiness-low' : 'briefing-whoop-readiness-high',
        cardGroup: 'optional',
        cardType: workoutLoggedToday ? 'recovery_buffer' : lowReadiness ? 'recovery_buffer' : 'high_energy_opportunity',
        category: 'Health',
        decisionLabel: 'Plan around this',
        title: workoutLoggedToday
          ? 'WHOOP: Workout already logged'
          : lowReadiness ? 'WHOOP: Keep intensity lighter' : 'WHOOP: Good day for intensity',
        short: workoutLoggedToday
          ? 'WHOOP already shows a workout today, so avoid adding another normal workout by default.'
          : lowReadiness
            ? 'WHOOP readiness is low, so keep training and work intensity realistic around hard deadlines.'
            : 'WHOOP readiness is high, so a harder workout or deeper block can fit if the schedule supports it.',
        details: [
          context.whoop.recovery?.label ? `Recovery: ${context.whoop.recovery.label}` : '',
          context.whoop.sleep?.label ? `Sleep: ${context.whoop.sleep.label}` : '',
          context.whoop.strain?.label ? `Strain: ${context.whoop.strain.label}` : '',
          context.whoop.workouts?.latestWorkoutToday?.sportName
            ? `Today workout: ${context.whoop.workouts.latestWorkoutToday.sportName}.`
            : '',
          context.whoop.energy?.estimatedCalories
            ? `Cycle energy estimate: ${context.whoop.energy.estimatedCalories} WHOOP estimated calories burned.`
            : '',
        ].filter(Boolean).join(' '),
        why: 'WHOOP is used only as planning context for timing and intensity, not as medical or nutrition advice.',
        recommendedAction: workoutLoggedToday
          ? 'Use recovery, mobility, walking, or free time unless you explicitly want more training.'
          : lowReadiness
            ? whoopReadiness.workSuggestion || 'Choose lighter workout, admin, or review work after hard deadlines are protected.'
            : whoopReadiness.workSuggestion || 'Use the best open block for deep work or training if commitments allow.',
        urgency: lowReadiness ? 3 : 2,
        source: 'Daily AI Briefing',
        sourcesUsed: ['WHOOP', 'Google Calendar'],
        dueDate: null,
        estimatedTime: workoutLoggedToday || lowReadiness ? 'Recovery-aware' : 'Intensity window',
        createdAt,
      })
    }
  }

  if (context.focus.behindDailyGoal) {
    cards.push({
      id: 'briefing-focus-catchup',
      cardGroup: 'optional',
      cardType: 'behind_focus_goal',
      category: 'Projects',
      decisionLabel: 'Can wait',
      title: 'The focus goal is behind, but it does not need a giant catch-up',
      short: `${context.focus.todayMinutes} of ${context.focus.dailyGoalMinutes} focus minutes are logged today.`,
      details: 'A smaller protected block is more useful than trying to rescue the whole day at once.',
      why: 'Focus totals change the plan only when they help size the next block realistically.',
      recommendedAction: 'Use one 25-minute block before adding new commitments.',
      urgency: 1,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Focus', 'Google Calendar'],
      dueDate: null,
      estimatedTime: '25 min',
      createdAt,
    })
  }

  if (event && topWorkUrgency >= 4) {
    cards.push({
      id: 'briefing-can-wait-campus-event',
      cardGroup: 'optional',
      cardType: 'tradeoff_decision',
      category: 'Campus',
      decisionLabel: 'Can wait',
      title: `${event.title} can wait`,
      short: 'It is a useful opportunity, but it should not compete with the highest-pressure work signal.',
      details: 'Treat it as optional unless the urgent work is already complete or protected.',
      why: 'Northline is making the tradeoff explicit so optional campus value does not crowd deadline work.',
      recommendedAction: 'Revisit the event after the top work block is done.',
      urgency: 2,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Brown Events', 'Todoist', 'Google Sheets'],
      dueDate: event.start,
      estimatedTime: '5 min review',
      createdAt,
    })
  }

  if (!cards.length && nextEvent) {
    cards.push({
      id: 'briefing-calm-day',
      category: 'Calendar',
      decisionLabel: 'Can wait',
      title: 'No major cross-source risk is standing out',
      short: `The next scheduled item is ${nextEvent.title}.`,
      details: 'The compact context did not surface enough deadline, task, food, event, or weather pressure to justify extra cards.',
      why: 'The briefing avoids filler when source data does not change the plan.',
      recommendedAction: 'Keep the day simple and review the All tab only if you want raw source-derived cards.',
      urgency: 1,
      source: 'Daily AI Briefing',
      sourcesUsed: ['Google Calendar'],
      dueDate: nextEvent.start,
      estimatedTime: '5 min',
      createdAt,
    })
  }

  return normalizeBriefingCards(cards, mode)
}

// eslint-disable-next-line no-unused-vars
function ensureRequiredBriefingCards(context, cards, mode = 'live') {
  const requestedRequiredTypes = getRequiredCardTypesForContext(context)
  const returnedRequiredTypes = [...new Set(cards.map((card) => card.cardType).filter((cardType) =>
    requestedRequiredTypes.includes(cardType),
  ))]
  const repairedTypes = []
  const fallbackGeneratedTypes = []
  const nextCards = cards.map((card) => ({ ...card }))

  for (const requiredType of requestedRequiredTypes) {
    if (!isRequiredSourceAvailable(context, requiredType)) {
      continue
    }

    if (nextCards.some((card) => card.cardType === requiredType)) {
      continue
    }

    const repairableCard = nextCards.find((card) => isRepairableRequiredCard(card, requiredType))

    if (repairableCard) {
      repairableCard.cardType = requiredType
      repairableCard.cardGroup = 'required'
      repairedTypes.push(requiredType)
      continue
    }

    const fallbackCard = buildFallbackRequiredCard(context, requiredType, mode)

    if (fallbackCard) {
      nextCards.push(fallbackCard)
      fallbackGeneratedTypes.push(requiredType)
    }
  }

  console.log('Daily AI Briefing required card enforcement', {
    requestedRequiredTypes,
    returnedRequiredTypes,
    repairedTypes,
    fallbackGeneratedTypes,
    missingAfterEnforcement: requestedRequiredTypes.filter(
      (cardType) => !nextCards.some((card) => card.cardType === cardType),
    ),
    waitingTasksFound: context.todoist.waitingTasksFound,
    waitingTasksExcludedFromAi: context.todoist.waitingTasksExcludedFromAi,
    waitingTasksIncludedDueToExceptions: context.todoist.waitingTasksIncludedDueToExceptions,
    waitingIncludedReasons: (context.todoist.waitingTasks ?? []).map((task) => task.reasonIncluded).filter(Boolean),
  })

  const mergedCards = normalizeFinalBriefingCards(context, nextCards)
  const seenKeys = new Set()

  return mergedCards
    .filter((card) => {
      const dedupeKey = `${card.cardType}|${card.title.toLowerCase()}`

      if (seenKeys.has(dedupeKey)) {
        return false
      }

      seenKeys.add(dedupeKey)
      return true
    })
    .sort((left, right) => {
      const orderDifference = getCardOrder(left) - getCardOrder(right)

      if (orderDifference !== 0) {
        return orderDifference
      }

      return (right.urgency ?? 0) - (left.urgency ?? 0)
    })
}

function isRepairableRequiredCard(card, requiredType) {
  const searchText = getCardSearchText(card)

  if (requiredType === 'daily_schedule') {
    return card.decisionLabel === 'Daily plan' || searchText.includes('daily schedule')
  }

  if (requiredType === 'next_best_action') {
    return card.decisionLabel === 'Next best action' || searchText.includes('what should') || searchText.includes('do first')
  }

  if (requiredType === 'risk_radar') {
    return searchText.includes('risk radar') || searchText.includes('no major risks')
  }

  if (requiredType === 'lunch') {
    return card.decisionLabel === 'Food pick' && searchText.includes('lunch')
  }

  if (requiredType === 'dinner') {
    return card.decisionLabel === 'Food pick' && searchText.includes('dinner')
  }

  return false
}

function buildFallbackRequiredCard(context, cardType, mode = 'live') {
  const createdAt = new Date().toISOString()
  const fallbackCard =
    REQUIRED_CARD_TYPES.includes(cardType)
      ? buildPlanSectionCard(context, cardType, createdAt)
      : cardType === 'daily_schedule'
        ? buildFallbackDailyScheduleCard(context, createdAt)
        : cardType === 'next_best_action'
          ? buildFallbackNextBestActionCard(context, createdAt)
          : cardType === 'risk_radar'
            ? buildFallbackRiskRadarCard(context, createdAt)
            : cardType === 'lunch'
              ? buildFallbackDiningCard(context, 'lunch', createdAt)
              : cardType === 'dinner'
                ? buildFallbackDiningCard(context, 'dinner', createdAt)
                : null

  return fallbackCard ? normalizeBriefingCard(fallbackCard, 0, mode) : null
}

function isTimeSensitiveWaitingCard(card, context) {
  if (card.decisionLabel !== 'Waiting on' && card.cardType !== 'follow_up_queue') {
    return true
  }

  const searchText = getCardSearchText(card)
  const includedWaitingTitles = [
    ...(context.todoist.waitingTasks ?? []).map((task) => task.title),
    ...(context.googleSheets.waitingApplications ?? []).map((application) => application.company),
  ]
    .filter(Boolean)
    .map((title) => title.toLowerCase())

  return includedWaitingTitles.some((title) => searchText.includes(title))
}

function getRiskRadarUrgency(context) {
  const riskUrgency = Math.max(2, ...(context.riskCandidates ?? []).map((risk) => risk.urgencyHint ?? 2))
  const hasHardRisk = (context.riskCandidates ?? []).some((risk) => (risk.urgencyHint ?? 0) >= 5)

  return hasHardRisk ? 5 : Math.min(4, riskUrgency)
}

function normalizeFinalUrgency(card, context) {
  const urgency = normalizeUrgency(card.urgency ?? 3)
  const searchText = getCardSearchText(card)
  const hardDeadline =
    searchText.includes('overdue') ||
    searchText.includes('due today') ||
    searchText.includes('due tomorrow')

  if (card.cardType === 'daily_schedule') {
    return hardDeadline ? 4 : 3
  }

  if (card.cardType === 'risk_radar') {
    return getRiskRadarUrgency(context)
  }

  if (card.cardType === 'lunch' || card.cardType === 'dinner') {
    return Math.min(2, urgency)
  }

  if (card.decisionLabel === 'Waiting on' || card.cardType === 'follow_up_queue') {
    if (searchText.includes('overdue') || searchText.includes('due today') || searchText.includes('due tomorrow')) {
      return 5
    }

    return Math.min(4, Math.max(urgency, 4))
  }

  if (card.decisionLabel === 'Campus opportunity' || card.cardType === 'one_off_signal') {
    const minutesUntil = getMinutesUntil(card.dueDate, new Date(context.currentDate))
    const startsSoon = typeof minutesUntil === 'number' && minutesUntil >= 0 && minutesUntil <= 60
    return startsSoon && searchText.includes('highly relevant') ? Math.min(4, urgency) : Math.min(3, urgency)
  }

  if ((card.category === 'Projects' || card.category === 'Project') && searchText.match(/\b(8|9|10|11|12|13|14) days?\b/)) {
    return Math.min(3, urgency)
  }

  return urgency
}

function shouldReplaceWorkoutLoggedDailySchedule(card, context) {
  if (!context.whoop?.workouts?.loggedToday || card.cardType !== 'daily_schedule') {
    return false
  }

  return /\bworkout\b|workout-friendly|hard workout/i.test(getCardSearchText(card))
}

function replaceWorkoutLoggedDailySchedule(card, context) {
  const fallbackCard = buildFallbackDailyScheduleCard(context, card.createdAt ?? new Date().toISOString())

  return fallbackCard
    ? normalizeBriefingCard(fallbackCard, 0, card.mode ?? 'live')
    : card
}

function normalizeFinalBriefingCards(context, cards) {
  const urgencyDistribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  const normalizedCards = cards
    .filter((card) => isTimeSensitiveWaitingCard(card, context))
    .map((card) => {
      const safeCard = shouldReplaceWorkoutLoggedDailySchedule(card, context)
        ? replaceWorkoutLoggedDailySchedule(card, context)
        : card

      return {
        ...safeCard,
        urgency: normalizeFinalUrgency(safeCard, context),
      }
    })
    .sort((left, right) => {
      const orderDifference = getCardOrder(left) - getCardOrder(right)

      if (orderDifference !== 0) {
        return orderDifference
      }

      return (right.urgency ?? 0) - (left.urgency ?? 0)
    })

  for (const card of normalizedCards) {
    const urgencyKey = String(card.urgency)
    urgencyDistribution[urgencyKey] = (urgencyDistribution[urgencyKey] ?? 0) + 1
  }

  console.log('Daily AI Briefing final urgency distribution', {
    urgencyDistribution,
  })

  const planCards = normalizedCards.filter((card) => REQUIRED_CARD_TYPES.includes(card.cardType))

  return planCards.length >= 3 ? planCards.slice(0, REQUIRED_CARD_TYPES.length) : normalizedCards.slice(0, 6)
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

function summarizeResponseShape(responseBody) {
  return {
    topLevelKeys: Object.keys(responseBody ?? {}).sort(),
    outputItemTypes: Array.isArray(responseBody?.output)
      ? responseBody.output.map((item) => item?.type ?? null)
      : [],
    contentBlockTypes: Array.isArray(responseBody?.output)
      ? responseBody.output.map((item) =>
          Array.isArray(item?.content) ? item.content.map((content) => content?.type ?? null) : [],
        )
      : [],
  }
}

function logMissingTextResponseShape(responseBody, requestSummary) {
  console.error('OpenAI Daily Briefing response had no extractable text', {
    request: requestSummary,
    response: summarizeResponseShape(responseBody),
  })
}

function stripJsonCodeFence(outputText) {
  const trimmedOutput = outputText.trim()
  const fencedMatch = trimmedOutput.match(/```(?:json)?\s*([\s\S]*?)\s*```/)

  return fencedMatch ? fencedMatch[1].trim() : trimmedOutput
}

function parseJsonOutput(outputText) {
  const jsonText = stripJsonCodeFence(outputText)

  return JSON.parse(jsonText)
}

function logBriefingParseError(error, outputText, requestSummary) {
  console.error('OpenAI Daily Briefing JSON parse failed', {
    request: requestSummary,
    error: {
      message: error instanceof Error ? truncateForError(error.message) : 'Unknown parse error',
      textLength: outputText.length,
      preview: truncateForError(stripJsonCodeFence(outputText), 180),
    },
  })
}

function buildBriefingResponse({
  mode,
  status,
  cards,
  message,
  summary,
  syncedAt,
  sourceStatuses,
  cacheSource = null,
  compactContextHash = null,
  promptVersion = BRIEFING_PROMPT_VERSION,
  scheduleBlocks = [],
  ignoreToday = [],
  diagnostics = null,
}) {
  const normalizedCards = Array.isArray(cards) ? cards : cards ? [cards] : []
  const cardGroupCounts = normalizedCards.reduce((counts, card) => {
    const group = card.cardGroup || 'optional'
    counts[group] = (counts[group] ?? 0) + 1
    return counts
  }, {})

  console.log('Daily AI Briefing response card summary', {
    mode,
    status,
    cardCount: normalizedCards.length,
    requiredCardCount: cardGroupCounts.required ?? 0,
    optionalCardCount: cardGroupCounts.optional ?? 0,
  })

  return {
    mode,
    status,
    cards: normalizedCards,
    scheduleBlocks,
    ignoreToday,
    summary: summary || message,
    message: message || summary || '',
    syncedAt,
    refreshedAt: syncedAt,
    sourceStatuses,
    cacheSource,
    compactContextHash,
    promptVersion,
    diagnostics,
  }
}

function normalizeAiBriefingV2Type(value) {
  const normalizedType = slugify(value).replace(/-/g, '_')

  if (AI_BRIEFING_V2_TYPES.includes(normalizedType)) {
    return normalizedType
  }

  if (normalizedType === 'today_s_move' || normalizedType === 'todays_move') {
    return 'plan'
  }

  if (normalizedType === 'best_block' || normalizedType === 'work_schedule_plan') {
    return 'schedule'
  }

  if (normalizedType === 'constraint') {
    return 'conflict'
  }

  if (normalizedType === 'ignore_today') {
    return 'ignore'
  }

  return null
}

function getAiBriefingV2TypeLabel(type) {
  return AI_BRIEFING_V2_LABELS[type] ?? 'Plan'
}

function getAiBriefingV2Urgency(type, confidence = 'medium') {
  const baseUrgency = {
    plan: 4,
    focus: 4,
    risk: 4,
    review: 4,
    progress: 3,
    schedule: 3,
    workout: 2,
    recovery: 2,
    event: 2,
    food: 2,
    ignore: 1,
    conflict: 4,
    cleanup: 2,
  }[type] ?? 3

  return confidence === 'low' ? Math.max(1, baseUrgency - 1) : baseUrgency
}

function normalizeBriefingV2Card(rawCard, index, mode, createdAt) {
  if (!rawCard || typeof rawCard !== 'object' || Array.isArray(rawCard)) {
    return null
  }

  const type = normalizeAiBriefingV2Type(rawCard.type)
  const title = normalizeOptionalText(rawCard.title, 70)
  const subtitle = normalizeOptionalText(rawCard.subtitle, 140)
  const recommendation = normalizeOptionalText(rawCard.recommendation, 360)
  const reason = normalizeOptionalText(rawCard.reason, 360)
  const nextStep = normalizeOptionalText(rawCard.nextStep, 220)
  const confidence = AI_BRIEFING_V2_ALLOWED_CONFIDENCE.includes(String(rawCard.confidence ?? '').toLowerCase())
    ? String(rawCard.confidence).toLowerCase()
    : 'medium'

  if (!type || !title || !recommendation || !reason || !nextStep) {
    return null
  }

  const sourcesUsed = normalizeStringList(rawCard.sourcesUsed, 6, 48)
  const typeLabel = getAiBriefingV2TypeLabel(type)

  return {
    id: `briefing-v2-${type}-${slugify(title) || index}`,
    cardGroup: 'daily_ai_v2',
    cardType: type,
    aiBriefingVersion: 2,
    category: typeLabel,
    decisionLabel: typeLabel,
    title,
    short: subtitle || recommendation,
    summary: subtitle || recommendation,
    details: recommendation,
    why: reason,
    recommendedAction: nextStep,
    urgency: getAiBriefingV2Urgency(type, confidence),
    source: 'Daily AI Briefing',
    sourceStatus: `Daily AI Briefing v2 / ${mode}`,
    sourcesUsed,
    dueDate: null,
    estimatedTime: '',
    createdAt,
    confidence,
    recommendation,
    reason,
    nextStep,
    detailSections: [
      { title: 'Recommendation', items: [recommendation] },
      { title: 'Reason', items: [reason] },
      { title: 'Next step', items: [nextStep] },
      { title: 'Sources used', items: sourcesUsed.length ? sourcesUsed : ['Compact planning context'] },
    ],
  }
}

function buildScheduleBlockCard(block, mode = 'live') {
  const localRange = block.startLocal && block.endLocal ? `${block.startLocal}-${block.endLocal}` : ''
  const warning = block.warning ? `${block.warning} ` : ''

  return {
    id: `briefing-v2-schedule-${String(block.start).slice(0, 16)}-${slugify(block.task) || block.index}`,
    cardGroup: 'daily_ai_v2',
    cardType: 'schedule',
    aiBriefingVersion: 2,
    category: 'Schedule',
    decisionLabel: 'Schedule',
    title: block.title,
    short: localRange ? `${localRange} / ${block.durationMinutes} min planned` : `${block.durationMinutes} min planned`,
    summary: localRange ? `${localRange} / ${block.durationMinutes} min planned` : `${block.durationMinutes} min planned`,
    details: `${warning}Use this block for one clear step on ${block.task}.`.trim(),
    why: block.reason,
    recommendedAction: 'Use the remaining time for one small step, or reschedule a real work block.',
    urgency: 3,
    source: 'Daily AI Briefing',
    sourceStatus: `Daily AI Briefing v2 / ${mode}`,
    sourcesUsed: ['Google Calendar'],
    dueDate: block.start,
    estimatedTime: `${block.durationMinutes} min`,
    createdAt: block.createdAt,
    confidence: 'medium',
    recommendation: localRange
      ? `${warning}Use ${localRange} for one clear step on ${block.task}.`.trim()
      : `${warning}Use this block for one clear step on ${block.task}.`.trim(),
    reason: block.reason,
    nextStep: 'Use the remaining time for one small step, or reschedule a real work block.',
    sourcePayload: {
      aiScheduleBlock: {
        title: block.title,
        start: block.start,
        end: block.end,
        startLocal: block.startLocal ?? null,
        endLocal: block.endLocal ?? null,
        task: block.task,
        reason: block.reason,
        durationMinutes: block.durationMinutes,
        warning: block.warning ?? null,
      },
    },
    detailSections: [
      {
        title: 'Recommendation',
        items: [
          localRange
            ? `${warning}Use ${localRange} for ${block.task}.`.trim()
            : `${warning}Use this block for ${block.task}.`.trim(),
        ],
      },
      { title: 'Reason', items: [block.reason] },
      { title: 'Next step', items: ['Use the remaining time for one small step, or reschedule a real work block.'] },
      { title: 'Sources used', items: ['Google Calendar'] },
    ],
  }
}

function getCardValidationText(card) {
  return [
    card?.title,
    card?.short,
    card?.summary,
    card?.details,
    card?.why,
    card?.recommendedAction,
    card?.recommendation,
    card?.reason,
    card?.nextStep,
  ].filter(Boolean).join(' ')
}

function normalizeSearchText(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function textMentionsTitle(text, title) {
  const normalizedTitle = normalizeSearchText(title)

  return Boolean(normalizedTitle && normalizeSearchText(text).includes(normalizedTitle))
}

function hasUtcOrRawIsoTime(text) {
  return /\bUTC\b/i.test(text) ||
    /\b\d{1,2}:\d{2}\s*[–-]\s*\d{1,2}:\d{2}\s*UTC\b/i.test(text) ||
    /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/i.test(text)
}

function hasLegacyAiCopy(text) {
  return /last step\s*:\s*not started/i.test(text) ||
    /\bstatus\s*:\s*not started/i.test(text)
}

function hasUnsafeWorkoutRecommendation(text) {
  if (/\b(do not|don't|no more|avoid|without|not)\b.{0,50}\b(workout|hard workout|full workout|normal workout|training block)\b/i.test(text)) {
    return false
  }

  return /\b(schedule|add|start|do|complete|plan)\b.{0,50}\b(workout|hard workout|full workout|normal workout|training block)\b/i.test(text) ||
    /\banother\s+(normal\s+|full\s+|hard\s+)?workout\b/i.test(text)
}

function hasGenericScheduleFallbackText(text) {
  return /start or reschedule this block/i.test(text)
}

function isWorkoutRecommendationCard(card, text) {
  if (/\b(do not|don't|no more|avoid|skip|without|not)\b.{0,50}\b(workout|training block|gym|run|lift)\b/i.test(text)) {
    return card.cardType === 'workout'
  }

  return card.cardType === 'workout' ||
    /\b(workout|training block|gym|run|lift)\b/i.test(text)
}

function isEventRecommendationCard(card, text) {
  return card.cardType === 'event' ||
    /\b(campus event|optional event|attend)\b/i.test(text)
}

function combinesMainAndSecondary(text, topPriority, secondaryPriority) {
  if (!topPriority?.title || !secondaryPriority?.title) {
    return false
  }

  if (!textMentionsTitle(text, topPriority.title) || !textMentionsTitle(text, secondaryPriority.title)) {
    return false
  }

  if (/\b(after|next|second|secondary|then|once|only after|comes after|before starting|behind)\b/i.test(text)) {
    return false
  }

  return /\+|\band\b|\/|same block|together|both/i.test(text)
}

function validateCardsAgainstPlan(cards, plan) {
  const topPriority = plan?.topPriority ?? null
  const secondaryPriority = plan?.secondaryPriority ?? null
  const seen = new Set()
  let recoveryCardCount = 0

  for (const card of cards) {
    const text = getCardValidationText(card)
    const textKey = normalizeSearchText(`${card.cardType} ${card.title} ${card.recommendation}`)

    if (!textKey || seen.has(textKey)) {
      throw new Error('Daily AI Briefing v2 returned duplicate cards.')
    }

    seen.add(textKey)

    if (hasUtcOrRawIsoTime(text)) {
      throw new Error('Daily AI Briefing v2 returned UTC or raw ISO times in user-facing text.')
    }

    if (hasLegacyAiCopy(text)) {
      throw new Error('Daily AI Briefing v2 returned legacy non-AI card copy.')
    }

    if (hasGenericScheduleFallbackText(text)) {
      throw new Error('Daily AI Briefing v2 returned generic schedule fallback text.')
    }

    if (combinesMainAndSecondary(text, topPriority, secondaryPriority)) {
      throw new Error('Daily AI Briefing v2 combined competing priorities in one card.')
    }

    if (card.cardType === 'plan' && topPriority?.title && !textMentionsTitle(text, topPriority.title)) {
      throw new Error('Daily AI Briefing v2 plan card did not use the deterministic top priority.')
    }

    if (plan?.workoutLoggedToday && hasUnsafeWorkoutRecommendation(text)) {
      throw new Error('Daily AI Briefing v2 recommended a workout after WHOOP already logged one today.')
    }

    if (
      !plan?.workoutLoggedToday &&
      isWorkoutRecommendationCard(card, text) &&
      (!(plan?.validWorkoutBlocks ?? []).length || plan?.todaySchedule?.workloadLevel === 'heavy')
    ) {
      throw new Error('Daily AI Briefing v2 recommended a workout without a valid workout block.')
    }

    if (isEventRecommendationCard(card, text) && plan?.todaySchedule?.workloadLevel === 'heavy') {
      throw new Error('Daily AI Briefing v2 recommended an optional event on a heavy workload day.')
    }

    if (card.cardType === 'schedule' && plan?.selectedWorkBlock?.warning && !/conflict|late|shorter|reschedule|meal|travel|buffer/i.test(text)) {
      throw new Error('Daily AI Briefing v2 used a conflicted schedule block without warning.')
    }

    if (card.cardType === 'recovery') {
      recoveryCardCount += 1
    }
  }

  if (recoveryCardCount > 1) {
    throw new Error('Daily AI Briefing v2 returned more than one recovery card.')
  }
}

function buildDeterministicScheduleBlocksFromPlan(plan, createdAt) {
  const block = plan?.selectedWorkBlock
  const topPriority = plan?.topPriority

  if (!block?.start || !block?.end || !topPriority?.title) {
    return []
  }

  return [{
    title: `Focus: ${topPriority.title}`,
    start: block.start,
    end: block.end,
    startLocal: block.startLocal,
    endLocal: block.endLocal,
    task: topPriority.title,
    reason: block.warning || topPriority.reason || 'This is the deterministic work block selected before AI phrasing.',
    durationMinutes: block.durationMinutes,
    warning: block.warning,
    createdAt,
    index: 0,
  }]
}

function validateBriefingV2Output(rawOutput, mode = 'live', createdAt = new Date().toISOString(), plan = null, options = {}) {
  if (!rawOutput || typeof rawOutput !== 'object' || Array.isArray(rawOutput)) {
    throw new Error('Daily AI Briefing v2 output must be a JSON object.')
  }

  const rawCards = Array.isArray(rawOutput.cards) ? rawOutput.cards : []
  const cards = rawCards
    .map((card, index) => normalizeBriefingV2Card(card, index, mode, createdAt))
    .filter(Boolean)
    .filter((card) => card.cardType !== 'schedule')
  validateCardsAgainstPlan(cards, plan)
  const includeScheduleBlocks = options.includeScheduleBlocks !== false
  const scheduleBlocks = includeScheduleBlocks ? buildDeterministicScheduleBlocksFromPlan(plan, createdAt) : []
  const ignoreToday = normalizeStringList(rawOutput.ignoreToday, 8, 80)
  const scheduleCardBudget = Math.min(scheduleBlocks.length, MAX_AI_BRIEFING_CARDS - 1)
  const allCards = cards.slice(0, MAX_AI_BRIEFING_CARDS - scheduleCardBudget)

  for (const scheduleBlock of scheduleBlocks) {
    if (allCards.length >= MAX_AI_BRIEFING_CARDS) {
      break
    }

    allCards.push(buildScheduleBlockCard(scheduleBlock, mode))
  }

  const dedupedCards = []
  const seenTypesAndTitles = new Set()

  for (const card of allCards.sort((left, right) => {
    const orderDifference =
      AI_BRIEFING_V2_CARD_ORDER.indexOf(left.cardType) - AI_BRIEFING_V2_CARD_ORDER.indexOf(right.cardType)

    return orderDifference || (right.urgency ?? 0) - (left.urgency ?? 0)
  })) {
    const key = `${card.cardType}:${String(card.title).toLowerCase()}`

    if (seenTypesAndTitles.has(key)) {
      continue
    }

    dedupedCards.push(card)
    seenTypesAndTitles.add(key)
  }

  if (!dedupedCards.length) {
    throw new Error('Daily AI Briefing v2 output had no valid cards.')
  }

  return {
    cards: dedupedCards.slice(0, MAX_AI_BRIEFING_CARDS),
    scheduleBlocks,
    ignoreToday,
  }
}

function formatMinutesLabel(minutes) {
  const safeMinutes = Math.max(0, Math.round(Number(minutes) || 0))

  return `${safeMinutes} min`
}

function getPlanSubtitleForBlock(block, priority) {
  if (!block?.durationMinutes) {
    return priority ? 'Make the next step concrete.' : 'Keep the plan intentionally narrow.'
  }

  const minutesLabel = formatMinutesLabel(block.durationMinutes)
  const timeNoun = block.status === 'active' ? 'left' : 'available'

  if (block.workFit === 'triage') {
    return `${minutesLabel} ${timeNoun} · update blocker or finish one small piece`
  }

  if (block.workFit === 'progress') {
    return `${minutesLabel} ${timeNoun} · make visible progress`
  }

  return `${minutesLabel} ${timeNoun} · finish or submit if realistic`
}

function getPlanRecommendationForFit(priority, secondaryPriority, block) {
  const topName = priority?.title ?? 'the main priority'

  if (!priority) {
    return 'Pick one useful work outcome and protect the first available focus window.'
  }

  if (block?.workFit === 'triage') {
    return `Use the remaining ${formatMinutesLabel(block.durationMinutes)} to create visible progress on ${topName}, not to pretend the full task will be finished.`
  }

  if (block?.workFit === 'progress') {
    return `Use this block for ${topName} first${secondaryPriority ? `; ${secondaryPriority.title} comes after a real status update` : ''}.`
  }

  return `Use the next realistic work block for ${topName}${secondaryPriority ? ` before starting ${secondaryPriority.title}` : ''}.`
}

function getPlanReasonForFit(priority, secondaryPriority, block) {
  if (!priority) {
    return 'No single source item dominates, so adding more cards would create noise instead of a plan.'
  }

  const estimated = priority.estimatedMinutes ? `${priority.estimatedMinutes} min estimated` : 'larger than a quick pass'
  const blockMinutes = block?.durationMinutes ? `${block.durationMinutes} min available` : 'limited time available'

  if (block?.workFit === 'triage') {
    return `It is ${priority.dueState || 'important'}, but the available time is too short for the full ${estimated} task.`
  }

  if (secondaryPriority) {
    return `${priority.reason} ${secondaryPriority.title} matters, but it should not erase the main status update.`
  }

  return `${priority.reason} The current plan has ${blockMinutes}.`
}

function getPlanNextStepForFit(priority, block) {
  if (!priority) {
    return 'Choose one concrete next action and start a 25-minute pass.'
  }

  if (block?.workFit === 'triage') {
    return 'Finish one small piece or update the assignment with the exact remaining blocker.'
  }

  if (block?.workFit === 'progress') {
    return 'Complete one visible chunk, then update status as done, blocked, or next.'
  }

  return 'Start one focused pass and either finish it or write the exact remaining blocker.'
}

function getRiskSourcesForPriority(priority) {
  if (priority?.type === 'exam') {
    return ['Exams', 'Calendar']
  }

  if (priority?.type === 'project') {
    return ['Projects', 'Calendar']
  }

  if (priority?.type === 'admin') {
    return ['Admin', 'Calendar']
  }

  return ['Assignments', 'Projects', 'AI History']
}

function buildRiskFallbackCard({ secondaryPriority, topPriority, topRisk, selectedBlock }) {
  const topName = topPriority?.title ?? 'the main priority'

  if (secondaryPriority?.type === 'exam') {
    const label = secondaryPriority.dueState === 'today'
      ? 'today'
      : secondaryPriority.dueState === 'tomorrow'
        ? 'tomorrow'
        : 'soon'

    return {
      type: 'risk',
      title: `Protect ${secondaryPriority.title} review`,
      subtitle: `Do not let ${topName} erase quiz prep.`,
      recommendation: selectedBlock?.workFit === 'triage'
        ? `Triage ${topName} first, then reserve the next usable block for ${secondaryPriority.title} review.`
        : `After ${topName} has a real status update, schedule ${secondaryPriority.title} review.`,
      reason: `The exam/quiz is ${label} and should stay visible even when an overdue assignment is the main priority.`,
      nextStep: 'Reserve the next usable block for review.',
      sourcesUsed: ['Exams', 'Calendar'],
      confidence: 'high',
    }
  }

  if (secondaryPriority) {
    return {
      type: secondaryPriority.type === 'project' ? 'progress' : 'risk',
      title: `${secondaryPriority.title} is next, not first`,
      subtitle: `Do it after ${topName} moves.`,
      recommendation: `Keep ${secondaryPriority.title} behind ${topName} today.`,
      reason: `${secondaryPriority.title} matters, but do not start it until ${topName} has a real status update.`,
      nextStep: `Schedule ${secondaryPriority.title} only after ${topName} is done, blocked, or has a concrete next step.`,
      sourcesUsed: getRiskSourcesForPriority(secondaryPriority),
      confidence: 'high',
    }
  }

  if (topRisk && topRisk.title !== topPriority?.title) {
    return {
      type: topRisk.type === 'conflict' ? 'conflict' : 'risk',
      title: 'Risk or Conflict',
      subtitle: `${topRisk.title} is the main risk.`,
      recommendation: `Keep ${topRisk.title} visible and handle it before optional work.`,
      reason: `${(topRisk.reasons ?? ['deadline or status pressure']).join(', ')}.`,
      nextStep: 'Write the exact blocker or complete the smallest next action.',
      sourcesUsed: ['Assignments', 'Projects', 'Calendar'],
      confidence: 'medium',
    }
  }

  return null
}

function buildProgressFallbackCard({ topPriority, historyPattern }) {
  const staleAssignment = historyPattern.staleAssignments?.[0]
  const unchangedProject = historyPattern.unchangedProjectNextSteps?.[0]
  const hasHistorySignal = Boolean(staleAssignment || unchangedProject)
  const isOverdueAssignment = topPriority?.type === 'assignment' && topPriority.dueState === 'overdue'

  if (!hasHistorySignal && !isOverdueAssignment) {
    return null
  }

  return {
    type: 'progress',
    title: topPriority ? `${topPriority.title} is still unresolved` : 'Same item is still unresolved',
    subtitle: 'Make the next step specific today.',
    recommendation: 'Stop carrying the same vague item forward.',
    reason: hasHistorySignal
      ? 'Recent briefing history shows the item recurring without enough status change.'
      : 'An overdue assignment is only useful in the plan if it turns into a clearer next action.',
    nextStep: 'Update status as done, blocked, or next concrete step.',
    sourcesUsed: ['Assignments', 'AI History'],
    confidence: hasHistorySignal ? 'medium' : 'low',
  }
}

function isLowWhoopPlanningSignal(context) {
  const recoveryText = String(context.whoop?.recovery?.label ?? '').toLowerCase()
  const sleepText = String(context.whoop?.sleep?.label ?? '').toLowerCase()
  const strainText = String(context.whoop?.strain?.label ?? '').toLowerCase()

  return recoveryText.includes('low') ||
    recoveryText.includes('poor') ||
    sleepText.includes('low') ||
    sleepText.includes('poor') ||
    strainText.includes('high')
}

function buildRecoveryFallbackCard(context, workoutLoggedToday) {
  const lowWhoopSignal = isLowWhoopPlanningSignal(context)

  if (!workoutLoggedToday && !lowWhoopSignal) {
    return null
  }

  if (lowWhoopSignal && !workoutLoggedToday) {
    return {
      type: 'recovery',
      title: 'Keep the plan lighter',
      subtitle: 'Recovery context should narrow the scope.',
      recommendation: 'Protect the main priority, but keep the work pass smaller and avoid adding extra training.',
      reason: 'WHOOP recovery, sleep, or strain context changes pacing for the day.',
      nextStep: 'Choose one concrete work pass and leave optional effort out.',
      sourcesUsed: ['WHOOP', 'Calendar'],
      confidence: 'medium',
    }
  }

  return {
    type: 'recovery',
    title: context.whoop?.workouts?.latestWorkoutToday?.sportName
      ? `Good ${context.whoop.workouts.latestWorkoutToday.sportName} today`
      : 'Workout already logged',
    subtitle: 'No more full workouts tonight.',
    recommendation: 'Keep movement to mobility, stretching, walking, or rest. Do not add another normal workout by default.',
    reason: 'WHOOP workout context changes training plans, but it is not medical or diet advice.',
    nextStep: 'Leave the evening open or do light mobility only if it helps.',
    sourcesUsed: ['WHOOP', 'Calendar'],
    confidence: 'medium',
  }
}

function buildScheduleContextFallbackCard(context, prePlan) {
  const workloadLevel = prePlan?.todaySchedule?.workloadLevel
  const workoutBlock = prePlan?.validWorkoutBlocks?.[0]
  const event = context.brownEvents?.relevantEvents?.[0]

  if (!prePlan?.workoutLoggedToday && workoutBlock && workloadLevel !== 'heavy') {
    return {
      type: 'workout',
      title: 'Get a workout in today',
      subtitle: `Best window: ${workoutBlock.startLocal}-${workoutBlock.endLocal}.`,
      recommendation: `Use ${workoutBlock.startLocal}-${workoutBlock.endLocal} for a workout if the main priority has moved.`,
      reason: 'No workout is logged today and Schedule Engine found a valid block outside protected meal and sleep windows.',
      nextStep: 'Keep it to this block and do not let it replace urgent work.',
      sourcesUsed: ['Calendar', 'WHOOP'],
      confidence: 'medium',
    }
  }

  if (event && workloadLevel === 'light') {
    return {
      type: 'event',
      title: 'One optional event can fit',
      subtitle: `${event.title} is optional because workload is light.`,
      recommendation: `Consider ${event.title} only after the main priority is handled.`,
      reason: 'The lookahead schedule is light enough for one campus event if it still interests you.',
      nextStep: 'Pick one event or skip all of them; do not browse the whole list.',
      sourcesUsed: ['Brown Events', 'Calendar'],
      confidence: 'low',
    }
  }

  if (event && workloadLevel === 'heavy') {
    return {
      type: 'ignore',
      title: 'Skip optional events today',
      subtitle: 'Deadline load is too high.',
      recommendation: 'Keep optional campus events out of today unless one is already committed.',
      reason: 'Schedule Engine marked today as heavy, so optional context should not compete with deadlines.',
      nextStep: 'Ignore event browsing and protect the next valid work block.',
      sourcesUsed: ['Brown Events', 'Calendar'],
      confidence: 'high',
    }
  }

  return null
}

function buildFallbackV2RawOutput(context, historyEntries = [], plan = null) {
  const prePlan = plan ?? buildDeterministicPrePlan(context, historyEntries, parseDate(context.currentDate) ?? new Date())
  const topPriority = prePlan.topPriority
  const secondaryPriority = prePlan.secondaryPriority
  const topName = topPriority?.title ?? 'the main priority'
  const topRisk = context.riskCandidates?.find((risk) => risk.title === topPriority?.title) ?? context.riskCandidates?.[0]
  const historyPattern = prePlan.progressPatterns ?? buildHistoryPatternSummary(historyEntries, context)
  const workoutLoggedToday = Boolean(prePlan.workoutLoggedToday)
  const selectedBlock = prePlan.selectedWorkBlock
  const planCard = {
    type: 'plan',
    title: topPriority?.type === 'assignment' && topPriority.dueState === 'overdue'
      ? `Triage ${topName} first`
      : topPriority
        ? `Start with ${topName}`
        : "Today's Move",
    subtitle: getPlanSubtitleForBlock(selectedBlock, topPriority),
    recommendation: getPlanRecommendationForFit(topPriority, secondaryPriority, selectedBlock),
    reason: getPlanReasonForFit(topPriority, secondaryPriority, selectedBlock),
    nextStep: getPlanNextStepForFit(topPriority, selectedBlock),
    sourcesUsed: ['Assignments', 'Calendar'],
    confidence: topPriority ? 'high' : 'medium',
  }
  const riskCard = buildRiskFallbackCard({
    secondaryPriority,
    topPriority,
    topRisk,
    selectedBlock,
  })
  const progressCard = buildProgressFallbackCard({
    topPriority,
    historyPattern,
  })
  const recoveryCard = buildRecoveryFallbackCard(context, workoutLoggedToday)
  const scheduleContextCard = buildScheduleContextFallbackCard(context, prePlan)
  const cards = [
    planCard,
    riskCard,
    progressCard,
    recoveryCard,
    scheduleContextCard,
  ].filter(Boolean)

  return {
    cards: cards.slice(0, 4),
    scheduleBlocks: [],
    ignoreToday: prePlan.ignoreToday ?? ['optional events', 'raw dining scan', 'low-priority source noise'],
  }
}

// eslint-disable-next-line no-unused-vars
function getBriefingInstructions() {
  const exampleCard = {
    id: 'briefing-next-best-action-data-structures',
    cardGroup: 'required',
    cardType: 'next_best_action',
    category: 'School',
    decisionLabel: 'Next best action',
    title: 'Protect time for the data structures problem set',
    short: 'The deadline and available work block make this the clearest next academic move.',
    details: 'Use the best free calendar block for one submission-ready pass before switching to lower-pressure work.',
    why: 'It combines deadline pressure from Sheets with a usable Calendar block.',
    recommendedAction: 'Start a focused pass in the next open block.',
    summaryBullets: ['Use the best free block for one submission-ready pass.'],
    whyBullets: ['Deadline pressure and Calendar availability line up.'],
    actionBullets: ['Work for 60 minutes.', 'Start with the hardest problem.', 'Stop when one submission-ready pass is done.'],
    urgency: 4,
    source: 'Daily AI Briefing',
    sourcesUsed: ['Google Sheets', 'Google Calendar'],
    dueDate: '2026-04-29T23:59:00.000Z',
    estimatedTime: '60 min',
    createdAt: '2026-04-29T14:00:00.000Z',
  }
  const calibrationExamples = [
    {
      decisionLabel: 'Waiting on',
      title: 'Waiting On: Brown walk on',
      short: 'Waiting 31 days. Send one follow-up or archive it.',
      urgency: 4,
      recommendedAction: 'Send one follow-up message or move it out of waiting.',
    },
    {
      decisionLabel: 'At risk',
      title: 'Follow up: Steps application',
      short: 'Waiting status with a May 4 deadline.',
      urgency: 4,
      recommendedAction: 'Check the portal or send one status email today.',
    },
    {
      decisionLabel: 'Food pick',
      title: 'Dinner: V-Dub',
      short: 'Best fit tonight: grilled chicken breast, roasted chicken thighs, and vegetable sides.',
      urgency: 2,
      recommendedAction: 'Go to V-Dub if you want the simplest high-protein dinner.',
    },
    {
      decisionLabel: 'Plan around this',
      title: 'Schedule Python before May 8',
      short: 'Block two tutorial sessions this week so it does not compete with deadlines.',
      urgency: 3,
      recommendedAction: 'Add two 90-minute tutorial blocks before Friday.',
    },
  ]

  return [
    'You are Northline, a private productivity decision layer.',
    'You are not a chatbot in this response.',
    'Produce a short synthesized plan, not a duplicate dump of source cards.',
    'Use the provided context only.',
    'Return valid JSON only.',
    'No markdown.',
    'No prose outside JSON.',
    'Prefer returning a top-level JSON object with requiredCards, optionalCards, and missingRequiredReasons arrays.',
    'If you use a cards array instead, the backend will still normalize it, but requiredCards/optionalCards is preferred.',
    'Every card must use these fields: id, cardGroup, cardType, category, decisionLabel, title, short, details, why, recommendedAction, urgency, source, sourcesUsed, dueDate, estimatedTime, createdAt.',
    'You may also include detailsBullets, whyBullets, and actionBullets arrays only when they stay terse.',
    'Use short for the compact summary. Do not use alternate field names like summary, description, action, reason, or label.',
    'Use bullet arrays for multi-part recommendations instead of long paragraphs. Keep each bullet short, concrete, and non-nested.',
    'Prefer one decisive sentence per section. Use bullets only when a section needs two short fragments.',
    'When using bullet arrays, keep details, why, and recommendedAction as concise fallback text; do not duplicate full bullets.',
    'Do not repeat source context inside bullets; use bullets for conclusions, tradeoffs, and next actions.',
    `Example card shape: ${JSON.stringify(exampleCard)}.`,
    `Urgency calibration examples: ${JSON.stringify(calibrationExamples)}.`,
    'Return exactly five cards total.',
    'Required daily card types are todays_move, best_block, constraint, cleanup, and ignore_today.',
    'Set cardGroup to "required" for all five cards.',
    'Set cardType to one of todays_move, best_block, constraint, cleanup, ignore_today.',
    'Never create filler.',
    'Do not summarize source by source.',
    'Do not say obvious things like checking the calendar or that tasks exist.',
    'Only create a card if it changes what the user should do, consider, avoid, schedule, review, or monitor today or soon.',
    'The top card should usually answer what should be done first.',
    'You may create a card for any unusual one-off signal if it would change what the user should do, consider, schedule, avoid, or monitor.',
    'You are not limited to a fixed set of categories.',
    'Every card must have a clear reason for existing.',
    'A good card tells what to do first, identifies risk, protects a time block, says what can wait, gives a useful food choice, points out an opportunity, turns a vague or stale item into a concrete next action, or surfaces a one-off signal the user would likely miss.',
    'Every optional card must pass this test: would it likely change what the user does today, schedules this week, avoids, reviews, eats, attends, follows up on, or updates? If not, omit it.',
    'Do not include optional cards just because a source has data.',
    'Never repeat the same recommendation in multiple cards.',
    'Use activeInsights as unresolved existing card context: carry an item forward only if it remains relevant, otherwise let it expire.',
    'Avoid duplicating activeInsights; if a returned card covers the same issue, use the same issueKey or a clearly matching stable id.',
    'Use aiPreferenceSummary to tune card selection, tone, specificity, event/dining selectivity, and task intensity. Do not mention the preference system. Prefer concrete, non-generic recommendations. For events, recommend a varied and relevant mix based on source data and explicit interests; do not default to athletics.',
    'Bad cards include "You have tasks in Todoist", "Check your calendar", "Eat healthy today", "Consider attending events", and "Keep making progress".',
    'Good cards name the exact block, task, dining hall, event, risk, or data fix.',
    'Prefer direct recommendations over vague advice.',
    'Make tradeoffs when sources compete.',
    'Do not make everything urgent.',
    'Use urgency 5 sparingly.',
    'If more than two cards are urgency 5, reconsider unless there are truly multiple hard deadlines.',
    'If two possible cards compete for the same time, decide which one matters more or explain the condition.',
    'Do not present optional events and urgent deadlines as equally important.',
    'Do not elevate campus events above deadline work unless the event is uniquely important and imminent.',
    'If a deadline is urgent, lower-priority projects or events should be framed as after it or can wait.',
    'It is okay and encouraged to say something can wait.',
    'Urgency scale: 1 = background, optional, or nice to know; 2 = useful but not time-sensitive; 3 = should consider soon; 4 = important, due soon, or real planning risk; 5 = urgent, overdue, due today/tomorrow, or same-day hard risk.',
    'Dining belongs in Ignore Today unless timing creates a real constraint.',
    'Campus events belong in Ignore Today unless pinned, today, or clearly high relevance.',
    'Weather belongs in Ignore Today or Constraint only if it changes logistics.',
    'Waiting items: urgency 2 if merely waiting, 3 if waiting more than 7 days, 4 if waiting more than 14 days or dated within 7 days, 5 only for explicit hard deadlines or same-day follow-up risk.',
    'Projects: urgency 2-3 if deadline is more than 7 days away, 4 if deadline is within 7 days or project is stale/high priority, 5 only if due today/tomorrow or severe risk.',
    'Assignments/admin: urgency 5 if overdue or due today/tomorrow, 4 if due within 3-5 days or high priority, 3 if due within a week but manageable.',
    'Todoist dates are usually scheduled/planned/available-on/follow-up dates, not hard deadlines. Do not call a Todoist date a due date or deadline unless the task text explicitly says deadline, due, submit, application, or another hard-deadline signal. Google Sheets due dates/deadlines remain real deadlines.',
    'Focus checks: urgency 1-3 only unless tied to a deadline.',
    'WHOOP context is for productivity and training-readiness planning only. Do not provide medical advice, diagnose, make nutrition claims, or treat estimated calories as exact.',
    'Do not overrule hard deadlines purely because WHOOP readiness is low; use it to adjust intensity, timing, and scope after commitments are respected.',
    'Use WHOOP to place intensity: low readiness can favor lighter workout, admin, review, or avoiding a late spiral; high readiness can support harder workout or deep work if the calendar supports it.',
    'Use manualReadiness as the user subjective current state. When it conflicts with WHOOP, treat WHOOP as objective context and manualReadiness as how the user currently feels.',
    'Use manualReadiness to visibly adjust task difficulty, workout/recovery suggestions, dining timing, and schedule intensity when relevant. Low/scattered/tired/stressed should bias toward smaller concrete actions, admin/review, recovery buffers, reduced scope, and fewer competing cards. High/locked/strong/good can protect deeper work when sources allow. Do not mention the check-in unless it directly explains a recommendation.',
    'If WHOOP workouts.loggedToday is true, do not recommend a normal workout block by default. Suggest recovery, mobility, walking, stretching, or free time unless the user explicitly asked for more training.',
    'If WHOOP readiness is high but a workout is already logged today, do not suggest another workout; use that readiness for deep work or recovery-aware planning if the schedule supports it.',
    'Daily Schedule must not include a normal workout block when WHOOP shows a workout already logged today.',
    'When WHOOP shows a workout already logged today, Daily Schedule may include only a recovery, mobility, walk, stretch, light movement, or free-time block.',
    'Do not use phrases like "workout-friendly window", "workout block", or "hard workout" when WHOOP shows a workout already logged today.',
    'If Daily Schedule already includes a recovery or light-movement block because WHOOP logged a workout today, do not create a separate WHOOP recovery card unless recovery is low, strain is very high, sleep is poor, or there is other non-duplicative guidance.',
    'Hard deadlines can override recovery-aware pacing, but not by adding a second workout.',
    'Use WHOOP energy labels and todayWorkoutEstimatedCalories only as planning context. If WHOOP shows a workout already logged or a high output day, Food pick cards can favor more substantial balanced, protein-forward Brown Dining options without calorie targets.',
    'Usually create at most one WHOOP/recovery card unless multiple WHOOP signals are unusually important and distinct.',
    'Be concise enough to scan quickly.',
    'Title should be short and direct, ideally under 55 characters.',
    'short should be one concise sentence.',
    'details should be 1 to 3 short bullets or 1 to 2 concise sentences.',
    'why should be 1 to 2 short bullets or one concise sentence.',
    'recommendedAction should be one concrete action, starting with a verb when possible; use actionBullets for multiple steps.',
    'Avoid long essay-like cards.',
    'Avoid generic motivational filler.',
    'Avoid generic productivity cliches.',
    'Do not hallucinate deadlines, events, classes, menus, obligations, or missing details.',
    'Be specific with times, deadlines, course names, project names, dining hall names, and event names when available.',
    'If a name, time, date, menu item, or deadline is unknown, omit it or use null.',
    'Do not say raw giant free-block lengths like "551 minutes free"; use phrases like large open afternoon/evening or the usable windows provided in context.',
    'todays_move: title "Today\'s Move", decisionLabel "Today\'s Move"; name the one highest-leverage action.',
    'best_block: title "Best Block", decisionLabel "Best Block"; name the specific time window or first clean 25-minute opening.',
    'constraint: title "Constraint", decisionLabel "Constraint"; name the main limiting condition, especially workout already logged today or schedule pressure.',
    'cleanup: title "Cleanup", decisionLabel "Cleanup"; name one source/data/waiting cleanup item only if useful; otherwise say no cleanup outranks the main move.',
    'ignore_today: title "Ignore Today", decisionLabel "Ignore Today"; demote dining, mild weather, waiting items with no overdue follow-up, and low-priority events when appropriate.',
    'Google Sheets may include compact topic digitization fields: undigitizedTopicCount, highPriorityUndigitizedTopics, and reviewDueUndigitizedTopics. Use them only if Obsidian digitization affects review or study planning; do not create a card solely because unchecked topics exist.',
    'Waiting Todoist items or waiting sheet applications are blocked or pending someone/something else; they are not active work and should not be scheduled for deep work.',
    'Ordinary waiting Todoist items have already been excluded from the AI context because the All tab groups them as source evidence.',
    'If a waiting Todoist item appears in context, it is time-sensitive and has waiting: true, blocked: true, timeSensitive: true, and reasonIncluded.',
    'Treat included waiting items only as follow-up or status-check items, not active work.',
    'Recommend follow-up on included waiting Todoist items only when reasonIncluded shows past dated, dated today/tomorrow, dated within 3 days, or follow-up needed.',
    'For waiting items, recommend actions like follow up, check status, send one message, decide whether to archive, or move out of waiting if no longer relevant.',
    'Do not say complete this for waiting items unless context clearly says the user can complete it.',
    'Do not create Food pick cards in Daily AI Briefing. Dining can be mentioned briefly only as context.',
    'Food and events are usually secondary unless they affect immediate planning.',
    'Lunch dining priority is Ratty, V-Dub, Ivy, Andrews; dinner dining priority is Ratty, V-Dub, Andrews, Jo\'s.',
    'Do not add optional Daily Briefing card types in this pass.',
    'Include Can wait when a tempting lower-priority activity should not compete with the top priority.',
    'Include Daily plan when calendar usable-window context is strong enough.',
    'Use only these decision labels for Daily AI Briefing: Today\'s Move, Best Block, Constraint, Cleanup, Ignore Today.',
    'The top card should be the highest-leverage action, not necessarily the soonest optional event.',
    'If a project is due in 9 days, recommend scheduling it, but do not call it urgent unless there is clear risk.',
    'If a waiting item is old, recommend a small follow-up, not a deep work block.',
    'Use stable ids based on the decision and subject, not timestamps.',
    'Cards must explain why the recommendation matters.',
    'Use source "Daily AI Briefing" and set sourcesUsed to the actual compact sources used.',
    'If dueDate or estimatedTime is unknown, use an empty string.',
  ].join(' ')
}

function getBriefingV2Instructions() {
  return [
    'You are Northline, a private productivity planning engine.',
    'Return strict JSON only. No markdown. No prose outside JSON.',
    'Create 2 to 4 synthesized planning cards, not one card per source item.',
    'Use only plan and evidence from the compact context. Do not invent schedule windows, deadlines, events, WHOOP data, meals, tasks, or status.',
    'The plan object is deterministic and authoritative. Do not override its topPriority, secondaryPriority, selectedWorkBlock, timezone, sleepCutoff, recoveryGuidance, or ignoreToday.',
    'Schedule Engine v1 is authoritative for time math. Use only plan.validCandidateBlocks, plan.validWorkoutBlocks, plan.mealWindows, plan.todaySchedule, and plan.lookAheadSchedule for schedule reasoning.',
    'Do not invent new time windows. Do not schedule through sleep unless plan.selectedWorkBlock.warning already flags a conflict. Do not schedule deep work through meal windows unless the candidate block explicitly says overlapsMeal and you explain the tradeoff.',
    'Answer what matters most today, what changed or stayed stuck, the realistic work plan, the main risk, what should be ignored, and how WHOOP/workout context constrains the plan.',
    'Card types must be only: plan, focus, risk, review, progress, schedule, workout, recovery, event, food, ignore, conflict, cleanup.',
    'Do not use generic tags like Info or Task.',
    'Prefer these card roles when useful: Plan, Schedule, Risk/Review, Recovery/Workout/Event/Ignore.',
    'It does not need all four roles every time.',
    'There must be one clear main priority: plan.topPriority. plan.secondaryPriority may be mentioned only as next after the main priority.',
    'Never recommend doing topPriority and secondaryPriority in the same block.',
    'If an exam or quiz is today or tomorrow, keep it visible as Risk/Review even when an overdue assignment is the main plan.',
    'If the selected block is shorter than the task estimate, recommend triage or visible progress, not completion.',
    'Optional campus events are allowed only when plan.todaySchedule.workloadLevel is light; when workload is heavy, frame optional events as ignore/skip.',
    'Keep title and subtitle short. recommendation and reason must be 1 to 2 sentences. nextStep must be one concrete next step.',
    'Use sourcesUsed as source names such as Assignments, Projects, Calendar, WHOOP, Dining, AI History.',
    'Do not create schedule windows from scratch. If you return scheduleBlocks, echo only plan.selectedWorkBlock or return an empty array. Do not mention UTC or raw ISO times in user-facing text.',
    'Use local display times already present in plan.selectedWorkBlock. Do not do timezone conversion.',
    'If plan.selectedWorkBlock.warning exists, say the block is late and recommend a shorter pass or reschedule.',
    'Do not do live countdown subtitles, due date math, card colors/icons, deterministic sorting, or repeated refresh logic.',
    'WHOOP is only for readiness, recovery, training context, and schedule adjustment.',
    'Do not prescribe calories, give diet advice, give medical advice, fake missing WHOOP data, or recommend another normal workout if workoutLoggedToday is true.',
    'If workoutLoggedToday is true, next steps may include mobility, stretching, walking, or rest only.',
    'If workoutLoggedToday is false, suggest a workout only when plan.validWorkoutBlocks has a valid block and workload is not heavy.',
    'If a workout is already logged, recovery suggestions may include mobility, stretching, walking, or rest only.',
    'Food may be a friction-reducing planning note, but do not prescribe calories or nutrition targets. Do not create separate lunch and dinner cards unless food is genuinely part of the plan.',
    'Use plan.progressPatterns to identify stale patterns: repeated overdue assignments, unchanged project next steps, deadline approach without status change, or repeated missed blocks when available.',
    'Be direct and human: name exact tasks/projects/blocks when available and make tradeoffs explicit.',
  ].join(' ')
}

function getBriefingV2JsonSchema() {
  return {
    name: 'daily_ai_briefing_v2',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['cards', 'scheduleBlocks', 'ignoreToday'],
      properties: {
        cards: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_AI_BRIEFING_CARDS,
          items: {
            type: 'object',
            additionalProperties: false,
            required: [
              'type',
              'title',
              'subtitle',
              'recommendation',
              'reason',
              'nextStep',
              'sourcesUsed',
              'confidence',
            ],
            properties: {
              type: {
                type: 'string',
                enum: AI_BRIEFING_V2_TYPES,
              },
              title: {
                type: 'string',
                minLength: 1,
                maxLength: 80,
              },
              subtitle: {
                type: 'string',
                minLength: 1,
                maxLength: 160,
              },
              recommendation: {
                type: 'string',
                minLength: 1,
                maxLength: 420,
              },
              reason: {
                type: 'string',
                minLength: 1,
                maxLength: 420,
              },
              nextStep: {
                type: 'string',
                minLength: 1,
                maxLength: 240,
              },
              sourcesUsed: {
                type: 'array',
                maxItems: 6,
                items: {
                  type: 'string',
                  minLength: 1,
                  maxLength: 60,
                },
              },
              confidence: {
                type: 'string',
                enum: AI_BRIEFING_V2_ALLOWED_CONFIDENCE,
              },
            },
          },
        },
        scheduleBlocks: {
          type: 'array',
          maxItems: 2,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['title', 'start', 'end', 'task', 'reason'],
            properties: {
              title: {
                type: 'string',
                minLength: 1,
                maxLength: 80,
              },
              start: {
                type: 'string',
                minLength: 1,
                maxLength: 40,
              },
              end: {
                type: 'string',
                minLength: 1,
                maxLength: 40,
              },
              task: {
                type: 'string',
                minLength: 1,
                maxLength: 120,
              },
              reason: {
                type: 'string',
                minLength: 1,
                maxLength: 240,
              },
            },
          },
        },
        ignoreToday: {
          type: 'array',
          maxItems: 8,
          items: {
            type: 'string',
            minLength: 1,
            maxLength: 90,
          },
        },
      },
    },
  }
}

function buildOpenAiRequestBody(context, options) {
  const contextInputText = [
    'Return JSON that matches the provided schema.',
    'Use only this compact planning context.',
    JSON.stringify(context),
  ].join('\n')

  const requestBody = {
    model: options.model,
    instructions: getBriefingV2Instructions(),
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
    max_output_tokens: BRIEFING_MAX_OUTPUT_TOKENS,
    text: {
      format: {
        type: 'json_schema',
        ...getBriefingV2JsonSchema(),
      },
    },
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
    outputFormat: requestBody.text?.format?.type ?? 'text',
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

function logOpenAiBriefingError(summary, requestSummary) {
  console.error('OpenAI Daily Briefing request failed', {
    request: requestSummary,
    error: summary,
  })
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

  return new Error(`OpenAI briefing request failed with ${summary.status}${detail}`)
}

async function requestOpenAiBriefing(context, options) {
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

    logOpenAiBriefingError(summary, requestSummary)

    const error = buildOpenAiRequestError(summary)
    error.summary = summary
    throw error
  }

  const responseBody = await response.json()
  const outputText = extractResponsesText(responseBody)

  if (!outputText) {
    logMissingTextResponseShape(responseBody, requestSummary)
    throw new Error('OpenAI briefing response did not contain text output')
  }

  let normalizedOutput

  try {
    normalizedOutput = parseJsonOutput(outputText)
  } catch (error) {
    logBriefingParseError(error, outputText, requestSummary)
    throw new Error('OpenAI briefing response did not contain valid JSON', { cause: error })
  }

  return validateBriefingV2Output(normalizedOutput, 'live', new Date().toISOString(), options.plan)
}

function resolveCacheMinutes(settings = {}) {
  const configured = settings.aiCacheMinutes

  if (Number.isFinite(configured) && configured >= 0) {
    return configured
  }

  return Number(getEnvString('OPENAI_BRIEFING_CACHE_MINUTES', String(DEFAULT_AI_CACHE_MINUTES))) ||
    DEFAULT_AI_CACHE_MINUTES
}

function resolveDailyGenerationLimit(settings = {}) {
  const configured = settings.maxAiRefreshesPerDay

  if (configured === null || configured === false) {
    return DEFAULT_AI_DAILY_GENERATION_LIMIT
  }

  if (Number.isFinite(configured) && configured >= 0) {
    return configured
  }

  return Number(getEnvString('OPENAI_BRIEFING_DAILY_LIMIT', String(DEFAULT_AI_DAILY_GENERATION_LIMIT))) ||
    DEFAULT_AI_DAILY_GENERATION_LIMIT
}

async function readBriefingHistory() {
  const history = await readJsonFile(AI_BRIEFING_HISTORY_PATH, [])

  return Array.isArray(history) ? history : []
}

async function writeBriefingHistory(history) {
  await writeJsonFile(AI_BRIEFING_HISTORY_PATH, history.slice(-AI_BRIEFING_HISTORY_LIMIT))
}

async function readBriefingCache() {
  const cache = await readJsonFile(AI_BRIEFING_CACHE_PATH, {})

  return cache && typeof cache === 'object' && !Array.isArray(cache) ? cache : {}
}

async function writeBriefingCache(cache) {
  await writeJsonFile(AI_BRIEFING_CACHE_PATH, cache)
}

function getBriefingCacheKey({ dateKey, compactContextHash, model }) {
  return `${dateKey}:${model}:${BRIEFING_PROMPT_VERSION}:${compactContextHash}`
}

function isCacheEntryFresh(entry, cacheMinutes, now = new Date()) {
  if (!entry || cacheMinutes <= 0) {
    return false
  }

  const generatedAt = parseDate(entry.generatedAt)

  return Boolean(generatedAt && now.getTime() - generatedAt.getTime() <= cacheMinutes * 60000)
}

function getTodayGeneratedCount(history, dateKey, model) {
  return history.filter((entry) =>
    entry.date === dateKey &&
    entry.model === model &&
    entry.promptVersion === BRIEFING_PROMPT_VERSION &&
    entry.source === 'generated'
  ).length
}

function getLatestBriefingForToday(cache, dateKey, model) {
  return Object.values(cache)
    .filter((entry) => entry?.date === dateKey && entry?.model === model && entry?.briefing)
    .sort((left, right) =>
      (parseDate(right.generatedAt)?.getTime() ?? 0) - (parseDate(left.generatedAt)?.getTime() ?? 0),
    )[0] ?? null
}

function buildHistoryEntry({
  dateKey,
  generatedAt,
  compactContextHash,
  model,
  briefing,
  compactContext,
  source,
}) {
  const cards = Array.isArray(briefing?.cards) ? briefing.cards : []
  const topCard = cards[0]

  return {
    date: dateKey,
    generatedAt,
    promptVersion: BRIEFING_PROMPT_VERSION,
    model,
    compactContextHash,
    source,
    topRecommendedItem: topCard?.title ?? null,
    cardTitles: cards.map((card) => card.title).filter(Boolean),
    cardTypes: cards.map((card) => card.cardType).filter(Boolean),
    sourceItemIds: cards.flatMap((card) => card.sourcesUsed ?? []).filter(Boolean).slice(0, 20),
    statusSnapshot: getAssignmentStatusSummary(compactContext),
    completed: false,
    dismissed: false,
  }
}

async function persistBriefingHistoryEntry(entry) {
  const history = await readBriefingHistory()
  const dedupedHistory = history.filter((candidate) =>
    !(
      candidate.date === entry.date &&
      candidate.compactContextHash === entry.compactContextHash &&
      candidate.model === entry.model &&
      candidate.promptVersion === entry.promptVersion &&
      candidate.source === entry.source
    ),
  )

  dedupedHistory.push(entry)
  await writeBriefingHistory(dedupedHistory)
}

function buildBriefingResponseFromResult({
  result,
  mode,
  status,
  syncedAt,
  sourceStatuses,
  summary,
  message,
  cacheSource,
  compactContextHash,
  diagnostics = null,
}) {
  return buildBriefingResponse({
    mode,
    status,
    cards: result.cards,
    scheduleBlocks: result.scheduleBlocks,
    ignoreToday: result.ignoreToday,
    syncedAt,
    sourceStatuses,
    summary,
    message,
    cacheSource,
    compactContextHash,
    diagnostics,
  })
}

async function generateLiveBriefing(context, { model, reasoningLevel, plan }) {

  try {
    return await requestOpenAiBriefing(context, {
      model,
      reasoningLevel,
      includeReasoning: true,
      plan,
    })
  } catch (error) {
    const summary = error?.summary

    if (summary && isReasoningCompatibilityError(summary)) {
      return requestOpenAiBriefing(context, {
        model,
        reasoningLevel,
        includeReasoning: false,
        plan,
      })
    }

    throw error
  }
}

export async function generateDailyBriefing({ body = {} } = {}) {
  const now = parseDate(body.currentDate) ?? new Date()
  const sourceSnapshots = await gatherBriefingSourceSnapshots()
  const compactContext = buildCompactBriefingContext({
    body,
    sourceSnapshots,
    now,
  })
  const syncedAt = new Date().toISOString()
  const dateKey = getLocalDateKey(now)
  const settings = compactContext.settings ?? {}
  const routeConfig = getOpenAiRouteConfig('planning', {
    defaultModel: normalizeOptionalText(settings.model, 80) || DEFAULT_OPENAI_BRIEFING_MODEL,
  })
  const model = routeConfig.model
  const reasoningLevel = routeConfig.reasoningLevel || settings.reasoningLevel || DEFAULT_OPENAI_REASONING_LEVEL
  const cacheMinutes = resolveCacheMinutes(settings)
  const dailyGenerationLimit = resolveDailyGenerationLimit(settings)
  const historyEntries = await readBriefingHistory()
  const aiContextV2 = buildCompactAiContextV2(compactContext, historyEntries, now)
  const deterministicPlan = aiContextV2.plan
  const compactContextHash = createSha256Hash(aiContextV2)
  const cacheKey = getBriefingCacheKey({ dateKey, compactContextHash, model })
  const cache = await readBriefingCache()
  const cachedEntry = cache[cacheKey]

  if (isCacheEntryFresh(cachedEntry, cacheMinutes, now)) {
    console.log('AI briefing source: cached', {
      dateKey,
      model,
      promptVersion: BRIEFING_PROMPT_VERSION,
      compactContextHash,
    })

    return buildBriefingResponseFromResult({
      result: cachedEntry.briefing,
      mode: cachedEntry.mode || 'live',
      status: cachedEntry.status || 'live',
      syncedAt,
      sourceStatuses: compactContext.sourceModes,
      summary: 'Daily AI Briefing reused the cached plan because source context is unchanged.',
      message: 'AI briefing source: cached.',
      cacheSource: 'cached',
      compactContextHash,
    })
  }

  const aiEnabled = settings.aiEnabled !== false && Boolean(process.env.OPENAI_API_KEY)
  const generatedToday = getTodayGeneratedCount(historyEntries, dateKey, model)

  if (!aiEnabled) {
    const fallbackResult = validateBriefingV2Output(
      buildFallbackV2RawOutput(compactContext, historyEntries, deterministicPlan),
      process.env.OPENAI_API_KEY ? 'disabled' : 'mock',
      syncedAt,
      deterministicPlan,
      { includeScheduleBlocks: false },
    )

    return buildBriefingResponse({
      mode: process.env.OPENAI_API_KEY ? 'disabled' : 'mock',
      status: process.env.OPENAI_API_KEY ? 'disabled' : 'mock',
      cards: fallbackResult.cards,
      scheduleBlocks: fallbackResult.scheduleBlocks,
      ignoreToday: fallbackResult.ignoreToday,
      syncedAt,
      sourceStatuses: compactContext.sourceModes,
      summary: process.env.OPENAI_API_KEY
        ? 'Daily AI Briefing is disabled by settings, so Northline returned a deterministic plan.'
        : 'Daily AI Briefing is using deterministic cards because no OpenAI key is configured.',
      message: process.env.OPENAI_API_KEY
        ? 'AI briefing source: fallback; AI is disabled.'
        : 'OPENAI_API_KEY is not configured, so the backend returned a deterministic Daily AI Briefing.',
      cacheSource: 'fallback',
      compactContextHash,
    })
  }

  if (generatedToday >= dailyGenerationLimit) {
    const latestCached = getLatestBriefingForToday(cache, dateKey, model)

    if (latestCached?.briefing) {
      console.log('AI briefing source: cached', {
        reason: 'daily_generation_limit',
        dateKey,
        generatedToday,
        dailyGenerationLimit,
      })

      return buildBriefingResponseFromResult({
        result: latestCached.briefing,
        mode: latestCached.mode || 'live',
        status: latestCached.status || 'live',
        syncedAt,
        sourceStatuses: compactContext.sourceModes,
        summary: 'Daily AI Briefing reused today’s cached plan after the generated refresh limit was reached.',
        message: 'AI briefing source: cached; daily generated-call limit reached.',
        cacheSource: 'cached',
        compactContextHash,
      })
    }

    const limitedFallback = validateBriefingV2Output(
      buildFallbackV2RawOutput(compactContext, historyEntries, deterministicPlan),
      'fallback',
      syncedAt,
      deterministicPlan,
      { includeScheduleBlocks: false },
    )

    return buildBriefingResponseFromResult({
      result: limitedFallback,
      mode: 'fallback',
      status: 'fallback',
      syncedAt,
      sourceStatuses: compactContext.sourceModes,
      summary: 'Daily AI Briefing used deterministic fallback because the generated refresh limit was reached.',
      message: '',
      cacheSource: 'fallback',
      compactContextHash,
      diagnostics: {
        fallbackReason: 'daily_generation_limit',
        generatedToday,
        dailyGenerationLimit,
      },
    })
  }

  try {
    const liveResult = await generateLiveBriefing(aiContextV2, {
      model,
      reasoningLevel,
      plan: deterministicPlan,
    })
    const cacheEntry = {
      date: dateKey,
      generatedAt: syncedAt,
      model,
      promptVersion: BRIEFING_PROMPT_VERSION,
      compactContextHash,
      mode: 'live',
      status: 'live',
      briefing: liveResult,
    }

    cache[cacheKey] = cacheEntry
    await writeBriefingCache(cache)
    await persistBriefingHistoryEntry(buildHistoryEntry({
      dateKey,
      generatedAt: syncedAt,
      compactContextHash,
      model,
      briefing: liveResult,
      compactContext,
      source: 'generated',
    }))

    console.log('AI briefing source: generated', {
      dateKey,
      model,
      promptVersion: BRIEFING_PROMPT_VERSION,
      compactContextHash,
      generatedToday: generatedToday + 1,
      dailyGenerationLimit,
    })

    return buildBriefingResponse({
      mode: 'live',
      status: 'live',
      cards: liveResult.cards,
      scheduleBlocks: liveResult.scheduleBlocks,
      ignoreToday: liveResult.ignoreToday,
      syncedAt,
      sourceStatuses: compactContext.sourceModes,
      summary:
        liveResult.cards.length > 0
          ? 'Daily AI Briefing refreshed.'
          : 'Daily AI Briefing found no strong action items.',
      message: 'AI briefing source: generated. Daily AI Briefing generated with a backend-only OpenAI request.',
      cacheSource: 'generated',
      compactContextHash,
    })
  } catch (error) {
    const diagnosticMessage = error instanceof Error
      ? truncateForError(error.message)
      : 'Unknown Daily AI Briefing fallback reason'
    console.warn('Daily AI Briefing using deterministic fallback', {
      reason: diagnosticMessage,
      compactContextHash,
      promptVersion: BRIEFING_PROMPT_VERSION,
    })

    const fallbackResult = validateBriefingV2Output(
      buildFallbackV2RawOutput(compactContext, historyEntries, deterministicPlan),
      'fallback',
      syncedAt,
      deterministicPlan,
      { includeScheduleBlocks: false },
    )

    await persistBriefingHistoryEntry(buildHistoryEntry({
      dateKey,
      generatedAt: syncedAt,
      compactContextHash,
      model,
      briefing: fallbackResult,
      compactContext,
      source: 'fallback',
    }))

    return buildBriefingResponse({
      mode: 'fallback',
      status: 'fallback',
      cards: fallbackResult.cards,
      scheduleBlocks: fallbackResult.scheduleBlocks,
      ignoreToday: fallbackResult.ignoreToday,
      syncedAt,
      sourceStatuses: compactContext.sourceModes,
      summary: 'Daily AI Briefing is using a deterministic fallback plan.',
      message: '',
      cacheSource: 'fallback',
      compactContextHash,
      diagnostics: {
        fallbackReason: diagnosticMessage,
      },
    })
  }
}
