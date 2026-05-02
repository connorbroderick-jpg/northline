import { getCardActionId } from './cardActions.js'

const STORAGE_KEY = 'signal-ai-feedback-v1'
const FEEDBACK_STATE_VERSION = 1
const FEEDBACK_RETENTION_MS = 30 * 24 * 60 * 60 * 1000
const MAX_FEEDBACK_ITEMS = 100
const MAX_SUMMARY_ITEMS = 30
const SUMMARY_MAX_LENGTH = 860
const SNAPSHOT_TEXT_LIMIT = 260

export const INSIGHT_FEEDBACK_OPTIONS = [
  { value: 'useful', label: 'Useful', icon: 'useful' },
  { value: 'not_useful', label: 'Not useful', icon: 'notUseful' },
  { value: 'wrong', label: 'Wrong', icon: 'wrong' },
  { value: 'too_generic', label: 'Too generic', icon: 'tooGeneric' },
  { value: 'already_done', label: 'Already done', icon: 'alreadyDone' },
]

export const INSIGHT_FEEDBACK_LABELS = INSIGHT_FEEDBACK_OPTIONS.reduce(
  (labels, option) => ({
    ...labels,
    [option.value]: option.label,
  }),
  {},
)

const INSIGHT_FEEDBACK_VALUES = new Set(
  INSIGHT_FEEDBACK_OPTIONS.map((option) => option.value),
)

function createEmptyState() {
  return {
    version: FEEDBACK_STATE_VERSION,
    items: {},
  }
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function parseStoredDate(value) {
  if (!value) {
    return null
  }

  const parsedDate = new Date(value)

  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate
}

function toSingleLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function truncateText(value, maxLength) {
  const text = toSingleLine(value)

  if (text.length <= maxLength) {
    return text
  }

  return `${text.slice(0, maxLength - 3).trimEnd()}...`
}

function normalizeFeedbackValue(value) {
  const normalizedValue = String(value ?? '').trim()

  return INSIGHT_FEEDBACK_VALUES.has(normalizedValue) ? normalizedValue : ''
}

function normalizeUrgency(value) {
  const numericValue = Number(value)

  if (!Number.isFinite(numericValue)) {
    return null
  }

  return Math.min(5, Math.max(1, Math.round(numericValue)))
}

function normalizeSnapshot(value) {
  if (!isPlainObject(value)) {
    return {
      summary: truncateText(value, SNAPSHOT_TEXT_LIMIT),
    }
  }

  return {
    summary: truncateText(value.summary || value.short, SNAPSHOT_TEXT_LIMIT),
    details: truncateText(value.details || value.detail, SNAPSHOT_TEXT_LIMIT),
    why: truncateText(value.why, 180),
    recommendedAction: truncateText(value.recommendedAction || value.actionLabel, 180),
  }
}

function createCardSnapshot(card) {
  return normalizeSnapshot({
    summary: card?.summary || card?.short,
    details: card?.details || card?.detail,
    why: card?.why,
    recommendedAction: card?.recommendedAction || card?.actionLabel,
  })
}

function getCardFeedbackType(card) {
  return truncateText(
    card?.cardType ||
      card?.type ||
      card?.decisionLabel ||
      card?.category ||
      'Insight',
    80,
  )
}

export function getInsightFeedbackCardActionId(card) {
  return getCardActionId(card, 'insights')
}

export function getInsightFeedbackId(card) {
  return `feedback:${getInsightFeedbackCardActionId(card)}`
}

function normalizeFeedbackEntry(entry, now) {
  if (!isPlainObject(entry)) {
    return null
  }

  const value = normalizeFeedbackValue(entry.value)
  const updatedAtDate = parseStoredDate(entry.updatedAt) ?? parseStoredDate(entry.createdAt) ?? now
  const createdAtDate = parseStoredDate(entry.createdAt) ?? updatedAtDate

  if (!value || updatedAtDate.getTime() < now.getTime() - FEEDBACK_RETENTION_MS) {
    return null
  }

  const cardActionId = toSingleLine(entry.cardActionId || entry.cardId || entry.feedbackId)
  const feedbackId = toSingleLine(entry.feedbackId || `feedback:${cardActionId}`)

  if (!cardActionId || !feedbackId) {
    return null
  }

  return {
    feedbackId,
    cardActionId,
    cardId: toSingleLine(entry.cardId || cardActionId),
    tab: 'insights',
    title: truncateText(entry.title || entry.snapshot?.title || 'Insight card', 120),
    type: truncateText(entry.type || entry.category || 'Insight', 80),
    urgency: normalizeUrgency(entry.urgency),
    promptIntent: truncateText(entry.promptIntent, 80),
    value,
    createdAt: createdAtDate.toISOString(),
    updatedAt: updatedAtDate.toISOString(),
    snapshot: normalizeSnapshot(entry.snapshot),
  }
}

export function normalizeInsightFeedbackState(value, now = new Date()) {
  if (!isPlainObject(value)) {
    return createEmptyState()
  }

  const sortedEntries = Object.values(isPlainObject(value.items) ? value.items : {})
    .map((entry) => normalizeFeedbackEntry(entry, now))
    .filter(Boolean)
    .sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime())
    .slice(0, MAX_FEEDBACK_ITEMS)

  return {
    version: FEEDBACK_STATE_VERSION,
    items: sortedEntries.reduce((items, entry) => {
      items[entry.feedbackId] = entry
      return items
    }, {}),
  }
}

