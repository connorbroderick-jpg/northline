import {
  APPLICATION_PLANNING_STATES,
  getApplicationPlanningState,
} from './applicationPlanning.js'

const STORAGE_KEY = 'signal-card-actions-v1'
const CARD_ACTION_STATE_VERSION = 1
const HANDLED_RETENTION_MS = 14 * 24 * 60 * 60 * 1000
const SNOOZED_RETENTION_MS = 30 * 24 * 60 * 60 * 1000

const SOURCE_URL_DENYLIST_HOSTS = new Set([
  'api.openai.com',
  'api.todoist.com',
  'api.prod.whoop.com',
  'www.googleapis.com',
])

const SOURCE_URL_SECRET_PATTERN =
  /(?:access_token|api[_-]?key|client_secret|refresh_token|id_token|authorization)=/i

function slugifyIdentity(value, maxLength = 96) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/&amp;/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
}

function hashText(value) {
  const text = String(value ?? '')
  let hash = 0

  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0
  }

  return hash.toString(36)
}

function parseLocalDate(value) {
  if (!value) {
    return null
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }

  const normalizedValue = String(value).trim()
  const dateOnlyMatch = normalizedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const parsedDate = dateOnlyMatch
    ? new Date(
        Number(dateOnlyMatch[1]),
        Number(dateOnlyMatch[2]) - 1,
        Number(dateOnlyMatch[3]),
        23,
        59,
        59,
        999,
      )
    : new Date(normalizedValue)

  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate
}

