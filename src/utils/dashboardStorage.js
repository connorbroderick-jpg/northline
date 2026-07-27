import { normalizeBulletList, normalizeCardText } from './suggestionCard.js'

const STORAGE_KEYS = {
  aiBriefing: 'signal-ai-briefing-v1',
  aiRunTelemetry: 'northline-ai-run-telemetry-v1',
  aiUsageCounters: 'signal-ai-usage-counters-v1',
  aiUsageSettings: 'signal-ai-usage-settings-v1',
  autoDailyBriefing: 'northline-auto-daily-briefing-v1',
  aiInsightCache: 'northline-ai-insight-cache-v1',
  cardHistory: 'northline-card-history-v1',
  dismissedSuggestions: 'signal-dismissed-suggestions-v1',
  activeFocusSession: 'signal-focus-active-session-v1',
  focusGoal: 'signal-focus-goal-v1',
  focusSessions: 'signal-focus-sessions-v1',
  promptSuggestions: 'signal-prompt-suggestions-v1',
  sourceAutoRefresh: 'northline-source-auto-refresh-v1',
  sourceSnapshots: 'northline-source-snapshots-v1',
  weatherCache: 'signal-weather-cache-v1',
}

const AI_RUN_TELEMETRY_MAX_EVENTS = 120

function createAiRunTelemetryEventId(now = new Date()) {
  return `ai-run-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`
}

function normalizeAiRunRoute(value) {
  const route = String(value ?? '').trim()
  return ['planning', 'cardInsight', 'ask', 'question', 'memory', 'unknown'].includes(route)
    ? route
    : 'unknown'
}

function normalizeAiRunTrigger(value) {
  const trigger = String(value ?? '').trim()
  return ['manual_refresh', 'automatic_refresh', 'source_refresh', 'ask_northline', 'startup', 'unknown'].includes(trigger)
    ? trigger
    : 'unknown'
}

function normalizeAiRunStatus(value) {
  const status = String(value ?? '').trim()
  return ['started', 'success', 'error'].includes(status) ? status : 'started'
}

function normalizeAiRunTelemetryEvent(event, index = 0) {
  const startedAt = typeof event?.startedAt === 'string' && event.startedAt
    ? event.startedAt
    : new Date().toISOString()
  const completedAt = typeof event?.completedAt === 'string' && event.completedAt
    ? event.completedAt
    : null
  const outputCounts = event?.outputCounts && typeof event.outputCounts === 'object'
    ? {
        ...(Number.isFinite(Number(event.outputCounts.insightsGenerated))
          ? { insightsGenerated: Math.max(0, Math.round(Number(event.outputCounts.insightsGenerated))) }
          : {}),
        ...(Number.isFinite(Number(event.outputCounts.cardsGenerated))
          ? { cardsGenerated: Math.max(0, Math.round(Number(event.outputCounts.cardsGenerated))) }
          : {}),
        ...(Number.isFinite(Number(event.outputCounts.questionsGenerated))
          ? { questionsGenerated: Math.max(0, Math.round(Number(event.outputCounts.questionsGenerated))) }
          : {}),
      }
    : undefined

  return {
    id: typeof event?.id === 'string' && event.id ? event.id : `${createAiRunTelemetryEventId(new Date(startedAt))}-${index}`,
    route: normalizeAiRunRoute(event?.route),
    trigger: normalizeAiRunTrigger(event?.trigger),
    model: typeof event?.model === 'string' && event.model.trim() ? event.model.trim() : null,
    reasoningLevel: typeof event?.reasoningLevel === 'string' && event.reasoningLevel.trim()
      ? event.reasoningLevel.trim()
      : null,
    startedAt,
    completedAt,
    status: normalizeAiRunStatus(event?.status),
    error: typeof event?.error === 'string' && event.error.trim() ? event.error.trim() : null,
    ...(outputCounts && Object.keys(outputCounts).length ? { outputCounts } : {}),
  }
}

function normalizeAiRunTelemetry(value) {
  const events = Array.isArray(value?.events) ? value.events : Array.isArray(value) ? value : []

  return {
    events: events
      .map(normalizeAiRunTelemetryEvent)
      .filter((event) => event.startedAt)
      .sort((left, right) => new Date(right.startedAt).getTime() - new Date(left.startedAt).getTime())
      .slice(0, AI_RUN_TELEMETRY_MAX_EVENTS),
  }
}

const REQUIRED_BRIEFING_CARD_ORDER = [
  'plan',
  'focus',
  'schedule',
  'risk',
  'conflict',
  'progress',
  'recovery',
  'food',
  'ignore',
  'cleanup',
  'daily_schedule',
  'next_best_action',
  'risk_radar',
  'lunch',
  'dinner',
]

const REQUIRED_WEEK_FORECAST_CARD_ORDER = [
  'week_shape',
  'top_priorities',
  'deadline_risk_radar',
  'project_study_plan',
  'what_can_wait',
]

const DISMISSED_HISTORY_RETENTION_DAYS = 5
const DISMISSED_HISTORY_RETENTION_MS =
  DISMISSED_HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000
const PROMPT_RESPONSE_RETENTION_MS = 24 * 60 * 60 * 1000
const MAX_PROMPT_RESPONSES = 3
const ACTIVE_FOCUS_SESSION_VERSION = 1
const ACTIVE_FOCUS_COMPLETION_GRACE_MS = 6 * 60 * 60 * 1000
const ACTIVE_FOCUS_STALE_MS = 24 * 60 * 60 * 1000
const MAX_ACTIVE_FOCUS_DURATION_SECONDS = 180 * 60
const SOURCE_AUTO_REFRESH_VERSION = 1
const AUTO_DAILY_BRIEFING_VERSION = 1
const SOURCE_SNAPSHOT_CACHE_VERSION = 2
const SOURCE_AUTO_REFRESH_STATUSES = new Set(['idle', 'running', 'success', 'partial', 'error'])
const AUTO_DAILY_BRIEFING_STATUSES = new Set(['idle', 'success', 'skipped', 'error'])
const SOURCE_SNAPSHOT_CACHE_KEYS = new Set([
  'todoist',
  'googleSheets',
  'googleCalendar',
  'brownEvents',
  'brownDining',
  'whoop',
])
const SOURCE_SNAPSHOT_MODES = new Set(['live', 'mock', 'not_connected', 'unavailable', 'error', 'loading', 'idle'])

const DEFAULT_SOURCE_AUTO_REFRESH_STATE = {
  version: SOURCE_AUTO_REFRESH_VERSION,
  lastSourceRefreshStartedAt: null,
  lastSourceRefreshCompletedAt: null,
  lastSourceRefreshStatus: 'idle',
  autoRefreshEnabled: true,
}

const DEFAULT_AUTO_DAILY_BRIEFING_STATE = {
  version: AUTO_DAILY_BRIEFING_VERSION,
  autoDailyBriefingEnabled: false,
  lastAutoDailyBriefingDate: '',
  lastAutoDailyBriefingAttemptAt: null,
  lastAutoDailyBriefingStatus: 'idle',
}

const DEFAULT_SOURCE_SNAPSHOT_CACHE = {
  version: SOURCE_SNAPSHOT_CACHE_VERSION,
  cachedAt: null,
  snapshots: {},
  invalidated: false,
  invalidationReason: '',
}

const DEFAULT_AI_INSIGHT_CACHE = {
  version: 1,
  status: 'idle',
  semanticHash: '',
  previousSemanticHash: '',
  localDate: '',
  lastDailyAllRefreshAiRunLocalDate: null,
  inputSummary: null,
  generatedAt: null,
  lastAiAttemptedAt: null,
  lastAiEndpointCompletedAt: null,
  lastAiValidOutputAt: null,
  lastAiMergedAt: null,
  lastAiRenderedAt: null,
  lastAiSuccessfulRefreshAt: null,
  refreshReason: '',
  output: null,
  lastError: '',
}

const DEFAULT_CARD_HISTORY = {
  version: 1,
  updatedAt: null,
  entities: {},
}

export const DEFAULT_AI_USAGE_SETTINGS = {
  aiEnabled: true,
  model: '',
  maxAiRefreshesPerDay: 4,
  aiCacheMinutes: 60,
  briefingDailyLimit: 4,
  briefingCooldownMinutes: 5,
  weekForecastCooldownMinutes: 15,
  maxWeekForecastsPerDay: 3,
  directQuestionCooldownMinutes: 1,
  maxWebResearchCallsPerDay: 3,
  maxDirectQuestionsPerDay: 3,
  modelPreference: 'cost_saver',
  reasoningLevel: 'low',
  autoRefreshEnabled: false,
}

