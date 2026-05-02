const DEFAULT_PROMPT_TEXT = 'Ask Northline what to do next.'
const DEFAULT_OPENAI_ASK_MODEL = 'gpt-5-mini'
const DEFAULT_OPENAI_ASK_REASONING_LEVEL = 'low'
const MAX_OPENAI_ERROR_MESSAGE_LENGTH = 220
const MAX_VISIBLE_SUGGESTIONS = 10
const MAX_EVENTS = 8
const MAX_MEALS = 8
const MAX_TASKS = 8
const MAX_SHEET_ITEMS = 8
const MAX_FEEDBACK_SUMMARY_CHARS = 900
const MAX_AI_PREFERENCE_SUMMARY_CHARS = 1000
const MAX_MANUAL_READINESS_CHARS = 500

const PROMPT_INTENTS = {
  ATHLETIC_EVENT: 'athletic_event_recommendation',
  EVENT: 'event_recommendation',
  DINING: 'dining_recommendation',
  WHAT_TO_WORK_ON: 'what_to_work_on',
  SCHEDULE: 'schedule_help',
  TASK_FOLLOWUP: 'task_followup',
  PROJECT: 'project_help',
  STUDY_REVIEW: 'study_review',
  GENERAL: 'general_question',
}

const ATHLETIC_TERMS = [
  'athletic',
  'athletics',
  'sport',
  'sports',
  'game',
  'match',
  'tournament',
  'hockey',
  'basketball',
  'soccer',
  'football',
  'lacrosse',
  'baseball',
  'softball',
  'volleyball',
  'tennis',
  'swimming',
  'track',
  'wrestling',
  'rugby',
  'club sport',
  'club sports',
  'recreation',
]

