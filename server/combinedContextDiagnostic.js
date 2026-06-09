import {
  buildParsingFilteringDiagnostic,
  isParsingFilteringDiagnosticEnabled,
} from './parsingFilteringDiagnostic.js'

const DIRECT_ENTITY_TYPES = {
  assignment: 'assignment',
  exam: 'exam',
  project: 'project',
  admin: 'admin_item',
  application: 'application',
  todoist: 'todoist_task',
  dining: 'dining_meal',
  weather: 'weather_snapshot',
  whoop: 'workout_status',
  brownEvent: 'campus_event',
}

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

function sanitizeList(values, maxItems = 12, maxLength = 120) {
  return (Array.isArray(values) ? values : [])
    .map((value) => sanitizeText(value, maxLength))
    .filter(Boolean)
    .slice(0, maxItems)
}

function addWarning(warnings, message) {
  const warning = sanitizeText(message, 280)

  if (warning && !warnings.includes(warning)) {
    warnings.push(warning)
  }
}

function getDirectCount(filtering, entityType) {
  return filtering.byEntityType?.[entityType]?.directCardCount ?? 0
}

function getHiddenCount(filtering, entityType) {
  return filtering.byEntityType?.[entityType]?.hiddenCount ?? 0
}

function getRequiredFieldsPresent(entity, dateRequired = false) {
  return Boolean(
    entity?.title &&
      entity?.source &&
      entity?.entityType &&
      (!dateRequired || entity.parsedLocalDate || entity.localDate || entity.date),
  )
}

function getFallbackFieldsUsed(entity) {
  const fallbackUsed = entity?.fallbackUsed ?? {}
  return {
    nextStep: Boolean(fallbackUsed.nextStep),
    lastWork: Boolean(fallbackUsed.lastWork),
    priority: entity?.normalizedPriority === null || entity?.normalizedPriority === undefined,
    status: !entity?.normalizedStatus,
  }
}

function buildDirectSample(entity, dateRequired = false) {
  return {
    title: entity?.title ?? '(missing title)',
    reason: entity?.reason ?? '',
    requiredFieldsPresent: getRequiredFieldsPresent(entity, dateRequired),
    optionalFallbackFieldsUsed: getFallbackFieldsUsed(entity),
    includeInDirectCards: Boolean(entity?.includeInDirectCards),
  }
}

function getSheetSamples(parsed, group) {
  return parsed.sheets?.[group]?.samples ?? []
}

function getDirectSamples(parsed) {
  return {
    assignment: getSheetSamples(parsed, 'assignments')
      .filter((entity) => entity.includeInDirectCards)
      .slice(0, 3)
      .map((entity) => buildDirectSample(entity, true)),
    exam: getSheetSamples(parsed, 'exams')
      .filter((entity) => entity.includeInDirectCards)
      .slice(0, 3)
      .map((entity) => buildDirectSample(entity, true)),
    project: getSheetSamples(parsed, 'projects')
      .filter((entity) => entity.includeInDirectCards)
      .slice(0, 3)
      .map((entity) => buildDirectSample(entity)),
    admin: getSheetSamples(parsed, 'adminItems')
      .filter((entity) => entity.includeInDirectCards)
      .slice(0, 3)
      .map((entity) => buildDirectSample(entity, true)),
    application: getSheetSamples(parsed, 'applications')
      .filter((entity) => entity.includeInDirectCards)
      .slice(0, 3)
      .map((entity) => buildDirectSample(entity)),
    todoist: (parsed.todoistTasks?.samples ?? [])
      .filter((entity) => entity.includeInDirectCards)
      .slice(0, 3)
      .map((entity) => buildDirectSample(entity, false)),
    dining: (parsed.dining?.samples ?? [])
      .filter((entity) => entity.includeInDirectCards)
      .slice(0, 3)
      .map((entity) => buildDirectSample(entity, true)),
    weather: parsed.weather?.sample?.includeInDirectCards
      ? [buildDirectSample(parsed.weather.sample)]
      : [],
    whoop: parsed.whoop?.sample?.includeInDirectCards
      ? [buildDirectSample(parsed.whoop.sample)]
      : [],
    brownEvent: (parsed.brownEvents?.samples ?? [])
      .filter((entity) => entity.includeInDirectCards)
      .slice(0, 3)
      .map((entity) => buildDirectSample(entity, true)),
  }
}