function slugifyIdentity(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function buildCardIssueKey(card, fallbackPrefix = 'card') {
  if (card.issueKey) {
    return card.issueKey
  }

  const dueDate = card.dueDate ? String(card.dueDate).slice(0, 10) : ''
  const parts = [
    card.cardType,
    card.source,
    card.sourceId,
    card.title,
    dueDate,
  ]
    .map(slugifyIdentity)
    .filter(Boolean)

  return parts.length ? parts.join(':') : `${fallbackPrefix}:${slugifyIdentity(card.id)}`
}

function parseStoredDate(value) {
  const parsedDate = new Date(value)

  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate
}

function normalizePromptText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function inferPromptIntent(promptText, suggestion = {}) {
  const explicitIntent = normalizePromptText(suggestion.promptIntent)

  if (explicitIntent) {
    return slugifyIdentity(explicitIntent).replace(/-/g, '_')
  }

  const searchText = [
    promptText,
    suggestion.title,
    suggestion.short,
    suggestion.summary,
    suggestion.details,
    suggestion.detail,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  if (/(athletic|athletics|sport|sports|game|match|baseball|softball|hockey|basketball|football|soccer|event.*go|go to.*event)/.test(searchText)) {
    return 'athletic_event_recommendation'
  }

  if (/(what should i work on|what to work on|what should i do|do next|focus on today|work on today|next best)/.test(searchText)) {
    return 'next_best_action'
  }

  if (/(food|dining|lunch|dinner|eat|meal)/.test(searchText)) {
    return 'dining_recommendation'
  }

  if (/(schedule|calendar|time block|plan today|daily plan)/.test(searchText)) {
    return 'schedule_question'
  }

  if (/(risk|deadline|overdue|at risk)/.test(searchText)) {
    return 'risk_question'
  }

  return promptText ? `custom_${slugifyIdentity(promptText).replace(/-/g, '_').slice(0, 48)}` : 'custom_prompt'
}

function buildPromptIssueKey(promptIntent, promptText) {
  if (promptIntent && !promptIntent.startsWith('custom_')) {
    return `prompt:${promptIntent}`
  }

  return `prompt:${promptIntent || 'custom'}:${slugifyIdentity(promptText).slice(0, 64)}`
}

function isLegacyFakePromptCard(suggestion) {
  const title = normalizePromptText(suggestion?.title).toLowerCase()
  const details = normalizePromptText(suggestion?.details || suggestion?.detail).toLowerCase()
  const source = normalizePromptText(suggestion?.source).toLowerCase()

  if (!suggestion || typeof suggestion !== 'object') {
    return true
  }

  if (title === 'ai suggestion: ask signal what to do next...') {
    return true
  }

  if (
    title === 'ask signal: what should i focus on today?' ||
    title === 'ask signal: what should i work on today?'
  ) {
    return true
  }

  if (details.includes('this prompt was saved from the composer and pinned to the top of your local suggestion feed')) {
    return true
  }

  if (title.startsWith('new prompt:')) {
    return true
  }

  if (source === 'prompt' && !suggestion.promptIntent && !suggestion.recommendedAction && !suggestion.why) {
    return true
  }

  return false
}

function isPromptResponseCard(card) {
  const source = normalizePromptText(card?.source).toLowerCase()

  return (
    source === 'ask northline' ||
    source === 'ask signal' ||
    source === 'prompt' ||
    Boolean(card?.promptIntent) ||
    Boolean(card?.promptText && card?.isUserGenerated)
  )
}

function isDailyBriefingCard(card) {
  const source = normalizePromptText(card?.source).toLowerCase()

  return (
    source === 'daily ai briefing' ||
    source === 'ai briefing' ||
    String(card?.id ?? '').startsWith('briefing-') ||
    card?.cardGroup === 'required' ||
    card?.cardGroup === 'optional'
  )
}

function isWeekForecastCard(card) {
  const source = normalizePromptText(card?.source).toLowerCase()

  return (
    source === 'week ahead forecast' ||
    String(card?.id ?? '').startsWith('week-forecast-') ||
    card?.cardGroup === 'weekly_forecast' ||
    String(card?.issueKey ?? '').startsWith('week-forecast:')
  )
}

function isExpiredPromptResponse(card, now = new Date()) {
  const createdAt = parseStoredDate(card?.createdAt)

  if (!createdAt) {
    return true
  }

  return now.getTime() - createdAt.getTime() > PROMPT_RESPONSE_RETENTION_MS
}

function isCurrentDayBriefingCard(card, todayKey = getDateKey(new Date())) {
  const cardDate = parseStoredDate(card?.createdAt) ?? parseStoredDate(card?.syncedAt)

  return cardDate ? getDateKey(cardDate) === todayKey : true
}

function isCurrentDayWeekForecastCard(card, todayKey = getDateKey(new Date())) {
  if (typeof card?.forecastDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(card.forecastDateKey)) {
    return card.forecastDateKey === todayKey
  }

  const windowStartDate = parseStoredDate(card?.forecastWindow?.startsAt)
  const cardDate = windowStartDate ?? parseStoredDate(card?.createdAt) ?? parseStoredDate(card?.syncedAt)

  return cardDate ? getDateKey(cardDate) === todayKey : true
}

function normalizeBriefingCards(cards) {
  if (!Array.isArray(cards)) {
    return []
  }

  return cards
    .filter((card) => card && typeof card === 'object' && card.id)
    .map((card) => {
      const description = normalizeCardText(card.description, '', 1600)
      const rawDetails = card.details ?? card.detail ?? description
      const rawAction = card.recommendedAction ?? card.action ?? card.actionLabel
      const summaryBullets = normalizeBulletList([card.summaryBullets, card.shortBullets].filter(Boolean), 2, 140)
      const detailsBullets = normalizeBulletList(
        [card.detailsBullets, card.detailBullets, Array.isArray(rawDetails) ? rawDetails : null].filter(Boolean),
        4,
        180,
      )
      const whyBullets = normalizeBulletList(
        [card.whyBullets, card.reasonBullets, Array.isArray(card.why) ? card.why : null].filter(Boolean),
        2,
        180,
      )
      const actionBullets = normalizeBulletList(
        [
          card.actionBullets,
          card.actions,
          card.recommendedActions,
          Array.isArray(card.recommendedAction) ? card.recommendedAction : null,
          Array.isArray(card.action) ? card.action : null,
          Array.isArray(card.actionLabel) ? card.actionLabel : null,
        ].filter(Boolean),
        3,
        180,
      )
      const details =
        normalizeCardText(rawDetails, '', 1600) ||
        detailsBullets.join('\n') ||
        description ||
        normalizeCardText(card.short, '', 320) ||
        'No additional details available.'
      const short =
        normalizeCardText(card.short ?? card.summary, '', 320) ||
        summaryBullets[0] ||
        (description.length <= 140 ? description : '') ||
        detailsBullets[0] ||
        'An AI insight is ready.'
      const recommendedAction =
        normalizeCardText(rawAction, '', 320) ||
        actionBullets[0] ||
        'Review this insight'
      const why =
        normalizeCardText(card.why ?? card.reason, '', 800) ||
        whyBullets.join('\n')

      return {
        ...card,
        id: card.id,
        category: card.category ?? 'AI',
        decisionLabel: card.decisionLabel ?? card.label ?? 'Insight',
        title: card.title ?? 'AI insight',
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
        urgency: typeof card.urgency === 'number' ? Math.min(5, Math.max(1, card.urgency)) : 3,
        source: card.source ?? 'AI Briefing',
        sourcesUsed: Array.isArray(card.sourcesUsed) ? card.sourcesUsed : [],
        estimatedTime: card.estimatedTime ?? null,
        dueDate: card.dueDate ?? null,
        createdAt: card.createdAt ?? new Date().toISOString(),
        tone: card.tone ?? card.decisionLabel ?? card.label ?? 'Insight',
        sourceStatus: card.sourceStatus ?? 'Saved AI briefing',
        actionLabel: card.actionLabel ?? recommendedAction,
        detailSections: Array.isArray(card.detailSections) ? card.detailSections : [],
        integrationMode: card.integrationMode ?? 'mock',
        issueKey: buildCardIssueKey(card, 'briefing'),
        isUserGenerated: false,
      }
    })
    .sort((left, right) => {
      const leftOrder = REQUIRED_BRIEFING_CARD_ORDER.indexOf(left.cardType)
      const rightOrder = REQUIRED_BRIEFING_CARD_ORDER.indexOf(right.cardType)
      const safeLeftOrder = leftOrder === -1 ? REQUIRED_BRIEFING_CARD_ORDER.length : leftOrder
      const safeRightOrder = rightOrder === -1 ? REQUIRED_BRIEFING_CARD_ORDER.length : rightOrder

      if (safeLeftOrder !== safeRightOrder) {
        return safeLeftOrder - safeRightOrder
      }

      if ((left.cardGroup || '') !== (right.cardGroup || '')) {
        return left.cardGroup === 'required' ? -1 : 1
      }

      return new Date(right.createdAt) - new Date(left.createdAt)
    })
}

function normalizeWeekForecastCards(cards) {
  if (!Array.isArray(cards)) {
    return []
  }

  return cards
    .filter((card) => card && typeof card === 'object' && card.id)
    .map((card) => {
      const description = normalizeCardText(card.description, '', 1600)
      const rawDetails = card.details ?? card.detail ?? description
      const rawAction = card.recommendedAction ?? card.action ?? card.actionLabel
      const summaryBullets = normalizeBulletList([card.summaryBullets, card.shortBullets].filter(Boolean), 2, 140)
      const detailsBullets = normalizeBulletList(
        [card.detailsBullets, card.detailBullets, Array.isArray(rawDetails) ? rawDetails : null].filter(Boolean),
        5,
        180,
      )
      const whyBullets = normalizeBulletList(
        [card.whyBullets, card.reasonBullets, Array.isArray(card.why) ? card.why : null].filter(Boolean),
        2,
        180,
      )
      const actionBullets = normalizeBulletList(
        [
          card.actionBullets,
          card.actions,
          card.recommendedActions,
          Array.isArray(card.recommendedAction) ? card.recommendedAction : null,
          Array.isArray(card.action) ? card.action : null,
          Array.isArray(card.actionLabel) ? card.actionLabel : null,
        ].filter(Boolean),
        3,
        180,
      )
      const details =
        normalizeCardText(rawDetails, '', 1600) ||
        detailsBullets.join('\n') ||
        description ||
        normalizeCardText(card.short, '', 320) ||
        'No weekly forecast details available.'
      const short =
        normalizeCardText(card.short ?? card.summary, '', 320) ||
        summaryBullets[0] ||
        (description.length <= 160 ? description : '') ||
        detailsBullets[0] ||
        'A Week Ahead Forecast card is ready.'
      const recommendedAction =
        normalizeCardText(rawAction, '', 320) ||
        actionBullets[0] ||
        'Use this to plan the next 7 days.'
      const why =
        normalizeCardText(card.why ?? card.reason, '', 800) ||
        whyBullets.join('\n')
      const cardType = card.cardType ?? card.type ?? null

      return {
        ...card,
        id: card.id,
        category: card.category ?? 'Weekly Forecast',
        decisionLabel: card.decisionLabel ?? card.label ?? 'Weekly Forecast',
        title: card.title ?? 'Week Ahead Forecast',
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
        urgency: typeof card.urgency === 'number' ? Math.min(5, Math.max(1, card.urgency)) : 3,
        source: 'Week Ahead Forecast',
        sourcesUsed: Array.isArray(card.sourcesUsed) ? card.sourcesUsed : [],
        estimatedTime: card.estimatedTime ?? null,
        dueDate: card.dueDate ?? null,
        createdAt: card.createdAt ?? new Date().toISOString(),
        tone: card.tone ?? 'Weekly forecast',
        sourceStatus: card.sourceStatus ?? 'Saved Week Ahead Forecast',
        actionLabel: card.actionLabel ?? recommendedAction,
        detailSections: Array.isArray(card.detailSections) ? card.detailSections : [],
        integrationMode: card.integrationMode ?? 'mock',
        cardGroup: 'weekly_forecast',
        cardType,
        forecastDateKey: card.forecastDateKey ?? null,
        forecastWindow: card.forecastWindow ?? null,
        issueKey: card.issueKey || buildCardIssueKey(
          {
            ...card,
            source: 'Week Ahead Forecast',
            cardType,
          },
          'week-forecast',
        ),
        isUserGenerated: false,
      }
    })
    .sort((left, right) => {
      const leftOrder = REQUIRED_WEEK_FORECAST_CARD_ORDER.indexOf(left.cardType)
      const rightOrder = REQUIRED_WEEK_FORECAST_CARD_ORDER.indexOf(right.cardType)
      const safeLeftOrder = leftOrder === -1 ? REQUIRED_WEEK_FORECAST_CARD_ORDER.length : leftOrder
      const safeRightOrder = rightOrder === -1 ? REQUIRED_WEEK_FORECAST_CARD_ORDER.length : rightOrder

      if (safeLeftOrder !== safeRightOrder) {
        return safeLeftOrder - safeRightOrder
      }

      return new Date(right.createdAt) - new Date(left.createdAt)
    })
}

function dedupeCardsByIssueKey(cards) {
  const seenKeys = new Set()

  return cards.filter((card) => {
    const key = card.issueKey || buildCardIssueKey(card, 'card')

    if (seenKeys.has(key)) {
      return false
    }

    seenKeys.add(key)
    return true
  })
}

function normalizeStoredAiBriefing(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {
      cards: [],
      promptResponses: [],
      dailyBriefingCards: [],
      weekForecastCards: [],
      mode: 'idle',
      status: 'idle',
      summary: '',
      message: '',
      refreshedAt: null,
      syncedAt: null,
      lastBriefingRefreshedAt: null,
      lastPromptAskedAt: null,
      weekForecastMode: 'idle',
      weekForecastStatus: 'idle',
      weekForecastSummary: '',
      weekForecastMessage: '',
      weekForecastRefreshedAt: null,
      weekForecastSyncedAt: null,
      lastWeekForecastAt: null,
      weekForecastDateKey: null,
      weekForecastWindow: null,
    }
  }

  const legacyCards = Array.isArray(value.cards) ? value.cards : []
  const migratedPromptResponses = [
    ...(Array.isArray(value.promptResponses) ? value.promptResponses : []),
    ...legacyCards.filter(isPromptResponseCard),
  ]
  const migratedDailyBriefingCards = [
    ...(Array.isArray(value.dailyBriefingCards) ? value.dailyBriefingCards : []),
    ...legacyCards.filter((card) => isDailyBriefingCard(card) && !isPromptResponseCard(card)),
  ]
  const migratedWeekForecastCards = [
    ...(Array.isArray(value.weekForecastCards) ? value.weekForecastCards : []),
    ...legacyCards.filter((card) => isWeekForecastCard(card) && !isPromptResponseCard(card)),
  ]
  const cards = dedupeCardsByIssueKey(
    normalizeBriefingCards(migratedDailyBriefingCards)
      .filter((card) => !isWeekForecastCard(card))
      .filter((card) => isCurrentDayBriefingCard(card)),
  )
  const weekForecastCards = dedupeCardsByIssueKey(
    normalizeWeekForecastCards(migratedWeekForecastCards)
      .filter((card) => isCurrentDayWeekForecastCard(card)),
  )
  const promptResponses = cleanupPromptResponses(migratedPromptResponses)
  const syncedAt =
    typeof value.syncedAt === 'string' && value.syncedAt
      ? value.syncedAt
        : typeof value.refreshedAt === 'string' && value.refreshedAt
          ? value.refreshedAt
          : null
  const weekForecastSyncedAt =
    typeof value.weekForecastSyncedAt === 'string' && value.weekForecastSyncedAt
      ? value.weekForecastSyncedAt
      : typeof value.weekForecastRefreshedAt === 'string' && value.weekForecastRefreshedAt
        ? value.weekForecastRefreshedAt
        : weekForecastCards[0]?.createdAt ?? null

  return {
    cards,
    promptResponses,
    dailyBriefingCards: cards,
    weekForecastCards,
    mode: typeof value.mode === 'string' && value.mode ? value.mode : cards.length ? 'mock' : 'idle',
    status:
      typeof value.status === 'string' && value.status
        ? value.status
        : cards.length
          ? 'mock'
          : 'idle',
    summary: typeof value.summary === 'string' ? value.summary : '',
    message: typeof value.message === 'string' ? value.message : '',
    refreshedAt: syncedAt,
    syncedAt,
    lastBriefingRefreshedAt:
      typeof value.lastBriefingRefreshedAt === 'string'
        ? value.lastBriefingRefreshedAt
        : syncedAt,
    lastPromptAskedAt:
      typeof value.lastPromptAskedAt === 'string'
        ? value.lastPromptAskedAt
        : promptResponses[0]?.createdAt ?? null,
    weekForecastMode:
      typeof value.weekForecastMode === 'string' && value.weekForecastMode
        ? value.weekForecastMode
        : weekForecastCards.length
          ? 'mock'
          : 'idle',
    weekForecastStatus:
      typeof value.weekForecastStatus === 'string' && value.weekForecastStatus
        ? value.weekForecastStatus
        : weekForecastCards.length
          ? 'mock'
          : 'idle',
    weekForecastSummary: typeof value.weekForecastSummary === 'string' ? value.weekForecastSummary : '',
    weekForecastMessage: typeof value.weekForecastMessage === 'string' ? value.weekForecastMessage : '',
    weekForecastRefreshedAt: weekForecastSyncedAt,
    weekForecastSyncedAt,
    lastWeekForecastAt:
      typeof value.lastWeekForecastAt === 'string'
        ? value.lastWeekForecastAt
        : weekForecastSyncedAt,
    weekForecastDateKey:
      typeof value.weekForecastDateKey === 'string'
        ? value.weekForecastDateKey
        : weekForecastCards[0]?.forecastDateKey ?? null,
    weekForecastWindow:
      value.weekForecastWindow && typeof value.weekForecastWindow === 'object'
        ? value.weekForecastWindow
        : weekForecastCards[0]?.forecastWindow ?? null,
  }
}

function normalizeDismissedSuggestionState(dateKey, value) {
  const history = normalizeDismissedHistory(value?.history)
  const emptyState = {
    dateKey,
    sourceIds: [],
    insightIds: [],
    sourceUndoStack: [],
    insightUndoStack: [],
    history,
  }

  if (!value || typeof value !== 'object' || Array.isArray(value) || value.dateKey !== dateKey) {
    return emptyState
  }

  if (Array.isArray(value.sourceIds) || Array.isArray(value.insightIds)) {
    return {
      dateKey,
      sourceIds: Array.isArray(value.sourceIds) ? value.sourceIds : [],
      insightIds: Array.isArray(value.insightIds) ? value.insightIds : [],
      sourceUndoStack: normalizeUndoStack(value.sourceUndoStack, history),
      insightUndoStack: normalizeUndoStack(value.insightUndoStack, history),
      history,
    }
  }

  if (Array.isArray(value.ids)) {
    return {
      dateKey,
      sourceIds: value.ids.filter((id) => typeof id === 'string' && !id.startsWith('briefing-')),
      insightIds: value.ids.filter((id) => typeof id === 'string' && id.startsWith('briefing-')),
      sourceUndoStack: [],
      insightUndoStack: [],
      history,
    }
  }

  return emptyState
}

function normalizeDismissedHistory(history) {
  if (!Array.isArray(history)) {
    return []
  }

  const cutoffTime = Date.now() - DISMISSED_HISTORY_RETENTION_MS
  const seenIds = new Set()

  return history
    .filter((item) => {
      if (!item || typeof item !== 'object' || !item.id || !item.cardId) {
        return false
      }

      const dismissedTime = new Date(item.dismissedAt).getTime()

      if (Number.isNaN(dismissedTime) || dismissedTime < cutoffTime) {
        return false
      }

      if (seenIds.has(item.id)) {
        return false
      }

      seenIds.add(item.id)
      return item.tab === 'insights' || item.tab === 'all'
    })
    .map((item) => ({
      id: String(item.id),
      tab: item.tab,
      cardId: String(item.cardId),
      title: String(item.title || item.card?.title || 'Dismissed card'),
      source: String(item.source || item.card?.source || 'Unknown source'),
      dismissedAt: item.dismissedAt,
      card: item.card && typeof item.card === 'object' && !Array.isArray(item.card)
        ? item.card
        : {
            id: String(item.cardId),
            title: String(item.title || 'Dismissed card'),
            source: String(item.source || 'Unknown source'),
          },
    }))
    .sort((left, right) => new Date(right.dismissedAt) - new Date(left.dismissedAt))
}

function normalizeUndoStack(stack, history) {
  if (!Array.isArray(stack)) {
    return []
  }

  const historyIds = new Set(history.map((item) => item.id))

  return stack.filter((id) => typeof id === 'string' && historyIds.has(id))
}

function loadJson(key, fallbackValue) {
  if (typeof window === 'undefined') {
    return fallbackValue
  }

  try {
    const rawValue = window.localStorage.getItem(key)

    if (!rawValue) {
      return fallbackValue
    }

    return JSON.parse(rawValue)
  } catch {
    return fallbackValue
  }
}

function saveJson(key, value) {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Ignore storage write failures in the demo and keep the UI responsive.
  }
}

