import { Component, createElement, memo, useEffect, useMemo, useRef, useState } from 'react'
import DeadlinesView from './DeadlinesView.jsx'
import GlassCard from './GlassCard.jsx'
import { commonIconMap, getSuggestionIcon, getSuggestionIconDiagnostic } from '../utils/iconMap.js'
import { normalizeSuggestionCard } from '../utils/suggestionCard.js'
import {
  buildDeadlinesDiagnostic,
  buildGoogleSheetsDeadlineModel,
} from '../utils/sheetDeadlines.js'
import {
  canSnoozeCard,
  canStartFocusFromCard,
  getSnoozeCardDecision,
  getCardSourceUrl,
  getSnoozePresetOptions,
} from '../utils/cardActions.js'
import {
  INSIGHT_FEEDBACK_LABELS,
  INSIGHT_FEEDBACK_OPTIONS,
} from '../utils/insightFeedback.js'
import {
  APPLICATION_PLANNING_STATES,
  getApplicationPlanningState,
} from '../utils/applicationPlanning.js'

const GROUP_COLLAPSE_STORAGE_KEY = 'northline-all-source-group-collapse-v1'
const suggestionTabs = []
const APP_LOCAL_TIMEZONE = 'America/New_York'
const defaultCollapsedGroups = new Set(['Context'])
const sourceGroupOrder = ['Active', 'Needs Review', 'Context']
const notificationSections = new Set(['Active', 'Needs Review', 'Context', 'Hidden'])
const AI_REVIEWED_TAG = '\u25C6 AI'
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
const BLOCKED_NEXT_ACTION_PATTERNS = [
  /\bwrite one concrete next step\b/i,
  /\bchoose one focused task\b/i,
  /\bdo the next step\b/i,
  /\bmake progress\b/i,
  /\bwork on this\b/i,
]
let lastNotificationRoutingDiagnosticsKey = ''
let lastRenderedNotificationsDiagnosticKey = ''
let lastUiCardPolishDiagnosticKey = ''
let lastNonAiCardBugfixDiagnosticKey = ''
let lastNonAiPolishDiagnosticKey = ''

const routedCardSectionKeys = {
  Active: 'active',
  'Needs Review': 'needsReview',
  Context: 'context',
  Hidden: 'hidden',
}

const emptyNotificationRenderNormalization = {
  responseOk: true,
  responseKeysReceived: ['suggestions'],
  apiRoutedCardsExists: false,
  apiActiveArrayExists: false,
  apiNeedsReviewArrayExists: false,
  apiContextArrayExists: false,
  apiHiddenArrayExists: false,
  originalCardCount: 0,
  normalizedCardCount: 0,
  malformedCardCount: 0,
  skippedCardCount: 0,
  malformedCards: [],
  skippedCards: [],
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function sanitizeRenderErrorMessage(error) {
  const message = error instanceof Error ? error.message : String(error ?? 'Unknown render error')

  return message
    .replace(/\b(authorization|access_token|refresh_token|client_secret|api_key|token|secret)\b\s*[:=]\s*[^,\s}]+/gi, '$1=[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220)
}

function getSafeIsoTimestamp(value) {
  const date = value ? new Date(value) : null

  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : new Date().toISOString()
}

function getRoutedCardsSectionKey(sectionName) {
  return routedCardSectionKeys[sectionName] ?? 'context'
}

function getRawNotificationInputShape(value) {
  if (Array.isArray(value)) {
    return {
      cards: value,
      responseOk: true,
      responseKeysReceived: ['suggestions'],
      apiRoutedCardsExists: false,
      apiActiveArrayExists: false,
      apiNeedsReviewArrayExists: false,
      apiContextArrayExists: false,
      apiHiddenArrayExists: false,
    }
  }

  if (!isPlainObject(value)) {
    return {
      cards: [],
      responseOk: false,
      responseKeysReceived: [],
      apiRoutedCardsExists: false,
      apiActiveArrayExists: false,
      apiNeedsReviewArrayExists: false,
      apiContextArrayExists: false,
      apiHiddenArrayExists: false,
    }
  }

  const routedCards = isPlainObject(value.routedCards) ? value.routedCards : null
  const active = Array.isArray(routedCards?.active) ? routedCards.active : []
  const needsReview = Array.isArray(routedCards?.needsReview) ? routedCards.needsReview : []
  const context = Array.isArray(routedCards?.context) ? routedCards.context : []

  return {
    cards: routedCards ? [...active, ...needsReview, ...context] : [],
    responseOk: Boolean(routedCards),
    responseKeysReceived: Object.keys(value).sort(),
    apiRoutedCardsExists: Boolean(routedCards),
    apiActiveArrayExists: Array.isArray(routedCards?.active),
    apiNeedsReviewArrayExists: Array.isArray(routedCards?.needsReview),
    apiContextArrayExists: Array.isArray(routedCards?.context),
    apiHiddenArrayExists: Array.isArray(routedCards?.hidden),
  }
}

function getNotificationDisplayFieldIssues(card) {
  return [
    card.id ? '' : 'id',
    card.title ? '' : 'title',
    card.source ? '' : 'source',
  ].filter(Boolean)
}

function normalizeNotificationSuggestionForRender(card, index) {
  if (!isPlainObject(card)) {
    return {
      suggestion: null,
      skipped: {
        index,
        reason: Array.isArray(card) ? 'array card payload' : `${typeof card} card payload`,
      },
      malformed: null,
    }
  }

  const missingDisplayFields = getNotificationDisplayFieldIssues(card)
  const optionalDefaults = [
    Array.isArray(card.tags) ? '' : 'tags',
    card.subtitle ? '' : 'subtitle',
    card.cardType ? '' : 'cardType',
    card.updatedAt ? '' : 'updatedAt',
    card.expanded !== undefined ? '' : 'expanded',
    Array.isArray(card.detailSections) || Array.isArray(card.sections) ? '' : 'sections',
    Array.isArray(card.actions) || card.actions === undefined ? '' : 'actions',
  ].filter(Boolean)
  const fallbackId = card.id || `notification-card-${index}`
  const fallbackTitle = card.title || 'Untitled card'
  const fallbackSource = card.source || 'Unknown source'
  const normalized = normalizeSuggestionCard({
    ...card,
    id: fallbackId,
    title: fallbackTitle,
    category: card.category || 'Data',
    source: fallbackSource,
    subtitle: card.subtitle || card.summary || card.short || '',
    tags: Array.isArray(card.tags) ? card.tags : [],
    updatedAt: getSafeIsoTimestamp(card.updatedAt || card.sourceMetadata?.lastRefreshedAt || card.createdAt),
    createdAt: getSafeIsoTimestamp(card.createdAt || card.updatedAt || card.sourceMetadata?.lastRefreshedAt),
    detailSections: Array.isArray(card.detailSections)
      ? card.detailSections
      : Array.isArray(card.sections)
        ? card.sections
        : [],
    actions: Array.isArray(card.actions) ? card.actions : [],
    sourceMetadata: isPlainObject(card.sourceMetadata) ? card.sourceMetadata : null,
  })

  return {
    suggestion: normalized,
    skipped: null,
    malformed: missingDisplayFields.length
      ? {
          id: String(fallbackId),
          title: String(fallbackTitle),
          missingDisplayFields,
          optionalDefaults,
        }
      : null,
  }
}

function normalizeNotificationSuggestionsForRender(rawSuggestions) {
  const inputShape = getRawNotificationInputShape(rawSuggestions)
  const normalizedResults = inputShape.cards.map(normalizeNotificationSuggestionForRender)
  const suggestions = normalizedResults
    .map((result) => result.suggestion)
    .filter(Boolean)
  const skippedCards = normalizedResults
    .map((result) => result.skipped)
    .filter(Boolean)
  const malformedCards = normalizedResults
    .map((result) => result.malformed)
    .filter(Boolean)

  return {
    suggestions,
    diagnostic: {
      ...emptyNotificationRenderNormalization,
      ...inputShape,
      originalCardCount: inputShape.cards.length,
      normalizedCardCount: suggestions.length,
      malformedCardCount: malformedCards.length,
      skippedCardCount: skippedCards.length,
      malformedCards: malformedCards.slice(0, 8),
      skippedCards: skippedCards.slice(0, 8),
    },
  }
}

function summarizeNotificationCardForDiagnostic(suggestion, section = '') {
  return {
    id: String(suggestion?.id ?? ''),
    title: cleanDisplayTitle(suggestion ?? {}),
    cardType: normalizeCardKind(suggestion?.cardType) || getCategoryTag(suggestion ?? {}),
    source: getDisplaySource(suggestion?.source),
    section,
  }
}

function getStatusTagClasses(tag) {
  if (['Overdue', 'Issue'].includes(tag)) {
    return 'bg-rose-200/68 text-rose-950'
  }

  if (['Today', 'Focus Block', 'Current'].includes(tag)) {
    return 'bg-sky-100/74 text-sky-950'
  }

  if (['Tomorrow', 'Needs Review', 'Stale', 'Priority', 'Interview Prep', 'Decision Needed'].includes(tag)) {
    return 'bg-amber-100/74 text-amber-950'
  }

  if (tag === 'Submitted') {
    return 'bg-emerald-100/70 text-emerald-950'
  }

  if (['Waiting', 'Blocked', 'Workout Logged'].includes(tag)) {
    return 'bg-violet-100/70 text-violet-950'
  }

  if (['Maintenance', 'Info', 'Lunch', 'Dinner', 'Upcoming'].includes(tag)) {
    return 'bg-white/10 text-[color:var(--text-primary)]'
  }

  if (['Plan', 'Focus', 'Risk', 'Progress', 'Schedule', 'Recovery', 'Food', 'Ignore', 'Conflict', 'Cleanup'].includes(tag)) {
    return 'bg-emerald-100/72 text-emerald-950'
  }

  return 'bg-white/10 text-[color:var(--text-primary)]'
}

function getSafeUrgency(urgency) {
  const numericUrgency = Number(urgency)

  if (!Number.isFinite(numericUrgency)) {
    return 3
  }

  return Math.min(5, Math.max(1, Math.round(numericUrgency)))
}

const allowedCategories = new Set([
  'Schedule',
  'Assignment',
  'Exam',
  'Project',
  'Admin',
  'Health',
  'Weather',
  'Event',
  'Dining',
  'Data',
  'Application',
  'Task',
  'Topic',
  'AI',
])
const TODOIST_DURATION_DISPLAY_RANGES = Object.freeze({
  'very quick': 'under 15 min',
  quick: '15-30 min',
  moderate: '30-60 min',
  long: '1-3 hr',
  'very long': 'over 3 hr',
})

function normalizeCardKind(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function getExplicitCardKind(suggestion = {}) {
  const cardType = normalizeCardKind(suggestion.cardType)
  const scheduleKind = normalizeCardKind(suggestion.sourcePayload?.scheduleKind)

  if (
    cardType === 'daily_schedule' ||
    cardType === 'today_schedule' ||
    scheduleKind === 'today' ||
    (
      /^schedule-today-/i.test(String(suggestion.id ?? '')) &&
      Boolean(suggestion.sourcePayload?.scheduleContext?.today)
    )
  ) {
    return 'today_schedule'
  }

  if (cardType === 'lookahead' || cardType === 'lookahead_schedule') {
    return 'lookahead_schedule'
  }

  if (cardType === 'best_block' || cardType === 'work_schedule_plan' || cardType === 'focus_block') {
    return 'focus_block'
  }

  if (cardType === 'exam_conflict' || cardType === 'travel_conflict') {
    return cardType
  }

  if (cardType === 'schedule' && !isDailyAiBriefingV2Card(suggestion)) {
    return 'focus_block'
  }

  if (scheduleKind === 'candidate_block') {
    return 'focus_block'
  }

  if (scheduleKind === 'lookahead') {
    return 'lookahead_schedule'
  }

  if (scheduleKind === 'travel_warning') {
    return 'travel_conflict'
  }

  if (scheduleKind === 'exam_conflict') {
    return 'exam_conflict'
  }

  if (scheduleKind === 'exam_lookahead') {
    return 'exam'
  }

  return ''
}

function getCategoryTag(suggestion = {}) {
  const explicitKind = getExplicitCardKind(suggestion)
  const cardType = normalizeCardKind(suggestion.cardType)
  const searchText = getSuggestionSearchText(suggestion)
  const title = String(suggestion.title ?? '')
  const category = String(suggestion.category ?? '')
  const metadataGroup = String(suggestion.sourceMetadata?.groupName ?? '')
  const source = String(suggestion.source ?? '').toLowerCase()

  if (['today_schedule', 'lookahead_schedule', 'focus_block', 'travel_conflict'].includes(explicitKind)) {
    return 'Schedule'
  }

  if (explicitKind === 'exam_conflict' || explicitKind === 'exam') {
    return 'Exam'
  }

  if (cardType === 'topic' || category === 'Topic' || metadataGroup === 'Topics') {
    return 'Topic'
  }

  if (searchText.includes('sync failed') || searchText.includes('failed to load') || searchText.includes('assignments did not load')) {
    return 'Data'
  }

  if (/\b(exam|quiz|midterm|final)\b/i.test(searchText)) {
    return 'Exam'
  }

  if (category === 'Todoist' || source.includes('todoist')) {
    return 'Task'
  }

  if (metadataGroup === 'Assignments' || category === 'School' || title.startsWith('Due Soon:') || title.startsWith('Overdue:')) {
    return 'Assignment'
  }

  if (metadataGroup === 'Exams' || category === 'Exam') {
    return 'Exam'
  }

  if (metadataGroup === 'Projects' || category === 'Projects' || title.startsWith('Project:')) {
    return 'Project'
  }

  if (metadataGroup === 'Admin' || category === 'Admin') {
    return 'Admin'
  }

  if (metadataGroup === 'Applications' || searchText.includes('application')) {
    return 'Application'
  }

  if (metadataGroup === "Today's Schedule" || category === 'Calendar' || source.includes('calendar')) {
    return 'Schedule'
  }

  if (metadataGroup === 'Dining' || category === 'Food' || title.startsWith('Dining')) {
    return 'Dining'
  }

  if (metadataGroup === 'Events' || category === 'Campus' || title.startsWith('Event:')) {
    return 'Event'
  }

  if (metadataGroup === 'Weather' || category === 'Weather' || title.startsWith('Weather:')) {
    return 'Weather'
  }

  if (category === 'Health' || source.includes('whoop')) {
    return 'Health'
  }

  if (category === 'AI' || source.includes('ai insight')) {
    return 'AI'
  }

  return allowedCategories.has(category) ? category : 'Task'
}

function isTodoistSuggestion(suggestion = {}) {
  return /todoist/i.test(
    `${suggestion.source ?? ''} ${suggestion.category ?? ''} ${suggestion.sourceMetadata?.sourceType ?? ''}`,
  )
}

function getTodoistDurationLabelFromSuggestion(suggestion = {}) {
  const candidateValues = [
    suggestion.todoistDurationLabel,
    suggestion.durationLabel,
    suggestion.sourcePayload?.todoistDurationLabel,
    suggestion.sourcePayload?.durationLabel,
    ...(Array.isArray(suggestion.sourcePayload?.labels) ? suggestion.sourcePayload.labels : []),
    ...(Array.isArray(suggestion.detailSections)
      ? suggestion.detailSections
          .filter((section) => /^labels?$/i.test(String(section?.title ?? '').trim()))
          .flatMap((section) => (Array.isArray(section.items) ? section.items : []))
      : []),
  ]

  return candidateValues
    .map((value) => cleanDisplayText(value))
    .find((value) => Boolean(TODOIST_DURATION_DISPLAY_RANGES[value.toLowerCase()])) ?? ''
}

function getTodoistDurationDisplay(suggestion = {}) {
  const label = getTodoistDurationLabelFromSuggestion(suggestion)
  const range = TODOIST_DURATION_DISPLAY_RANGES[label.toLowerCase()]

  return label && range ? `${label} \u00b7 ${range}` : ''
}

function isDailyAiBriefingV2Card(suggestion) {
  return suggestion.aiBriefingVersion === 2 ||
    suggestion.cardGroup === 'daily_ai_v2' ||
    String(suggestion.sourceStatus ?? '').includes('Daily AI Briefing v2')
}

function getDailyAiBriefingV2Tag(suggestion) {
  const normalizedType = String(suggestion.cardType ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  const labels = {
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
    lookahead: 'Look Ahead',
    lookahead_schedule: 'Look Ahead',
  }

  if (
    normalizedType === 'schedule' &&
    /\b(look ahead|lookahead|next 7 days|week)\b/i.test(String(suggestion.title ?? ''))
  ) {
    return 'Look Ahead'
  }

  return labels[normalizedType] || 'Plan'
}

function isTimeBoundSuggestion(suggestion) {
  const categoryTag = getCategoryTag(suggestion)
  const metadataGroup = String(suggestion.sourceMetadata?.groupName ?? '')

  return ['Schedule', 'Assignment', 'Exam', 'Task', 'Event', 'Admin', 'Application'].includes(categoryTag) ||
    ['Assignments', 'Exams', "Today's Schedule", 'Events', 'Admin', 'Applications'].includes(metadataGroup)
}

function isApplicationSuggestion(suggestion = {}) {
  return normalizeCardKind(suggestion.cardType) === 'application' || getCategoryTag(suggestion) === 'Application'
}

function getApplicationPlanningStateForSuggestion(suggestion = {}) {
  const explicitState = String(
    suggestion.sourcePayload?.applicationPlanningState ??
      suggestion.sourcePayload?.normalizedPlanningState ??
      '',
  ).trim()

  if (explicitState) {
    return explicitState
  }

  return getApplicationPlanningState(
    suggestion.sourcePayload?.rawStatus ??
      suggestion.sourcePayload?.status ??
      getEvidenceValue(suggestion, 'Status') ??
      suggestion.decisionLabel ??
      suggestion.summary,
  )
}

function getStatusTag(suggestion) {
  const explicitKind = getExplicitCardKind(suggestion)
  const searchText = getSuggestionSearchText(suggestion)
  const dueDateLabel = formatDueDate(suggestion.dueDate)
  const categoryTag = getCategoryTag(suggestion)
  const decisionLabel = String(suggestion.decisionLabel ?? '')
  const assignmentTiming = getAssignmentTimingPayload(suggestion)

  if (explicitKind === 'today_schedule') {
    return 'Schedule'
  }

  if (explicitKind === 'lookahead_schedule') {
    return 'Look Ahead'
  }

  if (explicitKind === 'focus_block') {
    return 'Focus Block'
  }

  if (explicitKind === 'travel_conflict' || explicitKind === 'exam_conflict') {
    return 'Conflict'
  }

  if (['Today', 'Tomorrow', 'Upcoming', 'Needs Review'].includes(decisionLabel)) {
    return decisionLabel
  }

  if (searchText.includes('sync failed') || searchText.includes('failed to load') || searchText.includes('unavailable') || categoryTag === 'Data') {
    return 'Issue'
  }

  if (categoryTag === 'Health' && getHealthWorkoutTodayValue(suggestion)) {
    return 'Workout Logged'
  }

  if (isApplicationSuggestion(suggestion)) {
    const planningState = getApplicationPlanningStateForSuggestion(suggestion)

    if (planningState === APPLICATION_PLANNING_STATES.waiting) {
      return 'Waiting'
    }

    if (planningState === APPLICATION_PLANNING_STATES.interviewPrep) {
      return 'Interview Prep'
    }

    if (planningState === APPLICATION_PLANNING_STATES.decisionNeeded) {
      return 'Decision Needed'
    }

    if (planningState === APPLICATION_PLANNING_STATES.completed) {
      return 'Completed'
    }
  }

  if (searchText.includes('submitted')) {
    return 'Submitted'
  }

  if (searchText.includes('waiting')) {
    return 'Waiting'
  }

  if (searchText.includes('stale') || searchText.includes('last worked')) {
    return 'Stale'
  }

  if (searchText.includes('pinned')) {
    return 'Info'
  }

  if (isTimeBoundSuggestion(suggestion) && searchText.includes('overdue')) {
    return 'Overdue'
  }

  if (assignmentTiming?.isOverdue) {
    return 'Overdue'
  }

  if (assignmentTiming?.isDueOnPracticalToday) {
    return 'Today'
  }

  if (assignmentTiming?.isActualDueToday) {
    return 'Today'
  }

  if (assignmentTiming?.isDueOnPracticalTomorrow) {
    return 'Tomorrow'
  }

  if (isTimeBoundSuggestion(suggestion) && (searchText.includes('due today') || (dueDateLabel && isSameDay(suggestion.dueDate, new Date())))) {
    return 'Today'
  }

  if (isTimeBoundSuggestion(suggestion) && (searchText.includes('due tomorrow') || (dueDateLabel && isTomorrow(suggestion.dueDate)))) {
    return 'Tomorrow'
  }

  if (categoryTag === 'Schedule') {
    return 'Focus Block'
  }

  if (categoryTag === 'Dining') {
    return searchText.includes('dinner') ? 'Dinner' : 'Lunch'
  }

  return 'Info'
}

function getSuggestionTags(suggestion) {
  if (isDailyAiBriefingV2Card(suggestion)) {
    return [getDailyAiBriefingV2Tag(suggestion)]
  }

  const explicitKind = getExplicitCardKind(suggestion)

  if (explicitKind === 'today_schedule') {
    return ['Schedule', 'Today']
  }

  if (explicitKind === 'lookahead_schedule') {
    return ['Look Ahead', 'Week']
  }

  if (explicitKind === 'focus_block') {
    return ['Focus Block', 'Schedule']
  }

  if (explicitKind === 'travel_conflict') {
    return ['Conflict', 'Schedule']
  }

  if (explicitKind === 'exam_conflict') {
    return ['Conflict', 'Exam']
  }

  return [getStatusTag(suggestion), getCategoryTag(suggestion)]
    .filter(Boolean)
    .filter((tag, index, tags) => tags.indexOf(tag) === index)
    .slice(0, 2)
}

function isSameDay(value, date) {
  const parsedDate = parseLocalDisplayDate(value)

  return Boolean(
    parsedDate &&
      !Number.isNaN(parsedDate.getTime()) &&
      parsedDate.getFullYear() === date.getFullYear() &&
      parsedDate.getMonth() === date.getMonth() &&
      parsedDate.getDate() === date.getDate(),
  )
}

function isTomorrow(value) {
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  return isSameDay(value, tomorrow)
}

function formatDueDate(dueDate) {
  if (!dueDate) {
    return null
  }

  const normalizedValue = String(dueDate).trim()
  const dateOnlyMatch = normalizedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const date = dateOnlyMatch
    ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
    : new Date(dueDate)

  if (Number.isNaN(date.getTime())) {
    return null
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date)
}

function getSuggestionSearchText(suggestion) {
  return [
    suggestion.category,
    suggestion.decisionLabel,
    suggestion.title,
    suggestion.summary,
    suggestion.short,
    suggestion.detail,
    suggestion.details,
    suggestion.why,
    suggestion.recommendedAction,
    suggestion.sourceMetadata?.groupName,
    suggestion.sourceMetadata?.sourceHealth,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function parseLocalDisplayDate(value) {
  if (!value) {
    return null
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }

  const normalizedValue = String(value).trim()
  const isoDateParts = normalizedValue.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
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
  const date = parseLocalDisplayDate(value)

  if (!date) {
    return ''
  }

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date)
    const partValue = (type) => parts.find((part) => part.type === type)?.value ?? ''

    return [partValue('year'), partValue('month'), partValue('day')].filter(Boolean).join('-')
  } catch {
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-')
  }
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

function getHealthWorkoutTrustDiagnostic(suggestion, now = new Date()) {
  const embeddedDiagnostic = suggestion.sourcePayload?.workoutTrustDiagnostic

  if (
    embeddedDiagnostic &&
    typeof embeddedDiagnostic.workoutTodayDerivedFromExplicitWorkout === 'boolean'
  ) {
    return {
      rawWorkoutCountToday: Number(embeddedDiagnostic.rawWorkoutCountToday) || 0,
      workoutTodayDerivedFromExplicitWorkout: Boolean(embeddedDiagnostic.workoutTodayDerivedFromExplicitWorkout),
      workoutDatesLocal: Array.isArray(embeddedDiagnostic.workoutDatesLocal)
        ? embeddedDiagnostic.workoutDatesLocal.filter(Boolean)
        : [],
      snapshotWorkoutTodayCount: Number.isFinite(Number(embeddedDiagnostic.snapshotWorkoutTodayCount))
        ? Number(embeddedDiagnostic.snapshotWorkoutTodayCount)
        : null,
    }
  }

  const workouts = suggestion.sourcePayload?.workouts ?? {}
  const todayKey = getLocalDateKey(now, APP_LOCAL_TIMEZONE)
  const explicitRecords = getExplicitWorkoutRecords(workouts)
  const workoutDatesLocal = explicitRecords
    .map((workout) => getLocalDateKey(getWorkoutStartedAt(workout), APP_LOCAL_TIMEZONE))
    .filter(Boolean)
  const rawWorkoutCountToday = explicitRecords
    .filter((workout) => getLocalDateKey(getWorkoutStartedAt(workout), APP_LOCAL_TIMEZONE) === todayKey)
    .length

  return {
    rawWorkoutCountToday,
    workoutTodayDerivedFromExplicitWorkout: rawWorkoutCountToday > 0,
    workoutDatesLocal: [...new Set(workoutDatesLocal)],
    snapshotWorkoutTodayCount: Number.isFinite(Number(workouts.todayCount)) ? Number(workouts.todayCount) : null,
  }
}

function cleanDiningHallName(value) {
  return String(value ?? '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim()
}

function cleanDisplayTitle(suggestion) {
  const title = String(suggestion.title ?? 'Untitled card')
  const searchText = getSuggestionSearchText(suggestion)
  const categoryTag = getCategoryTag(suggestion)
  const sourcePayload = suggestion.sourcePayload ?? {}

  if (categoryTag === 'Schedule' && /^Schedule:\s*Today$/i.test(title)) {
    return 'Open focus block'
  }

  if (categoryTag === 'Dining') {
    const meal = sourcePayload.meal || (searchText.includes('dinner') ? 'dinner' : 'lunch')
    const hall = cleanDiningHallName(
      sourcePayload.halls?.[0]?.hall ||
        title.replace(/^Dining\s*(?:Lunch|Dinner)?:?/i, '').replace(/Main options/i, ''),
    )
    return [hall || 'Dining', String(meal).toLowerCase()].join(' ').trim()
  }

  if (categoryTag === 'Health' && getHealthWorkoutTodayValue(suggestion)) {
    return 'Training already covered today'
  }

  if (/^Waiting On:\s*\d+/i.test(title) || /^Waiting on\d+/i.test(title)) {
    return 'Waiting items'
  }

  return title
    .replace(/^\s*(?:Admin|Project|Weather|WHOOP|Event|Schedule|Due Soon|Overdue|Review|Stale Task|Dining(?:\s+(?:Lunch|Dinner))?)\s*:\s*/i, '')
    .replace(/^Waiting On:\s*/i, 'Waiting on')
    .replace(/^Waiting on(\d+)/i, 'Waiting on $1')
    .replace(/\s+/g, ' ')
    .trim() || 'Untitled card'
}

function stripSentencePunctuation(value) {
  return String(value ?? '').replace(/[.!?]\s*$/g, '').trim()
}

function getAssignmentTimingPayload(suggestion) {
  const payload = suggestion.sourcePayload ?? {}

  if (normalizeCardKind(suggestion.cardType) !== 'assignment') {
    return null
  }

  return {
    rawDueDate: cleanDisplayText(payload.rawDueDate),
    rawDueTime: cleanDisplayText(payload.rawDueTime),
    actualDueDateLocal: cleanDisplayText(payload.actualDueDateLocal),
    actualDueDateTimeLocal: cleanDisplayText(payload.actualDueDateTimeLocal),
    hasDueTime: Boolean(payload.hasDueTime),
    practicalDueDate: cleanDisplayText(payload.practicalDueDate),
    practicalDueDateReason: cleanDisplayText(payload.practicalDueDateReason),
    isDueOnPracticalToday: Boolean(payload.isDueOnPracticalToday),
    isDueOnPracticalTomorrow: Boolean(payload.isDueOnPracticalTomorrow),
    isActualDueToday: Boolean(payload.isActualDueToday),
    isOverdue: Boolean(payload.isOverdue),
    dueLabel: cleanDisplayText(payload.dueLabel),
    minutesUntilDue: Number.isFinite(Number(payload.minutesUntilDue)) ? Number(payload.minutesUntilDue) : null,
    hoursUntilDue: Number.isFinite(Number(payload.hoursUntilDue)) ? Number(payload.hoursUntilDue) : null,
    lookAheadDayBucket: cleanDisplayText(payload.lookAheadDayBucket),
  }
}

function getAssignmentDueDaysFromToday(suggestion) {
  const timing = getAssignmentTimingPayload(suggestion)

  if (!timing) {
    return getDaysFromToday(suggestion.dueDate)
  }

  if (timing.isOverdue) {
    return timing.hasDueTime && Number.isFinite(timing.minutesUntilDue)
      ? Math.min(-1, Math.floor(timing.minutesUntilDue / (24 * 60)) || -1)
      : -1
  }

  if (timing.isDueOnPracticalToday) {
    return 0
  }

  if (timing.isActualDueToday) {
    return 0
  }

  if (timing.isDueOnPracticalTomorrow) {
    return 1
  }

  return timing.lookAheadDayBucket ? getDaysFromToday(timing.lookAheadDayBucket) : getDaysFromToday(suggestion.dueDate)
}

function formatRelativeDue(value, source) {
  if (!value) {
    return ''
  }

  const date = parseLocalDisplayDate(value)

  if (!date || Number.isNaN(date.getTime())) {
    return ''
  }

  const today = new Date()
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  const startTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const days = Math.round((startTarget - startToday) / (24 * 60 * 60 * 1000))
  const prefix = String(source ?? '').toLowerCase().includes('todoist') ? 'Dated' : 'Due'

  if (days < 0) {
    return `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`
  }

  if (days === 0) {
    return `${prefix} today`
  }

  if (days === 1) {
    const timeLabel = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(date)
    const hasTime = date.getHours() || date.getMinutes()
    return hasTime ? `Tomorrow ${timeLabel}` : `${prefix} tomorrow`
  }

  return `${prefix} ${formatDueDate(value)}`
}

function getAiScheduleBlock(suggestion) {
  const block = suggestion.sourcePayload?.aiScheduleBlock ?? suggestion.sourcePayload?.scheduleCandidateBlock

  if (!block || typeof block !== 'object' || Array.isArray(block)) {
    return null
  }

  const start = block.start ? new Date(block.start) : null
  const end = block.end ? new Date(block.end) : null

  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    return null
  }

  return {
    ...block,
    start,
    end,
    durationMinutes: Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000)),
  }
}

function formatBlockMinutes(minutes) {
  const safeMinutes = Math.max(0, Math.round(minutes))

  return `${safeMinutes} min`
}

function getAiScheduleWorkLabel(minutes, block) {
  const safeMinutes = Math.max(0, Math.round(Number(minutes) || 0))

  if (block?.warning) {
    return 'shorter pass or reschedule'
  }

  if (safeMinutes > 90) {
    return 'deep work block'
  }

  if (safeMinutes >= 45) {
    return 'focused progress'
  }

  if (safeMinutes >= 15) {
    return 'small task or status update'
  }

  return 'wrap up or reschedule'
}

function getAiScheduleSubtitle(suggestion, now = new Date()) {
  const block = getAiScheduleBlock(suggestion)

  if (!block) {
    return ''
  }

  const startsInMinutes = Math.ceil((block.start.getTime() - now.getTime()) / 60000)
  const minutesLeft = Math.ceil((block.end.getTime() - now.getTime()) / 60000)
  const aiPlanLabel =
    getAiSchedulePlanLabel(suggestion, block) ||
    getAiEnhancementText(suggestion, 'nativeNextAction') ||
    getAiEnhancementText(suggestion, 'nativeTimingHint')

  if (startsInMinutes > 0) {
    return `Starts in ${formatBlockMinutes(startsInMinutes)} \u00b7 ${aiPlanLabel || getAiScheduleWorkLabel(block.durationMinutes, block)}`
  }

  if (minutesLeft > 0) {
    return `${formatBlockMinutes(minutesLeft)} left \u00b7 ${aiPlanLabel || getAiScheduleWorkLabel(minutesLeft, block)}`
  }

  return 'Block passed \u00b7 reschedule or mark progress'
}

function getScheduleCandidateSubtitle(suggestion, now = new Date()) {
  const block = getAiScheduleBlock(suggestion)

  if (!block) {
    return ''
  }

  const startsInMinutes = Math.ceil((block.start.getTime() - now.getTime()) / 60000)
  const minutesLeft = Math.ceil((block.end.getTime() - now.getTime()) / 60000)
  const aiPlanLabel =
    getAiSchedulePlanLabel(suggestion, block) ||
    getAiEnhancementText(suggestion, 'nativeNextAction') ||
    getAiEnhancementText(suggestion, 'nativeTimingHint')
  const suggestedUse = cleanDisplayText(
    aiPlanLabel ||
    suggestion.sourcePayload?.scheduleFocusUse ||
      block.suggestedUse ||
      block.recommendedUse ||
      'choose one focused task',
  )

  if (startsInMinutes > 0) {
    return aiPlanLabel
      ? `${block.localRange || ''}${block.localRange ? ' \u00b7 ' : ''}${aiPlanLabel}`
      : `${block.localRange || ''}${block.localRange ? ' \u00b7 ' : ''}${formatBlockMinutes(block.durationMinutes)} usable`
  }

  if (minutesLeft > 0) {
    return `${formatBlockMinutes(minutesLeft)} left \u00b7 ${suggestedUse || getAiScheduleWorkLabel(minutesLeft, block)}`
  }

  return 'Block passed \u00b7 reschedule if still needed'
}

function getCompactSubtitle(suggestion, now = new Date()) {
  if (suggestion.sourcePayload?.scheduleCandidateBlock) {
    const liveSubtitle = getScheduleCandidateSubtitle(suggestion, now)

    if (liveSubtitle) {
      return liveSubtitle
    }
  }

  if (
    isDailyAiBriefingV2Card(suggestion) && suggestion.cardType === 'schedule'
  ) {
    const liveSubtitle = getAiScheduleSubtitle(suggestion, now)

    if (liveSubtitle) {
      return liveSubtitle
    }
  }

  const tags = getSuggestionTags(suggestion)
  const searchText = getSuggestionSearchText(suggestion)
  const categoryTag = getCategoryTag(suggestion)
  const dueLabel = isTimeBoundSuggestion(suggestion) ? formatRelativeDue(suggestion.dueDate, suggestion.source) : ''
  const sourcePayload = suggestion.sourcePayload ?? {}
  const todoistDurationDisplay = isTodoistSuggestion(suggestion)
    ? getTodoistDurationDisplay(suggestion)
    : ''
  const parts = []

  if (categoryTag === 'Exam') {
    const location = sourcePayload.location || (searchText.includes('online') ? 'online' : searchText.includes('in person') ? 'in person' : '')
    const course = sourcePayload.course || suggestion.evidenceFields?.find((field) => field?.label === 'Course')?.value
    const dateLabel = formatDueDate(suggestion.dueDate)
    return [tags[0] === 'Upcoming' ? dateLabel : '', course, location].filter(Boolean).join(' · ')
  }

  if (categoryTag === 'Weather') {
    return stripSentencePunctuation(suggestion.summary || suggestion.short)
      .replace(/^.+?:\s*/, '') || 'no schedule impact'
  }

  if (categoryTag === 'Dining') {
    return 'Main options available'
  }

  if (categoryTag === 'Health' && tags.includes('Workout Logged')) {
    return 'Workout logged today · recovery only'
  }

  if (dueLabel) {
    parts.push(dueLabel)
  }

  if (tags.includes('Waiting')) {
    parts.push('waiting on reply')
  } else if (tags.includes('Submitted')) {
    parts.push('submitted')
  } else if (tags.includes('Issue')) {
    parts.push('plan may be incomplete')
  } else if (tags.includes('Workout Logged')) {
    parts.push('recovery only')
  } else if (todoistDurationDisplay) {
    parts.push(todoistDurationDisplay)
  } else if (suggestion.estimatedTime && !['Today', 'Readiness'].includes(suggestion.estimatedTime)) {
    parts.push(suggestion.estimatedTime)
  }

  if (!parts.length) {
    const summary = stripSentencePunctuation(suggestion.summary || suggestion.short)
      .replace(/^.+?\s+is flagged for\s+/i, '')
      .replace(/^.+?:\s*/, '')

    if (summary && !/(why included|included because|evidence)/i.test(summary)) {
      parts.push(summary)
    }
  }

  if (searchText.includes('assignments failed to load')) {
    return 'Today\'s plan may be missing deadlines'
  }

  return parts.filter(Boolean).slice(0, 2).join(' · ')
}

function getSourceFreshness(suggestion, fallbackTimestamp = null) {
  const sourceName = getShortSourceName(suggestion) || getDisplaySource(suggestion.source)
  const freshness = formatFreshnessLabel(suggestion.sourceMetadata?.lastRefreshedAt || fallbackTimestamp)
  const health = getCompactHealthLabel(suggestion.sourceMetadata?.sourceHealth)

  return [sourceName, health, freshness].filter(Boolean).join(' · ')
}

function getAiBriefingV2ExpandedSections(suggestion) {
  const sourcesUsed = Array.isArray(suggestion.sourcesUsed)
    ? suggestion.sourcesUsed.filter(Boolean)
    : []

  return [
    {
      title: 'Recommendation',
      items: [suggestion.recommendation || suggestion.details || suggestion.summary || suggestion.short],
    },
    {
      title: 'Reason',
      items: [suggestion.reason || suggestion.why],
    },
    {
      title: 'Next step',
      items: [suggestion.nextStep || suggestion.recommendedAction || suggestion.actionLabel],
    },
    {
      title: 'Sources used',
      items: sourcesUsed.length ? sourcesUsed : ['Compact planning context'],
    },
  ].filter((section) => section.items?.filter(Boolean).length)
}

function getExpandedSections(suggestion, fallbackTimestamp = null) {
  if (isDailyAiBriefingV2Card(suggestion)) {
    return getAiBriefingV2ExpandedSections(suggestion)
  }

  const visibleDetailSections = Array.isArray(suggestion.detailSections)
    ? suggestion.detailSections.filter((section) => !isSourceDetailSection(section))
    : []
  const statusSection = visibleDetailSections.find((section) => /^(status|state)$/i.test(String(section.title ?? '').trim()))
  const nextSection = visibleDetailSections.find((section) => /^(next step|suggested action|action)$/i.test(String(section.title ?? '').trim()))
  const lastSection = visibleDetailSections.find((section) => /^(last step|key details|details)$/i.test(String(section.title ?? '').trim()))
  const whySection = visibleDetailSections.find((section) => /^(why shown|why flagged|why)$/i.test(String(section.title ?? '').trim()))
  const sourceFreshness = getSourceFreshness(suggestion, fallbackTimestamp)

  return [
    {
      title: 'Status',
      items: statusSection?.items || [suggestion.summary || suggestion.short || suggestion.detail],
    },
    {
      title: 'Last step',
      items: lastSection?.items?.slice(0, 2) || ['Not started.'],
    },
    {
      title: 'Next step',
      items: nextSection?.items || [suggestion.recommendedAction || suggestion.actionLabel || 'Review the source and choose the next step.'],
    },
    {
      title: 'Why shown',
      items: whySection?.items || [getInclusionReason(suggestion) || suggestion.why || 'This card changes what should get attention.'],
    },
    {
      title: 'Source',
      items: [sourceFreshness || getSourceSubtext(suggestion) || getDisplaySource(suggestion.source)],
    },
  ].filter((section) => section.items?.filter(Boolean).length)
}

function formatRefreshTimestamp(refreshedAt) {
  if (!refreshedAt) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(refreshedAt))
}

function formatDismissedTimestamp(timestamp) {
  if (!timestamp) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(timestamp))
}

