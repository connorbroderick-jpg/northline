const DEFAULT_OPENAI_NOTIFICATION_INSIGHTS_MODEL = 'gpt-5-mini'
const DEFAULT_OPENAI_NOTIFICATION_INSIGHTS_REASONING_LEVEL = 'low'
const NOTIFICATION_INSIGHTS_PROMPT_VERSION = 'notification-insights-v1'
const MAX_OUTPUT_TOKENS = 1800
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
    'Primary goal: enrich existing deterministic cards with cardInsights. Use aiCards only when the idea cannot fit a target card.',
    'Prefer 3-5 useful cardInsights and 0-1 aiCards over creating multiple standalone cards.',
    'For vague projects, propose the smallest concrete next move and a realistic time box. Example: "Spend 20 minutes defining and completing the smallest Fitness Tracker task, not trying to finish all 4 hours."',
    'For passed-but-incomplete exams or quizzes, recommend marking complete or updating status so they stop appearing as active study items.',
    'For stale waiting items, use the waiting age when present and recommend archive, close, or setting a real follow-up date.',
    'For Look Ahead, summarize week-level tradeoffs, clusters, or conflicts. Do not repeat the event/deadline list.',
    'Mandatory targets: if AIInsightInput.mandatoryInsightTargets includes today_schedule or lookahead_schedule, cardInsights must include those cardId values. Make them specific and grounded; do not write "Review your schedule" or generic productivity advice.',
    'If Today Schedule exists or mandatoryInsightTargets includes today_schedule, set dailyBrief to null; attach daily guidance to the Today Schedule cardInsight instead.',
    'Daily brief is only allowed when there is no Today Schedule card to own day-level guidance.',
    'Do not write minute-by-minute plans unless the deterministic schedule explicitly calls for that level of detail. Prefer sequencing, tradeoffs, what not to do, and the smallest concrete next move.',
    'Do not duplicate the same sentence across title, body, insight, and bullets.',
    'AI-created cards should be flexible prose: title, short body, optional bullets, optional reason. Do not write fake Status, Progress, Last step, or Next step metadata.',
    'For dailyBrief and createdCards, return empty strings or empty arrays for flexible fields that do not apply.',
    'AI-created cards should be used only when an inline insight is not enough. Never duplicate a deterministic card.',
    'Priority order: first cardInsights on deterministic cards, then dailyBrief if useful, then aiCards only if the idea does not fit an existing card.',
    'Hard limits: max one dailyBrief, max six cardInsights, max two aiCards, one to two concise sentences per insight.',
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
          maxItems: 6,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['cardId', 'insight', 'suggestedMove', 'cleanupSuggestion', 'priorityHint', 'reason', 'confidence'],
            properties: {
              cardId: { type: 'string', maxLength: 120 },
              insight: { type: 'string', maxLength: 260 },
              suggestedMove: { type: 'string', maxLength: 160 },
              cleanupSuggestion: { type: 'string', maxLength: 180 },
              priorityHint: { type: 'string', enum: ['low', 'medium', 'high'] },
              reason: { type: 'string', maxLength: 180 },
              confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
            },
          },
        },
        createdCards: {
          type: 'array',
          maxItems: 2,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'type', 'title', 'body', 'bullets', 'relatedCardIds', 'reason', 'confidence'],
            properties: {
              id: { type: 'string', maxLength: 80 },
              type: { type: 'string', enum: ['daily_brief', 'plan', 'pattern', 'tradeoff', 'cleanup', 'ignore', 'warning'] },
              title: { type: 'string', maxLength: 90 },
              body: { type: 'string', maxLength: 420 },
              bullets: {
                type: 'array',
                maxItems: 4,
                items: { type: 'string', maxLength: 180 },
              },
              relatedCardIds: {
                type: 'array',
                maxItems: 4,
                items: { type: 'string', maxLength: 120 },
              },
              reason: { type: 'string', maxLength: 180 },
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
    message: 'Notification AI insights generated from compact deterministic context.',
  }
}
