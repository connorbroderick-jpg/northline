import {
  APP_LOCAL_TIMEZONE,
  getDateKey as getLocalDateKey,
} from './dashboardStorage.js'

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
  'lastRefreshedAt',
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
  'nowUtcIso',
  'utcTimestamp',
  'utcDateWouldBe',
  'inputPreview',
  'renderLabel',
  'displayLabel',
  'subtitle',
  'sourceStatusLabel',
  'statusLabel',
  'refreshLabel',
  'relativeTimeLabel',
  'remainingTimeLabel',
  'countdownLabel',
  'background',
  'wallpaper',
  'backgroundPreferences',
])
const ACTIONABLE_AI_TEXT_PATTERN =
  /\b(first|next|then|before|after|defer|ignore|archive|date|protect|pick|start|clear|finish|update|pause|choose|move|wait|follow|cleanup|tradeoff|risk|risky|old enough|best use|weak link|real block|not deep|noisy|noise)\b/i

const AI_NATIVE_ENHANCEMENT_TYPES = [
  'aiDailySchedulePlan',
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

const DAILY_SCHEDULE_ITEM_KINDS = new Set([
  'calendar_event',
  'task',
  'assignment',
  'project',
  'topic',
  'meal',
  'workout',
  'admin',
  'application',
  'brown_event',
  'buffer',
  'optional',
])

export const AI_DAILY_SCHEDULE_PLAN_FIELDS = Object.freeze([
  'cardInsights[].aiDailySchedulePlan.cardId',
  'cardInsights[].aiDailySchedulePlan.brief',
  'cardInsights[].aiDailySchedulePlan.items[]',
  'cardInsights[].schedulePlan.items[]',
  'cardInsights[].dailyPlan.items[]',
  'nativeEnhancements[].scheduleRows[]',
  'cardInsights[].scheduleBlockPlans[].subBlocks[]',
  'cardInsights[].plannedSubBlocks[]',
])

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

function normalizeActiveBlockRange(value, status = '') {
  const text = compactPlanningText(value, 80)

  if (!/\b(active|open|current|usable|focus)\b/i.test(`${status} ${text}`)) {
    return text
  }

  return text
    .replace(/\b\d{1,2}:\d{2}\s*(?:AM|PM)?\s*[-\u2012-\u2015]\s*(\d{1,2}:\d{2}\s*(?:AM|PM)?)\b/i, 'until $1')
    .replace(/\s+/g, ' ')
    .trim()
}

function compactFocusBlockPlanningText(value, maxLength = 180) {
  const text = compactPlanningText(value, maxLength)

  if (!/\b(open work block|usable block|focus(?:ed)?|choose one focused task)\b/i.test(text)) {
    return text
  }

  return text
    .replace(/\b\d{1,2}:\d{2}\s*(?:AM|PM)?\s*[-\u2012-\u2015]\s*(\d{1,2}:\d{2}\s*(?:AM|PM)?)\b/i, 'until $1')
    .replace(/\s+/g, ' ')
    .trim()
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

function getLocalClockLabel(date = new Date(), timeZone = APP_LOCAL_TIMEZONE) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function getLocalTimeLabel(date = new Date(), timeZone = APP_LOCAL_TIMEZONE) {
  const hourPart = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    hour12: false,
  }).formatToParts(date).find((part) => part.type === 'hour')?.value
  const parsedHour = Number(hourPart)
  const hour = parsedHour === 24 ? 0 : parsedHour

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

function isTodayScheduleCardForAi(card = {}) {
  return getCardType(card) === 'today_schedule' ||
    (
      /^schedule-today-/i.test(String(card?.id ?? '')) &&
      Boolean(card?.sourcePayload?.scheduleContext?.today)
    ) ||
    String(card?.sourcePayload?.type ?? '').toLowerCase() === 'today_schedule'
}

function getApplicationPlanningStateForAi(card = {}) {
  return String(
    card?.sourcePayload?.applicationPlanningState ??
      card?.sourcePayload?.normalizedPlanningState ??
      '',
  ).trim()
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

function parseMonthDayDateFromText(value = '', now = new Date()) {
  const match = String(value ?? '').match(/\b(?:due\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i)

  if (!match) {
    return null
  }

  const monthIndex = {
    jan: 0,
    feb: 1,
    mar: 2,
    apr: 3,
    may: 4,
    jun: 5,
    jul: 6,
    aug: 7,
    sep: 8,
    sept: 8,
    oct: 9,
    nov: 10,
    dec: 11,
  }[match[1].slice(0, 4).toLowerCase()] ?? {
    jan: 0,
    feb: 1,
    mar: 2,
    apr: 3,
    may: 4,
    jun: 5,
    jul: 6,
    aug: 7,
    sep: 8,
    oct: 9,
    nov: 10,
    dec: 11,
  }[match[1].slice(0, 3).toLowerCase()]
  const day = Number(match[2])

  if (!Number.isFinite(monthIndex) || !Number.isFinite(day)) {
    return null
  }

  let year = now.getFullYear()
  let date = new Date(year, monthIndex, day)
  if (date.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - 86400000) {
    year += 1
    date = new Date(year, monthIndex, day)
  }

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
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
  const applicationPlanningState = type === 'application' ? getApplicationPlanningStateForAi(card) : ''

  if (type === 'application') {
    if (applicationPlanningState === 'completed') {
      return 'Hidden'
    }

    if (applicationPlanningState === 'waiting') {
      return 'Context'
    }
  }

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
  const sourceMetadata = card?.sourceMetadata && typeof card.sourceMetadata === 'object'
    ? card.sourceMetadata
    : {}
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
    sourceFreshness: {
      sourceName: compactPlanningText(sourceMetadata.sourceName || card?.source, 60),
      sourceType: compactPlanningText(sourceMetadata.sourceType, 40),
      sourceHealth: compactPlanningText(sourceMetadata.sourceHealth, 40),
      lastRefreshedAt: sourceMetadata.lastRefreshedAt ?? null,
      staleReason: sourceMetadata.sourceHealth === 'stale'
        ? 'source snapshot is older than the freshness window'
        : sourceMetadata.sourceHealth === 'error'
          ? 'source refresh failed'
          : '',
    },
    sourceSummary: cardType === 'focus_block' || card?.sourcePayload?.scheduleCandidateBlock
      ? compactFocusBlockPlanningText(card?.summary || card?.short || card?.detail, 180)
      : compactPlanningText(card?.summary || card?.short || card?.detail, 180),
    status: cardType === 'focus_block' || card?.sourcePayload?.scheduleCandidateBlock
      ? compactFocusBlockPlanningText(statusItems[0] || card?.decisionLabel || card?.summary || card?.short, 140)
      : compactPlanningText(statusItems[0] || card?.decisionLabel || card?.summary || card?.short, 140),
    dueDate: scheduleLikeCard ? null : card?.dueDate ?? null,
    practicalDueDate: card?.sourcePayload?.practicalDueDate ?? card?.practicalDueDate ?? null,
    exactDueDateTime: card?.sourcePayload?.exactDueDateTime ?? card?.sourcePayload?.dueDateTime ?? null,
    applicationPlanningState: cardType === 'application'
      ? getApplicationPlanningStateForAi(card) || null
      : null,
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

function normalizeNextBestSourceType(value) {
  const type = String(value ?? '').toLowerCase()

  if (type.includes('assignment') || type.includes('exam')) return 'assignment'
  if (type.includes('admin') || type.includes('application')) return 'admin'
  if (type.includes('project')) return 'project'
  if (type.includes('todoist') || type.includes('task')) return 'todoist'
  if (type.includes('topic') || type.includes('review')) return 'topic'
  if (type.includes('event')) return 'event'

  return 'todoist'
}

function getSuggestedBlockMinutesForWork({ estimateMinutes = null, sourceType = '', todoistDurationLabel = '', daysUntilDue = null } = {}) {
  const durationLabel = String(todoistDurationLabel ?? '').toLowerCase()

  if (sourceType === 'todoist') {
    if (durationLabel.includes('very quick')) return 15
    if (durationLabel.includes('quick')) return 30
    if (durationLabel.includes('moderate')) return 45
    if (durationLabel.includes('long')) return 90
  }

  if (Number(estimateMinutes) >= 240) {
    return Number.isFinite(Number(daysUntilDue)) && Number(daysUntilDue) <= 10 ? 90 : 60
  }

  if (Number(estimateMinutes) >= 120) {
    return 60
  }

  if (Number(estimateMinutes) > 0) {
    return Math.max(20, Math.min(60, Math.round(Number(estimateMinutes))))
  }

  return sourceType === 'project' ? 60 : 30
}

function getNextBestUrgencyTier({ daysUntilDue = null, isOverdue = false, sourceType = '', priorityLabel = '' } = {}) {
  if (isOverdue || (daysUntilDue !== null && daysUntilDue < 0)) return 'overdue'
  if (daysUntilDue === 0) return 'due_today'
  if (daysUntilDue !== null && daysUntilDue <= 3) return 'due_soon'
  if (daysUntilDue !== null && daysUntilDue <= 10) return 'get_ahead'
  if (/\burgent|high\b/i.test(priorityLabel)) return 'due_soon'
  if (sourceType === 'project' || sourceType === 'topic') return 'maintenance'
  return 'optional'
}

function getNextBestWorkRank(item = {}) {
  const tierRank = {
    overdue: 0,
    due_today: 1,
    due_soon: 2,
    get_ahead: 3,
    maintenance: 4,
    optional: 5,
  }[item.urgencyTier] ?? 9
  const estimateBoost = Number(item.estimateMinutes) >= 240 && item.daysUntilDue !== null && item.daysUntilDue <= 10 ? -0.5 : 0
  const dueRank = item.daysUntilDue === null ? 99 : item.daysUntilDue

  return tierRank * 100 + dueRank + estimateBoost
}

function createNextBestWorkItemFromRankedItem(item = {}) {
  const title = compactPlanningText(item.title, 100)
  const sourceType = normalizeNextBestSourceType(item.sourceType)
  const daysUntilDue = Number.isFinite(Number(item.daysUntilDue))
    ? Number(item.daysUntilDue)
    : Number.isFinite(Number(item.overdueDays))
      ? -Number(item.overdueDays)
      : null
  const estimateMinutes = Number.isFinite(Number(item.estimateMinutes ?? item.estimatedMinutes))
    ? Math.round(Number(item.estimateMinutes ?? item.estimatedMinutes))
    : parseWorkEstimateMinutes(`${item.estimate ?? ''} ${item.estimatedTime ?? ''} ${item.reason ?? ''}`)
  const priorityLabel = compactPlanningText(item.userFacingPriority || item.priorityLabel || item.priority, 50) || null
  const urgencyTier = getNextBestUrgencyTier({
    daysUntilDue,
    isOverdue: Number(item.overdueDays) > 0,
    sourceType,
    priorityLabel,
  })
  const suggestedBlockMinutes = getSuggestedBlockMinutesForWork({
    estimateMinutes,
    sourceType,
    todoistDurationLabel: item.todoistDurationLabel,
    daysUntilDue,
  })

  if (!title || sourceType === 'event') {
    return null
  }

  return {
    id: String(item.id ?? title),
    title,
    sourceType,
    status: compactPlanningText(item.status, 60) || null,
    priorityLabel,
    dueAt: item.dueAt ?? item.dueDate ?? null,
    daysUntilDue,
    estimateMinutes,
    suggestedBlockMinutes,
    urgencyTier,
    reason: compactPlanningText(
      item.reason ||
        (estimateMinutes >= 240 && daysUntilDue !== null && daysUntilDue <= 10
          ? `Large ${sourceType} due soon; start before the deadline day.`
          : `${title} is active planning work.`),
      180,
    ),
  }
}

function createNextBestWorkItemFromLookAheadDayItem(item = {}, day = {}, sourceType = 'assignment') {
  const title = compactPlanningText(item.title ?? item.name ?? item.taskTitle, 100)
  const normalizedSourceType = normalizeNextBestSourceType(sourceType)
  const dueAt = item.dueAt ?? item.dueDate ?? item.deadline ?? day.date ?? null
  const daysUntilDue = Number.isFinite(Number(item.daysUntilDue))
    ? Number(item.daysUntilDue)
    : getDaysUntilDate(dueAt)
  const estimateMinutes =
    Number.isFinite(Number(item.estimateMinutes ?? item.estimatedMinutes))
      ? Math.round(Number(item.estimateMinutes ?? item.estimatedMinutes))
      : parseWorkEstimateMinutes(`${item.estimatedTime ?? ''} ${item.estimatedTimeCommitment ?? ''} ${item.timeLeft ?? ''} ${item.summary ?? ''} ${item.timing ?? ''}`)
  const priorityLabel = compactPlanningText(item.userFacingPriority || item.priorityLabel || item.priority, 50) || null
  const urgencyTier = getNextBestUrgencyTier({
    daysUntilDue,
    isOverdue: daysUntilDue !== null && daysUntilDue < 0,
    sourceType: normalizedSourceType,
    priorityLabel,
  })
  const suggestedBlockMinutes = getSuggestedBlockMinutesForWork({
    estimateMinutes,
    sourceType: normalizedSourceType,
    todoistDurationLabel: item.todoistDurationLabel,
    daysUntilDue,
  })

  if (!title || !['assignment', 'admin', 'project', 'todoist', 'topic'].includes(normalizedSourceType)) {
    return null
  }

  return {
    id: String(item.id ?? item.sourceItemId ?? `${normalizedSourceType}:${title}:${dueAt ?? ''}`),
    title,
    sourceType: normalizedSourceType,
    status: compactPlanningText(item.status, 60) || null,
    priorityLabel,
    dueAt,
    daysUntilDue,
    estimateMinutes,
    suggestedBlockMinutes,
    urgencyTier,
    reason: compactPlanningText(
      estimateMinutes >= 240 && daysUntilDue !== null && daysUntilDue <= 10
        ? `Large ${normalizedSourceType} due ${day.label || day.date}; should be worked before the deadline day.`
        : `${title} appears in Look Ahead and is active planning work.`,
      180,
    ),
  }
}

function createNextBestWorkItemFromCard(card = {}, now = new Date()) {
  const searchText = getCardSearchText(card)
  const rawType = getCardType(card)
  const type = normalizeNextBestSourceType(
    /\bassignment\b/i.test(`${rawType} ${searchText}`)
      ? 'assignment'
      : rawType,
  )
  const title = compactPlanningText(card.title, 100)
  const dueAt =
    card.dueDate ??
    card.sourcePayload?.practicalDueDate ??
    card.sourcePayload?.lookAheadDayBucket ??
    card.sourcePayload?.dueDate ??
    card.sourcePayload?.deadline ??
    parseMonthDayDateFromText(`${card.summary ?? ''} ${card.detail ?? ''} ${card.sourcePayload?.summary ?? ''}`, now) ??
    null
  const daysUntilDue = getDaysUntilDate(dueAt, now)
  const estimateMinutes =
    parseWorkEstimateMinutes(`${card.estimatedTime ?? ''} ${card.summary ?? ''} ${card.detail ?? ''} ${card.sourcePayload?.rawEstimateValue ?? ''}`) ??
    parseDurationMinutesFromLabel(`${card.estimatedTime ?? ''} ${card.summary ?? ''} ${card.detail ?? ''}`)
  const priorityLabel = compactPlanningText(
    card.sourcePayload?.userFacingPriority ||
      card.sourcePayload?.priorityLabel ||
      card.priority,
    50,
  ) || null
  const urgencyTier = getNextBestUrgencyTier({
    daysUntilDue,
    isOverdue: /\boverdue\b/i.test(getCardSearchText(card)),
    sourceType: type,
    priorityLabel,
  })
  const suggestedBlockMinutes = getSuggestedBlockMinutesForWork({
    estimateMinutes,
    sourceType: type,
    todoistDurationLabel: card.sourcePayload?.todoistDurationLabel,
    daysUntilDue,
  })

  if (!title || isCompletedCard(card) || !['assignment', 'admin', 'project', 'todoist', 'topic'].includes(type)) {
    return null
  }

  return {
    id: String(card.id ?? title),
    title,
    sourceType: type,
    status: compactPlanningText(card.sourcePayload?.status || card.decisionLabel, 60) || null,
    priorityLabel,
    dueAt,
    daysUntilDue,
    estimateMinutes,
    suggestedBlockMinutes,
    urgencyTier,
    reason: compactPlanningText(
      estimateMinutes >= 240 && daysUntilDue !== null && daysUntilDue <= 10
        ? `Large ${type} due ${daysUntilDue === 0 ? 'today' : `in ${daysUntilDue} days`}; should be worked before the deadline day.`
        : card.inclusionReason || card.summary || `${title} is active source-backed work.`,
      180,
    ),
  }
}

function buildNextBestWorkQueue(cards = [], now = new Date()) {
  const safeCards = Array.isArray(cards) ? cards : []
  const scheduleContext = getScheduleContextFromCards(safeCards)
  const rankedItems = Array.isArray(scheduleContext.today?.rankedSchedulingItems)
    ? scheduleContext.today.rankedSchedulingItems
    : []
  const lookAheadItems = (Array.isArray(scheduleContext.lookahead?.days) ? scheduleContext.lookahead.days : [])
    .flatMap((day) => [
      ...(Array.isArray(day.assignmentsDue) ? day.assignmentsDue.map((item) => createNextBestWorkItemFromLookAheadDayItem(item, day, 'assignment')) : []),
      ...(Array.isArray(day.assignments) ? day.assignments.map((item) => createNextBestWorkItemFromLookAheadDayItem(item, day, 'assignment')) : []),
      ...(Array.isArray(day.adminDeadlines) ? day.adminDeadlines.map((item) => createNextBestWorkItemFromLookAheadDayItem(item, day, 'admin')) : []),
      ...(Array.isArray(day.projectDeadlines) ? day.projectDeadlines.map((item) => createNextBestWorkItemFromLookAheadDayItem(item, day, 'project')) : []),
      ...(Array.isArray(day.todoistTasks) ? day.todoistTasks.map((item) => createNextBestWorkItemFromLookAheadDayItem(item, day, 'todoist')) : []),
    ])
  const queue = [
    ...rankedItems.map(createNextBestWorkItemFromRankedItem),
    ...lookAheadItems,
    ...safeCards.map((card) => createNextBestWorkItemFromCard(card, now)),
  ].filter(Boolean)
  const seen = new Set()

  return queue
    .filter((item) => {
      const key = `${normalizePlanTitleKey(item.title)}|${item.dueAt ?? ''}|${item.sourceType}`
      if (!normalizePlanTitleKey(item.title) || seen.has(key)) {
        return false
      }
      seen.add(key)
      return true
    })
    .sort((left, right) => getNextBestWorkRank(left) - getNextBestWorkRank(right))
    .slice(0, 30)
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
    ? scheduleContext.lookahead.days.slice(0, 10).map((day) => ({
        date: day.date ?? null,
        label: compactText(day.label || day.date, 40),
        workload: compactText(day.workloadLevel, 40),
        events: Array.isArray(day.calendarEvents) ? day.calendarEvents.length : 0,
        allDayEvents: Array.isArray(day.calendarEvents) ? day.calendarEvents.filter((event) => event?.isAllDay).length : 0,
        assignments: Array.isArray(day.assignmentsDue) ? day.assignmentsDue.length : Array.isArray(day.assignments) ? day.assignments.length : 0,
        exams: Array.isArray(day.exams) ? day.exams.length : 0,
        admin: Array.isArray(day.adminDeadlines) ? day.adminDeadlines.length : 0,
        items: [
          ...(Array.isArray(day.calendarEvents) ? day.calendarEvents.map((event) => compactPlanningText(event.title, 70)) : []),
          ...(Array.isArray(day.assignmentsDue) ? day.assignmentsDue.map((item) => compactPlanningText(item.title, 70)) : []),
          ...(Array.isArray(day.assignments) ? day.assignments.map((item) => compactPlanningText(item.title, 70)) : []),
          ...(Array.isArray(day.exams) ? day.exams.map((item) => compactPlanningText(item.title, 70)) : []),
          ...(Array.isArray(day.adminDeadlines) ? day.adminDeadlines.map((item) => compactPlanningText(item.title, 70)) : []),
          ...(Array.isArray(day.applications) ? day.applications.map((item) => compactPlanningText(`${item.title} ${item.applicationPlanningState ?? ''}`, 80)) : []),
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
    days: days.filter(Boolean).slice(0, 10),
    futureEventsConsidered,
    brownEventsConsidered: brownEvents.length,
    deadlinesConsidered,
    examsConsidered,
    brownEvents,
  }
}

function getTodayScheduleSummary(cards) {
  const card = cards.find((candidate) => isTodayScheduleCardForAi(candidate))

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
      localRange: normalizeActiveBlockRange(block.localRange, block.status),
      status: compactPlanningText(block.status, 30),
      deterministicUse: compactPlanningText(block.recommendedUse, 80),
      isBeforeSleepCutoff: block.isBeforeSleepCutoff !== false,
      overlapsMeal: Boolean(block.overlapsMeal),
    })).filter((block) => block.id || block.localRange),
    rankedSchedulingItems: (Array.isArray(today.rankedSchedulingItems)
      ? today.rankedSchedulingItems
      : Array.isArray(card.sourcePayload?.rankedSchedulingItems)
        ? card.sourcePayload.rankedSchedulingItems
        : []
    ).slice(0, 16).map((item) => ({
      id: String(item.id ?? ''),
      title: compactPlanningText(item.title, 90),
      sourceType: compactPlanningText(item.sourceType, 30),
      urgencyTier: Number.isFinite(Number(item.urgencyTier)) ? Number(item.urgencyTier) : null,
      dueDate: item.dueDate ?? null,
      daysUntilDue: item.daysUntilDue ?? null,
      overdueDays: item.overdueDays ?? null,
      estimateMinutes: item.estimateMinutes ?? null,
      todoistDurationLabel: item.todoistDurationLabel ?? null,
      urgentTodoist: Boolean(item.urgentTodoist),
      applicationPlanningState: item.applicationPlanningState ?? null,
      priority: item.priority ?? null,
      scheduledMinutes: Number.isFinite(Number(item.scheduledMinutes)) ? Number(item.scheduledMinutes) : 0,
      reason: compactPlanningText(item.reason, 180),
    })),
    events: Array.isArray(today.fixedEvents)
      ? today.fixedEvents.filter((event) => !event?.isAllDay).slice(0, 4).map((event) => ({
          title: compactPlanningText(event.title, 80),
          start: compactPlanningText(event.startLocal || splitTimeRangeLabel(event.localRange)?.startLabel, 24),
          end: compactPlanningText(event.endLocal || splitTimeRangeLabel(event.localRange)?.endLabel, 24),
          localRange: compactPlanningText(event.localRange || [event.startLocal, event.endLocal].filter(Boolean).join('-'), 60),
          sourceEventId: compactPlanningText(event.id ?? event.eventId, 80),
        }))
      : [],
    allDayEvents: Array.isArray(today.fixedEvents)
      ? today.fixedEvents.filter((event) => event?.isAllDay).slice(0, 4).map((event) => ({
          title: compactPlanningText(event.title, 80),
          localStartDate: event.localStartDate ?? null,
          localEndDateExclusive: event.localEndDateExclusive ?? null,
          expandedDates: Array.isArray(event.expandedDates) ? event.expandedDates.slice(0, 10) : [],
          treatment: 'contextual_constraint',
        }))
      : [],
    mealWindows: Array.isArray(today.mealWindows)
      ? today.mealWindows.map((meal) => ({
          meal: /dinner/i.test(`${meal.label ?? ''} ${meal.name ?? ''}`) ? 'dinner' : /lunch/i.test(`${meal.label ?? ''} ${meal.name ?? ''}`) ? 'lunch' : '',
          localRange: compactPlanningText(meal.localRange, 60),
        })).filter((meal) => meal.meal && meal.localRange)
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
        end: block.end ?? null,
        localRange: normalizeActiveBlockRange(block.localRange, block.status),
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
      const applicationPlanningState = type === 'application' ? getApplicationPlanningStateForAi(card) : ''

      return !isCompletedCard(card) &&
        !['waiting', 'completed'].includes(applicationPlanningState) &&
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

function isWaitingLikeCard(card = {}) {
  return /\b(waiting|blocked|follow up|follow-up)\b/i.test(`${card.title ?? ''} ${card.summary ?? ''} ${card.detail ?? ''}`)
}

function shouldAllowWaitingAiEnhancement(card = {}) {
  const searchText = getCardSearchText(card)
  const title = String(card.title ?? '')
  const summary = String(card.summary ?? '')
  const waitingCount = Number(`${title} ${summary}`.match(/\b(\d+)\s+waiting\b/i)?.[1] ?? 0)
  const sourceWaitingCount = Math.max(
    Number(card.sourcePayload?.waitingItemsCount) || 0,
    Number(card.sourcePayload?.waitingTaskCount) || 0,
  )
  const isWaitingSummaryCard = /^waiting items$/i.test(title.trim()) || /\b\d+\s+waiting\b/i.test(summary)

  if (isWaitingSummaryCard && Math.max(waitingCount, sourceWaitingCount) < 2) {
    return false
  }

  return waitingCount >= 2 ||
    sourceWaitingCount >= 2 ||
    /\b(due today|due tomorrow|hard deadline|time-sensitive|follow up today|follow-up today)\b/i.test(searchText)
}

function shouldSkipSmallTaskAiEnhancement(card = {}, hasTodaySchedulePlan = false) {
  if (!hasTodaySchedulePlan || !card) {
    return false
  }

  const type = getCardType(card)
  const searchText = getCardSearchText(card)
  const estimatedMinutes = parseDurationMinutesFromLabel(`${card.estimatedTime ?? ''} ${card.summary ?? ''} ${card.detail ?? ''}`)
  const priority = Number(card.priority ?? card.urgency ?? card.sourcePayload?.priority)
  const explicitTypeText = `${type} ${card.cardType ?? ''} ${card.type ?? ''} ${card.sourcePayload?.type ?? ''}`
  const isProtectedNonTaskCard = /\b(today_schedule|lookahead_schedule|focus_block|topic|project|assignment|exam|weather|health|brown_event)\b/i.test(explicitTypeText)
  const isTaskLikeCard = !isProtectedNonTaskCard && (
    /\b(task|today_task|todoist|admin_task|todoist_task|do_today)\b/i.test(explicitTypeText) ||
    /\btodoist\b/i.test(String(card.source ?? card.sourcePayload?.source ?? ''))
  )
  const isSmallTask = isTaskLikeCard &&
    (estimatedMinutes === null || estimatedMinutes <= 15)
  const hasUniqueValue = Number.isFinite(priority) && priority >= 4 ||
    /\b(blocked|blocker|ambiguous|clarify|hard deadline|high priority|urgent|overdue)\b/i.test(searchText)

  return isSmallTask && !hasUniqueValue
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

function getAiSelectionScore(card) {
  const type = getCardType(card)
  const sourceType = String(card?.sourceMetadata?.sourceType ?? '').toLowerCase()
  const title = String(card?.title ?? '').toLowerCase()
  const summary = String(card?.summary ?? '').toLowerCase()
  const dueDate = card?.dueDate ? new Date(card.dueDate) : null
  const daysUntil = dueDate && !Number.isNaN(dueDate.getTime())
    ? getDaysUntilDate(card.dueDate, new Date())
    : null
  const normalizedTodoistPriority = String(card?.sourcePayload?.normalizedPriority ?? '').toUpperCase()
  const score = {
    today_schedule: 1000,
    assignment: 760,
    project: 700,
    admin: 670,
    application: 650,
    lookahead_schedule: 540,
    task: normalizedTodoistPriority === 'P1' ? 470 : normalizedTodoistPriority === 'P2' ? 420 : 300,
    brown_event: 260,
    health: 120,
    weather: 100,
    dining: 90,
    focus_block: 80,
  }[type] ?? 200
  const deadlineBoost = daysUntil !== null && daysUntil <= 0 ? 180 : daysUntil !== null && daysUntil <= 3 ? 90 : 0
  const workloadBoost = /\b([4-9]|1\d)\s*(?:h|hr|hour)|high estimated workload|6 hr|long\b/i.test(`${summary} ${card?.estimatedTime ?? ''}`)
    ? 55
    : 0
  const completedPenalty = isCompletedCard(card) ? -900 : 0
  const genericFocusPenalty = type === 'focus_block' && /\bchoose one focused task|open work block\b/.test(title) ? -500 : 0
  const sourcePenalty = ['weather', 'whoop', 'brown_dining'].includes(sourceType) ? -80 : 0

  return score + deadlineBoost + workloadBoost + completedPenalty + genericFocusPenalty + sourcePenalty
}

function isLowPriorityLongTodoistCard(card) {
  if (getCardType(card) !== 'task' || String(card?.source ?? '').toLowerCase() !== 'todoist') {
    return false
  }

  const normalizedPriority = String(card?.sourcePayload?.normalizedPriority ?? '').toUpperCase()
  const durationLabel = String(card?.sourcePayload?.todoistDurationLabel ?? '').toLowerCase()

  return ['P3', 'P4'].includes(normalizedPriority) && ['long', 'very long'].includes(durationLabel)
}

function sortCardsForAiSelection(entries) {
  return [...entries].sort((left, right) => {
    const leftScore = getAiSelectionScore(left.card)
    const rightScore = getAiSelectionScore(right.card)

    if (rightScore !== leftScore) {
      return rightScore - leftScore
    }

    return String(left.card?.title ?? '').localeCompare(String(right.card?.title ?? ''))
  })
}

export function buildAIInsightInput({
  cards,
  now = new Date(),
  whoopState = null,
  weather = null,
  cardHistorySummaries = [],
  userPreferences = '',
  userMemoryContext = '',
} = {}) {
  const safeCards = (Array.isArray(cards) ? cards : []).filter((card) => !isAiGeneratedOrEnrichedCard(card))
  const sectionedCards = safeCards.map((card) => ({
    card,
    section: getCardSection(card),
  }))
  const activeCards = sortCardsForAiSelection(
    sectionedCards
      .filter((entry) => entry.section === 'Active' && !isWaitingLikeCard(entry.card))
      .filter((entry) => !isLowPriorityLongTodoistCard(entry.card))
      .filter((entry) => !isCompletedCard(entry.card)),
  )
    .map((entry) => summarizeCard(entry.card, entry.section))
    .slice(0, 8)
  const needsReviewCards = sortCardsForAiSelection(
    sectionedCards
      .filter((entry) => entry.section === 'Needs Review' && !isWaitingLikeCard(entry.card))
      .filter((entry) => !isLowPriorityLongTodoistCard(entry.card))
      .filter((entry) => !isCompletedCard(entry.card)),
  )
    .map((entry) => summarizeCard(entry.card, entry.section))
    .slice(0, 7)
  const usedCardIds = new Set([...activeCards, ...needsReviewCards].map((card) => card.id))
  const lookAhead = getLookAheadSummary(safeCards)
  const todaySchedule = getTodayScheduleSummary(safeCards)
  const nextBestWorkQueue = buildNextBestWorkQueue(safeCards, now)
  const mandatoryInsightTargets = [
    todaySchedule
      ? {
          id: todaySchedule.id,
          title: todaySchedule.title,
          type: 'today_schedule',
          requirement: 'Include aiDailySchedulePlan with a brief and one chronological list. Preserve every factual calendar event unchanged, place 30-minute meals in meal windows, and use nextBestWorkQueue/rankedSchedulingItems before long optional recovery. If future active work fits, schedule a meaningful get-ahead block before wind-down.',
        }
      : null,
    lookAhead
      ? {
          id: lookAhead.id,
          title: lookAhead.title,
          type: 'lookahead_schedule',
          requirement: 'Focus on future days/events/deadlines/Brown events/workload. Identify open/light days as chances to get ahead on nextBestWorkQueue items. Deadline days should be final review/submission, not first major work. Do not repeat Today Schedule or add a Today row.',
        }
      : null,
  ].filter(Boolean)
  const focusBlocks = getFocusBlocks(safeCards)
  const healthContext = getHealthContext(whoopState, safeCards)
  const weatherImpacts = getWeatherImpacts(safeCards, weather)
  const examTopicReadiness = getExamTopicReadiness(safeCards)
  const waitingSummary = getWaitingSummary(safeCards)
  const staleWaitingItems = getStaleWaitingItems(waitingSummary)
  const aiEligibleStaleWaitingItems = staleWaitingItems.length >= 2 ? staleWaitingItems : []
  const staleSourcesIncludedInPrompt = safeCards
    .map((card) => {
      const metadata = card?.sourceMetadata && typeof card.sourceMetadata === 'object'
        ? card.sourceMetadata
        : null

      if (!metadata || !['stale', 'error'].includes(String(metadata.sourceHealth ?? '').toLowerCase())) {
        return null
      }

      return {
        source: compactText(metadata.sourceName || card.source || 'Unknown source', 60),
        sourceType: compactText(metadata.sourceType, 40),
        cardId: String(card.id ?? ''),
        title: compactText(card.title, 90),
        staleReason: metadata.sourceHealth === 'error'
          ? 'source refresh failed'
          : 'source snapshot is older than the freshness window',
        lastRefreshedAt: metadata.lastRefreshedAt ?? null,
      }
    })
    .filter(Boolean)
    .slice(0, 12)
  const sheetsStaleSources = staleSourcesIncludedInPrompt
    .filter((entry) => entry.source === 'Google Sheets' || entry.sourceType === 'sheets')
    .slice(0, 8)
  const sourceFreshness = {
    googleSheets: {
      fresh: sheetsStaleSources.length === 0,
      staleCardsInContext: sheetsStaleSources.length,
      staleSources: sheetsStaleSources,
    },
    staleSourcesIncludedInPrompt,
  }
  const overdueItems = getOverdueItems(safeCards, now)
  const passedButIncompleteExams = getPassedButIncompleteExams(safeCards, now)
  const highPressureSignalCount = [
    activeCards.length >= 6,
    needsReviewCards.length >= 5,
    overdueItems.length >= 2,
    aiEligibleStaleWaitingItems.length >= 2,
    passedButIncompleteExams.length >= 1,
    lookAhead?.days?.some((day) => Number(day.events) + Number(day.assignments) + Number(day.exams) >= 4),
  ].filter(Boolean).length
  const maxInlineInsights = highPressureSignalCount >= 2
    ? AI_INSIGHT_INLINE_MAX_LIMIT
    : AI_INSIGHT_INLINE_NORMAL_LIMIT
  for (const card of [...aiEligibleStaleWaitingItems, ...overdueItems, ...passedButIncompleteExams]) {
    if (card.id) {
      usedCardIds.add(card.id)
    }
  }
  const cardHistory = getCardHistoryPatterns(cardHistorySummaries)
  const localDate = getLocalDateKey(now, APP_LOCAL_TIMEZONE)
  const currentAiTargets = {
    todaySchedule: todaySchedule
      ? {
          cardId: todaySchedule.id,
          localDate,
        }
      : null,
    lookAhead: lookAhead
      ? {
          cardId: lookAhead.id,
          localDate,
        }
      : null,
    eligibleCards: safeCards
      .map((card) => ({
        cardId: String(card.id ?? ''),
        type: getCardType(card),
      }))
      .filter((entry) => entry.cardId),
  }
  const input = {
    localDate,
    localTime: getLocalClockLabel(now, APP_LOCAL_TIMEZONE),
    timezone: APP_LOCAL_TIMEZONE,
    timeInterpretationNote:
      'Use localDate/localTime/timezone for all user-facing today, tomorrow, due, schedule, and look-ahead labels. UTC timestamps are transport metadata and are not the user local day.',
    localTimePeriod: getLocalTimeLabel(now, APP_LOCAL_TIMEZONE),
    todaySchedule,
    nextBestWorkQueue,
    currentAiTargets,
    focusBlocks,
    activeCards,
    needsReviewCards,
    lookAhead,
    mandatoryInsightTargets,
    healthContext,
    weatherImpacts,
    examTopicReadiness,
    waitingSummary,
    sourceFreshness,
    staleWaitingItems: aiEligibleStaleWaitingItems,
    overdueItems,
    passedButIncompleteExams,
    cardHistory,
    userPreferences: compactText(userPreferences, 700),
    userMemoryContext: compactText(userMemoryContext, 900),
    inlineInsightPolicy: {
      normalTargetCount: '2-4',
      maxInlineInsights,
      display: 'Normal UI renders AI inside native card fields and rows. Header marker shows AI involvement; separate fallback text is only for cards without a native slot.',
      nativeEnhancementSlots: [
        'Today Schedule: aiDailySchedulePlan with brief plus one chronological day plan',
        'Focus Block/Project/Topic/Exam: nativeNextAction',
        'Assignment/Admin/Task: nativeTimingHint or nativeNextAction',
        'Waiting: nativeCleanupHint only with a specific item-level action',
        'Look Ahead: lookAheadDayPlans by future date only',
        'Brown Event: eventFitLabel',
        'Weather: weatherImpactLabel',
        'WHOOP: whoopPlanningLabel',
      ],
      selectionPriority: [
        'Today Schedule daily plan if present and useful',
        'active assignment/project/admin/application with a near deadline and meaningful time commitment',
        'clustered admin deadline groups',
        'Look Ahead future day rows if upcoming events, deadlines, Brown events, or shifts change planning',
        'short overdue high-priority Todoist tasks',
        'highly relevant Brown Events only when named, actionable, and schedule-compatible',
        'optional second project/topic only if it directly supports Today Schedule',
        'Waiting only if there is a specific concrete action for the actual waiting item or multiple stale waiting items require cleanup',
        'one pattern/cleanup standalone card only if no deterministic card owns it',
      ],
    },
    schedulingPriorityModel: {
      tiers: [
        'Tier 0 locked: calendar events, shifts, timed exams/events, appointments; preserve exact source time/title.',
        'Tier 1 must schedule: overdue/due-today assignments/projects/admin/applications, Todoist P1, imminent low-readiness exam review, hard due dates within 24h.',
        'Tier 2 should schedule soon: due next 2-3 days, Todoist P2, overdue topic reviews, weekly-minimum projects, approaching applications/admin.',
        'Tier 3 useful if time allows: Todoist P3, later high-priority projects, portfolio/resume, Brown Events, workout/recovery, cleanup.',
        'Tier 4 extra time only: far-future/low-priority projects, Todoist P4, vague/waiting items without a concrete action.',
      ],
      rules: [
        'Overdue or due-today source-backed work gets meaningful time before far-future projects or optional buffers.',
        'Use estimateMinutes and scheduledMinutes. <=120 min urgent work should usually be completed in one day if feasible; larger work gets 60-120 min blocks.',
        'Long work may use multiple blocks with a different 30-60 min task between blocks; avoid excessive context switching.',
        'Todoist P1 is must-schedule when feasible; P2 comes after source-backed overdue/due-today work; P3/P4 are optional filler only.',
        'Todoist API priority is inverted: value 4 is highest urgency, value 3 is high, value 2 is medium, and value 1 is low.',
        'Use Todoist duration labels for sizing: Very Quick 10-15, Quick 15-30, Moderate 30-60, Long 60-180, Very Long 180+.',
        'Do not schedule an ambiguous exam as a work block. Timed in-person exams appear only as locked calendar events; schedule review/prep only when backed by topics/study tasks.',
        'All-day events are contextual constraints, not locked timed blocks and not free-day signals. Vacation/travel/family/conference days should keep work light: quick tasks, topic review, light admin, short reading, or rest.',
        'Do not schedule waiting applications as active work. Submitted/reviewing applications are context only; interviewing is interview prep; offered is decision work.',
        'Optional buffer appears only after urgent/due work has meaningful coverage.',
        'Do not write "optional Brown event" unless an actual Brown Events item is named and fits the free block.',
        'If the plan already has Today Schedule rows, make Focus Block specific or omit generic focus language.',
        'On long shift days, high WHOOP readiness supports focused pre-shift work; workouts are optional when they crowd the main plan.',
        'Daily brief must explain why the final schedule gives time to the highest-ranked work and what waits.',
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
      staleWaitingItemsCount: aiEligibleStaleWaitingItems.length,
      overdueItemsCount: overdueItems.length,
      cardHistoryPatternsCount: cardHistory.length,
      whoopStatusIncluded: healthContext?.status ?? 'unavailable',
      estimatedTokenCount,
      sheetsStaleCardsInContext: sourceFreshness.googleSheets.staleCardsInContext,
      staleSourcesIncludedInPrompt,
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
        localTime: input.localTime,
        timezone: input.timezone,
        todaySchedule: todaySchedule?.title ?? null,
        focusBlocks: focusBlocks.length,
        activeCards: activeCards.map((card) => card.title),
        needsReviewCards: needsReviewCards.map((card) => card.title),
        lookAhead: lookAhead?.status ?? null,
        healthContext,
        overdueItems: overdueItems.map((card) => card.title),
        passedButIncompleteExams: passedButIncompleteExams.map((card) => card.title),
        staleWaitingItems: aiEligibleStaleWaitingItems.map((card) => card.title),
        sourceFreshness,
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
    return 'aiDailySchedulePlan'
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

function createOutputQualityDiagnostic() {
  return {
    invalidScheduleBlocksDetected: [],
    scheduleBlocksRepaired: [],
    scheduleBlocksRejected: [],
    invalidLookAheadRowsDetected: [],
    lookAheadRowsRepaired: [],
    lookAheadRowsRejected: [],
    truncatedTextDetected: [],
    zeroMinutePlanItemsDetected: [],
    genericLabelsDetected: [],
  }
}

function pushQualityEntry(list, entry, maxLength = 12) {
  if (!Array.isArray(list) || !entry) {
    return
  }

  const normalizedEntry = typeof entry === 'string'
    ? compactText(entry, 140)
    : Object.fromEntries(
        Object.entries(entry).map(([key, value]) => [
          key,
          typeof value === 'string' ? compactText(value, 180) : value,
        ]),
      )
  const entryKey = stableStringify(normalizedEntry)

  if (!list.some((item) => stableStringify(item) === entryKey)) {
    list.push(normalizedEntry)
  }

  if (list.length > maxLength) {
    list.length = maxLength
  }
}

function pushUniqueDiagnosticValue(list, value) {
  const text = compactText(value, 120)

  if (text && !list.includes(text)) {
    list.push(text)
  }
}

function hasUnfinishedOrTruncatedText(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()

  if (!text) {
    return false
  }

  const singleQuotes = (text.match(/'/g) ?? []).length
  const doubleQuotes = (text.match(/"/g) ?? []).length

  return (
    /[\u2026]$|\.\.\.$/.test(text) ||
    /['"`]$/.test(text) ||
    /[,;:([{/-]$/.test(text) ||
    /\b(save|avoid|use|treat|because|for|with|and|or|then|big)$/i.test(text) ||
    singleQuotes % 2 === 1 ||
    doubleQuotes % 2 === 1
  )
}

function getInvalidGenericScheduleLabelMatch(value) {
  const text = String(value ?? '').trim().toLowerCase()
  const dynamicGenericPatterns = [
    /\buse\s+(?:the|this|your)?\s*(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*[-\u2012-\u2015]\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*)?block\b/i,
    /\buse\s+the\s+\d{1,2}(?::\d{2})?\s*[-\u2012-\u2015]\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s+block\b/i,
    /\buse\s+the\s+block\b/i,
    /\bfocused\s+progress\b/i,
    /\bdeep\s+work\b/i,
    /\bchoose\s+one\s+focused\s+task\b/i,
    /\bpacking\s*\/\s*admin\b/i,
    /\bfinish\s+packing\s*\/\s*admin\b/i,
  ]

  if (!text) {
    return ''
  }

  return getGenericAiLabelMatch(text) ||
    dynamicGenericPatterns.find((pattern) => pattern.test(text))?.source ||
    ''
}

function parseDurationMinutesFromLabel(value) {
  const match = String(value ?? '').match(/\b(\d+)\s*m(?:in(?:ute)?s?)?\b/i)
  const minutes = match ? Number(match[1]) : null

  return Number.isFinite(minutes) ? Math.round(minutes) : null
}

function parseWorkEstimateMinutes(value) {
  const text = String(value ?? '').toLowerCase()
  const hours = [...text.matchAll(/\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/g)]
    .reduce((total, match) => total + Number(match[1]) * 60, 0)
  const minutes = [...text.matchAll(/\b(\d+)\s*(?:m|min|mins|minute|minutes)\b/g)]
    .reduce((total, match) => total + Number(match[1]), 0)
  const total = hours + minutes

  return Number.isFinite(total) && total > 0 ? Math.round(total) : null
}

function splitTimeRangeLabel(value) {
  const text = compactText(value, 80)
  const match = text.match(/(.+?)\s*[-\u2012-\u2015]\s*(.+)$/)

  return match
    ? {
        startLabel: compactText(match[1], 24),
        endLabel: compactText(match[2], 24),
      }
    : null
}

function getMeridiem(value) {
  return String(value ?? '').match(/\b(am|pm)\b/i)?.[1]?.toLowerCase() ?? ''
}

function parseClockLabelToMinutes(value, fallbackMeridiem = '') {
  const match = String(value ?? '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i)

  if (!match) {
    return null
  }

  let hour = Number(match[1])
  const minute = Number(match[2] ?? 0)
  const meridiem = String(match[3] || fallbackMeridiem || '').toLowerCase()

  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return null
  }

  if (meridiem === 'pm' && hour < 12) {
    hour += 12
  } else if (meridiem === 'am' && hour === 12) {
    hour = 0
  }

  return hour * 60 + minute
}

function formatMinutesAsClockLabel(totalMinutes) {
  if (!Number.isFinite(totalMinutes)) {
    return ''
  }

  const normalizedMinutes = ((Math.round(totalMinutes) % 1440) + 1440) % 1440
  const hour24 = Math.floor(normalizedMinutes / 60)
  const minute = normalizedMinutes % 60
  const meridiem = hour24 >= 12 ? 'PM' : 'AM'
  const hour12 = hour24 % 12 || 12

  return `${hour12}:${String(minute).padStart(2, '0')} ${meridiem}`
}

function normalizeTimeRangeText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[\u2012-\u2015]/g, '-')
    .trim()
}

function normalizePlanTitleKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function getScheduleContextForCard(card = {}) {
  return card?.sourcePayload?.scheduleContext ?? {}
}

function getSourceCalendarEventsForDailyPlan(card = {}) {
  const fixedEvents = getScheduleContextForCard(card)?.today?.fixedEvents ?? []

  return (Array.isArray(fixedEvents) ? fixedEvents : [])
    .filter((event) => !event?.isAllDay)
    .map((event) => {
      const range = splitTimeRangeLabel(
        event.localRange || [event.startLocal, event.endLocal].filter(Boolean).join('-'),
      )
      const start = compactText(event.startLocal || range?.startLabel, 24)
      const end = compactText(event.endLocal || range?.endLabel, 24)
      const endMeridiem = getMeridiem(end)

      return {
        title: compactText(event.title, 95),
        start,
        end,
        sourceEventId: String(event.id ?? event.eventId ?? ''),
        startMinutes: parseClockLabelToMinutes(start, getMeridiem(start) || endMeridiem),
        endMinutes: parseClockLabelToMinutes(end, endMeridiem),
      }
    })
    .filter((event) => event.title && event.start && event.end)
}

function getSourceStatusForContextItem(item = {}) {
  return compactText(
    item.status ||
      item.state ||
      item.sourceStatus ||
      item.progressStatus ||
      item.rawStatus ||
      item.decisionLabel ||
      item.summary,
    80,
  ) || null
}

function getSourceItemTitle(item = {}) {
  return compactText(
    item.title ||
      item.name ||
      item.assignment ||
      item.project ||
      item.topic ||
      item.taskTitle ||
      item.projectTitle ||
      item.assignmentTitle,
    100,
  )
}

function getDailyPlanSourceItems(card = {}, targetCards = []) {
  const today = getScheduleContextForCard(card)?.today ?? {}
  const sourceItems = [
    ...(Array.isArray(today.rankedSchedulingItems) ? today.rankedSchedulingItems : []),
    ...(Array.isArray(today.deadlines) ? today.deadlines : []),
    ...(Array.isArray(today.todoistDueToday) ? today.todoistDueToday : []),
    ...(Array.isArray(today.todoistActionableToday) ? today.todoistActionableToday : []),
    ...(Array.isArray(targetCards) ? targetCards : []),
  ]
  const seenKeys = new Set()

  return sourceItems
    .map((item) => {
      const title = getSourceItemTitle(item)
      const id = String(item?.id ?? item?.cardId ?? item?.sourceCardId ?? '').trim() || null
      const key = `${id ?? ''}:${normalizePlanTitleKey(title)}`

      if (!title || seenKeys.has(key)) {
        return null
      }

      seenKeys.add(key)
      return {
        sourceItemId: id,
        title,
        sourceStatus: getSourceStatusForContextItem(item),
      }
    })
    .filter(Boolean)
}

function contextTextMarksTitleCompleted(contextText = '', title = '') {
  const normalizedTitle = normalizePlanTitleKey(title)
  const normalizedContext = normalizePlanTitleKey(contextText)

  if (!normalizedTitle || !normalizedContext.includes(normalizedTitle)) {
    return false
  }

  const completionPattern = /\b(completed|complete|done|finished|submitted|turned in|wrapped|cleared)\b/i
  const contradictionPattern = /\b(not completed|not complete|not done|unfinished|still incomplete|still in progress|needs work|not submitted)\b/i
  const titlePattern = title
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+')
  const sourceText = String(contextText ?? '')
  const directPattern = new RegExp(`(?:${titlePattern}.{0,80}${completionPattern.source})|(?:${completionPattern.source}.{0,80}${titlePattern})`, 'i')
  const contradictionNearTitle = new RegExp(`(?:${titlePattern}.{0,80}${contradictionPattern.source})|(?:${contradictionPattern.source}.{0,80}${titlePattern})`, 'i')

  return directPattern.test(sourceText) && !contradictionNearTitle.test(sourceText)
}

function getDailyPlanContextOverrides({ card = {}, targetCards = [], userMemoryContext = '' } = {}) {
  const contextText = String(userMemoryContext ?? '')

  if (!contextText.trim()) {
    return []
  }

  return getDailyPlanSourceItems(card, targetCards)
    .filter((item) => contextTextMarksTitleCompleted(contextText, item.title))
    .map((item) => ({
      sourceItemId: item.sourceItemId,
      title: item.title,
      overrideType: 'completed',
      sourceStatus: item.sourceStatus,
      contextStatus: 'completed',
      applied: true,
      reason: item.sourceStatus && !/\b(done|complete|completed|submitted|finished)\b/i.test(item.sourceStatus)
        ? `${item.title} appears completed from AI context. Update the source sheet when convenient.`
        : `${item.title} appears completed from AI context.`,
    }))
}

function contextOverrideMatchesTitle(override = {}, title = '') {
  return override?.applied &&
    override.overrideType === 'completed' &&
    planTitleMatchesRankedItem(title, override.title)
}

function isCompletedByContextOverride(title = '', contextOverrides = []) {
  return contextOverrides.some((override) => contextOverrideMatchesTitle(override, title))
}

function removeCompletedContextRows(items = [], contextOverrides = [], diagnostic = createDailyPlanValidationDiagnostic()) {
  if (!contextOverrides.length) {
    return items
  }

  return items.filter((item) => {
    const override = contextOverrides.find((entry) => contextOverrideMatchesTitle(entry, item.title))

    if (!override) {
      return true
    }

    diagnostic.scheduleValidationRepairs.push({
      reason: `${override.title} was removed because AI context marks it completed.`,
      before: `${item.start}-${item.end} ${item.title}`,
      after: '',
    })

    return false
  })
}

function getContextFilteredScheduleCard(card = {}, contextOverrides = []) {
  if (!contextOverrides.length) {
    return card
  }

  const scheduleContext = getScheduleContextForCard(card)
  const today = scheduleContext.today ?? {}
  const filterItems = (items) =>
    (Array.isArray(items) ? items : []).filter((item) => !isCompletedByContextOverride(getSourceItemTitle(item), contextOverrides))

  return {
    ...card,
    sourcePayload: {
      ...(card?.sourcePayload ?? {}),
      scheduleContext: {
        ...scheduleContext,
        today: {
          ...today,
          rankedSchedulingItems: filterItems(today.rankedSchedulingItems),
          deadlines: filterItems(today.deadlines),
          todoistDueToday: filterItems(today.todoistDueToday),
          todoistActionableToday: filterItems(today.todoistActionableToday),
        },
      },
    },
  }
}

function getContextFilteredTargetCards(targetCards = [], contextOverrides = []) {
  if (!contextOverrides.length) {
    return targetCards
  }

  return (Array.isArray(targetCards) ? targetCards : [])
    .filter((card) => {
      const type = getCardType(card)

      if (isTodayScheduleCardForAi(card) || type === 'lookahead_schedule') {
        return true
      }

      return !isCompletedByContextOverride(card?.title, contextOverrides)
    })
    .map((card) => isTodayScheduleCardForAi(card)
      ? getContextFilteredScheduleCard(card, contextOverrides)
      : card)
}

function getMealWindowsForDailyPlan(card = {}) {
  const mealWindows = getScheduleContextForCard(card)?.today?.mealWindows ?? []

  return (Array.isArray(mealWindows) ? mealWindows : [])
    .map((meal) => {
      const range = splitTimeRangeLabel(meal.localRange)
      const start = compactText(meal.startLocal || range?.startLabel, 24)
      const end = compactText(meal.endLocal || range?.endLabel, 24)
      const endMeridiem = getMeridiem(end)
      const mealName = /dinner/i.test(`${meal.label ?? ''} ${meal.name ?? ''}`)
        ? 'dinner'
        : /lunch/i.test(`${meal.label ?? ''} ${meal.name ?? ''}`)
          ? 'lunch'
          : ''

      return {
        meal: mealName,
        title: mealName ? mealName[0].toUpperCase() + mealName.slice(1) : compactText(meal.label, 40),
        start,
        end,
        startMinutes: parseClockLabelToMinutes(start, getMeridiem(start) || endMeridiem),
        endMinutes: parseClockLabelToMinutes(end, endMeridiem),
      }
    })
    .filter((meal) => meal.meal && meal.startMinutes !== null && meal.endMinutes !== null)
}

function getTodayDueItemTitlesForDailyPlan(card = {}) {
  const today = getScheduleContextForCard(card)?.today ?? {}
  const rankedItems = Array.isArray(today.rankedSchedulingItems) ? today.rankedSchedulingItems : []
  const rankedDueTitles = rankedItems
    .filter((item) =>
      Number(item?.urgencyTier) <= 1 &&
        !['calendar', 'exam'].includes(String(item?.sourceType ?? '').toLowerCase()),
    )
    .map((item) => compactText(item?.title, 80))
    .filter(Boolean)

  if (rankedDueTitles.length) {
    return rankedDueTitles
  }

  return [
    ...(Array.isArray(today.deadlines) ? today.deadlines : []),
    ...(Array.isArray(today.todoistDueToday) ? today.todoistDueToday : []),
  ]
    .map((item) => compactText(item?.title, 80))
    .filter(Boolean)
}

function getTodayDueItemsForDailyPlan(card = {}) {
  const today = getScheduleContextForCard(card)?.today ?? {}
  const rankedItems = Array.isArray(today.rankedSchedulingItems) ? today.rankedSchedulingItems : []
  const rankedDueItems = rankedItems
    .filter((item) =>
      Number(item?.urgencyTier) <= 1 &&
        !['calendar', 'exam'].includes(String(item?.sourceType ?? '').toLowerCase()),
    )
    .map((item) => ({
      title: compactText(item?.title, 80),
      id: String(item?.id ?? '').trim(),
    }))
    .filter((item) => item.title)

  if (rankedDueItems.length) {
    return rankedDueItems
  }

  return [
    ...(Array.isArray(today.deadlines) ? today.deadlines : []),
    ...(Array.isArray(today.todoistDueToday) ? today.todoistDueToday : []),
  ]
    .map((item) => ({
      title: compactText(item?.title, 80),
      id: String(item?.id ?? item?.cardId ?? item?.sourceCardId ?? '').trim(),
    }))
    .filter((item) => item.title)
}

function intervalsOverlap(left = {}, right = {}) {
  return (
    left.startMinutes !== null &&
    left.endMinutes !== null &&
    right.startMinutes !== null &&
    right.endMinutes !== null &&
    left.startMinutes < right.endMinutes &&
    right.startMinutes < left.endMinutes
  )
}

function dailyPlanItemDurationMinutes(item = {}) {
  return item.startMinutes !== null && item.endMinutes !== null && item.endMinutes > item.startMinutes
    ? item.endMinutes - item.startMinutes
    : null
}

function planTitleMatchesRankedItem(planTitle, rankedTitle) {
  const planKey = normalizePlanTitleKey(planTitle)
  const rankedKey = normalizePlanTitleKey(rankedTitle)
  const rankedTokens = rankedKey.split(' ').filter((token) => token.length >= 4)

  return Boolean(
    planKey &&
      rankedKey &&
      (planKey.includes(rankedKey) ||
        rankedKey.includes(planKey) ||
        rankedTokens.some((token) => planKey.includes(token))),
  )
}

function getScheduledMinutesForRankedItem(item = {}, planItems = []) {
  return planItems.reduce((total, planItem) => {
    if (!planTitleMatchesRankedItem(planItem.title, item.title)) {
      return total
    }

    return total + (dailyPlanItemDurationMinutes(planItem) ?? 0)
  }, 0)
}

function buildSchedulingDecisionsForDailyPlan(card = {}, planItems = []) {
  const rankedItems = getScheduleContextForCard(card)?.today?.rankedSchedulingItems ?? []

  return (Array.isArray(rankedItems) ? rankedItems : [])
    .filter((item) => Number(item?.urgencyTier) >= 1)
    .slice(0, 16)
    .map((item) => {
      const scheduledMinutes = getScheduledMinutesForRankedItem(item, planItems)

      return {
        title: compactText(item.title, 100),
        scheduled: scheduledMinutes > 0,
        scheduledMinutes,
        reason: compactText(item.reason, 180),
        skippedReason: scheduledMinutes > 0
          ? ''
          : Number(item.urgencyTier) <= 2
            ? 'No matching Today Schedule row after repair.'
            : 'Lower-tier item left for extra time only.',
      }
    })
}

function isScheduleBackedRecoveryOrRestLabel(title) {
  return /\b(recovery|recover|rest|fatigue|vacation|travel|sleep|wind down|no source-backed work|after named work)\b/i
    .test(String(title ?? ''))
}

function getUrgentCapacityStateForDailyPlan(card = {}, scheduledItems = []) {
  const urgentItems = scheduledItems.filter((item) =>
    Number(item.urgencyTier) <= 1 &&
      !['calendar', 'exam'].includes(String(item.sourceType ?? '').toLowerCase()),
  )
  const requiredMinutes = urgentItems.reduce((total, item) =>
    total + Math.min(Number(item.scheduledMinutes) || Number(item.estimateMinutes) || 60, 60),
  0)
  const renderedMinutes = urgentItems.reduce((total, item) =>
    total + Math.max(0, Number(item.renderedMinutes) || 0),
  0)
  const availableMinutes = getUsableBlocksForDailyPlan(card).reduce((total, block) =>
    total + Math.max(0, Number(block.durationMinutes) || 0),
  0)
  const targetMinutes = Math.min(requiredMinutes, availableMinutes)

  return {
    availableMinutes,
    renderedMinutes,
    requiredMinutes,
    filledAvailableCapacity: targetMinutes > 0 && renderedMinutes >= Math.max(20, targetMinutes - 15),
  }
}

function getPriorityViolationsForDailyPlan(card = {}, planItems = []) {
  const rankedItems = getScheduleContextForCard(card)?.today?.rankedSchedulingItems ?? []
  const scheduledItems = (Array.isArray(rankedItems) ? rankedItems : []).map((item) => ({
    ...item,
    renderedMinutes: getScheduledMinutesForRankedItem(item, planItems),
  }))
  const urgentCapacityState = getUrgentCapacityStateForDailyPlan(card, scheduledItems)
  const urgentUnderAllocated = scheduledItems.filter((item) =>
    Number(item.urgencyTier) <= 1 &&
      !['calendar', 'exam'].includes(String(item.sourceType ?? '').toLowerCase()) &&
      item.renderedMinutes < Math.min(Number(item.scheduledMinutes) || Number(item.estimateMinutes) || 60, 60),
  )
  const overdueUnderAllocated = scheduledItems.filter((item) =>
    Number(item.overdueDays) > 0 &&
      !['calendar', 'exam'].includes(String(item.sourceType ?? '').toLowerCase()) &&
      item.renderedMinutes < Math.min(Number(item.estimateMinutes) || 60, 60),
  )
  const violations = []
  const farFutureScheduled = scheduledItems.find((item) =>
    Number(item.urgencyTier) >= 4 && item.renderedMinutes > 0,
  )
  const overdueItem = overdueUnderAllocated[0]

  if (farFutureScheduled && overdueItem) {
    violations.push({
      type: 'far_future_over_overdue',
      details: `${farFutureScheduled.title} received time while overdue ${overdueItem.title} was under-allocated.`,
      repaired: false,
    })
  }

  const optionalBeforeUrgent = planItems.find((item, index) =>
    !item.locked &&
      /\b(optional|buffer|open|free)\b/i.test(item.title) &&
      urgentUnderAllocated.some((urgentItem) =>
        !planItems.slice(0, index + 1).some((priorItem) => planTitleMatchesRankedItem(priorItem.title, urgentItem.title)),
      ),
  )
  if (optionalBeforeUrgent) {
    violations.push({
      type: 'buffer_before_urgent',
      details: `${optionalBeforeUrgent.title} appeared before urgent work had meaningful coverage.`,
      repaired: urgentCapacityState.filledAvailableCapacity,
    })
  }

  const nonP1TodoistScheduled = scheduledItems.find((item) =>
    String(item.sourceType).toLowerCase() === 'todoist' &&
      Number(item.urgencyTier) > 1 &&
      item.renderedMinutes > 0 &&
      urgentUnderAllocated.length,
  )
  if (nonP1TodoistScheduled) {
    violations.push({
      type: 'nonurgent_todoist_over_deadline',
      details: `${nonP1TodoistScheduled.title} was scheduled while stronger deadline work was under-allocated.`,
      repaired: urgentCapacityState.filledAvailableCapacity,
    })
  }

  const ignoredEstimate = scheduledItems.find((item) =>
    Number(item.urgencyTier) <= 2 &&
      Number(item.estimateMinutes) > 0 &&
      Number(item.estimateMinutes) <= 120 &&
      item.renderedMinutes > 0 &&
      item.renderedMinutes < Math.min(45, Number(item.estimateMinutes)),
  )
  if (ignoredEstimate) {
    violations.push({
      type: 'estimate_ignored',
      details: `${ignoredEstimate.title} has a ${ignoredEstimate.estimateMinutes} min estimate but only ${ignoredEstimate.renderedMinutes} min scheduled.`,
      repaired: urgentCapacityState.filledAvailableCapacity && Number(ignoredEstimate.urgencyTier) <= 1,
    })
  }

  const tokenLargeOverdue = scheduledItems.find((item) =>
    Number(item.overdueDays) > 0 &&
      Number(item.estimateMinutes) > 120 &&
      item.renderedMinutes > 0 &&
      item.renderedMinutes < 60,
  )
  if (tokenLargeOverdue) {
    violations.push({
      type: 'token_time_for_large_overdue',
      details: `${tokenLargeOverdue.title} is large and overdue but received only ${tokenLargeOverdue.renderedMinutes} min.`,
      repaired: false,
    })
  }

  const ambiguousExamBlock = planItems.find((item) =>
    item.kind !== 'calendar_event' &&
      /\b(exam|quiz|midterm|final|test)\b/i.test(item.title) &&
      !/\b(review|prep|study|active recall|practice)\b/i.test(item.title),
  )
  if (ambiguousExamBlock) {
    violations.push({
      type: 'ambiguous_exam_scheduled',
      details: `${ambiguousExamBlock.title} was scheduled as a work block instead of review/prep.`,
      repaired: false,
    })
  }

  return violations.slice(0, 8)
}

function isAmbiguousExamWorkBlock(item = {}) {
  return item.kind !== 'calendar_event' &&
    /\b(exam|quiz|midterm|final|test)\b/i.test(item.title) &&
    !/\b(review|prep|study|active recall|practice)\b/i.test(item.title)
}

function repairAmbiguousExamWorkBlocks(items = [], diagnostic = createDailyPlanValidationDiagnostic()) {
  return items.map((item) => {
    if (!isAmbiguousExamWorkBlock(item)) {
      return item
    }

    const repairedTitle = `${item.title} review`
    diagnostic.priorityViolationsDetected.push({
      type: 'ambiguous_exam_scheduled',
      details: `${item.title} was rewritten as review/prep instead of scheduling the exam itself.`,
      repaired: true,
    })

    return {
      ...item,
      title: repairedTitle,
      reason: [item.reason, 'Repaired ambiguous exam block into review/prep.'].filter(Boolean).join(' '),
    }
  })
}

function getDailyPlanItemKind(rawKind, title = '') {
  const normalizedKind = String(rawKind ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_')

  if (DAILY_SCHEDULE_ITEM_KINDS.has(normalizedKind)) {
    return normalizedKind
  }

  if (/\b(lunch|dinner|breakfast)\b/i.test(title)) {
    return 'meal'
  }

  if (/\b(buffer|transition|wrap)\b/i.test(title)) {
    return 'buffer'
  }

  if (/\b(optional|if finished|if work is finished|if done)\b/i.test(title)) {
    return 'optional'
  }

  return 'task'
}

function createDailyPlanValidationDiagnostic() {
  return {
    sourceCalendarEvents: [],
    renderedCalendarEvents: [],
    omittedCalendarEvents: [],
    aiSuggestedItems: [],
    mealWindowsSeen: [],
    mealsScheduled: [],
    freeTimeInsideMealWindowsUsed: [],
    workoutStatus: 'unknown',
    workoutScheduled: false,
    workoutScheduleReason: null,
    largeVagueBlocksDetected: [],
    shortTaskBlocksDetected: [],
    mixedWorkTypeRows: [],
    waitingApplicationRowsRemoved: [],
    briefMentionsMissingScheduleItems: [],
    priorityViolationsDetected: [],
    scheduleValidationRepairs: [],
    duplicateScheduledItems: [],
    durationCapViolations: [],
    renderedScheduleSource: 'ai',
    fallbackUsed: false,
    invalidRenderBlocked: false,
    schedulingDecisions: [],
    usableBlocksSeen: [],
    usableBlocksCovered: [],
    omittedMajorBlocks: [],
    unexplainedGaps: [],
    unsupportedEventMentions: [],
    briefValidation: {
      passed: true,
      issues: [],
      repairedBrief: null,
    },
    contextOverridesApplied: [],
    chronological: false,
    validationPassed: false,
    validationFailureReasons: [],
  }
}

function normalizeDailyPlanItem(rawItem = {}, targetSet = new Set(), fallbackKind = '') {
  const title = compactNativeLabel(rawItem.title ?? rawItem.label ?? rawItem.name, 95)
  const start = compactText(rawItem.start ?? rawItem.startLabel, 24)
  const end = compactText(rawItem.end ?? rawItem.endLabel, 24)
  const endMeridiem = getMeridiem(end)
  const startMinutes = parseClockLabelToMinutes(start, getMeridiem(start) || endMeridiem)
  const endMinutes = parseClockLabelToMinutes(end, endMeridiem)
  const kind = getDailyPlanItemKind(rawItem.kind || fallbackKind, title)
  const locked = Boolean(rawItem.locked || kind === 'calendar_event')

  if (!title || !start || !end || startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
    return null
  }

  return {
    start,
    end,
    title,
    kind,
    sourceCardIds: normalizeSourceCardIds(rawItem.sourceCardIds, targetSet),
    sourceEventId: compactText(rawItem.sourceEventId, 120),
    locked,
    aiSuggested: rawItem.aiSuggested !== false && kind !== 'calendar_event',
    reason: compactText(rawItem.reason, 140),
    startMinutes,
    endMinutes,
  }
}

function getCalendarEventPlanItem(event = {}) {
  return {
    start: event.start,
    end: event.end,
    title: event.title,
    kind: 'calendar_event',
    sourceCardIds: [],
    sourceEventId: event.sourceEventId || '',
    locked: true,
    aiSuggested: false,
    reason: 'Locked source calendar event.',
    startMinutes: event.startMinutes,
    endMinutes: event.endMinutes,
  }
}

function coalesceShortDailyPlanItems(items = []) {
  const sortedItems = [...items].sort((left, right) => left.startMinutes - right.startMinutes)
  const result = []

  for (let index = 0; index < sortedItems.length; index += 1) {
    const item = sortedItems[index]
    const duration = dailyPlanItemDurationMinutes(item)
    const next = sortedItems[index + 1]
    const nextDuration = dailyPlanItemDurationMinutes(next)
    const canGroupWithNext =
      item &&
      next &&
      !item.locked &&
      !next.locked &&
      item.kind !== 'meal' &&
      next.kind !== 'meal' &&
      duration !== null &&
      duration < 20 &&
      item.endMinutes === next.startMinutes &&
      nextDuration !== null &&
      nextDuration < 30

    if (canGroupWithNext) {
      result.push({
        ...item,
        end: next.end,
        title: getConcretePlanTitleForDueItems([item, next]),
        kind: 'task',
        sourceCardIds: [...new Set([...(item.sourceCardIds ?? []), ...(next.sourceCardIds ?? [])])].slice(0, 4),
        reason: [item.reason, next.reason].filter(Boolean).join(' '),
        endMinutes: next.endMinutes,
      })
      index += 1
      continue
    }

    if (
      item &&
      !item.locked &&
      item.kind !== 'meal' &&
      duration !== null &&
      duration < 20 &&
      !/\b(buffer|transition|wrap)\b/i.test(item.title)
    ) {
      const following = next ?? null
      const proposedEndMinutes = item.startMinutes + 20
      if (!following || proposedEndMinutes <= following.startMinutes) {
        result.push({
          ...item,
          end: formatMinutesAsClockLabel(proposedEndMinutes),
          endMinutes: proposedEndMinutes,
        })
        continue
      }
    }

    result.push(item)
  }

  return result
}

function findMealSlot(windowEntry, items = []) {
  const blockedItems = items.filter((item) => item.locked || item.kind === 'calendar_event')
  const latestStart = windowEntry.endMinutes - 30

  for (let start = windowEntry.startMinutes; start <= latestStart; start += 15) {
    const candidate = { startMinutes: start, endMinutes: start + 30 }
    const overlapsLocked = blockedItems.some((item) => intervalsOverlap(candidate, item))

    if (!overlapsLocked) {
      return candidate
    }
  }

  return null
}

function getUsableBlocksForDailyPlan(card = {}) {
  const blocks = getScheduleContextForCard(card)?.today?.openBlocks ?? []

  return (Array.isArray(blocks) ? blocks : [])
    .map((block) => {
      const range = splitTimeRangeLabel(block.localRange)
      const start = compactText(block.startLocal || range?.startLabel, 24)
      const end = compactText(block.endLocal || range?.endLabel, 24)
      const endMeridiem = getMeridiem(end)
      const startMinutes = parseClockLabelToMinutes(start, getMeridiem(start) || endMeridiem)
      const endMinutes = parseClockLabelToMinutes(end, endMeridiem)
      const durationMinutes = Number.isFinite(Number(block.durationMinutes))
        ? Math.round(Number(block.durationMinutes))
        : startMinutes !== null && endMinutes !== null && endMinutes > startMinutes
          ? endMinutes - startMinutes
          : null

      return {
        id: String(block.id ?? block.localRange ?? ''),
        start,
        end,
        startMinutes,
        endMinutes,
        durationMinutes,
      }
    })
    .filter((block) => block.id && block.startMinutes !== null && block.endMinutes !== null && block.durationMinutes)
}

function getDailyPlanSleepEndMinutes(card = {}) {
  const today = getScheduleContextForCard(card)?.today ?? {}
  const labels = [
    today.sleepTimeLocal,
    today.sleepCutoffLocal,
    today.preferredSleepTimeLocal,
    today.preferredSleepTime,
  ]
    .map((label) => compactText(label, 24))
    .filter(Boolean)

  for (const label of labels) {
    const hasMeridiem = Boolean(getMeridiem(label))
    const parsed = parseClockLabelToMinutes(label, hasMeridiem ? '' : 'pm')
    if (parsed !== null && parsed > 12 * 60) {
      return parsed
    }
  }

  return 22 * 60 + 30
}

function mergeDailyPlanGaps(gaps = []) {
  const sortedGaps = (Array.isArray(gaps) ? gaps : [])
    .filter((gap) =>
      Number.isFinite(Number(gap?.startMinutes)) &&
        Number.isFinite(Number(gap?.endMinutes)) &&
        Number(gap.endMinutes) - Number(gap.startMinutes) >= 20,
    )
    .map((gap) => ({
      ...gap,
      startMinutes: Number(gap.startMinutes),
      endMinutes: Number(gap.endMinutes),
    }))
    .sort((left, right) => left.startMinutes - right.startMinutes || left.endMinutes - right.endMinutes)
  const merged = []

  for (const gap of sortedGaps) {
    const previous = merged[merged.length - 1]
    if (previous && gap.startMinutes <= previous.endMinutes) {
      previous.endMinutes = Math.max(previous.endMinutes, gap.endMinutes)
      previous.end = formatMinutesAsClockLabel(previous.endMinutes)
      previous.durationMinutes = previous.endMinutes - previous.startMinutes
      continue
    }

    merged.push({
      ...gap,
      start: gap.start || formatMinutesAsClockLabel(gap.startMinutes),
      end: gap.end || formatMinutesAsClockLabel(gap.endMinutes),
      durationMinutes: gap.endMinutes - gap.startMinutes,
    })
  }

  return merged
}

function getPlanningWindowRowGapsForDailyPlan(items = [], card = {}) {
  const sortedItems = (Array.isArray(items) ? items : [])
    .filter((item) =>
      Number.isFinite(Number(item?.startMinutes)) &&
        Number.isFinite(Number(item?.endMinutes)) &&
        Number(item.endMinutes) > Number(item.startMinutes),
    )
    .map((item) => ({
      ...item,
      startMinutes: Number(item.startMinutes),
      endMinutes: Number(item.endMinutes),
    }))
    .sort((left, right) => left.startMinutes - right.startMinutes || left.endMinutes - right.endMinutes)

  if (!sortedItems.length) {
    return []
  }

  const sleepEndMinutes = getDailyPlanSleepEndMinutes(card)
  const gaps = []
  let cursor = sortedItems[0].endMinutes

  for (const item of sortedItems.slice(1)) {
    if (item.startMinutes - cursor >= 20 && cursor < sleepEndMinutes) {
      gaps.push({
        id: `planning-window-${cursor}-${Math.min(item.startMinutes, sleepEndMinutes)}`,
        startMinutes: cursor,
        endMinutes: Math.min(item.startMinutes, sleepEndMinutes),
        block: {
          id: 'planning-window',
          startMinutes: sortedItems[0].startMinutes,
          endMinutes: sleepEndMinutes,
          durationMinutes: sleepEndMinutes - sortedItems[0].startMinutes,
        },
      })
    }

    if (item.endMinutes > cursor) {
      cursor = item.endMinutes
    }
  }

  if (sleepEndMinutes - cursor >= 20) {
    gaps.push({
      id: `planning-window-${cursor}-${sleepEndMinutes}`,
      startMinutes: cursor,
      endMinutes: sleepEndMinutes,
      block: {
        id: 'planning-window',
        startMinutes: sortedItems[0].startMinutes,
        endMinutes: sleepEndMinutes,
        durationMinutes: sleepEndMinutes - sortedItems[0].startMinutes,
      },
    })
  }

  return gaps
}

function getBlockCoverage(block = {}, items = []) {
  const overlappingItems = items.filter((item) =>
    item.kind !== 'meal' &&
      item.startMinutes !== null &&
      item.endMinutes !== null &&
      item.startMinutes < block.endMinutes &&
      item.endMinutes > block.startMinutes,
  )

  if (!overlappingItems.length) {
    return {
      coverage: 'missing',
      reason: 'No plan row overlaps this usable block.',
    }
  }

  if (overlappingItems.some((item) => /\b(open|buffer|optional|continue|brown event|if work is done)\b/i.test(item.title))) {
    return {
      coverage: 'open-buffer',
      reason: 'Covered by an explicit open, buffer, or optional row.',
    }
  }

  const coveredMinutes = overlappingItems.reduce((total, item) => {
    const start = Math.max(block.startMinutes, item.startMinutes)
    const end = Math.min(block.endMinutes, item.endMinutes)
    return total + Math.max(0, end - start)
  }, 0)

  return {
    coverage: coveredMinutes >= Math.min(block.durationMinutes, 60) ? 'planned' : 'partially-planned',
    reason: `${coveredMinutes} minutes overlap this usable block.`,
  }
}

function getOpenBufferTitleForBlock(card = {}, plannedItems = []) {
  const dueTitles = getUnplannedDueItems(card, plannedItems).map((item) => item.title).filter(Boolean)
  const hasPython = getCardSearchText(card).includes('python') ||
    stableStringify(getScheduleContextForCard(card)).toLowerCase().includes('python')

  if (dueTitles.length) {
    return `Open time: clear due items: ${dueTitles.slice(0, 2).join(' + ')}`
  }

  return hasPython
    ? 'Open evening / optional Python if energy is good'
    : 'Free evening / personal time'
}

function getConcretePlanTitleForDueItems(dueItems = []) {
  const titles = dueItems.map((item) => item.title).filter(Boolean)

  if (titles.length > 1) {
    return `Admin sweep: ${titles[0]} first, then ${titles[1]} if time`
  }

  return titles[0] || ''
}

function getOpenMajorBlockRepairItems({ segmentStart, segmentEnd, blockEndLabel, card, targetCards, plannedItems }) {
  const repairItems = []
  let cursor = segmentStart
  const appendItem = ({ title, kind = 'task', durationMinutes, sourceCardIds = [], reason }) => {
    const remaining = segmentEnd - cursor
    const duration = Math.min(durationMinutes, remaining)

    if (!title || duration < 20) {
      return false
    }

    repairItems.push({
      start: formatMinutesAsClockLabel(cursor),
      end: formatMinutesAsClockLabel(cursor + duration),
      title,
      kind,
      sourceCardIds,
      sourceEventId: '',
      locked: false,
      aiSuggested: true,
      reason,
      startMinutes: cursor,
      endMinutes: cursor + duration,
    })
    cursor += duration
    return true
  }

  const hardDueItems = getHardDueTodayWorkItemsForDailyPlan(card, targetCards)
    .filter((workItem) => {
      const plannedText = plannedItems.map((item) => normalizePlanTitleKey(item.title)).join(' ')
      const key = normalizePlanTitleKey(workItem.title)
      return key && !plannedText.includes(key)
    })
  const dueItems = getUnplannedDueItems(card, plannedItems)
  if (hardDueItems.length) {
    appendItem({
      title: hardDueItems[0].title,
      kind: hardDueItems[0].kind || 'assignment',
      durationMinutes: Math.min(Math.max(Number(hardDueItems[0].durationMinutes) || 90, 90), 150),
      sourceCardIds: hardDueItems[0].sourceCardIds ?? [],
      reason: 'Repaired missing major usable block with source-backed due-today work.',
    })
  } else if (dueItems.length) {
    appendItem({
      title: getConcretePlanTitleForDueItems(dueItems.slice(0, 2)),
      durationMinutes: dueItems.length > 1 ? 40 : 30,
      sourceCardIds: dueItems.slice(0, 2).map((item) => item.id).filter(Boolean),
      reason: 'Repaired missing major usable block with concrete due work.',
    })
  }

  for (const workItem of getUnplannedPriorityWorkItems(targetCards, [...plannedItems, ...repairItems])) {
    if (segmentEnd - cursor < 20) {
      break
    }

    appendItem({
      title: workItem.title,
      kind: workItem.kind,
      durationMinutes: workItem.durationMinutes,
      sourceCardIds: workItem.sourceCardIds,
      reason: 'Repaired missing major usable block with source-backed priority work.',
    })
  }

  if (segmentEnd - cursor >= 30) {
    const title = repairItems.length
      ? 'Open recovery / wind down'
      : getOpenBufferTitleForBlock(card, [...plannedItems, ...repairItems])
    repairItems.push({
      start: formatMinutesAsClockLabel(cursor),
      end: blockEndLabel,
      title,
      kind: 'optional',
      sourceCardIds: [],
      sourceEventId: '',
      locked: false,
      aiSuggested: true,
      reason: repairItems.length
        ? 'Remaining major block is intentionally optional after named work.'
        : 'No source-backed priority work was available for this open block.',
      startMinutes: cursor,
      endMinutes: segmentEnd,
    })
  }

  return repairItems
}

function ensureMajorUsableBlockCoverage(items = [], card = {}, diagnostic = createDailyPlanValidationDiagnostic(), targetCards = []) {
  const blocks = getUsableBlocksForDailyPlan(card)
  const nextItems = [...items]

  diagnostic.usableBlocksSeen = blocks.map((block) => ({
    id: block.id,
    start: block.start,
    end: block.end,
    durationMinutes: block.durationMinutes,
  }))

  for (const block of blocks) {
    let coverage = getBlockCoverage(block, nextItems)

    if (block.durationMinutes >= 30 && coverage.coverage === 'missing') {
      const blockerItems = nextItems
        .filter((item) => item.kind === 'calendar_event' || item.kind === 'meal')
        .filter((item) => intervalsOverlap(block, item))
        .sort((left, right) => left.startMinutes - right.startMinutes)
      let segmentStart = block.startMinutes

      for (const blocker of blockerItems) {
        if (blocker.startMinutes <= segmentStart && blocker.endMinutes > segmentStart) {
          segmentStart = blocker.endMinutes
        }
      }

      const segmentDuration = block.endMinutes - segmentStart

      if (segmentDuration >= 30) {
        nextItems.push(...getOpenMajorBlockRepairItems({
          segmentStart,
          segmentEnd: block.endMinutes,
          blockEndLabel: block.end,
          card,
          targetCards,
          plannedItems: nextItems,
        }))
        coverage = {
          coverage: 'planned',
          reason: 'Repaired missing major usable block with named work or an explained open row.',
        }
      } else {
        diagnostic.omittedMajorBlocks.push({
          id: block.id,
          start: block.start,
          end: block.end,
          durationMinutes: block.durationMinutes,
          reason: 'No free 30-minute segment remained after locked items.',
        })
      }
    }

    diagnostic.usableBlocksCovered.push({
      id: block.id,
      start: block.start,
      end: block.end,
      coverage: coverage.coverage,
      reason: coverage.reason,
    })
  }

  return nextItems
}

function ensureMealsInDailyPlan(items = [], card = {}) {
  const existingMeals = new Set(
    items
      .filter((item) => item.kind === 'meal')
      .map((item) => (/dinner/i.test(item.title) ? 'dinner' : /lunch/i.test(item.title) ? 'lunch' : '')),
  )
  const mealWindows = getMealWindowsForDailyPlan(card)
  const nextItems = [...items]

  for (const mealWindow of mealWindows) {
    if (existingMeals.has(mealWindow.meal)) {
      continue
    }

    const slot = findMealSlot(mealWindow, nextItems)

    if (!slot) {
      continue
    }

    nextItems.push({
      start: formatMinutesAsClockLabel(slot.startMinutes),
      end: formatMinutesAsClockLabel(slot.endMinutes),
      title: mealWindow.title,
      kind: 'meal',
      sourceCardIds: [],
      sourceEventId: '',
      locked: false,
      aiSuggested: true,
      reason: `Placed inside ${mealWindow.meal} window.`,
      startMinutes: slot.startMinutes,
      endMinutes: slot.endMinutes,
    })
  }

  return nextItems
}

function getWorkoutStatusForDailyPlan(targetCards = []) {
  const healthCard = (Array.isArray(targetCards) ? targetCards : [])
    .find((card) => getCardType(card) === 'health' || /\b(whoop|workout|recovery|strain)\b/i.test(getCardSearchText(card)))
  const payload = healthCard?.sourcePayload ?? {}
  const healthDiagnostic = payload.healthDiagnostic ?? {}
  const workoutToday = Boolean(
    healthDiagnostic.workoutToday ??
      payload.workoutTrustDiagnostic?.workoutTodayDerivedFromExplicitWorkout ??
      payload.workouts?.latestWorkoutToday,
  )
  const hasLiveWhoop = Boolean(
    healthCard &&
      !payload.reauthRequired &&
      !/reauth|unavailable|not connected/i.test(`${payload.status ?? ''} ${payload.mode ?? ''} ${healthCard.summary ?? ''}`),
  )

  if (workoutToday) {
    return 'completed'
  }

  if (hasLiveWhoop) {
    return 'not_completed'
  }

  return healthCard ? 'unknown' : 'not_available'
}

function shouldAvoidWorkoutForDailyPlan(targetCards = []) {
  const searchText = (Array.isArray(targetCards) ? targetCards : [])
    .map((card) => `${card.title ?? ''} ${card.summary ?? ''} ${card.detail ?? ''} ${stableStringify(card.sourcePayload ?? {})}`)
    .join(' ')
    .toLowerCase()

  return /\b(recovery low|strain high|avoid workout|rest day|injury|too late for a normal workout)\b/i.test(searchText)
}

function getAvailableSegmentsWithinWindow(windowEntry = {}, items = []) {
  const blockers = items
    .filter((item) => item.startMinutes !== null && item.endMinutes !== null)
    .filter((item) => intervalsOverlap(windowEntry, item))
    .sort((left, right) => left.startMinutes - right.startMinutes || left.endMinutes - right.endMinutes)
  const segments = []
  let cursor = windowEntry.startMinutes

  for (const blocker of blockers) {
    const blockerStart = Math.max(windowEntry.startMinutes, blocker.startMinutes)
    const blockerEnd = Math.min(windowEntry.endMinutes, blocker.endMinutes)

    if (blockerStart > cursor) {
      segments.push({
        startMinutes: cursor,
        endMinutes: blockerStart,
      })
    }

    if (blockerEnd > cursor) {
      cursor = blockerEnd
    }
  }

  if (windowEntry.endMinutes > cursor) {
    segments.push({
      startMinutes: cursor,
      endMinutes: windowEntry.endMinutes,
    })
  }

  return segments.filter((segment) => segment.endMinutes - segment.startMinutes >= 20)
}

function getUnplannedDueItems(card = {}, items = []) {
  const plannedText = items.map((item) => normalizePlanTitleKey(item.title)).join(' ')

  return getTodayDueItemsForDailyPlan(card)
    .filter((dueItem) => !plannedText.includes(normalizePlanTitleKey(dueItem.title)))
}

function getRankedSchedulingItemsForDailyPlan(targetCards = []) {
  const scheduleCard = (Array.isArray(targetCards) ? targetCards : [])
    .find((card) => isTodayScheduleCardForAi(card) && Array.isArray(card?.sourcePayload?.scheduleContext?.today?.rankedSchedulingItems))
  const rankedItems = scheduleCard?.sourcePayload?.scheduleContext?.today?.rankedSchedulingItems ?? []

  return (Array.isArray(rankedItems) ? rankedItems : [])
    .filter((item) => Number(item?.urgencyTier) >= 1 && Number(item?.urgencyTier) <= 2)
    .filter((item) => !['calendar', 'exam', 'brown_event', 'whoop', 'weather'].includes(String(item?.sourceType ?? '').toLowerCase()))
    .slice(0, 8)
}

function getDailyPlanKindForRankedSource(sourceType) {
  const type = String(sourceType ?? '').toLowerCase()
  if (type === 'project') {
    return 'project'
  }
  if (type === 'topic') {
    return 'topic'
  }
  if (type === 'assignment' || type === 'admin' || type === 'application') {
    return 'assignment'
  }
  return 'task'
}

function getPriorityWorkItemsForDailyPlan(targetCards = []) {
  const rankedItems = getRankedSchedulingItemsForDailyPlan(targetCards)
  const rankedWorkItems = rankedItems.length
    ? rankedItems.map((item) => ({
      title: compactText(item.title, 80),
      kind: getDailyPlanKindForRankedSource(item.sourceType),
      sourceType: String(item.sourceType ?? '').toLowerCase(),
      estimateMinutes: Number(item.estimateMinutes) || Number(item.estimatedMinutes) || null,
      sourceCardIds: [String(item.id ?? '')].filter(Boolean),
      durationMinutes: Math.max(
          Number(item.urgencyTier) <= 1 ? 60 : 30,
          Math.min(Number(item.scheduledMinutes) || Number(item.estimateMinutes) || 45, 120),
        ),
        urgencyTier: Number(item.urgencyTier),
        reason: item.reason,
      }))
    : []
  const rankedText = rankedWorkItems.map((item) => normalizePlanTitleKey(item.title)).join(' ')
  const topicItems = (Array.isArray(targetCards) ? targetCards : [])
    .filter((card) => getCardType(card) === 'topic')
    .map((card) => {
      const title = compactText(card?.title, 80)
      const searchText = getCardSearchText(card)

      if (!title || rankedText.includes(normalizePlanTitleKey(title))) {
        return null
      }

      return {
        title: /\bactive recall\b/i.test(searchText) ? title : `${title} active recall`,
        kind: 'topic',
        sourceCardIds: [String(card.id ?? '')].filter(Boolean),
        durationMinutes: 20,
        urgencyTier: 2,
        reason: 'Topic review card should receive a short concrete pass when the plan recommends review.',
      }
    })
    .filter(Boolean)

  if (rankedItems.length) {
    return [...rankedWorkItems, ...topicItems]
  }

  return (Array.isArray(targetCards) ? targetCards : [])
    .map((card) => {
      const type = getCardType(card)
      const title = compactText(card?.title, 80)
      const searchText = getCardSearchText(card)

      if (!title || !/\b(topic|project|assignment|exam)\b/i.test(type)) {
        return null
      }

      if (/^topic\b/i.test(type)) {
        return {
          title: /\bactive recall\b/i.test(searchText) ? title : `${title} active recall`,
          kind: 'topic',
          sourceCardIds: [String(card.id ?? '')].filter(Boolean),
          durationMinutes: 20,
        }
      }

      if (/^project\b/i.test(type)) {
        const projectLabel = /\bnumpy\b/i.test(searchText)
          ? `${title} / numpy`
          : title

        return {
          title: projectLabel,
          kind: 'project',
          sourceCardIds: [String(card.id ?? '')].filter(Boolean),
          durationMinutes: 90,
        }
      }

      return {
        title,
        kind: /^exam\b/i.test(type) ? 'assignment' : 'assignment',
        sourceCardIds: [String(card.id ?? '')].filter(Boolean),
        durationMinutes: 45,
      }
    })
    .filter(Boolean)
}

function getUnplannedPriorityWorkItems(targetCards = [], items = []) {
  const plannedText = items.map((item) => normalizePlanTitleKey(item.title)).join(' ')

  return getPriorityWorkItemsForDailyPlan(targetCards)
    .filter((workItem) => {
      const key = normalizePlanTitleKey(workItem.title)
      const baseTitle = normalizePlanTitleKey(String(workItem.title).split('/')[0])

      return key && !plannedText.includes(key) && !plannedText.includes(baseTitle)
    })
}

function getUnplannedOpportunityWorkItems(targetCards = [], items = []) {
  const plannedText = items.map((item) => normalizePlanTitleKey(item.title)).join(' ')
  const getScheduleRank = (queueItem) => {
    if (
      queueItem.sourceType === 'assignment' &&
      Number(queueItem.estimateMinutes) >= 240 &&
      queueItem.daysUntilDue !== null &&
      queueItem.daysUntilDue >= 1 &&
      queueItem.daysUntilDue <= 10
    ) {
      return -100
    }

    if (queueItem.sourceType === 'todoist' && Number(queueItem.suggestedBlockMinutes) > 60) {
      return 50
    }

    return getNextBestWorkRank(queueItem)
  }

  return buildNextBestWorkQueue(targetCards)
    .filter((queueItem) => !['optional'].includes(queueItem.urgencyTier))
    .filter((queueItem) => {
      const key = normalizePlanTitleKey(queueItem.title)
      return key && !plannedText.includes(key)
    })
    .sort((left, right) => getScheduleRank(left) - getScheduleRank(right))
    .map((queueItem) => ({
      title: queueItem.estimateMinutes >= 240 && queueItem.urgencyTier === 'get_ahead'
        ? `${queueItem.title} — get-ahead block`
        : queueItem.title,
      kind: queueItem.sourceType === 'todoist' ? 'task' : queueItem.sourceType,
      sourceType: queueItem.sourceType,
      estimateMinutes: queueItem.estimateMinutes,
      sourceCardIds: [queueItem.id].filter(Boolean),
      durationMinutes: queueItem.suggestedBlockMinutes,
      urgencyTier: queueItem.urgencyTier,
      reason: queueItem.reason,
      queueItem,
    }))
}

function getUsableBlockGapsForDailyPlan(items = [], card = {}) {
  const blocks = getUsableBlocksForDailyPlan(card)
  const gaps = []

  for (const block of blocks) {
    const blockers = items
      .filter((item) => item.startMinutes !== null && item.endMinutes !== null)
      .filter((item) => intervalsOverlap(block, item))
      .sort((left, right) => left.startMinutes - right.startMinutes || left.endMinutes - right.endMinutes)
    let cursor = block.startMinutes

    for (const blocker of blockers) {
      const blockerStart = Math.max(block.startMinutes, blocker.startMinutes)
      const blockerEnd = Math.min(block.endMinutes, blocker.endMinutes)

      if (blockerStart - cursor >= 20) {
        gaps.push({
          block,
          startMinutes: cursor,
          endMinutes: blockerStart,
        })
      }

      if (blockerEnd > cursor) {
        cursor = blockerEnd
      }
    }

    if (block.endMinutes - cursor >= 20) {
      gaps.push({
        block,
        startMinutes: cursor,
        endMinutes: block.endMinutes,
      })
    }
  }

  return mergeDailyPlanGaps([
    ...gaps,
    ...getPlanningWindowRowGapsForDailyPlan(items, card),
  ])
}

function addPlanItem(items, { startMinutes, endMinutes, title, kind = 'task', reason = '', sourceCardIds = [] }) {
  if (endMinutes <= startMinutes) {
    return items
  }

  return [
    ...items,
    {
      start: formatMinutesAsClockLabel(startMinutes),
      end: formatMinutesAsClockLabel(endMinutes),
      title,
      kind,
      sourceCardIds,
      sourceEventId: '',
      locked: false,
      aiSuggested: true,
      reason,
      startMinutes,
      endMinutes,
    },
  ]
}

function ensureMealWindowFreeTimeUsed(items = [], card = {}, targetCards = [], diagnostic = createDailyPlanValidationDiagnostic()) {
  const mealWindows = getMealWindowsForDailyPlan(card)
  let nextItems = [...items]
  const workoutStatus = getWorkoutStatusForDailyPlan(targetCards)
  const avoidWorkout = shouldAvoidWorkoutForDailyPlan(targetCards)

  diagnostic.mealWindowsSeen = mealWindows.map((windowEntry) => ({
    meal: windowEntry.meal,
    windowStart: windowEntry.start,
    windowEnd: windowEntry.end,
  }))
  diagnostic.workoutStatus = workoutStatus

  for (const mealWindow of mealWindows) {
    const freeSegments = getAvailableSegmentsWithinWindow(mealWindow, nextItems)
      .sort((left, right) => (right.endMinutes - right.startMinutes) - (left.endMinutes - left.startMinutes))

    for (const segment of freeSegments) {
      const duration = segment.endMinutes - segment.startMinutes
      const dueItems = getUnplannedDueItems(card, nextItems)
      const isDinnerReset = mealWindow.meal === 'dinner' && segment.startMinutes >= 18 * 60

      if (isDinnerReset && !dueItems.length && duration >= 45 && !nextItems.some((item) => item.kind === 'workout')) {
        if (workoutStatus === 'completed') {
          nextItems = addPlanItem(nextItems, {
            startMinutes: segment.startMinutes,
            endMinutes: Math.min(segment.startMinutes + 60, segment.endMinutes),
            title: 'Recovery / open reset',
            kind: 'optional',
            reason: 'Workout already appears covered; used remaining dinner-window time as recovery/reset.',
          })
          diagnostic.workoutScheduleReason = 'Workout already completed; scheduled recovery/reset instead.'
        } else if (!avoidWorkout) {
          nextItems = addPlanItem(nextItems, {
            startMinutes: segment.startMinutes,
            endMinutes: Math.min(segment.startMinutes + 60, segment.endMinutes),
            title: workoutStatus === 'not_available' || workoutStatus === 'unknown' ? 'Workout / walk' : 'Workout',
            kind: 'workout',
            reason: 'Used open time remaining inside the dinner window for movement without crowding due work.',
          })
          diagnostic.workoutScheduled = true
          diagnostic.workoutScheduleReason = workoutStatus === 'not_completed'
            ? 'WHOOP/source context does not show a completed workout, and the post-dinner window fits.'
            : 'Workout status is not confirmed, but the post-dinner window fits a neutral workout/walk.'
        }
      } else if (duration >= 20 && dueItems.length) {
        const plannedDueItems = dueItems.slice(0, 2)
        const adminDuration = Math.min(duration, plannedDueItems.length > 1 ? 40 : 30)
        nextItems = addPlanItem(nextItems, {
          startMinutes: segment.startMinutes,
          endMinutes: segment.startMinutes + adminDuration,
          title: plannedDueItems.length > 1
            ? getConcretePlanTitleForDueItems(plannedDueItems)
            : plannedDueItems[0].title,
          kind: 'task',
          sourceCardIds: plannedDueItems.map((item) => item.id).filter(Boolean),
          reason: 'Used open time remaining inside a meal window for due work.',
        })
      }
    }
  }

  diagnostic.freeTimeInsideMealWindowsUsed = nextItems
    .filter((item) => item.kind !== 'meal')
    .flatMap((item) =>
      mealWindows
        .filter((windowEntry) => intervalsOverlap(item, windowEntry))
        .map((windowEntry) => ({
          window: windowEntry.meal,
          start: item.start,
          end: item.end,
          plannedUse: item.title,
        })),
    )

  if (!diagnostic.workoutScheduleReason && avoidWorkout) {
    diagnostic.workoutScheduleReason = 'Workout avoided because source context suggests light/recovery only.'
  }

  return nextItems
}

function isLargeVagueDailyPlanItem(item = {}) {
  const duration = dailyPlanItemDurationMinutes(item)
  const title = String(item?.title ?? '')

  return duration !== null &&
    duration >= 90 &&
    !item.locked &&
    /\b(open|optional|buffer|free|continue priority work|clear due items)\b/i.test(title) &&
    !isScheduleBackedRecoveryOrRestLabel(title)
}

function splitLargeVagueDailyPlanBlocks(items = [], card = {}, diagnostic = createDailyPlanValidationDiagnostic()) {
  const nextItems = []

  for (const item of items) {
    if (!isLargeVagueDailyPlanItem(item)) {
      nextItems.push(item)
      continue
    }

    const dueItems = getUnplannedDueItems(card, nextItems)
    const duration = dailyPlanItemDurationMinutes(item)

    diagnostic.largeVagueBlocksDetected.push({
      start: item.start,
      end: item.end,
      title: item.title,
      durationMinutes: duration,
      reason: 'Large vague buffer was split into named blocks.',
    })

    let cursor = item.startMinutes
    const adminItems = dueItems.slice(0, 2)

    if (adminItems.length) {
      const adminEnd = Math.min(cursor + (adminItems.length > 1 ? 40 : 30), item.endMinutes)
      nextItems.push({
        ...item,
        start: formatMinutesAsClockLabel(cursor),
        end: formatMinutesAsClockLabel(adminEnd),
        title: adminItems.length > 1
          ? getConcretePlanTitleForDueItems(adminItems)
          : adminItems[0].title,
        kind: 'task',
        sourceCardIds: adminItems.map((dueItem) => dueItem.id).filter(Boolean),
        reason: 'Split from vague large buffer into concrete due work.',
        startMinutes: cursor,
        endMinutes: adminEnd,
      })
      cursor = adminEnd
    }

    const remainingDueItems = getUnplannedDueItems(card, nextItems)
    if (remainingDueItems.length && item.endMinutes - cursor >= 30) {
      const dueDuration = item.endMinutes - cursor >= 60 ? 60 : 50
      const dueEnd = Math.min(cursor + dueDuration, item.endMinutes)
      nextItems.push({
        ...item,
        start: formatMinutesAsClockLabel(cursor),
        end: formatMinutesAsClockLabel(dueEnd),
        title: remainingDueItems[0].title,
        kind: 'task',
        sourceCardIds: remainingDueItems[0].id ? [remainingDueItems[0].id] : [],
        reason: 'Split from vague large buffer into a named due item.',
        startMinutes: cursor,
        endMinutes: dueEnd,
      })
      cursor = dueEnd
    }

    if (item.endMinutes - cursor >= 30) {
      nextItems.push({
        ...item,
        start: formatMinutesAsClockLabel(cursor),
        end: item.end,
        title: /\bpython|numpy/i.test(stableStringify(getScheduleContextForCard(card)))
          ? 'Open recovery / optional Python after due work'
          : 'Open recovery / wind down',
        kind: 'optional',
        reason: 'Remaining large block is explicitly optional after named work.',
        startMinutes: cursor,
        endMinutes: item.endMinutes,
      })
    }
  }

  return nextItems
}

function ensurePriorityWorkItemsPlanned(items = [], card = {}, targetCards = []) {
  let nextItems = [...items]
  const plannedPriorityItems = (workItem) => ({
    title: workItem.title,
    kind: workItem.kind,
    sourceCardIds: workItem.sourceCardIds,
    reason: 'Added source-backed priority work that was missing from the daily plan.',
  })

  for (const workItem of getUnplannedPriorityWorkItems(targetCards, nextItems)) {
    const gaps = getUsableBlockGapsForDailyPlan(nextItems, card)
    const fittingGap = gaps.find((gap) => gap.endMinutes - gap.startMinutes >= Math.min(workItem.durationMinutes, 30))

    if (fittingGap) {
      const duration = Math.min(workItem.durationMinutes, fittingGap.endMinutes - fittingGap.startMinutes)
      nextItems = addPlanItem(nextItems, {
        ...plannedPriorityItems(workItem),
        startMinutes: fittingGap.startMinutes,
        endMinutes: fittingGap.startMinutes + Math.max(20, duration),
      })
      continue
    }

    const largeOptionalIndex = nextItems.findIndex((item) =>
      dailyPlanItemDurationMinutes(item) !== null &&
        dailyPlanItemDurationMinutes(item) > 60 &&
        !item.locked &&
        /\b(open|optional|buffer|free)\b/i.test(item.title),
    )

    if (largeOptionalIndex === -1) {
      continue
    }

    const optionalItem = nextItems[largeOptionalIndex]
    const duration = Math.min(workItem.durationMinutes, Math.max(20, optionalItem.endMinutes - optionalItem.startMinutes - 30))
    const workEnd = optionalItem.startMinutes + duration
    const replacementItems = [
      {
        ...optionalItem,
        ...plannedPriorityItems(workItem),
        start: optionalItem.start,
        end: formatMinutesAsClockLabel(workEnd),
        startMinutes: optionalItem.startMinutes,
        endMinutes: workEnd,
        aiSuggested: true,
        locked: false,
      },
    ]

    if (optionalItem.endMinutes - workEnd >= 20) {
      replacementItems.push({
        ...optionalItem,
        start: formatMinutesAsClockLabel(workEnd),
        end: optionalItem.end,
        startMinutes: workEnd,
        endMinutes: optionalItem.endMinutes,
        title: optionalItem.endMinutes - workEnd >= 90
          ? 'Open recovery / wind down'
          : optionalItem.title,
        kind: 'optional',
        sourceCardIds: [],
        reason: 'Remaining time after source-backed priority work.',
      })
    }

    nextItems = [
      ...nextItems.slice(0, largeOptionalIndex),
      ...replacementItems,
      ...nextItems.slice(largeOptionalIndex + 1),
    ]
  }

  return nextItems
}

function getOpportunityDurationForSegment(workItem = {}, segmentDuration = 0) {
  const estimate = Number(workItem.estimateMinutes) || 0
  const preferred = Number(workItem.durationMinutes) || 60
  const minimum = estimate >= 240 ? 60 : Math.min(30, preferred)
  const target = estimate >= 240 ? Math.max(90, preferred) : preferred

  if (segmentDuration < minimum) {
    return 0
  }

  return Math.max(minimum, Math.min(segmentDuration, Math.min(120, target)))
}

function isReclaimableShortOpportunityRow(item = {}, workItem = {}, hardDueItems = []) {
  const duration = dailyPlanItemDurationMinutes(item)
  const title = String(item?.title ?? '')

  return duration !== null &&
    duration >= 20 &&
    duration <= 45 &&
    !item.locked &&
    !['calendar_event', 'meal'].includes(item.kind) &&
    !planTitleMatchesRankedItem(title, workItem.title) &&
    !/\blaundry\b/i.test(title) &&
    !isHardDueWorkTitle(title, hardDueItems)
}

function findReclaimableShortOpportunityRun(items = [], workItem = {}, hardDueItems = []) {
  const sortedItems = [...items]
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => isReclaimableShortOpportunityRow(item, workItem, hardDueItems))
    .sort((left, right) => left.item.startMinutes - right.item.startMinutes || left.item.endMinutes - right.item.endMinutes)
  let run = []

  for (const entry of sortedItems) {
    const previous = run[run.length - 1]
    const contiguousEnough = !previous || entry.item.startMinutes - previous.item.endMinutes <= 20

    if (!contiguousEnough) {
      run = []
    }

    run.push(entry)

    const startMinutes = run[0].item.startMinutes
    const endMinutes = run[run.length - 1].item.endMinutes
    if (endMinutes - startMinutes >= 60) {
      return {
        entries: run,
        startMinutes,
        endMinutes,
      }
    }
  }

  return null
}

function ensureOpportunityWorkQueuePlanned(items = [], card = {}, targetCards = [], diagnostic = createDailyPlanValidationDiagnostic()) {
  let nextItems = [...items]
  const hasRestContext = (Array.isArray(targetCards) ? targetCards : []).some((targetCard) =>
    /\b(low recovery|poor sleep|rest day|recovery only|fatigue|sick|injury)\b/i.test(getCardSearchText(targetCard)),
  )

  if (hasRestContext) {
    return nextItems
  }

  for (const workItem of getUnplannedOpportunityWorkItems(targetCards, nextItems).slice(0, 8)) {
    const gaps = getUsableBlockGapsForDailyPlan(nextItems, card)
      .filter((gap) => gap.endMinutes - gap.startMinutes >= 30)
      .sort((left, right) => (right.endMinutes - right.startMinutes) - (left.endMinutes - left.startMinutes))
    const fittingGap = gaps.find((gap) =>
      getOpportunityDurationForSegment(workItem, gap.endMinutes - gap.startMinutes) >= 30,
    )

    if (fittingGap) {
      const duration = getOpportunityDurationForSegment(workItem, fittingGap.endMinutes - fittingGap.startMinutes)

      nextItems = addPlanItem(nextItems, {
        startMinutes: fittingGap.startMinutes,
        endMinutes: fittingGap.startMinutes + duration,
        title: workItem.title,
        kind: workItem.kind,
        sourceCardIds: workItem.sourceCardIds,
        reason: `Used open time for next-best work before optional recovery. ${workItem.reason}`,
      })
      diagnostic.scheduleValidationRepairs.push({
        reason: 'Filled open time with next-best source-backed work before recovery.',
        before: `${formatMinutesAsClockLabel(fittingGap.startMinutes)}-${formatMinutesAsClockLabel(fittingGap.endMinutes)} open gap`,
        after: `${formatMinutesAsClockLabel(fittingGap.startMinutes)}-${formatMinutesAsClockLabel(fittingGap.startMinutes + duration)} ${workItem.title}`,
      })
      continue
    }

    const recoveryIndex = nextItems.findIndex((item) =>
      isReclaimableRecoveryBlock(item) &&
        (dailyPlanItemDurationMinutes(item) ?? 0) >= Math.max(75, Math.min(90, Number(workItem.durationMinutes) || 90)),
    )

    if (recoveryIndex === -1) {
      const hardDueItems = getHardDueTodayWorkItemsForDailyPlan(card, targetCards)
      const shortRun = workItem.sourceType === 'assignment' &&
        Number(workItem.estimateMinutes) >= 240 &&
        workItem.queueItem?.daysUntilDue !== null &&
        Number(workItem.queueItem?.daysUntilDue) >= 1 &&
        Number(workItem.queueItem?.daysUntilDue) <= 10
        ? findReclaimableShortOpportunityRun(nextItems, workItem, hardDueItems)
        : null

      if (shortRun) {
        const segmentDuration = shortRun.endMinutes - shortRun.startMinutes
        const workDuration = getOpportunityDurationForSegment(workItem, segmentDuration)

        if (workDuration >= 60) {
          const reclaimedIndices = new Set(shortRun.entries.map((entry) => entry.index))
          const workEnd = shortRun.startMinutes + workDuration
          const replacementItems = [{
            start: formatMinutesAsClockLabel(shortRun.startMinutes),
            end: formatMinutesAsClockLabel(workEnd),
            title: workItem.title,
            kind: workItem.kind,
            sourceCardIds: workItem.sourceCardIds,
            sourceEventId: '',
            locked: false,
            aiSuggested: true,
            reason: `Large due-soon assignment took priority over clustered short filler rows. ${workItem.reason}`,
            startMinutes: shortRun.startMinutes,
            endMinutes: workEnd,
          }]

          if (shortRun.endMinutes - workEnd >= 20) {
            replacementItems.push({
              start: formatMinutesAsClockLabel(workEnd),
              end: formatMinutesAsClockLabel(shortRun.endMinutes),
              title: 'Light admin catch-up',
              kind: 'task',
              sourceCardIds: [],
              sourceEventId: '',
              locked: false,
              aiSuggested: true,
              reason: 'Remaining time after the large due-soon assignment block.',
              startMinutes: workEnd,
              endMinutes: shortRun.endMinutes,
            })
          }

          diagnostic.scheduleValidationRepairs.push({
            reason: 'Large due-soon assignment reclaimed clustered short rows for a meaningful get-ahead block.',
            before: shortRun.entries.map(({ item }) => `${item.start}-${item.end} ${item.title}`).join(' / '),
            after: replacementItems.map((item) => `${item.start}-${item.end} ${item.title}`).join(' / '),
          })
          nextItems = [
            ...nextItems.filter((_, index) => !reclaimedIndices.has(index)),
            ...replacementItems,
          ]
          continue
        }
      }

      const lowerWorkIndex = nextItems.findIndex((item) =>
        workItem.sourceType === 'assignment' &&
          Number(workItem.estimateMinutes) >= 240 &&
          workItem.queueItem?.daysUntilDue !== null &&
          Number(workItem.queueItem?.daysUntilDue) >= 1 &&
          Number(workItem.queueItem?.daysUntilDue) <= 10 &&
          !item.locked &&
          dailyPlanItemDurationMinutes(item) >= 60 &&
          !planTitleMatchesRankedItem(item.title, workItem.title) &&
          /\b(todoist|second brain|setup|open|recovery|optional|buffer|free)\b/i.test(`${item.kind} ${item.title}`),
      )

      if (lowerWorkIndex === -1) {
        continue
      }

      const lowerItem = nextItems[lowerWorkIndex]
      const lowerDuration = dailyPlanItemDurationMinutes(lowerItem) ?? 0
      const workDuration = getOpportunityDurationForSegment(workItem, lowerDuration)

      if (workDuration < 60) {
        continue
      }

      const workEnd = lowerItem.startMinutes + workDuration
      const replacementItems = [
        {
          ...lowerItem,
          title: workItem.title,
          kind: workItem.kind,
          sourceCardIds: workItem.sourceCardIds,
          end: formatMinutesAsClockLabel(workEnd),
          endMinutes: workEnd,
          aiSuggested: true,
          locked: false,
          reason: `Large due-soon assignment took priority over lower-ranked backlog. ${workItem.reason}`,
        },
      ]

      if (lowerItem.endMinutes - workEnd >= 20) {
        replacementItems.push({
          ...lowerItem,
          start: formatMinutesAsClockLabel(workEnd),
          startMinutes: workEnd,
          title: lowerItem.title,
          reason: 'Remaining lower-ranked backlog time after large due-soon assignment.',
        })
      }

      diagnostic.scheduleValidationRepairs.push({
        reason: 'Large due-soon assignment reclaimed lower-ranked backlog time.',
        before: `${lowerItem.start}-${lowerItem.end} ${lowerItem.title}`,
        after: replacementItems.map((item) => `${item.start}-${item.end} ${item.title}`).join(' / '),
      })
      nextItems = [
        ...nextItems.slice(0, lowerWorkIndex),
        ...replacementItems,
        ...nextItems.slice(lowerWorkIndex + 1),
      ]
      continue
    }

    const recoveryItem = nextItems[recoveryIndex]
    const recoveryDuration = dailyPlanItemDurationMinutes(recoveryItem) ?? 0
    const workDuration = getOpportunityDurationForSegment(workItem, Math.max(0, recoveryDuration - 30))

    if (workDuration < 30) {
      continue
    }

    const workEnd = recoveryItem.startMinutes + workDuration
    const replacementItems = [
      {
        ...recoveryItem,
        title: workItem.title,
        kind: workItem.kind,
        sourceCardIds: workItem.sourceCardIds,
        start: recoveryItem.start,
        end: formatMinutesAsClockLabel(workEnd),
        startMinutes: recoveryItem.startMinutes,
        endMinutes: workEnd,
        aiSuggested: true,
        locked: false,
        reason: `Reclaimed long recovery for next-best work. ${workItem.reason}`,
      },
    ]

    if (recoveryItem.endMinutes - workEnd >= 20) {
      replacementItems.push({
        ...recoveryItem,
        start: formatMinutesAsClockLabel(workEnd),
        end: recoveryItem.end,
        startMinutes: workEnd,
        endMinutes: recoveryItem.endMinutes,
        title: getIntentionalOpenTimeLabel(workEnd, recoveryItem.endMinutes),
        kind: 'optional',
        sourceCardIds: [],
        reason: 'Remaining open time after next-best work.',
      })
    }

    diagnostic.scheduleValidationRepairs.push({
      reason: 'Long recovery was reclaimed for next-best source-backed work.',
      before: `${recoveryItem.start}-${recoveryItem.end} ${recoveryItem.title}`,
      after: replacementItems.map((item) => `${item.start}-${item.end} ${item.title}`).join(' / '),
    })
    nextItems = [
      ...nextItems.slice(0, recoveryIndex),
      ...replacementItems,
      ...nextItems.slice(recoveryIndex + 1),
    ]
  }

  return nextItems
}

function isOpenOrRecoveryTitle(title = '') {
  return /\b(open|free|personal time|recovery|recover|wind down|reset|optional|buffer|light)\b/i.test(String(title ?? ''))
}

function getIntentionalOpenTimeLabel(startMinutes, endMinutes) {
  const duration = endMinutes - startMinutes

  if (endMinutes >= 22 * 60 && duration <= 45) {
    return 'Wind down'
  }

  if (duration <= 45) {
    return 'Light reset'
  }

  if (startMinutes >= 21 * 60 + 30) {
    return 'Wind down'
  }

  return 'Free evening / personal time'
}

function mergeAdjacentOpenTimeRows(items = []) {
  const sortedItems = [...items].sort((left, right) => left.startMinutes - right.startMinutes || left.endMinutes - right.endMinutes)
  const merged = []

  for (const item of sortedItems) {
    const previous = merged[merged.length - 1]
    const canMerge =
      previous &&
      previous.endMinutes === item.startMinutes &&
      !previous.locked &&
      !item.locked &&
      previous.kind === 'optional' &&
      item.kind === 'optional' &&
      isOpenOrRecoveryTitle(previous.title) &&
      isOpenOrRecoveryTitle(item.title)

    if (canMerge) {
      const mergedTitle = getIntentionalOpenTimeLabel(previous.startMinutes, item.endMinutes)
      merged[merged.length - 1] = {
        ...previous,
        end: item.end,
        endMinutes: item.endMinutes,
        title: mergedTitle,
        reason: 'Merged adjacent explicit open/free-time rows.',
      }
      continue
    }

    merged.push(item)
  }

  return merged
}

function repairUnexplainedDailyPlanGaps(items = [], card = {}, diagnostic = createDailyPlanValidationDiagnostic()) {
  let nextItems = [...items]
  const gaps = getUsableBlockGapsForDailyPlan(nextItems, card)
    .filter((gap) => gap.endMinutes - gap.startMinutes > 30)

  for (const gap of gaps) {
    const label = getIntentionalOpenTimeLabel(gap.startMinutes, gap.endMinutes)

    diagnostic.unexplainedGaps.push({
      start: formatMinutesAsClockLabel(gap.startMinutes),
      end: formatMinutesAsClockLabel(gap.endMinutes),
      durationMinutes: gap.endMinutes - gap.startMinutes,
      repaired: true,
      repairLabel: label,
    })
    diagnostic.scheduleValidationRepairs.push({
      reason: 'Filled an unexplained gap inside a usable planning window.',
      before: `${formatMinutesAsClockLabel(gap.startMinutes)}-${formatMinutesAsClockLabel(gap.endMinutes)} hidden gap`,
      after: `${formatMinutesAsClockLabel(gap.startMinutes)}-${formatMinutesAsClockLabel(gap.endMinutes)} ${label}`,
    })

    nextItems = addPlanItem(nextItems, {
      startMinutes: gap.startMinutes,
      endMinutes: gap.endMinutes,
      title: label,
      kind: 'optional',
      reason: 'Explicitly labeled open/free time so the usable planning window stays contiguous.',
    })
  }

  return mergeAdjacentOpenTimeRows(nextItems)
}

function getSourceBackedEventMentionsForDailyPlan(card = {}, targetCards = []) {
  const scheduleContext = getScheduleContextForCard(card)
  const today = scheduleContext.today ?? {}
  const eventSources = [
    ...(Array.isArray(today.fixedEvents) ? today.fixedEvents : []),
    ...(Array.isArray(today.brownEvents) ? today.brownEvents : []),
    ...(Array.isArray(today.optionalEvents) ? today.optionalEvents : []),
    ...(Array.isArray(targetCards) ? targetCards : [])
      .filter((candidate) => /\b(brown_event|event)\b/i.test(getCardType(candidate))),
  ]

  return eventSources
    .map((event) => {
      const title = compactText(event?.title || event?.summary || event?.name, 95)
      const range = splitTimeRangeLabel(
        event?.localRange || [event?.startLocal, event?.endLocal].filter(Boolean).join('-'),
      )
      const start = compactText(event?.startLocal || range?.startLabel, 24)
      const end = compactText(event?.endLocal || range?.endLabel, 24)
      const endMeridiem = getMeridiem(end)

      return {
        title,
        startMinutes: parseClockLabelToMinutes(start, getMeridiem(start) || endMeridiem),
        endMinutes: parseClockLabelToMinutes(end, endMeridiem),
      }
    })
    .filter((event) => event.title)
}

function rowReferencesSourceBackedEvent(row = {}, sourceEvents = []) {
  const titleKey = normalizePlanTitleKey(row.title)

  return sourceEvents.some((event) => {
    const eventKey = normalizePlanTitleKey(event.title)
    const titleMatches = Boolean(eventKey && titleKey.includes(eventKey))
    const timingMatches =
      row.startMinutes !== null &&
      row.endMinutes !== null &&
      event.startMinutes !== null &&
      event.endMinutes !== null &&
      row.startMinutes < event.endMinutes + 30 &&
      event.startMinutes < row.endMinutes + 30

    return titleMatches && (!event.startMinutes || !event.endMinutes || timingMatches)
  })
}

function repairUnsupportedEventMentions(items = [], card = {}, targetCards = [], diagnostic = createDailyPlanValidationDiagnostic()) {
  const sourceEvents = getSourceBackedEventMentionsForDailyPlan(card, targetCards)

  return items.map((item) => {
    if (!/\b(brown event|optional event|event if energy)\b/i.test(String(item?.title ?? ''))) {
      return item
    }

    const supported = rowReferencesSourceBackedEvent(item, sourceEvents)

    diagnostic.unsupportedEventMentions.push({
      rowLabel: item.title,
      issue: supported
        ? 'Event language references a real source-backed event.'
        : 'Event language did not reference a real source-backed event title in this time window.',
      repaired: !supported,
    })

    if (supported) {
      return item
    }

    const repairedTitle = getIntentionalOpenTimeLabel(item.startMinutes, item.endMinutes)
    diagnostic.scheduleValidationRepairs.push({
      reason: 'Removed unsupported Brown/optional event placeholder language.',
      before: `${item.start}-${item.end} ${item.title}`,
      after: `${item.start}-${item.end} ${repairedTitle}`,
    })

    return {
      ...item,
      title: repairedTitle,
      kind: 'optional',
      sourceEventId: '',
      sourceCardIds: [],
      reason: 'No real source-backed event was available for this time window; repaired to ordinary open time.',
    }
  })
}

function getWorkoutGroundingForDailyPlan(targetCards = [], userMemoryContext = '') {
  const searchText = [
    userMemoryContext,
    ...(Array.isArray(targetCards) ? targetCards : []).map((card) =>
      `${card.title ?? ''} ${card.summary ?? ''} ${card.detail ?? ''} ${stableStringify(card.sourcePayload ?? {})}`,
    ),
  ].join(' ')

  if (/\b(prefer.*workout|workout routine|gym routine|training plan|run today|lift today|workout today)\b/i.test(searchText)) {
    return {
      grounded: true,
      reason: 'Workout is grounded in user preference or manual context.',
    }
  }

  if (/\b(candidateWorkoutBlocks|workoutPlanning|enoughTimeForWorkout|Workout optional today)\b/i.test(searchText)) {
    return {
      grounded: true,
      reason: 'Workout is grounded in deterministic workout planning context.',
    }
  }

  if (/\b(workout already logged|latestWorkoutToday|todayCount":\s*[1-9])\b/i.test(searchText)) {
    return {
      grounded: true,
      reason: 'WHOOP/source context has explicit workout data for today.',
    }
  }

  return {
    grounded: false,
    reason: 'Workout was inferred without explicit user preference, routine, or deterministic workout block.',
  }
}

function repairWorkoutGrounding(items = [], targetCards = [], userMemoryContext = '', diagnostic = createDailyPlanValidationDiagnostic()) {
  const grounding = getWorkoutGroundingForDailyPlan(targetCards, userMemoryContext)

  return items.map((item) => {
    if (!/\bworkout\b/i.test(String(item?.title ?? ''))) {
      return item
    }

    diagnostic.workoutScheduled = true

    if (grounding.grounded || /\b(optional|if you still want|if energy)\b/i.test(String(item.title ?? ''))) {
      diagnostic.workoutScheduleReason = grounding.grounded
        ? grounding.reason
        : `${grounding.reason} Row is explicitly optional.`
      return item
    }

    const repairedTitle = /^workout$/i.test(String(item.title ?? '').trim())
      ? 'Optional workout'
      : item.title.replace(/\bWorkout\b/i, 'Optional workout')

    diagnostic.workoutScheduleReason = `${grounding.reason} Marked optional before rendering.`
    diagnostic.scheduleValidationRepairs.push({
      reason: 'Workout was not grounded strongly enough to render as mandatory.',
      before: `${item.start}-${item.end} ${item.title}`,
      after: `${item.start}-${item.end} ${repairedTitle}`,
    })

    return {
      ...item,
      title: repairedTitle,
      kind: 'optional',
      reason: 'Workout is optional because the source context did not make it mandatory.',
    }
  })
}

function getScheduledMinutesForWorkItem(workItem = {}, items = []) {
  return items.reduce((total, item) => {
    if (!planTitleMatchesRankedItem(item.title, workItem.title)) {
      return total
    }

    return total + (dailyPlanItemDurationMinutes(item) ?? 0)
  }, 0)
}

function getLargestScheduledBlockForWorkItem(workItem = {}, items = []) {
  return items.reduce((largest, item) => {
    if (!planTitleMatchesRankedItem(item.title, workItem.title)) {
      return largest
    }

    return Math.max(largest, dailyPlanItemDurationMinutes(item) ?? 0)
  }, 0)
}

function getHardDueTodayWorkItemsForDailyPlan(card = {}, targetCards = []) {
  const dueKeys = new Set(
    getTodayDueItemsForDailyPlan(card)
      .map((item) => normalizePlanTitleKey(item.title))
      .filter(Boolean),
  )

  return getPriorityWorkItemsForDailyPlan(targetCards)
    .filter((workItem) => !['todoist', 'task'].includes(String(workItem.sourceType ?? '').toLowerCase()))
    .filter((workItem) => {
      const key = normalizePlanTitleKey(workItem.title)
      return Boolean(key && [...dueKeys].some((dueKey) => key.includes(dueKey) || dueKey.includes(key)))
    })
    .map((workItem) => ({
      ...workItem,
      durationMinutes: Math.max(90, Number(workItem.durationMinutes) || 90),
    }))
}

function getRankedSchedulingItemForPlanTitle(card = {}, planTitle = '') {
  const rankedItems = getScheduleContextForCard(card)?.today?.rankedSchedulingItems ?? []
  const title = String(planTitle ?? '')

  return (Array.isArray(rankedItems) ? rankedItems : []).find((item) =>
    planTitleMatchesRankedItem(title, item?.title),
  ) ?? null
}

function getPlanItemLabelOrEstimate(item = {}, card = {}) {
  const rankedItem = getRankedSchedulingItemForPlanTitle(card, item.title)
  const labelText = [
    item.label,
    item.durationLabel,
    item.todoistDurationLabel,
    rankedItem?.label,
    rankedItem?.durationLabel,
    rankedItem?.todoistDurationLabel,
    ...(Array.isArray(rankedItem?.labels) ? rankedItem.labels : []),
  ].filter(Boolean).join(' ')
  const estimateMinutes = Number(rankedItem?.estimateMinutes ?? rankedItem?.estimatedMinutes)

  return {
    rankedItem,
    labelOrEstimate: compactText(
      labelText ||
        (Number.isFinite(estimateMinutes) && estimateMinutes > 0 ? `${Math.round(estimateMinutes)} min estimate` : ''),
      80,
    ) || null,
    estimateMinutes: Number.isFinite(estimateMinutes) && estimateMinutes > 0 ? Math.round(estimateMinutes) : null,
  }
}

function getDurationCapForPlanItem(item = {}, card = {}) {
  const { rankedItem, labelOrEstimate, estimateMinutes } = getPlanItemLabelOrEstimate(item, card)
  const title = String(item?.title ?? '')
  const text = `${title} ${labelOrEstimate ?? ''}`.toLowerCase()
  const sourceType = String(rankedItem?.sourceType ?? '').toLowerCase()

  if (['calendar', 'exam', 'weather', 'whoop', 'brown_event'].includes(sourceType) || item.locked || item.kind === 'calendar_event') {
    return { maxAllowedMinutes: null, labelOrEstimate, reason: '' }
  }

  if (/\bvery\s*quick\b/.test(text)) {
    return { maxAllowedMinutes: 15, labelOrEstimate: labelOrEstimate || 'Very Quick', reason: 'Very Quick items should stay in a 5-15 minute block.' }
  }

  if (/\bquick\b/.test(text) || /\b(laundry|trash|dish(?:es)?|email|errand)\b/.test(text)) {
    return { maxAllowedMinutes: 30, labelOrEstimate: labelOrEstimate || 'Quick', reason: 'Quick tasks should be one short duration-capped block.' }
  }

  if (/\bmoderate\b/.test(text)) {
    return { maxAllowedMinutes: 60, labelOrEstimate: labelOrEstimate || 'Moderate', reason: 'Moderate tasks should stay under an hour unless the source estimate says otherwise.' }
  }

  if (/\blong\b/.test(text) && !/\bvery\s*long\b/.test(text)) {
    return { maxAllowedMinutes: 180, labelOrEstimate: labelOrEstimate || 'Long', reason: 'Long tasks can use a larger block, but should not consume the whole day by accident.' }
  }

  if (estimateMinutes !== null && estimateMinutes > 0 && sourceType === 'todoist') {
    return {
      maxAllowedMinutes: Math.max(15, Math.min(180, estimateMinutes)),
      labelOrEstimate,
      reason: 'Todoist scheduled time should not exceed its source estimate.',
    }
  }

  return { maxAllowedMinutes: null, labelOrEstimate, reason: '' }
}

function isReclaimableFutureAdminBlock(item = {}, dueWorkItem = {}) {
  const title = String(item?.title ?? '')

  return !item.locked &&
    !planTitleMatchesRankedItem(title, dueWorkItem.title) &&
    /\b(tb risk|health forms?|immunization|admin|forms?|application)\b/i.test(title) &&
    !/\b(today|tonight|due now|submit tonight)\b/i.test(title)
}

function isReclaimableRecoveryBlock(item = {}) {
  const duration = dailyPlanItemDurationMinutes(item)

  return duration !== null &&
    duration > 45 &&
    !item.locked &&
    /\b(open|recovery|recover|wind down|optional|buffer|free|decompress)\b/i.test(item.title)
}

function isReclaimableLateNonUrgentBlock(item = {}, hardDueItems = []) {
  const duration = dailyPlanItemDurationMinutes(item)

  return duration !== null &&
    duration >= 20 &&
    !item.locked &&
    !['calendar_event', 'meal'].includes(item.kind) &&
    item.startMinutes >= 20 * 60 &&
    !isHardDueWorkTitle(item.title, hardDueItems) &&
    /\b(setup ai second brain|course placement|optional|workout|project|open|buffer|free|recovery|wind down|personal)\b/i.test(item.title)
}

function replaceLateBlockWithDueTonightWrap(items, index, workItem, diagnostic, reason) {
  const item = items[index]
  const duration = dailyPlanItemDurationMinutes(item)

  if (duration === null || duration < 20) {
    return items
  }

  const before = `${item.start}-${item.end} ${item.title}`
  const title = duration >= 45
    ? `${workItem.title} wrap / submission`
    : `${workItem.title} final check`
  const replacement = {
    ...item,
    title,
    kind: workItem.kind || 'assignment',
    sourceCardIds: workItem.sourceCardIds ?? [],
    reason,
    aiSuggested: true,
    locked: false,
  }

  diagnostic.priorityViolationsDetected.push({
    type: 'nonurgent_after_due_tonight',
    details: `${item.title} appeared late while ${workItem.title} still needed due-tonight wrap.`,
    repaired: true,
  })
  diagnostic.scheduleValidationRepairs.push({
    reason,
    before,
    after: `${replacement.start}-${replacement.end} ${replacement.title}`,
  })

  return [
    ...items.slice(0, index),
    replacement,
    ...items.slice(index + 1),
  ]
}

function enforceDueTonightLongAssignmentPriority(items = [], hardDueItems = [], diagnostic = createDailyPlanValidationDiagnostic()) {
  let nextItems = [...items]
  const dueTonightLongItems = hardDueItems.filter((workItem) =>
    Number(workItem.estimateMinutes) >= 240 ||
      Number(workItem.durationMinutes) >= 120 ||
      /\b\d+\s*hr\b/i.test(String(workItem.reason ?? '')),
  )

  for (const workItem of dueTonightLongItems) {
    const targetTonightMinutes = Math.min(Number(workItem.estimateMinutes) || 240, 180)
    let scheduledMinutes = getScheduledMinutesForWorkItem(workItem, nextItems)
    const workoutIndex = nextItems.findIndex((item) =>
      !item.locked &&
        /\bworkout\b/i.test(item.title) &&
        !isHardDueWorkTitle(item.title, dueTonightLongItems) &&
        scheduledMinutes < 150,
    )

    if (workoutIndex !== -1) {
      nextItems = replaceScheduleBlockWithDueWork(
        nextItems,
        workoutIndex,
        workItem,
        diagnostic,
        `${workItem.title} is due tonight, so optional workout time was reclaimed for the assignment.`,
      )
      scheduledMinutes = getScheduledMinutesForWorkItem(workItem, nextItems)
    }

    let lateNonurgentIndex = nextItems.findIndex((item) => isReclaimableLateNonUrgentBlock(item, dueTonightLongItems))
    while (lateNonurgentIndex !== -1 && getScheduledMinutesForWorkItem(workItem, nextItems) < targetTonightMinutes) {
      nextItems = replaceLateBlockWithDueTonightWrap(
        nextItems,
        lateNonurgentIndex,
        workItem,
        diagnostic,
        `${workItem.title} is due tonight, so late non-urgent work was converted to wrap/submission.`,
      )
      lateNonurgentIndex = nextItems.findIndex((item) => isReclaimableLateNonUrgentBlock(item, dueTonightLongItems))
    }

    const finalLateNonurgentIndex = nextItems.findIndex((item) =>
      item.startMinutes >= 22 * 60 &&
        isReclaimableLateNonUrgentBlock(item, dueTonightLongItems),
    )
    if (finalLateNonurgentIndex !== -1) {
      nextItems = replaceLateBlockWithDueTonightWrap(
        nextItems,
        finalLateNonurgentIndex,
        workItem,
        diagnostic,
        `${workItem.title} is due tonight, so the final late block was kept for wrap/submission.`,
      )
    }
  }

  return nextItems
}

function replaceScheduleBlockWithDueWork(items, index, workItem, diagnostic, reason) {
  const item = items[index]
  const duration = dailyPlanItemDurationMinutes(item)

  if (duration === null || duration < 30) {
    return items
  }

  const isRecovery = /\b(recovery|recover|wind down|decompress|open)\b/i.test(item.title)
  const preservedWindDownMinutes = isRecovery && duration > 60 ? 45 : 0
  const workMinutes = Math.max(30, duration - preservedWindDownMinutes)
  const workEnd = item.startMinutes + workMinutes
  const before = `${item.start}-${item.end} ${item.title}`
  const replacementItems = [
    {
      ...item,
      title: workItem.title,
      kind: workItem.kind || 'assignment',
      sourceCardIds: workItem.sourceCardIds ?? [],
      reason,
      aiSuggested: true,
      locked: false,
      end: formatMinutesAsClockLabel(workEnd),
      endMinutes: workEnd,
    },
  ]

  if (preservedWindDownMinutes >= 20 && item.endMinutes - workEnd >= 20) {
    replacementItems.push({
      ...item,
      start: formatMinutesAsClockLabel(workEnd),
      startMinutes: workEnd,
      title: 'Wind down',
      kind: 'optional',
      sourceCardIds: [],
      reason: 'Capped wind-down after due-tonight work received a meaningful block.',
      aiSuggested: true,
      locked: false,
    })
  }

  diagnostic.scheduleValidationRepairs.push({
    reason,
    before,
    after: replacementItems.map((replacement) => `${replacement.start}-${replacement.end} ${replacement.title}`).join(' / '),
  })

  return [
    ...items.slice(0, index),
    ...replacementItems,
    ...items.slice(index + 1),
  ]
}

function getDuplicatePlanItemGroups(items = []) {
  const groups = new Map()

  items.forEach((item, index) => {
    if (item.locked || ['calendar_event', 'meal', 'optional', 'buffer'].includes(item.kind)) {
      return
    }

    const key = normalizePlanTitleKey(item.title)
    if (!key) {
      return
    }

    const current = groups.get(key) ?? { title: item.title, entries: [] }
    current.entries.push({ item, index, durationMinutes: dailyPlanItemDurationMinutes(item) ?? 0 })
    groups.set(key, current)
  })

  return [...groups.values()].filter((group) => group.entries.length > 1)
}

function isHardDueWorkTitle(title, hardDueItems = []) {
  return hardDueItems.some((workItem) => planTitleMatchesRankedItem(title, workItem.title))
}

function splitCappedPlanItemWithDueWork(items, index, capMinutes, dueWorkItem, diagnostic, reason) {
  const item = items[index]
  const duration = dailyPlanItemDurationMinutes(item)

  if (duration === null || duration <= capMinutes || duration - capMinutes < 20) {
    return items
  }

  const cappedEnd = item.startMinutes + capMinutes
  const before = `${item.start}-${item.end} ${item.title}`
  const cappedItem = {
    ...item,
    end: formatMinutesAsClockLabel(cappedEnd),
    endMinutes: cappedEnd,
    reason: reason || 'Capped quick task duration before due work.',
  }
  const dueItem = {
    ...item,
    start: formatMinutesAsClockLabel(cappedEnd),
    startMinutes: cappedEnd,
    title: dueWorkItem.title,
    kind: dueWorkItem.kind || 'assignment',
    sourceCardIds: dueWorkItem.sourceCardIds ?? [],
    reason: `${dueWorkItem.title} is due today/tonight, so excess quick-task time was reclaimed.`,
    aiSuggested: true,
    locked: false,
  }

  diagnostic.scheduleValidationRepairs.push({
    reason: dueItem.reason,
    before,
    after: `${cappedItem.start}-${cappedItem.end} ${cappedItem.title} / ${dueItem.start}-${dueItem.end} ${dueItem.title}`,
  })

  return [
    ...items.slice(0, index),
    cappedItem,
    dueItem,
    ...items.slice(index + 1),
  ]
}

function repairDuplicateAndOverlongTasksForDueWork(items = [], card = {}, hardDueItems = [], diagnostic = createDailyPlanValidationDiagnostic()) {
  let nextItems = [...items]
  const primaryDueWork = hardDueItems.find((workItem) => getScheduledMinutesForWorkItem(workItem, nextItems) < 90) ?? hardDueItems[0] ?? null

  if (!primaryDueWork) {
    return nextItems
  }

  for (const group of getDuplicatePlanItemGroups(nextItems)) {
    if (isHardDueWorkTitle(group.title, hardDueItems)) {
      diagnostic.duplicateScheduledItems.push({
        title: group.title,
        count: group.entries.length,
        totalMinutes: group.entries.reduce((total, entry) => total + entry.durationMinutes, 0),
        allowed: true,
        reason: 'Allowed split because this is source-backed due-today work.',
      })
      continue
    }

    const firstEntry = group.entries[0]
    const cap = getDurationCapForPlanItem(firstEntry.item, card)
    const maxAllowedMinutes = cap.maxAllowedMinutes ?? Math.max(30, firstEntry.durationMinutes)

    diagnostic.duplicateScheduledItems.push({
      title: group.title,
      count: group.entries.length,
      totalMinutes: group.entries.reduce((total, entry) => total + entry.durationMinutes, 0),
      allowed: false,
      reason: 'Repeated non-source-backed task blocks were reclaimed for due-today work.',
    })

    for (const entry of [...group.entries].slice(1).sort((left, right) => right.index - left.index)) {
      nextItems = replaceScheduleBlockWithDueWork(
        nextItems,
        entry.index,
        primaryDueWork,
        diagnostic,
        `${primaryDueWork.title} is due today/tonight, so repeated ${group.title} time was reclaimed.`,
      )
    }

    const firstIndex = nextItems.findIndex((item) =>
      normalizePlanTitleKey(item.title) === normalizePlanTitleKey(group.title),
    )
    if (firstIndex !== -1) {
      nextItems = splitCappedPlanItemWithDueWork(
        nextItems,
        firstIndex,
        maxAllowedMinutes,
        primaryDueWork,
        diagnostic,
        'Capped repeated quick task before due-today work.',
      )
    }
  }

  for (let index = nextItems.length - 1; index >= 0; index -= 1) {
    const item = nextItems[index]
    if (isHardDueWorkTitle(item.title, hardDueItems)) {
      continue
    }

    const duration = dailyPlanItemDurationMinutes(item)
    const cap = getDurationCapForPlanItem(item, card)

    if (duration === null || cap.maxAllowedMinutes === null || duration <= cap.maxAllowedMinutes) {
      continue
    }

    diagnostic.durationCapViolations.push({
      title: item.title,
      labelOrEstimate: cap.labelOrEstimate,
      scheduledMinutes: duration,
      maxAllowedMinutes: cap.maxAllowedMinutes,
      reason: cap.reason,
    })

    nextItems = splitCappedPlanItemWithDueWork(
      nextItems,
      index,
      cap.maxAllowedMinutes,
      primaryDueWork,
      diagnostic,
      cap.reason,
    )
  }

  return nextItems
}

function enforceDueTodayDailyPlanConstraints(items = [], card = {}, targetCards = [], diagnostic = createDailyPlanValidationDiagnostic()) {
  let nextItems = [...items]
  const hardDueItems = getHardDueTodayWorkItemsForDailyPlan(card, targetCards)

  nextItems = repairDuplicateAndOverlongTasksForDueWork(nextItems, card, hardDueItems, diagnostic)

  for (const workItem of hardDueItems) {
    const scheduledMinutes = getScheduledMinutesForWorkItem(workItem, nextItems)
    const largestBlock = getLargestScheduledBlockForWorkItem(workItem, nextItems)
    const targetMinutes = Math.min(90, Math.max(45, Number(workItem.durationMinutes) || 90))
    const targetLargestBlock = Math.min(60, targetMinutes)
    const underScheduled = scheduledMinutes < targetMinutes || largestBlock < targetLargestBlock

    if (underScheduled) {
      const futureAdminIndex = nextItems.findIndex((item) => isReclaimableFutureAdminBlock(item, workItem))
      if (futureAdminIndex !== -1) {
        nextItems = replaceScheduleBlockWithDueWork(
          nextItems,
          futureAdminIndex,
          workItem,
          diagnostic,
          `${workItem.title} is due today/tonight, so it replaced future admin that can wait.`,
        )
      }

      const recoveryIndex = nextItems.findIndex((item) => isReclaimableRecoveryBlock(item))
      if (getScheduledMinutesForWorkItem(workItem, nextItems) < 90 && recoveryIndex !== -1) {
        nextItems = replaceScheduleBlockWithDueWork(
          nextItems,
          recoveryIndex,
          workItem,
          diagnostic,
          `${workItem.title} is due today/tonight, so long recovery was capped and reclaimed for source-backed work.`,
        )
      }
    }

    const estimatedNeed = Number(workItem.estimateMinutes) || Number(workItem.durationMinutes) || 0
    const remainingRecoveryIndex = nextItems.findIndex((item) => isReclaimableRecoveryBlock(item))
    if (
      estimatedNeed >= 120 &&
      getScheduledMinutesForWorkItem(workItem, nextItems) < Math.min(estimatedNeed, 240) &&
      remainingRecoveryIndex !== -1
    ) {
      nextItems = replaceScheduleBlockWithDueWork(
        nextItems,
        remainingRecoveryIndex,
        workItem,
        diagnostic,
        `${workItem.title} still needs substantial due-tonight progress, so excess recovery was capped.`,
      )
    }
  }

  nextItems = enforceDueTonightLongAssignmentPriority(nextItems, hardDueItems, diagnostic)

  return nextItems
}

function getApplicationCardsById(targetCards = []) {
  return new Map(
    (Array.isArray(targetCards) ? targetCards : [])
      .filter((card) => getCardType(card) === 'application')
      .map((card) => [String(card?.id ?? ''), card])
      .filter(([id]) => id),
  )
}

function getSourceBackedProjectTitleForMixedRow(item, targetCards = []) {
  const text = normalizeRepairKey(item?.title)
  const projectCards = (Array.isArray(targetCards) ? targetCards : [])
    .filter((card) => getCardType(card) === 'project')

  return projectCards.find((card) => {
    const title = normalizeRepairKey(card?.title)
    const project = normalizeRepairKey(card?.sourcePayload?.project)
    return (title && (text.includes(title) || title.includes(text))) ||
      (project && (text.includes(project) || project.includes(text))) ||
      (/\b(python|numpy)\b/.test(text) && /\b(python|numpy)\b/.test(`${title} ${project}`))
  })?.title ?? ''
}

function getWaitingApplicationMatchForDailyItem(item, applicationCardsById) {
  const text = normalizeRepairKey(item?.title)
  const sourceIds = new Set((item?.sourceCardIds ?? []).map(String))

  for (const card of applicationCardsById.values()) {
    const state = getApplicationPlanningStateForAi(card)

    if (!['waiting', 'completed'].includes(state)) {
      continue
    }

    const id = String(card?.id ?? '')
    const title = normalizeRepairKey(card?.title)

    if ((id && sourceIds.has(id)) || (title && text.includes(title))) {
      return card
    }
  }

  return null
}

function isMixedAdminProjectDailyRow(item) {
  const text = String(item?.title ?? '').toLowerCase()
  const hasJoiner = /\s(?:\+|&|and|\/)\s/i.test(text) || /:\s*.+\s(?:\+|&|and|\/)\s/i.test(text)
  const hasAdmin = /\b(admin|application|brown step|student|email|forms?|deadline)\b/i.test(text)
  const hasDeepWork = /\b(project|python|numpy|portfolio|coding|assignment|deep work|learn python)\b/i.test(text)

  return hasJoiner && hasAdmin && hasDeepWork
}

function repairApplicationAndMixedDailyPlanRows(items, targetCards, diagnostic) {
  const applicationCardsById = getApplicationCardsById(targetCards)

  return items
    .map((item) => {
      if (item.locked) {
        return item
      }

      const waitingApplication = getWaitingApplicationMatchForDailyItem(item, applicationCardsById)
      const mixedRow = isMixedAdminProjectDailyRow(item)

      if (!waitingApplication && !mixedRow) {
        return item
      }

      if (mixedRow) {
        const repairedTitle = getSourceBackedProjectTitleForMixedRow(item, targetCards) ||
          (/\b(python|numpy)\b/i.test(item.title) ? 'Learn Python' : '')

        diagnostic.mixedWorkTypeRows.push({
          row: `${item.start}-${item.end} ${item.title}`,
          issue: 'mixed unrelated admin/application and deep-work items',
          repaired: Boolean(repairedTitle),
        })

        if (repairedTitle) {
          return {
            ...item,
            title: repairedTitle,
            kind: 'project',
            sourceCardIds: (item.sourceCardIds ?? []).filter((id) => {
              const card = applicationCardsById.get(String(id))
              return !card || !['waiting', 'completed'].includes(getApplicationPlanningStateForAi(card))
            }),
            reason: 'Repaired mixed admin/application plus project row to source-backed project work.',
          }
        }
      }

      if (waitingApplication) {
        diagnostic.waitingApplicationRowsRemoved.push({
          row: `${item.start}-${item.end} ${item.title}`,
          applicationTitle: compactText(waitingApplication.title, 120),
          planningState: getApplicationPlanningStateForAi(waitingApplication),
          repaired: true,
        })
        return null
      }

      return item
    })
    .filter(Boolean)
}

function getBriefScheduleConflicts(brief, items = [], targetCards = []) {
  const briefKey = normalizeRepairKey(brief)
  const scheduledKeys = items.map((item) => normalizeRepairKey(item?.title)).filter(Boolean)

  if (!briefKey) {
    return []
  }

  return (Array.isArray(targetCards) ? targetCards : [])
    .filter((card) => ['topic', 'project', 'application', 'admin', 'assignment'].includes(getCardType(card)))
    .map((card) => ({
      title: compactText(card?.title, 100),
      key: normalizeRepairKey(card?.title),
    }))
    .filter((entry) => entry.title && entry.key && briefKey.includes(entry.key))
    .filter((entry) => !scheduledKeys.some((scheduledKey) => scheduledKey.includes(entry.key) || entry.key.includes(scheduledKey)))
    .map((entry) => ({
      mentionedItem: entry.title,
      reason: 'Brief mentions a source item that is not present in the final rendered schedule rows.',
    }))
}

function buildScheduleBackedDailyBrief(items = [], card = {}) {
  const lockedTitles = items
    .filter((item) => item.locked && item.kind === 'calendar_event')
    .map((item) => item.title)
  const mealTitles = items
    .filter((item) => item.kind === 'meal')
    .map((item) => item.title)
  const workTitles = items
    .filter((item) => !item.locked && !['meal', 'buffer', 'optional'].includes(item.kind))
    .map((item) => item.title)
  const optionalTitles = items
    .filter((item) => !item.locked && ['meal', 'buffer', 'optional'].includes(item.kind))
    .map((item) => item.title)
  const namedWork = [...new Set(workTitles)].slice(0, 3)
  const namedMeals = [...new Set(mealTitles)].slice(0, 2)
  const hasOpenTime = optionalTitles.some((title) => isOpenOrRecoveryTitle(title))
  const rowSummary = [...namedMeals, ...namedWork].filter(Boolean).slice(0, 4)
  const anchorSentence = lockedTitles.length
    ? `${lockedTitles[0]} anchors the fixed part of the day.`
    : ''
  const rowSentence = rowSummary.length
    ? `Use the remaining rows for ${rowSummary.join(', ')}.`
    : ''
  const openSentence = hasOpenTime
    ? 'Keep the explicit open time genuinely flexible.'
    : ''

  if (anchorSentence || rowSentence || openSentence) {
    return compactAiSentence([anchorSentence, rowSentence, openSentence].filter(Boolean).join(' '), 190)
  }

  if (namedWork.length) {
    return compactAiSentence(`Today stays focused on the rendered schedule rows: ${namedWork.join(', ')}.`, 190)
  }

  const sourceEventCount = getSourceCalendarEventsForDailyPlan(card).length
  return sourceEventCount
    ? 'The fixed calendar rows define today; keep the remaining time light and flexible.'
    : 'Today stays light: use only the rendered rows and leave the rest flexible.'
}

function getDailyBriefRowConsistencyIssues(brief = '', items = [], card = {}, targetCards = []) {
  const issues = []
  const briefText = String(brief ?? '')
  const briefKey = normalizeRepairKey(briefText)
  const rowText = items.map((item) => item.title).join(' ')
  const rowKey = normalizeRepairKey(rowText)
  const dueItemTitles = getTodayDueItemsForDailyPlan(card).map((item) => item.title)
  const scheduledDueItems = dueItemTitles.filter((title) => rowKey.includes(normalizeRepairKey(title)))
  const sourceEvents = getSourceBackedEventMentionsForDailyPlan(card, targetCards)
  const brownEventScheduled = items.some((item) =>
    /\bbrown event\b/i.test(String(item?.title ?? '')) &&
      rowReferencesSourceBackedEvent(item, sourceEvents),
  )
  const meaningfulWorkRows = items.filter((item) =>
    !item.locked &&
      !['meal', 'optional', 'buffer'].includes(item.kind) &&
      !isOpenOrRecoveryTitle(item.title),
  )
  const reservedMatch = briefText.match(/\breserved for\s+([^.;]+)/i)

  if (reservedMatch) {
    const reservedLabel = reservedMatch[1].replace(/\b(open rows?|remaining rows?)\b/gi, '').trim()
    const reservedKey = normalizeRepairKey(reservedLabel)
    const openRows = items.filter((item) => item.kind === 'optional' || isOpenOrRecoveryTitle(item.title))
    const nonMatchingOpenRows = openRows.filter((item) => !normalizeRepairKey(item.title).includes(reservedKey))

    if (reservedKey && nonMatchingOpenRows.length) {
      issues.push(`Brief says open rows are reserved for ${reservedLabel}, but open/free rows render as ${nonMatchingOpenRows.map((row) => row.title).join(', ')}.`)
    }
  }

  if (/\b(clear|finish|complete)\s+(?:the\s+)?(?:overdue|due|urgent)\s+work\b/i.test(briefText) && !scheduledDueItems.length) {
    issues.push('Brief claims overdue/due work is scheduled, but no due-work row appears in the final schedule.')
  }

  if (/\bbrown event\b/i.test(briefText) && !brownEventScheduled) {
    issues.push('Brief mentions a Brown event, but no source-backed Brown event row appears in the final schedule.')
  }

  if (/\bwork blocks?\b/i.test(briefText) && !meaningfulWorkRows.length) {
    issues.push('Brief mentions work blocks, but the final rows are meal/open/recovery time.')
  }

  for (const conflict of getBriefScheduleConflicts(brief, items, targetCards)) {
    issues.push(`${conflict.mentionedItem}: ${conflict.reason}`)
  }

  if (briefKey.includes('laundry') && !rowKey.includes('laundry')) {
    issues.push('Brief mentions Laundry, but no Laundry row appears in the final schedule.')
  }

  return [...new Set(issues)]
}

function validateAndRepairDailyBrief(brief = '', items = [], card = {}, targetCards = [], diagnostic = createDailyPlanValidationDiagnostic()) {
  const issues = getDailyBriefRowConsistencyIssues(brief, items, card, targetCards)

  if (!issues.length) {
    diagnostic.briefValidation = {
      passed: true,
      issues: [],
      repairedBrief: null,
    }
    return brief
  }

  const repairedBrief = buildScheduleBackedDailyBrief(items, card)
  diagnostic.briefValidation = {
    passed: false,
    issues,
    repairedBrief,
  }
  diagnostic.scheduleValidationRepairs.push({
    reason: 'Repaired Daily Schedule brief so it matches final rendered rows.',
    before: brief,
    after: repairedBrief,
  })

  return repairedBrief
}

function buildFallbackDailyBrief(insight = {}, card = {}) {
  const sourceText = compactAiSentence(
    insight?.aiDailySchedulePlan?.brief ||
      insight?.nativeText ||
      insight?.insight ||
      insight?.suggestedMove,
    180,
  )

  if (sourceText && !isGenericDailyBrief(sourceText)) {
    return sourceText
  }

  const eventCount = getSourceCalendarEventsForDailyPlan(card).length
  const dueTitles = getTodayDueItemTitlesForDailyPlan(card)
  const rankedItems = getScheduleContextForCard(card)?.today?.rankedSchedulingItems ?? []
  const topOverdue = rankedItems.find((item) => Number(item.urgencyTier) <= 1)
  const topLater = rankedItems.find((item) => Number(item.urgencyTier) >= 3)

  if (topOverdue?.title) {
    return topLater?.title
      ? `${topOverdue.title} gets the first meaningful work time; lower-priority items like ${topLater.title} wait until urgent work has coverage.`
      : `${topOverdue.title} gets the first meaningful work time because it is the highest-ranked urgent item today.`
  }

  if (eventCount) {
    return dueTitles.length
      ? 'Work around the fixed calendar blocks, then use the open time to clear the real due items.'
      : 'Let the fixed calendar blocks shape the day, and keep the open time simple.'
  }

  return dueTitles.length
    ? 'Use the open blocks to clear quick due items first, then give the largest remaining block to the main project.'
    : 'Use the open blocks for one real priority, with meals placed as short stops instead of windows.'
}

function isGenericDailyBrief(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase()

  return !text ||
    Boolean(getGenericAiLabelMatch(text)) ||
    /\b(planned tasks|today's usable blocks|productive day|stay focused|make the most|protect your deep work)\b/i.test(text)
}

function validateAndFinalizeDailyPlan({ rawPlan, insight, card, targetSet, scheduleBlockPlans = [], targetCards = [], userMemoryContext = '' }) {
  const diagnostic = createDailyPlanValidationDiagnostic()
  const contextOverrides = getDailyPlanContextOverrides({ card, targetCards, userMemoryContext })
  const planningCard = getContextFilteredScheduleCard(card, contextOverrides)
  const planningTargetCards = getContextFilteredTargetCards(targetCards, contextOverrides)
  const sourceEvents = getSourceCalendarEventsForDailyPlan(planningCard)
  const targetCardId = String(card?.id ?? insight?.targetCardId ?? insight?.cardId ?? '').trim()
  const rawPlanCardId = String(rawPlan?.cardId ?? '').trim()
  diagnostic.contextOverridesApplied = contextOverrides.map((override) => ({
    sourceItemId: override.sourceItemId,
    title: override.title,
    overrideType: override.overrideType,
    sourceStatus: override.sourceStatus,
    contextStatus: override.contextStatus,
    applied: override.applied,
    reason: override.reason,
  }))
  diagnostic.sourceCalendarEvents = sourceEvents.map((event) => ({
    title: event.title,
    start: event.start,
    end: event.end,
  }))

  const rawItems = Array.isArray(rawPlan?.items) ? rawPlan.items : []
  const normalizedRawItems = rawItems
    .slice(0, 12)
    .map((item) => normalizeDailyPlanItem(item, targetSet))
    .filter(Boolean)
  let items = removeCompletedContextRows(normalizedRawItems, contextOverrides, diagnostic)
  if (!normalizedRawItems.length && scheduleBlockPlans.length) {
    diagnostic.priorityViolationsDetected.push({
      type: 'schedule_block_plan_without_daily_plan',
      details: 'Today Schedule received block-level AI output but no valid chronological aiDailySchedulePlan.',
      repaired: false,
    })
  }
  const exactCalendarItems = items.filter((item) => item.kind === 'calendar_event')
  const calendarItemKeys = new Set(exactCalendarItems.map((item) =>
    `${normalizePlanTitleKey(item.title)}|${normalizeTimeRangeText(item.start)}|${normalizeTimeRangeText(item.end)}`,
  ))

  for (const event of sourceEvents) {
    const key = `${normalizePlanTitleKey(event.title)}|${normalizeTimeRangeText(event.start)}|${normalizeTimeRangeText(event.end)}`

    if (!calendarItemKeys.has(key)) {
      diagnostic.omittedCalendarEvents.push({
        title: event.title,
        start: event.start,
        end: event.end,
        reason: 'AI plan omitted or changed this locked event; repaired from source calendar.',
      })
      items.push(getCalendarEventPlanItem(event))
    }
  }

  items = ensureMealsInDailyPlan(items, planningCard)
  items = ensureMealWindowFreeTimeUsed(items, planningCard, planningTargetCards, diagnostic)
  items = ensureMajorUsableBlockCoverage(items, planningCard, diagnostic, planningTargetCards)
  items = splitLargeVagueDailyPlanBlocks(items, planningCard, diagnostic)
  items = ensurePriorityWorkItemsPlanned(items, planningCard, planningTargetCards)
  items = ensureOpportunityWorkQueuePlanned(items, planningCard, planningTargetCards, diagnostic)
  items = enforceDueTodayDailyPlanConstraints(items, planningCard, planningTargetCards, diagnostic)
  items = repairApplicationAndMixedDailyPlanRows(items, planningTargetCards, diagnostic)
  items = repairUnsupportedEventMentions(items, planningCard, planningTargetCards, diagnostic)
  items = repairWorkoutGrounding(items, planningTargetCards, userMemoryContext, diagnostic)
  items = coalesceShortDailyPlanItems(items)
    .filter((item) => item.title && item.startMinutes !== null && item.endMinutes !== null && item.endMinutes > item.startMinutes)
    .sort((left, right) => left.startMinutes - right.startMinutes || left.endMinutes - right.endMinutes)
  items = repairUnexplainedDailyPlanGaps(items, planningCard, diagnostic)
    .filter((item) => item.title && item.startMinutes !== null && item.endMinutes !== null && item.endMinutes > item.startMinutes)
    .sort((left, right) => left.startMinutes - right.startMinutes || left.endMinutes - right.endMinutes)
  items = repairAmbiguousExamWorkBlocks(items, diagnostic)
  diagnostic.schedulingDecisions = buildSchedulingDecisionsForDailyPlan(planningCard, items)
  diagnostic.priorityViolationsDetected = [
    ...diagnostic.priorityViolationsDetected,
    ...getPriorityViolationsForDailyPlan(planningCard, items),
  ]

  const validationFailureReasons = []
  const hardDueItemsForFinalValidation = getHardDueTodayWorkItemsForDailyPlan(planningCard, planningTargetCards)
  for (const group of getDuplicatePlanItemGroups(items)) {
    const totalMinutes = group.entries.reduce((total, entry) => total + entry.durationMinutes, 0)
    const allowed = isHardDueWorkTitle(group.title, hardDueItemsForFinalValidation)

    if (!diagnostic.duplicateScheduledItems.some((entry) => normalizePlanTitleKey(entry.title) === normalizePlanTitleKey(group.title))) {
      diagnostic.duplicateScheduledItems.push({
        title: group.title,
        count: group.entries.length,
        totalMinutes,
        allowed,
        reason: allowed
          ? 'Allowed split because this is source-backed due-today work.'
          : 'Duplicate non-source-backed task remained after repair.',
      })
    }

    if (!allowed) {
      validationFailureReasons.push(`duplicate task blocks remain: ${group.title}`)
    }
  }
  for (const item of items) {
    if (isHardDueWorkTitle(item.title, hardDueItemsForFinalValidation)) {
      continue
    }

    const duration = dailyPlanItemDurationMinutes(item)
    const cap = getDurationCapForPlanItem(item, planningCard)

    if (duration === null || cap.maxAllowedMinutes === null || duration <= cap.maxAllowedMinutes) {
      continue
    }

    if (!diagnostic.durationCapViolations.some((entry) =>
      normalizePlanTitleKey(entry.title) === normalizePlanTitleKey(item.title) &&
        Number(entry.scheduledMinutes) === duration,
    )) {
      diagnostic.durationCapViolations.push({
        title: item.title,
        labelOrEstimate: cap.labelOrEstimate,
        scheduledMinutes: duration,
        maxAllowedMinutes: cap.maxAllowedMinutes,
        reason: cap.reason,
      })
    }

    validationFailureReasons.push(`${item.title} exceeds duration cap`)
  }
  for (const workItem of getHardDueTodayWorkItemsForDailyPlan(planningCard, planningTargetCards)) {
    const scheduledMinutes = getScheduledMinutesForWorkItem(workItem, items)
    const largestBlock = getLargestScheduledBlockForWorkItem(workItem, items)
    const longRecovery = items.find((item) => isReclaimableRecoveryBlock(item))

    if ((scheduledMinutes < 90 || largestBlock < 60) && longRecovery) {
      validationFailureReasons.push(`${workItem.title} due today is under-scheduled while long recovery remains`)
    }
  }
  const oldSectionTitlePattern = /^(?:events|work time|suggested|also today)\b/i
  const oldSectionBriefPattern = /(?:^|[\n.;:]\s*)(?:work time|suggested|also today)\b/i
  const rawBrief = compactAiSentence(rawPlan?.brief, 190)
  let brief = isGenericDailyBrief(rawBrief)
    ? buildFallbackDailyBrief({ ...insight, aiDailySchedulePlan: { ...(insight?.aiDailySchedulePlan ?? {}), brief: '' } }, planningCard)
    : rawBrief || buildFallbackDailyBrief(insight, planningCard)
  const briefMissingItems = getBriefScheduleConflicts(brief, items, planningTargetCards)

  if (briefMissingItems.length || diagnostic.largeVagueBlocksDetected.length) {
    diagnostic.briefMentionsMissingScheduleItems = briefMissingItems
    brief = buildScheduleBackedDailyBrief(items, planningCard)
  }
  brief = validateAndRepairDailyBrief(brief, items, planningCard, planningTargetCards, diagnostic)

  if (!brief) {
    validationFailureReasons.push('daily brief missing')
  } else if (isGenericDailyBrief(brief)) {
    validationFailureReasons.push('daily brief is generic fluff')
  }

  if (rawPlanCardId && targetCardId && rawPlanCardId !== targetCardId) {
    validationFailureReasons.push(`aiDailySchedulePlan.cardId ${rawPlanCardId} did not match Today Schedule card ${targetCardId}`)
  }

  if (oldSectionBriefPattern.test(brief) || items.some((item) => oldSectionTitlePattern.test(item.title))) {
    validationFailureReasons.push('schedule contains old section labels')
  }

  if (diagnostic.mixedWorkTypeRows.some((row) => !row.repaired)) {
    validationFailureReasons.push('schedule contains mixed unrelated work types')
  }

  if (diagnostic.waitingApplicationRowsRemoved.some((row) => !row.repaired)) {
    validationFailureReasons.push('waiting application scheduled as active work')
  }

  if (diagnostic.omittedMajorBlocks.length) {
    validationFailureReasons.push('one or more major usable blocks were omitted')
  }

  // Priority allocation warnings are useful diagnostics, but they should not reject an
  // otherwise valid canonical aiDailySchedulePlan contract.

  for (const item of items) {
    const duration = dailyPlanItemDurationMinutes(item)
    const overlapsEvent = sourceEvents.some((event) =>
      item.kind !== 'calendar_event' && intervalsOverlap(item, event),
    )

    if (overlapsEvent) {
      validationFailureReasons.push(`AI item overlaps calendar event: ${item.title}`)
    }

    if (item.kind === 'meal') {
      const mealName = /dinner/i.test(item.title) ? 'dinner' : 'lunch'
      const mealWindow = getMealWindowsForDailyPlan(planningCard).find((windowEntry) => windowEntry.meal === mealName)
      const withinWindow = Boolean(
        mealWindow &&
          item.startMinutes >= mealWindow.startMinutes &&
          item.endMinutes <= mealWindow.endMinutes,
      )
      const overlappedEvent = sourceEvents.some((event) => intervalsOverlap(item, event))
      diagnostic.mealsScheduled.push({
        meal: mealName,
        start: item.start,
        end: item.end,
        durationMinutes: duration,
        withinWindow,
        overlappedEvent,
        overlappedLockedEvent: overlappedEvent,
      })
      if (duration !== 30) {
        validationFailureReasons.push(`${item.title} is not 30 minutes`)
      }
      if (!withinWindow) {
        validationFailureReasons.push(`${item.title} is outside its meal window`)
      }
      if (overlappedEvent) {
        validationFailureReasons.push(`${item.title} overlaps a calendar event`)
      }
    }

    if (
      duration !== null &&
      duration < 20 &&
      !['buffer', 'optional'].includes(item.kind) &&
      !/\b(buffer|transition|wrap)\b/i.test(item.title)
    ) {
      diagnostic.shortTaskBlocksDetected.push({
        title: item.title,
        start: item.start,
        end: item.end,
        durationMinutes: duration,
        accepted: false,
        reason: 'normal task block below 20 minutes',
      })
      validationFailureReasons.push(`normal task block under 20 minutes: ${item.title}`)
    }

    if (isLargeVagueDailyPlanItem(item)) {
      diagnostic.largeVagueBlocksDetected.push({
        title: item.title,
        start: item.start,
        end: item.end,
        durationMinutes: duration,
        reason: 'Large vague block remained after repair.',
      })
      validationFailureReasons.push(`large vague block remains: ${item.title}`)
    }
  }

  const calendarEventsPreserved = sourceEvents.every((event) =>
    items.some((item) =>
      item.kind === 'calendar_event' &&
        normalizePlanTitleKey(item.title) === normalizePlanTitleKey(event.title) &&
        normalizeTimeRangeText(item.start) === normalizeTimeRangeText(event.start) &&
        normalizeTimeRangeText(item.end) === normalizeTimeRangeText(event.end),
    ),
  )

  if (!calendarEventsPreserved) {
    validationFailureReasons.push('one or more factual calendar events changed or missing')
  }

  const chronological = items.every((item, index) => index === 0 || item.startMinutes >= items[index - 1].startMinutes)
  if (!chronological) {
    validationFailureReasons.push('schedule is not chronological')
  }

  diagnostic.renderedCalendarEvents = items
    .filter((item) => item.kind === 'calendar_event')
    .map((item) => ({
      title: item.title,
      start: item.start,
      end: item.end,
      locked: Boolean(item.locked),
    }))
  diagnostic.aiSuggestedItems = items
    .filter((item) => item.kind !== 'calendar_event')
    .map((item) => ({
      title: item.title,
      start: item.start,
      end: item.end,
      kind: item.kind,
      sourceCardIds: item.sourceCardIds,
    }))
  diagnostic.workoutScheduled = diagnostic.workoutScheduled ||
    items.some((item) => item.kind === 'workout' || /\bworkout\b/i.test(item.title))
  if (diagnostic.workoutScheduled && !diagnostic.workoutScheduleReason) {
    diagnostic.workoutScheduleReason = 'Workout appears in the rendered daily plan.'
  }
  diagnostic.chronological = chronological
  diagnostic.validationFailureReasons = [...new Set(validationFailureReasons)]
  diagnostic.validationPassed = diagnostic.validationFailureReasons.length === 0
  diagnostic.renderedScheduleSource = diagnostic.scheduleValidationRepairs.length ? 'ai_repaired' : 'ai'
  diagnostic.invalidRenderBlocked = diagnostic.scheduleValidationRepairs.length > 0

  if (!items.length || !diagnostic.validationPassed) {
    diagnostic.invalidRenderBlocked = true
    return { plan: null, diagnostic }
  }

  return {
    plan: {
      cardId: targetCardId,
      brief,
      items: items.map((item) => ({
        start: item.start,
        end: item.end,
        title: item.title,
        kind: item.kind,
        sourceCardIds: item.sourceCardIds,
        sourceEventId: item.sourceEventId,
        locked: Boolean(item.locked),
        aiSuggested: Boolean(item.aiSuggested),
        reason: item.reason,
      })),
      validationDiagnostic: diagnostic,
    },
    diagnostic,
  }
}

function getParentBlockBounds(parentBlock = {}) {
  const parentRange = splitTimeRangeLabel(parentBlock.localRange)
  const parentStartMeridiem = getMeridiem(parentRange?.startLabel)
  const parentEndMeridiem = getMeridiem(parentRange?.endLabel)

  return {
    startMinutes: parseClockLabelToMinutes(parentRange?.startLabel, parentStartMeridiem || parentEndMeridiem),
    endMinutes: parseClockLabelToMinutes(parentRange?.endLabel, parentEndMeridiem),
    startMeridiem: parentStartMeridiem,
    endMeridiem: parentEndMeridiem,
  }
}

function getSubBlockDurationFromTimeRange(subBlock, parentBlock) {
  const bounds = getParentBlockBounds(parentBlock)
  const startMinutes = parseClockLabelToMinutes(subBlock?.startLabel, bounds.startMeridiem || bounds.endMeridiem)
  const endMinutes = parseClockLabelToMinutes(subBlock?.endLabel, bounds.endMeridiem)

  return startMinutes !== null && endMinutes !== null && endMinutes > startMinutes
    ? endMinutes - startMinutes
    : null
}

function labelRepeatsParentBlock(label, parentBlock = {}) {
  const text = normalizeRepairKey(label)
  const range = normalizeRepairKey(parentBlock.localRange)
  const rangeWithoutMeridiem = range.replace(/\b(am|pm)\b/g, '').replace(/\s+/g, ' ').trim()

  return Boolean(
    text &&
      rangeWithoutMeridiem &&
      text.includes('block') &&
      (text.includes(range) || text.includes(rangeWithoutMeridiem)),
  )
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

function getTokenOverlapRepairCandidate(text, candidates = []) {
  const stopWords = new Set([
    'the',
    'and',
    'for',
    'with',
    'use',
    'block',
    'finish',
    'admin',
    'task',
    'tasks',
    'today',
    'tonight',
    'schedule',
  ])
  const sourceTokens = normalizeRepairKey(text)
    .split(' ')
    .filter((token) => token.length >= 4 && !stopWords.has(token))

  if (!sourceTokens.length) {
    return ''
  }

  const matches = candidates
    .map((candidate) => ({
      candidate,
      score: normalizeRepairKey(candidate)
        .split(' ')
        .filter((token) => sourceTokens.includes(token)).length,
    }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)

  return matches.length === 1 || matches[0]?.score > matches[1]?.score
    ? matches[0]?.candidate ?? ''
    : ''
}

function sanitizePlanLabel({
  label,
  sourceCardIds = [],
  targetCardMap = new Map(),
  diagnostic,
  qualityDiagnostic = null,
}) {
  const text = compactNativeLabel(label, 95)

  if (!text) {
    return { label: '', rejected: false }
  }

  if (hasUnfinishedOrTruncatedText(text)) {
    pushQualityEntry(qualityDiagnostic?.truncatedTextDetected, text)
    return { label: '', rejected: true }
  }

  if (!hasMalformedPlanLabelCharacters(text)) {
    const textKey = normalizeRepairKey(text)
    const candidates = getPlanLabelRepairCandidates(sourceCardIds, targetCardMap)
    const prefixRepairs = candidates
      .filter((candidate) => {
        const candidateKey = normalizeRepairKey(candidate)

        return textKey &&
          candidateKey &&
          textKey !== candidateKey &&
          textKey.split(' ').length >= 1 &&
          candidateKey.startsWith(textKey)
      })

    if (prefixRepairs.length === 1) {
      const repairedLabel = compactNativeLabel(prefixRepairs[0], 95)

      pushQualityEntry(qualityDiagnostic?.scheduleBlocksRepaired, {
        original: text,
        repaired: repairedLabel,
        reason: 'Matched truncated prefix to a source card title.',
      })

      return { label: repairedLabel, rejected: false }
    }

    const tokenRepair = /\b(?:packing\s*\/\s*admin|finish\s+packing|admin)\b/i.test(text)
      ? getTokenOverlapRepairCandidate(text, candidates)
      : ''

    if (tokenRepair) {
      const repairedLabel = compactNativeLabel(tokenRepair, 95)

      pushQualityEntry(qualityDiagnostic?.scheduleBlocksRepaired, {
        original: text,
        repaired: repairedLabel,
        reason: 'Replaced vague admin label with source-backed title.',
      })

      return { label: repairedLabel, rejected: false }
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
    pushQualityEntry(qualityDiagnostic?.scheduleBlocksRepaired, {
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

function createDroppedEnhancement({
  cardId = '',
  enhancementType = 'fallbackSuggestion',
  text = '',
  dropStage = 'product-validation',
  reason = '',
} = {}) {
  return {
    cardId: String(cardId ?? ''),
    enhancementType: String(enhancementType ?? 'fallbackSuggestion') || 'fallbackSuggestion',
    text: compactText(text, 180),
    dropStage,
    reason: compactText(reason, 220),
  }
}

function normalizeTopLevelNativeEnhancements(rawEnhancements, targetSet, labelSanitizationDiagnostic, targetCardMap, droppedEnhancements = []) {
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
        droppedEnhancements.push(createDroppedEnhancement({
          cardId,
          enhancementType,
          text: enhancement?.text ?? text,
          dropStage: !cardId || !targetSet.has(cardId) ? 'card-match' : 'product-validation',
          reason: !cardId
            ? 'Native enhancement did not include a target card ID.'
            : !targetSet.has(cardId)
              ? `Native enhancement target card "${cardId}" was not in the current deterministic card IDs.`
              : !AI_NATIVE_ENHANCEMENT_TYPES.includes(enhancementType)
                ? `Native enhancement type "${enhancementType}" is not renderable.`
                : 'Native enhancement text was empty after validation.',
        }))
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

function normalizeScheduleSubBlock(
  rawSubBlock,
  parentBlock,
  targetSet,
  labelSanitizationDiagnostic,
  targetCardMap,
  qualityDiagnostic,
) {
  const sourceCardIds = normalizeSourceCardIds(rawSubBlock?.sourceCardIds, targetSet)
  const sanitizedLabel = sanitizePlanLabel({
    label: rawSubBlock?.label ?? rawSubBlock?.title,
    sourceCardIds,
    targetCardMap,
    diagnostic: labelSanitizationDiagnostic,
    qualityDiagnostic,
  })
  const label = sanitizedLabel.label
  const rawZeroDuration = Number(rawSubBlock?.durationMinutes) === 0 ||
    /^0+\s*m(?:in(?:ute)?s?)?$/i.test(compactText(rawSubBlock?.durationLabel, 36))
  const genericMatch = getInvalidGenericScheduleLabelMatch(label)

  if (rawZeroDuration) {
    pushQualityEntry(qualityDiagnostic?.zeroMinutePlanItemsDetected, label || rawSubBlock?.label || rawSubBlock?.title)
  }

  if (!label || genericMatch) {
    if (genericMatch) {
      pushQualityEntry(qualityDiagnostic?.genericLabelsDetected, label || rawSubBlock?.label || rawSubBlock?.title)
      pushQualityEntry(qualityDiagnostic?.invalidScheduleBlocksDetected, {
        text: label || rawSubBlock?.label || rawSubBlock?.title || '',
        reason: 'generic or vague schedule label',
      })
    }
    return { subBlock: null, genericMatch }
  }

  if (labelRepeatsParentBlock(label, parentBlock)) {
    pushQualityEntry(qualityDiagnostic?.invalidScheduleBlocksDetected, {
      text: label,
      reason: 'repeats parent block instead of naming a task',
    })
    pushQualityEntry(qualityDiagnostic?.scheduleBlocksRejected, {
      original: label,
      reason: 'repeats parent block instead of naming a task',
    })

    return { subBlock: null, genericMatch: 'repeats parent block' }
  }

  const rawDurationValue = Number(rawSubBlock?.durationMinutes)
  const explicitDurationMinutes = Number.isFinite(rawDurationValue)
    ? Math.round(rawDurationValue)
    : null
  const rawDurationLabel = compactText(rawSubBlock?.durationLabel, 36)
  const durationFromLabel = parseDurationMinutesFromLabel(rawDurationLabel)
  const timedStartLabel = compactText(rawSubBlock?.startLabel ?? rawSubBlock?.start, 24)
  const timedEndLabel = compactText(rawSubBlock?.endLabel ?? rawSubBlock?.end, 24)
  const timedDurationMinutes = getSubBlockDurationFromTimeRange(
    { startLabel: timedStartLabel, endLabel: timedEndLabel },
    parentBlock,
  )
  const durationMinutes = explicitDurationMinutes && explicitDurationMinutes > 0
    ? explicitDurationMinutes
    : durationFromLabel && durationFromLabel > 0
      ? durationFromLabel
      : timedDurationMinutes
  const durationLabel = durationMinutes && /^0+\s*m(?:in(?:ute)?s?)?$/i.test(rawDurationLabel)
    ? `${durationMinutes} min`
    : rawDurationLabel

  if (explicitDurationMinutes === 0 || durationFromLabel === 0 || /^0+\s*m(?:in(?:ute)?s?)?$/i.test(rawDurationLabel)) {
    pushQualityEntry(qualityDiagnostic?.zeroMinutePlanItemsDetected, label)
    pushQualityEntry(qualityDiagnostic?.invalidScheduleBlocksDetected, {
      text: label,
      reason: 'zero-minute plan item',
    })
    pushQualityEntry(qualityDiagnostic?.scheduleBlocksRejected, {
      original: label,
      reason: 'zero-minute plan item',
    })

    return { subBlock: null, genericMatch: '0 min' }
  }

  if (!durationMinutes && !(timedStartLabel && timedEndLabel) && !/\b(remaining|open|buffer)\b/i.test(durationLabel)) {
    pushQualityEntry(qualityDiagnostic?.invalidScheduleBlocksDetected, {
      text: label,
      reason: 'missing positive duration or start/end',
    })
    pushQualityEntry(qualityDiagnostic?.scheduleBlocksRejected, {
      original: label,
      reason: 'missing positive duration or start/end',
    })

    return { subBlock: null, genericMatch: 'missing duration' }
  }

  return {
    subBlock: {
      startLabel: timedStartLabel,
      endLabel: timedEndLabel,
      durationMinutes,
      durationLabel: durationLabel || (durationMinutes ? `${durationMinutes} min` : ''),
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
  qualityDiagnostic = createOutputQualityDiagnostic(),
) {
  const parentDuration = Number.isFinite(Number(parentBlock?.durationMinutes))
    ? Math.max(1, Math.round(Number(parentBlock.durationMinutes)))
    : null
  const parentBounds = getParentBlockBounds(parentBlock)
  let usedDuration = 0
  const subBlocks = []

  for (const rawSubBlock of (Array.isArray(rawSubBlocks) ? rawSubBlocks : []).slice(0, 4)) {
    const { subBlock, genericMatch } = normalizeScheduleSubBlock(
      rawSubBlock,
      parentBlock,
      targetSet,
      labelSanitizationDiagnostic,
      targetCardMap,
      qualityDiagnostic,
    )

    if (genericMatch) {
      genericLabelsRemoved.push(genericMatch)
    }

    if (!subBlock) {
      continue
    }

    const startMinutes = parseClockLabelToMinutes(subBlock.startLabel, parentBounds.startMeridiem || parentBounds.endMeridiem)
    const endMinutes = parseClockLabelToMinutes(subBlock.endLabel, parentBounds.endMeridiem)

    if (
      parentBounds.startMinutes !== null &&
      parentBounds.endMinutes !== null &&
      startMinutes !== null &&
      endMinutes !== null &&
      (startMinutes < parentBounds.startMinutes - 1 || endMinutes > parentBounds.endMinutes + 1 || endMinutes <= startMinutes)
    ) {
      pushQualityEntry(qualityDiagnostic?.invalidScheduleBlocksDetected, {
        text: subBlock.label,
        reason: 'planned task outside parent block',
      })
      pushQualityEntry(qualityDiagnostic?.scheduleBlocksRejected, {
        original: subBlock.label,
        reason: 'planned task outside parent block',
      })
      continue
    }

    if (parentDuration && subBlock.durationMinutes) {
      if (usedDuration + subBlock.durationMinutes > parentDuration) {
        pushUniqueDiagnosticValue(
          schedulePlanDiagnostics.overfilledBlocksDetected,
          String(parentBlock?.id ?? parentBlock?.localRange ?? 'unknown block'),
        )
        pushQualityEntry(qualityDiagnostic?.invalidScheduleBlocksDetected, {
          text: subBlock.label,
          reason: 'overfilled schedule block',
        })
        pushQualityEntry(qualityDiagnostic?.scheduleBlocksRejected, {
          original: subBlock.label,
          reason: 'overfilled schedule block',
        })
        continue
      }

      usedDuration += subBlock.durationMinutes
    }

    subBlocks.push(subBlock)
  }

  return subBlocks
}

// eslint-disable-next-line no-unused-vars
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

function parseDelimitedSchedulePart(part, targetSet, labelSanitizationDiagnostic, targetCardMap, qualityDiagnostic) {
  const durationMatch = String(part ?? '').match(/\((\d+)\s*m(?:in)?\)/i)
  const withoutDuration = String(part ?? '').replace(/\((\d+)\s*m(?:in)?\)/i, '').trim()
  const timedMatch = withoutDuration.match(/^(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*[\u2012-\u2015-]\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s+(.+)$/i)
  const leadingDurationMatch = withoutDuration.match(/^(\d+)\s*m(?:in)?\s+(.+)$/i)

  if (!durationMatch && !timedMatch && !leadingDurationMatch) {
    pushQualityEntry(qualityDiagnostic?.invalidScheduleBlocksDetected, {
      text: part,
      reason: 'semicolon plan part missing duration or time range',
    })
    return null
  }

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
    qualityDiagnostic,
  }).label

  if (!sanitizedLabel || getInvalidGenericScheduleLabelMatch(sanitizedLabel)) {
    return null
  }

  const durationValue = durationMatch || leadingDurationMatch
    ? Math.round(Number((durationMatch ?? leadingDurationMatch)[1]))
    : null

  if (durationValue === 0) {
    pushQualityEntry(qualityDiagnostic?.zeroMinutePlanItemsDetected, sanitizedLabel)
    pushQualityEntry(qualityDiagnostic?.scheduleBlocksRejected, {
      original: sanitizedLabel,
      reason: 'zero-minute plan item',
    })
    return null
  }

  return {
    startLabel: compactText(timedMatch?.[1], 24),
    endLabel: compactText(timedMatch?.[2], 24),
    durationMinutes: durationValue,
    durationLabel: durationValue
      ? `${durationValue} min`
      : '',
    label: sanitizedLabel,
    sourceCardIds: normalizeSourceCardIds([], targetSet),
    isOptional: false,
  }
}

function splitScheduleLabel(label, targetSet, labelSanitizationDiagnostic, targetCardMap, qualityDiagnostic) {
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
    .map((part) => parseDelimitedSchedulePart(part, targetSet, labelSanitizationDiagnostic, targetCardMap, qualityDiagnostic))
    .filter((subBlock) => subBlock?.label && !getInvalidGenericScheduleLabelMatch(subBlock.label))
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
  qualityDiagnostic,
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
        qualityDiagnostic,
      }).label
      const genericMatch = getInvalidGenericScheduleLabelMatch(label)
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
        qualityDiagnostic,
      )

      if (genericMatch) {
        genericLabelsRemoved.push(genericMatch)
      }

      if (!subBlocks.length && label && !genericMatch) {
        subBlocks = splitScheduleLabel(label, targetSet, labelSanitizationDiagnostic, targetCardMap, qualityDiagnostic)
      }

      if (!subBlocks.length && !genericMatch) {
        const fallbackScheduleText = [
          plan?.label,
          insight?.nativeText,
          insight?.insight,
          insight?.suggestedMove,
        ].find((value) => splitScheduleLabel(value, targetSet, labelSanitizationDiagnostic, targetCardMap, qualityDiagnostic).length)

        if (fallbackScheduleText) {
          subBlocks = splitScheduleLabel(fallbackScheduleText, targetSet, labelSanitizationDiagnostic, targetCardMap, qualityDiagnostic)
        }
      }

      if ((!label && !subBlocks.length) || !subBlocks.length || (validBlockIds.size && !validBlockIds.has(parentBlockId))) {
        if (label && !subBlocks.length) {
          pushQualityEntry(qualityDiagnostic?.scheduleBlocksRejected, {
            original: label,
            reason: 'schedule plan did not contain valid sub-blocks',
          })
        }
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
    const genericMatch = getInvalidGenericScheduleLabelMatch(nativeText)

    if (genericMatch) {
      genericLabelsRemoved.push(genericMatch)
      return []
    }

    const subBlocks = splitScheduleLabel(nativeText, targetSet, labelSanitizationDiagnostic, targetCardMap, qualityDiagnostic)

    if (!subBlocks.length) {
      pushQualityEntry(qualityDiagnostic?.scheduleBlocksRejected, {
        original: nativeText,
        reason: 'schedule plan did not contain valid sub-blocks',
      })
      return []
    }

    return [{
      parentBlockId: String(blocks[0].id),
      label: nativeText,
      subBlocks,
      sourceCardIds: [],
    }]
  }

  return plans
}

function parseDateKeyAsLocalDate(value) {
  const match = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/)

  if (!match) {
    return null
  }

  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))

  return Number.isNaN(date.getTime()) ? null : date
}

function getDateKeyOffset(dateKey, todayKey) {
  const date = parseDateKeyAsLocalDate(dateKey)
  const today = parseDateKeyAsLocalDate(todayKey)

  if (!date || !today) {
    return null
  }

  return Math.round((date.getTime() - today.getTime()) / 86400000)
}

function getLookAheadTodayDateForCard(card) {
  const todayDate = String(card?.sourcePayload?.scheduleContext?.today?.date ?? '').trim()

  return /^\d{4}-\d{2}-\d{2}$/.test(todayDate) ? todayDate : ''
}

function getLookAheadRowInvalidReason(label, date, todayDate) {
  const text = String(label ?? '').replace(/\s+/g, ' ').trim()
  const offset = getDateKeyOffset(date, todayDate)

  if (!text) {
    return 'missing look-ahead label'
  }

  if (hasUnfinishedOrTruncatedText(text)) {
    return 'truncated or malformed look-ahead text'
  }

  if (/\b(today|tonight|this evening|use tonight)\b/i.test(text) && offset !== 0) {
    return 'repeats Today Schedule or uses today language'
  }

  if (/\btomorrow\b/i.test(text) && offset !== null && offset !== 1) {
    return 'tomorrow label does not match local date'
  }

  if (/\b(?:use|start|finish)\b.*\b(?:block|active recall|packing list|schedule summer learning)\b/i.test(text) && !/\bshift|deadline|exam|event|brown|week|stretch|load|light|heavy\b/i.test(text)) {
    return 'copies Today Schedule task plan instead of week-ahead planning'
  }

  if (getGenericAiLabelMatch(text)) {
    return 'generic look-ahead label'
  }

  return ''
}

function sanitizeLookAheadLabel(value) {
  return compactNativeLabel(value, 95)
    .replace(/\s*\(\s*\)/g, '')
    .replace(/\s+([.;,])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function normalizeLookAheadDayPlans({
  insight,
  card,
  nativeSlot,
  nativeText,
  targetSet,
  targetCards = [],
  genericLabelsRemoved,
  qualityDiagnostic,
}) {
  const todayDate = getLookAheadTodayDateForCard(card)
  const validDateList = [...new Set([
    todayDate,
    ...getLookAheadDatesForCard(card),
  ].filter(Boolean))]
  const validDates = new Set(validDateList)
  const contextDaysByDate = new Map(getLookAheadContextDaysForCard(card).map((day) => [String(day?.date ?? ''), day]))
  let openDayIndex = 0
  let eventOnlyIndex = 0
  const rawPlans = Array.isArray(insight?.lookAheadDayPlans) ? insight.lookAheadDayPlans : []
  const plans = rawPlans
    .slice(0, 8)
    .map((plan, index) => {
      const requestedDate = String(plan?.date ?? '').trim()
      const date = validDates.has(requestedDate) ? requestedDate : validDateList[index] ?? requestedDate
      const label = sanitizeLookAheadLabel(plan?.label)
      const genericMatch = getGenericAiLabelMatch(label)
      const invalidReason = getLookAheadRowInvalidReason(label, date, todayDate)

      if (genericMatch) {
        genericLabelsRemoved.push(genericMatch)
      }

      if (!date || !label || invalidReason || (validDates.size && !validDates.has(date))) {
        pushQualityEntry(qualityDiagnostic?.invalidLookAheadRowsDetected, {
          text: label,
          reason: invalidReason || 'look-ahead date outside next-7-days context',
        })
        pushQualityEntry(qualityDiagnostic?.lookAheadRowsRejected, {
          original: label,
          reason: invalidReason || 'look-ahead date outside next-7-days context',
        })
        if (invalidReason === 'truncated or malformed look-ahead text') {
          pushQualityEntry(qualityDiagnostic?.truncatedTextDetected, label)
        }
        return null
      }

      const day = contextDaysByDate.get(date) ?? {}
      let finalLabel = label
      const opportunityLabel = getLookAheadOpportunityLabel(day, targetCards)
      const eventOnlyDay = getLookAheadDayEventTitles(day).length && !getLookAheadDayDeadlineTitles(day).length
      const repeatedOpenBoilerplate = isOpenLookAheadDay(day) &&
        /^open day; keep it flexible unless source priorities change\.?$/i.test(label)
      const repeatedEventBoilerplate = eventOnlyDay &&
        /^fixed calendar items shape the day; avoid adding heavy work\.?$/i.test(label)

      if (opportunityLabel && (isWeakLookAheadOpportunityLabel(label) || /\bfinal review\/submission\b/i.test(opportunityLabel))) {
        finalLabel = opportunityLabel
        pushQualityEntry(qualityDiagnostic?.lookAheadRowsRepaired, {
          day: date,
          original: label,
          repaired: finalLabel,
          reason: 'Replaced weak Look Ahead label with next-best-work opportunity planning.',
        })
      } else if (isOpenLookAheadDay(day)) {
        if (repeatedOpenBoilerplate) {
          finalLabel = getOpenLookAheadLabel({ ...day, openIndex: openDayIndex }, openDayIndex)
          pushQualityEntry(qualityDiagnostic?.lookAheadRowsRepaired, {
            day: date,
            original: label,
            repaired: finalLabel,
            reason: 'Replaced repeated open-day boilerplate with a distinct source-backed note.',
          })
        }
        openDayIndex += 1
      } else if (eventOnlyDay) {
        if (repeatedEventBoilerplate) {
          finalLabel = getEventOnlyLookAheadLabel({ ...day, eventIndex: eventOnlyIndex }, eventOnlyIndex)
          pushQualityEntry(qualityDiagnostic?.lookAheadRowsRepaired, {
            day: date,
            original: label,
            repaired: finalLabel,
            reason: 'Replaced repeated event-day boilerplate with a distinct source-backed note.',
          })
        }
        eventOnlyIndex += 1
      }

      return {
        date,
        label: finalLabel,
        sourceCardIds: normalizeSourceCardIds(plan?.sourceCardIds, targetSet),
      }
    })
    .filter(Boolean)

  if (!plans.length && nativeSlot === 'lookAheadDayPlan' && nativeText) {
    const firstDate = [...validDates][0] ?? ''

    if (!firstDate) {
      return []
    }

    const sanitizedNativeText = sanitizeLookAheadLabel(nativeText)
    const genericMatch = getGenericAiLabelMatch(sanitizedNativeText)
    const invalidReason = getLookAheadRowInvalidReason(sanitizedNativeText, firstDate, todayDate)

    if (genericMatch || invalidReason) {
      if (genericMatch) {
        genericLabelsRemoved.push(genericMatch)
      }
      pushQualityEntry(qualityDiagnostic?.invalidLookAheadRowsDetected, {
        text: sanitizedNativeText,
        reason: invalidReason || 'generic look-ahead label',
      })
      pushQualityEntry(qualityDiagnostic?.lookAheadRowsRejected, {
        original: sanitizedNativeText,
        reason: invalidReason || 'generic look-ahead label',
      })

      return []
    }

    return [{
      date: firstDate,
      label: sanitizedNativeText,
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
  qualityDiagnostic,
  userMemoryContext = '',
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
  const safeSlot = slot === 'fallbackSuggestion' && cardHasNativeEnhancementSlot(card)
    ? normalizeNativeEnhancementSlot('', card)
    : slot
  const focusBlock = card?.sourcePayload?.scheduleCandidateBlock ?? null
  const invalidFocusText = safeSlot === 'nativeNextAction' &&
    (getCardType(card) === 'focus_block' || focusBlock) &&
    (
      getInvalidGenericScheduleLabelMatch(nativeText) ||
      labelRepeatsParentBlock(nativeText, focusBlock) ||
      /\buse\s+(?:the|this)?\s*(?:\d{1,2}|block)/i.test(nativeText)
    )
  const safeNativeText = genericMatch || invalidFocusText ? '' : nativeText
  const enhancements = {
    headerMarker: true,
  }

  if (genericMatch) {
    genericLabelsRemoved.push(genericMatch)
  }

  if (invalidFocusText) {
    pushQualityEntry(qualityDiagnostic?.invalidScheduleBlocksDetected, {
      text: nativeText,
      reason: 'invalid Focus Block next action',
    })
    pushQualityEntry(qualityDiagnostic?.scheduleBlocksRejected, {
      original: nativeText,
      reason: 'invalid Focus Block next action',
    })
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
    qualityDiagnostic,
  })
  const lookAheadDayPlans = normalizeLookAheadDayPlans({
    insight,
    card,
    nativeSlot: safeSlot,
    nativeText: safeNativeText,
    targetSet,
    targetCards,
    genericLabelsRemoved,
    qualityDiagnostic,
  })
  const dailyPlanResult = isTodayScheduleCardForAi(card)
    ? validateAndFinalizeDailyPlan({
        rawPlan: insight?.aiDailySchedulePlan,
        insight,
        card,
        targetSet,
        scheduleBlockPlans,
        targetCards,
        userMemoryContext,
      })
    : { plan: null, diagnostic: null }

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

  if (scheduleBlockPlans.length && !isTodayScheduleCardForAi(card)) {
    enhancements.scheduleBlockPlans = scheduleBlockPlans
  }

  if (lookAheadDayPlans.length) {
    enhancements.lookAheadDayPlans = lookAheadDayPlans
  }

  if (dailyPlanResult.plan) {
    enhancements.aiDailySchedulePlan = dailyPlanResult.plan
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
      enhancements?.aiDailySchedulePlan?.items?.length ||
      enhancements?.scheduleBlockPlans?.length ||
      enhancements?.lookAheadDayPlans?.length,
  )
}

const BLOCKED_CARD_INSIGHT_PHRASES = [
  /write one concrete next step/i,
  /choose one focused task/i,
  /do the next step/i,
  /make progress/i,
  /work on this/i,
]

function getNormalizedDueAtForAiCard(card = {}, now = new Date()) {
  const candidates = [
    card.dueDate,
    card.sourcePayload?.actualDueDateTimeLocal,
    card.sourcePayload?.actualDueDateLocal,
    card.sourcePayload?.practicalDueDate,
    card.sourcePayload?.dueDate,
    card.sourcePayload?.deadline,
    card.sourcePayload?.rawDueDate,
    parseMonthDayDateFromText(`${card.summary ?? ''} ${card.detail ?? ''} ${card.sourcePayload?.dueLabel ?? ''}`, now),
  ].filter(Boolean)

  for (const candidate of candidates) {
    const date = candidate instanceof Date ? candidate : new Date(candidate)
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString()
    }
  }

  return null
}

function getDueDateLabelForAiCard(card = {}, now = new Date()) {
  const explicit = compactText(card.sourcePayload?.dueLabel || card.sourcePayload?.practicalDueDateReason, 80)
  if (explicit) {
    return explicit
  }

  const dueAt = getNormalizedDueAtForAiCard(card, now)
  const daysUntilDue = getDaysUntilDate(dueAt, now)

  if (daysUntilDue === 0) {
    return /\bmidnight|11:59|23:59/i.test(`${card.summary ?? ''} ${card.detail ?? ''} ${card.sourcePayload?.rawDueTime ?? ''}`)
      ? 'Due at midnight tonight'
      : 'Due today'
  }

  if (daysUntilDue === 1) {
    return 'Due tomorrow'
  }

  if (daysUntilDue !== null && daysUntilDue < 0) {
    return `${Math.abs(daysUntilDue)} day${Math.abs(daysUntilDue) === 1 ? '' : 's'} overdue`
  }

  return dueAt ? compactText(dueAt.slice(0, 10), 40) : ''
}

function isLowProgressAssignmentCard(card = {}) {
  const text = getCardSearchText(card)
  const progress = Number(card.sourcePayload?.progress ?? card.sourcePayload?.progressPercent)

  return Boolean(
    /\b(not started|0%|low progress|not begun)\b/i.test(text) ||
      (Number.isFinite(progress) && progress <= 20),
  )
}

function getEstimateMinutesForAiCard(card = {}) {
  return parseWorkEstimateMinutes(
    `${card.estimatedTime ?? ''} ${card.summary ?? ''} ${card.detail ?? ''} ${card.sourcePayload?.rawEstimateValue ?? ''}`,
  ) ?? parseDurationMinutesFromLabel(`${card.estimatedTime ?? ''} ${card.summary ?? ''} ${card.detail ?? ''}`)
}

function isDueTonightLongAssignmentCard(card = {}, now = new Date()) {
  return getCardType(card) === 'assignment' &&
    getDaysUntilDate(getNormalizedDueAtForAiCard(card, now), now) === 0 &&
    Number(getEstimateMinutesForAiCard(card) ?? 0) >= 240 &&
    isLowProgressAssignmentCard(card)
}

function getFinalDailyPlanItemsFromCardInsights(cardInsights = [], targetCardMap = new Map()) {
  const todayInsight = (Array.isArray(cardInsights) ? cardInsights : []).find((insight) =>
    isTodayScheduleCardForAi(targetCardMap.get(String(insight?.targetCardId ?? insight?.cardId ?? ''))),
  )

  return Array.isArray(todayInsight?.aiEnhancements?.aiDailySchedulePlan?.items)
    ? todayInsight.aiEnhancements.aiDailySchedulePlan.items
    : []
}

function getScheduledRowsForTitle(title = '', planItems = []) {
  return (Array.isArray(planItems) ? planItems : [])
    .filter((item) => planTitleMatchesRankedItem(item?.title, title))
    .sort((left, right) => Number(left.startMinutes ?? 0) - Number(right.startMinutes ?? 0))
}

function formatScheduleRangeForInsight(row = {}) {
  return [row.start, row.end].filter(Boolean).join('-')
}

function buildDueTonightAssignmentInsight(card = {}, planItems = []) {
  const rows = getScheduledRowsForTitle(card.title, planItems)
  const totalScheduled = rows.reduce((total, row) => total + (dailyPlanItemDurationMinutes(row) ?? 0), 0)
  const mainRow = rows.find((row) => (dailyPlanItemDurationMinutes(row) ?? 0) >= 45) ?? rows[0] ?? null
  const wrapRow = rows.find((row) => /\b(wrap|submit|submission|final)\b/i.test(String(row.title ?? ''))) ?? rows.at(-1) ?? null
  const estimateHours = Math.round((getEstimateMinutesForAiCard(card) ?? 360) / 60)

  if (mainRow) {
    const mainRange = formatScheduleRangeForInsight(mainRow)
    const wrapRange = wrapRow && wrapRow !== mainRow ? formatScheduleRangeForInsight(wrapRow) : ''
    const wrapSentence = wrapRange
      ? `reserve ${wrapRange} for wrap/submission.`
      : 'reserve the final 30 minutes for wrap/submission.'
    const underScheduled = totalScheduled < Math.min(getEstimateMinutesForAiCard(card) ?? 360, 240)

    return underScheduled
      ? `Use tonight's scheduled ${mainRange} block for the highest-value deliverable and ${wrapSentence} Since this is a ${estimateHours}-hour item due tonight, cut scope before polishing.`
      : `Use tonight's scheduled ${mainRange} block for the main work, then ${wrapSentence} Submit the core work tonight.`
  }

  return `This is under-scheduled for a ${estimateHours}-hour item due tonight. Aim for a minimum viable submission tonight, not a full polished pass.`
}

function getConcreteTodoistInsight(card = {}) {
  const text = getCardSearchText(card)

  if (/\b(bill|payment|pay|invoice|portal|geisinger|balance)\b/i.test(text)) {
    return 'Pay or confirm the bill during the scheduled block. If you need account info, open the portal first and resolve the blocker in one sitting.'
  }

  if (/\b(email|message|reply|respond|thread|send)\b/i.test(text)) {
    return 'Open the thread, send the shortest acceptable reply, then mark it done.'
  }

  if (/\b(form|admin|document|upload|record|submit|application)\b/i.test(text)) {
    return 'Open the form, gather the missing document, and submit or identify the blocker.'
  }

  return 'Open the task source now, identify the blocker, and either complete it or write the one missing requirement.'
}

function isTodoistAiCard(card = {}) {
  return getCardType(card) === 'todoist' ||
    (getCardType(card) === 'task' && /\btodoist\b/i.test(String(card.source ?? card.category ?? card.sourceMetadata?.sourceType ?? '')))
}

function insightTextHasBlockedPhrase(value = '') {
  return BLOCKED_CARD_INSIGHT_PHRASES.some((pattern) => pattern.test(String(value ?? '')))
}

function createCardInsightQualityEntry(card, originalInsight, finalInsight, issues = [], repaired = false) {
  return {
    cardId: String(card?.id ?? ''),
    title: compactText(card?.title, 100),
    sourceType: getCardType(card) || String(card?.source ?? '').toLowerCase() || 'unknown',
    originalInsight: originalInsight || null,
    finalInsight: finalInsight || null,
    issues: [...new Set(issues)].slice(0, 8),
    repaired: Boolean(repaired),
  }
}

function ensureCardInsightEntry(nextInsights, targetCardId, baseInsight) {
  const index = nextInsights.findIndex((insight) =>
    String(insight?.targetCardId ?? insight?.cardId ?? '') === targetCardId,
  )

  if (index >= 0) {
    nextInsights[index] = {
      ...nextInsights[index],
      ...baseInsight,
      aiEnhancements: {
        ...(nextInsights[index].aiEnhancements ?? {}),
        ...(baseInsight.aiEnhancements ?? {}),
      },
    }
  } else {
    nextInsights.push(baseInsight)
  }
}

function finalizeDeadlineAwareCardInsights({ cardInsights = [], targetCards = [], targetCardMap = new Map(), todayScheduleTargetIds = new Set(), outputQualityDiagnostic = null } = {}) {
  const nextInsights = [...cardInsights]
  const planItems = getFinalDailyPlanItemsFromCardInsights(nextInsights, targetCardMap)
  const qualityCards = []
  const crossIssues = []
  const now = new Date()

  for (const card of Array.isArray(targetCards) ? targetCards : []) {
    const cardId = String(card?.id ?? '')
    if (!cardId || todayScheduleTargetIds.has(cardId)) {
      continue
    }

    const existingInsight = nextInsights.find((insight) =>
      String(insight?.targetCardId ?? insight?.cardId ?? '') === cardId,
    )
    const originalText = compactAiSentence(
      existingInsight?.aiEnhancements?.nativeNextAction ||
        existingInsight?.aiEnhancements?.nativeTimingHint ||
        existingInsight?.aiEnhancements?.fallbackSuggestion ||
        existingInsight?.nativeText ||
        existingInsight?.suggestedMove ||
        existingInsight?.insight,
      180,
    )
    const issues = []
    let finalText = originalText
    let repairReason = ''

    if (isDueTonightLongAssignmentCard(card, now)) {
      if (/\btomorrow morning\b/i.test(originalText)) {
        issues.push('due-tonight assignment recommended tomorrow morning')
      }
      if (!finalText || /\btomorrow\b/i.test(finalText) || insightTextHasBlockedPhrase(finalText)) {
        issues.push('deadline-aware assignment action missing')
      }
      finalText = buildDueTonightAssignmentInsight(card, planItems)
      repairReason = 'Repaired assignment insight from normalized due date, estimate, progress, and Today Schedule rows.'
    } else if (isTodoistAiCard(card)) {
      const todoistDaysUntilDue = getDaysUntilDate(getNormalizedDueAtForAiCard(card, now), now)
      const overdueUrgentShort =
        /\boverdue|urgent|p1|priority\b/i.test(getCardSearchText(card)) ||
        (todoistDaysUntilDue !== null && todoistDaysUntilDue <= 0)
      if (insightTextHasBlockedPhrase(originalText) || (overdueUrgentShort && !originalText)) {
        issues.push('placeholder or missing Todoist next action')
        finalText = getConcreteTodoistInsight(card)
        repairReason = 'Repaired Todoist insight with concrete task-type action.'
      }
    }

    if (finalText && insightTextHasBlockedPhrase(finalText)) {
      issues.push('blocked generic phrase remained')
      finalText = isTodoistAiCard(card)
        ? getConcreteTodoistInsight(card)
        : finalText.replace(/write one concrete next step[^.]*\.?/ig, '').trim()
      repairReason ||= 'Removed blocked placeholder phrase from card insight.'
    }

    if (!issues.length && originalText) {
      qualityCards.push(createCardInsightQualityEntry(card, originalText, originalText, [], false))
      continue
    }

    if (!issues.length || !finalText) {
      continue
    }

    const nativeSlot = getCardType(card) === 'assignment' ? 'nativeNextAction' : 'nativeNextAction'
    const repairedInsight = {
      cardId,
      targetCardId: cardId,
      insight: finalText,
      suggestedMove: '',
      cleanupSuggestion: '',
      priorityHint: 'high',
      reason: repairReason,
      confidence: 'medium',
      nativeSlot,
      nativeText: finalText,
      aiEnhancements: {
        headerMarker: true,
        nativeNextAction: finalText,
      },
    }

    ensureCardInsightEntry(nextInsights, cardId, repairedInsight)
    pushQualityEntry(outputQualityDiagnostic?.genericLabelsDetected, {
      text: originalText || card.title,
      reason: repairReason,
    })
    qualityCards.push(createCardInsightQualityEntry(card, originalText, finalText, issues, true))

    if (issues.some((issue) => /tomorrow/i.test(issue))) {
      crossIssues.push({
        type: 'schedule_card_conflict',
        title: compactText(card.title, 100),
        severity: 'error',
        description: `${card.title} is due tonight, so card insight cannot recommend tomorrow morning.`,
        repaired: true,
      })
    }

    if (issues.some((issue) => /placeholder/i.test(issue))) {
      crossIssues.push({
        type: 'placeholder_insight',
        title: compactText(card.title, 100),
        severity: 'warning',
        description: `${card.title} had a generic placeholder insight.`,
        repaired: true,
      })
    }
  }

  return {
    cardInsights: nextInsights,
    cardInsightQualityDiagnostic: {
      cards: qualityCards,
    },
    crossIssues,
  }
}

function buildDueDateConsistencyDiagnostic({ targetCards = [], cardInsights = [], targetCardMap = new Map() } = {}) {
  const planItems = getFinalDailyPlanItemsFromCardInsights(cardInsights, targetCardMap)
  const lookAheadInsights = (Array.isArray(cardInsights) ? cardInsights : [])
    .filter((insight) => getCardType(targetCardMap.get(String(insight?.targetCardId ?? insight?.cardId ?? ''))) === 'lookahead_schedule')
  const lookAheadPlans = lookAheadInsights.flatMap((insight) =>
    Array.isArray(insight?.aiEnhancements?.lookAheadDayPlans)
      ? insight.aiEnhancements.lookAheadDayPlans
      : [],
  )
  const now = new Date()
  const items = (Array.isArray(targetCards) ? targetCards : [])
    .filter((card) => ['assignment', 'project', 'admin', 'todoist'].includes(getCardType(card)) || isTodoistAiCard(card))
    .map((card) => {
      const normalizedDueAt = getNormalizedDueAtForAiCard(card, now)
      const dueDateLabel = getDueDateLabelForAiCard(card, now)
      const titleKey = normalizePlanTitleKey(card.title)
      const appearances = []

      if (planItems.some((item) => planTitleMatchesRankedItem(item?.title, card.title))) {
        appearances.push({
          cardId: String([...targetCardMap.entries()].find(([, candidate]) => isTodayScheduleCardForAi(candidate))?.[0] ?? ''),
          cardType: 'today_schedule',
          interpretedDueAt: normalizedDueAt,
          interpretedDueLabel: dueDateLabel,
        })
      }

      if ((Array.isArray(cardInsights) ? cardInsights : []).some((insight) => String(insight?.targetCardId ?? insight?.cardId ?? '') === String(card.id ?? ''))) {
        appearances.push({
          cardId: String(card.id ?? ''),
          cardType: getCardType(card),
          interpretedDueAt: normalizedDueAt,
          interpretedDueLabel: dueDateLabel,
        })
      }

      for (const plan of lookAheadPlans) {
        if (titleKey && normalizePlanTitleKey(plan?.label).includes(titleKey)) {
          appearances.push({
            cardId: String(lookAheadInsights[0]?.targetCardId ?? lookAheadInsights[0]?.cardId ?? ''),
            cardType: 'lookahead_schedule',
            interpretedDueAt: plan.date ?? null,
            interpretedDueLabel: String(plan.label ?? ''),
          })
        }
      }

      const dueToday = getDaysUntilDate(normalizedDueAt, now) === 0
      const tomorrowAppearance = appearances.find((appearance) =>
        appearance.cardType === 'lookahead_schedule' &&
          getDaysUntilDate(appearance.interpretedDueAt, now) === 1 &&
          /\bdue|deadline|tomorrow morning\b/i.test(String(appearance.interpretedDueLabel ?? '')),
      )
      const inconsistent = Boolean(dueToday && tomorrowAppearance)

      return {
        sourceItemId: String(card.sourcePayload?.sourceItemId ?? card.sourcePayload?.id ?? card.id ?? '') || null,
        title: compactText(card.title, 100),
        normalizedDueAt,
        dueDateLabel,
        appearances,
        inconsistent,
        issue: inconsistent
          ? `${card.title} is normalized as due today but appears as a tomorrow deadline.`
          : null,
      }
    })

  return { items }
}

function buildCrossCardConsistencyDiagnostic({ dueDateConsistencyDiagnostic = {}, cardInsightQualityDiagnostic = {}, extraIssues = [] } = {}) {
  const issues = [
    ...(Array.isArray(extraIssues) ? extraIssues : []),
    ...(Array.isArray(dueDateConsistencyDiagnostic.items) ? dueDateConsistencyDiagnostic.items : [])
      .filter((item) => item.inconsistent)
      .map((item) => ({
        type: 'due_date_conflict',
        title: item.title,
        severity: 'error',
        description: item.issue,
        repaired: false,
      })),
    ...(Array.isArray(cardInsightQualityDiagnostic.cards) ? cardInsightQualityDiagnostic.cards : [])
      .filter((card) => card.issues.some((issue) => /placeholder/i.test(issue)))
      .map((card) => ({
        type: 'placeholder_insight',
        title: card.title,
        severity: 'warning',
        description: `${card.title} had placeholder insight text.`,
        repaired: Boolean(card.repaired),
      })),
  ]

  return {
    checkedAt: new Date().toISOString(),
    issues: issues.slice(0, 30),
  }
}

function getInsightTargetId(insight = {}) {
  return String(insight?.targetCardId ?? insight?.cardId ?? '').trim()
}

function hasScheduleRows(value) {
  return Array.isArray(value) && value.length > 0
}

export function getTodayScheduleContractDiagnostic(rawOutput, {
  requiredCardId = null,
  currentCardId = null,
} = {}) {
  const requiredId = String(requiredCardId ?? currentCardId ?? '').trim() || null
  const currentId = String(currentCardId ?? requiredCardId ?? '').trim() || null
  const rawInsights = Array.isArray(rawOutput?.cardInsights) ? rawOutput.cardInsights : []
  const rawNativeEnhancements = Array.isArray(rawOutput?.nativeEnhancements) ? rawOutput.nativeEnhancements : []
  const todayInsights = rawInsights.filter((insight) => {
    const targetId = getInsightTargetId(insight)
    const planCardId = String(insight?.aiDailySchedulePlan?.cardId ?? '').trim()

    return (
      (requiredId && targetId === requiredId) ||
      (currentId && targetId === currentId) ||
      (requiredId && planCardId === requiredId) ||
      (currentId && planCardId === currentId)
    )
  })
  const acceptedShapes = new Set()

  for (const insight of todayInsights) {
    if (
      insight?.aiDailySchedulePlan &&
      compactText(insight.aiDailySchedulePlan.brief, 220) &&
      hasScheduleRows(insight.aiDailySchedulePlan.items)
    ) {
      acceptedShapes.add('aiDailySchedulePlan')
    }

    if (insight?.schedulePlan && hasScheduleRows(insight.schedulePlan.items)) {
      acceptedShapes.add('schedulePlan')
    }

    if (insight?.dailyPlan && hasScheduleRows(insight.dailyPlan.items)) {
      acceptedShapes.add('dailyPlan')
    }

    if (hasScheduleRows(insight?.plannedSubBlocks) || (Array.isArray(insight?.scheduleBlockPlans) && insight.scheduleBlockPlans.some((plan) =>
      hasScheduleRows(plan?.plannedSubBlocks) ||
        hasScheduleRows(plan?.subBlocks) ||
        hasScheduleRows(plan?.suggestedSubBlocks),
    ))) {
      acceptedShapes.add('legacyPlannedSubBlocks')
    }
  }

  if (rawNativeEnhancements.some((enhancement) =>
    (requiredId && String(enhancement?.cardId ?? '') === requiredId) &&
      (
        hasScheduleRows(enhancement?.scheduleRows) ||
        hasScheduleRows(enhancement?.nativeEnhancements?.scheduleRows)
      ),
  )) {
    acceptedShapes.add('nativeEnhancements.scheduleRows')
  }

  return {
    requiredCardId: requiredId,
    currentCardId: currentId,
    acceptedShapesFound: [...acceptedShapes],
    missingAcceptedShape: acceptedShapes.size === 0,
    validationLookedForFields: [...AI_DAILY_SCHEDULE_PLAN_FIELDS],
  }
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
    const dailyPlanItems = Array.isArray(enhancements.aiDailySchedulePlan?.items)
      ? enhancements.aiDailySchedulePlan.items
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
        dailyPlanItems.length ||
        schedulePlans.length,
    )

    coverage.cardInsight ||= rawCardInsightTargetSet.has(targetCardId)
    coverage.nativeEnhancement ||= hasNativeEnhancement
    coverage.schedulePlan ||= schedulePlans.length > 0 || dailyPlanItems.length > 0
    coverage.plannedBlocks ||= dailyPlanItems.length > 0 || schedulePlans.some((plan) =>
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

function getExistingDailySchedulePlanFromCard(card = {}) {
  const candidates = [
    card?.aiEnhancements?.aiDailySchedulePlan,
    card?.aiInsight?.aiEnhancements?.aiDailySchedulePlan,
  ]

  return candidates.find((plan) =>
    plan &&
      Array.isArray(plan.items) &&
      plan.items.length > 0,
  ) ?? null
}

function ensureDeterministicTodayScheduleInsights({
  cardInsights = [],
  todayScheduleTargetIds = new Set(),
  targetCardMap = new Map(),
  targetSet = new Set(),
  targetCards = [],
  qualityDiagnostic = null,
  userMemoryContext = '',
} = {}) {
  if (!todayScheduleTargetIds.size) {
    return cardInsights
  }

  const nextInsights = [...cardInsights]

  for (const targetCardId of todayScheduleTargetIds) {
    const existingIndex = nextInsights.findIndex((insight) =>
      String(insight?.targetCardId ?? insight?.cardId ?? '').trim() === targetCardId,
    )
    const existingInsight = existingIndex >= 0 ? nextInsights[existingIndex] : null
    const existingPlanItems = existingInsight?.aiEnhancements?.aiDailySchedulePlan?.items

    if (Array.isArray(existingPlanItems) && existingPlanItems.length) {
      continue
    }

    const card = targetCardMap.get(targetCardId)
    if (!card) {
      continue
    }

    const reusableDailyPlan = getExistingDailySchedulePlanFromCard(card)
    const rawDailyPlan = existingInsight?.aiEnhancements?.aiDailySchedulePlan ??
      reusableDailyPlan ??
      {}
    const planResult = validateAndFinalizeDailyPlan({
      rawPlan: rawDailyPlan,
      insight: {
        aiDailySchedulePlan: rawDailyPlan,
        nativeText: reusableDailyPlan?.brief ?? '',
        insight: reusableDailyPlan?.brief ?? '',
        suggestedMove: '',
      },
      card,
      targetSet,
      scheduleBlockPlans: [],
      targetCards,
      userMemoryContext,
    })

    if (!planResult.plan) {
      pushQualityEntry(qualityDiagnostic?.scheduleBlocksRejected, {
        original: existingInsight ? 'Today Schedule insight without usable daily plan' : 'Missing Today Schedule insight',
        reason: planResult.diagnostic?.validationFailureReasons?.join('; ') || 'deterministic Today Schedule repair did not pass validation',
      })
      continue
    }

    planResult.plan.validationDiagnostic = {
      ...(planResult.plan.validationDiagnostic ?? {}),
      renderedScheduleSource: 'deterministic_fallback',
      fallbackUsed: true,
      invalidRenderBlocked: Boolean(existingInsight),
    }

    const nativeText = compactNativeLabel(planResult.plan.brief, 120)
    const repairedInsight = {
      cardId: targetCardId,
      targetCardId,
      insight: compactAiSentence(planResult.plan.brief, 160),
      suggestedMove: '',
      cleanupSuggestion: '',
      priorityHint: 'high',
      reason: 'Repaired missing Today Schedule AI plan from source schedule context.',
      confidence: 'medium',
      nativeSlot: 'nativeTimingHint',
      nativeText,
      aiEnhancements: {
        ...(existingInsight?.aiEnhancements ?? {}),
        headerMarker: true,
        aiDailySchedulePlan: planResult.plan,
      },
    }

    pushQualityEntry(qualityDiagnostic?.scheduleBlocksRepaired, {
      original: existingInsight ? 'Today Schedule insight without usable daily plan' : 'Missing Today Schedule insight',
      repaired: targetCardId,
      reason: reusableDailyPlan
        ? 'Reused the current valid Today Schedule plan when the model omitted a full replacement plan.'
        : 'Generated deterministic Today Schedule plan from source calendar, meal windows, open blocks, and ranked items.',
    })

    if (existingIndex >= 0) {
      nextInsights[existingIndex] = {
        ...existingInsight,
        ...repairedInsight,
      }
    } else {
      nextInsights.push(repairedInsight)
    }
  }

  return nextInsights
}

function getLookAheadContextDaysForCard(card = {}) {
  const days = card?.sourcePayload?.scheduleContext?.lookahead?.days
  return Array.isArray(days) ? days : []
}

function getLookAheadDayEvents(day = {}) {
  return [
    ...(Array.isArray(day.calendarEvents) ? day.calendarEvents : []),
    ...(Array.isArray(day.events) ? day.events : []),
  ].filter(Boolean)
}

function getLookAheadDayEventTitles(day = {}) {
  return getLookAheadDayEvents(day)
    .map((event) => compactText(event?.title ?? event?.summary, 80))
    .filter(Boolean)
}

function getLookAheadDayDeadlineTitles(day = {}) {
  return [
    ...(Array.isArray(day.assignmentsDue) ? day.assignmentsDue : []),
    ...(Array.isArray(day.assignments) ? day.assignments : []),
    ...(Array.isArray(day.adminDeadlines) ? day.adminDeadlines : []),
    ...(Array.isArray(day.applicationFollowUps) ? day.applicationFollowUps : []),
    ...(Array.isArray(day.projectDeadlines) ? day.projectDeadlines : []),
    ...(Array.isArray(day.majorProjectDeadlines) ? day.majorProjectDeadlines : []),
    ...(Array.isArray(day.todoistTasks) ? day.todoistTasks : []),
  ]
    .map((item) => compactText(item?.title ?? item?.name ?? item?.taskTitle, 80))
    .filter(Boolean)
}

function getDayOffsetFromToday(date) {
  return getDaysUntilDate(date, new Date())
}

function getPrimaryLookAheadOpportunityItem(targetCards = []) {
  return buildNextBestWorkQueue(targetCards)
    .find((item) =>
      ['assignment', 'project', 'admin'].includes(item.sourceType) &&
        Number(item.estimateMinutes) >= 120 &&
        item.daysUntilDue !== null &&
        item.daysUntilDue >= 1 &&
        item.daysUntilDue <= 10,
    ) ?? null
}

function getLookAheadOpportunityLabel(day = {}, targetCards = []) {
  const item = getPrimaryLookAheadOpportunityItem(targetCards)

  if (!item) {
    return ''
  }

  const dayOffset = getDayOffsetFromToday(day.date)
  const deadlineTitles = getLookAheadDayDeadlineTitles(day)
  const itemIsDueThisDay = deadlineTitles.some((title) => planTitleMatchesRankedItem(title, item.title))

  if (itemIsDueThisDay) {
    return `${item.title} deadline; treat this as final review/submission, not the first major work block.`
  }

  const eventCount = getLookAheadDayEventTitles(day).length
  const hasDeadlines = deadlineTitles.length > 0
  const isOpenOrLightPrepDay =
    dayOffset !== null &&
    item.daysUntilDue !== null &&
    dayOffset > 0 &&
    dayOffset < item.daysUntilDue &&
    eventCount === 0 &&
    !hasDeadlines

  if (!isOpenOrLightPrepDay) {
    return ''
  }

  const blockLabel = Number(item.estimateMinutes) >= 240 ? '2-3 hour' : '60-90 minute'
  const dueDate = item.dueAt ? new Date(item.dueAt) : null
  const dueLabel = dueDate && !Number.isNaN(dueDate.getTime())
    ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(dueDate)
    : 'upcoming'

  return `Open day. Best use: protect a ${blockLabel} ${item.title} block before the ${dueLabel} deadline.`
}

function isWeakLookAheadOpportunityLabel(label = '') {
  return /^no major scheduled items\.?$/i.test(String(label).trim()) ||
    /^open day;?\s*(keep it flexible|no major scheduled items|use as a backup)?/i.test(String(label).trim()) ||
    /\b(event-heavy day|avoid adding major work|avoid multi-hour blocks|keep tasks short|keep added work light)\b/i.test(String(label).trim())
}

function buildDeterministicLookAheadLabel(day = {}, targetCards = []) {
  const dayOffset = getDayOffsetFromToday(day.date)
  const dueTonightAssignment = (Array.isArray(targetCards) ? targetCards : []).find((card) =>
    isDueTonightLongAssignmentCard(card) &&
      getLookAheadDayDeadlineTitles(day).some((title) => planTitleMatchesRankedItem(title, card.title)),
  )

  if (dayOffset === 0 && dueTonightAssignment?.title) {
    return `Opportunity: Use the evening block for ${dueTonightAssignment.title} submission work; do not push it to tomorrow if it is due tonight.`
  }

  const opportunityLabel = getLookAheadOpportunityLabel(day, targetCards)

  if (opportunityLabel) {
    return opportunityLabel
  }

  const eventTitles = getLookAheadDayEventTitles(day)
  const deadlineTitles = getLookAheadDayDeadlineTitles(day)
  const text = `${eventTitles.join(' ')} ${deadlineTitles.join(' ')}`.toLowerCase()

  if (/\b(vacation|travel|trip|montreal)\b/i.test(text)) {
    return 'Vacation day; keep only quick tasks, light review, or rest.'
  }

  if (eventTitles.length && deadlineTitles.length) {
    return 'Fixed events plus deadlines; keep the plan tight and source-backed.'
  }

  if (eventTitles.length) {
    return getEventOnlyLookAheadLabel(day)
  }

  if (deadlineTitles.length) {
    return 'Deadline day; leave room for the named due items.'
  }

  return getOpenLookAheadLabel(day)
}

function isOpenLookAheadDay(day = {}) {
  return !getLookAheadDayEventTitles(day).length && !getLookAheadDayDeadlineTitles(day).length
}

function getOpenLookAheadLabel(day = {}, openIndex = 0) {
  const variants = [
    'Open day; best candidate for longer overdue project work after vacation.',
    'Use as a backup catch-up day if Python or admin slips.',
    'Keep flexible unless new deadlines appear.',
    'No major scheduled items.',
  ]
  const dayIndex = Number.isFinite(Number(day.openIndex)) ? Number(day.openIndex) : openIndex

  return variants[((dayIndex % variants.length) + variants.length) % variants.length]
}

function getEventOnlyLookAheadLabel(day = {}, eventIndex = 0) {
  const eventTitle = getLookAheadDayEventTitles(day)[0] || 'Fixed event'
  const variants = [
    `${eventTitle} shapes the day; keep added work light.`,
    `Work around ${eventTitle}; use only quick follow-ups.`,
    'Fixed shift day; avoid stacking deep work.',
  ]
  const dayIndex = Number.isFinite(Number(day.eventIndex)) ? Number(day.eventIndex) : eventIndex

  return compactAiSentence(variants[((dayIndex % variants.length) + variants.length) % variants.length], 95)
}

function getDeterministicLookAheadPlans(card = {}, targetSet = new Set(), targetCards = []) {
  const todayDate = getLookAheadTodayDateForCard(card)
  const validDates = new Set([
    todayDate,
    ...getLookAheadDatesForCard(card),
  ].filter(Boolean))
  const scheduleToday = card?.sourcePayload?.scheduleContext?.today ?? {}
  const todayDay = todayDate
    ? {
        date: todayDate,
        label: 'Today',
        calendarEvents: scheduleToday.fixedEvents ?? [],
        assignmentsDue: (scheduleToday.deadlines ?? []).filter((item) => item.type === 'assignment'),
        adminDeadlines: (scheduleToday.deadlines ?? []).filter((item) => item.type === 'admin'),
        projectDeadlines: [],
        todoistTasks: scheduleToday.todoistDueToday ?? scheduleToday.todoistActionableToday ?? [],
      }
    : null
  let openDayIndex = 0
  let eventOnlyIndex = 0

  return [
    todayDay,
    ...getLookAheadContextDaysForCard(card),
  ]
    .filter(Boolean)
    .filter((day) => validDates.has(String(day?.date ?? '')))
    .slice(0, 8)
    .map((day) => {
      const openIndex = openDayIndex
      const eventIndex = eventOnlyIndex
      if (isOpenLookAheadDay(day)) {
        openDayIndex += 1
      } else if (getLookAheadDayEventTitles(day).length && !getLookAheadDayDeadlineTitles(day).length) {
        eventOnlyIndex += 1
      }

      return {
        date: String(day.date),
        label: buildDeterministicLookAheadLabel({ ...day, openIndex, eventIndex }, targetCards),
        sourceCardIds: normalizeSourceCardIds([card.id], targetSet),
      }
    })
    .filter((plan) => !getLookAheadRowInvalidReason(plan.label, plan.date, todayDate))
}

function getFinalDailyPlanItemsForOpportunityDiagnostic(cardInsights = [], todayScheduleTargetIds = new Set()) {
  const insight = (Array.isArray(cardInsights) ? cardInsights : []).find((entry) =>
    todayScheduleTargetIds.has(String(entry?.targetCardId ?? entry?.cardId ?? '')),
  )

  return Array.isArray(insight?.aiEnhancements?.aiDailySchedulePlan?.items)
    ? insight.aiEnhancements.aiDailySchedulePlan.items
    : []
}

function buildOpportunityPlanningDiagnostic({
  targetCards = [],
  cardInsights = [],
  todayScheduleTargetIds = new Set(),
  now = new Date(),
} = {}) {
  const localDate = getLocalDateKey(now, APP_LOCAL_TIMEZONE)
  const nextBestWorkQueue = buildNextBestWorkQueue(targetCards, now)
  const scheduleCard = (Array.isArray(targetCards) ? targetCards : []).find((card) => isTodayScheduleCardForAi(card))
  const scheduleContext = getScheduleContextForCard(scheduleCard)
  const finalItems = getFinalDailyPlanItemsForOpportunityDiagnostic(cardInsights, todayScheduleTargetIds)
  const sourceOpenBlocks = Array.isArray(scheduleContext.today?.openBlocks) ? scheduleContext.today.openBlocks : []
  const plannedOpportunityBlocks = finalItems
    .filter((item) =>
      nextBestWorkQueue.some((queueItem) => planTitleMatchesRankedItem(item?.title, queueItem.title)),
    )
    .map((item) => ({
      id: `rendered-opportunity-${item.start}-${item.end}-${item.title}`,
      start: item.start,
      end: item.end,
      durationMinutes: (() => {
        const itemStart = parseClockLabelToMinutes(item.start, getMeridiem(item.start) || getMeridiem(item.end))
        const itemEnd = parseClockLabelToMinutes(item.end, getMeridiem(item.end))
        return itemStart !== null && itemEnd !== null ? itemEnd - itemStart : 0
      })(),
    }))
  const openBlocks = [...sourceOpenBlocks, ...plannedOpportunityBlocks]
  const openBlocksConsidered = openBlocks.map((block) => {
    const range = splitTimeRangeLabel(block.localRange || [block.startLocal, block.endLocal].filter(Boolean).join('-'))
    const start = compactText(block.startLocal || block.start || range?.startLabel, 24)
    const end = compactText(block.endLocal || block.end || range?.endLabel, 24)
    const endMeridiem = getMeridiem(end)
    const startMinutes = parseClockLabelToMinutes(start, getMeridiem(start) || endMeridiem)
    const endMinutes = parseClockLabelToMinutes(end, endMeridiem)
    const rowsInBlock = finalItems.filter((item) => {
      const itemStart = parseClockLabelToMinutes(item.start, getMeridiem(item.start) || getMeridiem(item.end))
      const itemEnd = parseClockLabelToMinutes(item.end, getMeridiem(item.end))
      return startMinutes !== null && endMinutes !== null && itemStart !== null && itemEnd !== null &&
        itemStart < endMinutes && startMinutes < itemEnd
    })
    const selected = nextBestWorkQueue.find((queueItem) =>
      rowsInBlock.some((row) => planTitleMatchesRankedItem(row.title, queueItem.title)),
    ) ?? null
    const recoveryRow = rowsInBlock.find((row) => isOpenOrRecoveryTitle(row.title))
    const decision = selected
      ? 'scheduled_work'
      : recoveryRow && /\bwind down\b/i.test(recoveryRow.title)
        ? 'wind_down'
        : recoveryRow
          ? 'recovery'
          : 'left_open'

    return {
      start,
      end,
      durationMinutes: Number(block.durationMinutes) || (startMinutes !== null && endMinutes !== null ? endMinutes - startMinutes : 0),
      selectedItemId: selected?.id ?? null,
      selectedTitle: selected?.title ?? null,
      decision,
      reason: selected
        ? `Scheduled next-best work: ${selected.reason}`
        : recoveryRow
          ? `Left as ${recoveryRow.title} after considering next-best work.`
          : 'No rendered row overlapped this open block.',
    }
  })
  const lookAheadCard = (Array.isArray(targetCards) ? targetCards : []).find((card) => getCardType(card) === 'lookahead_schedule')
  const lookAheadDays = getLookAheadContextDaysForCard(lookAheadCard)
  const lookAheadOpportunityDays = lookAheadDays
    .map((day) => {
      const recommendedUse = getLookAheadOpportunityLabel(day, targetCards)
      const relatedItems = nextBestWorkQueue.filter((item) => recommendedUse && recommendedUse.includes(item.title))

      return recommendedUse
        ? {
            date: String(day.date ?? ''),
            label: compactText(day.label || day.date, 60),
            recommendedUse,
            relatedItemIds: relatedItems.map((item) => item.id),
          }
        : null
    })
    .filter(Boolean)

  return {
    localDate,
    nextBestWorkQueue: nextBestWorkQueue.map((item) => ({
      id: item.id,
      title: item.title,
      sourceType: item.sourceType,
      urgencyTier: item.urgencyTier,
      dueAt: item.dueAt,
      daysUntilDue: item.daysUntilDue,
      estimateMinutes: item.estimateMinutes,
      suggestedBlockMinutes: item.suggestedBlockMinutes,
      reason: item.reason,
    })),
    openBlocksConsidered,
    lookAheadOpportunityDays,
  }
}

function ensureDeterministicLookAheadInsights({
  cardInsights = [],
  lookAheadTargetIds = new Set(),
  targetCardMap = new Map(),
  targetSet = new Set(),
  targetCards = [],
  qualityDiagnostic = null,
} = {}) {
  if (!lookAheadTargetIds.size) {
    return cardInsights
  }

  const nextInsights = [...cardInsights]

  for (const targetCardId of lookAheadTargetIds) {
    const existingIndex = nextInsights.findIndex((insight) =>
      String(insight?.targetCardId ?? insight?.cardId ?? '').trim() === targetCardId,
    )
    const existingInsight = existingIndex >= 0 ? nextInsights[existingIndex] : null
    const existingPlans = existingInsight?.aiEnhancements?.lookAheadDayPlans

    const card = targetCardMap.get(targetCardId)
    const plans = getDeterministicLookAheadPlans(card, targetSet, targetCards.length ? targetCards : [...targetCardMap.values()])

    if (!card || !plans.length) {
      pushQualityEntry(qualityDiagnostic?.lookAheadRowsRejected, {
        original: existingInsight ? 'Look Ahead insight without usable day plans' : 'Missing Look Ahead insight',
        reason: 'deterministic Look Ahead repair had no valid future dates',
      })
      continue
    }

    const existingDates = new Set((Array.isArray(existingPlans) ? existingPlans : []).map((plan) => String(plan?.date ?? '')).filter(Boolean))
    const mergedPlans = [
      ...(Array.isArray(existingPlans) ? existingPlans : []),
      ...plans.filter((plan) => !existingDates.has(String(plan.date ?? ''))),
    ].slice(0, 8)
    const nativeText = compactNativeLabel(mergedPlans[0]?.label, 120)
    const repairedInsight = {
      cardId: targetCardId,
      targetCardId,
      insight: compactAiSentence(nativeText, 160),
      suggestedMove: '',
      cleanupSuggestion: '',
      priorityHint: 'high',
      reason: 'Repaired missing Look Ahead day plans from source schedule context.',
      confidence: 'medium',
      nativeSlot: 'lookAheadDayPlan',
      nativeText,
      aiEnhancements: {
        ...(existingInsight?.aiEnhancements ?? {}),
        headerMarker: true,
        lookAheadDayPlans: mergedPlans,
      },
    }

    pushQualityEntry(qualityDiagnostic?.lookAheadRowsRepaired, {
      original: existingInsight ? 'Look Ahead insight without usable day plans' : 'Missing Look Ahead insight',
      repaired: targetCardId,
      reason: 'Generated deterministic Look Ahead day plans from source calendar and deadline context.',
    })

    if (existingIndex >= 0) {
      nextInsights[existingIndex] = {
        ...existingInsight,
        ...repairedInsight,
      }
    } else {
      nextInsights.push(repairedInsight)
    }
  }

  return nextInsights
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

function getFinalTodaySchedulePlanFromInsights(cardInsights = [], targetCardMap = new Map()) {
  return (Array.isArray(cardInsights) ? cardInsights : [])
    .find((insight) => {
      const card = targetCardMap.get(String(insight?.targetCardId ?? insight?.cardId ?? ''))
      return isTodayScheduleCardForAi(card) &&
        Array.isArray(insight?.aiEnhancements?.aiDailySchedulePlan?.items) &&
        insight.aiEnhancements.aiDailySchedulePlan.items.length > 0
    })?.aiEnhancements?.aiDailySchedulePlan ?? null
}

function getDailyPlanItemsMatchingCard(plan, card) {
  const titleKeys = [
    card?.title,
    card?.sourcePayload?.project,
    card?.sourcePayload?.topic,
    card?.sourcePayload?.assignment,
  ].map(normalizeRepairKey).filter((key) => key.length >= 3)

  return (Array.isArray(plan?.items) ? plan.items : []).filter((item) => {
    if (['optional', 'buffer'].includes(String(item?.kind ?? '').toLowerCase())) {
      return false
    }

    if (/\b(optional|buffer|if finished|if work is done)\b/i.test(String(item?.title ?? ''))) {
      return false
    }

    const itemKey = normalizeRepairKey(item?.title)

    return itemKey && titleKeys.some((key) =>
      itemKey.includes(key) ||
        key.includes(itemKey) ||
        (/\b(python|numpy)\b/.test(key) && /\b(python|numpy)\b/.test(itemKey)),
    )
  })
}

function getDailyPlanMatchedMinutes(rows = []) {
  return rows.reduce((total, item) => {
    const start = parseClockLabelToMinutes(item?.start, getMeridiem(item?.start) || getMeridiem(item?.end))
    const end = parseClockLabelToMinutes(item?.end, getMeridiem(item?.end))
    return total + (start !== null && end !== null && end > start ? end - start : 0)
  }, 0)
}

function getClaimedDurationMinutes(text) {
  const match = String(text ?? '').match(/\b(\d{2,3})\s*(?:min|mins|minute|minutes)\b/i)
  return match ? Number(match[1]) : null
}

function textClaimsTodayTiming(text) {
  return /\b(today|tonight|this evening|morning|afternoon|evening|schedule|scheduled|block|active recall|continue)\b/i.test(String(text ?? ''))
}

function alignCardInsightsWithTodaySchedule(cardInsights, targetCardMap, invalidOutputs, droppedEnhancements) {
  const todayPlan = getFinalTodaySchedulePlanFromInsights(cardInsights, targetCardMap)

  if (!todayPlan) {
    return cardInsights
  }

  return cardInsights.map((insight) => {
    const targetId = String(insight?.targetCardId ?? insight?.cardId ?? '')
    const card = targetCardMap.get(targetId)
    const cardType = getCardType(card)

    if (!['topic', 'project'].includes(cardType)) {
      return insight
    }

    const enhancements = insight.aiEnhancements ?? {}
    const text = compactText([
      enhancements.nativeNextAction,
      enhancements.nativeTimingHint,
      insight.nativeText,
      insight.suggestedMove,
    ].filter(Boolean).join(' '), 240)
    const matchingRows = getDailyPlanItemsMatchingCard(todayPlan, card)
    const matchedMinutes = getDailyPlanMatchedMinutes(matchingRows)
    const claimedMinutes = getClaimedDurationMinutes(text)
    const timingConflict =
      (cardType === 'topic' && textClaimsTodayTiming(text) && matchingRows.length === 0) ||
      (cardType === 'project' && claimedMinutes !== null && matchedMinutes + 10 < claimedMinutes)

    if (!timingConflict) {
      return insight
    }

    invalidOutputs.push({
      type: 'cardInsight',
      targetCardId: targetId,
      reason: cardType === 'topic'
        ? 'topic timing neutralized because final Today Schedule has no matching topic row'
        : 'project duration neutralized because final Today Schedule has less matching project time than claimed',
    })
    droppedEnhancements.push(createDroppedEnhancement({
      cardId: targetId,
      enhancementType: cardType === 'topic' ? 'nativeNextAction' : 'nativeTimingHint',
      text,
      dropStage: 'product-validation',
      reason: 'Card timing must match the final rendered Today Schedule.',
    }))

    const nextEnhancements = { ...enhancements }

    if (cardType === 'topic') {
      delete nextEnhancements.nativeNextAction
      nextEnhancements.nativeTimingHint = matchingRows.length
        ? `Do one 20-minute active-recall pass at ${matchingRows[0].start}.`
        : 'Do one 20-minute active-recall pass when you have a short opening.'
    } else if (cardType === 'project') {
      delete nextEnhancements.nativeTimingHint
      nextEnhancements.nativeNextAction = matchedMinutes
        ? `${matchedMinutes} min scheduled; continue there.`
        : 'Use the next scheduled project block.'
    }

    return {
      ...insight,
      aiEnhancements: nextEnhancements,
      nativeText: cardType === 'topic'
        ? nextEnhancements.nativeTimingHint
        : nextEnhancements.nativeNextAction,
    }
  })
}

function getDateFromScheduleCardId(value, prefix) {
  const match = String(value ?? '').match(new RegExp(`^${prefix}-(\\d{4}-\\d{2}-\\d{2})$`))
  return match?.[1] ?? null
}

function getCurrentScheduleTargetForStaleId(targetCardId, targetCardMap) {
  const staleTodayDate = getDateFromScheduleCardId(targetCardId, 'schedule-today')
  const staleLookAheadDate = getDateFromScheduleCardId(targetCardId, 'schedule-lookahead')

  if (!staleTodayDate && !staleLookAheadDate) {
    return null
  }

  const expectedType = staleTodayDate ? 'today_schedule' : 'lookahead_schedule'
  const currentEntry = [...targetCardMap.entries()].find(([, card]) => getCardType(card) === expectedType)

  if (!currentEntry) {
    return null
  }

  const [currentCardId] = currentEntry
  const currentDate = getDateFromScheduleCardId(
    currentCardId,
    staleTodayDate ? 'schedule-today' : 'schedule-lookahead',
  )
  const staleDate = staleTodayDate || staleLookAheadDate

  if (!currentDate || currentDate === staleDate) {
    return null
  }

  return {
    code: 'stale_target_card_id',
    staleTargetId: targetCardId,
    currentTargetId: currentCardId,
    staleDate,
    currentDate,
    targetType: expectedType,
    reason: expectedType === 'today_schedule'
      ? `AI output targeted stale card ID ${targetCardId} while current Today Schedule card is ${currentCardId}.`
      : `AI output targeted stale card ID ${targetCardId} while current Look Ahead card is ${currentCardId}.`,
  }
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

export function normalizeAIInsightOutput(rawOutput, { targetCardIds = [], targetCards = [], mandatoryTargetIds = [], mandatoryTargets = [], maxInlineInsights = AI_INSIGHT_INLINE_NORMAL_LIMIT, userMemoryContext = '' } = {}) {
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
  const droppedEnhancements = []
  const duplicateKeys = new Set()
  const duplicateTextKeys = new Set()
  const duplicateInsightsDropped = []
  const genericLabelsRemoved = []
  const labelSanitizationDiagnostic = createLabelSanitizationDiagnostic()
  const outputQualityDiagnostic = createOutputQualityDiagnostic()
  const schedulePlanDiagnostics = {
    overfilledBlocksDetected: [],
  }
  const topLevelNativeInsights = normalizeTopLevelNativeEnhancements(
    output.nativeEnhancements,
    targetSet,
    labelSanitizationDiagnostic,
    targetCardMap,
    droppedEnhancements,
  )
  const topLevelNativeEnhancementTargetSet = new Set(topLevelNativeInsights.map((insight) => insight.cardId))
  const rawCardInsights = Array.isArray(output.cardInsights) ? output.cardInsights : []
  const requiredTodayScheduleEntry = mandatoryEntries.find((entry) =>
    entry.type === 'today_schedule' || isTodayScheduleCardForAi(targetCardMap.get(entry.id)),
  ) ?? null
  const currentTodayScheduleEntry = [...targetCardMap.entries()]
    .find(([, card]) => isTodayScheduleCardForAi(card)) ?? null
  const todayScheduleContractDiagnostic = getTodayScheduleContractDiagnostic(output, {
    requiredCardId: requiredTodayScheduleEntry?.id ?? currentTodayScheduleEntry?.[0] ?? null,
    currentCardId: currentTodayScheduleEntry?.[0] ?? requiredTodayScheduleEntry?.id ?? null,
  })
  const aiOutputTargetIds = rawCardInsights
    .map((insight) => String(insight?.cardId ?? insight?.targetCardId ?? '').trim())
    .filter(Boolean)
  const staleTargetDiagnostics = []
  const repairedTargetIds = []
  const todayScheduleTargetIdSetForSelection = new Set([
    ...[...targetCardMap.entries()]
      .filter(([, card]) => isTodayScheduleCardForAi(card))
      .map(([id]) => id),
    ...mandatoryEntries
      .filter((entry) => entry.type === 'today_schedule' || isTodayScheduleCardForAi(targetCardMap.get(entry.id)))
      .map((entry) => entry.id),
  ])
  const lookAheadTargetIdSetForSelection = new Set([
    ...[...targetCardMap.entries()]
      .filter(([, card]) => getCardType(card) === 'lookahead_schedule')
      .map(([id]) => id),
    ...mandatoryEntries
      .filter((entry) => entry.type === 'lookahead_schedule' || getCardType(targetCardMap.get(entry.id)) === 'lookahead_schedule')
      .map((entry) => entry.id),
  ])
  const hasTodaySchedulePlanForSelection = [...topLevelNativeInsights, ...rawCardInsights].some((insight) => {
    const targetId = String(insight?.cardId ?? insight?.targetCardId ?? '').trim()
    return todayScheduleTargetIdSetForSelection.has(targetId)
  })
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
  let cardInsights = [...topLevelNativeInsights, ...rawCardInsights]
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
        const staleTargetDiagnostic = targetCardId && !targetSet.has(targetCardId)
          ? getCurrentScheduleTargetForStaleId(targetCardId, targetCardMap)
          : null
        const reason = !targetCardId
          ? 'Card insight did not include a target card ID.'
          : staleTargetDiagnostic
            ? staleTargetDiagnostic.reason
            : !targetSet.has(targetCardId)
              ? `Card insight target "${targetCardId}" was not in the current deterministic card IDs.`
            : 'Card insight text was empty after validation.'

        if (staleTargetDiagnostic) {
          staleTargetDiagnostics.push(staleTargetDiagnostic)
        }

        invalidOutputs.push({
          type: 'cardInsight',
          index,
          targetCardId,
          reason,
          code: staleTargetDiagnostic?.code ?? (!targetSet.has(targetCardId) ? 'merge_target_missing' : undefined),
          staleTargetId: staleTargetDiagnostic?.staleTargetId,
          currentTargetId: staleTargetDiagnostic?.currentTargetId,
        })
        droppedEnhancements.push(createDroppedEnhancement({
          cardId: targetCardId,
          enhancementType: normalizeNativeEnhancementSlot(insight?.nativeSlot ?? insight?.nativeTarget, targetCard),
          text: text || insight?.nativeText || insight?.suggestedMove || insight?.cleanupSuggestion || '',
          dropStage: !targetCardId || !targetSet.has(targetCardId) ? 'card-match' : 'product-validation',
          reason,
        }))
        return null
      }

      if (isGenericAiText(text) && isGenericAiText(suggestedMove) && isGenericAiText(cleanupSuggestion)) {
        invalidOutputs.push({ type: 'cardInsight', index, targetCardId, reason: 'generic filler insight' })
        droppedEnhancements.push(createDroppedEnhancement({
          cardId: targetCardId,
          enhancementType: normalizeNativeEnhancementSlot(insight?.nativeSlot ?? insight?.nativeTarget, targetCard),
          text,
          dropStage: 'product-validation',
          reason: 'Generic filler insight did not pass product validation.',
        }))
        return null
      }

      if (
        isMostlyRestatingVisibleCardFact(text, targetCardMap.get(targetCardId)) &&
        !suggestedMove &&
        !cleanupSuggestion
      ) {
        invalidOutputs.push({ type: 'cardInsight', index, targetCardId, reason: 'restates visible card fact without a next decision' })
        droppedEnhancements.push(createDroppedEnhancement({
          cardId: targetCardId,
          enhancementType: normalizeNativeEnhancementSlot(insight?.nativeSlot ?? insight?.nativeTarget, targetCard),
          text,
          dropStage: 'product-validation',
          reason: 'Insight restated visible card facts without a next decision.',
        }))
        return null
      }

      if (isWaitingLikeCard(targetCard) && !shouldAllowWaitingAiEnhancement(targetCard)) {
        invalidOutputs.push({ type: 'cardInsight', index, targetCardId, reason: 'waiting card skipped without a specific high-value exception' })
        droppedEnhancements.push(createDroppedEnhancement({
          cardId: targetCardId,
          enhancementType: normalizeNativeEnhancementSlot(insight?.nativeSlot ?? insight?.nativeTarget, targetCard),
          text: insight?.nativeText || suggestedMove || cleanupSuggestion || text,
          dropStage: 'product-validation',
          reason: 'Waiting is not AI-enhanced by default unless multiple stale items or a time-sensitive follow-up exists.',
        }))
        return null
      }

      if (
        shouldSkipSmallTaskAiEnhancement(targetCard, hasTodaySchedulePlanForSelection) ||
        (hasTodaySchedulePlanForSelection && /^todoist-do-today-/i.test(targetCardId))
      ) {
        invalidOutputs.push({ type: 'cardInsight', index, targetCardId, reason: 'small task skipped because Today Schedule owns timing' })
        droppedEnhancements.push(createDroppedEnhancement({
          cardId: targetCardId,
          enhancementType: normalizeNativeEnhancementSlot(insight?.nativeSlot ?? insight?.nativeTarget, targetCard),
          text: insight?.nativeText || suggestedMove || cleanupSuggestion || text,
          dropStage: 'product-validation',
          reason: 'Small due tasks are not AI-enhanced by default when Today Schedule has the daily plan.',
        }))
        return null
      }

      const existingAiEnhancements = isPlainObject(insight?.aiEnhancements)
        ? insight.aiEnhancements
        : null
      let aiEnhancements = existingAiEnhancements && hasUsefulAIEnhancement(existingAiEnhancements)
        ? existingAiEnhancements
        : normalizeAIEnhancements({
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
            qualityDiagnostic: outputQualityDiagnostic,
            userMemoryContext,
          })

      if (
        isTodayScheduleCardForAi(targetCard) &&
        Array.isArray(aiEnhancements?.aiDailySchedulePlan?.items)
      ) {
        const dailyPlanResult = validateAndFinalizeDailyPlan({
          rawPlan: aiEnhancements.aiDailySchedulePlan,
          insight: {
            ...insight,
            aiDailySchedulePlan: aiEnhancements.aiDailySchedulePlan,
          },
          card: targetCard,
          targetSet,
          scheduleBlockPlans: Array.isArray(aiEnhancements.scheduleBlockPlans) ? aiEnhancements.scheduleBlockPlans : [],
          targetCards,
          userMemoryContext,
        })

        aiEnhancements = {
          ...aiEnhancements,
          aiDailySchedulePlan: dailyPlanResult.plan ?? null,
        }

        if (!dailyPlanResult.plan) {
          delete aiEnhancements.aiDailySchedulePlan
        }
      }

      if (!hasUsefulAIEnhancement(aiEnhancements)) {
        invalidOutputs.push({ type: 'cardInsight', index, targetCardId, reason: 'no useful native enhancement survived validation' })
        droppedEnhancements.push(createDroppedEnhancement({
          cardId: targetCardId,
          enhancementType: normalizeNativeEnhancementSlot(insight?.nativeSlot ?? insight?.nativeTarget, targetCard),
          text: insight?.nativeText || suggestedMove || cleanupSuggestion || text,
          dropStage: 'product-validation',
          reason: 'No useful native enhancement survived product validation.',
        }))
        return null
      }

      const duplicateKey = `${targetCardId}:${text.toLowerCase()}`

      if (duplicateKeys.has(duplicateKey)) {
        duplicateInsightsDropped.push({ targetCardId, reason: 'duplicate insight' })
        droppedEnhancements.push(createDroppedEnhancement({
          cardId: targetCardId,
          enhancementType: normalizeNativeEnhancementSlot(insight?.nativeSlot ?? insight?.nativeTarget, targetCard),
          text,
          dropStage: 'product-validation',
          reason: 'Duplicate insight for the same card was dropped.',
        }))
        return null
      }

      const duplicateTextKey = text.toLowerCase()

      if (duplicateTextKeys.has(duplicateTextKey)) {
        duplicateInsightsDropped.push({ targetCardId, reason: 'duplicate insight text across cards' })
        droppedEnhancements.push(createDroppedEnhancement({
          cardId: targetCardId,
          enhancementType: normalizeNativeEnhancementSlot(insight?.nativeSlot ?? insight?.nativeTarget, targetCard),
          text,
          dropStage: 'product-validation',
          reason: 'Duplicate insight text across cards was dropped.',
        }))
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
  cardInsights = ensureDeterministicTodayScheduleInsights({
    cardInsights,
    todayScheduleTargetIds: todayScheduleTargetIdSetForSelection,
    targetCardMap,
    targetSet,
    targetCards,
    qualityDiagnostic: outputQualityDiagnostic,
    userMemoryContext,
  })
  cardInsights = ensureDeterministicLookAheadInsights({
    cardInsights,
    lookAheadTargetIds: lookAheadTargetIdSetForSelection,
    targetCardMap,
    targetSet,
    targetCards,
    qualityDiagnostic: outputQualityDiagnostic,
  })
  cardInsights = alignCardInsightsWithTodaySchedule(
    cardInsights,
    targetCardMap,
    invalidOutputs,
    droppedEnhancements,
  )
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
  const todayScheduleTargetIds = new Set(
    mandatoryEntries
      .filter((entry) => entry.type === 'today_schedule' || isTodayScheduleCardForAi(targetCardMap.get(entry.id)))
      .map((entry) => entry.id),
  )
  const lookAheadTargetIds = new Set(
    mandatoryEntries
      .filter((entry) => entry.type === 'lookahead_schedule' || getCardType(targetCardMap.get(entry.id)) === 'lookahead_schedule')
      .map((entry) => entry.id),
  )
  cardInsights = ensureDeterministicTodayScheduleInsights({
    cardInsights,
    todayScheduleTargetIds,
    targetCardMap,
    targetSet,
    targetCards,
    qualityDiagnostic: outputQualityDiagnostic,
    userMemoryContext,
  })
  cardInsights = ensureDeterministicLookAheadInsights({
    cardInsights,
    lookAheadTargetIds,
    targetCardMap,
    targetSet,
    targetCards,
    qualityDiagnostic: outputQualityDiagnostic,
  })
  cardInsights = alignCardInsightsWithTodaySchedule(
    cardInsights,
    targetCardMap,
    invalidOutputs,
    droppedEnhancements,
  )
  const deadlineAwareInsightResult = finalizeDeadlineAwareCardInsights({
    cardInsights,
    targetCards,
    targetCardMap,
    todayScheduleTargetIds,
    outputQualityDiagnostic,
  })
  cardInsights = deadlineAwareInsightResult.cardInsights
  const dueDateConsistencyDiagnostic = buildDueDateConsistencyDiagnostic({
    targetCards,
    cardInsights,
    targetCardMap,
  })
  const cardInsightQualityDiagnostic = deadlineAwareInsightResult.cardInsightQualityDiagnostic
  const crossCardConsistencyDiagnostic = buildCrossCardConsistencyDiagnostic({
    dueDateConsistencyDiagnostic,
    cardInsightQualityDiagnostic,
    extraIssues: deadlineAwareInsightResult.crossIssues,
  })
  const insightTargetSet = new Set(cardInsights.map((insight) => insight.targetCardId))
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
  const opportunityPlanningDiagnostic = buildOpportunityPlanningDiagnostic({
    targetCards,
    cardInsights,
    todayScheduleTargetIds,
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
  const todaySchedulePlanMissingReason = todayScheduleNeedsPlannedBlocks && !todayScheduleCoverage.plannedBlocks
    ? todayScheduleContractDiagnostic.missingAcceptedShape
      ? `missing_ai_daily_schedule_plan for ${[...todayScheduleTargetIds].join(', ')}; accepted shapes missing: ${todayScheduleContractDiagnostic.validationLookedForFields.join(', ')}`
      : `Today Schedule AI daily plan was present but rejected for ${[...todayScheduleTargetIds].join(', ')}; see aiDailySchedulePlan.validationDiagnostic`
    : ''
  const outputIncompleteReasons = [...new Set([
    ...staleTargetDiagnostics.map((entry) => entry.reason),
    !cardInsights.length ? 'no valid inline cardInsights' : '',
    !staleTargetDiagnostics.length && todayScheduleRequired && !todayScheduleCovered
      ? `missing Today Schedule AI guidance for ${[...todayScheduleTargetIds].join(', ')}`
      : '',
    !staleTargetDiagnostics.length ? todaySchedulePlanMissingReason : '',
    !staleTargetDiagnostics.length && lookAheadRequired && !lookAheadCoverage.lookAheadPlan
      ? `missing Look Ahead AI week plan for ${[...lookAheadTargetIds].join(', ')}`
      : '',
  ].filter(Boolean))]
  const isValid = outputIncompleteReasons.length === 0

  if (!isValid) {
    for (const id of missingMandatoryTargetIds) {
      invalidOutputs.push({ type: 'output', reason: `required target did not receive useful guidance: ${id}` })
    }

    for (const reason of outputIncompleteReasons) {
      invalidOutputs.push({ type: 'output', reason })
    }

    for (const insight of cardInsights) {
      droppedEnhancements.push(createDroppedEnhancement({
        cardId: insight.targetCardId,
        enhancementType: insight.nativeSlot || 'fallbackSuggestion',
        text: insight.nativeText || insight.suggestedMove || insight.cleanupSuggestion || insight.insight,
        dropStage: 'product-validation',
        reason: `Overall AI output failed required coverage: ${outputIncompleteReasons.join('; ')}`,
      }))
    }
  }

  return {
    dailyBrief: isValid ? dailyBrief : null,
    cardInsights: isValid ? cardInsights : [],
    aiCards: isValid ? aiCards : [],
    isValid,
    outputIncompleteReasons,
    failureReasonCodes: [
      ...new Set([
        ...staleTargetDiagnostics.map((entry) => entry.code),
        ...invalidOutputs.map((entry) => entry.code).filter(Boolean),
      ]),
    ],
    aiOutputTargetIds: [...new Set(aiOutputTargetIds)],
    staleTargetIds: [...new Set(staleTargetDiagnostics.map((entry) => entry.staleTargetId).filter(Boolean))],
    staleTargetDiagnostics,
    repairedTargetIds,
    todayScheduleContractDiagnostic,
    missingMandatoryTargetIds,
    missingPreferredTargetIds,
    todayScheduleRequired,
    todayScheduleCoverage,
    lookAheadRequired,
    lookAheadCoverage,
    opportunityPlanningDiagnostic,
    dueDateConsistencyDiagnostic,
    cardInsightQualityDiagnostic,
    crossCardConsistencyDiagnostic,
    invalidOutputsDropped: invalidOutputs.length,
    invalidOutputReasons: invalidOutputs.slice(0, 10),
    rawCounts: {
      nativeEnhancementsReceived: Array.isArray(output.nativeEnhancements) ? output.nativeEnhancements.length : 0,
      cardInsightsReceived: Array.isArray(output.cardInsights) ? output.cardInsights.length : 0,
      aiCreatedCardsReceived: rawCreatedCards.length,
    },
    droppedEnhancements: droppedEnhancements.slice(0, 20),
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
    outputQualityDiagnostic: {
      invalidScheduleBlocksDetected: outputQualityDiagnostic.invalidScheduleBlocksDetected.slice(0, 12),
      scheduleBlocksRepaired: outputQualityDiagnostic.scheduleBlocksRepaired.slice(0, 12),
      scheduleBlocksRejected: outputQualityDiagnostic.scheduleBlocksRejected.slice(0, 12),
      invalidLookAheadRowsDetected: outputQualityDiagnostic.invalidLookAheadRowsDetected.slice(0, 12),
      lookAheadRowsRepaired: outputQualityDiagnostic.lookAheadRowsRepaired.slice(0, 12),
      lookAheadRowsRejected: outputQualityDiagnostic.lookAheadRowsRejected.slice(0, 12),
      truncatedTextDetected: outputQualityDiagnostic.truncatedTextDetected.slice(0, 12),
      zeroMinutePlanItemsDetected: outputQualityDiagnostic.zeroMinutePlanItemsDetected.slice(0, 12),
      genericLabelsDetected: outputQualityDiagnostic.genericLabelsDetected.slice(0, 12),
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

function normalizeAttachedInsightForRender(insight = {}, card = {}, targetSet = new Set(), targetCards = [], userMemoryContext = '') {
  if (!insight || !card) {
    return null
  }

  if (isWaitingLikeCard(card) && !shouldAllowWaitingAiEnhancement(card)) {
    return null
  }

  const aiEnhancements = insight.aiEnhancements && typeof insight.aiEnhancements === 'object'
    ? { ...insight.aiEnhancements }
    : null

  if (isTodayScheduleCardForAi(card) && aiEnhancements) {
    const rawDailyPlan = Array.isArray(aiEnhancements.aiDailySchedulePlan?.items)
      ? aiEnhancements.aiDailySchedulePlan
      : null
    const dailyPlanResult = validateAndFinalizeDailyPlan({
      rawPlan: rawDailyPlan,
      insight: {
        ...insight,
        aiDailySchedulePlan: rawDailyPlan || insight.aiDailySchedulePlan,
      },
      card,
      targetSet,
      scheduleBlockPlans: Array.isArray(aiEnhancements.scheduleBlockPlans) ? aiEnhancements.scheduleBlockPlans : [],
      targetCards,
      userMemoryContext,
    })

    if (dailyPlanResult.plan) {
      aiEnhancements.aiDailySchedulePlan = dailyPlanResult.plan
    } else {
      delete aiEnhancements.aiDailySchedulePlan
      delete aiEnhancements.scheduleBlockPlans
    }
  }

  return {
    ...insight,
    aiEnhancements: aiEnhancements || insight.aiEnhancements,
  }
}

function normalizeExistingAiEnhancementsForRender(card = {}, targetSet = new Set(), targetCards = [], userMemoryContext = '') {
  const aiEnhancements = card.aiEnhancements && typeof card.aiEnhancements === 'object'
    ? { ...card.aiEnhancements }
    : null

  if (!aiEnhancements) {
    return card
  }

  let nextEnhancements = aiEnhancements

  if (isTodayScheduleCardForAi(card) && Array.isArray(aiEnhancements.aiDailySchedulePlan?.items)) {
    const dailyPlanResult = validateAndFinalizeDailyPlan({
      rawPlan: aiEnhancements.aiDailySchedulePlan,
      insight: {
        ...(card.aiInsight ?? {}),
        aiDailySchedulePlan: aiEnhancements.aiDailySchedulePlan,
      },
      card,
      targetSet,
      scheduleBlockPlans: Array.isArray(aiEnhancements.scheduleBlockPlans) ? aiEnhancements.scheduleBlockPlans : [],
      targetCards,
      userMemoryContext,
    })

    nextEnhancements = {
      ...nextEnhancements,
      aiDailySchedulePlan: dailyPlanResult.plan ?? null,
    }

    if (!dailyPlanResult.plan) {
      delete nextEnhancements.aiDailySchedulePlan
      delete nextEnhancements.scheduleBlockPlans
    }
  }

  if (getCardType(card) === 'lookahead_schedule' && Array.isArray(aiEnhancements.lookAheadDayPlans)) {
    nextEnhancements = {
      ...nextEnhancements,
      lookAheadDayPlans: normalizeLookAheadDayPlans({
        insight: { lookAheadDayPlans: aiEnhancements.lookAheadDayPlans },
        card,
        nativeSlot: 'lookAheadDayPlan',
        nativeText: '',
        targetSet,
        targetCards,
        genericLabelsRemoved: [],
        qualityDiagnostic: createOutputQualityDiagnostic(),
      }),
    }
  }

  return {
    ...card,
    aiEnhancements: nextEnhancements,
    aiInsight: card.aiInsight
      ? {
          ...card.aiInsight,
          aiEnhancements: nextEnhancements,
        }
      : card.aiInsight,
  }
}

export function attachAIInsightsToCards(cards, cardInsights, aiState = {}) {
  if (!Array.isArray(cards) || !Array.isArray(cardInsights) || !cardInsights.length) {
    if (!Array.isArray(cards)) {
      return []
    }

    const targetSet = new Set(cards.map((card) => String(card.id ?? '')).filter(Boolean))
    return cards.map((card) =>
      normalizeExistingAiEnhancementsForRender(card, targetSet, cards, aiState.userMemoryContext || ''),
    )
  }

  const targetSet = new Set(cards.map((card) => String(card.id ?? '')).filter(Boolean))
  const cardById = new Map(cards.map((card) => [String(card.id ?? ''), card]))
  let renderableInsights = cardInsights
    .map((insight) => {
      const targetCardId = String(insight?.targetCardId ?? insight?.cardId ?? '')
      return normalizeAttachedInsightForRender(insight, cardById.get(targetCardId), targetSet, cards, aiState.userMemoryContext || '')
    })
    .filter(Boolean)
  const freshnessLabel = getAiFreshnessLabel(aiState)
  const hasDailySchedulePlan = renderableInsights.some((insight) =>
    Array.isArray(insight.aiEnhancements?.aiDailySchedulePlan?.items) &&
      insight.aiEnhancements.aiDailySchedulePlan.items.length > 0,
  )
  if (hasDailySchedulePlan) {
    renderableInsights = renderableInsights.filter((insight) => {
      const targetCardId = String(insight.targetCardId ?? insight.cardId ?? '')
      const targetCard = cardById.get(targetCardId)

      return !shouldSkipSmallTaskAiEnhancement(targetCard, true) &&
        !/^todoist-do-today-/i.test(targetCardId) &&
        getCardType(targetCard) !== 'focus_block'
    })
  }
  const insightsByCardId = new Map(renderableInsights.map((insight) => [String(insight.targetCardId), insight]))
  const schedulePlans = renderableInsights
    .flatMap((insight) => insight.aiEnhancements?.scheduleBlockPlans ?? [])
    .filter((plan) => plan?.parentBlockId && (plan.label || plan.subBlocks?.length))

  const attachedCards = cards.map((card) => {
    const insight = insightsByCardId.get(String(card.id ?? ''))

    if (!insight) {
      return normalizeExistingAiEnhancementsForRender(card, targetSet, cards, aiState.userMemoryContext || '')
    }

    return normalizeExistingAiEnhancementsForRender({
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
    }, targetSet, cards, aiState.userMemoryContext || '')
  })

  if (!schedulePlans.length || hasDailySchedulePlan) {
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