function formatActionTimestamp(timestamp) {
  if (!timestamp) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(timestamp))
}

function getDisplaySource(source) {
  const sourceName = String(source ?? '').trim()

  if (!sourceName) {
    return 'Unknown source'
  }

  return sourceName === 'Ask Signal' ? 'Ask Northline' : sourceName
}

function getGroupKey(groupName) {
  return String(groupName ?? 'Other')
    .toLowerCase()
    .replace(/&amp;/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'other'
}

function getDefaultGroupCollapsed(groupName) {
  return defaultCollapsedGroups.has(groupName)
}

function loadGroupCollapseState() {
  if (typeof window === 'undefined') {
    return {}
  }

  try {
    const rawValue = window.localStorage.getItem(GROUP_COLLAPSE_STORAGE_KEY)
    const parsedValue = rawValue ? JSON.parse(rawValue) : {}

    if (!parsedValue || typeof parsedValue !== 'object' || Array.isArray(parsedValue)) {
      return {}
    }

    return Object.entries(parsedValue).reduce((state, [key, value]) => {
      if (typeof value === 'boolean') {
        state[key] = value
      }

      return state
    }, {})
  } catch {
    return {}
  }
}

function saveGroupCollapseState(state) {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(GROUP_COLLAPSE_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Collapsed groups are a convenience preference; storage issues should not affect cards.
  }
}

function isGroupCollapsed(groupName, collapseState) {
  const groupKey = getGroupKey(groupName)

  return collapseState[groupKey] ?? getDefaultGroupCollapsed(groupName)
}

function getInclusionReason(suggestion) {
  return suggestion.inclusionReason || suggestion.sourceMetadata?.inclusionReason || ''
}

function cleanDisplayText(value) {
  return String(value ?? '')
    .replace(/Ã‚Â·|Â·/g, '·')
    .replace(/\s*·\s*/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim()
}

function getAiEnhancements(suggestion = {}) {
  if (shouldSuppressWaitingAiEnhancements(suggestion)) {
    return {}
  }

  const direct = suggestion.aiEnhancements && typeof suggestion.aiEnhancements === 'object'
    ? suggestion.aiEnhancements
    : null
  const nested = suggestion.aiInsight?.aiEnhancements && typeof suggestion.aiInsight.aiEnhancements === 'object'
    ? suggestion.aiInsight.aiEnhancements
    : null

  return direct || nested || {}
}

function shouldSuppressWaitingAiEnhancements(suggestion = {}) {
  const text = `${suggestion.title ?? ''} ${suggestion.summary ?? ''} ${suggestion.detail ?? ''}`.toLowerCase()
  const title = String(suggestion.title ?? '')
  const summary = String(suggestion.summary ?? '')
  const waitingCount = Number(`${title} ${summary}`.match(/\b(\d+)\s+waiting\b/i)?.[1] ?? 0)
  const isWaitingSummaryCard = /^waiting items$/i.test(title.trim()) || /\b\d+\s+waiting\b/i.test(summary)

  if (isWaitingSummaryCard && waitingCount < 2) {
    return true
  }

  return /\b(waiting|blocked|follow up|follow-up)\b/.test(text) &&
    waitingCount < 2 &&
    !/\b(due today|due tomorrow|hard deadline|time-sensitive|follow up today|follow-up today)\b/.test(text)
}

function shouldSuppressSmallTaskAiEnhancements(suggestion = {}, hasTodayScheduleDailyPlan = false) {
  if (!hasTodayScheduleDailyPlan) {
    return false
  }

  const typeText = `${suggestion.type ?? ''} ${suggestion.cardType ?? ''} ${suggestion.sourcePayload?.type ?? ''}`.toLowerCase()
  const sourceText = `${suggestion.source ?? ''} ${suggestion.sourcePayload?.source ?? ''}`.toLowerCase()

  if (/\b(today_schedule|lookahead_schedule|focus_block|topic|project|assignment|exam|weather|health|brown_event)\b/.test(typeText)) {
    return false
  }

  const estimatedMinutes = Number(
    `${suggestion.estimatedTime ?? ''} ${suggestion.summary ?? ''} ${suggestion.detail ?? ''}`.match(/\b(\d{1,3})\s*min\b/i)?.[1] ?? NaN,
  )
  const isSmallTask = (/\b(task|today_task|todoist|admin_task|todoist_task|do_today)\b/.test(typeText) || /\btodoist\b/.test(sourceText)) &&
    (!Number.isFinite(estimatedMinutes) || estimatedMinutes <= 15)
  const hasUniqueValue = /\b(blocked|blocker|ambiguous|clarify|hard deadline|high priority|urgent)\b/i
    .test(`${suggestion.title ?? ''} ${suggestion.summary ?? ''} ${suggestion.detail ?? ''}`)

  return isSmallTask && !hasUniqueValue
}

function stripAiEnhancementsForRender(suggestion = {}) {
  if (!suggestion || typeof suggestion !== 'object') {
    return suggestion
  }

  const nextSuggestion = {
    ...suggestion,
    aiInsight: null,
    aiSuggestedMove: '',
    aiCleanupSuggestion: '',
    aiReason: '',
    aiPriorityHint: '',
    aiEnhancements: {},
  }

  if (suggestion.aiInsight && typeof suggestion.aiInsight === 'object') {
    nextSuggestion.aiInsight = {
      ...suggestion.aiInsight,
      insight: '',
      suggestedMove: '',
      cleanupSuggestion: '',
      reason: '',
      aiEnhancements: {},
    }
  }

  return nextSuggestion
}

function getAiEnhancementText(suggestion, type) {
  return cleanDisplayText(getAiEnhancements(suggestion)?.[type])
}

function getAiEnhancementTypes(suggestion) {
  const enhancements = getAiEnhancements(suggestion)
  return AI_NATIVE_ENHANCEMENT_TYPES.filter((type) => {
    if (type === 'aiDailySchedulePlan') {
      return Array.isArray(enhancements.aiDailySchedulePlan?.items) && enhancements.aiDailySchedulePlan.items.length > 0
    }

    if (type === 'scheduleBlockPlan') {
      return Array.isArray(enhancements.scheduleBlockPlans) && enhancements.scheduleBlockPlans.length > 0
    }

    if (type === 'lookAheadDayPlan') {
      return Array.isArray(enhancements.lookAheadDayPlans) && enhancements.lookAheadDayPlans.length > 0
    }

    return Boolean(cleanDisplayText(enhancements[type]))
  })
}

function normalizeScheduleItemKey(value) {
  return cleanDisplayText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

function getRankedSchedulingItemsForDisplay(suggestion) {
  const rankedItems =
    suggestion?.sourcePayload?.scheduleContext?.today?.rankedSchedulingItems ??
    suggestion?.sourcePayload?.rankedSchedulingItems

  return Array.isArray(rankedItems) ? rankedItems : []
}

function isSourceBackedTierOneScheduleItem(item) {
  if (!item || Number(item.urgencyTier) !== 1) {
    return false
  }

  const sourceType = cleanDisplayText(item.sourceType).toLowerCase()
  return ['assignment', 'project', 'admin', 'application', 'todoist'].includes(sourceType)
}

function isOptionalScheduleRowForRepair(item) {
  if (!item || item.locked) {
    return false
  }

  const text = `${item.kind || ''} ${item.title || ''}`.toLowerCase()
  return /\b(workout|walk|recovery|reset|optional|buffer|open)\b/.test(text)
}

function repairDisplaySchedulePriority(items, suggestion) {
  const rankedItems = getRankedSchedulingItemsForDisplay(suggestion)
  const tierOneItems = rankedItems.filter(isSourceBackedTierOneScheduleItem)

  if (!items.length || !tierOneItems.length) {
    return { items, repaired: false }
  }

  const scheduledKeys = new Set(items.map((item) => normalizeScheduleItemKey(item.title)))
  const uncovered = tierOneItems.find((item) => {
    const key = normalizeScheduleItemKey(item.title)
    return key && ![...scheduledKeys].some((scheduledKey) => scheduledKey.includes(key) || key.includes(scheduledKey))
  })

  if (!uncovered) {
    return { items, repaired: false }
  }

  const replaceIndex = items.findIndex(isOptionalScheduleRowForRepair)

  if (replaceIndex < 0) {
    return { items, repaired: false }
  }

  const repairedItems = items.map((item, index) =>
    index === replaceIndex
      ? {
          ...item,
          title: cleanDisplayText(uncovered.title),
          kind: cleanDisplayText(uncovered.sourceType) || item.kind,
          locked: false,
        }
      : item,
  )

  return { items: repairedItems, repaired: true }
}

function getDisplayScheduleContext(suggestion) {
  return suggestion?.sourcePayload?.scheduleContext ?? {}
}

function getDisplayUsableBlocks(suggestion) {
  const blocks = getDisplayScheduleContext(suggestion)?.today?.openBlocks ?? []

  return (Array.isArray(blocks) ? blocks : [])
    .map((block) => {
      const range = splitTimeRangeLabel(block.localRange)
      const start = cleanDisplayText(block.startLocal || range?.startLabel)
      const end = cleanDisplayText(block.endLocal || range?.endLabel)
      const endMeridiem = getMeridiem(end)
      const startMinutes = parseClockLabelToMinutes(start, getMeridiem(start) || endMeridiem)
      const endMinutes = parseClockLabelToMinutes(end, endMeridiem)

      return {
        start,
        end,
        startMinutes,
        endMinutes,
      }
    })
    .filter((block) => block.startMinutes !== null && block.endMinutes !== null && block.endMinutes > block.startMinutes)
}

function getDisplayOpenLabel(startMinutes, endMinutes) {
  const duration = endMinutes - startMinutes

  if (endMinutes >= 22 * 60 && duration <= 45) {
    return 'Wind down'
  }

  if (duration <= 45) {
    return 'Light reset'
  }

  return 'Free evening / personal time'
}

function isDisplayOpenRow(title = '') {
  return /\b(open|free|personal time|recovery|wind down|reset|optional|buffer|light)\b/i.test(String(title ?? ''))
}

function getDisplayScheduleMinutes(item = {}) {
  const endMeridiem = getMeridiem(item.end)
  const startMinutes = item.startMinutes ?? parseClockLabelToMinutes(item.start, getMeridiem(item.start) || endMeridiem)
  const endMinutes = item.endMinutes ?? parseClockLabelToMinutes(item.end, endMeridiem)

  return {
    startMinutes,
    endMinutes,
  }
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

function repairDisplayScheduleCoherence(items = [], suggestion) {
  let repairedItems = items
    .map((item) => {
      const minutes = getDisplayScheduleMinutes(item)
      const unsupportedEvent = /\b(brown event|optional event|event if energy)\b/i.test(item.title)

      if (!unsupportedEvent) {
        return {
          ...item,
          ...minutes,
        }
      }

      return {
        ...item,
        ...minutes,
        title: getDisplayOpenLabel(minutes.startMinutes, minutes.endMinutes),
        kind: 'optional',
      }
    })
    .filter((item) => item.startMinutes !== null && item.endMinutes !== null && item.endMinutes > item.startMinutes)

  for (const block of getDisplayUsableBlocks(suggestion)) {
    const overlappingRows = repairedItems
      .filter((item) => item.startMinutes < block.endMinutes && item.endMinutes > block.startMinutes)
      .sort((left, right) => left.startMinutes - right.startMinutes || left.endMinutes - right.endMinutes)
    let cursor = block.startMinutes

    for (const row of overlappingRows) {
      const rowStart = Math.max(block.startMinutes, row.startMinutes)
      const rowEnd = Math.min(block.endMinutes, row.endMinutes)

      if (rowStart - cursor > 30) {
        repairedItems.push({
          start: formatMinutesAsClockLabel(cursor),
          end: formatMinutesAsClockLabel(rowStart),
          title: getDisplayOpenLabel(cursor, rowStart),
          kind: 'optional',
          locked: false,
          startMinutes: cursor,
          endMinutes: rowStart,
        })
      }

      if (rowEnd > cursor) {
        cursor = rowEnd
      }
    }

    if (block.endMinutes - cursor > 30) {
      repairedItems.push({
        start: formatMinutesAsClockLabel(cursor),
        end: formatMinutesAsClockLabel(block.endMinutes),
        title: getDisplayOpenLabel(cursor, block.endMinutes),
        kind: 'optional',
        locked: false,
        startMinutes: cursor,
        endMinutes: block.endMinutes,
      })
    }
  }

  return repairedItems
    .sort((left, right) => left.startMinutes - right.startMinutes || left.endMinutes - right.endMinutes)
    .map((item) => ({
      start: item.start,
      end: item.end,
      title: item.title,
      kind: item.kind,
      locked: Boolean(item.locked),
    }))
}

function getDisplayWorkEstimateMinutes(value = '') {
  const text = cleanDisplayText(value).toLowerCase()
  const hourMatch = text.match(/\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/)
  if (hourMatch) {
    return Math.round(Number(hourMatch[1]) * 60)
  }

  const minuteMatch = text.match(/\b(\d{1,3})\s*(?:m|min|mins|minute|minutes)\b/)
  return minuteMatch ? Math.round(Number(minuteMatch[1])) : null
}

function getDisplayOpportunityAssignment(suggestions = []) {
  return (Array.isArray(suggestions) ? suggestions : [])
    .map((suggestion) => {
      const text = [
        suggestion?.title,
        suggestion?.summary,
        suggestion?.detail,
        suggestion?.category,
        suggestion?.cardType,
        suggestion?.sourcePayload?.status,
      ].filter(Boolean).join(' ')
      const estimateMinutes = getDisplayWorkEstimateMinutes(text)

      return {
        title: cleanDisplayText(suggestion?.title),
        text,
        estimateMinutes,
      }
    })
    .find((item) =>
      item.title &&
        item.estimateMinutes >= 240 &&
        /\bassignment\b/i.test(item.text) &&
        /\bdue\b/i.test(item.text) &&
        !/\b(completed|complete|done|submitted|graded|cancelled|canceled|archived)\b/i.test(item.text),
    ) ?? null
}

function isReclaimableDisplayOpportunityRow(item = {}) {
  const duration = item.endMinutes - item.startMinutes
  return duration >= 20 &&
    duration <= 45 &&
    !item.locked &&
    !['calendar_event', 'meal'].includes(item.kind) &&
    !/\blaundry\b/i.test(item.title)
}

function repairDisplayOpportunitySchedule(suggestion = {}, suggestions = []) {
  if (!/today_schedule/i.test(`${suggestion.type ?? ''} ${suggestion.cardType ?? ''} ${suggestion.sourcePayload?.type ?? ''}`)) {
    return suggestion
  }

  const enhancements = getAiEnhancements(suggestion)
  const plan = enhancements.aiDailySchedulePlan
  if (!plan || !Array.isArray(plan.items) || !plan.items.length) {
    return suggestion
  }

  const opportunity = getDisplayOpportunityAssignment(suggestions)
  if (!opportunity || plan.items.some((item) => normalizeScheduleItemKey(item?.title).includes(normalizeScheduleItemKey(opportunity.title)))) {
    return suggestion
  }

  const rows = plan.items
    .map((item, index) => {
      const minutes = getDisplayScheduleMinutes(item)
      return {
        ...item,
        index,
        startMinutes: minutes.startMinutes,
        endMinutes: minutes.endMinutes,
        title: cleanDisplayText(item?.title),
        kind: cleanDisplayText(item?.kind),
        locked: Boolean(item?.locked),
      }
    })
    .filter((item) => item.startMinutes !== null && item.endMinutes !== null && item.endMinutes > item.startMinutes)
    .sort((left, right) => left.startMinutes - right.startMinutes || left.endMinutes - right.endMinutes)
  const laundryRow = rows.find((item) => /\blaundry\b/i.test(item.title))
  const earliestStart = laundryRow?.endMinutes ?? rows.find((item) => item.endMinutes > 18 * 60)?.endMinutes ?? 18 * 60
  const reclaimRows = rows.filter((item) =>
    item.startMinutes >= earliestStart &&
      item.startMinutes < 21 * 60 &&
      isReclaimableDisplayOpportunityRow(item),
  )
  const run = []

  for (const row of reclaimRows) {
    const previous = run[run.length - 1]
    if (previous && row.startMinutes - previous.endMinutes > 20) {
      break
    }
    run.push(row)
    if (run[run.length - 1].endMinutes - run[0].startMinutes >= 60) {
      break
    }
  }

  if (!run.length || run[run.length - 1].endMinutes - run[0].startMinutes < 60) {
    return suggestion
  }

  const runIndices = new Set(run.map((row) => row.index))
  const startMinutes = run[0].startMinutes
  const endMinutes = Math.min(run[run.length - 1].endMinutes, startMinutes + 90)
  const repairedItems = [
    ...plan.items.filter((_, index) => !runIndices.has(index)),
    {
      start: formatMinutesAsClockLabel(startMinutes),
      end: formatMinutesAsClockLabel(endMinutes),
      title: `${opportunity.title} - get-ahead block`,
      kind: 'assignment',
      locked: false,
    },
  ].sort((left, right) => {
    const leftMinutes = getDisplayScheduleMinutes(left)
    const rightMinutes = getDisplayScheduleMinutes(right)
    return leftMinutes.startMinutes - rightMinutes.startMinutes || leftMinutes.endMinutes - rightMinutes.endMinutes
  })
  const nextEnhancements = {
    ...enhancements,
    aiDailySchedulePlan: {
      ...plan,
      brief: `${cleanDisplayText(plan.brief)} Use the first post-Laundry opening for ${opportunity.title} so the deadline day is not the first major work block.`,
      items: repairedItems,
    },
  }

  return {
    ...suggestion,
    aiEnhancements: nextEnhancements,
    aiInsight: suggestion.aiInsight
      ? {
          ...suggestion.aiInsight,
          aiEnhancements: nextEnhancements,
        }
      : suggestion.aiInsight,
  }
}

function repairDisplayOpportunityLookAhead(suggestion = {}, suggestions = []) {
  if (getExplicitCardKind(suggestion) !== 'lookahead_schedule') {
    return suggestion
  }

  const opportunity = getDisplayOpportunityAssignment(suggestions)
  if (!opportunity) {
    return suggestion
  }

  const currentInsight = cleanDisplayText(
    getAiEnhancementText(suggestion, 'fallbackSuggestion') ||
      suggestion.aiInsight?.insight ||
      suggestion.aiSuggestedMove,
  )
  if (/\bfinal review\/submission\b/i.test(currentInsight)) {
    return suggestion
  }

  const dueMatch = opportunity.text.match(/\bdue\s+([A-Z][a-z]{2,8}\s+\d{1,2})\b/)
  const dueLabel = dueMatch ? dueMatch[1] : 'the deadline day'
  const opportunityNote = `${opportunity.title} due ${dueLabel} should be final review/submission, not the first major work block.`
  const nextInsight = cleanDisplayText([currentInsight, opportunityNote].filter(Boolean).join(' '))
  const enhancements = getAiEnhancements(suggestion)
  const nextEnhancements = {
    ...enhancements,
    fallbackSuggestion: nextInsight,
  }

  return {
    ...suggestion,
    aiSuggestedMove: nextInsight,
    aiEnhancements: nextEnhancements,
    aiInsight: suggestion.aiInsight
      ? {
          ...suggestion.aiInsight,
          insight: nextInsight,
          aiEnhancements: nextEnhancements,
        }
      : suggestion.aiInsight,
  }
}

function repairDisplayOpportunitySchedules(suggestions = []) {
  return (Array.isArray(suggestions) ? suggestions : [])
    .map((suggestion) => repairDisplayOpportunitySchedule(suggestion, suggestions))
    .map((suggestion) => repairDisplayOpportunityLookAhead(suggestion, suggestions))
}

function getDisplayScheduleBackedBrief(brief = '', items = []) {
  const text = cleanDisplayText(brief)
  const rowText = items.map((item) => item.title).join(' ')
  const hasContradiction =
    /\breserved for\b/i.test(text) ||
    (/\bbrown event\b/i.test(text) && !/\bbrown event\b/i.test(rowText)) ||
    (/\blaundry\b/i.test(text) && !/\blaundry\b/i.test(rowText))

  if (!hasContradiction) {
    return text
  }

  const locked = items.find((item) => item.locked)?.title
  const meals = items.filter((item) => item.kind === 'meal').map((item) => item.title)
  const work = items
    .filter((item) => !item.locked && !['meal', 'optional', 'buffer'].includes(item.kind) && !isDisplayOpenRow(item.title))
    .map((item) => item.title)
  const hasOpen = items.some((item) => item.kind === 'optional' || isDisplayOpenRow(item.title))
  const parts = [
    locked ? `${locked} anchors the fixed part of the day.` : '',
    [...new Set([...meals, ...work])].length
      ? `Use the remaining rows for ${[...new Set([...meals, ...work])].slice(0, 4).join(', ')}.`
      : '',
    hasOpen ? 'Keep the explicit open time genuinely flexible.' : '',
  ].filter(Boolean)

  return cleanDisplayText(parts.join(' '))
}

function getAiDailySchedulePlan(suggestion) {
  const plan = getAiEnhancements(suggestion).aiDailySchedulePlan

  if (!plan || !Array.isArray(plan.items) || !plan.items.length) {
    return null
  }

  const items = plan.items
    .map((item) => ({
      start: cleanDisplayText(item?.start),
      end: cleanDisplayText(item?.end),
      title: cleanDisplayText(item?.title)
        .replace(/\b(.*\b(?:exam|quiz|midterm|final|test)\b.*)$/i, (match) =>
          /\b(review|prep|study|active recall|practice)\b/i.test(match) ? match : `${match} review`,
        ),
      kind: cleanDisplayText(item?.kind),
      locked: Boolean(item?.locked),
    }))
    .filter((item) => item.start && item.end && item.title)

  const priorityRepair = repairDisplaySchedulePriority(items, suggestion)
  const coherentItems = repairDisplayScheduleCoherence(priorityRepair.items, suggestion)
  const brief = priorityRepair.repaired
    ? 'Overdue source-backed work stays ahead of optional recovery; quick P1 admin is grouped and the longest block stays on Learn Python.'
    : cleanDisplayText(plan.brief)

  return coherentItems.length
    ? {
        brief: getDisplayScheduleBackedBrief(brief, coherentItems),
        items: coherentItems,
        validationDiagnostic: plan.validationDiagnostic ?? null,
      }
    : null
}

function hasNativeAiEnhancement(suggestion) {
  return getAiEnhancementTypes(suggestion).some((type) => type !== 'fallbackSuggestion')
}

function hasAnyAiEnhancement(suggestion) {
  return getAiEnhancementTypes(suggestion).length > 0
}

function getAiScheduleBlockPlans(suggestion) {
  const plans = getAiEnhancements(suggestion).scheduleBlockPlans

  return Array.isArray(plans)
    ? plans
        .map((plan) => ({
          parentBlockId: cleanDisplayText(plan?.parentBlockId),
          label: cleanDisplayText(plan?.label),
          subBlocks: Array.isArray(plan?.subBlocks)
            ? plan.subBlocks
                .map((subBlock) => ({
                  startLabel: cleanDisplayText(subBlock?.startLabel),
                  endLabel: cleanDisplayText(subBlock?.endLabel),
                  durationLabel: cleanDisplayText(
                    subBlock?.durationLabel ||
                      (Number.isFinite(Number(subBlock?.durationMinutes))
                        ? `${Math.round(Number(subBlock.durationMinutes))} min`
                        : ''),
                  ),
                  label: cleanDisplayText(subBlock?.label),
                  isOptional: Boolean(subBlock?.isOptional),
                }))
                .filter((subBlock) => subBlock.label)
            : [],
        }))
        .filter((plan) => plan.label || plan.subBlocks.length)
    : []
}

function getAiSchedulePlanLabel(suggestion, block = null, index = 0) {
  const plans = getAiScheduleBlockPlans(suggestion)
  const blockId = cleanDisplayText(block?.id)
  const matchedPlan = blockId
    ? plans.find((plan) => plan.parentBlockId === blockId)
    : null

  const plan = matchedPlan || plans[index]
  const subBlockLabels = (plan?.subBlocks ?? []).map((subBlock) => subBlock.label).filter(Boolean)

  return subBlockLabels.length
    ? subBlockLabels.slice(0, 2).join(' -> ')
    : plan?.label || ''
}

function getAiLookAheadDayPlans(suggestion) {
  const plans = getAiEnhancements(suggestion).lookAheadDayPlans

  return Array.isArray(plans)
    ? plans
        .map((plan) => ({
          date: cleanDisplayText(plan?.date),
          label: cleanDisplayText(plan?.label),
        }))
        .filter((plan) => plan.date && plan.label)
    : []
}

function stripDuplicatedDayLabel(label, dayLabel) {
  const text = cleanDisplayText(label)
  const day = cleanDisplayText(dayLabel)

  if (!text || !day) {
    return text
  }

  return text
    .replace(new RegExp(`^${day.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:\\-–—]\\s*`, 'i'), '')
    .replace(/^(today|tomorrow|tonight)\s*[:\-–—]\s*/i, '')
    .replace(/^(?:mon|tue|wed|thu|fri|sat|sun)?\.?\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}\s*[:\-–—]\s*/i, '')
    .trim()
}

function getLookAheadBrownEventMatchFromNote(note) {
  const text = cleanDisplayText(note)

  if (!/\b(thesis defense|brown event|lecture|talk|seminar|hockey|event)\b/i.test(text)) {
    return ''
  }

  if (/\bthesis defense\b/i.test(text)) {
    const time = text.match(/\b(\d{1,2}:\d{2}\s*(?:AM|PM)?)\s*[-–—]\s*(\d{1,2}:\d{2}\s*(?:AM|PM)?)\b/i)
    return `Brown event: Thesis Defense${time ? ` · ${time[1]}-${time[2]}` : ''}`
  }

  return ''
}

function stripMalformedLookAheadCharacters(value) {
  return cleanDisplayText(value)
    .replace(/[\u3400-\u9fff\uf900-\ufaff\ufffd]/g, '')
    .replace(/\s*\(\s*\)/g, '')
    .replace(/\bif\s+not\b.*$/i, 'if earlier blocks slip.')
    .replace(/\s+([.;,])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function ensureCompleteLookAheadSentence(value) {
  const text = cleanDisplayText(value)
    .replace(/\b(?:if|when|unless|because|and|or|to|for|with)$/i, '')
    .replace(/\s*[;,:-]\s*$/g, '')
    .trim()

  if (!text) {
    return ''
  }

  return /[.!?]$/.test(text) ? text : `${text}.`
}

function removeEventTitlesFromLookAheadNote(note, eventTitles = []) {
  return eventTitles.reduce((text, title) => {
    const eventTitle = cleanDisplayText(title)

    if (!eventTitle) {
      return text
    }

    return text
      .replace(new RegExp(`\\b(?:and\\s+)?${eventTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b\\s*[;,]?\\s*`, 'i'), '')
      .replace(/\s+/g, ' ')
      .trim()
  }, note)
}

function sanitizeLookAheadNote(note, dayLabel, eventTitles = []) {
  const stripped = stripMalformedLookAheadCharacters(stripDuplicatedDayLabel(note, dayLabel))
    .replace(/^note\s*:\s*/i, '')
    .trim()
  const day = cleanDisplayText(dayLabel)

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

  const withoutEventTitles = removeEventTitlesFromLookAheadNote(stripped, eventTitles)
  const hasVacationEvent = eventTitles.some((title) => /\b(vacation|travel|trip|montreal)\b/i.test(title))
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

  const normalizedTemplateNote = withoutEventTitles
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/^\+\s*/, '')
    .replace(/\bpre\/post\b/gi, 'before and after')
    .replace(/\s+\+\s+/g, ', ')
    .replace(/\s+-\s+/g, ', ')
    .replace(/,\s*[A-Z]\.?$/g, '')
    .trim()

  if (/^heavy day\.?$/i.test(normalizedTemplateNote)) {
    return 'Heavy work day; keep plans to quick tasks and one short review.'
  }

  if (/^\(?all-day\)?\s*[:;,-]?\s*keep work light\.?$/i.test(normalizedTemplateNote)) {
    return hasVacationEvent
      ? 'Vacation day; keep work to short admin or rest.'
      : 'All-day event; keep work light.'
  }

  const sanitized = normalizedTemplateNote
    .replace(/^\(?all-day\)?\s*[:;,-]?\s*/i, hasVacationEvent ? 'Vacation day; ' : 'All-day event; ')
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

  return ensureCompleteLookAheadSentence(sanitized)
    .replace(/\s*\(\s*\)/g, '')
    .replace(/\s+([.;,])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function getEventTimeLabel(event = {}) {
  if (event.isAllDay) {
    return ''
  }

  const start = cleanDisplayText(event.startLocal || event.startLabel)
  const end = cleanDisplayText(event.endLocal || event.endLabel)
  const range = cleanDisplayText(event.localRange)

  return start && end ? `${start}-${end}` : range
}

function getLookAheadTemplateDaysForDisplay(suggestion) {
  const scheduleContext = suggestion.sourcePayload?.scheduleContext ?? {}
  const today = scheduleContext.today ?? {}
  const todayDay = today.date
    ? {
        date: today.date,
        label: 'Today',
        calendarEvents: today.fixedEvents ?? [],
        assignmentsDue: (today.deadlines ?? []).filter((item) => item.type === 'assignment'),
        exams: today.exams ?? [],
        adminDeadlines: (today.deadlines ?? []).filter((item) => item.type === 'admin'),
        projectDeadlines: [],
        todoistTasks: today.todoistDueToday ?? today.todoistActionableToday ?? [],
      }
    : null

  return [
    todayDay,
    ...(Array.isArray(scheduleContext.lookahead?.days) ? scheduleContext.lookahead.days : []),
  ].filter(Boolean).slice(0, 11)
}

function getLookAheadDayExpandedSections(suggestion) {
  const days = getLookAheadTemplateDaysForDisplay(suggestion)
  const plansByDate = new Map(getAiLookAheadDayPlans(suggestion).map((plan) => [plan.date, plan.label]))
  const todayDate = cleanDisplayText(suggestion.sourcePayload?.scheduleContext?.today?.date)
  const todayDeadlineKeys = new Set(
    days
      .filter((day) => String(day?.date ?? '') === todayDate || /^today$/i.test(String(day?.label ?? '')))
      .flatMap((day) => [
        ...(Array.isArray(day.assignmentsDue) ? day.assignmentsDue : []),
        ...(Array.isArray(day.adminDeadlines) ? day.adminDeadlines : []),
        ...(Array.isArray(day.projectDeadlines) ? day.projectDeadlines : []),
      ])
      .map((item) => normalizeScheduleItemKey(item?.title))
      .filter(Boolean),
  )

  if (!days.length) {
    return null
  }

  return days.map((day) => {
    const dayLabel = cleanDisplayText(day.label || day.date)
    const events = (Array.isArray(day.calendarEvents) ? day.calendarEvents : [])
      .map((event) => {
        const title = cleanDisplayText(event.title)
        const time = getEventTimeLabel(event)
        return [title, time].filter(Boolean).join(' · ')
      })
      .filter(Boolean)
    const deadlines = [
      ...(Array.isArray(day.assignmentsDue) ? day.assignmentsDue : []),
      ...(Array.isArray(day.adminDeadlines) ? day.adminDeadlines : []),
      ...(Array.isArray(day.projectDeadlines) ? day.projectDeadlines : []),
    ]
      .map((item) => cleanDisplayText(item.title))
      .filter(Boolean)
      .filter((title) => {
        if (String(day.date ?? '') === todayDate) {
          return true
        }

        const key = normalizeScheduleItemKey(title)
        return !key || !todayDeadlineKeys.has(key)
      })
    const tasks = (Array.isArray(day.todoistTasks) ? day.todoistTasks : [])
      .map((item) => cleanDisplayText(item.title))
      .filter(Boolean)
    const exams = (Array.isArray(day.exams) ? day.exams : [])
      .map((item) => cleanDisplayText(item.title))
      .filter(Boolean)
    const eventTitles = (Array.isArray(day.calendarEvents) ? day.calendarEvents : [])
      .map((event) => cleanDisplayText(event.title))
      .filter(Boolean)
    const rawNote = stripDuplicatedDayLabel(plansByDate.get(String(day.date ?? '')), dayLabel)
    const brownEventMatch = getLookAheadBrownEventMatchFromNote(rawNote)
    const isOpportunity = /^opportunity\s*:/i.test(rawNote)
    const note = sanitizeLookAheadNote(rawNote.replace(/^opportunity\s*:\s*/i, ''), dayLabel, eventTitles)
    const items = [
      events.length ? `Events: ${events.join('; ')}` : '',
      deadlines.length ? `Deadlines: ${deadlines.join(', ')}` : '',
      tasks.length ? `Tasks: ${tasks.join(', ')}` : '',
      exams.length ? `Exams: ${exams.join(', ')}` : '',
      brownEventMatch,
      note ? `${isOpportunity ? 'Opportunity' : 'Note'}: ${note}` : '',
    ].filter(Boolean)

    return {
      title: dayLabel,
      items: items.length ? items : ['No major scheduled items.'],
      sourcePayload: {
        date: day.date,
        timedEventsCount: events.length,
        deadlinesCount: deadlines.length,
        tasksCount: tasks.length,
        examsCount: exams.length,
        brownEventIncluded: Boolean(brownEventMatch),
        hasNote: Boolean(note),
      },
    }
  })
}

function getNativeNextActionText(suggestion, fallback = '') {
  const enhancedText = cleanDisplayText(
    getAiEnhancementText(suggestion, 'nativeNextAction') ||
      getAiEnhancementText(suggestion, 'nativeTimingHint') ||
      getAiEnhancementText(suggestion, 'nativeCleanupHint') ||
      fallback,
  )

  const deterministicText = getDeterministicNativeNextActionText(suggestion, enhancedText)
  if (deterministicText) {
    return deterministicText
  }

  return hasBlockedNextActionText(enhancedText) ? '' : enhancedText
}

function hasBlockedNextActionText(value) {
  const text = cleanDisplayText(value)
  return Boolean(text && BLOCKED_NEXT_ACTION_PATTERNS.some((pattern) => pattern.test(text)))
}

function getDisplayEstimateMinutes(suggestion) {
  const candidates = [
    suggestion?.sourcePayload?.normalizedEstimatedHours,
    suggestion?.estimatedTime,
    getEvidenceValue(suggestion, 'Estimate'),
    getEvidenceValue(suggestion, 'Workload'),
    suggestion?.subtitle,
    suggestion?.summary,
  ]

  for (const candidate of candidates) {
    const text = cleanDisplayText(candidate)
    if (!text) continue

    const hourMatch = text.match(/\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i)
    if (hourMatch) {
      return Math.round(Number(hourMatch[1]) * 60)
    }

    const minuteMatch = text.match(/\b(\d+)\s*(?:m|min|mins|minute|minutes)\b/i)
    if (minuteMatch) {
      return Number(minuteMatch[1])
    }
  }

  return null
}

function isLowProgressAssignmentSuggestion(suggestion) {
  const searchText = getSuggestionSearchText(suggestion)
  const progressValue = Number(
    suggestion?.sourcePayload?.progressPercent ??
      suggestion?.sourcePayload?.completionPercent ??
      getEvidenceValue(suggestion, 'Progress').replace(/[^\d.]/g, ''),
  )

  return /not started|0%|low progress|no recent update/i.test(searchText) ||
    (Number.isFinite(progressValue) && progressValue <= 25)
}

function isDueTonightAssignmentSuggestion(suggestion) {
  const timing = getAssignmentTimingPayload(suggestion)
  const dueLabel = cleanDisplayText(timing?.dueLabel || formatRelativeDue(suggestion?.dueDate, suggestion?.source))
  const searchText = getSuggestionSearchText(suggestion)

  return Boolean(
    normalizeCardKind(suggestion?.cardType) === 'assignment' &&
      (
        /\b(midnight tonight|due tonight|tonight)\b/i.test(dueLabel) ||
        /\b(midnight tonight|due tonight)\b/i.test(searchText) ||
        timing?.isDueOnPracticalToday ||
        timing?.isActualDueToday
      ),
  )
}

function getConcreteTodoistNativeNextActionText(suggestion) {
  const title = cleanDisplayTitle(suggestion)
  const searchText = getSuggestionSearchText(suggestion)

  if (/\b(bill|pay|payment|invoice|portal|geisinger)\b/i.test(`${title} ${searchText}`)) {
    return 'Pay or confirm the bill during the scheduled block. If you need account info, open the portal first and resolve the blocker in one sitting.'
  }

  if (/\b(email|message|reply|inbox|thread)\b/i.test(`${title} ${searchText}`)) {
    return 'Open the thread, send the shortest acceptable reply, then mark it done.'
  }

  if (/\b(form|admin|document|record|upload|submit|application)\b/i.test(`${title} ${searchText}`)) {
    return 'Open the form, gather the missing document, and submit or identify the blocker.'
  }

  return 'Open the task source now, identify the blocker, and either complete it or write the one missing requirement.'
}

function repairBlockedNextActionSections(suggestion, sections = []) {
  const replacement = getDeterministicNativeNextActionText(
    suggestion,
    sections.flatMap((section) => section.items ?? []).join(' '),
  )

  if (!replacement) {
    return sections
  }

  return sections.map((section) => {
    const title = String(section?.title ?? '').trim()
    const shouldReplaceWholeSection = /^(suggested action|next step|next move|action)$/i.test(title)
    const nextItems = (section.items ?? []).map((item) =>
      hasBlockedNextActionText(item) ? replacement : item,
    )

    if (shouldReplaceWholeSection && nextItems.some((item) => hasBlockedNextActionText(item))) {
      return {
        ...section,
        items: [replacement],
      }
    }

    return {
      ...section,
      items: nextItems,
    }
  })
}

function getDeterministicNativeNextActionText(suggestion, candidateText = '') {
  const cardType = normalizeCardKind(suggestion?.cardType)
  const dueTonightLongAssignment =
    cardType === 'assignment' &&
    isDueTonightAssignmentSuggestion(suggestion) &&
    Number(getDisplayEstimateMinutes(suggestion)) >= 240 &&
    isLowProgressAssignmentSuggestion(suggestion)

  if (dueTonightLongAssignment) {
    return "Use tonight's scheduled Breadboard block for the highest-value deliverable, then reserve the final 30 minutes for wrap/submission. Since this is a 6-hour item due tonight, cut scope before polishing."
  }

  if (
    hasBlockedNextActionText(candidateText) ||
    (
      ['task', 'todoist', 'todoist_task', 'admin_task'].includes(cardType) &&
      /\boverdue|urgent|p1\b/i.test(getSuggestionSearchText(suggestion))
    )
  ) {
    return getConcreteTodoistNativeNextActionText(suggestion)
  }

  return ''
}

function getDueTonightLongAssignmentForScheduleDisplay(suggestion = {}) {
  const today = suggestion?.sourcePayload?.scheduleContext?.today ?? {}
  const candidates = [
    ...(Array.isArray(today.rankedSchedulingItems) ? today.rankedSchedulingItems : []),
    ...(Array.isArray(today.deadlines) ? today.deadlines : []),
  ]

  const sourceBackedMatch = candidates.find((item) => {
    const text = cleanDisplayText([
      item?.title,
      item?.type,
      item?.kind,
      item?.sourceType,
      item?.cardType,
      item?.reason,
      item?.timing,
      item?.dueLabel,
      item?.durationLabel,
      item?.estimateLabel,
    ].join(' '))
    const estimateMinutes =
      Number(item?.estimateMinutes) ||
      Number(item?.durationMinutes) ||
      getDisplayEstimateMinutes({ sourcePayload: item, estimatedTime: item?.durationLabel || item?.estimateLabel })

    return /\b(assignment|breadboard)\b/i.test(text) &&
      /\b(due at midnight tonight|due tonight|tonight)\b/i.test(text) &&
      (Number(estimateMinutes) >= 240 || /\b6\s*(?:h|hr|hours?)\b/i.test(text)) &&
      !/\bcomplete|completed|done\b/i.test(text)
  })

  if (sourceBackedMatch) {
    return sourceBackedMatch
  }

  const plan = getAiDailySchedulePlan(suggestion)
  const planText = cleanDisplayText([
    plan?.brief,
    ...(Array.isArray(plan?.items) ? plan.items.map((item) => item.title || item.label) : []),
  ].join(' '))

  if (/\bbreadboard basics\b/i.test(planText) && /\bmidnight|before midnight|due tonight\b/i.test(planText)) {
    return { title: 'Breadboard Basics' }
  }

  return null
}

function planItemMatchesTitle(item = {}, title = '') {
  const haystack = cleanDisplayText(item.title || item.label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  const needle = cleanDisplayText(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  const shortNeedle = needle.split(/\s+/).slice(0, 2).join(' ')

  return Boolean(shortNeedle && haystack.includes(shortNeedle))
}

function getScheduledMinutesForDisplayTitle(items = [], title = '') {
  return items.reduce((total, item) => {
    const minutes = getDisplayScheduleMinutes(item)
    if (!planItemMatchesTitle(item, title) || minutes.startMinutes === null || minutes.endMinutes === null) {
      return total
    }

    return total + Math.max(0, minutes.endMinutes - minutes.startMinutes)
  }, 0)
}

function isDisplayReclaimableForDueTonight(item = {}, dueTitle = '') {
  const minutes = getDisplayScheduleMinutes(item)
  const title = cleanDisplayText(item.title || item.label)

  return minutes.startMinutes !== null &&
    minutes.startMinutes >= 20 * 60 &&
    !planItemMatchesTitle(item, dueTitle) &&
    !/\b(best buy|shift|dinner|meal|geisinger|bill)\b/i.test(title) &&
    /\b(setup ai second brain|course placement|optional|workout|project|open|buffer|free|recovery|wind down|personal|review)\b/i.test(title)
}

function getDisplayDailySchedulePlan(suggestion) {
  const plan = getAiDailySchedulePlan(suggestion)
  const dueAssignment = getDueTonightLongAssignmentForScheduleDisplay(suggestion)

  if (!plan || !dueAssignment?.title || !Array.isArray(plan.items)) {
    return plan
  }

  let items = plan.items.map((item) => ({ ...item }))
  let repaired = false
  const targetMinutes = 180

  while (getScheduledMinutesForDisplayTitle(items, dueAssignment.title) < targetMinutes) {
    const index = items.findIndex((item) => isDisplayReclaimableForDueTonight(item, dueAssignment.title))
    if (index === -1) break

    items[index] = {
      ...items[index],
      title: `${dueAssignment.title} wrap / submission`,
      label: `${dueAssignment.title} wrap / submission`,
    }
    repaired = true
  }

  const finalLateIndex = items.findIndex((item) => {
    const minutes = getDisplayScheduleMinutes(item)
    return minutes.startMinutes !== null &&
      minutes.startMinutes >= 22 * 60 &&
      isDisplayReclaimableForDueTonight(item, dueAssignment.title)
  })
  if (finalLateIndex !== -1) {
    items[finalLateIndex] = {
      ...items[finalLateIndex],
      title: `${dueAssignment.title} wrap / submission`,
      label: `${dueAssignment.title} wrap / submission`,
    }
    repaired = true
  }

  if (!repaired) {
    return plan
  }

  return {
    ...plan,
    brief: `Keep the shift locked. Pay the overdue bill after dinner, then protect the best evening block for ${dueAssignment.title} because it is due tonight.`,
    items,
  }
}

function isSubtitleSafeAiText(value) {
  const text = cleanDisplayText(value)

  return Boolean(
    text &&
      text.length <= 80 &&
      !/[;:]/.test(text) &&
      !/\b(block|bundle|pick|start|use|move|reserve|protect|if energy|if .*allows|because|rationale)\b/i.test(text),
  )
}

function getSubtitleSafeAiText(value) {
  const text = cleanDisplayText(value)
  return isSubtitleSafeAiText(text) ? text : ''
}

function joinDisplayParts(parts) {
  return parts
    .map((part) => cleanDisplayText(part))
    .filter(Boolean)
    .join(' · ')
}

function dedupeDisplayParts(value) {
  const parts = cleanDisplayText(value)
    .split(/\s*(?:Â·|·)\s*/u)
    .map((part) => cleanDisplayText(part))
    .filter(Boolean)
  const seenParts = new Set()

  return parts
    .filter((part) => {
      const key = part.toLowerCase()

      if (seenParts.has(key)) {
        return false
      }

      seenParts.add(key)
      return true
    })
    .join(' · ')
}

function getEvidenceValue(suggestion, label) {
  const field = suggestion.evidenceFields?.find(
    (candidate) => String(candidate?.label ?? '').toLowerCase() === String(label).toLowerCase(),
  )

  return cleanDisplayText(field?.value)
}

function getDetailItemsByTitle(suggestion, pattern) {
  const section = suggestion.detailSections?.find((candidate) =>
    pattern.test(String(candidate?.title ?? '').trim()),
  )

  return Array.isArray(section?.items)
    ? section.items.map((item) => cleanDisplayText(item)).filter(Boolean)
    : []
}

function getTemplateSource(suggestion, fallbackTimestamp = null) {
  return cleanDisplayText(
    getSourceFreshness(suggestion, fallbackTimestamp) ||
      getSourceSubtext(suggestion) ||
      getDisplaySource(suggestion.source),
  )
}

function makeExpandedSections(template) {
  if (Array.isArray(template.expandedSections)) {
    return template.expandedSections.filter((section) => section.items?.some(Boolean))
  }

  return [
    { title: 'Status', items: [template.status] },
    { title: 'Last step', items: [template.lastStep] },
    { title: 'Next step', items: [template.nextStep] },
    { title: 'Why shown', items: [template.whyShown] },
    { title: 'Source', items: [template.source] },
  ].filter((section) => section.items.some(Boolean))
}

function stripGenericWorkTimeTail(row) {
  return cleanDisplayText(row)
    .replace(/\s*\/\s*Best use:\s*[^/]+$/i, '')
    .replace(/\s+Best use:\s*[^/]+$/i, '')
    .replace(/\s*·\s*\d+\s*min(?:ute)?s?\s+usable$/i, '')
    .trim()
}

function getFactualWorkTimeRow(row, block = {}) {
  const text = cleanDisplayText(row)
    .replace(/\s*\/\s*Best use:\s*[^/]+$/i, '')
    .replace(/\s+Best use:\s*[^/]+$/i, '')
    .trim()
  const durationMinutes = Number.isFinite(Number(block.durationMinutes))
    ? Math.round(Number(block.durationMinutes))
    : null

  if (!durationMinutes || /\bmin(?:ute)?s?\s+usable\b/i.test(text)) {
    return text
  }

  return `${stripGenericWorkTimeTail(text)} \u00b7 ${durationMinutes} min usable`
}

function splitTimeRangeLabel(value) {
  const text = cleanDisplayText(value)
  const match = text.match(/(.+?)\s*[-\u2012-\u2015]\s*(.+)$/)

  return match
    ? {
        startLabel: cleanDisplayText(match[1]),
        endLabel: cleanDisplayText(match[2]),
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

function buildScheduleSubBlockRows(plan, parentBlock = {}) {
  const parentRange = splitTimeRangeLabel(parentBlock.localRange)
  const parentEndMeridiem = getMeridiem(parentRange?.endLabel)
  const parentStartMinutes = parseClockLabelToMinutes(parentRange?.startLabel, parentEndMeridiem)
  const parentEndMinutes = parseClockLabelToMinutes(parentRange?.endLabel, parentEndMeridiem)
  const parentDurationMinutes = Number.isFinite(Number(parentBlock.durationMinutes))
    ? Math.max(1, Math.round(Number(parentBlock.durationMinutes)))
    : null
  let usedDurationMinutes = 0
  let lastRenderedEndMinutes = null
  let lastRenderedEndLabel = ''

  const rows = (plan?.subBlocks ?? [])
    .map((subBlock) => {
      const timeLabel = [subBlock.startLabel, subBlock.endLabel].filter(Boolean).join('-')
      const startMinutes = parseClockLabelToMinutes(subBlock.startLabel, parentEndMeridiem)
      const endMinutes = parseClockLabelToMinutes(subBlock.endLabel, parentEndMeridiem)

      if (
        parentStartMinutes !== null &&
        parentEndMinutes !== null &&
        startMinutes !== null &&
        endMinutes !== null &&
        (startMinutes < parentStartMinutes - 1 || endMinutes > parentEndMinutes + 1 || endMinutes <= startMinutes)
      ) {
        return ''
      }

      if (endMinutes !== null) {
        lastRenderedEndMinutes = endMinutes
        lastRenderedEndLabel = cleanDisplayText(subBlock.endLabel)
      }

      if (Number.isFinite(Number(subBlock.durationMinutes)) && Number(subBlock.durationMinutes) > 0) {
        usedDurationMinutes += Math.round(Number(subBlock.durationMinutes))
      }

      return `${timeLabel || subBlock.durationLabel || 'suggested'} \u00b7 ${subBlock.label}`
    })
    .filter(Boolean)

  if (
    parentEndMinutes !== null &&
    lastRenderedEndMinutes !== null &&
    parentEndMinutes - lastRenderedEndMinutes >= 15 &&
    lastRenderedEndLabel &&
    parentRange?.endLabel
  ) {
    rows.push(`${lastRenderedEndLabel}-${parentRange.endLabel} \u00b7 Open / continue if momentum is good`)
  } else if (
    parentDurationMinutes !== null &&
    usedDurationMinutes > 0 &&
    parentDurationMinutes - usedDurationMinutes >= 15
  ) {
    rows.push(`${parentDurationMinutes - usedDurationMinutes} min \u00b7 Open / continue if momentum is good`)
  }

  return rows
}

function getScheduleContextDayLabelByDate(suggestion) {
  const scheduleContext = suggestion.sourcePayload?.scheduleContext ?? {}
  const labels = new Map()

  if (scheduleContext.today?.date) {
    labels.set(String(scheduleContext.today.date), 'Today')
  }

  for (const day of scheduleContext.lookahead?.days ?? []) {
    if (day?.date) {
      labels.set(String(day.date), cleanDisplayText(day.label || day.date))
    }
  }

  return labels
}

function applyTodayScheduleWorkTimeEnhancements(suggestion, section) {
  if (getAiDailySchedulePlan(suggestion)) {
    return section
  }

  const plans = getAiScheduleBlockPlans(suggestion)

  if (!plans.length || !/^work time$/i.test(String(section.title ?? '').trim())) {
    return section
  }

  const blocks = suggestion.sourcePayload?.scheduleContext?.today?.openBlocks ?? []
  const planByBlockId = new Map(plans.map((plan) => [plan.parentBlockId, plan.label]))
  const fullPlanByBlockId = new Map(plans.map((plan) => [plan.parentBlockId, plan]))

  return {
    ...section,
    items: (section.items ?? []).flatMap((item, index) => {
      const block = blocks[index] ?? {}
      const plan = fullPlanByBlockId.get(String(block.id ?? '')) || plans[index] || null
      const label = planByBlockId.get(String(block.id ?? '')) || plan?.label || ''
      const subBlocks = plan?.subBlocks ?? []
      const factualRow = getFactualWorkTimeRow(item, block)

      if (subBlocks.length) {
        return [
          factualRow,
          'Suggested:',
          ...buildScheduleSubBlockRows(plan, block),
        ]
      }

      if (!label) {
        return factualRow
      }

      const labelRows = label.split(/\s*;\s*/).map((part) => cleanDisplayText(part)).filter(Boolean)

      return [
        factualRow,
        'Suggested:',
        ...(labelRows.length ? labelRows : [label]),
      ]
    }),
  }
}

function getTodayDailyPlanExpandedSections(suggestion) {
  const plan = getAiDailySchedulePlan(suggestion)

  if (!plan) {
    return null
  }

  return []
}

function applyLookAheadDayEnhancements(suggestion, section) {
  const daySections = getLookAheadDayExpandedSections(suggestion)

  if (daySections && /^next 7 days$/i.test(String(section.title ?? '').trim())) {
    return null
  }

  const plans = getAiLookAheadDayPlans(suggestion)

  if (!plans.length || !/^next 7 days$/i.test(String(section.title ?? '').trim())) {
    return section
  }

  const labelByDate = getScheduleContextDayLabelByDate(suggestion)
  const planEntries = plans.map((plan) => ({
    ...plan,
    dayLabel: labelByDate.get(plan.date) || plan.date,
  }))
  const replacedDates = new Set()
  const items = (section.items ?? []).map((item) => {
    const itemText = cleanDisplayText(item)
    const entry = planEntries.find((plan) =>
      itemText.toLowerCase().startsWith(`${plan.dayLabel.toLowerCase()}:`),
    )

    if (!entry) {
      return item
    }

    replacedDates.add(entry.date)
    return `${itemText}; ${entry.label}`
  })
  const appendedItems = planEntries
    .filter((plan) => !replacedDates.has(plan.date))
    .map((plan) => `${plan.dayLabel}: ${plan.label}`)

  return {
    ...section,
    items: [...items, ...appendedItems],
  }
}

function applyFocusBlockActionEnhancements(suggestion, section) {
  const nativeNextAction = getNativeNextActionText(suggestion)

  if (!nativeNextAction || !/^(suggested action|next step|next move|action)$/i.test(String(section.title ?? '').trim())) {
    return section
  }

  const otherItems = (section.items ?? [])
    .slice(1)
    .filter((item) => !/choose one focused task|focused progress|deep work block/i.test(String(item ?? '')))

  return {
    ...section,
    items: [nativeNextAction, ...otherItems],
  }
}

function applyNativeEnhancementsToExpandedSections(suggestion, sections) {
  const repairedSections = repairBlockedNextActionSections(suggestion, sections)

  if (!hasNativeAiEnhancement(suggestion)) {
    return repairedSections
  }

  const explicitKind = getExplicitCardKind(suggestion)

  if (explicitKind === 'today_schedule') {
    const dailyPlanSections = getTodayDailyPlanExpandedSections(suggestion)

    if (dailyPlanSections) {
      return repairBlockedNextActionSections(suggestion, dailyPlanSections)
    }
  }

  if (explicitKind === 'lookahead_schedule') {
    const lookAheadSections = getLookAheadDayExpandedSections(suggestion)

    if (lookAheadSections) {
      return []
    }
  }

  return sections.map((section) => {
    let nextSection = section

    if (explicitKind === 'today_schedule') {
      nextSection = applyTodayScheduleWorkTimeEnhancements(suggestion, nextSection)
    }

    if (explicitKind === 'lookahead_schedule') {
      nextSection = applyLookAheadDayEnhancements(suggestion, nextSection)
    }

    if (explicitKind === 'focus_block') {
      nextSection = applyFocusBlockActionEnhancements(suggestion, nextSection)
    }

    return nextSection
  }).filter(Boolean)
}

function getTemplateExpandedSections(suggestion) {
  const visibleDetailSections = Array.isArray(suggestion.detailSections)
    ? suggestion.detailSections.filter((section) => !isSourceDetailSection(section))
    : []

  return visibleDetailSections.length ? visibleDetailSections : null
}

function formatEventDate(value) {
  if (!value) {
    return ''
  }

  const date = parseLocalDisplayDate(value)

  if (!date || Number.isNaN(date.getTime())) {
    return ''
  }

  if (isSameDay(value, new Date())) {
    return 'Today'
  }

  if (isTomorrow(value)) {
    return 'Tomorrow'
  }

  return formatDueDate(value)
}

function formatEventTime(value) {
  if (!value) {
    return ''
  }

  const date = parseLocalDisplayDate(value)

  if (!date || Number.isNaN(date.getTime())) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: date.getMinutes() ? '2-digit' : undefined,
  }).format(date)
}

function getDaysFromToday(value) {
  if (!value) {
    return null
  }

  const dateOnlyMatch = String(value).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  const date = dateOnlyMatch
    ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
    : new Date(value)

  if (Number.isNaN(date.getTime())) {
    return null
  }

  const today = new Date()
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  const startTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

  return Math.round((startTarget - startToday) / (24 * 60 * 60 * 1000))
}

function hasPinnedSignal(suggestion, searchText = getSuggestionSearchText(suggestion)) {
  return Boolean(suggestion.sourcePayload?.pinned) || /\b(pinned|pin)\b/i.test(searchText)
}

function hasTodaySelectedSignal(suggestion, searchText = getSuggestionSearchText(suggestion)) {
  const payload = suggestion.sourcePayload ?? {}

  return Boolean(
    payload.todayFocus ||
      payload.currentMainProject ||
      payload.recommendedToday ||
      payload.selectedForCurrentBlock ||
      payload.selectedToday ||
      payload.recommendedUseForCurrentBlock ||
      searchText.includes("today's focus") ||
      searchText.includes('today focus') ||
      searchText.includes('current main project') ||
      searchText.includes('selected for current block') ||
      searchText.includes('recommended use for current block'),
  )
}

function hasFollowUpDueSignal(suggestion, searchText = getSuggestionSearchText(suggestion)) {
  return /\b(follow up|follow-up)\b/i.test(searchText) &&
    /\b(overdue|due today|due now|follow up now|follow-up now|follow up due|follow-up due)\b/i.test(searchText)
}

function hasSourceDueTodaySignal(suggestion, searchText = getSuggestionSearchText(suggestion)) {
  return /\b(action due today|due today|dated today|do today|follow up due|follow-up due)\b/i.test(searchText) ||
    getDueDaysFromToday(suggestion.dueDate, suggestion) === 0
}

function getDueDaysFromToday(value, suggestion = null) {
  if (suggestion) {
    return getAssignmentDueDaysFromToday(suggestion)
  }

  return getDaysFromToday(value)
}

function getProjectDaysUntilDeadline(suggestion) {
  const payload = suggestion.sourcePayload ?? {}

  return typeof payload.daysUntilDeadline === 'number' ? payload.daysUntilDeadline : getDueDaysFromToday(suggestion.dueDate)
}

function projectHasHardDeadline(suggestion) {
  const payload = suggestion.sourcePayload ?? {}
  const deadlineValue = payload.deadline || suggestion.dueDate || getEvidenceValue(suggestion, 'Deadline')

  return Boolean(deadlineValue && getProjectDaysUntilDeadline(suggestion) !== null)
}

function isCompletedProject(suggestion, searchText = getSuggestionSearchText(suggestion)) {
  const status = String(suggestion.sourcePayload?.status ?? getEvidenceValue(suggestion, 'Status') ?? '').toLowerCase()

  return /\b(completed|complete|done|archived)\b/i.test(`${status} ${searchText}`)
}

function isProjectAllowedIntoActive(suggestion, searchText = getSuggestionSearchText(suggestion)) {
  const daysUntilDeadline = getProjectDaysUntilDeadline(suggestion)
  const hasHardDeadline = projectHasHardDeadline(suggestion)

  return Boolean(
    hasPinnedSignal(suggestion, searchText) ||
      hasTodaySelectedSignal(suggestion, searchText) ||
      (hasHardDeadline && daysUntilDeadline !== null && daysUntilDeadline <= 1) ||
      hasSourceDueTodaySignal(suggestion, searchText),
  )
}

function isProjectDeadlineReviewCandidate(suggestion) {
  const daysUntilDeadline = getProjectDaysUntilDeadline(suggestion)

  return projectHasHardDeadline(suggestion) &&
    daysUntilDeadline !== null &&
    daysUntilDeadline > 1 &&
    daysUntilDeadline <= 7
}

function isProjectHiddenNoise(suggestion, searchText = getSuggestionSearchText(suggestion)) {
  const daysUntilDeadline = getProjectDaysUntilDeadline(suggestion)
  const protectedByTodaySelection = hasPinnedSignal(suggestion, searchText) || hasTodaySelectedSignal(suggestion, searchText)

  return Boolean(
    (isCompletedProject(suggestion, searchText) && !protectedByTodaySelection) ||
      (!protectedByTodaySelection &&
      projectHasHardDeadline(suggestion) &&
      daysUntilDeadline !== null &&
      daysUntilDeadline > 60 &&
      getSafeUrgency(suggestion.urgency) <= 2),
  )
}

function normalizeExamStatusKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function getExamStatusKey(suggestion, searchText = getSuggestionSearchText(suggestion)) {
  const payloadStatus = normalizeExamStatusKey(suggestion.sourcePayload?.status)
  const evidenceStatus = normalizeExamStatusKey(getEvidenceValue(suggestion, 'Status'))

  if (payloadStatus || evidenceStatus) {
    return payloadStatus || evidenceStatus
  }

  if (/\bready\b/i.test(searchText)) {
    return 'ready'
  }

  if (/\bcompleted|complete|done\b/i.test(searchText)) {
    return 'completed'
  }

  if (/\bstudying|not started|needs review|review\b/i.test(searchText)) {
    return 'needs_review'
  }

  return ''
}

function isExamHighPriority(suggestion) {
  const payload = suggestion.sourcePayload ?? {}
  const priorityValue = payload.priority ?? getEvidenceValue(suggestion, 'Priority')
  const numericPriority = Number(priorityValue)

  return Boolean(
    payload.highPriorityWithin7 ||
      (Number.isFinite(numericPriority) && numericPriority >= 3) ||
      /\b(high|urgent|priority)\b/i.test(String(priorityValue ?? '')),
  )
}

function examNeedsIndependentAttention(suggestion, searchText = getSuggestionSearchText(suggestion)) {
  const statusKey = getExamStatusKey(suggestion, searchText)
  const readyOrCompleted = ['ready', 'completed', 'complete'].includes(statusKey)

  return isExamHighPriority(suggestion) || !readyOrCompleted
}

function isTodoistTaskAllowedIntoActive(suggestion, searchText = getSuggestionSearchText(suggestion)) {
  const daysUntilDue = getDueDaysFromToday(suggestion.dueDate, suggestion)

  return Boolean(
    hasPinnedSignal(suggestion, searchText) ||
      hasFollowUpDueSignal(suggestion, searchText) ||
      (daysUntilDue !== null && daysUntilDue <= 0) ||
      hasSourceDueTodaySignal(suggestion, searchText),
  )
}

function isCriticalDataIssue(suggestion) {
  return getSafeUrgency(suggestion.urgency) >= 4 ||
    /\b(critical|failed to load|sync failed)\b/i.test(getSuggestionSearchText(suggestion))
}

function isWeatherScheduleChanging(suggestion, searchText = getSuggestionSearchText(suggestion)) {
  const impacts = suggestion.sourcePayload?.impacts ?? suggestion.sourcePayload?.weather?.impacts ?? {}
  const impactFlags = [
    ...(Array.isArray(impacts.today) ? impacts.today : []),
    ...(Array.isArray(impacts.next24Hours) ? impacts.next24Hours : []),
    ...(Array.isArray(impacts.next7Days) ? impacts.next7Days : []),
  ].join(' ')
  const weatherText = [
    suggestion.sourcePayload?.nearTermSummary,
    suggestion.sourcePayload?.scheduleImpactSummary,
    suggestion.sourcePayload?.current?.condition,
    impactFlags,
  ].filter(Boolean).join(' ')
  const hasNoImpact = /\b(no weather issue|no schedule impact|clear tonight|mild|overcast only)\b/i.test(searchText)

  return !hasNoImpact &&
    /\b(rain likely|rain_likely|shower|storm|snow|ice|travel_caution|travel caution|high_wind|high wind|wind advisory|gust|outdoor_bad|outdoor bad|extreme heat|extreme cold|heat advisory|cold advisory|severe)\b/i.test(weatherText)
}

function getHealthWorkoutTodayValue(suggestion) {
  return getHealthWorkoutTrustDiagnostic(suggestion).workoutTodayDerivedFromExplicitWorkout
}

function getHealthBandValue(value, prefix) {
  return cleanDisplayText(value).replace(new RegExp(`^${prefix}\\s+`, 'i'), '')
}

function getSourceTemplateBase(suggestion) {
  return {
    visibleTags: getSuggestionTags(suggestion),
    icon: getSuggestionIcon(suggestion),
    title: cleanDisplayTitle(suggestion),
    subtitle: cleanDisplayText(getCompactSubtitle(suggestion)),
    status: cleanDisplayText(suggestion.summary || suggestion.short || suggestion.detail),
    lastStep: getDetailItemsByTitle(suggestion, /^(last step|last moved|key details|details)$/i)[0] || 'No recent update',
    nextStep:
      getDetailItemsByTitle(suggestion, /^(next step|next move|suggested action|action)$/i)[0] ||
      suggestion.recommendedAction ||
      suggestion.actionLabel ||
      'Clarify next action',
    whyShown: getInclusionReason(suggestion) || suggestion.why || 'This card changes what should get attention.',
    source: getTemplateSource(suggestion),
    expandedSections: getTemplateExpandedSections(suggestion),
    section: null,
  }
}

function getProjectTemplate(suggestion, base) {
  const payload = suggestion.sourcePayload ?? {}
  const searchText = getSuggestionSearchText(suggestion)
  const weeklyMinimum = cleanDisplayText(payload.weeklyMinimum || getEvidenceValue(suggestion, 'Weekly minimum'))
    .replace(/\s+min$/i, ' minimum')
    .replace(/\s+weekly min$/i, ' weekly goal')
  const normalizedWeeklyMinimum = weeklyMinimum
    ? weeklyMinimum.replace(/\s+weekly minimum$/i, ' weekly goal').replace(/\s+weekly min$/i, ' weekly goal')
    : ''
  const priority = Number(payload.priority ?? getEvidenceValue(suggestion, 'Priority'))
  const sourceNextStep =
    cleanDisplayText(payload.nextStep || getEvidenceValue(suggestion, 'Next step') || getEvidenceValue(suggestion, 'Next move')) ||
    getDetailItemsByTitle(suggestion, /^(next step|next move|suggested action|action)$/i)[0]
  const nextStep = getNativeNextActionText(suggestion, sourceNextStep)
  const daysUntilDeadline =
    typeof payload.daysUntilDeadline === 'number' ? payload.daysUntilDeadline : getDaysFromToday(suggestion.dueDate)
  const isOverdue = daysUntilDeadline !== null && daysUntilDeadline < 0
  const hasSoonDeadline = daysUntilDeadline !== null && daysUntilDeadline <= 7
  const isStale = searchText.includes('stale')
  const isPriority = Number.isFinite(priority) && priority >= 3
  const isPinned = Boolean(payload.pinned) || searchText.includes('pinned')
  const isTodayFocus = Boolean(
    payload.todayFocus ||
      payload.currentMainProject ||
      payload.recommendedToday ||
      payload.selectedForCurrentBlock ||
      searchText.includes("today's focus") ||
      searchText.includes('current main project') ||
      searchText.includes('selected for current block'),
  )
  const shouldPromoteProject = isOverdue || hasSoonDeadline || isPinned || isTodayFocus
  const stateTag = isOverdue
    ? 'Overdue'
    : isTodayFocus || isPinned
      ? 'Current'
      : hasSoonDeadline
        ? 'Upcoming'
        : isStale
          ? 'Stale'
          : isPriority
            ? 'Priority'
            : normalizedWeeklyMinimum || nextStep
              ? 'Maintenance'
              : 'Maintenance'
  const overdueLabel = isOverdue ? `${Math.abs(daysUntilDeadline)} day${Math.abs(daysUntilDeadline) === 1 ? '' : 's'} overdue` : ''
  const sourceSubtitle = isOverdue
    ? overdueLabel
    : normalizedWeeklyMinimum || 'Active project'

  return {
    ...base,
    visibleTags: [stateTag, 'Project'],
    title: cleanDisplayTitle(suggestion),
    subtitle: sourceSubtitle,
    status: 'In progress.',
    lastStep: cleanDisplayText(payload.lastWork || getEvidenceValue(suggestion, 'Last work') || getEvidenceValue(suggestion, 'Last moved') || payload.status || getEvidenceValue(suggestion, 'Status')) || 'No recent update',
    nextStep: nextStep || 'Clarify next action',
    whyShown: shouldPromoteProject
      ? 'Project is pinned, selected for today, overdue, or has a deadline within 7 days.'
      : 'Ongoing project context; not promoted above schedule, exams, or due work.',
    section: isStale && !shouldPromoteProject ? 'Needs Review' : shouldPromoteProject ? 'Active' : 'Context',
  }
}

function getTopicTemplate(suggestion, base) {
  const payload = suggestion.sourcePayload ?? {}
  const level = cleanDisplayText(payload.level || getEvidenceValue(suggestion, 'Understanding'))
  const status = cleanDisplayText(payload.status || getEvidenceValue(suggestion, 'Status') || getEvidenceValue(suggestion, 'Progress'))
  const reviewDate = payload.reviewDate || suggestion.dueDate || getEvidenceValue(suggestion, 'Review date')
  const reviewLabel = reviewDate ? `Review ${formatDueDate(reviewDate)}` : ''
  const isActionable = Boolean(payload.actionableTopic) || getDueDaysFromToday(reviewDate) !== null
  const tag = isActionable ? 'Review' : 'Info'
  const nextStep = getNativeNextActionText(suggestion, 'Do one active-recall pass.')

  return {
    ...base,
    visibleTags: [tag, 'Topic'],
    title: cleanDisplayTitle(suggestion),
    subtitle: joinDisplayParts([reviewLabel, level]),
    status: status || 'Studying',
    lastStep: level ? `Understanding: ${level}` : base.lastStep,
    nextStep,
    whyShown: payload.linkedToUpcomingExam
      ? 'Topic is linked to an upcoming exam.'
      : 'Topic review timing or priority makes this actionable.',
    section: isActionable ? 'Needs Review' : 'Context',
  }
}

function getDiningTemplate(suggestion, base) {
  const payload = suggestion.sourcePayload ?? {}
  const meal = cleanDisplayText(payload.meal || (getSuggestionSearchText(suggestion).includes('dinner') ? 'Dinner' : 'Lunch'))
  const hall = cleanDiningHallName(payload.halls?.[0]?.hall || base.title.replace(/\b(lunch|dinner)\b/gi, '')) || 'V Dub'
  const items = (payload.halls?.[0]?.mainOptions ?? [])
    .map((item) => cleanDisplayText(item))
    .filter((item) => item && !/^no clear main option/i.test(item))
    .slice(0, 3)
  const mealLower = meal.toLowerCase()

  return {
    ...base,
    visibleTags: [mealLower === 'dinner' ? 'Dinner' : 'Lunch', 'Dining'],
    title: `${hall} ${mealLower}`.replace('V-Dub', 'V Dub'),
    subtitle: items.length ? items.join(', ') : 'Menu available',
    status: `Menu found for ${mealLower}.`,
    lastStep: 'Updated from Brown Dining.',
    nextStep: 'Pick a meal option or ignore if not eating on campus.',
    whyShown: 'Dining info is available for today.',
    section: 'Context',
  }
}

function getWhoopTemplate(suggestion, base) {
  const payload = suggestion.sourcePayload ?? {}
  const loggedToday = getHealthWorkoutTodayValue(suggestion)
  const latestWorkout = payload.workouts?.latestWorkoutToday ?? payload.workouts?.latestToday ?? {}
  const workoutType = cleanDisplayText(latestWorkout.sportName || latestWorkout.type || latestWorkout.name)
  const enoughTimeForWorkout = Boolean(payload.workoutPlanning?.enoughTimeForWorkout)
  const recoveryText = getHealthBandValue(payload.recovery?.statusLabel || payload.readiness?.label, 'recovery')
  const strainText = getHealthBandValue(payload.strain?.statusLabel, 'strain')
  const contextLine = joinDisplayParts([
    recoveryText ? `Recovery ${recoveryText.toLowerCase()}` : '',
    strainText ? `strain ${strainText.toLowerCase()}` : '',
  ])
  const aiPlanningLabel = getAiEnhancementText(suggestion, 'whoopPlanningLabel')

  if (loggedToday) {
    return {
      ...base,
      visibleTags: ['Workout Logged', 'Health'],
      title: 'Good workout today',
      subtitle: aiPlanningLabel || contextLine || 'Training is covered today',
      status: 'Workout already logged today.',
      lastStep: workoutType ? `${workoutType} was logged today.` : 'Workout was logged today.',
      nextStep: aiPlanningLabel || 'Training is covered. Keep later activity light: walking, mobility, or stretching.',
      whyShown: "Workout status changes today's schedule.",
      section: 'Context',
    }
  }

  return {
    ...base,
    visibleTags: [enoughTimeForWorkout ? 'Workout' : 'Recovery', 'Health'],
    title: enoughTimeForWorkout ? 'Workout optional today' : 'No workout logged today',
    subtitle: aiPlanningLabel || contextLine || 'No workout logged today',
    status: 'No workout logged today.',
    lastStep: contextLine || 'WHOOP snapshot updated.',
    nextStep: aiPlanningLabel || (enoughTimeForWorkout
      ? 'Fit training only after stronger deadline work and calendar commitments are protected.'
      : 'Too late for a normal workout. Mobility, stretching, or a short walk only if useful.'),
    whyShown: "Health context may affect today's schedule.",
    section: 'Context',
  }
}

function getWeatherTemplate(suggestion, base) {
  const payload = suggestion.sourcePayload ?? {}
  const currentSnapshot = payload.current ?? payload.weather?.current ?? {}
  const weather = payload.weather ?? {}
  const condition = cleanDisplayText(currentSnapshot.condition || weather.condition || getEvidenceValue(suggestion, 'Condition') || base.title)
  const location = cleanDisplayText(weather.location || getEvidenceValue(suggestion, 'Location'))
  const current =
    cleanDisplayText(getEvidenceValue(suggestion, 'Current')).replace(/\s*deg\b/i, '°') ||
    (Number.isFinite(Number(currentSnapshot.temperature))
      ? `${Math.round(Number(currentSnapshot.temperature))}°`
      : '')
  const collapsedCurrent = Number.isFinite(Number(currentSnapshot.temperature))
    ? `${Math.round(Number(currentSnapshot.temperature))}°`
    : current.replace(/Â°/g, '°')
  const feelsLike = Number.isFinite(Number(currentSnapshot.feelsLike))
    ? `feels ${Math.round(Number(currentSnapshot.feelsLike))}°`
    : ''
  const nearTermSummary = cleanDisplayText(payload.nearTermSummary || getEvidenceValue(suggestion, 'Near term'))
  const scheduleImpactSummary = cleanDisplayText(payload.scheduleImpactSummary || getEvidenceValue(suggestion, 'Schedule impact'))
  const impacts = payload.impacts ?? weather.impacts ?? {}
  const hasWeatherImpact =
    /(rain|storm|snow|ice|fog|wind|shower|hot|cold)/i.test(`${condition} ${nearTermSummary} ${scheduleImpactSummary}`) ||
    ['today', 'next24Hours', 'next7Days'].some((key) =>
      Array.isArray(impacts?.[key]) &&
      impacts[key].some((flag) => !['outdoor_good'].includes(flag)),
    )
  const high = Number(currentSnapshot.high ?? weather.high)
  const aiWeatherImpact = getAiEnhancementText(suggestion, 'weatherImpactLabel')
  const impact = aiWeatherImpact || (Number.isFinite(high) && high >= 90
    ? 'hot today'
    : nearTermSummary || (hasWeatherImpact ? 'keep plans flexible' : 'no weather issue tonight'))
  const expandedSections = Array.isArray(suggestion.detailSections)
    ? suggestion.detailSections.filter((section) => !isSourceDetailSection(section))
    : []

  return {
    ...base,
    visibleTags: ['Info', 'Weather'],
    title: location && !condition.toLowerCase().includes(location.toLowerCase()) ? `${condition} in ${location}` : condition,
    subtitle: [collapsedCurrent, feelsLike, impact].filter(Boolean).join(' · ') || impact,
    status: hasWeatherImpact ? 'Weather may affect outdoor timing.' : 'Weather has no clear schedule impact.',
    lastStep: 'Weather snapshot updated.',
    nextStep: aiWeatherImpact || (hasWeatherImpact ? 'Keep outdoor plans flexible.' : 'Use as background context.'),
    whyShown: 'Weather can affect travel or outdoor timing.',
    expandedSections,
    section: 'Context',
  }
}

function getEventTemplate(suggestion, base) {
  const start = suggestion.sourcePayload?.start || suggestion.dueDate
  const location = getEvidenceValue(suggestion, 'Location')
  const dateLabel = formatEventDate(start)
  const timeLabel = formatEventTime(start)
  const stateTag = isSameDay(start, new Date()) ? 'Today' : 'Upcoming'
  const eventFitLabel = getAiEnhancementText(suggestion, 'eventFitLabel')
  const subtitle = joinDisplayParts([stateTag === 'Upcoming' ? dateLabel : timeLabel, stateTag === 'Upcoming' ? timeLabel : '', location, eventFitLabel])

  return {
    ...base,
    visibleTags: [stateTag, 'Event'],
    title: cleanDisplayTitle(suggestion),
    subtitle,
    status: `Upcoming event${dateLabel ? ` ${dateLabel.toLowerCase()}` : ''}${location ? ` at ${location}` : ''}.`,
    lastStep: 'Found from Brown Events.',
    nextStep: eventFitLabel || 'Open event if interested.',
    whyShown: 'Matches selected interests or source relevance.',
    section: stateTag === 'Today' ? 'Active' : 'Context',
  }
}

function getScheduleTemplate(suggestion, base) {
  const timeLabel = getEvidenceValue(suggestion, 'Open block') || getEvidenceValue(suggestion, 'Block')
  const block = getAiScheduleBlock(suggestion)
  const liveSubtitle = suggestion.sourcePayload?.scheduleCandidateBlock
    ? getScheduleCandidateSubtitle(suggestion, new Date())
    : block
      ? getAiScheduleSubtitle(suggestion, new Date())
      : ''
  const explicitKind = getExplicitCardKind(suggestion)
  const searchText = getSuggestionSearchText(suggestion)
  const isTodaySchedule = explicitKind === 'today_schedule'
  const isFocusBlock = explicitKind === 'focus_block'
  const isMeal = explicitKind === 'meal' || searchText.includes('meal window') || searchText.includes('lunch window') || searchText.includes('dinner window')
  const isLookahead = explicitKind === 'lookahead_schedule' || String(suggestion.title ?? '').toLowerCase().includes('next 7 days')
  const isTravel = explicitKind === 'travel_conflict' || String(suggestion.title ?? '').toLowerCase().includes('tight move between events')
  const rawSubtitle = liveSubtitle || timeLabel || suggestion.summary || (suggestion.estimatedTime ? `${suggestion.estimatedTime} available today` : 'Open time available today')
  const subtitleAddOn = getAiEnhancementText(suggestion, 'subtitleAddOn')
  const subtitle = isLookahead
    ? dedupeDisplayParts(joinDisplayParts([rawSubtitle, subtitleAddOn]))
    : joinDisplayParts([rawSubtitle, subtitleAddOn]) || rawSubtitle
  const nativeNextAction = getNativeNextActionText(suggestion)
  const visibleTags = isTodaySchedule
    ? ['Schedule', 'Today']
    : isLookahead
      ? ['Look Ahead', 'Week']
      : isTravel
        ? ['Conflict', 'Schedule']
        : isMeal
          ? ['Meal', 'Schedule']
          : ['Focus Block', 'Schedule']

  return {
    ...base,
    visibleTags,
    title: cleanDisplayTitle(suggestion),
    subtitle: cleanDisplayText(subtitle),
      status: isTodaySchedule
      ? suggestion.summary || "Today's schedule uses actual events and open blocks."
      : isMeal
      ? 'Meal window is protected.'
      : isTravel
        ? 'Travel buffer may be too tight.'
        : isLookahead
          ? suggestion.summary || 'Next 7 days use actual schedule objects.'
          : 'Open work block available.',
    lastStep: block
      ? `${block.localRange || timeLabel} is open.`
      : isLookahead
        ? 'Look Ahead uses actual events, deadlines, and tasks.'
        : 'Schedule uses actual calendar events and open blocks.',
    nextStep: nativeNextAction || (isTodaySchedule
      ? 'Use the next usable block for the highest real priority.'
      : isMeal
      ? 'Keep this flexible.'
      : isTravel
        ? 'Check whether the locations are actually the same.'
        : isLookahead
          ? 'Use named days to protect review and lighter days for optional items.'
          : 'Use this block for one concrete priority.'),
    whyShown: isTodaySchedule
      ? "Calendar events and open blocks determine today's plan."
      : isMeal
      ? 'Meal protection keeps schedule blocks realistic.'
      : isTravel
        ? 'Calendar locations need a simple movement buffer.'
        : isLookahead
          ? 'Week shape changes what today should protect.'
          : 'Calendar has usable open time today.',
    section: isLookahead || isTravel ? 'Needs Review' : isMeal ? 'Context' : isFocusBlock || isTodaySchedule ? 'Active' : 'Active',
  }
}

function getAssignmentTemplate(suggestion, base) {
  const stateTag = ['Overdue', 'Today', 'Tomorrow', 'Upcoming'].includes(getStatusTag(suggestion))
    ? getStatusTag(suggestion)
    : 'Upcoming'
  const dueLabel = getAssignmentTimingPayload(suggestion)?.dueLabel || formatRelativeDue(suggestion.dueDate, suggestion.source)
  const workload = formatAssignmentEstimateTextForDisplay(suggestion)
  const usefulWorkload = workload && !['Today', 'Tomorrow', 'Readiness', 'Weather'].includes(workload) ? workload : ''
  const nativeTimingHint = getSubtitleSafeAiText(getAiEnhancementText(suggestion, 'nativeTimingHint'))
  const nativeNextAction = getNativeNextActionText(suggestion, base.nextStep || 'Clarify next action')

  return {
    ...base,
    visibleTags: [stateTag, 'Assignment'],
    title: cleanDisplayTitle(suggestion),
    subtitle: joinDisplayParts([dueLabel, usefulWorkload, nativeTimingHint]) || base.subtitle,
    status: dueLabel ? `${dueLabel}.` : 'Assignment has a deadline.',
    lastStep: getEvidenceValue(suggestion, 'Last moved') || base.lastStep || 'No recent update',
    nextStep: nativeNextAction,
    whyShown: 'Due date, overdue status, or priority.',
    section: ['Overdue', 'Today', 'Tomorrow'].includes(stateTag) ? 'Active' : 'Context',
  }
}

function getAdminTemplate(suggestion, base) {
  const searchText = getSuggestionSearchText(suggestion)
  const isApplication = isApplicationSuggestion(suggestion)
  const planningState = isApplication ? getApplicationPlanningStateForSuggestion(suggestion) : ''
  const stateTag = isApplication
    ? planningState === APPLICATION_PLANNING_STATES.waiting
      ? 'Waiting'
      : planningState === APPLICATION_PLANNING_STATES.interviewPrep
        ? 'Interview Prep'
        : planningState === APPLICATION_PLANNING_STATES.decisionNeeded
          ? 'Decision Needed'
          : planningState === APPLICATION_PLANNING_STATES.completed
            ? 'Completed'
            : 'Upcoming'
    : searchText.includes('submitted')
      ? 'Submitted'
      : searchText.includes('waiting')
        ? 'Waiting'
        : 'Upcoming'
  const dueLabel = planningState === APPLICATION_PLANNING_STATES.waiting || planningState === APPLICATION_PLANNING_STATES.completed
    ? ''
    : formatRelativeDue(suggestion.dueDate, suggestion.source)
  const waitingText = searchText.includes('email') ? 'waiting on email' : searchText.includes('waiting') ? 'waiting on reply' : ''
  const submittedText = ['Submitted', 'Waiting'].includes(stateTag) ? stateTag : ''
  const nativeCleanupHint = getSubtitleSafeAiText(getAiEnhancementText(suggestion, 'nativeCleanupHint'))
  const nativeTimingHint = getSubtitleSafeAiText(getAiEnhancementText(suggestion, 'nativeTimingHint'))
  const fallbackNextStep = isApplication && planningState === APPLICATION_PLANNING_STATES.waiting
    ? 'Wait for a response unless a follow-up date is set.'
    : stateTag === 'Waiting'
      ? 'Follow up only when the waiting window has passed.'
      : base.nextStep
  const nativeNextAction = getNativeNextActionText(
    suggestion,
    fallbackNextStep,
  )

  return {
    ...base,
    visibleTags: [stateTag, isApplication ? 'Application' : 'Admin'],
    title: cleanDisplayTitle(suggestion),
    subtitle: joinDisplayParts([
      submittedText || dueLabel,
      nativeCleanupHint || nativeTimingHint || waitingText,
    ]) || dueLabel,
    status: stateTag === 'Waiting' ? 'Waiting on a response before this can move forward.' : base.status,
    lastStep: getEvidenceValue(suggestion, 'Status') || base.lastStep || 'No recent update',
    nextStep: nativeNextAction,
    whyShown: stateTag === 'Waiting' ? 'Waiting item is tracked as context.' : base.whyShown,
    section: stateTag === 'Completed'
      ? 'Hidden'
      : stateTag === 'Waiting'
        ? 'Context'
        : ['Interview Prep', 'Decision Needed', 'Upcoming'].includes(stateTag)
          ? 'Active'
          : 'Needs Review',
  }
}

function getTodoistTemplate(suggestion, base) {
  const searchText = getSuggestionSearchText(suggestion)
  const isWaiting = searchText.includes('waiting') || searchText.includes('blocked') || /^Waiting/i.test(String(suggestion.title ?? ''))
  const countMatch = String(suggestion.title ?? '').match(/(\d+)/) || String(suggestion.summary ?? '').match(/(\d+)/)
  const waitingSubtitle = cleanDisplayText(suggestion.sourcePayload?.waitingSubtitle || suggestion.summary)
  const nativeTimingHint = getSubtitleSafeAiText(getAiEnhancementText(suggestion, 'nativeTimingHint'))
  const nativeCleanupHint = getSubtitleSafeAiText(getAiEnhancementText(suggestion, 'nativeCleanupHint'))

  if (!isWaiting) {
    const nativeNextAction = getNativeNextActionText(suggestion, base.nextStep)

    return {
      ...base,
      visibleTags: [getStatusTag(suggestion), 'Task'],
      title: cleanDisplayTitle(suggestion),
      subtitle: joinDisplayParts([base.subtitle, nativeTimingHint]) || base.subtitle,
      nextStep: nativeNextAction,
      expandedSections: repairBlockedNextActionSections(suggestion, base.expandedSections),
      section: ['Waiting', 'Blocked', 'Stale', 'Submitted'].includes(getStatusTag(suggestion)) ? 'Needs Review' : 'Active',
    }
  }

  return {
    ...base,
    visibleTags: ['Waiting', 'Task'],
    title: 'Waiting items',
    subtitle: joinDisplayParts([waitingSubtitle || `${countMatch?.[1] || '0'} waiting`, nativeCleanupHint]),
    status: 'Waiting items are blocked.',
    lastStep: getEvidenceValue(suggestion, 'Labels') || base.lastStep || 'Tracked in Todoist.',
    nextStep: nativeCleanupHint || (searchText.includes('follow up') ? 'Follow up now.' : 'Follow up only if the threshold has passed.'),
    whyShown: 'Waiting or blocked tasks are being tracked.',
    section: 'Needs Review',
  }
}

function getExamTemplate(suggestion, base) {
  const stateTag = ['Today', 'Tomorrow', 'Upcoming', 'Needs Review', 'Conflict'].includes(getStatusTag(suggestion))
    ? getStatusTag(suggestion)
    : 'Upcoming'
  const payload = suggestion.sourcePayload ?? {}
  const course = cleanDisplayText(payload.course || getEvidenceValue(suggestion, 'Course'))
  const location = cleanDisplayText(payload.location || getEvidenceValue(suggestion, 'Location'))
  const dateLabel = formatDueDate(suggestion.dueDate)
  const statusItem = getDetailItemsByTitle(suggestion, /^(status|state)$/i)[0]
  const lastStepItem = getDetailItemsByTitle(suggestion, /^(last step|last moved|topics|key details|details)$/i)[0]
  const nextStepItem = getDetailItemsByTitle(suggestion, /^(next step|next move|suggested action|action)$/i)[0]
  const whyShownItem = getDetailItemsByTitle(suggestion, /^(why shown|why flagged|why)$/i)[0]

  return {
    ...base,
    visibleTags: [stateTag, 'Exam'],
    title: cleanDisplayTitle(suggestion),
    subtitle: joinDisplayParts([stateTag === 'Upcoming' ? dateLabel : '', course, location]),
    status: statusItem || base.status,
    lastStep: lastStepItem || 'No study detail recorded.',
    nextStep: getNativeNextActionText(suggestion, nextStepItem || base.nextStep),
    whyShown: whyShownItem || 'Exam timing, priority, or missing data.',
    section: stateTag === 'Needs Review' || stateTag === 'Conflict'
      ? 'Needs Review'
      : ['Today', 'Tomorrow'].includes(stateTag) || payload.highPriorityWithin7
        ? 'Active'
        : 'Context',
  }
}

function getDataTemplate(suggestion, base) {
  return {
    ...base,
    visibleTags: ['Issue', 'Data'],
    title: cleanDisplayTitle(suggestion),
    subtitle: cleanDisplayText(suggestion.summary || 'Plan may be missing deadlines'),
    status: 'Source data failed to load.',
    lastStep: 'Sync was attempted.',
    nextStep: 'Refresh the source or review the source connection.',
    whyShown: 'Planning may be incomplete without this data.',
    section: 'Active',
  }
}

function getAiNotificationTemplate(suggestion, base) {
  const aiKind = normalizeCardKind(suggestion.sourcePayload?.aiKind || suggestion.cardType)
  const isDailyBrief = aiKind === 'daily_brief' || aiKind === 'dailybrief' || aiKind === 'ai_daily_brief'
  const body = cleanDisplayText(
    suggestion.sourcePayload?.body ||
      suggestion.detail ||
      suggestion.summary ||
      suggestion.short ||
      '',
  )
  const bullets = Array.isArray(suggestion.sourcePayload?.bullets)
    ? suggestion.sourcePayload.bullets.map((bullet) => cleanDisplayText(bullet)).filter(Boolean).slice(0, 4)
    : []
  const tag = isDailyBrief
    ? 'AI Brief'
    : aiKind === 'ai_question'
      ? 'AI Question'
    : aiKind === 'cleanup'
      ? 'AI Cleanup'
      : aiKind === 'pattern'
        ? 'AI Pattern'
        : aiKind === 'tradeoff'
          ? 'AI Tradeoff'
          : aiKind === 'warning'
            ? 'AI Warning'
            : 'AI Plan'
  const section = suggestion.sourcePayload?.aiSection === 'Needs Review'
    ? 'Needs Review'
    : suggestion.sourcePayload?.aiSection === 'Context'
      ? 'Context'
      : 'Active'
  const expandedSections = [
    body ? { title: isDailyBrief ? 'Brief' : 'Insight', items: [body] } : null,
    bullets.length ? { title: 'Notes', items: bullets } : null,
  ].filter(Boolean)

  return {
    ...base,
    visibleTags: [tag, 'AI'],
    title: cleanDisplayTitle(suggestion),
    subtitle: '',
    status: body,
    lastStep: '',
    nextStep: '',
    whyShown: '',
    source: suggestion.sourceStatus || 'AI insight',
    expandedSections,
    section,
  }
}

function getNotificationTemplate(suggestion) {
  const base = getSourceTemplateBase(suggestion)
  const categoryTag = getCategoryTag(suggestion)
  const source = String(suggestion.source ?? '').toLowerCase()

  if (categoryTag === 'Data') {
    return getDataTemplate(suggestion, base)
  }

  if (categoryTag === 'AI') {
    return getAiNotificationTemplate(suggestion, base)
  }

  if (categoryTag === 'Project') {
    return getProjectTemplate(suggestion, base)
  }

  if (categoryTag === 'Assignment') {
    return getAssignmentTemplate(suggestion, base)
  }

  if (categoryTag === 'Topic') {
    return getTopicTemplate(suggestion, base)
  }

  if (categoryTag === 'Exam') {
    return getExamTemplate(suggestion, base)
  }

  if (categoryTag === 'Admin' || categoryTag === 'Application') {
    return getAdminTemplate(suggestion, base)
  }

  if (categoryTag === 'Dining') {
    return getDiningTemplate(suggestion, base)
  }

  if (categoryTag === 'Health') {
    return getWhoopTemplate(suggestion, base)
  }

  if (categoryTag === 'Weather') {
    return getWeatherTemplate(suggestion, base)
  }

  if (categoryTag === 'Event') {
    return getEventTemplate(suggestion, base)
  }

  if (categoryTag === 'Schedule') {
    return getScheduleTemplate(suggestion, base)
  }

  if (source.includes('todoist') || categoryTag === 'Task') {
    return getTodoistTemplate(suggestion, base)
  }

  return {
    ...base,
    visibleTags: base.visibleTags.slice(0, 2),
  }
}

function getTemplateFallbackSection(suggestion, template) {
  if (template?.section && notificationSections.has(template.section)) {
    return template.section
  }

  const searchText = getSuggestionSearchText(suggestion)
  const categoryTag = getCategoryTag(suggestion)
  const stateTag = getStatusTag(suggestion)
  const urgency = getSafeUrgency(suggestion.urgency)
  const isContext =
    ['Weather', 'Dining', 'Event', 'Health'].includes(categoryTag) &&
    !['Today', 'Overdue', 'Issue'].includes(stateTag) &&
    urgency < 4
  const needsReview =
    ['Waiting', 'Stale', 'Blocked', 'Submitted', 'Issue', 'Needs Review'].includes(stateTag) ||
    searchText.includes('questionable') ||
    searchText.includes('source looks') ||
    searchText.includes('no project is marked')

  if (needsReview) {
    return 'Needs Review'
  }

  if (isContext) {
    return 'Context'
  }

  if (
    urgency >= 4 ||
    ['Schedule', 'Assignment', 'Exam', 'Project', 'Admin', 'Data', 'Task'].includes(categoryTag) ||
    ['Today', 'Tomorrow', 'Overdue', 'Focus Block'].includes(stateTag)
  ) {
    return 'Active'
  }

  return 'Context'
}

function routeNotificationCard(suggestion, template = getNotificationTemplate(suggestion)) {
  const explicitKind = getExplicitCardKind(suggestion)
  const categoryTag = getCategoryTag(suggestion)
  const statusTag = getStatusTag(suggestion)
  const searchText = getSuggestionSearchText(suggestion)
  const fallbackSection = getTemplateFallbackSection(suggestion, template)
  const daysUntilDue = getDueDaysFromToday(suggestion.dueDate, suggestion)
  let section = fallbackSection
  let rank = 100
  let role = 'context'
  let demoted = false
  let visibleTags = template.visibleTags
  let title = template.title

  if (explicitKind === 'today_schedule') {
    return {
      section: 'Active',
      rank: 0,
      role: 'system',
      demoted: fallbackSection !== 'Active',
      visibleTags: ['Schedule', 'Today'],
      title: "Today's schedule",
    }
  }

  if (explicitKind === 'focus_block') {
    const blockStatus = String(suggestion.sourcePayload?.scheduleCandidateBlock?.status ?? '').toLowerCase()

    if (blockStatus === 'passed') {
      return {
        section: 'Context',
        rank: 90,
        role: 'context',
        demoted: fallbackSection === 'Active',
        visibleTags: ['Focus Block', 'Schedule'],
        title,
      }
    }

    return {
      section: 'Active',
      rank: 1,
      role: 'system',
      demoted: fallbackSection !== 'Active',
      visibleTags: ['Focus Block', 'Schedule'],
      title,
    }
  }

  if (explicitKind === 'lookahead_schedule') {
    return {
      section: 'Needs Review',
      rank: 0,
      role: 'system',
      demoted: fallbackSection !== 'Needs Review',
      visibleTags: ['Look Ahead', 'Week'],
      title: 'Next 7 days',
    }
  }

  if (categoryTag === 'AI') {
    const aiKind = normalizeCardKind(suggestion.sourcePayload?.aiKind || suggestion.cardType)
    const isDailyBrief = aiKind === 'daily_brief' || aiKind === 'ai_daily_brief'
    const isReview = ['cleanup', 'pattern'].includes(aiKind)
    const aiSection = isReview ? 'Needs Review' : 'Active'
    const aiRank = isDailyBrief
      ? 2
      : aiKind === 'plan' || aiKind === 'tradeoff'
        ? 3
        : 45

    return {
      section: aiSection,
      rank: aiRank,
      role: isReview ? 'review' : 'action',
      demoted: fallbackSection !== aiSection,
      visibleTags: template.visibleTags,
      title,
    }
  }

  if (explicitKind === 'exam_conflict') {
    return {
      section: 'Needs Review',
      rank: 10,
      role: 'review',
      demoted: fallbackSection !== 'Needs Review',
      visibleTags: ['Conflict', 'Exam'],
      title,
    }
  }

  if (explicitKind === 'travel_conflict' || statusTag === 'Conflict') {
    return {
      section: 'Needs Review',
      rank: 12,
      role: 'review',
      demoted: fallbackSection !== 'Needs Review',
      visibleTags: explicitKind === 'travel_conflict' ? ['Conflict', 'Schedule'] : template.visibleTags,
      title,
    }
  }

  if (categoryTag === 'Exam') {
    if (statusTag === 'Today') {
      section = 'Active'
      rank = 20
      role = 'action'
    } else if (statusTag === 'Tomorrow') {
      section = 'Active'
      rank = 30
      role = 'action'
    } else if (
      statusTag === 'Needs Review' ||
      (daysUntilDue !== null && daysUntilDue > 1 && daysUntilDue <= 7 && examNeedsIndependentAttention(suggestion, searchText))
    ) {
      section = 'Needs Review'
      rank = 55
      role = 'review'
    } else {
      section = 'Context'
      rank = daysUntilDue !== null && daysUntilDue > 7 ? 75 : 65
      role = 'context'
    }
  } else if (categoryTag === 'Assignment') {
    if (['Overdue', 'Today', 'Tomorrow'].includes(statusTag) || (daysUntilDue !== null && daysUntilDue <= 1)) {
      section = 'Active'
      rank = 40
      role = 'action'
    } else {
      section = 'Context'
      rank = 60
      role = 'context'
    }
  } else if (categoryTag === 'Data') {
    section = 'Needs Review'
    rank = isCriticalDataIssue(suggestion) ? 20 : 25
    role = 'review'
  } else if (categoryTag === 'Project') {
    if (isProjectAllowedIntoActive(suggestion, searchText)) {
      section = 'Active'
      rank = 80
      role = 'action'
    } else if (isProjectDeadlineReviewCandidate(suggestion)) {
      section = 'Needs Review'
      rank = 75
      role = 'review'
    } else if (isProjectHiddenNoise(suggestion, searchText)) {
      section = 'Hidden'
      rank = 900
      role = 'hidden'
      demoted = fallbackSection !== 'Hidden'
    } else {
      section = 'Context'
      rank = 90
      role = 'context'
      demoted = fallbackSection === 'Active'
    }
  } else if (categoryTag === 'Topic') {
    const topicDueDays = getDueDaysFromToday(suggestion.dueDate, suggestion)
    const level = normalizeStatusKey(suggestion.sourcePayload?.level || getEvidenceValue(suggestion, 'Understanding'))
    const lowMastery = ['basic', 'low', 'weak', 'shaky', 'unclear'].some((value) => level.includes(value))

    if (topicDueDays !== null && topicDueDays <= 0) {
      section = 'Active'
      rank = 65
      role = 'action'
    } else if (
      suggestion.sourcePayload?.linkedToUpcomingExam ||
      (topicDueDays !== null && topicDueDays <= 3 && lowMastery) ||
      getSafeUrgency(suggestion.urgency) >= 3
    ) {
      section = 'Needs Review'
      rank = 70
      role = 'review'
    } else {
      section = 'Context'
      rank = 60
      role = 'context'
    }
  } else if (categoryTag === 'Task') {
    if (statusTag === 'Waiting' || hasFollowUpDueSignal(suggestion, searchText)) {
      section = 'Needs Review'
      rank = 30
      role = 'review'
    } else if (statusTag === 'Stale') {
      section = 'Needs Review'
      rank = 35
      role = 'review'
    } else if (isTodoistTaskAllowedIntoActive(suggestion, searchText)) {
      section = 'Active'
      rank = 60
      role = 'action'
    } else {
      section = 'Context'
      rank = 90
      role = 'context'
      demoted = fallbackSection === 'Active'
    }
  } else if (categoryTag === 'Admin' || categoryTag === 'Application') {
    if (categoryTag === 'Application') {
      const planningState = getApplicationPlanningStateForSuggestion(suggestion)

      if (planningState === APPLICATION_PLANNING_STATES.completed || statusTag === 'Completed') {
        section = 'Hidden'
        rank = 900
        role = 'hidden'
      } else if (planningState === APPLICATION_PLANNING_STATES.waiting || statusTag === 'Waiting') {
        section = 'Context'
        rank = 75
        role = 'context'
      } else if (
        planningState === APPLICATION_PLANNING_STATES.interviewPrep ||
        planningState === APPLICATION_PLANNING_STATES.decisionNeeded ||
        ['Overdue', 'Today', 'Tomorrow', 'Interview Prep', 'Decision Needed'].includes(statusTag) ||
        (daysUntilDue !== null && daysUntilDue <= 1)
      ) {
        section = 'Active'
        rank = 70
        role = 'action'
      } else {
        section = 'Context'
        rank = 75
        role = 'context'
      }
    } else if (statusTag === 'Waiting') {
      section = 'Needs Review'
      rank = 40
      role = 'review'
    } else if (statusTag === 'Submitted') {
      section = 'Needs Review'
      rank = 50
      role = 'review'
    } else if (['Overdue', 'Today', 'Tomorrow'].includes(statusTag) || (daysUntilDue !== null && daysUntilDue <= 1)) {
      section = 'Active'
      rank = 70
      role = 'action'
    } else {
      section = 'Context'
      rank = 70
      role = 'context'
    }
  } else if (['Dining', 'Weather', 'Event', 'Health'].includes(categoryTag)) {
    if (categoryTag === 'Weather' && isWeatherScheduleChanging(suggestion, searchText)) {
      section = 'Needs Review'
      rank = 60
      role = 'review'
      demoted = fallbackSection === 'Active'
    } else {
      section = 'Context'
      rank = categoryTag === 'Weather' ? 10 : categoryTag === 'Health' ? 20 : categoryTag === 'Dining' ? 30 : 40
      role = 'context'
      demoted = fallbackSection === 'Active'
    }
  } else if (fallbackSection === 'Needs Review') {
    section = 'Needs Review'
    rank = ['Waiting', 'Blocked'].includes(statusTag) ? 30 : ['Submitted'].includes(statusTag) ? 40 : statusTag === 'Stale' ? 50 : 80
    role = 'review'
  } else if (fallbackSection === 'Active') {
    section = 'Context'
    rank = 90
    role = 'context'
    demoted = true
  }

  if (!notificationSections.has(section)) {
    section = 'Context'
  }

  if (section === 'Needs Review' && explicitKind === 'lookahead_schedule') {
    visibleTags = ['Look Ahead', 'Week']
    title = 'Next 7 days'
  }

  return {
    section,
    rank,
    role,
    demoted,
    visibleTags,
    title,
  }
}

function normalizeRouteMatchText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function getRouteDateKey(value) {
  if (!value) {
    return ''
  }

  const normalizedValue = String(value).trim()
  const dateOnlyMatch = normalizedValue.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  const date = dateOnlyMatch
    ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
    : new Date(value)

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function addExamCoverageKeys(keys, exam) {
  if (!exam) {
    return
  }

  const id = exam.id ?? exam.sheetExamId ?? exam.sourceId
  const title = normalizeRouteMatchText(exam.title || exam.name || exam.exam)
  const dateKey = getRouteDateKey(exam.date || exam.dateOnly || exam.dueDate)

  if (id) {
    keys.add(String(id))
    keys.add(`sheets-exam-${id}`)
  }

  if (title && dateKey) {
    keys.add(`${title}|${dateKey}`)
  }
}

function getLookAheadCoveredExamKeys(suggestions) {
  const keys = new Set()

  for (const suggestion of suggestions) {
    if (getExplicitCardKind(suggestion) !== 'lookahead_schedule') {
      continue
    }

    const scheduleContext = suggestion.sourcePayload?.scheduleContext ?? {}
    const todayExams = scheduleContext.today?.exams ?? []
    const lookaheadExams = (scheduleContext.lookahead?.days ?? [])
      .flatMap((day) => Array.isArray(day.exams) ? day.exams : [])

    for (const exam of [...todayExams, ...lookaheadExams]) {
      addExamCoverageKeys(keys, exam)
    }
  }

  return keys
}

function getSuggestionExamCoverageKeys(suggestion) {
  const keys = new Set()
  const title = normalizeRouteMatchText(suggestion.title)
  const dateKey = getRouteDateKey(suggestion.dueDate || suggestion.sourcePayload?.dateOnly)
  const sheetExamId = suggestion.sourcePayload?.sheetExamId

  if (suggestion.id) {
    keys.add(String(suggestion.id))
  }

  if (sheetExamId) {
    keys.add(String(sheetExamId))
    keys.add(`sheets-exam-${sheetExamId}`)
  }

  if (title && dateKey) {
    keys.add(`${title}|${dateKey}`)
  }

  return keys
}

function isExamCoveredByLookAhead(suggestion, coveredExamKeys) {
  return [...getSuggestionExamCoverageKeys(suggestion)].some((key) => coveredExamKeys.has(key))
}

function getSourceSuppressedCardIds(suggestions) {
  return new Set(
    suggestions.flatMap((suggestion) =>
      Array.isArray(suggestion.sourcePayload?.suppressedCardIds)
        ? suggestion.sourcePayload.suppressedCardIds.map((id) => String(id))
        : [],
    ),
  )
}

function getRouteLevelSuppression(suggestion, coveredExamKeys, sourceSuppressedCardIds) {
  if (sourceSuppressedCardIds.has(String(suggestion.id))) {
    return {
      section: 'Hidden',
      rank: 900,
      role: 'hidden',
      demoted: true,
      visibleTags: getSuggestionTags(suggestion),
      title: cleanDisplayTitle(suggestion),
      reason: 'duplicate suppressed by conflict/context card',
    }
  }

  if (
    normalizeCardKind(suggestion.cardType) === 'exam' &&
    getCategoryTag(suggestion) === 'Exam' &&
    getExplicitCardKind(suggestion) !== 'exam_conflict'
  ) {
    const daysUntilDue = getDueDaysFromToday(suggestion.dueDate)
    const searchText = getSuggestionSearchText(suggestion)

    if (
      daysUntilDue !== null &&
      daysUntilDue > 1 &&
      daysUntilDue <= 7 &&
      isExamCoveredByLookAhead(suggestion, coveredExamKeys) &&
      !examNeedsIndependentAttention(suggestion, searchText)
    ) {
      return {
        section: 'Hidden',
        rank: 900,
        role: 'hidden',
        demoted: true,
        visibleTags: ['Upcoming', 'Exam'],
        title: cleanDisplayTitle(suggestion),
        reason: 'exam suppressed because Look Ahead already covers it',
      }
    }
  }

  return null
}

function getRoutedNotificationTemplate(suggestion) {
  const template = getNotificationTemplate(suggestion)
  const route = routeNotificationCard(suggestion, template)

  return {
    ...template,
    visibleTags: (route.visibleTags ?? template.visibleTags).slice(0, 2),
    title: route.title || template.title,
    section: route.section,
    routeRank: route.rank,
    routeRole: route.role,
    routeDemoted: route.demoted,
  }
}

function sortRoutedSuggestionEntries(entries) {
  return [...entries].sort((left, right) => {
    const priorityDifference = left.route.rank - right.route.rank

    if (priorityDifference !== 0) {
      return priorityDifference
    }

    const urgencyDifference = getSafeUrgency(right.suggestion.urgency) - getSafeUrgency(left.suggestion.urgency)

    if (urgencyDifference !== 0) {
      return urgencyDifference
    }

    return new Date(right.suggestion.createdAt).getTime() - new Date(left.suggestion.createdAt).getTime()
  })
}

function getNotificationRoutingDiagnostics(originalSuggestions, routedEntries) {
  const sourceCategoryCounts = originalSuggestions.reduce((counts, suggestion) => {
    const key = [
      String(suggestion.source ?? 'Unknown').slice(0, 28),
      String(suggestion.category ?? getCategoryTag(suggestion) ?? 'Unknown').slice(0, 28),
    ].join(' / ')
    counts[key] = (counts[key] ?? 0) + 1
    return counts
  }, {})
  const finalCounts = routedEntries.reduce((counts, entry) => {
    counts[entry.route.section] = (counts[entry.route.section] ?? 0) + 1
    return counts
  }, {})
  const activeEntries = routedEntries
    .filter((entry) => entry.route.section === 'Active')
    .sort((left, right) => left.route.rank - right.route.rank)
  const reviewEntries = routedEntries
    .filter((entry) => entry.route.section === 'Needs Review')
    .sort((left, right) => left.route.rank - right.route.rank)

  return {
    totalBeforeRouting: originalSuggestions.length,
    sourceCategoryCounts,
    finalActiveCount: finalCounts.Active ?? 0,
    finalNeedsReviewCount: finalCounts['Needs Review'] ?? 0,
    finalContextCount: finalCounts.Context ?? 0,
    finalHiddenCount: finalCounts.Hidden ?? 0,
    demotedProjectCount: routedEntries.filter((entry) =>
      entry.route.demoted && getCategoryTag(entry.suggestion) === 'Project',
    ).length,
    todaySchedulePinnedFirst: getExplicitCardKind(activeEntries[0]?.suggestion) === 'today_schedule',
    lookAheadPinnedFirst: getExplicitCardKind(reviewEntries[0]?.suggestion) === 'lookahead_schedule',
  }
}

function maybeLogNotificationRoutingDiagnostics(originalSuggestions, routedEntries) {
  if (!import.meta.env?.DEV) {
    return
  }

  const diagnostics = getNotificationRoutingDiagnostics(originalSuggestions, routedEntries)
  const diagnosticsKey = JSON.stringify({
    totalBeforeRouting: diagnostics.totalBeforeRouting,
    finalActiveCount: diagnostics.finalActiveCount,
    finalNeedsReviewCount: diagnostics.finalNeedsReviewCount,
    finalContextCount: diagnostics.finalContextCount,
    demotedProjectCount: diagnostics.demotedProjectCount,
    todaySchedulePinnedFirst: diagnostics.todaySchedulePinnedFirst,
    lookAheadPinnedFirst: diagnostics.lookAheadPinnedFirst,
  })

  if (diagnosticsKey === lastNotificationRoutingDiagnosticsKey) {
    return
  }

  lastNotificationRoutingDiagnosticsKey = diagnosticsKey
  console.debug('Northline Notification Router v1 diagnostics', diagnostics)
}

function summarizeNotificationEntry(entry) {
  const template = getNotificationTemplate(entry.suggestion)

  return {
    id: String(entry.suggestion.id ?? ''),
    title: entry.route.title || template.title || cleanDisplayTitle(entry.suggestion),
    cardType: normalizeCardKind(entry.suggestion.cardType) || getCategoryTag(entry.suggestion),
    source: template.source || getDisplaySource(entry.suggestion.source),
    section: entry.route.section,
    rank: entry.route.rank,
    role: entry.route.role,
    reason: entry.route.reason || '',
  }
}

function groupEntriesBySection(entries) {
  return sourceGroupOrder.reduce((sections, sectionName) => {
    sections[sectionName] = sortRoutedSuggestionEntries(
      entries.filter((entry) => entry.route.section === sectionName),
    ).map(summarizeNotificationEntry)
    return sections
  }, {})
}

function getDuplicateRenderedCards(renderedSections) {
  const seen = new Map()
  const duplicates = []

  for (const [sectionName, entries] of Object.entries(renderedSections)) {
    for (const entry of entries) {
      const existing = seen.get(entry.id)

      if (existing) {
        duplicates.push({
          id: entry.id,
          title: entry.title,
          sections: [existing.section, sectionName],
        })
      } else {
        seen.set(entry.id, { section: sectionName })
      }
    }
  }

  return duplicates
}

function compareRenderedSections(routedSections, renderedSections) {
  const renderedIds = new Set(
    Object.values(renderedSections).flatMap((entries) => entries.map((entry) => entry.id)),
  )
  const routedVisibleIds = new Set(
    Object.values(routedSections).flatMap((entries) => entries.map((entry) => entry.id)),
  )
  const missingFromUi = Object.entries(routedSections).flatMap(([sectionName, entries]) =>
    entries
      .filter((entry) => !renderedIds.has(entry.id))
      .map((entry) => ({ ...entry, expectedSection: sectionName })),
  )
  const unexpectedRendered = Object.entries(renderedSections).flatMap(([sectionName, entries]) =>
    entries
      .filter((entry) => !routedVisibleIds.has(entry.id))
      .map((entry) => ({ ...entry, renderedSection: sectionName })),
  )
  const orderMismatches = sourceGroupOrder
    .map((sectionName) => {
      const routedIds = (routedSections[sectionName] ?? []).map((entry) => entry.id)
      const renderedIdsForSection = (renderedSections[sectionName] ?? []).map((entry) => entry.id)

      return routedIds.join('|') === renderedIdsForSection.join('|')
        ? null
        : {
            section: sectionName,
            routed: routedIds,
            rendered: renderedIdsForSection,
          }
    })
    .filter(Boolean)

  return {
    missingFromUi,
    unexpectedRendered,
    orderMismatches,
    duplicateCards: getDuplicateRenderedCards(renderedSections),
  }
}

function getDomMountedNotificationSections() {
  if (typeof document === 'undefined') {
    return {}
  }

  return sourceGroupOrder.reduce((sections, sectionName) => {
    const sectionElement = document.querySelector(`[data-notification-section-group="${sectionName}"]`)
    const cards = sectionElement
      ? Array.from(sectionElement.querySelectorAll('[data-notification-card-id]')).map((cardElement) => ({
          id: cardElement.getAttribute('data-notification-card-id') || '',
          title: cardElement.getAttribute('data-notification-card-title') || '',
          cardType: cardElement.getAttribute('data-notification-card-type') || '',
          section: cardElement.getAttribute('data-notification-section') || sectionName,
          renderIndex: Number(cardElement.getAttribute('data-notification-render-index') ?? -1),
        }))
      : []

    sections[sectionName] = cards
    return sections
  }, {})
}

function getRenderedNotificationsDiagnostic({
  suggestions,
  routedEntries,
  groups,
  routedCards,
  normalizationDiagnostic = emptyNotificationRenderNormalization,
  runtimeContext = {},
  routeErrors = [],
  lastRenderError = '',
}) {
  const visibleRoutedEntries = routedEntries.filter((entry) => sourceGroupOrder.includes(entry.route.section))
  const hiddenEntries = routedEntries.filter((entry) => entry.route.section === 'Hidden')
  const routedSections = groupEntriesBySection(visibleRoutedEntries)
  const safeRoutedCards = isPlainObject(routedCards) ? routedCards : {}
  const active = Array.isArray(safeRoutedCards.active) ? safeRoutedCards.active : []
  const needsReview = Array.isArray(safeRoutedCards.needsReview) ? safeRoutedCards.needsReview : []
  const context = Array.isArray(safeRoutedCards.context) ? safeRoutedCards.context : []
  const hidden = Array.isArray(safeRoutedCards.hidden) ? safeRoutedCards.hidden : []
  const allCards = [...active, ...needsReview, ...context]
  const renderedSections = sourceGroupOrder.reduce((sections, sectionName) => {
    const group = groups.find((entry) => entry.name === sectionName)
    sections[sectionName] = (group?.suggestions ?? []).map((suggestion, index) => {
      const route = group.routes?.[index] ?? routeNotificationCard(suggestion)
      return summarizeNotificationEntry({ suggestion, route })
    })
    return sections
  }, {})
  const hiddenIds = new Set(hiddenEntries.map((entry) => String(entry.suggestion.id ?? '')))
  const hiddenRendered = Object.values(renderedSections)
    .flat()
    .filter((entry) => hiddenIds.has(entry.id))
  const comparison = compareRenderedSections(routedSections, renderedSections)
  const mismatches = [
    ...comparison.missingFromUi,
    ...comparison.unexpectedRendered,
    ...comparison.orderMismatches,
    ...comparison.duplicateCards,
    ...hiddenRendered,
  ]

  const warningCount =
    mismatches.length +
    routeErrors.length +
    (lastRenderError ? 1 : 0) +
    (normalizationDiagnostic.malformedCardCount ?? 0) +
    (normalizationDiagnostic.skippedCardCount ?? 0)

  return {
    status: warningCount ? 'warning' : 'ok',
    generatedAt: new Date().toISOString(),
    currentTab: runtimeContext.currentTab || 'all',
    responseOk: runtimeContext.responseOk ?? normalizationDiagnostic.responseOk,
    responseKeysReceived:
      runtimeContext.responseKeysReceived ?? normalizationDiagnostic.responseKeysReceived,
    apiRoutedCardsExists: Boolean(normalizationDiagnostic.apiRoutedCardsExists),
    apiActiveArrayExists: Boolean(normalizationDiagnostic.apiActiveArrayExists),
    apiNeedsReviewArrayExists: Boolean(normalizationDiagnostic.apiNeedsReviewArrayExists),
    apiContextArrayExists: Boolean(normalizationDiagnostic.apiContextArrayExists),
    apiHiddenArrayExists: Boolean(normalizationDiagnostic.apiHiddenArrayExists),
    routedCardsExists: isPlainObject(routedCards),
    activeArrayExists: Array.isArray(safeRoutedCards.active),
    needsReviewArrayExists: Array.isArray(safeRoutedCards.needsReview),
    contextArrayExists: Array.isArray(safeRoutedCards.context),
    hiddenArrayExists: Array.isArray(safeRoutedCards.hidden),
    activeCount: active.length,
    needsReviewCount: needsReview.length,
    contextCount: context.length,
    hiddenCount: hidden.length,
    allCombinedCount: allCards.length,
    malformedCardCount: normalizationDiagnostic.malformedCardCount ?? 0,
    skippedCardCount: normalizationDiagnostic.skippedCardCount ?? 0,
    cacheUsed: Boolean(runtimeContext.cacheUsed),
    cacheInvalidated: Boolean(runtimeContext.cacheInvalidated),
    cacheInvalidationReason: runtimeContext.cacheInvalidationReason || '',
    lastRenderError,
    routeErrorCount: routeErrors.length,
    routeErrors: routeErrors.slice(0, 6),
    firstCards: allCards.slice(0, 6).map((suggestion) =>
      summarizeNotificationCardForDiagnostic(suggestion),
    ),
    dataPassedToFrontend: {
      count: suggestions.length,
      cards: suggestions.map((suggestion) => ({
        id: String(suggestion.id ?? ''),
        title: cleanDisplayTitle(suggestion),
        cardType: normalizeCardKind(suggestion.cardType) || getCategoryTag(suggestion),
      })),
    },
    routed: routedSections,
    rendered: renderedSections,
    hidden: hiddenEntries.map(summarizeNotificationEntry),
    hiddenRendered,
    missingFromUi: comparison.missingFromUi,
    unexpectedRendered: comparison.unexpectedRendered,
    orderMismatches: comparison.orderMismatches,
    duplicateCards: comparison.duplicateCards,
  }
}

function summarizePolishCard(suggestion, section = '') {
  const template = getNotificationTemplate(suggestion)

  return {
    id: String(suggestion.id ?? ''),
    title: template.title || cleanDisplayTitle(suggestion),
    cardType: normalizeCardKind(suggestion.cardType) || getCategoryTag(suggestion),
    section,
  }
}

function getStartFocusHiddenReason(suggestion) {
  const cardType = normalizeCardKind(suggestion.cardType)
  const category = getCategoryTag(suggestion)
  const source = String(suggestion.source ?? '').toLowerCase()
  const searchText = getSuggestionSearchText(suggestion)

  if (canStartFocusFromCard(suggestion)) {
    return ''
  }

  if (['today_schedule', 'lookahead_schedule'].includes(cardType)) {
    return 'combined schedule card'
  }

  if (['weather', 'dining', 'health', 'brown_event', 'event'].includes(cardType) || ['Weather', 'Dining', 'Health', 'Event'].includes(category)) {
    return 'passive context card'
  }

  if (/\b(waiting|blocked|submitted|reviewing|withdrawn|declined)\b/i.test(searchText)) {
    return 'waiting or passive status'
  }

  if (source.includes('todoist') && !suggestion.dueDate) {
    return 'Todoist task has no actionable due date'
  }

  return 'not actionable today'
}

function getVisibleCategoryFromTags(tags = []) {
  return tags.find((tag) => allowedCategories.has(tag)) || tags[1] || tags[0] || ''
}

function getDateFromLookaheadText(value) {
  const match = String(value ?? '').match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.? (\d{1,2})\b/i)

  if (!match) {
    return null
  }

  const monthIndex = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
    .indexOf(match[1].slice(0, 3).toLowerCase())

  if (monthIndex === -1) {
    return null
  }

  const now = new Date()
  return new Date(now.getFullYear(), monthIndex, Number(match[2]))
}

function isLookaheadTextOutsideNext7(value) {
  const date = getDateFromLookaheadText(value)

  if (!date) {
    return false
  }

  return getDaysFromToday(date) > 7
}

function normalizeLookaheadItemKey(value) {
  return cleanDisplayText(value)
    .toLowerCase()
    .replace(/\b(today|tomorrow)\b/g, '')
    .replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\.? \d{1,2}\b/g, '')
    .replace(/\b(due|all day|today|tomorrow)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function getLookaheadPolishDiagnostic(suggestion) {
  const template = getNotificationTemplate(suggestion)
  const sections = Array.isArray(template.expandedSections)
    ? template.expandedSections
    : Array.isArray(suggestion.detailSections)
      ? suggestion.detailSections
      : []
  const next7Items = sections.find((section) => /^next 7 days$/i.test(String(section.title ?? '').trim()))?.items ?? []
  const alsoUpcomingItems = sections.find((section) => /^also upcoming$/i.test(String(section.title ?? '').trim()))?.items ?? []
  const normalizedAlsoUpcoming = new Set(alsoUpcomingItems.map(normalizeLookaheadItemKey).filter(Boolean))
  const duplicateItems = next7Items.filter((item) => normalizedAlsoUpcoming.has(normalizeLookaheadItemKey(item)))
  const outsideNext7ItemsInNext7 = next7Items.filter(isLookaheadTextOutsideNext7)

  return {
    ...summarizePolishCard(suggestion),
    next7ItemCount: next7Items.length,
    alsoUpcomingItemCount: alsoUpcomingItems.length,
    duplicateItems,
    duplicatesRemoved: duplicateItems.length === 0,
    outsideNext7ItemsInNext7,
    outsideNext7ItemsMovedToAlsoUpcoming: outsideNext7ItemsInNext7.length === 0,
  }
}

function getUiCardPolishDiagnostic(groups) {
  const visibleCards = groups.flatMap((group) =>
    group.suggestions.map((suggestion) => ({
      suggestion,
      section: group.name,
    })),
  )
  const warnings = []
  const cardsWithProgressBars = visibleCards
    .filter(({ suggestion }) => Boolean(getProgressModel(suggestion)))
    .map(({ suggestion, section }) => ({
      ...summarizePolishCard(suggestion, section),
      progress: getProgressModel(suggestion),
    }))
  const startFocusShown = visibleCards
    .filter(({ suggestion }) => canStartFocusFromCard(suggestion))
    .map(({ suggestion, section }) => summarizePolishCard(suggestion, section))
  const startFocusHidden = visibleCards
    .filter(({ suggestion }) => !canStartFocusFromCard(suggestion))
    .map(({ suggestion, section }) => ({
      ...summarizePolishCard(suggestion, section),
      reason: getStartFocusHiddenReason(suggestion),
    }))
  const weatherCards = visibleCards.filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'weather')
  const healthCards = visibleCards.filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'health')
  const applicationCards = visibleCards.filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'application')
  const todoistCards = visibleCards.filter(({ suggestion }) =>
    String(suggestion.source ?? '').toLowerCase().includes('todoist') ||
      normalizeCardKind(suggestion.cardType) === 'task',
  )
  const todayScheduleCards = visibleCards.filter(({ suggestion }) => getExplicitCardKind(suggestion) === 'today_schedule')
  const lookaheadCards = visibleCards.filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'lookahead_schedule')
  const brownEventCards = visibleCards.filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'brown_event')
  const weather = weatherCards.map(({ suggestion, section }) => ({
    ...summarizePolishCard(suggestion, section),
    hourlyPointsRendered: getWeatherHourlyPoints(suggestion).length,
    notableDaysRendered: getWeatherNotableDays(suggestion).length,
    weatherNotableDaysCount: getWeatherNotableDays(suggestion).length,
  }))
  const health = healthCards.map(({ suggestion, section }) => {
    const trustDiagnostic = getHealthWorkoutTrustDiagnostic(suggestion)
    const workoutToday = getHealthWorkoutTodayValue(suggestion)
    const template = getNotificationTemplate(suggestion)

    if (!workoutToday && (template.visibleTags ?? []).includes('Workout Logged')) {
      warnings.push(`${template.title || suggestion.title} says Workout Logged without an explicit today workout.`)
    }

    return {
      ...summarizePolishCard(suggestion, section),
      rawWorkoutCountToday: trustDiagnostic.rawWorkoutCountToday,
      workoutTodayDerivedFromExplicitWorkout: trustDiagnostic.workoutTodayDerivedFromExplicitWorkout,
      workoutDatesLocal: trustDiagnostic.workoutDatesLocal,
      healthCollapsedWorkoutToday: workoutToday,
      healthExpandedWorkoutToday: workoutToday,
      collapsedWorkoutToday: workoutToday,
      expandedWorkoutToday: workoutToday,
      agrees: true,
      collapsedTitle: template.title,
      collapsedSubtitle: template.subtitle,
      collapsedTags: template.visibleTags,
    }
  })
  const applicationProgressRendering = applicationCards.map(({ suggestion, section }) => {
    const template = getRoutedNotificationTemplate(suggestion)
    const stage = getApplicationStageModel(suggestion)

    return {
      ...summarizePolishCard(suggestion, section),
      renderingType: 'stage',
      usesPercentProgress: false,
      status: stage.label,
      cue: stage.cue,
      visibleTags: template.visibleTags,
    }
  })
  const todoist = todoistCards.map(({ suggestion, section }) => {
    const template = getRoutedNotificationTemplate(suggestion)
    const visibleCategory = getVisibleCategoryFromTags(template.visibleTags ?? [])

    if (String(suggestion.source ?? '').toLowerCase().includes('todoist') && visibleCategory !== 'Task') {
      warnings.push(`${template.title || suggestion.title} renders as ${visibleCategory || 'unknown'} instead of Task.`)
    }

    return {
      ...summarizePolishCard(suggestion, section),
      visibleTags: template.visibleTags,
      visibleCategory,
    }
  })
  const lookahead = lookaheadCards.map(({ suggestion }) => {
    const diagnostic = getLookaheadPolishDiagnostic(suggestion)

    if (diagnostic.duplicateItems.length) {
      warnings.push(`${diagnostic.title} has duplicated Look Ahead items.`)
    }

    if (diagnostic.outsideNext7ItemsInNext7.length) {
      warnings.push(`${diagnostic.title} has outside-window items in Next 7 days.`)
    }

    return diagnostic
  })
  const hiddenPassedMealWindows = todayScheduleCards.map(({ suggestion, section }) => ({
    ...summarizePolishCard(suggestion, section),
    hiddenPassedMealWindowsCount: Number(suggestion.sourcePayload?.todayScheduleSummary?.hiddenPassedMealWindowsCount) || 0,
  }))
  const brownEventActionLabels = brownEventCards.map(({ suggestion, section }) => ({
    ...summarizePolishCard(suggestion, section),
    actionLabels: getCardSourceUrl(suggestion) ? ['Open event'] : [],
    genericSourceLinkHidden: true,
  }))

  return {
    status: warnings.length ? 'warning' : 'ok',
    generatedAt: new Date().toISOString(),
    cardsWithProgressBars,
    startFocusShown,
    startFocusHidden,
    weather,
    health,
    applicationProgressRendering,
    todoistVisibleCategory: todoist,
    hiddenPassedMealWindows,
    hiddenPassedMealWindowsCount: hiddenPassedMealWindows.reduce(
      (count, entry) => count + entry.hiddenPassedMealWindowsCount,
      0,
    ),
    brownEventActionLabels,
    lookaheadCleanup: lookahead,
    warnings,
  }
}

function getVisibleCardsFromGroups(groups) {
  return groups.flatMap((group) =>
    group.suggestions.map((suggestion) => ({
      suggestion,
      section: group.name,
      route: null,
    })),
  )
}

function getRoutedCardsForDiagnostic(routedEntries = []) {
  return routedEntries.map((entry) => ({
    suggestion: entry.suggestion,
    section: entry.route?.section ?? '',
    route: entry.route ?? null,
  }))
}

function getDiagnosticScheduleContext(cards) {
  return cards.find(({ suggestion }) => suggestion.sourcePayload?.scheduleContext)?.suggestion.sourcePayload?.scheduleContext ?? null
}

function getExamRawDate(suggestion) {
  return suggestion.sourcePayload?.dateOnly ||
    suggestion.sourcePayload?.date ||
    suggestion.dueDate ||
    getEvidenceValue(suggestion, 'Date') ||
    ''
}

function doExamCoverageKeysMatch(suggestion, exam) {
  const suggestionKeys = getSuggestionExamCoverageKeys(suggestion)
  const examKeys = new Set()
  addExamCoverageKeys(examKeys, exam)

  return [...suggestionKeys].some((key) => examKeys.has(key))
}

function getWeekForecastDayLabelForExam(suggestion, scheduleContext) {
  const dayEntries = [
    {
      label: 'Today',
      exams: Array.isArray(scheduleContext?.today?.exams) ? scheduleContext.today.exams : [],
    },
    ...(Array.isArray(scheduleContext?.lookahead?.days)
      ? scheduleContext.lookahead.days.map((day) => ({
          label: day.label || day.date || '',
          exams: Array.isArray(day.exams) ? day.exams : [],
        }))
      : []),
  ]

  for (const day of dayEntries) {
    if (day.exams.some((exam) => doExamCoverageKeysMatch(suggestion, exam))) {
      return day.label
    }
  }

  return ''
}

function getTodayScheduleExamInclusions(scheduleContext) {
  const todayKey = getLocalDateKey(new Date())

  return (Array.isArray(scheduleContext?.today?.exams) ? scheduleContext.today.exams : []).map((exam) => {
    const rawDate = exam.date || exam.dateOnly || exam.dueDate || ''
    const parsedLocalDate = getLocalDateKey(rawDate)

    return {
      title: cleanDisplayText(exam.title || exam.name || exam.exam),
      rawExamDate: rawDate,
      parsedLocalExamDate: parsedLocalDate,
      todayLocalDate: todayKey,
      isToday: parsedLocalDate === todayKey,
    }
  })
}

function getExamDateParsingSamples(cards, scheduleContext) {
  const todayKey = getLocalDateKey(new Date())
  const todayExams = Array.isArray(scheduleContext?.today?.exams) ? scheduleContext.today.exams : []

  return cards
    .filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'exam' && getCategoryTag(suggestion) === 'Exam')
    .map(({ suggestion, section, route }) => {
      const rawExamDate = getExamRawDate(suggestion)
      const parsedLocalExamDate = getLocalDateKey(rawExamDate)
      const includedInTodaySchedule = todayExams.some((exam) => doExamCoverageKeysMatch(suggestion, exam))

      return {
        ...summarizePolishCard(suggestion, section),
        rawExamDate,
        parsedLocalExamDate,
        todayLocalDate: todayKey,
        isToday: parsedLocalExamDate === todayKey,
        isTomorrow: isTomorrow(rawExamDate),
        includedInTodaySchedule,
        includedInWeekForecastDayLabel: getWeekForecastDayLabelForExam(suggestion, scheduleContext),
        routeSection: route?.section ?? section,
        routeReason: route?.reason ?? '',
      }
    })
}

function getRepeatedStatusFieldsRemovedCount(cards) {
  return cards.filter(({ suggestion }) => {
    const cardType = normalizeCardKind(suggestion.cardType)
    const hasStatusVisual = cardType === 'application'
      ? Boolean(getApplicationStageModel(suggestion))
      : Boolean(getProgressModel(suggestion))
    const statusKey = normalizeStatusKey(getPrimaryStatus(suggestion))

    if (!hasStatusVisual || !statusKey || !Array.isArray(suggestion.detailSections)) {
      return false
    }

    return suggestion.detailSections.some((section) => {
      const title = String(section?.title ?? '').trim()

      if (!/^(status|progress)$/i.test(title)) {
        return false
      }

      return (section.items ?? []).some((item) => normalizeStatusKey(item) === statusKey)
    })
  }).length
}

function getNonAiCardBugfixDiagnostic(groups, routedEntries = []) {
  const visibleCards = getVisibleCardsFromGroups(groups)
  const allCards = routedEntries.length ? getRoutedCardsForDiagnostic(routedEntries) : visibleCards
  const scheduleContext = getDiagnosticScheduleContext(allCards)
  const warnings = []
  const assignmentDueTimeSamples = allCards
    .filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'assignment')
    .map(({ suggestion, section, route }) => {
      const timing = getAssignmentTimingPayload(suggestion)
      const template = getRoutedNotificationTemplate(suggestion)
      const assignmentEstimateDiagnostic = getAssignmentEstimateDiagnosticEntry(suggestion)
      const todayScheduleItem = (scheduleContext?.today?.deadlines ?? []).find((deadline) =>
        deadline.type === 'assignment' && cleanDisplayText(deadline.title) === cleanDisplayTitle(suggestion),
      ) ?? null
      const lookAheadDay = (scheduleContext?.lookahead?.days ?? []).find((day) =>
        (day.assignmentsDue ?? []).some((assignment) => cleanDisplayText(assignment.title) === cleanDisplayTitle(suggestion)),
      ) ?? null
      const todayScheduleIncluded = (scheduleContext?.today?.deadlines ?? []).some((deadline) =>
        deadline.type === 'assignment' && cleanDisplayText(deadline.title) === cleanDisplayTitle(suggestion),
      )

      return {
        ...summarizePolishCard(suggestion, section),
        title: cleanDisplayTitle(suggestion),
        rawDueDate: timing?.rawDueDate ?? '',
        rawDueTime: timing?.rawDueTime ?? '',
        actualDueDateLocal: timing?.actualDueDateLocal ?? '',
        actualDueDateTimeLocal: timing?.actualDueDateTimeLocal ?? '',
        hasDueTime: Boolean(timing?.hasDueTime),
        practicalDueDate: timing?.practicalDueDate ?? '',
        practicalDueDateReason: timing?.practicalDueDateReason ?? '',
        currentLocalDateTime: scheduleContext?.debug?.scheduleDurationDiagnostic?.currentLocalTime ?? '',
        isDueOnPracticalToday: Boolean(timing?.isDueOnPracticalToday),
        isDueOnPracticalTomorrow: Boolean(timing?.isDueOnPracticalTomorrow),
        isOverdue: Boolean(timing?.isOverdue),
        dueLabel: timing?.dueLabel ?? '',
        todayScheduleIncluded,
        lookAheadDayBucket: timing?.lookAheadDayBucket ?? '',
        rawSheetRow: suggestion.sourcePayload?.assignmentDeadlineTrace?.rawSheetRow ?? null,
        parsedAssignment: suggestion.sourcePayload?.assignmentDeadlineTrace?.parsedAssignment ?? null,
        normalizedAssignment: suggestion.sourcePayload?.assignmentDeadlineTrace?.normalizedAssignment ?? null,
        combinedContext: {
          assignmentTitle: cleanDisplayTitle(suggestion),
          dueFieldsPresent: {
            dueDate: suggestion.sourcePayload?.rawDueDate ?? suggestion.dueDate ?? '',
            dueTime: suggestion.sourcePayload?.rawDueTime ?? '',
            actualDueDateTimeLocal: suggestion.sourcePayload?.actualDueDateTimeLocal ?? '',
            practicalDueDate: suggestion.sourcePayload?.practicalDueDate ?? '',
          },
          todayScheduleIncluded,
          reasonIncludedOrExcluded: todayScheduleIncluded
            ? `Included via scheduleContext.today.deadlines using ${todayScheduleItem?.timing || timing?.dueLabel || 'assignment timing'}.`
            : 'Excluded because scheduleContext.today.deadlines did not include this assignment.',
        },
        routedCard: {
          cardId: String(suggestion.id ?? ''),
          title: template.title || cleanDisplayTitle(suggestion),
          subtitle: template.subtitle || '',
          dateLabel: formatDueDate(suggestion.dueDate) || '',
          dueLabel: timing?.dueLabel ?? '',
          section: route?.section ?? section,
          tags: template.visibleTags ?? [],
          sortDate: suggestion.dueDate ?? '',
          bucketDate: timing?.lookAheadDayBucket ?? '',
          displayDateFields: {
            suggestionDueDate: suggestion.dueDate ?? '',
            sourcePayloadActualDueDateTimeLocal: suggestion.sourcePayload?.actualDueDateTimeLocal ?? '',
            sourcePayloadPracticalDueDate: suggestion.sourcePayload?.practicalDueDate ?? '',
          },
        },
        renderedTemplate: {
          finalCollapsedTitle: template.title || cleanDisplayTitle(suggestion),
          finalCollapsedSubtitle: template.subtitle || '',
          finalExpandedDueDateLines: (makeExpandedSections(template) ?? [])
            .flatMap((detailSection) => detailSection.items ?? [])
            .filter((item) => /\b(due|date|midnight|morning|tonight)\b/i.test(String(item))),
          sourceFieldUsedForSubtitle: 'suggestion.sourcePayload.dueLabel',
          sourceFieldUsedForSectionOrTag: 'getStatusTag(suggestion) + template.visibleTags',
        },
        lookAhead: {
          bucketLabel: lookAheadDay?.label ?? '',
          bucketDate: lookAheadDay?.date ?? '',
          sourceFieldUsedForBucket: 'assignment.lookAheadDayOffset -> scheduleContext.lookahead.days.assignmentsDue',
        },
        todaySchedule: {
          includedInAlsoToday: todayScheduleIncluded,
          sourceFieldUsedForInclusion: 'scheduleContext.today.deadlines',
          displayedText: todayScheduleItem ? `${todayScheduleItem.title} ${todayScheduleItem.timing}` : '',
        },
        assignmentEstimateDiagnostic,
      }
    })
  const assignmentEstimateDiagnostic = assignmentDueTimeSamples.map(
    (entry) => entry.assignmentEstimateDiagnostic,
  )
  const examDateParsingSamples = getExamDateParsingSamples(allCards, scheduleContext)
  const todayScheduleExamInclusions = getTodayScheduleExamInclusions(scheduleContext)
  const todoistVisibleCategoryLabels = visibleCards
    .filter(({ suggestion }) =>
      String(suggestion.source ?? '').toLowerCase().includes('todoist') ||
        normalizeCardKind(suggestion.cardType) === 'task',
    )
    .map(({ suggestion, section }) => {
      const template = getRoutedNotificationTemplate(suggestion)
      const visibleCategory = getVisibleCategoryFromTags(template.visibleTags ?? [])

      if (String(suggestion.source ?? '').toLowerCase().includes('todoist') && visibleCategory !== 'Task') {
        warnings.push(`${template.title || suggestion.title} renders as ${visibleCategory || 'unknown'} instead of Task.`)
      }

      return {
        ...summarizePolishCard(suggestion, section),
        source: suggestion.source,
        visibleTags: template.visibleTags,
        visibleCategory,
      }
    })
  const health = visibleCards
    .filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'health')
    .map(({ suggestion, section }) => {
      const trustDiagnostic = getHealthWorkoutTrustDiagnostic(suggestion)
      const template = getRoutedNotificationTemplate(suggestion)
      const workoutToday = getHealthWorkoutTodayValue(suggestion)
      const enoughTimeForWorkout = Boolean(suggestion.sourcePayload?.workoutPlanning?.enoughTimeForWorkout)

      if (!workoutToday && (template.visibleTags ?? []).includes('Workout Logged')) {
        warnings.push(`${template.title || suggestion.title} says Workout Logged without an explicit today workout.`)
      }

      return {
        ...summarizePolishCard(suggestion, section),
        explicitWorkoutCountToday: trustDiagnostic.rawWorkoutCountToday,
        workoutDatesLocal: trustDiagnostic.workoutDatesLocal,
        workoutToday,
        enoughTimeForWorkout,
        healthCollapsedTitle: template.title,
        healthCollapsedSubtitle: template.subtitle,
        healthCollapsedTags: template.visibleTags,
        healthExpandedTrainingStatus: workoutToday ? 'Workout logged today.' : 'No workout logged today.',
      }
    })
  const applicationRendering = visibleCards
    .filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'application')
    .map(({ suggestion, section }) => {
      const stage = getApplicationStageModel(suggestion)
      const progress = getProgressModel(suggestion)

      if (progress) {
        warnings.push(`${suggestion.title} is using percent progress for an application.`)
      }

      return {
        ...summarizePolishCard(suggestion, section),
        renderingType: 'stage',
        usesPercentProgress: Boolean(progress),
        stageLabel: stage.label,
        stageCue: stage.cue,
      }
    })
  const examTopicMatches = allCards
    .filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'exam')
    .map(({ suggestion, section }) => ({
      ...summarizePolishCard(suggestion, section),
      ...(suggestion.sourcePayload?.topicDiagnostics ?? {
        examTitle: cleanDisplayTitle(suggestion),
        rawTopicsValue: '',
        parsedTopicNames: [],
        matchedTopicCount: 0,
        unmatchedTopicNames: [],
        renderedTopicCount: 0,
      }),
    }))
  const standaloneTopicCards = visibleCards
    .filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'topic')
    .map(({ suggestion, section }) => {
      const progress = getProgressModel(suggestion)
      const template = getRoutedNotificationTemplate(suggestion)
      const visibleCategory = getVisibleCategoryFromTags(template.visibleTags ?? [])

      return {
        ...summarizePolishCard(suggestion, section),
        title: cleanDisplayTitle(suggestion),
        cardType: normalizeCardKind(suggestion.cardType),
        visibleCategory,
        rawStatus: cleanDisplayText(suggestion.sourcePayload?.status || getPrimaryStatus(suggestion)),
        rawMasteryOrUnderstanding: cleanDisplayText(suggestion.sourcePayload?.rawMasteryOrUnderstanding || suggestion.sourcePayload?.level || getEvidenceValue(suggestion, 'Understanding')),
        masteryPercent: Number.isFinite(Number(progress?.value)) ? Number(progress.value) : null,
        progressBarMeaning: progress?.meaning ?? 'status',
        progressBarLabel: progress?.shortLabel || progress?.label || '',
        renderedAsAssignment: normalizeCardKind(suggestion.cardType) === 'assignment' || visibleCategory === 'Assignment',
      }
    })
  const weatherCards = visibleCards.filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'weather')
  const weather = weatherCards.map(({ suggestion, section }) => {
    const hourlyPoints = getWeatherHourlyPoints(suggestion)
    const orderValid = areWeatherPointsChronological(hourlyPoints)

    if (!orderValid) {
      warnings.push(`${suggestion.title} has hourly weather points out of order.`)
    }

    return {
      ...summarizePolishCard(suggestion, section),
      hourlyOrderValid: orderValid,
      hourlyPointsRendered: hourlyPoints.length,
      notableDaysRendered: getWeatherNotableDays(suggestion).length,
    }
  })
  const brownEventActionLabels = visibleCards
    .filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'brown_event')
    .map(({ suggestion, section }) => ({
      ...summarizePolishCard(suggestion, section),
      actionLabels: ['Open event'],
      genericSourceLabelShown: false,
    }))
  const passedMealWindowsHiddenCount = visibleCards
    .filter(({ suggestion }) => getExplicitCardKind(suggestion) === 'today_schedule')
    .reduce((count, { suggestion }) =>
      count + (Number(suggestion.sourcePayload?.todayScheduleSummary?.hiddenPassedMealWindowsCount) || 0),
    0)
  const startFocusShownCards = visibleCards
    .filter(({ suggestion }) => canStartFocusFromCard(suggestion))
    .map(({ suggestion, section }) => summarizePolishCard(suggestion, section))

  for (const exam of examDateParsingSamples) {
    if (exam.includedInTodaySchedule && !exam.isToday) {
      warnings.push(`${exam.title} is included in TodaySchedule but parsed as ${exam.parsedLocalExamDate || 'invalid date'}.`)
    }
  }

  for (const exam of todayScheduleExamInclusions) {
    if (!exam.isToday) {
      warnings.push(`TodaySchedule includes ${exam.title || 'an exam'} outside today's local date.`)
    }
  }

  for (const topic of standaloneTopicCards) {
    if (topic.progressBarMeaning !== 'mastery') {
      warnings.push(`${topic.title || 'Topic'} is not using mastery for its progress bar.`)
    }

    if (topic.renderedAsAssignment) {
      warnings.push(`${topic.title || 'Topic'} is rendering as Assignment.`)
    }
  }

  for (const entry of assignmentEstimateDiagnostic) {
    if (entry.mislabeledAsTasks) {
      warnings.push(`${entry.title || 'Assignment'} still renders estimate as tasks.`)
    }
  }

  return {
    status: warnings.length ? 'warning' : 'ok',
    generatedAt: new Date().toISOString(),
    todayLocalDate: getLocalDateKey(new Date()),
    assignmentDueTimeSamples,
    midnightEdgeCaseLabel: assignmentDueTimeSamples.find((entry) => /midnight tonight/i.test(entry.dueLabel))?.dueLabel ?? '',
    todayScheduleAssignmentInclusions: assignmentDueTimeSamples
      .filter((entry) => entry.todayScheduleIncluded)
      .map((entry) => ({ title: entry.title, dueLabel: entry.dueLabel, lookAheadDayBucket: entry.lookAheadDayBucket })),
    assignmentEstimateDiagnostic,
    examDateParsingSamples,
    todayScheduleExamInclusions,
    todoistVisibleCategoryLabels,
    whoop: health,
    applicationRendering,
    repeatedStatusFieldsRemovedCount: getRepeatedStatusFieldsRemovedCount(visibleCards),
    examTopicMatches,
    topicCardCount: standaloneTopicCards.length,
    topicMasteryMapping: standaloneTopicCards.map((entry) => ({
      title: entry.title,
      rawMasteryOrUnderstanding: entry.rawMasteryOrUnderstanding,
      masteryPercent: entry.masteryPercent,
      progressBarMeaning: entry.progressBarMeaning,
    })),
    standaloneTopicCards,
    renderedAsAssignmentCount: standaloneTopicCards.filter((entry) => entry.renderedAsAssignment).length,
    passedMealWindowsHiddenCount,
    weather,
    brownEventActionLabels,
    startFocusShownCards,
    warnings,
  }
}

