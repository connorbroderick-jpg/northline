import { getBrownDiningSnapshot } from './brownDining.js'
import { getBrownEventsSnapshot } from './brownEvents.js'
import { getGoogleCalendarSnapshot } from './googleCalendar.js'
import { getGoogleSheetsSnapshot } from './googleSheets.js'
import { getWeatherSnapshotForDiagnostic, isSourceSnapshotDiagnosticEnabled } from './sourceSnapshotDiagnostic.js'
import { getTodoistTasksSnapshot } from './todoistTasks.js'
import { getWhoopSnapshot } from './whoop.js'
import {
  buildBrownDiningSuggestionCards,
  buildBrownEventsSuggestionCards,
  buildDataIssueSuggestionCards,
  buildGoogleCalendarSuggestionCards,
  buildGoogleSheetsSuggestionCards,
  buildTodoistSuggestionCards,
  buildWeatherSuggestionCards,
  buildWhoopSuggestionCards,
} from '../src/utils/sourceSuggestionCards.js'

const DAY_IN_MS = 24 * 60 * 60 * 1000

function sanitizeText(value, maxLength = 180) {
  const normalizedValue = String(value ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\b(authorization|access_token|refresh_token|client_secret|api_key|token|secret)\b\s*[:=]\s*[^,\s}]+/gi, '$1=[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .trim()

  return normalizedValue.length <= maxLength
    ? normalizedValue
    : `${normalizedValue.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`
}

function getCardText(card) {
  return [
    card.title,
    card.subtitle,
    card.summary,
    card.detail,
    card.sourceMetadata?.groupName,
    ...(Array.isArray(card.detailSections)
      ? card.detailSections.flatMap((section) => [
          section.title,
          ...(Array.isArray(section.items) ? section.items : [section.body]),
        ])
      : []),
  ].filter(Boolean).join(' ')
}

async function settleSnapshot(source, loader) {
  try {
    return {
      source,
      ok: true,
      snapshot: await loader(),
      error: '',
    }
  } catch (error) {
    return {
      source,
      ok: false,
      snapshot: null,
      error: error instanceof Error ? sanitizeText(error.message, 220) : 'Source fetch failed.',
    }
  }
}

function normalizeStatusSnapshot(snapshot = {}) {
  return {
    ...snapshot,
    status: snapshot.status || snapshot.mode || 'not_connected',
  }
}

function getWeatherLocationFromSettings(settingsRows) {
  const row = (Array.isArray(settingsRows) ? settingsRows : []).find((settingRow) => {
    const settingName = String(settingRow.setting ?? '').toLowerCase()

    return (
      settingName.includes('weather location') ||
      settingName === 'location' ||
      settingName.includes('home base') ||
      settingName.includes('city')
    )
  })

  return sanitizeText(row?.value || row?.notes, 120)
}

function wrapWeatherForCards(snapshot = {}) {
  const weather = {
    ...snapshot,
    condition: snapshot.current?.condition ?? '',
    temperature: snapshot.current?.temperature ?? null,
    hourly: (Array.isArray(snapshot.hourly) ? snapshot.hourly : []).map((entry) => ({
      ...entry,
      timeLocal: entry.timeLocal || entry.localTime || entry.time,
      windSpeed: entry.windSpeed ?? entry.wind,
    })),
    daily: (Array.isArray(snapshot.daily) ? snapshot.daily : []).map((entry) => ({
      ...entry,
      label: entry.label || entry.date,
      summary: entry.summary || entry.condition,
    })),
  }

  return {
    weather,
    fetchedAt: snapshot.updatedAt ?? null,
    isLive: snapshot.mode === 'live',
    isCached: false,
    error: '',
  }
}

function parseLocalDate(value) {
  if (!value) {
    return null
  }

  const normalizedValue = String(value).trim()
  const dateOnlyMatch = normalizedValue.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  const date = dateOnlyMatch
    ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
    : new Date(normalizedValue)

  return Number.isNaN(date.getTime()) ? null : date
}

