const DEFAULT_OPENAI_MODEL = 'gpt-5-mini'

function getEnvString(name, fallbackValue) {
  const rawValue = process.env[name]

  if (typeof rawValue !== 'string') {
    return fallbackValue
  }

  const normalizedValue = rawValue.trim()

  return normalizedValue || fallbackValue
}

function pickEnvValue(candidates = [], fallbackValue) {
  for (const candidate of candidates) {
    const value = getEnvString(candidate.name, '')

    if (value) {
      return {
        value,
        source: candidate.name,
      }
    }
  }

  return {
    value: fallbackValue,
    source: 'default',
  }
}

export function getOpenAiRouteConfig(route = 'cardInsight', options = {}) {
  const defaultModel = options.defaultModel || DEFAULT_OPENAI_MODEL

  if (route === 'planning') {
    const model = pickEnvValue([
      { name: 'OPENAI_PLANNING_MODEL' },
      { name: 'OPENAI_BRIEFING_MODEL' },
    ], defaultModel)
    const reasoning = pickEnvValue([
      { name: 'OPENAI_PLANNING_REASONING_LEVEL' },
      { name: 'OPENAI_REASONING_LEVEL' },
    ], 'medium')

    return {
      model: model.value,
      reasoningLevel: reasoning.value,
      source: {
        model: model.source,
        reasoning: reasoning.source,
      },
    }
  }

  if (route === 'ask') {
    const model = pickEnvValue([
      { name: 'OPENAI_ASK_MODEL' },
      { name: 'OPENAI_PLANNING_MODEL' },
      { name: 'OPENAI_BRIEFING_MODEL' },
    ], defaultModel)
    const reasoning = pickEnvValue([
      { name: 'OPENAI_ASK_REASONING_LEVEL' },
      { name: 'OPENAI_PLANNING_REASONING_LEVEL' },
      { name: 'OPENAI_REASONING_LEVEL' },
    ], 'medium')

    return {
      model: model.value,
      reasoningLevel: reasoning.value,
      source: {
        model: model.source,
        reasoning: reasoning.source,
      },
    }
  }

  const model = pickEnvValue([
    { name: 'OPENAI_CARD_INSIGHT_MODEL' },
    { name: 'OPENAI_BRIEFING_MODEL' },
  ], defaultModel)
  const reasoning = pickEnvValue([
    { name: 'OPENAI_CARD_INSIGHT_REASONING_LEVEL' },
    { name: 'OPENAI_REASONING_LEVEL' },
  ], 'low')

  return {
    model: model.value,
    reasoningLevel: reasoning.value,
    source: {
      model: model.source,
      reasoning: reasoning.source,
    },
  }
}

export function getOpenAiModelRoutingDiagnostic(options = {}) {
  return {
    planning: getOpenAiRouteConfig('planning', options),
    cardInsight: getOpenAiRouteConfig('cardInsight', options),
    ask: getOpenAiRouteConfig('ask', options),
  }
}