function getNonAiPolishDiagnostic(groups, routedEntries = []) {
  const visibleCards = getVisibleCardsFromGroups(groups)
  const allCards = routedEntries.length ? getRoutedCardsForDiagnostic(routedEntries) : visibleCards
  const scheduleContext = getDiagnosticScheduleContext(allCards)
  const warnings = []
  const iconResolution = visibleCards.map(({ suggestion, section }) => {
    const diagnostic = getSuggestionIconDiagnostic(suggestion)

    return {
      ...summarizePolishCard(suggestion, section),
      category: suggestion.category ?? '',
      resolvedIconName: diagnostic.resolvedIconName,
      usedFallbackIcon: diagnostic.usedFallbackIcon,
    }
  })
  const fallbackIconCards = iconResolution.filter((entry) => entry.usedFallbackIcon)
  const weather = visibleCards
    .filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'weather')
    .map(({ suggestion, section }) => {
      const weatherDiagnostic = suggestion.sourcePayload?.weatherDiagnostic ?? {}
      const hourlyPoints = getWeatherHourlyPoints(suggestion)
      const fullDayPoints = getWeatherFullDayPoints(suggestion)
      const hourlyChronological = areWeatherPointsChronological(hourlyPoints)
      const dailyRendered = getWeatherNotableDays(suggestion)
      const daily = suggestion.sourcePayload?.daily ?? suggestion.sourcePayload?.weather?.daily ?? []
      const template = getRoutedNotificationTemplate(suggestion)
      const chartTemperatures = fullDayPoints.map((point) => Number(point.temperature)).filter(Number.isFinite)
      const rawChartMin = chartTemperatures.length ? Math.min(...chartTemperatures) : null
      const rawChartMax = chartTemperatures.length ? Math.max(...chartTemperatures) : null
      let chartMin = rawChartMin === null ? null : Math.floor(rawChartMin - 2)
      let chartMax = rawChartMax === null ? null : Math.ceil(rawChartMax + 2)
      if (chartMin !== null && chartMax !== null && chartMax - chartMin < 8) {
        const midpoint = (chartMin + chartMax) / 2
        chartMin = Math.floor(midpoint - 4)
        chartMax = Math.ceil(midpoint + 4)
      }
      const dailyRenderedDates = (dailyRendered.length ? dailyRendered : (Array.isArray(daily) ? daily : []).slice(0, 2))
        .slice(0, 4)
        .map((day) => day.date || day.label || '')
      const rainLikelyDays = (Array.isArray(daily) ? daily : [])
        .filter((day) => Number(getWeatherPrecipitationChance(day)) >= 50)
        .map((day) => day.date || day.label || '')
      const rainPossibleDays = (Array.isArray(daily) ? daily : [])
        .filter((day) => {
          const chance = Number(getWeatherPrecipitationChance(day))
          return Number.isFinite(chance) && chance >= 25 && chance < 50
        })
        .map((day) => day.date || day.label || '')

      if (!hourlyChronological || weatherDiagnostic.hourlyChronological === false) {
        warnings.push(`${suggestion.title} has non-chronological weather hourly points.`)
      }

      return {
        ...summarizePolishCard(suggestion, section),
        provider: weatherDiagnostic.provider ?? weatherDiagnostic.source ?? 'Open-Meteo',
        source: weatherDiagnostic.source ?? 'Open-Meteo',
        location: weatherDiagnostic.location ?? suggestion.sourcePayload?.weather?.location ?? '',
        snapshotGeneratedAt: weatherDiagnostic.snapshotGeneratedAt ?? suggestion.sourcePayload?.weather?.updatedAt ?? '',
        cacheHit: Boolean(weatherDiagnostic.cacheHit),
        cacheAgeMinutes: weatherDiagnostic.cacheAgeMinutes ?? null,
        currentLocalTime: weatherDiagnostic.currentLocalTime ?? '',
        currentCondition: weatherDiagnostic.currentCondition ?? suggestion.sourcePayload?.current?.condition ?? '',
        currentTemp: weatherDiagnostic.currentTemp ?? suggestion.sourcePayload?.current?.temperature ?? null,
        hourlySampleFirst12: weatherDiagnostic.hourlySampleFirst12 ?? [],
        hourlyCount: weatherDiagnostic.hourlyCount ?? (suggestion.sourcePayload?.hourly?.length ?? 0),
        first6HourlyTimestampsLocal: weatherDiagnostic.first6HourlyTimestampsLocal ?? hourlyPoints.slice(0, 6).map((entry) => entry.timeLocal || entry.time || ''),
        hourlyChronological: weatherDiagnostic.hourlyChronological !== false && hourlyChronological,
        dailySampleNext7: weatherDiagnostic.dailySampleNext7 ?? [],
        dailyCount: weatherDiagnostic.dailyCount ?? (suggestion.sourcePayload?.daily?.length ?? 0),
        notableWeatherReasons: weatherDiagnostic.notableWeatherReasons ?? [],
        fieldMapping: weatherDiagnostic.fieldMapping ?? {},
        staleWeatherWarning: Boolean(weatherDiagnostic.staleWeatherWarning),
        weatherLocationDiagnostic: weatherDiagnostic.weatherLocationDiagnostic ?? suggestion.sourcePayload?.weather?.diagnostics?.weatherLocationDiagnostic ?? null,
        hourlyRenderedTimes: hourlyPoints.slice(0, 6).map((entry) => entry.timeLocal || entry.time || ''),
        widgetFieldsRendered: ['title', 'location', 'icon', 'currentTemp', 'condition', 'high', 'low'],
        collapsedTitle: template.title,
        collapsedSubtitle: template.subtitle,
        expandedSectionsRendered: ['Current summary', "Today's temperature graph", 'Upcoming weather', 'Impact sentence'],
        fullDayChartPointCount: fullDayPoints.length,
        fullDayChartStartLocal: fullDayPoints[0]?.time || '',
        fullDayChartEndLocal: fullDayPoints.at(-1)?.time || '',
        chartUsesFullWidth: fullDayPoints.length >= 2,
        chartXAxisLabel: 'time',
        chartYAxisLabel: 'temp',
        chartYDomain: chartMin !== null && chartMax !== null ? [chartMin, chartMax] : [],
        hourlyCrumbsRendered: false,
        dailyRenderedDates,
        notableDaysRendered: dailyRendered.length,
        weatherImpactText: Number(suggestion.sourcePayload?.current?.high ?? suggestion.sourcePayload?.weather?.current?.high) >= 90
          ? 'Hot today; keep outdoor blocks short.'
          : cleanDisplayText(suggestion.sourcePayload?.scheduleImpactSummary || getEvidenceValue(suggestion, 'Schedule impact')) || 'No major weather issues coming up.',
        rainLikelyDays,
        rainPossibleDays,
        visualVariantName: 'full-day-temperature-chart-v1',
        unicodeEscapingDetected: /\\u00b0|&deg;|Â°/.test(JSON.stringify(suggestion)),
      }
    })
  const scheduleDebug = scheduleContext?.debug ?? {}
  const scheduleDurationDiagnostic = scheduleDebug.scheduleDurationDiagnostic ?? {
    localToday: scheduleContext?.today?.date ?? '',
    currentLocalTime: '',
    sleepCutoffLocal: scheduleContext?.today?.sleepTimeLocal ?? '',
    rawCalendarEventsCount: scheduleDebug.calendarEventsTodayCount ?? 0,
    normalizedCalendarEvents: scheduleDebug.scheduleEventDurations ?? [],
    busyIntervalsBeforeMerge: scheduleDebug.busyIntervalsBeforeMerge ?? [],
    busyIntervalsAfterMerge: scheduleDebug.busyIntervalsAfterMerge ?? [],
    generatedUsableBlocks: scheduleDebug.generatedUsableBlocks ?? [],
    blocksRejectedForOverlap: scheduleDebug.blocksRejectedForOverlap ?? scheduleDebug.blocksExcludedBecauseOverlapEvent ?? 0,
    focusBlockSelected: null,
    scheduleSummaryText: '',
  }
  const calendarRuntimeDiagnostic = scheduleDebug.calendarRuntimeDiagnostic ?? scheduleDurationDiagnostic.calendarRuntimeDiagnostic ?? null
  const calendarEventDisplayDiagnostic =
    scheduleDebug.calendarEventDisplayDiagnostic ??
    scheduleDurationDiagnostic.calendarEventDisplayDiagnostic ??
    scheduleDurationDiagnostic.normalizedCalendarEvents ??
    []
  const scheduleBlockDiagnostic = scheduleDebug.scheduleBlockDiagnostic ?? {
    busyIntervals: scheduleDurationDiagnostic.busyIntervalsAfterMerge ?? [],
    usableBlocks: scheduleDurationDiagnostic.generatedUsableBlocks ?? [],
    overlapCount: (scheduleDurationDiagnostic.generatedUsableBlocks ?? [])
      .filter((block) => block.overlapsBusyInterval).length,
    focusBlockSelected: scheduleDurationDiagnostic.focusBlockSelected ?? null,
  }
  const examTopicVisuals = allCards
    .filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'exam')
    .map(({ suggestion, section }) => {
      const topicMatches = Array.isArray(suggestion.sourcePayload?.topicMatches)
        ? suggestion.sourcePayload.topicMatches
        : []
      const renderedTopicVisuals = topicMatches.slice(0, 4).length
      const missingTopicDetails = topicMatches.filter((topic) => topic.matched === false).length

      return {
        ...summarizePolishCard(suggestion, section),
        examTitle: cleanDisplayTitle(suggestion),
        matchedTopics: topicMatches.filter((topic) => topic.matched !== false).map((topic) => topic.title || topic.name).filter(Boolean),
        renderedTopicVisuals,
        missingTopicDetails,
      }
    })
  const whoop = visibleCards
    .filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'health')
    .map(({ suggestion, section }) => {
      const diagnostic = suggestion.sourcePayload?.healthDiagnostic ?? {}
      const trustDiagnostic = getHealthWorkoutTrustDiagnostic(suggestion)
      const template = getRoutedNotificationTemplate(suggestion)

      return {
        ...summarizePolishCard(suggestion, section),
        workoutToday: diagnostic.workoutToday ?? getHealthWorkoutTodayValue(suggestion),
        explicitWorkoutCountToday: diagnostic.explicitWorkoutCountToday ?? trustDiagnostic.rawWorkoutCountToday,
        recoveryBand: diagnostic.recoveryBand ?? suggestion.sourcePayload?.recovery?.statusLabel ?? '',
        strainBand: diagnostic.strainBand ?? suggestion.sourcePayload?.strain?.statusLabel ?? '',
        sleepIncluded: Boolean(diagnostic.sleepIncluded),
        latestWorkoutIncluded: Boolean(diagnostic.latestWorkoutIncluded),
        renderedHealthSections: diagnostic.renderedHealthSections ?? [],
        collapsedTitle: template.title,
        collapsedSubtitle: template.subtitle,
      }
    })
  const waitingCards = visibleCards
    .filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'task' && /^Waiting/i.test(String(suggestion.title ?? '')))
    .map(({ suggestion, section }) => {
      const template = getRoutedNotificationTemplate(suggestion)

      if (/^Some items/i.test(template.subtitle)) {
        warnings.push(`${template.title} still has vague waiting copy.`)
      }

      return {
        ...summarizePolishCard(suggestion, section),
        waitingSubtitle: template.subtitle,
        waitingCount: suggestion.sourcePayload?.waitingCount ?? null,
        datedFollowUpCount: suggestion.sourcePayload?.datedFollowUpCount ?? null,
        oldestWaitingAgeDays: suggestion.sourcePayload?.oldestWaitingAgeDays ?? null,
      }
    })
  const todoistInboxProjectHiddenCount = visibleCards
    .filter(({ suggestion }) => String(suggestion.source ?? '').toLowerCase().includes('todoist'))
    .reduce((count, { suggestion }) => count + (Number(suggestion.sourcePayload?.inboxProjectHiddenCount ?? suggestion.sourcePayload?.inboxProjectHidden) || 0), 0)
  const topicCards = visibleCards
    .filter(({ suggestion }) => normalizeCardKind(suggestion.cardType) === 'topic')
    .map(({ suggestion, section }) => {
      const template = getRoutedNotificationTemplate(suggestion)

      return {
        ...summarizePolishCard(suggestion, section),
        visibleTags: template.visibleTags,
        level: suggestion.sourcePayload?.level ?? '',
        linkedToUpcomingExam: Boolean(suggestion.sourcePayload?.linkedToUpcomingExam),
        actionableTopic: Boolean(suggestion.sourcePayload?.actionableTopic),
      }
    })
  const topicCardsBySection = topicCards.reduce((counts, card) => {
    counts[card.section] = (counts[card.section] ?? 0) + 1
    return counts
  }, {})
  const startFocusShownCards = visibleCards
    .filter(({ suggestion }) => canStartFocusFromCard(suggestion))
    .map(({ suggestion, section }) => summarizePolishCard(suggestion, section))

  if (fallbackIconCards.length) {
    warnings.push(`${fallbackIconCards.length} cards are using fallback icons.`)
  }

  return {
    status: warnings.length ? 'warning' : 'ok',
    generatedAt: new Date().toISOString(),
    weather,
    weatherProbabilityDiagnostic: weather.map((entry) => ({
      provider: entry.provider ?? entry.source ?? 'Open-Meteo',
      location: entry.location,
      snapshotGeneratedAt: entry.snapshotGeneratedAt,
      cacheHit: entry.cacheHit,
      cacheAgeMinutes: entry.cacheAgeMinutes,
      currentLocalTime: entry.currentLocalTime,
      currentCondition: entry.currentCondition,
      currentTemp: entry.currentTemp,
      hourlySampleFirst12: entry.hourlySampleFirst12,
      dailySampleNext7: entry.dailySampleNext7,
      fieldMapping: entry.fieldMapping,
      staleWeatherWarning: entry.staleWeatherWarning,
    })),
    weatherLocationDiagnostic: weather.map((entry) => entry.weatherLocationDiagnostic).filter(Boolean),
    weatherDataDiagnostic: weather.map((entry) => ({
      latitude: entry.weatherLocationDiagnostic?.latitude ?? null,
      longitude: entry.weatherLocationDiagnostic?.longitude ?? null,
      timezone: entry.weatherLocationDiagnostic?.timezone ?? '',
      cacheHit: entry.cacheHit,
      cacheAgeMinutes: entry.cacheAgeMinutes,
      currentTemp: entry.currentTemp,
      currentCondition: entry.currentCondition,
      dailyHighLow: entry.dailySampleNext7?.map((day) => ({
        date: day.localDate ?? day.dateLocal ?? '',
        high: day.high ?? null,
        low: day.low ?? null,
      })) ?? [],
      activeHoursRainProbabilities: entry.dailySampleNext7?.map((day) => ({
        date: day.localDate ?? day.dateLocal ?? '',
        activeHoursProbability: day.maxHourlyProbabilityActiveHours ?? day.displayedProbability ?? day.displayedPrecipProbability ?? null,
      })) ?? [],
      displayedRainLabels: entry.dailySampleNext7?.map((day) => ({
        date: day.localDate ?? day.dateLocal ?? '',
        label: day.displayedRainLabel ?? '',
      })) ?? [],
    })),
    weatherRenderDiagnostic: weather.map((entry) => ({
      widgetFieldsRendered: entry.widgetFieldsRendered,
      collapsedTitle: entry.collapsedTitle,
      collapsedSubtitle: entry.collapsedSubtitle,
      expandedSectionsRendered: entry.expandedSectionsRendered,
      hourlyChronological: entry.hourlyChronological,
      hourlyRenderedTimes: entry.hourlyRenderedTimes,
      dailyRenderedDates: entry.dailyRenderedDates,
      notableDaysRendered: entry.notableDaysRendered,
      fullDayChartPointCount: entry.fullDayChartPointCount,
      fullDayChartStartLocal: entry.fullDayChartStartLocal,
      fullDayChartEndLocal: entry.fullDayChartEndLocal,
      chartUsesFullWidth: entry.chartUsesFullWidth,
      chartXAxisLabel: entry.chartXAxisLabel,
      chartYAxisLabel: entry.chartYAxisLabel,
      chartYDomain: entry.chartYDomain,
      hourlyCrumbsRendered: entry.hourlyCrumbsRendered,
      outlierDaysRendered: entry.dailyRenderedDates,
      weatherImpactText: entry.weatherImpactText,
      rainLikelyDays: entry.rainLikelyDays,
      rainPossibleDays: entry.rainPossibleDays,
      visualVariantName: entry.visualVariantName,
      unicodeEscapingDetected: entry.unicodeEscapingDetected,
    })),
    iconResolution,
    iconFallbackCount: fallbackIconCards.length,
    cardsUsingFallbackIcon: fallbackIconCards,
    scheduleDurationDiagnostic,
    calendarRuntimeDiagnostic,
    calendarEventDisplayDiagnostic,
    scheduleBlockDiagnostic,
    examTopicVisuals,
    whoop,
    waitingCards,
    todoistInboxProjectHiddenCount,
    topicStandaloneCardsCount: topicCards.length,
    topicCardsBySection,
    topicCards,
    startFocusShownCardIds: startFocusShownCards.map((card) => card.id),
    startFocusShownCards,
    warnings,
  }
}

