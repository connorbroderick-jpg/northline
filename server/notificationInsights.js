const DEFAULT_OPENAI_NOTIFICATION_INSIGHTS_MODEL = 'gpt-5-mini'
const DEFAULT_OPENAI_NOTIFICATION_INSIGHTS_REASONING_LEVEL = 'low'
const NOTIFICATION_INSIGHTS_PROMPT_VERSION = 'notification-insights-v3-native-enhancements'
const MAX_OUTPUT_TOKENS = 1500
const MAX_OPENAI_ERROR_MESSAGE_LENGTH = 220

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

function getEnvString(name, fallbackValue) {
  const value = String(process.env[name] ?? '').trim()
  return value || fallbackValue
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

function extractResponsesText(responseBody) {
  const topLevelOutputText = readTextCandidate(responseBody?.output_text)

  if (topLevelOutputText) {
    return topLevelOutputText
  }

  for (const outputItem of responseBody?.output ?? []) {
    const outputItemText = readTextCandidate(outputItem?.text)

    if (outputItemText) {
      return outputItemText
    }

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
        const text = readTextCandidate(candidate)

        if (text) {
          return text
        }
      }
    }
  }

  return ''
}

function stripJsonCodeFence(outputText) {
  const trimmedOutput = String(outputText ?? '').trim()
  const fencedMatch = trimmedOutput.match(/```(?:json)?\s*([\s\S]*?)\s*```/)

  return fencedMatch ? fencedMatch[1].trim() : trimmedOutput
}