function normalizeIsoTimestamp(value) {
  if (typeof value !== 'string' || !value) {
    return null
  }

  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function normalizeLocalDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ''
}

function normalizeSourceAutoRefreshState(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_SOURCE_AUTO_REFRESH_STATE }
  }

  const status = SOURCE_AUTO_REFRESH_STATUSES.has(value.lastSourceRefreshStatus)
    ? value.lastSourceRefreshStatus
    : DEFAULT_SOURCE_AUTO_REFRESH_STATE.lastSourceRefreshStatus

  return {
    version: SOURCE_AUTO_REFRESH_VERSION,
    lastSourceRefreshStartedAt: normalizeIsoTimestamp(value.lastSourceRefreshStartedAt),
    lastSourceRefreshCompletedAt: normalizeIsoTimestamp(value.lastSourceRefreshCompletedAt),
    lastSourceRefreshStatus: status,
    autoRefreshEnabled:
      typeof value.autoRefreshEnabled === 'boolean'
        ? value.autoRefreshEnabled
        : DEFAULT_SOURCE_AUTO_REFRESH_STATE.autoRefreshEnabled,
  }
}

function normalizeAutoDailyBriefingState(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_AUTO_DAILY_BRIEFING_STATE }
  }

  const status = AUTO_DAILY_BRIEFING_STATUSES.has(value.lastAutoDailyBriefingStatus)
    ? value.lastAutoDailyBriefingStatus
    : DEFAULT_AUTO_DAILY_BRIEFING_STATE.lastAutoDailyBriefingStatus

  return {
    version: AUTO_DAILY_BRIEFING_VERSION,
    autoDailyBriefingEnabled:
      typeof value.autoDailyBriefingEnabled === 'boolean'
        ? value.autoDailyBriefingEnabled
        : DEFAULT_AUTO_DAILY_BRIEFING_STATE.autoDailyBriefingEnabled,
    lastAutoDailyBriefingDate: normalizeLocalDateKey(value.lastAutoDailyBriefingDate),
    lastAutoDailyBriefingAttemptAt: normalizeIsoTimestamp(value.lastAutoDailyBriefingAttemptAt),
    lastAutoDailyBriefingStatus: status,
  }
}