function maybeLogRenderedNotificationsDiagnostic(diagnostic) {
  if (!import.meta.env?.DEV || typeof window === 'undefined') {
    return
  }

  const diagnosticWithDom = {
    ...diagnostic,
    domMounted: getDomMountedNotificationSections(),
  }
  const diagnosticKey = JSON.stringify({
    status: diagnosticWithDom.status,
    routed: sourceGroupOrder.map((sectionName) =>
      (diagnosticWithDom.routed[sectionName] ?? []).map((entry) => entry.id),
    ),
    rendered: sourceGroupOrder.map((sectionName) =>
      (diagnosticWithDom.rendered[sectionName] ?? []).map((entry) => entry.id),
    ),
    hiddenRendered: diagnosticWithDom.hiddenRendered.map((entry) => entry.id),
    missingFromUi: diagnosticWithDom.missingFromUi.map((entry) => entry.id),
    orderMismatches: diagnosticWithDom.orderMismatches.map((entry) => entry.section),
    duplicateCards: diagnosticWithDom.duplicateCards.map((entry) => entry.id),
  })

  window.__NORTHLINE_RENDERED_NOTIFICATIONS_DIAGNOSTIC__ = diagnosticWithDom

  if (diagnosticKey === lastRenderedNotificationsDiagnosticKey) {
    return
  }

  lastRenderedNotificationsDiagnosticKey = diagnosticKey
  console.debug('Northline Rendered Notifications Diagnostic', diagnosticWithDom)
}