function parseJsonOutput(outputText) {
  return JSON.parse(stripJsonCodeFence(outputText))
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
    'Return strict JSON only. No markdown. No prose outside JSON.',
    'Do not invent due dates, calendar events, workouts, assignments, source data, completions, or hidden/deleted cards.',
    'Do not suggest marking a task/topic/card complete unless the deterministic card already says completion is supported. Prefer "update the source status" or "decide whether to archive" for stale/passed items.',
    'Do not give medical advice. WHOOP data is only planning context.',
    'Respect healthContext.status: if WHOOP is stale or reauthRequired, say that it is stale only if relevant and do not treat recovery, strain, sleep, or workout status as current.',
    'Focus on tradeoffs, stuck items, next moves, what to ignore, waiting cleanup, exam-topic strategy, schedule-aware prioritization, and risk/conflict detection.',
    'Avoid repeating facts already obvious from the target card. Prefer no insight over filler.',
    'Every inline insight must answer at least one practical question: what should happen first, what should be deferred, whether it is urgent or noise, or the next concrete decision.',
    'Primary goal: enrich native deterministic card fields and rows. Do not create a separate AI annotation area when a native card field can hold the value.',
    'Use nativeSlot and nativeText to identify the native card part being improved. Use scheduleBlockPlans for Today Schedule workBlocks and lookAheadDayPlans for Look Ahead future day rows.',
    'Allowed nativeSlot values: subtitleAddOn, nativeNextAction, nativeTimingHint, nativeCleanupHint, scheduleBlockPlan, lookAheadDayPlan, eventFitLabel, weatherImpactLabel, whoopPlanningLabel, fallbackSuggestion.',
    'Use fallbackSuggestion only when the target card has no suitable native field. If the card is Today Schedule, Focus Block, Look Ahead, Topic, Exam, Project, Assignment/Admin/Task, Waiting, Brown Event, WHOOP, or Weather, it has a native slot.',
    'Primary goal is not a visible AI paragraph. The UI shows a small header marker; the useful text must live in native rows/subtitles/next-action/timing/cleanup labels.',
    'Use createdCards only for rare pattern, cleanup, warning, or tradeoff insights that no card owns.',
    'Usually return 2-4 useful cardInsights. Return 5 only when inlineInsightPolicy.maxInlineInsights is 5 and the day is unusually busy or high-pressure.',
    'Do not enrich every possible card. If Today Schedule already captures the detailed plan, Focus Block should only name the immediate next item. Prefer the highest-value overdue project/topic/exam over stale Waiting when Waiting lacks a specific item-level action.',
    'insight must summarize why the native enhancement exists. nativeText is the user-visible replacement/add-on text, normally under 120 characters. suggestedMove is optional and must be one short distinct action, normally under 100 characters.',
    'cleanupSuggestion is only for stale/noisy cards. reason is internal/debug context only, so keep it short and do not rely on it for user value.',
    'For vague projects, propose the smallest concrete next move. Example: "The long block fits numpy work; pick one concrete exercise before starting."',
    'For passed-but-incomplete exams or quizzes, use softer status language such as "update the status if it is actually done."',
    'For stale waiting items, use the actual waiting item/title and age when present. If the action would be generic, do not select Waiting; use the slot on an overdue project/topic/exam instead.',
    'For Look Ahead, summarize future week-level tradeoffs, clusters, opportunities, Brown events, shifts, deadlines, exams, or conflicts. Do not repeat Today Schedule and do not add a Today row when Today Schedule exists.',
    'Mandatory targets: if AIInsightInput.mandatoryInsightTargets includes today_schedule or lookahead_schedule, cardInsights must include those cardId values. Make them specific and grounded; do not write "Review your schedule" or generic productivity advice.',
    'Today Schedule: prefer scheduleBlockPlans with subBlocks. parentBlockId must be one of AIInsightInput.todaySchedule.workBlocks[].id. Split crammed multi-task labels into clear suggested subBlocks like "9:20-9:40 Topic 1 active recall" and "9:40-10:30 Continue Learn Python / numpy". If exact times are uncertain, use durationLabel such as "20 min" and "remaining time". Do not overfill the parent block.',
    'Focus Block: use nativeSlot nativeNextAction and nativeText with the immediate concrete selected item from the current/next schedule suggestion, for example "Topic 1 active recall" or "Continue numpy".',
    'Look Ahead: prefer lookAheadDayPlans. date must match AIInsightInput.lookAhead.days[].date. label should improve a future day row using known future items, for example "BB shift - only small admin", "lighter day - Topic 2 or Python catch-up", or "Brown event fits better than shift-heavy days". Do not output Today/Tonight rows.',
    'Topic and waiting insights must be concrete: for topics set nativeNextAction; for waiting items set nativeCleanupHint with archive, date the follow-up, or stop tracking casually.',
    'Exam cards should improve topic readiness guidance or nativeNextAction. Project cards should improve nativeNextAction. Assignment/Admin/Task cards should improve nativeTimingHint or nativeNextAction.',
    'Brown Event cards should use eventFitLabel. Weather cards should use weatherImpactLabel with practical impact only. WHOOP cards should use whoopPlanningLabel and must not claim a workout happened unless healthContext says workoutToday is true and WHOOP is live.',
    'Avoid generic labels: "deep work block", "focused progress", "choose one focused task", "use your time efficiently", "protect the block", "review your schedule", "review suggestion", "waiting on reply", "stay productive", and motivational filler.',
    'Use actual source-backed items: named topics, projects, assignments, Todoist tasks, waiting cleanup, admin items, Brown events, known day labels, and known weather/WHOOP facts.',
    'If Today Schedule exists or mandatoryInsightTargets includes today_schedule, set dailyBrief to null; attach daily guidance to the Today Schedule cardInsight instead.',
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
      required: ['dailyBrief', 'cardInsights', 'createdCards'],
      properties: {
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
              'scheduleBlockPlans',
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
                        required: ['startLabel', 'endLabel', 'durationMinutes', 'durationLabel', 'label', 'sourceCardIds'],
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
              type: { type: 'string', enum: ['pattern', 'tradeoff', 'cleanup', 'ignore', 'warning'] },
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

function buildRequestBody({ aiInsightInput, semanticHash, model, reasoningLevel, includeReasoning }) {
  const contextInputText = [
    'Use only this compact AIInsightInput.',
    `semanticHash: ${semanticHash || 'unknown'}`,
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
    throw error
  }

  const responseBody = await response.json()
  const outputText = extractResponsesText(responseBody)

  if (!outputText) {
    throw new Error('OpenAI notification insight response did not contain text output')
  }

  try {
    return parseJsonOutput(outputText)
  } catch (error) {
    throw new Error('OpenAI notification insight response did not contain valid JSON', { cause: error })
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
  const model =
    String(settings.model ?? '').trim() ||
    getEnvString('OPENAI_NOTIFICATION_INSIGHTS_MODEL', getEnvString('OPENAI_BRIEFING_MODEL', DEFAULT_OPENAI_NOTIFICATION_INSIGHTS_MODEL))
  const reasoningLevel = getEnvString(
    'OPENAI_NOTIFICATION_INSIGHTS_REASONING_LEVEL',
    getEnvString('OPENAI_REASONING_LEVEL', DEFAULT_OPENAI_NOTIFICATION_INSIGHTS_REASONING_LEVEL),
  )

  if (!aiEnabled) {
    return {
      mode: process.env.OPENAI_API_KEY ? 'disabled' : 'unavailable',
      status: process.env.OPENAI_API_KEY ? 'disabled' : 'unavailable',
      generatedAt,
      promptVersion: NOTIFICATION_INSIGHTS_PROMPT_VERSION,
      semanticHash: body.semanticHash ?? '',
      output: {
        dailyBrief: null,
        cardInsights: [],
        createdCards: [],
      },
      diagnostic: {
        endpointHandled: true,
        modelCalled: false,
        cacheReused: false,
      },
      message: process.env.OPENAI_API_KEY
        ? 'Notification AI insights are disabled by settings.'
        : 'OPENAI_API_KEY is not configured, so no AI notification insights were generated.',
    }
  }

  const output = await generateLiveNotificationInsights({
    aiInsightInput: body.aiInsightInput ?? {},
    semanticHash: body.semanticHash ?? '',
    model,
    reasoningLevel,
  })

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
    },
    message: 'Notification AI insights generated from compact deterministic context.',
  }
}