function loadJson(key, fallbackValue) {
  if (typeof window === 'undefined') {
    return fallbackValue
  }

  try {
    const rawValue = window.localStorage.getItem(key)

    return rawValue ? JSON.parse(rawValue) : fallbackValue
  } catch {
    return fallbackValue
  }
}

export function loadInsightFeedbackState(now = new Date()) {
  const normalizedState = normalizeInsightFeedbackState(loadJson(STORAGE_KEY, null), now)

  saveInsightFeedbackState(normalizedState, now)
  return normalizedState
}

export function saveInsightFeedbackState(state, now = new Date()) {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(normalizeInsightFeedbackState(state, now)),
    )
  } catch {
    // Feedback storage is local preference data and should never block the dashboard.
  }
}

export function upsertInsightFeedback(state, card, value, now = new Date()) {
  const normalizedValue = normalizeFeedbackValue(value)

  if (!normalizedValue) {
    return normalizeInsightFeedbackState(state, now)
  }

  const normalizedState = normalizeInsightFeedbackState(state, now)
  const feedbackId = getInsightFeedbackId(card)
  const cardActionId = getInsightFeedbackCardActionId(card)
  const existingEntry = normalizedState.items[feedbackId]
  const nextEntry = {
    feedbackId,
    cardActionId,
    cardId: toSingleLine(card?.id || cardActionId),
    tab: 'insights',
    title: truncateText(card?.title || 'Insight card', 120),
    type: getCardFeedbackType(card),
    urgency: normalizeUrgency(card?.urgency),
    promptIntent: truncateText(card?.promptIntent, 80),
    value: normalizedValue,
    createdAt: existingEntry?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    snapshot: createCardSnapshot(card),
  }

  return normalizeInsightFeedbackState({
    ...normalizedState,
    items: {
      ...normalizedState.items,
      [feedbackId]: nextEntry,
    },
  }, now)
}

export function clearInsightFeedback(state, card, now = new Date()) {
  const normalizedState = normalizeInsightFeedbackState(state, now)
  const nextItems = { ...normalizedState.items }

  delete nextItems[getInsightFeedbackId(card)]

  return normalizeInsightFeedbackState({
    ...normalizedState,
    items: nextItems,
  }, now)
}

export function getInsightFeedbackForCard(state, card, now = new Date()) {
  return normalizeInsightFeedbackState(state, now).items[getInsightFeedbackId(card)] ?? null
}

function humanizeToken(value) {
  const token = toSingleLine(value)
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase())

  return token || 'Insight'
}

function getItemDescriptor(item) {
  return humanizeToken(item.type || item.promptIntent || 'Insight')
}

function describeTopDescriptors(items, maxItems = 2) {
  const counts = items.reduce((descriptorCounts, item) => {
    const descriptor = getItemDescriptor(item)
    descriptorCounts[descriptor] = (descriptorCounts[descriptor] ?? 0) + 1
    return descriptorCounts
  }, {})
  const descriptors = Object.entries(counts)
    .sort((left, right) => right[1] - left[1])
    .slice(0, maxItems)
    .map(([descriptor]) => `${descriptor} cards`)

  if (!descriptors.length) {
    return 'recent insight cards'
  }

  return descriptors.join(' and ')
}

function getItemsByValue(items, value) {
  return items.filter((item) => item.value === value)
}

function appendCountSentence(parts, valueItems, label, detail) {
  if (!valueItems.length) {
    return
  }

  parts.push(
    `${label}: ${valueItems.length} on ${describeTopDescriptors(valueItems)}. ${detail}`,
  )
}

function capSummaryLength(summary, maxLength) {
  if (summary.length <= maxLength) {
    return summary
  }

  const clipped = summary.slice(0, maxLength - 3).trimEnd()
  const sentenceEnd = clipped.lastIndexOf('. ')

  return `${(sentenceEnd > 160 ? clipped.slice(0, sentenceEnd + 1) : clipped).trimEnd()}...`
}

export function buildInsightFeedbackSummary(state, { maxLength = SUMMARY_MAX_LENGTH } = {}) {
  const items = Object.values(normalizeInsightFeedbackState(state).items)
    .sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime())
    .slice(0, MAX_SUMMARY_ITEMS)

  if (!items.length) {
    return ''
  }

  const countParts = INSIGHT_FEEDBACK_OPTIONS
    .map((option) => {
      const count = getItemsByValue(items, option.value).length

      return count ? `${count} ${option.label.toLowerCase()}` : ''
    })
    .filter(Boolean)
  const parts = [`Recent user feedback: ${countParts.join(', ')}.`]

  // Token control: this sends only aggregate preferences, never raw feedback history or card snapshots.
  appendCountSentence(
    parts,
    getItemsByValue(items, 'too_generic'),
    'Too generic',
    'Avoid vague advice; include the exact next physical action and concrete names or times when context has them.',
  )
  appendCountSentence(
    parts,
    getItemsByValue(items, 'not_useful'),
    'Not useful',
    'Only include similar cards when timing, reason, and decision value are clear.',
  )
  appendCountSentence(
    parts,
    getItemsByValue(items, 'wrong'),
    'Wrong',
    'Be conservative with facts and verify names, dates, times, and source-specific claims from context.',
  )
  appendCountSentence(
    parts,
    getItemsByValue(items, 'useful'),
    'Useful',
    'Favor this level of specificity and keep the recommendation directly actionable.',
  )
  appendCountSentence(
    parts,
    getItemsByValue(items, 'already_done'),
    'Already done',
    'Avoid repeating completed actions when handled or feedback state suggests completion.',
  )

  return capSummaryLength(parts.join(' '), maxLength)
}