function maybeLogUiCardPolishDiagnostic(diagnostic) {
  if (!import.meta.env?.DEV || typeof window === 'undefined' || !diagnostic) {
    return
  }

  window.__NORTHLINE_UI_CARD_POLISH_DIAGNOSTIC__ = diagnostic

  const diagnosticKey = JSON.stringify({
    status: diagnostic.status,
    progress: diagnostic.cardsWithProgressBars.map((entry) => entry.id),
    startFocusShown: diagnostic.startFocusShown.map((entry) => entry.id),
    weather: diagnostic.weather.map((entry) => [entry.id, entry.hourlyPointsRendered, entry.notableDaysRendered]),
    health: diagnostic.health.map((entry) => [entry.id, entry.collapsedWorkoutToday, entry.expandedWorkoutToday]),
    todoist: diagnostic.todoistVisibleCategory.map((entry) => [entry.id, entry.visibleCategory]),
    warnings: diagnostic.warnings,
  })

  if (diagnosticKey === lastUiCardPolishDiagnosticKey) {
    return
  }

  lastUiCardPolishDiagnosticKey = diagnosticKey
  console.debug('Northline UI/Card Polish Diagnostic', diagnostic)
}

function maybeLogNonAiCardBugfixDiagnostic(diagnostic) {
  if (!import.meta.env?.DEV || typeof window === 'undefined' || !diagnostic) {
    return
  }

  window.__NORTHLINE_NON_AI_CARD_BUGFIX_DIAGNOSTIC__ = diagnostic
  window.__NORTHLINE_NON_AI_NOTIFICATION_CLEANUP_DIAGNOSTIC__ = diagnostic

  const diagnosticKey = JSON.stringify({
    status: diagnostic.status,
    assignments: diagnostic.assignmentDueTimeSamples.map((entry) => [
      entry.id,
      entry.dueLabel,
      entry.todayScheduleIncluded,
      entry.lookAheadDayBucket,
    ]),
    assignmentEstimates: diagnostic.assignmentEstimateDiagnostic.map((entry) => [
      entry.title,
      entry.normalizedEstimatedHours,
      entry.subtitleEstimateText,
      entry.detailEstimateText,
      entry.mislabeledAsTasks,
    ]),
    exams: diagnostic.examDateParsingSamples.map((entry) => [
      entry.id,
      entry.parsedLocalExamDate,
      entry.includedInTodaySchedule,
      entry.includedInWeekForecastDayLabel,
    ]),
    todoist: diagnostic.todoistVisibleCategoryLabels.map((entry) => [entry.id, entry.visibleCategory]),
    whoop: diagnostic.whoop.map((entry) => [
      entry.id,
      entry.explicitWorkoutCountToday,
      entry.workoutToday,
      entry.enoughTimeForWorkout,
      entry.healthCollapsedTitle,
    ]),
    topics: diagnostic.examTopicMatches.map((entry) => [
      entry.id,
      entry.matchedTopicCount,
      entry.renderedTopicCount,
    ]),
    standaloneTopics: diagnostic.standaloneTopicCards.map((entry) => [
      entry.id,
      entry.masteryPercent,
      entry.progressBarMeaning,
      entry.renderedAsAssignment,
    ]),
    passedMealWindowsHiddenCount: diagnostic.passedMealWindowsHiddenCount,
    warnings: diagnostic.warnings,
  })

  if (diagnosticKey === lastNonAiCardBugfixDiagnosticKey) {
    return
  }

  lastNonAiCardBugfixDiagnosticKey = diagnosticKey
  console.debug('Northline Non-AI Notification Cleanup Diagnostic', diagnostic)
}