function normalizeSourceSnapshotCache(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_SOURCE_SNAPSHOT_CACHE }
  }

  const requestedInvalidation =
    value.invalidated === true
      ? String(value.invalidationReason || 'Source snapshot cache was previously invalidated.')
      : ''

  if (value.version !== SOURCE_SNAPSHOT_CACHE_VERSION) {
    return {
      ...DEFAULT_SOURCE_SNAPSHOT_CACHE,
      invalidated: true,
      invalidationReason: 'Source snapshot cache version changed; old cached source shapes were discarded.',
    }
  }

  const snapshots =
    value.snapshots && typeof value.snapshots === 'object' && !Array.isArray(value.snapshots)
      ? value.snapshots
      : {}

  const normalizedSnapshots = {}

  for (const [key, snapshot] of Object.entries(snapshots)) {
    if (!SOURCE_SNAPSHOT_CACHE_KEYS.has(key)) {
      return {
        ...DEFAULT_SOURCE_SNAPSHOT_CACHE,
        invalidated: true,
        invalidationReason: `Source snapshot cache included unknown source key "${key}".`,
      }
    }

    if (!isValidSourceSnapshotForCache(key, snapshot)) {
      return {
        ...DEFAULT_SOURCE_SNAPSHOT_CACHE,
        invalidated: true,
        invalidationReason: `Source snapshot cache had an invalid ${key} snapshot shape.`,
      }
    }

    normalizedSnapshots[key] = snapshot
  }

  return {
    version: SOURCE_SNAPSHOT_CACHE_VERSION,
    cachedAt: normalizeIsoTimestamp(value.cachedAt),
    snapshots: normalizedSnapshots,
    invalidated: Boolean(requestedInvalidation),
    invalidationReason: requestedInvalidation,
  }
}

