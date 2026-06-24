const AI_INSIGHT_HISTORY_MAX_PATTERNS = 5
const AI_INSIGHT_EXAM_TOPIC_LIMIT = 5
const AI_INSIGHT_WEATHER_LIMIT = 3
const AI_INSIGHT_CARD_LIMIT = 1
const AI_INSIGHT_INLINE_NORMAL_LIMIT = 4
const AI_INSIGHT_INLINE_MAX_LIMIT = 5
export const AI_AUTO_REFRESH_COOLDOWN_MS = 30 * 60 * 1000
const VOLATILE_HASH_KEYS = new Set([
  'updatedAt',
  'createdAt',
  'syncedAt',
  'lastSyncedAt',
  'fetchedAt',
  'generatedAt',
  'refreshedAt',
  'lastSuccessfulRefreshAt',
  'lastSuccessfulSnapshotAt',
  'lastRefreshAttemptAt',
  'tokenFileModifiedAt',
  'cacheAgeMinutes',
  'aiInsight',
  'aiSuggestedMove',
  'aiReason',
  'aiCleanupSuggestion',
  'aiPriorityHint',
  'aiSuppressionSuggestion',
  'aiEnhancements',
  'aiProcessed',
  'aiGenerated',
  'aiKind',
  'aiSection',
  'semanticHash',
  'freshnessLabel',
  'cacheHit',
  'lastSeenAt',
  'lastProgressChangeAt',
  'lastSnoozedAt',
  'lastDismissedAt',
  'lastCompletedAt',
  'sourceStatus',
  'sourceMetadata',
  'diagnostics',
  'diagnostic',
  'runtimeDiagnostic',
  'scheduleContextDebug',
  'calendarRuntimeDiagnostic',
  'calendarEventDisplayDiagnostic',
  'weatherDiagnostic',
  'healthDiagnostic',
  'localTime',
  'inputPreview',
])
const ACTIONABLE_AI_TEXT_PATTERN =
  /\b(first|next|then|before|after|defer|ignore|archive|date|protect|pick|start|clear|finish|update|pause|choose|move|wait|follow|cleanup|tradeoff|risk|risky|old enough|best use|weak link|real block|not deep|noisy|noise)\b/i

const AI_NATIVE_ENHANCEMENT_TYPES = [
  'subtitleAddOn',
  'nativeNextAction',
  'nativeTimingHint',
  'nativeCleanupHint',
  'scheduleBlockPlan',
  'lookAheadDayPlan',
  'eventFitLabel',
  'weatherImpactLabel',
  'whoopPlanningLabel',
  'fallbackSuggestion',
]

const GENERIC_AI_LABEL_PHRASES = [
  'best use: focused progress',
  'best use: deep work block',
  'choose one focused task',
  'deep work block',
  'focused progress',
  'focus on your tasks',
  'protect the block',
  'protect this block',
  'review suggestion',
  'review the suggestion',
  'review your schedule',
  'small task or status update',
  'stay productive',
  'structured plan',
  'use your time efficiently',
  'waiting on reply',
]

const AI_CARD_TYPE_LABELS = {
  daily_brief: 'AI Brief',
  plan: 'AI Plan',
  pattern: 'AI Pattern',
  tradeoff: 'AI Tradeoff',
  cleanup: 'AI Cleanup',
  ignore: 'AI Insight',
  warning: 'AI Warning',
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function compactText(value, maxLength = 180) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()

  if (!text || text.length <= maxLength) {
    return text
  }

  return `${text.slice(0, maxLength - 3).trimEnd()}...`
}

function compactPlanningText(value, maxLength = 180) {
  const text = String(value ?? '')
    .replace(/\b\d+\s*h(?:ours?)?\s+\d+\s*m(?:in(?:ute)?s?)?\s+left\b/gi, 'time remains')
    .replace(/\b\d+\s*(?:min|mins|minute|minutes)\s+left\b/gi, 'time remains')
    .replace(/\b\d+\s*(?:min|mins|minute|minutes)\s+usable\b/gi, 'usable block')
    .replace(/\b\d+\s*(?:sec|secs|second|seconds)\s+left\b/gi, 'time remains')
    .replace(/\b(?:updated|refreshed)\s+(?:just now|\d+\s+\w+\s+ago|at\s+\d{1,2}:\d{2}\s*(?:am|pm)?)\b/gi, '')
    .replace(/\b(?:source|sources)\s+refreshed\s+[^.;|]+/gi, '')
    .replace(/\s*[\u00b7|]\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  return compactText(text, maxLength)
}

function compactAiSentence(value, maxLength = 120) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()

  if (!text || text.length <= maxLength) {
    return text
  }

  const sentenceMatches = [...text.matchAll(/[.!?](?=\s|$)/g)]
    .map((match) => match.index)
    .filter((index) => index >= 70 && index < maxLength)
  const sentenceEnd = sentenceMatches.length ? sentenceMatches[sentenceMatches.length - 1] : -1

  if (sentenceEnd >= 0) {
    return text.slice(0, sentenceEnd + 1).trim()
  }

  const cutAt = Math.max(60, text.lastIndexOf(' ', maxLength - 1))
  const clipped = text
    .slice(0, cutAt)
    .replace(/[\s,;:\u2013\u2014-]+$/g, '')
    .trim()

  return clipped ? `${clipped}.` : text.slice(0, maxLength).trim()
}

function normalizeKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/&amp;/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }

  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
    .join(',')}}`
}

export function createStableHash(value) {
  const text = typeof value === 'string' ? value : stableStringify(value)
  let hash = 0x811c9dc5

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }

  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function stripVolatileFields(value) {
  if (Array.isArray(value)) {
    const strippedItems = value.map(stripVolatileFields)

    if (strippedItems.every((item) => isPlainObject(item) && (item.id || item.title || item.start))) {
      return strippedItems.sort((left, right) =>
        String(left.id ?? left.title ?? left.start ?? '').localeCompare(String(right.id ?? right.title ?? right.start ?? '')),
      )
    }

    return strippedItems
  }

  if (!isPlainObject(value)) {
    return value
  }

  return Object.keys(value)
    .sort()
    .reduce((nextValue, key) => {
      if (VOLATILE_HASH_KEYS.has(key)) {
        return nextValue
      }

      const nestedValue = stripVolatileFields(value[key])

      if (nestedValue !== undefined) {
        nextValue[key] = nestedValue
      }

      return nextValue
    }, {})
}

export function createSemanticHash(input) {
  return createStableHash(stripVolatileFields(input))
}

export function collectVolatileFieldPaths(value, path = '') {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectVolatileFieldPaths(item, `${path}[${index}]`))
  }

  if (!isPlainObject(value)) {
    return []
  }

  return Object.entries(value).flatMap(([key, nestedValue]) => {
    const nextPath = path ? `${path}.${key}` : key
    const ownPath = VOLATILE_HASH_KEYS.has(key) ? [nextPath] : []

    return [...ownPath, ...collectVolatileFieldPaths(nestedValue, nextPath)]
  })
}

export function createContentHash(value) {
  return createStableHash(stripVolatileFields(value))
}

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function getLocalTimeLabel(date = new Date()) {
  const hour = date.getHours()

  if (hour < 5) {
    return 'late_night'
  }

  if (hour < 12) {
    return 'morning'
  }

  if (hour < 17) {
    return 'afternoon'
  }

  if (hour < 22) {
    return 'evening'
  }

  return 'late_night'
}

function getCardType(card) {
  return String(card?.cardType ?? card?.category ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_')
}

function getCardSearchText(card) {
  return [
    card?.title,
    card?.summary,
    card?.detail,
    card?.decisionLabel,
    card?.category,
    card?.source,
    card?.sourcePayload?.status,
    card?.sourcePayload?.state,
  ].filter(Boolean).join(' ').toLowerCase()
}

function getDaysUntilDate(value, now = new Date()) {
  const date = value ? new Date(value) : null

  if (!date || Number.isNaN(date.getTime())) {
    return null
  }

  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()

  return Math.ceil((startOfTarget - startOfToday) / 86400000)
}

function isCompletedCard(card) {
  return /\b(completed|complete|done|submitted|graded|cancelled|canceled|archived)\b/i.test(getCardSearchText(card))
}

function getCardSection(card) {
  const explicitSection = String(card?.sourcePayload?.aiSection ?? card?.notificationSection ?? '').trim()

  if (explicitSection) {
    return explicitSection
  }

  const type = getCardType(card)
  const searchText = [
    card?.title,
    card?.summary,
    card?.short,
    card?.decisionLabel,
    card?.category,
    card?.source,
    card?.sourcePayload?.scheduleKind,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  const dueDate = card?.dueDate ? new Date(card.dueDate) : null
  const daysUntil = dueDate && !Number.isNaN(dueDate.getTime())
    ? Math.ceil((new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime() - new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime()) / 86400000)
    : null

  if (
    type === 'today_schedule' ||
    type === 'focus_block' ||
    searchText.includes('overdue') ||
    (daysUntil !== null && daysUntil <= 1) ||
    Number(card?.urgency) >= 4
  ) {
    return 'Active'
  }

  if (
    type === 'lookahead_schedule' ||
    searchText.includes('waiting') ||
    searchText.includes('stale') ||
    searchText.includes('needs review') ||
    searchText.includes('failed to load') ||
    searchText.includes('conflict')
  ) {
    return 'Needs Review'
  }

  return 'Context'
}

function getDetailItems(card, titlePattern) {
  const section = Array.isArray(card?.detailSections)
    ? card.detailSections.find((candidate) => titlePattern.test(String(candidate?.title ?? '').trim()))
    : null

  return Array.isArray(section?.items)
    ? section.items.map((item) => compactText(item, 140)).filter(Boolean)
    : []
}

function summarizeCard(card, section = getCardSection(card)) {
  const statusItems = getDetailItems(card, /^(status|when|state)$/i)
  const nextItems = getDetailItems(card, /^(next step|next move|suggested action|action)$/i)
  const whyItems = getDetailItems(card, /^(why shown|why flagged|why)$/i)
  const estimateItems = getDetailItems(card, /^(estimate|estimated time|time)$/i)
  const priorityItems = getDetailItems(card, /^(priority|urgency)$/i)
  const cardType = getCardType(card)
  const scheduleLikeCard =
    cardType === 'today_schedule' ||
    cardType === 'focus_block' ||
    cardType === 'lookahead_schedule' ||
    Boolean(card?.sourcePayload?.scheduleCandidateBlock)

  return {
    id: String(card?.id ?? ''),
    title: compactPlanningText(card?.title, 100),
    type: cardType || compactPlanningText(card?.category, 40),
    section,
    source: compactPlanningText(card?.source, 60),
    sourceSummary: compactPlanningText(card?.summary || card?.short || card?.detail, 180),
    status: compactPlanningText(statusItems[0] || card?.decisionLabel || card?.summary || card?.short, 140),
    dueDate: scheduleLikeCard ? null : card?.dueDate ?? null,
    practicalDueDate: card?.sourcePayload?.practicalDueDate ?? card?.practicalDueDate ?? null,
    exactDueDateTime: card?.sourcePayload?.exactDueDateTime ?? card?.sourcePayload?.dueDateTime ?? null,
    priority: compactPlanningText(priorityItems[0] || card?.priority || card?.sourcePayload?.priority, 60),
    estimate: compactPlanningText(estimateItems[0] || card?.estimatedTime || card?.sourcePayload?.estimate, 80),
    urgency: Number.isFinite(Number(card?.urgency)) ? Number(card.urgency) : null,
    nextAction: compactPlanningText(nextItems[0] || card?.recommendedAction || card?.actionLabel, 140),
    reasonShown: compactPlanningText(whyItems[0] || card?.inclusionReason, 140),
    availableActions: Array.isArray(card?.actions)
      ? card.actions.map((action) => compactPlanningText(action?.label || action?.title || action, 80)).filter(Boolean).slice(0, 4)
      : [],
  }
}

function isAiGeneratedOrEnrichedCard(card) {
  return Boolean(
    card?.sourcePayload?.aiGenerated ||
      card?.aiEnhancements ||
      card?.aiInsight ||
      card?.aiSuggestedMove ||
      card?.aiCleanupSuggestion ||
      card?.aiPriorityHint ||
      card?.aiSuppressionSuggestion ||
      String(card?.source ?? '').toLowerCase().includes('ai insight') ||
      String(card?.category ?? '').toLowerCase() === 'ai',
  )
}

function getScheduleContextFromCards(cards, preferredCard = null) {
  if (preferredCard?.sourcePayload?.scheduleContext) {
    return preferredCard.sourcePayload.scheduleContext
  }

  return (Array.isArray(cards) ? cards : [])
    .map((card) => card?.sourcePayload?.scheduleContext)
    .find((context) => context?.today || context?.lookahead) ?? {}
}

function getLookAheadSummary(cards) {
  const card = cards.find((candidate) => getCardType(candidate) === 'lookahead_schedule')

  if (!card) {
    return null
  }

  const scheduleContext = getScheduleContextFromCards(cards, card)
  const days = Array.isArray(scheduleContext.lookahead?.days)
    ? scheduleContext.lookahead.days.slice(0, 7).map((day) => ({
        date: day.date ?? null,
        label: compactText(day.label || day.date, 40),
        workload: compactText(day.workloadLevel, 40),
        events: Array.isArray(day.calendarEvents) ? day.calendarEvents.length : 0,
        assignments: Array.isArray(day.assignmentsDue) ? day.assignmentsDue.length : Array.isArray(day.assignments) ? day.assignments.length : 0,
        exams: Array.isArray(day.exams) ? day.exams.length : 0,
        admin: Array.isArray(day.adminDeadlines) ? day.adminDeadlines.length : 0,
        items: [
          ...(Array.isArray(day.calendarEvents) ? day.calendarEvents.map((event) => compactPlanningText(event.title, 70)) : []),
          ...(Array.isArray(day.assignmentsDue) ? day.assignmentsDue.map((item) => compactPlanningText(item.title, 70)) : []),
          ...(Array.isArray(day.assignments) ? day.assignments.map((item) => compactPlanningText(item.title, 70)) : []),
          ...(Array.isArray(day.exams) ? day.exams.map((item) => compactPlanningText(item.title, 70)) : []),
          ...(Array.isArray(day.adminDeadlines) ? day.adminDeadlines.map((item) => compactPlanningText(item.title, 70)) : []),
          ...(Array.isArray(day.todoistTasks) ? day.todoistTasks.map((item) => compactPlanningText(item.title, 70)) : []),
        ].filter(Boolean).slice(0, 5),
      }))
    : []
  const brownEvents = (Array.isArray(cards) ? cards : [])
    .filter((candidate) => getCardType(candidate) === 'brown_event')
    .map((candidate) => ({
      ...summarizeCard(candidate, getCardSection(candidate)),
      daysUntil: getDaysUntilDate(candidate.dueDate ?? candidate.sourcePayload?.start),
      when: compactPlanningText(candidate.summary, 90),
    }))
    .filter((event) => Number.isFinite(event.daysUntil) && event.daysUntil >= 1 && event.daysUntil <= 7)
    .slice(0, 5)
  const futureEventsConsidered = days.reduce((total, day) => total + Number(day.events || 0), 0)
  const deadlinesConsidered = days.reduce(
    (total, day) => total + Number(day.assignments || 0) + Number(day.admin || 0),
    0,
  )
  const examsConsidered = days.reduce((total, day) => total + Number(day.exams || 0), 0)

  return {
    ...summarizeCard(card, 'Needs Review'),
    days: days.filter(Boolean).slice(0, 7),
    futureEventsConsidered,
    brownEventsConsidered: brownEvents.length,
    deadlinesConsidered,
    examsConsidered,
    brownEvents,
  }
}

function getTodayScheduleSummary(cards) {
  const card = cards.find((candidate) => getCardType(candidate) === 'today_schedule')

  if (!card) {
    return null
  }

  const scheduleSummary = card.sourcePayload?.todayScheduleSummary ?? {}
  const scheduleContext = getScheduleContextFromCards(cards, card)
  const today = scheduleContext.today ?? {}
  const openBlocks = Array.isArray(today.openBlocks) ? today.openBlocks : []

  return {
    ...summarizeCard(card, 'Active'),
    eventCount: scheduleSummary.eventCount ?? null,
    usableBlockCount: scheduleSummary.usableBlockCount ?? null,
    workloadLevel: scheduleSummary.workloadLevel ?? null,
    workBlocks: openBlocks.slice(0, 4).map((block) => ({
      id: String(block.id ?? ''),
      localRange: compactPlanningText(block.localRange, 80),
      durationMinutes: Number.isFinite(Number(block.durationMinutes)) ? Number(block.durationMinutes) : null,
      status: compactPlanningText(block.status, 30),
      deterministicUse: compactPlanningText(block.recommendedUse, 80),
      isBeforeSleepCutoff: block.isBeforeSleepCutoff !== false,
      overlapsMeal: Boolean(block.overlapsMeal),
    })).filter((block) => block.id || block.localRange),
    events: Array.isArray(today.fixedEvents)
      ? today.fixedEvents.slice(0, 4).map((event) => ({
          title: compactPlanningText(event.title, 80),
          localRange: compactPlanningText(event.localRange || [event.startLocal, event.endLocal].filter(Boolean).join('-'), 60),
        }))
      : [],
    alsoToday: [
      ...(Array.isArray(today.deadlines) ? today.deadlines.map((item) => compactPlanningText(`${item.title} ${item.timing ?? ''}`, 90)) : []),
      ...(Array.isArray(today.exams) ? today.exams.map((item) => compactPlanningText(`${item.title} ${item.timing ?? ''}`, 90)) : []),
      ...(Array.isArray(today.todoistDueToday) ? today.todoistDueToday.map((item) => compactPlanningText(`${item.title} ${item.timing ?? ''}`, 90)) : []),
      ...(Array.isArray(today.mealWindows) ? today.mealWindows.map((meal) => compactPlanningText(`${meal.label}: ${meal.localRange}`, 90)) : []),
    ].filter(Boolean).slice(0, 8),
  }
}

function getFocusBlocks(cards) {
  return cards
    .filter((card) => getCardType(card) === 'focus_block' || card.sourcePayload?.scheduleCandidateBlock)
    .slice(0, 4)
    .map((card) => {
      const block = card.sourcePayload?.scheduleCandidateBlock ?? {}

      return {
        id: String(card.id ?? ''),
        title: compactPlanningText(card.title, 90),
        parentBlockId: String(block.id ?? ''),
        start: block.start ?? null,
        end: block.end ?? null,
        durationMinutes: Number.isFinite(Number(block.durationMinutes)) ? Number(block.durationMinutes) : null,
        localRange: compactPlanningText(block.localRange, 80),
        suggestedUse: compactPlanningText(card.sourcePayload?.scheduleFocusUse || block.suggestedUse || card.summary, 120),
      }
    })
}

function getWeatherImpacts(cards, weather) {
  const impacts = [
    ...(Array.isArray(weather?.impacts?.today) ? weather.impacts.today : []),
    ...(Array.isArray(weather?.impacts?.next24Hours) ? weather.impacts.next24Hours : []),
    ...(Array.isArray(weather?.impacts?.next7Days) ? weather.impacts.next7Days : []),
    ...cards
      .filter((card) => getCardType(card) === 'weather')
      .flatMap((card) => [
        card.summary,
        card.sourcePayload?.scheduleImpactSummary,
        ...(Array.isArray(card.sourcePayload?.impacts?.today) ? card.sourcePayload.impacts.today : []),
      ]),
  ]
    .map((impact) => compactPlanningText(impact, 120))
    .filter(Boolean)

  return [...new Set(impacts)].slice(0, AI_INSIGHT_WEATHER_LIMIT)
}

function getExamTopicReadiness(cards) {
  return cards
    .filter((card) => getCardType(card) === 'exam')
    .flatMap((card) => {
      const topics = Array.isArray(card.sourcePayload?.topicMatches)
        ? card.sourcePayload.topicMatches
        : []

      return topics.map((topic) => ({
        examCardId: card.id,
        examTitle: compactText(card.title, 80),
        topic: compactText(topic.title || topic.name, 80),
        matched: topic.matched !== false,
        status: compactText(topic.status, 50),
        level: compactText(topic.level || topic.rawMasteryOrUnderstanding, 50),
        masteryPercent: topic.masteryPercent ?? null,
        studyBy: topic.studyBy ?? null,
      }))
    })
    .filter((topic) => topic.topic)
    .slice(0, AI_INSIGHT_EXAM_TOPIC_LIMIT)
}

function getOverdueItems(cards, now = new Date()) {
  return cards
    .filter((card) => {
      const type = getCardType(card)
      const daysUntil = getDaysUntilDate(card?.dueDate ?? card?.sourcePayload?.dueDate, now)
      const searchText = getCardSearchText(card)

      return !isCompletedCard(card) &&
        (
          searchText.includes('overdue') ||
          (daysUntil !== null && daysUntil < 0)
        ) &&
        /\b(assignment|project|task|quiz|exam|deadline|todo|application)\b/.test(`${type} ${searchText}`)
    })
    .slice(0, 6)
    .map((card) => ({
      ...summarizeCard(card, getCardSection(card)),
      daysOverdue: Math.abs(getDaysUntilDate(card?.dueDate ?? card?.sourcePayload?.dueDate, now) ?? 0),
    }))
}

function getPassedButIncompleteExams(cards, now = new Date()) {
  return cards
    .filter((card) => {
      const type = getCardType(card)
      const searchText = getCardSearchText(card)
      const daysUntil = getDaysUntilDate(card?.dueDate ?? card?.sourcePayload?.examDate ?? card?.sourcePayload?.date, now)

      return !isCompletedCard(card) &&
        daysUntil !== null &&
        daysUntil < 0 &&
        /\b(exam|quiz|test)\b/.test(`${type} ${searchText}`)
    })
    .slice(0, 4)
    .map((card) => ({
      ...summarizeCard(card, 'Needs Review'),
      daysSinceDate: Math.abs(getDaysUntilDate(card?.dueDate ?? card?.sourcePayload?.examDate ?? card?.sourcePayload?.date, now) ?? 0),
      cleanupReason: 'date has passed but status is not completed',
    }))
}

function getWaitingSummary(cards) {
  const waitingCards = cards.filter((card) =>
    /\b(waiting|blocked|follow up|follow-up)\b/i.test(`${card.title ?? ''} ${card.summary ?? ''} ${card.detail ?? ''}`),
  )

  if (!waitingCards.length) {
    return null
  }

  return {
    count: waitingCards.length,
    oldestWaitingAgeDays: waitingCards
      .map((card) => Number(card.sourcePayload?.oldestWaitingAgeDays))
      .filter((value) => Number.isFinite(value))
      .sort((left, right) => right - left)[0] ?? null,
    items: waitingCards.slice(0, 4).map((card) => ({
      ...summarizeCard(card, getCardSection(card)),
      waitingAgeDays: Number.isFinite(Number(card.sourcePayload?.oldestWaitingAgeDays))
        ? Number(card.sourcePayload.oldestWaitingAgeDays)
        : Number.isFinite(Number(card.sourcePayload?.waitingAgeDays))
          ? Number(card.sourcePayload.waitingAgeDays)
          : null,
    })),
  }
}

function getStaleWaitingItems(waitingSummary) {
  return (waitingSummary?.items ?? [])
    .filter((item) => Number(item.waitingAgeDays) >= 14)
    .slice(0, 4)
}

function getHealthContext(whoopState, cards) {
  const whoopCard = cards.find((card) => getCardType(card) === 'health')
  const payload = whoopCard?.sourcePayload ?? {}
  const healthDiagnostic = payload.healthDiagnostic ?? {}
  const whoopStatus = whoopState?.status ?? whoopState?.mode ?? ''
  const status = whoopState?.reauthRequired
    ? 'reauthRequired'
    : whoopStatus === 'live'
      ? 'live'
      : whoopStatus
        ? 'stale'
        : whoopCard
          ? 'live'
          : 'unavailable'

  return {
    status,
    reauthRequired: Boolean(whoopState?.reauthRequired),
    connected: Boolean(whoopState?.connected),
    lastSyncedAt: whoopState?.lastSyncedAt ?? whoopState?.syncedAt ?? null,
    workoutToday: Boolean(
      healthDiagnostic.workoutToday ??
        payload.workoutTrustDiagnostic?.workoutTodayDerivedFromExplicitWorkout ??
        whoopState?.workouts?.latestWorkoutToday,
    ),
    recoveryBand: compactText(
      healthDiagnostic.recoveryBand ||
        whoopState?.recovery?.statusLabel ||
        whoopState?.readiness?.label,
      60,
    ),
    strainBand: compactText(healthDiagnostic.strainBand || whoopState?.strain?.statusLabel, 60),
    sleep: compactText(whoopState?.sleep?.statusLabel || payload.sleep?.statusLabel, 80),
    latestWorkout: compactText(
      whoopState?.workouts?.latestWorkoutToday?.sportName ||
        whoopState?.workouts?.latestWorkoutToday?.type ||
        payload.workouts?.latestWorkoutToday?.sportName,
      80,
    ),
    trustNote: status === 'live'
      ? 'WHOOP data is live planning context.'
      : status === 'reauthRequired'
        ? 'WHOOP requires reconnect; do not treat cached recovery/strain as current.'
        : 'WHOOP is not live; only mention staleness if relevant.',
  }
}

function getCardHistoryPatterns(historySummaries) {
  return (Array.isArray(historySummaries) ? historySummaries : [])
    .map((summary) => compactText(summary, 180))
    .filter(Boolean)
    .slice(0, AI_INSIGHT_HISTORY_MAX_PATTERNS)
}

function createExcludedReasonSamples(cards, includedIds) {
  return cards
    .filter((card) => !includedIds.has(String(card.id ?? '')))
    .slice(0, 8)
    .map((card) => ({
      id: String(card.id ?? ''),
      title: compactText(card.title, 80),
      reason: getCardSection(card) === 'Context'
        ? 'context card after compact limit'
        : 'lower priority after compact limit',
    }))
}

export function buildAIInsightInput({
  cards,
  now = new Date(),
  whoopState = null,
  weather = null,
  cardHistorySummaries = [],
  userPreferences = '',
} = {}) {
  const safeCards = (Array.isArray(cards) ? cards : []).filter((card) => !isAiGeneratedOrEnrichedCard(card))
  const sectionedCards = safeCards.map((card) => ({
    card,
    section: getCardSection(card),
  }))
  const activeCards = sectionedCards
    .filter((entry) => entry.section === 'Active')
    .map((entry) => summarizeCard(entry.card, entry.section))
    .slice(0, 8)
  const needsReviewCards = sectionedCards
    .filter((entry) => entry.section === 'Needs Review')
    .map((entry) => summarizeCard(entry.card, entry.section))
    .slice(0, 7)
  const usedCardIds = new Set([...activeCards, ...needsReviewCards].map((card) => card.id))
  const lookAhead = getLookAheadSummary(safeCards)
  const todaySchedule = getTodayScheduleSummary(safeCards)
  const mandatoryInsightTargets = [
    todaySchedule
      ? {
          id: todaySchedule.id,
          title: todaySchedule.title,
          type: 'today_schedule',
          requirement: 'If usable work blocks exist, include concrete source-backed scheduleBlockPlans, preferably split into subBlocks. Do not use generic work labels.',
        }
      : null,
    lookAhead
      ? {
          id: lookAhead.id,
          title: lookAhead.title,
          type: 'lookahead_schedule',
          requirement: 'Focus on future days/events/deadlines/Brown events/workload. Do not repeat Today Schedule or add a Today row.',
        }
      : null,
  ].filter(Boolean)
  const focusBlocks = getFocusBlocks(safeCards)
  const healthContext = getHealthContext(whoopState, safeCards)
  const weatherImpacts = getWeatherImpacts(safeCards, weather)
  const examTopicReadiness = getExamTopicReadiness(safeCards)
  const waitingSummary = getWaitingSummary(safeCards)
  const staleWaitingItems = getStaleWaitingItems(waitingSummary)
  const overdueItems = getOverdueItems(safeCards, now)
  const passedButIncompleteExams = getPassedButIncompleteExams(safeCards, now)
  const highPressureSignalCount = [
    activeCards.length >= 6,
    needsReviewCards.length >= 5,
    overdueItems.length >= 2,
    staleWaitingItems.length >= 2,
    passedButIncompleteExams.length >= 1,
    lookAhead?.days?.some((day) => Number(day.events) + Number(day.assignments) + Number(day.exams) >= 4),
  ].filter(Boolean).length
  const maxInlineInsights = highPressureSignalCount >= 2
    ? AI_INSIGHT_INLINE_MAX_LIMIT
    : AI_INSIGHT_INLINE_NORMAL_LIMIT
  for (const card of [...staleWaitingItems, ...overdueItems, ...passedButIncompleteExams]) {
    if (card.id) {
      usedCardIds.add(card.id)
    }
  }
  const cardHistory = getCardHistoryPatterns(cardHistorySummaries)
  const input = {
    localDate: getLocalDateKey(now),
    localTimePeriod: getLocalTimeLabel(now),
    todaySchedule,
    focusBlocks,
    activeCards,
    needsReviewCards,
    lookAhead,
    mandatoryInsightTargets,
    healthContext,
    weatherImpacts,
    examTopicReadiness,
    waitingSummary,
    staleWaitingItems,
    overdueItems,
    passedButIncompleteExams,
    cardHistory,
    userPreferences: compactText(userPreferences, 700),
    inlineInsightPolicy: {
      normalTargetCount: '2-4',
      maxInlineInsights,
      display: 'Normal UI renders AI inside native card fields and rows. Header marker shows AI involvement; separate fallback text is only for cards without a native slot.',
      nativeEnhancementSlots: [
        'Today Schedule: scheduleBlockPlans for workBlocks, with subBlocks when more than one item fits',
        'Focus Block/Project/Topic/Exam: nativeNextAction',
        'Assignment/Admin/Task: nativeTimingHint or nativeNextAction',
        'Waiting: nativeCleanupHint only with a specific item-level action',
        'Look Ahead: lookAheadDayPlans by future date only',
        'Brown Event: eventFitLabel',
        'Weather: weatherImpactLabel',
        'WHOOP: whoopPlanningLabel',
      ],
      selectionPriority: [
        'Today Schedule workBlocks if it changes how open work time should be used',
        'Look Ahead future day rows if upcoming events, deadlines, Brown events, or shifts change planning',
        'one highest-value overdue project/assignment/topic/exam',
        'Waiting only if there is a specific concrete action for the actual waiting item',
        'one pattern/cleanup standalone card only if no deterministic card owns it',
      ],
    },
  }
  const estimatedTokenCount = Math.ceil(stableStringify(input).length / 4)

  return {
    input,
    diagnostic: {
      includedCardsCount: usedCardIds.size,
      excludedCardsCount: Math.max(0, safeCards.length - usedCardIds.size),
      includedCardIds: [...usedCardIds],
      includedCardTitles: [...activeCards, ...needsReviewCards].map((card) => card.title),
      includedCards: [...activeCards, ...needsReviewCards].map((card) => ({ id: card.id, title: card.title })),
      excludedCards: createExcludedReasonSamples(safeCards, usedCardIds),
      excludedReasonSamples: createExcludedReasonSamples(safeCards, usedCardIds),
      passedButIncompleteExamsCount: passedButIncompleteExams.length,
      staleWaitingItemsCount: staleWaitingItems.length,
      overdueItemsCount: overdueItems.length,
      cardHistoryPatternsCount: cardHistory.length,
      whoopStatusIncluded: healthContext?.status ?? 'unavailable',
      estimatedTokenCount,
      hasTodaySchedule: Boolean(todaySchedule),
      hasLookAhead: Boolean(lookAhead),
      mandatoryInsightTargets,
      hasExamTopics: examTopicReadiness.length > 0,
      hasWHOOP: Boolean(healthContext),
      hasWeatherImpacts: weatherImpacts.length > 0,
      hasCardHistory: cardHistory.length > 0,
      maxInlineInsights,
      inputPreview: {
        localDate: input.localDate,
        todaySchedule: todaySchedule?.title ?? null,
        focusBlocks: focusBlocks.length,
        activeCards: activeCards.map((card) => card.title),
        needsReviewCards: needsReviewCards.map((card) => card.title),
        lookAhead: lookAhead?.status ?? null,
        healthContext,
        overdueItems: overdueItems.map((card) => card.title),
        passedButIncompleteExams: passedButIncompleteExams.map((card) => card.title),
        staleWaitingItems: staleWaitingItems.map((card) => card.title),
        weatherImpacts,
        cardHistory,
      },
    },
  }
}

function normalizeConfidence(value) {
  const confidence = String(value ?? '').toLowerCase()

  return ['low', 'medium', 'high'].includes(confidence) ? confidence : 'medium'
}

function normalizeAiCardType(value) {
  const type = String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_')

  return ['daily_brief', 'plan', 'pattern', 'tradeoff', 'cleanup', 'ignore', 'warning'].includes(type)
    ? type
    : 'pattern'
}

function isGenericAiText(value) {
  const text = String(value ?? '').trim().toLowerCase()

  return !text ||
    GENERIC_AI_LABEL_PHRASES.some((phrase) => text === phrase || text.includes(`${phrase}.`))
}

function getGenericAiLabelMatch(value) {
  const text = String(value ?? '').trim().toLowerCase()

  if (!text) {
    return ''
  }

  return GENERIC_AI_LABEL_PHRASES.find((phrase) =>
    text === phrase ||
      text.includes(`${phrase}.`) ||
      text.includes(`: ${phrase}`) ||
      text.includes(`- ${phrase}`),
  ) ?? ''
}

function normalizeNativeEnhancementSlot(value, card) {
  const slot = String(value ?? '').trim()

  if (AI_NATIVE_ENHANCEMENT_TYPES.includes(slot)) {
    return slot
  }

  const type = getCardType(card)
  const searchText = getCardSearchText(card)

  if (type === 'today_schedule') {
    return 'scheduleBlockPlan'
  }

  if (type === 'focus_block' || card?.sourcePayload?.scheduleCandidateBlock) {
    return 'nativeNextAction'
  }

  if (type === 'lookahead_schedule') {
    return 'lookAheadDayPlan'
  }

  if (type === 'topic' || type === 'project' || type === 'exam') {
    return 'nativeNextAction'
  }

  if (type === 'weather') {
    return 'weatherImpactLabel'
  }

  if (type === 'health') {
    return 'whoopPlanningLabel'
  }

  if (type === 'brown_event' || type === 'event') {
    return 'eventFitLabel'
  }

  if (/\b(waiting|blocked|follow up|follow-up)\b/i.test(searchText)) {
    return 'nativeCleanupHint'
  }

  if (/\b(assignment|admin|application|task|todoist)\b/i.test(`${type} ${searchText}`)) {
    return 'nativeTimingHint'
  }

  return 'fallbackSuggestion'
}

function cardHasNativeEnhancementSlot(card) {
  return normalizeNativeEnhancementSlot('', card) !== 'fallbackSuggestion'
}

function getScheduleBlocksForCard(card, targetCards = []) {
  const type = getCardType(card)
  const directBlock = card?.sourcePayload?.scheduleCandidateBlock

  if (directBlock?.id) {
    return [directBlock]
  }

  const contexts = [
    card?.sourcePayload?.scheduleContext,
    ...(Array.isArray(targetCards)
      ? targetCards.map((candidate) => candidate?.sourcePayload?.scheduleContext)
      : []),
  ].filter(Boolean)
  const context = contexts.find((candidate) => Array.isArray(candidate?.today?.openBlocks))

  if (!context || (type !== 'today_schedule' && type !== 'focus_block')) {
    return []
  }

  return context.today.openBlocks.filter((block) => block?.id).slice(0, 4)
}

function getLookAheadDatesForCard(card) {
  const scheduleContext = card?.sourcePayload?.scheduleContext ?? {}
  const futureDates = Array.isArray(scheduleContext.lookahead?.days)
    ? scheduleContext.lookahead.days.map((day) => day?.date).filter(Boolean)
    : []

  return futureDates.filter(Boolean)
}

function normalizeSourceCardIds(value, targetSet) {
  return (Array.isArray(value) ? value : [])
    .map((id) => String(id).trim())
    .filter((id) => id && targetSet.has(id))
    .slice(0, 4)
}

function compactNativeLabel(value, maxLength = 95) {
  return compactAiSentence(value, maxLength)
    .replace(/^next:\s*/i, '')
    .replace(/^best use:\s*/i, '')
    .trim()
}

function createLabelSanitizationDiagnostic() {
  return {
    malformedPlanLabelsDetected: [],
    malformedPlanLabelsRepaired: [],
    malformedPlanLabelsRejected: [],
  }
}

function pushUniqueDiagnosticValue(list, value) {
  const text = compactText(value, 120)

  if (text && !list.includes(text)) {
    list.push(text)
  }
}

function hasMalformedPlanLabelCharacters(value) {
  return /[\u3400-\u9fff\uf900-\ufaff\ufffd]/.test(String(value ?? ''))
}

function stripSourceTitlePrefix(value) {
  return compactText(value, 120)
    .replace(/^(?:stale task|task|todoist|admin|project|topic|overdue|assignment|review|schedule):\s*/i, '')
    .trim()
}

function getCardTitleRepairCandidates(card) {
  if (!card) {
    return []
  }

  return [
    card.title,
    card.summary,
    card.short,
    card.sourcePayload?.title,
    card.sourcePayload?.taskTitle,
    card.sourcePayload?.name,
    card.sourcePayload?.nextAction,
    card.sourcePayload?.projectTitle,
    card.sourcePayload?.topicName,
    card.sourcePayload?.assignmentTitle,
    card.nextAction,
  ]
    .map(stripSourceTitlePrefix)
    .filter(Boolean)
}

function normalizeRepairKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[\u3400-\u9fff\uf900-\ufaff\ufffd]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function getPlanLabelRepairCandidates(sourceCardIds, targetCardMap) {
  const sourceCards = sourceCardIds
    .map((id) => targetCardMap.get(String(id)))
    .filter(Boolean)
  const allCards = [...targetCardMap.values()]
  const orderedCards = [...sourceCards, ...allCards.filter((card) => !sourceCards.includes(card))]

  return orderedCards.flatMap(getCardTitleRepairCandidates)
}

function sanitizePlanLabel({ label, sourceCardIds = [], targetCardMap = new Map(), diagnostic }) {
  const text = compactNativeLabel(label, 95)

  if (!text) {
    return { label: '', rejected: false }
  }

  if (!hasMalformedPlanLabelCharacters(text)) {
    const textKey = normalizeRepairKey(text)
    const prefixRepairs = getPlanLabelRepairCandidates(sourceCardIds, targetCardMap)
      .filter((candidate) => {
        const candidateKey = normalizeRepairKey(candidate)

        return textKey &&
          candidateKey &&
          textKey !== candidateKey &&
          textKey.split(' ').length >= 1 &&
          candidateKey.startsWith(textKey)
      })

    if (prefixRepairs.length === 1) {
      return { label: compactNativeLabel(prefixRepairs[0], 95), rejected: false }
    }

    return { label: text, rejected: false }
  }

  if (diagnostic) {
    pushUniqueDiagnosticValue(diagnostic.malformedPlanLabelsDetected, text)
  }

  const repairKey = normalizeRepairKey(text)
  const candidates = getPlanLabelRepairCandidates(sourceCardIds, targetCardMap)
  const repaired = candidates.find((candidate) => {
    const candidateKey = normalizeRepairKey(candidate)

    return candidateKey &&
      repairKey &&
      (candidateKey.startsWith(repairKey) || repairKey.startsWith(candidateKey))
  })

  if (repaired) {
    const repairedLabel = compactNativeLabel(repaired, 95)

    diagnostic?.malformedPlanLabelsRepaired.push({
      original: text,
      repaired: repairedLabel,
      reason: 'Matched malformed AI label to a source card title.',
    })

    return { label: repairedLabel, rejected: false }
  }

  if (diagnostic) {
    pushUniqueDiagnosticValue(diagnostic.malformedPlanLabelsRejected, text)
  }

  return { label: '', rejected: true }
}

function normalizeTopLevelNativeEnhancements(rawEnhancements, targetSet, labelSanitizationDiagnostic, targetCardMap) {
  return (Array.isArray(rawEnhancements) ? rawEnhancements : [])
    .slice(0, 8)
    .map((enhancement) => {
      const cardId = String(enhancement?.cardId ?? '').trim()
      const enhancementType = String(enhancement?.enhancementType ?? '').trim()
      const sourceCardIds = normalizeSourceCardIds(enhancement?.sourceCardIds, targetSet)
      const sanitizedText = sanitizePlanLabel({
        label: enhancement?.text,
        sourceCardIds,
        targetCardMap,
        diagnostic: enhancementType === 'scheduleBlockPlan' ? labelSanitizationDiagnostic : null,
      })
      const text = compactNativeLabel(sanitizedText.label, 120)
      const parentBlockId = String(enhancement?.parentBlockId ?? '').trim()
      const start = compactText(enhancement?.start, 24)
      const end = compactText(enhancement?.end, 24)

      if (!cardId || !targetSet.has(cardId) || !text || !AI_NATIVE_ENHANCEMENT_TYPES.includes(enhancementType)) {
        return null
      }

      return {
        cardId,
        insight: text,
        suggestedMove: '',
        cleanupSuggestion: '',
        nativeSlot: enhancementType,
        nativeText: text,
        scheduleBlockPlans: enhancementType === 'scheduleBlockPlan' && parentBlockId
          ? [{
              parentBlockId,
              label: text,
              subBlocks: start || end
                ? [{
                    startLabel: start,
                    endLabel: end,
                    durationMinutes: null,
                    durationLabel: '',
                    label: text,
                    sourceCardIds,
                  }]
                : [],
              sourceCardIds,
            }]
          : [],
        lookAheadDayPlans: enhancementType === 'lookAheadDayPlan' && /^\d{4}-\d{2}-\d{2}/.test(start)
          ? [{
              date: start.slice(0, 10),
              label: text,
              sourceCardIds,
            }]
          : [],
        priorityHint: 'medium',
        reason: 'Native enhancement output.',
        confidence: 'medium',
        __fromTopLevelNativeEnhancement: true,
      }
    })
    .filter(Boolean)
}

function normalizeScheduleSubBlock(rawSubBlock, targetSet, labelSanitizationDiagnostic, targetCardMap) {
  const sourceCardIds = normalizeSourceCardIds(rawSubBlock?.sourceCardIds, targetSet)
  const sanitizedLabel = sanitizePlanLabel({
    label: rawSubBlock?.label ?? rawSubBlock?.title,
    sourceCardIds,
    targetCardMap,
    diagnostic: labelSanitizationDiagnostic,
  })
  const label = sanitizedLabel.label
  const genericMatch = getGenericAiLabelMatch(label)

  if (!label || genericMatch) {
    return { subBlock: null, genericMatch }
  }

  const durationMinutes = Number.isFinite(Number(rawSubBlock?.durationMinutes))
    ? Math.max(1, Math.round(Number(rawSubBlock.durationMinutes)))
    : null
  const rawDurationLabel = compactText(rawSubBlock?.durationLabel, 36)
  const durationLabel = /^0+\s*m(?:in(?:ute)?s?)?$/i.test(rawDurationLabel)
    ? (durationMinutes ? `${durationMinutes} min` : '')
    : rawDurationLabel

  return {
    subBlock: {
      startLabel: compactText(rawSubBlock?.startLabel ?? rawSubBlock?.start, 24),
      endLabel: compactText(rawSubBlock?.endLabel ?? rawSubBlock?.end, 24),
      durationMinutes,
      durationLabel,
      label,
      sourceCardIds,
      isOptional: Boolean(rawSubBlock?.isOptional),
    },
    genericMatch: '',
  }
}

function normalizeScheduleSubBlocks(
  rawSubBlocks,
  parentBlock,
  targetSet,
  genericLabelsRemoved,
  labelSanitizationDiagnostic,
  targetCardMap,
  schedulePlanDiagnostics = { overfilledBlocksDetected: [] },
) {
  const parentDuration = Number.isFinite(Number(parentBlock?.durationMinutes))
    ? Math.max(1, Math.round(Number(parentBlock.durationMinutes)))
    : null
  let usedDuration = 0
  const subBlocks = []

  for (const rawSubBlock of (Array.isArray(rawSubBlocks) ? rawSubBlocks : []).slice(0, 4)) {
    const { subBlock, genericMatch } = normalizeScheduleSubBlock(
      rawSubBlock,
      targetSet,
      labelSanitizationDiagnostic,
      targetCardMap,
    )

    if (genericMatch) {
      genericLabelsRemoved.push(genericMatch)
    }

    if (!subBlock) {
      continue
    }

    if (parentDuration && subBlock.durationMinutes) {
      if (usedDuration + subBlock.durationMinutes > parentDuration) {
        pushUniqueDiagnosticValue(
          schedulePlanDiagnostics.overfilledBlocksDetected,
          String(parentBlock?.id ?? parentBlock?.localRange ?? 'unknown block'),
        )
        continue
      }

      usedDuration += subBlock.durationMinutes
    }

    subBlocks.push(subBlock)
  }

  return subBlocks
}

function splitArrowScheduleLabel(label, targetSet) {
  const text = compactNativeLabel(label, 140)

  if (!/[→>]|\bthen\b|\bif time\b/i.test(text)) {
    return []
  }

  const parts = text
    .split(/\s*(?:→|>|then|if time[,.:]?)\s*/i)
    .map((part) => compactNativeLabel(part.replace(/\((\d+)\s*m(?:in)?\)/i, '').trim(), 95))
    .filter(Boolean)

  if (parts.length < 2) {
    return []
  }

  return parts.slice(0, 3).map((part, index) => ({
    startLabel: '',
    endLabel: '',
    durationMinutes: null,
    durationLabel: index === 0
      ? (text.match(/\((\d+)\s*m(?:in)?\)/i)?.[1] ? `${text.match(/\((\d+)\s*m(?:in)?\)/i)[1]} min` : 'first')
      : 'remaining time',
    label: part,
    sourceCardIds: normalizeSourceCardIds([], targetSet),
  }))
}

function parseDelimitedSchedulePart(part, targetSet, labelSanitizationDiagnostic, targetCardMap) {
  const durationMatch = String(part ?? '').match(/\((\d+)\s*m(?:in)?\)/i)
  const withoutDuration = String(part ?? '').replace(/\((\d+)\s*m(?:in)?\)/i, '').trim()
  const timedMatch = withoutDuration.match(/^(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*[\u2012-\u2015-]\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s+(.+)$/i)
  const leadingDurationMatch = withoutDuration.match(/^(\d+)\s*m(?:in)?\s+(.+)$/i)
  const rawLabel = timedMatch
    ? timedMatch[3]
    : leadingDurationMatch
      ? leadingDurationMatch[2]
      : withoutDuration
  const sanitizedLabel = sanitizePlanLabel({
    label: rawLabel,
    sourceCardIds: [],
    targetCardMap,
    diagnostic: labelSanitizationDiagnostic,
  }).label

  if (!sanitizedLabel || getGenericAiLabelMatch(sanitizedLabel)) {
    return null
  }

  return {
    startLabel: compactText(timedMatch?.[1], 24),
    endLabel: compactText(timedMatch?.[2], 24),
    durationMinutes: durationMatch || leadingDurationMatch
      ? Math.max(1, Math.round(Number((durationMatch ?? leadingDurationMatch)[1])))
      : null,
    durationLabel: durationMatch || leadingDurationMatch
      ? `${Math.round(Number((durationMatch ?? leadingDurationMatch)[1]))} min`
      : '',
    label: sanitizedLabel,
    sourceCardIds: normalizeSourceCardIds([], targetSet),
    isOptional: false,
  }
}

function splitScheduleLabel(label, targetSet, labelSanitizationDiagnostic, targetCardMap) {
  const text = compactNativeLabel(label, 220).replace(/^plan:\s*/i, '')

  if (!/[;\u2192>]|\bthen\b|\bif time\b|,\s*\d+\s*m(?:in)?\b/i.test(text)) {
    return []
  }

  const parts = text
    .split(/\s*(?:;|\u2192|>|then|if time[,.:]?|,(?=\s*\d+\s*m(?:in)?\b))\s*/i)
    .map((part) => compactNativeLabel(part, 120))
    .filter(Boolean)

  if (parts.length < 2) {
    return []
  }

  return parts
    .slice(0, 4)
    .map((part, index) =>
      parseDelimitedSchedulePart(part, targetSet, labelSanitizationDiagnostic, targetCardMap) ?? {
        startLabel: '',
        endLabel: '',
        durationMinutes: null,
        durationLabel: index === 0
          ? (text.match(/\((\d+)\s*m(?:in)?\)/i)?.[1] ? `${text.match(/\((\d+)\s*m(?:in)?\)/i)[1]} min` : 'first')
          : 'remaining time',
        label: compactNativeLabel(part.replace(/\((\d+)\s*m(?:in)?\)/i, '').trim(), 95),
        sourceCardIds: normalizeSourceCardIds([], targetSet),
        isOptional: false,
      })
    .filter((subBlock) => subBlock.label && !getGenericAiLabelMatch(subBlock.label))
}

function normalizeScheduleBlockPlans({
  insight,
  card,
  nativeSlot,
  nativeText,
  targetCards,
  targetSet,
  genericLabelsRemoved,
  labelSanitizationDiagnostic,
  targetCardMap,
  schedulePlanDiagnostics,
}) {
  const blocks = getScheduleBlocksForCard(card, targetCards)
  const validBlockIds = new Set(blocks.map((block) => String(block.id)))
  const topLevelPlannedSubBlocks = Array.isArray(insight?.plannedSubBlocks) ? insight.plannedSubBlocks : []
  const rawScheduleBlockPlans = Array.isArray(insight?.scheduleBlockPlans) ? insight.scheduleBlockPlans : []
  const rawPlans = rawScheduleBlockPlans.length
    ? rawScheduleBlockPlans
    : topLevelPlannedSubBlocks.length && blocks.length
      ? [{
          parentBlockId: String(blocks[0]?.id ?? ''),
          label: '',
          plannedSubBlocks: topLevelPlannedSubBlocks,
          sourceCardIds: [],
        }]
      : []
  const plans = rawPlans
    .slice(0, 4)
    .map((plan, index) => {
      const fallbackBlock = blocks[index] ?? blocks[0] ?? {}
      const requestedParentBlockId = String(plan?.parentBlockId ?? fallbackBlock.id ?? '').trim()
      const parentBlockId = validBlockIds.has(requestedParentBlockId)
        ? requestedParentBlockId
        : String(fallbackBlock.id ?? '').trim()
      const sourceCardIds = normalizeSourceCardIds(plan?.sourceCardIds, targetSet)
      const label = sanitizePlanLabel({
        label: plan?.label,
        sourceCardIds,
        targetCardMap,
        diagnostic: labelSanitizationDiagnostic,
      }).label
      const genericMatch = getGenericAiLabelMatch(label)
      const parentBlock = blocks.find((block) => String(block.id) === parentBlockId) ?? fallbackBlock
      const rawSubBlocks = [
        ...(Array.isArray(plan?.plannedSubBlocks) ? plan.plannedSubBlocks : []),
        ...(Array.isArray(plan?.subBlocks) ? plan.subBlocks : []),
        ...(Array.isArray(plan?.suggestedSubBlocks) ? plan.suggestedSubBlocks : []),
        ...topLevelPlannedSubBlocks.filter((subBlock) =>
          String(subBlock?.parentBlockId ?? '').trim() === parentBlockId,
        ),
      ]
      let subBlocks = normalizeScheduleSubBlocks(
        rawSubBlocks,
        parentBlock,
        targetSet,
        genericLabelsRemoved,
        labelSanitizationDiagnostic,
        targetCardMap,
        schedulePlanDiagnostics,
      )

      if (genericMatch) {
        genericLabelsRemoved.push(genericMatch)
      }

      if (!subBlocks.length && label && !genericMatch) {
        subBlocks = splitScheduleLabel(label, targetSet, labelSanitizationDiagnostic, targetCardMap)
      }

      if (!subBlocks.length && !genericMatch) {
        const fallbackScheduleText = [
          plan?.label,
          insight?.nativeText,
          insight?.insight,
          insight?.suggestedMove,
        ].find((value) => splitScheduleLabel(value, targetSet, labelSanitizationDiagnostic, targetCardMap).length)

        if (fallbackScheduleText) {
          subBlocks = splitScheduleLabel(fallbackScheduleText, targetSet, labelSanitizationDiagnostic, targetCardMap)
        }
      }

      if ((!label && !subBlocks.length) || (validBlockIds.size && !validBlockIds.has(parentBlockId))) {
        return null
      }

      return {
        parentBlockId,
        label: genericMatch && subBlocks.length ? subBlocks.map((subBlock) => subBlock.label).join(' -> ') : label,
        subBlocks,
        sourceCardIds,
      }
    })
    .filter(Boolean)

  if (!plans.length && nativeSlot === 'scheduleBlockPlan' && nativeText && blocks.length) {
    const genericMatch = getGenericAiLabelMatch(nativeText)

    if (genericMatch) {
      genericLabelsRemoved.push(genericMatch)
      return []
    }

    return [{
      parentBlockId: String(blocks[0].id),
      label: nativeText,
      subBlocks: splitScheduleLabel(nativeText, targetSet, labelSanitizationDiagnostic, targetCardMap),
      sourceCardIds: [],
    }]
  }

  return plans
}

function normalizeLookAheadDayPlans({ insight, card, nativeSlot, nativeText, targetSet, genericLabelsRemoved }) {
  const validDateList = getLookAheadDatesForCard(card)
  const validDates = new Set(validDateList)
  const rawPlans = Array.isArray(insight?.lookAheadDayPlans) ? insight.lookAheadDayPlans : []
  const plans = rawPlans
    .slice(0, 8)
    .map((plan, index) => {
      const requestedDate = String(plan?.date ?? '').trim()
      const date = validDates.has(requestedDate) ? requestedDate : validDateList[index] ?? requestedDate
      const label = compactNativeLabel(plan?.label, 95)
      const genericMatch = getGenericAiLabelMatch(label)
      const repeatsTodayPlan = /\b(today|tonight|this evening|use tonight)\b/i.test(`${date} ${label}`)

      if (genericMatch) {
        genericLabelsRemoved.push(genericMatch)
        return null
      }

      if (!date || !label || repeatsTodayPlan || (validDates.size && !validDates.has(date))) {
        return null
      }

      return {
        date,
        label,
        sourceCardIds: normalizeSourceCardIds(plan?.sourceCardIds, targetSet),
      }
    })
    .filter(Boolean)

  if (!plans.length && nativeSlot === 'lookAheadDayPlan' && nativeText) {
    const firstDate = [...validDates][0] ?? ''

    if (!firstDate) {
      return []
    }

    const genericMatch = getGenericAiLabelMatch(nativeText)
    const repeatsTodayPlan = /\b(today|tonight|this evening|use tonight)\b/i.test(nativeText)

    if (genericMatch || repeatsTodayPlan) {
      if (genericMatch) {
        genericLabelsRemoved.push(genericMatch)
      }

      return []
    }

    return [{
      date: firstDate,
      label: nativeText,
      sourceCardIds: [],
    }]
  }

  return plans
}

function normalizeAIEnhancements({
  insight,
  card,
  text,
  suggestedMove,
  cleanupSuggestion,
  targetCards,
  targetSet,
  genericLabelsRemoved,
  labelSanitizationDiagnostic,
  targetCardMap,
  schedulePlanDiagnostics,
}) {
  const explicitNativeText = compactNativeLabel(insight?.nativeText, 120)
  const slot = normalizeNativeEnhancementSlot(insight?.nativeSlot ?? insight?.nativeTarget, card)
  const fallbackNativeText =
    slot === 'nativeCleanupHint'
      ? cleanupSuggestion || suggestedMove || text
      : slot === 'nativeTimingHint'
        ? suggestedMove || text
        : suggestedMove || cleanupSuggestion || text
  const nativeText = explicitNativeText || compactNativeLabel(fallbackNativeText, 120)
  const genericMatch = getGenericAiLabelMatch(nativeText)
  const safeNativeText = genericMatch ? '' : nativeText
  const safeSlot = slot === 'fallbackSuggestion' && cardHasNativeEnhancementSlot(card)
    ? normalizeNativeEnhancementSlot('', card)
    : slot
  const enhancements = {
    headerMarker: true,
  }

  if (genericMatch) {
    genericLabelsRemoved.push(genericMatch)
  }

  const scheduleBlockPlans = normalizeScheduleBlockPlans({
    insight,
    card,
    nativeSlot: safeSlot,
    nativeText: safeNativeText,
    targetCards,
    targetSet,
    genericLabelsRemoved,
    labelSanitizationDiagnostic,
    targetCardMap,
    schedulePlanDiagnostics,
  })
  const lookAheadDayPlans = normalizeLookAheadDayPlans({
    insight,
    card,
    nativeSlot: safeSlot,
    nativeText: safeNativeText,
    targetSet,
    genericLabelsRemoved,
  })

  if (safeSlot === 'subtitleAddOn' && safeNativeText) {
    enhancements.subtitleAddOn = safeNativeText
  } else if (safeSlot === 'nativeNextAction' && safeNativeText) {
    enhancements.nativeNextAction = safeNativeText
  } else if (safeSlot === 'nativeTimingHint' && safeNativeText) {
    enhancements.nativeTimingHint = safeNativeText
  } else if (safeSlot === 'nativeCleanupHint' && safeNativeText) {
    enhancements.nativeCleanupHint = safeNativeText
  } else if (safeSlot === 'eventFitLabel' && safeNativeText) {
    enhancements.eventFitLabel = safeNativeText
  } else if (safeSlot === 'weatherImpactLabel' && safeNativeText) {
    enhancements.weatherImpactLabel = safeNativeText
  } else if (safeSlot === 'whoopPlanningLabel' && safeNativeText) {
    enhancements.whoopPlanningLabel = safeNativeText
  } else if (safeSlot === 'fallbackSuggestion' && safeNativeText) {
    enhancements.fallbackSuggestion = safeNativeText
  }

  if (scheduleBlockPlans.length) {
    enhancements.scheduleBlockPlans = scheduleBlockPlans
  }

  if (lookAheadDayPlans.length) {
    enhancements.lookAheadDayPlans = lookAheadDayPlans
  }

  return enhancements
}

function hasUsefulAIEnhancement(enhancements) {
  return Boolean(
    enhancements?.subtitleAddOn ||
      enhancements?.nativeNextAction ||
      enhancements?.nativeTimingHint ||
      enhancements?.nativeCleanupHint ||
      enhancements?.eventFitLabel ||
      enhancements?.weatherImpactLabel ||
      enhancements?.whoopPlanningLabel ||
      enhancements?.fallbackSuggestion ||
      enhancements?.scheduleBlockPlans?.length ||
      enhancements?.lookAheadDayPlans?.length,
  )
}

function createEmptyTodayScheduleCoverage() {
  return {
    cardInsight: false,
    nativeEnhancement: false,
    schedulePlan: false,
    plannedBlocks: false,
    assistant: false,
  }
}

function hasAnyTodayScheduleCoverage(coverage = {}) {
  return Object.values({
    ...createEmptyTodayScheduleCoverage(),
    ...coverage,
  }).some(Boolean)
}

function getMandatoryTargetEntries({ mandatoryTargetIds = [], mandatoryTargets = [], targetCardMap = new Map() } = {}) {
  const entriesById = new Map()

  for (const target of Array.isArray(mandatoryTargets) ? mandatoryTargets : []) {
    const id = String(target?.id ?? target?.cardId ?? '').trim()

    if (!id) {
      continue
    }

    entriesById.set(id, {
      id,
      type: String(target?.type ?? '').trim() || getCardType(targetCardMap.get(id)),
    })
  }

  for (const idValue of Array.isArray(mandatoryTargetIds) ? mandatoryTargetIds : []) {
    const id = String(idValue ?? '').trim()

    if (!id || entriesById.has(id)) {
      continue
    }

    entriesById.set(id, {
      id,
      type: getCardType(targetCardMap.get(id)),
    })
  }

  return [...entriesById.values()]
}

function getTodayScheduleCoverage({
  todayScheduleTargetIds = new Set(),
  cardInsights = [],
  rawCardInsightTargetSet = new Set(),
  topLevelNativeEnhancementTargetSet = new Set(),
} = {}) {
  const coverage = createEmptyTodayScheduleCoverage()

  if (!todayScheduleTargetIds.size) {
    return coverage
  }

  for (const insight of cardInsights) {
    const targetCardId = String(insight?.targetCardId ?? insight?.cardId ?? '').trim()

    if (!todayScheduleTargetIds.has(targetCardId)) {
      continue
    }

    const enhancements = insight.aiEnhancements ?? {}
    const schedulePlans = Array.isArray(enhancements.scheduleBlockPlans)
      ? enhancements.scheduleBlockPlans
      : []
    const hasNativeEnhancement = Boolean(
      topLevelNativeEnhancementTargetSet.has(targetCardId) ||
        enhancements.subtitleAddOn ||
        enhancements.nativeNextAction ||
        enhancements.nativeTimingHint ||
        enhancements.nativeCleanupHint ||
        enhancements.eventFitLabel ||
        enhancements.weatherImpactLabel ||
        enhancements.whoopPlanningLabel ||
        enhancements.fallbackSuggestion ||
        schedulePlans.length,
    )

    coverage.cardInsight ||= rawCardInsightTargetSet.has(targetCardId)
    coverage.nativeEnhancement ||= hasNativeEnhancement
    coverage.schedulePlan ||= schedulePlans.length > 0
    coverage.plannedBlocks ||= schedulePlans.some((plan) =>
      Array.isArray(plan?.subBlocks) && plan.subBlocks.length > 0,
    )
    coverage.assistant ||= Boolean(
      enhancements.subtitleAddOn ||
        enhancements.fallbackSuggestion ||
        insight.suggestedMove ||
        insight.cleanupSuggestion,
    )
  }

  return coverage
}

function getLookAheadCoverage({ lookAheadTargetIds = new Set(), cardInsights = [] } = {}) {
  const coverage = {
    cardInsight: false,
    nativeEnhancement: false,
    lookAheadPlan: false,
  }

  if (!lookAheadTargetIds.size) {
    return coverage
  }

  for (const insight of cardInsights) {
    const targetCardId = String(insight?.targetCardId ?? insight?.cardId ?? '').trim()

    if (!lookAheadTargetIds.has(targetCardId)) {
      continue
    }

    const enhancements = insight.aiEnhancements ?? {}
    const lookAheadPlans = Array.isArray(enhancements.lookAheadDayPlans)
      ? enhancements.lookAheadDayPlans
      : []

    coverage.cardInsight = true
    coverage.nativeEnhancement ||= Boolean(
      enhancements.subtitleAddOn ||
        enhancements.nativeNextAction ||
        enhancements.nativeTimingHint ||
        enhancements.nativeCleanupHint ||
        enhancements.eventFitLabel ||
        enhancements.weatherImpactLabel ||
        enhancements.whoopPlanningLabel ||
        enhancements.fallbackSuggestion ||
        lookAheadPlans.length,
    )
    coverage.lookAheadPlan ||= lookAheadPlans.length > 0
  }

  return coverage
}

function normalizeVisibleFactText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function isMostlyRestatingVisibleCardFact(text, card) {
  const normalizedText = normalizeVisibleFactText(text)

  if (!normalizedText || !card) {
    return false
  }

  if (ACTIONABLE_AI_TEXT_PATTERN.test(text)) {
    return false
  }

  const visibleFacts = [
    card.title,
    card.summary,
    card.short,
    card.detail,
    card.decisionLabel,
    card.sourcePayload?.status,
    card.sourcePayload?.state,
    card.sourcePayload?.topic,
    card.sourcePayload?.topicName,
    card.sourcePayload?.projectTitle,
    card.sourcePayload?.assignmentTitle,
  ]
    .map(normalizeVisibleFactText)
    .filter((value) => value.length >= 12)

  return visibleFacts.some((fact) => fact === normalizedText || fact.includes(normalizedText))
}

export function normalizeAIInsightOutput(rawOutput, { targetCardIds = [], targetCards = [], mandatoryTargetIds = [], mandatoryTargets = [], maxInlineInsights = AI_INSIGHT_INLINE_NORMAL_LIMIT } = {}) {
  const output = isPlainObject(rawOutput) ? rawOutput : {}
  const targetSet = new Set(targetCardIds.map(String))
  const targetCardMap = new Map(
    (Array.isArray(targetCards) ? targetCards : [])
      .map((card) => [String(card?.id ?? ''), card])
      .filter(([id]) => id),
  )
  const mandatoryEntries = getMandatoryTargetEntries({
    mandatoryTargetIds,
    mandatoryTargets,
    targetCardMap,
  })
  const mandatorySet = new Set(mandatoryEntries.map((entry) => entry.id))
  const inlineLimit = Math.min(
    AI_INSIGHT_INLINE_MAX_LIMIT,
    Math.max(1, Number(maxInlineInsights) || AI_INSIGHT_INLINE_NORMAL_LIMIT),
  )
  const invalidOutputs = []
  const duplicateKeys = new Set()
  const duplicateTextKeys = new Set()
  const duplicateInsightsDropped = []
  const genericLabelsRemoved = []
  const labelSanitizationDiagnostic = createLabelSanitizationDiagnostic()
  const schedulePlanDiagnostics = {
    overfilledBlocksDetected: [],
  }
  const topLevelNativeInsights = normalizeTopLevelNativeEnhancements(
    output.nativeEnhancements,
    targetSet,
    labelSanitizationDiagnostic,
    targetCardMap,
  )
  const topLevelNativeEnhancementTargetSet = new Set(topLevelNativeInsights.map((insight) => insight.cardId))
  const rawCardInsights = Array.isArray(output.cardInsights) ? output.cardInsights : []
  const rawCardInsightTargetSet = new Set(
    rawCardInsights
      .map((insight) => String(insight?.cardId ?? insight?.targetCardId ?? '').trim())
      .filter(Boolean),
  )
  const dailyBriefBody = compactText(output.dailyBrief?.body ?? output.dailyBrief?.text, 420)
  const dailyBriefBullets = Array.isArray(output.dailyBrief?.bullets)
    ? output.dailyBrief.bullets.map((bullet) => compactText(bullet, 160)).filter(Boolean).slice(0, 3)
    : []
  const dailyBriefRelatedCardIds = Array.isArray(output.dailyBrief?.relatedCardIds)
    ? output.dailyBrief.relatedCardIds.map((id) => String(id)).filter((id) => targetSet.has(id)).slice(0, 4)
    : []
  const dailyBrief = dailyBriefBody
    ? {
        title: compactText(output.dailyBrief?.title, 80) || 'Daily brief',
        body: dailyBriefBody,
        text: dailyBriefBody,
        bullets: dailyBriefBullets,
        relatedCardIds: dailyBriefRelatedCardIds,
        confidence: normalizeConfidence(output.dailyBrief?.confidence),
        priority: output.dailyBrief?.priority === 'high' ? 'high' : 'normal',
      }
    : null
  const cardInsights = [...topLevelNativeInsights, ...rawCardInsights]
    .slice(0, 12)
    .map((insight, index) => {
      const targetCardId = String(insight?.cardId ?? insight?.targetCardId ?? '').trim()
      const text = compactAiSentence(insight?.insight, 160)
      const suggestedMove = compactAiSentence(insight?.suggestedMove, 85)
      const cleanupSuggestion = compactAiSentence(insight?.cleanupSuggestion, 85)
      const reason = compactText(insight?.reason, 140)
      const priorityHint = ['low', 'medium', 'high'].includes(String(insight?.priorityHint ?? '').toLowerCase())
        ? String(insight.priorityHint).toLowerCase()
        : ''
      const targetCard = targetCardMap.get(targetCardId)

      if (!targetCardId || !targetSet.has(targetCardId) || !text) {
        invalidOutputs.push({ type: 'cardInsight', index, reason: 'missing target or insight' })
        return null
      }

      if (isGenericAiText(text) && isGenericAiText(suggestedMove) && isGenericAiText(cleanupSuggestion)) {
        invalidOutputs.push({ type: 'cardInsight', index, targetCardId, reason: 'generic filler insight' })
        return null
      }

      if (
        isMostlyRestatingVisibleCardFact(text, targetCardMap.get(targetCardId)) &&
        !suggestedMove &&
        !cleanupSuggestion
      ) {
        invalidOutputs.push({ type: 'cardInsight', index, targetCardId, reason: 'restates visible card fact without a next decision' })
        return null
      }

      const aiEnhancements = normalizeAIEnhancements({
        insight,
        card: targetCard,
        text,
        suggestedMove,
        cleanupSuggestion,
        targetCards,
        targetSet,
        genericLabelsRemoved,
        labelSanitizationDiagnostic,
        targetCardMap,
        schedulePlanDiagnostics,
      })

      if (!hasUsefulAIEnhancement(aiEnhancements)) {
        invalidOutputs.push({ type: 'cardInsight', index, targetCardId, reason: 'no useful native enhancement survived validation' })
        return null
      }

      const duplicateKey = `${targetCardId}:${text.toLowerCase()}`

      if (duplicateKeys.has(duplicateKey)) {
        duplicateInsightsDropped.push({ targetCardId, reason: 'duplicate insight' })
        return null
      }

      const duplicateTextKey = text.toLowerCase()

      if (duplicateTextKeys.has(duplicateTextKey)) {
        duplicateInsightsDropped.push({ targetCardId, reason: 'duplicate insight text across cards' })
        return null
      }

      duplicateKeys.add(duplicateKey)
      duplicateTextKeys.add(duplicateTextKey)

      return {
        cardId: targetCardId,
        targetCardId,
        insight: text,
        suggestedMove,
        cleanupSuggestion,
        priorityHint,
        reason,
        confidence: normalizeConfidence(insight?.confidence),
        nativeSlot: normalizeNativeEnhancementSlot(insight?.nativeSlot ?? insight?.nativeTarget, targetCard),
        nativeText: compactNativeLabel(insight?.nativeText || suggestedMove || cleanupSuggestion || text, 120),
        aiEnhancements,
      }
    })
    .filter(Boolean)
    .slice(0, inlineLimit)
  const rawCreatedCards = Array.isArray(output.createdCards)
    ? output.createdCards
    : Array.isArray(output.aiCards)
      ? output.aiCards
      : []
  const aiCards = rawCreatedCards
    .slice(0, 8)
    .map((card, index) => {
      const type = normalizeAiCardType(card?.type)
      const title = compactText(card?.title, 90)
      const body = compactAiSentence(card?.body, 240)
      const bullets = Array.isArray(card?.bullets)
        ? card.bullets.map((bullet) => compactText(bullet, 140)).filter(Boolean).slice(0, 2)
        : []
      const relatedCardIds = Array.isArray(card?.relatedCardIds)
        ? card.relatedCardIds.map((id) => String(id)).filter((id) => targetSet.has(id)).slice(0, 4)
        : []

      if (!title || (!body && !bullets.length) || type === 'ignore' || type === 'daily_brief') {
        invalidOutputs.push({
          type: 'aiCard',
          index,
          reason: type === 'ignore' || type === 'daily_brief'
            ? 'card type not rendered as standalone'
            : 'missing title/body/bullets',
        })
        return null
      }

      return {
        id: compactText(card?.id, 80),
        type,
        title,
        body,
        bullets,
        relatedCardIds,
        reason: compactText(card?.reason, 140),
        tone: compactText(card?.tone, 40) || 'direct',
        confidence: normalizeConfidence(card?.confidence),
      }
    })
    .filter(Boolean)
    .slice(0, AI_INSIGHT_CARD_LIMIT)
  const insightTargetSet = new Set(cardInsights.map((insight) => insight.targetCardId))
  const todayScheduleTargetIds = new Set(
    mandatoryEntries
      .filter((entry) => entry.type === 'today_schedule' || getCardType(targetCardMap.get(entry.id)) === 'today_schedule')
      .map((entry) => entry.id),
  )
  const lookAheadTargetIds = new Set(
    mandatoryEntries
      .filter((entry) => entry.type === 'lookahead_schedule' || getCardType(targetCardMap.get(entry.id)) === 'lookahead_schedule')
      .map((entry) => entry.id),
  )
  const todayScheduleCoverage = getTodayScheduleCoverage({
    todayScheduleTargetIds,
    cardInsights,
    rawCardInsightTargetSet,
    topLevelNativeEnhancementTargetSet,
  })
  const lookAheadCoverage = getLookAheadCoverage({
    lookAheadTargetIds,
    cardInsights,
  })
  const todayScheduleRequired = todayScheduleTargetIds.size > 0
  const todayScheduleHasUsableBlocks = [...todayScheduleTargetIds].some((id) =>
    getScheduleBlocksForCard(targetCardMap.get(id), targetCards).length > 0,
  )
  const todayScheduleNeedsPlannedBlocks = todayScheduleRequired && todayScheduleHasUsableBlocks
  const lookAheadRequired = lookAheadTargetIds.size > 0
  const todayScheduleCovered = !todayScheduleRequired || hasAnyTodayScheduleCoverage(todayScheduleCoverage)
  const todaySchedulePlanned = !todayScheduleNeedsPlannedBlocks || Boolean(todayScheduleCoverage.plannedBlocks)
  const lookAheadCovered = !lookAheadRequired || Boolean(lookAheadCoverage.lookAheadPlan)
  const missingPreferredTargetIds = [...mandatorySet].filter((id) =>
    !todayScheduleTargetIds.has(id) && !lookAheadTargetIds.has(id) && !insightTargetSet.has(id),
  )
  const missingMandatoryTargetIds = [
    ...(todayScheduleRequired && (!todayScheduleCovered || !todaySchedulePlanned)
      ? [...todayScheduleTargetIds]
      : []),
    ...(lookAheadRequired && !lookAheadCovered ? [...lookAheadTargetIds] : []),
  ]
  const outputIncompleteReasons = [
    !cardInsights.length ? 'no valid inline cardInsights' : '',
    todayScheduleRequired && !todayScheduleCovered
      ? `missing Today Schedule AI guidance for ${[...todayScheduleTargetIds].join(', ')}`
      : '',
    todayScheduleNeedsPlannedBlocks && !todayScheduleCoverage.plannedBlocks
      ? `missing Today Schedule planned sub-blocks for ${[...todayScheduleTargetIds].join(', ')}`
      : '',
    lookAheadRequired && !lookAheadCoverage.lookAheadPlan
      ? `missing Look Ahead AI week plan for ${[...lookAheadTargetIds].join(', ')}`
      : '',
  ].filter(Boolean)
  const isValid = outputIncompleteReasons.length === 0

  if (!isValid) {
    for (const id of missingMandatoryTargetIds) {
      invalidOutputs.push({ type: 'output', reason: `required target did not receive useful guidance: ${id}` })
    }

    for (const reason of outputIncompleteReasons) {
      invalidOutputs.push({ type: 'output', reason })
    }
  }

  return {
    dailyBrief: isValid ? dailyBrief : null,
    cardInsights: isValid ? cardInsights : [],
    aiCards: isValid ? aiCards : [],
    isValid,
    outputIncompleteReasons,
    missingMandatoryTargetIds,
    missingPreferredTargetIds,
    todayScheduleRequired,
    todayScheduleCoverage,
    lookAheadRequired,
    lookAheadCoverage,
    invalidOutputsDropped: invalidOutputs.length,
    invalidOutputReasons: invalidOutputs.slice(0, 10),
    duplicateInsightsDropped: duplicateInsightsDropped.length,
    genericLabelsRemoved: [...new Set(genericLabelsRemoved)].slice(0, 12),
    labelSanitization: {
      malformedPlanLabelsDetected: labelSanitizationDiagnostic.malformedPlanLabelsDetected.slice(0, 12),
      malformedPlanLabelsRepaired: labelSanitizationDiagnostic.malformedPlanLabelsRepaired.slice(0, 12),
      malformedPlanLabelsRejected: labelSanitizationDiagnostic.malformedPlanLabelsRejected.slice(0, 12),
    },
    schedulePlanDiagnostics: {
      overfilledBlocksDetected: schedulePlanDiagnostics.overfilledBlocksDetected.slice(0, 12),
    },
  }
}

function getAiFreshnessLabel() {
  return 'AI insight'
}

function getImmediateSchedulePlanLabelForFocus(card, schedulePlans = []) {
  const parentBlockId = String(card?.sourcePayload?.scheduleCandidateBlock?.id ?? '')
  const matchedPlan = parentBlockId
    ? schedulePlans.find((plan) => String(plan?.parentBlockId ?? '') === parentBlockId)
    : null
  const plan = matchedPlan ?? schedulePlans[0] ?? null
  const subBlocks = Array.isArray(plan?.subBlocks) ? plan.subBlocks : []

  return compactNativeLabel(subBlocks[0]?.label || plan?.label, 95)
}

export function attachAIInsightsToCards(cards, cardInsights, aiState = {}) {
  if (!Array.isArray(cards) || !Array.isArray(cardInsights) || !cardInsights.length) {
    return Array.isArray(cards) ? cards : []
  }

  const insightsByCardId = new Map(cardInsights.map((insight) => [String(insight.targetCardId), insight]))
  const freshnessLabel = getAiFreshnessLabel(aiState)
  const schedulePlans = cardInsights
    .flatMap((insight) => insight.aiEnhancements?.scheduleBlockPlans ?? [])
    .filter((plan) => plan?.parentBlockId && (plan.label || plan.subBlocks?.length))

  const attachedCards = cards.map((card) => {
    const insight = insightsByCardId.get(String(card.id ?? ''))

    if (!insight) {
      return card
    }

    return {
      ...card,
      aiEnhancements: insight.aiEnhancements || { headerMarker: true, fallbackSuggestion: insight.suggestedMove || insight.insight || '' },
      aiSuggestedMove: insight.suggestedMove || '',
      aiCleanupSuggestion: insight.cleanupSuggestion || '',
      aiPriorityHint: insight.priorityHint || '',
      aiReason: insight.reason || '',
      hasAiInsight: true,
      aiInsight: {
        ...insight,
        aiEnhancements: insight.aiEnhancements || { headerMarker: true, fallbackSuggestion: insight.suggestedMove || insight.insight || '' },
        freshnessLabel,
        generatedAt: aiState.generatedAt ?? null,
        cacheHit: Boolean(aiState.cacheHit),
      },
    }
  })

  if (!schedulePlans.length) {
    return attachedCards
  }

  return attachedCards.map((card) => {
    if (card.aiEnhancements || getCardType(card) !== 'focus_block') {
      return card
    }

    const immediateLabel = getImmediateSchedulePlanLabelForFocus(card, schedulePlans)

    if (!immediateLabel || getGenericAiLabelMatch(immediateLabel)) {
      return card
    }

    const inheritedInsight = {
      cardId: String(card.id ?? ''),
      targetCardId: String(card.id ?? ''),
      insight: `Immediate schedule suggestion: ${immediateLabel}`,
      suggestedMove: immediateLabel,
      cleanupSuggestion: '',
      priorityHint: 'medium',
      reason: 'Inherited from Today Schedule AI block plan.',
      confidence: 'medium',
      nativeSlot: 'nativeNextAction',
      nativeText: immediateLabel,
      aiEnhancements: {
        headerMarker: true,
        nativeNextAction: immediateLabel,
      },
      freshnessLabel,
      generatedAt: aiState.generatedAt ?? null,
      cacheHit: Boolean(aiState.cacheHit),
    }

    return {
      ...card,
      aiEnhancements: inheritedInsight.aiEnhancements,
      aiSuggestedMove: immediateLabel,
      aiCleanupSuggestion: '',
      aiPriorityHint: 'medium',
      aiReason: inheritedInsight.reason,
      hasAiInsight: true,
      aiInsight: inheritedInsight,
    }
  })
}

export function buildAIInsightCardsFromOutput(output, semanticHash, aiState = {}) {
  const generatedAt = aiState.generatedAt ?? new Date().toISOString()
  const freshnessLabel = getAiFreshnessLabel(aiState)
  const cards = []

  if (output?.dailyBrief?.text) {
    const dailyBriefBody = output.dailyBrief.body || output.dailyBrief.text
    const dailyBriefBullets = Array.isArray(output.dailyBrief.bullets) ? output.dailyBrief.bullets : []
    cards.push({
      id: `ai-daily-brief-${String(semanticHash).slice(0, 12)}`,
      cardType: 'ai_daily_brief',
      category: 'AI',
      decisionLabel: output.dailyBrief.priority === 'high' ? 'AI Priority' : 'AI Brief',
      tone: 'AI Insight',
      urgency: output.dailyBrief.priority === 'high' ? 4 : 2,
      title: output.dailyBrief.title || 'Daily brief',
      summary: dailyBriefBody,
      detail: dailyBriefBody,
      detailSections: [
        dailyBriefBody ? { title: 'Brief', items: [dailyBriefBody] } : null,
        dailyBriefBullets.length ? { title: 'Notes', items: dailyBriefBullets } : null,
      ].filter(Boolean),
      actionLabel: '',
      source: 'AI Insight',
      sourceStatus: freshnessLabel,
      estimatedTime: '',
      dueDate: null,
      createdAt: generatedAt,
      sourcePayload: {
        aiGenerated: true,
        aiSection: 'Active',
        aiKind: 'dailyBrief',
        flexibleAiTemplate: true,
        body: dailyBriefBody,
        bullets: dailyBriefBullets,
        relatedCardIds: output.dailyBrief.relatedCardIds ?? [],
        confidence: output.dailyBrief.confidence,
        semanticHash,
      },
    })
  }

  for (const card of output?.aiCards ?? []) {
    const type = normalizeAiCardType(card.type)
    const relatedSlug = card.relatedCardIds.length
      ? card.relatedCardIds.map(normalizeKey).join('-')
      : normalizeKey(card.title)
    const id = `ai-${type}-${relatedSlug}-${String(semanticHash).slice(0, 10)}`
    const isReview = type === 'cleanup' || type === 'pattern'
    const detailSections = [
      card.body ? { title: 'Insight', items: [card.body] } : null,
      card.bullets?.length ? { title: 'Notes', items: card.bullets } : null,
    ].filter(Boolean)

    cards.push({
      id,
      cardType: `ai_${type}`,
      category: 'AI',
      decisionLabel: AI_CARD_TYPE_LABELS[type] ?? 'AI Insight',
      tone: AI_CARD_TYPE_LABELS[type] ?? 'AI Insight',
      urgency: type === 'tradeoff' || type === 'plan' ? 3 : 2,
      title: card.title,
      summary: card.body || card.bullets?.[0] || '',
      detail: card.body || '',
      detailSections,
      actionLabel: '',
      source: 'AI Insight',
      sourceStatus: freshnessLabel,
      estimatedTime: '',
      dueDate: null,
      createdAt: generatedAt,
      sourcePayload: {
        aiGenerated: true,
        aiSection: isReview ? 'Needs Review' : 'Active',
        aiKind: type,
        flexibleAiTemplate: true,
        body: card.body,
        bullets: card.bullets,
        reason: card.reason,
        confidence: card.confidence,
        relatedCardIds: card.relatedCardIds,
        semanticHash,
      },
    })
  }

  return cards.slice(0, AI_INSIGHT_CARD_LIMIT + 1)
}

export function buildAIOutputDiagnostic(output, { renderedAiCards = [], usedFromCache = false } = {}) {
  return {
    dailyBriefRendered: Boolean(output?.dailyBrief?.text),
    cardInsightsCount: output?.cardInsights?.length ?? 0,
    aiCardsCount: renderedAiCards.filter((card) => card.sourcePayload?.aiKind !== 'dailyBrief').length,
    targetCardIds: (output?.cardInsights ?? []).map((insight) => insight.targetCardId),
    invalidOutputsDropped: output?.invalidOutputsDropped ?? 0,
    duplicateInsightsDropped: output?.duplicateInsightsDropped ?? 0,
    outputValid: output?.isValid !== false,
    outputIncompleteReasons: output?.outputIncompleteReasons ?? [],
    missingMandatoryTargetIds: output?.missingMandatoryTargetIds ?? [],
    aiOutputUsedFromCache: Boolean(usedFromCache),
    genericLabelsRemoved: output?.genericLabelsRemoved ?? [],
  }
}

export function updateCardHistoryStore(historyStore, cards, now = new Date(), cardActionState = {}) {
  const currentStore = isPlainObject(historyStore) ? historyStore : {}
  const entities = isPlainObject(currentStore.entities) ? currentStore.entities : {}
  const todayKey = getLocalDateKey(now)
  const nextEntities = { ...entities }
  let updatedThisRefreshCount = 0
  let newEntitiesCount = 0
  const safeCards = Array.isArray(cards) ? cards : []

  for (const card of safeCards) {
    const cardId = String(card?.id ?? '').trim()

    if (!cardId || card.sourcePayload?.aiGenerated) {
      continue
    }

    const section = getCardSection(card)
    const status = compactText(card.decisionLabel || card.summary || '', 80)
    const previous = nextEntities[cardId] ?? null
    const seenDates = new Set(Array.isArray(previous?.seenDateKeys) ? previous.seenDateKeys : [])
    const previousSections = new Set(Array.isArray(previous?.previousSections) ? previous.previousSections : [])

    seenDates.add(todayKey)

    if (previous?.lastSection && previous.lastSection !== section) {
      previousSections.add(previous.lastSection)
    }

    const actionItems = [
      ...(Array.isArray(cardActionState?.snoozed) ? cardActionState.snoozed : []),
      ...(Array.isArray(cardActionState?.handled) ? cardActionState.handled : []),
    ]
    const actionMatches = actionItems.filter((item) => item.cardId === cardId || item.id === cardId)

    nextEntities[cardId] = {
      cardId,
      entityType: getCardType(card) || compactText(card.category, 40),
      title: compactText(card.title, 120),
      firstSeenAt: previous?.firstSeenAt ?? now.toISOString(),
      lastSeenAt: now.toISOString(),
      timesSeen: (Number(previous?.timesSeen) || 0) + 1,
      daysActive: seenDates.size,
      seenDateKeys: [...seenDates].slice(-21),
      lastSection: section,
      previousSections: [...previousSections].slice(-6),
      lastStatus: status,
      statusChanges:
        previous && previous.lastStatus && previous.lastStatus !== status
          ? (Number(previous.statusChanges) || 0) + 1
          : Number(previous?.statusChanges) || 0,
      lastProgress: compactText(card.sourcePayload?.progress || card.sourcePayload?.status || '', 80),
      lastProgressChangeAt:
        previous?.lastProgress && previous.lastProgress !== compactText(card.sourcePayload?.progress || card.sourcePayload?.status || '', 80)
          ? now.toISOString()
          : previous?.lastProgressChangeAt ?? null,
      lastSnoozedAt: actionMatches.find((item) => item.until)?.createdAt ?? previous?.lastSnoozedAt ?? null,
      timesSnoozed: Number(previous?.timesSnoozed) || 0,
      lastDismissedAt: previous?.lastDismissedAt ?? null,
      timesDismissed: Number(previous?.timesDismissed) || 0,
      lastCompletedAt: actionMatches.find((item) => item.handledAt)?.handledAt ?? previous?.lastCompletedAt ?? null,
    }

    updatedThisRefreshCount += 1

    if (!previous) {
      newEntitiesCount += 1
    }
  }

  const staleEntitiesCount = Object.values(nextEntities).filter((entity) => {
    const lastSeen = new Date(entity.lastSeenAt)
    return !Number.isNaN(lastSeen.getTime()) && now.getTime() - lastSeen.getTime() > 14 * 86400000
  }).length
  const historySummaryExamples = summarizeCardHistory({ entities: nextEntities }, now).slice(0, 5)

  return {
    store: {
      version: 1,
      updatedAt: now.toISOString(),
      entities: nextEntities,
    },
    diagnostic: {
      trackedEntityCount: Object.keys(nextEntities).length,
      updatedThisRefreshCount,
      newEntitiesCount,
      staleEntitiesCount,
      historySummaryExamples,
      storageLocation: 'localStorage:northline-card-history-v1',
      resetSafe: true,
    },
  }
}

export function summarizeCardHistory(historyStore, now = new Date()) {
  const entities = Object.values(isPlainObject(historyStore?.entities) ? historyStore.entities : {})
  const summaries = []

  for (const entity of entities) {
    const lastSeen = new Date(entity.lastSeenAt)
    const firstSeen = new Date(entity.firstSeenAt)
    const daysSinceFirstSeen = Number.isNaN(firstSeen.getTime())
      ? entity.daysActive
      : Math.max(1, Math.ceil((now.getTime() - firstSeen.getTime()) / 86400000))
    const daysSinceProgress = entity.lastProgressChangeAt
      ? Math.max(0, Math.floor((now.getTime() - new Date(entity.lastProgressChangeAt).getTime()) / 86400000))
      : null

    if (Number.isNaN(lastSeen.getTime()) || now.getTime() - lastSeen.getTime() > 14 * 86400000) {
      continue
    }

    if (entity.daysActive >= 2 || entity.timesSeen >= 3 || entity.previousSections?.length || daysSinceProgress >= 2) {
      summaries.push([
        entity.title,
        entity.lastSection ? `in ${entity.lastSection}` : '',
        entity.daysActive ? `active ${entity.daysActive} day${entity.daysActive === 1 ? '' : 's'}` : '',
        daysSinceFirstSeen > 1 ? `seen for ${daysSinceFirstSeen} days` : '',
        daysSinceProgress >= 2 ? `no progress change for ${daysSinceProgress} days` : '',
        entity.previousSections?.length ? `previously ${entity.previousSections.join(', ')}` : '',
      ].filter(Boolean).join('; '))
    }
  }

  return summaries.slice(0, AI_INSIGHT_HISTORY_MAX_PATTERNS)
}
