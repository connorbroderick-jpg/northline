function truncateValue(value, maxLength) {
  if (!maxLength || value.length <= maxLength) {
    return value
  }

  return `${value.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`
}

function stripBulletPrefix(value) {
  return String(value ?? '')
    .replace(/^\s*(?:[-*]|\u2022|\d+[.)])\s+/, '')
    .trim()
}

export function normalizeCardText(value, fallback = '', maxLength = 1600) {
  if (Array.isArray(value)) {
    const normalizedItems = normalizeBulletList(value, 8, Math.min(240, maxLength))

    return normalizedItems.length ? normalizedItems.join('\n') : fallback
  }

  const normalizedValue = String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return normalizedValue ? truncateValue(normalizedValue, maxLength) : fallback
}

export function normalizeBulletList(value, maxItems = 4, maxItemLength = 180) {
  const values = Array.isArray(value) ? value : value ? [value] : []
  const items = values.flatMap((item) => {
    if (Array.isArray(item)) {
      return normalizeBulletList(item, maxItems, maxItemLength)
    }

    return String(item ?? '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map(stripBulletPrefix)
      .filter(Boolean)
  })

  return [...new Set(items.map((item) => truncateValue(item.replace(/\s+/g, ' ').trim(), maxItemLength)).filter(Boolean))]
    .slice(0, maxItems)
}

export function normalizeSuggestionCard(card) {
  const description = normalizeCardText(card.description, '', 1600)
  const rawDetails = card.details ?? card.detail ?? description
  const rawAction = card.recommendedAction ?? card.action ?? card.actionLabel
  const summaryBullets = normalizeBulletList([card.summaryBullets, card.shortBullets].filter(Boolean), 2, 140)
  const detailsBullets = normalizeBulletList(
    [card.detailsBullets, card.detailBullets, Array.isArray(rawDetails) ? rawDetails : null].filter(Boolean),
    4,
    600,
  )
  const whyBullets = normalizeBulletList(
    [card.whyBullets, card.reasonBullets, Array.isArray(card.why) ? card.why : null].filter(Boolean),
    2,
    420,
  )
  const actionBullets = normalizeBulletList(
    [
      card.actionBullets,
      card.actions,
      card.recommendedActions,
      Array.isArray(card.recommendedAction) ? card.recommendedAction : null,
      Array.isArray(card.action) ? card.action : null,
      Array.isArray(card.actionLabel) ? card.actionLabel : null,
    ].filter(Boolean),
    3,
    420,
  )
  const details =
    normalizeCardText(rawDetails, '', 1600) ||
    detailsBullets.join('\n') ||
    description ||
    'No additional details available.'
  const short =
    normalizeCardText(card.short ?? card.summary, '', 320) ||
    summaryBullets[0] ||
    (description.length <= 140 ? description : '') ||
    detailsBullets[0] ||
    'A suggestion is ready.'
  const why =
    normalizeCardText(card.why ?? card.reason, '', 800) ||
    whyBullets.join('\n')
  const recommendedAction =
    normalizeCardText(rawAction, '', 320) ||
    actionBullets[0] ||
    ''
  const dueDate = card.dueDate || null
  const sourceMetadata =
    card.sourceMetadata && typeof card.sourceMetadata === 'object' && !Array.isArray(card.sourceMetadata)
      ? card.sourceMetadata
      : null
  const stableParts = [
    card.issueKey,
    card.source,
    card.sourceId,
    card.cardType,
    card.title,
    dueDate ? String(dueDate).slice(0, 10) : '',
  ]
    .filter(Boolean)
    .join('|')
    .toLowerCase()
    .replace(/[^a-z0-9|]+/g, '-')
    .replace(/^-+|-+$/g, '')

  return {
    id: card.id || `suggestion-${Date.now()}`,
    category: card.category || 'Projects',
    decisionLabel: card.decisionLabel || card.label || card.actionLabel || '',
    title: card.title || 'Suggestion',
    summary: short,
    detail: details,
    short,
    details,
    why,
    recommendedAction,
    summaryBullets,
    detailsBullets,
    whyBullets,
    actionBullets,
    urgency: typeof card.urgency === 'number' ? Math.min(5, Math.max(1, card.urgency)) : 2,
    source: card.source || 'Mock',
    sourceUrl: card.sourceUrl || card.url || card.link || card.sourcePayload?.url || null,
    sourcePayload: card.sourcePayload ?? null,
    sourceMetadata,
    subtitle: card.subtitle ?? short,
    tags: Array.isArray(card.tags) ? card.tags : [],
    icon: card.icon ?? null,
    sourceLabel: card.sourceLabel ?? null,
    updatedAt: card.updatedAt ?? sourceMetadata?.lastRefreshedAt ?? card.createdAt ?? new Date().toISOString(),
    collapsed: card.collapsed ?? null,
    expanded: card.expanded ?? null,
    templateName: card.templateName ?? null,
    genericTemplateUsed: Boolean(card.genericTemplateUsed),
    inclusionReason: card.inclusionReason || sourceMetadata?.inclusionReason || '',
    evidenceFields: Array.isArray(card.evidenceFields)
      ? card.evidenceFields
      : Array.isArray(sourceMetadata?.evidenceFields)
        ? sourceMetadata.evidenceFields
        : [],
    sourcesUsed: Array.isArray(card.sourcesUsed) ? card.sourcesUsed : [],
    estimatedTime: card.estimatedTime || null,
    dueDate,
    createdAt: card.createdAt || new Date().toISOString(),
    tone: card.tone || 'Generated',
    sourceStatus: card.sourceStatus || 'Generated suggestion',
    bullets: normalizeBulletList(card.bullets, 8, 140),
    detailSections: Array.isArray(card.detailSections) ? card.detailSections : [],
    actionLabel: normalizeCardText(card.actionLabel, recommendedAction || 'Review suggestion', 160),
    promptText: card.promptText ?? '',
    isUserGenerated: card.isUserGenerated ?? true,
    integrationMode: card.integrationMode ?? 'mock',
    cardType: card.cardType ?? null,
    cardGroup: card.cardGroup ?? null,
    issueKey: card.issueKey || stableParts || null,
    aiBriefingVersion: card.aiBriefingVersion ?? null,
    recommendation: card.recommendation ?? null,
    reason: card.reason ?? null,
    nextStep: card.nextStep ?? null,
    confidence: card.confidence ?? null,
    aiInsight: card.aiInsight ?? null,
    aiSuggestedMove: card.aiSuggestedMove ?? '',
    aiCleanupSuggestion: card.aiCleanupSuggestion ?? '',
    aiPriorityHint: card.aiPriorityHint ?? '',
    aiReason: card.aiReason ?? '',
    hasAiInsight: Boolean(card.hasAiInsight || card.aiInsight),
  }
}
