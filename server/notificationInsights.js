import { getOpenAiRouteConfig } from './openAiRouteConfig.js'

const DEFAULT_OPENAI_NOTIFICATION_INSIGHTS_MODEL = 'gpt-5-mini'
const DEFAULT_OPENAI_NOTIFICATION_INSIGHTS_REASONING_LEVEL = 'low'
const NOTIFICATION_INSIGHTS_PROMPT_VERSION = 'notification-insights-v4-daily-schedule-plan'
const MAX_OUTPUT_TOKENS = 9000
const MAX_OPENAI_ERROR_MESSAGE_LENGTH = 220
const RAW_RESPONSE_PREVIEW_LENGTH = 260
const STRUCTURED_RESPONSE_MODE_USED = true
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
const AI_TOP_LEVEL_NATIVE_ENHANCEMENT_TYPES = AI_NATIVE_ENHANCEMENT_TYPES.filter(
  (type) => !['aiDailySchedulePlan', 'scheduleBlockPlan', 'lookAheadDayPlan'].includes(type),
)
const AI_CREATED_CARD_TYPES = ['pattern', 'cleanup', 'warning', 'tradeoff']

function truncateText(value, maxLength = 240) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()

  if (text.length <= maxLength) {
    return text
  }

  return `${text.slice(0, maxLength - 3).trimEnd()}...`
}

function truncateForError(value, maxLength = MAX_OPENAI_ERROR_MESSAGE_LENGTH) {
  const normalizedValue = truncateText(value, maxLength)
  return normalizedValue || 'Unknown OpenAI error'
}

function notificationInputNeedsPlanningRoute(aiInsightInput = {}) {
  const mandatoryInsightTargets = Array.isArray(aiInsightInput?.mandatoryInsightTargets)
    ? aiInsightInput.mandatoryInsightTargets
    : []
  const mandatoryTargets = Array.isArray(aiInsightInput?.mandatoryTargets)
    ? aiInsightInput.mandatoryTargets
    : []
  const targets = [...mandatoryInsightTargets, ...mandatoryTargets]
  const targetText = [
    aiInsightInput?.currentAiTargets?.todaySchedule?.cardId,
    aiInsightInput?.currentAiTargets?.lookAhead?.cardId,
    aiInsightInput?.todaySchedule?.cardId,
    aiInsightInput?.todaySchedule?.id,
    aiInsightInput?.lookAhead?.cardId,
    aiInsightInput?.lookAhead?.id,
    ...targets.flatMap((target) => {
      if (typeof target === 'string') {
        return [target]
      }

      return [target?.type, target?.title, target?.id]
    }),
  ].filter(Boolean).join(' ')

  return /\b(today[_\s-]*schedule|daily[_\s-]*schedule|look[_\s-]*ahead|week[_\s-]*plan|planning)\b/i.test(targetText)
}

function readTextCandidate(value) {
  if (typeof value === 'string') {
    return value.trim()
  }

  if (value && typeof value === 'object') {
    if (typeof value.value === 'string') {
      return value.value.trim()
    }

    if (typeof value.text === 'string') {
      return value.text.trim()
    }

    if (value.text && typeof value.text === 'object' && typeof value.text.value === 'string') {
      return value.text.value.trim()
    }
  }

  return ''
}

function createResponseDiagnostic({
  rawResponse = '',
  parseAttempted = false,
  parsePassed = false,
  parseFailureReason = null,
  markdownFenceStripped = false,
  schemaValidationPassed = false,
  schemaValidationFailureReason = null,
  outputStoredAsValid = false,
  previousValidOutputKept = false,
} = {}) {
  const rawText = typeof rawResponse === 'string' ? rawResponse : ''
  const trimmedPreview = truncateText(rawText, RAW_RESPONSE_PREVIEW_LENGTH)

  return {
    rawResponseWasEmpty: rawText.trim().length === 0,
    rawResponseLength: rawText.length,
    rawResponsePreview: trimmedPreview || null,
    parseAttempted: Boolean(parseAttempted),
    parsePassed: Boolean(parsePassed),
    parseFailureReason,
    markdownFenceStripped: Boolean(markdownFenceStripped),
    structuredResponseModeUsed: STRUCTURED_RESPONSE_MODE_USED,
    schemaValidationPassed: Boolean(schemaValidationPassed),
    schemaValidationFailureReason,
    outputStoredAsValid: Boolean(outputStoredAsValid),
    previousValidOutputKept: Boolean(previousValidOutputKept),
  }
}

function createInsightError(message, { cause, responseDiagnostic, modelCalled = true } = {}) {
  const error = cause ? new Error(message, { cause }) : new Error(message)

  error.diagnostic = {
    endpointHandled: true,
    modelCalled: Boolean(modelCalled),
    cacheReused: false,
    responseParsing: responseDiagnostic ?? createResponseDiagnostic(),
  }

  return error
}