function normalizeAiInsightCache(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_AI_INSIGHT_CACHE }
  }

  const status = ['idle', 'loading', 'cached', 'updated', 'error'].includes(value.status)
    ? value.status
    : DEFAULT_AI_INSIGHT_CACHE.status

  return {
    version: 1,
    status,
    semanticHash: typeof value.semanticHash === 'string' ? value.semanticHash : '',
    previousSemanticHash:
      typeof value.previousSemanticHash === 'string' ? value.previousSemanticHash : '',
    localDate: /^\d{4}-\d{2}-\d{2}$/.test(String(value.localDate ?? '')) ? value.localDate : '',
    lastDailyAllRefreshAiRunLocalDate: normalizeLocalDateKey(value.lastDailyAllRefreshAiRunLocalDate) || null,
    inputSummary:
      value.inputSummary && typeof value.inputSummary === 'object' && !Array.isArray(value.inputSummary)
        ? value.inputSummary
        : null,
    generatedAt: normalizeIsoTimestamp(value.generatedAt),
    lastAiAttemptedAt: normalizeIsoTimestamp(value.lastAiAttemptedAt),
    lastAiEndpointCompletedAt: normalizeIsoTimestamp(value.lastAiEndpointCompletedAt),
    lastAiValidOutputAt: normalizeIsoTimestamp(value.lastAiValidOutputAt),
    lastAiMergedAt: normalizeIsoTimestamp(value.lastAiMergedAt),
    lastAiRenderedAt: normalizeIsoTimestamp(value.lastAiRenderedAt),
    lastAiSuccessfulRefreshAt: normalizeIsoTimestamp(value.lastAiSuccessfulRefreshAt),
    refreshReason: typeof value.refreshReason === 'string' ? value.refreshReason.slice(0, 160) : '',
    output:
      value.output && typeof value.output === 'object' && !Array.isArray(value.output)
        ? value.output
        : null,
    lastError: typeof value.lastError === 'string' ? value.lastError.slice(0, 220) : '',
  }
}

function normalizeCardHistory(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_CARD_HISTORY }
  }

  const rawEntities =
    value.entities && typeof value.entities === 'object' && !Array.isArray(value.entities)
      ? value.entities
      : {}
  const entities = Object.entries(rawEntities).reduce((normalizedEntities, [cardId, entity]) => {
    if (!entity || typeof entity !== 'object' || Array.isArray(entity)) {
      return normalizedEntities
    }

    const normalizedCardId = typeof entity.cardId === 'string' && entity.cardId
      ? entity.cardId
      : String(cardId ?? '').trim()

    if (!normalizedCardId) {
      return normalizedEntities
    }

    normalizedEntities[normalizedCardId] = {
      cardId: normalizedCardId,
      entityType: typeof entity.entityType === 'string' ? entity.entityType.slice(0, 80) : '',
      title: typeof entity.title === 'string' ? entity.title.slice(0, 160) : '',
      firstSeenAt: normalizeIsoTimestamp(entity.firstSeenAt) ?? new Date().toISOString(),
      lastSeenAt: normalizeIsoTimestamp(entity.lastSeenAt) ?? new Date().toISOString(),
      timesSeen: Math.max(0, Math.round(Number(entity.timesSeen) || 0)),
      daysActive: Math.max(0, Math.round(Number(entity.daysActive) || 0)),
      seenDateKeys: Array.isArray(entity.seenDateKeys)
        ? entity.seenDateKeys.filter((dateKey) => /^\d{4}-\d{2}-\d{2}$/.test(String(dateKey))).slice(-21)
        : [],
      lastSection: typeof entity.lastSection === 'string' ? entity.lastSection.slice(0, 40) : '',
      previousSections: Array.isArray(entity.previousSections)
        ? entity.previousSections.map((section) => String(section).slice(0, 40)).filter(Boolean).slice(-6)
        : [],
      lastStatus: typeof entity.lastStatus === 'string' ? entity.lastStatus.slice(0, 120) : '',
      statusChanges: Math.max(0, Math.round(Number(entity.statusChanges) || 0)),
      lastProgress: typeof entity.lastProgress === 'string' ? entity.lastProgress.slice(0, 120) : '',
      lastProgressChangeAt: normalizeIsoTimestamp(entity.lastProgressChangeAt),
      lastSnoozedAt: normalizeIsoTimestamp(entity.lastSnoozedAt),
      timesSnoozed: Math.max(0, Math.round(Number(entity.timesSnoozed) || 0)),
      lastDismissedAt: normalizeIsoTimestamp(entity.lastDismissedAt),
      timesDismissed: Math.max(0, Math.round(Number(entity.timesDismissed) || 0)),
      lastCompletedAt: normalizeIsoTimestamp(entity.lastCompletedAt),
    }

    return normalizedEntities
  }, {})

  return {
    version: 1,
    updatedAt: normalizeIsoTimestamp(value.updatedAt),
    entities,
  }
}

function isValidSourceSnapshotForCache(key, snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return false
  }

  if (typeof snapshot.mode !== 'string' || !SOURCE_SNAPSHOT_MODES.has(snapshot.mode)) {
    return false
  }

  if (key === 'todoist') {
    return Array.isArray(snapshot.tasks)
  }

  if (key === 'googleSheets') {
    return Boolean(snapshot.tabs && typeof snapshot.tabs === 'object' && !Array.isArray(snapshot.tabs))
  }

  if (key === 'googleCalendar') {
    return Array.isArray(snapshot.events)
  }

  if (key === 'brownEvents') {
    return Array.isArray(snapshot.events)
  }

  if (key === 'brownDining') {
    return Array.isArray(snapshot.meals)
  }

  if (key === 'whoop') {
    return typeof snapshot.configured === 'boolean' && typeof snapshot.connected === 'boolean'
  }

  return false
}

function removeJson(key) {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.removeItem(key)
  } catch {
    // Ignore storage write failures in the demo and keep the UI responsive.
  }
}

function normalizeAiUsageSettings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return DEFAULT_AI_USAGE_SETTINGS
  }

  return {
    aiEnabled:
      typeof value.aiEnabled === 'boolean'
        ? value.aiEnabled
        : DEFAULT_AI_USAGE_SETTINGS.aiEnabled,
    model:
      typeof value.model === 'string'
        ? value.model.trim()
        : DEFAULT_AI_USAGE_SETTINGS.model,
    maxAiRefreshesPerDay:
      Number.isFinite(value.maxAiRefreshesPerDay) && value.maxAiRefreshesPerDay >= 0
        ? value.maxAiRefreshesPerDay
        : Number.isFinite(value.briefingDailyLimit) && value.briefingDailyLimit >= 0
          ? value.briefingDailyLimit
          : DEFAULT_AI_USAGE_SETTINGS.maxAiRefreshesPerDay,
    aiCacheMinutes:
      Number.isFinite(value.aiCacheMinutes) && value.aiCacheMinutes >= 0
        ? value.aiCacheMinutes
        : DEFAULT_AI_USAGE_SETTINGS.aiCacheMinutes,
    briefingDailyLimit:
      value.briefingDailyLimit === null || value.briefingDailyLimit === false
        ? DEFAULT_AI_USAGE_SETTINGS.briefingDailyLimit
        : Number.isFinite(value.briefingDailyLimit) && value.briefingDailyLimit >= 0
          ? value.briefingDailyLimit
          : DEFAULT_AI_USAGE_SETTINGS.briefingDailyLimit,
    briefingCooldownMinutes:
      Number.isFinite(value.briefingCooldownMinutes) && value.briefingCooldownMinutes >= 0
        ? value.briefingCooldownMinutes
        : DEFAULT_AI_USAGE_SETTINGS.briefingCooldownMinutes,
    weekForecastCooldownMinutes:
      Number.isFinite(value.weekForecastCooldownMinutes) && value.weekForecastCooldownMinutes >= 0
        ? value.weekForecastCooldownMinutes
        : DEFAULT_AI_USAGE_SETTINGS.weekForecastCooldownMinutes,
    maxWeekForecastsPerDay:
      Number.isFinite(value.maxWeekForecastsPerDay) && value.maxWeekForecastsPerDay >= 0
        ? value.maxWeekForecastsPerDay
        : DEFAULT_AI_USAGE_SETTINGS.maxWeekForecastsPerDay,
    directQuestionCooldownMinutes:
      Number.isFinite(value.directQuestionCooldownMinutes) && value.directQuestionCooldownMinutes >= 0
        ? value.directQuestionCooldownMinutes
        : DEFAULT_AI_USAGE_SETTINGS.directQuestionCooldownMinutes,
    maxWebResearchCallsPerDay:
      Number.isFinite(value.maxWebResearchCallsPerDay) && value.maxWebResearchCallsPerDay >= 0
        ? value.maxWebResearchCallsPerDay
        : DEFAULT_AI_USAGE_SETTINGS.maxWebResearchCallsPerDay,
    maxDirectQuestionsPerDay:
      Number.isFinite(value.maxDirectQuestionsPerDay) && value.maxDirectQuestionsPerDay >= 0
        ? value.maxDirectQuestionsPerDay
        : DEFAULT_AI_USAGE_SETTINGS.maxDirectQuestionsPerDay,
    modelPreference:
      typeof value.modelPreference === 'string' && value.modelPreference.trim()
        ? value.modelPreference
        : DEFAULT_AI_USAGE_SETTINGS.modelPreference,
    reasoningLevel:
      typeof value.reasoningLevel === 'string' && value.reasoningLevel.trim()
        ? value.reasoningLevel
        : DEFAULT_AI_USAGE_SETTINGS.reasoningLevel,
    autoRefreshEnabled:
      typeof value.autoRefreshEnabled === 'boolean'
        ? value.autoRefreshEnabled
        : DEFAULT_AI_USAGE_SETTINGS.autoRefreshEnabled,
  }
}

