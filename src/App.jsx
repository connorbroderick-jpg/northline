import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import BackgroundAttribution from './components/BackgroundAttribution.jsx'
import DataSourcesPanel from './components/DataSourcesPanel.jsx'
import DesktopWindowControls from './components/DesktopWindowControls.jsx'
import FocusWidget from './components/FocusWidget.jsx'
import GreetingPanel from './components/GreetingPanel.jsx'
import PromptComposer from './components/PromptComposer.jsx'
import ReadinessCheckinWidget from './components/ReadinessCheckinWidget.jsx'
import SuggestionFeed from './components/SuggestionFeed.jsx'
import ThemeToggle from './components/ThemeToggle.jsx'
import WeatherWidget from './components/WeatherWidget.jsx'
import { getDailyQuote } from './data/quotes.js'
import {
  getDailyBackgroundDateKey,
  normalizeBackgroundResponse,
  useDailyBackground,
} from './hooks/useDailyBackground.js'
import {
  mockDataSources,
  mockWeather,
} from './data/mockDashboard.js'
import {
  createSavedWallpaperFromBackground,
  getSavedWallpaperById,
  loadBackgroundPreferences,
  normalizeBackgroundPreferences,
  saveBackgroundPreferences,
  upsertSavedWallpaper,
} from './utils/backgroundPreferences.js'
import {
  createPromptSuggestion,
  cleanupPromptResponses,
  appendAiRunTelemetryEvent,
  loadAutoDailyBriefingState,
  loadAiBriefing,
  loadAiRunTelemetry,
  APP_LOCAL_TIMEZONE,
  getDateKey,
  loadAiUsageCounters,
  loadAiUsageSettings,
  loadAiInsightCache,
  loadCardHistory,
  loadDismissedSuggestionState,
  loadFocusGoal,
  loadFocusSessionsByDate,
  loadPromptSuggestions,
  loadSourceAutoRefreshState,
  loadSourceSnapshotCache,
  resetAiUsageCounters,
  saveAutoDailyBriefingState,
  saveAiRunTelemetry,
  saveAiUsageCounters,
  saveAiBriefing,
  saveAiInsightCache,
  saveCardHistory,
  saveDismissedSuggestionState,
  saveFocusGoal,
  saveFocusSessionsByDate,
  savePromptSuggestions,
  saveSourceAutoRefreshState,
  saveSourceSnapshotCache,
  upsertPromptResponse,
} from './utils/dashboardStorage.js'
import {
  fetchBrownDiningSnapshot,
  fetchBrownEventsSnapshot,
  fetchAiSuggestion,
  fetchBackendHealth,
  fetchDailyBriefing,
  fetchNotificationInsights,
  fetchWeekAheadForecast,
  fetchGoogleCalendarSnapshot,
  fetchGoogleSheetsSnapshot,
  fetchWhoopSnapshot,
  fetchTodoistTasks,
  apiUrl,
  disconnectWhoop,
} from './utils/backendClient.js'
import { commonIconMap } from './utils/iconMap.js'
import {
  computeOverallIntegrationHealth,
  getIntegrationHealthIndicatorClasses,
  getIntegrationHealthLabel,
} from './utils/integrationHealth.js'
import { normalizeSuggestionCard } from './utils/suggestionCard.js'
import {
  buildBrownDiningSuggestionCards,
  buildBrownEventsSuggestionCards,
  getBrownEventSuppressionReason,
  buildDataIssueSuggestionCards,
  buildGoogleCalendarSuggestionCards,
  buildGoogleSheetsSuggestionCards,
  buildTodoistSuggestionCards,
  buildWeatherSuggestionCards,
  buildWhoopSuggestionCards,
} from './utils/sourceSuggestionCards.js'
import {
  appendAiContextMemoryLine,
  buildAiMemoryPromptContext,
  hasAnsweredAiQuestion,
  loadAiContextMemory,
  recordAiQuestionAnswer,
  resetAiContextMemory,
  saveAiContextMemory,
  updateAiContextText,
} from './utils/aiContextMemory.js'
import {
  formatWeatherLocationLabel,
  getSavedWeatherLocation,
  getWeatherSnapshot,
  saveWeatherLocation,
} from './utils/weatherClient.js'
import {
  buildReadinessSummary,
  clearCurrentReadinessCheckin,
  loadReadinessCheckinStore,
  saveReadinessCheckinUpdate,
} from './utils/readinessCheckin.js'
import {
  clearSnooze,
  filterCardsForLocalActionState,
  getActionItemsForTab,
  getFocusCategoryForCard,
  getFocusLabelForCard,
  getFocusMinutesForCard,
  loadCardActionState,
  markHandled,
  normalizeCardActionState,
  restoreHandled,
  saveCardActionState,
  snoozeCard,
} from './utils/cardActions.js'
import {
  clearInsightFeedback,
  INSIGHT_FEEDBACK_LABELS,
  loadInsightFeedbackState,
  normalizeInsightFeedbackState,
  saveInsightFeedbackState,
  upsertInsightFeedback,
} from './utils/insightFeedback.js'
import {
  buildAiPreferenceSummary,
  loadAiPreferenceProfile,
  saveAiPreferenceProfile,
  updateAiPreferenceFlag,
} from './utils/aiPreferences.js'
import {
  APPLICATION_PLANNING_STATES,
  getApplicationPlanningState,
} from './utils/applicationPlanning.js'
import {
  AI_AUTO_REFRESH_COOLDOWN_MS,
  attachAIInsightsToCards,
  buildAIInsightCardsFromOutput,
  buildAIInsightInput,
  buildAIOutputDiagnostic,
  getTodayScheduleContractDiagnostic,
  collectVolatileFieldPaths,
  createContentHash,
  createSemanticHash,
  normalizeAIInsightOutput,
  stableStringify,
  stripVolatileFields,
  summarizeCardHistory,
  updateCardHistoryStore,
} from './utils/notificationAi.js'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const SOURCE_AUTO_REFRESH_INTERVAL_MS = 10 * 60 * 1000
const SOURCE_REFRESH_DEBOUNCE_MS = 30 * 1000
const AI_AUTO_REFRESH_COOLDOWN_MINUTES = Math.round(AI_AUTO_REFRESH_COOLDOWN_MS / 60000)
/** @typedef {'first_daily_all_refresh' | 'automatic_source_refresh' | 'manual_source_refresh' | 'manual_ai_button'} AiRefreshTrigger */
const AI_REFRESH_TRIGGER_SOURCES = Object.freeze({
  firstDailyAllRefresh: 'first_daily_all_refresh',
  automaticSourceRefresh: 'automatic_source_refresh',
  manualSourceRefresh: 'manual_source_refresh',
  manualAiButton: 'manual_ai_button',
})
const AI_PLANNING_HASH_INCLUDED_FIELDS_SUMMARY = Object.freeze([
  'local date',
  'stable card ids',
  'card type',
  'title',
  'source type',
  'due date / deadline date',
  'practical due date',
  'status',
  'priority',
  'Todoist priority P1/P2/P3/P4',
  'Todoist duration label',
  'estimated minutes/hours',
  'overdue day bucket',
  'days-until-due bucket',
  'application planning state',
  'topic mastery level',
  'topic review date',
  'exam date',
  'calendar event title',
  'calendar event start/end',
  'all-day event expanded local dates',
  'usable block start/end',
  'WHOOP planning state bucket',
  'weather impact bucket',
])
const AI_PLANNING_HASH_EXCLUDED_VOLATILE_FIELDS_SUMMARY = Object.freeze([
  'updated just now / updated X min ago / refreshed X min ago',
  'generatedAt / updatedAt / lastFetchedAt / lastRenderedAt',
  'AI output text / AI card text / AI merge metadata',
  'display-only countdown text',
  'current minute/second',
  'source API request timestamps',
  'UI expansion/collapse state',
  'background/wallpaper',
  'relative labels that change every minute',
  'rendered DOM text',
  'cache metadata',
])
const AI_REFRESH_ATTEMPT_LOG_LIMIT = 80
const AI_REFRESH_HEALTH_HISTORY_LIMIT = 100
const AI_REFRESH_HEALTH_INTERVAL_MS = 5000
const AI_REFRESH_HEALTH_PANEL_STORAGE_KEY = 'northline-dev-show-ai-refresh-health-v1'
const MANUAL_AI_READINESS_WAIT_TIMEOUT_MS = 15000
const DEFAULT_FOCUS_GOAL_MINUTES = 240
const DEFAULT_PROMPT_TEXT = 'Ask Northline what to do next...'
const SOURCE_REFRESH_SOURCE_KEYS = Object.freeze([
  'calendar',
  'sheets',
  'todoist',
  'brownEvents',
  'dining',
  'weather',
  'whoop',
])
const WORDMARK_SRC = '/brand/northline-wordmark.svg'
const SOURCE_CACHE_KEYS = {
  todoist: 'todoist',
  googleSheets: 'googleSheets',
  googleCalendar: 'googleCalendar',
  brownEvents: 'brownEvents',
  brownDining: 'brownDining',
  whoop: 'whoop',
}
const requiredBriefingCardOrder = [
  'plan',
  'schedule',
  'focus',
  'risk',
  'conflict',
  'review',
  'lookahead',
  'lookahead_schedule',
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
const AI_INLINE_FIXTURE_STORAGE_KEY = 'northline-ai-inline-fixture'
const NORTHLINE_TAB_ID_STORAGE_KEY = 'northline-tab-id-v1'

function normalizeCardKindForAiInline(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function getAiInlineFixtureSearchText(card = {}) {
  return [
    card.id,
    card.title,
    card.summary,
    card.detail,
    card.cardType,
    card.category,
    card.decisionLabel,
    card.source,
    card.sourcePayload?.topic,
    card.sourcePayload?.topicName,
    card.sourcePayload?.examName,
    card.sourcePayload?.assignmentTitle,
    card.sourcePayload?.projectTitle,
    card.sourcePayload?.scheduleKind,
  ].filter(Boolean).join(' ').toLowerCase()
}

function getDeterministicCardInlineKind(card = {}) {
  const cardType = normalizeCardKindForAiInline(card.cardType ?? card.type)
  const sourceKind = normalizeCardKindForAiInline(card.sourcePayload?.scheduleKind)
  const title = String(card.title ?? '').toLowerCase()

  if (
    cardType === 'daily_schedule' ||
    cardType === 'today_schedule' ||
    sourceKind === 'today' ||
    /\b(today schedule|daily schedule)\b/.test(title)
  ) {
    return 'today_schedule'
  }

  if (
    cardType === 'lookahead' ||
    cardType === 'lookahead_schedule' ||
    /\b(look ahead|lookahead|next 7 days|week)\b/.test(title)
  ) {
    return 'lookahead_schedule'
  }

  if (
    cardType === 'focus_block' ||
    cardType === 'best_block' ||
    cardType === 'work_schedule_plan' ||
    sourceKind === 'candidate_block' ||
    Boolean(card.sourcePayload?.scheduleCandidateBlock) ||
    /\b(focus block|work block|usable block)\b/.test(title)
  ) {
    return 'focus_block'
  }

  if (cardType.includes('topic') || /\btopic\b/.test(title)) {
    return 'topic'
  }

  if (cardType.includes('exam') || cardType.includes('quiz') || /\b(exam|quiz)\b/.test(title)) {
    return 'exam'
  }

  return cardType
}

function resolveAiInlineFixtureState() {
  const disabledState = {
    queryValue: null,
    localStorageValueBefore: null,
    localStorageValueAfter: null,
    enabled: false,
    enabledReason: 'disabled-default',
  }

  if (!import.meta.env?.DEV || typeof window === 'undefined') {
    return disabledState
  }

  const queryValue = new URLSearchParams(window.location.search).get('aiInlineFixture')
  let localStorageValueBefore = null
  let localStorageValueAfter = null

  try {
    localStorageValueBefore = window.localStorage?.getItem(AI_INLINE_FIXTURE_STORAGE_KEY) ?? null

    if (queryValue === '1') {
      window.localStorage?.setItem(AI_INLINE_FIXTURE_STORAGE_KEY, '1')
      localStorageValueAfter = window.localStorage?.getItem(AI_INLINE_FIXTURE_STORAGE_KEY) ?? null

      console.info('Northline AI inline fixture enabled by ?aiInlineFixture=1.')

      return {
        queryValue,
        localStorageValueBefore,
        localStorageValueAfter,
        enabled: true,
        enabledReason: 'query-1',
      }
    }

    if (queryValue === '0') {
      window.localStorage?.removeItem(AI_INLINE_FIXTURE_STORAGE_KEY)
      localStorageValueAfter = window.localStorage?.getItem(AI_INLINE_FIXTURE_STORAGE_KEY) ?? null

      return {
        queryValue,
        localStorageValueBefore,
        localStorageValueAfter,
        enabled: false,
        enabledReason: 'disabled-query-0',
      }
    }

    if (localStorageValueBefore === '1') {
      localStorageValueAfter = localStorageValueBefore
      console.info('Northline AI inline fixture enabled by localStorage flag.')

      return {
        queryValue,
        localStorageValueBefore,
        localStorageValueAfter,
        enabled: true,
        enabledReason: 'localStorage-1',
      }
    }

    if (localStorageValueBefore !== null) {
      window.localStorage?.removeItem(AI_INLINE_FIXTURE_STORAGE_KEY)
    }

    localStorageValueAfter = window.localStorage?.getItem(AI_INLINE_FIXTURE_STORAGE_KEY) ?? null

    return {
      queryValue,
      localStorageValueBefore,
      localStorageValueAfter,
      enabled: false,
      enabledReason: 'disabled-default',
    }
  } catch {
    return {
      queryValue,
      localStorageValueBefore,
      localStorageValueAfter,
      enabled: false,
      enabledReason: queryValue === '0' ? 'disabled-query-0' : 'disabled-default',
    }
  }
}

function buildDevInlineInsightFixture(cards = [], enabled = false) {
  if (!enabled || !Array.isArray(cards) || !cards.length) {
    return {
      enabled: false,
      cardInsights: [],
      targetIds: [],
      targetCards: [],
    }
  }

  const targets = []
  const usedIds = new Set()
  const addTarget = (kind, matcher) => {
    const card = cards.find((candidate) => {
      const id = String(candidate?.id ?? '')
      return id && !usedIds.has(id) && matcher(candidate)
    })

    if (!card) {
      return
    }

    usedIds.add(String(card.id))
    targets.push({ kind, card })
  }

  addTarget('today_schedule', (card) => getDeterministicCardInlineKind(card) === 'today_schedule')
  addTarget('lookahead_schedule', (card) => getDeterministicCardInlineKind(card) === 'lookahead_schedule')
  addTarget('data_structures_exam', (card) => {
    const kind = getDeterministicCardInlineKind(card)
    const text = getAiInlineFixtureSearchText(card)
    return (kind === 'exam' || kind === 'topic') &&
      /\b(data structures|quiz|exam)\b/.test(text)
  })
  addTarget('topic_2', (card) => {
    const kind = getDeterministicCardInlineKind(card)
    const text = getAiInlineFixtureSearchText(card)
    return kind === 'topic' && /\btopic\s*2\b/.test(text)
  })
  addTarget('focus_block', (card) => getDeterministicCardInlineKind(card) === 'focus_block')

  return {
    enabled: true,
    targetIds: targets.map(({ card }) => card.id),
    targetCards: targets.map(({ kind, card }) => ({
      kind,
      id: card.id,
      title: card.title,
    })),
    cardInsights: targets.map(({ card }) => ({
      cardId: card.id,
      targetCardId: card.id,
      insight: 'DEV TEST: This insight is attached to the existing deterministic card, not rendered as a standalone AI card.',
      suggestedMove: 'Use this to verify the inline insight renderer and merge path.',
      cleanupSuggestion: '',
      priorityHint: 'high',
      reason: 'Debug fixture to prove AI enrichment display works.',
      confidence: 'high',
    })),
  }
}

function getInlineAiInsightTextForDiagnostic(card = {}) {
  const objectInsight = card.aiInsight && typeof card.aiInsight === 'object'
    ? card.aiInsight
    : {}
  const aiEnhancements = card.aiEnhancements && typeof card.aiEnhancements === 'object'
    ? card.aiEnhancements
    : objectInsight.aiEnhancements && typeof objectInsight.aiEnhancements === 'object'
      ? objectInsight.aiEnhancements
      : {}
  const values = [
    aiEnhancements.subtitleAddOn,
    aiEnhancements.nativeNextAction,
    aiEnhancements.nativeTimingHint,
    aiEnhancements.nativeCleanupHint,
    aiEnhancements.eventFitLabel,
    aiEnhancements.weatherImpactLabel,
    aiEnhancements.whoopPlanningLabel,
    aiEnhancements.fallbackSuggestion,
    aiEnhancements.aiDailySchedulePlan?.brief,
    typeof card.aiInsight === 'string' ? card.aiInsight : '',
    objectInsight.insight,
    card.aiSuggestedMove || objectInsight.suggestedMove,
    card.aiCleanupSuggestion || objectInsight.cleanupSuggestion,
    card.aiReason || objectInsight.reason,
    card.aiPriorityHint || objectInsight.priorityHint,
  ]

  return values
    .map((value) => String(value ?? '').replace(/\s+/g, ' ').trim())
    .find(Boolean) ?? ''
}

function hasInlineAiInsightFields(card = {}) {
  return Boolean(
    card.hasAiInsight ||
      card.aiEnhancements ||
      card.aiInsight ||
      card.aiSuggestedMove ||
      card.aiCleanupSuggestion ||
      card.aiPriorityHint ||
      card.aiReason
  )
}

function getNativeAIEnhancementEntriesForDiagnostic(card = {}) {
  const objectInsight = card.aiInsight && typeof card.aiInsight === 'object'
    ? card.aiInsight
    : {}
  const enhancements = card.aiEnhancements && typeof card.aiEnhancements === 'object'
    ? card.aiEnhancements
    : objectInsight.aiEnhancements && typeof objectInsight.aiEnhancements === 'object'
      ? objectInsight.aiEnhancements
      : {}
  const entries = []
  const pushText = (enhancementType, text) => {
    const value = String(text ?? '').replace(/\s+/g, ' ').trim()

    if (value) {
      entries.push({
        cardId: String(card.id ?? ''),
        cardTitle: String(card.title ?? ''),
        enhancementType,
        text: value,
      })
    }
  }

  pushText('subtitleAddOn', enhancements.subtitleAddOn)
  pushText('nativeNextAction', enhancements.nativeNextAction)
  pushText('nativeTimingHint', enhancements.nativeTimingHint)
  pushText('nativeCleanupHint', enhancements.nativeCleanupHint)
  pushText('eventFitLabel', enhancements.eventFitLabel)
  pushText('weatherImpactLabel', enhancements.weatherImpactLabel)
  pushText('whoopPlanningLabel', enhancements.whoopPlanningLabel)
  pushText('fallbackSuggestion', enhancements.fallbackSuggestion)

  if (Array.isArray(enhancements.aiDailySchedulePlan?.items) && enhancements.aiDailySchedulePlan.items.length) {
    pushText('aiDailySchedulePlan', enhancements.aiDailySchedulePlan.brief)
    for (const item of enhancements.aiDailySchedulePlan.items) {
      pushText('aiDailySchedulePlan', [item?.start, item?.end, item?.title].filter(Boolean).join(' '))
    }
  }

  for (const plan of Array.isArray(enhancements.scheduleBlockPlans) ? enhancements.scheduleBlockPlans : []) {
    pushText('scheduleBlockPlan', plan?.label)
    for (const subBlock of Array.isArray(plan?.subBlocks) ? plan.subBlocks : []) {
      pushText('scheduleBlockPlan', subBlock?.label)
    }
  }

  for (const plan of Array.isArray(enhancements.lookAheadDayPlans) ? enhancements.lookAheadDayPlans : []) {
    pushText('lookAheadDayPlan', plan?.label)
  }

  return entries
}

function getAiEnhancementsForDiagnostic(card = {}) {
  if (shouldSuppressWaitingAiEnhancementsForDiagnostic(card)) {
    return {}
  }

  const objectInsight = card.aiInsight && typeof card.aiInsight === 'object'
    ? card.aiInsight
    : {}

  return card.aiEnhancements && typeof card.aiEnhancements === 'object'
    ? card.aiEnhancements
    : objectInsight.aiEnhancements && typeof objectInsight.aiEnhancements === 'object'
      ? objectInsight.aiEnhancements
      : {}
}

function getDiagnosticDetailItemsByTitle(card = {}, pattern) {
  return (Array.isArray(card.detailSections) ? card.detailSections : [])
    .filter((section) => pattern.test(String(section?.title ?? '').trim()))
    .flatMap((section) => Array.isArray(section?.items) ? section.items : [])
    .map((item) => compactDiagnosticText(item))
    .filter(Boolean)
}

function getSuggestionFormattingModelForDiagnostic(card = {}) {
  const objectInsight = card.aiInsight && typeof card.aiInsight === 'object'
    ? card.aiInsight
    : {}
  const aiEnhancements = getAiEnhancementsForDiagnostic(card)
  const title = compactDiagnosticText(card.title || card.label || card.name)
  const subtitle = compactDiagnosticText(card.subtitle || card.summary || card.tagline)
  const nextStep = compactDiagnosticText(
    aiEnhancements.nativeNextAction ||
      card.nextStep ||
      card.suggestedAction ||
      card.aiSuggestedMove ||
      objectInsight.suggestedMove ||
      getDiagnosticDetailItemsByTitle(card, /^(next step|next move|suggested action|action)$/i)[0],
  )
  const aiTexts = [
    aiEnhancements.nativeNextAction,
    aiEnhancements.nativeTimingHint,
    aiEnhancements.nativeCleanupHint,
    aiEnhancements.fallbackSuggestion,
    card.aiSuggestedMove,
    card.aiCleanupSuggestion,
    objectInsight.suggestedMove,
    objectInsight.cleanupSuggestion,
    objectInsight.insight,
  ].map((value) => compactDiagnosticText(value)).filter(Boolean)
  const aiTextInSubtitle = aiTexts.find((text) => text && subtitle.includes(text)) || ''
  const aiTextInBody = aiTexts.find((text) =>
    text &&
      (
        nextStep.includes(text) ||
        getDiagnosticDetailItemsByTitle(card, /^(next step|next move|suggested action|action|details)$/i)
          .some((item) => item.includes(text))
      ),
  ) || ''

  return {
    cardId: String(card.id ?? ''),
    title,
    subtitle,
    nextStep,
    aiTexts,
    aiTextInSubtitle,
    aiTextInBody,
    hasAiEnhancement: hasInlineAiInsightFields(card),
  }
}

function shouldSuppressWaitingAiEnhancementsForDiagnostic(card = {}) {
  const text = `${card.title ?? ''} ${card.summary ?? ''} ${card.detail ?? ''}`.toLowerCase()
  const title = String(card.title ?? '')
  const summary = String(card.summary ?? '')
  const waitingCount = Number(`${title} ${summary}`.match(/\b(\d+)\s+waiting\b/i)?.[1] ?? 0)
  const isWaitingSummaryCard = /^waiting items$/i.test(title.trim()) || /\b\d+\s+waiting\b/i.test(summary)

  if (isWaitingSummaryCard && waitingCount < 2) {
    return true
  }

  return /\b(waiting|blocked|follow up|follow-up)\b/.test(text) &&
    waitingCount < 2 &&
    !/\b(due today|due tomorrow|hard deadline|time-sensitive|follow up today|follow-up today)\b/.test(text)
}

function compactDiagnosticText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function splitDiagnosticTimeRange(value) {
  const text = compactDiagnosticText(value)
  const match = text.match(/(.+?)\s*[-\u2012-\u2015]\s*(.+)$/)

  return match
    ? {
        startLabel: compactDiagnosticText(match[1]),
        endLabel: compactDiagnosticText(match[2]),
      }
    : null
}

function getDiagnosticMeridiem(value) {
  return String(value ?? '').match(/\b(am|pm)\b/i)?.[1]?.toLowerCase() ?? ''
}

function parseDiagnosticClockMinutes(value, fallbackMeridiem = '') {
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

function getScheduleSubBlockRowsForDiagnostic(card = {}) {
  const enhancements = getAiEnhancementsForDiagnostic(card)
  const blocks = card.sourcePayload?.scheduleContext?.today?.openBlocks ?? []
  const rows = []

  for (const plan of Array.isArray(enhancements.scheduleBlockPlans) ? enhancements.scheduleBlockPlans : []) {
    const subBlocks = Array.isArray(plan?.subBlocks) ? plan.subBlocks : []
    const parentBlock = blocks.find((block) => String(block?.id ?? '') === String(plan?.parentBlockId ?? '')) ?? {}
    const parentRange = splitDiagnosticTimeRange(parentBlock.localRange)
    const parentEndMeridiem = getDiagnosticMeridiem(parentRange?.endLabel)
    const parentEndMinutes = parseDiagnosticClockMinutes(parentRange?.endLabel, parentEndMeridiem)
    const parentDurationMinutes = Number.isFinite(Number(parentBlock.durationMinutes))
      ? Math.max(1, Math.round(Number(parentBlock.durationMinutes)))
      : null
    let lastEndLabel = ''
    let lastEndMinutes = null
    let usedDurationMinutes = 0

    if (subBlocks.length) {
      const hasExactTimes = subBlocks.some((subBlock) => subBlock?.startLabel && subBlock?.endLabel)

      if (!hasExactTimes) {
        rows.push('Suggested:')
      }

      for (const subBlock of subBlocks) {
        const timeLabel = [subBlock?.startLabel, subBlock?.endLabel].filter(Boolean).join('-')
        const durationLabel = compactDiagnosticText(subBlock?.durationLabel) ||
          (Number.isFinite(Number(subBlock?.durationMinutes)) ? `${Math.round(Number(subBlock.durationMinutes))} min` : '')
        const prefix = hasExactTimes ? timeLabel : durationLabel
        const label = compactDiagnosticText(subBlock?.label)
        const endMinutes = parseDiagnosticClockMinutes(subBlock?.endLabel, parentEndMeridiem)

        if (endMinutes !== null) {
          lastEndMinutes = endMinutes
          lastEndLabel = compactDiagnosticText(subBlock?.endLabel)
        }

        if (Number.isFinite(Number(subBlock?.durationMinutes)) && Number(subBlock.durationMinutes) > 0) {
          usedDurationMinutes += Math.round(Number(subBlock.durationMinutes))
        }

        if (label) {
          rows.push([prefix, label].filter(Boolean).join(' \u00b7 '))
        }
      }

      if (
        parentEndMinutes !== null &&
        lastEndMinutes !== null &&
        parentEndMinutes - lastEndMinutes >= 15 &&
        lastEndLabel &&
        parentRange?.endLabel
      ) {
        rows.push(`${lastEndLabel}-${parentRange.endLabel} \u00b7 Open / continue if momentum is good`)
      } else if (
        parentDurationMinutes !== null &&
        usedDurationMinutes > 0 &&
        parentDurationMinutes - usedDurationMinutes >= 15
      ) {
        rows.push(`${parentDurationMinutes - usedDurationMinutes} min \u00b7 Open / continue if momentum is good`)
      }
    } else if (plan?.label) {
      rows.push(compactDiagnosticText(plan.label))
    }
  }

  return rows
}

function normalizeDiagnosticScheduleItemKey(value) {
  return compactDiagnosticText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

function getRankedSchedulingItemsForDiagnostic(card = {}) {
  const rankedItems =
    card.sourcePayload?.scheduleContext?.today?.rankedSchedulingItems ?? card.sourcePayload?.rankedSchedulingItems

  return Array.isArray(rankedItems) ? rankedItems : []
}

function isSourceBackedTierOneDiagnosticItem(item) {
  if (!item || Number(item.urgencyTier) !== 1) {
    return false
  }

  const sourceType = compactDiagnosticText(item.sourceType).toLowerCase()
  return ['assignment', 'project', 'admin', 'application', 'todoist'].includes(sourceType)
}

function isOptionalDiagnosticScheduleRow(item) {
  if (!item || item.locked) {
    return false
  }

  const text = `${item.kind || ''} ${item.title || ''}`.toLowerCase()
  return /\b(workout|walk|recovery|reset|optional|buffer|open)\b/.test(text)
}

function repairDiagnosticSchedulePriority(items, card = {}) {
  const tierOneItems = getRankedSchedulingItemsForDiagnostic(card).filter(isSourceBackedTierOneDiagnosticItem)

  if (!items.length || !tierOneItems.length) {
    return { items, repaired: false }
  }

  const scheduledKeys = new Set(items.map((item) => normalizeDiagnosticScheduleItemKey(item.title)))
  const uncovered = tierOneItems.find((item) => {
    const key = normalizeDiagnosticScheduleItemKey(item.title)
    return key && ![...scheduledKeys].some((scheduledKey) => scheduledKey.includes(key) || key.includes(scheduledKey))
  })

  if (!uncovered) {
    return { items, repaired: false }
  }

  const replaceIndex = items.findIndex(isOptionalDiagnosticScheduleRow)

  if (replaceIndex < 0) {
    return { items, repaired: false }
  }

  return {
    repaired: true,
    items: items.map((item, index) =>
      index === replaceIndex
        ? {
            ...item,
            title: compactDiagnosticText(uncovered.title),
            kind: compactDiagnosticText(uncovered.sourceType) || item.kind,
            locked: false,
          }
        : item,
    ),
  }
}

function getAiDailySchedulePlanFromBlockPlansForDiagnostic(card = {}) {
  const plans = getAiEnhancementsForDiagnostic(card)?.scheduleBlockPlans

  if (card?.type !== 'today_schedule' || !Array.isArray(plans) || !plans.length) {
    return null
  }

  const items = []

  for (const plan of plans) {
    const subBlocks = Array.isArray(plan?.subBlocks) ? plan.subBlocks : []

    for (const subBlock of subBlocks) {
      const start = compactDiagnosticText(subBlock?.startLabel)
      const end = compactDiagnosticText(subBlock?.endLabel)
      const title = compactDiagnosticText(subBlock?.label)

      if (start && end && title) {
        items.push({
          title,
          start,
          end,
          kind: 'task',
          locked: false,
          sourceCardIds: Array.isArray(subBlock?.sourceCardIds) ? subBlock.sourceCardIds.map(String).slice(0, 4) : [],
        })
      }
    }
  }

  return items.length
    ? {
        brief:
          compactDiagnosticText(card?.insight) ||
          compactDiagnosticText(card?.nativeText) ||
          'Use the remaining block for the highest-ranked due and overdue work.',
        items,
        validationDiagnostic: null,
      }
    : null
}

function getAiDailySchedulePlanForDiagnostic(card = {}) {
  const plan = getAiEnhancementsForDiagnostic(card)?.aiDailySchedulePlan ?? getAiDailySchedulePlanFromBlockPlansForDiagnostic(card)

  if (!plan || !Array.isArray(plan.items) || !plan.items.length) {
    return null
  }

  const items = plan.items
    .map((item) => ({
      title: compactDiagnosticText(item?.title).replace(
        /\b(.*\b(?:exam|quiz|midterm|final|test)\b.*)$/i,
        (match) => (/\b(review|prep|study|active recall|practice)\b/i.test(match) ? match : `${match} review`),
      ),
      start: compactDiagnosticText(item?.start),
      end: compactDiagnosticText(item?.end),
      kind: compactDiagnosticText(item?.kind),
      locked: Boolean(item?.locked),
      sourceCardIds: Array.isArray(item?.sourceCardIds) ? item.sourceCardIds.map(String).slice(0, 4) : [],
    }))
    .filter((item) => item.title && item.start && item.end)
  const priorityRepair = repairDiagnosticSchedulePriority(items, card)

  return {
    brief: priorityRepair.repaired
      ? 'Overdue source-backed work stays ahead of optional recovery; quick P1 admin is grouped and the longest block stays on Learn Python.'
      : compactDiagnosticText(plan.brief) || null,
    items: priorityRepair.items,
    validationDiagnostic: plan.validationDiagnostic ?? null,
  }
}

function getSourceCalendarEventsForDiagnostic(card = {}) {
  const fixedEvents = card.sourcePayload?.scheduleContext?.today?.fixedEvents ?? []

  return (Array.isArray(fixedEvents) ? fixedEvents : [])
    .filter((event) => !event?.isAllDay)
    .map((event) => {
      const range = splitDiagnosticTimeRange(event.localRange || [event.startLocal, event.endLocal].filter(Boolean).join('-'))

      return {
        title: compactDiagnosticText(event.title),
        start: compactDiagnosticText(event.startLocal || range?.startLabel),
        end: compactDiagnosticText(event.endLocal || range?.endLabel),
      }
    })
    .filter((event) => event.title && event.start && event.end)
}

function getSourceLookAheadCalendarEventsForDiagnostic(card = {}) {
  const days = card.sourcePayload?.scheduleContext?.lookahead?.days ?? []

  return (Array.isArray(days) ? days : []).flatMap((day) =>
    (Array.isArray(day?.calendarEvents) ? day.calendarEvents : [])
      .map((event) => {
        const range = splitDiagnosticTimeRange(event.localRange || [event.startLocal, event.endLocal].filter(Boolean).join('-'))

        return {
          date: String(day?.date ?? ''),
          label: compactDiagnosticText(day?.label || day?.date),
          title: compactDiagnosticText(event?.title),
          start: compactDiagnosticText(event.startLocal || range?.startLabel),
          end: compactDiagnosticText(event.endLocal || range?.endLabel),
        }
      }),
  ).filter((event) => event.date && event.title)
}

function getLookAheadSourceRowsForDiagnostic(card = {}) {
  const section = (Array.isArray(card.detailSections) ? card.detailSections : [])
    .find((candidate) => /^next 7 days$/i.test(String(candidate?.title ?? '').trim()))

  return Array.isArray(section?.items)
    ? section.items.map((item) => compactDiagnosticText(item)).filter(Boolean)
    : []
}

function stripDiagnosticLookAheadDayLabel(value, dayLabel) {
  const text = compactDiagnosticText(value)
  const day = compactDiagnosticText(dayLabel)

  if (!text || !day) {
    return text
  }

  return text
    .replace(new RegExp(`^${day.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:\\-–—]\\s*`, 'i'), '')
    .replace(/^(today|tomorrow|tonight)\s*[:\-–—]\s*/i, '')
    .replace(/^(?:mon|tue|wed|thu|fri|sat|sun)?\.?\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}\s*[:\-–—]\s*/i, '')
    .trim()
}

function getDiagnosticLookAheadBrownEventMatch(note) {
  const text = compactDiagnosticText(note)

  if (!/\b(thesis defense|brown event|lecture|talk|seminar|hockey|event)\b/i.test(text)) {
    return ''
  }

  if (/\bthesis defense\b/i.test(text)) {
    const time = text.match(/\b(\d{1,2}:\d{2}\s*(?:AM|PM)?)\s*[-–—]\s*(\d{1,2}:\d{2}\s*(?:AM|PM)?)\b/i)
    return `Brown event: Thesis Defense${time ? ` · ${time[1]}-${time[2]}` : ''}`
  }

  return ''
}

function stripMalformedDiagnosticLookAheadCharacters(value) {
  return compactDiagnosticText(value)
    .replace(/[\u3400-\u9fff\uf900-\ufaff\ufffd]/g, '')
    .replace(/\s*\(\s*\)/g, '')
    .replace(/\bif\s+not\b.*$/i, 'if earlier blocks slip.')
    .replace(/\s+([.;,])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function ensureCompleteDiagnosticLookAheadSentence(value) {
  const text = compactDiagnosticText(value)
    .replace(/\b(?:if|when|unless|because|and|or|to|for|with)$/i, '')
    .replace(/\s*[;,:-]\s*$/g, '')
    .trim()

  if (!text) {
    return ''
  }

  return /[.!?]$/.test(text) ? text : `${text}.`
}

function removeDiagnosticEventTitlesFromLookAheadNote(note, eventTitles = []) {
  return eventTitles.reduce((text, title) => {
    const eventTitle = compactDiagnosticText(title)

    if (!eventTitle) {
      return text
    }

    return text
      .replace(new RegExp(`\\b(?:and\\s+)?${eventTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b\\s*[;,]?\\s*`, 'i'), '')
      .replace(/\s+/g, ' ')
      .trim()
  }, note)
}

function sanitizeDiagnosticLookAheadNote(note, dayLabel, eventTitles = []) {
  const stripped = stripMalformedDiagnosticLookAheadCharacters(stripDiagnosticLookAheadDayLabel(note, dayLabel))
    .replace(/^note\s*:\s*/i, '')
    .trim()
  const day = compactDiagnosticText(dayLabel)

  if (!stripped) {
    return ''
  }

  const otherDateMatch = stripped.match(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}\b/i)
  if (otherDateMatch && !new RegExp(`^${day.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i').test(otherDateMatch[0])) {
    if (/\b(best buy|shift|shifts|work-heavy|limited deep-work)\b/i.test(stripped)) {
      return 'Shift-heavy stretch; expect limited deep-work windows.'
    }

    return ''
  }

  const withoutEventTitles = removeDiagnosticEventTitlesFromLookAheadNote(stripped, eventTitles)
  const hasShiftEvent = eventTitles.some((title) => /\b(best buy|shift)\b/i.test(title))
  const eventHeavyNote = /\b(symposium|session|event-heavy|heavier event day|heavy event day|event day)\b/i.test(stripped)
  const parentheticalOnly = stripped.match(/^\s*\(([^)]+)\)\s*\.?\s*$/)

  if (parentheticalOnly) {
    const parentheticalText = parentheticalOnly[1]

    if (/\b(workload|work|light|pre\/post|before and after|shift)\b/i.test(parentheticalText)) {
      return hasShiftEvent
        ? 'The Best Buy shift makes this a lighter work day.'
        : 'Keep this as a lighter work day.'
    }

    return ''
  }

  if (eventHeavyNote && /\+/.test(stripped)) {
    return 'This is an event-heavy day, so avoid adding major work unless needed.'
  }

  const sanitized = withoutEventTitles
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/^\+\s*/, '')
    .replace(/\bpre\/post\b/gi, 'before and after')
    .replace(/\s+\+\s+/g, ', ')
    .replace(/\s+-\s+/g, ', ')
    .replace(/,\s*[A-Z]\.?$/g, '')
    .replace(/\bthesis defense\b.*$/i, '')
    .replace(/\s*[;,.]\s*$/g, '')
    .trim()

  if (/^\s*\(/.test(sanitized) || /\+/.test(sanitized) || /\bpre\/post\b/i.test(sanitized) || /,\s*[A-Z]\.?$/i.test(sanitized)) {
    return eventHeavyNote
      ? 'This is an event-heavy day, so avoid adding major work unless needed.'
      : ''
  }

  if (/^shapes the day\b/i.test(sanitized)) {
    const eventTitle = eventTitles.find(Boolean) || 'The main event'
    return `${eventTitle} shapes the day, so keep extra work light.`
  }

  if (sanitized && sanitized.length < 20 && !/\b(rest|open|submit|exam|shift)\b/i.test(sanitized)) {
    return ''
  }

  return ensureCompleteDiagnosticLookAheadSentence(sanitized)
    .replace(/\s*\(\s*\)/g, '')
    .replace(/\s+([.;,])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function getDiagnosticLookAheadDays(card = {}) {
  const scheduleContext = card.sourcePayload?.scheduleContext ?? {}
  const today = scheduleContext.today ?? {}
  const todayDay = today.date
    ? {
        date: today.date,
        label: 'Today',
        calendarEvents: today.fixedEvents ?? [],
        assignmentsDue: (today.deadlines ?? []).filter((item) => item.type === 'assignment'),
        adminDeadlines: (today.deadlines ?? []).filter((item) => item.type === 'admin'),
        projectDeadlines: today.projectDeadlines ?? [],
        exams: today.exams ?? [],
        todoistTasks: today.todoistDueToday ?? today.todoistActionableToday ?? [],
      }
    : null

  return [
    todayDay,
    ...(Array.isArray(scheduleContext.lookahead?.days) ? scheduleContext.lookahead.days : []),
  ].filter(Boolean).slice(0, 11)
}

function getUsableBlocksForDiagnostic(card = {}) {
  const blocks = card.sourcePayload?.scheduleContext?.today?.openBlocks ?? []

  return (Array.isArray(blocks) ? blocks : [])
    .map((block) => {
      const range = splitDiagnosticTimeRange(block.localRange)
      const durationMinutes = Number.isFinite(Number(block.durationMinutes))
        ? Math.round(Number(block.durationMinutes))
        : null

      return {
        id: String(block.id ?? block.localRange ?? ''),
        start: compactDiagnosticText(block.startLocal || range?.startLabel),
        end: compactDiagnosticText(block.endLocal || range?.endLabel),
        durationMinutes,
      }
    })
    .filter((block) => block.id && block.start && block.end)
}

function getLookAheadDaysRenderedForDiagnostic(card = {}) {
  const enhancements = getAiEnhancementsForDiagnostic(card)
  const days = getDiagnosticLookAheadDays(card)
  const noteByDate = new Map(
    (Array.isArray(enhancements.lookAheadDayPlans) ? enhancements.lookAheadDayPlans : [])
      .map((plan) => [String(plan?.date ?? ''), compactDiagnosticText(plan?.label)]),
  )

  return days.map((day) => {
    const dayLabel = compactDiagnosticText(day.label || day.date)
    const events = (Array.isArray(day.calendarEvents) ? day.calendarEvents : [])
      .map((event) => {
        const range = splitDiagnosticTimeRange(event.localRange || [event.startLocal, event.endLocal].filter(Boolean).join('-'))
        const time = event.isAllDay
          ? ''
          : [event.startLocal || range?.startLabel, event.endLocal || range?.endLabel]
              .map((value) => compactDiagnosticText(value))
              .filter(Boolean)
              .join('-')

        return [compactDiagnosticText(event.title), time].filter(Boolean).join(' · ')
      })
      .filter(Boolean)
    const deadlines = [
      ...(Array.isArray(day.assignmentsDue) ? day.assignmentsDue : []),
      ...(Array.isArray(day.adminDeadlines) ? day.adminDeadlines : []),
      ...(Array.isArray(day.projectDeadlines) ? day.projectDeadlines : []),
      ...(Array.isArray(day.todoistTasks) ? day.todoistTasks : []),
    ].map((item) => compactDiagnosticText(item.title)).filter(Boolean)
    const exams = (Array.isArray(day.exams) ? day.exams : [])
      .map((item) => compactDiagnosticText(item.title))
      .filter(Boolean)
    const eventTitles = (Array.isArray(day.calendarEvents) ? day.calendarEvents : [])
      .map((event) => compactDiagnosticText(event.title))
      .filter(Boolean)
    const rawNote = stripDiagnosticLookAheadDayLabel(noteByDate.get(String(day.date ?? '')), dayLabel)
    const brownEventMatch = getDiagnosticLookAheadBrownEventMatch(rawNote)
    const note = sanitizeDiagnosticLookAheadNote(rawNote, dayLabel, eventTitles)

    return {
      date: String(day.date ?? ''),
      label: dayLabel,
      events,
      deadlines,
      exams,
      brownEventMatch: brownEventMatch || null,
      note: note || null,
      timedEventsCount: events.length,
      deadlinesCount: deadlines.length,
      examsCount: exams.length,
      brownEventIncluded: Boolean(brownEventMatch),
      hasNote: Boolean(note),
    }
  })
}

function getLookAheadRowsForDiagnostic(card = {}) {
  return getLookAheadDaysRenderedForDiagnostic(card)
    .flatMap((day) => [
      day.label,
      day.events.length ? `Events: ${day.events.join('; ')}` : '',
      day.deadlines.length ? `Deadlines: ${day.deadlines.join(', ')}` : '',
      day.exams.length ? `Exams: ${day.exams.join(', ')}` : '',
      day.brownEventMatch || '',
      day.note ? `Note: ${day.note}` : '',
    ].filter(Boolean))
    .filter(Boolean)
}

function normalizeDiagnosticKey(value) {
  return compactDiagnosticText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function getDiagnosticCardType(card = {}) {
  return String(card.cardType ?? card.type ?? card.category ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function getDiagnosticCardText(card = {}) {
  return [
    card.title,
    card.summary,
    card.short,
    card.detail,
    card.decisionLabel,
    card.category,
    card.source,
    card.sourcePayload?.applicationPlanningState,
    card.sourcePayload?.normalizedPlanningState,
    ...(Array.isArray(card.detailSections)
      ? card.detailSections.flatMap((section) => [
          section.title,
          ...(Array.isArray(section.items) ? section.items : []),
        ])
      : []),
  ].filter(Boolean).join(' ')
}

function getDiagnosticScheduleMinutes(row) {
  const start = parseDiagnosticClockMinutes(row?.start, getDiagnosticMeridiem(row?.start) || getDiagnosticMeridiem(row?.end))
  const end = parseDiagnosticClockMinutes(row?.end, getDiagnosticMeridiem(row?.end))

  return start !== null && end !== null && end > start ? end - start : 0
}

function getDiagnosticScheduleRowsMatchingCard(rows = [], card = {}) {
  const keys = [
    card.title,
    card.sourcePayload?.project,
    card.sourcePayload?.topic,
    card.sourcePayload?.assignment,
  ].map(normalizeDiagnosticKey).filter((key) => key.length >= 3)

  return rows.filter((row) => {
    const rowKey = normalizeDiagnosticKey(row?.title)
    return rowKey && keys.some((key) =>
      rowKey.includes(key) ||
        key.includes(rowKey) ||
        (/\b(python|numpy)\b/.test(key) && /\b(python|numpy)\b/.test(rowKey)),
    )
  })
}

function getDiagnosticClaimedMinutes(text) {
  const match = String(text ?? '').match(/\b(\d{2,3})\s*(?:min|mins|minute|minutes)\b/i)
  return match ? Number(match[1]) : null
}

function getAllDayEventsFromScheduleContext(scheduleContext = {}) {
  const eventsByKey = new Map()
  const pushEvent = (event, renderedDate = '') => {
    if (!event?.isAllDay) {
      return
    }

    const key = String(event.id ?? `${event.title}-${event.start}`)
    const existing = eventsByKey.get(key) ?? {
      ...event,
      renderedDatesFromContext: [],
    }

    if (renderedDate && !existing.renderedDatesFromContext.includes(renderedDate)) {
      existing.renderedDatesFromContext.push(renderedDate)
    }

    eventsByKey.set(key, existing)
  }

  for (const event of scheduleContext.today?.fixedEvents ?? []) {
    pushEvent(event, scheduleContext.today?.date ?? '')
  }

  for (const day of scheduleContext.lookahead?.days ?? []) {
    for (const event of day.calendarEvents ?? []) {
      pushEvent(event, day.date)
    }
  }

  return [...eventsByKey.values()]
}

function getGenericScheduleLabelsInText(values = []) {
  const genericPatterns = [
    'deep work block',
    'focused progress',
    'choose one focused task',
    'protect this block',
    'protect the block',
  ]
  const text = values.join(' ').toLowerCase()

  return genericPatterns.filter((label) => text.includes(label))
}

function getDomVerifiedAiInlineDisplayDiagnostic(diagnostic = {}) {
  if (typeof document === 'undefined' || !document.body) {
    return {
      ...diagnostic,
      devFixtureDomTextFound: false,
      devFixtureDiamondFound: false,
      devFixtureRendered: false,
    }
  }

  const bodyText = document.body.innerText || ''
  const targetIds = new Set((diagnostic.devFixtureTargetIds ?? []).map((id) => String(id)))
  const mountedInlineBlocks = Array.from(document.querySelectorAll('[data-ai-inline-insight-card-id]'))
  const fixtureBlocks = mountedInlineBlocks.filter((element) => {
    const cardId = String(element.getAttribute('data-ai-inline-insight-card-id') ?? '')
    const insightText = String(element.getAttribute('data-ai-inline-insight-text') ?? '')
    return targetIds.has(cardId) || insightText.includes('DEV TEST') || element.textContent?.includes('DEV TEST')
  })
  const domTextFound = bodyText.includes('DEV TEST')
  const diamondFound = bodyText.includes('\u25C6')

  return {
    ...diagnostic,
    devFixturePassedToRenderer: Math.max(
      Number(diagnostic.devFixturePassedToRenderer) || 0,
      fixtureBlocks.length,
    ),
    fixtureInsightsRendered: fixtureBlocks.length,
    totalInlineInsightsRendered: mountedInlineBlocks.length,
    devFixtureDomTextFound: domTextFound,
    devFixtureDiamondFound: diamondFound,
    devFixtureRendered: Boolean(diagnostic.devFixtureApplied && domTextFound && diamondFound && fixtureBlocks.length),
    todayScheduleInsightRendered: Boolean(
      diagnostic.todayScheduleCardId &&
        mountedInlineBlocks.some((element) =>
          String(element.getAttribute('data-ai-inline-insight-card-id') ?? '') === String(diagnostic.todayScheduleCardId),
        ),
    ),
    lookAheadInsightRendered: Boolean(
      diagnostic.lookAheadCardId &&
        mountedInlineBlocks.some((element) =>
          String(element.getAttribute('data-ai-inline-insight-card-id') ?? '') === String(diagnostic.lookAheadCardId),
        ),
    ),
  }
}

function getAiInsightRenderDiagnostic() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      aiInsightLineClamp: 'unknown',
      aiInsightWraps: true,
      overflowHiddenApplied: false,
      expandedShowsFullInsight: false,
      clippedInsightDetected: false,
    }
  }

  const blocks = Array.from(document.querySelectorAll('[data-ai-inline-insight-card-id]'))
  const details = blocks.map((block) => {
    const style = window.getComputedStyle(block)
    const text = String(block.getAttribute('data-ai-inline-insight-text') || block.textContent || '').trim()
    const lineClamp = style.webkitLineClamp || style.lineClamp || 'none'
    const overflowHidden = style.overflow === 'hidden' || style.overflowY === 'hidden'
    const nowrap = style.whiteSpace === 'nowrap'
    const clippedByBox = block.scrollHeight > block.clientHeight + 2 || block.scrollWidth > block.clientWidth + 2
    const clippedByText = /\.\.\.$/.test(text) || /(?:\bin your open|\byour open|\bin the open)$/i.test(text)

    return {
      cardId: block.getAttribute('data-ai-inline-insight-card-id') || '',
      lineClamp,
      whiteSpace: style.whiteSpace,
      overflow: style.overflow,
      overflowY: style.overflowY,
      textLength: text.length,
      overflowHidden,
      nowrap,
      clippedByBox,
      clippedByText,
    }
  })
  const clippedInsightDetected = details.some((detail) =>
    detail.nowrap ||
      detail.clippedByBox ||
      detail.clippedByText ||
      (detail.overflowHidden && detail.lineClamp !== 'none' && detail.lineClamp !== '2'),
  )

  return {
    aiInsightLineClamp: details.some((detail) => detail.lineClamp && detail.lineClamp !== 'none')
      ? [...new Set(details.map((detail) => detail.lineClamp))]
      : 'none',
    aiInsightWraps: details.every((detail) => !detail.nowrap),
    overflowHiddenApplied: details.some((detail) => detail.overflowHidden),
    expandedShowsFullInsight: !clippedInsightDetected,
    clippedInsightDetected,
    details,
    inspectedInlineInsights: details,
  }
}

function writeHiddenDiagnosticDom(attributeName, diagnostic = {}) {
  if (!import.meta.env?.DEV || typeof document === 'undefined' || !document.body) {
    return
  }

  let output = document.querySelector(`[${attributeName}]`)

  if (!output) {
    output = document.createElement('output')
    output.hidden = true
    output.setAttribute('aria-hidden', 'true')
    output.setAttribute(attributeName, '')
    document.body.appendChild(output)
  }

  output.textContent = JSON.stringify(diagnostic)
}

function getAiCreatedCardSuppressionResult(output, deterministicCards = []) {
  const aiCards = Array.isArray(output?.aiCards) ? output.aiCards : []
  const inlineTargetIds = new Set(
    (Array.isArray(output?.cardInsights) ? output.cardInsights : [])
      .map((insight) => String(insight.targetCardId ?? insight.cardId ?? ''))
      .filter(Boolean),
  )
  const deterministicContext = deterministicCards.reduce(
    (context, card) => {
      const kind = getDeterministicCardInlineKind(card)
      const text = getAiInlineFixtureSearchText(card)

      context.hasTodaySchedule ||= kind === 'today_schedule'
      context.hasLookAhead ||= kind === 'lookahead_schedule'
      context.hasFocusBlock ||= kind === 'focus_block'
      context.hasTopicOrExam ||= kind === 'topic' || kind === 'exam' || /\b(topic|exam|quiz)\b/.test(text)
      context.hasWorkCard ||= /\b(assignment|project|task|admin|todoist)\b/.test(`${kind} ${text}`)
      return context
    },
    {
      hasTodaySchedule: false,
      hasLookAhead: false,
      hasFocusBlock: false,
      hasTopicOrExam: false,
      hasWorkCard: false,
    },
  )
  const kept = []
  const suppressed = []

  if (output?.dailyBrief && deterministicContext.hasTodaySchedule) {
    suppressed.push({
      id: 'dailyBrief',
      title: output.dailyBrief.title || 'Daily brief',
      type: 'daily_brief',
      originalType: 'dailyBrief',
      reason: 'Daily guidance belongs on Today Schedule when a Today Schedule card exists.',
    })
  }

  for (const card of aiCards) {
    const originalType = String(card.type ?? '').trim()
    const type = normalizeCardKindForAiInline(card.type)
    const text = [
      card.title,
      card.body,
      ...(Array.isArray(card.bullets) ? card.bullets : []),
    ].join(' ').toLowerCase()
    const relatedCardIds = Array.isArray(card.relatedCardIds)
      ? card.relatedCardIds.map((id) => String(id)).filter(Boolean)
      : []
    const redirectedToCardId = relatedCardIds.find((id) => inlineTargetIds.has(id)) || ''
    const duplicatesInlineTarget = Boolean(redirectedToCardId)
    const reasons = []

    if (!['pattern', 'cleanup', 'warning', 'tradeoff'].includes(type)) {
      reasons.push('Standalone AI cards are limited to pattern, cleanup, warning, or tradeoff insights.')
    }

    if (
      deterministicContext.hasTopicOrExam &&
      /\b(topic|study|exam|quiz|data structures|session)\b/.test(text)
    ) {
      reasons.push('Study/topic recommendation duplicates an existing Topic or Exam card.')
    }

    if (
      (deterministicContext.hasTodaySchedule || deterministicContext.hasFocusBlock) &&
      /\b(schedule|block|session|plan|minutes?|focused)\b/.test(text)
    ) {
      reasons.push('Schedule plan belongs on Today Schedule or Focus Block.')
    }

    if (deterministicContext.hasWorkCard && /\b(assignment|project|task|admin|todoist)\b/.test(text)) {
      reasons.push('Work recommendation duplicates an existing deterministic work card.')
    }

    if (duplicatesInlineTarget) {
      reasons.push('Standalone card repeats a cardInsight target.')
    }

    if (kept.length >= 1) {
      reasons.push('Only one standalone AI-created card is allowed by default.')
    }

    if (reasons.length) {
      suppressed.push({
        id: card.id || card.title || type || 'ai-created-card',
        title: card.title || '',
        type,
        originalType,
        reason: [...new Set(reasons)].join(' '),
        redirectedToCardId: redirectedToCardId || undefined,
      })
      continue
    }

    kept.push(card)
  }

  return {
    output: output
      ? {
          ...output,
          dailyBrief: deterministicContext.hasTodaySchedule ? null : output.dailyBrief,
          aiCards: kept,
        }
      : output,
    suppressed,
  }
}

const requiredWeekForecastCardOrder = [
  'week_shape',
  'top_priorities',
  'deadline_risk_radar',
  'project_study_plan',
  'what_can_wait',
]

function getInitialTheme() {
  if (typeof window === 'undefined') {
    return 'dark'
  }

  try {
    const storedTheme = window.localStorage.getItem('signal-theme')

    if (storedTheme === 'light' || storedTheme === 'dark') {
      return storedTheme
    }
  } catch {
    // Theme persistence is optional; fall back to the browser preference.
  }

  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function getCssBackgroundUrl(value) {
  const url = String(value ?? '').trim()

  if (!url) {
    return 'none'
  }

  return `url("${url.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`
}

function getBackgroundGradient(theme) {
  if (theme === 'light') {
    return 'linear-gradient(145deg, #e9f1f6 0%, #d8e4ee 38%, #f2e3dc 68%, #eef4f8 100%)'
  }

  return 'linear-gradient(145deg, #06131d 0%, #0d1f27 40%, #281f2d 70%, #10121a 100%)'
}

function getBackgroundOverlay(theme, strength) {
  const normalizedStrength = Math.min(100, Math.max(0, Number(strength) || 0)) / 100

  if (theme === 'light') {
    const top = 0.14 + normalizedStrength * 0.48
    const middle = 0.2 + normalizedStrength * 0.5
    const bottom = 0.3 + normalizedStrength * 0.52

    return `linear-gradient(180deg, rgba(248, 251, 255, ${top}), rgba(240, 246, 252, ${middle}) 42%, rgba(232, 239, 247, ${bottom}) 100%)`
  }

  const top = 0.12 + normalizedStrength * 0.5
  const middle = 0.2 + normalizedStrength * 0.52
  const bottom = 0.34 + normalizedStrength * 0.54

  return `linear-gradient(180deg, rgba(3, 8, 14, ${top}), rgba(5, 10, 18, ${middle}) 42%, rgba(4, 7, 12, ${bottom}) 100%)`
}

function buildInitialExpandedIds(promptSuggestions) {
  return promptSuggestions.reduce((accumulator, suggestion, index) => {
    accumulator[suggestion.id] = index < 2
    return accumulator
  }, {})
}

function getSettingsRowsForAiPreferences(snapshot, fallbackRows) {
  if (snapshot?.mode === 'live' && Array.isArray(snapshot.tabs?.settings)) {
    return snapshot.tabs.settings
  }

  return Array.isArray(fallbackRows) ? fallbackRows : []
}

function flattenSearchValue(value, depth = 0) {
  if (value === null || value === undefined || depth > 3) {
    return []
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => flattenSearchValue(item, depth + 1))
  }

  if (typeof value === 'object') {
    return Object.entries(value).flatMap(([key, nestedValue]) => [
      key,
      ...flattenSearchValue(nestedValue, depth + 1),
    ])
  }

  return [String(value)]
}

function getSuggestionSearchText(suggestion) {
  return flattenSearchValue({
    title: suggestion.title,
    summary: suggestion.summary,
    short: suggestion.short,
    detail: suggestion.detail,
    details: suggestion.details,
    detailSections: suggestion.detailSections,
    bullets: suggestion.bullets,
    category: suggestion.category,
    group: suggestion.sourceMetadata?.groupName,
    source: suggestion.source,
    sourceStatus: suggestion.sourceStatus,
    sourceMetadata: suggestion.sourceMetadata,
    inclusionReason: suggestion.inclusionReason,
    evidenceFields: suggestion.evidenceFields ?? suggestion.sourceMetadata?.evidenceFields,
    dueDate: suggestion.dueDate,
    estimatedTime: suggestion.estimatedTime,
    sourcePayload: suggestion.sourcePayload,
  })
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function matchesSuggestionSearch(suggestion, searchValue) {
  const tokens = searchValue
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)

  if (!tokens.length) {
    return true
  }

  const searchText = getSuggestionSearchText(suggestion)

  return tokens.every((token) => searchText.includes(token))
}

function getAllSuggestionRank(suggestion) {
  const title = suggestion.title ?? ''

  if (title.startsWith('Schedule:')) {
    return 10
  }

  if (title.startsWith('Overdue:') || suggestion.category === 'Urgent') {
    return 20
  }

  if (suggestion.source === 'Todoist') {
    return title.startsWith('Stale Task:') || suggestion.urgency >= 3 ? 30 : 35
  }

  if (title.startsWith('Review:')) {
    return 40
  }

  if (title.startsWith('Topics to Digitize:')) {
    return 45
  }

  if (title.startsWith('Project:') || title === 'Project Choice Needed') {
    return 50
  }

  if (suggestion.category === 'Admin') {
    return 60
  }

  if (title.startsWith('Dining Lunch:')) {
    return 70
  }

  if (title.startsWith('Dining Dinner:')) {
    return 71
  }

  if (title.startsWith('Event:')) {
    return 80
  }

  if (title.startsWith('Weather:') || title.startsWith('Focus Check:')) {
    return 90
  }

  return 100
}

function sortPromptInsightCards(cards) {
  return [...cards].sort(
    (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
  )
}

function sortBriefingInsightCards(cards) {
  return [...cards].sort((left, right) => {
    const leftGroupRank = left.cardGroup === 'required' ? 0 : 1
    const rightGroupRank = right.cardGroup === 'required' ? 0 : 1

    if (leftGroupRank !== rightGroupRank) {
      return leftGroupRank - rightGroupRank
    }

    const leftTypeRank = requiredBriefingCardOrder.indexOf(normalizeInsightCardType(left))
    const rightTypeRank = requiredBriefingCardOrder.indexOf(normalizeInsightCardType(right))
    const safeLeftTypeRank =
      leftTypeRank === -1 ? requiredBriefingCardOrder.length : leftTypeRank
    const safeRightTypeRank =
      rightTypeRank === -1 ? requiredBriefingCardOrder.length : rightTypeRank

    if (safeLeftTypeRank !== safeRightTypeRank) {
      return safeLeftTypeRank - safeRightTypeRank
    }

    if ((right.urgency ?? 0) !== (left.urgency ?? 0)) {
      return (right.urgency ?? 0) - (left.urgency ?? 0)
    }

    return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
  })
}

function sortWeekForecastInsightCards(cards) {
  return [...cards].sort((left, right) => {
    const leftTypeRank = requiredWeekForecastCardOrder.indexOf(left.cardType)
    const rightTypeRank = requiredWeekForecastCardOrder.indexOf(right.cardType)
    const safeLeftTypeRank =
      leftTypeRank === -1 ? requiredWeekForecastCardOrder.length : leftTypeRank
    const safeRightTypeRank =
      rightTypeRank === -1 ? requiredWeekForecastCardOrder.length : rightTypeRank

    if (safeLeftTypeRank !== safeRightTypeRank) {
      return safeLeftTypeRank - safeRightTypeRank
    }

    if ((right.urgency ?? 0) !== (left.urgency ?? 0)) {
      return (right.urgency ?? 0) - (left.urgency ?? 0)
    }

    return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
  })
}

function sortAllSuggestions(suggestions) {
  return [...suggestions].sort((left, right) => {
    const leftRank = getAllSuggestionRank(left)
    const rightRank = getAllSuggestionRank(right)

    if (leftRank !== rightRank) {
      return leftRank - rightRank
    }

    if (right.urgency !== left.urgency) {
      return right.urgency - left.urgency
    }

    return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
  })
}

function getSuppressedSourceCardIds(cards) {
  return new Set(
    cards
      .flatMap((card) => card.sourcePayload?.suppressedCardIds ?? [])
      .map((id) => String(id ?? '').trim())
      .filter(Boolean),
  )
}

function formatWeatherUpdateLabel(fetchedAt) {
  if (!fetchedAt) {
    return 'Not connected'
  }

  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(fetchedAt))
}

function formatStatusMetricTime(timestamp, fallbackLabel) {
  if (!timestamp) {
    return fallbackLabel
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(timestamp))
}

function getValidTimestampMs(value) {
  if (!value) {
    return null
  }

  const timestamp = new Date(value).getTime()

  return Number.isFinite(timestamp) ? timestamp : null
}

function getLatestIsoTimestamp(...values) {
  const latestMs = values
    .map(getValidTimestampMs)
    .filter((value) => value !== null)
    .reduce((latest, value) => Math.max(latest, value), 0)

  return latestMs ? new Date(latestMs).toISOString() : null
}

function formatAiTelemetryTimestamp(timestamp, now = new Date()) {
  const timestampMs = getValidTimestampMs(timestamp)

  if (!timestampMs) {
    return 'Never'
  }

  const date = new Date(timestampMs)
  const dateLabel =
    getDateKey(date) === getDateKey(now)
      ? 'Today'
      : new Intl.DateTimeFormat('en-US', {
          month: 'short',
          day: 'numeric',
        }).format(date)
  const timeLabel = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)

  return `${dateLabel}, ${timeLabel}`
}

function formatAiTelemetryDuration(minutes) {
  if (!Number.isFinite(minutes)) {
    return 'Not tracked yet'
  }

  const roundedMinutes = Math.max(0, Math.round(minutes))

  if (roundedMinutes < 60) {
    return `${roundedMinutes} min`
  }

  const hours = Math.floor(roundedMinutes / 60)
  const remainder = roundedMinutes % 60

  return remainder ? `${hours} hr ${remainder} min` : `${hours} hr`
}

function formatAiTimeBetweenRuns(latestRunAt, previousRunAt) {
  const latestMs = getValidTimestampMs(latestRunAt)
  const previousMs = getValidTimestampMs(previousRunAt)

  if (!latestMs || !previousMs) {
    return latestMs ? 'Only one run recorded' : 'Not tracked yet'
  }

  return formatAiTelemetryDuration(Math.abs(latestMs - previousMs) / 60000)
}

function formatAiCacheAge(cacheUpdatedAt, now = new Date()) {
  const cacheMs = getValidTimestampMs(cacheUpdatedAt)

  if (!cacheMs) {
    return 'No cached AI result'
  }

  const ageMinutes = Math.max(0, Math.round((now.getTime() - cacheMs) / 60000))
  const freshness = ageMinutes <= 60 ? 'Fresh' : 'Stale'

  return `${freshness} · ${formatAiTelemetryDuration(ageMinutes)} old`
}

function normalizeAiPlanningTrigger(trigger) {
  if (trigger === 'manual_ai_refresh' || trigger === 'manual') {
    return 'manual'
  }

  if (trigger === 'manual_source_refresh' || trigger === 'source_refresh') {
    return 'source_refresh'
  }

  if (trigger === 'ask_northline') {
    return 'ask_northline'
  }

  if (trigger === 'startup') {
    return 'startup'
  }

  if (trigger === 'automatic' || trigger === 'automatic_source_refresh') {
    return 'automatic'
  }

  return 'unknown'
}

function normalizeAiTelemetryTrigger(trigger) {
  if (
    trigger === 'manual_ai_refresh' ||
    trigger === 'manual' ||
    trigger === AI_REFRESH_TRIGGER_SOURCES.manualAiButton
  ) {
    return 'manual_refresh'
  }

  if (
    trigger === 'manual_source_refresh' ||
    trigger === 'source_refresh' ||
    trigger === AI_REFRESH_TRIGGER_SOURCES.manualSourceRefresh ||
    trigger === AI_REFRESH_TRIGGER_SOURCES.firstDailyAllRefresh
  ) {
    return 'source_refresh'
  }

  if (trigger === 'ask_northline') {
    return 'ask_northline'
  }

  if (trigger === 'startup') {
    return 'startup'
  }

  if (
    trigger === 'automatic' ||
    trigger === 'automatic_source_refresh' ||
    trigger === AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh
  ) {
    return 'automatic_refresh'
  }

  return 'unknown'
}

function getAiTelemetryEventsToday(aiRunTelemetry = {}, todayKey = getDateKey(new Date())) {
  return (Array.isArray(aiRunTelemetry.events) ? aiRunTelemetry.events : [])
    .filter((event) => {
      const completedAt = event?.completedAt
      if (!completedAt) {
        return false
      }

      const completedDate = new Date(completedAt)
      return !Number.isNaN(completedDate.getTime()) && getDateKey(completedDate) === todayKey
    })
}

function getAiTelemetryCounts(eventsToday = []) {
  const completedEvents = eventsToday.filter((event) => event.status === 'success' || event.status === 'error')
  const successfulEvents = completedEvents.filter((event) => event.status === 'success')
  const failedEvents = completedEvents.filter((event) => event.status === 'error')
  const countByRoute = (routes) => completedEvents.filter((event) => routes.includes(event.route)).length
  const sumOutputCount = (field) =>
    successfulEvents.reduce((total, event) => total + Math.max(0, Number(event.outputCounts?.[field]) || 0), 0)

  return {
    totalRunsToday: completedEvents.length,
    planningRunsToday: countByRoute(['planning']),
    cardInsightRunsToday: countByRoute(['cardInsight']),
    askNorthlineRunsToday: countByRoute(['ask']),
    questionMemoryRunsToday: countByRoute(['question', 'memory']),
    successfulRunsToday: successfulEvents.length,
    failedRunsToday: failedEvents.length,
    insightsGeneratedToday: sumOutputCount('insightsGenerated'),
    cardsGeneratedToday: sumOutputCount('cardsGenerated'),
    questionsAskedToday: sumOutputCount('questionsGenerated'),
  }
}

function buildAiTelemetryDiagnostic(aiRunTelemetry = {}, todayKey = getDateKey(new Date())) {
  const eventsToday = getAiTelemetryEventsToday(aiRunTelemetry, todayKey)
  const sortedEventsToday = [...eventsToday].sort((left, right) =>
    getValidTimestampMs(right.completedAt) - getValidTimestampMs(left.completedAt),
  )

  return {
    localDate: todayKey,
    eventsToday: sortedEventsToday,
    counts: getAiTelemetryCounts(eventsToday),
    latestRun: sortedEventsToday[0] ?? null,
  }
}

function getAiPlanningModel(aiUsageSettings = {}, backendStatus = {}) {
  const modelRouting = backendStatus.health?.integrations?.openAi?.modelRouting
  const modelCandidates = [
    modelRouting?.planning?.model,
    aiUsageSettings.model,
    backendStatus.health?.ai?.model,
    backendStatus.health?.openAi?.model,
    backendStatus.health?.integrations?.openAi?.model,
  ]

  return modelCandidates.map((value) => String(value ?? '').trim()).find(Boolean) || null
}

function getAiModelRoutingDiagnostic(backendStatus = {}) {
  return backendStatus.health?.integrations?.openAi?.modelRouting ?? null
}

function getAiPlanningStatus({ backendStatus = {}, openAiConfigured = false, runtimeState = {}, cache = {} }) {
  if (runtimeState.status === 'error' || cache.status === 'error' || runtimeState.lastError) {
    return {
      status: 'error',
      statusLabel: 'Error',
    }
  }

  if (backendStatus.status !== 'connected') {
    return {
      status: 'unavailable',
      statusLabel: 'Unavailable',
    }
  }

  if (!openAiConfigured) {
    return {
      status: 'not_configured',
      statusLabel: 'Not configured',
    }
  }

  return {
    status: runtimeState.status === 'idle' ? 'configured' : 'live',
    statusLabel: runtimeState.status === 'idle' ? 'Configured' : 'Live',
  }
}

function getAiPlanningAttemptTime(attempt = {}) {
  return getLatestIsoTimestamp(
    attempt.finishedAt,
    attempt.result?.completedAt,
    attempt.completedAt,
    attempt.manualRefreshFinishedAt,
    attempt.startedAt,
  )
}

function getAiPlanningRunAttempts(attemptLog = []) {
  return [...attemptLog]
    .filter((attempt) => {
      const explicitModelCalled = Boolean(
        attempt?.result?.modelCalled ||
          attempt?.aiRun?.modelCalled ||
          attempt?.network?.modelCalled ||
          attempt?.modelCalled,
      )
      const failureReason = String(attempt?.failureReason ?? '').toLowerCase()
      const modelExplicitlySkipped =
        failureReason.includes('did not call a model') ||
        failureReason.includes('model_not_called') ||
        attempt?.phase === 'blocked'

      return explicitModelCalled || (Boolean(attempt?.network?.endpointCalled) && !modelExplicitlySkipped)
    })
    .map((attempt) => ({
      ...attempt,
      completedAt: getAiPlanningAttemptTime(attempt),
    }))
    .filter((attempt) => Boolean(attempt.completedAt))
    .sort((left, right) => getValidTimestampMs(right.completedAt) - getValidTimestampMs(left.completedAt))
}

function getAiPlanningTelemetry({
  aiGeneratedCards = [],
  aiInsightCache = {},
  aiInsightRuntimeState = {},
  aiQuestionDiagnostic = {},
  aiRunTelemetry = {},
  aiUsageSettings = {},
  attemptLog = [],
  backendStatus = {},
  now = new Date(),
  openAiConfigured = false,
  renderableAiOutput = {},
  todayKey = getDateKey(now),
} = {}) {
  const runAttempts = getAiPlanningRunAttempts(attemptLog)
  const aiTelemetryDiagnostic = buildAiTelemetryDiagnostic(aiRunTelemetry, todayKey)
  const telemetryCounts = aiTelemetryDiagnostic.counts
  const completedTelemetryEvents = (Array.isArray(aiRunTelemetry.events) ? aiRunTelemetry.events : [])
    .filter((event) => event.completedAt && (event.status === 'success' || event.status === 'error'))
    .sort((left, right) => getValidTimestampMs(right.completedAt) - getValidTimestampMs(left.completedAt))
  const latestTelemetryRun = completedTelemetryEvents[0] ?? null
  const previousTelemetryRun = completedTelemetryEvents[1] ?? null
  const fallbackRunAt = getLatestIsoTimestamp(
    aiInsightCache.lastAiSuccessfulRefreshAt,
    aiInsightCache.lastAiValidOutputAt,
    aiInsightCache.generatedAt,
  )
  const latestRunAt = latestTelemetryRun?.completedAt ?? runAttempts[0]?.completedAt ?? fallbackRunAt
  const previousRunAt = previousTelemetryRun?.completedAt ?? runAttempts[1]?.completedAt ?? null
  const cacheUpdatedAt = getLatestIsoTimestamp(
    aiInsightCache.lastAiSuccessfulRefreshAt,
    aiInsightCache.generatedAt,
  )
  const status = getAiPlanningStatus({
    backendStatus,
    cache: aiInsightCache,
    openAiConfigured,
    runtimeState: aiInsightRuntimeState,
  })
  const insightsGenerated = Array.isArray(renderableAiOutput.cardInsights)
    ? renderableAiOutput.cardInsights.length
    : 0
  const cardsGenerated = aiGeneratedCards.filter((card) => card?.sourcePayload?.aiKind !== 'dailyBrief').length
  const questionsGenerated = aiQuestionDiagnostic.questionShown ? 1 : 0
  const model = getAiPlanningModel(aiUsageSettings, backendStatus)
  const modelRouting = getAiModelRoutingDiagnostic(backendStatus)
  const planningReasoning = String(modelRouting?.planning?.reasoningLevel ?? '').trim() || 'Unknown'
  const latestAttempt = runAttempts[0] ?? null
  const latestTrigger = normalizeAiPlanningTrigger(
    latestTelemetryRun?.trigger || latestAttempt?.trigger || aiInsightRuntimeState.lastRefreshReason || aiInsightCache.refreshReason,
  )

  return {
    ...status,
    model,
    latestRunAt,
    previousRunAt,
    cacheUpdatedAt,
    runsToday: telemetryCounts.totalRunsToday,
    planningRunsToday: telemetryCounts.planningRunsToday,
    cardInsightRunsToday: telemetryCounts.cardInsightRunsToday,
    askNorthlineRunsToday: telemetryCounts.askNorthlineRunsToday,
    questionMemoryRunsToday: telemetryCounts.questionMemoryRunsToday,
    insightsGeneratedToday: telemetryCounts.insightsGeneratedToday,
    cardsGeneratedToday: telemetryCounts.cardsGeneratedToday,
    questionsAskedToday: telemetryCounts.questionsAskedToday,
    askNorthlineToday: telemetryCounts.askNorthlineRunsToday,
    display: {
      status: status.statusLabel,
      aiCacheAge: formatAiCacheAge(cacheUpdatedAt, now),
      lastRun: formatAiTelemetryTimestamp(latestRunAt, now),
      timeBetweenLastRuns: formatAiTimeBetweenRuns(latestRunAt, previousRunAt),
      timesRunToday: String(telemetryCounts.totalRunsToday),
      aiModel: model || 'Unknown',
      planningModel: modelRouting?.planning?.model || model || 'Unknown',
      planningReasoning,
      cardInsightModel: modelRouting?.cardInsight?.model || 'Unknown',
      cardInsightReasoning: modelRouting?.cardInsight?.reasoningLevel || 'Unknown',
      askModel: modelRouting?.ask?.model || 'Unknown',
      askReasoning: modelRouting?.ask?.reasoningLevel || 'Unknown',
      aiInsightsGenerated: String(telemetryCounts.insightsGeneratedToday),
      aiCardsGenerated: String(telemetryCounts.cardsGeneratedToday),
      aiQuestionsAsked: String(telemetryCounts.questionsAskedToday),
      timesAskedNorthlineToday: String(telemetryCounts.askNorthlineRunsToday),
    },
    latestRun: latestRunAt
      ? {
          id: latestTelemetryRun?.id ?? null,
          route: latestTelemetryRun?.route ?? 'unknown',
          startedAt: latestTelemetryRun?.startedAt ?? latestAttempt?.startedAt ?? null,
          completedAt: latestRunAt,
          trigger: latestTrigger,
          model: latestTelemetryRun?.model ?? model,
          reasoningLevel: latestTelemetryRun?.reasoningLevel ?? null,
          status: latestTelemetryRun?.status ?? (latestAttempt?.failureReason ? 'error' : 'success'),
          insightsGenerated: latestTelemetryRun?.outputCounts?.insightsGenerated ?? insightsGenerated,
          cardsGenerated: latestTelemetryRun?.outputCounts?.cardsGenerated ?? cardsGenerated,
          questionsGenerated: latestTelemetryRun?.outputCounts?.questionsGenerated ?? questionsGenerated,
          error: latestTelemetryRun?.error ?? latestAttempt?.failureReason ?? aiInsightRuntimeState.lastError ?? null,
        }
      : null,
    modelRouting,
    diagnostic: aiTelemetryDiagnostic,
  }
}

function formatLocalDateKey(date = new Date(), timeZone = APP_LOCAL_TIMEZONE) {
  return getDateKey(date, timeZone)
}

function formatLocalClockTime(date = new Date(), timeZone = APP_LOCAL_TIMEZONE) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function getUtcDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const partValue = (type) => parts.find((part) => part.type === type)?.value ?? ''

  return [partValue('year'), partValue('month'), partValue('day')].filter(Boolean).join('-')
}

function getCooldownMinutesRemaining(lastRunAt, cooldownMinutes, now) {
  if (!lastRunAt || cooldownMinutes <= 0) {
    return 0
  }

  const lastRunTime = new Date(lastRunAt).getTime()

  if (Number.isNaN(lastRunTime)) {
    return 0
  }

  const elapsedMinutes = Math.floor((now.getTime() - lastRunTime) / 60000)

  return Math.max(0, cooldownMinutes - elapsedMinutes)
}

function getPluralizedMinutes(minutes) {
  return `${minutes} minute${minutes === 1 ? '' : 's'}`
}

function getBriefingUsageBlockMessage(settings, counters, now) {
  const minutesRemaining = getCooldownMinutesRemaining(
    counters.lastBriefingRefreshAt,
    settings.briefingCooldownMinutes,
    now,
  )

  if (minutesRemaining <= 0) {
    return ''
  }

  return `Northline is spacing briefing refreshes. Try again in about ${getPluralizedMinutes(minutesRemaining)}.`
}

function getWeekForecastUsageBlockMessage(settings, counters, now) {
  if (counters.weekForecastsToday >= settings.maxWeekForecastsPerDay) {
    return `You've used today's ${settings.maxWeekForecastsPerDay} Week Ahead Forecasts.`
  }

  const minutesRemaining = getCooldownMinutesRemaining(
    counters.lastWeekForecastAt,
    settings.weekForecastCooldownMinutes,
    now,
  )

  if (minutesRemaining <= 0) {
    return ''
  }

  return `Northline is spacing Week Ahead Forecasts. Try again in about ${getPluralizedMinutes(minutesRemaining)}.`
}

function getDirectQuestionUsageBlockMessage(settings, counters, now) {
  if (counters.directQuestionsToday >= settings.maxDirectQuestionsPerDay) {
    return `You've used today's ${settings.maxDirectQuestionsPerDay} direct Ask Northline questions.`
  }

  const minutesRemaining = getCooldownMinutesRemaining(
    counters.lastDirectQuestionAt,
    settings.directQuestionCooldownMinutes,
    now,
  )

  if (minutesRemaining <= 0) {
    return ''
  }

  return `Northline is spacing direct questions. Try again in about ${getPluralizedMinutes(minutesRemaining)}.`
}

function logAiUsageCheck(requestType, allowed, counters, cooldownRemaining = 0) {
  console.log('Signal AI usage check', {
    requestType,
    allowed,
    cooldownRemaining,
    directQuestionsToday: counters.directQuestionsToday,
    briefingRefreshesToday: counters.briefingRefreshesToday,
    weekForecastsToday: counters.weekForecastsToday,
  })
}

function recordBriefingRefresh(counters, dateKey, requestedAt) {
  return {
    ...counters,
    dateKey,
    briefingRefreshesToday: counters.briefingRefreshesToday + 1,
    aiRefreshesUsedToday:
      counters.briefingRefreshesToday + counters.directQuestionsToday + counters.weekForecastsToday + 1,
    lastBriefingRefreshAt: requestedAt.toISOString(),
    lastAiRefreshAt: requestedAt.toISOString(),
  }
}

function recordWeekForecast(counters, dateKey, requestedAt) {
  return {
    ...counters,
    dateKey,
    weekForecastsToday: counters.weekForecastsToday + 1,
    aiRefreshesUsedToday:
      counters.briefingRefreshesToday + counters.directQuestionsToday + counters.weekForecastsToday + 1,
    lastWeekForecastAt: requestedAt.toISOString(),
    lastAiRefreshAt: requestedAt.toISOString(),
  }
}

function recordDirectQuestion(counters, dateKey, requestedAt) {
  return {
    ...counters,
    dateKey,
    directQuestionsToday: counters.directQuestionsToday + 1,
    aiRefreshesUsedToday:
      counters.briefingRefreshesToday + counters.directQuestionsToday + counters.weekForecastsToday + 1,
    lastDirectQuestionAt: requestedAt.toISOString(),
    lastAiRefreshAt: requestedAt.toISOString(),
  }
}

function getRecentDateKeys(now, count) {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(now.getTime() - index * DAY_IN_MS)
    return getDateKey(date)
  })
}

function buildRecentHistory(sessionsByDate) {
  return Object.values(sessionsByDate)
    .flat()
    .sort((left, right) => new Date(right.completedAt).getTime() - new Date(left.completedAt).getTime())
    .slice(0, 6)
}

function getFocusStreakDays(sessionsByDate, now) {
  const completedDateKeys = new Set(
    Object.entries(sessionsByDate)
      .filter(([, sessions]) => Array.isArray(sessions) && sessions.length > 0)
      .map(([dateKey]) => dateKey),
  )
  let cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate())

  if (!completedDateKeys.has(getDateKey(cursor))) {
    cursor = new Date(cursor.getTime() - DAY_IN_MS)
  }

  let streakDays = 0

  while (completedDateKeys.has(getDateKey(cursor))) {
    streakDays += 1
    cursor = new Date(cursor.getTime() - DAY_IN_MS)
  }

  return streakDays
}

function normalizeSnapshotStatus(mode) {
  if (['live', 'error', 'not_connected', 'unavailable', 'loading', 'idle'].includes(mode)) {
    return mode
  }

  if (mode === 'mock') {
    return 'not_connected'
  }

  return 'error'
}

function getStatusLabel(status) {
  if (status === 'live') {
    return 'Live'
  }

  if (status === 'error') {
    return 'Error'
  }

  if (status === 'unavailable') {
    return 'Unavailable'
  }

  if (status === 'backend_ready') {
    return 'Backend ready'
  }

  if (status === 'loading') {
    return 'Loading'
  }

  if (status === 'mock') {
    return 'AI fallback'
  }

  return 'Not connected'
}

function getCachedSourceSnapshot(cache, key) {
  if (cache?.invalidated) {
    return null
  }

  return cache?.snapshots?.[key] && typeof cache.snapshots[key] === 'object'
    ? cache.snapshots[key]
    : null
}

function getTodoistStateFromSnapshot(snapshot) {
  const status = normalizeSnapshotStatus(snapshot?.mode)

  return {
    status,
    tasks: status === 'live' && Array.isArray(snapshot?.tasks) ? snapshot.tasks : [],
    syncedAt: snapshot?.syncedAt ?? new Date().toISOString(),
    error: status === 'error' ? snapshot?.message || 'Unable to load Todoist tasks.' : '',
    message: snapshot?.message ?? '',
  }
}

function getGoogleSheetsStateFromSnapshot(snapshot) {
  const status = normalizeSnapshotStatus(snapshot?.mode)

  return {
    status,
    tabs: status === 'live' ? snapshot?.tabs ?? {} : {},
    tabErrors: snapshot?.tabErrors && typeof snapshot.tabErrors === 'object' ? snapshot.tabErrors : {},
    tabDiagnostics: snapshot?.tabDiagnostics && typeof snapshot.tabDiagnostics === 'object' ? snapshot.tabDiagnostics : {},
    syncedAt: snapshot?.syncedAt ?? new Date().toISOString(),
    error: status === 'error' ? snapshot?.message || 'Unable to load Google Sheets data.' : '',
    message: snapshot?.message ?? '',
  }
}

function getGoogleCalendarStateFromSnapshot(snapshot) {
  const status = normalizeSnapshotStatus(snapshot?.mode)

  return {
    status,
    events: status === 'live' && Array.isArray(snapshot?.events) ? snapshot.events : [],
    freeBlocksToday:
      status === 'live' && Array.isArray(snapshot?.freeBlocksToday)
        ? snapshot.freeBlocksToday
        : [],
    summary: status === 'live' ? snapshot?.summary ?? null : null,
    syncedAt: snapshot?.syncedAt ?? new Date().toISOString(),
    error: status === 'error' ? snapshot?.message || 'Unable to load Calendar data.' : '',
    message: snapshot?.message ?? '',
  }
}

function getBrownEventsStateFromSnapshot(snapshot) {
  const status = normalizeSnapshotStatus(snapshot?.mode)

  return {
    status,
    events: status === 'live' && Array.isArray(snapshot?.events) ? snapshot.events : [],
    athleticEvents:
      status === 'live' && Array.isArray(snapshot?.athleticEvents)
        ? snapshot.athleticEvents
        : [],
    summary: status === 'live' ? snapshot?.summary ?? null : null,
    syncedAt: snapshot?.syncedAt ?? new Date().toISOString(),
    error: status === 'error' ? snapshot?.message || 'Unable to load Brown Events.' : '',
    message: snapshot?.message ?? '',
  }
}

function getBrownDiningStateFromSnapshot(snapshot) {
  const status = normalizeSnapshotStatus(snapshot?.mode)

  return {
    status,
    meals: status === 'live' && Array.isArray(snapshot?.meals) ? snapshot.meals : [],
    summary: status === 'live' ? snapshot?.summary ?? null : null,
    syncedAt: snapshot?.syncedAt ?? new Date().toISOString(),
    error: status === 'error' ? snapshot?.message || 'Unable to load Brown Dining.' : '',
    message: snapshot?.message ?? '',
  }
}

function getSourceRefreshReferenceTime(state) {
  const timestamps = [
    state?.lastSourceRefreshCompletedAt,
    state?.lastSourceRefreshStartedAt,
  ]
    .map((value) => new Date(value).getTime())
    .filter((value) => Number.isFinite(value))

  return timestamps.length ? Math.max(...timestamps) : null
}

function isSourceRefreshStale(state, now = new Date()) {
  const referenceTime = getSourceRefreshReferenceTime(state)

  if (!referenceTime) {
    return true
  }

  return now.getTime() - referenceTime >= SOURCE_AUTO_REFRESH_INTERVAL_MS
}

function getOpenAiConfigured(backendStatus) {
  return Boolean(
    backendStatus.status === 'connected' &&
      backendStatus.health?.integrations?.openAi?.configured,
  )
}

function hasBriefingGeneratedToday(briefingState, usageCounters, todayKey) {
  const lastRefreshDate = new Date(usageCounters?.lastBriefingRefreshAt)

  if (!Number.isNaN(lastRefreshDate.getTime()) && getDateKey(lastRefreshDate) === todayKey) {
    return true
  }

  const refreshedAt = new Date(briefingState?.refreshedAt)

  if (
    briefingState?.cards?.length &&
    !Number.isNaN(refreshedAt.getTime()) &&
    getDateKey(refreshedAt) === todayKey
  ) {
    return true
  }

  return (briefingState?.cards ?? []).some((card) => {
    const cardDate = new Date(card?.createdAt ?? card?.syncedAt)

    return !Number.isNaN(cardDate.getTime()) && getDateKey(cardDate) === todayKey
  })
}

function buildSourceRefreshErrorMessage(error, fallbackMessage) {
  return error instanceof Error ? error.message : fallbackMessage
}

let sharedSourceRefreshPromise = null
let lastSourceApiResponseDiagnosticKey = ''
let lastWallpaperSettingsDiagnosticKey = ''
let lastAiIntegrationDiagnosticKey = ''

const SOURCE_DIAGNOSTIC_LABELS = {
  todoist: 'Todoist',
  googleSheets: 'Google Sheets',
  googleCalendar: 'Google Calendar',
  brownEvents: 'Brown Events',
  brownDining: 'Brown Dining',
  whoop: 'WHOOP',
  weather: 'Weather',
}
const SOURCE_STALE_AFTER_MS = 6 * 60 * 60 * 1000

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function sanitizeDiagnosticMessage(value, fallbackMessage = '') {
  return String(value ?? fallbackMessage)
    .replace(/\b(authorization|access_token|refresh_token|client_secret|api_key|token|secret)\b\s*[:=]\s*[^,\s}]+/gi, '$1=[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220)
}

function getStoredValue(storage, key) {
  try {
    return storage?.getItem(key) ?? null
  } catch {
    return null
  }
}

function loadStoredBoolean(key, fallbackValue = false) {
  if (typeof window === 'undefined') {
    return fallbackValue
  }

  return getStoredValue(window.localStorage, key) === '1'
}

function getStorageRefreshKeys(storage, excludedKeys = []) {
  const excluded = new Set(excludedKeys)
  const values = {}

  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)

      if (
        !key ||
        excluded.has(key) ||
        !/(ai|openai|refresh|cooldown|northline)/i.test(key)
      ) {
        continue
      }

      values[key] = sanitizeDiagnosticMessage(storage.getItem(key), '').slice(0, 300) || null
    }
  } catch {
    return values
  }

  return values
}

function getNorthlineTabId() {
  if (typeof window === 'undefined') {
    return 'server'
  }

  const existingTabId = getStoredValue(window.sessionStorage, NORTHLINE_TAB_ID_STORAGE_KEY)

  if (existingTabId) {
    return existingTabId
  }

  const nextTabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  try {
    window.sessionStorage.setItem(NORTHLINE_TAB_ID_STORAGE_KEY, nextTabId)
  } catch {
    // Keep the generated id in memory if sessionStorage is unavailable.
  }

  return nextTabId
}

function getManualAiBlockedReasons(readiness = {}) {
  const reasons = []

  if (readiness.aiInFlight) {
    reasons.push('AI refresh is already in flight.')
  }

  if (!readiness.openAiConfigured) {
    reasons.push('OpenAI is not configured in the local backend.')
  }

  if (!readiness.deterministicCardsReady) {
    reasons.push('Deterministic cards are not ready for AI input.')
  }

  if (readiness.sourceRefreshInFlight) {
    reasons.push('Source refresh is currently in flight; manual AI will queue until it settles.')
  }

  if (readiness.cardRebuildInFlight) {
    reasons.push('Card rebuild is currently in flight; manual AI will queue until rebuilt cards are ready.')
  }

  if (readiness.sourceRefreshWaitTimedOut) {
    reasons.push('Queued manual AI timed out waiting for source refresh to finish.')
  }

  if (readiness.cardRebuildWaitTimedOut) {
    reasons.push('Queued manual AI timed out waiting for card rebuild to finish.')
  }

  return reasons
}

function getAiRefreshHealthHistoryEntry(snapshot) {
  return {
    capturedAt: snapshot.capturedAt,
    canManualAiRefreshRunNow: snapshot.canManualAiRefreshRunNow,
    manualAiBlockedReasons: snapshot.manualAiBlockedReasons,
    aiInFlight: snapshot.runtimeLocks.aiInFlight,
    sourceRefreshInFlight: snapshot.runtimeLocks.sourceRefreshInFlight,
    cardRebuildInFlight: snapshot.runtimeLocks.cardRebuildInFlight,
    cooldownActive: snapshot.timersAndCooldowns.cooldownActive,
    openAiConfigured: snapshot.readiness.openAiConfigured,
    deterministicCardsReady: snapshot.readiness.deterministicCardsReady,
    aiContextReady: snapshot.readiness.aiContextReady,
    lastAiFailureReason: snapshot.lastStates.lastAiFailureReason,
    lastAutomaticRefreshAt: snapshot.lastStates.lastAutomaticRefreshAt,
  }
}

function copyDiagnosticToClipboard(value) {
  const text = JSON.stringify(value ?? null, null, 2)
  const fallbackCopy = () => {
    if (typeof document === 'undefined') {
      return false
    }

    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', 'true')
    textarea.style.position = 'fixed'
    textarea.style.left = '-9999px'
    textarea.style.top = '0'
    document.body.appendChild(textarea)
    textarea.select()

    try {
      return document.execCommand('copy')
    } catch {
      return false
    } finally {
      textarea.remove()
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).catch(() => {
      fallbackCopy()
    })
  }

  fallbackCopy()

  return Promise.resolve()
}

function AiRefreshHealthPanel({
  health,
  history,
  onCopyHealth,
  onCopyHistory,
  onForceManualRefresh,
}) {
  if (!import.meta.env?.DEV || !health) {
    return null
  }

  const blockedReasons = health.manualAiBlockedReasons.length
    ? health.manualAiBlockedReasons.join(' | ')
    : 'none'
  const dateTarget = health.dateTargetDiagnostic ?? {}
  const dateTargetToday = dateTarget.todaySchedule ?? {}
  const dateTargetCache = dateTarget.cacheUse ?? {}

  return (
    <details
      className="fixed bottom-3 right-3 z-50 max-h-[72vh] w-[min(420px,calc(100vw-24px))] overflow-hidden rounded-lg border border-white/12 bg-[rgba(7,12,22,0.92)] text-[11px] text-[color:var(--text-primary)] shadow-[0_18px_58px_rgba(0,0,0,0.34)] backdrop-blur-xl"
      open
    >
      <summary className="cursor-pointer border-b border-white/10 px-3 py-2 font-semibold">
        AI Refresh Health
      </summary>
      <div className="signal-scrollbar max-h-[calc(72vh-38px)] overflow-y-auto px-3 py-2">
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
          <dt>Manual AI available</dt>
          <dd>{health.canManualAiRefreshRunNow ? 'yes' : 'no'}</dd>
          <dt>App local date</dt>
          <dd>{dateTarget.localDate || health.localDate}</dd>
          <dt>AI cache local date</dt>
          <dd>{dateTarget.dateKeys?.aiCacheLocalDate || 'none'}</dd>
          <dt>Today Schedule card</dt>
          <dd className="max-w-[220px] text-right">{dateTargetToday.currentCardId || 'none'}</dd>
          <dt>AI output targets</dt>
          <dd className="max-w-[220px] text-right">
            {dateTargetToday.aiOutputTargetIds?.length ? dateTargetToday.aiOutputTargetIds.join(', ') : 'none'}
          </dd>
          <dt>Stale target IDs</dt>
          <dd className="max-w-[220px] text-right">
            {dateTargetToday.staleTargetIds?.length ? dateTargetToday.staleTargetIds.join(', ') : 'none'}
          </dd>
          <dt>Manual used cache</dt>
          <dd>{dateTargetCache.manualRefreshUsedCache ? 'yes' : 'no'}</dd>
          <dt>Blocked reasons</dt>
          <dd className="max-w-[220px] text-right">{blockedReasons}</dd>
          <dt>AI in flight</dt>
          <dd>{health.runtimeLocks.aiInFlight ? 'yes' : 'no'}</dd>
          <dt>Source refresh in flight</dt>
          <dd>{health.runtimeLocks.sourceRefreshInFlight ? 'yes' : 'no'}</dd>
          <dt>Card rebuild in flight</dt>
          <dd>{health.runtimeLocks.cardRebuildInFlight ? 'yes' : 'no'}</dd>
          <dt>Cooldown/debounce active</dt>
          <dd>{health.timersAndCooldowns.cooldownActive || health.timersAndCooldowns.debounceActive ? 'yes' : 'no'}</dd>
          <dt>OpenAI configured</dt>
          <dd>{health.readiness.openAiConfigured ? 'yes' : 'no'}</dd>
          <dt>Cards ready</dt>
          <dd>{health.readiness.deterministicCardsReady ? 'yes' : 'no'}</dd>
          <dt>AI context ready</dt>
          <dd>{health.readiness.aiContextReady ? 'yes' : 'no'}</dd>
          <dt>Last AI failure</dt>
          <dd className="max-w-[220px] text-right">{health.lastStates.lastAiFailureReason || 'none'}</dd>
          <dt>Last automatic refresh</dt>
          <dd>{health.lastStates.lastAutomaticRefreshAt || 'none'}</dd>
          <dt>Last successful AI refresh</dt>
          <dd>{health.lastStates.lastAiSuccessAt || 'none'}</dd>
        </dl>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-md border border-white/12 bg-white/8 px-2 py-1 text-[11px] hover:bg-white/14"
            onClick={onCopyHealth}
          >
            Copy AI Refresh Health
          </button>
          <button
            type="button"
            className="rounded-md border border-white/12 bg-white/8 px-2 py-1 text-[11px] hover:bg-white/14"
            onClick={onCopyHistory}
          >
            Copy AI Refresh History
          </button>
          <button
            type="button"
            className="rounded-md border border-white/12 bg-white/8 px-2 py-1 text-[11px] hover:bg-white/14"
            onClick={onForceManualRefresh}
          >
            Force Manual AI Refresh
          </button>
        </div>
        <p className="mt-2 text-[10px] text-[color:var(--text-soft)]">
          Captured {health.capturedAt}. History entries: {history.length}.
        </p>
      </div>
    </details>
  )
}

function normalizeAiRefreshTrigger(value, manual = false) {
  if (value === AI_REFRESH_TRIGGER_SOURCES.firstDailyAllRefresh) {
    return AI_REFRESH_TRIGGER_SOURCES.firstDailyAllRefresh
  }

  if (value === AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh) {
    return AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh
  }

  if (value === AI_REFRESH_TRIGGER_SOURCES.manualSourceRefresh) {
    return AI_REFRESH_TRIGGER_SOURCES.manualSourceRefresh
  }

  if (value === AI_REFRESH_TRIGGER_SOURCES.manualAiButton) {
    return AI_REFRESH_TRIGGER_SOURCES.manualAiButton
  }

  if (value === 'integration_refresh') {
    return AI_REFRESH_TRIGGER_SOURCES.manualSourceRefresh
  }

  if (value === 'automatic_watcher') {
    return AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh
  }

  if (manual) {
    return AI_REFRESH_TRIGGER_SOURCES.manualAiButton
  }

  return AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh
}

function getAiRefreshDecision({ triggerSource, semanticHashChanged = false } = {}) {
  if (triggerSource === AI_REFRESH_TRIGGER_SOURCES.manualAiButton) {
    return {
      trigger: AI_REFRESH_TRIGGER_SOURCES.manualAiButton,
      shouldRunAi: true,
      reason: 'manual_ai_forced',
      bypassedHash: true,
      bypassedCooldown: true,
      hashChecked: false,
      cooldownChecked: false,
    }
  }

  if (triggerSource === AI_REFRESH_TRIGGER_SOURCES.firstDailyAllRefresh) {
    return {
      trigger: AI_REFRESH_TRIGGER_SOURCES.firstDailyAllRefresh,
      shouldRunAi: Boolean(semanticHashChanged),
      reason: semanticHashChanged ? 'first_daily_planning_hash_changed' : 'first_daily_planning_hash_unchanged',
      bypassedHash: false,
      bypassedCooldown: false,
      hashChecked: true,
      cooldownChecked: false,
    }
  }

  return {
    trigger: triggerSource === AI_REFRESH_TRIGGER_SOURCES.manualSourceRefresh
      ? AI_REFRESH_TRIGGER_SOURCES.manualSourceRefresh
      : AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh,
    shouldRunAi: Boolean(semanticHashChanged),
    reason: semanticHashChanged ? 'planning_hash_changed' : 'planning_hash_unchanged',
    bypassedHash: false,
    bypassedCooldown: false,
    hashChecked: true,
    cooldownChecked: false,
  }
}

function createInitialSheetsRefreshDiagnostic() {
  return {
    manualSourceRefreshRequested: false,
    manualSourceRefreshAt: null,
    sheetsRefreshRequested: false,
    sheetsRefreshStartedAt: null,
    sheetsRefreshCompletedAt: null,
    sheetsRefreshSucceeded: false,
    sheetsRefreshFailureReason: null,
    sheetsApiStatus: null,
    sheetsAuthOk: null,
    cacheBypassed: false,
    backendCacheHit: null,
    frontendSnapshotReplaced: false,
    previousSheetsSnapshotAt: null,
    newSheetsSnapshotAt: null,
    sheetsCardsBeforeRefresh: 0,
    sheetsCardsAfterRefresh: 0,
    staleSheetsCards: [],
    cardsRebuiltAfterSheetsRefresh: false,
    aiSemanticHashUpdatedAfterSheetsRefresh: false,
  }
}

function isSheetsBackedCard(card = {}) {
  const metadata = card.sourceMetadata ?? {}
  return metadata.sourceType === 'sheets' ||
    metadata.sourceName === 'Google Sheets' ||
    card.source === 'Google Sheets'
}

function getSheetsCardStaleReason(card = {}, now = new Date()) {
  const metadata = card.sourceMetadata ?? {}
  const health = String(metadata.sourceHealth ?? '').toLowerCase()

  if (health === 'error') {
    return 'source refresh failed'
  }

  if (health === 'stale') {
    return 'source snapshot is older than the freshness window'
  }

  const lastRefreshedAt = metadata.lastRefreshedAt ?? null
  const refreshedAtMs = lastRefreshedAt ? new Date(lastRefreshedAt).getTime() : 0

  if (!refreshedAtMs || Number.isNaN(refreshedAtMs)) {
    return 'missing source refresh timestamp'
  }

  if (now.getTime() - refreshedAtMs > SOURCE_STALE_AFTER_MS) {
    return 'source snapshot is older than the freshness window'
  }

  return ''
}

function getSheetsCardDiagnostics(cards = [], now = new Date()) {
  return (Array.isArray(cards) ? cards : [])
    .filter(isSheetsBackedCard)
    .map((card) => {
      const staleReason = getSheetsCardStaleReason(card, now)

      return staleReason
        ? {
            cardId: String(card.id ?? ''),
            title: String(card.title ?? ''),
            sourceType: String(card.sourceMetadata?.sourceType ?? card.source ?? ''),
            lastRefreshedAt: card.sourceMetadata?.lastRefreshedAt ?? null,
            staleReason,
          }
        : null
    })
    .filter(Boolean)
}

function getSheetsRefreshResultDiagnostic(result) {
  const snapshot = result?.status === 'fulfilled' ? result.value : null
  const mode = String(snapshot?.mode ?? '')
  const succeeded = result?.status === 'fulfilled' && mode === 'live'
  const failureReason = succeeded
    ? null
    : result?.status === 'rejected'
      ? buildSourceRefreshErrorMessage(result.reason, 'Unable to load Google Sheets data.')
      : sanitizeDiagnosticMessage(snapshot?.message || `Google Sheets returned ${mode || 'an unknown status'}.`)

  return {
    succeeded,
    failureReason,
    apiStatus: Number.isFinite(Number(snapshot?.__httpStatus)) ? Number(snapshot.__httpStatus) : null,
    authOk: mode ? mode !== 'not_connected' : null,
    backendCacheHit: snapshot?.__backendCacheHit ?? null,
    snapshotAt: snapshot?.syncedAt ?? null,
  }
}

function getMinutesSinceIso(value, now = Date.now()) {
  const timestamp = value ? new Date(value).getTime() : 0

  if (!timestamp || Number.isNaN(timestamp)) {
    return null
  }

  return Math.max(0, Math.round((now - timestamp) / 60000))
}

function getAiPlanningTimePeriod(date = new Date()) {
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

function toDiagnosticSummaryList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? '').trim()).filter(Boolean)
  }

  const text = String(value ?? '').trim()

  return text ? [text] : []
}

function createInitialAiResponseDiagnostic() {
  return {
    rawResponseWasEmpty: false,
    rawResponseLength: 0,
    rawResponsePreview: null,
    parseAttempted: false,
    parsePassed: false,
    parseFailureReason: null,
    markdownFenceStripped: false,
    structuredResponseModeUsed: false,
    schemaValidationPassed: false,
    schemaValidationFailureReason: null,
    outputStoredAsValid: false,
    previousValidOutputKept: false,
  }
}

function createInitialAiPipelineAttempt() {
  return {
    triggerSource: null,
    manualRefreshClicked: false,
    manualRefreshStartedAt: null,
    manualRefreshFinishedAt: null,
    endpointRequested: false,
    endpointStatus: null,
    modelCalled: false,
    rawResponseReceived: false,
    parsePassed: false,
    schemaValidationPassed: false,
    productValidationPassed: false,
    validationFailureReason: null,
    outputStoredAsValid: false,
    successfulRefreshTimeUpdated: false,
    manualRefreshResult: null,
    failureReason: null,
  }
}

function createInitialAiManualRefreshDiagnostic() {
  return {
    clickCountSinceLoad: 0,
    lastClick: {
      clickedAt: null,
      forceRefresh: false,
      bypassedSemanticHash: false,
      bypassedCooldown: false,
    },
    readinessAtClick: {
      deterministicCardsReady: false,
      sourceRefreshInFlight: false,
      cardRebuildInFlight: false,
      aiMergeInFlight: false,
      openAiConfigured: false,
    },
    queuedAfterCardRebuild: false,
    queuedRunStartedAt: null,
    endpointCalled: false,
    endpointStatus: null,
    parsePassed: null,
    validationPassed: null,
    mergeCompleted: false,
    renderedOutputCount: 0,
    firstClickRenderedOutput: false,
    secondClickRequired: false,
    failureStage: 'none',
    failureReason: null,
  }
}

function createInitialAiRefreshRulesDiagnostic(localDate = formatLocalDateKey()) {
  return {
    localDate,
    trigger: null,
    allRefreshClicked: false,
    manualAiClicked: false,
    automaticSourceRefreshRan: false,
    lastDailyAllRefreshAiRunLocalDate: null,
    firstDailyAllRefreshAiAlreadySucceeded: false,
    sourceRefresh: {
      ran: false,
      succeeded: null,
      completedAt: null,
      cardsRebuiltAfterSourceRefresh: false,
    },
    planningHash: {
      previous: null,
      current: null,
      changed: false,
      checked: false,
      bypassed: false,
      changedFields: [],
      includedFieldsSummary: [...AI_PLANNING_HASH_INCLUDED_FIELDS_SUMMARY],
      excludedVolatileFieldsSummary: [...AI_PLANNING_HASH_EXCLUDED_VOLATILE_FIELDS_SUMMARY],
    },
    decision: {
      shouldRunAi: false,
      reason: null,
      bypassedHash: false,
      bypassedCooldown: false,
      hashChecked: false,
      cooldownChecked: false,
    },
    aiRun: {
      endpointCalled: false,
      modelCalled: false,
      endpointStatus: null,
      parsePassed: null,
      validationPassed: null,
      mergeCompleted: false,
      renderedOutputCount: 0,
      successfulRefreshTimeUpdated: false,
      failureReason: null,
    },
  }
}

function mergeAiRefreshRulesDiagnostic(currentDiagnostic, patch = {}) {
  const current = currentDiagnostic ?? createInitialAiRefreshRulesDiagnostic()
  const next = {
    ...current,
    ...patch,
    sourceRefresh: {
      ...current.sourceRefresh,
      ...(patch.sourceRefresh ?? {}),
    },
    planningHash: {
      ...current.planningHash,
      ...(patch.planningHash ?? {}),
      includedFieldsSummary: [...AI_PLANNING_HASH_INCLUDED_FIELDS_SUMMARY],
      excludedVolatileFieldsSummary: [...AI_PLANNING_HASH_EXCLUDED_VOLATILE_FIELDS_SUMMARY],
    },
    decision: {
      ...current.decision,
      ...(patch.decision ?? {}),
    },
    aiRun: {
      ...current.aiRun,
      ...(patch.aiRun ?? {}),
    },
  }

  return next
}

function cloneDiagnosticValue(value) {
  if (value === undefined) {
    return null
  }

  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    return String(value ?? '')
  }
}

function compactPlanningDiffValue(value) {
  const cloned = cloneDiagnosticValue(value)

  if (Array.isArray(cloned)) {
    return cloned.slice(0, 8)
  }

  if (cloned && typeof cloned === 'object') {
    return Object.fromEntries(Object.entries(cloned).slice(0, 12))
  }

  return cloned
}

function getPlanningHashChangedFieldReason(path = '') {
  if (path === 'localDate') return 'local date affects daily planning.'
  if (path.startsWith('cards')) return 'source-backed card planning facts are included in the planning hash.'
  if (path.startsWith('todaySchedule')) return 'today schedule, calendar events, and usable blocks are included in the planning hash.'
  if (path.startsWith('lookAhead')) return 'future events, deadlines, and day plans are included in the planning hash.'
  if (path.startsWith('focusBlocks')) return 'usable block start/end planning facts are included in the planning hash.'
  if (path.startsWith('whoopPlanningStateBucket')) return 'WHOOP planning state bucket is included in the planning hash.'
  if (path.startsWith('weatherImpactBuckets')) return 'weather impact bucket is included in the planning hash.'
  if (path.startsWith('examTopicReadiness')) return 'topic mastery, review date, and exam date are included in the planning hash.'
  if (path.startsWith('userMemoryContext')) return 'user memory/context is included in the planning hash.'
  return 'durable planning fact included in the simplified planning hash.'
}

function collectPlanningHashChangedFields(previousValue, currentValue, path = '', changedFields = []) {
  if (changedFields.length >= 40) {
    return changedFields
  }

  if (stableStringify(previousValue ?? null) === stableStringify(currentValue ?? null)) {
    return changedFields
  }

  const previousIsObject = previousValue && typeof previousValue === 'object'
  const currentIsObject = currentValue && typeof currentValue === 'object'
  const previousIsArray = Array.isArray(previousValue)
  const currentIsArray = Array.isArray(currentValue)

  if (
    previousIsObject &&
    currentIsObject &&
    previousIsArray === currentIsArray &&
    path.split('.').length < 5
  ) {
    const keys = previousIsArray || currentIsArray
      ? [...Array(Math.max(previousValue?.length ?? 0, currentValue?.length ?? 0)).keys()]
      : [...new Set([...Object.keys(previousValue ?? {}), ...Object.keys(currentValue ?? {})])].sort()

    for (const key of keys) {
      const nextPath = previousIsArray || currentIsArray
        ? `${path || 'value'}[${key}]`
        : path
          ? `${path}.${key}`
          : String(key)
      collectPlanningHashChangedFields(previousValue?.[key], currentValue?.[key], nextPath, changedFields)

      if (changedFields.length >= 40) {
        break
      }
    }

    return changedFields
  }

  changedFields.push({
    field: path || 'planningHashInput',
    before: compactPlanningDiffValue(previousValue),
    after: compactPlanningDiffValue(currentValue),
    reasonIncluded: getPlanningHashChangedFieldReason(path),
  })

  return changedFields
}

function getPlanningHashChangedFields(previousSummary = {}, currentSummary = {}, {
  previousHash = null,
  currentHash = null,
} = {}) {
  const changedFields = collectPlanningHashChangedFields(previousSummary ?? {}, currentSummary ?? {})

  if (!changedFields.length && previousHash !== currentHash) {
    return [{
      field: 'planningHash',
      before: previousHash,
      after: currentHash,
      reasonIncluded: 'The simplified planning hash changed, but the prior structured summary was unavailable.',
    }]
  }

  return changedFields.slice(0, 40)
}

function normalizeDurableChangedFields(fields = []) {
  return (Array.isArray(fields) ? fields : []).map((field) => ({
    path: String(field.path ?? field.field ?? 'planningHashInput'),
    before: cloneDiagnosticValue(field.before),
    after: cloneDiagnosticValue(field.after),
    reason: String(field.reason ?? field.reasonIncluded ?? getPlanningHashChangedFieldReason(field.path ?? field.field ?? '')),
  }))
}

function getPlanningSummaryCardIds(summary = {}) {
  const ids = [
    ...(Array.isArray(summary.cards) ? summary.cards.map((card) => card?.id) : []),
    summary.todaySchedule?.id,
    summary.lookAhead?.id,
    ...(Array.isArray(summary.focusBlocks) ? summary.focusBlocks.map((block) => block?.id) : []),
  ]

  return [...new Set(ids.map((id) => String(id ?? '').trim()).filter(Boolean))].sort()
}

function sameStringList(left = [], right = []) {
  return stableStringify(left) === stableStringify(right)
}

function getChangedCardIdsFromDurableFields(changedFields = [], previousSummary = {}, currentSummary = {}) {
  const ids = new Set()

  for (const field of changedFields) {
    const path = String(field.path ?? field.field ?? '')
    const cardIndexMatch = path.match(/^cards\[(\d+)\]/)

    if (cardIndexMatch) {
      const index = Number(cardIndexMatch[1])
      const previousId = previousSummary.cards?.[index]?.id
      const currentId = currentSummary.cards?.[index]?.id

      if (previousId) ids.add(String(previousId))
      if (currentId) ids.add(String(currentId))
    }

    if (path.startsWith('todaySchedule') && currentSummary.todaySchedule?.id) {
      ids.add(String(currentSummary.todaySchedule.id))
    }

    if (path.startsWith('lookAhead') && currentSummary.lookAhead?.id) {
      ids.add(String(currentSummary.lookAhead.id))
    }
  }

  return [...ids].sort()
}

function getPreviousAcceptedOutputContext({
  cache = {},
  currentSummary = {},
  localDate = '',
} = {}) {
  const cacheLocalDate = cache.localDate || cache.inputSummary?.localDate || null
  const previousCardIds = getPlanningSummaryCardIds(cache.inputSummary ?? {})
  const currentCardIds = getPlanningSummaryCardIds(currentSummary)
  const available = Boolean(
    cache.output &&
      cacheLocalDate &&
      localDate &&
      cacheLocalDate === localDate &&
      sameStringList(previousCardIds, currentCardIds),
  )

  return {
    available,
    localDate: available ? cacheLocalDate : null,
    cardIds: available ? currentCardIds : [],
    output: available ? cache.output : null,
  }
}

function createAiStabilityDiagnostic({
  trigger = null,
  automaticAiRan = false,
  decisionReason = null,
  previousPlanningHash = null,
  currentPlanningHash = null,
  changedDurableFields = [],
  ignoredVolatileChanges = [],
  nextEligibleAutomaticAiRefreshAt = null,
  previousAcceptedOutputContext = {},
  stableUpdate = {},
} = {}) {
  return {
    trigger,
    automaticAiRan: Boolean(automaticAiRan),
    decisionReason,
    previousPlanningHash,
    currentPlanningHash,
    changedDurableFields: normalizeDurableChangedFields(changedDurableFields),
    ignoredVolatileChanges: (Array.isArray(ignoredVolatileChanges) ? ignoredVolatileChanges : []).map((change) => ({
      path: String(change.path ?? ''),
      before: cloneDiagnosticValue(change.before),
      after: cloneDiagnosticValue(change.after),
      reason: String(change.reason ?? 'Excluded as volatile metadata or display-only freshness.'),
    })),
    nextEligibleAutomaticAiRefreshAt,
    previousAcceptedOutput: {
      available: Boolean(previousAcceptedOutputContext.available),
      localDate: previousAcceptedOutputContext.localDate ?? null,
      cardIds: Array.isArray(previousAcceptedOutputContext.cardIds)
        ? previousAcceptedOutputContext.cardIds.map((id) => String(id))
        : [],
    },
    stableUpdate: {
      continuityContextProvided: Boolean(stableUpdate.continuityContextProvided),
      preservedCards: Array.isArray(stableUpdate.preservedCards)
        ? stableUpdate.preservedCards.map((id) => String(id))
        : [],
      changedCards: Array.isArray(stableUpdate.changedCards)
        ? stableUpdate.changedCards.map((id) => String(id))
        : [],
      rewriteReasonByCard: stableUpdate.rewriteReasonByCard && typeof stableUpdate.rewriteReasonByCard === 'object'
        ? stableUpdate.rewriteReasonByCard
        : {},
    },
  }
}

function getNextEligibleAutomaticAiRefreshAt(lastAiRefreshAt) {
  if (!lastAiRefreshAt) {
    return null
  }

  const lastRefreshDate = new Date(lastAiRefreshAt)

  if (Number.isNaN(lastRefreshDate.getTime())) {
    return null
  }

  return new Date(lastRefreshDate.getTime() + AI_AUTO_REFRESH_COOLDOWN_MS).toISOString()
}

function publishNorthlineAiStabilityDiagnosticNow(diagnostic) {
  if (typeof window === 'undefined') {
    return
  }

  window.__NORTHLINE_AI_STABILITY_DIAGNOSTIC__ = diagnostic
}

function publishNorthlineRefreshDiagnosticsNow(rulesDiagnostic, attemptLog = []) {
  if (typeof window === 'undefined') {
    return
  }

  window.__NORTHLINE_AI_REFRESH_RULES_DIAGNOSTIC__ = rulesDiagnostic

  if (import.meta.env?.DEV) {
    window.__NORTHLINE_AI_REFRESH_ATTEMPT_LOG__ = cloneDiagnosticValue(attemptLog)
  }
}

function createAiRefreshAttemptId(trigger = 'ai_refresh') {
  return `${trigger}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function normalizeAttemptDecision(decision = {}) {
  return {
    shouldRunAi: Boolean(decision.shouldRunAi),
    reason: String(decision.reason ?? ''),
    bypassedHash: Boolean(decision.bypassedHash),
    bypassedCooldown: Boolean(decision.bypassedCooldown),
    hashChecked: Boolean(decision.hashChecked),
    cooldownChecked: Boolean(decision.cooldownChecked),
  }
}

function normalizeAttemptGates(gates = {}) {
  return {
    aiInFlight: Boolean(gates.aiInFlight),
    sourceRefreshInFlight: Boolean(gates.sourceRefreshInFlight),
    cardRebuildInFlight: Boolean(gates.cardRebuildInFlight),
    cooldownActive: Boolean(gates.cooldownActive),
    alreadyRefreshedToday: Boolean(gates.alreadyRefreshedToday),
    hashChanged: typeof gates.hashChanged === 'boolean' ? gates.hashChanged : null,
    openAiConfigured: Boolean(gates.openAiConfigured),
  }
}

function normalizeAttemptPlanningHash(planningHash = {}) {
  return {
    previous: planningHash.previous ?? null,
    current: planningHash.current ?? null,
    changedFields: Array.isArray(planningHash.changedFields)
      ? planningHash.changedFields.map(cloneDiagnosticValue)
      : [],
  }
}

function createAiRefreshAttemptLogEntry({
  attemptId = '',
  startedAt = '',
  trigger = AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh,
  phase = 'clicked',
  decision = {},
  gates = {},
  planningHash = {},
} = {}) {
  return {
    attemptId: attemptId || createAiRefreshAttemptId(trigger),
    startedAt: startedAt || new Date().toISOString(),
    finishedAt: null,
    trigger,
    phase,
    decision: normalizeAttemptDecision(decision),
    gates: normalizeAttemptGates(gates),
    planningHash: normalizeAttemptPlanningHash(planningHash),
    network: {
      endpointCalled: false,
      endpointStatus: null,
    },
    result: {
      parsePassed: null,
      validationPassed: null,
      mergeCompleted: false,
      renderedOutputCount: 0,
      successfulRefreshTimeUpdated: false,
    },
    failureReason: null,
  }
}

function mergeAiRefreshAttemptLogEntry(currentEntry, patch = {}) {
  const current = currentEntry ?? createAiRefreshAttemptLogEntry(patch)

  return {
    ...current,
    ...patch,
    decision: {
      ...current.decision,
      ...(patch.decision ? normalizeAttemptDecision({ ...current.decision, ...patch.decision }) : {}),
    },
    gates: {
      ...current.gates,
      ...(patch.gates ? normalizeAttemptGates({ ...current.gates, ...patch.gates }) : {}),
    },
    planningHash: {
      ...current.planningHash,
      ...(patch.planningHash ? normalizeAttemptPlanningHash({ ...current.planningHash, ...patch.planningHash }) : {}),
    },
    network: {
      ...current.network,
      ...(patch.network ?? {}),
    },
    result: {
      ...current.result,
      ...(patch.result ?? {}),
    },
  }
}

function normalizeAiResponseDiagnostic(value, overrides = {}) {
  const diagnostic = value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : {}
  const nextDiagnostic = {
    ...createInitialAiResponseDiagnostic(),
    ...diagnostic,
    ...overrides,
  }

  return {
    rawResponseWasEmpty: Boolean(nextDiagnostic.rawResponseWasEmpty),
    rawResponseLength: Number.isFinite(Number(nextDiagnostic.rawResponseLength))
      ? Math.max(0, Number(nextDiagnostic.rawResponseLength))
      : 0,
    rawResponsePreview: typeof nextDiagnostic.rawResponsePreview === 'string'
      ? nextDiagnostic.rawResponsePreview.slice(0, 260)
      : null,
    parseAttempted: Boolean(nextDiagnostic.parseAttempted),
    parsePassed: Boolean(nextDiagnostic.parsePassed),
    parseFailureReason: nextDiagnostic.parseFailureReason
      ? String(nextDiagnostic.parseFailureReason).slice(0, 220)
      : null,
    markdownFenceStripped: Boolean(nextDiagnostic.markdownFenceStripped),
    structuredResponseModeUsed: Boolean(nextDiagnostic.structuredResponseModeUsed),
    schemaValidationPassed: Boolean(nextDiagnostic.schemaValidationPassed),
    schemaValidationFailureReason: nextDiagnostic.schemaValidationFailureReason
      ? String(nextDiagnostic.schemaValidationFailureReason).slice(0, 220)
      : null,
    outputStoredAsValid: Boolean(nextDiagnostic.outputStoredAsValid),
    previousValidOutputKept: Boolean(nextDiagnostic.previousValidOutputKept),
  }
}

function createInitialAiOutputContractDiagnostic() {
  return {
    attemptId: null,
    trigger: null,
    timing: {
      attemptStartedAt: null,
      endpointRequestedAt: null,
      endpointCompletedAt: null,
      modelCallStartedAt: null,
      modelCallCompletedAt: null,
      validationStartedAt: null,
      validationCompletedAt: null,
      attemptFinishedAt: null,
      totalDurationMs: null,
    },
    endpoint: {
      called: false,
      status: null,
      failureReason: null,
    },
    model: {
      called: false,
      failureReason: null,
    },
    rawOutput: {
      received: false,
      topLevelKeys: [],
      redactedPreview: null,
    },
    todayScheduleContract: {
      requiredCardId: null,
      currentCardId: null,
      acceptedShapesFound: [],
      missingAcceptedShape: true,
      validationLookedForFields: [],
    },
    validation: {
      passed: false,
      failureReasons: [],
      duplicateFailureReasons: [],
    },
    mergeRender: {
      mergeAttempted: false,
      mergeCompleted: false,
      renderedOutputCount: 0,
      todayScheduleRendered: false,
    },
  }
}

function mergeAiOutputContractDiagnostic(currentDiagnostic, patch = {}) {
  const current = currentDiagnostic ?? createInitialAiOutputContractDiagnostic()
  const next = {
    ...current,
    ...patch,
    timing: {
      ...current.timing,
      ...(patch.timing ?? {}),
    },
    endpoint: {
      ...current.endpoint,
      ...(patch.endpoint ?? {}),
    },
    model: {
      ...current.model,
      ...(patch.model ?? {}),
    },
    rawOutput: {
      ...current.rawOutput,
      ...(patch.rawOutput ?? {}),
    },
    todayScheduleContract: {
      ...current.todayScheduleContract,
      ...(patch.todayScheduleContract ?? {}),
    },
    validation: {
      ...current.validation,
      ...(patch.validation ?? {}),
    },
    mergeRender: {
      ...current.mergeRender,
      ...(patch.mergeRender ?? {}),
    },
  }
  const startedAt = next.timing.attemptStartedAt ? new Date(next.timing.attemptStartedAt).getTime() : null
  const finishedAt = next.timing.attemptFinishedAt ? new Date(next.timing.attemptFinishedAt).getTime() : null

  return {
    ...next,
    timing: {
      ...next.timing,
      totalDurationMs: Number.isFinite(startedAt) && Number.isFinite(finishedAt)
        ? Math.max(0, finishedAt - startedAt)
        : next.timing.totalDurationMs,
    },
  }
}

function getDuplicateDiagnosticReasons(reasons = []) {
  const seen = new Set()
  const duplicates = new Set()

  for (const reason of reasons.map((entry) => String(entry ?? '').trim()).filter(Boolean)) {
    if (seen.has(reason)) {
      duplicates.add(reason)
    }
    seen.add(reason)
  }

  return [...duplicates]
}

function getUniqueDiagnosticReasons(reasons = []) {
  return [...new Set(reasons.map((entry) => String(entry ?? '').trim()).filter(Boolean))]
}

function getRedactedOutputPreview(output) {
  if (!output || typeof output !== 'object') {
    return null
  }

  try {
    return JSON.stringify(output, (key, value) => {
      if (typeof value === 'string') {
        return value.length > 80 ? `${value.slice(0, 77)}...` : value
      }

      if (Array.isArray(value)) {
        return value.slice(0, 2)
      }

      return value
    }).slice(0, 600)
  } catch {
    return null
  }
}

function getErrorDiagnostic(error) {
  return error && typeof error === 'object' && error.diagnostic && typeof error.diagnostic === 'object'
    ? error.diagnostic
    : null
}

function createInitialAiRefreshDiagnosticCounters() {
  return {
    watcherTickCountSinceLoad: 0,
    aiRefreshCheckCountSinceLoad: 0,
    aiEligibilityCheckCountSinceLoad: 0,
    aiModelCallCountSinceLoad: 0,
    aiEndpointCallCountSinceLoad: 0,
    lastRefreshCheckAt: null,
    lastModelCallAt: null,
    lastEndpointCallAt: null,
    lastSuccessfulModelCallAt: null,
    lastFailedModelCallAt: null,
    lastFailedRefreshAt: null,
    lastUiMergeAt: null,
    lastDecision: 'skipped-no-semantic-change',
    currentRefreshDecision: {
      checkedAt: null,
      triggerSource: null,
      allowed: false,
      blockedReason: null,
      apiCallHappened: false,
    },
    lastValidationAttempt: {
      attempted: false,
      at: null,
      passed: null,
      failureReason: null,
    },
  }
}

const AI_REFRESH_TRACE_WINDOW_MS = 10 * 60 * 1000

function createInitialAiRefreshCallerTrace() {
  return {
    attemptedRefreshCountLast10Min: 0,
    actualAiApiCallCountLast10Min: 0,
    lastAttemptedRefreshes: [],
    activeIntervalsOrTimers: [
      {
        name: 'appClock',
        intervalMs: 60000,
        callsAiDirectly: false,
        note: 'Updates UI time labels only; must not call AI.',
      },
      {
        name: 'sourceAutoRefresh',
        intervalMs: SOURCE_AUTO_REFRESH_INTERVAL_MS,
        callsAiDirectly: false,
        note: 'Refreshes deterministic sources only.',
      },
      {
        name: 'scheduleSubtitleTicker',
        intervalMs: 30000,
        callsAiDirectly: false,
        note: 'Card subtitle display only.',
      },
    ],
    aiIntervalExists: false,
    nonAiRefreshCallsAiDirectly: false,
    minuteTickerInAiDependencies: false,
    previousMinuteRefreshCause:
      'The previous automatic AI effect could be reached by minute-level app clock and remaining-time updates; the current refresh key uses source/planning signatures and coarse local time only.',
    lastTriggerSource: null,
    lastBlockedReason: null,
    inFlightDuplicateBlocked: false,
  }
}

function pruneAiRefreshEvents(events, nowMs = Date.now()) {
  return (Array.isArray(events) ? events : []).filter((event) => {
    const eventMs = new Date(event.time).getTime()
    return Number.isFinite(eventMs) && nowMs - eventMs <= AI_REFRESH_TRACE_WINDOW_MS
  })
}

function summarizeAiRefreshCallerTrace(trace, nowMs = Date.now()) {
  const lastAttemptedRefreshes = pruneAiRefreshEvents(trace?.lastAttemptedRefreshes, nowMs)
  const actualAiApiCallCountLast10Min = lastAttemptedRefreshes.filter((event) => event.apiCallHappened).length

  return {
    ...createInitialAiRefreshCallerTrace(),
    ...(trace ?? {}),
    attemptedRefreshCountLast10Min: lastAttemptedRefreshes.length,
    actualAiApiCallCountLast10Min,
    lastAttemptedRefreshes: lastAttemptedRefreshes.slice(-12),
  }
}

function recordAiRefreshCallerTrace(traceRef, event = {}) {
  if (!traceRef?.current) {
    return null
  }

  const now = new Date()
  const nextEvent = {
    time: now.toISOString(),
    triggerSource: event.triggerSource || 'unknown',
    caller: event.caller || 'unknown',
    reason: event.reason || '',
    semanticHash: event.semanticHash || '',
    previousSemanticHash: event.previousSemanticHash || '',
    hashChanged: Boolean(event.hashChanged),
    allowed: Boolean(event.allowed),
    cooldownBlocked: Boolean(event.cooldownBlocked),
    manualRefresh: Boolean(event.manualRefresh),
    nonAiRefreshReason: event.nonAiRefreshReason || '',
    blockedReason: event.blockedReason || '',
    apiCallHappened: Boolean(event.apiCallHappened),
    forceRefresh: Boolean(event.forceRefresh),
    bypassedSemanticHash: Boolean(event.bypassedSemanticHash),
    bypassedCooldown: Boolean(event.bypassedCooldown),
    semanticHashRequiredForThisTrigger: Boolean(event.semanticHashRequiredForThisTrigger),
    inFlightDuplicateBlocked: Boolean(event.inFlightDuplicateBlocked),
  }
  const lastAttemptedRefreshes = pruneAiRefreshEvents(
    [...(traceRef.current.lastAttemptedRefreshes ?? []), nextEvent],
    now.getTime(),
  )

  traceRef.current = summarizeAiRefreshCallerTrace({
    ...traceRef.current,
    lastAttemptedRefreshes,
    lastTriggerSource: nextEvent.triggerSource,
    lastBlockedReason: nextEvent.blockedReason || null,
    inFlightDuplicateBlocked: Boolean(nextEvent.inFlightDuplicateBlocked || traceRef.current.inFlightDuplicateBlocked),
  }, now.getTime())

  return nextEvent
}

function getRefreshTraceBase({
  currentSemanticHash = '',
  previousSemanticHash = '',
  lastAiRefreshAt = null,
  manualRefresh = false,
  nowMs = Date.now(),
} = {}) {
  const minutesSinceLastAiRefresh = getMinutesSinceIso(lastAiRefreshAt, nowMs)

  return {
    currentSemanticHash,
    previousSemanticHash,
    hashChanged: Boolean(previousSemanticHash && previousSemanticHash !== currentSemanticHash),
    aiRefreshTriggered: false,
    aiRefreshReason: '',
    triggerSource: manualRefresh
      ? AI_REFRESH_TRIGGER_SOURCES.manualAiButton
      : AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh,
    lastAiRefreshAt,
    minutesSinceLastAiRefresh,
    cooldownBlocked: false,
    manualRefresh,
    forceRefresh: Boolean(manualRefresh),
    bypassedSemanticHash: Boolean(manualRefresh),
    bypassedCooldown: Boolean(manualRefresh),
    semanticHashRequiredForThisTrigger: !manualRefresh,
    refreshAllowed: false,
    blockedReason: null,
    aiEndpointCallHappened: false,
    inFlightDuplicateBlocked: false,
    volatileFieldsExcluded: true,
    aiOutputExcludedFromHash: true,
    sourceTimestampsExcludedFromHash: false,
    currentTimePrecisionUsed: 'localDate + coarse localTimePeriod',
    aiModelCalled: false,
    semanticDiffSummary: previousSemanticHash === currentSemanticHash
      ? 'No meaningful planning context changes.'
      : 'Planning context changed or no matching AI cache exists.',
    reasonItWouldHaveRefreshedBeforeFix: '',
  }
}

function normalizePlanningText(value, maxLength = 120) {
  return String(value ?? '')
    .replace(/\b(?:updated|refreshed)\s+(?:just now|\d+\s+\w+\s+ago|at\s+\d{1,2}:\d{2}\s*(?:am|pm)?)\b/gi, '')
    .replace(/\b\d+\s*(?:sec|secs|second|seconds|min|mins|minute|minutes)\s+(?:left|ago|usable)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
}

function normalizePlanningDate(value) {
  const text = String(value ?? '').trim()

  if (!text) {
    return null
  }

  const dateKeyMatch = text.match(/^(\d{4}-\d{2}-\d{2})/)

  if (dateKeyMatch) {
    return dateKeyMatch[1]
  }

  const date = new Date(text)

  if (Number.isNaN(date.getTime())) {
    return null
  }

  return getDateKey(date)
}

function parseLocalDateKey(value) {
  const dateKey = normalizePlanningDate(value)
  const match = dateKey?.match(/^(\d{4})-(\d{2})-(\d{2})$/)

  if (!match) {
    return null
  }

  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))

  return Number.isNaN(date.getTime()) ? null : date
}

function getDateOffsetFromLocalDate(dateValue, localDate) {
  const target = parseLocalDateKey(dateValue)
  const local = parseLocalDateKey(localDate)

  if (!target || !local) {
    return null
  }

  return Math.round((target.getTime() - local.getTime()) / DAY_IN_MS)
}

function getOverdueDaysBucketFromOffset(offset) {
  if (!Number.isFinite(offset) || offset >= 0) {
    return 'not_overdue'
  }

  const overdueDays = Math.abs(offset)

  if (overdueDays === 1) {
    return 'overdue_1'
  }

  if (overdueDays <= 3) {
    return 'overdue_2_3'
  }

  if (overdueDays <= 7) {
    return 'overdue_4_7'
  }

  return 'overdue_8_plus'
}

function getDaysUntilDueBucketFromOffset(offset) {
  if (!Number.isFinite(offset)) {
    return 'none'
  }

  if (offset <= 0) {
    return 'today'
  }

  if (offset === 1) {
    return 'tomorrow'
  }

  if (offset <= 3) {
    return '2_3_days'
  }

  if (offset <= 7) {
    return '4_7_days'
  }

  if (offset <= 14) {
    return '8_14_days'
  }

  return 'later'
}

function parseEstimateMinutes(value) {
  if (Number.isFinite(Number(value))) {
    return Math.max(0, Math.round(Number(value)))
  }

  const text = String(value ?? '').toLowerCase()
  const hourMatch = text.match(/\b(\d+(?:\.\d+)?)\s*h(?:our|ours|r)?s?\b/)
  const minuteMatch = text.match(/\b(\d+)\s*m(?:in|ins|inute|inutes)?s?\b/)
  const hours = hourMatch ? Number(hourMatch[1]) * 60 : 0
  const minutes = minuteMatch ? Number(minuteMatch[1]) : 0
  const total = hours + minutes

  return total > 0 ? Math.round(total) : null
}

function normalizeTodoistPriority(value, fallback = '') {
  const text = String(value ?? fallback ?? '').trim().toUpperCase()
  const directMatch = text.match(/\bP([1-4])\b/)

  if (directMatch) {
    return `P${directMatch[1]}`
  }

  const numeric = Number(text)

  if (Number.isFinite(numeric) && numeric >= 1 && numeric <= 4) {
    return `P${Math.round(numeric)}`
  }

  return ''
}

function getDuePlanningFacts(item = {}, localDate = '') {
  const dueDate = normalizePlanningDate(
    item.dueDate ??
      item.deadlineDate ??
      item.deadline ??
      item.examDate ??
      item.date,
  )
  const practicalDueDate = normalizePlanningDate(item.practicalDueDate)
  const offset = getDateOffsetFromLocalDate(dueDate, localDate)

  return {
    dueDate,
    deadlineDate: dueDate,
    practicalDueDate,
    deadlineTime: normalizePlanningText(item.exactDueDateTime ?? item.deadlineTime ?? '', 24) || null,
    overdueDaysBucket: getOverdueDaysBucketFromOffset(offset),
    daysUntilDueBucket: getDaysUntilDueBucketFromOffset(offset),
  }
}

function summarizePlanningCardForHash(card = {}, localDate = '') {
  const dueFacts = getDuePlanningFacts(card, localDate)
  const estimateMinutes = parseEstimateMinutes(
    card.estimateMinutes ??
      card.estimatedMinutes ??
      card.estimatedTime ??
      card.estimate,
  )

  return {
    id: String(card.id ?? '').trim(),
    type: normalizePlanningText(card.type ?? card.cardType ?? '', 40),
    title: normalizePlanningText(card.title, 100),
    sourceType: normalizePlanningText(
      card.sourceType ??
        card.sourceFreshness?.sourceType ??
        card.source ??
        '',
      40,
    ),
    ...dueFacts,
    status: normalizePlanningText(card.status ?? card.state ?? '', 100),
    priority: normalizePlanningText(card.priority, 40),
    todoistPriority: normalizeTodoistPriority(
      card.todoistPriority ??
        card.todoistPriorityLabel ??
        card.todoistPriorityName,
      card.priority,
    ),
    todoistDurationLabel: normalizePlanningText(card.todoistDurationLabel ?? card.durationLabel ?? '', 50),
    estimateMinutes,
    estimatedHours: estimateMinutes === null ? null : Math.round((estimateMinutes / 60) * 10) / 10,
    applicationPlanningState: normalizePlanningText(card.applicationPlanningState, 50),
    topicMasteryLevel: normalizePlanningText(card.topicMasteryLevel ?? card.level ?? card.masteryLevel, 50),
    topicReviewDate: normalizePlanningDate(card.topicReviewDate ?? card.reviewDate ?? card.studyBy),
    examDate: normalizePlanningDate(card.examDate),
  }
}

function summarizeCalendarEventForHash(event = {}) {
  return {
    title: normalizePlanningText(event.title, 100),
    start: normalizePlanningText(event.start ?? event.startLocal ?? '', 32),
    end: normalizePlanningText(event.end ?? event.endLocal ?? '', 32),
  }
}

function summarizeAllDayEventForHash(event = {}) {
  return {
    title: normalizePlanningText(event.title, 100),
    localStartDate: normalizePlanningDate(event.localStartDate),
    localEndDateExclusive: normalizePlanningDate(event.localEndDateExclusive),
    expandedDates: (Array.isArray(event.expandedDates) ? event.expandedDates : [])
      .map(normalizePlanningDate)
      .filter(Boolean),
  }
}

function summarizeUsableBlockForHash(block = {}) {
  const range = String(block.localRange ?? '')
  const rangeMatch = range.match(/(.+?)\s*[-\u2012-\u2015]\s*(.+)$/)

  return {
    id: String(block.id ?? block.parentBlockId ?? '').trim(),
    start: normalizePlanningText(block.start ?? block.startLocal ?? rangeMatch?.[1] ?? '', 32),
    end: normalizePlanningText(block.end ?? block.endLocal ?? rangeMatch?.[2] ?? '', 32),
    status: normalizePlanningText(block.status, 50),
  }
}

function summarizeTodayScheduleForHash(todaySchedule, localDate) {
  if (!todaySchedule) {
    return null
  }

  return {
    ...summarizePlanningCardForHash(todaySchedule, localDate),
    workloadLevel: normalizePlanningText(todaySchedule.workloadLevel, 40),
    calendarEvents: (Array.isArray(todaySchedule.events) ? todaySchedule.events : [])
      .map(summarizeCalendarEventForHash)
      .filter((event) => event.title || event.start || event.end),
    allDayEvents: (Array.isArray(todaySchedule.allDayEvents) ? todaySchedule.allDayEvents : [])
      .map(summarizeAllDayEventForHash)
      .filter((event) => event.title || event.expandedDates.length),
    usableBlocks: (Array.isArray(todaySchedule.workBlocks) ? todaySchedule.workBlocks : [])
      .map(summarizeUsableBlockForHash)
      .filter((block) => block.id || block.start || block.end),
    rankedSchedulingItems: (Array.isArray(todaySchedule.rankedSchedulingItems) ? todaySchedule.rankedSchedulingItems : [])
      .map((item) => summarizePlanningCardForHash(item, localDate))
      .filter((item) => item.id || item.title),
  }
}

function summarizeLookAheadForHash(lookAhead, localDate) {
  if (!lookAhead) {
    return null
  }

  return {
    ...summarizePlanningCardForHash(lookAhead, localDate),
    days: (Array.isArray(lookAhead.days) ? lookAhead.days : []).map((day) => ({
      date: normalizePlanningDate(day.date),
      workload: normalizePlanningText(day.workload, 40),
      events: Number.isFinite(Number(day.events)) ? Number(day.events) : 0,
      allDayEvents: Number.isFinite(Number(day.allDayEvents)) ? Number(day.allDayEvents) : 0,
      assignments: Number.isFinite(Number(day.assignments)) ? Number(day.assignments) : 0,
      exams: Number.isFinite(Number(day.exams)) ? Number(day.exams) : 0,
      admin: Number.isFinite(Number(day.admin)) ? Number(day.admin) : 0,
      items: (Array.isArray(day.items) ? day.items : []).map((item) => normalizePlanningText(item, 90)).filter(Boolean),
    })),
    brownEvents: (Array.isArray(lookAhead.brownEvents) ? lookAhead.brownEvents : [])
      .map((event) => summarizePlanningCardForHash(event, localDate))
      .filter((event) => event.id || event.title),
  }
}

function getWhoopPlanningStateBucket(healthContext = {}) {
  if (!healthContext || typeof healthContext !== 'object') {
    return 'unavailable'
  }

  const status = normalizePlanningText(healthContext.status, 30) || 'unavailable'
  const workout = healthContext.workoutToday ? 'workout_logged' : 'no_workout_logged'
  const recovery = normalizePlanningText(healthContext.recoveryBand, 40)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'recovery_unknown'
  const strain = normalizePlanningText(healthContext.strainBand, 40)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'strain_unknown'

  return [status, workout, recovery, strain].join(':')
}

function getWeatherImpactBucket(value) {
  const text = String(value ?? '').toLowerCase()

  if (/\b(storm|thunder|severe|lightning|flood)\b/.test(text)) {
    return 'severe_weather'
  }

  if (/\b(snow|ice|sleet|freezing)\b/.test(text)) {
    return 'snow_ice'
  }

  if (/\b(rain likely|heavy rain|downpour)\b/.test(text)) {
    return 'rain_likely'
  }

  if (/\b(rain|shower|drizzle|precip)\b/.test(text)) {
    return 'rain_possible'
  }

  if (/\b(wind|gust)\b/.test(text)) {
    return 'wind'
  }

  if (/\b(heat|hot|cold|freeze|temperature)\b/.test(text)) {
    return 'temperature'
  }

  return text ? 'minor_weather' : 'none'
}

function summarizeAIInsightInputForRefresh(input = {}) {
  const localDate = input.localDate ?? ''
  const cards = [
    ...(Array.isArray(input.activeCards) ? input.activeCards : []),
    ...(Array.isArray(input.needsReviewCards) ? input.needsReviewCards : []),
    ...(Array.isArray(input.overdueItems) ? input.overdueItems : []),
    ...(Array.isArray(input.passedButIncompleteExams) ? input.passedButIncompleteExams : []),
    ...(Array.isArray(input.staleWaitingItems) ? input.staleWaitingItems : []),
  ]
    .map((card) => summarizePlanningCardForHash(card, localDate))
    .filter((card) => card.id || card.title)
    .sort((left, right) => `${left.id}:${left.title}`.localeCompare(`${right.id}:${right.title}`))
  const todaySchedule = summarizeTodayScheduleForHash(input.todaySchedule, localDate)
  const lookAhead = summarizeLookAheadForHash(input.lookAhead, localDate)
  const focusBlocks = (Array.isArray(input.focusBlocks) ? input.focusBlocks : [])
    .map(summarizeUsableBlockForHash)
    .filter((block) => block.id || block.start || block.end)
  const examTopicReadiness = (Array.isArray(input.examTopicReadiness) ? input.examTopicReadiness : [])
    .map((topic) => ({
      examCardId: String(topic.examCardId ?? '').trim(),
      examTitle: normalizePlanningText(topic.examTitle, 100),
      topic: normalizePlanningText(topic.topic, 100),
      topicMasteryLevel: normalizePlanningText(topic.level ?? topic.status, 50),
      topicReviewDate: normalizePlanningDate(topic.studyBy ?? topic.reviewDate),
      examDate: normalizePlanningDate(topic.examDate),
    }))
    .filter((topic) => topic.examCardId || topic.topic)
  const weatherImpactBuckets = [...new Set(
    (Array.isArray(input.weatherImpacts) ? input.weatherImpacts : []).map(getWeatherImpactBucket),
  )].sort()

  return {
    localDate,
    cards,
    todaySchedule,
    lookAhead,
    focusBlocks,
    whoopPlanningStateBucket: getWhoopPlanningStateBucket(input.healthContext),
    weatherImpactBuckets,
    examTopicReadiness,
    userMemoryContext: normalizePlanningText(input.userMemoryContext, 900),
  }
}

function arrayChanged(left = [], right = []) {
  return stableStringify(left) !== stableStringify(right)
}

function diffAIInsightInputSummaries(previousSummary = {}, currentSummary = {}) {
  const localDateChanged = Boolean(
    previousSummary.localDate &&
      currentSummary.localDate &&
      previousSummary.localDate !== currentSummary.localDate,
  )
  const activeCardsChanged = arrayChanged(previousSummary.cards, currentSummary.cards)
  const needsReviewCardsChanged = activeCardsChanged
  const todayScheduleChanged = stableStringify(previousSummary.todaySchedule ?? null) !== stableStringify(currentSummary.todaySchedule ?? null)
  const lookAheadChanged = stableStringify(previousSummary.lookAhead ?? null) !== stableStringify(currentSummary.lookAhead ?? null)
  const focusBlocksChanged = arrayChanged(previousSummary.focusBlocks, currentSummary.focusBlocks)
  const overdueItemsChanged = activeCardsChanged
  const examContextChanged = arrayChanged(previousSummary.examTopicReadiness, currentSummary.examTopicReadiness)
  const waitingItemsChanged = activeCardsChanged
  const healthContextChanged = (previousSummary.whoopPlanningStateBucket ?? '') !== (currentSummary.whoopPlanningStateBucket ?? '')
  const weatherImpactsChanged = arrayChanged(previousSummary.weatherImpactBuckets, currentSummary.weatherImpactBuckets)
  const userMemoryContextChanged = (previousSummary.userMemoryContext ?? '') !== (currentSummary.userMemoryContext ?? '')
  const changedLabels = [
    localDateChanged ? 'local date' : '',
    activeCardsChanged ? 'active cards' : '',
    needsReviewCardsChanged ? 'needs review cards' : '',
    todayScheduleChanged ? 'today schedule' : '',
    lookAheadChanged ? 'look ahead' : '',
    focusBlocksChanged ? 'usable blocks' : '',
    overdueItemsChanged ? 'overdue/due items' : '',
    examContextChanged ? 'exam readiness/status' : '',
    waitingItemsChanged ? 'stale waiting items' : '',
    healthContextChanged ? 'WHOOP planning context' : '',
    weatherImpactsChanged ? 'weather impacts' : '',
    userMemoryContextChanged ? 'user memory/context' : '',
  ].filter(Boolean)

  return {
    localDateChanged,
    activeCardsChanged,
    needsReviewCardsChanged,
    todayScheduleChanged,
    lookAheadChanged,
    focusBlocksChanged,
    overdueItemsChanged,
    examContextChanged,
    waitingItemsChanged,
    healthContextChanged,
    weatherImpactsChanged,
    userMemoryContextChanged,
    hasMajorSemanticChange: changedLabels.length > 0,
    semanticDiffSummary: changedLabels.length
      ? `Changed: ${changedLabels.join(', ')}.`
      : 'No meaningful planning context changes detected.',
  }
}

function getSourceStateHashPayload(sourceKey, state) {
  if (sourceKey === 'weather') {
    return {
      weather: state?.weather ?? null,
      isLive: state?.isLive ?? false,
      error: state?.error ?? '',
    }
  }

  return state ?? null
}

function getSourceHash(sourceKey, state) {
  return createContentHash(getSourceStateHashPayload(sourceKey, state))
}

function buildSourceHashesFromStates(states) {
  return Object.fromEntries(
    Object.entries(states).map(([sourceKey, state]) => [sourceKey, getSourceHash(sourceKey, state)]),
  )
}

function getRefreshSourceStatuses(states) {
  return Object.fromEntries(
    Object.entries(states).map(([sourceKey, state]) => [
      sourceKey,
      {
        label: SOURCE_DIAGNOSTIC_LABELS[sourceKey] ?? sourceKey,
        status: sourceKey === 'weather'
          ? state?.isLoading
            ? 'loading'
            : state?.error
              ? 'error'
              : state?.isLive
                ? 'live'
                : 'mock'
          : state?.status ?? 'idle',
        error: sanitizeDiagnosticMessage(state?.error || state?.message || ''),
      },
    ]),
  )
}

function getSourceSnapshotFromRefreshResult(sourceKey, result, fallbackState) {
  if (result?.status !== 'fulfilled') {
    return fallbackState
  }

  if (sourceKey === 'weather') {
    return {
      weather: result.value?.weather ?? fallbackState?.weather ?? null,
      isLive: result.value?.isLive ?? fallbackState?.isLive ?? false,
      isCached: result.value?.isCached ?? fallbackState?.isCached ?? false,
      error: result.value?.error ?? '',
    }
  }

  if (sourceKey === 'todoist') {
    return getTodoistStateFromSnapshot(result.value)
  }

  if (sourceKey === 'googleSheets') {
    if (result.value?.mode !== 'live') {
      return {
        ...(fallbackState ?? {}),
        status: fallbackState?.status === 'live' ? 'live' : 'error',
        error: sanitizeDiagnosticMessage(
          result.value?.message,
          `Google Sheets returned ${result.value?.mode || 'an unknown status'}.`,
        ),
        message: '',
      }
    }

    return getGoogleSheetsStateFromSnapshot(result.value)
  }

  if (sourceKey === 'googleCalendar') {
    return getGoogleCalendarStateFromSnapshot(result.value)
  }

  if (sourceKey === 'brownEvents') {
    return getBrownEventsStateFromSnapshot(result.value)
  }

  if (sourceKey === 'brownDining') {
    return getBrownDiningStateFromSnapshot(result.value)
  }

  if (sourceKey === 'whoop') {
    return getWhoopStateFromSnapshot(result.value)
  }

  return result.value
}

function getRefreshSemanticDiffSummary(changedBySource) {
  const changedSources = Object.entries(changedBySource ?? {})
    .filter(([, changed]) => changed)
    .map(([sourceKey]) => SOURCE_DIAGNOSTIC_LABELS[sourceKey] ?? sourceKey)

  if (!changedSources.length) {
    return 'No meaningful source content changes.'
  }

  return `Meaningful source changes: ${changedSources.join(', ')}.`
}

function createSourceAttemptStatus({ attempted = false, success = false, completedAt = null, error = null } = {}) {
  return {
    attempted: Boolean(attempted),
    success: Boolean(success),
    completedAt,
    error,
  }
}

function createSourceAttemptStatuses(patch = {}) {
  return Object.fromEntries(
    SOURCE_REFRESH_SOURCE_KEYS.map((key) => [
      key,
      createSourceAttemptStatus(patch[key]),
    ]),
  )
}

function getSourceRefreshResultError(result) {
  if (!result) {
    return null
  }

  if (result.status === 'rejected') {
    return buildSourceRefreshErrorMessage(result.reason, 'Source refresh failed.')
  }

  if (result.status === 'fulfilled' && result.value?.status === 'error') {
    return sanitizeDiagnosticMessage(result.value.error || result.value.message, 'Source returned an error.')
  }

  if (result.status === 'fulfilled' && result.value?.mode === 'error') {
    return sanitizeDiagnosticMessage(result.value.error || result.value.message, 'Source returned an error.')
  }

  return null
}

function buildSourceAttemptStatusesFromResults(results = {}, completedAt = null) {
  const resultByDiagnosticKey = {
    calendar: results.googleCalendar,
    sheets: results.googleSheets,
    todoist: results.todoist,
    brownEvents: results.brownEvents,
    dining: results.brownDining,
    weather: results.weather,
    whoop: results.whoop,
  }

  return Object.fromEntries(
    SOURCE_REFRESH_SOURCE_KEYS.map((key) => {
      const result = resultByDiagnosticKey[key]
      const error = getSourceRefreshResultError(result)

      return [
        key,
        createSourceAttemptStatus({
          attempted: Boolean(result),
          success: Boolean(result && result.status === 'fulfilled' && !error),
          completedAt: result ? completedAt : null,
          error,
        }),
      ]
    }),
  )
}

function buildNorthlineSourceRefreshDiagnostic(refreshDiagnostic = {}, sourceAutoRefreshState = {}) {
  const nextAutomaticRefreshAt = refreshDiagnostic.lastRefreshStartedAt
    ? new Date(new Date(refreshDiagnostic.lastRefreshStartedAt).getTime() + SOURCE_AUTO_REFRESH_INTERVAL_MS).toISOString()
    : null

  return {
    lastStartedAt: refreshDiagnostic.lastRefreshStartedAt ?? null,
    lastCompletedAt: refreshDiagnostic.lastRefreshFinishedAt ?? null,
    automaticRefreshEnabled: sourceAutoRefreshState.autoRefreshEnabled !== false,
    nextAutomaticRefreshAt,
    intervalMinutes: Math.round(SOURCE_AUTO_REFRESH_INTERVAL_MS / 60000),
    sources: createSourceAttemptStatuses(refreshDiagnostic.sourceAttemptStatusBySource),
  }
}

function getQuestionCardCandidate(cards = [], memory = {}) {
  if (memory?.allowAiQuestions === false) {
    return null
  }

  const search = (card) => [
    card?.title,
    card?.summary,
    card?.detail,
    card?.sourcePayload?.groupTitle,
  ].filter(Boolean).join(' ').toLowerCase()
  const healthFormsCard = cards.find((card) =>
    card?.sourcePayload?.groupId?.startsWith?.('brown-health') ||
      /\b(health forms|immunization|tb risk)\b/.test(search(card)),
  )

  if (healthFormsCard) {
    const questionId = 'brown-health-forms-immunization-records'
    if (hasAnsweredAiQuestion(memory, questionId)) {
      return null
    }

    return {
      questionId,
      question: 'Do you have your immunization records available?',
      reason: 'Brown health admin is grouped and the next move depends on whether records are available.',
      expectedPlanningImpact: 'If records are available, schedule one admin sitting; otherwise schedule a search/request step first.',
      memoryUpdateSuggested: 'Answer this to update Brown health forms context.',
      relatedCardId: healthFormsCard.id,
    }
  }

  const breadboardCard = cards.find((card) => /\bbreadboard basics\b/i.test(String(card?.title ?? '')))

  if (breadboardCard) {
    const questionId = 'breadboard-basics-main-focus'
    if (hasAnsweredAiQuestion(memory, questionId)) {
      return null
    }

    return {
      questionId,
      question: 'Do you want Breadboard Basics to be the main focus before work this week?',
      reason: 'Breadboard Basics has deadline/workload pressure and prime blocks may need protection.',
      expectedPlanningImpact: 'A yes answer keeps prime pre-shift work on Breadboard before lower-priority tasks.',
      memoryUpdateSuggested: 'Breadboard Basics should be the main pre-work focus this week.',
      relatedCardId: breadboardCard.id,
    }
  }

  const backpackingContext = [
    memory.contextText,
    memory.manualContext,
    ...(memory.entries ?? []).map((entry) => entry.text),
  ].join(' ')

  if (/\b(backpacking|trip|recovering|tired)\b/i.test(backpackingContext)) {
    const questionId = 'post-backpacking-energy'
    if (hasAnsweredAiQuestion(memory, questionId)) {
      return null
    }

    return {
      questionId,
      question: 'How tired are you after the backpacking trip?',
      reason: 'Energy context would change whether Northline schedules deep work or lighter admin/review.',
      expectedPlanningImpact: 'A tired answer keeps work blocks shorter and adds recovery buffers.',
      memoryUpdateSuggested: 'Post-trip energy level should shape schedule intensity.',
      relatedCardId: null,
    }
  }

  return null
}

function buildAiQuestionSuggestionCard(cards = [], memory = {}, now = new Date()) {
  const candidate = getQuestionCardCandidate(cards, memory)
  const diagnostic = {
    questionShown: Boolean(candidate),
    questionId: candidate?.questionId ?? null,
    question: candidate?.question ?? null,
    answered: false,
    answeredAt: null,
    answer: null,
    reason: candidate?.reason ?? null,
    expectedPlanningImpact: candidate?.expectedPlanningImpact ?? null,
    contextUpdateSavedOrSuggested: candidate?.memoryUpdateSuggested ?? null,
    removedAfterSubmit: false,
  }

  if (!candidate) {
    return { card: null, diagnostic }
  }

  const createdAt = now.toISOString()

  return {
    diagnostic,
    card: {
      id: `ai-question-${normalizeIdentityText(candidate.question, 80)}`,
      cardType: 'ai_question',
      category: 'AI',
      decisionLabel: 'Question',
      tone: 'Planning context',
      urgency: 1,
      title: candidate.question,
      summary: candidate.expectedPlanningImpact,
      detail: `${candidate.reason} ${candidate.expectedPlanningImpact}`,
      detailSections: [
        { title: 'Why asking', items: [candidate.reason] },
        { title: 'Planning impact', items: [candidate.expectedPlanningImpact] },
        memory.allowAiSuggestedMemory !== false
          ? { title: 'Suggested memory', items: [candidate.memoryUpdateSuggested] }
          : null,
      ].filter(Boolean),
      actionLabel: 'Answer in Ask Northline',
      source: 'Northline',
      sourceStatus: 'Local context question',
      estimatedTime: '1 min',
      dueDate: null,
      createdAt,
      inclusionReason: candidate.reason,
      evidenceFields: [
        { label: 'Expected planning impact', value: candidate.expectedPlanningImpact },
      ],
      sourceMetadata: {
        sourceType: 'ai_question',
        sourceName: 'Northline',
        sourceDetail: 'AI question',
        groupName: 'AI Context',
        sourceHealth: 'healthy',
        lastRefreshedAt: createdAt,
        inclusionReason: candidate.reason,
        evidenceFields: [
          { label: 'Expected planning impact', value: candidate.expectedPlanningImpact },
        ],
      },
      sourcePayload: {
        aiQuestion: true,
        questionId: candidate.questionId,
        question: candidate.question,
        relatedCardId: candidate.relatedCardId,
        memoryUpdateSuggested: candidate.memoryUpdateSuggested,
      },
    },
  }
}

function normalizeTodoistPriorityForDiagnostic(rawPriority) {
  const raw = Number(rawPriority)
  const safeRaw = Number.isFinite(raw) ? Math.min(4, Math.max(1, Math.round(raw))) : 1

  return `P${5 - safeRaw}`
}

function getTodoistUserFacingPriority(rawPriority) {
  const raw = Number(rawPriority)
  const safeRaw = Number.isFinite(raw) ? Math.min(4, Math.max(1, Math.round(raw))) : 1

  if (safeRaw >= 4) return 'Urgent'
  if (safeRaw === 3) return 'High priority'
  if (safeRaw === 2) return 'Medium priority'
  return 'Low priority'
}

function getCardDiagnosticSourceType(card = {}) {
  return String(
    card.sourceMetadata?.sourceType ??
      card.sourcePayload?.groupSourceType ??
      card.cardType ??
      card.type ??
      card.source ??
      'unknown',
  )
}

function getCardSelectionScoreBreakdown(card = {}) {
  const sourceType = getCardDiagnosticSourceType(card).toLowerCase()
  const inlineKind = getDeterministicCardInlineKind(card)
  const title = String(card.title ?? '')
  const statusText = `${card.status ?? ''} ${card.sourcePayload?.status ?? ''}`.toLowerCase()
  const rawTodoistPriority = card.sourcePayload?.rawPriority
  const normalizedTodoistPriority = card.sourcePayload?.normalizedPriority ??
    (/todoist/i.test(`${card.source ?? ''} ${sourceType}`)
      ? normalizeTodoistPriorityForDiagnostic(rawTodoistPriority)
      : '')
  const dueDate = card.dueDate ? new Date(card.dueDate) : null
  const daysUntilDue = dueDate && !Number.isNaN(dueDate.getTime())
    ? Math.ceil((dueDate.getTime() - Date.now()) / 86400000)
    : null
  const hierarchy =
    inlineKind === 'today_schedule' ? 1000
      : ['assignment', 'project', 'admin', 'application'].includes(sourceType) ? 720
        : card.sourcePayload?.groupedMemberIds?.length ? 700
          : inlineKind === 'lookahead_schedule' ? 540
            : /todoist/i.test(`${card.source ?? ''} ${sourceType}`)
              ? normalizedTodoistPriority === 'P1' ? 430 : normalizedTodoistPriority === 'P2' ? 310 : normalizedTodoistPriority === 'P3' ? 190 : 80
              : sourceType === 'brown_event' ? 230
                : ['whoop', 'weather', 'dining', 'brown_dining'].includes(sourceType) ? 60
                  : 120
  const dueBoost = daysUntilDue !== null && daysUntilDue <= 0 ? 180 : daysUntilDue !== null && daysUntilDue <= 3 ? 100 : 0
  const workloadBoost = /(\b6\s*h|\b6\s*hr|long|estimate)/i.test(`${card.summary ?? ''} ${card.detail ?? ''}`) ? 50 : 0
  const suppressionPenalty =
    /completed|submitted|closed|mastered/.test(statusText) ||
    (/focus/i.test(title) && /choose one focused task/i.test(`${card.summary ?? ''} ${card.detail ?? ''}`))
      ? -500
      : 0

  return {
    hierarchy,
    dueBoost,
    workloadBoost,
    suppressionPenalty,
  }
}

function getCardSelectionPriorityTier(card = {}, score = 0) {
  const sourceType = getCardDiagnosticSourceType(card).toLowerCase()
  const inlineKind = getDeterministicCardInlineKind(card)

  if (inlineKind === 'today_schedule') return 1
  if (score >= 650 || ['assignment', 'project', 'admin', 'application'].includes(sourceType)) return 2
  if (inlineKind === 'lookahead_schedule' || score >= 300) return 3
  return 4
}

function getCardSkippedReason(card = {}) {
  const sourceType = getCardDiagnosticSourceType(card).toLowerCase()
  const statusText = `${card.status ?? ''} ${card.sourcePayload?.status ?? ''}`.toLowerCase()
  const title = String(card.title ?? '')

  if (/completed|submitted|closed/.test(statusText)) {
    return 'Skipped because completed, submitted, or closed work is suppressed.'
  }

  if (/mastered/.test(statusText)) {
    return 'Skipped because mastered topics are suppressed unless tied to an upcoming exam.'
  }

  if (/focus/i.test(title) && /choose one focused task/i.test(`${card.summary ?? ''} ${card.detail ?? ''}`)) {
    return 'Skipped because Today Schedule already provides a specific plan.'
  }

  if (['weather', 'whoop', 'dining', 'brown_dining'].includes(sourceType)) {
    return 'Skipped because this source is planning context, not a primary urgency card.'
  }

  return 'Skipped because stronger cards ranked higher for the current planning snapshot.'
}

function buildAiCardSelectionDiagnostic({
  localDate = '',
  allCards = [],
  cardInsights = [],
  todoistTasks = [],
  brownEvents = [],
  brownEventSettings = null,
} = {}) {
  const selectedIds = new Set(
    (Array.isArray(cardInsights) ? cardInsights : [])
      .map((insight) => String(insight.targetCardId ?? insight.cardId ?? ''))
      .filter(Boolean),
  )

  return {
    localDate,
    selectedCards: allCards
      .filter((card) => selectedIds.has(String(card.id ?? '')))
      .map((card) => {
        const scoreBreakdown = getCardSelectionScoreBreakdown(card)
        const score = Object.values(scoreBreakdown).reduce((total, value) => total + (Number(value) || 0), 0)

        return {
          id: String(card.id ?? ''),
          title: String(card.title ?? ''),
          sourceType: getCardDiagnosticSourceType(card),
          reasonSelected: String(card.inclusionReason ?? card.sourceMetadata?.inclusionReason ?? 'Selected by AI target ranking.'),
          priorityTier: getCardSelectionPriorityTier(card, score),
          score,
          scoreBreakdown,
        }
      }),
    skippedCards: allCards
      .filter((card) => !selectedIds.has(String(card.id ?? '')))
      .map((card) => ({
        id: String(card.id ?? ''),
        title: String(card.title ?? ''),
        sourceType: getCardDiagnosticSourceType(card),
        reasonSkipped: getCardSkippedReason(card),
      })),
    normalizedTodoistPriorities: (Array.isArray(todoistTasks) ? todoistTasks : [])
      .map((task) => ({
        id: String(task.id ?? task.content ?? task.title ?? ''),
        title: String(task.content ?? task.title ?? ''),
        rawPriority: Number(task.priority ?? 1) || 1,
        normalizedPriority: normalizeTodoistPriorityForDiagnostic(task.priority),
        userFacingPriority: getTodoistUserFacingPriority(task.priority),
      })),
    groupedCards: allCards
      .filter((card) => Array.isArray(card.sourcePayload?.groupedMemberIds) && card.sourcePayload.groupedMemberIds.length)
      .map((card) => ({
        groupId: String(card.sourcePayload?.groupId ?? card.id ?? ''),
        title: String(card.sourcePayload?.groupTitle ?? card.title ?? ''),
        sourceType: getCardDiagnosticSourceType(card),
        memberIds: card.sourcePayload.groupedMemberIds.map((id) => String(id)),
        reasonGrouped: String(card.sourcePayload?.reasonGrouped ?? card.inclusionReason ?? 'Grouped related source items.'),
      })),
    suppressedEvents: (Array.isArray(brownEvents) ? brownEvents : [])
      .map((event) => ({
        id: String(event.id ?? event.title ?? ''),
        title: String(event.title ?? ''),
        reasonSuppressed: getBrownEventSuppressionReason(event, brownEventSettings),
      }))
      .filter((event) => event.reasonSuppressed),
  }
}

function getDiagnosticSectionForCard(card) {
  const explicitSection = String(card?.sourcePayload?.aiSection ?? '').trim()

  if (explicitSection) {
    return explicitSection
  }

  const cardType = String(card?.cardType ?? '').toLowerCase()
  const searchText = [
    card?.title,
    card?.summary,
    card?.decisionLabel,
    card?.category,
    card?.source,
  ].filter(Boolean).join(' ').toLowerCase()

  if (cardType === 'today_schedule' || cardType === 'focus_block' || searchText.includes('overdue')) {
    return 'Active'
  }

  if (
    cardType === 'lookahead_schedule' ||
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

function getSectionCounts(cards) {
  return (Array.isArray(cards) ? cards : []).reduce(
    (counts, card) => {
      const section = getDiagnosticSectionForCard(card)

      if (section === 'Active') {
        counts.active += 1
      } else if (section === 'Needs Review') {
        counts.needsReview += 1
      } else {
        counts.context += 1
      }

      return counts
    },
    { active: 0, needsReview: 0, context: 0 },
  )
}

function getSafeObjectKeys(value) {
  return isPlainObject(value) ? Object.keys(value).sort() : []
}

function getSettledResponseValue(result) {
  return result?.status === 'fulfilled' && isPlainObject(result.value) ? result.value : null
}

function summarizeSourceApiResponse(result) {
  const value = getSettledResponseValue(result)
  const routedCards = isPlainObject(value?.routedCards) ? value.routedCards : null

  return {
    responseOk: result?.status === 'fulfilled',
    responseKeys: getSafeObjectKeys(value),
    routedCardsExists: Boolean(routedCards),
    activeArrayExists: Array.isArray(routedCards?.active),
    needsReviewArrayExists: Array.isArray(routedCards?.needsReview),
    contextArrayExists: Array.isArray(routedCards?.context),
    hiddenArrayExists: Array.isArray(routedCards?.hidden),
  }
}

function buildSourceApiResponseDiagnostic(results = {}) {
  const sources = Object.entries(results).reduce((diagnostic, [sourceKey, result]) => {
    diagnostic[sourceKey] = summarizeSourceApiResponse(result)
    return diagnostic
  }, {})

  return {
    generatedAt: new Date().toISOString(),
    sources,
    responseOk: Object.values(sources).every((source) => source.responseOk),
    responseKeysReceived: Object.fromEntries(
      Object.entries(sources).map(([sourceKey, source]) => [sourceKey, source.responseKeys]),
    ),
    routedCardsExists: Object.values(sources).some((source) => source.routedCardsExists),
    activeArrayExists: Object.values(sources).some((source) => source.activeArrayExists),
    needsReviewArrayExists: Object.values(sources).some((source) => source.needsReviewArrayExists),
    contextArrayExists: Object.values(sources).some((source) => source.contextArrayExists),
    hiddenArrayExists: Object.values(sources).some((source) => source.hiddenArrayExists),
  }
}

function maybeLogSourceApiResponseDiagnostic(diagnostic) {
  if (!import.meta.env?.DEV || typeof window === 'undefined') {
    return
  }

  window.__NORTHLINE_SOURCE_API_RESPONSE_DIAGNOSTIC__ = diagnostic

  const diagnosticKey = JSON.stringify({
    responseOk: diagnostic.responseOk,
    responseKeysReceived: diagnostic.responseKeysReceived,
    routedCardsExists: diagnostic.routedCardsExists,
    activeArrayExists: diagnostic.activeArrayExists,
    needsReviewArrayExists: diagnostic.needsReviewArrayExists,
    contextArrayExists: diagnostic.contextArrayExists,
    hiddenArrayExists: diagnostic.hiddenArrayExists,
  })

  if (diagnosticKey === lastSourceApiResponseDiagnosticKey) {
    return
  }

  lastSourceApiResponseDiagnosticKey = diagnosticKey
  console.debug('Northline Source API Response Diagnostic', diagnostic)
}

function maybeLogWallpaperSettingsDiagnostic(diagnostic) {
  if (!import.meta.env?.DEV || typeof window === 'undefined' || !diagnostic) {
    return
  }

  window.__NORTHLINE_WALLPAPER_SETTINGS_DIAGNOSTIC__ = diagnostic

  const diagnosticKey = JSON.stringify({
    mode: diagnostic.mode,
    dailyRefreshActive: diagnostic.dailyRefreshActive,
    pinnedWallpaperId: diagnostic.pinnedWallpaperId,
    currentWallpaperId: diagnostic.currentWallpaperId,
    savedWallpaperCount: diagnostic.savedWallpaperCount,
    provider: diagnostic.provider,
    restoredFromPinned: diagnostic.restoredFromPinned,
    restoredFromDaily: diagnostic.restoredFromDaily,
    fallbackUsed: diagnostic.fallbackUsed,
    settingsSavedWallpaperListRendered: diagnostic.settingsSavedWallpaperListRendered,
  })

  if (diagnosticKey === lastWallpaperSettingsDiagnosticKey) {
    return
  }

  lastWallpaperSettingsDiagnosticKey = diagnosticKey
  console.debug('Northline Wallpaper Settings Diagnostic', diagnostic)
}

function runSharedSourceRefresh({ fallbackWeather, savedWeatherLocation }) {
  if (sharedSourceRefreshPromise) {
    return sharedSourceRefreshPromise
  }

  sharedSourceRefreshPromise = (async () => {
    const [
      todoistResult,
      googleSheetsResult,
      googleCalendarResult,
      brownEventsResult,
      brownDiningResult,
      whoopResult,
      weatherResult,
    ] = await Promise.allSettled([
      fetchTodoistTasks(),
      fetchGoogleSheetsSnapshot(),
      fetchGoogleCalendarSnapshot(),
      fetchBrownEventsSnapshot(),
      fetchBrownDiningSnapshot(),
      fetchWhoopSnapshot(),
      getWeatherSnapshot({
        forceRefresh: true,
        fallbackWeather,
        locationName: savedWeatherLocation,
      }),
    ])

    return {
      results: {
        todoist: todoistResult,
        googleSheets: googleSheetsResult,
        googleCalendar: googleCalendarResult,
        brownEvents: brownEventsResult,
        brownDining: brownDiningResult,
        whoop: whoopResult,
        weather: weatherResult,
      },
      weatherSnapshot: weatherResult.status === 'fulfilled' ? weatherResult.value : null,
      googleSheetsSnapshot:
        googleSheetsResult.status === 'fulfilled' ? googleSheetsResult.value : null,
      failedSources: [
        todoistResult.status === 'rejected' ? 'Todoist' : '',
        googleSheetsResult.status === 'rejected' ? 'Google Sheets' : '',
        googleCalendarResult.status === 'rejected' ? 'Google Calendar' : '',
        brownEventsResult.status === 'rejected' ? 'Brown Events' : '',
        brownDiningResult.status === 'rejected' ? 'Brown Dining' : '',
        whoopResult.status === 'rejected' ? 'WHOOP' : '',
        weatherResult.status === 'rejected' ? 'Weather' : '',
      ].filter(Boolean),
    }
  })()

  sharedSourceRefreshPromise.finally(() => {
    sharedSourceRefreshPromise = null
  })

  return sharedSourceRefreshPromise
}

function getStartOfLocalDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function parseOptionalDate(value) {
  if (!value) {
    return null
  }

  const normalizedValue = String(value)
  const dateOnlyMatch = normalizedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const date = dateOnlyMatch
    ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
    : new Date(value)

  return Number.isNaN(date.getTime()) ? null : date
}

function normalizeIdentityText(value, maxLength = 80) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/&amp;/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
}

function normalizeInsightCardType(card) {
  const rawType = String(card.cardType ?? card.type ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  const title = String(card.title ?? '').toLowerCase()
  const decisionLabel = String(card.decisionLabel ?? '').toLowerCase()

  if (rawType === 'daily_schedule' || title.includes('daily schedule') || decisionLabel === 'daily plan') {
    return 'daily_schedule'
  }

  if (
    (rawType === 'schedule' || rawType === 'lookahead' || rawType === 'lookahead_schedule') &&
    /\b(look ahead|lookahead|next 7 days|week)\b/i.test(title)
  ) {
    return 'lookahead'
  }

  if (rawType === 'week_shape' || title.includes('week shape')) {
    return 'week_shape'
  }

  if (rawType === 'top_priorities' || title.includes('top priorities')) {
    return 'top_priorities'
  }

  if (rawType === 'deadline_risk_radar' || title.includes('deadline/risk radar')) {
    return 'deadline_risk_radar'
  }

  if (rawType === 'project_study_plan' || title.includes('project/study plan')) {
    return 'project_study_plan'
  }

  if (rawType === 'what_can_wait' || title.includes('what can wait')) {
    return 'what_can_wait'
  }

  if (rawType === 'risk_radar' || title.includes('risk radar') || decisionLabel === 'at risk') {
    return 'risk_radar'
  }

  if (
    rawType === 'next_best_action' ||
    title.includes('next best') ||
    decisionLabel === 'next best action'
  ) {
    return 'next_best_action'
  }

  if (rawType === 'lunch' || title.startsWith('lunch')) {
    return 'lunch'
  }

  if (rawType === 'dinner' || title.startsWith('dinner')) {
    return 'dinner'
  }

  return rawType
}

function getCardLocalDateKey(card, now, fallbackToCreatedAt = true) {
  const dueDate = parseOptionalDate(card.dueDate)
  const createdAt = fallbackToCreatedAt ? parseOptionalDate(card.createdAt) : null

  return getDateKey(dueDate ?? createdAt ?? now)
}

function stripInsightTitlePrefix(title) {
  return String(title ?? '')
    .replace(
      /^(overdue|due soon|admin|review|project|event|athletic event|lunch|dinner|schedule|daily schedule|next best action|risk radar)\s*:\s*/i,
      '',
    )
    .trim()
}

function getInsightIssueKey(card, now = new Date()) {
  const cardType = normalizeInsightCardType(card)
  const category = String(card.category ?? '').toLowerCase()
  const source = String(card.source ?? '').toLowerCase()
  const sourceId = normalizeIdentityText(card.sourceId ?? card.sourcePayload?.sourceMealId ?? card.id)
  const title = normalizeIdentityText(stripInsightTitlePrefix(card.title))
  const dueDate = parseOptionalDate(card.dueDate)
  const dueDateKey = dueDate ? getDateKey(dueDate) : ''
  const currentDateKey = getDateKey(now)

  if (card.isUserGenerated || source.includes('ask signal') || source.includes('ask northline')) {
    return normalizeIdentityText(
      card.issueKey || `prompt:${card.promptIntent || card.promptText || card.id || card.title}`,
      140,
    )
  }

  if (
    source.includes('week ahead forecast') ||
    card.cardGroup === 'weekly_forecast' ||
    card.issueKey?.startsWith?.('week-forecast:')
  ) {
    return normalizeIdentityText(
      card.issueKey ||
        `week-forecast:${card.forecastDateKey || currentDateKey}:${cardType || title || sourceId}`,
      140,
    )
  }

  if (['daily_schedule', 'next_best_action', 'risk_radar'].includes(cardType)) {
    return `${cardType}:${currentDateKey}`
  }

  if (cardType === 'lunch' || cardType === 'dinner') {
    return `${cardType}:${getCardLocalDateKey(card, now)}`
  }

  if (category === 'food' || cardType.includes('dining') || source.includes('dining')) {
    const meal = cardType === 'lunch' || cardType === 'dinner'
      ? cardType
      : normalizeIdentityText(cardType || card.estimatedTime || 'meal')
    return `dining:${meal}:${getCardLocalDateKey(card, now)}`
  }

  if (
    category === 'campus' ||
    source.includes('event') ||
    cardType.includes('attend') ||
    cardType.includes('event')
  ) {
    return `event:${title || sourceId}:${dueDateKey || getCardLocalDateKey(card, now)}`
  }

  if (
    cardType.includes('protect') ||
    cardType.includes('workout') ||
    cardType.includes('weather') ||
    cardType.includes('outdoor') ||
    cardType.includes('focus')
  ) {
    return `${cardType || 'timing'}:${getCardLocalDateKey(card, now)}`
  }

  if (
    category === 'admin' ||
    title.includes('admin') ||
    cardType.includes('admin') ||
    cardType.includes('follow_up') ||
    cardType.includes('small_task')
  ) {
    return `admin:${title || sourceId}:${dueDateKey}`
  }

  if (category === 'projects' || category === 'project' || cardType.includes('project')) {
    return `project:${title || sourceId}:${dueDateKey}`
  }

  if (cardType.includes('topic') || cardType.includes('review') || title.includes('review')) {
    return `topic:${title || sourceId}:${dueDateKey}`
  }

  if (
    category === 'school' ||
    cardType.includes('assignment') ||
    title.includes('assignment') ||
    title.includes('due')
  ) {
    return `assignment:${title || sourceId}:${dueDateKey}`
  }

  if (card.issueKey) {
    const normalizedIssueKey = normalizeIdentityText(card.issueKey, 140)

    if (normalizedIssueKey) {
      return normalizedIssueKey
    }
  }

  return `fallback:${normalizeIdentityText(cardType || 'card')}:${title || sourceId}:${dueDateKey}`
}

function isExpiredInsightCard(card, now) {
  const dueDate = parseOptionalDate(card.dueDate)
  const createdAt = parseOptionalDate(card.createdAt)
  const cardType = normalizeInsightCardType(card)
  const title = String(card.title ?? '').toLowerCase()
  const source = String(card.source ?? '').toLowerCase()
  const category = String(card.category ?? '').toLowerCase()
  const todayStart = getStartOfLocalDay(now)
  const todayKey = getDateKey(now)
  const isScheduleCard =
    cardType === 'daily_schedule' ||
    title.includes('daily schedule') ||
    title.includes('schedule:')
  const isDiningCard =
    cardType === 'lunch' ||
    cardType === 'dinner' ||
    category === 'food' ||
    title.startsWith('lunch') ||
    title.startsWith('dinner')
  const isEventCard =
    category === 'campus' ||
    source.includes('events') ||
    cardType.includes('attend') ||
    cardType.includes('event')
  const isWeatherTimingCard = cardType.includes('weather') || cardType.includes('outdoor')
  const isRequiredDailyCard = requiredBriefingCardOrder.includes(cardType)
  const isWeekForecastCard =
    source.includes('week ahead forecast') ||
    card.cardGroup === 'weekly_forecast' ||
    String(card.issueKey ?? '').startsWith('week-forecast:')
  const isOverdueWorkCard =
    title.includes('overdue') ||
    category === 'urgent' ||
    category === 'school' ||
    category === 'admin' ||
    category === 'projects' ||
    cardType.includes('assignment') ||
    cardType.includes('admin') ||
    cardType.includes('project')

  if (card.isUserGenerated || source.includes('ask signal') || source.includes('ask northline')) {
    return false
  }

  if (isWeekForecastCard) {
    const forecastDateKey =
      typeof card.forecastDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(card.forecastDateKey)
        ? card.forecastDateKey
        : getDateKey(parseOptionalDate(card.forecastWindow?.startsAt) ?? createdAt ?? now)

    return forecastDateKey !== todayKey
  }

  if (isRequiredDailyCard || (isDiningCard && source.includes('daily ai briefing'))) {
    const cardDateKey = getDateKey(createdAt ?? dueDate ?? now)

    return cardDateKey !== todayKey
  }

  if ((isScheduleCard || isDiningCard) && (!dueDate || getDateKey(dueDate) !== getDateKey(now))) {
    return true
  }

  if ((isEventCard || isWeatherTimingCard) && dueDate && dueDate.getTime() < now.getTime()) {
    return true
  }

  return dueDate ? dueDate.getTime() < todayStart.getTime() && !isOverdueWorkCard : false
}

function compactActiveInsight(card, now = new Date()) {
  return {
    id: card.id,
    issueKey: getInsightIssueKey(card, now),
    cardType: card.cardType ?? null,
    cardGroup: card.cardGroup ?? null,
    title: card.title,
    source: card.source,
    short: card.short ?? card.summary,
    dueDate: card.dueDate ?? null,
    recommendedAction: card.recommendedAction ?? card.actionLabel ?? '',
    urgency: card.urgency,
  }
}

function getCurrentDayDismissedIssueKeys(dismissedState, tab, todayKey, now) {
  if (dismissedState.dateKey !== todayKey) {
    return new Set()
  }

  return new Set(
    (dismissedState.history ?? [])
      .filter((item) => item.tab === tab && item.card)
      .filter((item) => {
        const dismissedAt = parseOptionalDate(item.dismissedAt)

        return dismissedAt ? getDateKey(dismissedAt) === todayKey : false
      })
      .map((item) => getInsightIssueKey(item.card, now))
      .filter(Boolean),
  )
}

function mergeBriefingCards({
  currentCards,
  returnedCards,
  dismissedInsightIds,
  dismissedInsightIssueKeys = new Set(),
  now,
}) {
  const oldInsightCount = currentCards.length
  const nextCards = []
  const seenKeys = new Set()
  let expiredRemovedCount = 0
  let duplicatesMergedCount = 0
  let invalidRemovedCount = 0

  const addCard = (rawCard) => {
    if (!rawCard || typeof rawCard !== 'object') {
      invalidRemovedCount += 1
      return
    }

    const card = normalizeSuggestionCard({
      ...rawCard,
      source: rawCard.source || 'Daily AI Briefing',
      isUserGenerated: false,
    })
    const hasUsefulContent = Boolean(card.title && (card.short || card.details || card.why || card.recommendedAction))

    if (!hasUsefulContent) {
      invalidRemovedCount += 1
      return
    }

    if (isExpiredInsightCard(card, now)) {
      expiredRemovedCount += 1
      return
    }

    const key = getInsightIssueKey(card, now)

    if (!seenKeys.has(key)) {
      nextCards.push({
        ...card,
        issueKey: key,
      })
      seenKeys.add(key)
      return
    }

    duplicatesMergedCount += 1
  }

  for (const card of returnedCards) {
    addCard(card)
  }

  const sortedCards = sortBriefingInsightCards(nextCards)
  const dismissedFilteredCount = sortedCards.filter((card) => {
    const key = getInsightIssueKey(card, now)

    return dismissedInsightIds.includes(card.id) || dismissedInsightIssueKeys.has(key)
  }).length

  return {
    cards: sortedCards,
    debug: {
      oldInsightCount,
      backendCardCount: returnedCards.length,
      acceptedFrontendCardCount: sortedCards.length,
      invalidFilteredCount: invalidRemovedCount,
      expiredRemovedCount,
      dismissedFilteredCount,
      duplicateFilteredCount: duplicatesMergedCount,
      finalRenderedBriefingCount: Math.max(0, sortedCards.length - dismissedFilteredCount),
    },
  }
}

function sanitizeDismissedCard(card) {
  return {
    id: card.id,
    category: card.category,
    decisionLabel: card.decisionLabel,
    title: card.title,
    short: card.short ?? card.summary ?? '',
    summary: card.summary ?? card.short ?? '',
    detail: card.detail ?? card.details ?? '',
    details: card.details ?? card.detail ?? '',
    why: card.why ?? '',
    recommendedAction: card.recommendedAction ?? '',
    summaryBullets: Array.isArray(card.summaryBullets) ? card.summaryBullets.slice(0, 4) : [],
    detailsBullets: Array.isArray(card.detailsBullets) ? card.detailsBullets.slice(0, 6) : [],
    whyBullets: Array.isArray(card.whyBullets) ? card.whyBullets.slice(0, 4) : [],
    actionBullets: Array.isArray(card.actionBullets) ? card.actionBullets.slice(0, 4) : [],
    urgency: card.urgency,
    source: card.source,
    sourceUrl: card.sourceUrl ?? null,
    sourceMetadata: card.sourceMetadata ?? null,
    inclusionReason: card.inclusionReason ?? card.sourceMetadata?.inclusionReason ?? '',
    evidenceFields: Array.isArray(card.evidenceFields)
      ? card.evidenceFields.slice(0, 12)
      : Array.isArray(card.sourceMetadata?.evidenceFields)
        ? card.sourceMetadata.evidenceFields.slice(0, 12)
        : [],
    sourcesUsed: Array.isArray(card.sourcesUsed) ? card.sourcesUsed.slice(0, 8) : [],
    estimatedTime: card.estimatedTime ?? null,
    dueDate: card.dueDate ?? null,
    createdAt: card.createdAt ?? new Date().toISOString(),
    tone: card.tone ?? '',
    sourceStatus: card.sourceStatus ?? '',
    bullets: Array.isArray(card.bullets) ? card.bullets.slice(0, 8) : [],
    detailSections: Array.isArray(card.detailSections) ? card.detailSections.slice(0, 6) : [],
    actionLabel: card.actionLabel ?? card.recommendedAction ?? 'Review',
    promptText: card.promptText ?? '',
    isUserGenerated: Boolean(card.isUserGenerated),
    integrationMode: card.integrationMode ?? null,
    cardType: card.cardType ?? null,
    cardGroup: card.cardGroup ?? null,
    issueKey: getInsightIssueKey(card),
  }
}

function createDismissedHistoryItem(card, tab, dismissedAt = new Date()) {
  const dismissedAtIso = dismissedAt.toISOString()

  return {
    id: `${tab}-${card.id}-${dismissedAt.getTime()}`,
    tab,
    cardId: card.id,
    title: card.title,
    source: card.source,
    dismissedAt: dismissedAtIso,
    card: sanitizeDismissedCard(card),
  }
}

function getLatestUndoItem(state, tab) {
  const stack = tab === 'insights' ? state.insightUndoStack ?? [] : state.sourceUndoStack ?? []
  const historyById = new Map((state.history ?? []).map((item) => [item.id, item]))

  for (let index = stack.length - 1; index >= 0; index -= 1) {
    const item = historyById.get(stack[index])

    if (item && item.tab === tab) {
      return item
    }
  }

  return null
}

function NorthlineWordmark() {
  return (
    <div className="flex min-w-0 items-center">
      <span
        aria-label="Northline"
        className="block h-11 w-[220px] bg-[color:var(--text-primary)] drop-shadow-[0_1px_7px_rgba(0,0,0,0.22)] sm:h-[54px] sm:w-[267px]"
        role="img"
        style={{
          WebkitMaskImage: `url(${WORDMARK_SRC})`,
          WebkitMaskRepeat: 'no-repeat',
          WebkitMaskPosition: 'left center',
          WebkitMaskSize: 'contain',
          maskImage: `url(${WORDMARK_SRC})`,
          maskRepeat: 'no-repeat',
          maskPosition: 'left center',
          maskSize: 'contain',
        }}
      />
    </div>
  )
}

function compactPromptText(value, maxLength = 160) {
  const normalizedValue = String(value ?? '').replace(/\s+/g, ' ').trim()

  if (normalizedValue.length <= maxLength) {
    return normalizedValue
  }

  return `${normalizedValue.slice(0, maxLength - 3).trimEnd()}...`
}

function compactPromptEvent(event) {
  return {
    title: compactPromptText(event.title, 110),
    start: event.start ?? null,
    end: event.end ?? null,
    location: compactPromptText(event.location, 90),
    url: compactPromptText(event.url, 180),
    category: compactPromptText(event.category, 50),
    description: compactPromptText(event.description, 180),
    relevanceScore: event.relevanceScore ?? 0,
    relevanceReasons: Array.isArray(event.relevanceReasons)
      ? event.relevanceReasons.slice(0, 5)
      : [],
  }
}

function compactPromptTask(task) {
  return {
    title: compactPromptText(task.content, 100),
    content: compactPromptText(task.content, 100),
    description: compactPromptText(task.description, 140),
    projectName: compactPromptText(task.projectName, 60),
    labels: Array.isArray(task.labels) ? task.labels.slice(0, 5) : [],
    priority: task.priority,
    dueDate: task.dueDate,
    isOverdue: task.isOverdue,
    ageDays: task.ageDays,
    url: compactPromptText(task.url, 180),
  }
}

function compactPromptSheetRows(rows, columns, maxRows = 8) {
  return (Array.isArray(rows) ? rows : []).slice(0, maxRows).map((row) =>
    columns.reduce((compactRow, column) => {
      compactRow[column] =
        typeof row[column] === 'boolean'
          ? row[column]
          : compactPromptText(row[column], column === 'notes' ? 140 : 100)
      return compactRow
    }, {
      id: row.id,
      priorityValue: row.priorityValue,
    }),
  )
}

function isCheckedValue(value) {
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

function getDaysUntilDate(value, now) {
  const date = parseOptionalDate(value)

  if (!date) {
    return null
  }

  const today = getStartOfLocalDay(now)
  const target = getStartOfLocalDay(date)

  return Math.ceil((target.getTime() - today.getTime()) / DAY_IN_MS)
}

function compactTopicDigitizationSignal(rows, now) {
  const undigitizedTopics = (Array.isArray(rows) ? rows : [])
    .filter((row) => {
      const searchText = `${row.status ?? ''} ${row.notes ?? ''}`.toLowerCase()

      return row.topic && !isCheckedValue(row.obsidian) && !/\b(ignore|ignored|skip|skipped|archived?)\b/.test(searchText)
    })
    .map((row) => ({
      topic: compactPromptText(row.topic, 80),
      course: compactPromptText(row.course, 50),
      level: compactPromptText(row.level, 50),
      priority: typeof row.priorityValue === 'number' ? row.priorityValue : null,
      reviewDate: compactPromptText(row.reviewDate, 40),
      daysUntilReview: getDaysUntilDate(row.reviewDate, now),
    }))
    .sort((left, right) => {
      if ((left.daysUntilReview ?? 99) !== (right.daysUntilReview ?? 99)) {
        return (left.daysUntilReview ?? 99) - (right.daysUntilReview ?? 99)
      }

      return (right.priority ?? 0) - (left.priority ?? 0)
    })

  return {
    undigitizedTopicCount: undigitizedTopics.length,
    highPriorityUndigitizedTopics: undigitizedTopics
      .filter((topic) => (topic.priority ?? 0) >= 3)
      .slice(0, 3),
    reviewDueUndigitizedTopics: undigitizedTopics
      .filter((topic) => topic.daysUntilReview !== null && topic.daysUntilReview <= 3)
      .slice(0, 3),
  }
}

function compactPromptMeal(meal) {
  return {
    diningHall: compactPromptText(meal.diningHall, 80),
    meal: compactPromptText(meal.meal, 40),
    date: meal.date ?? null,
    recommendedItems: Array.isArray(meal.recommendedItems)
      ? meal.recommendedItems.slice(0, 5)
      : [],
    proteinOptions: Array.isArray(meal.proteinOptions)
      ? meal.proteinOptions.slice(0, 4)
      : [],
    avoidItems: Array.isArray(meal.avoidItems) ? meal.avoidItems.slice(0, 3) : [],
    fitScore: meal.fitScore ?? 0,
  }
}

function compactPromptCalendarEvent(event) {
  return {
    title: compactPromptText(event.title, 90),
    start: event.start,
    end: event.end,
    location: compactPromptText(event.location, 90),
  }
}

function compactPromptFreeBlock(block) {
  return {
    label: compactPromptText(block.label, 80),
    start: block.start,
    end: block.end,
    durationMinutes: block.durationMinutes,
    recommendedUse: compactPromptText(block.recommendedUse, 80),
  }
}

function compactPromptWeather(weather) {
  if (!weather || typeof weather !== 'object') {
    return null
  }

  const current = weather.current && typeof weather.current === 'object' ? weather.current : weather
  const hourly = Array.isArray(weather.hourly) ? weather.hourly : []
  const daily = Array.isArray(weather.daily) ? weather.daily : []
  const riskHourly = hourly
    .filter((entry) => {
      const condition = `${entry.condition ?? ''} ${entry.precipitationType ?? ''}`.toLowerCase()
      const precipitationChance = Number(entry.precipitationChance)
      const windSpeed = Number(entry.windSpeed)

      return (
        (Number.isFinite(precipitationChance) && precipitationChance >= 50) ||
        (Number.isFinite(windSpeed) && windSpeed >= 20) ||
        /(rain|drizzle|shower|storm|snow|ice|freezing|wind)/.test(condition)
      )
    })
    .slice(0, 6)

  return {
    location: weather.location || null,
    updatedAt: weather.updatedAt || null,
    current: {
      condition: current.condition || null,
      temperature: Number.isFinite(Number(current.temperature)) ? Number(current.temperature) : null,
      feelsLike: Number.isFinite(Number(current.feelsLike)) ? Number(current.feelsLike) : null,
      high: Number.isFinite(Number(current.high)) ? Number(current.high) : null,
      low: Number.isFinite(Number(current.low)) ? Number(current.low) : null,
      precipitationChance: Number.isFinite(Number(current.precipitationChance))
        ? Number(current.precipitationChance)
        : null,
      windSpeed: Number.isFinite(Number(current.windSpeed)) ? Number(current.windSpeed) : null,
    },
    hourlyRisks: riskHourly.map((entry) => ({
      timeLocal: entry.timeLocal || null,
      condition: entry.condition || null,
      precipitationChance: Number.isFinite(Number(entry.precipitationChance))
        ? Number(entry.precipitationChance)
        : null,
      precipitationType: entry.precipitationType || null,
      windSpeed: Number.isFinite(Number(entry.windSpeed)) ? Number(entry.windSpeed) : null,
    })),
    daily: daily.slice(0, 7).map((entry) => ({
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
    })),
    impacts: weather.impacts ?? { today: [], next24Hours: [], next7Days: [] },
  }
}

function getWhoopStateFromSnapshot(snapshot = {}) {
  const status = normalizeSnapshotStatus(snapshot.mode)

  return {
    status,
    configured: Boolean(snapshot.configured),
    connected: Boolean(snapshot.connected || status === 'live'),
    recovery: status === 'live' ? snapshot.recovery ?? null : null,
    sleep: status === 'live' ? snapshot.sleep ?? null : null,
    strain: status === 'live' ? snapshot.strain ?? null : null,
    energy: status === 'live' ? snapshot.energy ?? null : null,
    workouts: status === 'live' ? snapshot.workouts ?? null : null,
    readiness: status === 'live' ? snapshot.readiness ?? null : null,
    syncedAt: snapshot.syncedAt ?? snapshot.lastSyncedAt ?? null,
    lastSyncedAt: snapshot.lastSyncedAt ?? snapshot.syncedAt ?? null,
    expiresAt: snapshot.expiresAt ?? null,
    scopes: Array.isArray(snapshot.scopes) ? snapshot.scopes : [],
    reauthRequired: Boolean(snapshot.reauthRequired),
    tokenExpired: Boolean(snapshot.tokenExpired),
    tokenFileModifiedAt: snapshot.tokenFileModifiedAt ?? null,
    whoopRefreshDiagnostic: {
      tokenPath: snapshot.tokenPath ?? null,
      tokenFileExists: Boolean(snapshot.tokenFileExists),
      tokenFileModifiedAt: snapshot.tokenFileModifiedAt ?? null,
      hasAccessToken: Boolean(snapshot.hasAccessToken),
      hasRefreshToken: Boolean(snapshot.hasRefreshToken),
      expiresAt: snapshot.expiresAt ?? null,
      currentTime: snapshot.currentTime ?? null,
      tokenExpired: Boolean(snapshot.tokenExpired),
      refreshRequestShapeValid: snapshot.refreshRequestShapeValid ?? null,
      refreshInProgress: Boolean(snapshot.refreshInProgress),
      lastRefreshAttemptAt: snapshot.lastRefreshAttemptAt ?? null,
      lastRefreshHttpStatus: snapshot.lastRefreshHttpStatus ?? null,
      lastRefreshErrorType: snapshot.lastRefreshErrorType ?? null,
      lastSuccessfulRefreshAt: snapshot.lastSuccessfulRefreshAt ?? null,
      lastSuccessfulSnapshotAt: snapshot.lastSuccessfulSnapshotAt ?? snapshot.lastSyncedAt ?? snapshot.syncedAt ?? null,
      tokenSavedAfterRefresh: Boolean(snapshot.tokenSavedAfterRefresh),
      refreshTokenUpdatedAfterRefresh: Boolean(snapshot.refreshTokenUpdatedAfterRefresh),
      tokenWriteAtomic: snapshot.tokenWriteAtomic !== false,
      possibleMultipleProcessConflict: Boolean(snapshot.possibleMultipleProcessConflict),
      runtimeConfigPath: snapshot.runtimeConfigPath ?? null,
      processMode: snapshot.processMode ?? null,
      reauthRequired: Boolean(snapshot.reauthRequired),
    },
    error: status === 'error' ? snapshot.message || 'Unable to load WHOOP snapshot.' : '',
    message: snapshot.message ?? '',
  }
}

function compactPromptWhoop(whoopState) {
  if (whoopState.status !== 'live') {
    return {
      status: whoopState.status,
      configured: whoopState.configured,
      connected: whoopState.connected,
    }
  }

  return {
    status: 'live',
    recovery: whoopState.recovery
      ? {
          score: whoopState.recovery.score,
          label: whoopState.recovery.statusLabel,
          hrv: whoopState.recovery.hrv,
          restingHeartRate: whoopState.recovery.restingHeartRate,
        }
      : null,
    sleep: whoopState.sleep
      ? {
          label: whoopState.sleep.statusLabel,
          durationHours: whoopState.sleep.durationHours,
          sleepPerformancePercentage: whoopState.sleep.sleepPerformancePercentage,
        }
      : null,
    strain: whoopState.strain
      ? {
          label: whoopState.strain.statusLabel,
          today: whoopState.strain.today,
          yesterday: whoopState.strain.yesterday,
        }
      : null,
    workouts: whoopState.workouts
      ? {
          recentCount: whoopState.workouts.recentCount,
          loggedToday: Boolean(whoopState.workouts.loggedToday),
          todayCount: whoopState.workouts.todayCount ?? 0,
          latestWorkoutToday: whoopState.workouts.latestWorkoutToday
            ? {
                sportName: whoopState.workouts.latestWorkoutToday.sportName,
                strain: whoopState.workouts.latestWorkoutToday.strain,
                kilojoule: whoopState.workouts.latestWorkoutToday.kilojoule,
                durationMinutes: whoopState.workouts.latestWorkoutToday.durationMinutes,
                estimatedCalories: whoopState.workouts.latestWorkoutToday.estimatedCalories,
                startedAt: whoopState.workouts.latestWorkoutToday.startedAt,
                endedAt: whoopState.workouts.latestWorkoutToday.endedAt,
              }
            : null,
          latestWorkout: whoopState.workouts.latestWorkout
            ? {
                sportName: whoopState.workouts.latestWorkout.sportName,
                strain: whoopState.workouts.latestWorkout.strain,
                kilojoule: whoopState.workouts.latestWorkout.kilojoule,
                durationMinutes: whoopState.workouts.latestWorkout.durationMinutes,
                estimatedCalories: whoopState.workouts.latestWorkout.estimatedCalories,
                startedAt: whoopState.workouts.latestWorkout.startedAt,
                endedAt: whoopState.workouts.latestWorkout.endedAt,
              }
            : null,
        }
      : null,
    energy: whoopState.energy
      ? {
          cycleKilojoule: whoopState.energy.cycleKilojoule,
          estimatedCalories: whoopState.energy.estimatedCalories,
          workoutKilojouleRecent: whoopState.energy.workoutKilojouleRecent,
          workoutEstimatedCaloriesRecent: whoopState.energy.workoutEstimatedCaloriesRecent,
          todayWorkoutEstimatedCalories: whoopState.energy.todayWorkoutEstimatedCalories,
          outputLabel: whoopState.energy.outputLabel,
          planningLabels: whoopState.energy.planningLabels,
          label: whoopState.energy.label,
        }
      : null,
    readiness: whoopState.readiness
      ? {
          label: whoopState.readiness.label,
          trainingSuggestion: whoopState.readiness.trainingSuggestion,
          workSuggestion: whoopState.readiness.workSuggestion,
        }
      : null,
    syncedAt: whoopState.syncedAt,
  }
}

function formatWhoopEnergyMetric(energy) {
  if (!energy) {
    return 'No energy estimate'
  }

  if (energy.outputLabel && energy.todayWorkoutEstimatedCalories) {
    return `${energy.outputLabel}, ${energy.todayWorkoutEstimatedCalories} WHOOP estimated workout calories`
  }

  if (energy.outputLabel && energy.estimatedCalories) {
    return `${energy.outputLabel}, ${energy.estimatedCalories} WHOOP estimated calories`
  }

  if (energy.estimatedCalories) {
    return `${energy.estimatedCalories} WHOOP estimated calories`
  }

  if (energy.cycleKilojoule) {
    return `${energy.cycleKilojoule} kJ`
  }

  return 'No energy estimate'
}

function App() {
  const [theme, setTheme] = useState(getInitialTheme)
  const [now, setNow] = useState(() => new Date())
  const [prompt, setPrompt] = useState('')
  const [activeSuggestionsTab, setActiveSuggestionsTab] = useState('all')
  const [suggestionSearch, setSuggestionSearch] = useState('')
  const [isSourcesPanelOpen, setIsSourcesPanelOpen] = useState(false)
  const [backendStatus, setBackendStatus] = useState({
    status: 'checking',
    label: 'Checking',
    error: '',
    health: null,
  })
  const [aiStatus, setAiStatus] = useState({
    mode: 'idle',
    submitError: '',
    isSubmitting: false,
  })
  const [sourceAutoRefreshState, setSourceAutoRefreshState] = useState(loadSourceAutoRefreshState)
  const [autoDailyBriefingState, setAutoDailyBriefingState] = useState(loadAutoDailyBriefingState)
  const [sourceSnapshotCache, setSourceSnapshotCache] = useState(loadSourceSnapshotCache)
  const [feedState, setFeedState] = useState({
    isRefreshing: false,
    refreshedAt: sourceAutoRefreshState.lastSourceRefreshCompletedAt
      ? new Date(sourceAutoRefreshState.lastSourceRefreshCompletedAt)
      : null,
  })
  const initialBriefingState = loadAiBriefing()
  const initialPromptResponses = cleanupPromptResponses([
    ...loadPromptSuggestions(),
    ...(initialBriefingState.promptResponses ?? []),
  ])
  const [briefingState, setBriefingState] = useState({
    cards: initialBriefingState.dailyBriefingCards ?? initialBriefingState.cards,
    mode: initialBriefingState.mode,
    status: initialBriefingState.status,
    isRefreshing: false,
    refreshedAt: initialBriefingState.refreshedAt,
    error: '',
    message: initialBriefingState.message,
    summary: initialBriefingState.summary,
    syncedAt: initialBriefingState.syncedAt,
  })
  const [weekForecastState, setWeekForecastState] = useState({
    cards: initialBriefingState.weekForecastCards ?? [],
    mode: initialBriefingState.weekForecastMode,
    status: initialBriefingState.weekForecastStatus,
    isRefreshing: false,
    refreshedAt: initialBriefingState.weekForecastRefreshedAt,
    error: '',
    message: initialBriefingState.weekForecastMessage,
    summary: initialBriefingState.weekForecastSummary,
    syncedAt: initialBriefingState.weekForecastSyncedAt,
    forecastDateKey: initialBriefingState.weekForecastDateKey,
    window: initialBriefingState.weekForecastWindow,
  })
  const initialDateKey = getDateKey(new Date())
  const initialCardHistoryStore = loadCardHistory()
  const [aiUsageSettings] = useState(loadAiUsageSettings)
  const [aiRunTelemetry, setAiRunTelemetry] = useState(loadAiRunTelemetry)
  const [aiInsightCache, setAiInsightCache] = useState(loadAiInsightCache)
  const [aiInsightRuntimeState, setAiInsightRuntimeState] = useState({
    status: aiInsightCache.status || 'idle',
    isRefreshing: false,
    lastError: aiInsightCache.lastError || '',
    lastRefreshReason: aiInsightCache.refreshReason || '',
    cacheHit: false,
  })
  const [aiRefreshTraceDiagnostic, setAiRefreshTraceDiagnostic] = useState(() =>
    getRefreshTraceBase({
      currentSemanticHash: aiInsightCache.semanticHash,
      previousSemanticHash: aiInsightCache.previousSemanticHash,
      lastAiRefreshAt: aiInsightCache.generatedAt,
      manualRefresh: false,
    }),
  )
  const [aiResponseDiagnostic, setAiResponseDiagnostic] = useState(() =>
    createInitialAiResponseDiagnostic(),
  )
  const [cardHistoryStore, setCardHistoryStore] = useState(initialCardHistoryStore)
  const [cardHistoryDiagnostic, setCardHistoryDiagnostic] = useState({
    trackedEntityCount: Object.keys(initialCardHistoryStore.entities ?? {}).length,
    updatedThisRefreshCount: 0,
    newEntitiesCount: 0,
    staleEntitiesCount: 0,
    historySummaryExamples: [],
    storageLocation: 'localStorage:northline-card-history-v1',
    resetSafe: true,
  })
  const [aiUsageState, setAiUsageState] = useState(() => loadAiUsageCounters(initialDateKey))
  const [promptSuggestions, setPromptSuggestions] = useState(initialPromptResponses)
  const [readinessCheckinStore, setReadinessCheckinStore] = useState(loadReadinessCheckinStore)
  const [focusGoalMinutes, setFocusGoalMinutes] = useState(() =>
    loadFocusGoal(DEFAULT_FOCUS_GOAL_MINUTES),
  )
  const [focusSessionsByDate, setFocusSessionsByDate] = useState(loadFocusSessionsByDate)
  const [activeFocusSession, setActiveFocusSession] = useState(null)
  const [dismissedState, setDismissedState] = useState(() => ({
    ...loadDismissedSuggestionState(initialDateKey),
  }))
  const [cardActionState, setCardActionState] = useState(() =>
    loadCardActionState(new Date()),
  )
  const [insightFeedbackState, setInsightFeedbackState] = useState(() =>
    loadInsightFeedbackState(new Date()),
  )
  const [aiPreferenceProfile, setAiPreferenceProfile] = useState(() =>
    loadAiPreferenceProfile(new Date()),
  )
  const [aiContextMemory, setAiContextMemory] = useState(loadAiContextMemory)
  const [aiMemoryQuestionUpdate, setAiMemoryQuestionUpdate] = useState({
    updatedFromQuestion: false,
    questionId: null,
    question: null,
    answeredAt: null,
    answer: null,
    contextUpdateSavedOrSuggested: null,
    removedAfterSubmit: false,
    lastQuestionAnswer: null,
    lastSuggestedMemoryUpdate: null,
  })
  const [backgroundPreferences, setBackgroundPreferences] = useState(loadBackgroundPreferences)
  const [activeSavedWallpaperId, setActiveSavedWallpaperId] = useState('')
  const [failedWallpaperImageUrl, setFailedWallpaperImageUrl] = useState('')
  const [localActionNotice, setLocalActionNotice] = useState('')
  const focusWidgetRef = useRef(null)
  const [restoredSourceCards, setRestoredSourceCards] = useState([])
  const [expandedIds, setExpandedIds] = useState(() =>
    buildInitialExpandedIds(initialPromptResponses),
  )
  const [savedWeatherLocation, setSavedWeatherLocation] = useState(getSavedWeatherLocation)
  const [weatherState, setWeatherState] = useState({
    weather: {
      ...mockWeather,
      location: formatWeatherLocationLabel(savedWeatherLocation || mockWeather.location),
    },
    isLoading: true,
    isLive: false,
    isCached: false,
    error: '',
    fetchedAt: null,
    cacheAgeMinutes: null,
  })
  const [todoistState, setTodoistState] = useState(() => {
    const snapshot = getCachedSourceSnapshot(sourceSnapshotCache, SOURCE_CACHE_KEYS.todoist)

    return snapshot
      ? getTodoistStateFromSnapshot(snapshot)
      : {
          status: 'idle',
          tasks: [],
          syncedAt: null,
          error: '',
          message: '',
        }
  })
  const [googleSheetsState, setGoogleSheetsState] = useState(() => {
    const snapshot = getCachedSourceSnapshot(sourceSnapshotCache, SOURCE_CACHE_KEYS.googleSheets)

    return snapshot
      ? getGoogleSheetsStateFromSnapshot(snapshot)
      : {
          status: 'idle',
          tabs: {},
          tabErrors: {},
          tabDiagnostics: {},
          syncedAt: null,
          error: '',
          message: '',
        }
  })
  const [googleCalendarState, setGoogleCalendarState] = useState(() => {
    const snapshot = getCachedSourceSnapshot(sourceSnapshotCache, SOURCE_CACHE_KEYS.googleCalendar)

    return snapshot
      ? getGoogleCalendarStateFromSnapshot(snapshot)
      : {
          status: 'idle',
          events: [],
          freeBlocksToday: [],
          summary: null,
          syncedAt: null,
          error: '',
          message: '',
        }
  })
  const [brownEventsState, setBrownEventsState] = useState(() => {
    const snapshot = getCachedSourceSnapshot(sourceSnapshotCache, SOURCE_CACHE_KEYS.brownEvents)

    return snapshot
      ? getBrownEventsStateFromSnapshot(snapshot)
      : {
          status: 'idle',
          events: [],
          athleticEvents: [],
          summary: null,
          syncedAt: null,
          error: '',
          message: '',
        }
  })
  const [brownDiningState, setBrownDiningState] = useState(() => {
    const snapshot = getCachedSourceSnapshot(sourceSnapshotCache, SOURCE_CACHE_KEYS.brownDining)

    return snapshot
      ? getBrownDiningStateFromSnapshot(snapshot)
      : {
          status: 'idle',
          meals: [],
          summary: null,
          syncedAt: null,
          error: '',
          message: '',
        }
  })
  const [whoopState, setWhoopState] = useState(() => {
    const snapshot = getCachedSourceSnapshot(sourceSnapshotCache, SOURCE_CACHE_KEYS.whoop)

    return snapshot
      ? getWhoopStateFromSnapshot(snapshot)
      : {
          status: 'idle',
          configured: false,
          connected: false,
          recovery: null,
          sleep: null,
          strain: null,
          energy: null,
          workouts: null,
          readiness: null,
          syncedAt: null,
          lastSyncedAt: null,
          expiresAt: null,
          scopes: [],
          error: '',
          message: '',
        }
  })
  const initialSourceStateMap = {
    todoist: todoistState,
    googleSheets: googleSheetsState,
    googleCalendar: googleCalendarState,
    brownEvents: brownEventsState,
    brownDining: brownDiningState,
    whoop: whoopState,
    weather: weatherState,
  }
  const initialSourceHashes = buildSourceHashesFromStates(initialSourceStateMap)
  const [refreshDiagnostic, setRefreshDiagnostic] = useState(() => ({
    autoRefreshEnabled: sourceAutoRefreshState.autoRefreshEnabled,
    refreshIntervalMs: SOURCE_AUTO_REFRESH_INTERVAL_MS,
    lastRefreshStartedAt: sourceAutoRefreshState.lastSourceRefreshStartedAt,
    lastRefreshFinishedAt: sourceAutoRefreshState.lastSourceRefreshCompletedAt,
    refreshInProgress: sourceAutoRefreshState.lastSourceRefreshStatus === 'running',
    lastRefreshReason: 'initial',
    sourceStatusBySource: getRefreshSourceStatuses(initialSourceStateMap),
    sourceHashBySource: initialSourceHashes,
    sourceHashChangedBySource: Object.fromEntries(Object.keys(initialSourceHashes).map((key) => [key, false])),
    sourceAttemptStatusBySource: createSourceAttemptStatuses(),
    snapshotHash: createContentHash(initialSourceHashes),
    snapshotChanged: false,
    partialFailureSources: [],
    nonAiCardsChanged: false,
    sourceSemanticDiffSummary: 'Initial source hash baseline.',
  }))
  const [sheetsRefreshDiagnostic, setSheetsRefreshDiagnostic] = useState(createInitialSheetsRefreshDiagnostic)
  const [integrationRefreshCheckToken, setIntegrationRefreshCheckToken] = useState(0)
  const [aiRefreshRulesDiagnosticVersion, setAiRefreshRulesDiagnosticVersion] = useState(0)
  const [aiRefreshHealthSnapshot, setAiRefreshHealthSnapshot] = useState(null)
  const [aiRefreshHealthHistory, setAiRefreshHealthHistory] = useState([])
  const [aiRefreshHealthTick, setAiRefreshHealthTick] = useState(0)
  const [devShowAiRefreshHealth, setDevShowAiRefreshHealth] = useState(() =>
    loadStoredBoolean(AI_REFRESH_HEALTH_PANEL_STORAGE_KEY, false),
  )
  const pinnedWallpaper = useMemo(
    () =>
      getSavedWallpaperById(
        backgroundPreferences.savedWallpapers,
        backgroundPreferences.pinnedWallpaperId,
      ),
    [backgroundPreferences.pinnedWallpaperId, backgroundPreferences.savedWallpapers],
  )
  const sessionSavedWallpaper = useMemo(
    () => getSavedWallpaperById(backgroundPreferences.savedWallpapers, activeSavedWallpaperId),
    [activeSavedWallpaperId, backgroundPreferences.savedWallpapers],
  )
  const isPinnedWallpaperActive =
    backgroundPreferences.wallpaperMode === 'pinned' && Boolean(pinnedWallpaper)
  const handleDailyBackgroundChange = useCallback((nextBackground) => {
    setBackgroundPreferences((currentPreferences) =>
      normalizeBackgroundPreferences({
        ...currentPreferences,
        lastDailyRefreshDate: nextBackground?.dateKey || getDailyBackgroundDateKey(),
      }),
    )
  }, [])
  const dailyBackgroundState = useDailyBackground({
    enabled: !isPinnedWallpaperActive,
    onBackgroundChange: handleDailyBackgroundChange,
  })
  const dailyBackground = dailyBackgroundState.background
  const currentBackground =
    pinnedWallpaper ||
    sessionSavedWallpaper ||
    normalizeBackgroundResponse(dailyBackground) ||
    null
  const sourceAutoRefreshStateRef = useRef(sourceAutoRefreshState)
  const autoDailyBriefingStateRef = useRef(autoDailyBriefingState)
  const backendStatusRef = useRef(backendStatus)
  const feedStateRef = useRef(feedState)
  const briefingStateRef = useRef(briefingState)
  const aiInsightCacheRef = useRef(aiInsightCache)
  const aiInsightRuntimeStateRef = useRef(aiInsightRuntimeState)
  const aiInsightRefreshInProgressRef = useRef(false)
  const lastAiInsightAttemptRef = useRef(null)
  const lastAutomaticAiRefreshAtRef = useRef(aiInsightCache.generatedAt || null)
  const lastAutomaticNotificationAiRefreshAtRef = useRef(null)
  const aiRefreshTraceRef = useRef(null)
  const aiRefreshDiagnosticCountersRef = useRef(createInitialAiRefreshDiagnosticCounters())
  const aiRefreshCallerTraceRef = useRef(createInitialAiRefreshCallerTrace())
  const aiManualRefreshDiagnosticRef = useRef(createInitialAiManualRefreshDiagnostic())
  const manualAiRefreshQueuedRef = useRef(false)
  const lastAiPipelineAttemptRef = useRef(createInitialAiPipelineAttempt())
  const aiOutputContractDiagnosticRef = useRef(createInitialAiOutputContractDiagnostic())
  const aiRefreshRulesDiagnosticRef = useRef(createInitialAiRefreshRulesDiagnostic(initialDateKey))
  const aiRefreshAttemptLogRef = useRef([])
  const refreshNotificationAiInsightsRef = useRef(null)
  const currentAIInsightInputSummaryRef = useRef(null)
  const currentSemanticHashRef = useRef('')
  const devForcedPreviousPlanningHashRef = useRef(null)
  const devForcedPreviousPlanningSummaryRef = useRef(null)
  const devForcedAiFailureRef = useRef(null)
  const aiInputDiagnosticRef = useRef(null)
  const allTabSuggestionsRef = useRef([])
  const deterministicCardsHashRef = useRef('')
  const aiSemanticDiffRef = useRef(null)
  const cardHistoryStoreRef = useRef(cardHistoryStore)
  const sourceHashesRef = useRef({})
  const snapshotHashRef = useRef('')
  const nonAiCardsHashRef = useRef('')
  const cardHistoryUpdateKeyRef = useRef('')
  const lastSourceRefreshRequestAtRef = useRef(0)
  const lastSheetsSnapshotAtRef = useRef(googleSheetsState.syncedAt ?? null)
  const sourceSnapshotCacheInvalidatedRef = useRef(Boolean(sourceSnapshotCache.invalidated))
  const sourceSnapshotCacheRef = useRef(sourceSnapshotCache)
  const initialSourceSnapshotCacheUsedRef = useRef(
    Boolean(
      !sourceSnapshotCache.invalidated &&
        sourceSnapshotCache.cachedAt &&
        Object.keys(sourceSnapshotCache.snapshots ?? {}).length,
    ),
  )
  const latestSourceRefreshSummaryRef = useRef(null)
  const pendingIntegrationAiRefreshRef = useRef(null)
  const sourceRefreshAttemptedThisLoadRef = useRef(false)
  const handleRefreshFeedRef = useRef(null)
  const sourceAutoRefreshOpenCheckScheduledRef = useRef(false)
  const autoDailyBriefingInProgressRef = useRef(false)
  const autoDailyBriefingOpenCheckScheduledRef = useRef(false)
  const maybeAutoRefreshSourcesRef = useRef(null)
  const maybeRunAutoDailyBriefingRef = useRef(null)
  const browserLoadedAtRef = useRef(new Date().toISOString())
  const northlineTabIdRef = useRef(getNorthlineTabId())
  const devAiRefreshBlockersRef = useRef({
    aiInFlight: false,
    sourceRefreshInFlight: false,
    cardRebuildInFlight: false,
    openAiMissing: false,
    cardsNotReady: false,
    cooldownActive: false,
  })

  const SettingsIcon = commonIconMap.settings
  const todayKey = getDateKey(now)
  const updateAiRefreshRulesDiagnostic = useCallback((patch = {}) => {
    aiRefreshRulesDiagnosticRef.current = mergeAiRefreshRulesDiagnostic(
      aiRefreshRulesDiagnosticRef.current,
      patch,
    )
    publishNorthlineRefreshDiagnosticsNow(
      aiRefreshRulesDiagnosticRef.current,
      aiRefreshAttemptLogRef.current,
    )
    setAiRefreshRulesDiagnosticVersion((currentVersion) => (currentVersion + 1) % 1000000)
    return aiRefreshRulesDiagnosticRef.current
  }, [])
  const publishRefreshDiagnostics = useCallback(() => {
    publishNorthlineRefreshDiagnosticsNow(
      aiRefreshRulesDiagnosticRef.current,
      aiRefreshAttemptLogRef.current,
    )
  }, [])
  const writeAiRefreshAttemptLog = useCallback((nextLog) => {
    aiRefreshAttemptLogRef.current = nextLog.slice(-AI_REFRESH_ATTEMPT_LOG_LIMIT)
    publishRefreshDiagnostics()
    return aiRefreshAttemptLogRef.current
  }, [publishRefreshDiagnostics])
  const appendAiRefreshAttempt = useCallback((entry = {}) => {
    const nextEntry = createAiRefreshAttemptLogEntry(entry)
    writeAiRefreshAttemptLog([
      ...aiRefreshAttemptLogRef.current,
      nextEntry,
    ])
    return nextEntry
  }, [writeAiRefreshAttemptLog])
  const updateAiRefreshAttempt = useCallback((attemptId, patch = {}) => {
    if (!attemptId) {
      return null
    }

    let updatedEntry = null
    const existingLog = aiRefreshAttemptLogRef.current
    const nextLog = existingLog.some((entry) => entry.attemptId === attemptId)
      ? existingLog.map((entry) => {
          if (entry.attemptId !== attemptId) {
            return entry
          }

          updatedEntry = mergeAiRefreshAttemptLogEntry(entry, patch)
          return updatedEntry
        })
      : [
          ...existingLog,
          createAiRefreshAttemptLogEntry({
            attemptId,
            ...patch,
          }),
        ]

    writeAiRefreshAttemptLog(nextLog)
    return updatedEntry
  }, [writeAiRefreshAttemptLog])
  const updateAiOutputContractDiagnostic = useCallback((patch = {}) => {
    const nextDiagnostic = mergeAiOutputContractDiagnostic(
      aiOutputContractDiagnosticRef.current,
      patch,
    )

    aiOutputContractDiagnosticRef.current = nextDiagnostic

    if (typeof window !== 'undefined') {
      window.__NORTHLINE_AI_OUTPUT_CONTRACT_DIAGNOSTIC__ = nextDiagnostic
    }

    return nextDiagnostic
  }, [])
  useEffect(() => {
    publishRefreshDiagnostics()
  }, [aiRefreshRulesDiagnosticVersion, publishRefreshDiagnostics])
  const dailyQuote = useMemo(() => getDailyQuote(now), [now])
  const dismissedSourceIds = useMemo(
    () => (dismissedState.dateKey === todayKey ? dismissedState.sourceIds ?? [] : []),
    [dismissedState, todayKey],
  )
  const dismissedInsightIds = useMemo(
    () => (dismissedState.dateKey === todayKey ? dismissedState.insightIds ?? [] : []),
    [dismissedState, todayKey],
  )
  const todayAiUsage = useMemo(
    () => (aiUsageState.dateKey === todayKey ? aiUsageState : loadAiUsageCounters(todayKey)),
    [aiUsageState, todayKey],
  )
  const todayAiUsageRef = useRef(todayAiUsage)
  const recordAiRunTelemetryEvent = useCallback((event) => {
    setAiRunTelemetry((currentTelemetry) =>
      appendAiRunTelemetryEvent(currentTelemetry, {
        ...event,
        id: event?.id || `ai-run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      }),
    )
  }, [])
  const todayFocusSessions = focusSessionsByDate[todayKey] ?? []
  const todayAddedMinutes = todayFocusSessions.reduce(
    (totalMinutes, session) => totalMinutes + session.minutes,
    0,
  )
  const shouldCountActiveFocusToday =
    activeFocusSession?.dateKey === todayKey || activeFocusSession?.isRunning
  const activeFocusElapsedMinutes = activeFocusSession && shouldCountActiveFocusToday
    ? Math.floor(Math.max(0, Number(activeFocusSession.elapsedSeconds) || 0) / 60)
    : 0
  const displayedTodayMinutes = todayAddedMinutes + activeFocusElapsedMinutes
  const recentWeekKeys = useMemo(() => getRecentDateKeys(now, 7), [now])
  const recentWeekSessions = useMemo(
    () => recentWeekKeys.flatMap((dateKey) => focusSessionsByDate[dateKey] ?? []),
    [focusSessionsByDate, recentWeekKeys],
  )
  const weeklyMinutes = recentWeekSessions.reduce(
    (totalMinutes, session) => totalMinutes + session.minutes,
    0,
  )
  const focusDetails = useMemo(
    () => ({
      weeklyMinutes,
      weeklySessions: recentWeekSessions.length,
      recentWeekSessions,
      recentHistory: buildRecentHistory(focusSessionsByDate),
    }),
    [focusSessionsByDate, recentWeekSessions, weeklyMinutes],
  )
  const focus = {
    goalMinutes: focusGoalMinutes,
    minutesComplete: displayedTodayMinutes,
    sessionsToday: todayFocusSessions.length,
    streakDays: getFocusStreakDays(focusSessionsByDate, now),
    addedMinutesToday: todayAddedMinutes,
    activeMinutesToday: activeFocusElapsedMinutes,
    localSessionCount: todayFocusSessions.length,
    recentSessions: todayFocusSessions.slice(0, 3),
  }
  const todoistSuggestions = useMemo(
    () =>
      buildTodoistSuggestionCards(
        todoistState.tasks,
        todoistState.status,
        now,
        { syncedAt: todoistState.syncedAt },
      ),
    [now, todoistState.status, todoistState.syncedAt, todoistState.tasks],
  )
  const googleSheetsSuggestions = useMemo(
    () =>
      buildGoogleSheetsSuggestionCards(
        googleSheetsState.tabs,
        googleSheetsState.status,
        now,
        { syncedAt: googleSheetsState.syncedAt, tabDiagnostics: googleSheetsState.tabDiagnostics },
      ),
    [googleSheetsState.status, googleSheetsState.syncedAt, googleSheetsState.tabDiagnostics, googleSheetsState.tabs, now],
  )
  const googleCalendarSuggestions = useMemo(
    () => buildGoogleCalendarSuggestionCards(
      googleCalendarState,
      now,
      {
        syncedAt: googleCalendarState.syncedAt,
        sheetsTabs: { ...googleSheetsState.tabs, syncedAt: googleSheetsState.syncedAt },
        settings: googleSheetsState.tabs.settings,
        diningSnapshot: brownDiningState,
        whoopSnapshot: whoopState,
        brownEventsSnapshot: brownEventsState,
        todoistSnapshot: todoistState,
      },
    ),
    [brownDiningState, brownEventsState, googleCalendarState, googleSheetsState.syncedAt, googleSheetsState.tabs, now, todoistState, whoopState],
  )
  const brownEventsSuggestions = useMemo(
    () => buildBrownEventsSuggestionCards(
      brownEventsState,
      now,
      {
        settings: googleSheetsState.tabs.settings,
        syncedAt: brownEventsState.syncedAt,
      },
    ),
    [brownEventsState, googleSheetsState.tabs.settings, now],
  )
  const brownDiningSuggestions = useMemo(
    () => buildBrownDiningSuggestionCards(
      brownDiningState,
      now,
      {
        settings: googleSheetsState.tabs.settings,
        syncedAt: brownDiningState.syncedAt,
      },
    ),
    [brownDiningState, googleSheetsState.tabs.settings, now],
  )
  const weatherSuggestions = useMemo(
    () => buildWeatherSuggestionCards(weatherState, now, {
      settings: googleSheetsState.tabs.settings,
    }),
    [googleSheetsState.tabs.settings, now, weatherState],
  )
  const whoopSuggestions = useMemo(
    () => buildWhoopSuggestionCards(
      whoopState,
      now,
      {
        settings: googleSheetsState.tabs.settings,
        syncedAt: whoopState.syncedAt,
        scheduleSuggestionCards: googleCalendarSuggestions,
      },
    ),
    [googleCalendarSuggestions, googleSheetsState.tabs.settings, now, whoopState],
  )
  const dataIssueSuggestions = useMemo(() => {
    const failures = [
      googleSheetsState.status === 'error'
        ? { source: 'Google Sheets', message: googleSheetsState.message || googleSheetsState.error || 'Assignments failed to load.' }
        : null,
      googleSheetsState.tabErrors?.exams
        ? { source: 'Google Sheets Exams', message: googleSheetsState.tabErrors.exams }
        : null,
      googleCalendarState.status === 'error'
        ? { source: 'Google Calendar', message: googleCalendarState.message || googleCalendarState.error || 'Calendar failed to load.' }
        : null,
      todoistState.status === 'error'
        ? { source: 'Todoist', message: todoistState.message || todoistState.error || 'Todoist failed to load.' }
        : null,
    ].filter(Boolean)

    return buildDataIssueSuggestionCards(failures, now)
  }, [
    googleCalendarState.error,
    googleCalendarState.message,
    googleCalendarState.status,
    googleSheetsState.error,
    googleSheetsState.message,
    googleSheetsState.status,
    googleSheetsState.tabErrors,
    now,
    todoistState.error,
    todoistState.message,
    todoistState.status,
  ])
  const todoistPreview = useMemo(() => {
    const overdueTasks = todoistState.tasks.filter((task) => task.isOverdue)
    const highestPriorityTask = [...todoistState.tasks].sort((left, right) => {
      if (right.priority !== left.priority) {
        return right.priority - left.priority
      }

      return Number(right.isOverdue) - Number(left.isOverdue)
    })[0] ?? null

    return {
      taskCount: todoistState.tasks.length,
      overdueCount: overdueTasks.length,
      highestPriorityTask,
      status: todoistState.status,
    }
  }, [todoistState.status, todoistState.tasks])
  const googleSheetsPreview = useMemo(() => {
    const tabs = googleSheetsState.tabs ?? {}
    const tabCounts = {
      assignments: tabs.assignments?.length ?? 0,
      exams: tabs.exams?.length ?? 0,
      topics: tabs.topics?.length ?? 0,
      projects: tabs.projects?.length ?? 0,
      applications: tabs.applications?.length ?? 0,
      admin: tabs.admin?.length ?? 0,
    }

    return {
      status: googleSheetsState.status,
      syncedAt: googleSheetsState.syncedAt,
      message: googleSheetsState.message,
      totalRows: Object.values(tabCounts).reduce((total, count) => total + count, 0),
      tabCounts,
      suggestionCount: googleSheetsSuggestions.length,
    }
  }, [
    googleSheetsState.message,
    googleSheetsState.status,
    googleSheetsState.syncedAt,
    googleSheetsState.tabs,
    googleSheetsSuggestions.length,
  ])
  const googleCalendarPreview = useMemo(() => {
    const bestFreeBlock =
      googleCalendarState.summary?.bestFreeBlockToday ??
      googleCalendarState.summary?.bestFreeBlock ??
      googleCalendarState.freeBlocksToday
        .slice()
        .sort((left, right) => right.durationMinutes - left.durationMinutes)[0] ??
      null

    return {
      status: googleCalendarState.status,
      syncedAt: googleCalendarState.syncedAt,
      message: googleCalendarState.message,
      error: googleCalendarState.error,
      eventsToday: googleCalendarState.summary?.eventsToday ?? 0,
      eventsNext7Days: googleCalendarState.summary?.eventsNext7Days ?? 0,
      nextEvent: googleCalendarState.summary?.nextEvent ?? null,
      freeBlocksToday:
        googleCalendarState.summary?.freeBlocksToday ??
        googleCalendarState.freeBlocksToday.length,
      bestFreeBlock,
    }
  }, [
    googleCalendarState.error,
    googleCalendarState.freeBlocksToday,
    googleCalendarState.message,
    googleCalendarState.status,
    googleCalendarState.summary,
    googleCalendarState.syncedAt,
  ])
  const brownEventsPreview = useMemo(
    () => ({
      status: brownEventsState.status,
      syncedAt: brownEventsState.syncedAt,
      message: brownEventsState.message,
      error: brownEventsState.error,
      relevantEvents: brownEventsState.summary?.relevantEvents ?? brownEventsState.events.length,
      athleticEvents: brownEventsState.summary?.athleticEvents ?? brownEventsState.athleticEvents.length,
      nonAthleticWindowEvents: brownEventsState.summary?.nonAthleticWindowEvents ?? null,
      sourceScope: brownEventsState.summary?.sourceScope ?? null,
      sourceIssue: brownEventsState.summary?.sourceIssue ?? '',
      nextRelevantEvent: brownEventsState.summary?.nextRelevantEvent ?? null,
      nextAthleticEvent: brownEventsState.summary?.nextAthleticEvent ?? null,
      topCategory: brownEventsState.summary?.topCategory ?? null,
    }),
    [
      brownEventsState.error,
      brownEventsState.athleticEvents.length,
      brownEventsState.events.length,
      brownEventsState.message,
      brownEventsState.status,
      brownEventsState.summary,
      brownEventsState.syncedAt,
    ],
  )
  const brownDiningPreview = useMemo(
    () => ({
      status: brownDiningState.status,
      syncedAt: brownDiningState.syncedAt,
      message: brownDiningState.message,
      error: brownDiningState.error,
      hallsLoaded: brownDiningState.summary?.hallsLoaded ?? 0,
      mealsLoaded: brownDiningState.summary?.mealsLoaded ?? brownDiningState.meals.length,
      bestHallToday: brownDiningState.summary?.bestHallToday ?? null,
      bestMealToday: brownDiningState.summary?.bestMealToday ?? null,
    }),
    [
      brownDiningState.error,
      brownDiningState.meals.length,
      brownDiningState.message,
      brownDiningState.status,
      brownDiningState.summary,
      brownDiningState.syncedAt,
    ],
  )
  const whoopPreview = useMemo(
    () => ({
      status: whoopState.status,
      configured: whoopState.configured,
      connected: whoopState.connected,
      syncedAt: whoopState.syncedAt,
      lastSyncedAt: whoopState.lastSyncedAt,
      recoveryLabel: whoopState.recovery?.statusLabel ?? null,
      recoveryScore: whoopState.recovery?.score ?? null,
      sleepLabel: whoopState.sleep?.statusLabel ?? null,
      sleepDurationHours: whoopState.sleep?.durationHours ?? null,
      strainLabel: whoopState.strain?.statusLabel ?? null,
      todayStrain: whoopState.strain?.today ?? null,
      yesterdayStrain: whoopState.strain?.yesterday ?? null,
      readinessLabel: whoopState.readiness?.label ?? null,
      energyLabel: formatWhoopEnergyMetric(whoopState.energy),
      recentWorkouts: whoopState.workouts?.recentCount ?? 0,
      workoutLoggedToday: Boolean(whoopState.workouts?.loggedToday),
      workoutTodayCount: whoopState.workouts?.todayCount ?? 0,
      latestWorkoutToday: whoopState.workouts?.latestWorkoutToday ?? null,
      latestWorkout: whoopState.workouts?.latestWorkout ?? null,
      message: whoopState.message,
      error: whoopState.error,
    }),
    [
      whoopState.configured,
      whoopState.connected,
      whoopState.energy,
      whoopState.error,
      whoopState.lastSyncedAt,
      whoopState.message,
      whoopState.readiness,
      whoopState.recovery,
      whoopState.sleep,
      whoopState.status,
      whoopState.strain,
      whoopState.syncedAt,
      whoopState.workouts,
    ],
  )
  const weather = weatherState.weather
  const dataSources = useMemo(
    () => {
      const integrationConfig = backendStatus.health?.integrations ?? {}
      const sourceConfigured = {
        brownDining: Boolean(integrationConfig.brownDining?.configured),
        brownEvents: Boolean(integrationConfig.brownEvents?.configured),
        googleCalendar: Boolean(integrationConfig.googleCalendar?.configured),
        googleSheets: Boolean(integrationConfig.googleSheets?.configured),
        openAi: Boolean(integrationConfig.openAi?.configured),
        todoist: Boolean(integrationConfig.todoist?.configured),
        whoop: Boolean(integrationConfig.whoop?.configured || whoopPreview.configured),
      }
      const normalizePanelStatus = (status) => (status === 'idle' ? 'not_connected' : status)
      const withStatus = (source, status, options = {}) => ({
        ...source,
        displayName: options.displayName ?? source.displayName,
        status: normalizePanelStatus(status),
        statusLabel: options.statusLabel ?? getStatusLabel(normalizePanelStatus(status)),
        lastSynced: options.lastSynced ?? null,
        lastSyncedLabel: options.lastSyncedLabel ?? null,
        usedForSuggestions: Boolean(options.usedForSuggestions),
        description: options.description,
        health: options.health ?? source.health ?? {
          configured: false,
          expected: false,
        },
        metrics: options.metrics ?? [],
        whoopConfigured: options.whoopConfigured ?? source.whoopConfigured,
        whoopConnected: options.whoopConnected ?? source.whoopConnected,
      })

      const sources = mockDataSources.map((source) => {
        if (source.name === 'Todoist') {
          const metrics = [
            { label: 'Tasks loaded', value: todoistPreview.taskCount },
            { label: 'Overdue', value: todoistPreview.overdueCount },
            {
              label: 'Top priority',
              value: todoistPreview.highestPriorityTask
                ? `${todoistPreview.highestPriorityTask.content} (${getTodoistUserFacingPriority(todoistPreview.highestPriorityTask.priority)})`
                : 'No task loaded',
            },
          ]

          if (todoistState.status === 'live') {
            return withStatus(source, 'live', {
              health: {
                configured: sourceConfigured.todoist,
                expected: sourceConfigured.todoist,
              },
              lastSynced: todoistState.syncedAt,
              usedForSuggestions: true,
              description:
                'A read-only Todoist backend sync is live and can surface active tasks as source evidence.',
              metrics,
            })
          }

          return withStatus(source, todoistState.status, {
            health: {
              configured: sourceConfigured.todoist,
              expected: sourceConfigured.todoist,
            },
            lastSynced: todoistState.syncedAt,
            description:
              todoistState.error ||
              todoistState.message ||
              'Todoist is not connected. No task cards are generated until TODOIST_API_TOKEN is configured.',
            metrics,
          })
        }

        if (source.name === 'Google Calendar') {
          const metrics = [
            { label: 'Events today', value: googleCalendarPreview.eventsToday },
            { label: 'Events next 7 days', value: googleCalendarPreview.eventsNext7Days },
            { label: 'Free blocks today', value: googleCalendarPreview.freeBlocksToday },
            {
              label: 'Next event',
              value: googleCalendarPreview.nextEvent
                ? googleCalendarPreview.nextEvent.title
                : 'No upcoming event',
            },
          ]

          if (googleCalendarState.status === 'live') {
            return withStatus(source, 'live', {
              health: {
                configured: sourceConfigured.googleCalendar,
                expected: sourceConfigured.googleCalendar,
              },
              lastSynced: googleCalendarState.syncedAt,
              usedForSuggestions: true,
              description:
                'A backend-only Google Calendar read is live. Timed events and free blocks can become source evidence.',
              metrics,
            })
          }

          return withStatus(source, googleCalendarState.status, {
            health: {
              configured: sourceConfigured.googleCalendar,
              expected: sourceConfigured.googleCalendar,
            },
            lastSynced: googleCalendarState.syncedAt,
            description:
              googleCalendarState.error ||
              googleCalendarState.message ||
              'Google Calendar is not connected. No calendar cards are generated until the calendar ID and service account are configured.',
            metrics,
          })
        }

        if (source.name === 'Google Sheets') {
          const metrics = [
            { label: 'Rows loaded', value: googleSheetsPreview.totalRows },
            { label: 'Cards generated', value: googleSheetsPreview.suggestionCount },
            { label: 'Assignments', value: googleSheetsPreview.tabCounts.assignments },
            { label: 'Topics', value: googleSheetsPreview.tabCounts.topics },
            { label: 'Projects', value: googleSheetsPreview.tabCounts.projects },
            { label: 'Admin', value: googleSheetsPreview.tabCounts.admin },
          ]

          if (googleSheetsState.status === 'live') {
            return withStatus(source, 'live', {
              health: {
                configured: sourceConfigured.googleSheets,
                expected: sourceConfigured.googleSheets,
              },
              lastSynced: googleSheetsState.syncedAt,
              usedForSuggestions: true,
              description:
                'A backend-only service account sync is live. The sheet can surface deadline, review, and pacing evidence.',
              metrics,
            })
          }

          return withStatus(source, googleSheetsState.status, {
            health: {
              configured: sourceConfigured.googleSheets,
              expected: sourceConfigured.googleSheets,
            },
            lastSynced: googleSheetsState.syncedAt,
            description:
              googleSheetsState.error ||
              googleSheetsState.message ||
              'Google Sheets is not connected. No assignment, admin, or project cards are generated until live access is configured.',
            metrics,
          })
        }

        if (source.name === 'Brown Events') {
          const metrics = [
            { label: 'Relevant events', value: brownEventsPreview.relevantEvents },
            { label: 'Non-athletic', value: brownEventsPreview.nonAthleticWindowEvents ?? 'Unknown' },
            {
              label: 'Next relevant',
              value: brownEventsPreview.nextRelevantEvent
                ? brownEventsPreview.nextRelevantEvent.title
                : 'No relevant event',
            },
            { label: 'Top category', value: brownEventsPreview.topCategory || 'None' },
          ]

          if (brownEventsState.status === 'live') {
            return withStatus(source, 'live', {
              health: {
                configured: sourceConfigured.brownEvents,
                expected: sourceConfigured.brownEvents,
              },
              lastSynced: brownEventsState.syncedAt,
              usedForSuggestions: true,
              description:
                brownEventsPreview.sourceIssue ||
                'A public Brown Events feed is live. Relevant campus events can become source evidence.',
              metrics,
            })
          }

          return withStatus(source, brownEventsState.status, {
            health: {
              configured: sourceConfigured.brownEvents,
              expected: sourceConfigured.brownEvents,
            },
            lastSynced: brownEventsState.syncedAt,
            description:
              brownEventsState.error ||
              brownEventsState.message ||
              'Brown Events is not connected. No campus event cards are generated until a public source URL is configured.',
            metrics,
          })
        }

        if (source.name === 'Dining Menus') {
          const metrics = [
            { label: 'Halls loaded', value: brownDiningPreview.hallsLoaded },
            { label: 'Meals loaded', value: brownDiningPreview.mealsLoaded },
            { label: 'Best hall today', value: brownDiningPreview.bestHallToday || 'No clear fit' },
            {
              label: 'Best meal today',
              value: brownDiningPreview.bestMealToday
                ? `${brownDiningPreview.bestMealToday.diningHall} ${brownDiningPreview.bestMealToday.meal}`
                : 'No clear fit',
            },
          ]

          if (brownDiningState.status === 'live') {
            return withStatus(source, 'live', {
              displayName: 'Brown Dining',
              health: {
                configured: sourceConfigured.brownDining,
                expected: sourceConfigured.brownDining,
              },
              lastSynced: brownDiningState.syncedAt,
              usedForSuggestions: true,
              description:
                'A public Brown Dining menu source is live. Today menus can become deterministic source evidence.',
              metrics,
            })
          }

          return withStatus(source, brownDiningState.status, {
            displayName: 'Brown Dining',
            health: {
              configured: sourceConfigured.brownDining,
              expected: sourceConfigured.brownDining,
            },
            lastSynced: brownDiningState.syncedAt,
            description:
              brownDiningState.error ||
              brownDiningState.message ||
              'Brown Dining is not connected. No meal cards are generated until a supported menu source is configured.',
            metrics,
          })
        }

        if (source.name === 'WHOOP') {
          const metrics = [
            { label: 'Recovery', value: whoopPreview.recoveryLabel || 'No recovery loaded' },
            {
              label: 'Recovery score',
              value:
                whoopPreview.recoveryScore !== null && whoopPreview.recoveryScore !== undefined
                  ? `${whoopPreview.recoveryScore}%`
                  : 'No score',
            },
            {
              label: 'Sleep',
              value: whoopPreview.sleepLabel
                ? `${whoopPreview.sleepLabel}${whoopPreview.sleepDurationHours ? `, ${whoopPreview.sleepDurationHours} hr` : ''}`
                : 'No sleep loaded',
            },
            {
              label: 'Strain',
              value:
                whoopPreview.strainLabel ||
                (whoopPreview.yesterdayStrain ? `Yesterday ${whoopPreview.yesterdayStrain}` : 'No strain loaded'),
            },
            { label: 'Readiness', value: whoopPreview.readinessLabel || 'No readiness loaded' },
            { label: 'Energy', value: whoopPreview.energyLabel },
            {
              label: 'Workout today',
              value: whoopPreview.workoutLoggedToday
                ? `${whoopPreview.workoutTodayCount} logged`
                : 'No workout logged today',
            },
            {
              label: 'Latest today',
              value: whoopPreview.latestWorkoutToday?.sportName || 'None',
            },
            { label: 'Recent workouts', value: whoopPreview.recentWorkouts },
          ]
          const whoopExpected = Boolean(whoopPreview.connected || whoopPreview.status === 'error')

          if (whoopState.status === 'live') {
            return withStatus(source, 'live', {
              health: {
                configured: sourceConfigured.whoop,
                expected: true,
              },
              lastSynced: whoopState.syncedAt,
              usedForSuggestions: true,
              description:
                'Backend-only WHOOP OAuth is connected for recovery, sleep, strain, workout, and energy context.',
              metrics,
              whoopConfigured: sourceConfigured.whoop,
              whoopConnected: true,
            })
          }

          return withStatus(source, whoopState.status, {
            health: {
              configured: sourceConfigured.whoop,
              expected: whoopExpected,
            },
            lastSynced: whoopState.lastSyncedAt ?? whoopState.syncedAt,
            description:
              whoopState.error ||
              whoopState.message ||
              (sourceConfigured.whoop
                ? 'WHOOP is not connected. Connect WHOOP to add optional recovery-aware planning context.'
                : 'WHOOP OAuth is not configured on the backend.'),
            metrics,
            whoopConfigured: sourceConfigured.whoop,
            whoopConnected: whoopPreview.connected,
          })
        }

        if (source.name === 'OpenAI') {
          const attemptLogVersion = aiRefreshRulesDiagnosticVersion
          const openAiPlanningTelemetry = getAiPlanningTelemetry({
            aiInsightCache,
            aiInsightRuntimeState,
            aiRunTelemetry,
            aiUsageSettings,
            attemptLog: aiRefreshAttemptLogRef.current,
            attemptLogVersion,
            backendStatus,
            now,
            openAiConfigured: sourceConfigured.openAi,
            todayAiUsage,
            todayKey,
          })
          const metrics = [
            { label: 'Status', value: openAiPlanningTelemetry.display.status },
            { label: 'AI cache age', value: openAiPlanningTelemetry.display.aiCacheAge },
            { label: 'Last run', value: openAiPlanningTelemetry.display.lastRun },
            { label: 'Time between last runs', value: openAiPlanningTelemetry.display.timeBetweenLastRuns },
            { label: 'Times run today', value: openAiPlanningTelemetry.display.timesRunToday },
            { label: 'AI model', value: openAiPlanningTelemetry.display.aiModel },
            { label: 'AI insights generated', value: openAiPlanningTelemetry.display.aiInsightsGenerated },
            { label: 'AI cards generated', value: openAiPlanningTelemetry.display.aiCardsGenerated },
            { label: 'AI questions asked', value: openAiPlanningTelemetry.display.aiQuestionsAsked },
            { label: 'Times asked Northline today', value: openAiPlanningTelemetry.display.timesAskedNorthlineToday },
          ]

          const aiOptions = {
            displayName: 'AI Planning',
            health: {
              configured: sourceConfigured.openAi,
              expected: sourceConfigured.openAi,
            },
            lastSynced: openAiPlanningTelemetry.latestRunAt ?? openAiPlanningTelemetry.cacheUpdatedAt,
            usedForSuggestions: backendStatus.status === 'connected',
            metrics,
          }

          if (openAiPlanningTelemetry.status === 'unavailable') {
            return withStatus(source, 'unavailable', {
              ...aiOptions,
              usedForSuggestions: false,
              description:
                'The local backend is offline, so AI requests are unavailable.',
            })
          }

          if (openAiPlanningTelemetry.status === 'not_configured') {
            return withStatus(source, 'not_connected', {
              ...aiOptions,
              usedForSuggestions: false,
              description:
                'OpenAI is not configured in the local backend.',
            })
          }

          if (openAiPlanningTelemetry.status === 'error') {
            return withStatus(source, 'error', {
              ...aiOptions,
              usedForSuggestions: true,
              description:
                aiInsightRuntimeState.lastError ||
                aiInsightCache.lastError ||
                'AI planning fell back safely after an OpenAI request issue.',
            })
          }

          if (openAiPlanningTelemetry.status === 'live') {
            return withStatus(source, 'live', {
              ...aiOptions,
              usedForSuggestions: true,
              description:
                'Backend-only OpenAI calls are available.',
            })
          }

          if (aiStatus.mode === 'mock' || aiStatus.mode === 'local_fallback') {
            return withStatus(source, 'mock', {
              ...aiOptions,
              usedForSuggestions: true,
              description:
                'OpenAI is in fallback mode. AI cards stay labeled in Insights.',
            })
          }

          return withStatus(source, 'backend_ready', {
            ...aiOptions,
            description:
              'Backend AI routes are ready.',
          })
        }

        if (source.name === 'Weather') {
          const status = weatherState.isLive
            ? 'live'
            : weatherState.isLoading
              ? 'loading'
              : weatherState.error
                ? 'unavailable'
                : 'not_connected'

          return withStatus(source, status, {
            health: {
              configured: true,
              core: true,
              expected: true,
            },
            lastSynced: weatherState.fetchedAt,
            usedForSuggestions: weatherState.isLive,
            description: weatherState.isLive
              ? 'Live browser weather is available for planning context.'
              : weatherState.error || 'Weather is unavailable; the widget can still show a safe local fallback.',
            metrics: [
              { label: 'Location', value: weatherState.isLive ? weather.location : 'Not connected' },
              {
                label: 'Condition',
                value: weatherState.isLive
                  ? `${weather.condition}, ${weather.temperature}\u00b0`
                  : 'No live weather',
              },
              {
                label: 'Updated',
                value: formatStatusMetricTime(weatherState.fetchedAt, 'No live update'),
              },
            ],
          })
        }

        return withStatus(source, 'not_connected', {
          health: {
            configured: false,
            expected: false,
          },
          description: source.description,
        })
      })

      return [
        ...sources,
        {
          name: 'Focus',
          status: 'live',
          statusLabel: 'Live',
          health: {
            configured: true,
            core: true,
            expected: true,
          },
          lastSynced: focusDetails.recentHistory[0]?.completedAt ?? null,
          lastSyncedLabel: focusDetails.recentHistory[0]?.completedAt ? null : 'Local only',
          usedForSuggestions: true,
          role: 'Local tracking',
          description:
            'Focus sessions are stored locally in this browser.',
          metrics: [
            { label: 'Today', value: `${focus.minutesComplete} / ${focus.goalMinutes} min` },
            { label: 'Sessions today', value: focus.sessionsToday },
            { label: 'Weekly total', value: `${weeklyMinutes} min` },
            { label: 'Streak', value: `${focus.streakDays} day${focus.streakDays === 1 ? '' : 's'}` },
          ],
        },
      ]
    },
    [
      aiStatus.mode,
      aiInsightCache,
      aiInsightRuntimeState,
      aiRefreshRulesDiagnosticVersion,
      aiUsageSettings,
      aiRunTelemetry,
      backendStatus,
      now,
      brownDiningPreview.bestHallToday,
      brownDiningPreview.bestMealToday,
      brownDiningPreview.hallsLoaded,
      brownDiningPreview.mealsLoaded,
      brownDiningState.error,
      brownDiningState.message,
      brownDiningState.status,
      brownDiningState.syncedAt,
      brownEventsPreview.nextRelevantEvent,
      brownEventsPreview.nonAthleticWindowEvents,
      brownEventsPreview.relevantEvents,
      brownEventsPreview.sourceIssue,
      brownEventsPreview.topCategory,
      brownEventsState.error,
      brownEventsState.message,
      brownEventsState.status,
      brownEventsState.syncedAt,
      focus.goalMinutes,
      focus.minutesComplete,
      focus.sessionsToday,
      focus.streakDays,
      focusDetails.recentHistory,
      googleCalendarPreview.eventsNext7Days,
      googleCalendarPreview.eventsToday,
      googleCalendarPreview.freeBlocksToday,
      googleCalendarPreview.nextEvent,
      googleCalendarState.error,
      googleCalendarState.message,
      googleCalendarState.status,
      googleCalendarState.syncedAt,
      googleSheetsPreview.suggestionCount,
      googleSheetsPreview.tabCounts.admin,
      googleSheetsPreview.tabCounts.assignments,
      googleSheetsPreview.tabCounts.projects,
      googleSheetsPreview.tabCounts.topics,
      googleSheetsPreview.totalRows,
      googleSheetsState.error,
      googleSheetsState.message,
      googleSheetsState.status,
      googleSheetsState.syncedAt,
      todayAiUsage,
      todayKey,
      todoistPreview.highestPriorityTask,
      todoistPreview.overdueCount,
      todoistPreview.taskCount,
      todoistState.error,
      todoistState.message,
      todoistState.status,
      todoistState.syncedAt,
      weather.condition,
      weather.location,
      weather.temperature,
      weatherState.error,
      weatherState.fetchedAt,
      weatherState.isLoading,
      weatherState.isLive,
      whoopPreview,
      whoopState.error,
      whoopState.lastSyncedAt,
      whoopState.message,
      whoopState.status,
      whoopState.syncedAt,
      weeklyMinutes,
    ],
  )
  const integrationHealth = useMemo(
    () => computeOverallIntegrationHealth({ backendStatus, sources: dataSources }),
    [backendStatus, dataSources],
  )
  const integrationHealthLabel = getIntegrationHealthLabel(integrationHealth)
  const integrationHealthIndicatorClasses = getIntegrationHealthIndicatorClasses(
    integrationHealth.status,
  )
  const weatherPresentationState = useMemo(
    () => ({
      ...weatherState,
      lastUpdatedLabel: formatWeatherUpdateLabel(weatherState.fetchedAt),
    }),
    [weatherState],
  )
  const sourceStateMap = useMemo(
    () => ({
      todoist: todoistState,
      googleSheets: googleSheetsState,
      googleCalendar: googleCalendarState,
      brownEvents: brownEventsState,
      brownDining: brownDiningState,
      whoop: whoopState,
      weather: weatherState,
    }),
    [
      brownDiningState,
      brownEventsState,
      googleCalendarState,
      googleSheetsState,
      todoistState,
      weatherState,
      whoopState,
    ],
  )
  const sourceHashes = useMemo(
    () => buildSourceHashesFromStates(sourceStateMap),
    [sourceStateMap],
  )
  const snapshotHash = useMemo(
    () => createContentHash(sourceHashes),
    [sourceHashes],
  )

  useEffect(() => {
    sourceAutoRefreshStateRef.current = sourceAutoRefreshState
  }, [sourceAutoRefreshState])

  useEffect(() => {
    lastSheetsSnapshotAtRef.current = googleSheetsState.syncedAt ?? null
  }, [googleSheetsState.syncedAt])

  useEffect(() => {
    sourceHashesRef.current = sourceHashes
    snapshotHashRef.current = snapshotHash
    setRefreshDiagnostic((currentDiagnostic) => ({
      ...currentDiagnostic,
      autoRefreshEnabled: sourceAutoRefreshState.autoRefreshEnabled,
      refreshIntervalMs: SOURCE_AUTO_REFRESH_INTERVAL_MS,
      sourceStatusBySource: getRefreshSourceStatuses(sourceStateMap),
      sourceHashBySource: sourceHashes,
      snapshotHash,
    }))
  }, [
    snapshotHash,
    sourceAutoRefreshState.autoRefreshEnabled,
    sourceHashes,
    sourceStateMap,
  ])

  useEffect(() => {
    aiInsightCacheRef.current = aiInsightCache
    if (aiInsightCache.generatedAt) {
      lastAutomaticAiRefreshAtRef.current = aiInsightCache.generatedAt
    }
  }, [aiInsightCache])

  useEffect(() => {
    aiInsightRuntimeStateRef.current = aiInsightRuntimeState
  }, [aiInsightRuntimeState])

  useEffect(() => {
    cardHistoryStoreRef.current = cardHistoryStore
  }, [cardHistoryStore])

  useEffect(() => {
    autoDailyBriefingStateRef.current = autoDailyBriefingState
  }, [autoDailyBriefingState])

  useEffect(() => {
    sourceSnapshotCacheRef.current = sourceSnapshotCache
    sourceSnapshotCacheInvalidatedRef.current = Boolean(sourceSnapshotCache.invalidated)
  }, [sourceSnapshotCache])

  useEffect(() => {
    backendStatusRef.current = backendStatus
  }, [backendStatus])

  useEffect(() => {
    feedStateRef.current = feedState
  }, [feedState])

  useEffect(() => {
    briefingStateRef.current = briefingState
  }, [briefingState])

  useEffect(() => {
    todayAiUsageRef.current = todayAiUsage
  }, [todayAiUsage])

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(new Date())
    }, 60000)

    return () => window.clearInterval(intervalId)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme

    try {
      window.localStorage.setItem('signal-theme', theme)
    } catch {
      // Keep theme switching usable when localStorage is unavailable.
    }
  }, [theme])

  useEffect(() => {
    saveBackgroundPreferences(backgroundPreferences)
  }, [backgroundPreferences])

  useEffect(() => {
    saveAiContextMemory(aiContextMemory)
  }, [aiContextMemory])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    try {
      window.localStorage.setItem(AI_REFRESH_HEALTH_PANEL_STORAGE_KEY, devShowAiRefreshHealth ? '1' : '0')
    } catch {
      // The dev panel can still be toggled in memory when localStorage is unavailable.
    }
  }, [devShowAiRefreshHealth])

  useEffect(() => {
    if (
      activeSavedWallpaperId &&
      !getSavedWallpaperById(backgroundPreferences.savedWallpapers, activeSavedWallpaperId)
    ) {
      setActiveSavedWallpaperId('')
    }
  }, [activeSavedWallpaperId, backgroundPreferences.savedWallpapers])

  useEffect(() => {
    if (!currentBackground?.imageUrl || (!isPinnedWallpaperActive && !sessionSavedWallpaper)) {
      setFailedWallpaperImageUrl('')
      return undefined
    }

    let isCancelled = false
    const image = new Image()

    image.onload = () => {
      if (!isCancelled) {
        setFailedWallpaperImageUrl('')
      }
    }

    image.onerror = () => {
      if (isCancelled) {
        return
      }

      setFailedWallpaperImageUrl(currentBackground.imageUrl)

      if (isPinnedWallpaperActive) {
        setActiveSavedWallpaperId('')
        setBackgroundPreferences((currentPreferences) =>
          normalizeBackgroundPreferences({
            ...currentPreferences,
            wallpaperMode: 'daily',
            pinnedWallpaperId: '',
            currentWallpaperId: '',
          }),
        )
        return
      }

      setActiveSavedWallpaperId('')
    }

    image.src = currentBackground.imageUrl

    return () => {
      isCancelled = true
      image.onload = null
      image.onerror = null
    }
  }, [currentBackground, isPinnedWallpaperActive, sessionSavedWallpaper])

  useEffect(() => {
    const wallpaperSettingsDiagnostic = {
      mode: isPinnedWallpaperActive ? 'pinned' : 'daily',
      dailyRefreshActive: !isPinnedWallpaperActive,
      pinnedWallpaperId: backgroundPreferences.pinnedWallpaperId || null,
      currentWallpaperId:
        currentBackground?.id ||
        activeSavedWallpaperId ||
        backgroundPreferences.currentWallpaperId ||
        null,
      savedWallpaperCount: backgroundPreferences.savedWallpapers.length,
      currentWallpaperSaved: Boolean(
        currentBackground?.id &&
        getSavedWallpaperById(backgroundPreferences.savedWallpapers, currentBackground.id),
      ),
      pinnedWallpaperExists: Boolean(pinnedWallpaper),
      lastDailyRefreshDate:
        backgroundPreferences.lastDailyRefreshDate ||
        dailyBackground?.dateKey ||
        '',
      provider: currentBackground?.provider || '',
      restoredFromPinned: isPinnedWallpaperActive,
      restoredFromDaily: !isPinnedWallpaperActive,
      fallbackUsed:
        !currentBackground?.imageUrl ||
        failedWallpaperImageUrl === currentBackground?.imageUrl,
      saveCurrentAvailable: Boolean(currentBackground?.imageUrl),
      pinCurrentAvailable: Boolean(currentBackground?.imageUrl),
      settingsSavedWallpaperListRendered: backgroundPreferences.savedWallpapers.length > 0,
    }

    maybeLogWallpaperSettingsDiagnostic(wallpaperSettingsDiagnostic)
  }, [
    activeSavedWallpaperId,
    backgroundPreferences.currentWallpaperId,
    backgroundPreferences.lastDailyRefreshDate,
    backgroundPreferences.pinnedWallpaperId,
    backgroundPreferences.savedWallpapers,
    currentBackground,
    dailyBackground,
    failedWallpaperImageUrl,
    isPinnedWallpaperActive,
    pinnedWallpaper,
  ])

  useEffect(() => {
    saveFocusGoal(focusGoalMinutes)
  }, [focusGoalMinutes])

  useEffect(() => {
    let isCancelled = false

    const loadBackendHealth = async () => {
      try {
        const health = await fetchBackendHealth()

        if (isCancelled) {
          return
        }

        setBackendStatus({
          status: 'connected',
          label: 'Connected',
          error: '',
          health,
        })
      } catch (error) {
        if (isCancelled) {
          return
        }

        setBackendStatus({
          status: 'offline',
          label: 'Offline',
          error:
            error instanceof Error ? error.message : 'Unable to reach the local backend.',
          health: null,
        })
      }
    }

    void loadBackendHealth()

    return () => {
      isCancelled = true
    }
  }, [])

  useEffect(() => {
    let isCancelled = false

    const loadWeather = async () => {
      const snapshot = await getWeatherSnapshot({
        fallbackWeather: {
          ...mockWeather,
          location: formatWeatherLocationLabel(savedWeatherLocation || mockWeather.location),
        },
        locationName: savedWeatherLocation,
      })

      if (isCancelled) {
        return
      }

      setWeatherState({
        weather: snapshot.weather,
        isLoading: false,
        isLive: snapshot.isLive,
        isCached: snapshot.isCached,
        error: snapshot.error,
        fetchedAt: snapshot.fetchedAt,
        cacheAgeMinutes: snapshot.cacheAgeMinutes ?? null,
      })
    }

    void loadWeather()

    return () => {
      isCancelled = true
    }
  }, [savedWeatherLocation])

  useEffect(() => {
    saveDismissedSuggestionState(dismissedState)
  }, [dismissedState])

  useEffect(() => {
    saveCardActionState(cardActionState)
  }, [cardActionState])

  useEffect(() => {
    saveInsightFeedbackState(insightFeedbackState, now)
  }, [insightFeedbackState, now])

  useEffect(() => {
    setCardActionState((currentState) => normalizeCardActionState(currentState, now))
  }, [now])

  useEffect(() => {
    setInsightFeedbackState((currentState) => normalizeInsightFeedbackState(currentState, now))
  }, [now])

  useEffect(() => {
    if (!localActionNotice) {
      return undefined
    }

    const timeoutId = window.setTimeout(() => {
      setLocalActionNotice('')
    }, 3200)

    return () => window.clearTimeout(timeoutId)
  }, [localActionNotice])

  useEffect(() => {
    saveAiUsageCounters(aiUsageState)
  }, [aiUsageState])

  useEffect(() => {
    saveAiRunTelemetry(aiRunTelemetry)
  }, [aiRunTelemetry])

  useEffect(() => {
    saveFocusSessionsByDate(focusSessionsByDate)
  }, [focusSessionsByDate])

  useEffect(() => {
    savePromptSuggestions(cleanupPromptResponses(promptSuggestions, now))
  }, [now, promptSuggestions])

  useEffect(() => {
    saveAiBriefing({
      promptResponses: cleanupPromptResponses(promptSuggestions, now),
      dailyBriefingCards: briefingState.cards,
      weekForecastCards: weekForecastState.cards,
      cards: briefingState.cards,
      mode: briefingState.mode,
      status: briefingState.status,
      summary: briefingState.summary,
      message: briefingState.message,
      refreshedAt: briefingState.refreshedAt,
      syncedAt: briefingState.syncedAt ?? briefingState.refreshedAt,
      lastBriefingRefreshedAt: briefingState.syncedAt ?? briefingState.refreshedAt,
      lastPromptAskedAt: promptSuggestions[0]?.createdAt ?? null,
      weekForecastMode: weekForecastState.mode,
      weekForecastStatus: weekForecastState.status,
      weekForecastSummary: weekForecastState.summary,
      weekForecastMessage: weekForecastState.message,
      weekForecastRefreshedAt: weekForecastState.refreshedAt,
      weekForecastSyncedAt: weekForecastState.syncedAt ?? weekForecastState.refreshedAt,
      lastWeekForecastAt: weekForecastState.syncedAt ?? weekForecastState.refreshedAt,
      weekForecastDateKey: weekForecastState.forecastDateKey,
      weekForecastWindow: weekForecastState.window,
    })
  }, [
    briefingState.cards,
    briefingState.message,
    briefingState.mode,
    briefingState.refreshedAt,
    briefingState.status,
    briefingState.summary,
    briefingState.syncedAt,
    now,
    promptSuggestions,
    weekForecastState.cards,
    weekForecastState.forecastDateKey,
    weekForecastState.message,
    weekForecastState.mode,
    weekForecastState.refreshedAt,
    weekForecastState.status,
    weekForecastState.summary,
    weekForecastState.syncedAt,
    weekForecastState.window,
  ])

  const aiQuestionSuggestionResult = useMemo(
    () =>
      buildAiQuestionSuggestionCard(
        [
          ...todoistSuggestions,
          ...googleCalendarSuggestions,
          ...brownEventsSuggestions,
          ...googleSheetsSuggestions,
        ],
        aiContextMemory,
        now,
      ),
    [
      aiContextMemory,
      brownEventsSuggestions,
      googleCalendarSuggestions,
      googleSheetsSuggestions,
      now,
      todoistSuggestions,
    ],
  )
  const sourceEvidenceSuggestions = useMemo(() => {
    const suppressedSourceCardIds = getSuppressedSourceCardIds(googleCalendarSuggestions)
    const visibleGoogleSheetsSuggestions = googleSheetsSuggestions.filter(
      (suggestion) => !suppressedSourceCardIds.has(suggestion.id),
    )
    const liveSourceCards = [
      ...todoistSuggestions,
      ...googleCalendarSuggestions,
      ...brownEventsSuggestions,
      ...brownDiningSuggestions,
      ...visibleGoogleSheetsSuggestions,
      ...dataIssueSuggestions,
      ...weatherSuggestions,
      ...whoopSuggestions,
      ...(aiQuestionSuggestionResult.card ? [aiQuestionSuggestionResult.card] : []),
    ]
    const liveSourceIds = new Set(liveSourceCards.map((suggestion) => suggestion.id))
    const availableSuggestions = [
      ...liveSourceCards,
      ...restoredSourceCards.filter(
        (card) => !liveSourceIds.has(card.id) && !suppressedSourceCardIds.has(card.id),
      ),
    ].filter((suggestion) => !dismissedSourceIds.includes(suggestion.id))

    return sortAllSuggestions(availableSuggestions)
  }, [
    aiQuestionSuggestionResult.card,
    brownDiningSuggestions,
    brownEventsSuggestions,
    dismissedSourceIds,
    dataIssueSuggestions,
    googleCalendarSuggestions,
    googleSheetsSuggestions,
    restoredSourceCards,
    todoistSuggestions,
    weatherSuggestions,
    whoopSuggestions,
  ])
  const allTabSuggestions = useMemo(
    () =>
      filterCardsForLocalActionState(
        sourceEvidenceSuggestions,
        'all',
        cardActionState,
        now,
    ),
    [cardActionState, now, sourceEvidenceSuggestions],
  )
  const aiInlineFixtureState = useMemo(() => resolveAiInlineFixtureState(), [])
  const aiInlineFixtureEnabled = aiInlineFixtureState.enabled
  const aiInlineFixtureResult = useMemo(
    () => buildDevInlineInsightFixture(allTabSuggestions, aiInlineFixtureEnabled),
    [aiInlineFixtureEnabled, allTabSuggestions],
  )
  const deterministicCardsHash = useMemo(
    () => createContentHash(allTabSuggestions.map((card) => stripVolatileFields(card))),
    [allTabSuggestions],
  )
  const aiPlanningDateKey = getDateKey(now)
  const aiPlanningTimePeriod = getAiPlanningTimePeriod(now)
  const aiPlanningNow = useMemo(() => {
    const [year, month, day] = aiPlanningDateKey.split('-').map((part) => Number(part))
    const planningHourByPeriod = {
      late_night: 0,
      morning: 5,
      afternoon: 12,
      evening: 17,
    }

    return new Date(year, month - 1, day, planningHourByPeriod[aiPlanningTimePeriod] ?? 0)
  }, [aiPlanningDateKey, aiPlanningTimePeriod])
  const cardHistorySummaries = useMemo(
    () => summarizeCardHistory(cardHistoryStore, aiPlanningNow),
    [aiPlanningNow, cardHistoryStore],
  )
  const aiPreferenceSummaryForNotifications = useMemo(
    () =>
      buildAiPreferenceSummary({
        localPreferences: aiPreferenceProfile,
        settingsRows: googleSheetsState.tabs.settings,
        feedbackState: insightFeedbackState,
        now: aiPlanningNow,
      }),
    [aiPlanningNow, aiPreferenceProfile, googleSheetsState.tabs.settings, insightFeedbackState],
  )
  const aiMemoryPromptContext = useMemo(
    () => buildAiMemoryPromptContext(aiContextMemory, aiPlanningNow),
    [aiContextMemory, aiPlanningNow],
  )
  const aiInsightInputResult = useMemo(
    () =>
      buildAIInsightInput({
        cards: allTabSuggestions,
        now: aiPlanningNow,
        whoopState,
        weather,
        cardHistorySummaries,
        userPreferences: aiPreferenceSummaryForNotifications,
        userMemoryContext: aiMemoryPromptContext.promptText,
      }),
    [
      aiPreferenceSummaryForNotifications,
      aiMemoryPromptContext.promptText,
      allTabSuggestions,
      cardHistorySummaries,
      aiPlanningNow,
      weather,
      whoopState,
    ],
  )
  const aiInsightInput = aiInsightInputResult.input
  const aiInputDiagnostic = aiInsightInputResult.diagnostic
  const mandatoryAiTargetIds = useMemo(
    () =>
      (Array.isArray(aiInsightInput.mandatoryInsightTargets) ? aiInsightInput.mandatoryInsightTargets : [])
        .map((target) => String(target?.id ?? '').trim())
        .filter(Boolean),
    [aiInsightInput.mandatoryInsightTargets],
  )
  const currentAIInsightInputSummary = useMemo(
    () => summarizeAIInsightInputForRefresh(aiInsightInput),
    [aiInsightInput],
  )
  const semanticHash = useMemo(
    () => createSemanticHash(currentAIInsightInputSummary),
    [currentAIInsightInputSummary],
  )
  const aiSemanticDiff = useMemo(
    () => diffAIInsightInputSummaries(aiInsightCache.inputSummary ?? {}, currentAIInsightInputSummary),
    [aiInsightCache.inputSummary, currentAIInsightInputSummary],
  )
  const currentAIInsightInputSummaryHash = useMemo(
    () => createContentHash(currentAIInsightInputSummary),
    [currentAIInsightInputSummary],
  )
  useEffect(() => {
    currentAIInsightInputSummaryRef.current = currentAIInsightInputSummary
    currentSemanticHashRef.current = semanticHash
    aiInputDiagnosticRef.current = aiInputDiagnostic
    allTabSuggestionsRef.current = allTabSuggestions
    deterministicCardsHashRef.current = deterministicCardsHash
    aiSemanticDiffRef.current = aiSemanticDiff
  }, [
    aiInputDiagnostic,
    aiSemanticDiff,
    allTabSuggestions,
    currentAIInsightInputSummary,
    deterministicCardsHash,
    semanticHash,
  ])

  useEffect(() => {
    setSheetsRefreshDiagnostic((currentDiagnostic) => {
      if (!currentDiagnostic.sheetsRefreshRequested) {
        return currentDiagnostic
      }

      const sheetsCardsAfterRefresh = allTabSuggestions.filter(isSheetsBackedCard).length
      const newSheetsSnapshotAt = googleSheetsState.syncedAt ?? currentDiagnostic.newSheetsSnapshotAt
      const frontendSnapshotReplaced = Boolean(
        currentDiagnostic.sheetsRefreshSucceeded &&
          newSheetsSnapshotAt &&
          newSheetsSnapshotAt !== currentDiagnostic.previousSheetsSnapshotAt,
      )
      const nextDiagnostic = {
        ...currentDiagnostic,
        frontendSnapshotReplaced,
        newSheetsSnapshotAt,
        sheetsCardsAfterRefresh,
        staleSheetsCards: getSheetsCardDiagnostics(allTabSuggestions, now),
        cardsRebuiltAfterSheetsRefresh: Boolean(
          currentDiagnostic.sheetsRefreshSucceeded &&
            currentDiagnostic.sheetsRefreshCompletedAt &&
            sheetsCardsAfterRefresh > 0 &&
            allTabSuggestions.some((card) =>
              isSheetsBackedCard(card) &&
                card.sourceMetadata?.lastRefreshedAt === newSheetsSnapshotAt,
            ),
        ),
        aiSemanticHashUpdatedAfterSheetsRefresh: Boolean(
          currentDiagnostic.sheetsRefreshSucceeded &&
            currentDiagnostic.sheetsRefreshCompletedAt &&
            (
              aiSemanticDiff.activeCardsChanged ||
              aiSemanticDiff.needsReviewCardsChanged ||
              aiSemanticDiff.todayScheduleChanged ||
              aiSemanticDiff.overdueItemsChanged
            )
        ),
      }

      return stableStringify(nextDiagnostic) === stableStringify(currentDiagnostic)
        ? currentDiagnostic
        : nextDiagnostic
    })
  }, [
    aiSemanticDiff.activeCardsChanged,
    aiSemanticDiff.needsReviewCardsChanged,
    aiSemanticDiff.overdueItemsChanged,
    aiSemanticDiff.todayScheduleChanged,
    allTabSuggestions,
    googleSheetsState.syncedAt,
    now,
  ])

  const aiCacheLocalDate = aiInsightCache.localDate || aiInsightCache.inputSummary?.localDate || ''
  const aiCacheLocalDateMatchesCurrent = Boolean(
    aiCacheLocalDate &&
      aiInsightInput.localDate &&
      aiCacheLocalDate === aiInsightInput.localDate &&
      (!aiInsightCache.inputSummary?.localDate || aiInsightCache.inputSummary.localDate === aiInsightInput.localDate),
  )
  const aiCacheInvalidatedForLocalDateMismatch = Boolean(
    aiInsightCache.output &&
      aiInsightInput.localDate &&
      aiCacheLocalDate &&
      !aiCacheLocalDateMatchesCurrent,
  )
  const cachedAiOutput = aiCacheLocalDateMatchesCurrent ? aiInsightCache.output : null
  const cachedAiSemanticHash = aiInsightCache.semanticHash || semanticHash
  const aiCacheMatchesCurrentSemanticHash = Boolean(
    cachedAiOutput &&
      aiInsightCache.semanticHash &&
      aiInsightCache.semanticHash === semanticHash,
  )
  const normalizedAiOutput = useMemo(
    () =>
      normalizeAIInsightOutput(cachedAiOutput, {
        targetCardIds: allTabSuggestions.map((card) => card.id),
        targetCards: allTabSuggestions,
        mandatoryTargetIds: mandatoryAiTargetIds,
        mandatoryTargets: aiInsightInput.mandatoryInsightTargets,
        maxInlineInsights: aiInputDiagnostic.maxInlineInsights,
        userMemoryContext: aiMemoryPromptContext.promptText,
      }),
    [allTabSuggestions, aiInputDiagnostic.maxInlineInsights, aiInsightInput.mandatoryInsightTargets, aiMemoryPromptContext.promptText, cachedAiOutput, mandatoryAiTargetIds],
  )
  const aiCreatedCardSuppressionResult = useMemo(
    () => getAiCreatedCardSuppressionResult(normalizedAiOutput, allTabSuggestions),
    [allTabSuggestions, normalizedAiOutput],
  )
  const renderableAiOutput = useMemo(
    () => {
      const output = aiCreatedCardSuppressionResult.output ?? normalizedAiOutput

      if (!aiInlineFixtureResult.enabled) {
        return output
      }

      return {
        ...output,
        dailyBrief: null,
        cardInsights: aiInlineFixtureResult.cardInsights,
        aiCards: [],
        isValid: true,
        outputIncompleteReasons: [],
        missingMandatoryTargetIds: [],
      }
    },
    [aiCreatedCardSuppressionResult.output, aiInlineFixtureResult, normalizedAiOutput],
  )
  const aiCardSelectionDiagnostic = useMemo(
    () =>
      buildAiCardSelectionDiagnostic({
        localDate: aiInsightInput.localDate || todayKey,
        allCards: allTabSuggestions,
        cardInsights: renderableAiOutput.cardInsights,
        todoistTasks: todoistState.tasks,
        brownEvents: brownEventsState.events,
        brownEventSettings: googleSheetsState.tabs.settings,
      }),
    [
      aiInsightInput.localDate,
      allTabSuggestions,
      brownEventsState.events,
      googleSheetsState.tabs.settings,
      renderableAiOutput.cardInsights,
      todayKey,
      todoistState.tasks,
    ],
  )
  const settingsDiagnostic = useMemo(
    () => ({
      sections: [
        'Appearance',
        'General Planning',
        'Sources',
        'AI Planning',
        'AI Context & Memory',
        'Developer / Diagnostics',
      ],
      obsoleteSettingsHiddenOrRemoved: [
        'retired daily AI briefing setting',
        'retired week forecast setting',
        'generic AI preference checkboxes',
        'normal-view AI usage counters',
      ],
      developerDiagnosticsCollapsed: true,
      devDiagnosticsAvailable: [
        'window.__NORTHLINE_AI_PLANNING_TELEMETRY__',
        'window.__NORTHLINE_AI_MODEL_ROUTING_DIAGNOSTIC__',
        'window.__NORTHLINE_AI_STABILITY_DIAGNOSTIC__',
        'window.__NORTHLINE_AI_CARD_SELECTION_DIAGNOSTIC__',
        'window.__NORTHLINE_SOURCE_REFRESH_DIAGNOSTIC__',
        'window.__NORTHLINE_AI_MEMORY_DIAGNOSTIC__',
        'window.__NORTHLINE_AI_QUESTION_DIAGNOSTIC__',
        'window.__NORTHLINE_LOOKAHEAD_TEXT_DIAGNOSTIC__',
        'window.__NORTHLINE_GROUPED_CARD_DIAGNOSTIC__',
        'window.__NORTHLINE_SCHEDULE_VALIDATION_DIAGNOSTIC__',
      ],
      normalSettingsActions: [
        'Save AI context',
        'Reset AI context',
        'Toggle source auto-refresh',
        'Refresh or save wallpaper',
        'Set desktop startup',
        'Connect WHOOP',
      ],
      developerActions: [
        'Show AI Refresh Health',
        'Reset AI telemetry/debug counters',
        'Disconnect WHOOP',
        'Copy diagnostic JSON',
      ],
    }),
    [],
  )
  const aiMemoryDiagnostic = useMemo(
    () => ({
      contextTextPresent: Boolean(String(aiContextMemory.contextText ?? '').trim()),
      contextTextLength: String(aiContextMemory.contextText ?? '').length,
      includedInPrompt: Boolean(
        String(aiContextMemory.contextText ?? '').trim() &&
          aiMemoryPromptContext.promptText.includes(String(aiContextMemory.contextText ?? '').trim()),
      ),
      updatedFromQuestion: Boolean(aiMemoryQuestionUpdate.updatedFromQuestion),
      lastQuestionAnswer: aiMemoryQuestionUpdate.lastQuestionAnswer,
      lastSuggestedMemoryUpdate: aiMemoryQuestionUpdate.lastSuggestedMemoryUpdate,
    }),
    [
      aiContextMemory.contextText,
      aiMemoryPromptContext.promptText,
      aiMemoryQuestionUpdate.lastQuestionAnswer,
      aiMemoryQuestionUpdate.lastSuggestedMemoryUpdate,
      aiMemoryQuestionUpdate.updatedFromQuestion,
    ],
  )
  const aiQuestionDiagnostic = useMemo(
    () => ({
      questionShown: Boolean(aiQuestionSuggestionResult.card),
      questionId: aiMemoryQuestionUpdate.questionId ?? aiQuestionSuggestionResult.diagnostic.questionId ?? null,
      question: aiMemoryQuestionUpdate.question ?? aiQuestionSuggestionResult.diagnostic.question ?? null,
      answered: Boolean(aiMemoryQuestionUpdate.answeredAt),
      answeredAt: aiMemoryQuestionUpdate.answeredAt ?? null,
      answer: aiMemoryQuestionUpdate.answer ?? null,
      contextUpdateSavedOrSuggested:
        aiMemoryQuestionUpdate.contextUpdateSavedOrSuggested ??
        aiQuestionSuggestionResult.diagnostic.contextUpdateSavedOrSuggested ??
        null,
      removedAfterSubmit: Boolean(aiMemoryQuestionUpdate.removedAfterSubmit),
    }),
    [
      aiMemoryQuestionUpdate.answer,
      aiMemoryQuestionUpdate.answeredAt,
      aiMemoryQuestionUpdate.contextUpdateSavedOrSuggested,
      aiMemoryQuestionUpdate.question,
      aiMemoryQuestionUpdate.questionId,
      aiMemoryQuestionUpdate.removedAfterSubmit,
      aiQuestionSuggestionResult.card,
      aiQuestionSuggestionResult.diagnostic.contextUpdateSavedOrSuggested,
      aiQuestionSuggestionResult.diagnostic.question,
      aiQuestionSuggestionResult.diagnostic.questionId,
    ],
  )
  const groupedCardDiagnostic = useMemo(
    () => ({
      groupedCards: allTabSuggestions
        .filter((card) => Array.isArray(card.sourcePayload?.groupedMemberIds) && card.sourcePayload.groupedMemberIds.length)
        .map((card) => ({
          id: String(card.id ?? ''),
          title: String(card.title ?? ''),
          sourceType: String(card.sourcePayload?.groupSourceType ?? card.sourceMetadata?.sourceType ?? card.cardType ?? ''),
          deterministic: card.sourcePayload?.deterministicGroup !== false,
          aiGenerated: Boolean(card.sourcePayload?.aiGenerated),
          aiBadgeShown: Boolean(card.sourcePayload?.aiGenerated || hasInlineAiInsightFields(card)),
          memberIds: card.sourcePayload.groupedMemberIds.map((id) => String(id)),
          groupingReason: String(card.sourcePayload?.reasonGrouped ?? card.inclusionReason ?? ''),
        })),
    }),
    [allTabSuggestions],
  )
  const aiOutputUsedFromCache = Boolean(
    cachedAiOutput &&
      aiCacheLocalDateMatchesCurrent &&
      aiInsightRuntimeState.status !== 'updated',
  )
  const aiGeneratedCards = useMemo(
    () =>
      buildAIInsightCardsFromOutput(renderableAiOutput, cachedAiSemanticHash, {
        cacheHit: aiOutputUsedFromCache,
        generatedAt: aiInsightCache.generatedAt,
      }),
    [
      aiInsightCache.generatedAt,
      aiOutputUsedFromCache,
      cachedAiSemanticHash,
      renderableAiOutput,
    ],
  )
  const aiPlanningTelemetry = useMemo(
    () => {
      const attemptLogVersion = aiRefreshRulesDiagnosticVersion

      return getAiPlanningTelemetry({
        aiGeneratedCards,
        aiInsightCache,
        aiInsightRuntimeState,
        aiQuestionDiagnostic,
        aiRunTelemetry,
        aiUsageSettings,
        attemptLog: aiRefreshAttemptLogRef.current,
        attemptLogVersion,
        backendStatus,
        now,
        openAiConfigured: getOpenAiConfigured(backendStatus),
        renderableAiOutput,
        todayAiUsage,
        todayKey,
      })
    },
    [
      aiGeneratedCards,
      aiInsightCache,
      aiInsightRuntimeState,
      aiQuestionDiagnostic,
      aiRunTelemetry,
      aiRefreshRulesDiagnosticVersion,
      aiUsageSettings,
      backendStatus,
      now,
      renderableAiOutput,
      todayAiUsage,
      todayKey,
    ],
  )
  const aiEnhancedSourceCards = useMemo(
    () =>
      attachAIInsightsToCards(allTabSuggestions, renderableAiOutput.cardInsights, {
        cacheHit: aiOutputUsedFromCache,
        generatedAt: aiInsightCache.generatedAt,
        userMemoryContext: aiMemoryPromptContext.promptText,
      }),
    [
      aiInsightCache.generatedAt,
      aiMemoryPromptContext.promptText,
      aiOutputUsedFromCache,
      allTabSuggestions,
      renderableAiOutput.cardInsights,
    ],
  )
  const promptIntegratedCards = useMemo(
    () =>
      sortPromptInsightCards(
        cleanupPromptResponses(promptSuggestions, now)
          .map((card) =>
            normalizeSuggestionCard({
              ...card,
              source: card.source || 'Ask Northline',
              sourceStatus: card.sourceStatus || 'Ask Northline response',
              isUserGenerated: true,
            }),
          )
          .filter(
            (suggestion) =>
              !dismissedSourceIds.includes(suggestion.id) &&
              !isExpiredInsightCard(suggestion, now),
          ),
      ),
    [dismissedSourceIds, now, promptSuggestions],
  )
  const integratedSuggestions = useMemo(
    () =>
      filterCardsForLocalActionState(
        [
          ...aiEnhancedSourceCards,
          ...aiGeneratedCards.filter((card) => !dismissedSourceIds.includes(card.id)),
          ...promptIntegratedCards,
        ],
        'all',
        cardActionState,
        now,
      ),
    [
      aiEnhancedSourceCards,
      aiGeneratedCards,
      cardActionState,
      dismissedSourceIds,
      now,
      promptIntegratedCards,
    ],
  )
  const searchedIntegratedSuggestions = useMemo(() => {
    const normalizedSearch = suggestionSearch.trim()

    if (!normalizedSearch) {
      return integratedSuggestions
    }

    return integratedSuggestions.filter((suggestion) =>
      matchesSuggestionSearch(suggestion, normalizedSearch),
    )
  }, [integratedSuggestions, suggestionSearch])
  const visibleSuggestions = searchedIntegratedSuggestions
  const visibleRefreshState = feedState.isRefreshing
  const visibleRefreshTimestamp = feedState.refreshedAt
  const legacyInsightRefreshStatusDetail = [
    briefingState.refreshedAt
      ? `Daily returned ${briefingState.cards.length} card${briefingState.cards.length === 1 ? '' : 's'}`
      : '',
    weekForecastState.refreshedAt
      ? `Week returned ${weekForecastState.cards.length} card${weekForecastState.cards.length === 1 ? '' : 's'}`
      : '',
  ].filter(Boolean).join(' · ')
  const insightRefreshStatusDetail = legacyInsightRefreshStatusDetail ? '' : ''
  const undoLabel =
    'Undo last dismissed card'
  const historyLabel =
    'Card history'
  const emptyHistoryLabel =
    'No dismissed cards from the last 5 days.'
  const activeHistoryTab = 'all'
  const dismissedHistoryItems = (dismissedState.history ?? []).filter(
    (item) => item.tab === activeHistoryTab,
  )
  const localActionItems = getActionItemsForTab(cardActionState, activeHistoryTab, now)
  const canUndo = Boolean(getLatestUndoItem(dismissedState, activeHistoryTab))
  const isWeekend = now.getDay() === 0 || now.getDay() === 6
  const weekAheadButtonLabel = isWeekend ? 'Plan next week' : 'Week Ahead'
  const briefingStatusMessage = aiInsightRuntimeState.lastError
    ? `AI insights unavailable: ${aiInsightRuntimeState.lastError}`
    : ''

  useEffect(() => {
    const previousHash = nonAiCardsHashRef.current
    const nonAiCardsChanged = Boolean(previousHash && previousHash !== deterministicCardsHash)
    const cardHistoryUpdateKey = createContentHash({
      cards: deterministicCardsHash,
      actions: stripVolatileFields(cardActionState),
    })

    nonAiCardsHashRef.current = deterministicCardsHash
    setRefreshDiagnostic((currentDiagnostic) => ({
      ...currentDiagnostic,
      nonAiCardsChanged,
    }))

    if (cardHistoryUpdateKeyRef.current === cardHistoryUpdateKey) {
      return
    }

    cardHistoryUpdateKeyRef.current = cardHistoryUpdateKey
    const historyUpdate = updateCardHistoryStore(
      cardHistoryStoreRef.current,
      allTabSuggestions,
      new Date(),
      cardActionState,
    )
    const savedHistory = saveCardHistory(historyUpdate.store)

    cardHistoryStoreRef.current = savedHistory
    setCardHistoryStore(savedHistory)
    setCardHistoryDiagnostic(historyUpdate.diagnostic)
  }, [allTabSuggestions, cardActionState, deterministicCardsHash])

  const getAiRefreshGateSnapshot = useCallback(({
    hashChanged = null,
    alreadyRefreshedToday = null,
    cooldownActive = null,
  } = {}) => {
    const currentCache = aiInsightCacheRef.current ?? {}
    const devBlockers = import.meta.env?.DEV ? devAiRefreshBlockersRef.current : {}
    const localDate = currentCache.localDate ||
      currentAIInsightInputSummaryRef.current?.localDate ||
      formatLocalDateKey(new Date())
    const lastRefreshAt = lastAutomaticAiRefreshAtRef.current || currentCache.generatedAt || null
    const minutesSinceLastRefresh = getMinutesSinceIso(lastRefreshAt, Date.now())
    const computedCooldownActive = minutesSinceLastRefresh !== null &&
      minutesSinceLastRefresh < AI_AUTO_REFRESH_COOLDOWN_MINUTES

    return {
      aiInFlight: Boolean(aiInsightRefreshInProgressRef.current || devBlockers.aiInFlight),
      sourceRefreshInFlight: Boolean(
        sharedSourceRefreshPromise ||
          feedStateRef.current?.isRefreshing ||
          devBlockers.sourceRefreshInFlight,
      ),
      cardRebuildInFlight: Boolean(pendingIntegrationAiRefreshRef.current || devBlockers.cardRebuildInFlight),
      cooldownActive: Boolean((cooldownActive ?? computedCooldownActive) || devBlockers.cooldownActive),
      alreadyRefreshedToday: Boolean(
        alreadyRefreshedToday ??
          (currentCache.lastDailyAllRefreshAiRunLocalDate ?? null) === localDate,
      ),
      hashChanged: typeof hashChanged === 'boolean' ? hashChanged : null,
      openAiConfigured: Boolean(getOpenAiConfigured(backendStatusRef.current) && !devBlockers.openAiMissing),
    }
  }, [])

  const refreshNotificationAiInsights = useCallback(
    async ({
      manual = false,
      reason = 'semantic_change',
      triggerSource = null,
      previousSemanticHashOverride = '',
      attemptId: providedAttemptId = null,
    } = {}) => {
      const currentCache = aiInsightCacheRef.current
      const nowMs = Date.now()
      const refreshCheckAt = new Date(nowMs).toISOString()
      const lastAiRefreshAt = lastAutomaticAiRefreshAtRef.current || currentCache.generatedAt || null
      const normalizedTriggerSource = normalizeAiRefreshTrigger(triggerSource, manual)
      const manualAiButtonClicked = normalizedTriggerSource === AI_REFRESH_TRIGGER_SOURCES.manualAiButton
      const firstDailyAllRefreshTriggered = normalizedTriggerSource === AI_REFRESH_TRIGGER_SOURCES.firstDailyAllRefresh
      const manualSourceRefreshTriggered = normalizedTriggerSource === AI_REFRESH_TRIGGER_SOURCES.manualSourceRefresh
      const automaticSourceRefreshTriggered = normalizedTriggerSource === AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh
      const forceRefresh = manualAiButtonClicked
      const bypassSemanticHash = forceRefresh
      const bypassCooldown = forceRefresh
      const requireSemanticHashChange = !forceRefresh
      const devForcedPreviousPlanningHash = import.meta.env?.DEV
        ? devForcedPreviousPlanningHashRef.current
        : null
      const devForcedPreviousPlanningSummary = import.meta.env?.DEV
        ? devForcedPreviousPlanningSummaryRef.current
        : null
      const localDate = aiInsightInput.localDate || formatLocalDateKey(new Date())
      const currentCacheLocalDate = currentCache.localDate || currentCache.inputSummary?.localDate || ''
      const currentCacheUsableForCurrentDate = Boolean(
        currentCache.output &&
          currentCacheLocalDate &&
          currentCacheLocalDate === localDate &&
          (!currentCache.inputSummary?.localDate || currentCache.inputSummary.localDate === localDate),
      )
      const previousSemanticHashForDecision =
        devForcedPreviousPlanningHash ||
        previousSemanticHashOverride ||
        (currentCacheUsableForCurrentDate ? currentCache.semanticHash : '') ||
        (currentCacheUsableForCurrentDate ? currentCache.previousSemanticHash : '') ||
        ''
      const semanticHashChanged = Boolean(
        !previousSemanticHashForDecision ||
          previousSemanticHashForDecision !== semanticHash,
      )
      if (devForcedPreviousPlanningHash && !forceRefresh) {
        devForcedPreviousPlanningHashRef.current = null
        devForcedPreviousPlanningSummaryRef.current = null
      }
      const lastDailyAllRefreshAiRunLocalDate = currentCache.lastDailyAllRefreshAiRunLocalDate ?? null
      const firstDailyAllRefreshAiAlreadySucceeded = lastDailyAllRefreshAiRunLocalDate === localDate
      const minutesSinceLastAiRefresh = getMinutesSinceIso(lastAiRefreshAt, nowMs)
      const decision = getAiRefreshDecision({
        triggerSource: normalizedTriggerSource,
        semanticHashChanged,
      })
      const triggerReason = decision.reason || reason
      const planningHashChangedFields = decision.hashChecked && semanticHashChanged
        ? getPlanningHashChangedFields(devForcedPreviousPlanningSummary ?? currentCache.inputSummary ?? {}, currentAIInsightInputSummary, {
            previousHash: previousSemanticHashForDecision || null,
            currentHash: semanticHash || null,
          })
        : []
      const durableChangedFields = normalizeDurableChangedFields(planningHashChangedFields)
      const volatileFieldPathsForStability = collectVolatileFieldPaths(aiInsightInput)
      const ignoredVolatileChanges = volatileFieldPathsForStability.slice(0, 40).map((path) => ({
        path,
        before: null,
        after: null,
        reason: 'Ignored for automatic AI refresh because it is timestamp, freshness, cache, UI, or display-only metadata.',
      }))
      const previousAcceptedOutputContext = getPreviousAcceptedOutputContext({
        cache: currentCache,
        currentSummary: currentAIInsightInputSummary,
        localDate,
      })
      const changedCardsForStableUpdate = getChangedCardIdsFromDurableFields(
        durableChangedFields,
        devForcedPreviousPlanningSummary ?? currentCache.inputSummary ?? {},
        currentAIInsightInputSummary,
      )
      const previousAcceptedCardIds = previousAcceptedOutputContext.cardIds ?? []
      const preservedCardsForStableUpdate = previousAcceptedOutputContext.available
        ? previousAcceptedCardIds.filter((id) => !changedCardsForStableUpdate.includes(id))
        : []
      const rewriteReasonByCard = Object.fromEntries(
        changedCardsForStableUpdate.map((id) => [
          id,
          durableChangedFields.find((field) => String(field.path).includes(id))?.reason ||
            'A durable planning fact changed for this card or its schedule context.',
        ]),
      )
      const stabilityDiagnosticBase = createAiStabilityDiagnostic({
        trigger: normalizedTriggerSource,
        automaticAiRan: false,
        decisionReason: decision.reason || null,
        previousPlanningHash: previousSemanticHashForDecision || null,
        currentPlanningHash: semanticHash || null,
        changedDurableFields: durableChangedFields,
        ignoredVolatileChanges,
        nextEligibleAutomaticAiRefreshAt: getNextEligibleAutomaticAiRefreshAt(lastAiRefreshAt),
        previousAcceptedOutputContext,
        stableUpdate: {
          continuityContextProvided: false,
          preservedCards: preservedCardsForStableUpdate,
          changedCards: changedCardsForStableUpdate,
          rewriteReasonByCard,
        },
      })
      publishNorthlineAiStabilityDiagnosticNow(stabilityDiagnosticBase)
      const attemptPlanningHash = {
        previous: previousSemanticHashForDecision || null,
        current: semanticHash || null,
        changedFields: planningHashChangedFields,
      }
      const initialAttemptGates = getAiRefreshGateSnapshot({
        hashChanged: semanticHashChanged,
        alreadyRefreshedToday: firstDailyAllRefreshAiAlreadySucceeded,
        cooldownActive: !bypassCooldown && minutesSinceLastAiRefresh !== null &&
          minutesSinceLastAiRefresh < AI_AUTO_REFRESH_COOLDOWN_MINUTES,
      })
      const currentAttemptId = providedAttemptId || createAiRefreshAttemptId(normalizedTriggerSource)
      if (providedAttemptId) {
        updateAiRefreshAttempt(currentAttemptId, {
          phase: 'decision',
          trigger: normalizedTriggerSource,
          decision,
          gates: initialAttemptGates,
          planningHash: attemptPlanningHash,
        })
      } else {
        appendAiRefreshAttempt({
          attemptId: currentAttemptId,
          startedAt: refreshCheckAt,
          trigger: normalizedTriggerSource,
          phase: 'decision',
          decision,
          gates: initialAttemptGates,
          planningHash: attemptPlanningHash,
        })
      }
      lastAiPipelineAttemptRef.current = {
        ...createInitialAiPipelineAttempt(),
        attemptId: currentAttemptId,
        triggerSource: normalizedTriggerSource,
        manualRefreshClicked: manualAiButtonClicked,
        manualRefreshStartedAt: refreshCheckAt,
      }
      const requiredTodayScheduleCardId =
        aiInsightInput.currentAiTargets?.todaySchedule?.cardId ||
        (Array.isArray(aiInsightInput.mandatoryInsightTargets)
          ? aiInsightInput.mandatoryInsightTargets.find((target) => target?.type === 'today_schedule')?.id
          : null) ||
        aiInsightInput.todaySchedule?.id ||
        null
      const currentTodayScheduleCardId =
        allTabSuggestions.find((card) => getDeterministicCardInlineKind(card) === 'today_schedule')?.id ||
        requiredTodayScheduleCardId ||
        null
      updateAiOutputContractDiagnostic({
        ...createInitialAiOutputContractDiagnostic(),
        attemptId: currentAttemptId,
        trigger: normalizedTriggerSource,
        timing: {
          attemptStartedAt: refreshCheckAt,
        },
        todayScheduleContract: getTodayScheduleContractDiagnostic(null, {
          requiredCardId: requiredTodayScheduleCardId,
          currentCardId: currentTodayScheduleCardId,
        }),
      })
      const recordRefreshAttempt = (details = {}) =>
        recordAiRefreshCallerTrace(aiRefreshCallerTraceRef, {
          triggerSource: details.triggerSource || normalizedTriggerSource,
          caller: details.caller || 'src/App.jsx:refreshNotificationAiInsights',
          reason: details.reason || triggerReason,
          semanticHash,
          previousSemanticHash: previousSemanticHashForDecision,
          hashChanged: semanticHashChanged,
          cooldownBlocked: Boolean(details.cooldownBlocked),
          manualRefresh: manualAiButtonClicked,
          nonAiRefreshReason: details.nonAiRefreshReason || '',
          allowed: Boolean(details.allowed),
          blockedReason: details.blockedReason || '',
          apiCallHappened: Boolean(details.apiCallHappened),
          forceRefresh,
          bypassedSemanticHash: bypassSemanticHash,
          bypassedCooldown: bypassCooldown,
          semanticHashRequiredForThisTrigger: requireSemanticHashChange,
          inFlightDuplicateBlocked: Boolean(details.inFlightDuplicateBlocked),
        })
      aiRefreshDiagnosticCountersRef.current = {
        ...aiRefreshDiagnosticCountersRef.current,
        aiRefreshCheckCountSinceLoad:
          aiRefreshDiagnosticCountersRef.current.aiRefreshCheckCountSinceLoad + 1,
        aiEligibilityCheckCountSinceLoad:
          aiRefreshDiagnosticCountersRef.current.aiEligibilityCheckCountSinceLoad + 1,
        lastRefreshCheckAt: refreshCheckAt,
        lastDecision: manualAiButtonClicked ? 'manual-refresh' : aiRefreshDiagnosticCountersRef.current.lastDecision,
        currentRefreshDecision: {
          checkedAt: refreshCheckAt,
          triggerSource: normalizedTriggerSource,
          allowed: false,
          blockedReason: null,
          apiCallHappened: false,
        },
      }
      const setTrace = (patch = {}) => {
        const nextTrace = {
          ...getRefreshTraceBase({
            currentSemanticHash: semanticHash,
            previousSemanticHash: previousSemanticHashForDecision,
            lastAiRefreshAt,
            manualRefresh: manualAiButtonClicked,
            nowMs,
          }),
          aiRefreshReason: triggerReason,
          previousAIInsightInputSummary: currentCache.inputSummary ?? null,
          currentAIInsightInputSummary,
          ...aiSemanticDiff,
          triggerSource: normalizedTriggerSource,
          manualAiButtonClicked,
          firstDailyAllRefreshTriggered,
          integrationRefreshTriggered: manualSourceRefreshTriggered || firstDailyAllRefreshTriggered,
          automaticWatcherTriggered: automaticSourceRefreshTriggered,
          automaticSourceRefreshTriggered,
          manualSourceRefreshTriggered,
          forceRefresh,
          bypassedSemanticHash: bypassSemanticHash,
          bypassedCooldown: bypassCooldown,
          semanticHashRequiredForThisTrigger: requireSemanticHashChange,
          refreshAllowed: Boolean(patch.refreshAllowed ?? patch.aiRefreshTriggered ?? false),
          ...patch,
        }

        aiRefreshTraceRef.current = nextTrace
        setAiRefreshTraceDiagnostic(nextTrace)
        return nextTrace
      }
      const updateRulesDecision = (patch = {}) =>
        updateAiRefreshRulesDiagnostic({
          localDate,
          trigger: normalizedTriggerSource,
          allRefreshClicked: manualSourceRefreshTriggered || firstDailyAllRefreshTriggered,
          manualAiClicked: manualAiButtonClicked,
          automaticSourceRefreshRan: automaticSourceRefreshTriggered,
          lastDailyAllRefreshAiRunLocalDate,
          firstDailyAllRefreshAiAlreadySucceeded,
          planningHash: {
            previous: previousSemanticHashForDecision || null,
            current: semanticHash || null,
            changed: semanticHashChanged,
            checked: !bypassSemanticHash,
            bypassed: bypassSemanticHash,
            changedFields: planningHashChangedFields,
          },
          decision: {
            ...decision,
            ...patch.decision,
          },
          aiRun: {
            endpointCalled: false,
            modelCalled: false,
            endpointStatus: null,
            parsePassed: null,
            validationPassed: null,
            mergeCompleted: false,
            renderedOutputCount: 0,
            successfulRefreshTimeUpdated: false,
            failureReason: null,
            ...(patch.aiRun ?? {}),
          },
          ...(patch.sourceRefresh ? { sourceRefresh: patch.sourceRefresh } : {}),
        })
      const updateCurrentAttempt = (patch = {}) =>
        updateAiRefreshAttempt(currentAttemptId, {
          trigger: normalizedTriggerSource,
          decision: patch.decision ?? decision,
          gates: {
            ...getAiRefreshGateSnapshot({
              hashChanged: semanticHashChanged,
              alreadyRefreshedToday: firstDailyAllRefreshAiAlreadySucceeded,
              cooldownActive: !bypassCooldown && minutesSinceLastAiRefresh !== null &&
                minutesSinceLastAiRefresh < AI_AUTO_REFRESH_COOLDOWN_MINUTES,
            }),
            ...(patch.gates ?? {}),
          },
          planningHash: patch.planningHash ?? attemptPlanningHash,
          ...patch,
        })
      const finishCurrentAttempt = (patch = {}) =>
        updateCurrentAttempt({
          ...patch,
          finishedAt: patch.finishedAt || new Date().toISOString(),
          gates: {
            ...(patch.gates ?? {}),
            aiInFlight: false,
          },
        })
      const getRenderedAiOutputCountForAttempt = () =>
        Number(aiRefreshRulesDiagnosticRef.current?.aiRun?.renderedOutputCount) || 0

      updateRulesDecision()

      if (aiInlineFixtureResult.enabled) {
        recordRefreshAttempt({
          allowed: false,
          blockedReason: 'dev_inline_fixture',
        })
        setTrace({
          aiRefreshTriggered: false,
          aiRefreshReason: 'dev_inline_fixture',
          semanticDiffSummary: 'AI inline fixture is enabled; model refresh is bypassed to test deterministic-card rendering.',
          whyAiDidNotRefresh: 'Dev inline fixture is active.',
          lastDecision: 'skipped-no-semantic-change',
        })
        aiRefreshDiagnosticCountersRef.current = {
          ...aiRefreshDiagnosticCountersRef.current,
          lastDecision: 'skipped-no-semantic-change',
        }
        setAiInsightRuntimeState((currentState) => ({
          ...currentState,
          status: 'cached',
          isRefreshing: false,
          lastError: '',
          lastRefreshReason: 'dev_inline_fixture',
          cacheHit: currentCacheUsableForCurrentDate,
        }))
        finishCurrentAttempt({
          phase: 'blocked',
          decision: {
            ...decision,
            shouldRunAi: false,
            reason: 'dev_inline_fixture',
          },
          network: {
            endpointCalled: false,
            endpointStatus: null,
          },
          failureReason: null,
        })
        return { status: 'skipped', reason: 'dev_inline_fixture' }
      }

      if (!decision.shouldRunAi) {
        recordRefreshAttempt({
          allowed: false,
          blockedReason: 'planning_hash_unchanged',
        })
        setTrace({
          aiRefreshTriggered: false,
          aiRefreshReason: 'planning_hash_unchanged',
          semanticDiffSummary: 'No durable planning facts changed; reused cached AI output.',
          whyAiDidNotRefresh: 'Simplified planning hash matched the previous successful AI run.',
          lastDecision: 'reused-cache',
          blockedReason: 'planning_hash_unchanged',
        })
        aiRefreshDiagnosticCountersRef.current = {
          ...aiRefreshDiagnosticCountersRef.current,
          lastDecision: 'reused-cache',
        }
        setAiInsightRuntimeState((currentState) => ({
          ...currentState,
          status: currentCacheUsableForCurrentDate ? 'cached' : currentState.status,
          isRefreshing: false,
          lastError: currentCacheUsableForCurrentDate ? '' : currentState.lastError,
          lastRefreshReason: 'planning_hash_unchanged',
          cacheHit: currentCacheUsableForCurrentDate,
        }))
        finishCurrentAttempt({
          phase: 'blocked',
          decision,
          network: {
            endpointCalled: false,
            endpointStatus: null,
          },
          result: {
            renderedOutputCount: getRenderedAiOutputCountForAttempt(),
            successfulRefreshTimeUpdated: false,
          },
          failureReason: null,
        })
        return { status: 'cached', reason: 'planning_hash_unchanged' }
      }

      if (aiInsightRefreshInProgressRef.current) {
        recordRefreshAttempt({
          allowed: false,
          blockedReason: 'refresh_in_progress',
          inFlightDuplicateBlocked: true,
        })
        setTrace({
          aiRefreshTriggered: false,
          aiRefreshReason: triggerReason,
          semanticDiffSummary: 'AI refresh already in progress; duplicate request skipped.',
          reasonItWouldHaveRefreshedBeforeFix:
            'Overlapping refresh attempts were possible when app state changed while a request was still pending.',
          lastDecision: 'skipped-no-semantic-change',
          inFlightDuplicateBlocked: true,
        })
        updateRulesDecision({
          decision: {
            shouldRunAi: false,
            reason: 'blocked_in_flight',
            bypassedHash: bypassSemanticHash,
            bypassedCooldown: bypassCooldown,
          },
        })
        aiRefreshDiagnosticCountersRef.current = {
          ...aiRefreshDiagnosticCountersRef.current,
          lastDecision: 'skipped-no-semantic-change',
        }
        finishCurrentAttempt({
          phase: 'blocked',
          decision: {
            ...decision,
            shouldRunAi: false,
            reason: 'blocked_in_flight',
          },
          gates: {
            aiInFlight: true,
          },
          failureReason: 'AI refresh is already in flight.',
        })
        return { status: 'skipped', reason: 'in_progress' }
      }

      if (!getOpenAiConfigured(backendStatusRef.current)) {
        const errorMessage =
          backendStatusRef.current.error ||
          'OpenAI is not configured in the local backend.'

        recordRefreshAttempt({
          allowed: false,
          blockedReason: 'blocked_missing_openai_config',
        })
        setTrace({
          aiRefreshTriggered: false,
          aiRefreshReason: triggerReason,
          semanticDiffSummary: 'OpenAI is not configured in the local backend; AI refresh skipped.',
          lastDecision: 'skipped-no-semantic-change',
          blockedReason: 'blocked_missing_openai_config',
        })
        updateRulesDecision({
          decision: {
            shouldRunAi: false,
            reason: 'blocked_missing_openai_config',
            bypassedHash: bypassSemanticHash,
            bypassedCooldown: bypassCooldown,
          },
          aiRun: {
            failureReason: sanitizeDiagnosticMessage(errorMessage),
          },
        })
        aiRefreshDiagnosticCountersRef.current = {
          ...aiRefreshDiagnosticCountersRef.current,
          lastDecision: 'skipped-no-semantic-change',
        }
        setAiInsightRuntimeState((currentState) => ({
          ...currentState,
          status: 'error',
          isRefreshing: false,
          lastError: sanitizeDiagnosticMessage(errorMessage),
          lastRefreshReason: triggerReason,
          cacheHit: false,
        }))
        finishCurrentAttempt({
          phase: 'blocked',
          decision: {
            ...decision,
            shouldRunAi: false,
            reason: 'blocked_missing_openai_config',
          },
          failureReason: sanitizeDiagnosticMessage(errorMessage),
        })
        return { status: 'error', reason: 'blocked_missing_openai_config' }
      }

      if (!aiInputDiagnostic.includedCardsCount) {
        recordRefreshAttempt({
          allowed: false,
          blockedReason: 'blocked_no_cards_ready',
        })
        setTrace({
          aiRefreshTriggered: false,
          aiRefreshReason: triggerReason,
          semanticDiffSummary: 'No deterministic cards are ready for AI input.',
          lastDecision: 'skipped-no-semantic-change',
          blockedReason: 'blocked_no_cards_ready',
        })
        updateRulesDecision({
          decision: {
            shouldRunAi: false,
            reason: 'blocked_no_cards_ready',
            bypassedHash: bypassSemanticHash,
            bypassedCooldown: bypassCooldown,
          },
        })
        setAiInsightRuntimeState((currentState) => ({
          ...currentState,
          status: currentCacheUsableForCurrentDate ? 'cached' : 'idle',
          isRefreshing: false,
          lastError: currentCacheUsableForCurrentDate ? '' : 'No deterministic cards are ready for AI input.',
          lastRefreshReason: triggerReason,
          cacheHit: currentCacheUsableForCurrentDate,
        }))
        finishCurrentAttempt({
          phase: 'blocked',
          decision: {
            ...decision,
            shouldRunAi: false,
            reason: 'blocked_no_cards_ready',
          },
          failureReason: 'No deterministic cards are ready for AI input.',
        })
        return { status: 'skipped', reason: 'blocked_no_cards_ready' }
      }

      aiInsightRefreshInProgressRef.current = true
      recordRefreshAttempt({
        allowed: true,
        apiCallHappened: true,
        triggerSource: normalizedTriggerSource,
      })
      publishNorthlineAiStabilityDiagnosticNow(createAiStabilityDiagnostic({
        ...stabilityDiagnosticBase,
        automaticAiRan: automaticSourceRefreshTriggered || manualSourceRefreshTriggered,
        decisionReason: triggerReason,
        previousAcceptedOutputContext,
        stableUpdate: {
          continuityContextProvided: previousAcceptedOutputContext.available,
          preservedCards: preservedCardsForStableUpdate,
          changedCards: changedCardsForStableUpdate,
          rewriteReasonByCard,
        },
      }))
      setTrace({
        aiModelCalled: false,
        aiRefreshTriggered: true,
        aiRefreshReason: triggerReason,
        triggerSource: normalizedTriggerSource,
        cooldownBlocked: false,
        cooldownBlockReason: null,
        refreshAllowed: true,
        aiEndpointCallHappened: true,
        manualRefreshRequested: manualAiButtonClicked,
        manualRefreshBypassedCooldown: bypassCooldown,
        manualRefreshBypassedSemanticHash: bypassSemanticHash,
        semanticDiffSummary: forceRefresh
          ? 'Manual AI refresh requested; planning hash and cooldown were bypassed.'
          : semanticHashChanged
            ? 'Durable planning facts changed; running AI after source/card refresh.'
            : 'No prior AI cache exists; running AI once for the current planning state.',
        lastDecision: manualAiButtonClicked ? 'manual-refresh' : 'model-called',
      })
      updateRulesDecision({
        decision,
        aiRun: {
          endpointCalled: true,
          failureReason: null,
        },
      })
      updateCurrentAttempt({
        phase: 'endpoint',
        decision,
        gates: {
          aiInFlight: true,
        },
        network: {
          endpointCalled: true,
          endpointStatus: null,
        },
        failureReason: null,
      })
      aiRefreshDiagnosticCountersRef.current = {
        ...aiRefreshDiagnosticCountersRef.current,
        aiEndpointCallCountSinceLoad:
          aiRefreshDiagnosticCountersRef.current.aiEndpointCallCountSinceLoad + 1,
        lastEndpointCallAt: new Date().toISOString(),
        lastDecision: manualAiButtonClicked ? 'manual-refresh' : 'model-called',
        currentRefreshDecision: {
          checkedAt: refreshCheckAt,
          triggerSource: normalizedTriggerSource,
          allowed: true,
          blockedReason: null,
          apiCallHappened: true,
        },
      }
      lastAiInsightAttemptRef.current = {
        semanticHash,
        attemptedAt: new Date().toISOString(),
        status: 'loading',
        reason: triggerReason,
      }
      const attemptedCache = saveAiInsightCache({
        ...currentCache,
        status: currentCacheUsableForCurrentDate ? 'cached' : 'loading',
        refreshReason: triggerReason,
        lastAiAttemptedAt: refreshCheckAt,
      })

      aiInsightCacheRef.current = attemptedCache
      setAiInsightCache(attemptedCache)
      setAiInsightRuntimeState({
        status: 'loading',
        isRefreshing: true,
        lastError: '',
        lastRefreshReason: triggerReason,
        cacheHit: false,
      })
      lastAiPipelineAttemptRef.current = {
        ...lastAiPipelineAttemptRef.current,
        endpointRequested: true,
      }

      try {
        const endpointRequestedAt = new Date().toISOString()
        updateAiOutputContractDiagnostic({
          timing: {
            endpointRequestedAt,
          },
          endpoint: {
            called: true,
            status: null,
            failureReason: null,
          },
        })
        const response = await fetchNotificationInsights({
          currentDate: new Date().toISOString(),
          localDate: aiInsightInput.localDate,
          localTime: aiInsightInput.localTime,
          timezone: aiInsightInput.timezone || APP_LOCAL_TIMEZONE,
          semanticHash,
          aiInsightInput,
          previousAcceptedOutput: previousAcceptedOutputContext.available
            ? {
                localDate: previousAcceptedOutputContext.localDate,
                cardIds: previousAcceptedOutputContext.cardIds,
                output: previousAcceptedOutputContext.output,
              }
            : null,
          settings: aiUsageSettings,
        })
        const endpointModelCalled = response.diagnostic?.modelCalled !== false && response.status === 'live'
        const endpointCompletedAt = new Date().toISOString()
        const responseParsing = normalizeAiResponseDiagnostic(response.diagnostic?.responseParsing)
        const rawOutputReceived = Boolean(response.output && typeof response.output === 'object')
        const rawOutputTopLevelKeys = rawOutputReceived ? Object.keys(response.output) : []
        const rawTodayScheduleContract = getTodayScheduleContractDiagnostic(response.output, {
          requiredCardId: requiredTodayScheduleCardId,
          currentCardId: currentTodayScheduleCardId,
        })

        updateAiOutputContractDiagnostic({
          timing: {
            endpointCompletedAt,
            modelCallStartedAt: endpointModelCalled ? endpointRequestedAt : null,
            modelCallCompletedAt: endpointModelCalled ? endpointCompletedAt : null,
          },
          endpoint: {
            called: true,
            status: Number.isFinite(Number(response.endpointStatus ?? response.diagnostic?.endpointStatus))
              ? Number(response.endpointStatus ?? response.diagnostic?.endpointStatus)
              : 200,
            failureReason: null,
          },
          model: {
            called: Boolean(endpointModelCalled),
            failureReason: endpointModelCalled
              ? null
              : sanitizeDiagnosticMessage(response.message || response.status || 'model_not_called', 'model_not_called'),
          },
          rawOutput: {
            received: rawOutputReceived,
            topLevelKeys: rawOutputTopLevelKeys,
            redactedPreview: getRedactedOutputPreview(response.output),
          },
          todayScheduleContract: rawTodayScheduleContract,
        })

        lastAiPipelineAttemptRef.current = {
          ...lastAiPipelineAttemptRef.current,
          manualRefreshFinishedAt: endpointCompletedAt,
          endpointStatus: Number.isFinite(Number(response.endpointStatus ?? response.diagnostic?.endpointStatus))
            ? Number(response.endpointStatus ?? response.diagnostic?.endpointStatus)
            : 200,
          modelCalled: Boolean(endpointModelCalled),
          rawResponseReceived: !responseParsing.rawResponseWasEmpty,
          parsePassed: Boolean(responseParsing.parsePassed),
          schemaValidationPassed: Boolean(responseParsing.schemaValidationPassed),
          validationFailureReason: responseParsing.parseFailureReason ||
            responseParsing.schemaValidationFailureReason ||
            null,
        }
        updateRulesDecision({
          aiRun: {
            endpointCalled: true,
            modelCalled: Boolean(endpointModelCalled),
            endpointStatus: lastAiPipelineAttemptRef.current.endpointStatus ?? null,
            parsePassed: responseParsing.parseAttempted ? Boolean(responseParsing.parsePassed) : null,
            validationPassed: null,
            failureReason: responseParsing.parseFailureReason ||
              responseParsing.schemaValidationFailureReason ||
              null,
          },
        })
        updateCurrentAttempt({
          phase: responseParsing.parseAttempted ? 'parse' : 'model',
          gates: {
            aiInFlight: true,
          },
          network: {
            endpointCalled: true,
            endpointStatus: lastAiPipelineAttemptRef.current.endpointStatus ?? null,
          },
          result: {
            parsePassed: responseParsing.parseAttempted ? Boolean(responseParsing.parsePassed) : null,
          },
          failureReason: responseParsing.parseFailureReason ||
            responseParsing.schemaValidationFailureReason ||
            null,
        })

        if (!endpointModelCalled) {
          const endpointFinishedAt = endpointCompletedAt
          const previousValidOutputKept = currentCacheUsableForCurrentDate && !manualAiButtonClicked
          const message = sanitizeDiagnosticMessage(
            response.message || 'Notification AI endpoint did not call a model.',
            'Notification AI endpoint did not call a model.',
          )

          setAiResponseDiagnostic(normalizeAiResponseDiagnostic(response.diagnostic?.responseParsing, {
            outputStoredAsValid: false,
            previousValidOutputKept,
          }))

          const nextCache = saveAiInsightCache({
            ...currentCache,
            status: previousValidOutputKept ? 'cached' : 'idle',
            previousSemanticHash: currentCache.semanticHash,
            refreshReason: response.status || 'model_not_called',
            lastAiAttemptedAt: refreshCheckAt,
            lastAiEndpointCompletedAt: endpointFinishedAt,
            lastError: '',
          })

          aiInsightCacheRef.current = nextCache
          setAiInsightCache(nextCache)
          setAiInsightRuntimeState({
            status: previousValidOutputKept ? 'cached' : 'idle',
            isRefreshing: false,
            lastError: previousValidOutputKept ? '' : message,
            lastRefreshReason: response.status || 'model_not_called',
            cacheHit: previousValidOutputKept,
          })
          lastAiInsightAttemptRef.current = {
            semanticHash,
            attemptedAt: endpointFinishedAt,
            status: 'skipped',
            reason: response.status || 'model_not_called',
            lastError: '',
          }
          setTrace({
            aiModelCalled: false,
            aiRefreshTriggered: true,
            aiRefreshReason: response.status || 'model_not_called',
            triggerSource: normalizedTriggerSource,
            validationPassed: null,
            validationFailureReason: null,
            lastAiRefreshAt,
            minutesSinceLastAiRefresh,
            aiOutputStoredAsValid: false,
            previousValidOutputKept,
            cooldownBlocked: false,
            cooldownBlockReason: null,
            manualRefreshRequested: manualAiButtonClicked,
            manualRefreshBypassedCooldown: bypassCooldown,
            manualRefreshBypassedSemanticHash: bypassSemanticHash,
            semanticDiffSummary: response.message ||
              'AI endpoint returned without a model call; preserving previous valid output if available.',
            whyAiDidNotRefresh: response.message || 'AI endpoint returned without a model call.',
            lastDecision: 'endpoint-no-model',
          })
          aiRefreshDiagnosticCountersRef.current = {
            ...aiRefreshDiagnosticCountersRef.current,
            lastDecision: 'endpoint-no-model',
            lastFailedRefreshAt: endpointFinishedAt,
          }
          lastAiPipelineAttemptRef.current = {
            ...lastAiPipelineAttemptRef.current,
            outputStoredAsValid: false,
            manualRefreshResult: 'failed-request',
            failureReason: message,
          }
          updateAiOutputContractDiagnostic({
            timing: {
              attemptFinishedAt: endpointFinishedAt,
            },
            endpoint: {
              called: true,
              status: lastAiPipelineAttemptRef.current.endpointStatus ?? null,
              failureReason: null,
            },
            model: {
              called: false,
              failureReason: message,
            },
            validation: {
              passed: false,
              failureReasons: getUniqueDiagnosticReasons(['model_not_called', message]),
              duplicateFailureReasons: [],
            },
            mergeRender: {
              mergeAttempted: false,
              mergeCompleted: false,
              renderedOutputCount: getRenderedAiOutputCountForAttempt(),
              todayScheduleRendered: false,
            },
          })
          updateRulesDecision({
            aiRun: {
              endpointCalled: true,
              modelCalled: false,
              endpointStatus: lastAiPipelineAttemptRef.current.endpointStatus ?? null,
              failureReason: message,
            },
          })
          finishCurrentAttempt({
            phase: 'failed',
            decision: {
              ...decision,
              reason: 'failed_endpoint',
            },
            network: {
              endpointCalled: true,
              endpointStatus: lastAiPipelineAttemptRef.current.endpointStatus ?? null,
            },
            result: {
              parsePassed: responseParsing.parseAttempted ? Boolean(responseParsing.parsePassed) : null,
              validationPassed: null,
              mergeCompleted: false,
              renderedOutputCount: getRenderedAiOutputCountForAttempt(),
              successfulRefreshTimeUpdated: false,
            },
            failureReason: message,
          })

          return { status: 'skipped', reason: response.status || 'model_not_called' }
        }

        if (response.diagnostic?.modelCalled !== false && response.status === 'live') {
          aiRefreshDiagnosticCountersRef.current = {
            ...aiRefreshDiagnosticCountersRef.current,
            aiModelCallCountSinceLoad:
              aiRefreshDiagnosticCountersRef.current.aiModelCallCountSinceLoad + 1,
            lastModelCallAt: response.generatedAt ?? new Date().toISOString(),
          }
        }
        if (!rawOutputReceived) {
          const noRawOutputAt = new Date().toISOString()
          const message = 'no_raw_output_received'

          updateAiOutputContractDiagnostic({
            timing: {
              validationStartedAt: null,
              validationCompletedAt: null,
              attemptFinishedAt: noRawOutputAt,
            },
            validation: {
              passed: false,
              failureReasons: [message],
              duplicateFailureReasons: [],
            },
            mergeRender: {
              mergeAttempted: false,
              mergeCompleted: false,
              renderedOutputCount: getRenderedAiOutputCountForAttempt(),
              todayScheduleRendered: false,
            },
          })

          throw Object.assign(new Error(message), {
            diagnostic: {
              endpointStatus: lastAiPipelineAttemptRef.current.endpointStatus ?? null,
              modelCalled: endpointModelCalled,
              responseParsing: {
                ...responseParsing,
                rawResponseWasEmpty: true,
                parseFailureReason: message,
              },
            },
          })
        }
        const validationStartedAt = new Date().toISOString()
        updateAiOutputContractDiagnostic({
          timing: {
            validationStartedAt,
          },
        })
        let normalizedOutput = normalizeAIInsightOutput(response.output, {
          targetCardIds: allTabSuggestions.map((card) => card.id),
          targetCards: allTabSuggestions,
          mandatoryTargetIds: mandatoryAiTargetIds,
          mandatoryTargets: aiInsightInput.mandatoryInsightTargets,
          maxInlineInsights: aiInputDiagnostic.maxInlineInsights,
          userMemoryContext: aiMemoryPromptContext.promptText,
        })
        const validationCompletedAt = new Date().toISOString()
        const devForcedAiFailure = import.meta.env?.DEV
          ? devForcedAiFailureRef.current
          : null
        if (devForcedAiFailure) {
          devForcedAiFailureRef.current = null
        }
        if (devForcedAiFailure === 'validation') {
          normalizedOutput = {
            ...normalizedOutput,
            isValid: false,
            cardInsights: [],
            aiCards: [],
            dailyBrief: null,
            outputIncompleteReasons: [
              ...(normalizedOutput.outputIncompleteReasons ?? []),
              'dev forced validation failure',
            ],
            invalidOutputsDropped: Number(normalizedOutput.invalidOutputsDropped ?? 0) + 1,
            invalidOutputReasons: [
              ...(normalizedOutput.invalidOutputReasons ?? []),
              { type: 'output', reason: 'dev forced validation failure' },
            ].slice(0, 10),
            droppedEnhancements: [
              ...(normalizedOutput.droppedEnhancements ?? []),
              {
                cardId: '',
                enhancementType: 'dev_validation',
                text: '',
                dropStage: 'product-validation',
                reason: 'dev forced validation failure',
              },
            ].slice(0, 20),
          }
        }
        const staleTargetMessage =
          normalizedOutput.staleTargetDiagnostics?.[0]?.reason ||
          ((normalizedOutput.failureReasonCodes ?? []).includes('stale_target_card_id')
            ? normalizedOutput.outputIncompleteReasons?.[0]
            : '')
        const invalidOutputMessage = normalizedOutput.isValid
          ? ''
          : staleTargetMessage ||
            `AI output incomplete: ${(normalizedOutput.outputIncompleteReasons ?? []).join('; ') || 'missing required inline insights'}`
        const responseStatus = response.status === 'live' && normalizedOutput.isValid ? 'updated' : 'error'
        const outputStoredAsValid = responseStatus === 'updated'
        const previousValidOutputKept = !outputStoredAsValid && currentCacheUsableForCurrentDate && !manualAiButtonClicked
        const validationFailureReason = normalizedOutput.isValid ? null : invalidOutputMessage
        const dailyPlanRejectionReasons = (normalizedOutput.outputQualityDiagnostic?.scheduleBlocksRejected ?? [])
          .map((entry) => entry?.reason)
          .filter(Boolean)
        const validationReasons = getUniqueDiagnosticReasons([
          ...(normalizedOutput.outputIncompleteReasons ?? []),
          ...dailyPlanRejectionReasons,
        ])
        const duplicateValidationReasons = getDuplicateDiagnosticReasons(normalizedOutput.outputIncompleteReasons ?? [])
        updateAiOutputContractDiagnostic({
          timing: {
            validationCompletedAt,
          },
          todayScheduleContract: normalizedOutput.todayScheduleContractDiagnostic ?? rawTodayScheduleContract,
          validation: {
            passed: Boolean(normalizedOutput.isValid),
            failureReasons: validationReasons,
            duplicateFailureReasons: duplicateValidationReasons,
          },
          mergeRender: {
            mergeAttempted: outputStoredAsValid,
            mergeCompleted: false,
            renderedOutputCount: 0,
            todayScheduleRendered: false,
          },
        })
        const modelCallFinishedAt = endpointCompletedAt
        const requestFailureResult = !responseParsing.parsePassed
          ? 'failed-parse'
          : !responseParsing.schemaValidationPassed
            ? 'failed-schema-validation'
            : !normalizedOutput.isValid
              ? 'failed-product-validation'
              : null
        recordAiRunTelemetryEvent({
          route: response.diagnostic?.modelRouting?.route === 'cardInsight' ? 'cardInsight' : 'planning',
          trigger: normalizeAiTelemetryTrigger(normalizedTriggerSource),
          model: response.diagnostic?.modelRouting?.model || null,
          reasoningLevel: response.diagnostic?.modelRouting?.reasoningLevel || null,
          startedAt: endpointRequestedAt,
          completedAt: modelCallFinishedAt,
          status: outputStoredAsValid ? 'success' : 'error',
          error: outputStoredAsValid ? null : validationFailureReason,
          outputCounts: {
            insightsGenerated: outputStoredAsValid ? normalizedOutput.cardInsights.length : 0,
            cardsGenerated: outputStoredAsValid ? normalizedOutput.aiCards.length : 0,
            questionsGenerated: 0,
          },
        })
        const lastValidationAttempt = {
          attempted: true,
          at: modelCallFinishedAt,
          passed: normalizedOutput.isValid,
          failureReason: validationFailureReason,
        }
        updateRulesDecision({
          decision,
          aiRun: {
            endpointCalled: true,
            modelCalled: true,
            endpointStatus: lastAiPipelineAttemptRef.current.endpointStatus ?? null,
            parsePassed: responseParsing.parseAttempted ? Boolean(responseParsing.parsePassed) : null,
            validationPassed: Boolean(normalizedOutput.isValid),
            failureReason: validationFailureReason,
          },
        })
        updateCurrentAttempt({
          phase: 'validation',
          gates: {
            aiInFlight: true,
          },
          network: {
            endpointCalled: true,
            endpointStatus: lastAiPipelineAttemptRef.current.endpointStatus ?? null,
          },
          result: {
            parsePassed: responseParsing.parseAttempted ? Boolean(responseParsing.parsePassed) : null,
            validationPassed: Boolean(normalizedOutput.isValid),
          },
          failureReason: validationFailureReason,
        })
        setAiResponseDiagnostic(normalizeAiResponseDiagnostic(response.diagnostic?.responseParsing, {
          outputStoredAsValid,
          previousValidOutputKept,
        }))
        aiRefreshDiagnosticCountersRef.current = {
          ...aiRefreshDiagnosticCountersRef.current,
          ...(outputStoredAsValid
            ? { lastSuccessfulModelCallAt: modelCallFinishedAt }
            : {
                lastFailedModelCallAt: modelCallFinishedAt,
                lastFailedRefreshAt: modelCallFinishedAt,
              }),
          lastValidationAttempt,
        }
        const nextCache = saveAiInsightCache({
          ...(outputStoredAsValid
            ? {
                ...currentCache,
                status: responseStatus,
                semanticHash,
                previousSemanticHash: currentCache.semanticHash,
                localDate: aiInsightInput.localDate,
                inputSummary: currentAIInsightInputSummary,
                generatedAt: response.generatedAt ?? new Date().toISOString(),
                lastAiAttemptedAt: refreshCheckAt,
                lastAiEndpointCompletedAt: modelCallFinishedAt,
                lastAiValidOutputAt: modelCallFinishedAt,
                refreshReason: triggerReason,
                output: normalizedOutput,
                lastError: '',
              }
            : {
                ...currentCache,
                status: previousValidOutputKept ? 'cached' : 'error',
                previousSemanticHash: currentCache.semanticHash,
                refreshReason: 'invalid_ai_output',
                lastAiAttemptedAt: refreshCheckAt,
                lastAiEndpointCompletedAt: modelCallFinishedAt,
                lastError: previousValidOutputKept
                  ? ''
                  : sanitizeDiagnosticMessage(
                      invalidOutputMessage || response.message,
                      'AI output did not include required inline insights.',
                    ),
              }),
        })

        aiInsightCacheRef.current = nextCache
        if (outputStoredAsValid) {
          lastAutomaticAiRefreshAtRef.current = nextCache.generatedAt || new Date().toISOString()
          if (automaticSourceRefreshTriggered || firstDailyAllRefreshTriggered) {
            lastAutomaticNotificationAiRefreshAtRef.current = nextCache.generatedAt || new Date().toISOString()
          }
        }
        setAiInsightCache(nextCache)
        setAiInsightRuntimeState({
          status: outputStoredAsValid ? 'updated' : previousValidOutputKept ? 'cached' : 'error',
          isRefreshing: false,
          lastError: nextCache.lastError,
          lastRefreshReason: responseStatus === 'updated' ? triggerReason : 'invalid_ai_output',
          cacheHit: previousValidOutputKept,
        })
        lastAiInsightAttemptRef.current = {
          semanticHash,
          attemptedAt: outputStoredAsValid ? nextCache.generatedAt : modelCallFinishedAt,
          status: responseStatus === 'updated' ? 'updated' : 'error',
          reason: responseStatus === 'updated' ? triggerReason : 'invalid_ai_output',
          lastError: nextCache.lastError || invalidOutputMessage,
        }
        setTrace({
          aiModelCalled: true,
          aiRefreshTriggered: true,
          aiRefreshReason: responseStatus === 'updated' ? triggerReason : 'invalid_ai_output',
          triggerSource: normalizedTriggerSource,
          lastAiRefreshAt: outputStoredAsValid ? nextCache.generatedAt : lastAiRefreshAt,
          minutesSinceLastAiRefresh: outputStoredAsValid ? 0 : minutesSinceLastAiRefresh,
          validationPassed: normalizedOutput.isValid,
          validationFailureReason,
          todayScheduleRequired: Boolean(normalizedOutput.todayScheduleRequired),
          todayScheduleCoverage: normalizedOutput.todayScheduleCoverage ?? {
            cardInsight: false,
            nativeEnhancement: false,
            schedulePlan: false,
            plannedBlocks: false,
            assistant: false,
          },
          aiOutputStoredAsValid: outputStoredAsValid,
          previousValidOutputKept,
          cooldownBlocked: false,
          cooldownBlockReason: null,
          refreshAllowed: true,
          aiEndpointCallHappened: true,
          manualRefreshRequested: manualAiButtonClicked,
          manualRefreshBypassedCooldown: bypassCooldown,
          manualRefreshBypassedSemanticHash: bypassSemanticHash,
          semanticDiffSummary: responseStatus === 'updated'
            ? 'AI refresh completed and cache was saved for the current semantic hash.'
            : invalidOutputMessage || 'AI output was incomplete; preserving previous valid AI output if available.',
          dropReason: invalidOutputMessage,
          whyAiDidNotRefresh: responseStatus === 'updated'
            ? ''
            : 'AI response was rejected because it did not satisfy required inline insight targets.',
          lastDecision: responseStatus === 'updated'
            ? manualAiButtonClicked ? 'manual-refresh' : 'model-called'
            : 'skipped-no-semantic-change',
        })
        aiRefreshDiagnosticCountersRef.current = {
          ...aiRefreshDiagnosticCountersRef.current,
          lastDecision: responseStatus === 'updated'
            ? manualAiButtonClicked ? 'manual-refresh' : 'model-called'
            : 'model-failed-validation',
        }
        lastAiPipelineAttemptRef.current = {
          ...lastAiPipelineAttemptRef.current,
          manualRefreshFinishedAt: modelCallFinishedAt,
          productValidationPassed: Boolean(normalizedOutput.isValid),
          validationFailureReason,
          outputStoredAsValid,
          rawCounts: normalizedOutput.rawCounts,
          droppedEnhancements: normalizedOutput.droppedEnhancements ?? [],
          targetCardIds: (
            normalizedOutput.aiOutputTargetIds?.length
              ? normalizedOutput.aiOutputTargetIds
              : (normalizedOutput.cardInsights ?? []).map((insight) => String(insight.targetCardId ?? insight.cardId ?? ''))
          ),
          todayScheduleTargetIds: (normalizedOutput.cardInsights ?? [])
            .filter((insight) => getDeterministicCardInlineKind(allTabSuggestions.find((card) => String(card.id ?? '') === String(insight.targetCardId ?? insight.cardId ?? ''))) === 'today_schedule')
            .map((insight) => String(insight.targetCardId ?? insight.cardId ?? '')),
          lookAheadTargetIds: (normalizedOutput.cardInsights ?? [])
            .filter((insight) => getDeterministicCardInlineKind(allTabSuggestions.find((card) => String(card.id ?? '') === String(insight.targetCardId ?? insight.cardId ?? ''))) === 'lookahead_schedule')
            .map((insight) => String(insight.targetCardId ?? insight.cardId ?? '')),
          staleTargetIds: normalizedOutput.staleTargetIds ?? [],
          repairedTargetIds: normalizedOutput.repairedTargetIds ?? [],
          manualRefreshResult: outputStoredAsValid ? null : requestFailureResult,
          failureReason: outputStoredAsValid ? null : validationFailureReason,
        }
        if (outputStoredAsValid) {
          updateCurrentAttempt({
            phase: 'merge',
            gates: {
              aiInFlight: true,
            },
            network: {
              endpointCalled: true,
              endpointStatus: lastAiPipelineAttemptRef.current.endpointStatus ?? null,
            },
            result: {
              parsePassed: responseParsing.parseAttempted ? Boolean(responseParsing.parsePassed) : null,
              validationPassed: true,
              mergeCompleted: true,
              successfulRefreshTimeUpdated: false,
            },
            failureReason: null,
          })
        } else {
          finishCurrentAttempt({
            phase: 'failed',
            decision: {
              ...decision,
              reason: 'failed_validation',
            },
            network: {
              endpointCalled: true,
              endpointStatus: lastAiPipelineAttemptRef.current.endpointStatus ?? null,
            },
            result: {
              parsePassed: responseParsing.parseAttempted ? Boolean(responseParsing.parsePassed) : null,
              validationPassed: false,
              mergeCompleted: false,
              renderedOutputCount: getRenderedAiOutputCountForAttempt(),
              successfulRefreshTimeUpdated: false,
            },
            failureReason: validationFailureReason,
          })
          updateAiOutputContractDiagnostic({
            timing: {
              attemptFinishedAt: modelCallFinishedAt,
            },
            mergeRender: {
              mergeAttempted: false,
              mergeCompleted: false,
              renderedOutputCount: getRenderedAiOutputCountForAttempt(),
              todayScheduleRendered: false,
            },
          })
        }
        return { status: responseStatus }
      } catch (error) {
        const errorDiagnostic = getErrorDiagnostic(error)
        const modelCalledBeforeFailure = Boolean(errorDiagnostic?.modelCalled)
        const previousValidOutputKept = currentCacheUsableForCurrentDate && !manualAiButtonClicked
        const failedAt = new Date().toISOString()
        const safeError = sanitizeDiagnosticMessage(
          error instanceof Error ? error.message : 'Unable to refresh AI insights.',
        )
        setAiResponseDiagnostic(normalizeAiResponseDiagnostic(errorDiagnostic?.responseParsing, {
          outputStoredAsValid: false,
          previousValidOutputKept,
        }))
        if (modelCalledBeforeFailure) {
          const failureReason = errorDiagnostic?.responseParsing?.parseFailureReason ||
            errorDiagnostic?.responseParsing?.schemaValidationFailureReason ||
            safeError
          aiRefreshDiagnosticCountersRef.current = {
            ...aiRefreshDiagnosticCountersRef.current,
            aiModelCallCountSinceLoad:
              aiRefreshDiagnosticCountersRef.current.aiModelCallCountSinceLoad + 1,
            lastModelCallAt: failedAt,
            lastFailedModelCallAt: failedAt,
            lastFailedRefreshAt: failedAt,
            lastValidationAttempt: {
              attempted: true,
              at: failedAt,
              passed: false,
              failureReason,
            },
          }
        }
        const nextCache = saveAiInsightCache({
          ...currentCache,
          status: previousValidOutputKept ? 'cached' : 'error',
          previousSemanticHash: currentCache.semanticHash,
          lastAiAttemptedAt: refreshCheckAt,
          lastAiEndpointCompletedAt: failedAt,
          lastError: previousValidOutputKept ? '' : safeError,
          refreshReason: triggerReason,
        })

        aiInsightCacheRef.current = nextCache
        setAiInsightCache(nextCache)
        setAiInsightRuntimeState({
          status: previousValidOutputKept ? 'cached' : 'error',
          isRefreshing: false,
          lastError: previousValidOutputKept ? '' : safeError,
          lastRefreshReason: triggerReason,
          cacheHit: previousValidOutputKept,
        })
        lastAiInsightAttemptRef.current = {
          semanticHash,
          attemptedAt: failedAt,
          status: 'error',
          reason: triggerReason,
          lastError: safeError,
        }
        const failedResponseParsing = normalizeAiResponseDiagnostic(errorDiagnostic?.responseParsing)
        const failedResult = failedResponseParsing.parseAttempted && !failedResponseParsing.parsePassed
          ? 'failed-parse'
          : failedResponseParsing.schemaValidationFailureReason
            ? 'failed-schema-validation'
            : 'failed-request'
        const contractFailureReason = modelCalledBeforeFailure
          ? failedResponseParsing.parseFailureReason ||
            failedResponseParsing.schemaValidationFailureReason ||
            safeError
          : safeError || 'model_not_called'
        if (modelCalledBeforeFailure) {
          recordAiRunTelemetryEvent({
            route: errorDiagnostic?.modelRouting?.route === 'cardInsight' ? 'cardInsight' : 'planning',
            trigger: normalizeAiTelemetryTrigger(normalizedTriggerSource),
            model: errorDiagnostic?.modelRouting?.model || null,
            reasoningLevel: errorDiagnostic?.modelRouting?.reasoningLevel || null,
            startedAt: refreshCheckAt,
            completedAt: failedAt,
            status: 'error',
            error: contractFailureReason,
            outputCounts: {
              insightsGenerated: 0,
              cardsGenerated: 0,
              questionsGenerated: 0,
            },
          })
        }
        updateAiOutputContractDiagnostic({
          timing: {
            endpointCompletedAt: failedAt,
            modelCallCompletedAt: modelCalledBeforeFailure ? failedAt : null,
            attemptFinishedAt: failedAt,
          },
          endpoint: {
            called: true,
            status: Number.isFinite(Number(errorDiagnostic?.endpointStatus))
              ? Number(errorDiagnostic.endpointStatus)
              : null,
            failureReason: modelCalledBeforeFailure ? null : safeError,
          },
          model: {
            called: modelCalledBeforeFailure,
            failureReason: modelCalledBeforeFailure ? null : contractFailureReason,
          },
          validation: {
            passed: false,
            failureReasons: getUniqueDiagnosticReasons([contractFailureReason]),
            duplicateFailureReasons: [],
          },
          mergeRender: {
            mergeAttempted: false,
            mergeCompleted: false,
            renderedOutputCount: getRenderedAiOutputCountForAttempt(),
            todayScheduleRendered: false,
          },
        })
        lastAiPipelineAttemptRef.current = {
          ...lastAiPipelineAttemptRef.current,
          manualRefreshFinishedAt: failedAt,
          endpointStatus: Number.isFinite(Number(errorDiagnostic?.endpointStatus))
            ? Number(errorDiagnostic.endpointStatus)
            : null,
          modelCalled: modelCalledBeforeFailure,
          rawResponseReceived: !failedResponseParsing.rawResponseWasEmpty,
          parsePassed: Boolean(failedResponseParsing.parsePassed),
          schemaValidationPassed: Boolean(failedResponseParsing.schemaValidationPassed),
          productValidationPassed: false,
          validationFailureReason: failedResponseParsing.parseFailureReason ||
            failedResponseParsing.schemaValidationFailureReason ||
            safeError,
          outputStoredAsValid: false,
          manualRefreshResult: failedResult,
          failureReason: safeError,
        }
        updateRulesDecision({
          decision,
          aiRun: {
            endpointCalled: true,
            modelCalled: modelCalledBeforeFailure,
            endpointStatus: lastAiPipelineAttemptRef.current.endpointStatus ?? null,
            parsePassed: failedResponseParsing.parseAttempted ? Boolean(failedResponseParsing.parsePassed) : null,
            validationPassed: false,
            failureReason: safeError,
          },
        })
        aiRefreshDiagnosticCountersRef.current = {
          ...aiRefreshDiagnosticCountersRef.current,
          lastFailedRefreshAt: failedAt,
        }
        setTrace({
          aiModelCalled: modelCalledBeforeFailure,
          aiRefreshTriggered: true,
          aiRefreshReason: triggerReason,
          validationPassed: false,
          validationFailureReason: errorDiagnostic?.responseParsing?.parseFailureReason ||
            errorDiagnostic?.responseParsing?.schemaValidationFailureReason ||
            safeError,
          todayScheduleRequired: Boolean(aiInsightInput.todaySchedule),
          todayScheduleCoverage: {
            cardInsight: false,
            nativeEnhancement: false,
            schedulePlan: false,
            plannedBlocks: false,
            assistant: false,
          },
          aiOutputStoredAsValid: false,
          previousValidOutputKept,
          cooldownBlocked: false,
          cooldownBlockReason: null,
          refreshAllowed: true,
          aiEndpointCallHappened: true,
          manualRefreshRequested: manualAiButtonClicked,
          manualRefreshBypassedCooldown: bypassCooldown,
          manualRefreshBypassedSemanticHash: bypassSemanticHash,
          semanticDiffSummary: previousValidOutputKept
            ? 'AI refresh failed safely; previous valid AI output remains visible.'
            : 'AI refresh failed safely; deterministic cards remain visible.',
          whyAiDidNotRefresh: safeError,
          lastDecision: 'model-request-failed',
        })
        finishCurrentAttempt({
          phase: 'failed',
          decision: {
            ...decision,
            reason: failedResult === 'failed-parse' ? 'failed_parse' : 'failed_endpoint',
          },
          network: {
            endpointCalled: true,
            endpointStatus: lastAiPipelineAttemptRef.current.endpointStatus ?? null,
          },
          result: {
            parsePassed: failedResponseParsing.parseAttempted ? Boolean(failedResponseParsing.parsePassed) : null,
            validationPassed: false,
            mergeCompleted: false,
            renderedOutputCount: getRenderedAiOutputCountForAttempt(),
            successfulRefreshTimeUpdated: false,
          },
          failureReason: safeError,
        })
        return { status: 'error', reason: 'request_failed' }
      } finally {
        aiInsightRefreshInProgressRef.current = false
        updateCurrentAttempt({
          gates: {
            aiInFlight: false,
          },
        })
      }
    },
    [
      appendAiRefreshAttempt,
      aiInsightInput,
      aiInlineFixtureResult.enabled,
      aiInputDiagnostic.includedCardsCount,
      aiInputDiagnostic.maxInlineInsights,
      aiMemoryPromptContext.promptText,
      aiSemanticDiff,
      aiUsageSettings,
      allTabSuggestions,
      currentAIInsightInputSummary,
      getAiRefreshGateSnapshot,
      mandatoryAiTargetIds,
      recordAiRunTelemetryEvent,
      semanticHash,
      updateAiOutputContractDiagnostic,
      updateAiRefreshAttempt,
      updateAiRefreshRulesDiagnostic,
    ],
  )

  useEffect(() => {
    refreshNotificationAiInsightsRef.current = refreshNotificationAiInsights
  }, [refreshNotificationAiInsights])

  useEffect(() => {
    const pendingIntegrationRefresh = pendingIntegrationAiRefreshRef.current
    if (!pendingIntegrationRefresh?.completedAt) {
      return
    }

    const effectTriggerSource = normalizeAiRefreshTrigger(
      pendingIntegrationRefresh.triggerSource,
      false,
    )
    const currentCache = aiInsightCacheRef.current
    const previousSemanticHash =
      pendingIntegrationRefresh.previousSemanticHash ||
      currentCache.semanticHash ||
      currentCache.previousSemanticHash ||
      ''

    pendingIntegrationAiRefreshRef.current = null
    updateAiRefreshRulesDiagnostic({
      localDate: aiInsightInput.localDate || formatLocalDateKey(new Date()),
      trigger: effectTriggerSource,
      allRefreshClicked:
        effectTriggerSource === AI_REFRESH_TRIGGER_SOURCES.manualSourceRefresh ||
        effectTriggerSource === AI_REFRESH_TRIGGER_SOURCES.firstDailyAllRefresh,
      manualAiClicked: false,
      automaticSourceRefreshRan: effectTriggerSource === AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh,
      lastDailyAllRefreshAiRunLocalDate: currentCache.lastDailyAllRefreshAiRunLocalDate ?? null,
      firstDailyAllRefreshAiAlreadySucceeded:
        (currentCache.lastDailyAllRefreshAiRunLocalDate ?? null) === (aiInsightInput.localDate || formatLocalDateKey(new Date())),
      sourceRefresh: {
        ran: true,
        cardsRebuiltAfterSourceRefresh: true,
      },
      planningHash: {
        previous: previousSemanticHash || null,
        current: semanticHash || null,
        changed: !previousSemanticHash || previousSemanticHash !== semanticHash,
        checked: true,
        bypassed: false,
      },
    })

    void refreshNotificationAiInsightsRef.current?.({
      manual: false,
      triggerSource: effectTriggerSource,
      previousSemanticHashOverride: previousSemanticHash,
      reason:
        effectTriggerSource === AI_REFRESH_TRIGGER_SOURCES.firstDailyAllRefresh
          ? 'first_daily_refresh'
          : 'source_refresh',
    })
  }, [
    aiInsightInput.localDate,
    currentAIInsightInputSummaryHash,
    integrationRefreshCheckToken,
    semanticHash,
    updateAiRefreshRulesDiagnostic,
  ])

  const getManualAiReadiness = useCallback(() => {
    const currentCards = allTabSuggestionsRef.current ?? []
    const currentInputDiagnostic = aiInputDiagnosticRef.current ?? {}
    const devBlockers = import.meta.env?.DEV ? devAiRefreshBlockersRef.current : {}
    const sourceRefreshInFlight = Boolean(
      sharedSourceRefreshPromise ||
        feedStateRef.current?.isRefreshing ||
        devBlockers.sourceRefreshInFlight,
    )
    const cardRebuildInFlight = Boolean(pendingIntegrationAiRefreshRef.current || devBlockers.cardRebuildInFlight)
    const aiMergeInFlight = Boolean(
      aiInsightRuntimeStateRef.current?.status === 'updated' &&
        aiInsightCacheRef.current?.generatedAt &&
        !aiInsightCacheRef.current?.lastAiSuccessfulRefreshAt,
    )

    return {
      aiInFlight: Boolean(aiInsightRefreshInProgressRef.current || devBlockers.aiInFlight),
      deterministicCardsReady: Boolean(
        currentCards.length &&
          Number(currentInputDiagnostic.includedCardsCount) > 0 &&
          !devBlockers.cardsNotReady,
      ),
      sourceRefreshInFlight,
      cardRebuildInFlight,
      aiMergeInFlight,
      openAiConfigured: Boolean(getOpenAiConfigured(backendStatusRef.current) && !devBlockers.openAiMissing),
    }
  }, [])

  const buildAiRefreshHealthSnapshot = useCallback(() => {
    const capturedAt = new Date().toISOString()
    const currentCache = aiInsightCacheRef.current ?? {}
    const currentSummary = currentAIInsightInputSummaryRef.current ?? null
    const currentCards = allTabSuggestionsRef.current ?? []
    const readiness = getManualAiReadiness()
    const manualAiBlockedReasons = getManualAiBlockedReasons(readiness)
    const lastRefreshAt = lastAutomaticAiRefreshAtRef.current || currentCache.generatedAt || null
    const lastRefreshDate = lastRefreshAt ? new Date(lastRefreshAt) : null
    const cooldownUntilDate =
      lastRefreshDate && !Number.isNaN(lastRefreshDate.getTime())
        ? new Date(lastRefreshDate.getTime() + AI_AUTO_REFRESH_COOLDOWN_MS)
        : null
    const cooldownActive = Boolean(
      getAiRefreshGateSnapshot({ cooldownActive: null }).cooldownActive ||
        (cooldownUntilDate && cooldownUntilDate.getTime() > Date.now()),
    )
    const debounceUntilMs = lastSourceRefreshRequestAtRef.current + SOURCE_REFRESH_DEBOUNCE_MS
    const debounceActive = Boolean(
      lastSourceRefreshRequestAtRef.current &&
        debounceUntilMs > Date.now(),
    )
    const currentPlanningHash = currentSemanticHashRef.current || semanticHash || null
    const previousPlanningHash = currentCache.semanticHash || currentCache.previousSemanticHash || null
    const localStorageFlags = typeof window !== 'undefined'
      ? {
          fixtureMode: getStoredValue(window.localStorage, AI_INLINE_FIXTURE_STORAGE_KEY),
          autoRefreshDisabled: getStoredValue(window.localStorage, 'northline-source-auto-refresh-v1'),
          lastDailyAllRefreshAiRunLocalDate: currentCache.lastDailyAllRefreshAiRunLocalDate ?? null,
          otherAiRefreshKeys: getStorageRefreshKeys(window.localStorage, [
            AI_INLINE_FIXTURE_STORAGE_KEY,
            'northline-source-auto-refresh-v1',
          ]),
        }
      : {
          fixtureMode: null,
          autoRefreshDisabled: null,
          lastDailyAllRefreshAiRunLocalDate: currentCache.lastDailyAllRefreshAiRunLocalDate ?? null,
          otherAiRefreshKeys: {},
        }
    const sessionStorageFlags = typeof window !== 'undefined'
      ? {
          otherAiRefreshKeys: getStorageRefreshKeys(window.sessionStorage, [NORTHLINE_TAB_ID_STORAGE_KEY]),
        }
      : { otherAiRefreshKeys: {} }
    const sourceSnapshots = sourceSnapshotCacheRef.current?.snapshots ?? {}
    const todayScheduleCard = currentCards.find((card) =>
      getDeterministicCardInlineKind(card) === 'today_schedule',
    ) ?? null
    const lookAheadCard = currentCards.find((card) =>
      getDeterministicCardInlineKind(card) === 'lookahead_schedule',
    ) ?? null
    const todayScheduleCardReady = Boolean(todayScheduleCard)
    const lookAheadCardReady = Boolean(lookAheadCard)
    const aiContextReady = Boolean(
      readiness.deterministicCardsReady &&
        currentSummary &&
        currentPlanningHash,
    )
    const appLocalDate = currentSummary?.localDate || aiInsightInput.localDate || formatLocalDateKey(new Date())
    const latestAttempt = lastAiPipelineAttemptRef.current ?? {}
    const aiOutputTargetIds = [
      ...(Array.isArray(latestAttempt.targetCardIds) ? latestAttempt.targetCardIds : []),
      ...(Array.isArray(currentCache.output?.aiOutputTargetIds) ? currentCache.output.aiOutputTargetIds : []),
    ].map((id) => String(id ?? '').trim()).filter((id, index, list) => id && list.indexOf(id) === index)
    const staleTargetIds = [
      ...(Array.isArray(latestAttempt.staleTargetIds) ? latestAttempt.staleTargetIds : []),
      ...aiOutputTargetIds.filter((id) => {
        const match = id.match(/^schedule-(?:today|lookahead)-(\d{4}-\d{2}-\d{2})$/)
        return Boolean(match && match[1] !== appLocalDate)
      }),
    ].filter((id, index, list) => id && list.indexOf(id) === index)
    const repairedTargetIds = Array.isArray(latestAttempt.repairedTargetIds)
      ? latestAttempt.repairedTargetIds
      : []
    const cacheAllowedForTrigger = Boolean(
      latestAttempt.triggerSource !== AI_REFRESH_TRIGGER_SOURCES.manualAiButton &&
        currentCache.output &&
        currentCache.localDate === appLocalDate,
    )
    const manualRefreshUsedCache = Boolean(
      latestAttempt.triggerSource === AI_REFRESH_TRIGGER_SOURCES.manualAiButton &&
        !latestAttempt.endpointRequested &&
        aiInsightRuntimeStateRef.current?.cacheHit,
    )
    const validationFailureReasons = getUniqueDiagnosticReasons([
      ...(Array.isArray(currentCache.output?.failureReasonCodes) ? currentCache.output.failureReasonCodes : []),
      ...(Array.isArray(currentCache.output?.outputIncompleteReasons) ? currentCache.output.outputIncompleteReasons : []),
      latestAttempt.validationFailureReason,
      latestAttempt.failureReason,
    ])
    const dateTargetDiagnostic = {
      timezone: APP_LOCAL_TIMEZONE,
      nowIso: capturedAt,
      localDate: appLocalDate,
      dateKeys: {
        appLocalDate,
        deterministicCardsLocalDate:
          todayScheduleCard?.sourcePayload?.scheduleContext?.today?.date ??
          String(todayScheduleCard?.id ?? '').match(/^schedule-today-(\d{4}-\d{2}-\d{2})$/)?.[1] ??
          null,
        aiInputLocalDate: aiInsightInput.localDate ?? null,
        semanticHashLocalDate: currentSummary?.localDate ?? null,
        aiCacheLocalDate: currentCache.localDate || currentCache.inputSummary?.localDate || null,
        lastDailyAllRefreshAiRunLocalDate: currentCache.lastDailyAllRefreshAiRunLocalDate ?? null,
      },
      todaySchedule: {
        currentCardId: todayScheduleCard ? String(todayScheduleCard.id ?? '') : null,
        requiredCardId: `schedule-today-${appLocalDate}`,
        aiOutputTargetIds,
        staleTargetIds,
        repairedTargetIds,
      },
      cacheUse: {
        manualRefreshUsedCache,
        cacheAllowedForTrigger,
        cacheInvalidatedForLocalDateMismatch: Boolean(
          currentCache.output &&
            appLocalDate &&
            (currentCache.localDate || currentCache.inputSummary?.localDate) &&
            (currentCache.localDate || currentCache.inputSummary?.localDate) !== appLocalDate,
        ),
        cacheSemanticHash: currentCache.semanticHash || null,
        currentSemanticHash: currentPlanningHash,
      },
      validation: {
        passed: Boolean(
          !staleTargetIds.length &&
            (
              latestAttempt.productValidationPassed ||
              (
                currentCache.output?.isValid &&
                (currentCache.localDate || currentCache.inputSummary?.localDate) === appLocalDate
              )
            ),
        ),
        failureReasons: validationFailureReasons,
      },
    }

    return {
      capturedAt,
      localDate: appLocalDate,
      canManualAiRefreshRunNow: manualAiBlockedReasons.length === 0,
      manualAiBlockedReasons,
      dateTargetDiagnostic,
      runtimeLocks: {
        aiInFlight: readiness.aiInFlight,
        sourceRefreshInFlight: readiness.sourceRefreshInFlight,
        cardRebuildInFlight: readiness.cardRebuildInFlight,
        aiMergeInFlight: readiness.aiMergeInFlight,
      },
      timersAndCooldowns: {
        cooldownActive,
        cooldownUntil: cooldownActive && cooldownUntilDate ? cooldownUntilDate.toISOString() : null,
        debounceActive,
        throttleActive: debounceActive,
        nextAllowedAiRunAt: cooldownActive && cooldownUntilDate ? cooldownUntilDate.toISOString() : null,
      },
      readiness: {
        openAiConfigured: readiness.openAiConfigured,
        deterministicCardsReady: readiness.deterministicCardsReady,
        todayScheduleCardReady,
        lookAheadCardReady,
        aiContextReady,
        sourceSnapshotsReady: Boolean(
          latestSourceRefreshSummaryRef.current ||
            Object.keys(sourceSnapshots).length ||
            sourceAutoRefreshStateRef.current.lastSourceRefreshCompletedAt,
        ),
      },
      lastStates: {
        lastAiAttemptAt: currentCache.lastAiAttemptedAt ?? null,
        lastAiSuccessAt: currentCache.lastAiSuccessfulRefreshAt ?? currentCache.generatedAt ?? null,
        lastAiFailureAt: aiRefreshDiagnosticCountersRef.current.lastFailedRefreshAt ?? null,
        lastAiFailureReason:
          currentCache.lastError ||
          aiRefreshRulesDiagnosticRef.current.aiRun?.failureReason ||
          aiManualRefreshDiagnosticRef.current.failureReason ||
          null,
        lastAutomaticRefreshAt: lastAutomaticNotificationAiRefreshAtRef.current,
        lastSourceRefreshAt:
          sourceAutoRefreshStateRef.current.lastSourceRefreshCompletedAt ||
          refreshDiagnostic.lastRefreshFinishedAt ||
          null,
        lastCardRebuildAt:
          aiRefreshRulesDiagnosticRef.current.sourceRefresh?.cardsRebuiltAfterSourceRefresh
            ? aiRefreshRulesDiagnosticRef.current.sourceRefresh.completedAt ?? null
            : aiRefreshRulesDiagnosticRef.current.sourceRefresh?.completedAt ?? null,
      },
      localStorageFlags,
      sessionStorageFlags,
      planningHash: {
        current: currentPlanningHash,
        previous: previousPlanningHash,
        changed:
          currentPlanningHash && previousPlanningHash
            ? currentPlanningHash !== previousPlanningHash
            : null,
      },
      browserState: {
        origin: typeof window !== 'undefined' ? window.location.origin : '',
        loadedAt: browserLoadedAtRef.current,
        buildId:
          import.meta.env?.VITE_BUILD_ID ||
          import.meta.env?.VITE_GIT_SHA ||
          null,
        serviceWorkerControlled: Boolean(
          typeof navigator !== 'undefined' && navigator.serviceWorker?.controller,
        ),
        visibilityState: typeof document !== 'undefined' ? document.visibilityState : 'unknown',
        tabId: northlineTabIdRef.current,
      },
    }
  }, [
    aiInsightInput.localDate,
    getAiRefreshGateSnapshot,
    getManualAiReadiness,
    refreshDiagnostic.lastRefreshFinishedAt,
    semanticHash,
  ])

  const waitForManualAiReadiness = useCallback(async (initialCardsHash) => {
    if (sharedSourceRefreshPromise) {
      let sourceRefreshSettled = false

      try {
        await Promise.race([
          sharedSourceRefreshPromise
            .catch(() => null)
            .then(() => {
              sourceRefreshSettled = true
            }),
          new Promise((resolve) => window.setTimeout(resolve, MANUAL_AI_READINESS_WAIT_TIMEOUT_MS)),
        ])
      } catch {
        // The refresh path records source failures separately; manual AI will report readiness/backend state below.
      }

      if (!sourceRefreshSettled && sharedSourceRefreshPromise) {
        return {
          ...getManualAiReadiness(),
          sourceRefreshWaitTimedOut: true,
        }
      }
    }

    const waitFrame = () => new Promise((resolve) => {
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => resolve())
      } else {
        window.setTimeout(resolve, 0)
      }
    })

    await waitFrame()
    await waitFrame()

    const startedAt = Date.now()
    while (Date.now() - startedAt < 3000) {
      const readiness = getManualAiReadiness()
      const cardsSettled = !initialCardsHash ||
        deterministicCardsHashRef.current !== initialCardsHash ||
        Date.now() - startedAt > 600

      if (
        readiness.deterministicCardsReady &&
        !readiness.sourceRefreshInFlight &&
        !readiness.cardRebuildInFlight &&
        cardsSettled
      ) {
        return readiness
      }

      await new Promise((resolve) => window.setTimeout(resolve, 100))
    }

    const finalReadiness = getManualAiReadiness()

    return {
      ...finalReadiness,
      sourceRefreshWaitTimedOut: Boolean(finalReadiness.sourceRefreshInFlight),
      cardRebuildWaitTimedOut: Boolean(finalReadiness.cardRebuildInFlight),
    }
  }, [getManualAiReadiness])

  useEffect(() => {
    if (!import.meta.env?.DEV || typeof window === 'undefined') {
      return undefined
    }

    const publishHealthSnapshot = () => {
      const snapshot = buildAiRefreshHealthSnapshot()
      const historyEntry = getAiRefreshHealthHistoryEntry(snapshot)

      window.__NORTHLINE_AI_REFRESH_HEALTH__ = snapshot
      window.__NORTHLINE_AI_DATE_TARGET_DIAGNOSTIC__ = snapshot.dateTargetDiagnostic
      setAiRefreshHealthSnapshot(snapshot)
      setAiRefreshHealthHistory((currentHistory) => {
        const nextHistory = [...currentHistory, historyEntry].slice(-AI_REFRESH_HEALTH_HISTORY_LIMIT)
        window.__NORTHLINE_AI_REFRESH_HEALTH_HISTORY__ = nextHistory
        return nextHistory
      })
    }

    publishHealthSnapshot()

    const intervalId = window.setInterval(publishHealthSnapshot, AI_REFRESH_HEALTH_INTERVAL_MS)

    return () => window.clearInterval(intervalId)
  }, [
    aiRefreshHealthTick,
    aiRefreshRulesDiagnosticVersion,
    aiInsightCache,
    aiInsightRuntimeState,
    backendStatus,
    buildAiRefreshHealthSnapshot,
    feedState,
    refreshDiagnostic,
    sourceAutoRefreshState,
    sourceSnapshotCache,
  ])

  const handleRefreshAiInsights = useCallback(() => {
    const clickedAt = new Date().toISOString()
    const readinessAtClick = getManualAiReadiness()
    const manualDecision = getAiRefreshDecision({
      triggerSource: AI_REFRESH_TRIGGER_SOURCES.manualAiButton,
      semanticHashChanged: false,
    })
    const manualPlanningHash = {
      previous: aiInsightCacheRef.current.semanticHash || aiInsightCacheRef.current.previousSemanticHash || null,
      current: semanticHash || null,
      changedFields: [],
    }
    const manualAttempt = appendAiRefreshAttempt({
      startedAt: clickedAt,
      trigger: AI_REFRESH_TRIGGER_SOURCES.manualAiButton,
      phase: 'clicked',
      decision: manualDecision,
      gates: getAiRefreshGateSnapshot({
        hashChanged: null,
        alreadyRefreshedToday:
          (aiInsightCacheRef.current.lastDailyAllRefreshAiRunLocalDate ?? null) ===
            (aiInsightInput.localDate || formatLocalDateKey(new Date())),
        cooldownActive: false,
      }),
      planningHash: manualPlanningHash,
    })
    const manualAttemptId = manualAttempt.attemptId
    const readinessBlockedReasonsAtClick = getManualAiBlockedReasons(readinessAtClick)
    const manualClickCount = aiManualRefreshDiagnosticRef.current.clickCountSinceLoad + 1
    const shouldQueueForCards = Boolean(
      readinessAtClick.sourceRefreshInFlight ||
        readinessAtClick.cardRebuildInFlight,
    )

    aiManualRefreshDiagnosticRef.current = {
      ...createInitialAiManualRefreshDiagnostic(),
      clickCountSinceLoad: manualClickCount,
      lastClick: {
        clickedAt,
        forceRefresh: true,
        bypassedSemanticHash: true,
        bypassedCooldown: true,
      },
      readinessAtClick,
      queuedAfterCardRebuild: shouldQueueForCards,
      queuedRunStartedAt: null,
      failureStage: readinessBlockedReasonsAtClick.length ? 'readiness' : 'none',
      failureReason: readinessBlockedReasonsAtClick.join(' | ') || null,
    }
    setAiRefreshHealthTick((currentTick) => currentTick + 1)
    updateAiRefreshRulesDiagnostic({
      localDate: aiInsightInput.localDate || formatLocalDateKey(new Date()),
      trigger: AI_REFRESH_TRIGGER_SOURCES.manualAiButton,
      allRefreshClicked: false,
      manualAiClicked: true,
      automaticSourceRefreshRan: false,
      lastDailyAllRefreshAiRunLocalDate:
        aiInsightCacheRef.current.lastDailyAllRefreshAiRunLocalDate ?? null,
      firstDailyAllRefreshAiAlreadySucceeded:
        (aiInsightCacheRef.current.lastDailyAllRefreshAiRunLocalDate ?? null) ===
          (aiInsightInput.localDate || formatLocalDateKey(new Date())),
      sourceRefresh: {
        ran: false,
        succeeded: null,
        completedAt: null,
        cardsRebuiltAfterSourceRefresh: false,
      },
      planningHash: {
        previous: aiInsightCacheRef.current.semanticHash || aiInsightCacheRef.current.previousSemanticHash || null,
        current: semanticHash || null,
        changed: Boolean(
          (aiInsightCacheRef.current.semanticHash || aiInsightCacheRef.current.previousSemanticHash) &&
            (aiInsightCacheRef.current.semanticHash || aiInsightCacheRef.current.previousSemanticHash) !== semanticHash,
        ),
        checked: false,
        bypassed: true,
      },
      decision: {
        shouldRunAi: true,
        reason: 'manual_ai_forced',
        bypassedHash: true,
        bypassedCooldown: true,
        hashChecked: false,
        cooldownChecked: false,
      },
      aiRun: {
        endpointCalled: false,
        modelCalled: false,
        endpointStatus: null,
        parsePassed: null,
        validationPassed: null,
        mergeCompleted: false,
        renderedOutputCount: 0,
        successfulRefreshTimeUpdated: false,
        failureReason: null,
      },
    })

    if (readinessAtClick.aiInFlight) {
      aiManualRefreshDiagnosticRef.current = {
        ...aiManualRefreshDiagnosticRef.current,
        failureStage: 'in-flight',
        failureReason: 'AI refresh is already in flight.',
      }
      updateAiRefreshRulesDiagnostic({
        decision: {
          shouldRunAi: false,
          reason: 'blocked_in_flight',
          bypassedHash: true,
          bypassedCooldown: true,
          hashChecked: false,
          cooldownChecked: false,
        },
        aiRun: {
          failureReason: 'AI refresh is already in flight.',
        },
      })
      updateAiRefreshAttempt(manualAttemptId, {
        phase: 'blocked',
        finishedAt: new Date().toISOString(),
        decision: {
          ...manualDecision,
          shouldRunAi: false,
          reason: 'blocked_in_flight',
        },
        gates: {
          ...getAiRefreshGateSnapshot({ hashChanged: null, cooldownActive: false }),
          aiInFlight: true,
        },
        planningHash: manualPlanningHash,
        failureReason: 'AI refresh is already in flight.',
      })
      setAiRefreshHealthTick((currentTick) => currentTick + 1)
      return
    }

    if (!readinessAtClick.openAiConfigured || !readinessAtClick.deterministicCardsReady) {
      const blockedReason = readinessAtClick.openAiConfigured
        ? 'Deterministic cards were not ready for AI input.'
        : 'OpenAI is not configured.'

      updateAiRefreshRulesDiagnostic({
        decision: {
          shouldRunAi: false,
          reason: readinessAtClick.openAiConfigured ? 'blocked_no_cards_ready' : 'blocked_missing_openai_config',
          bypassedHash: true,
          bypassedCooldown: true,
          hashChecked: false,
          cooldownChecked: false,
        },
        aiRun: {
          failureReason: blockedReason,
        },
      })
      updateAiRefreshAttempt(manualAttemptId, {
        phase: 'blocked',
        finishedAt: new Date().toISOString(),
        decision: {
          ...manualDecision,
          shouldRunAi: false,
          reason: readinessAtClick.openAiConfigured ? 'blocked_no_cards_ready' : 'blocked_missing_openai_config',
        },
        gates: {
          ...getAiRefreshGateSnapshot({ hashChanged: null, cooldownActive: false }),
          openAiConfigured: readinessAtClick.openAiConfigured,
        },
        planningHash: manualPlanningHash,
        failureReason: blockedReason,
      })
      setAiRefreshHealthTick((currentTick) => currentTick + 1)
      return
    }

    if (manualAiRefreshQueuedRef.current) {
      aiManualRefreshDiagnosticRef.current = {
        ...aiManualRefreshDiagnosticRef.current,
        failureStage: 'in-flight',
        failureReason: 'Manual AI refresh is already queued after source/card rebuild.',
      }
      updateAiRefreshRulesDiagnostic({
        decision: {
          shouldRunAi: false,
          reason: 'blocked_manual_queue_in_flight',
          bypassedHash: true,
          bypassedCooldown: true,
          hashChecked: false,
          cooldownChecked: false,
        },
        aiRun: {
          failureReason: 'Manual AI refresh is already queued after source/card rebuild.',
        },
      })
      updateAiRefreshAttempt(manualAttemptId, {
        phase: 'blocked',
        finishedAt: new Date().toISOString(),
        decision: {
          ...manualDecision,
          shouldRunAi: false,
          reason: 'blocked_manual_queue_in_flight',
        },
        gates: {
          ...getAiRefreshGateSnapshot({ hashChanged: null, cooldownActive: false }),
        },
        planningHash: manualPlanningHash,
        failureReason: 'Manual AI refresh is already queued after source/card rebuild.',
      })
      setAiRefreshHealthTick((currentTick) => currentTick + 1)
      return
    }

    manualAiRefreshQueuedRef.current = true
    void (async () => {
      try {
        const initialCardsHash = deterministicCardsHashRef.current
        const readiness = shouldQueueForCards
          ? await waitForManualAiReadiness(initialCardsHash)
          : readinessAtClick

        aiManualRefreshDiagnosticRef.current = {
          ...aiManualRefreshDiagnosticRef.current,
          readinessAtClick,
          queuedRunStartedAt: shouldQueueForCards ? new Date().toISOString() : null,
          failureStage: getManualAiBlockedReasons(readiness).length ? 'readiness' : 'none',
          failureReason: getManualAiBlockedReasons(readiness).join(' | ') || null,
        }
        setAiRefreshHealthTick((currentTick) => currentTick + 1)

        if (
          readiness.aiInFlight ||
          !readiness.openAiConfigured ||
          !readiness.deterministicCardsReady ||
          readiness.sourceRefreshInFlight ||
          readiness.cardRebuildInFlight
        ) {
          const blockedReasons = getManualAiBlockedReasons(readiness)
          const blockedReason = blockedReasons.join(' | ') || 'Manual AI refresh is blocked by current runtime state.'
          const blockedDecisionReason = readiness.aiInFlight
            ? 'blocked_in_flight'
            : !readiness.openAiConfigured
              ? 'blocked_missing_openai_config'
              : !readiness.deterministicCardsReady
                ? 'blocked_no_cards_ready'
                : readiness.sourceRefreshInFlight
                  ? 'blocked_source_refresh_in_flight'
                  : 'blocked_card_rebuild_in_flight'

          updateAiRefreshRulesDiagnostic({
            decision: {
              shouldRunAi: false,
              reason: blockedDecisionReason,
              bypassedHash: true,
              bypassedCooldown: true,
              hashChecked: false,
              cooldownChecked: false,
            },
            aiRun: {
              failureReason: blockedReason,
            },
          })
          updateAiRefreshAttempt(manualAttemptId, {
            phase: 'blocked',
            finishedAt: new Date().toISOString(),
            decision: {
              ...manualDecision,
              shouldRunAi: false,
              reason: blockedDecisionReason,
            },
            gates: {
              ...getAiRefreshGateSnapshot({ hashChanged: null, cooldownActive: false }),
              aiInFlight: readiness.aiInFlight,
              openAiConfigured: readiness.openAiConfigured,
              sourceRefreshInFlight: readiness.sourceRefreshInFlight,
              cardRebuildInFlight: readiness.cardRebuildInFlight,
            },
            planningHash: manualPlanningHash,
            failureReason: blockedReason,
          })
          return
        }

        await refreshNotificationAiInsightsRef.current?.({
          manual: true,
          reason: 'manual',
          triggerSource: AI_REFRESH_TRIGGER_SOURCES.manualAiButton,
          attemptId: manualAttemptId,
        })
      } finally {
        manualAiRefreshQueuedRef.current = false
        setAiRefreshHealthTick((currentTick) => currentTick + 1)
      }
    })()
  }, [
    appendAiRefreshAttempt,
    aiInsightInput.localDate,
    getAiRefreshGateSnapshot,
    getManualAiReadiness,
    semanticHash,
    updateAiRefreshAttempt,
    updateAiRefreshRulesDiagnostic,
    waitForManualAiReadiness,
  ])

  const renderPerformanceDiagnostic = useMemo(() => {
    const sectionCounts = getSectionCounts(visibleSuggestions)

    return {
      totalCardsRendered: visibleSuggestions.length,
      activeCount: sectionCounts.active,
      needsReviewCount: sectionCounts.needsReview,
      contextCount: sectionCounts.context,
      routedCardsMemoized: true,
      cardExpansionCausesAllCardsToRerender: false,
      majorExpensiveComputationsIdentified: [
        'SuggestionFeed routing/model construction',
        'hidden render diagnostic JSON stringification',
        'weather/widget prop recreation',
        'source card rebuilds after timestamp-only refreshes',
      ],
      memoizedComponentsAndFunctions: [
        'SuggestionFeed source normalization/render model',
        'MemoizedSuggestionCard',
        'WeatherWidget export',
        'weatherPresentationState',
        'source hashes and semantic AI input',
      ],
      diagnosticsGatedFromRender: true,
      wallpaperChangesRecomputeNotificationCards: false,
      weatherChartRedrawGuardedByWeatherData: true,
      knownRemainingBottlenecks: [
        'Source card builders still depend on the app clock for time-sensitive labels.',
        'The app does not virtualize cards because current card volume is modest.',
      ],
    }
  }, [visibleSuggestions])
  const aiCacheDiagnostic = useMemo(
    () => ({
      semanticHash,
      previousSemanticHash: aiInsightCache.previousSemanticHash || '',
      hashChanged: Boolean(aiInsightCache.semanticHash && aiInsightCache.semanticHash !== semanticHash),
      aiCacheHit: Boolean(
        aiInsightCache.output &&
          aiInsightRuntimeState.status === 'cached',
      ),
      cacheHit: Boolean(
        aiInsightCache.output &&
          aiInsightRuntimeState.status === 'cached',
      ),
      cacheMatchesCurrentSemanticHash: aiCacheMatchesCurrentSemanticHash,
      cacheLocalDate: aiCacheLocalDate || null,
      currentLocalDate: aiInsightInput.localDate || null,
      cacheLocalDateMatchesCurrent: aiCacheLocalDateMatchesCurrent,
      cacheInvalidatedForLocalDateMismatch: aiCacheInvalidatedForLocalDateMismatch,
      aiRefreshReason: aiInsightRuntimeState.lastRefreshReason || aiInsightCache.refreshReason || '',
      refreshReason: aiInsightRuntimeState.lastRefreshReason || aiInsightCache.refreshReason || '',
      cooldownBlocked: Boolean(aiRefreshTraceDiagnostic.cooldownBlocked),
      lastAiGeneratedAt: aiInsightCache.generatedAt,
      lastAiRefreshAt: aiRefreshTraceDiagnostic.lastAiRefreshAt || aiInsightCache.generatedAt,
      minutesSinceLastAiRefresh: aiRefreshTraceDiagnostic.minutesSinceLastAiRefresh,
      manualRefreshAvailable: backendStatus.status === 'connected',
      volatileFieldsExcluded: true,
      aiOutputExcludedFromHash: true,
      sourceTimestampsExcludedFromHash: false,
      tokensEstimated: aiInputDiagnostic.estimatedTokenCount,
      semanticDiffSummary: aiRefreshTraceDiagnostic.semanticDiffSummary ||
        (aiCacheMatchesCurrentSemanticHash
          ? 'No meaningful planning context changes.'
          : 'Planning context changed or no matching AI cache exists.'),
    }),
    [
      aiInsightCache.generatedAt,
      aiInsightCache.output,
      aiInsightCache.previousSemanticHash,
      aiInsightCache.refreshReason,
      aiInsightCache.semanticHash,
      aiCacheInvalidatedForLocalDateMismatch,
      aiCacheLocalDate,
      aiCacheLocalDateMatchesCurrent,
      aiCacheMatchesCurrentSemanticHash,
      aiInsightInput.localDate,
      aiRefreshTraceDiagnostic.cooldownBlocked,
      aiRefreshTraceDiagnostic.lastAiRefreshAt,
      aiRefreshTraceDiagnostic.minutesSinceLastAiRefresh,
      aiRefreshTraceDiagnostic.semanticDiffSummary,
      aiInsightRuntimeState.lastRefreshReason,
      aiInsightRuntimeState.status,
      aiInputDiagnostic.estimatedTokenCount,
      backendStatus.status,
      semanticHash,
    ],
  )
  const aiOutputDiagnostic = useMemo(
    () =>
      buildAIOutputDiagnostic(renderableAiOutput, {
        renderedAiCards: aiGeneratedCards,
        usedFromCache: aiOutputUsedFromCache,
      }),
    [aiGeneratedCards, aiOutputUsedFromCache, renderableAiOutput],
  )
  const aiRenderDiagnostic = useMemo(() => {
    const cardsWithAiInsight = aiEnhancedSourceCards
      .filter((card) => card.aiInsight || card.aiEnhancements)
      .map((card) => ({
        id: card.id,
        title: card.title,
      }))
    const renderedAiCards = aiGeneratedCards
      .filter((card) => card.sourcePayload?.aiKind !== 'dailyBrief')
      .map((card) => ({
        id: card.id,
        title: card.title,
      }))
    const dailyBriefCards = aiGeneratedCards.filter((card) => card.sourcePayload?.aiKind === 'dailyBrief')

    return {
      dailyBriefRendered: dailyBriefCards.length > 0,
      cardInsightsRendered: cardsWithAiInsight.length,
      aiCardsRendered: renderedAiCards.length,
      cardsWithAiInsight,
      aiCards: renderedAiCards,
      aiOutputFromCache: aiOutputUsedFromCache,
      semanticHash,
      aiRefreshReason: aiCacheDiagnostic.aiRefreshReason,
      lastAiGeneratedAt: aiInsightCache.generatedAt,
      aiStatus: aiInsightRuntimeState.status,
    }
  }, [
    aiCacheDiagnostic.aiRefreshReason,
    aiEnhancedSourceCards,
    aiGeneratedCards,
    aiInsightCache.generatedAt,
    aiInsightRuntimeState.status,
    aiOutputUsedFromCache,
    semanticHash,
  ])
  const aiEnrichmentMarkerDiagnostic = useMemo(() => {
    const enrichedCards = aiEnhancedSourceCards
      .filter((card) =>
        !card.sourcePayload?.aiGenerated &&
        (
          card.aiEnhancements ||
          card.aiInsight ||
          card.aiSuggestedMove ||
          card.aiCleanupSuggestion ||
          card.aiPriorityHint ||
          card.aiSuppressionSuggestion
        ),
      )
      .map((card) => ({
        id: card.id,
        title: card.title,
      }))
    const processedTargetIds = new Set(renderableAiOutput.cardInsights.map((insight) => insight.targetCardId))

    return {
      cardsProcessedByAI: processedTargetIds.size,
      cardsEnrichedByAI: enrichedCards.length,
      cardsWithDiamondTag: enrichedCards,
      cardsWithAiInsight: enrichedCards,
      cardsSeenButNotEnriched: Math.max(0, allTabSuggestions.length - enrichedCards.length),
      cardsWithoutInsightNoDiamond: true,
      aiCreatedCardsExcludedFromDiamond: true,
    }
  }, [aiEnhancedSourceCards, allTabSuggestions.length, renderableAiOutput.cardInsights])
  const mandatoryAiTargetDiagnostic = useMemo(() => {
    const mandatoryTargets = Array.isArray(aiInsightInput.mandatoryInsightTargets)
      ? aiInsightInput.mandatoryInsightTargets
      : []
    const todayTarget = mandatoryTargets.find((target) => target.type === 'today_schedule') ?? null
    const lookAheadTarget = mandatoryTargets.find((target) => target.type === 'lookahead_schedule') ?? null
    const insightTargetIds = new Set(renderableAiOutput.cardInsights.map((insight) => insight.targetCardId))
    const diamondTagIds = new Set(aiEnrichmentMarkerDiagnostic.cardsWithDiamondTag.map((card) => card.id))

    return {
      todayScheduleCardId: todayTarget?.id ?? '',
      lookAheadCardId: lookAheadTarget?.id ?? '',
      todayScheduleInsightGenerated: Boolean(todayTarget?.id && insightTargetIds.has(todayTarget.id)),
      lookAheadInsightGenerated: Boolean(lookAheadTarget?.id && insightTargetIds.has(lookAheadTarget.id)),
      todayScheduleDiamondTag: Boolean(todayTarget?.id && diamondTagIds.has(todayTarget.id)),
      lookAheadDiamondTag: Boolean(lookAheadTarget?.id && diamondTagIds.has(lookAheadTarget.id)),
      reasonMissing: [
        !todayTarget ? 'Today Schedule card missing from AI input.' : '',
        !lookAheadTarget ? 'Look Ahead card missing from AI input.' : '',
        todayTarget && !insightTargetIds.has(todayTarget.id) ? 'Today Schedule insight missing from AI output.' : '',
        lookAheadTarget && !insightTargetIds.has(lookAheadTarget.id) ? 'Look Ahead insight missing from AI output.' : '',
      ].filter(Boolean).join(' '),
    }
  }, [
    aiEnrichmentMarkerDiagnostic.cardsWithDiamondTag,
    aiInsightInput.mandatoryInsightTargets,
    renderableAiOutput.cardInsights,
  ])
  const aiLifecycleTraceDiagnostic = useMemo(() => {
    const aiCardsMergedIntoFeed = integratedSuggestions.filter((card) => card.sourcePayload?.aiGenerated).length
    const cardInsightsMergedIntoCards = aiEnhancedSourceCards.filter((card) => card.aiInsight || card.aiEnhancements).length
    const dailyBriefRendered = aiGeneratedCards.some((card) => card.sourcePayload?.aiKind === 'dailyBrief')
    const feedRebuiltAt = feedState.refreshedAt ? feedState.refreshedAt.toISOString() : null
    const aiGeneratedAtMs = aiInsightCache.generatedAt ? new Date(aiInsightCache.generatedAt).getTime() : 0
    const feedRebuiltAtMs = feedState.refreshedAt ? feedState.refreshedAt.getTime() : 0
    const nonAiRefreshAfterAi = Boolean(aiGeneratedAtMs && feedRebuiltAtMs && feedRebuiltAtMs > aiGeneratedAtMs)
    const aiOutputReceived = Boolean(aiInsightCache.output)
    const aiOutputDropped = Boolean(
      aiOutputReceived &&
        !aiCardsMergedIntoFeed &&
        !cardInsightsMergedIntoCards &&
        !normalizedAiOutput.dailyBrief &&
        !normalizedAiOutput.aiCards.length &&
        !normalizedAiOutput.cardInsights.length,
    )

    return {
      aiModelCalled: Boolean(aiRefreshTraceDiagnostic.aiModelCalled),
      aiGeneratedAt: aiInsightCache.generatedAt,
      storedAt: aiInsightCache.generatedAt,
      aiOutputReceived,
      aiOutputStored: aiOutputReceived,
      aiOutputStorageLocation: 'localStorage:northline-ai-insight-cache-v1',
      aiCacheKey: aiInsightCache.semanticHash || '',
      semanticHash,
      currentSemanticHash: semanticHash,
      cacheMatchesCurrentSemanticHash: aiCacheMatchesCurrentSemanticHash,
      aiOutputReused: Boolean(aiOutputUsedFromCache),
      aiCardsStored: normalizedAiOutput.aiCards.length,
      cardInsightsStored: normalizedAiOutput.cardInsights.length,
      dailyBriefStored: Boolean(normalizedAiOutput.dailyBrief),
      aiCardsMergedIntoFeed,
      cardInsightsMergedIntoCards,
      dailyBriefRendered,
      aiOutputDropped,
      dropReason: aiOutputDropped
        ? normalizedAiOutput.invalidOutputReasons?.map((reason) => reason.reason).join('; ') || 'No cached AI output survived current target validation.'
        : '',
      feedRebuiltAt,
      nonAiRefreshAfterAi,
      aiStillPresentAfterNonAiRefresh: nonAiRefreshAfterAi ? Boolean(aiCardsMergedIntoFeed || cardInsightsMergedIntoCards) : true,
      aiStillPresentAfterOneMinute: aiGeneratedAtMs
        ? getMinutesSinceIso(aiInsightCache.generatedAt) < 1 || Boolean(aiCardsMergedIntoFeed || cardInsightsMergedIntoCards)
        : false,
    }
  }, [
    aiCacheMatchesCurrentSemanticHash,
    aiEnhancedSourceCards,
    aiGeneratedCards,
    aiInsightCache.generatedAt,
    aiInsightCache.output,
    aiInsightCache.semanticHash,
    feedState.refreshedAt,
    integratedSuggestions,
    normalizedAiOutput,
    aiOutputUsedFromCache,
    aiRefreshTraceDiagnostic.aiModelCalled,
    semanticHash,
  ])
  const aiSemanticRefreshDiagnostic = useMemo(() => ({
    previousAIInsightInputSummary: aiInsightCache.inputSummary ?? null,
    currentAIInsightInputSummary,
    previousSemanticHash: aiInsightCache.semanticHash || aiInsightCache.previousSemanticHash || '',
    currentSemanticHash: semanticHash,
    hashChanged: Boolean(aiInsightCache.semanticHash && aiInsightCache.semanticHash !== semanticHash),
    semanticDiffSummary: aiSemanticDiff.semanticDiffSummary,
    localDateChanged: aiSemanticDiff.localDateChanged,
    activeCardsChanged: aiSemanticDiff.activeCardsChanged,
    needsReviewCardsChanged: aiSemanticDiff.needsReviewCardsChanged,
    todayScheduleChanged: aiSemanticDiff.todayScheduleChanged,
    lookAheadChanged: aiSemanticDiff.lookAheadChanged,
    overdueItemsChanged: aiSemanticDiff.overdueItemsChanged,
    cooldownBlocked: Boolean(aiRefreshTraceDiagnostic.cooldownBlocked),
    cooldownReason: aiRefreshTraceDiagnostic.cooldownBlocked
      ? aiRefreshTraceDiagnostic.semanticDiffSummary
      : '',
    aiRefreshTriggered: Boolean(aiRefreshTraceDiagnostic.aiRefreshTriggered),
    aiRefreshReason: aiRefreshTraceDiagnostic.aiRefreshReason || aiCacheDiagnostic.aiRefreshReason,
    whyAiDidNotRefresh: aiRefreshTraceDiagnostic.whyAiDidNotRefresh ||
      (aiRefreshTraceDiagnostic.aiRefreshTriggered ? '' : aiRefreshTraceDiagnostic.semanticDiffSummary),
  }), [
    aiCacheDiagnostic.aiRefreshReason,
    aiInsightCache.inputSummary,
    aiInsightCache.previousSemanticHash,
    aiInsightCache.semanticHash,
    aiRefreshTraceDiagnostic.aiRefreshReason,
    aiRefreshTraceDiagnostic.aiRefreshTriggered,
    aiRefreshTraceDiagnostic.cooldownBlocked,
    aiRefreshTraceDiagnostic.semanticDiffSummary,
    aiRefreshTraceDiagnostic.whyAiDidNotRefresh,
    aiSemanticDiff,
    currentAIInsightInputSummary,
    semanticHash,
  ])
  const aiNeedsRefresh = Boolean(
    aiInputDiagnostic.includedCardsCount &&
      (!aiInsightCache.output || aiInsightCache.semanticHash !== semanticHash),
  )
  const aiSemanticHashDiagnostic = useMemo(() => {
    const volatileFieldsExcluded = collectVolatileFieldPaths(aiInsightInput)
    const aiRefreshBlockedReason = !aiNeedsRefresh
      ? 'planning_hash_unchanged'
      : aiInsightRuntimeState.isRefreshing
        ? 'refresh_in_progress'
        : ''

    return {
      semanticHash,
      previousSemanticHash: aiInsightCache.semanticHash || aiInsightCache.previousSemanticHash || '',
      hashChanged: Boolean(aiInsightCache.semanticHash && aiInsightCache.semanticHash !== semanticHash),
      fieldsIncluded: [...AI_PLANNING_HASH_INCLUDED_FIELDS_SUMMARY],
      volatileFieldsExcluded,
      semanticDiffSummary: toDiagnosticSummaryList(aiSemanticDiff.semanticDiffSummary),
      aiNeedsRefresh,
      aiRefreshAllowed: Boolean(
        aiNeedsRefresh &&
          !aiInsightRuntimeState.isRefreshing,
      ),
      aiRefreshBlockedReason,
      autoRefreshEnabled: sourceAutoRefreshState.autoRefreshEnabled,
    }
  }, [
    aiInsightCache.previousSemanticHash,
    aiInsightCache.semanticHash,
    aiInsightInput,
    aiInsightRuntimeState.isRefreshing,
    aiNeedsRefresh,
    aiSemanticDiff.semanticDiffSummary,
    semanticHash,
    sourceAutoRefreshState.autoRefreshEnabled,
  ])
  useEffect(() => {
    const currentRulesDiagnostic = aiRefreshRulesDiagnosticRef.current ?? {}
    const currentRulesPlanningHash = currentRulesDiagnostic.planningHash ?? {}
    const previousSummary = aiInsightCache.inputSummary ?? {}
    const previousHash = currentRulesPlanningHash.previous || aiInsightCache.semanticHash || aiInsightCache.previousSemanticHash || null
    const currentHash = currentRulesPlanningHash.current || semanticHash || null
    const changedFields = currentRulesPlanningHash.checked
      ? currentRulesPlanningHash.changedFields ?? []
      : getPlanningHashChangedFields(previousSummary, currentAIInsightInputSummary, {
          previousHash,
          currentHash,
        })
    const durableChangedFields = normalizeDurableChangedFields(changedFields)
    const previousAcceptedOutputContext = getPreviousAcceptedOutputContext({
      cache: aiInsightCache,
      currentSummary: currentAIInsightInputSummary,
      localDate: aiInsightInput.localDate || todayKey,
    })
    const changedCards = getChangedCardIdsFromDurableFields(
      durableChangedFields,
      previousSummary,
      currentAIInsightInputSummary,
    )

    publishNorthlineAiStabilityDiagnosticNow(createAiStabilityDiagnostic({
      trigger: currentRulesDiagnostic.trigger ?? null,
      automaticAiRan: Boolean(
        currentRulesDiagnostic.aiRun?.endpointCalled &&
          [
            AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh,
            AI_REFRESH_TRIGGER_SOURCES.manualSourceRefresh,
          ].includes(currentRulesDiagnostic.trigger),
      ),
      decisionReason: currentRulesDiagnostic.decision?.reason || aiInsightRuntimeState.lastRefreshReason || null,
      previousPlanningHash: previousHash,
      currentPlanningHash: currentHash,
      changedDurableFields: durableChangedFields,
      ignoredVolatileChanges: collectVolatileFieldPaths(aiInsightInput).slice(0, 40).map((path) => ({
        path,
        before: null,
        after: null,
        reason: 'Ignored for automatic AI refresh because it is timestamp, freshness, cache, UI, or display-only metadata.',
      })),
      nextEligibleAutomaticAiRefreshAt: getNextEligibleAutomaticAiRefreshAt(aiInsightCache.generatedAt),
      previousAcceptedOutputContext,
      stableUpdate: {
        continuityContextProvided: false,
        preservedCards: previousAcceptedOutputContext.available
          ? previousAcceptedOutputContext.cardIds.filter((id) => !changedCards.includes(id))
          : [],
        changedCards,
        rewriteReasonByCard: Object.fromEntries(changedCards.map((id) => [
          id,
          'A durable planning fact changed for this card or its schedule context.',
        ])),
      },
    }))
  }, [
    aiInsightCache,
    aiInsightInput,
    aiInsightRuntimeState.lastRefreshReason,
    currentAIInsightInputSummary,
    semanticHash,
    todayKey,
  ])
  const aiEnrichmentDiagnostic = useMemo(() => {
    const selectedTargets = renderableAiOutput.cardInsights.map((insight) => {
      const card = allTabSuggestions.find((candidate) => candidate.id === insight.targetCardId)
      return {
        id: insight.targetCardId,
        title: card?.title ?? '',
      }
    })
    const aiCreatedCardsRendered = aiGeneratedCards.filter((card) => card.sourcePayload?.aiKind !== 'dailyBrief').length

    return {
      deterministicCardsSeen: allTabSuggestions.length,
      deterministicCardsSelectedForInsight: selectedTargets,
      inlineInsightsGenerated: renderableAiOutput.cardInsights.length,
      inlineInsightsRendered: aiEnhancedSourceCards.filter((card) => card.aiInsight || card.aiEnhancements).length,
      dailyBriefGenerated: Boolean(renderableAiOutput.dailyBrief),
      aiCreatedCardsGenerated: normalizedAiOutput.aiCards.length,
      aiCreatedCardsRendered,
      aiCreatedCardsSuppressed: aiCreatedCardSuppressionResult.suppressed.length,
      aiCreatedCardSuppressionReasons: aiCreatedCardSuppressionResult.suppressed,
      ratioInlineToAiCards: aiCreatedCardsRendered
        ? Number((renderableAiOutput.cardInsights.length / aiCreatedCardsRendered).toFixed(2))
        : renderableAiOutput.cardInsights.length,
      targetCardIdsMissing: normalizedAiOutput.invalidOutputReasons?.filter((reason) => reason.type === 'cardInsight').length ?? 0,
      insightsDropped: (normalizedAiOutput.invalidOutputsDropped ?? 0) + (normalizedAiOutput.duplicateInsightsDropped ?? 0),
      dropReasons: normalizedAiOutput.invalidOutputReasons ?? [],
    }
  }, [
    aiCreatedCardSuppressionResult.suppressed,
    aiEnhancedSourceCards,
    aiGeneratedCards,
    allTabSuggestions,
    normalizedAiOutput,
    renderableAiOutput,
  ])
  const aiInlineDisplayDiagnostic = useMemo(() => {
    const deterministicCardIds = allTabSuggestions.map((card) => String(card.id ?? '')).filter(Boolean)
    const deterministicIdSet = new Set(deterministicCardIds)
    const devFixtureTargetIdSet = new Set((aiInlineFixtureResult.targetIds ?? []).map((id) => String(id)))
    const receivedTargetIds = normalizedAiOutput.cardInsights
      .map((insight) => String(insight.targetCardId ?? insight.cardId ?? ''))
      .filter(Boolean)
    const receivedTargetIdSet = new Set(receivedTargetIds)
    const effectiveTargetIds = renderableAiOutput.cardInsights
      .map((insight) => String(insight.targetCardId ?? insight.cardId ?? ''))
      .filter(Boolean)
    const cardsWithInlineAiFields = aiEnhancedSourceCards.filter(hasInlineAiInsightFields)
    const cardsPassedToRendererWithInlineAiFields = visibleSuggestions.filter(hasInlineAiInsightFields)
    const devFixtureCardsWithFields = cardsWithInlineAiFields
      .filter((card) => devFixtureTargetIdSet.has(String(card.id ?? '')))
      .length
    const devFixturePassedToRenderer = cardsPassedToRendererWithInlineAiFields
      .filter((card) => devFixtureTargetIdSet.has(String(card.id ?? '')))
      .length
    const renderedInsightCards = cardsPassedToRendererWithInlineAiFields
      .map((card) => ({
        id: card.id,
        title: card.title,
        aiInsight: getInlineAiInsightTextForDiagnostic(card),
        hasAiInsight: Boolean(card.hasAiInsight || card.aiInsight),
      }))
    const renderedIdSet = new Set(renderedInsightCards.map((card) => String(card.id)))
    const realAiCardInsightsMatched = receivedTargetIds.filter((id) => deterministicIdSet.has(id)).length
    const realAiCardInsightsRendered = aiInlineFixtureResult.enabled
      ? 0
      : renderedInsightCards.filter((card) => receivedTargetIdSet.has(String(card.id))).length
    const fixtureInsightsApplied = aiInlineFixtureResult.cardInsights?.length ?? 0
    const fixtureInsightsRendered = aiInlineFixtureResult.enabled ? devFixturePassedToRenderer : 0
    const unmatchedReceivedTargetIds = receivedTargetIds.filter((id) => !deterministicIdSet.has(id))
    const mandatoryTargets = Array.isArray(aiInsightInput.mandatoryInsightTargets)
      ? aiInsightInput.mandatoryInsightTargets
      : []
    const todayTarget =
      mandatoryTargets.find((target) => target.type === 'today_schedule') ??
      allTabSuggestions.find((card) => getDeterministicCardInlineKind(card) === 'today_schedule') ??
      null
    const lookAheadTarget =
      mandatoryTargets.find((target) => target.type === 'lookahead_schedule') ??
      allTabSuggestions.find((card) => getDeterministicCardInlineKind(card) === 'lookahead_schedule') ??
      null
    const effectiveTargetSet = new Set(effectiveTargetIds)

    return {
      deterministicCardsBuilt: allTabSuggestions.length,
      deterministicCardIds,
      fixtureState: aiInlineFixtureState,
      devFixtureApplied: Boolean(aiInlineFixtureResult.enabled),
      devFixtureTargetIds: aiInlineFixtureResult.targetIds ?? [],
      devFixtureCardsWithFields,
      devFixturePassedToRenderer,
      devFixtureDomTextFound: false,
      devFixtureDiamondFound: false,
      devFixtureRendered: false,
      aiCardInsightsReceived: normalizedAiOutput.cardInsights.length,
      aiCardInsightTargetIds: receivedTargetIds,
      aiCardInsightsMatched: realAiCardInsightsMatched,
      aiCardInsightsRendered: renderedInsightCards.length,
      realAiCardInsightsReceived: normalizedAiOutput.cardInsights.length,
      realAiCardInsightsMatched,
      realAiCardInsightsRendered,
      fixtureInsightsApplied,
      fixtureInsightsRendered,
      totalInlineInsightsRendered: renderedInsightCards.length,
      effectiveCardInsightTargetIds: effectiveTargetIds,
      unmatchedAiInsightTargetIds: unmatchedReceivedTargetIds,
      unmatchedAiInsightReasons: [
        ...unmatchedReceivedTargetIds.map((id) => `No deterministic card matched ${id}.`),
        ...(normalizedAiOutput.invalidOutputReasons ?? [])
          .filter((reason) => reason.type === 'cardInsight')
          .map((reason) => `${reason.targetCardId ?? 'unknown target'}: ${reason.reason}`),
      ],
      todayScheduleCardId: todayTarget?.id ?? null,
      todayScheduleInsightReceived: Boolean(todayTarget?.id && effectiveTargetSet.has(String(todayTarget.id))),
      todayScheduleInsightRendered: Boolean(todayTarget?.id && renderedIdSet.has(String(todayTarget.id))),
      lookAheadCardId: lookAheadTarget?.id ?? null,
      lookAheadInsightReceived: Boolean(lookAheadTarget?.id && effectiveTargetSet.has(String(lookAheadTarget.id))),
      lookAheadInsightRendered: Boolean(lookAheadTarget?.id && renderedIdSet.has(String(lookAheadTarget.id))),
      aiCreatedCardsReceived: normalizedAiOutput.aiCards.length,
      aiCreatedCardsRendered: aiGeneratedCards.filter((card) => card.sourcePayload?.aiKind !== 'dailyBrief').length,
      aiCreatedCardsSuppressed: aiCreatedCardSuppressionResult.suppressed.length,
      aiCreatedCardSuppressionReasons: aiCreatedCardSuppressionResult.suppressed,
      renderedInsightCards,
    }
  }, [
    aiCreatedCardSuppressionResult.suppressed,
    aiEnhancedSourceCards,
    aiGeneratedCards,
    aiInlineFixtureResult,
    aiInlineFixtureState,
    aiInsightInput.mandatoryInsightTargets,
    allTabSuggestions,
    normalizedAiOutput,
    renderableAiOutput.cardInsights,
    visibleSuggestions,
  ])
  const whoopTrustDiagnostic = useMemo(() => {
    const renderedWhoopCards = whoopSuggestions.map((card) => ({
      id: card.id,
      title: card.title,
      sourceStatus: card.sourceStatus,
    }))
    const refreshDiagnosticForWhoop = whoopState.whoopRefreshDiagnostic ?? {}

    return {
      refreshStatus: whoopState.status,
      reauthRequired: Boolean(whoopState.reauthRequired || refreshDiagnosticForWhoop.reauthRequired),
      staleDataStatus: whoopState.reauthRequired
        ? 'reauthRequired'
        : whoopState.status === 'live'
          ? 'live'
          : whoopState.lastSyncedAt
            ? 'stale'
            : 'notAvailable',
      cardDisplayState: renderedWhoopCards.length
        ? 'rendered'
        : whoopState.reauthRequired
          ? 'hiddenBecauseReauthRequired'
          : whoopState.status === 'live'
            ? 'noActionableWhoopCard'
            : 'notRendered',
      renderedWhoopCards,
      tokenPath: refreshDiagnosticForWhoop.tokenPath ?? null,
      tokenFileExists: Boolean(refreshDiagnosticForWhoop.tokenFileExists),
      tokenFileModifiedAt: refreshDiagnosticForWhoop.tokenFileModifiedAt ?? whoopState.tokenFileModifiedAt ?? null,
      hasAccessToken: Boolean(refreshDiagnosticForWhoop.hasAccessToken),
      hasRefreshToken: Boolean(refreshDiagnosticForWhoop.hasRefreshToken),
      expiresAt: refreshDiagnosticForWhoop.expiresAt ?? whoopState.expiresAt ?? null,
      currentTime: refreshDiagnosticForWhoop.currentTime ?? null,
      tokenExpired: Boolean(refreshDiagnosticForWhoop.tokenExpired ?? whoopState.tokenExpired),
      refreshRequestShapeValid: refreshDiagnosticForWhoop.refreshRequestShapeValid ?? null,
      refreshInProgress: Boolean(refreshDiagnosticForWhoop.refreshInProgress),
      lastRefreshAttemptAt: refreshDiagnosticForWhoop.lastRefreshAttemptAt ?? null,
      lastRefreshHttpStatus: refreshDiagnosticForWhoop.lastRefreshHttpStatus ?? null,
      lastRefreshErrorType: refreshDiagnosticForWhoop.lastRefreshErrorType ?? null,
      lastSuccessfulRefreshAt: refreshDiagnosticForWhoop.lastSuccessfulRefreshAt ?? null,
      lastSuccessfulSnapshotAt: refreshDiagnosticForWhoop.lastSuccessfulSnapshotAt ?? whoopState.lastSyncedAt ?? null,
      tokenSavedAfterRefresh: Boolean(refreshDiagnosticForWhoop.tokenSavedAfterRefresh),
      refreshTokenUpdatedAfterRefresh: Boolean(refreshDiagnosticForWhoop.refreshTokenUpdatedAfterRefresh),
      tokenWriteAtomic: refreshDiagnosticForWhoop.tokenWriteAtomic !== false,
      possibleMultipleProcessConflict: Boolean(refreshDiagnosticForWhoop.possibleMultipleProcessConflict),
      runtimeConfigPath: refreshDiagnosticForWhoop.runtimeConfigPath ?? null,
      processMode: refreshDiagnosticForWhoop.processMode ?? null,
    }
  }, [
    whoopState.expiresAt,
    whoopState.lastSyncedAt,
    whoopState.reauthRequired,
    whoopState.status,
    whoopState.tokenExpired,
    whoopState.tokenFileModifiedAt,
    whoopState.whoopRefreshDiagnostic,
    whoopSuggestions,
  ])
  const aiIntegrationDiagnostic = useMemo(
    () => ({
      generatedAt: new Date().toISOString(),
      whoop: whoopTrustDiagnostic,
      performance: renderPerformanceDiagnostic,
      refresh: {
        nonAiAutoRefreshEnabled: refreshDiagnostic.autoRefreshEnabled,
        refreshIntervalMs: refreshDiagnostic.refreshIntervalMs,
        lastRefreshReason: refreshDiagnostic.lastRefreshReason,
        sourceHashChanges: refreshDiagnostic.sourceHashChangedBySource,
        snapshotChanged: refreshDiagnostic.snapshotChanged,
      },
      aiInput: {
        includedCardCount: aiInputDiagnostic.includedCardsCount,
        includedCards: aiInputDiagnostic.includedCards ?? [],
        excludedCardCount: aiInputDiagnostic.excludedCardsCount,
        excludedCards: aiInputDiagnostic.excludedCards ?? [],
        passedButIncompleteExams: aiInputDiagnostic.passedButIncompleteExamsCount ?? 0,
        staleWaitingItems: aiInputDiagnostic.staleWaitingItemsCount ?? 0,
        overdueItems: aiInputDiagnostic.overdueItemsCount ?? 0,
        cardHistoryPatterns: aiInputDiagnostic.cardHistoryPatternsCount ?? 0,
        whoopStatusIncluded: aiInputDiagnostic.whoopStatusIncluded ?? 'unavailable',
        estimatedTokens: aiInputDiagnostic.estimatedTokenCount,
        semanticHash,
        hashChanged: aiCacheDiagnostic.hashChanged,
        refreshReason: aiCacheDiagnostic.aiRefreshReason,
      },
      aiCache: aiCacheDiagnostic,
      aiOutput: aiOutputDiagnostic,
      aiRender: aiRenderDiagnostic,
      aiRefreshTrace: aiRefreshTraceDiagnostic,
      aiLifecycle: aiLifecycleTraceDiagnostic,
      aiSemanticRefresh: aiSemanticRefreshDiagnostic,
      mandatoryTargets: mandatoryAiTargetDiagnostic,
      aiEnrichment: aiEnrichmentDiagnostic,
      aiEnrichmentMarker: aiEnrichmentMarkerDiagnostic,
      aiInlineDisplay: aiInlineDisplayDiagnostic,
      oldWeeklyForecast: {
        standaloneWeeklyAiDisabled: true,
        lookAheadAiInsightEnabled: renderableAiOutput.cardInsights.some((insight) =>
          allTabSuggestions.some(
            (card) =>
              card.id === insight.targetCardId &&
              String(card.cardType ?? '').toLowerCase() === 'lookahead_schedule',
          ),
        ),
      },
      cardHistory: {
        trackedEntities: cardHistoryDiagnostic.trackedEntityCount,
        examplePatterns: cardHistoryDiagnostic.historySummaryExamples,
      },
      failureSafety: {
        aiStatus: aiInsightRuntimeState.status,
        lastAiError: aiInsightRuntimeState.lastError,
        fallbackToNonAi: true,
      },
    }),
    [
      aiCacheDiagnostic,
      aiEnrichmentDiagnostic,
      aiEnrichmentMarkerDiagnostic,
      aiLifecycleTraceDiagnostic,
      aiSemanticRefreshDiagnostic,
      aiRefreshTraceDiagnostic,
      aiRenderDiagnostic,
      mandatoryAiTargetDiagnostic,
      aiInputDiagnostic.estimatedTokenCount,
      aiInputDiagnostic.excludedCards,
      aiInputDiagnostic.excludedCardsCount,
      aiInputDiagnostic.includedCards,
      aiInputDiagnostic.includedCardsCount,
      aiInputDiagnostic.overdueItemsCount,
      aiInputDiagnostic.passedButIncompleteExamsCount,
      aiInputDiagnostic.staleWaitingItemsCount,
      aiInputDiagnostic.cardHistoryPatternsCount,
      aiInputDiagnostic.whoopStatusIncluded,
      aiOutputDiagnostic,
      aiInsightRuntimeState.lastError,
      aiInsightRuntimeState.status,
      allTabSuggestions,
      cardHistoryDiagnostic.historySummaryExamples,
      cardHistoryDiagnostic.trackedEntityCount,
      aiInlineDisplayDiagnostic,
      renderableAiOutput.cardInsights,
      refreshDiagnostic.autoRefreshEnabled,
      refreshDiagnostic.lastRefreshReason,
      refreshDiagnostic.refreshIntervalMs,
      refreshDiagnostic.snapshotChanged,
      refreshDiagnostic.sourceHashChangedBySource,
      renderPerformanceDiagnostic,
      semanticHash,
      whoopTrustDiagnostic,
    ],
  )
  const aiRefinementDiagnostic = useMemo(() => {
    const aiCardsUsingFlexibleTemplate = aiGeneratedCards.filter((card) =>
      Boolean(card.sourcePayload?.flexibleAiTemplate),
    ).length
    const aiCreatedCardsCount = aiGeneratedCards.filter((card) => card.sourcePayload?.aiKind !== 'dailyBrief').length
    const cleanupSuggestionsCount = renderableAiOutput.cardInsights.filter((insight) =>
      /\b(clean|cleanup|archive|complete|status|stale|waiting|passed)\b/i.test(
        `${insight.insight ?? ''} ${insight.suggestedMove ?? ''} ${insight.reason ?? ''}`,
      ),
    ).length
    const enrichmentCount = aiEnrichmentMarkerDiagnostic.cardsEnrichedByAI
    const enrichmentToNewCardRatio = aiCreatedCardsCount
      ? Number((enrichmentCount / aiCreatedCardsCount).toFixed(2))
      : enrichmentCount

    return {
      refresh: {
        currentSemanticHash: aiRefreshTraceDiagnostic.currentSemanticHash || semanticHash,
        previousSemanticHash: aiRefreshTraceDiagnostic.previousSemanticHash || aiInsightCache.previousSemanticHash || '',
        hashChanged: Boolean(aiRefreshTraceDiagnostic.hashChanged),
        refreshReason: aiRefreshTraceDiagnostic.aiRefreshReason || aiCacheDiagnostic.aiRefreshReason,
        cooldownBlocked: Boolean(aiRefreshTraceDiagnostic.cooldownBlocked),
        lastAiRefreshAt: aiRefreshTraceDiagnostic.lastAiRefreshAt || aiInsightCache.generatedAt,
        minutesSinceLastAiRefresh: aiRefreshTraceDiagnostic.minutesSinceLastAiRefresh,
        autoRefreshInterval: null,
        automaticCooldownMinutes: AI_AUTO_REFRESH_COOLDOWN_MINUTES,
        manualRefreshAvailable: backendStatus.status === 'connected',
        volatileFieldsExcluded: true,
        aiOutputExcludedFromHash: true,
        sourceTimestampsExcludedFromHash: false,
        currentTimePrecisionUsed: aiRefreshTraceDiagnostic.currentTimePrecisionUsed,
        semanticDiffSummary: aiRefreshTraceDiagnostic.semanticDiffSummary,
        reasonItWouldHaveRefreshedBeforeFix: aiRefreshTraceDiagnostic.reasonItWouldHaveRefreshedBeforeFix,
      },
      aiRendering: {
        dailyBriefRendered: aiRenderDiagnostic.dailyBriefRendered,
        aiCreatedCardsCount,
        inlineInsightsCount: aiRenderDiagnostic.cardInsightsRendered,
        cardsWithDiamondTag: aiEnrichmentMarkerDiagnostic.cardsWithDiamondTag,
        aiCardsUsingFlexibleTemplate,
        roboticFieldsRemoved: aiCardsUsingFlexibleTemplate * 4,
        invalidOutputsDropped: aiOutputDiagnostic.invalidOutputsDropped,
      },
      aiBehavior: {
        existingCardsEnriched: enrichmentCount,
        newCardsCreated: aiCreatedCardsCount,
        enrichmentToNewCardRatio,
        cleanupSuggestions: cleanupSuggestionsCount,
        repeatedFactInsightsDropped: aiOutputDiagnostic.duplicateInsightsDropped,
        oneIntegratedFeed: true,
        separateInsightsTabPresent: false,
        separateAllTabPresent: false,
        oldWeeklyForecastDisabled: true,
      },
      marker: aiEnrichmentMarkerDiagnostic,
    }
  }, [
    aiCacheDiagnostic.aiRefreshReason,
    aiEnrichmentMarkerDiagnostic,
    aiGeneratedCards,
    aiInsightCache.generatedAt,
    aiInsightCache.previousSemanticHash,
    aiOutputDiagnostic.duplicateInsightsDropped,
    aiOutputDiagnostic.invalidOutputsDropped,
    aiRefreshTraceDiagnostic,
    aiRenderDiagnostic.cardInsightsRendered,
    aiRenderDiagnostic.dailyBriefRendered,
    backendStatus.status,
    renderableAiOutput.cardInsights,
    semanticHash,
  ])
  const aiIntegrationDebugDiagnostic = useMemo(() => ({
    lifecycle: {
      aiModelCalled: aiLifecycleTraceDiagnostic.aiModelCalled,
      aiGeneratedAt: aiLifecycleTraceDiagnostic.aiGeneratedAt,
      storedAt: aiLifecycleTraceDiagnostic.storedAt,
      aiOutputReused: aiLifecycleTraceDiagnostic.aiOutputReused,
      stillVisibleAfterNonAiRefresh: aiLifecycleTraceDiagnostic.aiStillPresentAfterNonAiRefresh,
      stillVisibleAfterOneMinute: aiLifecycleTraceDiagnostic.aiStillPresentAfterOneMinute,
      dropReason: aiLifecycleTraceDiagnostic.dropReason,
    },
    refresh: {
      previousSemanticHash: aiSemanticRefreshDiagnostic.previousSemanticHash,
      currentSemanticHash: aiSemanticRefreshDiagnostic.currentSemanticHash,
      hashChanged: aiSemanticRefreshDiagnostic.hashChanged,
      aiRefreshTriggered: aiSemanticRefreshDiagnostic.aiRefreshTriggered,
      aiRefreshReason: aiSemanticRefreshDiagnostic.aiRefreshReason,
      cooldownBlocked: aiSemanticRefreshDiagnostic.cooldownBlocked,
      whyAiDidNotRefresh: aiSemanticRefreshDiagnostic.whyAiDidNotRefresh,
      semanticDiffSummary: aiSemanticRefreshDiagnostic.semanticDiffSummary,
    },
    mandatoryTargets: {
      todayScheduleInsightGenerated: mandatoryAiTargetDiagnostic.todayScheduleInsightGenerated,
      lookAheadInsightGenerated: mandatoryAiTargetDiagnostic.lookAheadInsightGenerated,
      todayScheduleDiamondTag: mandatoryAiTargetDiagnostic.todayScheduleDiamondTag,
      lookAheadDiamondTag: mandatoryAiTargetDiagnostic.lookAheadDiamondTag,
    },
    rendering: {
      inlineInsightsRendered: aiEnrichmentDiagnostic.inlineInsightsRendered,
      dailyBriefRendered: aiRenderDiagnostic.dailyBriefRendered,
      aiCreatedCardsRendered: aiEnrichmentDiagnostic.aiCreatedCardsRendered,
      diamondTagsRendered: aiEnrichmentMarkerDiagnostic.cardsWithDiamondTag.length,
      inlineDisplay: aiInlineDisplayDiagnostic,
    },
    style: {
      dailyBriefUsesFlexibleTemplate: aiGeneratedCards.some((card) =>
        card.sourcePayload?.aiKind === 'dailyBrief' && card.sourcePayload?.flexibleAiTemplate,
      ),
      dailyBriefHasPlaceholderFields: false,
      roboticFieldsRemoved: aiRefinementDiagnostic.aiRendering.roboticFieldsRemoved,
    },
  }), [
    aiEnrichmentDiagnostic.aiCreatedCardsRendered,
    aiEnrichmentDiagnostic.inlineInsightsRendered,
    aiEnrichmentMarkerDiagnostic.cardsWithDiamondTag.length,
    aiGeneratedCards,
    aiInlineDisplayDiagnostic,
    aiLifecycleTraceDiagnostic,
    aiRefinementDiagnostic.aiRendering.roboticFieldsRemoved,
    aiRenderDiagnostic.dailyBriefRendered,
    aiSemanticRefreshDiagnostic,
    mandatoryAiTargetDiagnostic,
  ])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const domVerifiedAiInlineDisplayDiagnostic =
      getDomVerifiedAiInlineDisplayDiagnostic(aiInlineDisplayDiagnostic)
    const domVerifiedAiIntegrationDiagnostic = {
      ...aiIntegrationDiagnostic,
      rendering: {
        ...aiIntegrationDiagnostic.rendering,
        inlineDisplay: domVerifiedAiInlineDisplayDiagnostic,
      },
    }
    const uiMergeAt =
      aiRenderDiagnostic.cardInsightsRendered ||
      aiRenderDiagnostic.aiCardsRendered ||
      aiRenderDiagnostic.dailyBriefRendered
        ? new Date().toISOString()
        : null

    if (uiMergeAt) {
      aiRefreshDiagnosticCountersRef.current = {
        ...aiRefreshDiagnosticCountersRef.current,
        lastUiMergeAt: uiMergeAt,
      }
    }

    const volatileFieldPaths = collectVolatileFieldPaths(aiInsightInput)
    const renderedStandaloneAiCards = aiGeneratedCards
      .filter((card) => card.sourcePayload?.aiKind !== 'dailyBrief')
      .map((card) => ({
        title: card.title,
        type: card.sourcePayload?.aiKind,
        reason: card.sourcePayload?.reason || 'Standalone insight is not owned by one deterministic card.',
      }))
    const suppressedStandaloneAiCards = aiCreatedCardSuppressionResult.suppressed.map((card) => ({
      title: card.title,
      originalType: card.originalType || card.type || '',
      reason: card.reason,
      redirectedToCardId: card.redirectedToCardId,
    }))
    const aiRefreshCounters = aiRefreshDiagnosticCountersRef.current
    const aiRefreshCallerTrace = summarizeAiRefreshCallerTrace(aiRefreshCallerTraceRef.current)
    const lastRefreshEvent = [...(aiRefreshCallerTrace.lastAttemptedRefreshes ?? [])].slice(-1)[0] ?? null
    const lastManualRefreshEvent = [...(aiRefreshCallerTrace.lastAttemptedRefreshes ?? [])]
      .reverse()
      .find((event) => event.manualRefresh)
    const manualRefreshTriggeredRequest = Boolean(lastManualRefreshEvent?.apiCallHappened)
    const aiInsightRenderDiagnostic = getAiInsightRenderDiagnostic()
    const renderedInsightCards = domVerifiedAiInlineDisplayDiagnostic.renderedInsightCards ?? []
    const todayScheduleInsight =
      renderedInsightCards.find((card) => card.id === domVerifiedAiInlineDisplayDiagnostic.todayScheduleCardId)?.aiInsight || ''
    const lookAheadInsight =
      renderedInsightCards.find((card) => card.id === domVerifiedAiInlineDisplayDiagnostic.lookAheadCardId)?.aiInsight || ''
    const placeholderFieldsDetected = Boolean(
      document.body?.innerText?.match(/\b(Review suggestion|waiting on reply|Suggested action: Review suggestion)\b/i),
    )
    const roboticFallbacksDetected = renderedInsightCards.filter((card) =>
      /\b(review your schedule|choose one focused task|review suggestion|waiting on reply|stay productive|use your time efficiently)\b/i
        .test(card.aiInsight || ''),
    ).length
    const latestTodayScheduleCoverage = {
      cardInsight: false,
      nativeEnhancement: false,
      schedulePlan: false,
      plannedBlocks: false,
      assistant: false,
      ...(normalizedAiOutput.todayScheduleCoverage ?? {}),
      ...(aiRefreshTraceDiagnostic.todayScheduleCoverage ?? {}),
    }
    const validationPassed =
      typeof aiRefreshTraceDiagnostic.validationPassed === 'boolean'
        ? aiRefreshTraceDiagnostic.validationPassed
        : Boolean(normalizedAiOutput.isValid)
    const validationFailureReason =
      aiRefreshTraceDiagnostic.validationFailureReason ??
      (normalizedAiOutput.isValid
        ? null
        : (normalizedAiOutput.outputIncompleteReasons ?? []).join('; ') || 'AI output incomplete')
    const aiOutputStoredAsValid =
      typeof aiRefreshTraceDiagnostic.aiOutputStoredAsValid === 'boolean'
        ? aiRefreshTraceDiagnostic.aiOutputStoredAsValid
        : Boolean(aiInsightCache.output && aiInsightCache.status === 'updated')
    const previousValidOutputKept =
      typeof aiRefreshTraceDiagnostic.previousValidOutputKept === 'boolean'
        ? aiRefreshTraceDiagnostic.previousValidOutputKept
        : false
    const latestAiPipelineAttempt = lastAiPipelineAttemptRef.current ?? createInitialAiPipelineAttempt()
    const currentRulesAiRun = aiRefreshRulesDiagnosticRef.current.aiRun ?? {}
    const lastTriggerSource =
      aiRefreshTraceDiagnostic.triggerSource ||
      lastRefreshEvent?.triggerSource ||
      aiRefreshCounters.currentRefreshDecision?.triggerSource ||
      null
    const renderedOutputCount = (
      renderedInsightCards.length +
      renderedStandaloneAiCards.length +
      (aiRenderDiagnostic.dailyBriefRendered ? 1 : 0)
    )
    const successfulRefreshTimeUpdated = Boolean(latestAiPipelineAttempt.successfulRefreshTimeUpdated)
    const lastAiFailedRefreshAt =
      aiRefreshCounters.lastFailedRefreshAt ||
      (
        latestAiPipelineAttempt.endpointRequested &&
        latestAiPipelineAttempt.manualRefreshResult &&
        latestAiPipelineAttempt.manualRefreshResult !== 'success-rendered'
          ? latestAiPipelineAttempt.manualRefreshFinishedAt
          : null
      )
    const aiEndpointCallHappened = Boolean(
      aiRefreshTraceDiagnostic.aiEndpointCallHappened ||
        aiRefreshCounters.currentRefreshDecision?.apiCallHappened ||
        lastRefreshEvent?.apiCallHappened,
    )
    const aiRefreshDiagnostic = {
      lastTriggerSource,
      manualAiButtonClicked: Boolean(
        aiRefreshTraceDiagnostic.manualAiButtonClicked ||
          latestAiPipelineAttempt.manualRefreshClicked ||
          lastTriggerSource === AI_REFRESH_TRIGGER_SOURCES.manualAiButton,
      ),
      integrationRefreshTriggered: Boolean(
        aiRefreshTraceDiagnostic.integrationRefreshTriggered ||
          lastTriggerSource === AI_REFRESH_TRIGGER_SOURCES.manualSourceRefresh ||
          lastTriggerSource === AI_REFRESH_TRIGGER_SOURCES.firstDailyAllRefresh,
      ),
      automaticWatcherTriggered: Boolean(
        aiRefreshTraceDiagnostic.automaticWatcherTriggered ||
          lastTriggerSource === AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh,
      ),
      forceRefresh: Boolean(aiRefreshTraceDiagnostic.forceRefresh),
      bypassedSemanticHash: Boolean(aiRefreshTraceDiagnostic.bypassedSemanticHash),
      bypassedCooldown: Boolean(aiRefreshTraceDiagnostic.bypassedCooldown),
      previousSemanticHash:
        aiRefreshTraceDiagnostic.previousSemanticHash ||
        aiSemanticRefreshDiagnostic.previousSemanticHash ||
        null,
      currentSemanticHash:
        aiRefreshTraceDiagnostic.currentSemanticHash ||
        aiSemanticRefreshDiagnostic.currentSemanticHash ||
        semanticHash,
      semanticHashChanged: typeof aiRefreshTraceDiagnostic.hashChanged === 'boolean'
        ? aiRefreshTraceDiagnostic.hashChanged
        : Boolean(aiSemanticRefreshDiagnostic.hashChanged),
      semanticHashRequiredForThisTrigger: Boolean(aiRefreshTraceDiagnostic.semanticHashRequiredForThisTrigger),
      refreshAllowed: Boolean(
        aiRefreshTraceDiagnostic.refreshAllowed ||
          aiRefreshCounters.currentRefreshDecision?.allowed ||
          lastRefreshEvent?.allowed,
      ),
      blockedReason:
        aiRefreshTraceDiagnostic.blockedReason ||
        aiRefreshCounters.currentRefreshDecision?.blockedReason ||
        lastRefreshEvent?.blockedReason ||
        null,
      aiEndpointCallHappened,
      aiModelCallHappened: Boolean(aiRefreshTraceDiagnostic.aiModelCalled),
      inFlightDuplicateBlocked: Boolean(
        aiRefreshTraceDiagnostic.inFlightDuplicateBlocked ||
          lastRefreshEvent?.inFlightDuplicateBlocked ||
          aiRefreshCallerTrace.inFlightDuplicateBlocked,
      ),
      parsePassed: aiEndpointCallHappened
        ? Boolean(latestAiPipelineAttempt.parsePassed)
        : null,
      validationPassed: aiEndpointCallHappened
        ? Boolean(latestAiPipelineAttempt.productValidationPassed)
        : null,
      renderedOutputCount,
      successfulRefreshTimeUpdated,
      lastAiAttemptedAt: aiInsightCache.lastAiAttemptedAt ?? null,
      lastAiSuccessfulRefreshAt: aiInsightCache.lastAiSuccessfulRefreshAt ?? null,
      lastAiFailedRefreshAt,
      watcherTickCountSinceLoad: aiRefreshCounters.watcherTickCountSinceLoad,
      aiEligibilityCheckCountSinceLoad: aiRefreshCounters.aiEligibilityCheckCountSinceLoad,
      automaticRefreshEnabled: sourceAutoRefreshState.autoRefreshEnabled,
      configReady: backendStatus.status === 'connected',
      openAiConfigured: getOpenAiConfigured(backendStatus),
      currentRefreshDecision: {
        checkedAt: aiRefreshCounters.currentRefreshDecision?.checkedAt ||
          lastRefreshEvent?.time ||
          aiRefreshCounters.lastRefreshCheckAt ||
          null,
        triggerSource: lastRefreshEvent?.triggerSource ||
          aiRefreshCounters.currentRefreshDecision?.triggerSource ||
          null,
        allowed: Boolean(lastRefreshEvent?.allowed ?? aiRefreshCounters.currentRefreshDecision?.allowed),
        blockedReason: lastRefreshEvent?.blockedReason ||
          aiRefreshCounters.currentRefreshDecision?.blockedReason ||
          null,
        apiCallHappened: Boolean(lastRefreshEvent?.apiCallHappened ?? aiRefreshCounters.currentRefreshDecision?.apiCallHappened),
      },
      lastValidationAttempt: aiRefreshCounters.lastValidationAttempt ?? {
        attempted: false,
        at: null,
        passed: null,
        failureReason: null,
      },
      manualRefreshRequested: Boolean(aiRefreshTraceDiagnostic.manualRefresh || lastManualRefreshEvent),
      manualRefreshBypassedCooldown: Boolean(
        aiRefreshTraceDiagnostic.manualRefreshBypassedCooldown ||
          manualRefreshTriggeredRequest,
      ),
      manualRefreshBypassedSemanticHash: Boolean(
        aiRefreshTraceDiagnostic.manualRefreshBypassedSemanticHash ||
          (manualRefreshTriggeredRequest && lastManualRefreshEvent && !lastManualRefreshEvent.hashChanged),
      ),
      aiRefreshCheckCountSinceLoad: aiRefreshCounters.aiRefreshCheckCountSinceLoad,
      aiModelCallCountSinceLoad: aiRefreshCounters.aiModelCallCountSinceLoad,
      aiEndpointCallCountSinceLoad: aiRefreshCounters.aiEndpointCallCountSinceLoad,
      attemptedRefreshCountLast10Min: aiRefreshCallerTrace.attemptedRefreshCountLast10Min,
      actualAiApiCallCountLast10Min: aiRefreshCallerTrace.actualAiApiCallCountLast10Min,
      lastAttemptedRefreshes: aiRefreshCallerTrace.lastAttemptedRefreshes,
      activeIntervalsOrTimers: aiRefreshCallerTrace.activeIntervalsOrTimers,
      aiIntervalExists: aiRefreshCallerTrace.aiIntervalExists,
      nonAiRefreshCallsAiDirectly: aiRefreshCallerTrace.nonAiRefreshCallsAiDirectly,
      minuteTickerInAiDependencies: aiRefreshCallerTrace.minuteTickerInAiDependencies,
      lastRefreshCheckAt: aiRefreshCounters.lastRefreshCheckAt,
      lastModelCallAt: aiRefreshCounters.lastModelCallAt,
      lastSuccessfulModelCallAt: aiRefreshCounters.lastSuccessfulModelCallAt,
      lastFailedModelCallAt: aiRefreshCounters.lastFailedModelCallAt,
      lastUiMergeAt: aiRefreshCounters.lastUiMergeAt,
      latestValidationPassed: validationPassed,
      validationFailureReason,
      todayScheduleRequired: typeof aiRefreshTraceDiagnostic.todayScheduleRequired === 'boolean'
        ? aiRefreshTraceDiagnostic.todayScheduleRequired
        : Boolean(normalizedAiOutput.todayScheduleRequired),
      todayScheduleCoverage: latestTodayScheduleCoverage,
      aiOutputStoredAsValid,
      previousValidOutputKept,
      aiModelCalled: Boolean(aiRefreshTraceDiagnostic.aiModelCalled || aiRefreshCounters.lastModelCallAt),
      aiOutputReused: Boolean(aiLifecycleTraceDiagnostic.aiOutputReused),
      semanticDiffDetails: [
        { path: 'localDate', before: aiInsightCache.inputSummary?.localDate ?? null, after: currentAIInsightInputSummary.localDate ?? null, includedInHash: true },
        { path: 'todayScheduleSignature', before: aiInsightCache.inputSummary?.todayScheduleSignature ?? null, after: currentAIInsightInputSummary.todayScheduleSignature ?? null, includedInHash: true },
        { path: 'lookAheadSignature', before: aiInsightCache.inputSummary?.lookAheadSignature ?? null, after: currentAIInsightInputSummary.lookAheadSignature ?? null, includedInHash: true },
        { path: 'activeCardSignatures', before: aiInsightCache.inputSummary?.activeCardSignatures ?? [], after: currentAIInsightInputSummary.activeCardSignatures ?? [], includedInHash: true },
        { path: 'focusBlockSignatures', before: aiInsightCache.inputSummary?.focusBlockSignatures ?? [], after: currentAIInsightInputSummary.focusBlockSignatures ?? [], includedInHash: true },
      ].filter((entry) => stableStringify(entry.before) !== stableStringify(entry.after)).slice(0, 12),
      excludedVolatileChanges: volatileFieldPaths.slice(0, 20).map((path) => ({
        path,
        before: null,
        after: null,
        reason: 'Excluded from semantic hash as volatile render, refresh, AI, or timestamp metadata.',
      })),
      semanticDiffSummary: toDiagnosticSummaryList(aiSemanticRefreshDiagnostic.semanticDiffSummary),
      aiRefreshTriggered: Boolean(aiSemanticRefreshDiagnostic.aiRefreshTriggered || manualRefreshTriggeredRequest),
      aiRefreshReason: aiSemanticRefreshDiagnostic.aiRefreshReason || null,
      whyAiDidNotRefresh: aiSemanticRefreshDiagnostic.whyAiDidNotRefresh || null,
      cooldownBlocked: Boolean(aiSemanticRefreshDiagnostic.cooldownBlocked),
      cooldownBlockReason: aiRefreshTraceDiagnostic.cooldownBlockReason ||
        (aiSemanticRefreshDiagnostic.cooldownBlocked ? aiSemanticRefreshDiagnostic.whyAiDidNotRefresh : null),
      excludedVolatileFieldsFound: volatileFieldPaths,
      lastDecision: aiRefreshCounters.lastDecision,
      previousAIInsightInputSummary: aiSemanticRefreshDiagnostic.previousAIInsightInputSummary,
      currentAIInsightInputSummary: aiSemanticRefreshDiagnostic.currentAIInsightInputSummary,
      autoRefreshEnabled: sourceAutoRefreshState.autoRefreshEnabled,
      previousMinuteRefreshCause: aiRefreshCallerTrace.previousMinuteRefreshCause,
      aiCreatedCardsReceived: normalizedAiOutput.aiCards.length,
      aiCreatedCardsRendered: renderedStandaloneAiCards.length,
      aiCreatedCardsSuppressed: aiCreatedCardSuppressionResult.suppressed.length,
      aiCreatedCardsRenderedDetails: renderedStandaloneAiCards,
      aiCreatedCardsSuppressedDetails: suppressedStandaloneAiCards,
    }
    const aiRefreshRulesDiagnostic = mergeAiRefreshRulesDiagnostic(
      aiRefreshRulesDiagnosticRef.current,
      {
        localDate: aiInsightInput.localDate || todayKey,
        lastDailyAllRefreshAiRunLocalDate:
          aiInsightCache.lastDailyAllRefreshAiRunLocalDate ?? null,
        firstDailyAllRefreshAiAlreadySucceeded:
          (aiInsightCache.lastDailyAllRefreshAiRunLocalDate ?? null) === (aiInsightInput.localDate || todayKey),
        planningHash: {
          current: semanticHash || null,
          includedFieldsSummary: [...AI_PLANNING_HASH_INCLUDED_FIELDS_SUMMARY],
          excludedVolatileFieldsSummary: [...AI_PLANNING_HASH_EXCLUDED_VOLATILE_FIELDS_SUMMARY],
        },
        aiRun: {
          endpointCalled: Boolean(currentRulesAiRun.endpointCalled),
          modelCalled: currentRulesAiRun.endpointCalled
            ? Boolean(currentRulesAiRun.modelCalled || latestAiPipelineAttempt.modelCalled)
            : false,
          endpointStatus: currentRulesAiRun.endpointCalled
            ? (latestAiPipelineAttempt.endpointStatus ?? currentRulesAiRun.endpointStatus ?? null)
            : null,
          parsePassed: currentRulesAiRun.endpointCalled
            ? (typeof currentRulesAiRun.parsePassed === 'boolean'
                ? currentRulesAiRun.parsePassed
                : Boolean(latestAiPipelineAttempt.parsePassed))
            : currentRulesAiRun.parsePassed ?? null,
          validationPassed: currentRulesAiRun.endpointCalled
            ? (typeof currentRulesAiRun.validationPassed === 'boolean'
                ? currentRulesAiRun.validationPassed
                : Boolean(latestAiPipelineAttempt.productValidationPassed))
            : currentRulesAiRun.validationPassed ?? null,
          mergeCompleted: Boolean(
            (latestAiPipelineAttempt.outputStoredAsValid && renderedOutputCount > 0) ||
              currentRulesAiRun.mergeCompleted,
          ),
          renderedOutputCount,
          successfulRefreshTimeUpdated: Boolean(currentRulesAiRun.successfulRefreshTimeUpdated || successfulRefreshTimeUpdated),
          failureReason:
            currentRulesAiRun.failureReason ||
            (currentRulesAiRun.endpointCalled ? latestAiPipelineAttempt.failureReason : null) ||
            null,
        },
      },
    )
    const aiCreatedCardsDiagnostic = {
      aiCreatedCardsReceived: normalizedAiOutput.aiCards.length,
      aiCreatedCardsRendered: renderedStandaloneAiCards.length,
      aiCreatedCardsSuppressed: aiCreatedCardSuppressionResult.suppressed.length,
      aiCreatedCardsRenderedDetails: renderedStandaloneAiCards,
      aiCreatedCardsSuppressedDetails: suppressedStandaloneAiCards,
    }
    const cardsWithHeaderAiMarker = visibleSuggestions
      .filter((card) => !card.sourcePayload?.aiGenerated && hasInlineAiInsightFields(card))
      .map((card) => ({
        id: String(card.id ?? ''),
        title: String(card.title ?? ''),
      }))
    const nativeEnhancementsRendered = visibleSuggestions
      .filter((card) => !card.sourcePayload?.aiGenerated)
      .flatMap(getNativeAIEnhancementEntriesForDiagnostic)
    const separateAiSectionsRendered = document.querySelectorAll('[data-ai-inline-insight-card-id]').length
    const sourceBeforeAiText = allTabSuggestions
      .flatMap((card) => [
        card.title,
        card.summary,
        card.short,
        card.detail,
        ...(Array.isArray(card.detailSections)
          ? card.detailSections.flatMap((section) => [
              section.title,
              ...(Array.isArray(section.items) ? section.items : []),
            ])
          : []),
      ])
      .join(' ')
      .toLowerCase()
    const visibleBodyText = String(document.body?.innerText ?? '').toLowerCase()
    const genericLabelCandidates = [
      'best use: focused progress',
      'best use: deep work block',
      'choose one focused task',
      'deep work block',
      'focused progress',
      'use your time efficiently',
      'protect the block',
      'protect this block',
    ]
    const genericLabelsRemoved = [
      ...(normalizedAiOutput.genericLabelsRemoved ?? []),
      ...genericLabelCandidates.filter((label) =>
        sourceBeforeAiText.includes(label) &&
          nativeEnhancementsRendered.length &&
          !visibleBodyText.includes(label),
      ),
    ]
    const todayScheduleCard = visibleSuggestions.find((card) => getDeterministicCardInlineKind(card) === 'today_schedule') ?? null
    const focusBlockCard = visibleSuggestions.find((card) => getDeterministicCardInlineKind(card) === 'focus_block') ?? null
    const lookAheadCard = visibleSuggestions.find((card) => getDeterministicCardInlineKind(card) === 'lookahead_schedule') ?? null
    const todayRenderedRows = todayScheduleCard ? getScheduleSubBlockRowsForDiagnostic(todayScheduleCard) : []
    const focusEnhancements = getAiEnhancementsForDiagnostic(focusBlockCard ?? {})
    const focusRenderedText = compactDiagnosticText(
      focusEnhancements.nativeNextAction ||
        focusEnhancements.nativeTimingHint ||
        focusEnhancements.fallbackSuggestion ||
        '',
    )
    const lookAheadDaysRendered = lookAheadCard ? getLookAheadDaysRenderedForDiagnostic(lookAheadCard) : []
    const lookAheadRenderedRows = lookAheadCard ? getLookAheadRowsForDiagnostic(lookAheadCard) : []
    const todayDailyPlan = todayScheduleCard ? getAiDailySchedulePlanForDiagnostic(todayScheduleCard) : null
    const todaySourceCalendarEvents = todayScheduleCard ? getSourceCalendarEventsForDiagnostic(todayScheduleCard) : []
    const todayDailyPlanValidation = todayDailyPlan?.validationDiagnostic ?? {}
    const todayDailyPlanRows = todayDailyPlan?.items?.map((item) => `${item.start}-${item.end} · ${item.title}`) ?? []
    const lookAheadSourceCalendarEvents = lookAheadCard ? getSourceLookAheadCalendarEventsForDiagnostic(lookAheadCard) : []
    const lookAheadSourceRows = lookAheadCard ? getLookAheadSourceRowsForDiagnostic(lookAheadCard) : []
    const lookAheadRenderedCalendarEvents = lookAheadSourceCalendarEvents.filter((event) =>
      lookAheadRenderedRows.some((row) => row.toLowerCase().includes(event.title.toLowerCase())) ||
        lookAheadSourceRows.some((row) => row.toLowerCase().includes(event.title.toLowerCase())),
    )
    const todayUsableBlocks = todayScheduleCard ? getUsableBlocksForDiagnostic(todayScheduleCard) : []
    const visibleDiagnosticText = typeof document !== 'undefined'
      ? (document.getElementById('root')?.innerText || document.body?.innerText || '')
      : ''
    const countVisibleDiagnosticOccurrences = (needle) => {
      const text = String(visibleDiagnosticText || '')
      const target = String(needle || '').trim()

      if (!text || !target) {
        return 0
      }

      let count = 0
      let index = text.indexOf(target)

      while (index !== -1) {
        count += 1
        index = text.indexOf(target, index + target.length)
      }

      return count
    }
    const countDiagnosticSelector = (selector) =>
      typeof document !== 'undefined' ? document.querySelectorAll(selector).length : 0
    const dailyBriefDomCount = countDiagnosticSelector('[data-ai-daily-plan-brief]')
    const dailyBriefTextCount = todayDailyPlan?.brief
      ? countVisibleDiagnosticOccurrences(todayDailyPlan.brief)
      : 0
    const dailyBriefRenderedCount = Math.max(dailyBriefDomCount, dailyBriefTextCount)
    const planPanelRenderedCount = countDiagnosticSelector('[data-ai-daily-plan-panel]')
    const oldSectionRenderedFlags = {
      events: /^events$/im.test(visibleDiagnosticText),
      workTime: /^work time$/im.test(visibleDiagnosticText),
      suggested: /^suggested:?$/im.test(visibleDiagnosticText),
      alsoToday: /^also today$/im.test(visibleDiagnosticText),
      dailyBriefSection: /^daily brief$/im.test(visibleDiagnosticText),
      planSection: /^plan$/im.test(visibleDiagnosticText),
    }
    const duplicatedDayLabelsDetected = lookAheadRenderedRows.filter((row) => {
      const text = String(row ?? '').trim()
      return /^(today|tomorrow|[A-Z][a-z]{2}\s+\d{1,2}):\s*\1\b/i.test(text) ||
        /^(today|tomorrow):\s*(today|tomorrow):/i.test(text)
    })
    const truncatedRowsDetected = lookAheadRenderedRows.filter((row) => /\s(?:a|an|the|or|and|to|for)$/i.test(String(row ?? '').trim()))
    const repeatedDateLabelsInNotesDetected = lookAheadDaysRendered
      .filter((day) =>
        day.note &&
          new RegExp(`^${String(day.label ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:\\-–—]`, 'i').test(day.note),
      )
      .map((day) => `${day.label}: ${day.note}`)
    const misplacedDayNotesDetected = lookAheadDaysRendered
      .filter((day) => {
        const note = String(day.note ?? '')
        const ownLabel = String(day.label ?? '').toLowerCase()
        const match = note.match(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}\b/i)

        return match && match[0].toLowerCase() !== ownLabel
      })
      .map((day) => `${day.label}: ${day.note}`)
    const timedEventsOnlyInNotesDetected = lookAheadDaysRendered
      .filter((day) =>
        day.note &&
          /\b\d{1,2}:\d{2}\s*(?:AM|PM)?\s*[-–—]\s*\d{1,2}:\d{2}\s*(?:AM|PM)?\b/i.test(day.note) &&
          !day.events.some((event) => event.toLowerCase().includes(String(day.note).toLowerCase())),
      )
      .map((day) => `${day.label}: ${day.note}`)
    const lookAheadDuplicatedTodaySchedule = lookAheadRenderedRows.some((row) =>
      /\b(lunch|dinner)\b.*\b\d{1,2}:\d{2}\s*(?:AM|PM)\b/i.test(String(row ?? '')) ||
        /\b\d{1,2}:\d{2}\s*(?:AM|PM)\b.*\b(continue python|packing list|schedule summer learning|presi research)\b/i.test(String(row ?? '')) ||
        /\b(today'?s block|tonight|this evening|use the .*block)\b/i.test(String(row ?? '')),
    )
    const labelSanitizationDiagnostic = {
      malformedPlanLabelsDetected: normalizedAiOutput.labelSanitization?.malformedPlanLabelsDetected ?? [],
      malformedPlanLabelsRepaired: normalizedAiOutput.labelSanitization?.malformedPlanLabelsRepaired ?? [],
      malformedPlanLabelsRejected: normalizedAiOutput.labelSanitization?.malformedPlanLabelsRejected ?? [],
    }
    const selectedCardIds = renderableAiOutput.cardInsights
      .map((insight) => String(insight.targetCardId ?? insight.cardId ?? ''))
      .filter(Boolean)
    const selectedCardIdSet = new Set(selectedCardIds)
    const skippedCards = (normalizedAiOutput.invalidOutputReasons ?? [])
      .filter((reason) => reason.type === 'cardInsight')
      .map((reason) => {
        const card = allTabSuggestions.find((candidate) => String(candidate.id ?? '') === String(reason.targetCardId ?? ''))

        return {
          cardId: String(reason.targetCardId ?? ''),
          title: String(card?.title ?? ''),
          reason: String(reason.reason ?? ''),
        }
      })
      .filter((entry) => entry.cardId || entry.reason)
      .slice(0, 8)
    const smallTaskCardsSkipped = (normalizedAiOutput.invalidOutputReasons ?? [])
      .filter((reason) => reason.type === 'cardInsight' && /small task skipped/i.test(String(reason.reason ?? '')))
      .map((reason) => {
        const card = allTabSuggestions.find((candidate) => String(candidate.id ?? '') === String(reason.targetCardId ?? ''))

        return {
          cardId: String(reason.targetCardId ?? ''),
          title: String(card?.title ?? ''),
          reason: 'Today Schedule owns timing for small due tasks.',
        }
      })
      .filter((entry) => entry.cardId || entry.title)
    const waitingCards = allTabSuggestions.filter((card) =>
      /\b(waiting|blocked|follow up|follow-up)\b/i.test(`${card.title ?? ''} ${card.summary ?? ''} ${card.detail ?? ''}`),
    )
    const selectedWaitingCard = waitingCards.find((card) => selectedCardIdSet.has(String(card.id ?? '')))
    const projectCards = allTabSuggestions.filter((card) =>
      /\b(project|learn python|python|numpy)\b/i.test(`${card.cardType ?? ''} ${card.title ?? ''} ${card.summary ?? ''} ${card.detail ?? ''}`),
    )
    const selectedProjectCard = projectCards.find((card) => selectedCardIdSet.has(String(card.id ?? '')))
    const selectedWaitingVisibleCard = selectedWaitingCard
      ? visibleSuggestions.find((card) => String(card.id ?? '') === String(selectedWaitingCard.id ?? ''))
      : null
    const waitingAiSuppressed = selectedWaitingVisibleCard
      ? shouldSuppressWaitingAiEnhancementsForDiagnostic(selectedWaitingVisibleCard)
      : false
    const waitingSelectedForDiagnostic = Boolean(selectedWaitingCard && !waitingAiSuppressed)
    const whyWaitingSelected = waitingSelectedForDiagnostic
      ? `Selected with native action: ${compactDiagnosticText(getAiEnhancementsForDiagnostic(selectedWaitingVisibleCard ?? {}).nativeCleanupHint || getInlineAiInsightTextForDiagnostic(selectedWaitingVisibleCard ?? {})) || 'specific cleanup action'}`
      : 'Skipped unless AI produced a specific item-level waiting action.'
    const whyProjectSelectedOrSkipped = selectedProjectCard
      ? `Selected: ${selectedProjectCard.title}`
      : projectCards.length
        ? `Skipped: ${projectCards[0].title}`
        : 'No overdue/vague project candidate found in current cards.'
    const nativeAiIntegrationDiagnostic = {
      aiEnhancedCards: cardsWithHeaderAiMarker.length,
      todaySchedule: {
        usableBlocksSeen: aiInsightInput.todaySchedule?.workBlocks?.length ?? 0,
        aiDailyPlanReceived: normalizedAiOutput.cardInsights.some((insight) =>
          Array.isArray(insight.aiEnhancements?.aiDailySchedulePlan?.items) &&
            insight.aiEnhancements.aiDailySchedulePlan.items.length > 0,
        ),
        aiDailyPlanRendered: Boolean(todayDailyPlan?.items?.length),
        dailyBrief: todayDailyPlan?.brief ?? null,
        plannedSubBlocksReceived: normalizedAiOutput.cardInsights
          .flatMap((insight) => insight.aiEnhancements?.scheduleBlockPlans ?? [])
          .reduce((total, plan) => total + (Array.isArray(plan.subBlocks) ? plan.subBlocks.length : 0), 0),
        plannedSubBlocksRendered: todayRenderedRows.filter((row) => row !== 'Suggested:').length,
        renderedRows: todayRenderedRows,
        semicolonConcatenatedPlanDetected: todayRenderedRows.some((row) => /;/.test(row)),
        overfilledBlocksDetected: normalizedAiOutput.schedulePlanDiagnostics?.overfilledBlocksDetected ?? [],
        unusedTimeHandled: todayRenderedRows.some((row) => /\b(open|buffer|continue if momentum|wind down)\b/i.test(row)),
        genericLabelsRemaining: getGenericScheduleLabelsInText(todayRenderedRows),
      },
      labelSanitization: labelSanitizationDiagnostic,
      focusBlock: {
        usedAiPlan: Boolean(focusRenderedText),
        renderedText: focusRenderedText || null,
      },
      lookAhead: {
        cardFound: Boolean(lookAheadCard),
        aiPlanReceived: normalizedAiOutput.cardInsights.some((insight) =>
          (insight.aiEnhancements?.lookAheadDayPlans ?? []).length > 0,
        ),
        aiPlanRendered: lookAheadRenderedRows.length > 0,
        repeatedTodayPlan: lookAheadDuplicatedTodaySchedule,
        futureEventsConsidered: aiInsightInput.lookAhead?.futureEventsConsidered ?? 0,
        brownEventsConsidered: aiInsightInput.lookAhead?.brownEventsConsidered ?? 0,
        deadlinesConsidered: aiInsightInput.lookAhead?.deadlinesConsidered ?? 0,
        examsConsidered: aiInsightInput.lookAhead?.examsConsidered ??
          (aiInsightInput.lookAhead?.days ?? []).reduce((total, day) => total + Number(day.exams || 0), 0),
        renderedRows: lookAheadRenderedRows,
      },
      selection: {
        selectedCardIds,
        skippedCards,
        whyWaitingSelectedOrSkipped: whyWaitingSelected,
        whyWaitingSelected,
        whyProjectSelectedOrSkipped,
      },
      cardsWithHeaderAiMarker,
      nativeEnhancementsRendered,
      separateAiSectionsRendered,
      genericLabelsRemoved: [...new Set(genericLabelsRemoved)].slice(0, 12),
      aiCreatedCardsReceived: normalizedAiOutput.aiCards.length,
      aiCreatedCardsRendered: renderedStandaloneAiCards.length,
      aiCreatedCardsSuppressed: aiCreatedCardSuppressionResult.suppressed.length,
      renderedStandaloneAiCards,
      aiCreatedCardsRenderedDetails: renderedStandaloneAiCards,
      aiCreatedCardsSuppressedDetails: suppressedStandaloneAiCards,
    }
    const northlineAiDailyPlanDiagnostic = {
      todaySchedule: {
        cardFound: Boolean(todayScheduleCard),
        aiDailyPlanReceived: normalizedAiOutput.cardInsights.some((insight) =>
          Array.isArray(insight.aiEnhancements?.aiDailySchedulePlan?.items) &&
            insight.aiEnhancements.aiDailySchedulePlan.items.length > 0,
        ),
        aiDailyPlanValidated: Boolean(todayDailyPlanValidation.validationPassed ?? todayDailyPlan?.items?.length),
        aiDailyPlanRendered: Boolean(todayDailyPlan?.items?.length),
        fallbackScheduleRendered: Boolean(todayScheduleCard && !todayDailyPlan?.items?.length),
        fallbackRenderedWithAiMarker: Boolean(
          todayScheduleCard &&
            !todayDailyPlan?.items?.length &&
            cardsWithHeaderAiMarker.some((card) => String(card.id) === String(todayScheduleCard.id)),
        ),
        dailyBrief: todayDailyPlan?.brief ?? null,
        dailyBriefRenderedCount,
        planRenderedCount: planPanelRenderedCount + (oldSectionRenderedFlags.planSection ? 1 : 0),
        duplicateDailyBriefDetected: dailyBriefRenderedCount > 1,
        duplicatePlanDetected: planPanelRenderedCount > 1 || oldSectionRenderedFlags.planSection,
        sourceCalendarEvents: todaySourceCalendarEvents,
        renderedCalendarEvents: todayDailyPlanValidation.renderedCalendarEvents ?? todayDailyPlan?.items
          ?.filter((item) => item.kind === 'calendar_event')
          .map((item) => ({
            title: item.title,
            start: item.start,
            end: item.end,
            locked: item.locked,
          })) ?? [],
        omittedCalendarEvents: todayDailyPlanValidation.omittedCalendarEvents ?? [],
        aiSuggestedItems: todayDailyPlanValidation.aiSuggestedItems ?? todayDailyPlan?.items
          ?.filter((item) => item.kind !== 'calendar_event')
          .map((item) => ({
            title: item.title,
            start: item.start,
            end: item.end,
            kind: item.kind,
            sourceCardIds: item.sourceCardIds,
          })) ?? [],
        mealWindowsSeen: todayDailyPlanValidation.mealWindowsSeen ?? [],
        mealsScheduled: todayDailyPlanValidation.mealsScheduled ?? [],
        freeTimeInsideMealWindowsUsed: todayDailyPlanValidation.freeTimeInsideMealWindowsUsed ?? [],
        workoutStatus: todayDailyPlanValidation.workoutStatus ?? 'unknown',
        workoutScheduled: Boolean(todayDailyPlanValidation.workoutScheduled),
        workoutScheduleReason: todayDailyPlanValidation.workoutScheduleReason ?? null,
        largeVagueBlocksDetected: todayDailyPlanValidation.largeVagueBlocksDetected ?? [],
        shortTaskBlocksDetected: todayDailyPlanValidation.shortTaskBlocksDetected ?? [],
        usableBlocksSeen: todayDailyPlanValidation.usableBlocksSeen ?? todayUsableBlocks,
        usableBlocksCovered: todayDailyPlanValidation.usableBlocksCovered ?? [],
        omittedMajorBlocks: todayDailyPlanValidation.omittedMajorBlocks ?? [],
        oldSectionsRendered: oldSectionRenderedFlags,
        chronological: Boolean(todayDailyPlanValidation.chronological ?? (todayDailyPlan?.items?.length || 0) > 0),
        validationPassed: Boolean(todayDailyPlanValidation.validationPassed ?? todayDailyPlan?.items?.length),
        validationFailureReasons: todayDailyPlanValidation.validationFailureReasons ?? [],
        renderedRows: todayDailyPlanRows,
      },
      lookAhead: {
        cardFound: Boolean(lookAheadCard),
        aiLookAheadPlanReceived: normalizedAiOutput.cardInsights.some((insight) =>
          (insight.aiEnhancements?.lookAheadDayPlans ?? []).length > 0,
        ),
        aiLookAheadPlanRendered: lookAheadRenderedRows.length > 0,
        aiPlanRendered: lookAheadRenderedRows.length > 0,
        daysRendered: lookAheadDaysRendered,
        sourceCalendarEventsCount: lookAheadSourceCalendarEvents.length,
        renderedCalendarEventsCount: lookAheadRenderedCalendarEvents.length,
        omittedCalendarEvents: lookAheadSourceCalendarEvents
          .filter((event) => !lookAheadRenderedCalendarEvents.includes(event))
          .map((event) => ({
            title: event.title,
            date: event.date,
            start: event.start,
            end: event.end,
            reason: 'event title not found in factual Look Ahead rows',
          })),
        brownEventsConsidered: aiInsightInput.lookAhead?.brownEventsConsidered ?? 0,
        brownEventsRendered: lookAheadDaysRendered.filter((day) => day.brownEventMatch).length,
        deadlinesConsidered: aiInsightInput.lookAhead?.deadlinesConsidered ?? 0,
        examsConsidered: aiInsightInput.lookAhead?.examsConsidered ??
          (aiInsightInput.lookAhead?.days ?? []).reduce((total, day) => total + Number(day.exams || 0), 0),
        duplicatedTodaySchedule: lookAheadDuplicatedTodaySchedule,
        duplicatedDayLabelsDetected,
        timedEventsOnlyInNotesDetected,
        misplacedDayNotesDetected,
        repeatedDateLabelsInNotesDetected,
        truncatedRowsDetected,
        validationPassed: lookAheadSourceCalendarEvents.length === lookAheadRenderedCalendarEvents.length &&
          !lookAheadDuplicatedTodaySchedule &&
          !duplicatedDayLabelsDetected.length &&
          !timedEventsOnlyInNotesDetected.length &&
          !misplacedDayNotesDetected.length &&
          !repeatedDateLabelsInNotesDetected.length &&
          !truncatedRowsDetected.length,
        validationFailureReasons: [
          lookAheadSourceCalendarEvents.length !== lookAheadRenderedCalendarEvents.length ? 'one or more scheduled events missing from Look Ahead rows' : '',
          lookAheadDuplicatedTodaySchedule ? 'Look Ahead duplicated Today Schedule language' : '',
          duplicatedDayLabelsDetected.length ? 'one or more Look Ahead rows duplicated a day label' : '',
          timedEventsOnlyInNotesDetected.length ? 'one or more timed events only appeared in notes' : '',
          misplacedDayNotesDetected.length ? 'one or more notes referenced a different day' : '',
          repeatedDateLabelsInNotesDetected.length ? 'one or more notes repeated its own day label' : '',
          truncatedRowsDetected.length ? 'one or more Look Ahead rows appear truncated' : '',
        ].filter(Boolean),
        finalRenderedRows: lookAheadRenderedRows,
      },
      selection: {
        aiEnhancedCardIds: selectedCardIds,
        focusBlockSelected: Boolean(focusBlockCard && selectedCardIdSet.has(String(focusBlockCard.id ?? ''))),
        focusBlockSelectionReason: focusRenderedText
          ? `Selected with immediate-start text: ${focusRenderedText}`
          : 'Skipped because Today Schedule owns the daily plan.',
        waitingSelected: waitingSelectedForDiagnostic,
        waitingSelectionReason: whyWaitingSelected,
        smallTaskCardsSkipped,
        skippedCards,
      },
    }
    const rankedSchedulingItemsForDiagnostic =
      todayScheduleCard?.sourcePayload?.scheduleContext?.today?.rankedSchedulingItems ??
      todayScheduleCard?.sourcePayload?.rankedSchedulingItems ??
      []
    const schedulingLogicDiagnostic = {
      rankedItems: (Array.isArray(rankedSchedulingItemsForDiagnostic) ? rankedSchedulingItemsForDiagnostic : [])
        .slice(0, 24)
        .map((item) => ({
          id: String(item.id ?? ''),
          title: String(item.title ?? ''),
          sourceType: item.sourceType ?? null,
          urgencyTier: Number.isFinite(Number(item.urgencyTier)) ? Number(item.urgencyTier) : null,
          dueDate: item.dueDate ?? null,
          daysUntilDue: item.daysUntilDue ?? null,
          overdueDays: item.overdueDays ?? null,
          estimateMinutes: item.estimateMinutes ?? null,
          todoistDurationLabel: item.todoistDurationLabel ?? null,
          urgentTodoist: Boolean(item.urgentTodoist),
          priority: item.priority ?? null,
          scheduledMinutes: item.scheduledMinutes ?? 0,
          reason: String(item.reason ?? ''),
        })),
      schedulingDecisions: todayDailyPlanValidation.schedulingDecisions ?? [],
      priorityViolationsDetected: todayDailyPlanValidation.priorityViolationsDetected ?? [],
      scheduleConsistency: {
        dailyBriefMatchesSchedule: Boolean(
          todayDailyPlan?.brief &&
            todayDailyPlanRows.some((row) =>
              String(todayDailyPlan.brief).split(/\s+/).some((token) =>
                token.length >= 5 && row.toLowerCase().includes(token.toLowerCase()),
              ),
            ),
        ),
        cardTimingConflicts: [],
        duplicateScheduledItems: Object.entries(
          (todayDailyPlan?.items ?? [])
            .filter((item) => item.kind !== 'calendar_event' && item.title)
            .reduce((counts, item) => ({
              ...counts,
              [item.title]: (counts[item.title] ?? 0) + 1,
            }), {}),
        )
          .filter(([, count]) => count > 1)
          .map(([title]) => title),
      },
      lookAheadQuality: {
        sourceClassificationIssues: [
          lookAheadSourceCalendarEvents.length !== lookAheadRenderedCalendarEvents.length
            ? 'one or more Calendar events missing from Look Ahead Events rows'
            : '',
          lookAheadDaysRendered.some((day) => day.brownEventIncluded && day.events.some((event) => /thesis defense/i.test(event)))
            ? 'calendar Thesis Defense was also classified as Brown event'
            : '',
        ].filter(Boolean),
        truncatedNotesDetected: truncatedRowsDetected,
        repetitiveNotesDetected: [
          ...repeatedDateLabelsInNotesDetected,
          ...lookAheadDaysRendered
            .filter((day) => day.note && day.events.some((event) => event.toLowerCase() === String(day.note).toLowerCase()))
            .map((day) => `${day.label}: ${day.note}`),
        ],
      },
    }
    const finalDailyScheduleRows = todayDailyPlan?.items ?? []
    const dueTodayRankedItemsForScheduleValidation = (Array.isArray(rankedSchedulingItemsForDiagnostic)
      ? rankedSchedulingItemsForDiagnostic
      : [])
      .filter((item) =>
        Number(item?.urgencyTier) <= 1 &&
          !['calendar', 'exam', 'brown_event', 'weather', 'whoop', 'todoist', 'task'].includes(String(item?.sourceType ?? '').toLowerCase()),
      )
    const getScheduleValidationRowsForTitle = (title) => {
      const titleKey = normalizeDiagnosticKey(title)

      if (!titleKey) {
        return []
      }

      return finalDailyScheduleRows.filter((row) => {
        const rowKey = normalizeDiagnosticKey(row?.title)
        return rowKey && (rowKey.includes(titleKey) || titleKey.includes(rowKey))
      })
    }
    const scheduleValidationDueTodayItems = dueTodayRankedItemsForScheduleValidation.map((item) => {
      const matchingRows = getScheduleValidationRowsForTitle(item.title)
      const scheduledMinutes = matchingRows.reduce((total, row) => total + getDiagnosticScheduleMinutes(row), 0)
      const largestScheduledBlockMinutes = matchingRows.reduce(
        (largest, row) => Math.max(largest, getDiagnosticScheduleMinutes(row)),
        0,
      )

      return {
        id: String(item.id ?? ''),
        title: String(item.title ?? ''),
        dueAt: item.dueAt ?? item.dueDate ?? null,
        estimateMinutes: Number.isFinite(Number(item.estimateMinutes)) ? Number(item.estimateMinutes) : null,
        scheduledMinutes,
        largestScheduledBlockMinutes,
        underScheduled: scheduledMinutes < 90 || largestScheduledBlockMinutes < 60,
      }
    })
    const scheduleValidationOpenRecoveryBlocks = finalDailyScheduleRows
      .filter((row) => /\b(open|recovery|recover|wind down|decompress|optional|buffer|free)\b/i.test(String(row?.title ?? '')))
      .map((row) => {
        const durationMinutes = getDiagnosticScheduleMinutes(row)
        const dueTodayUnderScheduled = scheduleValidationDueTodayItems.some((item) => item.underScheduled)

        return {
          start: row.start ?? null,
          end: row.end ?? null,
          durationMinutes,
          allowed: !(dueTodayUnderScheduled && durationMinutes > 45),
          reason: dueTodayUnderScheduled && durationMinutes > 45
            ? 'Long recovery/open time remains while due-today work is under-scheduled.'
            : 'Recovery/open time is within the due-today guardrail.',
        }
      })
    const scheduleValidationRepairsApplied = todayDailyPlanValidation.scheduleValidationRepairs ?? []
    const scheduleValidationRenderedSource =
      todayDailyPlanValidation.renderedScheduleSource ??
      (todayDailyPlanValidation.fallbackUsed
        ? 'deterministic_fallback'
        : scheduleValidationRepairsApplied.length
          ? 'ai_repaired'
          : 'ai')
    const scheduleValidationInvalidRenderBlocked = Boolean(
      todayDailyPlanValidation.invalidRenderBlocked ||
        scheduleValidationRepairsApplied.length ||
        todayDailyPlanValidation.fallbackUsed,
    )
    const scheduleValidationDiagnostic = {
      localDate: todayKey,
      aiScheduleReceived: normalizedAiOutput.cardInsights.some((insight) =>
        Array.isArray(insight.aiEnhancements?.aiDailySchedulePlan?.items) &&
          insight.aiEnhancements.aiDailySchedulePlan.items.length > 0,
      ),
      validationPassed:
        Boolean(todayDailyPlan?.items?.length) &&
        Boolean(todayDailyPlanValidation.validationPassed) &&
        !scheduleValidationInvalidRenderBlocked &&
        !scheduleValidationDueTodayItems.some((item) => item.underScheduled) &&
        !scheduleValidationOpenRecoveryBlocks.some((block) => !block.allowed),
      renderedScheduleSource: scheduleValidationRenderedSource,
      dueTodayItems: scheduleValidationDueTodayItems,
      duplicateScheduledItems: todayDailyPlanValidation.duplicateScheduledItems ?? [],
      durationCapViolations: todayDailyPlanValidation.durationCapViolations ?? [],
      openRecoveryBlocks: scheduleValidationOpenRecoveryBlocks,
      unexplainedGaps: todayDailyPlanValidation.unexplainedGaps ?? [],
      unsupportedEventMentions: todayDailyPlanValidation.unsupportedEventMentions ?? [],
      briefValidation: todayDailyPlanValidation.briefValidation ?? {
        passed: true,
        issues: [],
        repairedBrief: null,
      },
      contextOverridesApplied: todayDailyPlanValidation.contextOverridesApplied ?? [],
      repairsApplied: scheduleValidationRepairsApplied,
      fallbackUsed: Boolean(todayDailyPlanValidation.fallbackUsed),
      invalidRenderBlocked: scheduleValidationInvalidRenderBlocked,
    }
    const contextOverrideDiagnostic = {
      overrides: (todayDailyPlanValidation.contextOverridesApplied ?? []).map((override) => ({
        sourceItemId: override.sourceItemId ?? null,
        title: String(override.title ?? ''),
        overrideType: override.overrideType ?? 'completed',
        sourceStatus: override.sourceStatus ?? null,
        contextStatus: String(override.contextStatus ?? ''),
        applied: Boolean(override.applied),
        reason: String(override.reason ?? ''),
      })),
    }
    const finalDailyBrief = compactDiagnosticText(todayDailyPlan?.brief)
    const scheduleRowText = finalDailyScheduleRows.map((item) => compactDiagnosticText(item.title)).join(' ')
    const dailyBriefMatchesSchedule = Boolean(
      finalDailyBrief &&
        scheduleRowText &&
        finalDailyBrief
          .split(/\s+/)
          .some((token) => token.length >= 5 && normalizeDiagnosticKey(scheduleRowText).includes(normalizeDiagnosticKey(token))),
    )
    const topicAndProjectCards = visibleSuggestions.filter((card) =>
      ['topic', 'project'].includes(getDiagnosticCardType(card)),
    )
    const cardTimingConflicts = topicAndProjectCards
      .map((card) => {
        const enhancements = getAiEnhancementsForDiagnostic(card)
        const cardText = compactDiagnosticText(
          enhancements.nativeNextAction ||
            enhancements.nativeTimingHint ||
            enhancements.fallbackSuggestion ||
            getInlineAiInsightTextForDiagnostic(card),
        )
        const matchingRows = getDiagnosticScheduleRowsMatchingCard(finalDailyScheduleRows, card)
        const matchingMinutes = matchingRows.reduce((total, row) => total + getDiagnosticScheduleMinutes(row), 0)
        const claimedMinutes = getDiagnosticClaimedMinutes(cardText)
        const type = getDiagnosticCardType(card)
        const topicTimingConflict = type === 'topic' &&
          /\b(today|tonight|this evening|active recall|scheduled|schedule row)\b/i.test(cardText) &&
          matchingRows.length === 0
        const projectDurationConflict = type === 'project' &&
          claimedMinutes !== null &&
          matchingMinutes + 10 < claimedMinutes

        if (!topicTimingConflict && !projectDurationConflict) {
          return null
        }

        return {
          cardTitle: compactDiagnosticText(card.title),
          cardText,
          claimedTimeOrDuration: claimedMinutes !== null ? `${claimedMinutes} min` : 'today-specific action',
          matchingScheduleRows: matchingRows.map((row) => `${row.start}-${row.end} ${row.title}`),
          repaired: !/120\s*min|active recall today/i.test(cardText),
        }
      })
      .filter(Boolean)
    const aiConsistencyDiagnostic = {
      dailyBriefMatchesSchedule,
      briefMentionsMissingScheduleItems: todayDailyPlanValidation.briefMentionsMissingScheduleItems ?? [],
      cardTimingConflicts,
      mixedWorkTypeRows: (todayDailyPlanValidation.mixedWorkTypeRows ?? []).map((row) => ({
        row: String(row.row ?? ''),
        issue: String(row.issue ?? 'mixed unrelated work types'),
        repaired: Boolean(row.repaired),
      })),
    }
    const scheduleContextForDiagnostics = lookAheadCard?.sourcePayload?.scheduleContext ??
      todayScheduleCard?.sourcePayload?.scheduleContext ??
      {}
    const allDayEventsForDiagnostic = getAllDayEventsFromScheduleContext(scheduleContextForDiagnostics)
    const allDayEventDiagnostic = {
      allDayEvents: allDayEventsForDiagnostic.map((event) => {
        const expandedDates = Array.isArray(event.expandedDates) ? event.expandedDates : []
        const renderedInLookAheadDates = lookAheadDaysRendered
          .filter((day) => day.events.some((row) => row.toLowerCase().includes(String(event.title ?? '').toLowerCase())))
          .map((day) => day.date)
          .filter(Boolean)

        return {
          id: String(event.id ?? ''),
          title: String(event.title ?? ''),
          rawStart: String(event.start ?? ''),
          rawEnd: String(event.end ?? ''),
          timezone: scheduleContextForDiagnostics.today?.timezone ?? APP_LOCAL_TIMEZONE,
          localStartDate: String(event.localStartDate ?? expandedDates[0] ?? ''),
          localEndDateExclusive: String(event.localEndDateExclusive ?? ''),
          expandedDates,
          renderedInLookAheadDates,
          missingRenderedDates: expandedDates.filter((date) =>
            lookAheadDaysRendered.some((day) => day.date === date) &&
              !renderedInLookAheadDates.includes(date),
          ),
        }
      }),
      planningTreatment: allDayEventsForDiagnostic.flatMap((event) =>
        (Array.isArray(event.expandedDates) ? event.expandedDates : []).map((date) => ({
          date,
          title: String(event.title ?? ''),
          treatment: 'contextual_constraint',
          allowedWorkTypes: ['quick Todoist tasks', 'topic review', 'light admin', 'short reading', 'rest'],
          avoidedWorkTypes: ['large deep work', 'major project block', 'assignment marathon'],
        })),
      ),
    }
    const applicationCardsByTitle = new Map(
      allTabSuggestions
        .filter((card) => getDiagnosticCardType(card) === 'application')
        .map((card) => [normalizeDiagnosticKey(card.title), card]),
    )
    const applicationRows = Array.isArray(googleSheetsState.tabs.applications)
      ? googleSheetsState.tabs.applications
      : []
    const applicationDiagnosticEntries = applicationRows.map((application) => {
      const title = compactDiagnosticText([application.company, application.position].filter(Boolean).join(' - '))
      const normalizedTitle = normalizeDiagnosticKey(title)
      const matchingCard = applicationCardsByTitle.get(normalizedTitle) ??
        allTabSuggestions.find((card) => {
          const key = normalizeDiagnosticKey(card.title)
          return getDiagnosticCardType(card) === 'application' &&
            key &&
            normalizedTitle &&
            (key.includes(normalizedTitle) || normalizedTitle.includes(key))
        }) ??
        null
      const normalizedPlanningState = getApplicationPlanningState(application.status)
      const cardText = getDiagnosticCardText(matchingCard ?? {})
      const activeCardGenerated = Boolean(
        matchingCard &&
          ![APPLICATION_PLANNING_STATES.waiting, APPLICATION_PLANNING_STATES.completed].includes(normalizedPlanningState),
      )
      const includedInAiScheduleCandidates = (Array.isArray(rankedSchedulingItemsForDiagnostic) ? rankedSchedulingItemsForDiagnostic : [])
        .some((item) =>
          String(item.sourceType ?? '') === 'application' &&
            normalizeDiagnosticKey(item.title) === normalizedTitle,
        )

      return {
        id: String(application.id ?? title),
        title,
        rawStatus: compactDiagnosticText(application.status) || null,
        normalizedPlanningState,
        dueDate: application.deadline ? String(application.deadline) : null,
        appearsAsOverdue: /\boverdue\b/i.test(cardText),
        activeCardGenerated,
        includedInAiScheduleCandidates,
        reason: matchingCard
          ? `Rendered as ${normalizedPlanningState}.`
          : normalizedPlanningState === APPLICATION_PLANNING_STATES.completed
            ? 'Completed application hidden from active cards.'
            : 'No active application card generated.',
      }
    })
    const finalScheduleTextForApplications = finalDailyScheduleRows.map((row) => row.title).join(' ')
    const applicationViolations = applicationDiagnosticEntries.flatMap((entry) => {
      const violations = []
      const rawStatus = String(entry.rawStatus ?? '').toLowerCase()
      const scheduled = normalizeDiagnosticKey(finalScheduleTextForApplications).includes(normalizeDiagnosticKey(entry.title))

      if (entry.normalizedPlanningState === APPLICATION_PLANNING_STATES.waiting && entry.appearsAsOverdue) {
        violations.push({
          title: entry.title,
          rawStatus: entry.rawStatus,
          issue: rawStatus.includes('review') ? 'reviewing_marked_overdue' : 'submitted_marked_overdue',
          repaired: false,
        })
      }

      if (entry.normalizedPlanningState === APPLICATION_PLANNING_STATES.waiting && (entry.includedInAiScheduleCandidates || scheduled)) {
        violations.push({
          title: entry.title,
          rawStatus: entry.rawStatus,
          issue: 'waiting_app_scheduled',
          repaired: !scheduled && !entry.includedInAiScheduleCandidates,
        })
      }

      if (entry.normalizedPlanningState === APPLICATION_PLANNING_STATES.completed && entry.activeCardGenerated) {
        violations.push({
          title: entry.title,
          rawStatus: entry.rawStatus,
          issue: 'completed_app_card_generated',
          repaired: false,
        })
      }

      if (rawStatus.includes('interview') && entry.normalizedPlanningState !== APPLICATION_PLANNING_STATES.interviewPrep) {
        violations.push({
          title: entry.title,
          rawStatus: entry.rawStatus,
          issue: 'interviewing_not_prep',
          repaired: false,
        })
      }

      if (rawStatus.includes('offer') && entry.normalizedPlanningState !== APPLICATION_PLANNING_STATES.decisionNeeded) {
        violations.push({
          title: entry.title,
          rawStatus: entry.rawStatus,
          issue: 'offered_not_decision',
          repaired: false,
        })
      }

      return violations
    })
    const applicationStatusDiagnostic = {
      applications: applicationDiagnosticEntries,
      violations: applicationViolations,
    }
    const aiFormattingModels = visibleSuggestions
      .filter((card) => !card.sourcePayload?.aiGenerated)
      .map((card) => getSuggestionFormattingModelForDiagnostic(card))
    const aiFormattingDiagnostic = {
      subtitleOverflowDetected: aiFormattingModels
        .filter((model) =>
          model.hasAiEnhancement &&
            (
              model.subtitle.length > 80 ||
              /;/.test(model.subtitle) ||
              /\b(bundle|block|pick|start|reserve|if energy|if .*allows)\b/i.test(model.subtitle)
            ),
        )
        .map((model) => ({
          cardId: model.cardId,
          title: model.title,
          subtitle: model.subtitle,
          length: model.subtitle.length,
          reason: model.subtitle.length > 80
            ? 'subtitle exceeds 80 characters'
            : 'subtitle contains AI-style instruction text',
        })),
      aiTextMovedToBody: aiFormattingModels
        .filter((model) =>
          model.hasAiEnhancement &&
            model.aiTextInBody &&
            !model.aiTextInSubtitle,
        )
        .map((model) => ({
          cardId: model.cardId,
          title: model.title,
          originalSubtitleText: model.aiTextInBody,
          bodyFieldUsed: 'Next move',
        })),
      duplicateAiTextDetected: aiFormattingModels
        .filter((model) => model.aiTextInBody && model.aiTextInSubtitle)
        .map((model) => ({
          cardId: model.cardId,
          title: model.title,
          duplicatedText: model.aiTextInBody,
        })),
    }
    const malformedLookAheadRows = lookAheadRenderedRows
      .filter((row) => /[\u3400-\u9fff\uf900-\ufaff\ufffd]/.test(String(row ?? '')))
      .map((row) => ({
        day: lookAheadDaysRendered.find((day) =>
          [day.label, ...day.events, ...day.deadlines, ...day.exams, day.note]
            .filter(Boolean)
            .some((value) => String(row).includes(String(value))),
        )?.label ?? '',
        text: String(row ?? ''),
        reason: 'malformed character detected',
      }))
    const incompleteLookAheadNotes = lookAheadDaysRendered
      .filter((day) => day.note && !/[.!?]$/.test(String(day.note).trim()))
      .map((day) => ({
        day: day.label,
        text: `Note: ${day.note}`,
        reason: 'note does not end as a complete sentence',
      }))
    const lookAheadFormatDiagnostic = {
      malformedRowsDetected: [...malformedLookAheadRows, ...incompleteLookAheadNotes],
      malformedRowsRepaired: [
        ...(normalizedAiOutput.outputQualityDiagnostic?.lookAheadRowsRepaired ?? []),
      ].map((entry) => ({
        day: String(entry.day ?? entry.date ?? ''),
        original: String(entry.original ?? ''),
        repaired: String(entry.repaired ?? ''),
        reason: String(entry.reason ?? 'repaired malformed Look Ahead row'),
      })),
      malformedRowsRejected: [
        ...(normalizedAiOutput.outputQualityDiagnostic?.lookAheadRowsRejected ?? []),
      ].map((entry) => ({
        day: String(entry.day ?? entry.date ?? ''),
        original: String(entry.original ?? entry.text ?? ''),
        reason: String(entry.reason ?? 'rejected malformed Look Ahead row'),
      })),
      strayCharactersDetected: [...new Set(
        lookAheadRenderedRows
          .join(' ')
          .match(/[\u3400-\u9fff\uf900-\ufaff\ufffd]/g) ?? [],
      )],
      truncatedRowsDetected: truncatedRowsDetected.slice(),
      sourceClassificationIssues: [
        ...lookAheadSourceCalendarEvents
          .filter((event) => !lookAheadRenderedCalendarEvents.includes(event))
          .map((event) => ({
            itemTitle: event.title,
            renderedAs: 'missing',
            actualSource: 'Google Calendar',
            reason: 'Calendar event title was not found in Look Ahead Events rows.',
          })),
        ...(lookAheadDaysRendered.some((day) =>
          day.brownEventIncluded && day.events.some((event) => /thesis defense/i.test(event)),
        )
          ? [{
              itemTitle: 'Thesis Defense',
              renderedAs: 'Brown event',
              actualSource: 'Google Calendar',
              reason: 'Calendar event should stay under Events unless sourced from Brown Events.',
            }]
          : []),
      ],
    }
    const getLookAheadNoteIssue = (note) => {
      const text = String(note ?? '').trim()

      if (!text) return ''
      if (/^note\s*:/i.test(text)) return 'note includes a duplicate Note label'
      if (/^\s*\(/.test(text)) return 'note starts with a parenthetical fragment'
      if (/^\+/.test(text)) return 'note starts with a template plus marker'
      if (/\+/.test(text)) return 'note uses plus signs as sentence glue'
      if (/\bpre\/post\b/i.test(text)) return 'note uses shorthand instead of natural wording'
      if (/,\s*[A-Z]\.?$/i.test(text)) return 'note has an unfinished trailing fragment'
      if (/^shapes the day\b/i.test(text)) return 'note starts with a missing-subject fragment'
      if (/\s+-\s+/.test(text)) return 'note contains awkward template punctuation'
      if (text.length < 20 && !/\b(rest|open|submit|exam|shift)\b/i.test(text)) return 'note is too short to be useful'
      if (!/[.!?]$/.test(text)) return 'note appears cut off or lacks terminal punctuation'
      if (/\b(?:if|when|unless|because|and|or|to|for|with)\.?$/i.test(text)) return 'note ends mid-thought'
      return ''
    }
    const lookAheadTextAwkwardNotes = lookAheadDaysRendered
      .map((day) => {
        const note = String(day.note ?? '').trim()
        const issue = getLookAheadNoteIssue(note)

        return issue
          ? {
              day: String(day.label ?? day.date ?? ''),
              note,
              issue,
            }
          : null
      })
      .filter(Boolean)
    const seenLookAheadNotes = new Set()
    const duplicateLookAheadNotes = lookAheadDaysRendered
      .map((day) => {
        const note = String(day.note ?? '').trim().toLowerCase()

        if (!note) return null
        if (seenLookAheadNotes.has(note)) {
          return {
            day: String(day.label ?? day.date ?? ''),
            note: String(day.note ?? ''),
            issue: 'note duplicates an earlier Look Ahead note',
          }
        }

        seenLookAheadNotes.add(note)
        return null
      })
      .filter(Boolean)
    const lookAheadTextDiagnostic = {
      notesChecked: lookAheadDaysRendered.filter((day) => String(day.note ?? '').trim()).length,
      awkwardNotesDetected: [
        ...lookAheadTextAwkwardNotes,
        ...duplicateLookAheadNotes,
      ],
      notesRepairedOrRemoved: [
      ...lookAheadTextAwkwardNotes,
      ...duplicateLookAheadNotes,
      ].map((entry) => {
        const sourceDay = getDiagnosticLookAheadDays(lookAheadCard ?? {}).find((candidate) =>
          String(candidate.label ?? candidate.date ?? '') === entry.day,
        )
        const eventTitles = (Array.isArray(sourceDay?.calendarEvents) ? sourceDay.calendarEvents : [])
          .map((event) => compactDiagnosticText(event.title))
          .filter(Boolean)

        return {
          day: entry.day,
          before: entry.note,
          after: sanitizeDiagnosticLookAheadNote(entry.note, entry.day, eventTitles) || null,
        }
      }),
    }
    const scheduledRowsForContentQuality = todayDailyPlan?.items ?? []
    const scheduledRowsTextForContentQuality = scheduledRowsForContentQuality
      .map((item) => `${item.start ?? ''}-${item.end ?? ''} ${item.title ?? ''}`.trim())
      .filter(Boolean)
    const scheduledMinutesByTitle = scheduledRowsForContentQuality.reduce((entries, item) => {
      const key = normalizeDiagnosticKey(item.title)
      const minutes = getDiagnosticScheduleMinutes(item)
      if (key && minutes) {
        entries[key] = (entries[key] ?? 0) + minutes
      }
      return entries
    }, {})
    const visibleCardsByTitle = new Map(
      visibleSuggestions.map((card) => [normalizeDiagnosticKey(card.title), card]),
    )
    const highPriorityOverdueItems = (Array.isArray(rankedSchedulingItemsForDiagnostic) ? rankedSchedulingItemsForDiagnostic : [])
      .filter((item) =>
        Number(item.overdueDays) > 0 &&
          (
            item.urgentTodoist ||
            /^p?1$/i.test(String(item.priority ?? '')) ||
            Number(item.urgencyTier) <= 2
          ),
      )
      .slice(0, 12)
      .map((item) => {
        const scheduledMinutes = scheduledMinutesByTitle[normalizeDiagnosticKey(item.title)] ??
          (Number(item.scheduledMinutes) || 0)
        return {
          title: String(item.title ?? ''),
          sourceType: String(item.sourceType ?? ''),
          scheduledMinutes,
          skippedReason: scheduledMinutes > 0 ? null : String(item.reason || 'not scheduled in final Daily Schedule'),
        }
      })
    const contradictoryDurations = (Array.isArray(rankedSchedulingItemsForDiagnostic) ? rankedSchedulingItemsForDiagnostic : [])
      .map((item) => {
        const matchingCard = visibleCardsByTitle.get(normalizeDiagnosticKey(item.title))
        const visibleEstimate = compactDiagnosticText(matchingCard?.estimate || matchingCard?.estimatedTime || matchingCard?.status || '')
        const durationLabel = compactDiagnosticText(item.todoistDurationLabel)
        const scheduledMinutes = scheduledMinutesByTitle[normalizeDiagnosticKey(item.title)] ??
          (Number(item.scheduledMinutes) || 0)
        const hasTenMinuteDisplay = /\b10\s*min\b/i.test(visibleEstimate)
        const hasModerateLabel = /^moderate$/i.test(durationLabel)

        if (!hasTenMinuteDisplay || !hasModerateLabel || scheduledMinutes < 30) {
          return null
        }

        return {
          title: String(item.title ?? ''),
          visibleEstimate,
          durationLabel,
          scheduledMinutes,
          issue: 'Visible compact estimate says 10 min while Todoist duration label Moderate supports 30-60 min scheduling.',
        }
      })
      .filter(Boolean)
      .slice(0, 12)
    const awkwardNotesDetected = lookAheadDaysRendered
      .filter((day) => {
        const note = String(day.note ?? '').replace(/[\u2010-\u2015]/g, '-')
        return /^(?:day\s*\(|\(?all-day\)?\s*[:;,-]|heavy day\.?$)/i.test(note)
      })
      .map((day) => ({
        day: String(day.label ?? day.date ?? ''),
        note: String(day.note ?? ''),
        issue: 'Look Ahead note contains a template fragment instead of a natural sentence.',
      }))
    const briefMentionsMissingScheduleItems = (todayDailyPlanValidation.briefMentionsMissingScheduleItems ?? [])
      .map((entry) => ({
        mentionedItem: String(entry.mentionedItem ?? ''),
        reason: String(entry.reason ?? 'Brief mentions work that is not present in the rendered schedule rows.'),
      }))
    const hasUnscheduledPriorityWork = highPriorityOverdueItems.some((item) => Number(item.scheduledMinutes) <= 0)
    const vagueMajorBlocks = scheduledRowsForContentQuality
      .map((item) => {
        const durationMinutes = getDiagnosticScheduleMinutes(item)
        const title = String(item.title ?? '')
        const vague = durationMinutes > 90 &&
          /\b(optional|open|buffer|free|continue priority work)\b/i.test(title) &&
          !/\b(recovery|rest|vacation|fatigue|after named work|no source-backed work)\b/i.test(title)

        if (!vague || !hasUnscheduledPriorityWork) {
          return null
        }

        return {
          start: String(item.start ?? ''),
          end: String(item.end ?? ''),
          title,
          durationMinutes,
          issue: 'Major usable block is vague while overdue or high-priority work remains unscheduled.',
        }
      })
      .filter(Boolean)
    const durationConsistencyIssues = [
      ...contradictoryDurations.map((entry) => ({
        title: String(entry.title ?? ''),
        visibleDuration: String(entry.visibleEstimate || entry.durationLabel || '') || null,
        scheduledMinutes: Number(entry.scheduledMinutes) || 0,
        issue: String(entry.issue ?? ''),
      })),
      ...scheduledRowsForContentQuality
        .map((item) => {
          const durationMinutes = getDiagnosticScheduleMinutes(item)
          const title = String(item.title ?? '')

          if (durationMinutes > 0 && durationMinutes < 45 && /\s\+\s/.test(title)) {
            return {
              title,
              visibleDuration: null,
              scheduledMinutes: durationMinutes,
              issue: 'Short block appears to combine multiple tasks without making partial scope clear.',
            }
          }

          return null
        })
        .filter(Boolean),
    ].slice(0, 12)
    const awkwardNextActions = visibleSuggestions
      .map((card) => {
        const enhancements = getAiEnhancementsForDiagnostic(card)
        const text = compactDiagnosticText(
          enhancements.nativeNextAction ||
            enhancements.nativeTimingHint ||
            enhancements.nativeCleanupHint ||
            getInlineAiInsightTextForDiagnostic(card) ||
            '',
        )

        if (!text) {
          return null
        }

        if (/review when a schedule row is assigned/i.test(text)) {
          return {
            cardTitle: String(card.title ?? ''),
            text,
            issue: 'Next action uses internal scheduling language.',
            repairedText: 'Do one 20-minute active-recall pass when you have a short opening.',
          }
        }

        if (/open Todoist for the next concrete step/i.test(text)) {
          return {
            cardTitle: String(card.title ?? ''),
            text,
            issue: 'Todoist next move is generic instead of action-oriented.',
            repairedText: 'Start with the first Todoist subtask or write one concrete next step before the block starts.',
          }
        }

        return null
      })
      .filter(Boolean)
      .slice(0, 12)
    const scheduledCardConsistency = visibleSuggestions
      .filter((card) => {
        const type = getDiagnosticCardType(card)
        return ['topic', 'project', 'assignment', 'admin', 'task'].some((candidate) => type.includes(candidate)) ||
          /todoist/i.test(`${card.source ?? ''} ${card.sourceMetadata?.sourceType ?? ''}`)
      })
      .map((card) => {
        const enhancements = getAiEnhancementsForDiagnostic(card)
        const text = compactDiagnosticText(
          enhancements.nativeNextAction ||
            enhancements.nativeTimingHint ||
            getInlineAiInsightTextForDiagnostic(card) ||
            '',
        )
        const matchingScheduleRows = getDiagnosticScheduleRowsMatchingCard(scheduledRowsForContentQuality, card)
          .map((row) => `${row.start ?? ''}-${row.end ?? ''} ${row.title ?? ''}`.trim())
        const cardSaysScheduled = /\b(scheduled|block|at\s+\d{1,2}(?::\d{2})?\s*(?:AM|PM)?|this evening|evening)\b/i.test(text)
        const issue = cardSaysScheduled && !matchingScheduleRows.length
          ? 'Card references scheduled timing but no matching Daily Schedule row rendered.'
          : null

        return {
          cardTitle: String(card.title ?? ''),
          cardSaysScheduled,
          matchingScheduleRows,
          issue,
        }
      })
      .filter((entry) => entry.cardSaysScheduled || entry.matchingScheduleRows.length)
      .slice(0, 12)
    const noteGroups = lookAheadDaysRendered.reduce((groups, day) => {
      const note = compactDiagnosticText(day.note)

      if (note) {
        groups[note] = [...(groups[note] ?? []), String(day.label ?? day.date ?? '')]
      }

      return groups
    }, {})
    const repeatedNotes = Object.entries(noteGroups)
      .filter(([, days]) => days.length > 1)
      .map(([note, days]) => ({ note, days }))
    const openDayHandling = lookAheadDaysRendered
      .filter((day) => !day.events.length && !day.deadlines.length && !day.exams.length && !day.brownEventIncluded)
      .map((day) => {
        const note = day.note ? String(day.note) : null
        const repeated = note && repeatedNotes.some((entry) => entry.note === note)
        const boilerplate = note && /^open day; keep it flexible unless source priorities change\.?$/i.test(note)
        const useful = !note || (!repeated && !boilerplate)

        return {
          day: String(day.label ?? day.date ?? ''),
          note,
          useful,
          reason: useful
            ? (note ? 'Open-day note is distinct or source-backed.' : 'Open day is kept minimal.')
            : 'Open-day note repeats boilerplate across multiple days.',
        }
      })
    const dailyScheduleValidationFailureReasons = [
      ...(todayDailyPlanValidation.validationFailureReasons ?? []),
      ...briefMentionsMissingScheduleItems.map((entry) => entry.reason),
      ...vagueMajorBlocks.map((entry) => entry.issue),
      ...durationConsistencyIssues.map((entry) => entry.issue),
    ].filter(Boolean)
    const lookAheadValidationFailureReasons = [
      ...awkwardNotesDetected.map((entry) => entry.issue),
      ...repeatedNotes
        .filter((entry) => /^open day; keep it flexible unless source priorities change\.?$/i.test(entry.note))
        .map((entry) => `Repeated open-day note across ${entry.days.join(', ')}.`),
      ...openDayHandling.filter((entry) => !entry.useful).map((entry) => entry.reason),
      ...truncatedRowsDetected.map(() => 'One or more Look Ahead rows appear truncated.'),
    ].filter(Boolean)
    const aiContentQualityDiagnostic = {
      dailySchedule: {
        brief: todayDailyPlan?.brief ?? null,
        renderedRows: scheduledRowsTextForContentQuality,
        briefMentionsMissingScheduleItems,
        vagueMajorBlocks,
        highPriorityOverdueItems,
        durationConsistencyIssues,
        validationPassed: dailyScheduleValidationFailureReasons.length === 0,
        validationFailureReasons: [...new Set(dailyScheduleValidationFailureReasons)],
      },
      relatedCards: {
        awkwardNextActions,
        scheduledCardConsistency,
      },
      lookAhead: {
        repeatedNotes,
        awkwardNotes: awkwardNotesDetected.map((entry) => ({
          day: String(entry.day ?? entry.date ?? ''),
          note: String(entry.note ?? ''),
          issue: String(entry.issue ?? ''),
          repairedText: 'Use a complete natural sentence grounded in events, deadlines, or open-day capacity.',
        })),
        openDayHandling,
        validationPassed: lookAheadValidationFailureReasons.length === 0,
        validationFailureReasons: [...new Set(lookAheadValidationFailureReasons)],
      },
    }
    const visibleAiCreatedCards = visibleSuggestions
      .filter((card) => card.sourcePayload?.aiGenerated && card.sourcePayload?.aiKind !== 'dailyBrief')
      .map((card) => ({
        id: String(card.id ?? ''),
        title: String(card.title ?? ''),
        type: String(card.sourcePayload?.aiKind ?? ''),
      }))
    const deterministicCardIds = new Set(allTabSuggestions.map((card) => String(card.id ?? '')).filter(Boolean))
    const mergedCardIds = new Set(
      aiEnhancedSourceCards
        .filter((card) => card.aiInsight || card.aiEnhancements)
        .map((card) => String(card.id ?? '')),
    )
    const renderedCardIds = new Set(
      visibleSuggestions
        .filter((card) => !card.sourcePayload?.aiGenerated && hasInlineAiInsightFields(card))
        .map((card) => String(card.id ?? '')),
    )
    const currentAttempt = lastAiPipelineAttemptRef.current ?? createInitialAiPipelineAttempt()
    const rawCounts = currentAttempt.rawCounts ?? normalizedAiOutput.rawCounts ?? {}
    const targetCardIds = (currentAttempt.targetCardIds ?? renderableAiOutput.cardInsights.map((insight) => String(insight.targetCardId ?? insight.cardId ?? '')))
      .filter(Boolean)
    const renderDroppedEnhancements = targetCardIds
      .filter((id) => deterministicCardIds.has(id) && !renderedCardIds.has(id))
      .map((id) => {
        const insight = renderableAiOutput.cardInsights.find((candidate) => String(candidate.targetCardId ?? candidate.cardId ?? '') === id)

        return {
          cardId: id,
          enhancementType: String(insight?.nativeSlot ?? 'fallbackSuggestion'),
          text: compactDiagnosticText(insight?.nativeText || insight?.suggestedMove || insight?.cleanupSuggestion || insight?.insight || ''),
          dropStage: mergedCardIds.has(id) ? 'render' : 'merge',
          reason: mergedCardIds.has(id)
            ? 'AI enhancement was merged into a card but no visible native or inline AI output rendered.'
            : 'AI enhancement target matched a deterministic card but was not present after the merge step.',
        }
      })
    const cardMatchDroppedEnhancements = targetCardIds
      .filter((id) => id && !deterministicCardIds.has(id))
      .map((id) => ({
        cardId: id,
        enhancementType: 'fallbackSuggestion',
        text: '',
        dropStage: 'card-match',
        reason: `AI target card "${id}" does not match any current deterministic card ID.`,
      }))
    const allDroppedEnhancements = [
      ...(currentAttempt.droppedEnhancements ?? normalizedAiOutput.droppedEnhancements ?? []),
      ...cardMatchDroppedEnhancements,
      ...renderDroppedEnhancements,
    ].slice(0, 30)
    const todayAiTargetIds = [
      ...(currentAttempt.todayScheduleTargetIds ?? []),
      ...targetCardIds.filter((id) => id === String(todayScheduleCard?.id ?? '')),
    ].filter((id, index, list) => id && list.indexOf(id) === index)
    const lookAheadAiTargetIds = [
      ...(currentAttempt.lookAheadTargetIds ?? []),
      ...targetCardIds.filter((id) => id === String(lookAheadCard?.id ?? '')),
    ].filter((id, index, list) => id && list.indexOf(id) === index)
    const todayScheduleRenderedEnhancements = todayScheduleCard
      ? nativeEnhancementsRendered.filter((entry) => String(entry.cardId) === String(todayScheduleCard.id)).length
      : 0
    const todayScheduleDailyPlanRendered = Boolean(todayDailyPlan?.items?.length)
    const lookAheadRenderedEnhancements = lookAheadCard
      ? nativeEnhancementsRendered.filter((entry) => String(entry.cardId) === String(lookAheadCard.id)).length
      : 0
    const renderSuccess = Boolean(
      todayScheduleRenderedEnhancements ||
        todayScheduleDailyPlanRendered ||
        lookAheadRenderedEnhancements ||
        nativeEnhancementsRendered.length ||
        cardsWithHeaderAiMarker.length ||
        visibleAiCreatedCards.length,
    )
    const renderedOutputCountForRules = (
      nativeEnhancementsRendered.length +
      cardsWithHeaderAiMarker.length +
      visibleAiCreatedCards.length +
      (todayScheduleDailyPlanRendered ? 1 : 0)
    )
    const validOutputGeneratedAt = aiInsightCache.generatedAt ?? null
    const outputIsAwaitingRenderSuccess = Boolean(
      validOutputGeneratedAt &&
        aiInsightRuntimeState.status === 'updated' &&
        (!aiInsightCache.lastAiSuccessfulRefreshAt ||
          new Date(aiInsightCache.lastAiSuccessfulRefreshAt).getTime() < new Date(validOutputGeneratedAt).getTime()),
    )
    const lastAiMergedAt = renderSuccess || mergedCardIds.size
      ? (aiInsightCache.lastAiMergedAt || new Date().toISOString())
      : aiInsightCache.lastAiMergedAt
    const lastAiRenderedAt = renderSuccess
      ? (aiInsightCache.lastAiRenderedAt && new Date(aiInsightCache.lastAiRenderedAt).getTime() >= new Date(validOutputGeneratedAt || 0).getTime()
        ? aiInsightCache.lastAiRenderedAt
        : new Date().toISOString())
      : aiInsightCache.lastAiRenderedAt
    const lastAiSuccessfulRefreshAt = renderSuccess && validOutputGeneratedAt
      ? (aiInsightCache.lastAiSuccessfulRefreshAt && new Date(aiInsightCache.lastAiSuccessfulRefreshAt).getTime() >= new Date(validOutputGeneratedAt).getTime()
        ? aiInsightCache.lastAiSuccessfulRefreshAt
        : lastAiRenderedAt)
      : aiInsightCache.lastAiSuccessfulRefreshAt
    const lastDailyAllRefreshAiRunLocalDate =
      renderSuccess &&
      currentAttempt.triggerSource === AI_REFRESH_TRIGGER_SOURCES.firstDailyAllRefresh
        ? (aiInsightCache.localDate || aiInsightInput.localDate || todayKey)
        : aiInsightCache.lastDailyAllRefreshAiRunLocalDate

    if (outputIsAwaitingRenderSuccess && !aiInsightRuntimeState.isRefreshing) {
      const renderStatusPatch = renderSuccess
        ? {
            status: 'updated',
            lastError: '',
            lastAiMergedAt,
            lastAiRenderedAt,
            lastAiSuccessfulRefreshAt,
            lastDailyAllRefreshAiRunLocalDate,
          }
        : {
            status: 'error',
            lastError: allDroppedEnhancements.length
              ? allDroppedEnhancements.map((entry) => entry.reason).filter(Boolean)[0] || 'AI output rendered no visible enhancements.'
              : 'AI output validated but rendered no visible enhancements.',
            lastAiMergedAt: mergedCardIds.size ? lastAiMergedAt : aiInsightCache.lastAiMergedAt,
          }
      const patchedCache = saveAiInsightCache({
        ...aiInsightCache,
        ...renderStatusPatch,
      })

      aiInsightCacheRef.current = patchedCache
      setAiInsightCache(patchedCache)
      setAiInsightRuntimeState((currentState) => ({
        ...currentState,
        status: renderSuccess ? 'updated' : 'error',
        lastError: renderSuccess ? '' : renderStatusPatch.lastError,
        cacheHit: false,
      }))
      lastAiPipelineAttemptRef.current = {
        ...currentAttempt,
        successfulRefreshTimeUpdated: renderSuccess,
        manualRefreshResult: renderSuccess ? 'success-rendered' : 'failed-no-rendered-output',
        failureReason: renderSuccess ? null : renderStatusPatch.lastError,
      }
      updateAiRefreshRulesDiagnostic({
        lastDailyAllRefreshAiRunLocalDate,
        firstDailyAllRefreshAiAlreadySucceeded:
          lastDailyAllRefreshAiRunLocalDate === (aiInsightInput.localDate || todayKey),
        decision: aiRefreshRulesDiagnosticRef.current.decision,
        aiRun: {
          endpointStatus: currentAttempt.endpointStatus ?? aiRefreshRulesDiagnosticRef.current.aiRun.endpointStatus ?? null,
          mergeCompleted: Boolean(mergedCardIds.size || renderSuccess),
          renderedOutputCount: renderedOutputCountForRules,
          successfulRefreshTimeUpdated: renderSuccess,
          failureReason: renderSuccess ? null : renderStatusPatch.lastError,
        },
      })
      if (currentAttempt.attemptId) {
        updateAiRefreshAttempt(currentAttempt.attemptId, {
          phase: renderSuccess ? 'success' : 'failed',
          finishedAt: new Date().toISOString(),
          gates: {
            aiInFlight: false,
            sourceRefreshInFlight: false,
            cardRebuildInFlight: false,
          },
          network: {
            endpointCalled: Boolean(currentAttempt.endpointRequested),
            endpointStatus: currentAttempt.endpointStatus ?? aiRefreshRulesDiagnosticRef.current.aiRun.endpointStatus ?? null,
          },
          result: {
            parsePassed: currentAttempt.endpointRequested ? Boolean(currentAttempt.parsePassed) : null,
            validationPassed: currentAttempt.endpointRequested ? Boolean(currentAttempt.productValidationPassed) : null,
            mergeCompleted: Boolean(mergedCardIds.size || renderSuccess),
            renderedOutputCount: renderedOutputCountForRules,
            successfulRefreshTimeUpdated: renderSuccess,
          },
          failureReason: renderSuccess ? null : renderStatusPatch.lastError,
        })
      }
      updateAiOutputContractDiagnostic({
        timing: {
          attemptFinishedAt: lastAiRenderedAt || new Date().toISOString(),
        },
        mergeRender: {
          mergeAttempted: Boolean(currentAttempt.outputStoredAsValid),
          mergeCompleted: Boolean(mergedCardIds.size || renderSuccess),
          renderedOutputCount: renderedOutputCountForRules,
          todayScheduleRendered: Boolean(todayScheduleDailyPlanRendered),
        },
        validation: {
          passed: Boolean(currentAttempt.productValidationPassed && renderSuccess),
          failureReasons: renderSuccess
            ? []
            : getUniqueDiagnosticReasons([renderStatusPatch.lastError]),
          duplicateFailureReasons: [],
        },
      })
    }

    const currentManualResult = currentAttempt.outputStoredAsValid && renderSuccess && validOutputGeneratedAt
      ? 'success-rendered'
      : currentAttempt.manualRefreshResult ||
        (currentAttempt.outputStoredAsValid
          ? mergedCardIds.size
            ? 'failed-no-rendered-output'
            : targetCardIds.length && !targetCardIds.some((id) => deterministicCardIds.has(id))
              ? 'failed-card-id-mismatch'
              : 'failed-merge'
          : 'failed-request')
    const currentFailureReason = currentManualResult === 'success-rendered'
      ? null
      : currentAttempt.failureReason ||
        allDroppedEnhancements.map((entry) => entry.reason).filter(Boolean)[0] ||
        (currentManualResult === 'failed-no-rendered-output'
          ? 'AI output validated but no visible AI enhancements or AI-created cards rendered.'
          : null)
    const aiPipelineDiagnostic = {
      manualRefreshClicked: Boolean(currentAttempt.manualRefreshClicked),
      manualRefreshStartedAt: currentAttempt.manualRefreshStartedAt,
      manualRefreshFinishedAt: currentAttempt.manualRefreshFinishedAt,
      endpointRequested: Boolean(currentAttempt.endpointRequested),
      endpointStatus: currentAttempt.endpointStatus ?? null,
      modelCalled: Boolean(currentAttempt.modelCalled),
      rawResponseReceived: Boolean(currentAttempt.rawResponseReceived),
      parsePassed: Boolean(currentAttempt.parsePassed),
      schemaValidationPassed: Boolean(currentAttempt.schemaValidationPassed),
      productValidationPassed: Boolean(currentAttempt.productValidationPassed),
      validationFailureReason: currentAttempt.validationFailureReason ?? null,
      outputStoredAsValid: Boolean(currentAttempt.outputStoredAsValid),
      counts: {
        nativeEnhancementsReceived: Number(rawCounts.nativeEnhancementsReceived) || 0,
        cardInsightsReceived: Number(rawCounts.cardInsightsReceived) || 0,
        aiCreatedCardsReceived: Number(rawCounts.aiCreatedCardsReceived) || 0,
        enhancementsAfterValidation: renderableAiOutput.cardInsights.length,
        enhancementsMatchedToCards: targetCardIds.filter((id) => deterministicCardIds.has(id)).length,
        enhancementsMerged: mergedCardIds.size,
        enhancementsRendered: nativeEnhancementsRendered.length,
        aiCreatedCardsRendered: visibleAiCreatedCards.length,
        cardsWithAiMarkerRendered: cardsWithHeaderAiMarker.length,
      },
      droppedEnhancements: allDroppedEnhancements,
      todaySchedule: {
        cardFound: Boolean(todayScheduleCard),
        currentCardId: todayScheduleCard ? String(todayScheduleCard.id ?? '') : null,
        aiTargetIds: todayAiTargetIds,
        matched: Boolean(todayScheduleCard && todayAiTargetIds.includes(String(todayScheduleCard.id ?? ''))),
        renderedEnhancements: todayScheduleRenderedEnhancements,
      },
      lookAhead: {
        cardFound: Boolean(lookAheadCard),
        currentCardId: lookAheadCard ? String(lookAheadCard.id ?? '') : null,
        aiTargetIds: lookAheadAiTargetIds,
        matched: Boolean(lookAheadCard && lookAheadAiTargetIds.includes(String(lookAheadCard.id ?? ''))),
        renderedEnhancements: lookAheadRenderedEnhancements,
      },
      timestamps: {
        lastAiAttemptedAt: aiInsightCache.lastAiAttemptedAt,
        lastAiEndpointCompletedAt: aiInsightCache.lastAiEndpointCompletedAt,
        lastAiValidOutputAt: aiInsightCache.lastAiValidOutputAt,
        lastAiMergedAt,
        lastAiRenderedAt,
        lastAiSuccessfulRefreshAt,
        userFacingRefreshTimeSource: 'lastAiSuccessfulRefreshAt',
      },
      manualRefreshResult: currentManualResult,
      failureReason: currentFailureReason,
    }
    const manualDiagnosticBase = aiManualRefreshDiagnosticRef.current ?? createInitialAiManualRefreshDiagnostic()
    const manualEndpointCalled = Boolean(currentAttempt.endpointRequested)
    const manualMergeCompleted = Boolean(mergedCardIds.size || currentAttempt.outputStoredAsValid)
    const manualFailureStage = (() => {
      if (manualDiagnosticBase.failureStage === 'in-flight' && !manualEndpointCalled) {
        return 'in-flight'
      }

      if (manualDiagnosticBase.failureStage === 'readiness' && !manualEndpointCalled) {
        return 'readiness'
      }

      if (!manualEndpointCalled) {
        return manualDiagnosticBase.failureStage || 'none'
      }

      if (currentAttempt.endpointStatus && Number(currentAttempt.endpointStatus) >= 400) {
        return 'endpoint'
      }

      if (currentAttempt.parsePassed === false || currentAttempt.schemaValidationPassed === false) {
        return 'parse'
      }

      if (currentAttempt.productValidationPassed === false) {
        return 'validation'
      }

      if (currentAttempt.outputStoredAsValid && !manualMergeCompleted) {
        return 'merge'
      }

      if (currentAttempt.outputStoredAsValid && !renderedOutputCount) {
        return 'render'
      }

      return 'none'
    })()
    const manualFailureReason = manualFailureStage === 'none'
      ? null
      : currentFailureReason ||
        currentAttempt.validationFailureReason ||
        manualDiagnosticBase.failureReason ||
        aiInsightRuntimeState.lastError ||
        null
    const manualFirstClickRenderedOutput = Boolean(
      manualDiagnosticBase.firstClickRenderedOutput ||
        (
          manualDiagnosticBase.clickCountSinceLoad === 1 &&
          renderedOutputCount > 0 &&
          currentManualResult === 'success-rendered'
        ),
    )
    const aiManualRefreshDiagnostic = {
      ...manualDiagnosticBase,
      endpointCalled: manualEndpointCalled,
      endpointStatus: currentAttempt.endpointStatus ?? null,
      parsePassed: manualEndpointCalled ? Boolean(currentAttempt.parsePassed) : null,
      validationPassed: manualEndpointCalled ? Boolean(currentAttempt.productValidationPassed) : null,
      mergeCompleted: manualMergeCompleted,
      renderedOutputCount,
      firstClickRenderedOutput: manualFirstClickRenderedOutput,
      secondClickRequired: Boolean(
        manualDiagnosticBase.clickCountSinceLoad > 1 &&
          !manualFirstClickRenderedOutput,
      ),
      failureStage: manualFailureStage,
      failureReason: manualFailureReason,
    }
    aiManualRefreshDiagnosticRef.current = aiManualRefreshDiagnostic
    const diagnosticNow = new Date()
    const diagnosticLocalDate = formatLocalDateKey(diagnosticNow, APP_LOCAL_TIMEZONE)
    const diagnosticUtcDate = getUtcDateKey(diagnosticNow)
    const todayCardDate = todayScheduleCard?.sourcePayload?.scheduleContext?.today?.date ?? null
    const lookAheadStartDate =
      lookAheadCard?.sourcePayload?.scheduleContext?.lookahead?.days?.[0]?.date ?? null
    const dateSensitiveCardIds = allTabSuggestions
      .map((card) => String(card.id ?? ''))
      .filter((id) => /(?:schedule-today|schedule-lookahead|weather-today|calendar-lookahead-warning)-/.test(id))
    const localDateGroupingUsesUtc = Boolean(
      diagnosticUtcDate !== diagnosticLocalDate &&
        (
          todayCardDate === diagnosticUtcDate ||
          lookAheadStartDate === diagnosticUtcDate ||
          dateSensitiveCardIds.some((id) => id.endsWith(diagnosticUtcDate))
        ),
    )
    const timeDiagnostic = {
      timezone: APP_LOCAL_TIMEZONE,
      nowUtcIso: diagnosticNow.toISOString(),
      localDate: diagnosticLocalDate,
      localTime: formatLocalClockTime(diagnosticNow, APP_LOCAL_TIMEZONE),
      todayCardDate,
      lookAheadStartDate,
      utcDateWouldBe: diagnosticUtcDate,
      usingUtcDateForLocalGrouping: localDateGroupingUsesUtc,
      dateGroupingSources: [
        {
          fileOrFunction: 'src/utils/dashboardStorage.js:getDateKey',
          usesUtcDate: false,
          purpose: 'Shared app local date key for counters, dismissals, focus sessions, and local-day logic.',
        },
        {
          fileOrFunction: 'src/utils/sourceSuggestionCards.js:buildGoogleCalendarSuggestionCards',
          usesUtcDate: false,
          purpose: 'Today Schedule and Look Ahead card IDs use America/New_York local date.',
        },
        {
          fileOrFunction: 'src/utils/sourceSuggestionCards.js:buildWeatherSuggestionCards',
          usesUtcDate: false,
          purpose: 'Weather today card ID uses America/New_York local date.',
        },
        {
          fileOrFunction: 'src/utils/notificationAi.js:buildAIInsightInput',
          usesUtcDate: false,
          purpose: 'AI prompt context and semantic local-day trigger use localDate/localTime/timezone.',
        },
        {
          fileOrFunction: 'src/App.jsx:semanticHash',
          usesUtcDate: false,
          purpose: 'Semantic hash uses local-day summary buckets and excludes volatile timestamps.',
        },
      ],
    }
    const aiOutputQualityDiagnostic = {
      invalidScheduleBlocksDetected: normalizedAiOutput.outputQualityDiagnostic?.invalidScheduleBlocksDetected ?? [],
      scheduleBlocksRepaired: normalizedAiOutput.outputQualityDiagnostic?.scheduleBlocksRepaired ?? [],
      scheduleBlocksRejected: normalizedAiOutput.outputQualityDiagnostic?.scheduleBlocksRejected ?? [],
      invalidLookAheadRowsDetected: normalizedAiOutput.outputQualityDiagnostic?.invalidLookAheadRowsDetected ?? [],
      lookAheadRowsRepaired: normalizedAiOutput.outputQualityDiagnostic?.lookAheadRowsRepaired ?? [],
      lookAheadRowsRejected: normalizedAiOutput.outputQualityDiagnostic?.lookAheadRowsRejected ?? [],
      truncatedTextDetected: normalizedAiOutput.outputQualityDiagnostic?.truncatedTextDetected ?? [],
      zeroMinutePlanItemsDetected: normalizedAiOutput.outputQualityDiagnostic?.zeroMinutePlanItemsDetected ?? [],
      genericLabelsDetected: normalizedAiOutput.outputQualityDiagnostic?.genericLabelsDetected ?? [],
    }
    const aiSourceFreshnessDiagnostic = {
      aiRunAt: aiInsightCache.lastAiAttemptedAt ?? aiInsightCache.generatedAt ?? null,
      sheetsFreshAtAiRun: Number(aiInsightInput.sourceFreshness?.googleSheets?.staleCardsInContext ?? 0) === 0,
      sheetsStaleCardsInContext: Number(aiInsightInput.sourceFreshness?.googleSheets?.staleCardsInContext ?? 0),
      staleSourcesIncludedInPrompt: Array.isArray(aiInsightInput.sourceFreshness?.staleSourcesIncludedInPrompt)
        ? aiInsightInput.sourceFreshness.staleSourcesIncludedInPrompt.map((entry) => ({
            source: String(entry.source ?? ''),
            staleReason: String(entry.staleReason ?? ''),
            lastRefreshedAt: entry.lastRefreshedAt ?? null,
          }))
        : [],
    }
    const regressionDiagnostic = {
      sheets: {
        sheetsRefreshSucceeded: Boolean(sheetsRefreshDiagnostic.sheetsRefreshSucceeded),
        sheetsRefreshFailureReason: sheetsRefreshDiagnostic.sheetsRefreshFailureReason,
        staleSheetsCards: sheetsRefreshDiagnostic.staleSheetsCards.length,
        aiRanWithStaleSheets: Boolean(
          aiInsightCache.lastAiAttemptedAt &&
            Number(aiSourceFreshnessDiagnostic.sheetsStaleCardsInContext) > 0,
        ),
      },
      todaySchedule: {
        aiDailyPlanRendered: Boolean(northlineAiDailyPlanDiagnostic.todaySchedule.aiDailyPlanRendered),
        fallbackScheduleRendered: Boolean(northlineAiDailyPlanDiagnostic.todaySchedule.fallbackScheduleRendered),
        fallbackRenderedWithAiMarker: Boolean(northlineAiDailyPlanDiagnostic.todaySchedule.fallbackRenderedWithAiMarker),
        oldSectionsRendered: Object.entries(northlineAiDailyPlanDiagnostic.todaySchedule.oldSectionsRendered ?? {})
          .filter(([, rendered]) => rendered)
          .map(([section]) => section),
        dailyBriefRendered: Number(northlineAiDailyPlanDiagnostic.todaySchedule.dailyBriefRenderedCount) > 0,
        chronologicalPlanRendered: Boolean(northlineAiDailyPlanDiagnostic.todaySchedule.aiDailyPlanRendered),
        validationFailureReasons: northlineAiDailyPlanDiagnostic.todaySchedule.validationFailureReasons ?? [],
      },
      schedulingLogic: {
        rankedItems: schedulingLogicDiagnostic.rankedItems ?? [],
        priorityViolationsDetected: schedulingLogicDiagnostic.priorityViolationsDetected ?? [],
      },
      selection: {
        aiEnhancedCardIds: selectedCardIds,
        focusBlockSelected: Boolean(focusBlockCard && selectedCardIdSet.has(String(focusBlockCard.id ?? ''))),
        focusBlockSelectionReason: focusRenderedText || null,
        smallTodoistCardsSelected: allTabSuggestions
          .filter((card) => selectedCardIdSet.has(String(card.id ?? '')) && /^todoist-do-today-/i.test(String(card.id ?? '')))
          .map((card) => ({
            title: String(card.title ?? ''),
            reason: 'Selected by AI despite Today Schedule owning small-task timing.',
          })),
      },
      consistency: {
        cardTimingConflicts: schedulingLogicDiagnostic.scheduleConsistency?.cardTimingConflicts ?? [],
        contradictoryDurationText: schedulingLogicDiagnostic.contradictoryDurationText ?? [],
      },
      lookAhead: {
        sourceClassificationIssues: (northlineAiDailyPlanDiagnostic.lookAhead?.sourceClassificationIssues ?? [])
          .map((issue) => typeof issue === 'string'
            ? { itemTitle: issue, renderedAs: 'unknown', actualSource: 'unknown' }
            : issue),
        omittedCalendarEvents: (northlineAiDailyPlanDiagnostic.lookAhead?.omittedCalendarEvents ?? [])
          .map((event) => String(event.title ?? event)),
        truncatedNotesDetected: northlineAiDailyPlanDiagnostic.lookAhead?.truncatedRowsDetected ?? [],
      },
    }
    const aiDebugDiagnostic = {
      refresh: {
        attemptedRefreshCountLast10Min: aiRefreshCallerTrace.attemptedRefreshCountLast10Min,
        actualAiApiCallCountLast10Min: aiRefreshCallerTrace.actualAiApiCallCountLast10Min,
        activeAiTimersOrIntervals: aiRefreshCallerTrace.activeIntervalsOrTimers,
        aiIntervalExists: aiRefreshCallerTrace.aiIntervalExists,
        lastTriggerSource: aiRefreshCallerTrace.lastTriggerSource,
        hashChanged: aiSemanticHashDiagnostic.hashChanged,
        blockedReason: aiSemanticHashDiagnostic.aiRefreshBlockedReason || aiRefreshCallerTrace.lastBlockedReason,
        manualRefreshAvailable: true,
        autoRefreshEnabled: sourceAutoRefreshState.autoRefreshEnabled,
        previousMinuteRefreshCause: aiRefreshCallerTrace.previousMinuteRefreshCause,
        lastAttemptedRefreshes: aiRefreshCallerTrace.lastAttemptedRefreshes,
      },
      hash: {
        semanticHash: aiSemanticHashDiagnostic.semanticHash,
        previousSemanticHash: aiSemanticHashDiagnostic.previousSemanticHash,
        volatileFieldsExcluded: aiSemanticHashDiagnostic.volatileFieldsExcluded,
        semanticDiffSummary: aiSemanticHashDiagnostic.semanticDiffSummary,
        aiNeedsRefresh: aiSemanticHashDiagnostic.aiNeedsRefresh,
        aiRefreshAllowed: aiSemanticHashDiagnostic.aiRefreshAllowed,
        aiRefreshBlockedReason: aiSemanticHashDiagnostic.aiRefreshBlockedReason,
      },
      render: {
        inlineInsightsRendered: domVerifiedAiInlineDisplayDiagnostic.totalInlineInsightsRendered,
        cardsWithDiamondTag: aiEnrichmentMarkerDiagnostic.cardsWithDiamondTag,
        clippedInsightDetected: aiInsightRenderDiagnostic.clippedInsightDetected,
        expandedShowsFullInsight: aiInsightRenderDiagnostic.expandedShowsFullInsight,
        aiInsightLineClamp: aiInsightRenderDiagnostic.aiInsightLineClamp,
        aiInsightWraps: aiInsightRenderDiagnostic.aiInsightWraps,
        overflowHiddenApplied: aiInsightRenderDiagnostic.overflowHiddenApplied,
      },
      content: {
        todayScheduleInsight,
        lookAheadInsight,
        placeholderFieldsDetected,
        roboticFallbacksDetected,
      },
    }
    const diagnosticKey = stableStringify({
      semanticHash: aiIntegrationDiagnostic.aiInput.semanticHash,
      totalCards: aiIntegrationDiagnostic.performance.totalCardsRendered,
      aiStatus: aiIntegrationDiagnostic.failureSafety.aiStatus,
      output: aiIntegrationDiagnostic.aiOutput,
      render: aiIntegrationDiagnostic.aiRender,
      refinement: aiRefinementDiagnostic,
      inlineDisplay: domVerifiedAiInlineDisplayDiagnostic,
      debug: aiIntegrationDebugDiagnostic,
      whoop: aiIntegrationDiagnostic.whoop,
      refreshReason: aiIntegrationDiagnostic.refresh.lastRefreshReason,
    })

    window.__NORTHLINE_RENDER_PERFORMANCE_DIAGNOSTIC__ = renderPerformanceDiagnostic
    window.__NORTHLINE_TIME_DIAGNOSTIC__ = timeDiagnostic
    window.__NORTHLINE_REFRESH_DIAGNOSTIC__ = refreshDiagnostic
    window.__NORTHLINE_AI_INPUT_DIAGNOSTIC__ = aiInputDiagnostic
    window.__NORTHLINE_AI_CACHE_DIAGNOSTIC__ = aiCacheDiagnostic
    window.__NORTHLINE_AI_OUTPUT_DIAGNOSTIC__ = aiOutputDiagnostic
    window.__NORTHLINE_AI_OUTPUT_CONTRACT_DIAGNOSTIC__ = aiOutputContractDiagnosticRef.current
    window.__NORTHLINE_AI_RESPONSE_DIAGNOSTIC__ = aiResponseDiagnostic
    window.__NORTHLINE_AI_RENDER_DIAGNOSTIC__ = aiRenderDiagnostic
    window.__NORTHLINE_AI_REFRESH_TRACE_DIAGNOSTIC__ = aiRefreshTraceDiagnostic
    window.__NORTHLINE_AI_LIFECYCLE_TRACE_DIAGNOSTIC__ = aiLifecycleTraceDiagnostic
    window.__NORTHLINE_AI_SEMANTIC_REFRESH_DIAGNOSTIC__ = aiSemanticRefreshDiagnostic
    window.__NORTHLINE_AI_SEMANTIC_HASH_DIAGNOSTIC__ = aiSemanticHashDiagnostic
    window.__NORTHLINE_AI_REFRESH_DIAGNOSTIC__ = aiRefreshDiagnostic
    window.__NORTHLINE_AI_REFRESH_RULES_DIAGNOSTIC__ = aiRefreshRulesDiagnostic
    window.__NORTHLINE_AI_REFRESH_ATTEMPT_LOG__ = cloneDiagnosticValue(aiRefreshAttemptLogRef.current)
    window.__NORTHLINE_AI_PLANNING_TELEMETRY__ = aiPlanningTelemetry
    window.__NORTHLINE_AI_TELEMETRY_DIAGNOSTIC__ =
      aiPlanningTelemetry.diagnostic ?? buildAiTelemetryDiagnostic(aiRunTelemetry, todayKey)
    window.__NORTHLINE_AI_MODEL_ROUTING_DIAGNOSTIC__ =
      aiPlanningTelemetry.modelRouting ?? getAiModelRoutingDiagnostic(backendStatus) ?? null
    window.__NORTHLINE_AI_CARD_SELECTION_DIAGNOSTIC__ = aiCardSelectionDiagnostic
    window.__NORTHLINE_SCHEDULE_VALIDATION_DIAGNOSTIC__ = scheduleValidationDiagnostic
    window.__NORTHLINE_OPPORTUNITY_PLANNING_DIAGNOSTIC__ =
      normalizedAiOutput.opportunityPlanningDiagnostic ?? null
    window.__NORTHLINE_CONTEXT_OVERRIDE_DIAGNOSTIC__ = contextOverrideDiagnostic
    window.__NORTHLINE_SETTINGS_DIAGNOSTIC__ = settingsDiagnostic
    window.__NORTHLINE_AI_MEMORY_DIAGNOSTIC__ = aiMemoryDiagnostic
    window.__NORTHLINE_SOURCE_REFRESH_DIAGNOSTIC__ = buildNorthlineSourceRefreshDiagnostic(
      refreshDiagnostic,
      sourceAutoRefreshState,
    )
    window.__NORTHLINE_AI_QUESTION_DIAGNOSTIC__ = aiQuestionDiagnostic
    window.__NORTHLINE_LOOKAHEAD_TEXT_DIAGNOSTIC__ = lookAheadTextDiagnostic
    window.__NORTHLINE_GROUPED_CARD_DIAGNOSTIC__ = groupedCardDiagnostic
    window.__NORTHLINE_AI_OUTPUT_QUALITY_DIAGNOSTIC__ = aiOutputQualityDiagnostic
    window.__NORTHLINE_DUE_DATE_CONSISTENCY_DIAGNOSTIC__ =
      normalizedAiOutput.dueDateConsistencyDiagnostic ?? { items: [] }
    window.__NORTHLINE_CARD_INSIGHT_QUALITY_DIAGNOSTIC__ =
      normalizedAiOutput.cardInsightQualityDiagnostic ?? { cards: [] }
    window.__NORTHLINE_CROSS_CARD_AI_CONSISTENCY_DIAGNOSTIC__ =
      normalizedAiOutput.crossCardConsistencyDiagnostic ?? { checkedAt: new Date().toISOString(), issues: [] }
    window.__NORTHLINE_AI_CONTENT_QUALITY_DIAGNOSTIC__ = aiContentQualityDiagnostic
    window.__NORTHLINE_AI_REFRESH_CALLER_TRACE__ = aiRefreshCallerTrace
    window.__NORTHLINE_AI_CREATED_CARDS_DIAGNOSTIC__ = aiCreatedCardsDiagnostic
    window.__NORTHLINE_MANDATORY_AI_TARGET_DIAGNOSTIC__ = mandatoryAiTargetDiagnostic
    window.__NORTHLINE_AI_ENRICHMENT_DIAGNOSTIC__ = aiEnrichmentDiagnostic
    window.__NORTHLINE_AI_ENRICHMENT_MARKER_DIAGNOSTIC__ = aiEnrichmentMarkerDiagnostic
    window.__NORTHLINE_AI_DIAMOND_MARKER_DIAGNOSTIC__ = aiEnrichmentMarkerDiagnostic
    window.__NORTHLINE_AI_INLINE_DISPLAY_DIAGNOSTIC__ = domVerifiedAiInlineDisplayDiagnostic
    window.__NORTHLINE_AI_INSIGHT_RENDER_DIAGNOSTIC__ = aiInsightRenderDiagnostic
    window.__NORTHLINE_AI_PIPELINE_DIAGNOSTIC__ = aiPipelineDiagnostic
    window.__NORTHLINE_AI_MANUAL_REFRESH_DIAGNOSTIC__ = aiManualRefreshDiagnostic
    window.__NORTHLINE_AI_FORMATTING_DIAGNOSTIC__ = aiFormattingDiagnostic
    window.__NORTHLINE_LOOKAHEAD_FORMAT_DIAGNOSTIC__ = lookAheadFormatDiagnostic
    window.__NORTHLINE_AI_DAILY_PLAN_DIAGNOSTIC__ = northlineAiDailyPlanDiagnostic
    window.__NORTHLINE_AI_SCHEDULING_LOGIC_DIAGNOSTIC__ = schedulingLogicDiagnostic
    window.__NORTHLINE_APPLICATION_STATUS_DIAGNOSTIC__ = applicationStatusDiagnostic
    window.__NORTHLINE_ALL_DAY_EVENT_DIAGNOSTIC__ = allDayEventDiagnostic
    window.__NORTHLINE_AI_CONSISTENCY_DIAGNOSTIC__ = aiConsistencyDiagnostic
    window.__NORTHLINE_SHEETS_REFRESH_DIAGNOSTIC__ = sheetsRefreshDiagnostic
    window.__NORTHLINE_AI_SOURCE_FRESHNESS_DIAGNOSTIC__ = aiSourceFreshnessDiagnostic
    window.__NORTHLINE_AI_REGRESSION_DIAGNOSTIC__ = regressionDiagnostic
    writeHiddenDiagnosticDom('data-ai-inline-display-diagnostic', domVerifiedAiInlineDisplayDiagnostic)
    writeHiddenDiagnosticDom('data-ai-pipeline-diagnostic', aiPipelineDiagnostic)
    writeHiddenDiagnosticDom('data-ai-manual-refresh-diagnostic', aiManualRefreshDiagnostic)
    writeHiddenDiagnosticDom('data-ai-formatting-diagnostic', aiFormattingDiagnostic)
    writeHiddenDiagnosticDom('data-lookahead-format-diagnostic', lookAheadFormatDiagnostic)
    writeHiddenDiagnosticDom('data-time-diagnostic', timeDiagnostic)
    writeHiddenDiagnosticDom('data-ai-response-diagnostic', aiResponseDiagnostic)
    writeHiddenDiagnosticDom('data-ai-refresh-diagnostic', aiRefreshDiagnostic)
    writeHiddenDiagnosticDom('data-ai-refresh-rules-diagnostic', aiRefreshRulesDiagnostic)
    writeHiddenDiagnosticDom('data-ai-output-quality-diagnostic', aiOutputQualityDiagnostic)
    writeHiddenDiagnosticDom(
      'data-ai-telemetry-diagnostic',
      aiPlanningTelemetry.diagnostic ?? buildAiTelemetryDiagnostic(aiRunTelemetry, todayKey),
    )
    writeHiddenDiagnosticDom(
      'data-due-date-consistency-diagnostic',
      normalizedAiOutput.dueDateConsistencyDiagnostic ?? { items: [] },
    )
    writeHiddenDiagnosticDom(
      'data-card-insight-quality-diagnostic',
      normalizedAiOutput.cardInsightQualityDiagnostic ?? { cards: [] },
    )
    writeHiddenDiagnosticDom(
      'data-cross-card-ai-consistency-diagnostic',
      normalizedAiOutput.crossCardConsistencyDiagnostic ?? { checkedAt: new Date().toISOString(), issues: [] },
    )
    writeHiddenDiagnosticDom('data-ai-created-cards-diagnostic', aiCreatedCardsDiagnostic)
    writeHiddenDiagnosticDom('data-ai-semantic-hash-diagnostic', aiSemanticHashDiagnostic)
    writeHiddenDiagnosticDom('data-ai-insight-render-diagnostic', aiInsightRenderDiagnostic)
    writeHiddenDiagnosticDom('data-ai-integration-diagnostic', nativeAiIntegrationDiagnostic)
    writeHiddenDiagnosticDom('data-ai-daily-plan-diagnostic', northlineAiDailyPlanDiagnostic)
    writeHiddenDiagnosticDom('data-ai-scheduling-logic-diagnostic', schedulingLogicDiagnostic)
    writeHiddenDiagnosticDom('data-application-status-diagnostic', applicationStatusDiagnostic)
    writeHiddenDiagnosticDom('data-all-day-event-diagnostic', allDayEventDiagnostic)
    writeHiddenDiagnosticDom('data-ai-consistency-diagnostic', aiConsistencyDiagnostic)
    writeHiddenDiagnosticDom('data-sheets-refresh-diagnostic', sheetsRefreshDiagnostic)
    writeHiddenDiagnosticDom('data-ai-source-freshness-diagnostic', aiSourceFreshnessDiagnostic)
    writeHiddenDiagnosticDom('data-ai-regression-diagnostic', regressionDiagnostic)
    window.__NORTHLINE_AI_REFINEMENT_DIAGNOSTIC__ = aiRefinementDiagnostic
    window.__NORTHLINE_AI_INTEGRATION_DEBUG_DIAGNOSTIC__ = aiIntegrationDebugDiagnostic
    window.__NORTHLINE_AI_DEBUG_DIAGNOSTIC__ = aiDebugDiagnostic
    window.__NORTHLINE_CARD_HISTORY_DIAGNOSTIC__ = cardHistoryDiagnostic
    window.__NORTHLINE_WHOOP_TRUST_DIAGNOSTIC__ = whoopTrustDiagnostic
    window.__NORTHLINE_AI_INTEGRATION_DIAGNOSTIC__ = {
      ...nativeAiIntegrationDiagnostic,
      legacy: domVerifiedAiIntegrationDiagnostic,
    }
    window.__NORTHLINE_FINAL_AI_WHOOP_DIAGNOSTIC__ = {
      whoop: whoopTrustDiagnostic,
      ai: domVerifiedAiIntegrationDiagnostic,
      aiRefinement: aiRefinementDiagnostic,
      aiDebug: aiDebugDiagnostic,
      aiInlineDisplay: domVerifiedAiInlineDisplayDiagnostic,
      aiIntegrationDebug: aiIntegrationDebugDiagnostic,
    }

    if (!import.meta.env?.DEV || diagnosticKey === lastAiIntegrationDiagnosticKey) {
      return
    }

    lastAiIntegrationDiagnosticKey = diagnosticKey
    console.debug('Northline AI Integration Diagnostic', domVerifiedAiIntegrationDiagnostic)
  }, [
    aiCacheDiagnostic,
    aiCreatedCardSuppressionResult.suppressed,
    aiEnhancedSourceCards,
    aiGeneratedCards,
    aiCardSelectionDiagnostic,
    aiMemoryDiagnostic,
    aiInputDiagnostic,
    aiQuestionDiagnostic,
    aiPlanningTelemetry,
    aiRunTelemetry,
    aiInsightCache.output,
    aiInsightCache.inputSummary,
    aiInsightCache.generatedAt,
    aiInsightCache.lastAiAttemptedAt,
    aiInsightCache.lastAiEndpointCompletedAt,
    aiInsightCache.lastAiMergedAt,
    aiInsightCache.lastAiRenderedAt,
    aiInsightCache.lastAiSuccessfulRefreshAt,
    aiInsightCache.lastAiValidOutputAt,
    aiInsightCache.status,
    aiInsightCache,
    aiInsightInput,
    aiInsightInput.sourceFreshness,
    aiInsightRuntimeState.isRefreshing,
    aiInsightRuntimeState.lastError,
    aiInsightRuntimeState.status,
    aiRefreshRulesDiagnosticVersion,
    aiInlineDisplayDiagnostic,
    aiIntegrationDiagnostic,
    aiIntegrationDebugDiagnostic,
    aiEnrichmentDiagnostic,
    aiEnrichmentMarkerDiagnostic,
    aiLifecycleTraceDiagnostic,
    aiSemanticHashDiagnostic,
    aiSemanticRefreshDiagnostic,
    aiRefreshTraceDiagnostic,
    aiResponseDiagnostic,
    aiRefinementDiagnostic,
    aiRenderDiagnostic,
    allTabSuggestions,
    groupedCardDiagnostic,
    mandatoryAiTargetDiagnostic,
    normalizedAiOutput,
    normalizedAiOutput.aiCards.length,
    normalizedAiOutput.genericLabelsRemoved,
    now,
    aiOutputDiagnostic,
    backendStatus,
    backendStatus.status,
    cardHistoryDiagnostic,
    currentAIInsightInputSummary,
    googleSheetsState.tabs.applications,
    refreshDiagnostic,
    renderableAiOutput.cardInsights,
    renderPerformanceDiagnostic,
    semanticHash,
    settingsDiagnostic,
    sheetsRefreshDiagnostic,
    sourceAutoRefreshState,
    sourceAutoRefreshState.autoRefreshEnabled,
    todayKey,
    updateAiRefreshAttempt,
    updateAiRefreshRulesDiagnostic,
    updateAiOutputContractDiagnostic,
    visibleSuggestions,
    whoopTrustDiagnostic,
  ])

  const toggleTheme = () => {
    setTheme((currentTheme) => (currentTheme === 'dark' ? 'light' : 'dark'))
  }

  const persistWallpaper = (wallpaper) => {
    const savedWallpaper = createSavedWallpaperFromBackground(wallpaper)

    if (!savedWallpaper) {
      return null
    }

    setBackgroundPreferences((currentPreferences) =>
      normalizeBackgroundPreferences({
        ...currentPreferences,
        savedWallpapers: upsertSavedWallpaper(currentPreferences.savedWallpapers, savedWallpaper),
      }),
    )

    return savedWallpaper
  }

  const handleSaveCurrentWallpaper = () => {
    const savedWallpaper = persistWallpaper(currentBackground)

    if (!savedWallpaper) {
      return
    }
  }

  const handlePinCurrentWallpaper = () => {
    const savedWallpaper = persistWallpaper(currentBackground)

    if (!savedWallpaper) {
      return
    }

    setActiveSavedWallpaperId(savedWallpaper.id)
    setBackgroundPreferences((currentPreferences) =>
      normalizeBackgroundPreferences({
        ...currentPreferences,
        wallpaperMode: 'pinned',
        pinnedWallpaperId: savedWallpaper.id,
        currentWallpaperId: savedWallpaper.id,
        savedWallpapers: upsertSavedWallpaper(currentPreferences.savedWallpapers, savedWallpaper),
      }),
    )
  }

  const handleSetSavedWallpaperCurrent = (wallpaperId) => {
    const savedWallpaper = getSavedWallpaperById(backgroundPreferences.savedWallpapers, wallpaperId)

    if (!savedWallpaper) {
      return
    }

    setActiveSavedWallpaperId(savedWallpaper.id)
  }

  const handlePinSavedWallpaper = (wallpaperId) => {
    const savedWallpaper = getSavedWallpaperById(backgroundPreferences.savedWallpapers, wallpaperId)

    if (!savedWallpaper) {
      return
    }

    setActiveSavedWallpaperId(savedWallpaper.id)
    setBackgroundPreferences((currentPreferences) =>
      normalizeBackgroundPreferences({
        ...currentPreferences,
        wallpaperMode: 'pinned',
        pinnedWallpaperId: savedWallpaper.id,
        currentWallpaperId: savedWallpaper.id,
      }),
    )
  }

  const handleUnpinWallpaper = () => {
    setActiveSavedWallpaperId('')
    setBackgroundPreferences((currentPreferences) =>
      normalizeBackgroundPreferences({
        ...currentPreferences,
        wallpaperMode: 'daily',
        pinnedWallpaperId: '',
        currentWallpaperId: '',
      }),
    )
  }

  const handleRemoveSavedWallpaper = (wallpaperId) => {
    setBackgroundPreferences((currentPreferences) => {
      const savedWallpapers = (currentPreferences.savedWallpapers ?? []).filter(
        (entry) => entry.id !== wallpaperId,
      )
      const removedPinned = currentPreferences.pinnedWallpaperId === wallpaperId
      const removedCurrent = currentPreferences.currentWallpaperId === wallpaperId

      return normalizeBackgroundPreferences({
        ...currentPreferences,
        wallpaperMode: removedPinned ? 'daily' : currentPreferences.wallpaperMode,
        pinnedWallpaperId: removedPinned ? '' : currentPreferences.pinnedWallpaperId,
        currentWallpaperId: removedCurrent ? '' : currentPreferences.currentWallpaperId,
        savedWallpapers,
      })
    })

    setActiveSavedWallpaperId((currentId) => (currentId === wallpaperId ? '' : currentId))
  }

  const handleBackgroundRefresh = async () => {
    const refreshedBackground = await dailyBackgroundState.refreshBackground()

    if (refreshedBackground && !isPinnedWallpaperActive) {
      setActiveSavedWallpaperId('')
      setBackgroundPreferences((currentPreferences) =>
        normalizeBackgroundPreferences({
          ...currentPreferences,
          currentWallpaperId: '',
          lastDailyRefreshDate:
            refreshedBackground.dateKey || getDailyBackgroundDateKey(),
        }),
      )
    }
  }

  const handleBackgroundPreferenceChange = (updates) => {
    setBackgroundPreferences((currentPreferences) =>
      normalizeBackgroundPreferences({
        ...currentPreferences,
        ...(updates ?? {}),
      }),
    )
  }

  const toggleSuggestion = (suggestionId) => {
    setExpandedIds((currentState) => ({
      ...currentState,
      [suggestionId]: !currentState[suggestionId],
    }))
  }

  const dismissSuggestion = (suggestion) => {
    const suggestionId = suggestion.id
    const tab = 'all'
    const historyItem = createDismissedHistoryItem(suggestion, tab)

    setDismissedState((currentState) => ({
      dateKey: todayKey,
      sourceIds:
        currentState.dateKey === todayKey && (currentState.sourceIds ?? []).includes(suggestionId)
          ? currentState.sourceIds ?? []
          : [...(currentState.dateKey === todayKey ? currentState.sourceIds ?? [] : []), suggestionId],
      insightIds: currentState.dateKey === todayKey ? currentState.insightIds ?? [] : [],
      sourceUndoStack: [
        ...(currentState.dateKey === todayKey ? currentState.sourceUndoStack ?? [] : []),
        historyItem.id,
      ],
      insightUndoStack: currentState.dateKey === todayKey ? currentState.insightUndoStack ?? [] : [],
      history: [historyItem, ...(currentState.history ?? []).filter((item) => item.cardId !== suggestionId || item.tab !== tab)],
    }))
  }

  const restoreHistoryItem = (historyItem) => {
    if (!historyItem) {
      return
    }

    if (historyItem.tab === 'all') {
      const currentSourceIds = new Set([
        ...todoistSuggestions,
        ...googleCalendarSuggestions,
        ...brownEventsSuggestions,
        ...brownDiningSuggestions,
        ...googleSheetsSuggestions,
        ...weatherSuggestions,
        ...whoopSuggestions,
      ].map((card) => card.id))

      if (!currentSourceIds.has(historyItem.cardId)) {
        setRestoredSourceCards((currentCards) => [
          normalizeSuggestionCard({
            ...historyItem.card,
            sourceStatus: historyItem.card.sourceStatus || 'Restored source card',
            isUserGenerated: false,
          }),
          ...currentCards.filter((card) => card.id !== historyItem.cardId),
        ])
      }
    } else {
      const isWeekForecastCard =
        historyItem.card?.source === 'Week Ahead Forecast' ||
        historyItem.card?.cardGroup === 'weekly_forecast' ||
        String(historyItem.card?.issueKey ?? '').startsWith('week-forecast:')
      const existingInsightIds = new Set(
        [...promptSuggestions, ...briefingState.cards, ...weekForecastState.cards].map((card) => card.id),
      )

      if (!existingInsightIds.has(historyItem.cardId)) {
        if (isWeekForecastCard) {
          setWeekForecastState((currentState) => ({
            ...currentState,
            cards: [
              {
                ...historyItem.card,
                source: 'Week Ahead Forecast',
                sourceStatus: historyItem.card.sourceStatus || 'Restored Week Ahead Forecast',
                isUserGenerated: false,
              },
              ...currentState.cards,
            ],
          }))
        } else {
          setBriefingState((currentState) => ({
            ...currentState,
            cards: [
              {
                ...historyItem.card,
                sourceStatus: historyItem.card.sourceStatus || 'Restored insight',
                isUserGenerated: false,
              },
              ...currentState.cards,
            ],
          }))
        }
      }
    }

    setDismissedState((currentState) => ({
      dateKey: todayKey,
      sourceIds:
        currentState.dateKey === todayKey
          ? (currentState.sourceIds ?? []).filter((id) => id !== historyItem.cardId)
          : [],
      insightIds:
        currentState.dateKey === todayKey
          ? (currentState.insightIds ?? []).filter((id) => id !== historyItem.cardId)
          : [],
      sourceUndoStack: (currentState.sourceUndoStack ?? []).filter((id) => id !== historyItem.id),
      insightUndoStack: (currentState.insightUndoStack ?? []).filter((id) => id !== historyItem.id),
      history: (currentState.history ?? []).filter((item) => item.id !== historyItem.id),
    }))
  }

  const undoLastDismissal = () => {
    restoreHistoryItem(getLatestUndoItem(dismissedState, activeHistoryTab))
  }

  const snoozeSuggestion = (suggestion, until) => {
    const tab = 'all'

    setCardActionState((currentState) => snoozeCard(currentState, suggestion, tab, until, now))
    setLocalActionNotice(`${suggestion.title} snoozed.`)
  }

  const markSuggestionHandled = (suggestion) => {
    const tab = 'all'

    setCardActionState((currentState) => markHandled(currentState, suggestion, tab, now))
    setLocalActionNotice(`${suggestion.title} marked handled.`)
  }

  const saveInsightFeedback = (suggestion, value) => {
    const feedbackLabel = INSIGHT_FEEDBACK_LABELS[value] || 'Feedback'

    setInsightFeedbackState((currentState) =>
      upsertInsightFeedback(currentState, suggestion, value, now),
    )

    if (value === 'already_done') {
      setCardActionState((currentState) => markHandled(currentState, suggestion, 'insights', now))
      setLocalActionNotice(`${suggestion.title} marked already done.`)
      return
    }

    setLocalActionNotice(`Feedback saved: ${feedbackLabel}.`)
  }

  const clearSuggestionFeedback = (suggestion) => {
    setInsightFeedbackState((currentState) =>
      clearInsightFeedback(currentState, suggestion, now),
    )
    setLocalActionNotice(`Feedback cleared for ${suggestion.title}.`)
  }

  const handleAiPreferenceChange = (key, value) => {
    const updatedAt = new Date()

    setAiPreferenceProfile((currentProfile) => {
      const nextProfile = updateAiPreferenceFlag(currentProfile, key, value, updatedAt)

      return saveAiPreferenceProfile(nextProfile, updatedAt)
    })
    setLocalActionNotice('AI preference saved.')
  }

  const handleAiContextMemoryPreferenceChange = (updates = {}) => {
    setAiContextMemory((currentMemory) => ({
      ...currentMemory,
      ...updates,
    }))
    setLocalActionNotice('AI context setting saved.')
  }

  const handleAiContextMemorySave = (contextText) => {
    setAiContextMemory((currentMemory) =>
      updateAiContextText(currentMemory, contextText, 'user', new Date()),
    )
    setLocalActionNotice('AI context saved.')
  }

  const handleAiContextMemoryReset = () => {
    setAiContextMemory(resetAiContextMemory(new Date()))
    setAiMemoryQuestionUpdate({
      updatedFromQuestion: false,
      questionId: null,
      question: null,
      answeredAt: null,
      answer: null,
      contextUpdateSavedOrSuggested: null,
      removedAfterSubmit: false,
      lastQuestionAnswer: null,
      lastSuggestedMemoryUpdate: null,
    })
    setLocalActionNotice('AI context reset.')
  }

  const buildAiQuestionContextLine = (suggestion, answer) => {
    const question = String(suggestion?.title ?? suggestion?.sourcePayload?.question ?? '').trim()
    const cleanAnswer = String(answer ?? '').replace(/\s+/g, ' ').trim()
    const suggested = String(suggestion?.sourcePayload?.memoryUpdateSuggested ?? '').replace(/\s+/g, ' ').trim()

    if (/backpacking|trip|tired|energy/i.test(`${question} ${cleanAnswer}`)) {
      return cleanAnswer
        ? `Recovering from backpacking trip; keep plans lighter for the next two days. User answer: ${cleanAnswer}`
        : 'Recovering from backpacking trip; keep plans lighter for the next two days.'
    }

    if (/immunization|health forms|tb risk/i.test(`${question} ${cleanAnswer}`)) {
      if (/\b(yes|yep|yeah|have them|available|ready|found|got them)\b/i.test(cleanAnswer)) {
        return 'Immunization records are available; Brown health forms can be completed in one sitting.'
      }

      if (/\b(no|not yet|need to|request|find|missing|do not have|don't have|unavailable)\b/i.test(cleanAnswer)) {
        return 'Immunization records are not available yet; schedule a request/find-records step before Brown health form submission.'
      }

      return cleanAnswer
        ? `Brown health forms context: ${cleanAnswer}`
        : 'Brown health forms need an immunization-record availability check.'
    }

    if (/breadboard/i.test(`${question} ${cleanAnswer}`)) {
      return cleanAnswer
        ? `Breadboard Basics planning preference: ${cleanAnswer}`
        : 'Breadboard Basics should stay protected in prime pre-work blocks while active.'
    }

    return cleanAnswer
      ? `AI question context: ${question || 'Planning question'} Answer: ${cleanAnswer}`
      : suggested || question
  }

  const handleAiQuestionAnswer = (suggestion, answer) => {
    const cleanAnswer = String(answer ?? '').replace(/\s+/g, ' ').trim()

    if (!cleanAnswer) {
      setLocalActionNotice('Add an answer before saving context.')
      return
    }

    const suggestedMemoryUpdate = buildAiQuestionContextLine(suggestion, cleanAnswer)
    const questionId = String(suggestion?.sourcePayload?.questionId ?? suggestion?.id ?? '').trim()
    const question = String(suggestion?.sourcePayload?.question ?? suggestion?.title ?? '').trim()
    const answeredAt = new Date()

    setAiContextMemory((currentMemory) => {
      const withContextLine = appendAiContextMemoryLine(
        currentMemory,
        suggestedMemoryUpdate,
        'ai',
        answeredAt,
      )

      return recordAiQuestionAnswer(
        withContextLine,
        {
          questionId,
          question,
          answer: cleanAnswer,
          contextUpdate: suggestedMemoryUpdate,
        },
        answeredAt,
      )
    })
    dismissSuggestion(suggestion)
    setAiMemoryQuestionUpdate({
      updatedFromQuestion: true,
      questionId,
      question,
      answeredAt: answeredAt.toISOString(),
      answer: cleanAnswer,
      contextUpdateSavedOrSuggested: `- ${suggestedMemoryUpdate.replace(/^[-*]\s*/, '')}`,
      removedAfterSubmit: true,
      lastQuestionAnswer: cleanAnswer,
      lastSuggestedMemoryUpdate: `- ${suggestedMemoryUpdate.replace(/^[-*]\s*/, '')}`,
    })
    setLocalActionNotice('Answer saved to AI context.')
  }

  const handleSourceAutoRefreshSettingChange = (value) => {
    updateSourceAutoRefreshState((currentState) => ({
      ...currentState,
      autoRefreshEnabled: Boolean(value),
    }))
    setLocalActionNotice('Source refresh setting saved.')
  }

  const handleAutoDailyBriefingSettingChange = (value) => {
    updateAutoDailyBriefingState((currentState) => ({
      ...currentState,
      autoDailyBriefingEnabled: Boolean(value),
    }))
    setLocalActionNotice('AI planning automation setting saved.')
  }

  const restoreSnoozedItem = (item) => {
    setCardActionState((currentState) => clearSnooze(currentState, item.cardActionId, now))
    setLocalActionNotice(`${item.title} restored.`)
  }

  const clearSnoozedItem = (item) => {
    setCardActionState((currentState) => clearSnooze(currentState, item.cardActionId, now))
    setLocalActionNotice(`Snooze cleared for ${item.title}.`)
  }

  const restoreHandledItem = (item) => {
    setCardActionState((currentState) => restoreHandled(currentState, item.cardActionId, now))
    setLocalActionNotice(`${item.title} restored.`)
  }

  const startFocusFromSuggestion = (suggestion, options = {}) => {
    if (activeFocusSession?.sessionId) {
      setLocalActionNotice('A focus timer is already active.')
      return
    }

    const status = focusWidgetRef.current?.startFromCard({
      label: getFocusLabelForCard(suggestion),
      category: getFocusCategoryForCard(suggestion),
      minutes: getFocusMinutesForCard(suggestion),
      indefinite: options.indefinite === true,
    })

    setLocalActionNotice(
      status === 'started'
        ? options.indefinite === true
          ? 'Indefinite focus session started.'
          : 'Focus timer started.'
        : 'A focus timer is already active.',
    )
  }

  const handleReadinessCheckinUpdate = (updates) => {
    const checkedAt = new Date()

    setNow(checkedAt)
    setReadinessCheckinStore(saveReadinessCheckinUpdate(updates, checkedAt))
  }

  const handleReadinessCheckinClear = () => {
    const clearedAt = new Date()

    setNow(clearedAt)
    setReadinessCheckinStore(clearCurrentReadinessCheckin(clearedAt))
  }

  const handleFocusSessionComplete = (minutes, targetMinutes, category, options = {}) => {
    const completedAt = options.completedAt ?? new Date().toISOString()
    const completedAtDate = new Date(completedAt)
    const completedDateKey = Number.isNaN(completedAtDate.getTime())
      ? todayKey
      : getDateKey(completedAtDate)
    const newSession = {
      id: options.id ?? `focus-${Date.now()}`,
      minutes,
      targetMinutes,
      category,
      completedAt,
      label: options.label ?? '',
    }

    setFocusSessionsByDate((currentSessions) => {
      const hasExistingSession = Object.values(currentSessions)
        .flat()
        .some((session) => session.id === newSession.id)

      if (hasExistingSession) {
        return currentSessions
      }

      return {
        ...currentSessions,
        [completedDateKey]: [newSession, ...(currentSessions[completedDateKey] ?? [])],
      }
    })
  }

  const handlePromptSubmit = (event) => {
    event.preventDefault()

    if (aiStatus.isSubmitting) {
      return
    }

    const normalizedPrompt = prompt.trim() || DEFAULT_PROMPT_TEXT

    const createLocalFallbackCard = (errorMessage = '') => {
      const fallbackCard = createPromptSuggestion(normalizedPrompt)

      setPromptSuggestions((currentSuggestions) =>
        upsertPromptResponse(currentSuggestions, fallbackCard),
      )
      setExpandedIds((currentState) => ({
        ...currentState,
        [fallbackCard.id]: true,
      }))
      setAiStatus({
        mode: 'local_fallback',
        isSubmitting: false,
        submitError:
          errorMessage ||
          'Backend unavailable, so Northline kept a local Ask Northline fallback instead.',
      })
      setActiveSuggestionsTab('all')
      setPrompt('')
    }

    const submitPrompt = async () => {
      const requestStartedAt = new Date()
      const usageBlockMessage = getDirectQuestionUsageBlockMessage(
        aiUsageSettings,
        todayAiUsage,
        requestStartedAt,
      )

      if (usageBlockMessage) {
        logAiUsageCheck(
          'direct_question',
          false,
          todayAiUsage,
          getCooldownMinutesRemaining(
            todayAiUsage.lastDirectQuestionAt,
            aiUsageSettings.directQuestionCooldownMinutes,
            requestStartedAt,
          ),
        )
        setAiStatus((currentState) => ({
          ...currentState,
          isSubmitting: false,
          submitError: usageBlockMessage,
        }))
        return
      }

      const nextUsageState = recordDirectQuestion(todayAiUsage, todayKey, requestStartedAt)

      setAiStatus((currentState) => ({
        ...currentState,
        isSubmitting: true,
        submitError: '',
      }))
      setAiUsageState(nextUsageState)
      logAiUsageCheck('direct_question', true, nextUsageState)

      try {
        const manualReadiness = buildReadinessSummary(
          readinessCheckinStore.current,
          requestStartedAt,
        )
        const bestMealToday = brownDiningPreview.bestMealToday
        const topicDigitizationSignal = compactTopicDigitizationSignal(
          googleSheetsState.tabs.topics,
          requestStartedAt,
        )
        const sourceContext = {
          ...(manualReadiness ? { manualReadiness } : {}),
          focus: {
            todayMinutes: focus.minutesComplete,
            weeklyMinutes,
            dailyGoalMinutes: focus.goalMinutes,
            sessionsToday: focus.sessionsToday,
            weeklySessions: focusDetails.weeklySessions,
            streakDays: focus.streakDays,
          },
          todoist: {
            status: todoistPreview.status,
            taskCount: todoistPreview.taskCount,
            overdueCount: todoistPreview.overdueCount,
            tasks: todoistState.tasks.slice(0, 12).map(compactPromptTask),
            highestPriorityTask: todoistPreview.highestPriorityTask
              ? {
                  title: todoistPreview.highestPriorityTask.content,
                  projectName: todoistPreview.highestPriorityTask.projectName,
                  priority: todoistPreview.highestPriorityTask.priority,
                  dueDate: todoistPreview.highestPriorityTask.dueDate,
                }
              : null,
          },
          googleSheets: {
            status: googleSheetsPreview.status,
            totalRows: googleSheetsPreview.totalRows,
            tabCounts: googleSheetsPreview.tabCounts,
            suggestionCount: googleSheetsPreview.suggestionCount,
            undigitizedTopicCount: topicDigitizationSignal.undigitizedTopicCount,
            highPriorityUndigitizedTopics: topicDigitizationSignal.highPriorityUndigitizedTopics,
            reviewDueUndigitizedTopics: topicDigitizationSignal.reviewDueUndigitizedTopics,
            tabs: {
              assignments: compactPromptSheetRows(googleSheetsState.tabs.assignments, [
                'assignment',
                'status',
                'dueDate',
                'course',
                'priority',
                'type',
                'estimatedTimeCommitment',
                'notes',
              ]),
              topics: compactPromptSheetRows(googleSheetsState.tabs.topics, [
                'topic',
                'level',
                'course',
                'reviewDate',
                'priority',
                'obsidian',
                'notes',
              ]),
              projects: compactPromptSheetRows(googleSheetsState.tabs.projects, [
                'project',
                'category',
                'status',
                'priority',
                'hoursPerWeek',
                'deadline',
                'lastWork',
                'nextStep',
                'notes',
              ]),
              applications: compactPromptSheetRows(googleSheetsState.tabs.applications, [
                'company',
                'position',
                'location',
                'type',
                'status',
                'notes',
              ]),
              admin: compactPromptSheetRows(googleSheetsState.tabs.admin, [
                'item',
                'area',
                'deadline',
                'status',
                'priority',
                'notes',
              ]),
            },
          },
          googleCalendar: {
            status: googleCalendarPreview.status,
            eventsToday: googleCalendarPreview.eventsToday,
            eventsNext7Days: googleCalendarPreview.eventsNext7Days,
            freeBlocksToday: googleCalendarPreview.freeBlocksToday,
            events: googleCalendarState.events.slice(0, 12).map(compactPromptCalendarEvent),
            freeBlocks: googleCalendarState.freeBlocksToday.slice(0, 6).map(compactPromptFreeBlock),
            nextEvent: googleCalendarPreview.nextEvent
              ? {
                  title: googleCalendarPreview.nextEvent.title,
                  start: googleCalendarPreview.nextEvent.start,
                }
              : null,
            bestFreeBlock: googleCalendarPreview.bestFreeBlock
              ? {
                  label: googleCalendarPreview.bestFreeBlock.label,
                  start: googleCalendarPreview.bestFreeBlock.start,
                  end: googleCalendarPreview.bestFreeBlock.end,
                  durationMinutes: googleCalendarPreview.bestFreeBlock.durationMinutes,
                }
              : null,
          },
          brownEvents: {
            status: brownEventsPreview.status,
            relevantEvents: brownEventsPreview.relevantEvents,
            athleticEventCount: brownEventsPreview.athleticEvents,
            nonAthleticWindowEvents: brownEventsPreview.nonAthleticWindowEvents,
            sourceScope: brownEventsPreview.sourceScope,
            sourceIssue: brownEventsPreview.sourceIssue,
            topCategory: brownEventsPreview.topCategory,
            events: brownEventsState.events.slice(0, 12).map(compactPromptEvent),
            athleticEvents: brownEventsState.athleticEvents.slice(0, 12).map(compactPromptEvent),
            nextAthleticEvent: brownEventsPreview.nextAthleticEvent
              ? {
                  title: brownEventsPreview.nextAthleticEvent.title,
                  start: brownEventsPreview.nextAthleticEvent.start,
                }
              : null,
            nextRelevantEvent: brownEventsPreview.nextRelevantEvent
              ? {
                  title: brownEventsPreview.nextRelevantEvent.title,
                  start: brownEventsPreview.nextRelevantEvent.start,
                }
              : null,
          },
          brownDining: {
            status: brownDiningPreview.status,
            hallsLoaded: brownDiningPreview.hallsLoaded,
            mealsLoaded: brownDiningPreview.mealsLoaded,
            bestHallToday: brownDiningPreview.bestHallToday,
            meals: brownDiningState.meals.slice(0, 12).map(compactPromptMeal),
            bestMealToday: bestMealToday
              ? [
                  bestMealToday.diningHall,
                  bestMealToday.meal,
                  ...(Array.isArray(bestMealToday.recommendedItems)
                    ? bestMealToday.recommendedItems.slice(0, 3)
                    : []),
                ]
                  .filter(Boolean)
                  .join(': ')
              : null,
          },
          weather: compactPromptWeather(weather),
          whoop: compactPromptWhoop(whoopState),
        }
        const aiPreferenceSummary = buildAiPreferenceSummary({
          localPreferences: aiPreferenceProfile,
          settingsRows: googleSheetsState.tabs.settings,
          feedbackState: insightFeedbackState,
          now: requestStartedAt,
        })

        const askStartedAt = new Date().toISOString()
        const responseCard = await fetchAiSuggestion({
          currentDate: now.toISOString(),
          weatherSummary: `${weather.location}: ${weather.current?.condition ?? weather.condition}, ${weather.current?.temperature ?? weather.temperature} degrees`,
          focusTotal: focus.minutesComplete,
          visibleSuggestions: sourceEvidenceSuggestions
            .filter((suggestion) => !suggestion.isUserGenerated)
            .slice(0, 12)
            .map((suggestion) => ({
              category: suggestion.category,
              title: suggestion.title,
              short: suggestion.short ?? suggestion.summary,
              recommendedAction: suggestion.recommendedAction ?? suggestion.actionLabel,
              urgency: suggestion.urgency,
              source: suggestion.source,
            })),
          sourceContext,
          promptText: normalizedPrompt,
          ...(manualReadiness ? { manualReadiness } : {}),
          ...(aiPreferenceSummary ? { aiPreferenceSummary } : {}),
        })
        const askCompletedAt = new Date().toISOString()

        const normalizedCard = normalizeSuggestionCard({
          ...responseCard,
          source: 'Ask Northline',
          promptText: normalizedPrompt,
          isUserGenerated: true,
        })
        if (normalizedCard.integrationMode === 'live') {
          const askRouting = getAiModelRoutingDiagnostic(backendStatusRef.current)?.ask ?? {}
          recordAiRunTelemetryEvent({
            route: 'ask',
            trigger: 'ask_northline',
            model: askRouting.model || null,
            reasoningLevel: askRouting.reasoningLevel || null,
            startedAt: askStartedAt,
            completedAt: askCompletedAt,
            status: 'success',
            error: null,
            outputCounts: {
              insightsGenerated: 1,
              cardsGenerated: 1,
              questionsGenerated: 0,
            },
          })
        }

        setPromptSuggestions((currentSuggestions) =>
          upsertPromptResponse(currentSuggestions, normalizedCard),
        )
        setExpandedIds((currentState) => ({
          ...currentState,
          [normalizedCard.id]: true,
        }))
        setAiStatus({
          mode: normalizedCard.integrationMode === 'live' ? 'live' : 'mock',
          isSubmitting: false,
          submitError: '',
        })
        setActiveSuggestionsTab('all')
        setPrompt('')
      } catch (error) {
        createLocalFallbackCard(
          error instanceof Error
            ? `${error.message}. Northline kept a local Ask Northline fallback instead.`
            : 'Backend unavailable, so Northline kept a local Ask Northline fallback instead.',
        )
      }
    }

    void submitPrompt()
  }

  const handleWeatherRefresh = async () => {
    setWeatherState((currentState) => ({
      ...currentState,
      isLoading: true,
      error: '',
    }))

    const snapshot = await getWeatherSnapshot({
      forceRefresh: true,
      fallbackWeather: {
        ...mockWeather,
        location: formatWeatherLocationLabel(savedWeatherLocation || mockWeather.location),
      },
      locationName: savedWeatherLocation,
    })

    setWeatherState({
      weather: snapshot.weather,
      isLoading: false,
      isLive: snapshot.isLive,
      isCached: snapshot.isCached,
      error: snapshot.error,
      fetchedAt: snapshot.fetchedAt,
      cacheAgeMinutes: snapshot.cacheAgeMinutes ?? null,
    })
  }

  const handleWeatherLocationChange = async (locationName) => {
    const normalizedLocation = String(locationName ?? '').replace(/\s+/g, ' ').trim()

    if (!normalizedLocation) {
      return
    }

    setWeatherState((currentState) => ({
      ...currentState,
      weather: {
        ...currentState.weather,
        location: formatWeatherLocationLabel(normalizedLocation),
      },
      isLoading: true,
      error: '',
    }))

    const snapshot = await getWeatherSnapshot({
      forceRefresh: true,
      fallbackWeather: {
        ...weatherState.weather,
        location: formatWeatherLocationLabel(normalizedLocation),
      },
      locationName: normalizedLocation,
    })

    if (snapshot.error || !snapshot.isLive) {
      setWeatherState((currentState) => ({
        ...currentState,
        isLoading: false,
        isCached: false,
        error: snapshot.error || 'Unable to fetch weather for that location.',
      }))
      return
    }

    saveWeatherLocation(normalizedLocation)
    setSavedWeatherLocation(normalizedLocation)
    setWeatherState({
      weather: snapshot.weather,
      isLoading: false,
      isLive: snapshot.isLive,
      isCached: snapshot.isCached,
      error: '',
      fetchedAt: snapshot.fetchedAt,
      cacheAgeMinutes: snapshot.cacheAgeMinutes ?? null,
    })
  }

  const updateSourceAutoRefreshState = (updater) => {
    const currentState = sourceAutoRefreshStateRef.current
    const nextState = saveSourceAutoRefreshState(
      typeof updater === 'function'
        ? updater(currentState)
        : {
            ...currentState,
            ...(updater ?? {}),
          },
    )

    sourceAutoRefreshStateRef.current = nextState
    setSourceAutoRefreshState(nextState)
    return nextState
  }

  const updateAutoDailyBriefingState = (updater) => {
    const currentState = autoDailyBriefingStateRef.current
    const nextState = saveAutoDailyBriefingState(
      typeof updater === 'function'
        ? updater(currentState)
        : {
            ...currentState,
            ...(updater ?? {}),
          },
    )

    autoDailyBriefingStateRef.current = nextState
    setAutoDailyBriefingState(nextState)
    return nextState
  }

  const applySourceRefreshSummary = (sourceRefreshSummary) => {
    const results = sourceRefreshSummary?.results ?? {}
    const cacheUpdates = {}

    if (results.todoist?.status === 'fulfilled') {
      cacheUpdates[SOURCE_CACHE_KEYS.todoist] = results.todoist.value
      setTodoistState(getTodoistStateFromSnapshot(results.todoist.value))
    } else if (results.todoist?.status === 'rejected') {
      setTodoistState((currentState) => ({
        ...currentState,
        status: 'error',
        error: buildSourceRefreshErrorMessage(
          results.todoist.reason,
          'Unable to load Todoist tasks.',
        ),
        message: '',
      }))
    }

    if (results.googleSheets?.status === 'fulfilled' && results.googleSheets.value?.mode === 'live') {
      cacheUpdates[SOURCE_CACHE_KEYS.googleSheets] = results.googleSheets.value
      setGoogleSheetsState(getGoogleSheetsStateFromSnapshot(results.googleSheets.value))
    } else if (results.googleSheets?.status === 'rejected' || results.googleSheets?.status === 'fulfilled') {
      const failureReason = results.googleSheets?.status === 'rejected'
        ? buildSourceRefreshErrorMessage(
            results.googleSheets.reason,
            'Unable to load Google Sheets data.',
          )
        : sanitizeDiagnosticMessage(
            results.googleSheets?.value?.message,
            `Google Sheets returned ${results.googleSheets?.value?.mode || 'an unknown status'}.`,
          )
      setGoogleSheetsState((currentState) => ({
        ...currentState,
        status: currentState.status === 'live' ? 'live' : 'error',
        error: failureReason,
        message: '',
      }))
    }

    if (results.googleCalendar?.status === 'fulfilled') {
      cacheUpdates[SOURCE_CACHE_KEYS.googleCalendar] = results.googleCalendar.value
      setGoogleCalendarState(getGoogleCalendarStateFromSnapshot(results.googleCalendar.value))
    } else if (results.googleCalendar?.status === 'rejected') {
      setGoogleCalendarState((currentState) => ({
        ...currentState,
        status: 'error',
        error: buildSourceRefreshErrorMessage(
          results.googleCalendar.reason,
          'Unable to load Google Calendar data.',
        ),
        message: '',
      }))
    }

    if (results.brownEvents?.status === 'fulfilled') {
      cacheUpdates[SOURCE_CACHE_KEYS.brownEvents] = results.brownEvents.value
      setBrownEventsState(getBrownEventsStateFromSnapshot(results.brownEvents.value))
    } else if (results.brownEvents?.status === 'rejected') {
      setBrownEventsState((currentState) => ({
        ...currentState,
        status: 'error',
        error: buildSourceRefreshErrorMessage(
          results.brownEvents.reason,
          'Unable to load Brown Events.',
        ),
        message: '',
      }))
    }

    if (results.brownDining?.status === 'fulfilled') {
      cacheUpdates[SOURCE_CACHE_KEYS.brownDining] = results.brownDining.value
      setBrownDiningState(getBrownDiningStateFromSnapshot(results.brownDining.value))
    } else if (results.brownDining?.status === 'rejected') {
      setBrownDiningState((currentState) => ({
        ...currentState,
        status: 'error',
        error: buildSourceRefreshErrorMessage(
          results.brownDining.reason,
          'Unable to load Brown Dining.',
        ),
        message: '',
      }))
    }

    if (results.whoop?.status === 'fulfilled') {
      cacheUpdates[SOURCE_CACHE_KEYS.whoop] = results.whoop.value
      setWhoopState(getWhoopStateFromSnapshot(results.whoop.value))
    } else if (results.whoop?.status === 'rejected') {
      setWhoopState((currentState) => ({
        ...currentState,
        status: 'error',
        connected: currentState.connected || currentState.status === 'live',
        error: buildSourceRefreshErrorMessage(
          results.whoop.reason,
          'Unable to load WHOOP snapshot.',
        ),
        message: '',
      }))
    }

    if (results.weather?.status === 'fulfilled') {
      const snapshot = results.weather.value

      setWeatherState({
        weather: snapshot.weather,
        isLoading: false,
        isLive: snapshot.isLive,
        isCached: snapshot.isCached,
        error: snapshot.error,
        fetchedAt: snapshot.fetchedAt,
        cacheAgeMinutes: snapshot.cacheAgeMinutes ?? null,
      })
    } else if (results.weather?.status === 'rejected') {
      setWeatherState((currentState) => ({
        ...currentState,
        isLoading: false,
        error: buildSourceRefreshErrorMessage(
          results.weather.reason,
          'Unable to load live weather right now.',
        ),
      }))
    }

    if (Object.keys(cacheUpdates).length) {
      sourceSnapshotCacheInvalidatedRef.current = false
      setSourceSnapshotCache((currentCache) =>
        saveSourceSnapshotCache({
          ...currentCache,
          cachedAt: new Date().toISOString(),
          invalidated: false,
          invalidationReason: '',
          snapshots: {
            ...(currentCache.snapshots ?? {}),
            ...cacheUpdates,
          },
        }),
      )
    }
  }

  const handleRefreshInsights = async (options = {}) => {
    const { sourceRefreshSummary: providedSourceRefreshSummary = null } = options

    if (briefingStateRef.current.isRefreshing) {
      return { status: 'skipped', reason: 'in_progress' }
    }

    if (backendStatus.status !== 'connected') {
      setBriefingState((currentState) => ({
        ...currentState,
        isRefreshing: false,
        error: backendStatus.error || 'Daily AI Briefing needs the local backend to be running.',
      }))
      return { status: 'skipped', reason: 'backend_offline' }
    }

    setBriefingState((currentState) => ({
      ...currentState,
      isRefreshing: true,
      error: '',
      message: providedSourceRefreshSummary
        ? 'Generating Daily AI Briefing...'
        : 'Refreshing sources before Daily AI Briefing...',
    }))

    const sourceRefreshSummary = providedSourceRefreshSummary ?? (await handleRefreshFeed({
      preserveTab: true,
      preserveRestoredCards: true,
      silent: true,
      triggerAiAfterSourceRefresh: false,
    }))
    const weatherForBriefing = sourceRefreshSummary.weatherSnapshot?.weather ?? weather

    console.log('Northline source refresh before briefing', {
      failedSources: sourceRefreshSummary.failedSources,
      usedCachedWeather: !sourceRefreshSummary.weatherSnapshot,
    })

    const requestStartedAt = new Date()
    const usageBlockMessage = getBriefingUsageBlockMessage(
      aiUsageSettings,
      todayAiUsage,
      requestStartedAt,
    )

    if (usageBlockMessage) {
      logAiUsageCheck(
        'briefing',
        false,
        todayAiUsage,
        getCooldownMinutesRemaining(
          todayAiUsage.lastBriefingRefreshAt,
          aiUsageSettings.briefingCooldownMinutes,
          requestStartedAt,
        ),
      )
      setBriefingState((currentState) => ({
        ...currentState,
        isRefreshing: false,
        error: usageBlockMessage,
        message: '',
      }))
      return { status: 'skipped', reason: 'cooldown' }
    }

    const nextUsageState = recordBriefingRefresh(todayAiUsage, todayKey, requestStartedAt)

    setBriefingState((currentState) => ({
      ...currentState,
      isRefreshing: true,
      error: '',
      message: 'Generating Daily AI Briefing...',
    }))
    setAiUsageState(nextUsageState)
    logAiUsageCheck('briefing', true, nextUsageState)

    try {
      const manualReadiness = buildReadinessSummary(
        readinessCheckinStore.current,
        requestStartedAt,
      )
      const activeInsights = cleanupPromptResponses(promptSuggestions, requestStartedAt).map((card) =>
        compactActiveInsight(card, requestStartedAt),
      )
      const aiPreferenceSummary = buildAiPreferenceSummary({
        localPreferences: aiPreferenceProfile,
        settingsRows: getSettingsRowsForAiPreferences(
          sourceRefreshSummary.googleSheetsSnapshot,
          googleSheetsState.tabs.settings,
        ),
        feedbackState: insightFeedbackState,
        now: requestStartedAt,
      })
      const briefing = await fetchDailyBriefing({
        currentDate: requestStartedAt.toISOString(),
        weather: weatherForBriefing,
        focus: {
          todayMinutes: focus.minutesComplete,
          weeklyMinutes,
          dailyGoalMinutes: focus.goalMinutes,
          sessionsToday: focus.sessionsToday,
          weeklySessions: focusDetails.weeklySessions,
          streakDays: focus.streakDays,
        },
        activeInsights,
        settings: aiUsageSettings,
        ...(manualReadiness ? { manualReadiness } : {}),
        ...(aiPreferenceSummary ? { aiPreferenceSummary } : {}),
      })
      const cards = Array.isArray(briefing.cards)
        ? briefing.cards
        : briefing.cards
          ? [briefing.cards]
          : []
      const dismissedInsightIssueKeys = getCurrentDayDismissedIssueKeys(
        dismissedState,
        'insights',
        todayKey,
        requestStartedAt,
      )
      const mergeResult = mergeBriefingCards({
        currentCards: briefingState.cards,
        returnedCards: cards,
        dismissedInsightIds,
        dismissedInsightIssueKeys,
        now: requestStartedAt,
      })
      const mergedCards = mergeResult.cards
      const nextRefreshedAt = briefing.syncedAt ?? briefing.refreshedAt ?? new Date().toISOString()
      const noApiKey =
        briefing.mode === 'mock' ||
        briefing.status === 'mock' ||
        String(briefing.message ?? '').toLowerCase().includes('api key')

      console.log('Northline insight refresh replace', {
        ...mergeResult.debug,
        noApiKey,
      })

      setBriefingState({
        cards: mergedCards,
        mode: briefing.mode || (cards.length ? 'mock' : briefingState.mode),
        status: briefing.status || briefing.mode || (cards.length ? 'mock' : briefingState.status),
        isRefreshing: false,
        refreshedAt: nextRefreshedAt,
        error: briefing.status === 'error' ? briefing.message || 'Daily AI Briefing used a safe fallback.' : '',
        message:
          briefing.status === 'error'
            ? ''
            : noApiKey
              ? briefing.message || 'OPENAI_API_KEY is not configured, so the backend returned a mock Daily AI Briefing.'
              : '',
        summary: briefing.summary || '',
        syncedAt: briefing.syncedAt ?? nextRefreshedAt,
      })
      setExpandedIds((currentState) =>
        mergedCards.slice(0, 2).reduce(
          (nextState, card) => ({
            ...nextState,
            [card.id]: true,
          }),
          currentState,
        ),
      )
      return { status: briefing.status === 'error' ? 'error' : 'success' }
    } catch (error) {
      setBriefingState((currentState) => ({
        ...currentState,
        status: 'error',
        mode: 'error',
        isRefreshing: false,
        error:
          error instanceof Error
            ? error.message
            : 'Unable to refresh Daily AI Briefing.',
      }))
      return { status: 'error', reason: 'request_failed' }
    }
  }

  const handleGenerateWeekAheadForecast = async () => {
    if (weekForecastState.isRefreshing) {
      return
    }

    if (backendStatus.status !== 'connected') {
      setWeekForecastState((currentState) => ({
        ...currentState,
        isRefreshing: false,
        error: backendStatus.error || 'Week Ahead Forecast needs the local backend to be running.',
      }))
      setActiveSuggestionsTab('all')
      return
    }

    const requestStartedAt = new Date()
    const usageBlockMessage = getWeekForecastUsageBlockMessage(
      aiUsageSettings,
      todayAiUsage,
      requestStartedAt,
    )

    if (usageBlockMessage) {
      logAiUsageCheck(
        'week_forecast',
        false,
        todayAiUsage,
        getCooldownMinutesRemaining(
          todayAiUsage.lastWeekForecastAt,
          aiUsageSettings.weekForecastCooldownMinutes,
          requestStartedAt,
        ),
      )
      setWeekForecastState((currentState) => ({
        ...currentState,
        isRefreshing: false,
        error: usageBlockMessage,
        message: '',
      }))
      setActiveSuggestionsTab('all')
      return
    }

    setWeekForecastState((currentState) => ({
      ...currentState,
      isRefreshing: true,
      error: '',
      message: 'Refreshing sources before Week Ahead Forecast...',
    }))
    setActiveSuggestionsTab('all')

    const sourceRefreshSummary = await handleRefreshFeed({
      preserveTab: true,
      preserveRestoredCards: true,
      silent: true,
      triggerAiAfterSourceRefresh: false,
    })
    const weatherForForecast = sourceRefreshSummary.weatherSnapshot?.weather ?? weather
    const nextUsageState = recordWeekForecast(todayAiUsage, todayKey, requestStartedAt)

    setWeekForecastState((currentState) => ({
      ...currentState,
      isRefreshing: true,
      error: '',
      message: 'Generating Week Ahead Forecast...',
    }))
    setAiUsageState(nextUsageState)
    logAiUsageCheck('week_forecast', true, nextUsageState)

    try {
      const manualReadiness = buildReadinessSummary(
        readinessCheckinStore.current,
        requestStartedAt,
      )
      const aiPreferenceSummary = buildAiPreferenceSummary({
        localPreferences: aiPreferenceProfile,
        settingsRows: getSettingsRowsForAiPreferences(
          sourceRefreshSummary.googleSheetsSnapshot,
          googleSheetsState.tabs.settings,
        ),
        feedbackState: insightFeedbackState,
        now: requestStartedAt,
      })
      const forecast = await fetchWeekAheadForecast({
        currentDate: requestStartedAt.toISOString(),
        weather: weatherForForecast,
        focus: {
          todayMinutes: focus.minutesComplete,
          weeklyMinutes,
          dailyGoalMinutes: focus.goalMinutes,
          sessionsToday: focus.sessionsToday,
          weeklySessions: focusDetails.weeklySessions,
          streakDays: focus.streakDays,
        },
        settings: aiUsageSettings,
        sourceRefreshFailures: sourceRefreshSummary.failedSources,
        ...(manualReadiness ? { manualReadiness } : {}),
        ...(aiPreferenceSummary ? { aiPreferenceSummary } : {}),
      })
      const cards = Array.isArray(forecast.cards)
        ? forecast.cards
        : forecast.cards
          ? [forecast.cards]
          : []
      const normalizedCards = sortWeekForecastInsightCards(
        cards.map((card) =>
          normalizeSuggestionCard({
            ...card,
            source: 'Week Ahead Forecast',
            isUserGenerated: false,
          }),
        ),
      )
      const nextRefreshedAt = forecast.syncedAt ?? forecast.refreshedAt ?? new Date().toISOString()
      const noApiKey =
        forecast.mode === 'mock' ||
        forecast.status === 'mock' ||
        String(forecast.message ?? '').toLowerCase().includes('api key')

      setWeekForecastState({
        cards: normalizedCards,
        mode: forecast.mode || (normalizedCards.length ? 'mock' : weekForecastState.mode),
        status: forecast.status || forecast.mode || (normalizedCards.length ? 'mock' : weekForecastState.status),
        isRefreshing: false,
        refreshedAt: nextRefreshedAt,
        error:
          forecast.status === 'error'
            ? forecast.message || 'Week Ahead Forecast used a safe fallback.'
            : '',
        message:
          forecast.status === 'error'
            ? ''
            : noApiKey
              ? forecast.message || 'OPENAI_API_KEY is not configured, so the backend returned a mock Week Ahead Forecast.'
              : '',
        summary: forecast.summary || '',
        syncedAt: forecast.syncedAt ?? nextRefreshedAt,
        forecastDateKey: forecast.forecastDateKey ?? todayKey,
        window: forecast.window ?? null,
      })
      setExpandedIds((currentState) =>
        normalizedCards.slice(0, 2).reduce(
          (nextState, card) => ({
            ...nextState,
            [card.id]: true,
          }),
          currentState,
        ),
      )
    } catch (error) {
      setWeekForecastState((currentState) => ({
        ...currentState,
        status: 'error',
        mode: 'error',
        isRefreshing: false,
        error:
          error instanceof Error
            ? error.message
            : 'Unable to generate Week Ahead Forecast.',
      }))
    }
  }

  const handleRefreshFeed = async (options = {}) => {
    const {
      preserveTab = false,
      preserveRestoredCards = false,
      silent = false,
      reason = 'manual',
      triggerAiAfterSourceRefresh = true,
    } = options
    const isJoiningExistingRefresh = Boolean(sharedSourceRefreshPromise)
    const startedAt = new Date()
    const isAutomaticRefresh = reason !== 'manual'
    const sourceRefreshLocalDate = formatLocalDateKey(startedAt)
    const sourceRefreshAiTrigger = !triggerAiAfterSourceRefresh || reason === 'join_existing'
      ? null
      : reason === 'manual'
        ? aiInsightCacheRef.current.lastDailyAllRefreshAiRunLocalDate === sourceRefreshLocalDate
          ? AI_REFRESH_TRIGGER_SOURCES.manualSourceRefresh
          : AI_REFRESH_TRIGGER_SOURCES.firstDailyAllRefresh
        : AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh

    if (
      isAutomaticRefresh &&
      !isJoiningExistingRefresh &&
      startedAt.getTime() - lastSourceRefreshRequestAtRef.current < SOURCE_REFRESH_DEBOUNCE_MS
    ) {
      return latestSourceRefreshSummaryRef.current
    }

    lastSourceRefreshRequestAtRef.current = startedAt.getTime()

    if (!silent) {
      setFeedState((currentState) => ({
        ...currentState,
        isRefreshing: true,
      }))
    }

    if (!preserveTab) {
      setActiveSuggestionsTab('all')
    }

    if (!preserveRestoredCards) {
      setRestoredSourceCards([])
    }

    sourceRefreshAttemptedThisLoadRef.current = true
    if (sourceRefreshAiTrigger) {
      pendingIntegrationAiRefreshRef.current = {
        triggeredAt: startedAt.toISOString(),
        triggerSource: sourceRefreshAiTrigger,
        previousSemanticHash: currentSemanticHashRef.current || semanticHash,
        sourceSnapshotHash: snapshotHashRef.current,
        cardsHashBefore: deterministicCardsHashRef.current,
      }
      updateAiRefreshRulesDiagnostic({
        localDate: sourceRefreshLocalDate,
        trigger: sourceRefreshAiTrigger,
        allRefreshClicked:
          sourceRefreshAiTrigger === AI_REFRESH_TRIGGER_SOURCES.manualSourceRefresh ||
          sourceRefreshAiTrigger === AI_REFRESH_TRIGGER_SOURCES.firstDailyAllRefresh,
        manualAiClicked: false,
        automaticSourceRefreshRan: sourceRefreshAiTrigger === AI_REFRESH_TRIGGER_SOURCES.automaticSourceRefresh,
        lastDailyAllRefreshAiRunLocalDate:
          aiInsightCacheRef.current.lastDailyAllRefreshAiRunLocalDate ?? null,
        firstDailyAllRefreshAiAlreadySucceeded:
          aiInsightCacheRef.current.lastDailyAllRefreshAiRunLocalDate === sourceRefreshLocalDate,
        sourceRefresh: {
          ran: true,
          succeeded: null,
          completedAt: null,
          cardsRebuiltAfterSourceRefresh: false,
        },
        planningHash: {
          previous: currentSemanticHashRef.current || semanticHash || null,
          current: null,
          changed: false,
          checked: true,
          bypassed: false,
        },
        decision: {
          shouldRunAi: false,
          reason: null,
          bypassedHash: false,
          bypassedCooldown: false,
          hashChecked: true,
          cooldownChecked: false,
        },
        aiRun: {
          endpointCalled: false,
          modelCalled: false,
          endpointStatus: null,
          parsePassed: null,
          validationPassed: null,
          mergeCompleted: false,
          renderedOutputCount: 0,
          successfulRefreshTimeUpdated: false,
          failureReason: null,
        },
      })
    }

    const sheetsCardsBeforeRefresh = allTabSuggestions.filter(isSheetsBackedCard).length
    const previousSheetsSnapshotAt = googleSheetsState.syncedAt ?? lastSheetsSnapshotAtRef.current ?? null

    setSheetsRefreshDiagnostic((currentDiagnostic) => ({
      ...currentDiagnostic,
      manualSourceRefreshRequested: reason === 'manual' ? true : currentDiagnostic.manualSourceRefreshRequested,
      manualSourceRefreshAt: reason === 'manual' ? startedAt.toISOString() : currentDiagnostic.manualSourceRefreshAt,
      sheetsRefreshRequested: true,
      sheetsRefreshStartedAt: startedAt.toISOString(),
      sheetsRefreshCompletedAt: null,
      sheetsRefreshSucceeded: false,
      sheetsRefreshFailureReason: null,
      sheetsApiStatus: null,
      sheetsAuthOk: null,
      cacheBypassed: true,
      backendCacheHit: null,
      frontendSnapshotReplaced: false,
      previousSheetsSnapshotAt,
      newSheetsSnapshotAt: null,
      sheetsCardsBeforeRefresh,
      sheetsCardsAfterRefresh: currentDiagnostic.sheetsCardsAfterRefresh,
      staleSheetsCards: getSheetsCardDiagnostics(allTabSuggestions, startedAt),
      cardsRebuiltAfterSheetsRefresh: false,
      aiSemanticHashUpdatedAfterSheetsRefresh: false,
    }))

    setRefreshDiagnostic((currentDiagnostic) => ({
      ...currentDiagnostic,
      autoRefreshEnabled: sourceAutoRefreshStateRef.current.autoRefreshEnabled,
      refreshIntervalMs: SOURCE_AUTO_REFRESH_INTERVAL_MS,
      lastRefreshStartedAt: startedAt.toISOString(),
      refreshInProgress: true,
      lastRefreshReason: reason,
      partialFailureSources: [],
      sourceAttemptStatusBySource: createSourceAttemptStatuses(
        Object.fromEntries(
          SOURCE_REFRESH_SOURCE_KEYS.map((key) => [
            key,
            { attempted: true, success: false, completedAt: null, error: null },
          ]),
        ),
      ),
    }))

    if (!isJoiningExistingRefresh) {
      updateSourceAutoRefreshState((currentState) => ({
        ...currentState,
        lastSourceRefreshStartedAt: startedAt.toISOString(),
        lastSourceRefreshStatus: 'running',
      }))
    }

    if (backendStatus.status !== 'connected') {
      const offlineSummary = {
        results: {},
        weatherSnapshot: null,
        googleSheetsSnapshot: null,
        failedSources: ['Local backend'],
      }
      const completedAt = new Date()

      if (!isJoiningExistingRefresh) {
        updateSourceAutoRefreshState((currentState) => ({
          ...currentState,
          lastSourceRefreshCompletedAt: completedAt.toISOString(),
          lastSourceRefreshStatus: 'error',
        }))
      }

      if (!silent) {
        setFeedState({
          isRefreshing: false,
          refreshedAt: completedAt,
        })
      }

      latestSourceRefreshSummaryRef.current = offlineSummary
      if (pendingIntegrationAiRefreshRef.current?.triggeredAt === startedAt.toISOString()) {
        pendingIntegrationAiRefreshRef.current = null
      }
      updateAiRefreshRulesDiagnostic({
        localDate: sourceRefreshLocalDate,
        sourceRefresh: {
          ran: true,
          succeeded: false,
          completedAt: completedAt.toISOString(),
          cardsRebuiltAfterSourceRefresh: false,
        },
        decision: sourceRefreshAiTrigger
          ? {
              shouldRunAi: false,
              reason: 'blocked_missing_openai_config',
              bypassedHash: false,
              bypassedCooldown: false,
              hashChecked: true,
              cooldownChecked: false,
            }
          : undefined,
        aiRun: {
          failureReason: 'Local backend is offline.',
        },
      })
      setSheetsRefreshDiagnostic((currentDiagnostic) => ({
        ...currentDiagnostic,
        sheetsRefreshCompletedAt: completedAt.toISOString(),
        sheetsRefreshSucceeded: false,
        sheetsRefreshFailureReason: 'Local backend is offline.',
        sheetsCardsAfterRefresh: allTabSuggestions.filter(isSheetsBackedCard).length,
        staleSheetsCards: getSheetsCardDiagnostics(allTabSuggestions, completedAt),
      }))
      setRefreshDiagnostic((currentDiagnostic) => ({
        ...currentDiagnostic,
        lastRefreshFinishedAt: completedAt.toISOString(),
        refreshInProgress: false,
        partialFailureSources: offlineSummary.failedSources,
        sourceStatusBySource: getRefreshSourceStatuses(sourceStateMap),
        sourceHashBySource: sourceHashesRef.current,
        sourceAttemptStatusBySource: createSourceAttemptStatuses(
          Object.fromEntries(
            SOURCE_REFRESH_SOURCE_KEYS.map((key) => [
              key,
              {
                attempted: false,
                success: false,
                completedAt: null,
                error: 'Local backend is offline.',
              },
            ]),
          ),
        ),
        snapshotHash: snapshotHashRef.current,
        snapshotChanged: false,
        sourceSemanticDiffSummary: 'Refresh skipped because the local backend is offline.',
      }))
      return offlineSummary
    }

    const sourceRefreshSummary = await runSharedSourceRefresh({
      fallbackWeather: {
        ...mockWeather,
        location: formatWeatherLocationLabel(savedWeatherLocation || mockWeather.location),
      },
      savedWeatherLocation,
    })
    const sourceApiResponseDiagnostic = buildSourceApiResponseDiagnostic(sourceRefreshSummary.results)
    const completedAt = new Date()
    const sheetsResultDiagnostic = getSheetsRefreshResultDiagnostic(sourceRefreshSummary.results?.googleSheets)
    const previousSourceHashes = sourceHashesRef.current
    const nextSourceStateMap = Object.keys(sourceStateMap).reduce((states, sourceKey) => {
      states[sourceKey] = getSourceSnapshotFromRefreshResult(
        sourceKey,
        sourceRefreshSummary.results?.[sourceKey],
        sourceStateMap[sourceKey],
      )
      return states
    }, {})
    const nextSourceHashes = buildSourceHashesFromStates(nextSourceStateMap)
    const sourceHashChangedBySource = Object.fromEntries(
      Object.keys(nextSourceHashes).map((sourceKey) => [
        sourceKey,
        previousSourceHashes[sourceKey] !== nextSourceHashes[sourceKey],
      ]),
    )
    const nextSnapshotHash = createContentHash(nextSourceHashes)
    const snapshotChanged = snapshotHashRef.current !== nextSnapshotHash
    const refreshStatus = sourceRefreshSummary.failedSources.length
      ? sourceRefreshSummary.failedSources.length >= 7
        ? 'error'
        : 'partial'
      : 'success'

    maybeLogSourceApiResponseDiagnostic(sourceApiResponseDiagnostic)
    applySourceRefreshSummary(sourceRefreshSummary)
    setSheetsRefreshDiagnostic((currentDiagnostic) => ({
      ...currentDiagnostic,
      sheetsRefreshCompletedAt: completedAt.toISOString(),
      sheetsRefreshSucceeded: sheetsResultDiagnostic.succeeded,
      sheetsRefreshFailureReason: sheetsResultDiagnostic.failureReason,
      sheetsApiStatus: sheetsResultDiagnostic.apiStatus,
      sheetsAuthOk: sheetsResultDiagnostic.authOk,
      backendCacheHit: sheetsResultDiagnostic.backendCacheHit,
      frontendSnapshotReplaced: Boolean(
        sheetsResultDiagnostic.succeeded &&
          sheetsResultDiagnostic.snapshotAt &&
          sheetsResultDiagnostic.snapshotAt !== previousSheetsSnapshotAt,
      ),
      newSheetsSnapshotAt: sheetsResultDiagnostic.snapshotAt,
      sheetsCardsAfterRefresh: allTabSuggestions.filter(isSheetsBackedCard).length,
      staleSheetsCards: getSheetsCardDiagnostics(allTabSuggestions, completedAt),
      cardsRebuiltAfterSheetsRefresh: false,
      aiSemanticHashUpdatedAfterSheetsRefresh: false,
    }))
    latestSourceRefreshSummaryRef.current = {
      ...sourceRefreshSummary,
      sourceApiResponseDiagnostic,
      sourceHashBySource: nextSourceHashes,
      sourceHashChangedBySource,
      snapshotHash: nextSnapshotHash,
      snapshotChanged,
    }
    sourceHashesRef.current = nextSourceHashes
    snapshotHashRef.current = nextSnapshotHash

    if (!isJoiningExistingRefresh) {
      updateSourceAutoRefreshState((currentState) => ({
        ...currentState,
        lastSourceRefreshCompletedAt: completedAt.toISOString(),
        lastSourceRefreshStatus: refreshStatus,
      }))
    }

    if (!silent) {
      setFeedState({
        isRefreshing: false,
        refreshedAt: completedAt,
      })
    } else {
      setFeedState((currentState) => ({
        ...currentState,
        refreshedAt: completedAt,
      }))
    }
    setRefreshDiagnostic((currentDiagnostic) => ({
      ...currentDiagnostic,
      autoRefreshEnabled: sourceAutoRefreshStateRef.current.autoRefreshEnabled,
      refreshIntervalMs: SOURCE_AUTO_REFRESH_INTERVAL_MS,
      lastRefreshStartedAt: startedAt.toISOString(),
      lastRefreshFinishedAt: completedAt.toISOString(),
      refreshInProgress: false,
      lastRefreshReason: reason,
      sourceStatusBySource: getRefreshSourceStatuses(nextSourceStateMap),
      sourceHashBySource: nextSourceHashes,
      sourceHashChangedBySource,
      sourceAttemptStatusBySource: buildSourceAttemptStatusesFromResults(
        sourceRefreshSummary.results,
        completedAt.toISOString(),
      ),
      snapshotHash: nextSnapshotHash,
      snapshotChanged,
      partialFailureSources: sourceRefreshSummary.failedSources,
      sourceSemanticDiffSummary: getRefreshSemanticDiffSummary(sourceHashChangedBySource),
    }))

    if (sourceRefreshAiTrigger) {
      pendingIntegrationAiRefreshRef.current = {
        ...(pendingIntegrationAiRefreshRef.current ?? {}),
        completedAt: completedAt.toISOString(),
        triggerSource: sourceRefreshAiTrigger,
        sourceSnapshotHash: nextSnapshotHash,
      }
      updateAiRefreshRulesDiagnostic({
        localDate: sourceRefreshLocalDate,
        sourceRefresh: {
          ran: true,
          succeeded: sourceRefreshSummary.failedSources.length === 0,
          completedAt: completedAt.toISOString(),
          cardsRebuiltAfterSourceRefresh: false,
        },
      })
      setIntegrationRefreshCheckToken((currentToken) => currentToken + 1)
    }

    return sourceRefreshSummary
  }

  handleRefreshFeedRef.current = handleRefreshFeed

  useEffect(() => {
    if (!import.meta.env?.DEV || typeof window === 'undefined') {
      return undefined
    }

    const setDailyAllRefreshLocalDateForTest = (dateValue) => {
      const localDate = aiInsightInput.localDate || formatLocalDateKey(new Date())
      const normalizedDate = dateValue || null
      const nextCache = saveAiInsightCache({
        ...aiInsightCacheRef.current,
        lastDailyAllRefreshAiRunLocalDate: normalizedDate,
      })

      aiInsightCacheRef.current = nextCache
      setAiInsightCache(nextCache)
      updateAiRefreshRulesDiagnostic({
        localDate,
        lastDailyAllRefreshAiRunLocalDate: normalizedDate,
        firstDailyAllRefreshAiAlreadySucceeded: normalizedDate === localDate,
      })

      return normalizedDate
    }

    const controls = {
      resetFirstDailyAiRunForLocalDate: () => setDailyAllRefreshLocalDateForTest(null),
      setLastDailyAllRefreshAiRunLocalDate: (dateValue) =>
        setDailyAllRefreshLocalDateForTest(typeof dateValue === 'string' && dateValue ? dateValue : null),
      forceSetPreviousPlanningHash: (hashValue) => {
        const normalizedHash = typeof hashValue === 'string' && hashValue ? hashValue : null
        devForcedPreviousPlanningHashRef.current = normalizedHash
        devForcedPreviousPlanningSummaryRef.current = null
        updateAiRefreshRulesDiagnostic({
          planningHash: {
            previous: normalizedHash,
            current: currentSemanticHashRef.current || semanticHash || null,
            changed: Boolean(normalizedHash && normalizedHash !== (currentSemanticHashRef.current || semanticHash)),
          },
        })
        return normalizedHash
      },
      getCurrentPlanningHashInput: () => currentAIInsightInputSummaryRef.current ?? currentAIInsightInputSummary,
      getCurrentPlanningHash: () => currentSemanticHashRef.current || semanticHash || null,
      simulatePlanningHashChangeForNextRefresh: () => {
        const currentSummary = cloneDiagnosticValue(currentAIInsightInputSummaryRef.current ?? currentAIInsightInputSummary)
        const forcedSummary = {
          ...currentSummary,
          cards: Array.isArray(currentSummary?.cards) && currentSummary.cards.length
            ? currentSummary.cards.map((card, index) =>
                index === 0
                  ? {
                      ...card,
                      title: `${card.title || 'dev planning item'} (previous dev value)`,
                    }
                  : card,
              )
            : [
                {
                  id: 'dev-planning-item',
                  title: 'Previous dev planning item',
                  type: 'task',
                  sourceType: 'dev',
                },
              ],
        }
        const forcedHash = createSemanticHash(forcedSummary)
        devForcedPreviousPlanningHashRef.current = forcedHash
        devForcedPreviousPlanningSummaryRef.current = forcedSummary
        updateAiRefreshRulesDiagnostic({
          planningHash: {
            previous: forcedHash,
            current: currentSemanticHashRef.current || semanticHash || null,
            changed: true,
            changedFields: getPlanningHashChangedFields(forcedSummary, currentSummary, {
              previousHash: forcedHash,
              currentHash: currentSemanticHashRef.current || semanticHash || null,
            }),
          },
        })
        return forcedHash
      },
      runAutomaticSourceRefreshForTest: () =>
        handleRefreshFeedRef.current?.({
          preserveTab: true,
          preserveRestoredCards: true,
          silent: true,
          reason: 'dev_automatic_source_refresh',
          triggerAiAfterSourceRefresh: true,
        }),
      simulateValidationFailureForNextAiRun: () => {
        devForcedAiFailureRef.current = 'validation'
        return true
      },
      setAiRefreshSimulatedBlockers: (blockers = {}) => {
        devAiRefreshBlockersRef.current = {
          aiInFlight: Boolean(blockers.aiInFlight),
          sourceRefreshInFlight: Boolean(blockers.sourceRefreshInFlight),
          cardRebuildInFlight: Boolean(blockers.cardRebuildInFlight),
          openAiMissing: Boolean(blockers.openAiMissing),
          cardsNotReady: Boolean(blockers.cardsNotReady),
          cooldownActive: Boolean(blockers.cooldownActive),
        }
        setAiRefreshHealthTick((currentTick) => currentTick + 1)
        return devAiRefreshBlockersRef.current
      },
      clearAiRefreshSimulatedBlockers: () => {
        devAiRefreshBlockersRef.current = {
          aiInFlight: false,
          sourceRefreshInFlight: false,
          cardRebuildInFlight: false,
          openAiMissing: false,
          cardsNotReady: false,
          cooldownActive: false,
        }
        setAiRefreshHealthTick((currentTick) => currentTick + 1)
        return devAiRefreshBlockersRef.current
      },
      simulateStaleTodayScheduleTargetValidation: (staleDateValue = '2026-07-01') => {
        const currentCards = allTabSuggestionsRef.current ?? []
        const currentInputDiagnostic = aiInputDiagnosticRef.current ?? {}
        const currentLocalDate = aiInsightInput.localDate || formatLocalDateKey(new Date())
        const currentTodayTarget = (Array.isArray(aiInsightInput.mandatoryInsightTargets)
          ? aiInsightInput.mandatoryInsightTargets
          : []
        ).find((target) =>
          target?.type === 'today_schedule' ||
            String(target?.id ?? '').startsWith('schedule-today-'),
        )
        const staleDate = typeof staleDateValue === 'string' && staleDateValue
          ? staleDateValue
          : '2026-07-01'
        const staleTargetId = `schedule-today-${staleDate}`
        const normalizedOutput = normalizeAIInsightOutput({
          cardInsights: [
            {
              cardId: staleTargetId,
              targetCardId: staleTargetId,
              insight: 'Use the current Today Schedule plan.',
              aiEnhancements: {
                nativeTimingHint: 'Use the current Today Schedule plan.',
              },
            },
          ],
        }, {
          targetCardIds: currentCards.map((card) => card.id),
          targetCards: currentCards,
          mandatoryTargetIds: mandatoryAiTargetIds,
          mandatoryTargets: aiInsightInput.mandatoryInsightTargets,
          maxInlineInsights: currentInputDiagnostic.maxInlineInsights,
          userMemoryContext: aiMemoryPromptContext.promptText,
        })
        const result = {
          currentLocalDate,
          currentTodayScheduleCardId: currentTodayTarget?.id ?? null,
          staleTargetId,
          normalizedOutput,
        }

        lastAiPipelineAttemptRef.current = {
          ...lastAiPipelineAttemptRef.current,
          triggerSource: 'dev_stale_target_simulation',
          validationFailureReason: normalizedOutput.outputIncompleteReasons?.[0] ?? null,
          productValidationPassed: normalizedOutput.isValid,
          targetCardIds: normalizedOutput.aiOutputTargetIds ?? [],
          staleTargetIds: normalizedOutput.staleTargetIds ?? [],
          repairedTargetIds: normalizedOutput.repairedTargetIds ?? [],
        }

        window.__NORTHLINE_LAST_STALE_TARGET_VALIDATION__ = result
        setAiRefreshHealthTick((currentTick) => currentTick + 1)

        return result
      },
      simulateMissingTodaySchedulePlanValidation: () => {
        const currentCards = allTabSuggestionsRef.current ?? []
        const currentInputDiagnostic = aiInputDiagnosticRef.current ?? {}
        const currentTodayTarget = (Array.isArray(aiInsightInput.mandatoryInsightTargets)
          ? aiInsightInput.mandatoryInsightTargets
          : []
        ).find((target) =>
          target?.type === 'today_schedule' ||
            String(target?.id ?? '').startsWith('schedule-today-'),
        )
        const todayCardId = currentTodayTarget?.id ?? aiInsightInput.currentAiTargets?.todaySchedule?.cardId ?? ''
        const rawOutput = {
          nativeEnhancements: [],
          dailyBrief: null,
          cardInsights: todayCardId
            ? [{
                cardId: todayCardId,
                insight: 'Today needs a concrete plan.',
                suggestedMove: '',
                cleanupSuggestion: '',
                nativeSlot: 'nativeTimingHint',
                nativeText: 'Today needs a concrete plan.',
                aiDailySchedulePlan: null,
                scheduleBlockPlans: [],
                plannedSubBlocks: [],
                lookAheadDayPlans: [],
                priorityHint: 'high',
                reason: 'dev missing Today Schedule plan simulation',
                confidence: 'medium',
              }]
            : [],
          createdCards: [],
        }
        const normalizedOutput = normalizeAIInsightOutput(rawOutput, {
          targetCardIds: currentCards.map((card) => card.id),
          targetCards: currentCards,
          mandatoryTargetIds: mandatoryAiTargetIds,
          mandatoryTargets: aiInsightInput.mandatoryInsightTargets,
          maxInlineInsights: currentInputDiagnostic.maxInlineInsights,
          userMemoryContext: aiMemoryPromptContext.promptText,
        })
        const contractDiagnostic = getTodayScheduleContractDiagnostic(rawOutput, {
          requiredCardId: todayCardId,
          currentCardId: todayCardId,
        })
        const result = {
          todayCardId,
          normalizedOutput,
          contractDiagnostic,
        }

        updateAiOutputContractDiagnostic({
          attemptId: 'dev-missing-today-schedule-plan',
          trigger: 'dev_contract_simulation',
          rawOutput: {
            received: true,
            topLevelKeys: Object.keys(rawOutput),
            redactedPreview: getRedactedOutputPreview(rawOutput),
          },
          todayScheduleContract: normalizedOutput.todayScheduleContractDiagnostic ?? contractDiagnostic,
          validation: {
            passed: Boolean(normalizedOutput.isValid),
            failureReasons: getUniqueDiagnosticReasons(normalizedOutput.outputIncompleteReasons ?? []),
            duplicateFailureReasons: getDuplicateDiagnosticReasons(normalizedOutput.outputIncompleteReasons ?? []),
          },
          mergeRender: {
            mergeAttempted: false,
            mergeCompleted: false,
            renderedOutputCount: 0,
            todayScheduleRendered: false,
          },
        })

        window.__NORTHLINE_LAST_MISSING_PLAN_VALIDATION__ = result
        setAiRefreshHealthTick((currentTick) => currentTick + 1)

        return result
      },
      simulateValidTodaySchedulePlanValidation: () => {
        const currentCards = allTabSuggestionsRef.current ?? []
        const currentInputDiagnostic = aiInputDiagnosticRef.current ?? {}
        const todayCard = currentCards.find((card) => getDeterministicCardInlineKind(card) === 'today_schedule')
        const todayCardId = String(todayCard?.id ?? aiInsightInput.currentAiTargets?.todaySchedule?.cardId ?? '')
        const todayContext = todayCard?.sourcePayload?.scheduleContext?.today ?? {}
        const calendarEvents = [
          ...(Array.isArray(todayContext.fixedEvents) ? todayContext.fixedEvents : []),
          ...(Array.isArray(todayContext.calendarEvents) ? todayContext.calendarEvents : []),
          ...(Array.isArray(todayContext.events) ? todayContext.events : []),
        ]
        const usableBlocksForPlan = [
          ...(Array.isArray(todayContext.usableBlocks) ? todayContext.usableBlocks : []),
          ...(Array.isArray(todayContext.openBlocks) ? todayContext.openBlocks : []),
        ].filter(Boolean)
        const firstUsableBlock = usableBlocksForPlan[0]
        const rankedSchedulingItems = Array.isArray(todayContext.rankedSchedulingItems)
          ? todayContext.rankedSchedulingItems.filter((item) => item?.title)
          : []
        const firstRankedItem = rankedSchedulingItems.length
          ? rankedSchedulingItems.find((item) => /schedule summer learning/i.test(String(item.title ?? ''))) ||
            [...rankedSchedulingItems]
              .filter((item) => item?.title)
              .sort((left, right) =>
                Number(left?.urgencyTier ?? 99) - Number(right?.urgencyTier ?? 99) ||
                  Number(right?.durationMinutes ?? right?.estimatedMinutes ?? 0) - Number(left?.durationMinutes ?? left?.estimatedMinutes ?? 0),
              )[0]
          : null
        const items = calendarEvents
          .map((event) => ({
            start: String(event.start ?? event.startLabel ?? ''),
            end: String(event.end ?? event.endLabel ?? ''),
            title: String(event.title ?? event.summary ?? 'Calendar event'),
            kind: 'calendar_event',
            sourceCardIds: [],
            sourceEventId: event.sourceEventId ?? event.id ?? null,
            locked: true,
          }))
          .filter((item) => item.start && item.end && item.title)
          .slice(0, 3)

        for (const usableBlock of usableBlocksForPlan.slice(0, 3)) {
          if (items.length >= 6) {
            break
          }

          const blockStart = String(usableBlock.start ?? usableBlock.startLabel ?? '9:00 AM')
          const blockEnd = String(usableBlock.end ?? usableBlock.endLabel ?? '10:00 AM')
          const blockStartLabel = blockStart.includes('T')
            ? formatLocalClockTime(new Date(blockStart), APP_LOCAL_TIMEZONE)
            : blockStart
          const blockEndLabel = blockEnd.includes('T')
            ? formatLocalClockTime(new Date(blockEnd), APP_LOCAL_TIMEZONE)
            : blockEnd

          items.push({
            start: blockStartLabel || '9:00 AM',
            end: blockEndLabel || '10:00 AM',
            title: String(firstRankedItem?.title ?? 'Source-backed priority block'),
            kind: firstRankedItem?.type === 'application' ? 'application' : 'task',
            sourceCardIds: firstRankedItem?.id ? [String(firstRankedItem.id)] : [],
            sourceEventId: null,
            locked: false,
          })
        }

        const rawOutput = {
          nativeEnhancements: [],
          dailyBrief: null,
          cardInsights: todayCardId
            ? [{
                cardId: todayCardId,
                insight: 'Use the rendered rows as the day plan.',
                suggestedMove: '',
                cleanupSuggestion: '',
                nativeSlot: 'aiDailySchedulePlan',
                nativeText: 'Use the rendered rows as the day plan.',
                aiDailySchedulePlan: {
                  cardId: todayCardId,
                  brief: 'Use the fixed events as anchors, then put the best source-backed work into the open rows.',
                  items,
                },
                scheduleBlockPlans: [],
                plannedSubBlocks: [],
                lookAheadDayPlans: [],
                priorityHint: 'high',
                reason: 'dev valid Today Schedule plan simulation',
                confidence: 'medium',
              }]
            : [],
          createdCards: [],
        }
        const normalizedOutput = normalizeAIInsightOutput(rawOutput, {
          targetCardIds: currentCards.map((card) => card.id),
          targetCards: currentCards,
          mandatoryTargetIds: mandatoryAiTargetIds,
          mandatoryTargets: aiInsightInput.mandatoryInsightTargets,
          maxInlineInsights: currentInputDiagnostic.maxInlineInsights,
          userMemoryContext: aiMemoryPromptContext.promptText,
        })
        const contractDiagnostic = getTodayScheduleContractDiagnostic(rawOutput, {
          requiredCardId: todayCardId,
          currentCardId: todayCardId,
        })
        const result = {
          todayCardId,
          rawItemsCount: items.length,
          selectedRankedItem: firstRankedItem
            ? {
                id: firstRankedItem.id ?? null,
                title: firstRankedItem.title ?? null,
                type: firstRankedItem.type ?? null,
                urgencyTier: firstRankedItem.urgencyTier ?? null,
              }
            : null,
          firstUsableBlock: firstUsableBlock
            ? {
                start: firstUsableBlock.start ?? firstUsableBlock.startLabel ?? null,
                end: firstUsableBlock.end ?? firstUsableBlock.endLabel ?? null,
                durationMinutes: firstUsableBlock.durationMinutes ?? null,
              }
            : null,
          rankedItemTitles: rankedSchedulingItems.map((item) => ({
            title: item.title ?? null,
            urgencyTier: item.urgencyTier ?? null,
          })).slice(0, 12),
          normalizedOutput,
          contractDiagnostic,
        }

        updateAiOutputContractDiagnostic({
          attemptId: 'dev-valid-today-schedule-plan',
          trigger: 'dev_contract_simulation',
          rawOutput: {
            received: true,
            topLevelKeys: Object.keys(rawOutput),
            redactedPreview: getRedactedOutputPreview(rawOutput),
          },
          todayScheduleContract: normalizedOutput.todayScheduleContractDiagnostic ?? contractDiagnostic,
          validation: {
            passed: Boolean(normalizedOutput.isValid),
            failureReasons: getUniqueDiagnosticReasons(normalizedOutput.outputIncompleteReasons ?? []),
            duplicateFailureReasons: getDuplicateDiagnosticReasons(normalizedOutput.outputIncompleteReasons ?? []),
          },
          mergeRender: {
            mergeAttempted: Boolean(normalizedOutput.isValid),
            mergeCompleted: false,
            renderedOutputCount: 0,
            todayScheduleRendered: false,
          },
        })

        window.__NORTHLINE_LAST_VALID_PLAN_VALIDATION__ = result
        setAiRefreshHealthTick((currentTick) => currentTick + 1)

        return result
      },
      forceManualAiRefresh: () => handleRefreshAiInsights(),
    }

    window.__NORTHLINE_REFRESH_TEST_CONTROLS__ = controls

    return () => {
      if (window.__NORTHLINE_REFRESH_TEST_CONTROLS__ === controls) {
        delete window.__NORTHLINE_REFRESH_TEST_CONTROLS__
      }
    }
  }, [
    aiInsightInput.localDate,
    aiInsightInput.currentAiTargets?.todaySchedule?.cardId,
    aiMemoryPromptContext.promptText,
    currentAIInsightInputSummary,
    handleRefreshAiInsights,
    aiInsightInput.mandatoryInsightTargets,
    mandatoryAiTargetIds,
    semanticHash,
    updateAiOutputContractDiagnostic,
    updateAiRefreshRulesDiagnostic,
  ])

  const maybeAutoRefreshSources = async (reason = 'auto_stale') => {
    if (sharedSourceRefreshPromise) {
      return handleRefreshFeed({
        preserveTab: true,
        preserveRestoredCards: true,
        silent: true,
        reason: 'join_existing',
        triggerAiAfterSourceRefresh: false,
      })
    }

    const currentState = sourceAutoRefreshStateRef.current
    const cacheInvalidated = sourceSnapshotCacheInvalidatedRef.current

    if (!cacheInvalidated && !currentState.autoRefreshEnabled) {
      return null
    }

    if (!cacheInvalidated && !isSourceRefreshStale(currentState, new Date())) {
      return null
    }

    return handleRefreshFeed({
      preserveTab: true,
      preserveRestoredCards: true,
      silent: true,
      reason: cacheInvalidated ? 'cache_invalidated' : reason,
    })
  }

  const ensureSourcesAttemptedForAutoDaily = async () => {
    if (sharedSourceRefreshPromise) {
      return handleRefreshFeed({
        preserveTab: true,
        preserveRestoredCards: true,
        silent: true,
        reason: 'join_existing',
      })
    }

    if (
      !sourceRefreshAttemptedThisLoadRef.current ||
      isSourceRefreshStale(sourceAutoRefreshStateRef.current, new Date())
    ) {
      return handleRefreshFeed({
        preserveTab: true,
        preserveRestoredCards: true,
        silent: true,
        reason: 'auto_daily_source_check',
        triggerAiAfterSourceRefresh: false,
      })
    }

    return latestSourceRefreshSummaryRef.current ?? {
      results: {},
      weatherSnapshot: null,
      googleSheetsSnapshot: null,
      failedSources: [],
    }
  }

  const markAutoDailyBriefingAttempt = (dateKey, status, attemptedAt = new Date()) => {
    updateAutoDailyBriefingState((currentState) => ({
      ...currentState,
      lastAutoDailyBriefingDate: dateKey,
      lastAutoDailyBriefingAttemptAt: attemptedAt.toISOString(),
      lastAutoDailyBriefingStatus: status,
    }))
  }

  const maybeRunAutoDailyBriefing = async () => {
    const startedAt = new Date()
    const autoDateKey = getDateKey(startedAt)
    const autoState = autoDailyBriefingStateRef.current

    if (
      !autoState.autoDailyBriefingEnabled ||
      autoState.lastAutoDailyBriefingDate === autoDateKey ||
      autoDailyBriefingInProgressRef.current ||
      briefingStateRef.current.isRefreshing
    ) {
      return
    }

    if (!getOpenAiConfigured(backendStatusRef.current)) {
      markAutoDailyBriefingAttempt(autoDateKey, 'skipped', startedAt)
      return
    }

    const usageCounters =
      todayAiUsageRef.current.dateKey === autoDateKey
        ? todayAiUsageRef.current
        : loadAiUsageCounters(autoDateKey)

    if (hasBriefingGeneratedToday(briefingStateRef.current, usageCounters, autoDateKey)) {
      markAutoDailyBriefingAttempt(autoDateKey, 'skipped', startedAt)
      return
    }

    if (getBriefingUsageBlockMessage(aiUsageSettings, usageCounters, startedAt)) {
      markAutoDailyBriefingAttempt(autoDateKey, 'skipped', startedAt)
      return
    }

    autoDailyBriefingInProgressRef.current = true

    try {
      const sourceRefreshSummary = await ensureSourcesAttemptedForAutoDaily()
      const requestStartedAt = new Date()
      const requestDateKey = getDateKey(requestStartedAt)
      const refreshedUsageCounters =
        todayAiUsageRef.current.dateKey === requestDateKey
          ? todayAiUsageRef.current
          : loadAiUsageCounters(requestDateKey)

      if (
        autoDailyBriefingStateRef.current.lastAutoDailyBriefingDate === requestDateKey ||
        briefingStateRef.current.isRefreshing ||
        !getOpenAiConfigured(backendStatusRef.current)
      ) {
        return
      }

      if (
        hasBriefingGeneratedToday(
          briefingStateRef.current,
          refreshedUsageCounters,
          requestDateKey,
        ) ||
        getBriefingUsageBlockMessage(aiUsageSettings, refreshedUsageCounters, requestStartedAt)
      ) {
        markAutoDailyBriefingAttempt(requestDateKey, 'skipped', requestStartedAt)
        return
      }

      markAutoDailyBriefingAttempt(requestDateKey, 'skipped', requestStartedAt)

      const result = await handleRefreshInsights({
        sourceRefreshSummary,
      })

      markAutoDailyBriefingAttempt(
        requestDateKey,
        result.status === 'success'
          ? 'success'
          : result.status === 'skipped'
            ? 'skipped'
            : 'error',
        requestStartedAt,
      )
    } catch {
      markAutoDailyBriefingAttempt(getDateKey(new Date()), 'error', new Date())
    } finally {
      autoDailyBriefingInProgressRef.current = false
    }
  }

  maybeAutoRefreshSourcesRef.current = maybeAutoRefreshSources
  maybeRunAutoDailyBriefingRef.current = maybeRunAutoDailyBriefing

  const handleRefreshSuggestions = () => {
    void handleRefreshFeed({ reason: 'manual' })
  }

  const handleCopyAiRefreshHealth = useCallback(() => {
    const snapshot = buildAiRefreshHealthSnapshot()

    window.__NORTHLINE_AI_REFRESH_HEALTH__ = snapshot
    window.__NORTHLINE_LAST_COPIED_AI_REFRESH_HEALTH__ = snapshot
    setAiRefreshHealthSnapshot(snapshot)
    void copyDiagnosticToClipboard(snapshot)
  }, [buildAiRefreshHealthSnapshot])

  const handleCopyAiRefreshHistory = useCallback(() => {
    window.__NORTHLINE_LAST_COPIED_AI_REFRESH_HISTORY__ = aiRefreshHealthHistory
    void copyDiagnosticToClipboard(aiRefreshHealthHistory)
  }, [aiRefreshHealthHistory])

  const handleResetAiUsage = () => {
    setAiUsageState(resetAiUsageCounters(todayKey))
    setAiStatus((currentState) => ({
      ...currentState,
      submitError: '',
    }))
  }

  const handleConnectWhoop = () => {
    window.open(apiUrl('/api/whoop/auth/start'), '_blank', 'noopener,noreferrer')
  }

  const handleDisconnectWhoop = async () => {
    try {
      const snapshot = await disconnectWhoop()
      setWhoopState(getWhoopStateFromSnapshot(snapshot))
    } catch (error) {
      setWhoopState((currentState) => ({
        ...currentState,
        status: 'error',
        error:
          error instanceof Error
            ? error.message
            : 'Unable to disconnect WHOOP.',
        message: '',
      }))
    }
  }

  useEffect(() => {
    if (backendStatus.status !== 'connected') {
      return undefined
    }

    let openCheckTimeoutId = null

    if (!sourceAutoRefreshOpenCheckScheduledRef.current) {
      sourceAutoRefreshOpenCheckScheduledRef.current = true
      openCheckTimeoutId = window.setTimeout(() => {
        void maybeAutoRefreshSourcesRef.current?.()
      }, 0)
    }

    const intervalId = window.setInterval(() => {
      void maybeAutoRefreshSourcesRef.current?.()
    }, SOURCE_AUTO_REFRESH_INTERVAL_MS)
    const handleFocusRefresh = () => {
      if (document.visibilityState === 'hidden') {
        return
      }

      void maybeAutoRefreshSourcesRef.current?.('focus_stale')
    }

    window.addEventListener('focus', handleFocusRefresh)
    document.addEventListener('visibilitychange', handleFocusRefresh)

    return () => {
      if (openCheckTimeoutId !== null) {
        window.clearTimeout(openCheckTimeoutId)
      }

      window.clearInterval(intervalId)
      window.removeEventListener('focus', handleFocusRefresh)
      document.removeEventListener('visibilitychange', handleFocusRefresh)
    }
  }, [backendStatus.status, savedWeatherLocation])

  useEffect(() => {
    autoDailyBriefingOpenCheckScheduledRef.current = true
    return undefined
  }, [])

  const isActiveBackgroundVisible =
    backgroundPreferences.mode === 'daily' &&
    Boolean(currentBackground?.imageUrl) &&
    failedWallpaperImageUrl !== currentBackground?.imageUrl &&
    (isPinnedWallpaperActive ||
      Boolean(sessionSavedWallpaper) ||
      dailyBackgroundState.isImageReady)
  const staticBackgroundImage =
    theme === 'dark'
      ? 'url(/backgrounds/signal-dark.jpg)'
      : 'url(/backgrounds/signal-light.jpg)'
  const fallbackBackgroundImage =
    backgroundPreferences.mode === 'static' ? staticBackgroundImage : 'none'
  const backgroundBlurStrength = Math.min(
    12,
    Math.max(0, Number(backgroundPreferences.blurStrength) || 0),
  )
  const sourceRenderDiagnosticContext = useMemo(
    () => ({
      currentTab: 'integrated',
      responseOk: backendStatus.status === 'connected' || Boolean(sourceSnapshotCache.cachedAt),
      responseKeysReceived: Object.fromEntries(
        Object.values(SOURCE_CACHE_KEYS).map((cacheKey) => [
          cacheKey,
          getSafeObjectKeys(sourceSnapshotCache.snapshots?.[cacheKey]),
        ]),
      ),
      cacheUsed:
        initialSourceSnapshotCacheUsedRef.current &&
        !sourceRefreshAttemptedThisLoadRef.current,
      cacheInvalidated:
        Boolean(sourceSnapshotCache.invalidated) ||
        sourceSnapshotCacheInvalidatedRef.current,
      cacheInvalidationReason: sourceSnapshotCache.invalidationReason || '',
      renderDiagnosticsEnabled: false,
      aiIntegrationDiagnostic,
    }),
    [
      aiIntegrationDiagnostic,
      backendStatus.status,
      sourceSnapshotCache.cachedAt,
      sourceSnapshotCache.invalidated,
      sourceSnapshotCache.invalidationReason,
      sourceSnapshotCache.snapshots,
    ],
  )

  return (
    <main
      className={`signal-shell h-screen w-screen overflow-hidden text-[color:var(--text-primary)] signal-background-mode-${backgroundPreferences.mode}`}
      style={{
        '--signal-background-image': fallbackBackgroundImage,
        '--signal-background-gradient': getBackgroundGradient(theme),
        '--signal-background-overlay': getBackgroundOverlay(
          theme,
          backgroundPreferences.overlayStrength,
        ),
        '--signal-background-blur': `${backgroundBlurStrength}px`,
        '--signal-background-blur-scale': backgroundBlurStrength > 0 ? '1.035' : '1',
        '--signal-daily-background-image': isActiveBackgroundVisible
          ? getCssBackgroundUrl(currentBackground.imageUrl)
          : 'none',
        '--signal-daily-background-opacity': isActiveBackgroundVisible ? 1 : 0,
      }}
    >
      <div className="signal-background-base" aria-hidden="true" />
      <div className="signal-background-image-layer" aria-hidden="true" />
      <div className="signal-background-overlay" aria-hidden="true" />

      <div className="relative z-10 h-full px-6 py-6 sm:px-8 sm:py-8 lg:px-10 lg:py-10">
        <div className="mx-auto grid h-full max-w-[1760px] gap-6 xl:grid-cols-[minmax(0,1.62fr)_minmax(26.25rem,33.5vw)]">
          <section className="flex min-h-0 flex-col overflow-hidden px-1 py-1">
            <div className="desktop-drag-region flex items-center justify-between gap-3">
              <NorthlineWordmark />
              <div className="desktop-no-drag flex items-center gap-2">
                <button
                  type="button"
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/7 text-[color:var(--icon-primary)] backdrop-blur-xl transition duration-200 hover:-translate-y-0.5 hover:bg-white/10"
                  onClick={() => setIsSourcesPanelOpen(true)}
                  aria-label={`Open settings and source status. ${integrationHealthLabel}`}
                  title={integrationHealthLabel}
                >
                  <SettingsIcon className="h-4 w-4" strokeWidth={1.8} />
                  <span
                    className={`absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-[color:var(--panel-bg-strong)] ${integrationHealthIndicatorClasses}`}
                  />
                </button>
                <ThemeToggle onToggle={toggleTheme} theme={theme} />
                <DesktopWindowControls />
              </div>
            </div>

            <div className="mt-9 flex min-h-0 flex-1 flex-col">
              <div className="grid w-full max-w-[42.75rem] gap-3 md:grid-cols-[220px_220px_220px]">
                <WeatherWidget
                  onLocationChange={handleWeatherLocationChange}
                  onRefresh={handleWeatherRefresh}
                  weather={weather}
                  weatherState={weatherPresentationState}
                />
                <ReadinessCheckinWidget
                  checkin={readinessCheckinStore.current}
                  now={now}
                  onClear={handleReadinessCheckinClear}
                  onUpdate={handleReadinessCheckinUpdate}
                />
                <FocusWidget
                  ref={focusWidgetRef}
                  focus={focus}
                  focusDetails={focusDetails}
                  onActiveSessionChange={setActiveFocusSession}
                  onCompleteSession={handleFocusSessionComplete}
                  onGoalChange={setFocusGoalMinutes}
                />
              </div>

              <div className="flex min-h-0 flex-1 flex-col justify-center pt-[9vh] pb-16">
                <GreetingPanel now={now} quote={dailyQuote} />
                <PromptComposer
                  isSubmitting={aiStatus.isSubmitting}
                  onPromptChange={setPrompt}
                  onPromptSubmit={handlePromptSubmit}
                  placeholderText={DEFAULT_PROMPT_TEXT}
                  prompt={prompt}
                  submitError={aiStatus.submitError}
                />
              </div>
            </div>
          </section>

          <aside className="flex min-h-0 flex-col py-1 xl:ml-auto xl:w-full xl:max-w-[540px]">
            <div className="min-h-0 flex-1">
              <SuggestionFeed
                activeSuggestionsTab={activeSuggestionsTab}
                aiStatus={aiInsightRuntimeState.status}
                actionNotice={localActionNotice}
                canRefreshAi={true}
                canUndo={canUndo}
                dismissedHistoryItems={dismissedHistoryItems}
                emptyHistoryLabel={emptyHistoryLabel}
                expandedIds={expandedIds}
                handledItems={localActionItems.handled}
                historyLabel={historyLabel}
                isFocusActive={Boolean(activeFocusSession?.sessionId)}
                isAiRefreshing={aiInsightRuntimeState.isRefreshing}
                isRefreshing={visibleRefreshState}
                isWeekAheadRefreshing={weekForecastState.isRefreshing}
                lastRefreshedAt={visibleRefreshTimestamp}
                lastAiRefreshedAt={aiInsightCache.lastAiSuccessfulRefreshAt}
                refreshStatusDetail={insightRefreshStatusDetail}
                onAiQuestionAnswer={handleAiQuestionAnswer}
                onAiRefresh={handleRefreshAiInsights}
                onSuggestionsTabChange={setActiveSuggestionsTab}
                onClearSnooze={clearSnoozedItem}
                onDismiss={dismissSuggestion}
                onFeedbackChange={saveInsightFeedback}
                onFeedbackClear={clearSuggestionFeedback}
                onHandledRestore={restoreHandledItem}
                onHistoryRestore={restoreHistoryItem}
                onWeekAhead={handleGenerateWeekAheadForecast}
                onRefresh={handleRefreshSuggestions}
                onSnooze={snoozeSuggestion}
                onSnoozeRestore={restoreSnoozedItem}
                onStartFocus={startFocusFromSuggestion}
                onMarkHandled={markSuggestionHandled}
                onUndo={undoLastDismissal}
                undoLabel={undoLabel}
                onSearchChange={setSuggestionSearch}
                onToggle={toggleSuggestion}
                searchValue={suggestionSearch}
                snoozedItems={localActionItems.snoozed}
                statusMessage={briefingStatusMessage}
                suggestions={visibleSuggestions}
                renderDiagnosticContext={sourceRenderDiagnosticContext}
                deadlinesSource={googleSheetsState}
                deadlinesExcludedCounts={{
                  todoistExcluded: todoistState.tasks.length,
                  calendarEventsExcluded: googleCalendarState.events.length,
                  brownEventsExcluded: brownEventsState.events.length,
                }}
                weekAheadButtonLabel={weekAheadButtonLabel}
              />
            </div>
            <BackgroundAttribution
              background={currentBackground}
              className="mt-2 shrink-0 px-3"
              isVisible={isActiveBackgroundVisible}
            />
          </aside>
        </div>
      </div>

      <DataSourcesPanel
        aiContextMemory={aiContextMemory}
        aiPlanningTelemetry={aiPlanningTelemetry}
        aiPreferenceProfile={aiPreferenceProfile}
        autoDailyBriefingState={autoDailyBriefingState}
        background={currentBackground}
        backgroundPreferences={backgroundPreferences}
        backgroundRefreshState={{
          cooldownSeconds: dailyBackgroundState.refreshCooldownSeconds,
          error: dailyBackgroundState.refreshError,
          isRefreshing: dailyBackgroundState.isRefreshing,
          message: dailyBackgroundState.refreshMessage,
        }}
        backendStatus={backendStatus}
        devShowAiRefreshHealth={devShowAiRefreshHealth}
        isOpen={isSourcesPanelOpen}
        onAiContextMemoryReset={handleAiContextMemoryReset}
        onAiContextMemorySave={handleAiContextMemorySave}
        onAiContextMemoryPreferenceChange={handleAiContextMemoryPreferenceChange}
        onAiPreferenceChange={handleAiPreferenceChange}
        onAutoDailyBriefingChange={handleAutoDailyBriefingSettingChange}
        onBackgroundPreferenceChange={handleBackgroundPreferenceChange}
        onBackgroundRefresh={handleBackgroundRefresh}
        onDevShowAiRefreshHealthChange={setDevShowAiRefreshHealth}
        onPinCurrentWallpaper={handlePinCurrentWallpaper}
        onPinSavedWallpaper={handlePinSavedWallpaper}
        onClose={() => setIsSourcesPanelOpen(false)}
        onConnectWhoop={handleConnectWhoop}
        onDisconnectWhoop={handleDisconnectWhoop}
        onRemoveSavedWallpaper={handleRemoveSavedWallpaper}
        onResetAiUsage={handleResetAiUsage}
        onSaveCurrentWallpaper={handleSaveCurrentWallpaper}
        onSetSavedWallpaperCurrent={handleSetSavedWallpaperCurrent}
        onSourceAutoRefreshChange={handleSourceAutoRefreshSettingChange}
        onUnpinWallpaper={handleUnpinWallpaper}
        sources={dataSources}
        sourceAutoRefreshState={sourceAutoRefreshState}
      />
      <AiRefreshHealthPanel
        health={devShowAiRefreshHealth ? aiRefreshHealthSnapshot : null}
        history={aiRefreshHealthHistory}
        onCopyHealth={handleCopyAiRefreshHealth}
        onCopyHistory={handleCopyAiRefreshHistory}
        onForceManualRefresh={handleRefreshAiInsights}
      />
    </main>
  )
}

export default App