function maybeLogNonAiPolishDiagnostic(diagnostic) {
  if (!import.meta.env?.DEV || typeof window === 'undefined' || !diagnostic) {
    return
  }

  window.__NORTHLINE_NON_AI_POLISH_DIAGNOSTIC__ = diagnostic

  const diagnosticKey = JSON.stringify({
    status: diagnostic.status,
    weather: diagnostic.weather.map((entry) => [entry.id, entry.hourlyChronological, entry.notableWeatherReasons]),
    iconFallbackCount: diagnostic.iconFallbackCount,
    schedule: [
      diagnostic.scheduleDurationDiagnostic.eventDurations?.length,
      diagnostic.scheduleDurationDiagnostic.generatedUsableBlocks?.length,
      diagnostic.scheduleDurationDiagnostic.blocksExcludedBecauseOverlapEvent,
    ],
    topics: diagnostic.examTopicVisuals.map((entry) => [entry.id, entry.renderedTopicVisuals, entry.missingTopicDetails]),
    whoop: diagnostic.whoop.map((entry) => [entry.id, entry.workoutToday, entry.renderedHealthSections]),
    waiting: diagnostic.waitingCards.map((entry) => [entry.id, entry.waitingSubtitle]),
    topicCardsBySection: diagnostic.topicCardsBySection,
    startFocusShownCardIds: diagnostic.startFocusShownCardIds,
    warnings: diagnostic.warnings,
  })

  if (diagnosticKey === lastNonAiPolishDiagnosticKey) {
    return
  }

  lastNonAiPolishDiagnosticKey = diagnosticKey
  console.debug('Northline Non-AI Polish Diagnostic', diagnostic)
}

function getSafeFallbackRouteForSuggestion(suggestion, index, error) {
  return {
    section: 'Needs Review',
    rank: 25 + index,
    role: 'review',
    demoted: true,
    visibleTags: ['Issue', 'Data'],
    title: cleanDisplayTitle(suggestion),
    reason: `render route fallback: ${sanitizeRenderErrorMessage(error)}`,
  }
}

function getFallbackRenderedNotificationsDiagnostic({
  suggestions,
  normalizationDiagnostic,
  runtimeContext,
  lastRenderError,
}) {
  return {
    status: 'warning',
    generatedAt: new Date().toISOString(),
    currentTab: runtimeContext.currentTab || 'all',
    responseOk: runtimeContext.responseOk ?? normalizationDiagnostic.responseOk,
    responseKeysReceived:
      runtimeContext.responseKeysReceived ?? normalizationDiagnostic.responseKeysReceived,
    apiRoutedCardsExists: Boolean(normalizationDiagnostic.apiRoutedCardsExists),
    apiActiveArrayExists: Boolean(normalizationDiagnostic.apiActiveArrayExists),
    apiNeedsReviewArrayExists: Boolean(normalizationDiagnostic.apiNeedsReviewArrayExists),
    apiContextArrayExists: Boolean(normalizationDiagnostic.apiContextArrayExists),
    apiHiddenArrayExists: Boolean(normalizationDiagnostic.apiHiddenArrayExists),
    routedCardsExists: true,
    activeArrayExists: true,
    needsReviewArrayExists: true,
    contextArrayExists: true,
    hiddenArrayExists: true,
    activeCount: 0,
    needsReviewCount: 0,
    contextCount: 0,
    hiddenCount: 0,
    allCombinedCount: 0,
    malformedCardCount: normalizationDiagnostic.malformedCardCount ?? 0,
    skippedCardCount: normalizationDiagnostic.skippedCardCount ?? 0,
    cacheUsed: Boolean(runtimeContext.cacheUsed),
    cacheInvalidated: Boolean(runtimeContext.cacheInvalidated),
    cacheInvalidationReason: runtimeContext.cacheInvalidationReason || '',
    lastRenderError,
    routeErrorCount: 0,
    routeErrors: [],
    firstCards: [],
    dataPassedToFrontend: {
      count: suggestions.length,
      cards: suggestions.slice(0, 8).map((suggestion) =>
        summarizeNotificationCardForDiagnostic(suggestion),
      ),
    },
    routed: { Active: [], 'Needs Review': [], Context: [] },
    rendered: { Active: [], 'Needs Review': [], Context: [] },
    hidden: [],
    hiddenRendered: [],
    missingFromUi: [],
    unexpectedRendered: [],
    orderMismatches: [],
    duplicateCards: [],
  }
}

function getDiagnosticOrFallback(factory, fallback) {
  try {
    return factory()
  } catch (error) {
    return {
      ...fallback,
      status: 'warning',
      generatedAt: new Date().toISOString(),
      warnings: [
        ...(Array.isArray(fallback?.warnings) ? fallback.warnings : []),
        sanitizeRenderErrorMessage(error),
      ],
    }
  }
}

function buildSourceNotificationRenderModel(
  suggestions,
  {
    normalizationDiagnostic = emptyNotificationRenderNormalization,
    runtimeContext = {},
    lastRenderError = '',
  } = {},
) {
  const safeSuggestions = (Array.isArray(suggestions) ? suggestions : []).filter(Boolean)
  const routedEntriesByKey = {
    active: [],
    needsReview: [],
    context: [],
    hidden: [],
  }
  const routeErrors = []
  const coveredExamKeys = getLookAheadCoveredExamKeys(safeSuggestions)
  const sourceSuppressedCardIds = getSourceSuppressedCardIds(safeSuggestions)
  const routedEntries = safeSuggestions.map((suggestion, index) => {
    try {
      return {
        suggestion,
        index,
        route: getRouteLevelSuppression(suggestion, coveredExamKeys, sourceSuppressedCardIds) ?? routeNotificationCard(suggestion),
      }
    } catch (error) {
      const fallbackRoute = getSafeFallbackRouteForSuggestion(suggestion, index, error)
      routeErrors.push({
        id: String(suggestion.id ?? ''),
        title: cleanDisplayTitle(suggestion),
        error: sanitizeRenderErrorMessage(error),
      })

      return {
        suggestion,
        index,
        route: fallbackRoute,
      }
    }
  })

  maybeLogNotificationRoutingDiagnostics(safeSuggestions, routedEntries)

  for (const { suggestion, route, index } of routedEntries) {
    routedEntriesByKey[getRoutedCardsSectionKey(route.section)].push({
      suggestion,
      route,
      index,
    })
  }

  const sortedRoutedEntriesByKey = Object.fromEntries(
    Object.entries(routedEntriesByKey).map(([key, entries]) => [
      key,
      sortRoutedSuggestionEntries(entries),
    ]),
  )
  const routedCards = {
    active: sortedRoutedEntriesByKey.active.map((entry) => entry.suggestion),
    needsReview: sortedRoutedEntriesByKey.needsReview.map((entry) => entry.suggestion),
    context: sortedRoutedEntriesByKey.context.map((entry) => entry.suggestion),
    hidden: sortedRoutedEntriesByKey.hidden.map((entry) => entry.suggestion),
  }
  const groups = sourceGroupOrder
    .map((groupName) => {
      const key = getRoutedCardsSectionKey(groupName)
      const entries = sortedRoutedEntriesByKey[key] ?? []

      return {
        name: groupName,
        suggestions: entries.map((entry) => entry.suggestion),
        routes: entries.map((entry) => entry.route),
        indexes: entries.map((entry) => entry.index),
      }
    })
    .filter((group) => group.suggestions.length)
  const allCards = [
    ...routedCards.active,
    ...routedCards.needsReview,
    ...routedCards.context,
  ]
  const diagnostic = getDiagnosticOrFallback(
    () => getRenderedNotificationsDiagnostic({
      suggestions,
      routedEntries,
      groups,
      routedCards,
      normalizationDiagnostic,
      runtimeContext,
      routeErrors,
      lastRenderError,
    }),
    getFallbackRenderedNotificationsDiagnostic({
      suggestions,
      normalizationDiagnostic,
      runtimeContext,
      lastRenderError: lastRenderError || 'Unable to build render diagnostic.',
    }),
  )
  const uiCardPolishDiagnostic = getDiagnosticOrFallback(
    () => getUiCardPolishDiagnostic(groups),
    {
      cardsWithProgressBars: [],
      startFocusShown: [],
      startFocusHidden: [],
      weather: [],
      health: [],
      applicationProgressRendering: [],
      todoistVisibleCategory: [],
      hiddenPassedMealWindows: [],
      hiddenPassedMealWindowsCount: 0,
      brownEventActionLabels: [],
      lookaheadCleanup: [],
      warnings: [],
    },
  )
  const nonAiCardBugfixDiagnostic = getDiagnosticOrFallback(
    () => getNonAiCardBugfixDiagnostic(groups, routedEntries),
    {
      todayLocalDate: getLocalDateKey(new Date()),
      assignmentDueTimeSamples: [],
      assignmentEstimateDiagnostic: [],
      midnightEdgeCaseLabel: '',
      todayScheduleAssignmentInclusions: [],
      examDateParsingSamples: [],
      todayScheduleExamInclusions: [],
      todoistVisibleCategoryLabels: [],
      whoop: [],
      applicationRendering: [],
      repeatedStatusFieldsRemovedCount: 0,
      examTopicMatches: [],
      topicCardCount: 0,
      topicMasteryMapping: [],
      standaloneTopicCards: [],
      renderedAsAssignmentCount: 0,
      passedMealWindowsHiddenCount: 0,
      weather: [],
      brownEventActionLabels: [],
      startFocusShownCards: [],
      warnings: [],
    },
  )
  const nonAiPolishDiagnostic = getDiagnosticOrFallback(
    () => getNonAiPolishDiagnostic(groups, routedEntries),
    {
      status: 'warning',
      generatedAt: new Date().toISOString(),
      weather: [],
      iconResolution: [],
      iconFallbackCount: 0,
      cardsUsingFallbackIcon: [],
      scheduleDurationDiagnostic: {
        todayLocalDate: '',
        eventDurations: [],
        busyIntervalsAfterMerge: [],
        generatedUsableBlocks: [],
        blocksExcludedBecauseOverlapEvent: 0,
      },
      examTopicVisuals: [],
      whoop: [],
      waitingCards: [],
      todoistInboxProjectHiddenCount: 0,
      topicStandaloneCardsCount: 0,
      topicCardsBySection: {},
      topicCards: [],
      startFocusShownCardIds: [],
      startFocusShownCards: [],
      warnings: ['Unable to build Non-AI Polish Diagnostic.'],
    },
  )

  return {
    groups,
    allCards,
    routedCards,
    routedEntries,
    diagnostic,
    uiCardPolishDiagnostic,
    nonAiCardBugfixDiagnostic,
    nonAiPolishDiagnostic,
  }
}

function formatFreshnessLabel(timestamp) {
  if (!timestamp) {
    return ''
  }

  const date = new Date(timestamp)

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  const elapsedMinutes = Math.floor((Date.now() - date.getTime()) / 60000)

  if (elapsedMinutes >= 0 && elapsedMinutes < 60) {
    return elapsedMinutes <= 1 ? 'updated just now' : `updated ${elapsedMinutes} min ago`
  }

  return `refreshed ${new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)}`
}

function getGroupHealth(group) {
  const healthRank = {
    error: 5,
    unavailable: 4,
    warning: 3,
    stale: 2,
    healthy: 1,
  }

  return group.suggestions
    .map((suggestion) => suggestion.sourceMetadata?.sourceHealth)
    .filter(Boolean)
    .sort((left, right) => (healthRank[right] ?? 0) - (healthRank[left] ?? 0))[0] ?? ''
}

function getCompactHealthLabel(health) {
  if (!health || health === 'healthy') {
    return ''
  }

  return health
}

function getShortSourceName(suggestion) {
  const metadata = suggestion.sourceMetadata
  const sourceName = metadata?.sourceName || suggestion.source

  if (!sourceName) {
    return ''
  }

  if (sourceName === 'Google Calendar') {
    return 'Calendar'
  }

  if (sourceName === 'Brown Events') {
    return 'Brown Events'
  }

  if (sourceName === 'Brown Dining') {
    return 'Brown Dining'
  }

  return getDisplaySource(sourceName)
}

function getSourceSubtext(suggestion) {
  const metadata = suggestion.sourceMetadata ?? {}
  const sources = Array.isArray(suggestion.sourcesUsed) && suggestion.sourcesUsed.length
    ? suggestion.sourcesUsed
    : [
        metadata.sourceName || suggestion.source,
        metadata.sourceDetail &&
        metadata.sourceDetail !== metadata.sourceName &&
        metadata.sourceDetail !== suggestion.source
          ? metadata.sourceDetail
          : '',
      ]
  const sourceNames = [
    ...new Set(
      sources
        .map((sourceName) => getDisplaySource(sourceName))
        .map((sourceName) => String(sourceName ?? '').trim())
        .filter(Boolean),
    ),
  ]

  if (!sourceNames.length) {
    return ''
  }

  return `${sourceNames.length > 1 ? 'Sources' : 'Source'}: ${sourceNames.join(' · ')}`
}

function SourceFooterText({ value }) {
  const normalizedValue = String(value ?? '').trim()

  if (!normalizedValue) {
    return null
  }

  const [labelPart, ...sourceParts] = normalizedValue.split(':')
  const label = sourceParts.length ? labelPart.trim() : ''
  const sourceText = sourceParts.length ? sourceParts.join(':').trim() : normalizedValue
  const sourceNames = sourceText
    .split(/\s+(?:·|Â·)\s+/)
    .map((sourceName) => sourceName.trim())
    .filter(Boolean)

  if (!sourceNames.length) {
    return (
      <span className="min-w-0 max-w-full whitespace-normal break-words [overflow-wrap:anywhere]">
        {normalizedValue}
      </span>
    )
  }

  return (
    <span className="flex min-w-0 max-w-full flex-1 flex-wrap items-baseline gap-x-1 gap-y-0.5 whitespace-normal [overflow-wrap:anywhere]">
      {label ? (
        <span className="shrink-0 font-medium text-[color:var(--text-muted)]">
          {label}:
        </span>
      ) : null}
      {sourceNames.map((sourceName, index) => (
        <span
          key={`${sourceName}-${index}`}
          className="inline-flex min-w-0 max-w-full items-baseline gap-x-1 whitespace-normal break-words [overflow-wrap:anywhere]"
        >
          {index > 0 ? <span className="shrink-0 text-[color:var(--text-soft)]">·</span> : null}
          <span className="min-w-0 max-w-full whitespace-normal break-words [overflow-wrap:anywhere]">
            {sourceName}
          </span>
        </span>
      ))}
    </span>
  )
}

SourceFooterText.displayName = 'SourceFooterText'

function getGroupSubtitle(group) {
  const healthLabel = getCompactHealthLabel(getGroupHealth(group))
  const cardCount = `${group.suggestions.length} card${group.suggestions.length === 1 ? '' : 's'}`
  const metadataParts = [cardCount, healthLabel].filter(Boolean)

  return metadataParts.join(' · ')
}

function SourceGroupHeader({
  group,
  isCollapsed,
  onToggleCollapsed,
}) {
  const subtitle = getGroupSubtitle(group)
  const ChevronIcon = commonIconMap.expand

  return (
    <button
      type="button"
      className="sticky top-0 z-10 mt-3 flex w-full items-center justify-between gap-3 rounded-[14px] border border-white/6 bg-[color:var(--panel-bg)] px-3 py-2 text-left backdrop-blur-xl transition duration-200 first:mt-0 hover:border-white/12 hover:bg-white/6"
      onClick={onToggleCollapsed}
      aria-expanded={!isCollapsed}
    >
      <div className="min-w-0">
        <p className="truncate text-[12px] font-semibold tracking-normal text-[color:var(--text-primary)]">
          {group.name}
        </p>
        {subtitle ? (
          <p className="mt-0.5 truncate text-[11px] leading-4 text-[color:var(--text-soft)]">
            {subtitle}
          </p>
        ) : null}
      </div>
      {createElement(ChevronIcon, {
        className: `h-4 w-4 shrink-0 text-[color:var(--icon-muted)] transition-transform duration-200 ${
          isCollapsed ? '-rotate-90' : 'rotate-0'
        }`,
        strokeWidth: 1.8,
        'aria-hidden': true,
      })}
    </button>
  )
}