function createDefaultAiUsageCounters(dateKey) {
  return {
    dateKey,
    briefingRefreshesToday: 0,
    weekForecastsToday: 0,
    directQuestionsToday: 0,
    webResearchCallsUsedToday: 0,
    lastBriefingRefreshAt: null,
    lastWeekForecastAt: null,
    lastDirectQuestionAt: null,
  }
}

function normalizeAiUsageCounters(dateKey, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.dateKey !== dateKey) {
    return createDefaultAiUsageCounters(dateKey)
  }

  const legacyRefreshes =
    Number.isFinite(value.aiRefreshesUsedToday) && value.aiRefreshesUsedToday >= 0
      ? value.aiRefreshesUsedToday
      : 0
  const briefingRefreshesToday =
    Number.isFinite(value.briefingRefreshesToday) && value.briefingRefreshesToday >= 0
      ? value.briefingRefreshesToday
      : legacyRefreshes
  const directQuestionsToday =
    Number.isFinite(value.directQuestionsToday) && value.directQuestionsToday >= 0
      ? value.directQuestionsToday
      : 0
  const weekForecastsToday =
    Number.isFinite(value.weekForecastsToday) && value.weekForecastsToday >= 0
      ? value.weekForecastsToday
      : 0
  const lastBriefingRefreshAt =
    typeof value.lastBriefingRefreshAt === 'string' && value.lastBriefingRefreshAt
      ? value.lastBriefingRefreshAt
      : typeof value.lastAiRefreshAt === 'string' && value.lastAiRefreshAt
        ? value.lastAiRefreshAt
        : null
  const lastDirectQuestionAt =
    typeof value.lastDirectQuestionAt === 'string' && value.lastDirectQuestionAt
      ? value.lastDirectQuestionAt
      : null
  const lastWeekForecastAt =
    typeof value.lastWeekForecastAt === 'string' && value.lastWeekForecastAt
      ? value.lastWeekForecastAt
      : null

  return {
    dateKey,
    briefingRefreshesToday,
    weekForecastsToday,
    directQuestionsToday,
    aiRefreshesUsedToday: briefingRefreshesToday + directQuestionsToday + weekForecastsToday,
    webResearchCallsUsedToday:
      Number.isFinite(value.webResearchCallsUsedToday) && value.webResearchCallsUsedToday >= 0
        ? value.webResearchCallsUsedToday
        : 0,
    lastBriefingRefreshAt,
    lastWeekForecastAt,
    lastDirectQuestionAt,
    lastAiRefreshAt: lastDirectQuestionAt ?? lastWeekForecastAt ?? lastBriefingRefreshAt,
  }
}

function truncatePrompt(promptText, maxLength = 56) {
  if (promptText.length <= maxLength) {
    return promptText
  }

  return `${promptText.slice(0, maxLength - 3).trimEnd()}...`
}

function inferPromptDecisionLabel(promptText) {
  const normalizedPrompt = promptText.toLowerCase()

  if (/(what should i work on|what to work on|what should i do|do next|next)/.test(normalizedPrompt)) {
    return 'Next best action'
  }

  if (/(risk|urgent|deadline|overdue|at risk)/.test(normalizedPrompt)) {
    return 'At risk'
  }

  if (/(schedule|calendar|time|block|when)/.test(normalizedPrompt)) {
    return 'Plan around this'
  }

  if (/(food|dining|lunch|dinner|eat)/.test(normalizedPrompt)) {
    return 'Food pick'
  }

  if (/(focus|study|deep work|workout|health)/.test(normalizedPrompt)) {
    return 'Focus check'
  }

  return 'Insight'
}

function inferPromptCategory(promptText) {
  const normalizedPrompt = promptText.toLowerCase()

  if (/(athletic|athletics|sport|sports|game|match|event|go to|attend)/.test(normalizedPrompt)) {
    return 'Campus'
  }

  if (/(food|dining|lunch|dinner|eat|meal)/.test(normalizedPrompt)) {
    return 'Food'
  }

  if (/(schedule|calendar|time|block|when)/.test(normalizedPrompt)) {
    return 'Calendar'
  }

  if (/(study|review|assignment|class|course|exam|quiz|homework)/.test(normalizedPrompt)) {
    return 'School'
  }

  if (/(project|work on|do next|next step)/.test(normalizedPrompt)) {
    return 'Projects'
  }

  return 'AI'
}

function normalizePromptResponseCard(suggestion) {
  if (isLegacyFakePromptCard(suggestion)) {
    return null
  }

  const promptText = normalizePromptText(suggestion.promptText || '')
  const fallbackPromptText = normalizePromptText(suggestion.detail || suggestion.details || '')
  const effectivePromptText = promptText || fallbackPromptText
  const promptIntent = inferPromptIntent(effectivePromptText, suggestion)
  const decisionLabel =
    suggestion.decisionLabel || suggestion.label || inferPromptDecisionLabel(effectivePromptText)
  const rawDetails = suggestion.details ?? suggestion.detail
  const rawAction = suggestion.recommendedAction ?? suggestion.action ?? suggestion.actionLabel
  const summaryBullets = normalizeBulletList([suggestion.summaryBullets, suggestion.shortBullets].filter(Boolean), 2, 140)
  const detailsBullets = normalizeBulletList(
    [suggestion.detailsBullets, suggestion.detailBullets, Array.isArray(rawDetails) ? rawDetails : null].filter(Boolean),
    4,
    180,
  )
  const whyBullets = normalizeBulletList(
    [suggestion.whyBullets, suggestion.reasonBullets, Array.isArray(suggestion.why) ? suggestion.why : null].filter(Boolean),
    2,
    180,
  )
  const actionBullets = normalizeBulletList(
    [
      suggestion.actionBullets,
      suggestion.actions,
      suggestion.recommendedActions,
      Array.isArray(suggestion.recommendedAction) ? suggestion.recommendedAction : null,
      Array.isArray(suggestion.action) ? suggestion.action : null,
      Array.isArray(suggestion.actionLabel) ? suggestion.actionLabel : null,
    ].filter(Boolean),
    3,
    180,
  )
  const details =
    normalizeCardText(rawDetails, '', 1600) ||
    detailsBullets.join('\n') ||
    (effectivePromptText
      ? `Northline kept this prompt response available locally: ${effectivePromptText}`
      : 'Northline kept this prompt response available locally.')
  const short =
    normalizeCardText(suggestion.short ?? suggestion.summary, '', 320) ||
    summaryBullets[0] ||
    'An Ask Northline response is ready.'
  const recommendedAction =
    normalizeCardText(rawAction, '', 320) ||
    actionBullets[0] ||
    (effectivePromptText
      ? 'Use this as a starting point, then ask Northline again with more context if needed.'
      : 'Review this insight.')
  const why =
    normalizeCardText(suggestion.why ?? suggestion.reason, '', 800) ||
    whyBullets.join('\n')
  const createdAt = suggestion.createdAt ?? new Date().toISOString()
  const issueKey = suggestion.issueKey && String(suggestion.issueKey).startsWith('prompt:')
    ? suggestion.issueKey
    : buildPromptIssueKey(promptIntent, effectivePromptText)

  return {
    ...suggestion,
    id: suggestion.id,
    category:
      suggestion.category ?? inferPromptCategory(effectivePromptText),
    decisionLabel,
    title:
      !suggestion.title
        ? `Ask Northline: ${truncatePrompt(effectivePromptText || 'Prompt response')}`
        : suggestion.title,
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
    urgency: typeof suggestion.urgency === 'number' ? Math.min(5, Math.max(1, suggestion.urgency)) : 3,
    source: 'Ask Northline',
    sourcesUsed: Array.isArray(suggestion.sourcesUsed) ? suggestion.sourcesUsed : ['User prompt'],
    sourceStatus:
      suggestion.sourceStatus === 'Local prompt submission' || !suggestion.sourceStatus
        ? 'Saved Ask Northline response'
        : suggestion.sourceStatus,
    estimatedTime: suggestion.estimatedTime ?? null,
    dueDate: suggestion.dueDate ?? null,
    detailSections: Array.isArray(suggestion.detailSections) ? suggestion.detailSections : [],
    actionLabel: suggestion.actionLabel ?? recommendedAction,
    createdAt,
    isUserGenerated: suggestion.isUserGenerated ?? true,
    promptIntent,
    promptText: effectivePromptText,
    issueKey,
    integrationMode: suggestion.integrationMode ?? 'mock',
  }
}