const EVENT_INTEREST_TERMS = [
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
const EVENT_PRIORITY_TERMS = EVENT_INTEREST_TERMS.filter(
  (term) => !['campus', 'community'].includes(term),
)
const EVENT_STRONG_TERM_SCORES = new Map([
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

function toSingleLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function truncateText(value, maxLength = 240) {
  const normalizedValue = toSingleLine(value)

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
  const compact = truncateText(value, MAX_MANUAL_READINESS_CHARS)
  return compact || null
}

function sanitizeSensitiveErrorText(value) {
  return String(value ?? '')
    .replace(/\bsk-[a-zA-Z0-9_-]+\b/g, '[redacted-api-key]')
    .replace(/\bproj_[a-zA-Z0-9]+\b/g, '[redacted-project]')
}

function truncateForError(value, maxLength = MAX_OPENAI_ERROR_MESSAGE_LENGTH) {
  const normalizedValue = truncateText(sanitizeSensitiveErrorText(value), maxLength)
  return normalizedValue || 'Unknown OpenAI error'
}

function getEnvString(name, fallbackValue) {
  const rawValue = process.env[name]

  if (typeof rawValue !== 'string') {
    return fallbackValue
  }

  const normalizedValue = rawValue.trim()

  return normalizedValue || fallbackValue
}

function getAskSignalModelConfig() {
  const fallbackModel = getEnvString('OPENAI_BRIEFING_MODEL', DEFAULT_OPENAI_ASK_MODEL)
  const fallbackReasoningLevel = getEnvString(
    'OPENAI_REASONING_LEVEL',
    DEFAULT_OPENAI_ASK_REASONING_LEVEL,
  )

  return {
    model: getEnvString('OPENAI_ASK_MODEL', fallbackModel),
    reasoningLevel: getEnvString('OPENAI_ASK_REASONING_LEVEL', fallbackReasoningLevel),
  }
}

function clampUrgency(value, fallbackValue = 3) {
  const numericValue = Number(value)

  if (!Number.isFinite(numericValue)) {
    return fallbackValue
  }

  return Math.min(5, Math.max(1, Math.round(numericValue)))
}

function normalizePromptText(promptText) {
  const normalizedPrompt = toSingleLine(promptText)
  return normalizedPrompt || DEFAULT_PROMPT_TEXT
}

function getSearchText(value) {
  if (!value || typeof value !== 'object') {
    return String(value ?? '').toLowerCase()
  }

  return [
    value.title,
    value.content,
    value.assignment,
    value.project,
    value.topic,
    value.item,
    value.company,
    value.position,
    value.description,
    value.notes,
    value.status,
    value.category,
    value.source,
    value.location,
    ...(Array.isArray(value.labels) ? value.labels : []),
    ...(Array.isArray(value.relevanceReasons) ? value.relevanceReasons : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function includesAny(searchText, terms) {
  return terms.some((term) => searchText.includes(term))
}

function normalizeStringList(value, maxItems = 8, maxItemLength = 80) {
  if (!Array.isArray(value)) {
    return []
  }

  return [...new Set(value.map((item) => truncateText(item, maxItemLength)).filter(Boolean))]
    .slice(0, maxItems)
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

function parseDate(value) {
  if (!value) {
    return null
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }

  const normalizedValue = String(value).trim()
  const dateOnlyMatch = normalizedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const parsedDate = dateOnlyMatch
    ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
    : new Date(normalizedValue)

  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate
}

function getMinutesUntil(value, now) {
  const date = parseDate(value)

  if (!date) {
    return null
  }

  return Math.round((date.getTime() - now.getTime()) / 60000)
}

function detectPromptIntent(promptText) {
  const searchText = normalizePromptText(promptText).toLowerCase()
  const asksForEvent =
    includesAny(searchText, ['event', 'go to', 'attend', 'happening', 'activity', 'campus']) ||
    includesAny(searchText, ATHLETIC_TERMS)

  if (asksForEvent && includesAny(searchText, ATHLETIC_TERMS)) {
    return PROMPT_INTENTS.ATHLETIC_EVENT
  }

  if (includesAny(searchText, ['where should i eat', 'what should i eat', 'eat', 'dining', 'food', 'lunch', 'dinner', 'meal'])) {
    return PROMPT_INTENTS.DINING
  }

  if (includesAny(searchText, ['follow up', 'follow-up', 'followup', 'waiting', 'blocked', 'check status', 'awaiting', 'pending reply'])) {
    return PROMPT_INTENTS.TASK_FOLLOWUP
  }

  if (includesAny(searchText, ['project', 'projects', 'next step', 'milestone'])) {
    return PROMPT_INTENTS.PROJECT
  }

  if (includesAny(searchText, ['study', 'review', 'exam', 'quiz', 'class', 'course', 'homework', 'problem set', 'assignment'])) {
    return PROMPT_INTENTS.STUDY_REVIEW
  }

  if (includesAny(searchText, ['schedule', 'calendar', 'when should', 'time block', 'block', 'plan my day', 'fit this', 'free time'])) {
    return PROMPT_INTENTS.SCHEDULE
  }

  if (includesAny(searchText, ['what should i work on', 'what to work on', 'work on right now', 'what should i do', 'do next', 'next best'])) {
    return PROMPT_INTENTS.WHAT_TO_WORK_ON
  }

  if (asksForEvent) {
    return PROMPT_INTENTS.EVENT
  }

  return PROMPT_INTENTS.GENERAL
}

function getCategoryForIntent(intent, rawCategory = '') {
  if (intent === PROMPT_INTENTS.ATHLETIC_EVENT) {
    return 'Campus'
  }

  if (intent === PROMPT_INTENTS.EVENT) {
    return 'Campus'
  }

  if (intent === PROMPT_INTENTS.DINING) {
    return 'Food'
  }

  if (intent === PROMPT_INTENTS.SCHEDULE) {
    return 'Calendar'
  }

  if (intent === PROMPT_INTENTS.STUDY_REVIEW) {
    return 'School'
  }

  if (intent === PROMPT_INTENTS.WHAT_TO_WORK_ON || intent === PROMPT_INTENTS.PROJECT) {
    return rawCategory === 'School' ? 'School' : 'Projects'
  }

  return 'AI'
}

function getFallbackDecisionLabel(intent) {
  if (intent === PROMPT_INTENTS.ATHLETIC_EVENT || intent === PROMPT_INTENTS.EVENT) {
    return 'Campus opportunity'
  }

  if (intent === PROMPT_INTENTS.DINING) {
    return 'Food pick'
  }

  if (intent === PROMPT_INTENTS.WHAT_TO_WORK_ON) {
    return 'Next best action'
  }

  if (intent === PROMPT_INTENTS.SCHEDULE) {
    return 'Plan around this'
  }

  if (intent === PROMPT_INTENTS.TASK_FOLLOWUP) {
    return 'Waiting on'
  }

  if (intent === PROMPT_INTENTS.PROJECT) {
    return 'Project next step'
  }

  if (intent === PROMPT_INTENTS.STUDY_REVIEW) {
    return 'Review before it fades'
  }

  return 'Insight'
}

function isWaitingItem(item) {
  const searchText = getSearchText(item)
  return includesAny(searchText, [
    'waiting',
    'blocked',
    'follow up',
    'follow-up',
    'followup',
    'awaiting',
    'on hold',
    'pending reply',
    'check status',
  ])
}

function isTimeSensitiveWaitingItem(item, now) {
  if (!isWaitingItem(item)) {
    return false
  }

  const dueDate = item.dueDate ?? item.deadline
  const minutesUntilDue = getMinutesUntil(dueDate, now)

  return Boolean(
    item.isOverdue ||
      item.followUpNeeded ||
      (typeof minutesUntilDue === 'number' && minutesUntilDue <= 3 * 24 * 60),
  )
}

function compactVisibleSuggestion(suggestion, intent, now) {
  if (!suggestion || typeof suggestion !== 'object') {
    return null
  }

  const title = truncateText(suggestion.title, 90)

  if (!title) {
    return null
  }

  const compacted = {
    title,
    category: truncateText(suggestion.category, 40) || null,
    urgency: clampUrgency(suggestion.urgency, 3),
    source: truncateText(suggestion.source, 40) || null,
    short: truncateText(suggestion.short ?? suggestion.summary, 140) || null,
    recommendedAction: truncateText(suggestion.recommendedAction ?? suggestion.actionLabel, 120) || null,
  }

  if (isWaitingItem(compacted)) {
    if (intent === PROMPT_INTENTS.TASK_FOLLOWUP || isTimeSensitiveWaitingItem(compacted, now)) {
      return {
        ...compacted,
        waiting: true,
        allowedUse: 'follow-up only',
      }
    }

    return null
  }

  return compacted
}

function compactEvent(event) {
  if (!event || typeof event !== 'object') {
    return null
  }

  const title = truncateText(event.title, 110)

  if (!title) {
    return null
  }

  return {
    title,
    start: truncateText(event.start, 40) || null,
    end: truncateText(event.end, 40) || null,
    location: truncateText(event.location, 90) || null,
    url: truncateText(event.url, 180) || null,
    category: truncateText(event.category, 50) || 'Campus',
    description: truncateText(event.description, 180) || null,
    relevanceScore: Number(event.relevanceScore) || 0,
    relevanceReasons: normalizeStringList(event.relevanceReasons, 5, 40),
  }
}

function isAthleticEvent(event) {
  return includesAny(getSearchText(event), ATHLETIC_TERMS)
}

function isInterestEvent(event) {
  return includesAny(getSearchText(event), EVENT_INTEREST_TERMS)
}

function isPriorityInterestEvent(event) {
  return !isAthleticEvent(event) && isInterestEvent(event) && includesAny(getSearchText(event), EVENT_PRIORITY_TERMS)
}

function getEventInterestScore(event) {
  const searchText = getSearchText(event)

  return EVENT_INTEREST_TERMS.reduce((score, term) => {
    if (!searchText.includes(term)) {
      return score
    }

    return score + (EVENT_STRONG_TERM_SCORES.get(term) ?? 2)
  }, 0)
}

function getEventSelectionScore(event) {
  return (
    (Number(event.relevanceScore) || 0) +
    getEventInterestScore(event) +
    (isPriorityInterestEvent(event) ? 20 : 0)
  )
}

function isCancelledEvent(event) {
  return /(^|[^a-z0-9])(cancelled|canceled)([^a-z0-9]|$)/i.test(getSearchText(event))
}

function getCalendarFit(event, calendar) {
  const eventStart = parseDate(event.start)
  const eventEnd = parseDate(event.end)

  if (!eventStart) {
    return {
      status: 'unknown',
      reason: 'No event start time available',
      conflicts: [],
    }
  }

  const safeEventEnd = eventEnd && eventEnd > eventStart ? eventEnd : new Date(eventStart.getTime() + 60 * 60000)
  const conflicts = (calendar.events ?? [])
    .filter((calendarEvent) => calendarEvent?.start && calendarEvent?.end)
    .filter((calendarEvent) => {
      const busyStart = parseDate(calendarEvent.start)
      const busyEnd = parseDate(calendarEvent.end)
      return busyStart && busyEnd && busyStart < safeEventEnd && busyEnd > eventStart
    })
    .map((calendarEvent) => truncateText(calendarEvent.title, 80))
    .filter(Boolean)
    .slice(0, 3)

  if (conflicts.length) {
    return {
      status: 'conflict',
      reason: `Conflicts with ${conflicts.join(', ')}`,
      conflicts,
    }
  }

  return {
    status: 'fits',
    reason: 'No calendar conflict found in the compact calendar snapshot',
    conflicts: [],
  }
}

function pickUnchosenEvent(events, chosenEvents) {
  const chosenTitles = new Set(chosenEvents.map((event) => event.title))

  return events.find((event) => !chosenTitles.has(event.title)) ?? null
}

function chooseBalancedEvents(events) {
  const rankedEvents = [...events].sort((left, right) => {
    const leftScore = getEventSelectionScore(left)
    const rightScore = getEventSelectionScore(right)

    if (rightScore !== leftScore) {
      return rightScore - leftScore
    }

    return (parseDate(left.start)?.getTime() ?? Infinity) - (parseDate(right.start)?.getTime() ?? Infinity)
  })
  const chosenEvents = []
  const interestEvent = pickUnchosenEvent(
    rankedEvents.filter((event) => isPriorityInterestEvent(event)),
    chosenEvents,
  )

  if (interestEvent) {
    chosenEvents.push(interestEvent)
  }

  const athleticEvent = pickUnchosenEvent(
    rankedEvents.filter((event) => isAthleticEvent(event)),
    chosenEvents,
  )

  if (athleticEvent) {
    chosenEvents.push(athleticEvent)
  }

  const otherEvent = pickUnchosenEvent(
    rankedEvents.filter((event) => !isAthleticEvent(event) && !isPriorityInterestEvent(event)),
    chosenEvents,
  )

  if (otherEvent) {
    chosenEvents.push(otherEvent)
  }

  for (const event of rankedEvents) {
    if (chosenEvents.length >= MAX_EVENTS) {
      break
    }

    if (!chosenEvents.some((chosenEvent) => chosenEvent.title === event.title)) {
      chosenEvents.push(event)
    }
  }

  return chosenEvents
}

function compactMeal(meal) {
  if (!meal || typeof meal !== 'object') {
    return null
  }

  const diningHall = truncateText(meal.diningHall, 80)
  const mealName = truncateText(meal.meal, 40)

  if (!diningHall || !mealName) {
    return null
  }

  return {
    diningHall,
    meal: mealName,
    date: truncateText(meal.date, 40) || null,
    recommendedItems: normalizeStringList(meal.recommendedItems ?? meal.items, 5, 70),
    proteinOptions: normalizeStringList(meal.proteinOptions, 4, 70),
    avoidItems: normalizeStringList(meal.avoidItems, 3, 70),
    fitScore: Number(meal.fitScore) || 0,
  }
}

function compactTask(task, now, options = {}) {
  if (!task || typeof task !== 'object') {
    return null
  }

  const title = truncateText(task.title ?? task.content, 100)

  if (!title) {
    return null
  }

  const waiting = isWaitingItem(task)
  const timeSensitiveWaiting = isTimeSensitiveWaitingItem(task, now)

  if (waiting && !options.includeWaiting && !timeSensitiveWaiting) {
    return null
  }

  return {
    title,
    description: truncateText(task.description, 120) || null,
    projectName: truncateText(task.projectName, 60) || null,
    labels: normalizeStringList(task.labels, 5, 40),
    priority: Number(task.priority) || 1,
    dueDate: truncateText(task.dueDate, 40) || null,
    todoistDateMeaning: task.dueDate
      ? 'scheduled/planned Todoist date, not a hard deadline unless task text explicitly says deadline or due'
      : null,
    isOverdue: Boolean(task.isOverdue),
    ageDays: Number.isFinite(task.ageDays) ? task.ageDays : null,
    url: truncateText(task.url, 180) || null,
    waiting,
    allowedUse: waiting ? 'follow-up only' : 'active work',
  }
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

function compactSheetItem(item, type, now, options = {}) {
  if (!item || typeof item !== 'object') {
    return null
  }

  const title = truncateText(
    item.assignment ?? item.project ?? item.topic ?? item.item ?? item.company ?? item.position,
    100,
  )

  if (!title) {
    return null
  }

  const waiting = isWaitingItem(item)
  const timeSensitiveWaiting = isTimeSensitiveWaitingItem(
    {
      ...item,
      dueDate: item.dueDate ?? item.deadline,
    },
    now,
  )

  if (waiting && !options.includeWaiting && !timeSensitiveWaiting) {
    return null
  }

  return {
    type,
    title,
    course: truncateText(item.course, 50) || null,
    category: truncateText(item.category, 50) || null,
    status: truncateText(item.status, 60) || null,
    priority: Number(item.priorityValue ?? item.priority) || null,
    dueDate: truncateText(item.dueDate ?? item.deadline ?? item.reviewDate, 40) || null,
    lastWork: truncateText(item.lastWork, 40) || null,
    nextStep: truncateText(item.nextStep, 120) || null,
    estimatedTime: truncateText(item.estimatedTimeCommitment ?? item.hoursPerWeek, 60) || null,
    obsidian: type === 'topic' ? normalizeCheckboxValue(item.obsidian) : undefined,
    notes: truncateText(item.notes, 140) || null,
    waiting,
    allowedUse: waiting ? 'follow-up only' : 'active work',
  }
}

function compactCalendar(sourceContext) {
  const googleCalendar = sourceContext.googleCalendar ?? {}
  const events = Array.isArray(googleCalendar.events)
    ? googleCalendar.events
        .slice(0, MAX_EVENTS)
        .map((event) => ({
          title: truncateText(event.title, 90) || 'Calendar event',
          start: truncateText(event.start, 40) || null,
          end: truncateText(event.end, 40) || null,
          location: truncateText(event.location, 90) || null,
        }))
    : []
  const rawFreeBlocks = Array.isArray(googleCalendar.freeBlocksToday)
    ? googleCalendar.freeBlocksToday
    : Array.isArray(googleCalendar.freeBlocks)
      ? googleCalendar.freeBlocks
      : []
  const freeBlocksToday = rawFreeBlocks
        .slice(0, 6)
        .map((block) => ({
          label: truncateText(block.label, 80) || null,
          start: truncateText(block.start, 40) || null,
          end: truncateText(block.end, 40) || null,
          durationMinutes: Number(block.durationMinutes) || null,
          recommendedUse: truncateText(block.recommendedUse, 80) || null,
        }))

  return {
    status: truncateText(googleCalendar.status, 32) || null,
    eventsToday: Number(googleCalendar.eventsToday) || 0,
    eventsNext7Days: Number(googleCalendar.eventsNext7Days) || 0,
    freeBlocksTodayCount: Number(googleCalendar.freeBlocksToday) || freeBlocksToday.length,
    nextEvent: googleCalendar.nextEvent ?? null,
    bestFreeBlock: googleCalendar.bestFreeBlock ?? freeBlocksToday[0] ?? null,
    events,
    freeBlocksToday,
  }
}

function compactWhoop(sourceContext) {
  const whoop = sourceContext.whoop ?? {}
  const mode = whoop.mode ?? whoop.status

  if (mode !== 'live') {
    return null
  }

  return {
    status: 'live',
    recovery: whoop.recovery
      ? {
          score: whoop.recovery.score ?? null,
          label: truncateText(whoop.recovery.statusLabel ?? whoop.recovery.label, 48) || null,
          hrv: whoop.recovery.hrv ?? null,
          restingHeartRate: whoop.recovery.restingHeartRate ?? null,
        }
      : null,
    sleep: whoop.sleep
      ? {
          label: truncateText(whoop.sleep.statusLabel ?? whoop.sleep.label, 48) || null,
          durationHours: whoop.sleep.durationHours ?? null,
          sleepPerformancePercentage: whoop.sleep.sleepPerformancePercentage ?? null,
        }
      : null,
    strain: whoop.strain
      ? {
          label: truncateText(whoop.strain.statusLabel ?? whoop.strain.label, 48) || null,
          today: whoop.strain.today ?? null,
          yesterday: whoop.strain.yesterday ?? null,
        }
      : null,
    workouts: whoop.workouts
      ? {
          recentCount: Number(whoop.workouts.recentCount) || 0,
          loggedToday: Boolean(whoop.workouts.loggedToday),
          todayCount: Number(whoop.workouts.todayCount) || 0,
          latestWorkoutToday: whoop.workouts.latestWorkoutToday
            ? {
                sportName: truncateText(whoop.workouts.latestWorkoutToday.sportName, 64) || null,
                strain: whoop.workouts.latestWorkoutToday.strain ?? null,
                kilojoule: whoop.workouts.latestWorkoutToday.kilojoule ?? null,
                durationMinutes: whoop.workouts.latestWorkoutToday.durationMinutes ?? null,
                estimatedCalories: whoop.workouts.latestWorkoutToday.estimatedCalories ?? null,
                startedAt: truncateText(whoop.workouts.latestWorkoutToday.startedAt, 40) || null,
                endedAt: truncateText(whoop.workouts.latestWorkoutToday.endedAt, 40) || null,
              }
            : null,
          latestWorkout: whoop.workouts.latestWorkout
            ? {
                sportName: truncateText(whoop.workouts.latestWorkout.sportName, 64) || null,
                strain: whoop.workouts.latestWorkout.strain ?? null,
                kilojoule: whoop.workouts.latestWorkout.kilojoule ?? null,
                durationMinutes: whoop.workouts.latestWorkout.durationMinutes ?? null,
                estimatedCalories: whoop.workouts.latestWorkout.estimatedCalories ?? null,
                startedAt: truncateText(whoop.workouts.latestWorkout.startedAt, 40) || null,
                endedAt: truncateText(whoop.workouts.latestWorkout.endedAt, 40) || null,
              }
            : null,
        }
      : null,
    energy: whoop.energy
      ? {
          cycleKilojoule: whoop.energy.cycleKilojoule ?? null,
          estimatedCalories: whoop.energy.estimatedCalories ?? null,
          workoutKilojouleRecent: whoop.energy.workoutKilojouleRecent ?? null,
          workoutEstimatedCaloriesRecent: whoop.energy.workoutEstimatedCaloriesRecent ?? null,
          todayWorkoutEstimatedCalories: whoop.energy.todayWorkoutEstimatedCalories ?? null,
          outputLabel: truncateText(whoop.energy.outputLabel, 48) || null,
          planningLabels: normalizeStringList(whoop.energy.planningLabels, 4, 48),
          label: truncateText(whoop.energy.label, 160) || null,
        }
      : null,
    readiness: whoop.readiness
      ? {
          label: truncateText(whoop.readiness.label, 48) || null,
          trainingSuggestion: truncateText(whoop.readiness.trainingSuggestion, 140) || null,
          workSuggestion: truncateText(whoop.readiness.workSuggestion, 140) || null,
        }
      : null,
    syncedAt: truncateText(whoop.syncedAt, 40) || null,
  }
}

function addWhoopContext(context, whoop) {
  if (!whoop) {
    return
  }

  context.whoop = whoop
  context.sourceGroups.push('WHOOP')
  context.sourceCounts.whoop = 1
}

function getPromptMealPreference(promptText, now) {
  const searchText = promptText.toLowerCase()

  if (searchText.includes('lunch')) {
    return 'lunch'
  }

  if (searchText.includes('dinner')) {
    return 'dinner'
  }

  return now.getHours() < 15 ? 'lunch' : 'dinner'
}

function getRankedMeals(sourceContext, promptText, now) {
  const mealPreference = getPromptMealPreference(promptText, now)
  const meals = Array.isArray(sourceContext.brownDining?.meals)
    ? sourceContext.brownDining.meals.map(compactMeal).filter(Boolean)
    : []

  return meals
    .filter((meal) => meal.meal.toLowerCase().includes(mealPreference))
    .sort((left, right) => (right.fitScore ?? 0) - (left.fitScore ?? 0))
    .slice(0, MAX_MEALS)
}

function getRankedEvents(sourceContext, calendar, intent) {
  const rawEvents =
    intent === PROMPT_INTENTS.ATHLETIC_EVENT && Array.isArray(sourceContext.brownEvents?.athleticEvents)
      ? sourceContext.brownEvents.athleticEvents
      : Array.isArray(sourceContext.brownEvents?.events)
        ? sourceContext.brownEvents.events
        : []
  const events = rawEvents.map(compactEvent).filter(Boolean).filter((event) => !isCancelledEvent(event))
  const filteredEvents = intent === PROMPT_INTENTS.ATHLETIC_EVENT ? events.filter(isAthleticEvent) : events

  const rankedEvents = filteredEvents
    .map((event) => ({
      ...event,
      calendarFit: getCalendarFit(event, calendar),
    }))
    .sort((left, right) => {
      if (left.calendarFit.status !== right.calendarFit.status) {
        return left.calendarFit.status === 'fits' ? -1 : 1
      }

      if ((right.relevanceScore ?? 0) !== (left.relevanceScore ?? 0)) {
        return (right.relevanceScore ?? 0) - (left.relevanceScore ?? 0)
      }

      return (parseDate(left.start)?.getTime() ?? Infinity) - (parseDate(right.start)?.getTime() ?? Infinity)
    })

  return (intent === PROMPT_INTENTS.EVENT ? chooseBalancedEvents(rankedEvents) : rankedEvents)
    .slice(0, MAX_EVENTS)
}

function buildSourceContextByIntent(rawContext, intent, now) {
  const sourceContext = rawContext.sourceContext && typeof rawContext.sourceContext === 'object'
    ? rawContext.sourceContext
    : {}
  const calendar = compactCalendar(sourceContext)
  const whoop = compactWhoop(sourceContext)
  const includeWaiting = intent === PROMPT_INTENTS.TASK_FOLLOWUP
  const context = {
    intent,
    promptText: rawContext.promptText,
    currentDate: rawContext.currentDate || new Date().toISOString(),
    sourceGroups: [],
    sourceCounts: {},
  }

  if (intent === PROMPT_INTENTS.ATHLETIC_EVENT || intent === PROMPT_INTENTS.EVENT) {
    const events = getRankedEvents(sourceContext, calendar, intent)
    const closestCampusEvents =
      intent === PROMPT_INTENTS.ATHLETIC_EVENT &&
      events.length === 0 &&
      !Array.isArray(sourceContext.brownEvents?.athleticEvents)
        ? getRankedEvents(sourceContext, calendar, PROMPT_INTENTS.EVENT).slice(0, 3)
        : []

    context.brownEvents = {
      status: truncateText(sourceContext.brownEvents?.status, 32) || null,
      events,
      closestCampusEvents,
      nextAthleticEvent: sourceContext.brownEvents?.nextAthleticEvent
        ? compactEvent(sourceContext.brownEvents.nextAthleticEvent)
        : events[0] ?? null,
    }
    context.googleCalendar = {
      status: calendar.status,
      events: calendar.events,
      freeBlocksToday: calendar.freeBlocksToday,
    }
    context.sourceGroups.push('Brown Events', 'Google Calendar')
    context.sourceCounts.brownEvents = events.length
    context.sourceCounts.closestCampusEvents = closestCampusEvents.length
    context.sourceCounts.calendarEvents = calendar.events.length
    return context
  }

  if (intent === PROMPT_INTENTS.DINING) {
    const meals = getRankedMeals(sourceContext, rawContext.promptText, now)

    context.brownDining = {
      status: truncateText(sourceContext.brownDining?.status, 32) || null,
      mealPreference: getPromptMealPreference(rawContext.promptText, now),
      bestHallToday: truncateText(sourceContext.brownDining?.bestHallToday, 80) || null,
      meals,
    }
    context.sourceGroups.push('Brown Dining')
    context.sourceCounts.brownDiningMeals = meals.length
    addWhoopContext(context, whoop)
    return context
  }

  const tasks = Array.isArray(sourceContext.todoist?.tasks)
    ? sourceContext.todoist.tasks
        .map((task) => compactTask(task, now, { includeWaiting }))
        .filter(Boolean)
        .sort((left, right) => {
          if (left.waiting !== right.waiting) {
            return Number(left.waiting) - Number(right.waiting)
          }

          if (Number(right.isOverdue) !== Number(left.isOverdue)) {
            return Number(right.isOverdue) - Number(left.isOverdue)
          }

          return (right.priority ?? 0) - (left.priority ?? 0)
        })
        .slice(0, MAX_TASKS)
    : []
  const sheets = sourceContext.googleSheets?.tabs ?? {}

  if (intent === PROMPT_INTENTS.WHAT_TO_WORK_ON) {
    const assignments = (sheets.assignments ?? [])
      .map((item) => compactSheetItem(item, 'assignment', now))
      .filter(Boolean)
      .slice(0, MAX_SHEET_ITEMS)
    const admin = (sheets.admin ?? [])
      .map((item) => compactSheetItem(item, 'admin', now))
      .filter(Boolean)
      .slice(0, 4)
    const projects = (sheets.projects ?? [])
      .map((item) => compactSheetItem(item, 'project', now))
      .filter(Boolean)
      .slice(0, 4)

    context.googleSheets = { assignments, admin, projects }
    context.todoist = { tasks }
    context.googleCalendar = {
      status: calendar.status,
      bestFreeBlock: calendar.bestFreeBlock,
      freeBlocksToday: calendar.freeBlocksToday,
    }
    context.focus = sourceContext.focus ?? {}
    context.visibleSourceCards = (rawContext.visibleSuggestions ?? [])
      .map((suggestion) => compactVisibleSuggestion(suggestion, intent, now))
      .filter(Boolean)
      .slice(0, MAX_VISIBLE_SUGGESTIONS)
    context.sourceGroups.push('Google Sheets', 'Todoist', 'Google Calendar', 'Focus', 'All tab source cards')
    context.sourceCounts.assignments = assignments.length
    context.sourceCounts.admin = admin.length
    context.sourceCounts.projects = projects.length
    context.sourceCounts.todoistTasks = tasks.length
    context.sourceCounts.visibleSourceCards = context.visibleSourceCards.length
    addWhoopContext(context, whoop)
    return context
  }

  if (intent === PROMPT_INTENTS.SCHEDULE) {
    const assignments = (sheets.assignments ?? [])
      .map((item) => compactSheetItem(item, 'assignment', now))
      .filter(Boolean)
      .slice(0, 5)
    const projects = (sheets.projects ?? [])
      .map((item) => compactSheetItem(item, 'project', now))
      .filter(Boolean)
      .slice(0, 4)

    context.googleCalendar = calendar
    context.googleSheets = { assignments, projects }
    context.todoist = { tasks: tasks.slice(0, 5) }
    context.focus = sourceContext.focus ?? {}
    context.weatherSummary = truncateText(rawContext.weatherSummary, 180) || null
    context.sourceGroups.push('Google Calendar', 'Google Sheets', 'Todoist', 'Focus', 'Weather')
    context.sourceCounts.calendarEvents = calendar.events.length
    context.sourceCounts.freeBlocks = calendar.freeBlocksToday.length
    context.sourceCounts.assignments = assignments.length
    context.sourceCounts.projects = projects.length
    context.sourceCounts.todoistTasks = Math.min(tasks.length, 5)
    addWhoopContext(context, whoop)
    return context
  }

  if (intent === PROMPT_INTENTS.TASK_FOLLOWUP) {
    const applications = (sheets.applications ?? [])
      .map((item) => compactSheetItem(item, 'application', now, { includeWaiting: true }))
      .filter((item) => item?.waiting || includesAny(getSearchText(item), ['follow', 'waiting', 'pending']))
      .slice(0, MAX_SHEET_ITEMS)
    const followupTasks = tasks.filter((task) => task.waiting).slice(0, MAX_TASKS)

    context.todoist = { waitingTasks: followupTasks }
    context.googleSheets = { applications }
    context.sourceGroups.push('Todoist', 'Google Sheets')
    context.sourceCounts.waitingTasks = followupTasks.length
    context.sourceCounts.applications = applications.length
    return context
  }

  if (intent === PROMPT_INTENTS.PROJECT) {
    const projects = (sheets.projects ?? [])
      .map((item) => compactSheetItem(item, 'project', now))
      .filter(Boolean)
      .slice(0, MAX_SHEET_ITEMS)

    context.googleSheets = { projects }
    context.googleCalendar = {
      status: calendar.status,
      bestFreeBlock: calendar.bestFreeBlock,
      freeBlocksToday: calendar.freeBlocksToday,
    }
    context.sourceGroups.push('Google Sheets', 'Google Calendar')
    context.sourceCounts.projects = projects.length
    context.sourceCounts.freeBlocks = calendar.freeBlocksToday.length
    addWhoopContext(context, whoop)
    return context
  }

  if (intent === PROMPT_INTENTS.STUDY_REVIEW) {
    const assignments = (sheets.assignments ?? [])
      .map((item) => compactSheetItem(item, 'assignment', now))
      .filter(Boolean)
      .slice(0, MAX_SHEET_ITEMS)
    const topics = (sheets.topics ?? [])
      .map((item) => compactSheetItem(item, 'topic', now))
      .filter(Boolean)
      .slice(0, MAX_SHEET_ITEMS)

    context.googleSheets = {
      assignments,
      topics,
      undigitizedTopicCount: Number(sourceContext.googleSheets?.undigitizedTopicCount) || 0,
      highPriorityUndigitizedTopics: Array.isArray(sourceContext.googleSheets?.highPriorityUndigitizedTopics)
        ? sourceContext.googleSheets.highPriorityUndigitizedTopics.slice(0, 3)
        : [],
      reviewDueUndigitizedTopics: Array.isArray(sourceContext.googleSheets?.reviewDueUndigitizedTopics)
        ? sourceContext.googleSheets.reviewDueUndigitizedTopics.slice(0, 3)
        : [],
    }
    context.googleCalendar = {
      status: calendar.status,
      bestFreeBlock: calendar.bestFreeBlock,
      freeBlocksToday: calendar.freeBlocksToday,
    }
    context.sourceGroups.push('Google Sheets', 'Google Calendar')
    context.sourceCounts.assignments = assignments.length
    context.sourceCounts.topics = topics.length
    context.sourceCounts.undigitizedTopics = context.googleSheets.undigitizedTopicCount
    context.sourceCounts.freeBlocks = calendar.freeBlocksToday.length
    addWhoopContext(context, whoop)
    return context
  }

  context.visibleSourceCards = (rawContext.visibleSuggestions ?? [])
    .map((suggestion) => compactVisibleSuggestion(suggestion, intent, now))
    .filter(Boolean)
    .slice(0, MAX_VISIBLE_SUGGESTIONS)
  context.weatherSummary = truncateText(rawContext.weatherSummary, 180) || null
  context.focus = sourceContext.focus ?? {}
  context.sourceGroups.push('All tab source cards', 'Weather', 'Focus')
  context.sourceCounts.visibleSourceCards = context.visibleSourceCards.length
  addWhoopContext(context, whoop)
  return context
}

function buildCompactPromptContext(rawContext = {}) {
  const now = parseDate(rawContext.currentDate) ?? new Date()
  const promptText = normalizePromptText(rawContext.promptText)
  const intent = detectPromptIntent(promptText)
  const aiPreferenceSummary =
    compactAiPreferenceSummary(rawContext.aiPreferenceSummary) ||
    compactFeedbackSummary(rawContext.feedbackSummary)
  const manualReadiness = compactManualReadiness(
    rawContext.manualReadiness ?? rawContext.sourceContext?.manualReadiness,
  )
  const context = buildSourceContextByIntent(
    {
      ...rawContext,
      promptText,
    },
    intent,
    now,
  )
  const sourceGroups = Array.isArray(context.sourceGroups) ? context.sourceGroups : []

  return {
    ...context,
    currentDate: rawContext.currentDate || now.toISOString(),
    promptText,
    intent,
    sourceGroups: manualReadiness && !sourceGroups.includes('Manual readiness')
      ? [...sourceGroups, 'Manual readiness']
      : sourceGroups,
    ...(manualReadiness ? { manualReadiness } : {}),
    ...(aiPreferenceSummary ? { aiPreferenceSummary } : {}),
  }
}

function getFirstWorkCandidate(context) {
  return (
    context.googleSheets?.assignments?.[0] ??
    context.todoist?.tasks?.find((task) => !task.waiting) ??
    context.googleSheets?.admin?.[0] ??
    context.googleSheets?.projects?.[0] ??
    context.visibleSourceCards?.find((card) => !isWaitingItem(card)) ??
    null
  )
}

function getManualReadinessFlags(context) {
  const readinessText = String(context.manualReadiness ?? '').toLowerCase()

  return {
    hasReadiness: Boolean(readinessText),
    lowerCapacity:
      readinessText.includes('energy low') ||
      readinessText.includes('focus scattered') ||
      readinessText.includes('physical state tired') ||
      readinessText.includes('mood stressed'),
    strongFocus:
      readinessText.includes('energy high') ||
      readinessText.includes('focus locked in') ||
      readinessText.includes('physical state strong'),
  }
}

function formatEventDate(event) {
  const start = parseDate(event.start)

  if (!start) {
    return 'Time not listed'
  }

  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(start)
}

function buildEventFallback(context) {
  const isAthletic = context.intent === PROMPT_INTENTS.ATHLETIC_EVENT
  const event = context.brownEvents?.events?.[0] ?? null

  if (!event) {
    const closestEvent = context.brownEvents?.closestCampusEvents?.[0] ?? null

    return {
      category: 'Campus',
      decisionLabel: 'Campus opportunity',
      title: isAthletic ? 'No athletic event found' : 'No event found',
      short: isAthletic
        ? 'Signal did not find an upcoming athletic event in the current Brown Events snapshot.'
        : 'Signal did not find an upcoming campus event in the current Brown Events snapshot.',
      details: closestEvent
        ? `No athletic event matched the current prompt. The closest campus option is "${closestEvent.title}" at ${formatEventDate(closestEvent)}${closestEvent.location ? ` in ${closestEvent.location}` : ''}.`
        : 'The compact event context did not include a matching event. Refresh the All tab to reload Brown Events, or broaden the event source if this keeps happening.',
      why: isAthletic
        ? 'Athletic prompts only use Brown Events and calendar fit; tasks, waiting items, dining, and focus are intentionally ignored.'
        : 'Event prompts use Brown Events first and only use Calendar to check fit.',
      recommendedAction: closestEvent?.url ? `Open ${closestEvent.url} to review the closest campus event.` : 'Refresh Brown Events or broaden the event source.',
      urgency: 2,
    }
  }

  const eventDate = formatEventDate(event)
  const locationText = event.location ? ` at ${event.location}` : ''
  const fitText = event.calendarFit?.status === 'conflict'
    ? ` It may conflict with ${event.calendarFit.conflicts.join(', ')}.`
    : ' It appears to fit the compact calendar snapshot.'
  const minutesUntilEvent = getMinutesUntil(event.start, parseDate(context.currentDate) ?? new Date())

  return {
    category: 'Campus',
    decisionLabel: 'Campus opportunity',
    title: `${isAthletic ? 'Athletic Event' : 'Event'}: ${truncateText(event.title, 48)}`,
    short: `${eventDate}${locationText}.`,
    details: `${event.title} is the best next ${isAthletic ? 'athletic ' : ''}event match in the current Brown Events context.${fitText}`,
    why: event.relevanceReasons?.length
      ? `Matched on ${event.relevanceReasons.join(', ')}.`
      : 'It is the strongest relevant upcoming event available in the compact source context.',
    recommendedAction: event.url ? `Open the event link and add it to your calendar: ${event.url}` : 'Add this event to your calendar if the time still works.',
    urgency: typeof minutesUntilEvent === 'number' && minutesUntilEvent <= 24 * 60 ? 3 : 2,
  }
}

function buildDiningFallback(context) {
  const meal = context.brownDining?.meals?.[0] ?? null
  const whoopMealContext = context.whoop?.workouts?.loggedToday
    ? 'WHOOP shows a workout already logged today, so the more substantial balanced option makes sense without setting a calorie target.'
    : context.whoop?.energy?.outputLabel === 'high output day' ||
        context.whoop?.energy?.planningLabels?.includes('high output day')
      ? 'WHOOP shows a high-output day, so a more substantial balanced option makes sense without setting a calorie target.'
      : ''

  if (!meal) {
    return {
      category: 'Food',
      decisionLabel: 'Food pick',
      title: 'No dining pick found',
      short: 'Signal did not find a matching dining option in the current Brown Dining snapshot.',
      details: `The prompt points to ${context.brownDining?.mealPreference ?? 'a meal'}, but no compact menu items were available for that meal.`,
      why: 'Dining prompts only use Brown Dining context unless the prompt asks about scheduling around food.',
      recommendedAction: 'Refresh Brown Dining or choose a primary dining hall manually.',
      urgency: 2,
    }
  }

  const items = meal.recommendedItems.length ? meal.recommendedItems.join(', ') : 'the strongest listed options'

  return {
    category: 'Food',
    decisionLabel: 'Food pick',
    title: `${meal.meal}: ${meal.diningHall}`,
    short: `${meal.diningHall} looks best for ${meal.meal.toLowerCase()}: ${items}.`,
    details: `Signal used Brown Dining menu fit for ${meal.meal.toLowerCase()} and avoided productivity advice because the prompt is about food. The best concrete pick is ${meal.diningHall}${meal.recommendedItems.length ? ` for ${items}` : ''}.`,
    why: [
      whoopMealContext,
      meal.proteinOptions.length
        ? `Protein/simple options found: ${meal.proteinOptions.join(', ')}.`
        : 'This was the highest-fit meal option in the compact dining context.',
    ].filter(Boolean).join(' '),
    recommendedAction: `Go to ${meal.diningHall}${meal.recommendedItems.length ? ` for ${items}` : ''}.`,
    urgency: 2,
  }
}

function buildWorkFallback(context) {
  const candidate = getFirstWorkCandidate(context)

  if (!candidate) {
    return {
      category: 'Projects',
      decisionLabel: 'Next best action',
      title: 'No active work item found',
      short: 'Signal did not find a non-waiting active work item in the relevant source context.',
      details: 'Waiting or blocked items are intentionally excluded from work recommendations. Refresh source data or ask specifically about follow-ups if you want waiting items reviewed.',
      why: 'Waiting On items are not active work and should not be scheduled into deep-work blocks.',
      recommendedAction: 'Refresh the All tab or ask what to follow up on.',
      urgency: 2,
    }
  }

  const isSchool = candidate.type === 'assignment' || candidate.type === 'topic'
  const title = candidate.title
  const readinessFlags = getManualReadinessFlags(context)
  const dateLabel = candidate.todoistDateMeaning ? 'Todoist date' : 'Due/review date'
  const dateUrgency = candidate.todoistDateMeaning ? 3 : 4

  if (readinessFlags.lowerCapacity) {
    return {
      category: isSchool ? 'School' : 'Projects',
      decisionLabel: 'Next best action',
      title: `Light version: ${truncateText(title, 43)}`,
      short: `Start with a smaller pass on ${title} instead of forcing a full deep-work block.`,
      details: candidate.nextStep
        ? `Use the current lower-capacity signal to shrink the first move: ${candidate.nextStep}. Stop after the first concrete handoff or checkpoint.`
        : 'Use the current lower-capacity signal to make this a short setup, review, or first-step block rather than a full push.',
      why: candidate.dueDate
        ? `${dateLabel}: ${candidate.dueDate}. Current state favors reduced scope, not avoidance.`
        : 'It was the first useful active item after filtering out waiting work, but current state favors reduced scope.',
      recommendedAction: candidate.nextStep
        ? `Do the smallest version of this next step: ${candidate.nextStep}`
        : `Spend 15 minutes defining the next action for ${title}.`,
      urgency: candidate.isOverdue && !candidate.todoistDateMeaning ? 5 : candidate.dueDate ? dateUrgency : 3,
    }
  }

  if (readinessFlags.strongFocus) {
    return {
      category: isSchool ? 'School' : 'Projects',
      decisionLabel: 'Use this block',
      title: `Protect focus for ${truncateText(title, 42)}`,
      short: `Use the good focus window for ${title} while the source context supports it.`,
      details: candidate.nextStep
        ? `The next step is: ${candidate.nextStep}. This is active work, not a waiting item, so it is worth protecting from smaller admin tasks.`
        : 'This is active work from Sheets, Todoist, or source cards. A stronger current state makes one clean focused block more useful than task switching.',
      why: candidate.dueDate ? `${dateLabel}: ${candidate.dueDate}.` : 'It was the first useful active item after filtering out waiting work.',
      recommendedAction: candidate.nextStep ? candidate.nextStep : `Spend one focused block on ${title}.`,
      urgency: candidate.isOverdue && !candidate.todoistDateMeaning ? 5 : candidate.dueDate ? dateUrgency : 3,
    }
  }

  return {
    category: isSchool ? 'School' : 'Projects',
    decisionLabel: 'Next best action',
    title: truncateText(title, 58),
    short: `Start with ${title} because it is the strongest active item in the relevant source context.`,
    details: candidate.nextStep
      ? `The next step is: ${candidate.nextStep}. This is active work, not a waiting item, so it can go into a focused block.`
      : 'This is active work from Sheets, Todoist, or source cards. Waiting items were excluded unless they were time-sensitive follow-ups.',
    why: candidate.dueDate ? `${dateLabel}: ${candidate.dueDate}.` : 'It was the first useful active item after filtering out waiting work.',
    recommendedAction: candidate.nextStep ? candidate.nextStep : `Spend one focused block on ${title}.`,
    urgency: candidate.isOverdue && !candidate.todoistDateMeaning ? 5 : candidate.dueDate ? dateUrgency : 3,
  }
}

function buildScheduleFallback(context) {
  const block = context.googleCalendar?.bestFreeBlock ?? context.googleCalendar?.freeBlocksToday?.[0] ?? null
  const candidate = context.googleSheets?.assignments?.[0] ?? context.googleSheets?.projects?.[0] ?? context.todoist?.tasks?.[0] ?? null

  return {
    category: 'Calendar',
    decisionLabel: 'Plan around this',
    title: block?.label ? `Use ${block.label}` : 'Use the clearest open block',
    short: block?.label
      ? `Use ${block.label}${candidate ? ` for ${candidate.title}` : ' for one defined task'}.`
      : 'Signal could not find a clear free block in the compact calendar context.',
    details: candidate
      ? `Schedule help uses Calendar first, then active tasks and deadlines. Put ${candidate.title} into the best available block; do not schedule Waiting On items as active work.`
      : 'The calendar context is available, but no active task or deadline was strong enough to anchor the block.',
    why: 'The prompt asked for scheduling help, so Calendar fit and active work are relevant.',
    recommendedAction: block?.label && candidate ? `Block ${block.label} for ${candidate.title}.` : 'Choose one task and place it in the next usable block.',
    urgency: candidate?.isOverdue ? 5 : 3,
  }
}

function buildFollowupFallback(context) {
  const followup = context.todoist?.waitingTasks?.[0] ?? context.googleSheets?.applications?.[0] ?? null

  if (!followup) {
    return {
      category: 'AI',
      decisionLabel: 'Waiting on',
      title: 'No follow-up item found',
      short: 'Signal did not find a waiting, blocked, or follow-up item in the relevant source context.',
      details: 'This prompt specifically allows waiting items, but none were present in the compact Todoist or Sheets context.',
      why: 'Waiting items are only used for follow-up prompts or time-sensitive follow-up exceptions.',
      recommendedAction: 'Refresh sources or ask a broader task question.',
      urgency: 2,
    }
  }

  return {
    category: 'AI',
    decisionLabel: 'Waiting on',
    title: truncateText(followup.title, 58),
    short: `Send one small follow-up or status check for ${followup.title}.`,
    details: 'This is a waiting or blocked item, so Signal is treating it as a follow-up action rather than deep work.',
    why: followup.dueDate ? `It has a relevant date: ${followup.dueDate}.` : 'The prompt specifically asked about follow-up/waiting work.',
    recommendedAction: `Send one check-status message for ${followup.title}, then move on.`,
    urgency: followup.isOverdue ? 4 : 3,
  }
}

function buildProjectFallback(context) {
  const project = context.googleSheets?.projects?.[0] ?? null

  if (!project) {
    return {
      category: 'Projects',
      decisionLabel: 'Project next step',
      title: 'No active project found',
      short: 'Signal did not find an active project in the compact Sheets context.',
      details: 'Project prompts prioritize active/in-progress Sheets projects with next step, deadline, priority, last work, and hours per week.',
      why: 'No matching project data was available.',
      recommendedAction: 'Refresh Google Sheets or add a project next step.',
      urgency: 2,
    }
  }

  return {
    category: 'Projects',
    decisionLabel: 'Project next step',
    title: truncateText(project.title, 58),
    short: project.nextStep ? `Next step: ${project.nextStep}` : `Make the next concrete move on ${project.title}.`,
    details: `Status: ${project.status || 'unknown'}. ${project.dueDate ? `Deadline: ${project.dueDate}. ` : ''}${project.notes || ''}`,
    why: project.lastWork ? `Last work recorded: ${project.lastWork}.` : 'This was the strongest project in the compact Sheets context.',
    recommendedAction: project.nextStep || `Define and complete the next step for ${project.title}.`,
    urgency: project.dueDate ? 3 : 2,
  }
}

function buildStudyFallback(context) {
  const item = context.googleSheets?.assignments?.[0] ?? context.googleSheets?.topics?.[0] ?? null

  if (!item) {
    return {
      category: 'School',
      decisionLabel: 'Review before it fades',
      title: 'No study item found',
      short: 'Signal did not find assignments due soon or topics ready for review.',
      details: 'Study prompts prioritize assignments, review dates, low understanding signals, and calendar blocks.',
      why: 'No relevant compact Sheets study context was available.',
      recommendedAction: 'Refresh Sheets or add a topic review date.',
      urgency: 2,
    }
  }

  return {
    category: 'School',
    decisionLabel: 'Review before it fades',
    title: truncateText(item.title, 58),
    short: item.course ? `Study ${item.title} for ${item.course}.` : `Study ${item.title}.`,
    details: item.notes || 'This study item came from assignments or topic review context.',
    why: item.dueDate ? `Relevant date: ${item.dueDate}.` : 'It was the strongest study/review item in the compact context.',
    recommendedAction: `Do one focused review pass on ${item.title}.`,
    urgency: item.dueDate ? 3 : 2,
  }
}

function buildGeneralFallback(context) {
  const card = context.visibleSourceCards?.[0] ?? null

  return {
    category: 'AI',
    decisionLabel: 'Insight',
    title: card ? truncateText(card.title, 58) : 'Ask Northline response',
    short: card
      ? `The most relevant available source signal is ${card.title}.`
      : 'Northline needs a more specific prompt or fresher source context to answer concretely.',
    details: card
      ? 'For a general prompt, Northline used only compact visible source evidence, weather, and focus rather than defaulting to schedule advice.'
      : `Prompt: "${context.promptText}". No relevant source context was strong enough for a specific recommendation.`,
    why: 'General questions should not be forced into work-block advice.',
    recommendedAction: card?.recommendedAction || 'Ask a more specific follow-up or refresh the source feed.',
    urgency: card ? Math.min(3, clampUrgency(card.urgency, 2)) : 2,
  }
}

function buildFallbackCopy(context) {
  if (context.intent === PROMPT_INTENTS.ATHLETIC_EVENT || context.intent === PROMPT_INTENTS.EVENT) {
    return buildEventFallback(context)
  }

  if (context.intent === PROMPT_INTENTS.DINING) {
    return buildDiningFallback(context)
  }

  if (context.intent === PROMPT_INTENTS.WHAT_TO_WORK_ON) {
    return buildWorkFallback(context)
  }

  if (context.intent === PROMPT_INTENTS.SCHEDULE) {
    return buildScheduleFallback(context)
  }

  if (context.intent === PROMPT_INTENTS.TASK_FOLLOWUP) {
    return buildFollowupFallback(context)
  }

  if (context.intent === PROMPT_INTENTS.PROJECT) {
    return buildProjectFallback(context)
  }

  if (context.intent === PROMPT_INTENTS.STUDY_REVIEW) {
    return buildStudyFallback(context)
  }

  return buildGeneralFallback(context)
}

function buildSourcesUsed(context) {
  const sources = ['User prompt']

  if (context.sourceGroups?.includes('Brown Events')) {
    sources.push('Brown Events')
  }

  if (context.sourceGroups?.includes('Brown Dining')) {
    sources.push('Brown Dining')
  }

  if (context.sourceGroups?.includes('Google Calendar')) {
    sources.push('Google Calendar')
  }

  if (context.sourceGroups?.includes('Google Sheets')) {
    sources.push('Google Sheets')
  }

  if (context.sourceGroups?.includes('Todoist')) {
    sources.push('Todoist')
  }

  if (context.sourceGroups?.includes('Focus')) {
    sources.push('Focus')
  }

  if (context.sourceGroups?.includes('Weather')) {
    sources.push('Weather')
  }

  if (context.sourceGroups?.includes('WHOOP')) {
    sources.push('WHOOP')
  }

  if (context.sourceGroups?.includes('Manual readiness')) {
    sources.push('Manual check-in')
  }

  if (context.sourceGroups?.includes('All tab source cards')) {
    sources.push('All tab source cards')
  }

  return [...new Set(sources)]
}

function normalizePromptCard(rawCard, context, mode = 'mock') {
  const fallbackCopy = buildFallbackCopy(context)
  const decisionLabel = truncateText(rawCard?.decisionLabel ?? rawCard?.label ?? fallbackCopy.decisionLabel, 48) || getFallbackDecisionLabel(context.intent)
  const title = truncateText(rawCard?.title ?? fallbackCopy.title, 72) || 'Ask Northline response'
  const summaryBullets = normalizeBulletList([rawCard?.summaryBullets, rawCard?.shortBullets].filter(Boolean), 2, 140)
  const detailsBullets = normalizeBulletList(
    [rawCard?.detailsBullets, rawCard?.detailBullets, Array.isArray(rawCard?.details) ? rawCard.details : null].filter(Boolean),
    4,
    180,
  )
  const whyBullets = normalizeBulletList(
    [rawCard?.whyBullets, rawCard?.reasonBullets, Array.isArray(rawCard?.why) ? rawCard.why : null].filter(Boolean),
    2,
    180,
  )
  const actionBullets = normalizeBulletList(
    [
      rawCard?.actionBullets,
      rawCard?.actions,
      rawCard?.recommendedActions,
      Array.isArray(rawCard?.recommendedAction) ? rawCard.recommendedAction : null,
      Array.isArray(rawCard?.action) ? rawCard.action : null,
      Array.isArray(rawCard?.actionLabel) ? rawCard.actionLabel : null,
    ].filter(Boolean),
    3,
    180,
  )
  const short =
    truncateText(rawCard?.short ?? rawCard?.summary ?? fallbackCopy.short, 220) ||
    summaryBullets[0] ||
    'Northline generated a prompt response.'
  const details =
    normalizeCardText(rawCard?.details ?? rawCard?.detail ?? rawCard?.description ?? fallbackCopy.details, 900) ||
    detailsBullets.join('\n') ||
    'No additional details were returned.'
  const recommendedAction =
    (!Array.isArray(rawCard?.recommendedAction) ? truncateText(rawCard?.recommendedAction, 220) : '') ||
    (!Array.isArray(rawCard?.action) ? truncateText(rawCard?.action, 220) : '') ||
    (!Array.isArray(rawCard?.actionLabel) ? truncateText(rawCard?.actionLabel, 220) : '') ||
    actionBullets[0] ||
    truncateText(fallbackCopy.recommendedAction, 220) ||
    'Review this insight.'
  const why =
    normalizeCardText(rawCard?.why ?? rawCard?.reason ?? fallbackCopy.why, 420) ||
    whyBullets.join('\n')

  return {
    id: rawCard?.id || `ask-signal-${context.intent}-${Date.now()}`,
    category: getCategoryForIntent(context.intent, rawCard?.category ?? fallbackCopy.category),
    decisionLabel,
    title,
    short,
    summary: short,
    details,
    detail: details,
    why,
    recommendedAction,
    summaryBullets,
    detailsBullets,
    whyBullets,
    actionBullets,
    urgency: clampUrgency(rawCard?.urgency, fallbackCopy.urgency ?? 3),
    source: 'Ask Signal',
    sourcesUsed: normalizeStringList(rawCard?.sourcesUsed, 8, 80).length
      ? normalizeStringList(rawCard.sourcesUsed, 8, 80)
      : buildSourcesUsed(context),
    estimatedTime: truncateText(rawCard?.estimatedTime, 40) || null,
    dueDate: truncateText(rawCard?.dueDate, 40) || null,
    createdAt: rawCard?.createdAt || new Date().toISOString(),
    tone: rawCard?.tone || (mode === 'live' ? 'AI generated' : 'Backend fallback'),
    sourceStatus:
      mode === 'live'
        ? `Backend-only OpenAI response (${context.intent})`
        : mode === 'fallback'
          ? `Backend fallback response (${context.intent})`
          : `Backend mock response (${context.intent})`,
    bullets: normalizeBulletList(rawCard?.bullets, 3, 100),
    actionLabel: !Array.isArray(rawCard?.actionLabel) && rawCard?.actionLabel ? rawCard.actionLabel : recommendedAction,
    promptText: context.promptText,
    promptIntent: context.intent,
    integrationMode: mode,
    mode,
    isUserGenerated: true,
  }
}

function buildMockSuggestion(context, mode = 'mock') {
  return normalizePromptCard(buildFallbackCopy(context), context, mode)
}

function extractOutputText(responseBody) {
  if (typeof responseBody.output_text === 'string' && responseBody.output_text) {
    return responseBody.output_text
  }

  if (Array.isArray(responseBody.output)) {
    const textParts = responseBody.output.flatMap((outputItem) =>
      Array.isArray(outputItem.content)
        ? outputItem.content
            .map((contentItem) => contentItem.text ?? contentItem.output_text ?? '')
            .filter(Boolean)
        : [],
    )

    if (textParts.length) {
      return textParts.join('\n')
    }
  }

  return ''
}

function parseJsonOutput(outputText) {
  const normalizedText = outputText.trim()

  try {
    return JSON.parse(normalizedText)
  } catch {
    const jsonMatch = normalizedText.match(/\{[\s\S]*\}/)

    if (!jsonMatch) {
      throw new Error('OpenAI response did not contain a JSON object')
    }

    return JSON.parse(jsonMatch[0])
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
  const error = new Error(`OpenAI Ask Signal request failed with ${summary.status}${detail}`)
  error.summary = summary
  return error
}

function getIntentInstructions(intent) {
  const shared = [
    `Detected prompt intent: ${intent}.`,
    'Answer the user prompt directly.',
    'Do not default to schedule advice unless the intent is schedule_help, what_to_work_on, project_help, or study_review.',
    'Use only source groups included in the compact context.',
    'Use aiPreferenceSummary to tune card selection, tone, specificity, event/dining selectivity, and task intensity. Do not mention the preference system. Prefer concrete, specific, non-generic recommendations. For events, recommend a varied and relevant mix based on source data and explicit interests; do not default to athletics.',
    'If relevant source data is empty, say so clearly.',
    'Do not invent events, menus, tasks, due dates, locations, URLs, or times.',
    'Produce one concise response card unless the prompt clearly asks for multiple options.',
    'Return valid JSON only with fields: id, category, decisionLabel, title, short, details, why, recommendedAction, urgency, source, sourcesUsed, createdAt.',
    'You may also include summaryBullets, detailsBullets, whyBullets, and actionBullets arrays for scan-friendly rendering.',
    'Use bullet arrays for multi-part answers; keep each bullet short, concrete, and non-nested.',
    'Prefer Summary 1-2 bullets, Why 1-2 bullets, and Action 1-3 bullets when useful.',
    'When using bullet arrays, keep details, why, and recommendedAction as concise fallback text; do not duplicate full bullets.',
    'For simple answers, 1-3 total bullets is enough.',
    'Keep why and action separate when useful. Avoid filler and generic motivational language.',
    'Do not repeat source context; give the conclusion and the next move.',
    'Set source to "Ask Signal".',
    'Do not title the card "New prompt".',
    'Do not merely repeat or save the prompt.',
    'Default urgency should be 2 or 3, not 4 or 5. Use higher urgency only for clear deadlines or same-day risk.',
    'Todoist dates are usually scheduled/planned/available-on/follow-up dates, not hard deadlines. Say scheduled, dated, planned, available on, or follow up on for Todoist unless the task text explicitly says deadline, due, submit, application, or another hard-deadline signal. Google Sheets deadlines remain real due dates/deadlines.',
    'Waiting items are not active work. Never say to schedule Waiting On items into a block or work on Waiting On.',
    'Waiting items may only be follow-up/check-status/archive actions when the intent is task_followup or the item is time-sensitive.',
    'WHOOP data is for productivity and training-readiness planning only. Do not provide medical advice, diagnose, make nutrition claims, or treat estimated calories as exact.',
    'Do not overrule hard deadlines purely because WHOOP readiness is low; use WHOOP only to adjust intensity, timing, and scope.',
    'When WHOOP is relevant, low readiness can favor lighter workout, admin, review, or avoiding a late spiral; high readiness can support harder workout or deep work if schedule allows.',
    'Use manualReadiness as the user subjective current state. When it conflicts with WHOOP, treat WHOOP as objective context and manualReadiness as how the user currently feels.',
    'Use manualReadiness to visibly adjust task difficulty, workout/recovery suggestions, dining timing, and schedule intensity when relevant. Low/scattered/tired/stressed should bias toward smaller concrete actions, admin/review, recovery buffers, and reduced scope. High/locked/strong/good can protect deeper work when sources allow. Do not mention the check-in unless it directly explains a recommendation.',
    'If WHOOP workouts.loggedToday is true, do not recommend another normal workout by default. Suggest recovery, mobility, walking, stretching, or no extra workout unless the user explicitly asks for more training.',
    'If WHOOP energy output is high or a workout is already logged today, dining advice may favor more substantial balanced, protein-forward meals in general practical terms. Do not prescribe exact calorie intake.',
  ]

  if (intent === PROMPT_INTENTS.ATHLETIC_EVENT) {
    shared.push(
      'Prioritize Brown Events athletics/sports context. Calendar is only for conflict/fit.',
      'Do not use Todoist, Sheets, Dining, Focus, WHOOP, or waiting items.',
      'If no athletic event exists, title the card "No athletic event found" and optionally mention the closest campus event.',
      'Athletic event titles should look like "Athletic Event: [event name]" when an event is found.',
    )
  } else if (intent === PROMPT_INTENTS.EVENT) {
    shared.push(
      'Prioritize Brown Events and relevance reasons. Calendar is only for conflict/fit.',
      'Do not recommend work blocks unless no event data exists and the prompt asks what to do instead.',
    )
  } else if (intent === PROMPT_INTENTS.DINING) {
    shared.push(
      'Prioritize Brown Dining. Include concrete dining halls and items.',
      'Dining bullets should look like "Ratty: grilled chicken, rice, vegetables" or "Andrews: noodle bowl, fruit".',
      'Use WHOOP workout and energy context when available to choose the more substantial balanced option, but do not calculate or prescribe calories.',
      'Do not explain productivity unless directly relevant to the prompt.',
    )
  } else if (intent === PROMPT_INTENTS.WHAT_TO_WORK_ON) {
    shared.push(
      'Prioritize active Sheets assignments/admin/projects, actionable Todoist tasks, Calendar usable blocks, and Focus.',
      'Exclude ordinary waiting items entirely.',
      'Action bullets should name the work block, starting step, and stopping point when context supports it.',
    )
  } else if (intent === PROMPT_INTENTS.SCHEDULE) {
    shared.push(
      'Use schedule bullets like "Main constraint: X", "Best work block: Y", and "Keep Z flexible".',
    )
  } else if (intent === PROMPT_INTENTS.TASK_FOLLOWUP) {
    shared.push(
      'Only recommend small follow-up/check-status/archive actions for waiting items.',
      'Do not describe waiting items as deep work or active work.',
    )
  } else if (intent === PROMPT_INTENTS.PROJECT) {
    shared.push('Prioritize active/in-progress Google Sheets projects, next step, deadline, priority, last work, and hours per week.')
  } else if (intent === PROMPT_INTENTS.STUDY_REVIEW) {
    shared.push('Prioritize assignments due soon and topics due for review or low understanding.')
  }

  return shared.join(' ')
}

function buildOpenAiRequestBody(context, options) {
  const requestBody = {
    model: options.model,
    instructions: getIntentInstructions(context.intent),
    input: [
      {
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: JSON.stringify(context),
          },
        ],
      },
    ],
    max_output_tokens: 900,
  }

  if (options.includeReasoning) {
    requestBody.reasoning = {
      effort: options.reasoningLevel,
    }
  }

  return requestBody
}

async function requestOpenAiSuggestion(context, options) {
  console.log('Ask Signal OpenAI request config', {
    model: options.model,
    reasoningLevel: options.includeReasoning ? options.reasoningLevel : null,
    hasReasoning: options.includeReasoning,
    intent: context.intent,
  })

  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify(buildOpenAiRequestBody(context, options)),
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw buildOpenAiRequestError(summarizeOpenAiError(response.status, errorText))
  }

  const responseBody = await response.json()
  const outputText = extractOutputText(responseBody)

  if (!outputText) {
    throw new Error('OpenAI Ask Signal response did not contain text output')
  }

  const parsedOutput = parseJsonOutput(outputText)
  const rawCard = parsedOutput.card && typeof parsedOutput.card === 'object'
    ? parsedOutput.card
    : parsedOutput

  return normalizePromptCard(rawCard, context, 'live')
}

async function generateLiveSuggestion(context) {
  const config = getAskSignalModelConfig()

  try {
    return await requestOpenAiSuggestion(context, {
      ...config,
      includeReasoning: true,
    })
  } catch (error) {
    const summary = error?.summary

    if (summary && isReasoningCompatibilityError(summary)) {
      console.warn('Ask Signal model rejected reasoning parameters; retrying without reasoning', {
        model: config.model,
        intent: context.intent,
        status: summary.status,
        param: summary.param,
      })

      return requestOpenAiSuggestion(context, {
        ...config,
        includeReasoning: false,
      })
    }

    throw error
  }
}

function logPromptRequest(context, hasApiKey) {
  const config = getAskSignalModelConfig()

  console.log('Ask Signal prompt request', {
    intent: context.intent,
    sourceGroups: context.sourceGroups,
    sourceCounts: context.sourceCounts,
    noApiKey: !hasApiKey,
    selectedModel: config.model,
    reasoningLevel: config.reasoningLevel,
  })
}

export async function generateAiSuggestion(rawContext = {}) {
  const context = buildCompactPromptContext(rawContext)
  const hasApiKey = Boolean(process.env.OPENAI_API_KEY)

  logPromptRequest(context, hasApiKey)

  if (!hasApiKey) {
    return buildMockSuggestion(context, 'mock')
  }

  try {
    return await generateLiveSuggestion(context)
  } catch (error) {
    console.error('OpenAI Ask Signal request failed', {
      intent: context.intent,
      error: error instanceof Error ? truncateForError(error.message) : 'Unknown OpenAI error',
    })

    return buildMockSuggestion(context, 'fallback')
  }
}

export const askSignalIntents = PROMPT_INTENTS
export { detectPromptIntent, buildCompactPromptContext, getAskSignalModelConfig }