function collectResponsesTextCandidates(responseBody) {
  const candidates = []
  const pushCandidate = (value) => {
    const text = readTextCandidate(value)

    if (text) {
      candidates.push(text)
    }
  }

  pushCandidate(responseBody?.output_text)

  for (const outputItem of responseBody?.output ?? []) {
    pushCandidate(outputItem?.text)

    for (const contentItem of outputItem?.content ?? []) {
      const candidates = [
        contentItem?.text,
        contentItem?.message_text,
        contentItem?.output_text,
        contentItem?.value,
      ]

      if (typeof contentItem?.text === 'object' && contentItem.text) {
        candidates.push(contentItem.text.value)
      }

      for (const candidate of candidates) {
        pushCandidate(candidate)
      }
    }
  }

  return candidates
}

function extractResponsesText(responseBody) {
  const candidates = collectResponsesTextCandidates(responseBody)

  return candidates.find((candidate) => /^\s*(?:```(?:json)?\s*)?\{/i.test(candidate)) ?? candidates[0] ?? ''
}

function stripJsonCodeFence(outputText) {
  const trimmedOutput = String(outputText ?? '').trim()
  const fencedMatch = trimmedOutput.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)

  return {
    jsonText: fencedMatch ? fencedMatch[1].trim() : trimmedOutput,
    markdownFenceStripped: Boolean(fencedMatch),
  }
}

function parseJsonOutput(outputText) {
  const { jsonText, markdownFenceStripped } = stripJsonCodeFence(outputText)
  const baseDiagnostic = createResponseDiagnostic({
    rawResponse: outputText,
    parseAttempted: true,
    markdownFenceStripped,
  })

  try {
    return {
      parsedOutput: JSON.parse(jsonText),
      responseDiagnostic: {
        ...baseDiagnostic,
        parsePassed: true,
        parseFailureReason: null,
      },
    }
  } catch (error) {
    return {
      parsedOutput: null,
      responseDiagnostic: {
        ...baseDiagnostic,
        parsePassed: false,
        parseFailureReason: error instanceof Error ? truncateForError(error.message) : 'Unable to parse JSON',
      },
      parseError: error,
    }
  }
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function validateStringArray(value, fieldName) {
  if (!Array.isArray(value)) {
    return `${fieldName} must be an array`
  }

  return value.every((item) => typeof item === 'string')
    ? ''
    : `${fieldName} must contain only strings`
}

function validateNativeEnhancement(value, index) {
  if (!isPlainObject(value)) {
    return `nativeEnhancements[${index}] must be an object`
  }

  if (typeof value.cardId !== 'string' || !value.cardId.trim()) {
    return `nativeEnhancements[${index}].cardId must be a non-empty string`
  }

  if (!AI_TOP_LEVEL_NATIVE_ENHANCEMENT_TYPES.includes(value.enhancementType)) {
    return `nativeEnhancements[${index}].enhancementType is not allowed`
  }

  if (typeof value.text !== 'string' || !value.text.trim()) {
    return `nativeEnhancements[${index}].text must be a non-empty string`
  }

  return validateStringArray(value.sourceCardIds, `nativeEnhancements[${index}].sourceCardIds`)
}

function validateCardInsight(value, index) {
  if (!isPlainObject(value)) {
    return `cardInsights[${index}] must be an object`
  }

  if (typeof value.cardId !== 'string' || !value.cardId.trim()) {
    return `cardInsights[${index}].cardId must be a non-empty string`
  }

  if (typeof value.insight !== 'string' || !value.insight.trim()) {
    return `cardInsights[${index}].insight must be a non-empty string`
  }

  if (value.nativeSlot && !AI_NATIVE_ENHANCEMENT_TYPES.includes(value.nativeSlot)) {
    return `cardInsights[${index}].nativeSlot is not allowed`
  }

  return ''
}

function validateCreatedCard(value, index) {
  if (!isPlainObject(value)) {
    return `createdCards[${index}] must be an object`
  }

  if (!AI_CREATED_CARD_TYPES.includes(value.type)) {
    return `createdCards[${index}].type is not allowed`
  }

  if (typeof value.title !== 'string' || !value.title.trim()) {
    return `createdCards[${index}].title must be a non-empty string`
  }

  if (typeof value.body !== 'string' || !value.body.trim()) {
    return `createdCards[${index}].body must be a non-empty string`
  }

  return validateStringArray(value.relatedCardIds, `createdCards[${index}].relatedCardIds`)
}

function validateParsedNotificationInsightOutput(output) {
  if (!isPlainObject(output)) {
    return 'top-level output must be a JSON object'
  }

  if (output.dailyBrief !== undefined && output.dailyBrief !== null && !isPlainObject(output.dailyBrief)) {
    return 'dailyBrief must be null or an object'
  }

  if (output.nativeEnhancements !== undefined) {
    if (!Array.isArray(output.nativeEnhancements)) {
      return 'nativeEnhancements must be an array'
    }

    for (const [index, enhancement] of output.nativeEnhancements.entries()) {
      const failureReason = validateNativeEnhancement(enhancement, index)

      if (failureReason) {
        return failureReason
      }
    }
  }

  if (!Array.isArray(output.cardInsights)) {
    return 'cardInsights must be an array'
  }

  for (const [index, insight] of output.cardInsights.entries()) {
    const failureReason = validateCardInsight(insight, index)

    if (failureReason) {
      return failureReason
    }
  }

  if (!Array.isArray(output.createdCards)) {
    return 'createdCards must be an array'
  }

  for (const [index, card] of output.createdCards.entries()) {
    const failureReason = validateCreatedCard(card, index)

    if (failureReason) {
      return failureReason
    }
  }

  return ''
}

function compactPreviousAcceptedOutput(value) {
  if (!value || typeof value !== 'object') {
    return null
  }

  const output = value.output && typeof value.output === 'object' ? value.output : value

  return {
    nativeEnhancements: Array.isArray(output.nativeEnhancements) ? output.nativeEnhancements : [],
    dailyBrief: output.dailyBrief ?? null,
    cardInsights: Array.isArray(output.cardInsights) ? output.cardInsights : [],
    createdCards: Array.isArray(output.createdCards) ? output.createdCards : [],
  }
}

function summarizeOpenAiError(status, errorText) {
  try {
    const parsed = JSON.parse(errorText)
    const error = parsed?.error ?? parsed

    return {
      status,
      message: truncateForError(error?.message ?? errorText),
      type: truncateForError(error?.type ?? ''),
      param: truncateForError(error?.param ?? ''),
      code: truncateForError(error?.code ?? ''),
    }
  } catch {
    return {
      status,
      message: truncateForError(errorText),
      type: '',
      param: '',
      code: '',
    }
  }
}

function getInstructions() {
  return [
    'You enrich an existing deterministic notification feed for Northline.',
    'Deterministic cards are source of truth. You may only enrich or suggest. If no useful insight exists, return nothing for that card.',
    'Return exactly one strict JSON object only. No markdown, no prose outside JSON, no code fences, and no trailing commentary.',
    'Do not invent due dates, calendar events, workouts, assignments, source data, completions, or hidden/deleted cards.',
    'Do not suggest marking a task/topic/card complete unless the deterministic card already says completion is supported. Prefer "update the source status" or "decide whether to archive" for stale/passed items.',
    'Do not give medical advice. WHOOP data is only planning context.',
    'Respect healthContext.status: if WHOOP is stale or reauthRequired, say that it is stale only if relevant and do not treat recovery, strain, sleep, or workout status as current.',
    'Focus on tradeoffs, stuck items, next moves, what to ignore, waiting cleanup, exam-topic strategy, schedule-aware prioritization, and risk/conflict detection.',
    'Avoid repeating facts already obvious from the target card. Prefer no insight over filler.',
    'Every inline insight must answer at least one practical question: what should happen first, what should be deferred, whether it is urgent or noise, or the next concrete decision.',
    'Primary goal: enrich native deterministic card fields and rows. Do not create a separate AI annotation area when a native card field can hold the value.',
    'Put native card improvements first. Use nativeEnhancements for simple native labels and cardInsights native payloads for richer card-owned planning.',
    'Do not use top-level nativeEnhancements for aiDailySchedulePlan, scheduleBlockPlan, or lookAheadDayPlan. Today Schedule must use cardInsights.aiDailySchedulePlan; Look Ahead must use lookAheadDayPlans.',
    'Allowed nativeSlot values: aiDailySchedulePlan, subtitleAddOn, nativeNextAction, nativeTimingHint, nativeCleanupHint, scheduleBlockPlan, lookAheadDayPlan, eventFitLabel, weatherImpactLabel, whoopPlanningLabel, fallbackSuggestion.',
    'Use fallbackSuggestion only when the target card has no suitable native field. If the card is Today Schedule, Focus Block, Look Ahead, Topic, Exam, Project, Assignment/Admin/Task, Waiting, Brown Event, WHOOP, or Weather, it has a native slot.',
    'Primary goal is not a visible AI paragraph. The UI shows a small header marker; the useful text must live in native rows/subtitles/next-action/timing/cleanup labels.',
    'Use createdCards only for rare pattern, cleanup, warning, or tradeoff insights that no card owns.',
    'Use the previous accepted AI output as the baseline when it is provided. Preserve any still-valid rows, wording, ordering, and card choices. Only modify content that is no longer accurate or is directly affected by changed source facts. Do not rewrite for style variety.',
    'For stable updates, keep unchanged schedule blocks, Look Ahead notes, native next actions, and card wording as close to the previous accepted output as possible. Accuracy beats stability: replace stale or contradicted content.',
    'Usually return 2-4 useful cardInsights. Return 5 only when inlineInsightPolicy.maxInlineInsights is 5 and the day is unusually busy or high-pressure.',
    'Do not enrich every possible card. If Today Schedule already captures the detailed plan, Focus Block should only name the immediate next item. Prefer the highest-value overdue project/topic/exam over stale Waiting when Waiting lacks a specific item-level action.',
    'insight must summarize why the native enhancement exists. nativeText is the user-visible replacement/add-on text, normally under 120 characters. suggestedMove is optional and must be one short distinct action, normally under 100 characters.',
    'cleanupSuggestion is only for stale/noisy cards. reason is internal/debug context only, so keep it short and do not rely on it for user value.',
    'For vague projects, propose the smallest concrete next move. Example: "The long block fits numpy work; pick one concrete exercise before starting."',
    'For passed-but-incomplete exams or quizzes, use softer status language such as "update the status if it is actually done."',
    'For stale waiting items, use the actual waiting item/title and age when present. If the action would be generic, do not select Waiting; use the slot on an overdue project/topic/exam instead.',
    'For Look Ahead, summarize future week-level tradeoffs, clusters, opportunities, Brown events, shifts, deadlines, exams, or conflicts. Do not repeat Today Schedule and do not add a Today row when Today Schedule exists.',
    'Look Ahead is mandatory when present. Do not choose Waiting instead of Look Ahead unless Waiting has a specific cleanup action and Look Ahead also receives lookAheadDayPlans.',
    'Mandatory targets: Today Schedule must include aiDailySchedulePlan with a brief and one chronological list for the day. Look Ahead must include lookAheadDayPlans for future dates. Make them specific and grounded; do not write "Review your schedule" or generic productivity advice.',
    'Use AIInsightInput.localDate, AIInsightInput.localTime, and AIInsightInput.timezone for all today/tomorrow/due/look-ahead wording. UTC timestamps are transport metadata and must not define the user-facing local day.',
    'Today Schedule aiDailySchedulePlan.cardId must equal the required Today Schedule card ID exactly.',
    'Today Schedule aiDailySchedulePlan.brief must be 1-2 short practical sentences naming the day strategy and the main constraint/opportunity. No generic productivity fluff.',
    'Today Schedule aiDailySchedulePlan.items must be one chronological day plan. Do not render or name separate Events, Work time, Suggested, or Also today sections.',
    'Every factual calendar event in AIInsightInput.todaySchedule.events must appear in aiDailySchedulePlan.items as kind calendar_event, locked true, exact same title, exact same start/end. Never move, rename, shorten, hide, or make a calendar event optional.',
    'AIInsightInput.todaySchedule.allDayEvents are contextual constraints, not locked timed rows. They should make the day lighter without blocking every hour.',
    'Place AI-suggested work, due items, projects, topics, Brown events, workouts, buffers, and meals around locked calendar events. Never schedule any non-calendar item over a calendar event.',
    'Do not schedule Submitted or Reviewing applications as active work. Treat them as waiting/context only. Interviewing means interview prep; Offered means decision/research/conversation work.',
    'Meal windows are not meal durations. Schedule Lunch and Dinner as 30-minute kind meal items inside their windows when a free 30-minute slot exists; skip the meal if its whole window is blocked by calendar events.',
    'Normal task/project/topic/assignment blocks should be at least 20 minutes. Group tiny admin items instead of making 10-minute rows. 10-minute rows are only acceptable for transition, buffer, or wrap blocks.',
    'Prefer 4-8 Today Schedule rows on a normal day, not a minute-by-minute list. Use exact source-backed titles and avoid generic labels like "deep work", "focused progress", or "work block".',
    'WHOOP may influence whether a workout appears. Do not claim a workout is completed unless healthContext.status is live and healthContext.workoutToday is true. If workoutToday is true, do not schedule another workout unless clearly justified.',
    'When actual due items are known, use their exact source titles instead of vague labels such as "packing/admin" or "admin".',
    'Schedule labels must preserve actual source titles and English words. Do not truncate inside words, do not output garbled/non-English artifacts such as "Schedule夏", and repair to the source-backed title when the intended item is clear.',
    'Focus Block: do not enrich by default when Today Schedule has aiDailySchedulePlan. Only use nativeSlot nativeNextAction if it adds unique immediate-start value, for example "Start Topic 1 active recall". Do not use scheduleBlockPlan for Focus Block.',
    'Focus Block nativeText is invalid if it repeats the full work block range, says only "use the block", or duplicates the Today Schedule plan. Keep it short: immediate next item only.',
    'Look Ahead: prefer lookAheadDayPlans. date must match a future AIInsightInput.lookAhead.days[].date, not the local today row. label should add context to future rows while preserving all scheduled events, for example "lighter morning after Thesis Defense" or "Brown event fits better than shift-heavy days". Do not output Today/Tonight rows.',
    'Look Ahead rows are invalid if they are truncated, have unmatched quotes, call the wrong local date today/tomorrow, repeat Today Schedule tasks, or lack future events/deadlines/exams/Brown events/workload context.',
    'Look Ahead must include all-day multi-day events on each covered local date. Do not say "No major scheduled items" on a date covered by an all-day event.',
    'Topic and waiting insights must be concrete: for topics set nativeNextAction; for waiting items set nativeCleanupHint with archive, date the follow-up, or stop tracking casually.',
    'Exam cards should improve topic readiness guidance or nativeNextAction. Project cards should improve nativeNextAction. Assignment/Admin/Task cards should improve nativeTimingHint or nativeNextAction.',
    'Brown Event cards should use eventFitLabel. Weather cards should use weatherImpactLabel with practical impact only. WHOOP cards should use whoopPlanningLabel and must not claim a workout happened unless healthContext says workoutToday is true and WHOOP is live.',
    'Avoid generic labels: "deep work block", "focused progress", "choose one focused task", "use your time efficiently", "protect the block", "review your schedule", "review suggestion", "waiting on reply", "stay productive", and motivational filler.',
    'Use actual source-backed items: named topics, projects, assignments, Todoist tasks, waiting cleanup, admin items, Brown events, known day labels, and known weather/WHOOP facts.',
    'If Today Schedule exists or mandatoryInsightTargets includes today_schedule, set dailyBrief to null; attach daily guidance to Today Schedule nativeEnhancements, scheduleBlockPlans, or cardInsights instead.',
    'Daily brief is only allowed when there is no Today Schedule card to own day-level guidance.',
    'Do not write minute-by-minute plans unless the deterministic schedule explicitly calls for that level of detail. Prefer sequencing, tradeoffs, what not to do, and the smallest concrete next move.',
    'Do not duplicate the same sentence across title, body, insight, and bullets.',
    'Created cards must be rare. Never create daily brief, study plan, topic review, schedule plan, task reminder, or workout suggestion cards when deterministic cards own those ideas.',
    'For dailyBrief and createdCards, return empty strings or empty arrays for flexible fields that do not apply. createdCards may be type pattern, cleanup, warning, or tradeoff only when no deterministic card owns the insight.',
    'Priority order: Today Schedule if open time exists, Look Ahead if upcoming future events/deadlines change planning, highest-value overdue project/assignment/topic/exam, Waiting/Admin only with a specific item-level action, Brown Event only with a real go/skip/maybe decision, then at most one standalone pattern/cleanup/warning/tradeoff.',
    'Hard limits: max one dailyBrief, max five cardInsights, max one createdCard. Use fewer when fewer are useful.',
  ].join('\n')
}

function getJsonSchema() {
  return {
    name: 'northline_notification_insights',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['nativeEnhancements', 'dailyBrief', 'cardInsights', 'createdCards'],
      properties: {
        nativeEnhancements: {
          type: 'array',
          maxItems: 6,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['cardId', 'enhancementType', 'text', 'sourceCardIds', 'parentBlockId', 'start', 'end'],
            properties: {
              cardId: { type: 'string', maxLength: 120 },
              enhancementType: {
                type: 'string',
                enum: AI_TOP_LEVEL_NATIVE_ENHANCEMENT_TYPES,
              },
              text: { type: 'string', maxLength: 120 },
              sourceCardIds: {
                type: 'array',
                maxItems: 4,
                items: { type: 'string', maxLength: 120 },
              },
              parentBlockId: {
                anyOf: [
                  { type: 'string', maxLength: 140 },
                  { type: 'null' },
                ],
              },
              start: {
                anyOf: [
                  { type: 'string', maxLength: 24 },
                  { type: 'null' },
                ],
              },
              end: {
                anyOf: [
                  { type: 'string', maxLength: 24 },
                  { type: 'null' },
                ],
              },
            },
          },
        },
        dailyBrief: {
          anyOf: [
            {
              type: 'object',
              additionalProperties: false,
              required: ['title', 'body', 'bullets', 'relatedCardIds', 'confidence', 'priority'],
              properties: {
                title: { type: 'string', maxLength: 80 },
                body: { type: 'string', maxLength: 420 },
                bullets: {
                  type: 'array',
                  maxItems: 3,
                  items: { type: 'string', maxLength: 160 },
                },
                relatedCardIds: {
                  type: 'array',
                  maxItems: 4,
                  items: { type: 'string', maxLength: 120 },
                },
                confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
                priority: { type: 'string', enum: ['normal', 'high'] },
              },
            },
            { type: 'null' },
          ],
        },
        cardInsights: {
          type: 'array',
          maxItems: 5,
          items: {
            type: 'object',
            additionalProperties: false,
            required: [
              'cardId',
              'insight',
              'suggestedMove',
              'cleanupSuggestion',
              'nativeSlot',
              'nativeText',
              'aiDailySchedulePlan',
              'scheduleBlockPlans',
              'plannedSubBlocks',
              'lookAheadDayPlans',
              'priorityHint',
              'reason',
              'confidence',
            ],
            properties: {
              cardId: { type: 'string', maxLength: 120 },
              insight: { type: 'string', maxLength: 160 },
              suggestedMove: { type: 'string', maxLength: 85 },
              cleanupSuggestion: { type: 'string', maxLength: 85 },
              nativeSlot: {
                type: 'string',
                enum: [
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
                ],
              },
              nativeText: { type: 'string', maxLength: 120 },
              aiDailySchedulePlan: {
                anyOf: [
                  {
                    type: 'object',
                    additionalProperties: false,
                    required: ['cardId', 'brief', 'items'],
                    properties: {
                      cardId: { type: 'string', maxLength: 120 },
                      brief: { type: 'string', maxLength: 220 },
                      items: {
                        type: 'array',
                        maxItems: 10,
                        items: {
                          type: 'object',
                          additionalProperties: false,
                          required: [
                            'start',
                            'end',
                            'title',
                            'kind',
                            'sourceCardIds',
                            'sourceEventId',
                            'locked',
                            'aiSuggested',
                            'reason',
                          ],
                          properties: {
                            start: { type: 'string', maxLength: 24 },
                            end: { type: 'string', maxLength: 24 },
                            title: { type: 'string', maxLength: 95 },
                            kind: {
                              type: 'string',
                              enum: [
                                'calendar_event',
                                'task',
                                'assignment',
                                'project',
                                'topic',
                                'meal',
                                'workout',
                                'admin',
                                'application',
                                'buffer',
                                'optional',
                              ],
                            },
                            sourceCardIds: {
                              type: 'array',
                              maxItems: 4,
                              items: { type: 'string', maxLength: 120 },
                            },
                            sourceEventId: {
                              anyOf: [
                                { type: 'string', maxLength: 120 },
                                { type: 'null' },
                              ],
                            },
                            locked: { type: 'boolean' },
                            aiSuggested: { type: 'boolean' },
                            reason: { type: 'string', maxLength: 140 },
                          },
                        },
                      },
                    },
                  },
                  { type: 'null' },
                ],
              },
              scheduleBlockPlans: {
                type: 'array',
                maxItems: 4,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['parentBlockId', 'label', 'subBlocks', 'sourceCardIds'],
                  properties: {
                    parentBlockId: { type: 'string', maxLength: 140 },
                    label: { type: 'string', maxLength: 95 },
                    subBlocks: {
                      type: 'array',
                      maxItems: 4,
                      items: {
                        type: 'object',
                        additionalProperties: false,
                        required: ['startLabel', 'endLabel', 'durationMinutes', 'durationLabel', 'label', 'sourceCardIds', 'isOptional'],
                        properties: {
                          startLabel: { type: 'string', maxLength: 24 },
                          endLabel: { type: 'string', maxLength: 24 },
                          durationMinutes: {
                            anyOf: [
                              { type: 'number' },
                              { type: 'null' },
                            ],
                          },
                          durationLabel: { type: 'string', maxLength: 36 },
                          label: { type: 'string', maxLength: 95 },
                          sourceCardIds: {
                            type: 'array',
                            maxItems: 4,
                            items: { type: 'string', maxLength: 120 },
                          },
                          isOptional: { type: 'boolean' },
                        },
                      },
                    },
                    sourceCardIds: {
                      type: 'array',
                      maxItems: 4,
                      items: { type: 'string', maxLength: 120 },
                    },
                  },
                },
              },
              plannedSubBlocks: {
                type: 'array',
                maxItems: 8,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['parentBlockId', 'start', 'end', 'durationMinutes', 'title', 'sourceCardIds', 'isOptional'],
                  properties: {
                    parentBlockId: { type: 'string', maxLength: 140 },
                    start: {
                      anyOf: [
                        { type: 'string', maxLength: 24 },
                        { type: 'null' },
                      ],
                    },
                    end: {
                      anyOf: [
                        { type: 'string', maxLength: 24 },
                        { type: 'null' },
                      ],
                    },
                    durationMinutes: {
                      anyOf: [
                        { type: 'number' },
                        { type: 'null' },
                      ],
                    },
                    title: { type: 'string', maxLength: 95 },
                    sourceCardIds: {
                      type: 'array',
                      maxItems: 4,
                      items: { type: 'string', maxLength: 120 },
                    },
                    isOptional: { type: 'boolean' },
                  },
                },
              },
              lookAheadDayPlans: {
                type: 'array',
                maxItems: 7,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['date', 'label', 'sourceCardIds'],
                  properties: {
                    date: { type: 'string', maxLength: 20 },
                    label: { type: 'string', maxLength: 95 },
                    sourceCardIds: {
                      type: 'array',
                      maxItems: 4,
                      items: { type: 'string', maxLength: 120 },
                    },
                  },
                },
              },
              priorityHint: { type: 'string', enum: ['low', 'medium', 'high'] },
              reason: { type: 'string', maxLength: 140 },
              confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
            },
          },
        },
        createdCards: {
          type: 'array',
          maxItems: 1,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'type', 'title', 'body', 'bullets', 'relatedCardIds', 'reason', 'confidence'],
            properties: {
              id: { type: 'string', maxLength: 80 },
              type: { type: 'string', enum: AI_CREATED_CARD_TYPES },
              title: { type: 'string', maxLength: 90 },
              body: { type: 'string', maxLength: 240 },
              bullets: {
                type: 'array',
                maxItems: 2,
                items: { type: 'string', maxLength: 140 },
              },
              relatedCardIds: {
                type: 'array',
                maxItems: 4,
                items: { type: 'string', maxLength: 120 },
              },
              reason: { type: 'string', maxLength: 140 },
              confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
            },
          },
        },
      },
    },
  }
}

function buildRequestBody({ aiInsightInput, semanticHash, model, reasoningLevel, includeReasoning, previousAcceptedOutput }) {
  const requiredTodayScheduleCardId =
    aiInsightInput?.currentAiTargets?.todaySchedule?.cardId ||
    aiInsightInput?.mandatoryInsightTargets?.find?.((target) => target?.type === 'today_schedule')?.id ||
    aiInsightInput?.todaySchedule?.id ||
    null
  const contextInputText = [
    'Use only this compact AIInsightInput.',
    `semanticHash: ${semanticHash || 'unknown'}`,
    requiredTodayScheduleCardId
      ? `Required Today Schedule card ID: ${requiredTodayScheduleCardId}`
      : 'Required Today Schedule card ID: none',
    requiredTodayScheduleCardId
      ? `You must return a daily schedule plan for this exact card ID: ${requiredTodayScheduleCardId}`
      : 'No Today Schedule card is required for this request.',
    previousAcceptedOutput
      ? 'Previous accepted AI output is provided below. Use it as continuity context and preserve still-valid content.'
      : 'No valid previous accepted AI output is available for continuity.',
    previousAcceptedOutput ? JSON.stringify(compactPreviousAcceptedOutput(previousAcceptedOutput)) : '',
    JSON.stringify(aiInsightInput ?? {}),
  ].join('\n')
  const requestBody = {
    model,
    instructions: getInstructions(),
    input: [
      {
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: contextInputText,
          },
        ],
      },
    ],
    max_output_tokens: MAX_OUTPUT_TOKENS,
    text: {
      format: {
        type: 'json_schema',
        ...getJsonSchema(),
      },
    },
  }

  if (includeReasoning) {
    requestBody.reasoning = { effort: reasoningLevel }
  }

  if (!/^gpt-5(?:-|$)/i.test(String(model ?? ''))) {
    requestBody.temperature = 0.1
  }

  return requestBody
}

function isReasoningCompatibilityError(summary) {
  const text = `${summary?.param ?? ''} ${summary?.message ?? ''} ${summary?.type ?? ''}`.toLowerCase()
  return text.includes('reasoning')
}

async function requestOpenAiNotificationInsights(options) {
  const requestBody = buildRequestBody(options)
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify(requestBody),
  })

  if (!response.ok) {
    const errorText = await response.text()
    const summary = summarizeOpenAiError(response.status, errorText)
    const error = new Error(`OpenAI notification insight request failed with ${summary.status}: ${summary.message}`)
    error.summary = summary
    error.diagnostic = {
      endpointHandled: true,
      modelCalled: false,
      cacheReused: false,
      responseParsing: createResponseDiagnostic(),
    }
    throw error
  }

  const responseBody = await response.json()
  const outputText = extractResponsesText(responseBody)

  if (!outputText) {
    throw createInsightError(
      'OpenAI notification insight response did not contain text output',
      {
        responseDiagnostic: createResponseDiagnostic({
          rawResponse: '',
          parseAttempted: false,
          parseFailureReason: 'Response did not contain text output',
        }),
      },
    )
  }

  const { parsedOutput, responseDiagnostic, parseError } = parseJsonOutput(outputText)

  if (parseError) {
    throw createInsightError(
      'OpenAI notification insight response did not contain valid JSON',
      {
        cause: parseError,
        responseDiagnostic,
      },
    )
  }

  const schemaValidationFailureReason = validateParsedNotificationInsightOutput(parsedOutput)
  const validatedResponseDiagnostic = {
    ...responseDiagnostic,
    schemaValidationPassed: !schemaValidationFailureReason,
    schemaValidationFailureReason: schemaValidationFailureReason || null,
  }

  if (schemaValidationFailureReason) {
    throw createInsightError(
      `OpenAI notification insight response failed schema validation: ${schemaValidationFailureReason}`,
      {
        responseDiagnostic: validatedResponseDiagnostic,
      },
    )
  }

  return {
    output: parsedOutput,
    responseDiagnostic: validatedResponseDiagnostic,
  }
}

async function generateLiveNotificationInsights(options) {
  try {
    return await requestOpenAiNotificationInsights({
      ...options,
      includeReasoning: true,
    })
  } catch (error) {
    if (error?.summary && isReasoningCompatibilityError(error.summary)) {
      return requestOpenAiNotificationInsights({
        ...options,
        includeReasoning: false,
      })
    }

    throw error
  }
}

export async function generateNotificationInsights({ body = {} } = {}) {
  const generatedAt = new Date().toISOString()
  const settings = body.settings && typeof body.settings === 'object' ? body.settings : {}
  const aiEnabled = settings.aiEnabled !== false && Boolean(process.env.OPENAI_API_KEY)
  const route = notificationInputNeedsPlanningRoute(body.aiInsightInput ?? {}) ? 'planning' : 'cardInsight'
  const routeConfig = getOpenAiRouteConfig(route, {
    defaultModel: String(settings.model ?? '').trim() || DEFAULT_OPENAI_NOTIFICATION_INSIGHTS_MODEL,
  })
  const model = routeConfig.model
  const reasoningLevel = routeConfig.reasoningLevel || DEFAULT_OPENAI_NOTIFICATION_INSIGHTS_REASONING_LEVEL

  if (!aiEnabled) {
    return {
      mode: process.env.OPENAI_API_KEY ? 'disabled' : 'unavailable',
      status: process.env.OPENAI_API_KEY ? 'disabled' : 'unavailable',
      generatedAt,
      promptVersion: NOTIFICATION_INSIGHTS_PROMPT_VERSION,
      semanticHash: body.semanticHash ?? '',
      output: {
        nativeEnhancements: [],
        dailyBrief: null,
        cardInsights: [],
        createdCards: [],
      },
      diagnostic: {
        endpointHandled: true,
        modelCalled: false,
        cacheReused: false,
        stability: {
          continuityContextReceived: false,
          lowRandomnessSettingUsed: false,
        },
        responseParsing: createResponseDiagnostic(),
        modelRouting: {
          route,
          ...routeConfig,
        },
      },
      message: process.env.OPENAI_API_KEY
        ? 'Notification AI insights are disabled by settings.'
        : 'OPENAI_API_KEY is not configured, so no AI notification insights were generated.',
    }
  }

  const liveResult = await generateLiveNotificationInsights({
    aiInsightInput: body.aiInsightInput ?? {},
    previousAcceptedOutput: body.previousAcceptedOutput ?? null,
    semanticHash: body.semanticHash ?? '',
    model,
    reasoningLevel,
  })
  const output = liveResult.output

  return {
    mode: 'live',
    status: 'live',
    generatedAt,
    promptVersion: NOTIFICATION_INSIGHTS_PROMPT_VERSION,
    semanticHash: body.semanticHash ?? '',
    output,
    diagnostic: {
      endpointHandled: true,
      modelCalled: true,
      cacheReused: false,
      stability: {
        continuityContextReceived: Boolean(body.previousAcceptedOutput),
        lowRandomnessSettingUsed: !/^gpt-5(?:-|$)/i.test(String(model ?? '')),
      },
      responseParsing: liveResult.responseDiagnostic,
      modelRouting: {
        route,
        ...routeConfig,
      },
    },
    message: 'Notification AI insights generated from compact deterministic context.',
  }
}