function getLocalDateKey(value) {
  const date = parseLocalDate(value)

  if (!date) {
    return ''
  }

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function startOfLocalDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function getDaysFromToday(value, now = new Date()) {
  const date = parseLocalDate(value)

  if (!date) {
    return null
  }

  return Math.round((startOfLocalDay(date).getTime() - startOfLocalDay(now).getTime()) / DAY_IN_MS)
}

function getRoutingStatusTag(card, now = new Date()) {
  const text = getCardText(card)
  const daysUntilDue = getDaysFromToday(card.dueDate, now)
  const decisionLabel = String(card.decisionLabel ?? '')

  if (['Today', 'Tomorrow', 'Upcoming', 'Needs Review'].includes(decisionLabel)) {
    return decisionLabel
  }

  if (/\b(sync failed|failed to load|unavailable|assignments did not load)\b/i.test(text)) {
    return 'Issue'
  }

  if (/\bworkout (logged|already logged)\b/i.test(text)) {
    return 'Workout Logged'
  }

  if (/\bsubmitted\b/i.test(text)) {
    return 'Submitted'
  }

  if (/\breviewing\b/i.test(text)) {
    return 'Reviewing'
  }

  if (/\binterviewing\b/i.test(text)) {
    return 'Interviewing'
  }

  if (/\boffered\b/i.test(text)) {
    return 'Offered'
  }

  if (/\bwithdrawn\b/i.test(text)) {
    return 'Withdrawn'
  }

  if (/\bdeclined\b/i.test(text)) {
    return 'Declined'
  }

  if (/\bwaiting\b/i.test(text)) {
    return 'Waiting'
  }

  if (/\b(stale|last worked)\b/i.test(text)) {
    return 'Stale'
  }

  if (daysUntilDue !== null && daysUntilDue < 0) {
    return 'Overdue'
  }

  if (daysUntilDue === 0) {
    return 'Today'
  }

  if (daysUntilDue === 1) {
    return 'Tomorrow'
  }

  return 'Info'
}

function countBy(cards, getKey) {
  return cards.reduce((counts, card) => {
    const key = getKey(card)
    counts[key] = (counts[key] ?? 0) + 1
    return counts
  }, {})
}

function hasTodayFocusSignal(card, text) {
  const payload = card.sourcePayload ?? {}

  return Boolean(
    payload.pinned ||
      payload.todayFocus ||
      payload.currentMainProject ||
      payload.recommendedToday ||
      payload.selectedForCurrentBlock ||
      payload.selectedToday ||
      payload.recommendedUseForCurrentBlock ||
      /\b(pinned|today'?s focus|current main project|selected for current block|recommended use for current block)\b/i.test(text),
  )
}

function getProjectDaysUntilDeadline(card, now = new Date()) {
  return typeof card.sourcePayload?.daysUntilDeadline === 'number'
    ? card.sourcePayload.daysUntilDeadline
    : getDaysFromToday(card.dueDate, now)
}

function projectHasHardDeadline(card, now = new Date()) {
  return Boolean(
    (card.sourcePayload?.deadline || card.dueDate) &&
      getProjectDaysUntilDeadline(card, now) !== null,
  )
}

function isCompletedProject(card, text) {
  const status = String(card.sourcePayload?.status ?? '').toLowerCase()

  return /\b(completed|complete|done|archived)\b/i.test(`${status} ${text}`)
}

function normalizeExamStatusKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function getExamStatusKey(card, text) {
  const payloadStatus = normalizeExamStatusKey(card.sourcePayload?.status)

  if (payloadStatus) {
    return payloadStatus
  }

  if (/\bready\b/i.test(text)) {
    return 'ready'
  }

  if (/\bcompleted|complete|done\b/i.test(text)) {
    return 'completed'
  }

  if (/\bstudying|not started|needs review|review\b/i.test(text)) {
    return 'needs_review'
  }

  return ''
}

function isExamHighPriority(card) {
  const priorityValue = card.sourcePayload?.priority
  const numericPriority = Number(priorityValue)

  return Boolean(
    card.sourcePayload?.highPriorityWithin7 ||
      (Number.isFinite(numericPriority) && numericPriority >= 3) ||
      /\b(high|urgent|priority)\b/i.test(String(priorityValue ?? '')),
  )
}

function examNeedsIndependentAttention(card, text) {
  const statusKey = getExamStatusKey(card, text)
  const readyOrCompleted = ['ready', 'completed', 'complete'].includes(statusKey)

  return isExamHighPriority(card) || !readyOrCompleted
}

function isWeatherScheduleChanging(card, text) {
  const impacts = card.sourcePayload?.impacts ?? card.sourcePayload?.weather?.impacts ?? {}
  const impactFlags = [
    ...(Array.isArray(impacts.today) ? impacts.today : []),
    ...(Array.isArray(impacts.next24Hours) ? impacts.next24Hours : []),
    ...(Array.isArray(impacts.next7Days) ? impacts.next7Days : []),
  ].join(' ')
  const weatherText = [
    card.sourcePayload?.nearTermSummary,
    card.sourcePayload?.scheduleImpactSummary,
    card.sourcePayload?.current?.condition,
    impactFlags,
  ].filter(Boolean).join(' ')
  const hasNoImpact = /\b(no weather issue|no schedule impact|clear tonight|mild|overcast only)\b/i.test(text)

  return !hasNoImpact &&
    /\b(rain likely|rain_likely|shower|storm|snow|ice|travel_caution|travel caution|high_wind|high wind|wind advisory|gust|outdoor_bad|outdoor bad|extreme heat|extreme cold|heat advisory|cold advisory|severe)\b/i.test(weatherText)
}

function getRoutingDecision(card, now = new Date()) {
  const cardType = String(card.cardType || 'unknown')
  const text = getCardText(card)
  const statusTag = getRoutingStatusTag(card, now)
  const daysUntilDue = getDaysFromToday(card.dueDate, now)
  const projectDeadlineDays = getProjectDaysUntilDeadline(card, now)
  const hasHardProjectDeadline = projectHasHardDeadline(card, now)
  const base = {
    section: 'Context',
    rank: 90,
    role: 'context',
    reason: 'background context',
    hidden: false,
  }

  if (cardType === 'today_schedule') {
    return { section: 'Active', rank: 0, role: 'system', reason: 'pinned rank 0' }
  }

  if (cardType === 'focus_block') {
    const blockStatus = String(card.sourcePayload?.scheduleCandidateBlock?.status ?? '').toLowerCase()
    return blockStatus === 'passed'
      ? { section: 'Context', rank: 95, role: 'context', reason: 'focus block already passed' }
      : { section: 'Active', rank: 1, role: 'system', reason: 'pinned rank 1' }
  }

  if (cardType === 'lookahead_schedule') {
    return { section: 'Needs Review', rank: 0, role: 'system', reason: 'pinned rank 0' }
  }

  if (cardType === 'exam_conflict' || cardType === 'travel_conflict') {
    return { section: 'Needs Review', rank: 10, role: 'review', reason: 'conflict/mismatch' }
  }

  if (cardType === 'data_issue') {
    return { section: 'Needs Review', rank: 20, role: 'review', reason: 'source warning' }
  }

  if (cardType === 'exam') {
    if (daysUntilDue === 0 || /\btoday\b/i.test(text)) {
      return { section: 'Active', rank: 20, role: 'action', reason: 'exam today' }
    }
    if (daysUntilDue === 1 || /\btomorrow\b/i.test(text)) {
      return { section: 'Active', rank: 30, role: 'action', reason: 'exam tomorrow' }
    }
    if (
      statusTag === 'Needs Review' ||
      (daysUntilDue !== null && daysUntilDue > 1 && daysUntilDue <= 7 && examNeedsIndependentAttention(card, text))
    ) {
      return { section: 'Needs Review', rank: 55, role: 'review', reason: 'future exam needs attention' }
    }
    return {
      section: 'Context',
      rank: daysUntilDue !== null && daysUntilDue > 7 ? 75 : 65,
      role: 'context',
      reason: 'future exam context',
    }
  }

  if (cardType === 'assignment') {
    if (daysUntilDue !== null && daysUntilDue < 0) {
      return { section: 'Active', rank: 40, role: 'action', reason: 'overdue assignment' }
    }
    if (daysUntilDue !== null && daysUntilDue <= 1) {
      return { section: 'Active', rank: 50, role: 'action', reason: 'assignment due today/tomorrow' }
    }
    return { section: 'Context', rank: 65, role: 'context', reason: 'future assignment' }
  }

  if (cardType === 'task') {
    const isWaiting = /\b(waiting|blocked|on hold|follow up if stale)\b/i.test(text)

    if (daysUntilDue !== null && daysUntilDue <= 0 && !isWaiting) {
      return { section: 'Active', rank: 60, role: 'action', reason: 'Todoist due today/overdue' }
    }
    if (isWaiting) {
      return { section: 'Needs Review', rank: 30, role: 'review', reason: 'waiting/stale task' }
    }
    return { section: 'Context', rank: 60, role: 'context', reason: 'future task' }
  }

  if (cardType === 'admin') {
    if (statusTag === 'Waiting') {
      return { section: 'Needs Review', rank: 40, role: 'review', reason: 'waiting admin item' }
    }
    if (statusTag === 'Submitted') {
      return { section: 'Needs Review', rank: 50, role: 'review', reason: 'submitted admin item' }
    }
    if (daysUntilDue !== null && daysUntilDue <= 1) {
      return { section: 'Active', rank: 70, role: 'action', reason: 'urgent admin deadline' }
    }
    return { section: 'Context', rank: 70, role: 'context', reason: 'future admin deadline' }
  }

  if (cardType === 'application') {
    if (['Declined', 'Withdrawn'].includes(statusTag)) {
      return { section: 'Hidden', rank: 900, role: 'hidden', reason: 'declined/withdrawn application' }
    }
    if (['Submitted', 'Reviewing', 'Waiting'].includes(statusTag) || /\bwaiting on response\b/i.test(text)) {
      return { section: 'Needs Review', rank: 50, role: 'review', reason: 'submitted/reviewing application' }
    }
    if (['Offered', 'Interviewing'].includes(statusTag) || (daysUntilDue !== null && daysUntilDue <= 1)) {
      return { section: 'Active', rank: 70, role: 'action', reason: 'urgent application decision/follow-up' }
    }
    return { section: 'Context', rank: 75, role: 'context', reason: 'application context' }
  }

  if (cardType === 'project') {
    const selectedToday = hasTodayFocusSignal(card, text)

    if (isCompletedProject(card, text) && !selectedToday) {
      return { section: 'Hidden', rank: 900, role: 'hidden', reason: 'completed project' }
    }
    if (selectedToday || (hasHardProjectDeadline && projectDeadlineDays !== null && projectDeadlineDays <= 1)) {
      return { section: 'Active', rank: 80, role: 'action', reason: 'selected/pinned or due now' }
    }
    if (hasHardProjectDeadline && projectDeadlineDays !== null && projectDeadlineDays > 1 && projectDeadlineDays <= 7) {
      return { section: 'Needs Review', rank: 75, role: 'review', reason: 'real project deadline within 7 days' }
    }
    if (hasHardProjectDeadline && projectDeadlineDays !== null && projectDeadlineDays > 60 && Number(card.urgency ?? 0) <= 2) {
      return { section: 'Hidden', rank: 900, role: 'hidden', reason: `project due in ${projectDeadlineDays} days` }
    }
    if (card.sourcePayload?.weeklyMinimum && !hasHardProjectDeadline) {
      return { section: 'Context', rank: 90, role: 'context', reason: 'weekly goal is not a hard deadline' }
    }
    return { section: 'Context', rank: 90, role: 'context', reason: 'maintenance project' }
  }

  if (cardType === 'weather') {
    return isWeatherScheduleChanging(card, text)
      ? { section: 'Needs Review', rank: 60, role: 'review', reason: 'weather affects schedule' }
      : { section: 'Context', rank: 10, role: 'context', reason: 'weather kept in Context because no notable impact' }
  }

  if (cardType === 'health') {
    return { section: 'Context', rank: 20, role: 'context', reason: 'health context only' }
  }

  if (cardType === 'dining') {
    return { section: 'Context', rank: 30, role: 'context', reason: 'dining context' }
  }

  if (cardType === 'brown_event') {
    return { section: 'Context', rank: 40, role: 'context', reason: 'top relevant Brown Event' }
  }

  return base
}

function sortRoutedEntries(entries) {
  return [...entries].sort((left, right) => {
    if (left.route.rank !== right.route.rank) {
      return left.route.rank - right.route.rank
    }

    if ((right.card.urgency ?? 0) !== (left.card.urgency ?? 0)) {
      return (right.card.urgency ?? 0) - (left.card.urgency ?? 0)
    }

    return new Date(right.card.createdAt).getTime() - new Date(left.card.createdAt).getTime()
  })
}

function summarizeEntry(entry) {
  return {
    title: sanitizeText(entry.card.title, 120),
    cardType: entry.card.cardType || 'unknown',
    rank: entry.route.rank,
    role: entry.route.role,
    reason: entry.route.reason,
  }
}

function getSourceDuplicateSuppressions(cards) {
  return cards
    .flatMap((card) =>
      (card.sourcePayload?.suppressedCardIds ?? []).map((suppressedId) => ({
        suppressedId: sanitizeText(suppressedId, 120),
        byCard: sanitizeText(card.title, 120),
        reason: 'duplicate/conflict represented by combined card',
      })),
    )
}

function normalizeRouteMatchText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function addExamCoverageKeys(keys, exam) {
  if (!exam) {
    return
  }

  const id = exam.id ?? exam.sheetExamId ?? exam.sourceId
  const title = normalizeRouteMatchText(exam.title || exam.name || exam.exam)
  const dateKey = getLocalDateKey(exam.date || exam.dateOnly || exam.dueDate)

  if (id) {
    keys.add(String(id))
    keys.add(`sheets-exam-${id}`)
  }

  if (title && dateKey) {
    keys.add(`${title}|${dateKey}`)
  }
}

function getLookAheadCoveredExamKeys(cards) {
  const keys = new Set()

  for (const card of cards) {
    if (card.cardType !== 'lookahead_schedule') {
      continue
    }

    const scheduleContext = card.sourcePayload?.scheduleContext ?? {}
    const todayExams = scheduleContext.today?.exams ?? []
    const lookaheadExams = (scheduleContext.lookahead?.days ?? [])
      .flatMap((day) => Array.isArray(day.exams) ? day.exams : [])

    for (const exam of [...todayExams, ...lookaheadExams]) {
      addExamCoverageKeys(keys, exam)
    }
  }

  return keys
}

function getCardExamCoverageKeys(card) {
  const keys = new Set()
  const title = normalizeRouteMatchText(card.title)
  const dateKey = getLocalDateKey(card.dueDate || card.sourcePayload?.dateOnly)
  const sheetExamId = card.sourcePayload?.sheetExamId

  if (card.id) {
    keys.add(String(card.id))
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

function isExamCoveredByLookAhead(card, coveredExamKeys) {
  return [...getCardExamCoverageKeys(card)].some((key) => coveredExamKeys.has(key))
}

function getRouteLevelDuplicateSuppressions(cards, now) {
  const coveredExamKeys = getLookAheadCoveredExamKeys(cards)
  const lookAheadCard = cards.find((card) => card.cardType === 'lookahead_schedule')

  return cards
    .filter((card) => {
      if (card.cardType !== 'exam') {
        return false
      }

      const daysUntilDue = getDaysFromToday(card.dueDate, now)
      const text = getCardText(card)

      return daysUntilDue !== null &&
        daysUntilDue > 1 &&
        daysUntilDue <= 7 &&
        isExamCoveredByLookAhead(card, coveredExamKeys) &&
        !examNeedsIndependentAttention(card, text)
    })
    .map((card) => ({
      suppressedId: sanitizeText(card.id, 120),
      byCard: sanitizeText(lookAheadCard?.title || 'Next 7 days', 120),
      reason: 'exam suppressed because Look Ahead already covers it',
    }))
}

function getDuplicateSuppressions(cards, now) {
  return [
    ...getSourceDuplicateSuppressions(cards),
    ...getRouteLevelDuplicateSuppressions(cards, now),
  ]
}

async function buildCards(options = {}) {
  const generatedAt = new Date().toISOString()
  const now = new Date(generatedAt)
  const [
    todoistResult,
    sheetsResult,
    calendarResult,
    brownEventsResult,
    diningResult,
    whoopResult,
  ] = await Promise.all([
    settleSnapshot('Todoist', getTodoistTasksSnapshot),
    settleSnapshot('Google Sheets', getGoogleSheetsSnapshot),
    settleSnapshot('Google Calendar', getGoogleCalendarSnapshot),
    settleSnapshot('Brown Events', getBrownEventsSnapshot),
    settleSnapshot('Brown Dining', getBrownDiningSnapshot),
    settleSnapshot('WHOOP', getWhoopSnapshot),
  ])
  const sheetsTabs = sheetsResult.snapshot?.tabs ?? {}
  const settingsRows = Array.isArray(sheetsTabs.settings) ? sheetsTabs.settings : []
  const weatherLocation = sanitizeText(options.weatherLocation, 120) || getWeatherLocationFromSettings(settingsRows)
  const weatherResult = await settleSnapshot(
    'Weather',
    () => getWeatherSnapshotForDiagnostic(weatherLocation),
  )
  const todoistSnapshot = normalizeStatusSnapshot(todoistResult.snapshot ?? {})
  const sheetsSnapshot = normalizeStatusSnapshot(sheetsResult.snapshot ?? {})
  const calendarSnapshot = normalizeStatusSnapshot(calendarResult.snapshot ?? {})
  const brownEventsSnapshot = normalizeStatusSnapshot(brownEventsResult.snapshot ?? {})
  const diningSnapshot = normalizeStatusSnapshot(diningResult.snapshot ?? {})
  const whoopSnapshot = normalizeStatusSnapshot(whoopResult.snapshot ?? {})
  const weatherCardSnapshot = wrapWeatherForCards(weatherResult.snapshot ?? {})
  const cards = [
    ...buildGoogleCalendarSuggestionCards(calendarSnapshot, now, {
      syncedAt: calendarSnapshot.syncedAt,
      sheetsTabs: { ...sheetsTabs, syncedAt: sheetsSnapshot.syncedAt },
      settings: settingsRows,
      diningSnapshot,
      whoopSnapshot,
      brownEventsSnapshot,
      todoistSnapshot,
    }),
    ...buildGoogleSheetsSuggestionCards(sheetsTabs, sheetsSnapshot.status, now, {
      syncedAt: sheetsSnapshot.syncedAt,
    }),
    ...buildTodoistSuggestionCards(todoistSnapshot.tasks ?? [], todoistSnapshot.status, now, {
      syncedAt: todoistSnapshot.syncedAt,
    }),
    ...buildWeatherSuggestionCards(weatherCardSnapshot, now, {
      settings: settingsRows,
    }),
    ...buildWhoopSuggestionCards(whoopSnapshot, now, {
      settings: settingsRows,
      syncedAt: whoopSnapshot.syncedAt,
    }),
    ...buildBrownEventsSuggestionCards(brownEventsSnapshot, now, {
      settings: settingsRows,
      syncedAt: brownEventsSnapshot.syncedAt,
    }),
    ...buildBrownDiningSuggestionCards(diningSnapshot, now, {
      settings: settingsRows,
      syncedAt: diningSnapshot.syncedAt,
    }),
    ...buildDataIssueSuggestionCards(
      [
        !calendarResult.ok ? { source: 'Google Calendar', message: calendarResult.error } : null,
        !sheetsResult.ok ? { source: 'Google Sheets', message: sheetsResult.error } : null,
        !todoistResult.ok ? { source: 'Todoist', message: todoistResult.error } : null,
      ].filter(Boolean),
      now,
    ),
  ]

  return {
    generatedAt,
    now,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    cards,
  }
}

export function isRoutingDiagnosticEnabled() {
  return isSourceSnapshotDiagnosticEnabled()
}

export async function buildRoutingDiagnostic(options = {}) {
  const { generatedAt, now, timezone, cards } = await buildCards(options)
  const duplicateSuppressions = getDuplicateSuppressions(cards, now)
  const suppressionsById = new Map(duplicateSuppressions.map((entry) => [entry.suppressedId, entry]))
  const inputCardCounts = countBy(cards, (card) => card.cardType || 'unknown')
  const routedEntries = cards.map((card) => {
    const suppression = suppressionsById.get(card.id)

    return {
      card,
      route: suppression
        ? { section: 'Hidden', rank: 900, role: 'hidden', reason: suppression.reason }
        : getRoutingDecision(card, now),
    }
  })
  const active = sortRoutedEntries(routedEntries.filter((entry) => entry.route.section === 'Active')).map(summarizeEntry)
  const needsReview = sortRoutedEntries(routedEntries.filter((entry) => entry.route.section === 'Needs Review')).map(summarizeEntry)
  const context = sortRoutedEntries(routedEntries.filter((entry) => entry.route.section === 'Context')).map(summarizeEntry)
  const hidden = sortRoutedEntries(routedEntries.filter((entry) => entry.route.section === 'Hidden')).map(summarizeEntry)

  return {
    status: 'ok',
    generatedAt,
    timezone,
    inputCardCounts,
    active,
    needsReview,
    context,
    hidden,
    duplicateSuppressions,
    projectDecisions: routedEntries
      .filter((entry) => entry.card.cardType === 'project')
      .map(summarizeEntry),
    adminApplicationDecisions: routedEntries
      .filter((entry) => ['admin', 'application'].includes(entry.card.cardType))
      .map(summarizeEntry),
    brownEventDecisions: routedEntries
      .filter((entry) => entry.card.cardType === 'brown_event')
      .map(summarizeEntry),
    warnings: [],
  }
}

function renderCountLines(counts) {
  return Object.entries(counts ?? {}).map(([key, value]) => `${key}: ${value}`)
}

function renderEntries(entries) {
  if (!entries.length) {
    return ['* none']
  }

  return entries.map((entry, index) =>
    `${index + 1}. ${entry.title} - ${entry.cardType} - ${entry.reason} - rank ${entry.rank}`,
  )
}

export function renderRoutingDiagnostic(diagnostic) {
  const lines = [
    'Routing Diagnostic',
    `generatedAt: ${diagnostic.generatedAt}`,
    `timezone: ${diagnostic.timezone}`,
    `overallStatus: ${diagnostic.status}`,
    '',
    'Input card counts:',
    ...renderCountLines(diagnostic.inputCardCounts),
    '',
    `Active (${diagnostic.active.length})`,
    ...renderEntries(diagnostic.active),
    '',
    `Needs Review (${diagnostic.needsReview.length})`,
    ...renderEntries(diagnostic.needsReview),
    '',
    `Context (${diagnostic.context.length})`,
    ...renderEntries(diagnostic.context),
    '',
    `Hidden / Suppressed (${diagnostic.hidden.length})`,
    ...renderEntries(diagnostic.hidden),
    '',
    'Duplicate suppressions',
    ...(diagnostic.duplicateSuppressions.length
      ? diagnostic.duplicateSuppressions.map((entry) => `* ${entry.suppressedId} - ${entry.reason} - by ${entry.byCard}`)
      : ['* none']),
    '',
    'Project decisions',
    ...renderEntries(diagnostic.projectDecisions),
    '',
    'Admin/Application decisions',
    ...renderEntries(diagnostic.adminApplicationDecisions),
    '',
    'Brown Event decisions',
    ...renderEntries(diagnostic.brownEventDecisions),
    '',
    'Warnings',
    ...(diagnostic.warnings.length ? diagnostic.warnings.map((warning) => `* ${warning}`) : ['* none']),
  ]

  return lines.join('\n')
}