export function cleanupPromptResponses(suggestions, now = new Date()) {
  if (!Array.isArray(suggestions)) {
    return []
  }

  const newestByIssueKey = new Map()

  suggestions
    .map(normalizePromptResponseCard)
    .filter(Boolean)
    .filter((suggestion) => !isExpiredPromptResponse(suggestion, now))
    .forEach((suggestion) => {
      const issueKey = suggestion.issueKey || buildPromptIssueKey(suggestion.promptIntent, suggestion.promptText)
      const current = newestByIssueKey.get(issueKey)
      const suggestionTime = parseStoredDate(suggestion.createdAt)?.getTime() ?? 0
      const currentTime = parseStoredDate(current?.createdAt)?.getTime() ?? -1

      if (!current || suggestionTime >= currentTime) {
        newestByIssueKey.set(issueKey, {
          ...suggestion,
          issueKey,
        })
      }
    })

  return [...newestByIssueKey.values()]
    .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt))
    .slice(0, MAX_PROMPT_RESPONSES)
}

export function upsertPromptResponse(suggestions, suggestion, now = new Date()) {
  return cleanupPromptResponses([suggestion, ...(Array.isArray(suggestions) ? suggestions : [])], now)
}

export const APP_LOCAL_TIMEZONE = 'America/New_York'

export function getDateKey(date = new Date(), timeZone = APP_LOCAL_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const partValue = (type) => parts.find((part) => part.type === type)?.value ?? ''

  return [partValue('year'), partValue('month'), partValue('day')].filter(Boolean).join('-')
}

export function loadSourceAutoRefreshState() {
  const normalizedState = normalizeSourceAutoRefreshState(
    loadJson(STORAGE_KEYS.sourceAutoRefresh, null),
  )
  saveJson(STORAGE_KEYS.sourceAutoRefresh, normalizedState)
  return normalizedState
}

export function saveSourceAutoRefreshState(state) {
  const normalizedState = normalizeSourceAutoRefreshState(state)
  saveJson(STORAGE_KEYS.sourceAutoRefresh, normalizedState)
  return normalizedState
}

export function loadAutoDailyBriefingState() {
  const normalizedState = normalizeAutoDailyBriefingState(
    loadJson(STORAGE_KEYS.autoDailyBriefing, null),
  )
  saveJson(STORAGE_KEYS.autoDailyBriefing, normalizedState)
  return normalizedState
}

export function saveAutoDailyBriefingState(state) {
  const normalizedState = normalizeAutoDailyBriefingState(state)
  saveJson(STORAGE_KEYS.autoDailyBriefing, normalizedState)
  return normalizedState
}

export function loadSourceSnapshotCache() {
  const normalizedCache = normalizeSourceSnapshotCache(loadJson(STORAGE_KEYS.sourceSnapshots, null))

  if (normalizedCache.invalidated) {
    saveJson(STORAGE_KEYS.sourceSnapshots, normalizedCache)
  }

  return normalizedCache
}

export function saveSourceSnapshotCache(cache) {
  const normalizedCache = normalizeSourceSnapshotCache(cache)
  saveJson(STORAGE_KEYS.sourceSnapshots, normalizedCache)
  return normalizedCache
}

export function loadAiInsightCache() {
  const normalizedCache = normalizeAiInsightCache(loadJson(STORAGE_KEYS.aiInsightCache, null))
  saveJson(STORAGE_KEYS.aiInsightCache, normalizedCache)
  return normalizedCache
}

export function saveAiInsightCache(cache) {
  const normalizedCache = normalizeAiInsightCache(cache)
  saveJson(STORAGE_KEYS.aiInsightCache, normalizedCache)
  return normalizedCache
}

export function loadCardHistory() {
  const normalizedHistory = normalizeCardHistory(loadJson(STORAGE_KEYS.cardHistory, null))
  saveJson(STORAGE_KEYS.cardHistory, normalizedHistory)
  return normalizedHistory
}

export function saveCardHistory(history) {
  const normalizedHistory = normalizeCardHistory(history)
  saveJson(STORAGE_KEYS.cardHistory, normalizedHistory)
  return normalizedHistory
}

export function loadAiUsageSettings() {
  const normalizedSettings = normalizeAiUsageSettings(
    loadJson(STORAGE_KEYS.aiUsageSettings, null),
  )
  saveJson(STORAGE_KEYS.aiUsageSettings, normalizedSettings)
  return normalizedSettings
}

export function loadAiRunTelemetry() {
  const normalizedTelemetry = normalizeAiRunTelemetry(loadJson(STORAGE_KEYS.aiRunTelemetry, null))
  saveJson(STORAGE_KEYS.aiRunTelemetry, normalizedTelemetry)
  return normalizedTelemetry
}

export function saveAiRunTelemetry(telemetry) {
  const normalizedTelemetry = normalizeAiRunTelemetry(telemetry)
  saveJson(STORAGE_KEYS.aiRunTelemetry, normalizedTelemetry)
  return normalizedTelemetry
}

export function appendAiRunTelemetryEvent(telemetry, event) {
  return normalizeAiRunTelemetry({
    events: [
      normalizeAiRunTelemetryEvent(event),
      ...(Array.isArray(telemetry?.events) ? telemetry.events : []),
    ],
  })
}

export function loadAiUsageCounters(dateKey) {
  return normalizeAiUsageCounters(dateKey, loadJson(STORAGE_KEYS.aiUsageCounters, null))
}

export function saveAiUsageCounters(counters) {
  if (!counters?.dateKey) {
    return
  }

  saveJson(
    STORAGE_KEYS.aiUsageCounters,
    normalizeAiUsageCounters(counters.dateKey, counters),
  )
}

export function resetAiUsageCounters(dateKey) {
  const counters = createDefaultAiUsageCounters(dateKey)
  saveAiUsageCounters(counters)
  return counters
}

export function loadDismissedSuggestionIds(dateKey) {
  return loadDismissedSuggestionState(dateKey).sourceIds
}

export function saveDismissedSuggestionIds(dateKey, ids) {
  const currentState = loadDismissedSuggestionState(dateKey)
  saveDismissedSuggestionState({
    ...currentState,
    sourceIds: Array.isArray(ids) ? ids : [],
  })
}

export function loadDismissedSuggestionState(dateKey) {
  return normalizeDismissedSuggestionState(
    dateKey,
    loadJson(STORAGE_KEYS.dismissedSuggestions, null),
  )
}

export function saveDismissedSuggestionState(state) {
  if (!state?.dateKey) {
    return
  }

  saveJson(STORAGE_KEYS.dismissedSuggestions, normalizeDismissedSuggestionState(state.dateKey, state))
}

export function loadFocusSessionsByDate() {
  const storedValue = loadJson(STORAGE_KEYS.focusSessions, {})

  if (!storedValue || typeof storedValue !== 'object' || Array.isArray(storedValue)) {
    return {}
  }

  return Object.entries(storedValue).reduce((sessionsByDate, [dateKey, sessions]) => {
    const normalizedSessions = Array.isArray(sessions)
      ? sessions.map(normalizeFocusSession).filter(Boolean)
      : []

    if (normalizedSessions.length) {
      sessionsByDate[dateKey] = normalizedSessions
    }

    return sessionsByDate
  }, {})
}

function normalizeFocusSession(session) {
  if (!session || typeof session !== 'object' || Array.isArray(session)) {
    return null
  }

  if (
    session.isMock ||
    session.mock ||
    String(session.id ?? '').startsWith('mock-') ||
    String(session.source ?? '').toLowerCase() === 'mock'
  ) {
    return null
  }

  const minutes = Number(session.minutes)
  const targetMinutes = Number(session.targetMinutes ?? session.minutes)
  const completedAt = typeof session.completedAt === 'string' ? session.completedAt : ''

  if (
    !Number.isFinite(minutes) ||
    minutes <= 0 ||
    !completedAt ||
    Number.isNaN(new Date(completedAt).getTime())
  ) {
    return null
  }

  return {
    id:
      typeof session.id === 'string' && session.id
        ? session.id
        : `focus-${new Date(completedAt).getTime()}`,
    minutes: Math.round(minutes),
    targetMinutes:
      Number.isFinite(targetMinutes) && targetMinutes > 0
        ? Math.round(targetMinutes)
        : Math.round(minutes),
    category: typeof session.category === 'string' && session.category
      ? session.category
      : 'Focus',
    label: typeof session.label === 'string' ? session.label.slice(0, 120) : '',
    completedAt,
  }
}

export function loadFocusGoal(defaultValue) {
  const storedValue = loadJson(STORAGE_KEYS.focusGoal, null)

  if (Number.isFinite(storedValue) && storedValue > 0) {
    return Math.round(storedValue)
  }

  return defaultValue
}