function createEmptyState() {
  return {
    version: CARD_ACTION_STATE_VERSION,
    snoozed: {},
    handled: {},
  }
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function normalizeSnapshot(value, fallbackTitle = 'Card') {
  const snapshot = isPlainObject(value) ? value : {}

  return {
    title: String(snapshot.title || fallbackTitle),
    source: String(snapshot.source || 'Unknown source'),
    summary: String(snapshot.summary || snapshot.short || ''),
    category: String(snapshot.category || ''),
    dueDate: typeof snapshot.dueDate === 'string' ? snapshot.dueDate : null,
    sourceUrl: typeof snapshot.sourceUrl === 'string' ? snapshot.sourceUrl : null,
  }
}

function normalizeSnoozedEntry(entry, now) {
  if (!isPlainObject(entry) || !entry.cardActionId) {
    return null
  }

  const until = parseLocalDate(entry.until)
  const createdAt = parseLocalDate(entry.createdAt) ?? now

  if (!until) {
    return null
  }

  if (until.getTime() <= now.getTime()) {
    return null
  }

  if (createdAt.getTime() < now.getTime() - SNOOZED_RETENTION_MS) {
    return null
  }

  return {
    cardActionId: String(entry.cardActionId),
    tab: entry.tab === 'insights' ? 'insights' : 'all',
    title: String(entry.title || entry.snapshot?.title || 'Snoozed card'),
    source: String(entry.source || entry.snapshot?.source || 'Unknown source'),
    until: until.toISOString(),
    createdAt: createdAt.toISOString(),
    snapshot: normalizeSnapshot(entry.snapshot, entry.title || 'Snoozed card'),
  }
}

function normalizeHandledEntry(entry, now) {
  if (!isPlainObject(entry) || !entry.cardActionId) {
    return null
  }

  const handledAt = parseLocalDate(entry.handledAt)

  if (!handledAt || handledAt.getTime() < now.getTime() - HANDLED_RETENTION_MS) {
    return null
  }

  return {
    cardActionId: String(entry.cardActionId),
    tab: entry.tab === 'insights' ? 'insights' : 'all',
    title: String(entry.title || entry.snapshot?.title || 'Handled card'),
    source: String(entry.source || entry.snapshot?.source || 'Unknown source'),
    handledAt: handledAt.toISOString(),
    snapshot: normalizeSnapshot(entry.snapshot, entry.title || 'Handled card'),
  }
}

export function normalizeCardActionState(value, now = new Date()) {
  if (!isPlainObject(value)) {
    return createEmptyState()
  }

  const snoozed = Object.values(isPlainObject(value.snoozed) ? value.snoozed : {})
    .map((entry) => normalizeSnoozedEntry(entry, now))
    .filter(Boolean)
    .reduce((entries, entry) => {
      entries[entry.cardActionId] = entry
      return entries
    }, {})
  const handled = Object.values(isPlainObject(value.handled) ? value.handled : {})
    .map((entry) => normalizeHandledEntry(entry, now))
    .filter(Boolean)
    .reduce((entries, entry) => {
      entries[entry.cardActionId] = entry
      return entries
    }, {})

  return {
    version: CARD_ACTION_STATE_VERSION,
    snoozed,
    handled,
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

export function loadCardActionState(now = new Date()) {
  const normalizedState = normalizeCardActionState(loadJson(STORAGE_KEY, null), now)

  saveCardActionState(normalizedState)
  return normalizedState
}

export function saveCardActionState(state) {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(normalizeCardActionState(state)),
    )
  } catch {
    // Local card actions should never block the dashboard if storage is unavailable.
  }
}

function getIdentityParts(card) {
  return [
    card?.source,
    card?.cardType,
    card?.category,
    card?.title,
    card?.dueDate ? String(card.dueDate).slice(0, 16) : '',
  ]
    .map((part) => slugifyIdentity(part))
    .filter(Boolean)
}

export function getCardActionId(card, tab = 'all') {
  const normalizedTab = tab === 'insights' ? 'insights' : 'all'
  const stableIdentity = [
    card?.issueKey,
    card?.actionId,
    card?.sourceId,
    card?.sourcePayload?.taskId,
    card?.sourcePayload?.eventId,
    card?.sourcePayload?.sourceMealId,
    card?.id,
  ]
    .map((part) => slugifyIdentity(part, 140))
    .find(Boolean)

  if (stableIdentity) {
    return `${normalizedTab}:${stableIdentity}`
  }

  const parts = getIdentityParts(card)

  if (!parts.length) {
    return `${normalizedTab}:card:${hashText(JSON.stringify(card ?? {}))}`
  }

  const identity = parts.slice(0, 8).join(':')

  return `${normalizedTab}:${identity}:${hashText(parts.join('|'))}`
}

function createCardSnapshot(card) {
  return {
    title: String(card?.title || 'Card'),
    source: String(card?.source || 'Unknown source'),
    summary: String(card?.summary || card?.short || ''),
    category: String(card?.category || ''),
    dueDate: typeof card?.dueDate === 'string' ? card.dueDate : null,
    sourceUrl: getCardSourceUrl(card),
  }
}

export function isCardSnoozed(card, tab, state, now = new Date()) {
  const entry = normalizeCardActionState(state, now).snoozed[getCardActionId(card, tab)]

  return Boolean(entry && new Date(entry.until).getTime() > now.getTime())
}

export function isCardHandled(card, tab, state, now = new Date()) {
  return Boolean(normalizeCardActionState(state, now).handled[getCardActionId(card, tab)])
}

export function snoozeCard(state, card, tab, until, now = new Date()) {
  const normalizedState = normalizeCardActionState(state, now)
  const cardActionId = getCardActionId(card, tab)
  const untilDate = parseLocalDate(until)

  if (!untilDate || untilDate.getTime() <= now.getTime()) {
    return normalizedState
  }

  return normalizeCardActionState({
    ...normalizedState,
    snoozed: {
      ...normalizedState.snoozed,
      [cardActionId]: {
        cardActionId,
        tab: tab === 'insights' ? 'insights' : 'all',
        title: String(card?.title || 'Snoozed card'),
        source: String(card?.source || 'Unknown source'),
        until: untilDate.toISOString(),
        createdAt: now.toISOString(),
        snapshot: createCardSnapshot(card),
      },
    },
  }, now)
}

export function clearSnooze(state, cardActionId, now = new Date()) {
  const normalizedState = normalizeCardActionState(state, now)
  const nextSnoozed = { ...normalizedState.snoozed }

  delete nextSnoozed[cardActionId]

  return {
    ...normalizedState,
    snoozed: nextSnoozed,
  }
}

export function markHandled(state, card, tab, now = new Date()) {
  const normalizedState = normalizeCardActionState(state, now)
  const cardActionId = getCardActionId(card, tab)
  const nextSnoozed = { ...normalizedState.snoozed }

  delete nextSnoozed[cardActionId]

  return normalizeCardActionState({
    ...normalizedState,
    snoozed: nextSnoozed,
    handled: {
      ...normalizedState.handled,
      [cardActionId]: {
        cardActionId,
        tab: tab === 'insights' ? 'insights' : 'all',
        title: String(card?.title || 'Handled card'),
        source: String(card?.source || 'Unknown source'),
        handledAt: now.toISOString(),
        snapshot: createCardSnapshot(card),
      },
    },
  }, now)
}

export function restoreHandled(state, cardActionId, now = new Date()) {
  const normalizedState = normalizeCardActionState(state, now)
  const nextHandled = { ...normalizedState.handled }

  delete nextHandled[cardActionId]

  return {
    ...normalizedState,
    handled: nextHandled,
  }
}

export function filterCardsForLocalActionState(cards, tab, state, now = new Date()) {
  return cards.filter(
    (card) => !isCardSnoozed(card, tab, state, now) && !isCardHandled(card, tab, state, now),
  )
}

function setTime(date, hour, minute = 0) {
  const nextDate = new Date(date)
  nextDate.setHours(hour, minute, 0, 0)
  return nextDate
}

function getLaterToday(now) {
  const fivePm = setTime(now, 17)

  if (fivePm.getTime() > now.getTime()) {
    return fivePm
  }

  const later = new Date(now.getTime() + 2 * 60 * 60 * 1000)
  const endOfDay = setTime(now, 23, 30)

  return later.getTime() <= endOfDay.getTime() ? later : endOfDay
}

function getTomorrowMorning(now) {
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  return setTime(tomorrow, 7)
}

function getThisWeekend(now) {
  const saturday = new Date(now)
  const daysUntilSaturday = (6 - now.getDay() + 7) % 7
  saturday.setDate(now.getDate() + (daysUntilSaturday === 0 && now.getHours() >= 9 ? 7 : daysUntilSaturday))
  return setTime(saturday, 9)
}

function getNextWeek(now) {
  const nextMonday = new Date(now)
  const daysUntilMonday = ((1 - now.getDay() + 7) % 7) || 7
  nextMonday.setDate(now.getDate() + daysUntilMonday)
  return setTime(nextMonday, 9)
}

export function getSnoozePresetOptions(card, now = new Date()) {
  return [
    { id: 'later-today', label: 'Later today', until: getLaterToday(now) },
    { id: 'tomorrow-morning', label: 'Tomorrow morning', until: getTomorrowMorning(now) },
    { id: 'this-weekend', label: 'This weekend', until: getThisWeekend(now) },
    { id: 'next-week', label: 'Next week', until: getNextWeek(now) },
  ].map((option) => {
    const isPast = option.until.getTime() <= now.getTime()

    return {
      ...option,
      untilIso: option.until.toISOString(),
      disabled: isPast,
      disabledReason: isPast ? 'Already passed' : '',
    }
  })
}

function normalizeCardRole(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function getSnoozeCardDecision(card) {
  const cardType = normalizeCardRole(card?.cardType ?? card?.type)
  const sourceType = normalizeCardRole(
    card?.sourceType ??
      card?.sourceMetadata?.sourceType ??
      card?.sourceMetadata?.groupName ??
      card?.sourcePayload?.sourceType,
  )
  const role = normalizeCardRole(card?.role ?? card?.sourcePayload?.role ?? card?.sourcePayload?.scheduleKind)
  const title = String(card?.title ?? '').toLowerCase()
  const category = String(card?.category ?? '').toLowerCase()
  const source = String(card?.source ?? '').toLowerCase()
  const structuralKinds = new Set([
    'today_schedule',
    'daily_schedule',
    'lookahead',
    'lookahead_schedule',
    'week_ahead',
    'week_ahead_schedule',
  ])

  if (
    structuralKinds.has(cardType) ||
    role === 'today' ||
    role === 'lookahead' ||
    sourceType === 'today_s_schedule' ||
    sourceType === 'today_schedule' ||
    sourceType === 'look_ahead' ||
    sourceType === 'week_ahead' ||
    /\b(today|daily)\s+schedule\b/.test(title) ||
    /\b(look\s+ahead|week\s+ahead)\b/.test(title)
  ) {
    return {
      canSnooze: false,
      reason: 'Structural schedule cards stay pinned to the dashboard.',
    }
  }

  if (category === 'data' || cardType === 'data_issue' || source.includes('integration')) {
    return {
      canSnooze: false,
      reason: 'Integration/status cards are dashboard structure, not deferable work.',
    }
  }

  return {
    canSnooze: true,
    reason: 'Normal source-backed or actionable cards can be deferred.',
  }
}

export function canSnoozeCard(card) {
  return getSnoozeCardDecision(card).canSnooze
}

function extractUrl(value) {
  const match = String(value ?? '').match(/https?:\/\/[^\s<>"')]+/i)

  return match ? match[0].replace(/[.,;:!?]+$/, '') : ''
}

function toUsableSourceUrl(value) {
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

export function getCardSourceUrl(card) {
  const candidates = [
    card?.sourceUrl,
    card?.url,
    card?.link,
    card?.sourceMetadata?.sourceUrl,
    card?.sourcePayload?.url,
    card?.sourcePayload?.link,
    card?.sourcePayload?.taskUrl,
    card?.sourcePayload?.eventUrl,
    card?.recommendedAction,
    card?.actionLabel,
    card?.details,
    card?.detail,
    card?.summary,
    ...(Array.isArray(card?.detailSections)
      ? card.detailSections.flatMap((section) =>
          Array.isArray(section.items) ? section.items : [section.body],
        )
      : []),
  ]

  for (const candidate of candidates) {
    const url = toUsableSourceUrl(candidate)

    if (url) {
      return url
    }
  }

  return null
}

export function canStartFocusFromCard(card) {
  const source = String(card?.source ?? '').toLowerCase()
  const category = String(card?.category ?? '').toLowerCase()
  const decisionLabel = String(card?.decisionLabel ?? '').toLowerCase()
  const title = String(card?.title ?? '').toLowerCase()
  const cardType = String(card?.cardType ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  const dueDate = card?.dueDate ? parseLocalDate(card.dueDate) : null
  const now = new Date()
  const daysUntilDue = dueDate
    ? Math.round((
        new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime() -
        new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
      ) / (24 * 60 * 60 * 1000))
    : null
  const searchText = [
    card?.title,
    card?.summary,
    card?.short,
    card?.detail,
    card?.details,
    card?.recommendedAction,
    card?.actionLabel,
    card?.source,
    card?.category,
    card?.decisionLabel,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  const isWaiting = /\b(waiting|blocked|on hold|waiting on)\b/i.test(searchText)
  const isSubmitted = /\b(submitted|reviewing|withdrawn|declined)\b/i.test(searchText)
  const applicationPlanningState = cardType === 'application'
    ? String(
        card?.sourcePayload?.applicationPlanningState ??
          card?.sourcePayload?.normalizedPlanningState ??
          getApplicationPlanningState(card?.sourcePayload?.rawStatus ?? card?.sourcePayload?.status ?? searchText),
      )
    : ''
  const isSelectedProject = Boolean(
    card?.sourcePayload?.todayFocus ||
      card?.sourcePayload?.selectedToday ||
      card?.sourcePayload?.selectedForCurrentBlock ||
      card?.sourcePayload?.recommendedUseForCurrentBlock ||
      /\b(today'?s focus|selected for current block|current main project)\b/i.test(searchText),
  )

  if (card?.sourcePayload?.aiGenerated || source.includes('ai insight') || category === 'ai') {
    return false
  }

  if (cardType === 'focus_block') {
    return true
  }

  if (
    ['today_schedule', 'lookahead_schedule', 'weather', 'dining', 'health', 'brown_event', 'event'].includes(cardType) ||
    category === 'food' ||
    category === 'health' ||
    category === 'campus' ||
    category === 'weather' ||
    source.includes('dining') ||
    source.includes('whoop') ||
    source.includes('brown events') ||
    source.includes('weather') ||
    title.startsWith('dining') ||
    title.startsWith('lunch') ||
    title.startsWith('dinner') ||
    title.startsWith('event:') ||
    title.startsWith('weather:') ||
    decisionLabel === 'campus opportunity' ||
    decisionLabel === 'food pick' ||
    decisionLabel === 'waiting on' ||
    source.includes('google calendar') ||
    searchText.includes('not connected') ||
    searchText.includes('integration')
  ) {
    return false
  }

  if (cardType === 'assignment') {
    return daysUntilDue !== null && daysUntilDue <= 1
  }

  if (cardType === 'project') {
    return isSelectedProject || (daysUntilDue !== null && daysUntilDue <= 0)
  }

  if (cardType === 'exam') {
    return !/\b(ready|completed|complete)\b/i.test(searchText) &&
      (daysUntilDue === null || daysUntilDue <= 7)
  }

  if (cardType === 'admin' || cardType === 'application') {
    if (
      cardType === 'application' &&
      [
        APPLICATION_PLANNING_STATES.waiting,
        APPLICATION_PLANNING_STATES.completed,
      ].includes(applicationPlanningState)
    ) {
      return false
    }

    return !isWaiting && !isSubmitted && daysUntilDue !== null && daysUntilDue <= 1
  }

  if (cardType === 'task') {
    return !isWaiting && daysUntilDue !== null && daysUntilDue <= 0
  }

  if (cardType === 'topic') {
    return Boolean(
      card?.sourcePayload?.actionableTopic ||
        card?.sourcePayload?.linkedToUpcomingExam ||
        (daysUntilDue !== null && daysUntilDue <= 3),
    )
  }

  if (source.includes('todoist')) {
    return !isWaiting && daysUntilDue !== null && daysUntilDue <= 0
  }

  if (source.includes('google sheets')) {
    return ['school', 'projects', 'admin', 'urgent', 'todoist'].includes(category)
  }

  if (['school', 'projects', 'admin', 'urgent', 'skills', 'todoist'].includes(category)) {
    return true
  }

  if (
    /(assignment|study|review|topic|project|admin|task|stale task|due soon|overdue|next action|next step|work block|study block|project block|deep work|focus block)/i.test(
      searchText,
    )
  ) {
    return true
  }

  return false
}

export function getFocusLabelForCard(card) {
  const title = String(card?.title || '').replace(/\s+/g, ' ').trim()
  const action = String(card?.recommendedAction || card?.actionLabel || '')
    .replace(/\s+/g, ' ')
    .trim()

  return title || action || 'Northline focus block'
}

export function getFocusCategoryForCard(card) {
  const category = String(card?.category ?? '').toLowerCase()
  const searchText = `${card?.title ?? ''} ${card?.summary ?? ''} ${card?.recommendedAction ?? ''}`.toLowerCase()

  if (category === 'school' || searchText.includes('study') || searchText.includes('review')) {
    return 'School'
  }

  if (category === 'admin' || searchText.includes('admin') || searchText.includes('follow up')) {
    return 'Admin'
  }

  if (searchText.includes('code') || searchText.includes('coding')) {
    return 'Coding'
  }

  return 'Project'
}

export function getFocusMinutesForCard(card) {
  const estimatedTime = String(card?.estimatedTime ?? '')
  const minutesMatch = estimatedTime.match(/(\d{1,3})\s*(?:m|min|minute)/i)
  const minutes = minutesMatch ? Number(minutesMatch[1]) : 25

  if (!Number.isFinite(minutes)) {
    return 25
  }

  return Math.min(90, Math.max(5, Math.round(minutes)))
}

export function getActionItemsForTab(state, tab, now = new Date()) {
  const normalizedState = normalizeCardActionState(state, now)
  const normalizedTab = tab === 'insights' ? 'insights' : 'all'
  const sortByNewest = (left, right) =>
    new Date(right.createdAt ?? right.handledAt).getTime() -
    new Date(left.createdAt ?? left.handledAt).getTime()

  return {
    snoozed: Object.values(normalizedState.snoozed)
      .filter((item) => item.tab === normalizedTab)
      .sort((left, right) => new Date(left.until).getTime() - new Date(right.until).getTime()),
    handled: Object.values(normalizedState.handled)
      .filter((item) => item.tab === normalizedTab)
      .sort(sortByNewest),
  }
}
