const AI_INSIGHT_HISTORY_MAX_PATTERNS = 5
const AI_INSIGHT_EXAM_TOPIC_LIMIT = 5
const AI_INSIGHT_WEATHER_LIMIT = 3
const AI_INSIGHT_CARD_LIMIT = 2
const AI_INSIGHT_INLINE_LIMIT = 5
const VOLATILE_HASH_KEYS = new Set([
  'updatedAt',
  'createdAt',
  'syncedAt',
  'fetchedAt',
  'generatedAt',
  'refreshedAt',
  'cacheAgeMinutes',
  'sourceStatus',
  'sourceMetadata',
  'diagnostics',
  'diagnostic',
  'runtimeDiagnostic',
  'scheduleContextDebug',
  'calendarRuntimeDiagnostic',
  'calendarEventDisplayDiagnostic',
  'weatherDiagnostic',
  'healthDiagnostic',
  'localTime',
  'inputPreview',
])

const AI_CARD_TYPE_LABELS = {
  plan: 'AI Plan',
  pattern: 'AI Pattern',
  tradeoff: 'AI Tradeoff',
  cleanup: 'AI Cleanup',
  ignore: 'AI Insight',
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function compactText(value, maxLength = 180) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()

  if (!text || text.length <= maxLength) {
    return text
  }

  return `${text.slice(0, maxLength - 3).trimEnd()}...`
}

function normalizeKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/&amp;/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }

  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
    .join(',')}}`
}

export function createStableHash(value) {
  const text = typeof value === 'string' ? value : stableStringify(value)
  let hash = 0x811c9dc5

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }

  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function stripVolatileFields(value) {
  if (Array.isArray(value)) {
    const strippedItems = value.map(stripVolatileFields)

    if (strippedItems.every((item) => isPlainObject(item) && (item.id || item.title || item.start))) {
      return strippedItems.sort((left, right) =>
        String(left.id ?? left.title ?? left.start ?? '').localeCompare(String(right.id ?? right.title ?? right.start ?? '')),
      )
    }

    return strippedItems
  }

  if (!isPlainObject(value)) {
    return value
  }

  return Object.keys(value)
    .sort()
    .reduce((nextValue, key) => {
      if (VOLATILE_HASH_KEYS.has(key)) {
        return nextValue
      }

      const nestedValue = stripVolatileFields(value[key])

      if (nestedValue !== undefined) {
        nextValue[key] = nestedValue
      }

      return nextValue
    }, {})
}

export function createSemanticHash(input) {
  return createStableHash(stripVolatileFields(input))
}

export function createContentHash(value) {
  return createStableHash(stripVolatileFields(value))
}

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function getLocalTimeLabel(date = new Date()) {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function getCardType(card) {
  return String(card?.cardType ?? card?.category ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_')
}

function getCardSection(card) {
  const explicitSection = String(card?.sourcePayload?.aiSection ?? card?.notificationSection ?? '').trim()

  if (explicitSection) {
    return explicitSection
  }

  const type = getCardType(card)
  const searchText = [
    card?.title,
    card?.summary,
    card?.short,
    card?.decisionLabel,
    card?.category,
    card?.source,
    card?.sourcePayload?.scheduleKind,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  const dueDate = card?.dueDate ? new Date(card.dueDate) : null
  const daysUntil = dueDate && !Number.isNaN(dueDate.getTime())
    ? Math.ceil((new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime() - new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime()) / 86400000)
    : null

  if (
    type === 'today_schedule' ||
    type === 'focus_block' ||
    searchText.includes('overdue') ||
    (daysUntil !== null && daysUntil <= 1) ||
    Number(card?.urgency) >= 4
  ) {
    return 'Active'
  }

  if (
    type === 'lookahead_schedule' ||
    searchText.includes('waiting') ||
    searchText.includes('stale') ||
    searchText.includes('needs review') ||
    searchText.includes('failed to load') ||
    searchText.includes('conflict')
  ) {
    return 'Needs Review'
  }

  return 'Context'
}

function getDetailItems(card, titlePattern) {
  const section = Array.isArray(card?.detailSections)
    ? card.detailSections.find((candidate) => titlePattern.test(String(candidate?.title ?? '').trim()))
    : null

  return Array.isArray(section?.items)
    ? section.items.map((item) => compactText(item, 140)).filter(Boolean)
    : []
}

function summarizeCard(card, section = getCardSection(card)) {
  const statusItems = getDetailItems(card, /^(status|when|state)$/i)
  const nextItems = getDetailItems(card, /^(next step|next move|suggested action|action)$/i)
  const whyItems = getDetailItems(card, /^(why shown|why flagged|why)$/i)

  return {
    id: String(card?.id ?? ''),
    title: compactText(card?.title, 100),
    type: getCardType(card) || compactText(card?.category, 40),
    section,
    source: compactText(card?.source, 60),
    status: compactText(statusItems[0] || card?.decisionLabel || card?.summary || card?.short, 140),
    dueDate: card?.dueDate ?? null,
    urgency: Number.isFinite(Number(card?.urgency)) ? Number(card.urgency) : null,
    nextAction: compactText(nextItems[0] || card?.recommendedAction || card?.actionLabel, 140),
    reasonShown: compactText(whyItems[0] || card?.inclusionReason, 140),
  }
}

function getLookAheadSummary(cards) {
  const card = cards.find((candidate) => getCardType(candidate) === 'lookahead_schedule')

  if (!card) {
    return null
  }

  const scheduleContext = card.sourcePayload?.scheduleContext ?? {}
  const days = Array.isArray(scheduleContext.lookahead?.days)
    ? scheduleContext.lookahead.days.slice(0, 7).map((day) => ({
        date: day.date ?? null,
        label: compactText(day.label || day.date, 40),
        workload: compactText(day.workloadLevel, 40),
        events: Array.isArray(day.calendarEvents) ? day.calendarEvents.length : 0,
        assignments: Array.isArray(day.assignments) ? day.assignments.length : 0,
        exams: Array.isArray(day.exams) ? day.exams.length : 0,
      }))
    : []

  return {
    ...summarizeCard(card, 'Needs Review'),
    days,
  }
}

function getTodayScheduleSummary(cards) {
  const card = cards.find((candidate) => getCardType(candidate) === 'today_schedule')

  if (!card) {
    return null
  }

  const scheduleSummary = card.sourcePayload?.todayScheduleSummary ?? {}

  return {
    ...summarizeCard(card, 'Active'),
    eventCount: scheduleSummary.eventCount ?? null,
    usableBlockCount: scheduleSummary.usableBlockCount ?? null,
    workloadLevel: scheduleSummary.workloadLevel ?? null,
  }
}

function getFocusBlocks(cards) {
  return cards
    .filter((card) => getCardType(card) === 'focus_block' || card.sourcePayload?.scheduleCandidateBlock)
    .slice(0, 4)
    .map((card) => {
      const block = card.sourcePayload?.scheduleCandidateBlock ?? {}

      return {
        id: String(card.id ?? ''),
        title: compactText(card.title, 90),
        start: block.start ?? card.dueDate ?? null,
        end: block.end ?? null,
        durationMinutes: block.durationMinutes ?? null,
        localRange: compactText(block.localRange, 80),
        suggestedUse: compactText(card.sourcePayload?.scheduleFocusUse || block.suggestedUse || card.summary, 120),
      }
    })
}

function getWeatherImpacts(cards, weather) {
  const impacts = [
    ...(Array.isArray(weather?.impacts?.today) ? weather.impacts.today : []),
    ...(Array.isArray(weather?.impacts?.next24Hours) ? weather.impacts.next24Hours : []),
    ...(Array.isArray(weather?.impacts?.next7Days) ? weather.impacts.next7Days : []),
    ...cards
      .filter((card) => getCardType(card) === 'weather')
      .flatMap((card) => [
        card.summary,
        card.sourcePayload?.scheduleImpactSummary,
        ...(Array.isArray(card.sourcePayload?.impacts?.today) ? card.sourcePayload.impacts.today : []),
      ]),
  ]
    .map((impact) => compactText(impact, 120))
    .filter(Boolean)

  return [...new Set(impacts)].slice(0, AI_INSIGHT_WEATHER_LIMIT)
}

function getExamTopicReadiness(cards) {
  return cards
    .filter((card) => getCardType(card) === 'exam')
    .flatMap((card) => {
      const topics = Array.isArray(card.sourcePayload?.topicMatches)
        ? card.sourcePayload.topicMatches
        : []

      return topics.map((topic) => ({
        examCardId: card.id,
        examTitle: compactText(card.title, 80),
        topic: compactText(topic.title || topic.name, 80),
        matched: topic.matched !== false,
        status: compactText(topic.status, 50),
        level: compactText(topic.level || topic.rawMasteryOrUnderstanding, 50),
        masteryPercent: topic.masteryPercent ?? null,
        studyBy: topic.studyBy ?? null,
      }))
    })
    .filter((topic) => topic.topic)
    .slice(0, AI_INSIGHT_EXAM_TOPIC_LIMIT)
}

function getWaitingSummary(cards) {
  const waitingCards = cards.filter((card) =>
    /\b(waiting|blocked|follow up|follow-up)\b/i.test(`${card.title ?? ''} ${card.summary ?? ''} ${card.detail ?? ''}`),
  )

  if (!waitingCards.length) {
    return null
  }

  return {
    count: waitingCards.length,
    oldestWaitingAgeDays: waitingCards
      .map((card) => Number(card.sourcePayload?.oldestWaitingAgeDays))
      .filter((value) => Number.isFinite(value))
      .sort((left, right) => right - left)[0] ?? null,
    items: waitingCards.slice(0, 4).map((card) => summarizeCard(card, getCardSection(card))),
  }
}

function getHealthContext(whoopState, cards) {
  const whoopCard = cards.find((card) => getCardType(card) === 'health')
  const payload = whoopCard?.sourcePayload ?? {}
  const healthDiagnostic = payload.healthDiagnostic ?? {}

  if (!whoopCard && whoopState?.status !== 'live') {
    return null
  }

  return {
    workoutToday: Boolean(
      healthDiagnostic.workoutToday ??
        payload.workoutTrustDiagnostic?.workoutTodayDerivedFromExplicitWorkout ??
        whoopState?.workouts?.latestWorkoutToday,
    ),
    recoveryBand: compactText(
      healthDiagnostic.recoveryBand ||
        whoopState?.recovery?.statusLabel ||
        whoopState?.readiness?.label,
      60,
    ),
    strainBand: compactText(healthDiagnostic.strainBand || whoopState?.strain?.statusLabel, 60),
    sleep: compactText(whoopState?.sleep?.statusLabel || payload.sleep?.statusLabel, 80),
    latestWorkout: compactText(
      whoopState?.workouts?.latestWorkoutToday?.sportName ||
        whoopState?.workouts?.latestWorkoutToday?.type ||
        payload.workouts?.latestWorkoutToday?.sportName,
      80,
    ),
  }
}

function getCardHistoryPatterns(historySummaries) {
  return (Array.isArray(historySummaries) ? historySummaries : [])
    .map((summary) => compactText(summary, 180))
    .filter(Boolean)
    .slice(0, AI_INSIGHT_HISTORY_MAX_PATTERNS)
}

function createExcludedReasonSamples(cards, includedIds) {
  return cards
    .filter((card) => !includedIds.has(String(card.id ?? '')))
    .slice(0, 8)
    .map((card) => ({
      id: String(card.id ?? ''),
      title: compactText(card.title, 80),
      reason: getCardSection(card) === 'Context'
        ? 'context card after compact limit'
        : 'lower priority after compact limit',
    }))
}

export function buildAIInsightInput({
  cards,
  now = new Date(),
  whoopState = null,
  weather = null,
  cardHistorySummaries = [],
  userPreferences = '',
} = {}) {
  const safeCards = Array.isArray(cards) ? cards : []
  const sectionedCards = safeCards.map((card) => ({
    card,
    section: getCardSection(card),
  }))
  const activeCards = sectionedCards
    .filter((entry) => entry.section === 'Active')
    .map((entry) => summarizeCard(entry.card, entry.section))
    .slice(0, 8)
  const needsReviewCards = sectionedCards
    .filter((entry) => entry.section === 'Needs Review')
    .map((entry) => summarizeCard(entry.card, entry.section))
    .slice(0, 7)
  const usedCardIds = new Set([...activeCards, ...needsReviewCards].map((card) => card.id))
  const lookAhead = getLookAheadSummary(safeCards)
  const todaySchedule = getTodayScheduleSummary(safeCards)
  const focusBlocks = getFocusBlocks(safeCards)
  const healthContext = getHealthContext(whoopState, safeCards)
  const weatherImpacts = getWeatherImpacts(safeCards, weather)
  const examTopicReadiness = getExamTopicReadiness(safeCards)
  const waitingSummary = getWaitingSummary(safeCards)
  const cardHistory = getCardHistoryPatterns(cardHistorySummaries)
  const input = {
    localDate: getLocalDateKey(now),
    localTime: getLocalTimeLabel(now),
    todaySchedule,
    focusBlocks,
    activeCards,
    needsReviewCards,
    lookAhead,
    healthContext,
    weatherImpacts,
    examTopicReadiness,
    waitingSummary,
    cardHistory,
    userPreferences: compactText(userPreferences, 700),
  }
  const estimatedTokenCount = Math.ceil(stableStringify(input).length / 4)

  return {
    input,
    diagnostic: {
      includedCardsCount: usedCardIds.size,
      excludedCardsCount: Math.max(0, safeCards.length - usedCardIds.size),
      includedCardIds: [...usedCardIds],
      includedCardTitles: [...activeCards, ...needsReviewCards].map((card) => card.title),
      excludedReasonSamples: createExcludedReasonSamples(safeCards, usedCardIds),
      estimatedTokenCount,
      hasTodaySchedule: Boolean(todaySchedule),
      hasLookAhead: Boolean(lookAhead),
      hasExamTopics: examTopicReadiness.length > 0,
      hasWHOOP: Boolean(healthContext),
      hasWeatherImpacts: weatherImpacts.length > 0,
      hasCardHistory: cardHistory.length > 0,
      inputPreview: {
        localDate: input.localDate,
        todaySchedule: todaySchedule?.title ?? null,
        focusBlocks: focusBlocks.length,
        activeCards: activeCards.map((card) => card.title),
        needsReviewCards: needsReviewCards.map((card) => card.title),
        lookAhead: lookAhead?.status ?? null,
        healthContext,
        weatherImpacts,
        cardHistory,
      },
    },
  }
}

function normalizeConfidence(value) {
  const confidence = String(value ?? '').toLowerCase()

  return ['low', 'medium', 'high'].includes(confidence) ? confidence : 'medium'
}

function normalizeAiCardType(value) {
  const type = String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_')

  return ['plan', 'pattern', 'tradeoff', 'cleanup', 'ignore'].includes(type) ? type : 'pattern'
}

export function normalizeAIInsightOutput(rawOutput, { targetCardIds = [] } = {}) {
  const output = isPlainObject(rawOutput) ? rawOutput : {}
  const targetSet = new Set(targetCardIds.map(String))
  const invalidOutputs = []
  const duplicateKeys = new Set()
  const duplicateInsightsDropped = []
  const dailyBriefText = compactText(output.dailyBrief?.text, 360)
  const dailyBrief = dailyBriefText
    ? {
        text: dailyBriefText,
        priority: output.dailyBrief?.priority === 'high' ? 'high' : 'normal',
      }
    : null
  const cardInsights = (Array.isArray(output.cardInsights) ? output.cardInsights : [])
    .slice(0, 12)
    .map((insight, index) => {
      const targetCardId = String(insight?.targetCardId ?? '').trim()
      const text = compactText(insight?.insight, 260)

      if (!targetCardId || !targetSet.has(targetCardId) || !text) {
        invalidOutputs.push({ type: 'cardInsight', index, reason: 'missing target or insight' })
        return null
      }

      const duplicateKey = `${targetCardId}:${text.toLowerCase()}`

      if (duplicateKeys.has(duplicateKey)) {
        duplicateInsightsDropped.push({ targetCardId, reason: 'duplicate insight' })
        return null
      }

      duplicateKeys.add(duplicateKey)

      return {
        targetCardId,
        insight: text,
        suggestedMove: compactText(insight?.suggestedMove, 140),
        reason: compactText(insight?.reason, 180),
        confidence: normalizeConfidence(insight?.confidence),
      }
    })
    .filter(Boolean)
    .slice(0, AI_INSIGHT_INLINE_LIMIT)
  const aiCards = (Array.isArray(output.aiCards) ? output.aiCards : [])
    .slice(0, 8)
    .map((card, index) => {
      const type = normalizeAiCardType(card?.type)
      const title = compactText(card?.title, 90)
      const body = compactText(card?.body, 420)
      const relatedCardIds = Array.isArray(card?.relatedCardIds)
        ? card.relatedCardIds.map((id) => String(id)).filter((id) => targetSet.has(id)).slice(0, 4)
        : []

      if (!title || !body || type === 'ignore') {
        invalidOutputs.push({
          type: 'aiCard',
          index,
          reason: type === 'ignore' ? 'ignore card not rendered as standalone' : 'missing title or body',
        })
        return null
      }

      return {
        id: compactText(card?.id, 80),
        type,
        title,
        subtitle: compactText(card?.subtitle, 140),
        body,
        relatedCardIds,
        confidence: normalizeConfidence(card?.confidence),
      }
    })
    .filter(Boolean)
    .slice(0, AI_INSIGHT_CARD_LIMIT)

  return {
    dailyBrief,
    cardInsights,
    aiCards,
    invalidOutputsDropped: invalidOutputs.length,
    invalidOutputReasons: invalidOutputs.slice(0, 6),
    duplicateInsightsDropped: duplicateInsightsDropped.length,
  }
}

function getAiFreshnessLabel(aiState) {
  if (aiState?.cacheHit) {
    return 'AI insight · reused; no meaningful changes'
  }

  return 'AI insight · updated after meaningful change'
}

export function attachAIInsightsToCards(cards, cardInsights, aiState = {}) {
  if (!Array.isArray(cards) || !Array.isArray(cardInsights) || !cardInsights.length) {
    return Array.isArray(cards) ? cards : []
  }

  const insightsByCardId = new Map(cardInsights.map((insight) => [String(insight.targetCardId), insight]))
  const freshnessLabel = getAiFreshnessLabel(aiState)

  return cards.map((card) => {
    const insight = insightsByCardId.get(String(card.id ?? ''))

    if (!insight) {
      return card
    }

    return {
      ...card,
      aiInsight: {
        ...insight,
        freshnessLabel,
        generatedAt: aiState.generatedAt ?? null,
        cacheHit: Boolean(aiState.cacheHit),
      },
    }
  })
}

export function buildAIInsightCardsFromOutput(output, semanticHash, aiState = {}) {
  const generatedAt = aiState.generatedAt ?? new Date().toISOString()
  const freshnessLabel = getAiFreshnessLabel(aiState)
  const cards = []

  if (output?.dailyBrief?.text) {
    cards.push({
      id: `ai-daily-brief-${String(semanticHash).slice(0, 12)}`,
      cardType: 'ai_daily_brief',
      category: 'AI',
      decisionLabel: output.dailyBrief.priority === 'high' ? 'AI Priority' : 'AI Brief',
      tone: 'AI Insight',
      urgency: output.dailyBrief.priority === 'high' ? 4 : 2,
      title: 'Daily brief',
      summary: output.dailyBrief.text,
      detail: output.dailyBrief.text,
      detailSections: [
        { title: 'Brief', items: [output.dailyBrief.text] },
        { title: 'Source', items: ['AI insight over deterministic notification cards'] },
      ],
      actionLabel: 'Review brief',
      source: 'AI Insight',
      sourceStatus: freshnessLabel,
      estimatedTime: 'AI brief',
      dueDate: null,
      createdAt: generatedAt,
      sourcePayload: {
        aiGenerated: true,
        aiSection: 'Active',
        aiKind: 'dailyBrief',
        semanticHash,
      },
    })
  }

  for (const card of output?.aiCards ?? []) {
    const type = normalizeAiCardType(card.type)
    const relatedSlug = card.relatedCardIds.length
      ? card.relatedCardIds.map(normalizeKey).join('-')
      : normalizeKey(card.title)
    const id = `ai-${type}-${relatedSlug}-${String(semanticHash).slice(0, 10)}`
    const isReview = type === 'cleanup' || type === 'pattern'

    cards.push({
      id,
      cardType: `ai_${type}`,
      category: 'AI',
      decisionLabel: AI_CARD_TYPE_LABELS[type] ?? 'AI Insight',
      tone: AI_CARD_TYPE_LABELS[type] ?? 'AI Insight',
      urgency: type === 'tradeoff' || type === 'plan' ? 3 : 2,
      title: card.title,
      summary: card.subtitle || card.body,
      detail: card.body,
      detailSections: [
        { title: 'Insight', items: [card.body] },
        card.relatedCardIds.length ? { title: 'Related cards', items: card.relatedCardIds } : null,
        { title: 'Confidence', items: [card.confidence] },
        { title: 'Source', items: ['AI insight over deterministic notification cards'] },
      ].filter(Boolean),
      actionLabel: type === 'cleanup' ? 'Review cleanup' : 'Review plan',
      source: 'AI Insight',
      sourceStatus: freshnessLabel,
      estimatedTime: 'AI insight',
      dueDate: null,
      createdAt: generatedAt,
      sourcePayload: {
        aiGenerated: true,
        aiSection: isReview ? 'Needs Review' : 'Active',
        aiKind: type,
        relatedCardIds: card.relatedCardIds,
        semanticHash,
      },
    })
  }

  return cards.slice(0, AI_INSIGHT_CARD_LIMIT + 1)
}

export function buildAIOutputDiagnostic(output, { renderedAiCards = [], usedFromCache = false } = {}) {
  return {
    dailyBriefRendered: Boolean(output?.dailyBrief?.text),
    cardInsightsCount: output?.cardInsights?.length ?? 0,
    aiCardsCount: renderedAiCards.filter((card) => card.sourcePayload?.aiKind !== 'dailyBrief').length,
    targetCardIds: (output?.cardInsights ?? []).map((insight) => insight.targetCardId),
    invalidOutputsDropped: output?.invalidOutputsDropped ?? 0,
    duplicateInsightsDropped: output?.duplicateInsightsDropped ?? 0,
    aiOutputUsedFromCache: Boolean(usedFromCache),
  }
}

export function updateCardHistoryStore(historyStore, cards, now = new Date(), cardActionState = {}) {
  const currentStore = isPlainObject(historyStore) ? historyStore : {}
  const entities = isPlainObject(currentStore.entities) ? currentStore.entities : {}
  const todayKey = getLocalDateKey(now)
  const nextEntities = { ...entities }
  let updatedThisRefreshCount = 0
  let newEntitiesCount = 0
  const safeCards = Array.isArray(cards) ? cards : []

  for (const card of safeCards) {
    const cardId = String(card?.id ?? '').trim()

    if (!cardId || card.sourcePayload?.aiGenerated) {
      continue
    }

    const section = getCardSection(card)
    const status = compactText(card.decisionLabel || card.summary || '', 80)
    const previous = nextEntities[cardId] ?? null
    const seenDates = new Set(Array.isArray(previous?.seenDateKeys) ? previous.seenDateKeys : [])
    const previousSections = new Set(Array.isArray(previous?.previousSections) ? previous.previousSections : [])

    seenDates.add(todayKey)

    if (previous?.lastSection && previous.lastSection !== section) {
      previousSections.add(previous.lastSection)
    }

    const actionItems = [
      ...(Array.isArray(cardActionState?.snoozed) ? cardActionState.snoozed : []),
      ...(Array.isArray(cardActionState?.handled) ? cardActionState.handled : []),
    ]
    const actionMatches = actionItems.filter((item) => item.cardId === cardId || item.id === cardId)

    nextEntities[cardId] = {
      cardId,
      entityType: getCardType(card) || compactText(card.category, 40),
      title: compactText(card.title, 120),
      firstSeenAt: previous?.firstSeenAt ?? now.toISOString(),
      lastSeenAt: now.toISOString(),
      timesSeen: (Number(previous?.timesSeen) || 0) + 1,
      daysActive: seenDates.size,
      seenDateKeys: [...seenDates].slice(-21),
      lastSection: section,
      previousSections: [...previousSections].slice(-6),
      lastStatus: status,
      statusChanges:
        previous && previous.lastStatus && previous.lastStatus !== status
          ? (Number(previous.statusChanges) || 0) + 1
          : Number(previous?.statusChanges) || 0,
      lastProgress: compactText(card.sourcePayload?.progress || card.sourcePayload?.status || '', 80),
      lastProgressChangeAt:
        previous?.lastProgress && previous.lastProgress !== compactText(card.sourcePayload?.progress || card.sourcePayload?.status || '', 80)
          ? now.toISOString()
          : previous?.lastProgressChangeAt ?? null,
      lastSnoozedAt: actionMatches.find((item) => item.until)?.createdAt ?? previous?.lastSnoozedAt ?? null,
      timesSnoozed: Number(previous?.timesSnoozed) || 0,
      lastDismissedAt: previous?.lastDismissedAt ?? null,
      timesDismissed: Number(previous?.timesDismissed) || 0,
      lastCompletedAt: actionMatches.find((item) => item.handledAt)?.handledAt ?? previous?.lastCompletedAt ?? null,
    }

    updatedThisRefreshCount += 1

    if (!previous) {
      newEntitiesCount += 1
    }
  }

  const staleEntitiesCount = Object.values(nextEntities).filter((entity) => {
    const lastSeen = new Date(entity.lastSeenAt)
    return !Number.isNaN(lastSeen.getTime()) && now.getTime() - lastSeen.getTime() > 14 * 86400000
  }).length
  const historySummaryExamples = summarizeCardHistory({ entities: nextEntities }, now).slice(0, 5)

  return {
    store: {
      version: 1,
      updatedAt: now.toISOString(),
      entities: nextEntities,
    },
    diagnostic: {
      trackedEntityCount: Object.keys(nextEntities).length,
      updatedThisRefreshCount,
      newEntitiesCount,
      staleEntitiesCount,
      historySummaryExamples,
      storageLocation: 'localStorage:northline-card-history-v1',
      resetSafe: true,
    },
  }
}

export function summarizeCardHistory(historyStore, now = new Date()) {
  const entities = Object.values(isPlainObject(historyStore?.entities) ? historyStore.entities : {})
  const summaries = []

  for (const entity of entities) {
    const lastSeen = new Date(entity.lastSeenAt)
    const firstSeen = new Date(entity.firstSeenAt)
    const daysSinceFirstSeen = Number.isNaN(firstSeen.getTime())
      ? entity.daysActive
      : Math.max(1, Math.ceil((now.getTime() - firstSeen.getTime()) / 86400000))
    const daysSinceProgress = entity.lastProgressChangeAt
      ? Math.max(0, Math.floor((now.getTime() - new Date(entity.lastProgressChangeAt).getTime()) / 86400000))
      : null

    if (Number.isNaN(lastSeen.getTime()) || now.getTime() - lastSeen.getTime() > 14 * 86400000) {
      continue
    }

    if (entity.daysActive >= 2 || entity.timesSeen >= 3 || entity.previousSections?.length || daysSinceProgress >= 2) {
      summaries.push([
        entity.title,
        entity.lastSection ? `in ${entity.lastSection}` : '',
        entity.daysActive ? `active ${entity.daysActive} day${entity.daysActive === 1 ? '' : 's'}` : '',
        daysSinceFirstSeen > 1 ? `seen for ${daysSinceFirstSeen} days` : '',
        daysSinceProgress >= 2 ? `no progress change for ${daysSinceProgress} days` : '',
        entity.previousSections?.length ? `previously ${entity.previousSections.join(', ')}` : '',
      ].filter(Boolean).join('; '))
    }
  }

  return summaries.slice(0, AI_INSIGHT_HISTORY_MAX_PATTERNS)
}