function getParsedNext7SheetExams(parsed) {
  return (parsed.sheets?.exams?.samples ?? [])
    .filter((exam) => exam.isNext7Days && exam.includeInCombinedContext && !exam.hidden)
}

function getWarningSeverity(warning) {
  const text = String(warning ?? '').toLowerCase()

  if (
    text.includes('weekforecast') ||
    text.includes('stores counts only') ||
    text.includes('source fetch failed') ||
    text.includes('not counted')
  ) {
    return 'blocking'
  }

  return 'non-blocking'
}

function getInvalidHiddenReasonWarnings(hiddenExamples) {
  const invalidReasonPattern = /missing (?:lastwork|last work|nextstep|next step|notes?|location|priority|estimate)|unknown optional/i

  return (Array.isArray(hiddenExamples) ? hiddenExamples : [])
    .filter((example) => invalidReasonPattern.test(String(example.reason ?? '')))
    .map((example) => `Invalid hidden reason for "${example.title}": ${example.reason}`)
}

export function isCombinedContextDiagnosticEnabled() {
  return isParsingFilteringDiagnosticEnabled()
}

export async function buildCombinedContextDiagnostic(options = {}) {
  const parsingDiagnostic = await buildParsingFilteringDiagnostic(options)
  const warnings = [...parsingDiagnostic.warnings]
  const parsed = parsingDiagnostic.parsed
  const filtering = parsingDiagnostic.filtering
  const contexts = parsingDiagnostic.contexts
  const weekForecast = contexts.weekForecast
  const todaySchedule = contexts.todaySchedule
  const parsedNext7SheetExams = getParsedNext7SheetExams(parsed)
  const hiddenExamples = filtering.examples.hiddenOrNoise ?? []

  if (
    parsedNext7SheetExams.length > 0 &&
    weekForecast.weekForecastExamCount !== parsedNext7SheetExams.length
  ) {
    addWarning(
      warnings,
      `Parsed next-7-day Sheet exam count is ${parsedNext7SheetExams.length}, but WeekForecast exam count is ${weekForecast.weekForecastExamCount}.`,
    )
  }

  if (weekForecast.onlyStoresCounts) {
    addWarning(warnings, 'WeekForecast stores counts only; Look Ahead cannot render event names.')
  }

  for (const warning of getInvalidHiddenReasonWarnings(hiddenExamples)) {
    addWarning(warnings, warning)
  }

  const directCardCandidates = {
    assignmentDirectCardCount: getDirectCount(filtering, DIRECT_ENTITY_TYPES.assignment),
    examDirectCardCount: getDirectCount(filtering, DIRECT_ENTITY_TYPES.exam),
    projectDirectCardCount: getDirectCount(filtering, DIRECT_ENTITY_TYPES.project),
    adminDirectCardCount: getDirectCount(filtering, DIRECT_ENTITY_TYPES.admin),
    applicationDirectCardCount: getDirectCount(filtering, DIRECT_ENTITY_TYPES.application),
    todoistDirectCardCount: getDirectCount(filtering, DIRECT_ENTITY_TYPES.todoist),
    diningDirectCardCount: getDirectCount(filtering, DIRECT_ENTITY_TYPES.dining),
    weatherDirectCardCount: getDirectCount(filtering, DIRECT_ENTITY_TYPES.weather),
    whoopHealthDirectCardCount: getDirectCount(filtering, DIRECT_ENTITY_TYPES.whoop),
    brownEventDirectCardCount: getDirectCount(filtering, DIRECT_ENTITY_TYPES.brownEvent),
    samples: getDirectSamples(parsed),
  }

  const hiddenNoise = {
    hiddenCountByEntityType: Object.fromEntries(
      Object.entries(DIRECT_ENTITY_TYPES).map(([key, entityType]) => [
        key,
        getHiddenCount(filtering, entityType),
      ]),
    ),
    examples: hiddenExamples,
    validHiddenReasons: [
      'missing title/name',
      'invalid required date for date-based item',
      'completed and not needed for context',
      'declined/withdrawn and not needed',
      'too far out',
      'duplicate',
      'intentionally source-disabled',
    ],
    invalidHiddenReasonWarnings: getInvalidHiddenReasonWarnings(hiddenExamples),
  }

  return {
    status: warnings.some((warning) => getWarningSeverity(warning) === 'blocking')
      ? 'warning'
      : parsingDiagnostic.status,
    generatedAt: parsingDiagnostic.generatedAt,
    timezone: parsingDiagnostic.timezone,
    todaySchedule: {
      todayScheduleExists: todaySchedule.todayScheduleExists,
      calendarEventsTodayCount: todaySchedule.todayCalendarEventCount,
      calendarEventTitlesToday: todaySchedule.todayCalendarEventTitles,
      openBlockCount: todaySchedule.openBlockCount,
      examsTodayCount: todaySchedule.examTodayCount,
      examsTodayTitles: todaySchedule.examsTodayTitles ?? [],
      assignmentsDueOrOverdueCount: todaySchedule.assignmentDueOrOverdueCount,
      assignmentsDueOrOverdueTitles: todaySchedule.assignmentDueOrOverdueTitles ?? [],
      todoistDueTodayCount: todaySchedule.todoistDueTodayCount ?? 0,
      todoistDueTodayTitles: todaySchedule.todoistDueTodayTitles ?? [],
      workoutStatusIncluded: todaySchedule.workoutStatusIncluded,
      weatherIncluded: Boolean(parsed.weather?.sample?.includeInScheduleContext),
      mealWindowsIncluded: todaySchedule.mealWindowsIncluded,
      diningIncluded: Boolean(parsed.dining?.lunchExists || parsed.dining?.dinnerExists),
      storesActualObjects: todaySchedule.todayScheduleExists,
      onlyStoresCounts: false,
    },
    weekForecast: {
      weekForecastExists: weekForecast.weekForecastExists,
      startDate: weekForecast.startDate,
      endDate: weekForecast.endDate,
      dayCount: weekForecast.dayCount,
      calendarEventCount: weekForecast.weekForecastCalendarEventCount,
      calendarEventTitlesByDay: weekForecast.calendarEventTitlesByDay,
      examCount: weekForecast.weekForecastExamCount,
      examTitlesByDay: weekForecast.examTitlesByDay,
      assignmentDeadlineCount: weekForecast.weekForecastAssignmentDeadlineCount,
      assignmentTitlesByDay: weekForecast.assignmentTitlesByDay,
      adminDeadlineCount: weekForecast.weekForecastAdminDeadlineCount,
      adminTitlesByDay: weekForecast.adminTitlesByDay,
      todoistUpcomingCount: weekForecast.weekForecastTodoistUpcomingCount,
      todoistTitlesByDay: weekForecast.todoistTitlesByDay,
      weatherImpactCount: weekForecast.weekForecastWeatherImpactCount,
      weatherImpactsByDay: weekForecast.weatherImpactsByDay,
      brownEventCount: weekForecast.weekForecastBrownEventCount,
      brownEventTitlesByDay: weekForecast.brownEventTitlesByDay,
      storesActualObjects: weekForecast.storesActualObjects,
      onlyStoresCounts: weekForecast.onlyStoresCounts,
      parsedNext7SheetExamCount: parsedNext7SheetExams.length,
      parsedNext7SheetExamTitles: parsedNext7SheetExams.map((exam) => exam.title),
    },
    lookAhead: contexts.lookAhead,
    aiContext: contexts.aiContext,
    directCardCandidates,
    hiddenNoise,
    warnings: warnings.map((warning) => ({
      message: warning,
      severity: getWarningSeverity(warning),
    })),
  }
}