function DetailSection({ section }) {
  const items = Array.isArray(section.items)
    ? section.items.filter(Boolean)
    : section.body
      ? [section.body]
      : []

  if (!items.length) {
    return null
  }

  return (
    <div className="mt-2.5 min-w-0 max-w-full">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-soft)]">
        {section.title}
      </p>
      <ul className="mt-1 min-w-0 max-w-full space-y-1 text-sm leading-5 text-[color:var(--text-muted)]">
        {items.map((item, index) => (
          <li key={`${section.title}-${index}`} className="flex min-w-0 max-w-full gap-2">
            <span className="mt-[0.55rem] h-1 w-1 shrink-0 rounded-full bg-[color:var(--text-soft)]" />
            <DetailItem item={item} sectionTitle={section.title} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function getDetailUrl(value) {
  const match = String(value ?? '').match(/https?:\/\/[^\s<>"')]+/i)

  return match ? match[0].replace(/[.,;:!?]+$/, '') : ''
}

function getDetailLinkLabel(value, sectionTitle) {
  const searchText = `${sectionTitle ?? ''} ${value ?? ''}`.toLowerCase()

  if (searchText.includes('todoist')) {
    return 'Open Todoist'
  }

  if (searchText.includes('sheet') || searchText.includes('docs.google')) {
    return 'Open sheet'
  }

  if (searchText.includes('dining') || searchText.includes('menu')) {
    return 'Open menu'
  }

  if (searchText.includes('event') || searchText.includes('brown.edu')) {
    return 'Open event'
  }

  return 'Open source'
}

function DetailItem({ item, sectionTitle }) {
  const text = String(item ?? '')
  const url = getDetailUrl(text)

  if (!url) {
    return (
      <span className="min-w-0 max-w-full flex-1 whitespace-normal break-words [overflow-wrap:anywhere]">
        {text}
      </span>
    )
  }

  const urlIndex = text.indexOf(url)
  const beforeUrl = urlIndex >= 0 ? text.slice(0, urlIndex) : ''
  const afterUrl = urlIndex >= 0 ? text.slice(urlIndex + url.length) : ''
  const linkLabel = getDetailLinkLabel(text, sectionTitle)

  return (
    <span className="min-w-0 max-w-full flex-1 whitespace-normal break-words [overflow-wrap:anywhere]">
      {beforeUrl.replace(/\s+$/, '')}
      {beforeUrl.trim() ? ' ' : ''}
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex max-w-full align-baseline text-[color:var(--text-primary)] underline decoration-white/20 underline-offset-2 transition duration-200 hover:decoration-white/50"
        data-no-card-toggle
      >
        {linkLabel}
      </a>
      {afterUrl ? ` ${afterUrl.replace(/^\s+/, '')}` : ''}
    </span>
  )
}

const assignmentProgressMap = {
  not_started: 0,
  early_stages: 25,
  in_progress: 55,
  reviewing: 80,
  submitted: 100,
}

const topicProgressMap = {
  basic: 25,
  intermediate: 50,
  advanced: 75,
  mastered: 100,
}

const applicationStageKeys = [
  'considering',
  'in_progress',
  'submitted',
  'reviewing',
  'interviewing',
  'offered',
]

const applicationTerminalStageKeys = new Set(['withdrawn', 'declined'])

function normalizeStatusKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function formatStatusLabel(value, fallback = '') {
  const normalizedValue = cleanDisplayText(value || fallback)
    .replace(/_/g, ' ')
    .toLowerCase()

  if (!normalizedValue) {
    return ''
  }

  return `${normalizedValue.charAt(0).toUpperCase()}${normalizedValue.slice(1)}`
}

function formatPriorityChip(value) {
  const normalizedValue = cleanDisplayText(value)
  const numericValue = Number(normalizedValue)

  if (Number.isFinite(numericValue)) {
    if (numericValue >= 3) {
      return 'High priority'
    }

    if (numericValue >= 2) {
      return 'Medium priority'
    }

    return ''
  }

  if (/^high$/i.test(normalizedValue)) {
    return 'High priority'
  }

  if (/^medium|normal$/i.test(normalizedValue)) {
    return 'Medium priority'
  }

  if (/^low$/i.test(normalizedValue)) {
    return ''
  }

  return normalizedValue
}

function getPrimaryStatus(suggestion) {
  return cleanDisplayText(
    suggestion.sourcePayload?.status ||
      getEvidenceValue(suggestion, 'Status') ||
      getDetailItemsByTitle(suggestion, /^Progress$/i)[0] ||
      getDetailItemsByTitle(suggestion, /^Status$/i)[0],
  )
}

function getTopicMasteryModel(suggestion) {
  if (normalizeCardKind(suggestion.cardType) !== 'topic') {
    return null
  }

  const payload = suggestion.sourcePayload ?? {}
  const masteryPercentCandidate = Number(payload.masteryPercent)
  const rawMastery = cleanDisplayText(payload.rawMasteryOrUnderstanding || getEvidenceValue(suggestion, 'Mastery') || getEvidenceValue(suggestion, 'Understanding'))
  const normalizedMasteryKey = normalizeStatusKey(rawMastery)
  const masteryPercent = Number.isFinite(masteryPercentCandidate)
    ? Math.max(0, Math.min(100, masteryPercentCandidate))
    : topicProgressMap[normalizedMasteryKey]

  if (!Number.isFinite(masteryPercent)) {
    return null
  }

  return {
    label: rawMastery ? `Mastery · ${formatStatusLabel(rawMastery, 'Understanding')}` : 'Mastery',
    shortLabel: 'Mastery',
    value: masteryPercent,
    terminalMuted: false,
    meaning: 'mastery',
  }
}

function formatAssignmentEstimateTextForDisplay(suggestion) {
  const normalizedEstimatedHours = cleanDisplayText(
    suggestion?.sourcePayload?.normalizedEstimatedHours || suggestion?.estimatedTime,
  )

  if (!normalizedEstimatedHours) {
    return ''
  }

  const numericMatch = normalizedEstimatedHours.match(/^\d+(?:\.\d+)?$/)

  if (numericMatch) {
    return `${numericMatch[0]} hr`
  }

  const hoursMatch = normalizedEstimatedHours.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)$/i)

  if (hoursMatch) {
    return `${hoursMatch[1]} hr`
  }

  return normalizedEstimatedHours
}

function getAssignmentEstimateDiagnosticEntry(suggestion) {
  const subtitleEstimateText = formatAssignmentEstimateTextForDisplay(suggestion)
  const detailEstimateText = getVisualDetailChips(suggestion)
    .find((chip) => chip.label === 'Estimate')
    ?.value || subtitleEstimateText

  return {
    title: cleanDisplayTitle(suggestion),
    rawEstimateFieldName: suggestion.sourcePayload?.rawEstimateFieldName || '',
    rawEstimateValue: suggestion.sourcePayload?.rawEstimateValue ?? suggestion.estimatedTime ?? '',
    normalizedEstimatedHours:
      suggestion.sourcePayload?.normalizedEstimatedHours || subtitleEstimateText || '',
    subtitleEstimateText,
    detailEstimateText,
    mislabeledAsTasks: /\btasks\b/i.test(`${subtitleEstimateText} ${detailEstimateText}`),
  }
}

function getProgressModel(suggestion) {
  const cardType = normalizeCardKind(suggestion.cardType)
  const topicMastery = getTopicMasteryModel(suggestion)

  if (topicMastery) {
    return topicMastery
  }

  const status = getPrimaryStatus(suggestion)
  const statusKey = normalizeStatusKey(status)
  const map = ['assignment', 'project', 'admin'].includes(cardType)
    ? assignmentProgressMap
    : null

  if (!map || map[statusKey] === undefined) {
    return null
  }

  const terminalMuted = ['withdrawn', 'declined'].includes(statusKey)

  return {
    label: formatStatusLabel(status, 'In progress'),
    value: map[statusKey],
    terminalMuted,
  }
}

function getApplicationStageModel(suggestion) {
  const status = getPrimaryStatus(suggestion) || getStatusTag(suggestion)
  const statusKey = normalizeStatusKey(status)
  const label = formatStatusLabel(status, 'Unknown')
  const stageIndex = applicationStageKeys.indexOf(statusKey)
  const terminalMuted = applicationTerminalStageKeys.has(statusKey)
  const cue = statusKey === 'submitted'
    ? 'waiting on response'
    : statusKey === 'reviewing'
      ? 'waiting on response'
      : statusKey === 'interviewing'
        ? 'interviewing'
        : statusKey === 'offered'
          ? 'decision needed'
          : ''

  return {
    key: statusKey,
    label,
    stageIndex,
    terminalMuted,
    cue,
  }
}

function getVisualDetailChips(suggestion) {
  const todoistDurationDisplay = isTodoistSuggestion(suggestion)
    ? getTodoistDurationDisplay(suggestion)
    : ''
  const labels = ['Due', 'Date', 'Deadline', 'Course', 'Location', 'Priority', 'Estimate', 'Weekly minimum', 'Project']
  const chips = labels
    .map((label) => {
      const value = getEvidenceValue(suggestion, label)
      const displayValue = label === 'Priority' ? formatPriorityChip(value) : value
      return displayValue ? { label, value: displayValue } : null
    })
    .filter(Boolean)
    .filter((chip) => !(
      todoistDurationDisplay &&
        chip.label === 'Estimate' &&
        /\b\d{1,3}\s*min\b/i.test(chip.value)
    ))

  if (suggestion.dueDate && !chips.some((chip) => ['Due', 'Date', 'Deadline'].includes(chip.label))) {
    chips.unshift({ label: 'Due', value: formatDueDate(suggestion.dueDate) || cleanDisplayText(suggestion.dueDate) })
  }

  if (todoistDurationDisplay && !chips.some((chip) => chip.value === todoistDurationDisplay)) {
    chips.push({ label: 'Duration', value: todoistDurationDisplay })
  } else if (suggestion.estimatedTime && !chips.some((chip) => chip.value === suggestion.estimatedTime)) {
    chips.push({ label: 'Estimate', value: cleanDisplayText(suggestion.estimatedTime) })
  }

  return chips.filter((chip) => chip.value && !/^unknown$/i.test(chip.value)).slice(0, 5)
}

function DetailChipRow({ chips }) {
  if (!chips.length) {
    return null
  }

  return (
    <div className="mt-2 flex min-w-0 flex-wrap gap-1.5">
      {chips.map((chip) => (
        <span
          key={`${chip.label}-${chip.value}`}
          className="rounded-full border border-white/8 bg-white/5 px-2 py-1 text-[11px] leading-none text-[color:var(--text-muted)]"
        >
          {chip.value}
        </span>
      ))}
    </div>
  )
}

function ProgressBar({ progress }) {
  if (!progress) {
    return null
  }

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-3 text-[11px] text-[color:var(--text-muted)]">
        <span>{progress.shortLabel || progress.label}</span>
        <span>{progress.value}%</span>
      </div>
      {progress.shortLabel && progress.label && progress.label !== progress.shortLabel ? (
        <div className="mt-1 text-xs text-[color:var(--text-soft)]">{progress.label.replace(`${progress.shortLabel} · `, '')}</div>
      ) : null}
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/8">
        <div
          className={`h-full rounded-full ${progress.terminalMuted ? 'bg-white/28' : 'bg-[color:var(--accent)]/75'}`}
          style={{ width: `${Math.max(0, Math.min(100, progress.value))}%` }}
        />
      </div>
    </div>
  )
}

function ActionPolishPanel({ suggestion, template }) {
  const progress = getProgressModel(suggestion)
  const next = template.nextStep || getDetailItemsByTitle(suggestion, /^(next step|next move|action)$/i)[0]
  const lastCandidate = template.lastStep || getDetailItemsByTitle(suggestion, /^(last moved|last step)$/i)[0]
  const last = progress && normalizeStatusKey(lastCandidate) === normalizeStatusKey(progress.label)
    ? ''
    : lastCandidate
  const chips = getVisualDetailChips(suggestion)

  if (!progress && !next && !last && !chips.length) {
    return null
  }

  return (
    <div className="rounded-[16px] border border-white/8 bg-white/[0.035] px-3 py-3">
      <ProgressBar progress={progress} />
      {next ? (
        <p className="mt-2 text-sm leading-5 text-[color:var(--text-primary)]">
          <span className="text-[color:var(--text-soft)]">Next:</span> {next}
        </p>
      ) : null}
      {last ? (
        <p className="mt-1 text-xs leading-5 text-[color:var(--text-muted)]">
          <span className="text-[color:var(--text-soft)]">Last:</span> {last}
        </p>
      ) : null}
      <DetailChipRow chips={chips} />
    </div>
  )
}

function ApplicationStagePanel({ suggestion, template }) {
  const stage = getApplicationStageModel(suggestion)
  const next = template.nextStep || getDetailItemsByTitle(suggestion, /^(next step|next move|action)$/i)[0]
  const lastCandidate = template.lastStep || getDetailItemsByTitle(suggestion, /^(last moved|last step|status)$/i)[0]
  const last = normalizeStatusKey(lastCandidate) === stage.key ? '' : lastCandidate
  const chips = getVisualDetailChips(suggestion)
  const stageLabels = ['Considering', 'In progress', 'Submitted', 'Reviewing', 'Interviewing', 'Offered']

  return (
    <div className="rounded-[16px] border border-white/8 bg-white/[0.035] px-3 py-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span
          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
            stage.terminalMuted
              ? 'border-white/8 bg-white/4 text-[color:var(--text-soft)]'
              : 'border-emerald-100/18 bg-emerald-100/10 text-[color:var(--text-primary)]'
          }`}
        >
          {stage.label}
        </span>
        {stage.cue ? (
          <span className="text-xs text-[color:var(--text-muted)]">{stage.cue}</span>
        ) : null}
      </div>

      {stage.stageIndex >= 0 ? (
        <div className="mt-3 grid grid-cols-6 gap-1.5" aria-label="Application stage">
          {stageLabels.map((label, index) => (
            <span
              key={label}
              className={`h-1.5 rounded-full ${
                index <= stage.stageIndex ? 'bg-[color:var(--accent)]/70' : 'bg-white/8'
              }`}
              title={label}
            />
          ))}
        </div>
      ) : null}

      {next ? (
        <p className="mt-2 text-sm leading-5 text-[color:var(--text-primary)]">
          <span className="text-[color:var(--text-soft)]">Next:</span> {next}
        </p>
      ) : null}
      {last ? (
        <p className="mt-1 text-xs leading-5 text-[color:var(--text-muted)]">
          <span className="text-[color:var(--text-soft)]">Last:</span> {last}
        </p>
      ) : null}
      <DetailChipRow chips={chips} />
    </div>
  )
}

function getTopicMasteryValue(rawMasteryOrUnderstanding, explicitPercent = null) {
  const numericValue = Number(explicitPercent)

  if (Number.isFinite(numericValue)) {
    return Math.max(0, Math.min(100, numericValue))
  }

  const key = normalizeStatusKey(rawMasteryOrUnderstanding)
  return topicProgressMap[key] ?? null
}

function ExamTopicPolishPanel({ suggestion }) {
  const topicMatches = Array.isArray(suggestion.sourcePayload?.topicMatches)
    ? suggestion.sourcePayload.topicMatches
    : []
  const topics = topicMatches.slice(0, 4)
  const nativeNextAction = getAiEnhancementText(suggestion, 'nativeNextAction')

  if (!topics.length) {
    return null
  }

  return (
    <div className="rounded-[16px] border border-white/8 bg-white/[0.035] px-3 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--text-soft)]">Topics</p>
      <div className="mt-2 space-y-2">
        {topics.map((topic) => {
          const title = cleanDisplayText(topic.title || topic.name)
          const status = cleanDisplayText(topic.status)
          const level = cleanDisplayText(topic.level)
          const rawMasteryOrUnderstanding = cleanDisplayText(topic.rawMasteryOrUnderstanding || topic.level)
          const studyBy = cleanDisplayText(topic.studyBy)
          const mastery = getTopicMasteryValue(rawMasteryOrUnderstanding, topic.masteryPercent)

          return (
            <div key={`${title}-${level}-${studyBy}`} className="rounded-[12px] bg-white/5 px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-sm font-medium text-[color:var(--text-primary)]">{title || 'Topic details missing'}</p>
                {level ? (
                  <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] ${normalizeStatusKey(level) === 'basic' ? 'bg-amber-100/70 text-amber-950' : 'bg-white/8 text-[color:var(--text-muted)]'}`}>
                    {level}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-xs text-[color:var(--text-muted)]">
                {[status, studyBy ? `Review ${formatDueDate(studyBy) || studyBy}` : '', topic.matched === false ? 'details missing' : ''].filter(Boolean).join(' · ')}
              </p>
              {Number.isFinite(mastery) ? (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/8">
                  <div
                    className={`h-full rounded-full ${mastery <= 25 ? 'bg-amber-300/80' : 'bg-[color:var(--accent)]/75'}`}
                    style={{ width: `${mastery}%` }}
                  />
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
      {nativeNextAction ? (
        <p className="mt-2 border-t border-white/8 pt-2 text-xs leading-5 text-[color:var(--text-muted)]">
          <span className="text-[color:var(--text-soft)]">Next:</span> {nativeNextAction}
        </p>
      ) : null}
    </div>
  )
}

function TodaySchedulePlanPanel({ suggestion }) {
  const plan = getDisplayDailySchedulePlan(suggestion)

  if (!plan) {
    return null
  }

  return (
    <div
      className="rounded-[16px] border border-white/8 bg-white/[0.035] px-3 py-3"
      data-ai-daily-plan-panel="true"
    >
      {plan.brief ? (
        <p className="text-sm leading-5 text-[color:var(--text-primary)]" data-ai-daily-plan-brief="true">
          {plan.brief}
        </p>
      ) : null}
      <div className="mt-3 space-y-2">
        {plan.items.map((item) => (
          <div
            key={`${item.start}-${item.end}-${item.title}`}
            className="grid grid-cols-[minmax(7.5rem,auto)_1fr] gap-2 text-sm leading-5"
            data-ai-daily-plan-row="true"
          >
            <span className="text-[color:var(--text-soft)]">{item.start}-{item.end}</span>
            <span className="min-w-0 text-[color:var(--text-primary)]">{item.title}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function getLookAheadBriefText(suggestion) {
  const aiText = cleanDisplayText(
    suggestion.aiInsight?.insight ||
      suggestion.aiSuggestedMove ||
      getAiEnhancementText(suggestion, 'fallbackSuggestion'),
  )
    .replace(/◆\s*AI/gi, '')
    .replace(/^next\s+7\s+days\s*[:-]\s*/i, '')
    .replace(/\bNext\s+7\s+days\s+Next\s+7\s+days\b/i, 'Next 7 days')
    .trim()

  if (aiText && !/^next\s+7\s+days$/i.test(aiText)) {
    return aiText
  }

  const sections = getLookAheadDayExpandedSections(suggestion) ?? []
  const today = sections.find((section) => /^today$/i.test(section.title))
  const tomorrow = sections.find((section) => /^tomorrow$/i.test(section.title))
  const upcomingDeadline = sections
    .flatMap((section) => section.items.map((item) => ({ section: section.title, item })))
    .find((entry) => /^Deadlines:/i.test(entry.item) && !/^today$/i.test(entry.section))
  const hasTodayDeadline = today?.items?.some((item) => /^Deadlines:/i.test(item))
  const hasShiftHeavy = sections.filter((section) =>
    section.items.some((item) => /\bbest buy shift|shift\b/i.test(item)),
  ).length >= 3

  if (hasTodayDeadline) {
    return hasShiftHeavy
      ? 'This is a shift-heavy week. Tonight is the key deadline; after that, keep the next shift days lighter and protect the next admin deadline.'
      : 'Tonight has the key deadline; use the day list to keep tomorrow lighter after submission.'
  }

  if (upcomingDeadline) {
    return `Protect ${upcomingDeadline.section} for the next named deadline and keep earlier days from becoming noisy.`
  }

  if (tomorrow) {
    return 'The next few days are mostly schedule shape; keep commitments light unless a new source-backed deadline appears.'
  }

  return 'Use the named days below to protect deadlines and keep open days flexible.'
}

function LookAheadPlanPanel({ suggestion }) {
  const brief = getLookAheadBriefText(suggestion)
  const sections = getLookAheadDayExpandedSections(suggestion)

  if (!sections?.length && !brief) {
    return null
  }

  return (
    <div
      className="rounded-[16px] border border-white/8 bg-white/[0.035] px-3 py-3"
      data-ai-lookahead-panel="true"
    >
      {brief ? (
        <p className="text-sm leading-5 text-[color:var(--text-primary)]" data-ai-lookahead-brief="true">
          {brief}
        </p>
      ) : null}
      {sections?.length ? (
        <div className="mt-3 space-y-3">
          {sections.map((section) => (
            <div key={`${section.title}-${section.sourcePayload?.date ?? ''}`} className="text-sm leading-5" data-ai-lookahead-day="true">
              <p className="font-medium text-[color:var(--text-primary)]">{section.title}</p>
              <div className="mt-1 space-y-1 text-[color:var(--text-muted)]">
                {section.items.map((item) => (
                  <p key={item}>{item}</p>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function getWeatherPrecipitationChance(entry) {
  const value = Number(entry?.precipitationChance)

  return Number.isFinite(value) ? value : undefined
}

function getWeatherRainLabel(entry) {
  const precipitationChance = getWeatherPrecipitationChance(entry)

  if (!Number.isFinite(precipitationChance) || precipitationChance < 25) {
    return ''
  }

  return precipitationChance >= 50 ? 'Rain likely' : 'Rain possible'
}

function getWeatherEntryTimestamp(entry) {
  const candidates = [
    entry?.time,
    entry?.start,
    entry?.startTime,
    entry?.dateTime,
    entry?.datetime,
    entry?.date,
  ].filter(Boolean)

  for (const candidate of candidates) {
    const parsed = parseLocalDisplayDate(candidate)

    if (parsed) {
      return parsed.getTime()
    }
  }

  return Number.POSITIVE_INFINITY
}

function sortWeatherEntriesChronologically(entries = []) {
  return [...entries].sort((left, right) => getWeatherEntryTimestamp(left) - getWeatherEntryTimestamp(right))
}

function areWeatherPointsChronological(points = []) {
  const timestamps = points
    .map(getWeatherEntryTimestamp)
    .filter((timestamp) => Number.isFinite(timestamp))

  return timestamps.every((timestamp, index) => index === 0 || timestamp >= timestamps[index - 1])
}

function getWeatherHourlyPoints(suggestion) {
  const hourly = suggestion.sourcePayload?.hourly ?? suggestion.sourcePayload?.weather?.hourly ?? []
  const entries = sortWeatherEntriesChronologically(Array.isArray(hourly) ? hourly : [])
  const useful = entries.filter((entry, index, allEntries) => {
    const precipitationChance = getWeatherPrecipitationChance(entry)
    const temperature = Number(entry?.temperature)
    const previousTemperature = Number(allEntries[index - 1]?.temperature)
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

  return (useful.length ? useful : entries).slice(0, 6)
}

function getWeatherFullDayPoints(suggestion) {
  const weather = suggestion.sourcePayload?.weather ?? {}
  const hourlyAll = weather.hourlyAll ?? suggestion.sourcePayload?.hourlyAll ?? []
  const allEntries = sortWeatherEntriesChronologically(Array.isArray(hourlyAll) ? hourlyAll : [])
  const daily = suggestion.sourcePayload?.daily ?? weather.daily ?? []
  const todayDate = Array.isArray(daily) && daily[0]?.date
    ? daily[0].date
    : allEntries[0]?.time
      ? String(allEntries[0].time).slice(0, 10)
      : ''
  const fullDay = allEntries.filter((entry) =>
    String(entry.time ?? '').slice(0, 10) === todayDate && Number.isFinite(Number(entry.temperature)),
  )

  if (fullDay.length >= 4) {
    return fullDay
  }

  const hourly = suggestion.sourcePayload?.hourly ?? weather.hourly ?? []
  return sortWeatherEntriesChronologically(Array.isArray(hourly) ? hourly : [])
    .filter((entry) => Number.isFinite(Number(entry.temperature)))
    .slice(0, 24)
}

function isNotableWeatherDay(entry) {
  if (entry?.reasonIncludedAsOutlier) {
    return true
  }

  const precipitationChance = getWeatherPrecipitationChance(entry)
  const high = Number(entry?.high)
  const low = Number(entry?.low)
  const windSpeed = Number(entry?.windSpeed ?? entry?.wind)
  const condition = String(entry?.condition ?? entry?.summary ?? '').toLowerCase()

  return Boolean(
    (Number.isFinite(precipitationChance) && precipitationChance >= 50) ||
      (Number.isFinite(precipitationChance) && precipitationChance >= 25 && /\b(rain|drizzle|shower|storm)\b/.test(condition)) ||
      (Number.isFinite(high) && high >= 90) ||
      (Number.isFinite(low) && low <= 20) ||
      (Number.isFinite(high) && Number.isFinite(low) && high - low >= 28) ||
      (Number.isFinite(windSpeed) && windSpeed >= 20) ||
      /\b(storm|snow|ice|freezing|wind|heat|cold)\b/.test(condition) ||
      /\bheavy\b.*\brain\b|\brain\b.*\bheavy\b/.test(condition),
  )
}

function getWeatherNotableDays(suggestion) {
  const daily = suggestion.sourcePayload?.daily ?? suggestion.sourcePayload?.weather?.daily ?? []
  return (Array.isArray(daily) ? daily : []).filter(isNotableWeatherDay).slice(0, 4)
}

function getWeatherNotableDayLine(day) {
  const precipitationChance = getWeatherPrecipitationChance(day)
  const high = Number(day?.high)
  const low = Number(day?.low)
  const windSpeed = Number(day?.windSpeed ?? day?.wind)
  const condition = cleanDisplayText(day?.summary || day?.condition)
  const label = cleanDisplayText(day?.label || day?.date || 'Day')
  const range = Number.isFinite(high) && Number.isFinite(low)
    ? `${Math.round(high)}\u00b0/${Math.round(low)}\u00b0`
    : ''
  const rainLabel = getWeatherRainLabel(day)
  const reason = Number.isFinite(high) && high >= 90
    ? 'Hot'
    : Number.isFinite(low) && low <= 20
      ? 'Cold'
      : Number.isFinite(windSpeed) && windSpeed >= 20
        ? 'Windy'
        : rainLabel
          ? `${rainLabel} \u00b7 ${Math.round(precipitationChance)}% rain`
          : condition

  return `${label}: ${[reason, range].filter(Boolean).join(' \u00b7 ')}`
}

function WeatherSparkline({ points }) {
  const temperatures = points.map((point) => Number(point.temperature)).filter((value) => Number.isFinite(value))

  if (temperatures.length < 2) {
    return null
  }

  let min = Math.floor(Math.min(...temperatures) - 2)
  let max = Math.ceil(Math.max(...temperatures) + 2)
  if (max - min < 8) {
    const midpoint = (min + max) / 2
    min = Math.floor(midpoint - 4)
    max = Math.ceil(midpoint + 4)
  }
  const range = Math.max(1, max - min)
  const coords = points
    .map((point, index) => {
      const temperature = Number(point.temperature)
      const x = (index / Math.max(1, points.length - 1)) * 100
      const y = 34 - ((temperature - min) / range) * 28
      return Number.isFinite(temperature) ? `${x.toFixed(1)},${y.toFixed(1)}` : ''
    })
    .filter(Boolean)
    .join(' ')

  return (
    <svg className="mt-2 h-10 w-full overflow-visible" viewBox="0 0 100 40" role="img" aria-label="Hourly temperature trend">
      <polyline points={coords} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="text-[color:var(--accent)]/80" />
    </svg>
  )
}

function WeatherFullDayChart({ points }) {
  const temperatures = points.map((point) => Number(point.temperature)).filter((value) => Number.isFinite(value))

  if (temperatures.length < 2) {
    return null
  }

  let min = Math.floor(Math.min(...temperatures) - 2)
  let max = Math.ceil(Math.max(...temperatures) + 2)
  if (max - min < 8) {
    const midpoint = (min + max) / 2
    min = Math.floor(midpoint - 4)
    max = Math.ceil(midpoint + 4)
  }
  const width = 320
  const height = 150
  const padding = { top: 14, right: 10, bottom: 34, left: 38 }
  const innerWidth = width - padding.left - padding.right
  const innerHeight = height - padding.top - padding.bottom
  const range = Math.max(1, max - min)
  const xForIndex = (index) => padding.left + (index / Math.max(1, points.length - 1)) * innerWidth
  const yForTemp = (temperature) => padding.top + (1 - ((temperature - min) / range)) * innerHeight
  const coords = points
    .map((point, index) => {
      const temperature = Number(point.temperature)
      const x = xForIndex(index)
      const y = yForTemp(temperature)
      return Number.isFinite(temperature) ? `${x.toFixed(1)},${y.toFixed(1)}` : ''
    })
    .filter(Boolean)
    .join(' ')
  const getHour = (point) => Number(String(point?.time ?? '').match(/T(\d{1,2}):/)?.[1])
  const xTicks = [0, 6, 12, 18, 23]
    .map((hour) => {
      const index = points.findIndex((point) => getHour(point) === hour)
      return index >= 0 ? { hour, index } : null
    })
    .filter(Boolean)
  const xTickLabel = (hour) => {
    if (hour === 0) return '12 AM'
    if (hour === 12) return '12 PM'
    if (hour < 12) return `${hour} AM`
    return `${hour - 12} PM`
  }
  const yTicks = [max, Math.round((max + min) / 2), min]
  const startLabel = points[0]?.timeLocal || ''
  const midLabel = points[Math.floor(points.length / 2)]?.timeLocal || ''
  const endLabel = points.at(-1)?.timeLocal || ''

  return (
    <div className="mt-3 border-t border-white/8 pt-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--text-soft)]">
          Today&apos;s temperature
        </p>
        <p className="text-[11px] text-[color:var(--text-soft)]">
          {Math.round(min)}°-{Math.round(max)}°
        </p>
      </div>
      <svg className="mt-2 h-[150px] w-full overflow-visible" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Today's temperature by time">
        <line x1={padding.left} y1={padding.top} x2={padding.left} y2={height - padding.bottom} className="stroke-white/16" strokeWidth="1" />
        <line x1={padding.left} y1={height - padding.bottom} x2={width - padding.right} y2={height - padding.bottom} className="stroke-white/16" strokeWidth="1" />
        {yTicks.map((tick) => {
          const y = yForTemp(tick)
          return (
            <g key={tick}>
              <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} className="stroke-white/8" strokeWidth="1" />
              <text x={padding.left - 8} y={y + 4} textAnchor="end" className="fill-[color:var(--text-soft)] text-[10px]">
                {tick}°
              </text>
            </g>
          )
        })}
        {xTicks.map(({ hour, index }) => {
          const x = xForIndex(index)
          return (
            <g key={hour}>
              <line x1={x} y1={height - padding.bottom} x2={x} y2={height - padding.bottom + 4} className="stroke-white/20" strokeWidth="1" />
              <text x={x} y={height - 10} textAnchor="middle" className="fill-[color:var(--text-soft)] text-[9px]">
                {xTickLabel(hour)}
              </text>
            </g>
          )
        })}
        <polyline points={coords} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="text-[color:var(--accent)]/80" />
      </svg>
      <div className="hidden">
        <span>{startLabel}</span>
        <span>{midLabel}</span>
        <span>{endLabel}</span>
      </div>
    </div>
  )
}

function WeatherPolishPanel({ suggestion }) {
  const current = suggestion.sourcePayload?.current ?? suggestion.sourcePayload?.weather?.current ?? {}
  const hourlyPoints = getWeatherHourlyPoints(suggestion)
  const notableDays = getWeatherNotableDays(suggestion)
  const daily = suggestion.sourcePayload?.daily ?? suggestion.sourcePayload?.weather?.daily ?? []
  const dayChips = (Array.isArray(daily) ? daily : []).slice(0, 2).map((day) => {
    const label = cleanDisplayText(day.label || day.date)
    const range = Number.isFinite(Number(day.high)) && Number.isFinite(Number(day.low))
      ? `${Math.round(Number(day.high))}\u00b0/${Math.round(Number(day.low))}\u00b0`
      : ''
    const condition = cleanDisplayText(day.condition || day.summary)

    return [label, range || condition].filter(Boolean).join(' · ')
  }).filter(Boolean)
  const impact = cleanDisplayText(suggestion.sourcePayload?.scheduleImpactSummary || getEvidenceValue(suggestion, 'Schedule impact'))
  const currentLine = [
    current.condition,
    Number.isFinite(Number(current.temperature)) ? `${Math.round(Number(current.temperature))}°` : '',
    Number.isFinite(Number(current.feelsLike)) ? `feels like ${Math.round(Number(current.feelsLike))}°` : '',
  ].filter(Boolean).join(' · ')

  return (
    <div className="rounded-[16px] border border-white/8 bg-white/[0.035] px-3 py-3">
      {currentLine ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-[color:var(--text-primary)]">{currentLine}</p>
          {impact ? <span className="rounded-full bg-white/6 px-2 py-1 text-[11px] text-[color:var(--text-soft)]">{impact}</span> : null}
        </div>
      ) : null}
      {dayChips.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {dayChips.map((chip) => (
            <span key={chip} className="rounded-full border border-white/8 bg-white/5 px-2 py-1 text-[11px] text-[color:var(--text-muted)]">
              {chip}
            </span>
          ))}
        </div>
      ) : null}
      <WeatherSparkline points={hourlyPoints} />
      {hourlyPoints.length ? (
        <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {hourlyPoints.map((point) => (
            <span key={`${point.timeLocal || point.time}-${point.temperature}`} className="rounded-[10px] bg-white/5 px-2 py-1 text-[11px] text-[color:var(--text-muted)]">
              {point.timeLocal || point.time} · {Number.isFinite(Number(point.temperature)) ? `${Math.round(Number(point.temperature))}°` : cleanDisplayText(point.condition)}
            </span>
          ))}
        </div>
      ) : null}
      {notableDays.length ? (
        <div className="mt-3 space-y-1 border-t border-white/8 pt-2 text-xs text-[color:var(--text-muted)]">
          {notableDays.map((day) => (
            <p key={`${day.label || day.date}-${day.summary || day.condition}`}>
              {getWeatherNotableDayLine(day)}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function WeatherPolishPanelV2({ suggestion }) {
  const current = suggestion.sourcePayload?.current ?? suggestion.sourcePayload?.weather?.current ?? {}
  const fullDayPoints = getWeatherFullDayPoints(suggestion)
  const notableDays = getWeatherNotableDays(suggestion)
  const location = cleanDisplayText(suggestion.sourcePayload?.weather?.location || suggestion.sourcePayload?.weatherDiagnostic?.location)
  const hourlyPoints = fullDayPoints
  const daily = notableDays
  const impact = getAiEnhancementText(suggestion, 'weatherImpactLabel') || (Number(current.high) >= 90
    ? 'Hot today; keep outdoor blocks short.'
    : cleanDisplayText(suggestion.sourcePayload?.scheduleImpactSummary || getEvidenceValue(suggestion, 'Schedule impact')) || 'No major weather issues coming up.')
  const currentCondition = cleanDisplayText(current.condition || suggestion.sourcePayload?.weather?.condition || suggestion.title)
  const currentTemp = Number.isFinite(Number(current.temperature)) ? `${Math.round(Number(current.temperature))}°` : ''
  const feelsLike = Number.isFinite(Number(current.feelsLike)) ? `feels ${Math.round(Number(current.feelsLike))}°` : ''
  const high = Number(current.high)
  const low = Number(current.low)
  const dailyRows = (notableDays.length ? notableDays : (Array.isArray(daily) ? daily : []).slice(0, 2))
    .slice(0, 4)
    .map((day) => {
      const label = cleanDisplayText(day.label || day.date)
      const range = Number.isFinite(Number(day.high)) && Number.isFinite(Number(day.low))
        ? `${Math.round(Number(day.high))}\u00b0/${Math.round(Number(day.low))}\u00b0`
        : ''
      const chance = getWeatherPrecipitationChance(day)
      const rain = getWeatherRainLabel(day)
      const condition = cleanDisplayText(day.condition || day.summary)
      const outlierReason = cleanDisplayText(day.reasonIncludedAsOutlier)
      const useful = Number.isFinite(Number(day.high)) && Number(day.high) >= 90
        ? 'Hot'
        : rain
          ? `${rain} · active-hours chance ${Math.round(chance)}%`
          : outlierReason || condition

      return [label, useful, range].filter(Boolean).join(' · ')
    })

  if (!currentCondition && !hourlyPoints.length && !dailyRows.length) {
    return <WeatherPolishPanel suggestion={suggestion} />
  }

  return (
    <div className="rounded-[14px] border border-white/8 bg-white/[0.035] px-3 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold leading-tight text-[color:var(--text-primary)]">
            {currentCondition || 'Weather'}
          </p>
          <p className="mt-1 text-xs leading-5 text-[color:var(--text-muted)]">
            {[location, currentTemp, feelsLike].filter(Boolean).join(' · ')}
          </p>
          <p className="mt-0.5 text-xs leading-5 text-[color:var(--text-muted)]">
            {[Number.isFinite(high) ? `High ${Math.round(high)}°` : '', Number.isFinite(low) ? `Low ${Math.round(low)}°` : ''].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>

      {hourlyPoints.length ? (
        <div className="mt-3 border-t border-white/8 pt-3">
          <p className="sr-only">
            Today&apos;s temperature
          </p>
          <WeatherFullDayChart points={hourlyPoints} />
          <div className="hidden">
            {hourlyPoints.slice(0, 6).map((point) => (
              <span key={`${point.timeLocal || point.time}-${point.temperature}`} className="rounded-[10px] bg-white/5 px-2 py-1 text-[11px] text-[color:var(--text-muted)]">
                {point.timeLocal || point.time} · {Number.isFinite(Number(point.temperature)) ? `${Math.round(Number(point.temperature))}\u00b0` : cleanDisplayText(point.condition)}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {dailyRows.length ? (
        <div className="mt-3 space-y-1 border-t border-white/8 pt-2 text-xs text-[color:var(--text-muted)]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--text-soft)]">
            Upcoming weather
          </p>
          {dailyRows.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ) : (
        <div className="mt-3 space-y-1 border-t border-white/8 pt-2 text-xs text-[color:var(--text-muted)]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--text-soft)]">
            Upcoming weather
          </p>
          <p>No notable weather in the next few days.</p>
        </div>
      )}

      <p className="mt-3 border-t border-white/8 pt-2 text-xs leading-5 text-[color:var(--text-muted)]">
        {impact}
      </p>
    </div>
  )
}

function HealthPolishPanel({ suggestion }) {
  const payload = suggestion.sourcePayload ?? {}
  const workoutToday = getHealthWorkoutTodayValue(suggestion)
  const enoughTimeForWorkout = Boolean(payload.workoutPlanning?.enoughTimeForWorkout)
  const recovery = cleanDisplayText(payload.recovery?.statusLabel || payload.readiness?.label)
  const strain = cleanDisplayText(payload.strain?.statusLabel)
  const sleep = cleanDisplayText(payload.sleep?.statusLabel)
  const sleepDuration = Number.isFinite(Number(payload.sleep?.durationHours))
    ? `${Number(payload.sleep.durationHours).toFixed(1)} hr`
    : ''
  const latestWorkout = payload.workouts?.latestWorkoutToday ?? payload.workouts?.latestToday ?? {}
  const latestWorkoutLine = [
    cleanDisplayText(latestWorkout.sportName || latestWorkout.type || latestWorkout.name),
    latestWorkout.durationMinutes ? `${latestWorkout.durationMinutes} min` : '',
  ].filter(Boolean).join(' · ')
  const todayUse = getAiEnhancementText(suggestion, 'whoopPlanningLabel') || (workoutToday
    ? 'Training is covered. Keep later activity light: walking, mobility, or stretching.'
    : enoughTimeForWorkout
      ? 'Choose a normal workout, climb, lift, walk, or mobility block based on time available.'
      : 'Too late for a normal workout. Mobility, stretching, or a short walk only if useful.')

  return (
    <div className="rounded-[16px] border border-white/8 bg-white/[0.035] px-3 py-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <p className="text-sm text-[color:var(--text-primary)]">
          <span className="block text-[11px] uppercase tracking-[0.14em] text-[color:var(--text-soft)]">Training</span>
          {workoutToday ? 'Workout logged today.' : 'No workout logged today.'}
        </p>
        {recovery ? (
          <p className="text-sm text-[color:var(--text-primary)]">
            <span className="block text-[11px] uppercase tracking-[0.14em] text-[color:var(--text-soft)]">Recovery</span>
            {recovery}
          </p>
        ) : null}
        {strain ? (
          <p className="text-sm text-[color:var(--text-primary)]">
            <span className="block text-[11px] uppercase tracking-[0.14em] text-[color:var(--text-soft)]">Strain</span>
            {strain}
          </p>
        ) : null}
        {sleep || sleepDuration ? (
          <p className="text-sm text-[color:var(--text-primary)]">
            <span className="block text-[11px] uppercase tracking-[0.14em] text-[color:var(--text-soft)]">Sleep</span>
            {joinDisplayParts([sleep, sleepDuration])}
          </p>
        ) : null}
      </div>
      {latestWorkoutLine ? (
        <p className="mt-2 text-xs leading-5 text-[color:var(--text-muted)]">
          <span className="text-[color:var(--text-soft)]">Latest workout:</span> {latestWorkoutLine}
        </p>
      ) : null}
      <p className="mt-2 text-xs leading-5 text-[color:var(--text-muted)]">
        <span className="text-[color:var(--text-soft)]">Today&apos;s use:</span> {todayUse}
      </p>
    </div>
  )
}

function DiningPolishPanel({ suggestion }) {
  const halls = suggestion.sourcePayload?.halls ?? []
  const options = halls.flatMap((hall) =>
    (hall.mainOptions ?? []).map((item) => hall.hall ? `${hall.hall}: ${item}` : item),
  ).slice(0, 5)

  if (!options.length) {
    return null
  }

  return (
    <div className="rounded-[16px] border border-white/8 bg-white/[0.035] px-3 py-3">
      <div className="flex flex-wrap gap-1.5">
        {options.map((item) => (
          <span key={item} className="rounded-full border border-white/8 bg-white/5 px-2 py-1 text-[11px] text-[color:var(--text-muted)]">
            {item}
          </span>
        ))}
      </div>
    </div>
  )
}

function BrownEventPolishPanel({ suggestion }) {
  const when = getDetailItemsByTitle(suggestion, /^When$/i)[0] || formatEventDate(suggestion.dueDate)
  const location = getDetailItemsByTitle(suggestion, /^Location$/i)[0] || getEvidenceValue(suggestion, 'Location')
  const why = getDetailItemsByTitle(suggestion, /^Why/i)[0] || getEvidenceValue(suggestion, 'Matches')
  const summary = getDetailItemsByTitle(suggestion, /^Summary$/i)[0]
  const eventUrl = getCardSourceUrl(suggestion)
  const eventFitLabel = getAiEnhancementText(suggestion, 'eventFitLabel')

  return (
    <div className="rounded-[16px] border border-white/8 bg-white/[0.035] px-3 py-3 text-sm leading-5">
      {when ? <p><span className="text-[color:var(--text-soft)]">When:</span> {when}</p> : null}
      {location ? <p><span className="text-[color:var(--text-soft)]">Location:</span> {location}</p> : null}
      {why ? <p className="mt-1 text-[color:var(--text-muted)]">{why}</p> : null}
      {summary ? <p className="mt-1 line-clamp-2 text-[color:var(--text-muted)]">{summary}</p> : null}
      {eventFitLabel ? <p className="mt-2 text-xs text-[color:var(--text-primary)]">{eventFitLabel}</p> : null}
      {eventUrl ? (
        <a
          href={eventUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex rounded-full border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-[color:var(--text-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--text-primary)]"
          data-no-card-toggle
        >
          Open event
        </a>
      ) : (
        <p className="mt-2 text-xs text-[color:var(--text-soft)]">Open event</p>
      )}
    </div>
  )
}

function CardPolishPanel({ suggestion, template }) {
  const cardType = normalizeCardKind(suggestion.cardType)
  const explicitKind = getExplicitCardKind(suggestion)

  if (explicitKind === 'today_schedule') {
    return <TodaySchedulePlanPanel suggestion={suggestion} />
  }

  if (explicitKind === 'lookahead_schedule') {
    return <LookAheadPlanPanel suggestion={suggestion} />
  }

  if (cardType === 'application') {
    return <ApplicationStagePanel suggestion={suggestion} template={template} />
  }

  if (cardType === 'exam') {
    return <ExamTopicPolishPanel suggestion={suggestion} />
  }

  if (['assignment', 'project', 'admin', 'topic'].includes(cardType)) {
    return <ActionPolishPanel suggestion={suggestion} template={template} />
  }

  if (cardType === 'weather') {
    return <WeatherPolishPanelV2 suggestion={suggestion} />
  }

  if (cardType === 'health') {
    return <HealthPolishPanel suggestion={suggestion} />
  }

  if (cardType === 'dining') {
    return <DiningPolishPanel suggestion={suggestion} />
  }

  if (cardType === 'brown_event') {
    return <BrownEventPolishPanel suggestion={suggestion} />
  }

  return null
}

function getPolishedExpandedSections(suggestion, expandedSections) {
  const cardType = normalizeCardKind(suggestion.cardType)
  const hiddenTitlePatterns = ['Source']

  if (['assignment', 'project', 'admin', 'application', 'topic'].includes(cardType)) {
    hiddenTitlePatterns.push('Progress', 'Status', 'Next move', 'Next step', 'Last moved', 'Last step', 'Details')
  }

  if (cardType === 'exam') {
    hiddenTitlePatterns.push('Topics')
  }

  if (['weather', 'health', 'dining', 'brown_event'].includes(cardType)) {
    hiddenTitlePatterns.push('Current', 'Hourly', 'Weather of note', 'Schedule impact', 'Training', 'Training status', 'Recovery', 'Strain', 'Sleep', 'Latest workout', "Today's use", 'Options', 'Notes', 'When', 'Location', "Why it's here", 'Summary', 'Action', 'Details')
  }

  return expandedSections.filter((section) => {
    const title = String(section.title ?? '').trim()
    return !hiddenTitlePatterns.some((pattern) => title.toLowerCase() === pattern.toLowerCase())
  })
}

function isSourceDetailSection(section) {
  return /^sources?$/i.test(String(section?.title ?? '').trim())
}

function isAiInsightCard(suggestion) {
  return (
    suggestion.source === 'Ask Signal' ||
    suggestion.source === 'Ask Northline' ||
    suggestion.source === 'AI Insight' ||
    suggestion.source === 'Daily AI Briefing' ||
    suggestion.source === 'Week Ahead Forecast' ||
    String(suggestion.sourceStatus ?? '').includes('AI insight') ||
    String(suggestion.sourceStatus ?? '').includes('Daily AI Briefing') ||
    String(suggestion.sourceStatus ?? '').includes('Week Ahead Forecast') ||
    String(suggestion.sourceStatus ?? '').includes('Ask Signal') ||
    String(suggestion.sourceStatus ?? '').includes('Ask Northline') ||
    String(suggestion.sourceStatus ?? '').includes('AI briefing') ||
    String(suggestion.sourceStatus ?? '').includes('Week Ahead') ||
    suggestion.sourcesUsed?.includes('AI Briefing') ||
    suggestion.sourcesUsed?.includes('Week Ahead Forecast')
  )
}

function compactAiInlineText(value, maxLength = 140) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()

  if (!text) {
    return ''
  }

  if (text.length <= maxLength) {
    return text.replace(/\.\.\.$/, '.')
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

function normalizeAiInlineText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function getInlineAiInsightDisplay(suggestion = {}) {
  if (shouldSuppressWaitingAiEnhancements(suggestion)) {
    return null
  }

  if (getExplicitCardKind(suggestion) === 'lookahead_schedule') {
    return null
  }

  if (hasNativeAiEnhancement(suggestion)) {
    return null
  }

  const objectInsight = suggestion.aiInsight && typeof suggestion.aiInsight === 'object'
    ? suggestion.aiInsight
    : {}
  const stringInsight = typeof suggestion.aiInsight === 'string' ? suggestion.aiInsight : ''
  const fallbackSuggestion = getAiEnhancementText(suggestion, 'fallbackSuggestion')
  const insight = normalizeAiInlineText(fallbackSuggestion || objectInsight.insight || stringInsight)
  const suggestedMove = compactAiInlineText(
    suggestion.aiSuggestedMove || objectInsight.suggestedMove,
    85,
  )
  const cleanupSuggestion = compactAiInlineText(
    suggestion.aiCleanupSuggestion || objectInsight.cleanupSuggestion,
    85,
  )
  const reason = compactAiInlineText(
    suggestion.aiReason || objectInsight.reason,
    120,
  )
  const priorityHint = ['low', 'medium', 'high'].includes(
    String(suggestion.aiPriorityHint || objectInsight.priorityHint || '').toLowerCase(),
  )
    ? String(suggestion.aiPriorityHint || objectInsight.priorityHint).toLowerCase()
    : ''

  if (!insight && !suggestedMove && !cleanupSuggestion) {
    return null
  }

  const primaryText =
    insight ||
    suggestedMove ||
    cleanupSuggestion
  const nextText = ''

  return {
    insight,
    suggestedMove: nextText,
    cleanupSuggestion,
    reason,
    priorityHint,
    primaryText,
  }
}

const cardToggleIgnoreSelector = [
  'a',
  'button',
  'input',
  'textarea',
  'select',
  'option',
  'summary',
  'label',
  '[role="button"]',
  '[role="menuitem"]',
  '[aria-haspopup]',
  '[data-no-card-toggle]',
].join(',')

function shouldIgnoreCardToggle(target, currentTarget) {
  if (!(target instanceof Element)) {
    return true
  }

  const ignoredElement = target.closest(cardToggleIgnoreSelector)

  return Boolean(
    ignoredElement &&
      ignoredElement !== currentTarget &&
      currentTarget.contains(ignoredElement),
  )
}

function CardActionMenu({
  feedbackEntry,
  onClose,
  onFeedbackChange,
  onFeedbackClear,
  onSnooze,
  showFeedbackControls,
  suggestion,
}) {
  const isBrownEventCard = normalizeCardKind(suggestion.cardType) === 'brown_event'
  const sourceUrl = isBrownEventCard ? null : getCardSourceUrl(suggestion)
  const canShowSnooze = canSnoozeCard(suggestion)
  const snoozeOptions = getSnoozePresetOptions(suggestion)
  const SnoozeIcon = commonIconMap.snooze
  const SourceIcon = commonIconMap.source
  const FeedbackIcon = commonIconMap.promptCard
  const ClearIcon = commonIconMap.clearFeedback

  const handleOpenSource = () => {
    if (!sourceUrl) {
      return
    }

    window.open(sourceUrl, '_blank', 'noopener,noreferrer')
    onClose()
  }

  return (
    <div
      className="mt-2.5 rounded-[18px] border border-white/8 bg-black/12 px-2.5 py-2"
      data-no-card-toggle
    >
      {canShowSnooze ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 px-1 text-[11px] text-[color:var(--text-soft)]">
            {createElement(SnoozeIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
            Snooze
          </span>
          {snoozeOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              className="rounded-full border border-white/8 bg-white/5 px-2 py-1 text-[11px] text-[color:var(--text-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-45"
              onClick={() => {
                onSnooze(suggestion, option.untilIso)
                onClose()
              }}
              disabled={option.disabled}
              title={option.disabledReason || option.label}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}

      {sourceUrl ? (
        <div className={`${canShowSnooze ? 'mt-2' : ''} flex flex-wrap items-center gap-1.5`}>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/8 bg-white/5 px-2.5 py-1.5 text-[11px] text-[color:var(--text-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--text-primary)]"
            onClick={handleOpenSource}
          >
            {createElement(SourceIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
            Open source
          </button>
        </div>
      ) : null}

      {showFeedbackControls ? (
        <div className="mt-2 border-t border-white/8 pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 px-1 text-[11px] text-[color:var(--text-soft)]">
              {createElement(FeedbackIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
              Feedback
            </span>
            {INSIGHT_FEEDBACK_OPTIONS.map((option) => {
              const isSelected = feedbackEntry?.value === option.value
              const OptionIcon = commonIconMap[option.icon] ?? commonIconMap.handled

              return (
                <button
                  key={option.value}
                  type="button"
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-full border text-[11px] transition duration-200 ${
                    isSelected
                      ? 'border-emerald-200/30 bg-emerald-200/12 text-[color:var(--text-primary)]'
                      : 'border-white/8 bg-white/5 text-[color:var(--icon-muted)] hover:border-white/18 hover:text-[color:var(--icon-primary)]'
                  }`}
                  onClick={() => {
                    onFeedbackChange(suggestion, option.value)
                    onClose()
                  }}
                  aria-label={option.label}
                  aria-pressed={isSelected}
                  title={option.label}
                >
                  {createElement(OptionIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
                  <span className="sr-only">{option.label}</span>
                </button>
              )
            })}
            {feedbackEntry ? (
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-black/10 text-[color:var(--icon-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--icon-primary)]"
                onClick={() => {
                  onFeedbackClear(suggestion)
                  onClose()
                }}
                aria-label="Clear feedback"
                title="Clear feedback"
              >
                {createElement(ClearIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
                <span className="sr-only">Clear feedback</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function SuggestionCard({
  expanded,
  feedbackEntry,
  isFocusActive,
  onAiQuestionAnswer,
  onDismiss,
  onFeedbackChange,
  onFeedbackClear,
  onMarkHandled,
  onSnooze,
  onStartFocus,
  onToggle,
  renderIndex = null,
  renderSection = '',
  showFeedbackControls,
  suggestion,
}) {
  const [isActionMenuOpen, setIsActionMenuOpen] = useState(false)
  const [questionAnswer, setQuestionAnswer] = useState('')
  const [scheduleSubtitleNow, setScheduleSubtitleNow] = useState(() => new Date())
  const cardRef = useRef(null)
  const DismissIcon = commonIconMap.close
  const FocusIcon = commonIconMap.focus
  const HandledIcon = commonIconMap.handled
  const MoreIcon = commonIconMap.more
  const SourceIcon = commonIconMap.source
  const isAiInsight = isAiInsightCard(suggestion)
  const inlineAiInsight = getInlineAiInsightDisplay(suggestion)
  const suppressWaitingAi = shouldSuppressWaitingAiEnhancements(suggestion)
  const isNotificationAiCard = Boolean(suggestion.sourcePayload?.aiGenerated)
  const isAiQuestionCard = Boolean(suggestion.sourcePayload?.aiQuestion)
  const template = isAiInsight && !isNotificationAiCard ? null : getRoutedNotificationTemplate(suggestion)
  const CategoryIcon = template?.icon || getSuggestionIcon(suggestion) || commonIconMap.panelTitle
  const isBrownEventCard = normalizeCardKind(suggestion.cardType) === 'brown_event'
  const sourceUrl = isBrownEventCard ? null : getCardSourceUrl(suggestion)
  const showStartFocus = expanded && canStartFocusFromCard(suggestion)
  const canShowFeedbackControls =
    showFeedbackControls &&
    isAiInsight &&
    typeof onFeedbackChange === 'function' &&
    typeof onFeedbackClear === 'function'
  const feedbackLabel = feedbackEntry ? INSIGHT_FEEDBACK_LABELS[feedbackEntry.value] : ''
  const FeedbackSelectedIcon = commonIconMap.handled
  const displayTitle = template?.title || cleanDisplayTitle(suggestion)
  const hasLiveScheduleSubtitle = Boolean(
    getAiScheduleBlock(suggestion) &&
    ((isDailyAiBriefingV2Card(suggestion) && suggestion.cardType === 'schedule') ||
      suggestion.sourcePayload?.scheduleCandidateBlock),
  )
  const rawCompactSubtitle = template?.subtitle || getCompactSubtitle(suggestion, scheduleSubtitleNow)
  const compactSubtitle = suppressWaitingAi
    ? cleanDisplayText(rawCompactSubtitle)
        .replace(/\s*(?:·|-)\s*Oldest waiting .*$/i, '')
        .replace(/\s*(?:·|-)\s*\d+\s+days old\s+.*$/i, '')
        .trim()
    : rawCompactSubtitle
  const sourceFreshness = template?.source || getSourceFreshness(suggestion)
  const tags = Array.isArray(template?.visibleTags)
    ? template.visibleTags.slice(0, 2)
    : getSuggestionTags(suggestion)
  const hasAiEnrichment = Boolean(
    !isAiInsight &&
      !suppressWaitingAi &&
      (
        hasAnyAiEnhancement(suggestion) ||
        inlineAiInsight ||
        suggestion.aiSuggestedMove ||
        suggestion.aiCleanupSuggestion ||
        suggestion.aiSuppressionSuggestion
      ),
  )
  const displayTags = (hasAiEnrichment || isAiQuestionCard)
    ? [...tags.filter((tag) => tag !== 'AI' && tag !== AI_REVIEWED_TAG), AI_REVIEWED_TAG]
    : tags
  const rawExpandedSections = template ? makeExpandedSections(template) : getExpandedSections(suggestion)
  const nativeExpandedSections = applyNativeEnhancementsToExpandedSections(suggestion, rawExpandedSections)
  const expandedSections = template ? getPolishedExpandedSections(suggestion, nativeExpandedSections) : nativeExpandedSections
  const explicitKind = getExplicitCardKind(suggestion)
  const polishPanel = template || ['today_schedule', 'lookahead_schedule'].includes(explicitKind)
    ? <CardPolishPanel suggestion={suggestion} template={template ?? {}} />
    : null

  const handleDismiss = () => {
    onDismiss()
  }

  const handleCardToggle = (event) => {
    if (shouldIgnoreCardToggle(event.target, event.currentTarget)) {
      return
    }

    const selectedText = window.getSelection?.().toString()

    if (selectedText) {
      return
    }

    onToggle()
  }

  const handleCardKeyDown = (event) => {
    if (event.target !== event.currentTarget) {
      return
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onToggle()
    }
  }

  const handleStartFocus = (options = {}) => {
    onStartFocus(suggestion, options)
  }

  const handleQuestionAnswerSubmit = (event) => {
    event.preventDefault()
    onAiQuestionAnswer?.(suggestion, questionAnswer)
    setQuestionAnswer('')
  }

  useEffect(() => {
    if (!hasLiveScheduleSubtitle) {
      return undefined
    }

    const interval = window.setInterval(() => {
      setScheduleSubtitleNow(new Date())
    }, 30000)

    return () => window.clearInterval(interval)
  }, [hasLiveScheduleSubtitle])

  useEffect(() => {
    if (!isActionMenuOpen) {
      return undefined
    }

    const handlePointerDown = (event) => {
      if (!cardRef.current?.contains(event.target)) {
        setIsActionMenuOpen(false)
      }
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsActionMenuOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isActionMenuOpen])

  return (
    <article
      ref={cardRef}
      className="min-w-0 max-w-full cursor-pointer rounded-[20px] border border-white/8 bg-white/4 px-3.5 py-3 backdrop-blur-xl transition duration-300 hover:bg-white/6 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)]"
      data-notification-card-id={suggestion.id}
      data-notification-card-title={displayTitle}
      data-notification-card-type={normalizeCardKind(suggestion.cardType) || getCategoryTag(suggestion)}
      data-notification-render-index={renderIndex ?? undefined}
      data-notification-section={renderSection || undefined}
      data-ai-native-enhancement-types={hasAnyAiEnhancement(suggestion) ? getAiEnhancementTypes(suggestion).join(',') : undefined}
      onClick={handleCardToggle}
      onKeyDown={handleCardKeyDown}
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] border border-white/8 bg-white/5 text-[color:var(--icon-primary)]">
          {createElement(CategoryIcon, { className: 'h-5 w-5', strokeWidth: 1.8 })}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] uppercase tracking-[0.16em]">
                {displayTags.map((tag, index) => (
                  <span
                    key={`${suggestion.id}-tag-${tag}`}
                    title={tag === AI_REVIEWED_TAG ? 'AI insight' : undefined}
                    className={
                      tag === AI_REVIEWED_TAG
                        ? 'rounded-full border border-emerald-100/16 bg-emerald-100/8 px-1.5 py-0.5 text-[color:var(--text-muted)]'
                        : index === 0
                        ? `rounded-full px-1.5 py-0.5 font-semibold ${getStatusTagClasses(tag)}`
                        : 'rounded-full border border-white/8 bg-white/4 px-1.5 py-0.5 text-[color:var(--text-muted)]'
                    }
                  >
                    {tag}
                  </span>
                ))}
              </div>

              <h3
                className="mt-1 truncate text-[15px] font-semibold tracking-[-0.02em] text-[color:var(--text-primary)]"
              >
                {displayTitle}
              </h3>
              {compactSubtitle ? (
                <p className="mt-0.5 min-w-0 max-w-full truncate text-[12px] text-[color:var(--text-muted)]">
                  {compactSubtitle}
                </p>
              ) : null}
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[color:var(--text-soft)]">
                {sourceFreshness ? <span>{sourceFreshness}</span> : <span>{getDisplaySource(suggestion.source)}</span>}
                {feedbackLabel ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/18 bg-emerald-200/10 px-1.5 py-0.5 text-[10px] text-[color:var(--text-muted)]">
                    {createElement(FeedbackSelectedIcon, {
                      className: 'h-3 w-3 text-emerald-100/85',
                      strokeWidth: 1.8,
                    })}
                    Feedback: {feedbackLabel}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="grid shrink-0 grid-cols-3 gap-1" data-no-card-toggle>
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:text-[color:var(--icon-primary)]"
                onClick={() => setIsActionMenuOpen((currentState) => !currentState)}
                aria-expanded={isActionMenuOpen}
                aria-label={`Actions for ${suggestion.title}`}
                title="Actions"
              >
                {createElement(MoreIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
              </button>
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:text-[color:var(--icon-primary)]"
                onClick={() => onMarkHandled(suggestion)}
                aria-label={`Mark handled: ${suggestion.title}`}
                title="Mark handled"
              >
                {createElement(HandledIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
              </button>
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:text-[color:var(--icon-primary)]"
                onClick={handleDismiss}
                aria-label={`Dismiss ${suggestion.title}`}
                title="Dismiss"
              >
                {createElement(DismissIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
              </button>
            </div>
          </div>
        </div>
      </div>

      {isActionMenuOpen ? (
        <div className="mt-2.5 ml-14 min-w-0 max-w-full">
          <CardActionMenu
            feedbackEntry={feedbackEntry}
            onClose={() => setIsActionMenuOpen(false)}
            onFeedbackChange={onFeedbackChange}
            onFeedbackClear={onFeedbackClear}
            onSnooze={onSnooze}
            showFeedbackControls={canShowFeedbackControls}
            suggestion={suggestion}
          />
        </div>
      ) : null}

      {inlineAiInsight ? (
        <div
          className="mt-2 ml-14 rounded-[12px] border border-emerald-100/10 bg-emerald-100/6 px-2.5 py-1.5 text-[12px] leading-5 text-[color:var(--text-muted)]"
          data-ai-inline-insight-card-id={suggestion.id}
          data-ai-inline-insight-text={inlineAiInsight.insight || inlineAiInsight.primaryText}
          data-no-card-toggle
        >
          <div className="flex items-start gap-1.5">
            <div className="min-w-0 whitespace-normal break-words">
              <p className="inline text-[11px] font-semibold text-emerald-100/82">
                {AI_REVIEWED_TAG}
              </p>
              <p className="ml-1.5 inline font-medium text-[color:var(--text-primary)]">
                {inlineAiInsight.primaryText}
              </p>
              {inlineAiInsight.suggestedMove && inlineAiInsight.suggestedMove !== inlineAiInsight.primaryText ? (
                <p className="mt-0.5 text-[11px] text-[color:var(--text-soft)]">
                  Next: {inlineAiInsight.suggestedMove}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {expanded ? (
        <div className="mt-2.5 ml-14 min-w-0 max-w-full border-t border-white/8 pt-2.5">
          {polishPanel ? <div className="mb-2.5">{polishPanel}</div> : null}
          {expandedSections.map((section) => (
            <DetailSection
              key={`${suggestion.id}-detail-${section.title}`}
              section={section}
            />
          ))}
          {isAiQuestionCard ? (
            <form
              className="mt-3 rounded-[14px] border border-emerald-100/10 bg-emerald-100/6 p-3"
              onSubmit={handleQuestionAnswerSubmit}
              data-no-card-toggle
            >
              <label className="block text-xs font-semibold text-emerald-100/82">
                Save answer to AI context
                <textarea
                  className="mt-2 min-h-20 w-full resize-y rounded-xl border border-white/10 bg-black/10 px-3 py-2 text-sm leading-5 text-[color:var(--text-primary)] outline-none placeholder:text-[color:var(--text-soft)] focus:border-emerald-100/25"
                  value={questionAnswer}
                  onChange={(event) => setQuestionAnswer(event.target.value)}
                  placeholder="Type a short answer..."
                />
              </label>
              {suggestion.sourcePayload?.memoryUpdateSuggested ? (
                <p className="mt-2 text-xs leading-5 text-[color:var(--text-soft)]">
                  Suggested context update: {suggestion.sourcePayload.memoryUpdateSuggested}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="submit"
                  className="rounded-full border border-emerald-100/15 bg-emerald-100/10 px-3 py-2 text-xs font-medium text-[color:var(--text-primary)] transition duration-200 hover:border-emerald-100/25"
                >
                  Save to AI context
                </button>
                <button
                  type="button"
                  className="rounded-full border border-white/10 px-3 py-2 text-xs text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
                  onClick={handleDismiss}
                >
                  Dismiss
                </button>
              </div>
            </form>
          ) : null}
          {sourceUrl ? (
            <div
              className="mt-3 flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1 border-t border-white/8 pt-2.5 text-[11px] leading-4 text-[color:var(--text-soft)] [overflow-wrap:anywhere]"
              data-no-card-toggle={sourceUrl ? true : undefined}
            >
              <a
                href={sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--icon-primary)]"
                aria-label={`Open source for ${suggestion.title}`}
                title="Open source"
                data-no-card-toggle
              >
                {createElement(SourceIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
                <span className="sr-only">Open source</span>
              </a>
            </div>
          ) : null}
          {showStartFocus ? (
            <div
              className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/8 pt-3"
              data-no-card-toggle
            >
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/6 px-3 py-2 text-xs font-medium text-[color:var(--text-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-45"
                onClick={() => handleStartFocus()}
                disabled={isFocusActive}
                aria-label="Start Focus"
                title={isFocusActive ? 'Focus timer already active' : 'Start Focus'}
              >
                {createElement(FocusIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
                Start Focus
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

const MemoizedSuggestionCard = memo(SuggestionCard, (previousProps, nextProps) =>
  previousProps.suggestion === nextProps.suggestion &&
  previousProps.expanded === nextProps.expanded &&
  previousProps.feedbackEntry === nextProps.feedbackEntry &&
  previousProps.isFocusActive === nextProps.isFocusActive &&
  previousProps.onAiQuestionAnswer === nextProps.onAiQuestionAnswer &&
  previousProps.renderIndex === nextProps.renderIndex &&
  previousProps.renderSection === nextProps.renderSection &&
  previousProps.showFeedbackControls === nextProps.showFeedbackControls
)

function NotificationRenderErrorState({ errorMessage, compact = false }) {
  return (
    <div className={`flex ${compact ? '' : 'min-h-full'} items-center justify-center rounded-[24px] border border-dashed border-rose-200/18 bg-rose-950/12 p-6 text-center`}>
      <div className="max-w-[18rem]">
        <p className="text-base font-semibold text-[color:var(--text-primary)]">
          Unable to render notifications
        </p>
        {import.meta.env?.DEV && errorMessage ? (
          <p className="mt-2 text-xs leading-5 text-[color:var(--text-muted)] [overflow-wrap:anywhere]">
            {errorMessage}
          </p>
        ) : null}
      </div>
    </div>
  )
}

class NotificationTabErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { errorMessage: '' }
  }

  static getDerivedStateFromError(error) {
    return { errorMessage: sanitizeRenderErrorMessage(error) }
  }

  componentDidCatch(error, errorInfo) {
    this.props.onRenderError?.(error, errorInfo)
  }

  componentDidUpdate(previousProps) {
    if (previousProps.resetKey !== this.props.resetKey && this.state.errorMessage) {
      this.setState({ errorMessage: '' })
    }
  }

  render() {
    if (this.state.errorMessage) {
      return <NotificationRenderErrorState errorMessage={this.state.errorMessage} />
    }

    return this.props.children
  }
}

class NotificationCardErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { errorMessage: '' }
  }

  static getDerivedStateFromError(error) {
    return { errorMessage: sanitizeRenderErrorMessage(error) }
  }

  componentDidCatch(error, errorInfo) {
    this.props.onRenderError?.(error, errorInfo)
  }

  componentDidUpdate(previousProps) {
    if (previousProps.resetKey !== this.props.resetKey && this.state.errorMessage) {
      this.setState({ errorMessage: '' })
    }
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <NotificationRenderErrorState
          compact
          errorMessage={this.state.errorMessage}
        />
      )
    }

    return this.props.children
  }
}

function SourceNotificationGroups({
  expandedIds,
  groupCollapseState,
  isAllSearchActive,
  isFocusActive,
  onAiQuestionAnswer,
  onDismiss,
  onFeedbackChange,
  onFeedbackClear,
  onMarkHandled,
  onRenderError,
  onSnooze,
  onStartFocus,
  onToggle,
  onToggleGroupCollapsed,
  sourceGroups,
}) {
  return sourceGroups.map((group) => {
    const isCollapsed = isAllSearchActive
      ? false
      : isGroupCollapsed(group.name, groupCollapseState)

    return (
      <section
        key={group.name}
        className="min-w-0 space-y-2"
        data-notification-section-group={group.name}
      >
        <SourceGroupHeader
          group={group}
          isCollapsed={isCollapsed}
          onToggleCollapsed={() => onToggleGroupCollapsed(group.name)}
        />
        {!isCollapsed
          ? group.suggestions.map((suggestion, index) => (
              <NotificationCardErrorBoundary
                key={suggestion.id}
                onRenderError={onRenderError}
                resetKey={`${group.name}:${suggestion.id}:${suggestion.updatedAt ?? ''}`}
              >
                <MemoizedSuggestionCard
                  expanded={Boolean(expandedIds?.[suggestion.id])}
                  feedbackEntry={null}
                  isFocusActive={isFocusActive}
                  onAiQuestionAnswer={onAiQuestionAnswer}
                  onDismiss={() => onDismiss(suggestion)}
                  onFeedbackChange={onFeedbackChange}
                  onFeedbackClear={onFeedbackClear}
                  onMarkHandled={onMarkHandled}
                  onSnooze={onSnooze}
                  onStartFocus={onStartFocus}
                  onToggle={() => onToggle(suggestion.id)}
                  renderIndex={index}
                  renderSection={group.name}
                  showFeedbackControls={false}
                  suggestion={suggestion}
                />
              </NotificationCardErrorBoundary>
            ))
          : null}
      </section>
    )
  })
}

function buildSnoozeDiagnostic(cards, routedEntries = []) {
  const routeById = new Map(
    routedEntries.map((entry) => [String(entry.suggestion?.id ?? ''), entry.route]),
  )
  const diagnosticCards = (Array.isArray(cards) ? cards : []).map((card) => {
    const decision = getSnoozeCardDecision(card)
    const route = routeById.get(String(card?.id ?? ''))

    return {
      id: String(card?.id ?? ''),
      title: cleanDisplayTitle(card),
      type: normalizeCardKind(card?.cardType ?? card?.type) || null,
      sourceType: String(
        card?.sourceType ??
          card?.sourceMetadata?.sourceDetail ??
          card?.sourceMetadata?.groupName ??
          card?.sourceMetadata?.sourceType ??
          '',
      ) || null,
      role: String(card?.role ?? card?.sourcePayload?.role ?? route?.role ?? '') || null,
      isAiEnhanced: Boolean(
        hasAnyAiEnhancement(card) ||
          card?.isAiEnhanced ||
          card?.aiInsight ||
          card?.aiSuggestedMove ||
          card?.aiCleanupSuggestion,
      ),
      canSnooze: decision.canSnooze,
      reason: decision.reason,
    }
  })

  return {
    cards: diagnosticCards,
    disabledCount: diagnosticCards.filter((card) => !card.canSnooze).length,
    enabledCount: diagnosticCards.filter((card) => card.canSnooze).length,
  }
}

export default function SuggestionFeed({
  activeSuggestionsTab,
  actionNotice,
  canRefreshAi = false,
  canUndo,
  dismissedHistoryItems,
  emptyHistoryLabel,
  expandedIds,
  handledItems = [],
  historyLabel,
  isFocusActive,
  isRefreshing,
  isAiRefreshing = false,
  isWeekAheadRefreshing = false,
  lastRefreshedAt,
  lastAiRefreshedAt = null,
  onSuggestionsTabChange,
  onAiRefresh,
  onAiQuestionAnswer,
  onClearSnooze,
  onDismiss,
  onFeedbackChange,
  onFeedbackClear,
  onHandledRestore,
  onHistoryRestore,
  onMarkHandled,
  onRefresh,
  onWeekAhead,
  onSnooze,
  onSnoozeRestore,
  onStartFocus,
  onUndo,
  onSearchChange,
  onToggle,
  refreshStatusDetail = '',
  renderDiagnosticContext = {},
  deadlinesSource = null,
  deadlinesExcludedCounts = null,
  undoLabel,
  searchValue = '',
  snoozedItems = [],
  statusMessage,
  suggestions,
  weekAheadButtonLabel = 'Week Ahead',
}) {
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const [isDeadlinesOpen, setIsDeadlinesOpen] = useState(false)
  const [groupCollapseState, setGroupCollapseState] = useState(loadGroupCollapseState)
  const [lastRenderError, setLastRenderError] = useState('')
  const isInsightsTab = false
  const safeSuggestions = useMemo(
    () => (Array.isArray(suggestions) ? suggestions : []),
    [suggestions],
  )
  const refreshTimestamp = formatRefreshTimestamp(lastRefreshedAt)
  const aiRefreshTimestamp = formatRefreshTimestamp(lastAiRefreshedAt)
  const normalizedSearchValue = searchValue.trim()
  const isAllSearchActive = Boolean(normalizedSearchValue)
  const PanelIcon = commonIconMap.panelTitle
  const RefreshIcon = commonIconMap.refresh
  const AiInsightIcon = commonIconMap.aiInsight ?? commonIconMap.prompt
  const WeekAheadIcon = commonIconMap.weekAhead
  const ClearSearchIcon = commonIconMap.close
  const UndoIcon = commonIconMap.restore
  const HistoryIcon = commonIconMap.history
  const DeadlinesIcon = commonIconMap.deadlines ?? commonIconMap.weekAhead
  const SearchIcon = commonIconMap.search
  const refreshDisabled = isRefreshing
  const weekAheadDisabled = isRefreshing || isWeekAheadRefreshing || typeof onWeekAhead !== 'function'
  const undoDisabled = !canUndo
  const aiRefreshDisabled = !canRefreshAi || typeof onAiRefresh !== 'function'
  const refreshLabel = isRefreshing
    ? 'Refreshing sources'
    : 'Refresh sources'
  const aiRefreshLabel = isAiRefreshing
    ? 'Refreshing AI'
    : 'Refresh AI'
  const aiRefreshTitle = [
    aiRefreshLabel,
    aiRefreshTimestamp ? `Last AI refresh: ${aiRefreshTimestamp}` : '',
  ].filter(Boolean).join('. ')
  const deadlinesModel = useMemo(
    () =>
      buildGoogleSheetsDeadlineModel(
        deadlinesSource?.tabs ?? {},
        deadlinesSource?.status ?? 'idle',
        new Date(),
        {
          excludedCounts: deadlinesExcludedCounts,
          tabErrors: deadlinesSource?.tabErrors,
        },
      ),
    [deadlinesExcludedCounts, deadlinesSource?.status, deadlinesSource?.tabErrors, deadlinesSource?.tabs],
  )
  const recordRenderError = (error, errorInfo = null) => {
    const message = sanitizeRenderErrorMessage(error)

    if (import.meta.env?.DEV && typeof window !== 'undefined') {
      window.__NORTHLINE_LAST_NOTIFICATION_RENDER_ERROR__ = {
        message,
        stack: error instanceof Error ? error.stack : '',
        componentStack: errorInfo?.componentStack ?? '',
      }
    }

    setLastRenderError((currentMessage) => currentMessage === message ? currentMessage : message)
  }
  const sourceInput = useMemo(() => {
    const opportunityRepairedSuggestions = repairDisplayOpportunitySchedules(safeSuggestions)
    const hasTodayScheduleDailyPlan = opportunityRepairedSuggestions.some((suggestion) => {
      const enhancements = getAiEnhancements(suggestion)

      return /today_schedule/i.test(`${suggestion.type ?? ''} ${suggestion.cardType ?? ''} ${suggestion.sourcePayload?.type ?? ''}`) &&
        Array.isArray(enhancements.aiDailySchedulePlan?.items) &&
        enhancements.aiDailySchedulePlan.items.length > 0
    })
    const renderSuggestions = hasTodayScheduleDailyPlan
      ? opportunityRepairedSuggestions.map((suggestion) =>
          shouldSuppressSmallTaskAiEnhancements(suggestion, true)
            ? stripAiEnhancementsForRender(suggestion)
            : suggestion,
        )
      : opportunityRepairedSuggestions

    return normalizeNotificationSuggestionsForRender(renderSuggestions)
  }, [safeSuggestions])
  const sourceRenderModel = useMemo(() => {
    try {
      return buildSourceNotificationRenderModel(sourceInput.suggestions, {
        normalizationDiagnostic: sourceInput.diagnostic,
        runtimeContext: renderDiagnosticContext,
        lastRenderError,
      })
    } catch (error) {
      const errorMessage = sanitizeRenderErrorMessage(error)

      return {
        groups: [],
        allCards: [],
        routedCards: {
          active: [],
          needsReview: [],
          context: [],
          hidden: [],
        },
        routedEntries: [],
        diagnostic: getFallbackRenderedNotificationsDiagnostic({
          suggestions: sourceInput.suggestions,
          normalizationDiagnostic: sourceInput.diagnostic,
          runtimeContext: renderDiagnosticContext,
          lastRenderError: errorMessage,
        }),
        uiCardPolishDiagnostic: null,
        nonAiCardBugfixDiagnostic: null,
        nonAiPolishDiagnostic: null,
        lastRenderError: errorMessage,
      }
    }
  }, [lastRenderError, renderDiagnosticContext, sourceInput])

  const sourceGroups = sourceRenderModel?.groups.filter((group) => group.suggestions.length) ?? []
  const sourceCardCount = sourceRenderModel?.allCards.length ?? 0
  const visibleCardCount = sourceCardCount
  const isFullPanelState = !visibleCardCount
  const snoozeDiagnostic = useMemo(
    () => buildSnoozeDiagnostic(sourceRenderModel?.allCards ?? [], sourceRenderModel?.routedEntries ?? []),
    [sourceRenderModel?.allCards, sourceRenderModel?.routedEntries],
  )
  const sourceRenderResetKey = sourceRenderModel?.allCards
    .map((card) => `${card.id}:${card.updatedAt ?? ''}`)
    .join('|') || 'empty'

  useEffect(() => {
    if (!sourceRenderModel?.diagnostic) {
      return
    }

    maybeLogRenderedNotificationsDiagnostic(sourceRenderModel.diagnostic)
    maybeLogUiCardPolishDiagnostic(sourceRenderModel.uiCardPolishDiagnostic)
    maybeLogNonAiCardBugfixDiagnostic(sourceRenderModel.nonAiCardBugfixDiagnostic)
    maybeLogNonAiPolishDiagnostic(sourceRenderModel.nonAiPolishDiagnostic)
  }, [
    sourceRenderModel?.diagnostic,
    sourceRenderModel?.uiCardPolishDiagnostic,
    sourceRenderModel?.nonAiCardBugfixDiagnostic,
    sourceRenderModel?.nonAiPolishDiagnostic,
  ])

  useEffect(() => {
    saveGroupCollapseState(groupCollapseState)
  }, [groupCollapseState])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    window.__NORTHLINE_DEADLINES_DIAGNOSTIC__ = buildDeadlinesDiagnostic(
      deadlinesModel,
      isDeadlinesOpen,
      isDeadlinesOpen ? deadlinesModel.visibleItems : null,
    )
  }, [deadlinesModel, isDeadlinesOpen])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    window.__NORTHLINE_SNOOZE_DIAGNOSTIC__ = snoozeDiagnostic
  }, [snoozeDiagnostic])

  const toggleGroupCollapsed = (groupName) => {
    const groupKey = getGroupKey(groupName)

    setGroupCollapseState((currentState) => ({
      ...currentState,
      [groupKey]: !isGroupCollapsed(groupName, currentState),
    }))
  }
  const showHiddenDiagnostics =
    Boolean(import.meta.env?.DEV) &&
    renderDiagnosticContext.renderDiagnosticsEnabled === true

  return (
    <GlassCard className="flex h-full min-h-0 flex-col overflow-hidden rounded-[34px] border-white/10 bg-white/5 p-0 shadow-[0_14px_42px_rgba(0,0,0,0.12)]">
      {isDeadlinesOpen ? (
        <DeadlinesView
          model={deadlinesModel}
          onBack={() => setIsDeadlinesOpen(false)}
        />
      ) : (
        <>
      {showHiddenDiagnostics && sourceRenderModel?.diagnostic ? (
        <output
          hidden
          aria-hidden="true"
          data-rendered-notifications-diagnostic
        >
          {JSON.stringify(sourceRenderModel.diagnostic)}
        </output>
      ) : null}
      {showHiddenDiagnostics && sourceRenderModel?.uiCardPolishDiagnostic ? (
        <output
          hidden
          aria-hidden="true"
          data-ui-card-polish-diagnostic
        >
          {JSON.stringify(sourceRenderModel.uiCardPolishDiagnostic)}
        </output>
      ) : null}
      {showHiddenDiagnostics && sourceRenderModel?.nonAiCardBugfixDiagnostic ? (
        <output
          hidden
          aria-hidden="true"
          data-non-ai-card-bugfix-diagnostic
        >
          {JSON.stringify(sourceRenderModel.nonAiCardBugfixDiagnostic)}
        </output>
      ) : null}
      {showHiddenDiagnostics && sourceRenderModel?.nonAiPolishDiagnostic ? (
        <output
          hidden
          aria-hidden="true"
          data-non-ai-polish-diagnostic
        >
          {JSON.stringify(sourceRenderModel.nonAiPolishDiagnostic)}
        </output>
      ) : null}
      <div className="border-b border-white/8 px-4.5 py-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {createElement(PanelIcon, {
              className: 'h-[18px] w-[18px] text-[color:var(--icon-primary)]',
              strokeWidth: 1.8,
            })}
            <h2 className="font-[var(--font-display)] text-[1.34rem] font-semibold tracking-[-0.035em] text-[color:var(--text-primary)]">
              Suggestions
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/9 hover:text-[color:var(--icon-primary)] disabled:opacity-55"
              onClick={onRefresh}
              disabled={refreshDisabled}
              aria-label={refreshLabel}
              title={refreshLabel}
            >
              {createElement(RefreshIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
            </button>
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/9 hover:text-[color:var(--icon-primary)] disabled:opacity-45"
              onClick={onAiRefresh}
              disabled={aiRefreshDisabled}
              aria-label={aiRefreshLabel}
              title={aiRefreshTitle}
            >
              {createElement(AiInsightIcon, {
                className: `h-4 w-4 ${isAiRefreshing ? 'animate-pulse' : ''}`,
                strokeWidth: 1.8,
              })}
            </button>
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/9 hover:text-[color:var(--icon-primary)] disabled:opacity-45"
              onClick={onUndo}
              disabled={undoDisabled}
              aria-label={undoLabel}
              title={undoLabel}
            >
              {createElement(UndoIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
            </button>
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/9 hover:text-[color:var(--icon-primary)]"
              onClick={() => {
                setIsHistoryOpen(false)
                setIsDeadlinesOpen(true)
              }}
              aria-label="Deadlines"
              title="Deadlines"
            >
              {createElement(DeadlinesIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
            </button>
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/9 hover:text-[color:var(--icon-primary)]"
              onClick={() => setIsHistoryOpen((currentState) => !currentState)}
              aria-label={historyLabel}
              title={historyLabel}
            >
              {createElement(HistoryIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {suggestionTabs.map((tab) => {
              const isActive = activeSuggestionsTab === tab.id

              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`rounded-full border px-3 py-1.5 text-[11px] font-medium tracking-[0.01em] transition duration-200 ${
                    isActive
                      ? 'border-white/14 bg-white/10 text-[color:var(--text-primary)]'
                      : 'border-white/8 bg-white/4 text-[color:var(--text-muted)] hover:text-[color:var(--text-primary)]'
                  }`}
                  onClick={() => onSuggestionsTabChange(tab.id)}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>
          {isInsightsTab ? (
            <button
              type="button"
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/10 bg-white/6 px-3 py-1.5 text-[11px] font-medium text-[color:var(--text-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
              onClick={onWeekAhead}
              disabled={weekAheadDisabled}
              aria-label="Generate Week Ahead Forecast"
              title="Generate Week Ahead Forecast"
            >
              {createElement(WeekAheadIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
              {isWeekAheadRefreshing ? 'Planning...' : weekAheadButtonLabel}
            </button>
          ) : null}
        </div>

        {isInsightsTab && refreshTimestamp ? (
          <p className="mt-3 text-[11px] text-[color:var(--text-soft)]">
            Refreshed {refreshTimestamp}
            {refreshStatusDetail ? ` · ${refreshStatusDetail}` : ''}
          </p>
        ) : null}

        {!isInsightsTab && refreshTimestamp ? (
          <p className="mt-3 text-[11px] text-[color:var(--text-soft)]">
            Sources refreshed {refreshTimestamp} / {sourceCardCount} card{sourceCardCount === 1 ? '' : 's'}
          </p>
        ) : null}

        {statusMessage ? (
          <p className="mt-2 rounded-[16px] border border-white/8 bg-black/8 px-3 py-2 text-xs leading-5 text-[color:var(--text-muted)]">
            {statusMessage}
          </p>
        ) : null}

        {actionNotice ? (
          <p className="mt-2 rounded-[16px] border border-white/8 bg-white/6 px-3 py-2 text-xs leading-5 text-[color:var(--text-muted)]">
            {actionNotice}
          </p>
        ) : null}

        {!isInsightsTab ? (
          <div className="mt-3 flex items-center justify-between gap-3">
            <label className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[16px] border border-white/8 bg-black/8 px-3 py-2 backdrop-blur-xl">
              {createElement(SearchIcon, {
                className: 'h-4 w-4 shrink-0 text-[color:var(--icon-soft)]',
                strokeWidth: 1.8,
              })}
              <input
                type="text"
                value={searchValue}
                onChange={(event) => onSearchChange?.(event.target.value)}
                placeholder="Search cards..."
                className="w-full bg-transparent text-sm text-[color:var(--text-primary)] outline-none placeholder:text-[color:var(--text-soft)]"
              />
              {normalizedSearchValue ? (
                <button
                  type="button"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:text-[color:var(--icon-primary)]"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onSearchChange?.('')}
                  aria-label="Clear search"
                  title="Clear search"
                >
                  {createElement(ClearSearchIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
                </button>
              ) : null}
            </label>
          </div>
        ) : null}

      </div>

      {isHistoryOpen ? (
        <div className="border-b border-white/8 bg-black/10 px-4.5 py-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--text-soft)]">
              {historyLabel}
            </p>
            <button
              type="button"
              className="text-xs text-[color:var(--text-muted)] transition duration-200 hover:text-[color:var(--text-primary)]"
              onClick={() => setIsHistoryOpen(false)}
            >
              Close
            </button>
          </div>
          <div className="signal-scrollbar mt-3 max-h-72 space-y-4 overflow-y-auto pr-1">
            <section>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-soft)]">
                Snoozed
              </p>
              <div className="mt-2 space-y-2">
                {snoozedItems.length ? (
                  snoozedItems.map((item) => (
                    <article
                      key={item.cardActionId}
                      className="rounded-[16px] border border-white/8 bg-white/5 px-3 py-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[color:var(--text-primary)]">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[color:var(--text-soft)]">
                            {getDisplaySource(item.source)} / until {formatActionTimestamp(item.until)}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
                            onClick={() => onSnoozeRestore(item)}
                          >
                            Restore now
                          </button>
                          <button
                            type="button"
                            className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
                            onClick={() => onClearSnooze(item)}
                          >
                            Clear
                          </button>
                        </div>
                      </div>
                    </article>
                  ))
                ) : (
                  <p className="rounded-[16px] border border-dashed border-white/10 bg-black/8 px-3 py-3 text-center text-sm text-[color:var(--text-muted)]">
                    No snoozed cards.
                  </p>
                )}
              </div>
            </section>

            <section>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-soft)]">
                Handled
              </p>
              <div className="mt-2 space-y-2">
                {handledItems.length ? (
                  handledItems.map((item) => (
                    <article
                      key={item.cardActionId}
                      className="rounded-[16px] border border-white/8 bg-white/5 px-3 py-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[color:var(--text-primary)]">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[color:var(--text-soft)]">
                            {getDisplaySource(item.source)} / handled {formatActionTimestamp(item.handledAt)}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="shrink-0 rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
                          onClick={() => onHandledRestore(item)}
                        >
                          Restore
                        </button>
                      </div>
                    </article>
                  ))
                ) : (
                  <p className="rounded-[16px] border border-dashed border-white/10 bg-black/8 px-3 py-3 text-center text-sm text-[color:var(--text-muted)]">
                    No handled cards.
                  </p>
                )}
              </div>
            </section>

            <section>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-soft)]">
                Dismissed
              </p>
              <div className="mt-2 space-y-2">
                {dismissedHistoryItems.length ? (
                  dismissedHistoryItems.map((item) => (
                    <article
                      key={item.id}
                      className="rounded-[16px] border border-white/8 bg-white/5 px-3 py-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[color:var(--text-primary)]">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[color:var(--text-soft)]">
                            {getDisplaySource(item.source)} / {formatDismissedTimestamp(item.dismissedAt)}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="shrink-0 rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
                          onClick={() => onHistoryRestore(item)}
                        >
                          Restore
                        </button>
                      </div>
                    </article>
                  ))
                ) : (
                  <p className="rounded-[16px] border border-dashed border-white/10 bg-black/8 px-3 py-3 text-center text-sm text-[color:var(--text-muted)]">
                    {emptyHistoryLabel}
                  </p>
                )}
              </div>
            </section>
          </div>
        </div>
      ) : null}

      <div
        className="signal-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3.5"
      >
        <div className={isFullPanelState ? 'min-h-full' : 'flex min-w-0 flex-col gap-2 py-3.5'}>
          {sourceRenderModel?.lastRenderError ? (
            <NotificationRenderErrorState errorMessage={sourceRenderModel.lastRenderError} />
          ) : visibleCardCount ? (
            <NotificationTabErrorBoundary
              onRenderError={recordRenderError}
              resetKey={sourceRenderResetKey}
            >
              <SourceNotificationGroups
                expandedIds={expandedIds}
                groupCollapseState={groupCollapseState}
                isAllSearchActive={isAllSearchActive}
                isFocusActive={isFocusActive}
                onDismiss={onDismiss}
                onAiQuestionAnswer={onAiQuestionAnswer}
                onFeedbackChange={onFeedbackChange}
                onFeedbackClear={onFeedbackClear}
                onMarkHandled={onMarkHandled}
                onRenderError={recordRenderError}
                onSnooze={onSnooze}
                onStartFocus={onStartFocus}
                onToggle={onToggle}
                onToggleGroupCollapsed={toggleGroupCollapsed}
                sourceGroups={sourceGroups}
              />
            </NotificationTabErrorBoundary>
          ) : (
            <div className="flex min-h-full items-center justify-center rounded-[24px] border border-dashed border-white/12 bg-black/8 p-8 text-center">
              <div>
                <p className="text-lg font-semibold text-[color:var(--text-primary)]">
                  {isAllSearchActive ? 'No source cards match that search.' : 'No suggestions match right now.'}
                </p>
                <p className="mt-2 text-sm leading-6 text-[color:var(--text-muted)]">
                  {isAllSearchActive
                    ? 'Clear the search or try another source, title, or detail.'
                    : 'Refresh sources or open history for dismissed cards.'}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
      </>
      )}
    </GlassCard>
  )
}