export function saveFocusGoal(goalMinutes) {
  if (!Number.isFinite(goalMinutes) || goalMinutes <= 0) {
    return
  }

  saveJson(STORAGE_KEYS.focusGoal, Math.round(goalMinutes))
}

export function saveFocusSessionsByDate(sessionsByDate) {
  saveJson(STORAGE_KEYS.focusSessions, sessionsByDate)
}

function normalizeActiveFocusSession(session, now = new Date()) {
  if (!session || typeof session !== 'object' || Array.isArray(session)) {
    return null
  }

  const isIndefinite =
    session.isIndefinite === true ||
    session.durationSeconds === null ||
    session.durationMinutes === null
  const durationSecondsValue = Number.isFinite(Number(session.durationSeconds))
    ? Number(session.durationSeconds)
    : Number(session.durationMinutes) * 60
  const durationSeconds = isIndefinite ? null : Math.round(durationSecondsValue)

  if (
    !isIndefinite &&
    (!Number.isFinite(durationSeconds) ||
      durationSeconds < 60 ||
      durationSeconds > MAX_ACTIVE_FOCUS_DURATION_SECONDS)
  ) {
    return null
  }

  const isRunning = session.isRunning === true
  const rawElapsedBeforePauseSeconds = Math.max(
    0,
    Math.floor(Number(session.elapsedBeforePauseSeconds ?? 0)),
  )
  const elapsedBeforePauseSeconds = isIndefinite
    ? rawElapsedBeforePauseSeconds
    : Math.min(durationSeconds, rawElapsedBeforePauseSeconds)
  const isPaused =
    !isRunning &&
    (session.isPaused === true || elapsedBeforePauseSeconds > 0) &&
    (isIndefinite || elapsedBeforePauseSeconds < durationSeconds)

  if (!isRunning && !isPaused) {
    return null
  }

  const startedAtDate = parseStoredDate(session.startedAt)
  const pausedAtDate = parseStoredDate(session.pausedAt)
  const sessionStartedAtDate =
    parseStoredDate(session.sessionStartedAt) ?? startedAtDate ?? pausedAtDate
  const referenceDate = isRunning ? startedAtDate : pausedAtDate ?? startedAtDate

  if (!referenceDate || !sessionStartedAtDate) {
    return null
  }

  const dateKey =
    typeof session.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(session.dateKey)
      ? session.dateKey
      : getDateKey(sessionStartedAtDate)
  const isPreviousDay = dateKey !== getDateKey(now)

  if (isPreviousDay) {
    const ageMs = now.getTime() - referenceDate.getTime()
    const elapsedMs = isRunning && startedAtDate
      ? elapsedBeforePauseSeconds * 1000 + Math.max(0, now.getTime() - startedAtDate.getTime())
      : elapsedBeforePauseSeconds * 1000
    const overDurationMs = isIndefinite ? 0 : elapsedMs - durationSeconds * 1000

    if (
      ageMs > ACTIVE_FOCUS_STALE_MS ||
      (ageMs > ACTIVE_FOCUS_COMPLETION_GRACE_MS && !isRunning) ||
      overDurationMs > ACTIVE_FOCUS_COMPLETION_GRACE_MS
    ) {
      return null
    }
  }

  const goalMinutes = Number(session.goalMinutes)
  const updatedAtDate = parseStoredDate(session.updatedAt)

  return {
    version: ACTIVE_FOCUS_SESSION_VERSION,
    sessionId:
      typeof session.sessionId === 'string' && session.sessionId
        ? session.sessionId
        : `focus-active-${sessionStartedAtDate.getTime()}`,
    isRunning,
    isPaused,
    isIndefinite,
    startedAt: startedAtDate ? startedAtDate.toISOString() : referenceDate.toISOString(),
    pausedAt: pausedAtDate ? pausedAtDate.toISOString() : null,
    sessionStartedAt: sessionStartedAtDate.toISOString(),
    durationMinutes: isIndefinite ? null : Math.round(durationSeconds / 60),
    durationSeconds,
    elapsedBeforePauseSeconds,
    category:
      typeof session.category === 'string' && session.category
        ? session.category
        : 'Focus',
    label: typeof session.label === 'string' ? session.label.slice(0, 120) : '',
    goalMinutes:
      Number.isFinite(goalMinutes) && goalMinutes > 0
        ? Math.round(goalMinutes)
        : null,
    dateKey,
    updatedAt: updatedAtDate ? updatedAtDate.toISOString() : now.toISOString(),
  }
}

export function loadActiveFocusSession(now = new Date()) {
  const storedValue = loadJson(STORAGE_KEYS.activeFocusSession, null)
  const normalizedSession = normalizeActiveFocusSession(storedValue, now)

  if (storedValue && !normalizedSession) {
    clearActiveFocusSession()
  }

  return normalizedSession
}

export function saveActiveFocusSession(session) {
  const normalizedSession = normalizeActiveFocusSession(session)

  if (!normalizedSession) {
    clearActiveFocusSession()
    return
  }

  saveJson(STORAGE_KEYS.activeFocusSession, normalizedSession)
}

export function clearActiveFocusSession() {
  removeJson(STORAGE_KEYS.activeFocusSession)
}

export function loadPromptSuggestions() {
  return cleanupPromptResponses(loadJson(STORAGE_KEYS.promptSuggestions, []))
}

export function savePromptSuggestions(suggestions) {
  saveJson(STORAGE_KEYS.promptSuggestions, cleanupPromptResponses(suggestions))
}

export function loadAiBriefing() {
  return normalizeStoredAiBriefing(loadJson(STORAGE_KEYS.aiBriefing, null))
}

export function saveAiBriefing(briefing) {
  saveJson(STORAGE_KEYS.aiBriefing, normalizeStoredAiBriefing(briefing))
}

export function loadWeatherCache() {
  const storedValue = loadJson(STORAGE_KEYS.weatherCache, null)

  if (!storedValue || typeof storedValue !== 'object' || !storedValue.weather) {
    return null
  }

  return storedValue
}

export function saveWeatherCache(value) {
  saveJson(STORAGE_KEYS.weatherCache, value)
}

export function createPromptSuggestion(promptText) {
  const createdAt = new Date().toISOString()
  const trimmedPrompt = promptText.trim()
  const decisionLabel = inferPromptDecisionLabel(trimmedPrompt)
  const promptIntent = inferPromptIntent(trimmedPrompt)

  return {
    id: `prompt-${Date.now()}`,
    category: inferPromptCategory(trimmedPrompt),
    decisionLabel,
    tone: 'Local fallback',
    urgency: 3,
    title:
      decisionLabel === 'Next best action'
        ? 'Ask Northline fallback'
        : `Ask Northline: ${truncatePrompt(trimmedPrompt || 'Prompt response')}`,
    short:
      'Northline could not reach the backend, so it kept a local fallback insight instead of adding source evidence.',
    summary:
      'Northline could not reach the backend, so it kept a local fallback insight instead of adding source evidence.',
    details:
      trimmedPrompt
        ? `Backend AI was unavailable for this prompt: "${trimmedPrompt}". Use this saved card as a reminder to retry Ask Northline when the backend is back online.`
        : 'Backend AI was unavailable. Use this saved card as a reminder to retry Ask Northline when the backend is back online.',
    detail:
      trimmedPrompt
        ? `Backend AI was unavailable for this prompt: "${trimmedPrompt}". Use this saved card as a reminder to retry Ask Northline when the backend is back online.`
        : 'Backend AI was unavailable. Use this saved card as a reminder to retry Ask Northline when the backend is back online.',
    why:
      'The composer could not complete a backend request, and prompt responses belong in Insights rather than the source-evidence feed.',
    recommendedAction: 'Retry Ask Northline after the backend is available.',
    summaryBullets: [
      'Backend AI was unavailable.',
      'This stays in Insights, not All.',
    ],
    whyBullets: [
      'Prompt responses belong in Insights rather than source evidence.',
    ],
    actionBullets: [
      'Retry Ask Northline after the backend is available.',
    ],
    bullets: [
      'Stored locally after a failed backend request',
      'Appears in Insights, not the source-evidence feed',
      'Can be dismissed today and returns tomorrow if still saved',
    ],
    actionLabel: 'Retry Ask Northline',
    source: 'Ask Northline',
    sourcesUsed: ['User prompt'],
    sourceStatus: 'Local fallback response',
    estimatedTime: null,
    dueDate: null,
    promptText: trimmedPrompt,
    promptIntent,
    createdAt,
    issueKey: buildPromptIssueKey(promptIntent, trimmedPrompt || createdAt),
    isUserGenerated: true,
  }
}