function formatCount(value) {
  return Number.isFinite(Number(value)) ? String(Number(value)) : '0'
}

function renderByDay(groups) {
  const entries = Object.entries(groups ?? {})

  if (!entries.length) {
    return ['* none']
  }

  return entries.map(([date, titles]) => `* ${date}: ${sanitizeList(titles, 20, 120).join(', ')}`)
}

function renderDirectSamples(samples) {
  const flattened = Object.entries(samples ?? {})
    .flatMap(([type, typeSamples]) =>
      (Array.isArray(typeSamples) ? typeSamples : []).map((sample) => ({
        type,
        ...sample,
      })),
    )
    .slice(0, 10)

  if (!flattened.length) {
    return ['* none']
  }

  return flattened.map((sample) =>
    `* ${sample.type}: ${sample.title} | direct=${sample.includeInDirectCards} | required=${sample.requiredFieldsPresent} | reason=${sanitizeText(sample.reason, 120)}`,
  )
}

export function renderCombinedContextDiagnostic(diagnostic) {
  const { todaySchedule, weekForecast, aiContext, directCardCandidates, hiddenNoise, warnings } = diagnostic
  const lines = [
    'Combined Context Diagnostic',
    `generatedAt: ${diagnostic.generatedAt}`,
    `timezone: ${diagnostic.timezone}`,
    `overallStatus: ${diagnostic.status}`,
    '',
    'TodaySchedule',
    `exists: ${todaySchedule.todayScheduleExists}`,
    `calendarEventsToday: ${formatCount(todaySchedule.calendarEventsTodayCount)}`,
    `calendarEventTitlesToday: ${todaySchedule.calendarEventTitlesToday.length ? todaySchedule.calendarEventTitlesToday.join(', ') : 'none'}`,
    `openBlockCount: ${formatCount(todaySchedule.openBlockCount)}`,
    `examsToday: ${formatCount(todaySchedule.examsTodayCount)}`,
    `examsTodayTitles: ${todaySchedule.examsTodayTitles.length ? todaySchedule.examsTodayTitles.join(', ') : 'none'}`,
    `assignmentsDueOrOverdue: ${formatCount(todaySchedule.assignmentsDueOrOverdueCount)}`,
    `assignmentsDueOrOverdueTitles: ${todaySchedule.assignmentsDueOrOverdueTitles.length ? todaySchedule.assignmentsDueOrOverdueTitles.join(', ') : 'none'}`,
    `todoistDueToday: ${formatCount(todaySchedule.todoistDueTodayCount)}`,
    `todoistDueTodayTitles: ${todaySchedule.todoistDueTodayTitles.length ? todaySchedule.todoistDueTodayTitles.join(', ') : 'none'}`,
    `workoutStatusIncluded: ${todaySchedule.workoutStatusIncluded}`,
    `weatherIncluded: ${todaySchedule.weatherIncluded}`,
    `mealWindowsIncluded: ${todaySchedule.mealWindowsIncluded}`,
    `diningIncluded: ${todaySchedule.diningIncluded}`,
    `storesActualObjects: ${todaySchedule.storesActualObjects}`,
    '',
    'WeekForecast',
    `exists: ${weekForecast.weekForecastExists}`,
    `window: ${weekForecast.startDate ?? 'unknown'} -> ${weekForecast.endDate ?? 'unknown'}`,
    `dayCount: ${formatCount(weekForecast.dayCount)}`,
    `calendarEvents: ${formatCount(weekForecast.calendarEventCount)}`,
    'calendarEventsByDay:',
    ...renderByDay(weekForecast.calendarEventTitlesByDay),
    `exams: ${formatCount(weekForecast.examCount)}`,
    'examsByDay:',
    ...renderByDay(weekForecast.examTitlesByDay),
    `assignments: ${formatCount(weekForecast.assignmentDeadlineCount)}`,
    'assignmentsByDay:',
    ...renderByDay(weekForecast.assignmentTitlesByDay),
    `adminDeadlines: ${formatCount(weekForecast.adminDeadlineCount)}`,
    'adminDeadlinesByDay:',
    ...renderByDay(weekForecast.adminTitlesByDay),
    `todoistUpcoming: ${formatCount(weekForecast.todoistUpcomingCount)}`,
    'todoistByDay:',
    ...renderByDay(weekForecast.todoistTitlesByDay),
    `weatherImpacts: ${formatCount(weekForecast.weatherImpactCount)}`,
    'weatherImpactsByDay:',
    ...renderByDay(weekForecast.weatherImpactsByDay),
    `brownEvents: ${formatCount(weekForecast.brownEventCount)}`,
    'brownEventsByDay:',
    ...renderByDay(weekForecast.brownEventTitlesByDay),
    `storesActualObjects: ${weekForecast.storesActualObjects}`,
    `onlyStoresCounts: ${weekForecast.onlyStoresCounts}`,
    `parsedNext7SheetExamCount: ${formatCount(weekForecast.parsedNext7SheetExamCount)}`,
    `parsedNext7SheetExamTitles: ${weekForecast.parsedNext7SheetExamTitles.length ? weekForecast.parsedNext7SheetExamTitles.join(', ') : 'none'}`,
    '',
    'AIContext',
    `exists: ${aiContext.aiContextExists}`,
    `receivesTodaySchedule: ${aiContext.receivesTodaySchedule}`,
    `receivesWeekForecast: ${aiContext.receivesWeekForecast}`,
    `receivesLookAhead: ${aiContext.receivesLookAhead}`,
    `receivesCompactWeatherImpacts: ${aiContext.receivesCompactWeatherImpacts}`,
    `receivesWorkoutStatus: ${aiContext.receivesWorkoutStatus}`,
    `receivesTopDirectCardCandidates: ${aiContext.receivesTopDirectCardCandidates}`,
    `receivesDeadlines: ${aiContext.receivesDeadlines}`,
    `receivesExams: ${aiContext.receivesExams}`,
    `buildsSeparateWeekContextFromRenderedCards: ${aiContext.buildsSeparateWeekContextFromRenderedCards}`,
    '',
    'Direct Card Candidates',
    `assignment: ${formatCount(directCardCandidates.assignmentDirectCardCount)}`,
    `exam: ${formatCount(directCardCandidates.examDirectCardCount)}`,
    `project: ${formatCount(directCardCandidates.projectDirectCardCount)}`,
    `admin: ${formatCount(directCardCandidates.adminDirectCardCount)}`,
    `application: ${formatCount(directCardCandidates.applicationDirectCardCount)}`,
    `todoist: ${formatCount(directCardCandidates.todoistDirectCardCount)}`,
    `dining: ${formatCount(directCardCandidates.diningDirectCardCount)}`,
    `weather: ${formatCount(directCardCandidates.weatherDirectCardCount)}`,
    `whoopHealth: ${formatCount(directCardCandidates.whoopHealthDirectCardCount)}`,
    `brownEvent: ${formatCount(directCardCandidates.brownEventDirectCardCount)}`,
    'samples:',
    ...renderDirectSamples(directCardCandidates.samples),
    '',
    'Hidden/Noise',
    ...Object.entries(hiddenNoise.hiddenCountByEntityType).map(([type, count]) => `${type}: ${formatCount(count)}`),
    'examples:',
    ...(hiddenNoise.examples.length
      ? hiddenNoise.examples.map((example) => `* ${example.entityType}: ${example.title} | ${sanitizeText(example.reason, 140)}`)
      : ['* none']),
    '',
    'Warnings',
    ...(warnings.length
      ? warnings.map((warning) => `* [${warning.severity}] ${warning.message}`)
      : ['* none']),
  ]

  return lines.join('\n')
}
