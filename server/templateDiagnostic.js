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

const REQUIRED_DISPLAY_FIELDS = [
  'id',
  'cardType',
  'source',
  'title',
  'subtitle',
  'tags',
  'icon',
  'sourceLabel',
  'updatedAt',
  'collapsed',
  'expanded',
]

const EXPECTED_CARD_TYPES = [
  'today_schedule',
  'lookahead_schedule',
  'assignment',
  'exam',
  'project',
  'admin',
  'application',
  'task',
  'weather',
  'dining',
  'health',
  'brown_event',
]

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

function addWarning(warnings, message) {
  const warning = sanitizeText(message, 260)

  if (warning && !warnings.includes(warning)) {
    warnings.push(warning)
  }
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

function getCardText(card) {
  return [
    card.title,
    card.subtitle,
    card.summary,
    card.detail,
    ...(Array.isArray(card.detailSections)
      ? card.detailSections.flatMap((section) => [
          section.title,
          ...(Array.isArray(section.items) ? section.items : [section.body]),
        ])
      : []),
  ]
    .filter(Boolean)
    .join(' ')
}

function countFallbacks(cards) {
  return cards.reduce(
    (counts, card) => {
      const text = getCardText(card)

      if (/\bClarify next action\b/i.test(text)) {
        counts.nextStep += 1
      }

      if (/\bNo recent update\b/i.test(text)) {
        counts.lastWork += 1
      }

      return counts
    },
    {
      nextStep: 0,
      lastWork: 0,
    },
  )
}

function getMissingDisplayFields(card) {
  return REQUIRED_DISPLAY_FIELDS.filter((field) => {
    const value = card[field]

    if (field === 'tags') {
      return !Array.isArray(value) || value.length === 0
    }

    if (field === 'collapsed' || field === 'expanded') {
      return !value || typeof value !== 'object' || Array.isArray(value)
    }

    return value === null || value === undefined || value === ''
  })
}

function countBy(cards, getKey) {
  return cards.reduce((counts, card) => {
    const key = getKey(card)
    counts[key] = (counts[key] ?? 0) + 1
    return counts
  }, {})
}

function getTemplateHandlers(cards) {
  return cards.reduce((handlers, card) => {
    const cardType = card.cardType || 'unknown'
    const templateName = card.templateName || 'unknown'
    handlers[cardType] = [...new Set([...(handlers[cardType] ?? []), templateName])]
    return handlers
  }, {})
}

function getCardSamples(cards) {
  return cards.slice(0, 20).map((card) => ({
    id: sanitizeText(card.id, 120),
    cardType: card.cardType || 'unknown',
    templateName: card.templateName || 'unknown',
    title: sanitizeText(card.title, 120),
    subtitle: sanitizeText(card.subtitle || card.summary, 160),
    source: sanitizeText(card.source, 80),
    tags: Array.isArray(card.tags) ? card.tags.map((tag) => sanitizeText(tag, 40)).slice(0, 4) : [],
    genericTemplateUsed: Boolean(card.genericTemplateUsed),
  }))
}

function getMissingRequiredCards(cards) {
  return cards
    .map((card) => ({
      id: sanitizeText(card.id, 120),
      cardType: card.cardType || 'unknown',
      title: sanitizeText(card.title, 120),
      missingFields: getMissingDisplayFields(card),
    }))
    .filter((card) => card.missingFields.length > 0)
}

function getScheduleTemplateSummary(cards) {
  const todayCard = cards.find((card) => card.cardType === 'today_schedule')
  const lookaheadCard = cards.find((card) => card.cardType === 'lookahead_schedule')
  const scheduleContext = lookaheadCard?.sourcePayload?.scheduleContext ?? null
  const todaySchedule = scheduleContext?.today ?? todayCard?.sourcePayload?.scheduleContext?.today ?? null
  const lookahead = scheduleContext?.lookahead ?? null
  const lookAheadTemplateDays = [
    todaySchedule
      ? {
          calendarEvents: (todaySchedule.fixedEvents ?? []).filter((event) => !event.isAllDay),
          exams: todaySchedule.exams ?? [],
          todoistTasks: todaySchedule.todoistDueToday ?? todaySchedule.todoistActionableToday ?? [],
        }
      : null,
    ...(lookahead?.days ?? []),
  ].filter(Boolean)

  return {
    todayScheduleCardExists: Boolean(todayCard),
    lookAheadCardExists: Boolean(lookaheadCard),
    todayTemplate: todayCard?.templateName ?? null,
    lookAheadTemplate: lookaheadCard?.templateName ?? null,
    todayExpandedSections: (todayCard?.detailSections ?? []).map((section) => sanitizeText(section.title, 80)),
    lookAheadExpandedSections: (lookaheadCard?.detailSections ?? []).map((section) => sanitizeText(section.title, 80)),
    todayScheduleObjectReceived: Boolean(todaySchedule),
    weekForecastObjectReceived: Boolean(lookahead),
    todayCalendarEventTitles: (todaySchedule?.fixedEvents ?? [])
      .map((event) => sanitizeText(event.title, 120))
      .filter(Boolean)
      .slice(0, 8),
    lookAheadCalendarEventTitles: lookAheadTemplateDays
      .flatMap((day) => (day.calendarEvents ?? []).map((event) => sanitizeText(event.title, 120)))
      .filter(Boolean)
      .slice(0, 12),
    lookAheadExamTitles: lookAheadTemplateDays
      .flatMap((day) => (day.exams ?? []).map((exam) => sanitizeText(exam.title, 120)))
      .filter(Boolean)
      .slice(0, 12),
    lookAheadTodoistTitles: lookAheadTemplateDays
      .flatMap((day) => (day.todoistTasks ?? []).map((task) => sanitizeText(task.title, 120)))
      .filter(Boolean)
      .slice(0, 12),
  }
}

function cardUsesForbiddenGenericText(card) {
  return /Calendar checked successfully|Next 7 days are summarized|Review week|Choose the next concrete action/i.test(getCardText(card))
}

export function isTemplateDiagnosticEnabled() {
  return isSourceSnapshotDiagnosticEnabled()
}

export async function buildTemplateDiagnostic(options = {}) {
  const generatedAt = new Date().toISOString()
  const now = new Date(generatedAt)
  const warnings = []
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

  for (const result of [
    todoistResult,
    sheetsResult,
    calendarResult,
    brownEventsResult,
    diningResult,
    whoopResult,
    weatherResult,
  ]) {
    if (!result.ok) {
      addWarning(warnings, `${result.source} fetch failed: ${result.error}`)
    }
  }

  const todoistSnapshot = normalizeStatusSnapshot(todoistResult.snapshot ?? {})
  const sheetsSnapshot = normalizeStatusSnapshot(sheetsResult.snapshot ?? {})
  const calendarSnapshot = normalizeStatusSnapshot(calendarResult.snapshot ?? {})
  const brownEventsSnapshot = normalizeStatusSnapshot(brownEventsResult.snapshot ?? {})
  const diningSnapshot = normalizeStatusSnapshot(diningResult.snapshot ?? {})
  const whoopSnapshot = normalizeStatusSnapshot(whoopResult.snapshot ?? {})
  const weatherCardSnapshot = wrapWeatherForCards(weatherResult.snapshot ?? {})
  const sourceCards = [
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
  const cardTypeCounts = {
    ...Object.fromEntries(EXPECTED_CARD_TYPES.map((cardType) => [cardType, 0])),
    ...countBy(sourceCards, (card) => card.cardType || 'unknown'),
  }
  const cardsMissingRequiredDisplayFields = getMissingRequiredCards(sourceCards)
  const genericTemplateUsed = sourceCards.filter((card) => card.genericTemplateUsed)
  const forbiddenTextCards = sourceCards.filter(cardUsesForbiddenGenericText)

  if (genericTemplateUsed.length) {
    addWarning(warnings, `${genericTemplateUsed.length} card(s) used the generic template.`)
  }

  if (cardsMissingRequiredDisplayFields.length) {
    addWarning(warnings, `${cardsMissingRequiredDisplayFields.length} card(s) are missing required display fields.`)
  }

  if (forbiddenTextCards.length) {
    addWarning(warnings, `${forbiddenTextCards.length} card(s) still contain old generic template text.`)
  }

  return {
    status: warnings.length ? 'warning' : 'ok',
    generatedAt,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    cardTypeCounts,
    templateHandlers: getTemplateHandlers(sourceCards),
    missingOptionalFallbackCounts: countFallbacks(sourceCards),
    cardsMissingRequiredDisplayFields,
    genericTemplateUsed: genericTemplateUsed.length,
    genericTemplateSamples: getCardSamples(genericTemplateUsed).slice(0, 5),
    scheduleTemplates: getScheduleTemplateSummary(sourceCards),
    samples: getCardSamples(sourceCards),
    warnings,
  }
}

function renderCountLines(counts) {
  return Object.entries(counts ?? {}).map(([key, value]) => `${key}: ${value}`)
}

function renderTemplateHandlers(handlers) {
  const entries = Object.entries(handlers ?? {})

  if (!entries.length) {
    return ['* none']
  }

  return entries.map(([cardType, templates]) => `* ${cardType}: ${templates.join(', ')}`)
}

function renderSamples(samples) {
  if (!samples.length) {
    return ['* none']
  }

  return samples.slice(0, 14).map((sample) =>
    `* ${sample.cardType}: ${sample.title} | ${sample.templateName} | ${sample.subtitle || 'no subtitle'}`,
  )
}

export function renderTemplateDiagnostic(diagnostic) {
  const schedule = diagnostic.scheduleTemplates
  const missingCards = diagnostic.cardsMissingRequiredDisplayFields
  const lines = [
    'Template Diagnostic',
    `generatedAt: ${diagnostic.generatedAt}`,
    `timezone: ${diagnostic.timezone}`,
    `overallStatus: ${diagnostic.status}`,
    '',
    'Card Type Counts',
    ...renderCountLines(diagnostic.cardTypeCounts),
    '',
    'Template Handlers',
    ...renderTemplateHandlers(diagnostic.templateHandlers),
    '',
    'Fallbacks',
    `nextStep: ${diagnostic.missingOptionalFallbackCounts.nextStep}`,
    `lastWork: ${diagnostic.missingOptionalFallbackCounts.lastWork}`,
    '',
    'Combined Context Templates',
    `todayScheduleCardExists: ${schedule.todayScheduleCardExists}`,
    `todayTemplate: ${schedule.todayTemplate ?? 'none'}`,
    `todaySections: ${schedule.todayExpandedSections.length ? schedule.todayExpandedSections.join(', ') : 'none'}`,
    `todayCalendarEvents: ${schedule.todayCalendarEventTitles.length ? schedule.todayCalendarEventTitles.join(', ') : 'none'}`,
    `lookAheadCardExists: ${schedule.lookAheadCardExists}`,
    `lookAheadTemplate: ${schedule.lookAheadTemplate ?? 'none'}`,
    `lookAheadSections: ${schedule.lookAheadExpandedSections.length ? schedule.lookAheadExpandedSections.join(', ') : 'none'}`,
    `lookAheadCalendarEvents: ${schedule.lookAheadCalendarEventTitles.length ? schedule.lookAheadCalendarEventTitles.join(', ') : 'none'}`,
    `lookAheadExams: ${schedule.lookAheadExamTitles.length ? schedule.lookAheadExamTitles.join(', ') : 'none'}`,
    `lookAheadTodoist: ${schedule.lookAheadTodoistTitles.length ? schedule.lookAheadTodoistTitles.join(', ') : 'none'}`,
    '',
    `genericTemplateUsed: ${diagnostic.genericTemplateUsed}`,
    'cardsMissingRequiredDisplayFields:',
    ...(missingCards.length
      ? missingCards.map((card) => `* ${card.cardType}: ${card.title} | missing=${card.missingFields.join(', ')}`)
      : ['* none']),
    '',
    'Samples',
    ...renderSamples(diagnostic.samples),
    '',
    'Warnings',
    ...(diagnostic.warnings.length
      ? diagnostic.warnings.map((warning) => `* ${warning}`)
      : ['* none']),
  ]

  return lines.join('\n')
}
