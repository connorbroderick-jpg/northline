export const AI_CONTEXT_MEMORY_STORAGE_KEY = 'northline-ai-context-memory-v1'

export const DEFAULT_AI_CONTEXT_TEXT = [
  '- Prefer direct, concise AI cards.',
  '- Prioritize deadlines and source-backed work over generic suggestions.',
  '- Keep late-night work light after long Best Buy shifts.',
].join('\n')

const DEFAULT_AI_CONTEXT_MEMORY = Object.freeze({
  version: 1,
  contextText: DEFAULT_AI_CONTEXT_TEXT,
  updatedAt: null,
  updatedBy: 'system',
  manualContext: '',
  entries: [],
  answeredQuestions: [],
  allowAiQuestions: true,
  allowAiSuggestedMemory: true,
})

function cleanText(value, maxLength = 500, options = {}) {
  const text = String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
  const normalizedText = options.preserveLines
    ? text
        .split('\n')
        .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
        .join('\n')
        .trim()
    : text.replace(/\s+/g, ' ').trim()

  return normalizedText.length > maxLength ? `${normalizedText.slice(0, maxLength - 3).trimEnd()}...` : normalizedText
}

function getContextTextFromLegacyShape(source) {
  const explicitContext = cleanText(source.contextText, 2400, { preserveLines: true })

  if (explicitContext) {
    return explicitContext
  }

  const legacyManualContext = cleanText(source.manualContext, 1200, { preserveLines: true })
  const legacyEntryLines = (Array.isArray(source.entries) ? source.entries : [])
    .map(normalizeEntry)
    .filter(Boolean)
    .filter((entry) => entry.enabled)
    .map((entry) => `- ${entry.text.replace(/^[-*]\s*/, '')}`)

  if (legacyManualContext || legacyEntryLines.length) {
    return [
      legacyManualContext,
      ...legacyEntryLines,
    ].filter(Boolean).join('\n')
  }

  return DEFAULT_AI_CONTEXT_TEXT
}

function normalizeUpdatedBy(value) {
  return ['user', 'ai', 'system'].includes(value) ? value : 'system'
}

function normalizeIsoDate(value) {
  const text = cleanText(value, 40)

  if (!text) {
    return null
  }

  const date = new Date(text)

  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function ensureBulletLine(value) {
  const text = cleanText(value, 260)

  if (!text) {
    return ''
  }

  return text.startsWith('- ') ? text : `- ${text.replace(/^[-*]\s*/, '')}`
}

export function appendAiContextMemoryLine(memory, line, updatedBy = 'ai', now = new Date()) {
  const normalized = normalizeAiContextMemory(memory)
  const nextLine = ensureBulletLine(line)

  if (!nextLine) {
    return normalized
  }

  const existingLines = normalized.contextText
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean)

  if (existingLines.some((item) => item.toLowerCase() === nextLine.toLowerCase())) {
    return {
      ...normalized,
      updatedAt: now.toISOString(),
      updatedBy: normalizeUpdatedBy(updatedBy),
    }
  }

  return {
    ...normalized,
    contextText: [...existingLines, nextLine].join('\n'),
    updatedAt: now.toISOString(),
    updatedBy: normalizeUpdatedBy(updatedBy),
  }
}

function normalizeAnsweredQuestion(entry, index = 0) {
  const question = cleanText(entry?.question, 220)
  const answer = cleanText(entry?.answer, 500)

  if (!question || !answer) {
    return null
  }

  return {
    questionId: cleanText(entry?.questionId, 120) || `question-${index}`,
    question,
    answer,
    answeredAt: normalizeIsoDate(entry?.answeredAt) || new Date().toISOString(),
    contextUpdate: cleanText(entry?.contextUpdate, 500),
  }
}

export function hasAnsweredAiQuestion(memory, questionId) {
  const id = cleanText(questionId, 120)

  if (!id) {
    return false
  }

  return normalizeAiContextMemory(memory).answeredQuestions.some((entry) => entry.questionId === id)
}

export function recordAiQuestionAnswer(
  memory,
  { questionId, question, answer, contextUpdate },
  now = new Date(),
) {
  const normalized = normalizeAiContextMemory(memory)
  const id = cleanText(questionId, 120)
  const cleanQuestion = cleanText(question, 220)
  const cleanAnswer = cleanText(answer, 500)

  if (!id || !cleanQuestion || !cleanAnswer) {
    return normalized
  }

  const record = {
    questionId: id,
    question: cleanQuestion,
    answer: cleanAnswer,
    answeredAt: now.toISOString(),
    contextUpdate: cleanText(contextUpdate, 500),
  }

  return {
    ...normalized,
    answeredQuestions: [
      record,
      ...normalized.answeredQuestions.filter((entry) => entry.questionId !== id),
    ].slice(0, 24),
  }
}

export function updateAiContextText(memory, contextText, updatedBy = 'user', now = new Date()) {
  const normalized = normalizeAiContextMemory(memory)

  return {
    ...normalized,
    contextText: cleanText(contextText, 2400, { preserveLines: true }) || DEFAULT_AI_CONTEXT_TEXT,
    updatedAt: now.toISOString(),
    updatedBy: normalizeUpdatedBy(updatedBy),
  }
}

export function resetAiContextMemory(now = new Date()) {
  return {
    ...DEFAULT_AI_CONTEXT_MEMORY,
    contextText: DEFAULT_AI_CONTEXT_TEXT,
    updatedAt: now.toISOString(),
    updatedBy: 'system',
  }
}

function normalizeEntry(entry, index = 0) {
  const text = cleanText(entry?.text, 260)

  if (!text) {
    return null
  }

  return {
    id: cleanText(entry?.id, 80) || `memory-${Date.now()}-${index}`,
    text,
    expiresAt: cleanText(entry?.expiresAt, 20) || '',
    source: ['manual', 'ai_suggested'].includes(entry?.source) ? entry.source : 'manual',
    enabled: entry?.enabled !== false,
    createdAt: cleanText(entry?.createdAt, 40) || new Date().toISOString(),
  }
}

export function normalizeAiContextMemory(value = {}) {
  const source = value && typeof value === 'object' ? value : {}

  return {
    version: 1,
    contextText: getContextTextFromLegacyShape(source),
    updatedAt: normalizeIsoDate(source.updatedAt),
    updatedBy: normalizeUpdatedBy(source.updatedBy),
    manualContext: cleanText(source.manualContext, 900),
    entries: (Array.isArray(source.entries) ? source.entries : [])
      .map(normalizeEntry)
      .filter(Boolean)
      .slice(0, 12),
    answeredQuestions: (Array.isArray(source.answeredQuestions) ? source.answeredQuestions : [])
      .map(normalizeAnsweredQuestion)
      .filter(Boolean)
      .slice(0, 24),
    allowAiQuestions: source.allowAiQuestions !== false,
    allowAiSuggestedMemory: source.allowAiSuggestedMemory !== false,
  }
}

export function loadAiContextMemory() {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_AI_CONTEXT_MEMORY }
  }

  try {
    const rawValue = window.localStorage.getItem(AI_CONTEXT_MEMORY_STORAGE_KEY)
    return normalizeAiContextMemory(rawValue ? JSON.parse(rawValue) : DEFAULT_AI_CONTEXT_MEMORY)
  } catch {
    return { ...DEFAULT_AI_CONTEXT_MEMORY }
  }
}

export function saveAiContextMemory(memory) {
  const normalized = normalizeAiContextMemory(memory)

  if (typeof window !== 'undefined') {
    window.localStorage.setItem(AI_CONTEXT_MEMORY_STORAGE_KEY, JSON.stringify(normalized))
  }

  return normalized
}

export function getActiveAiMemoryEntries(memory, now = new Date()) {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()

  return normalizeAiContextMemory(memory).entries.filter((entry) => {
    if (!entry.enabled) {
      return false
    }

    if (!entry.expiresAt) {
      return true
    }

    const expiresAt = new Date(`${entry.expiresAt}T23:59:59`)
    return !Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() >= todayStart
  })
}

export function buildAiMemoryPromptContext(memory, now = new Date()) {
  const normalized = normalizeAiContextMemory(memory)
  const activeEntries = getActiveAiMemoryEntries(normalized, now)
  const parts = [
    normalized.contextText ? `User context:\n${normalized.contextText}` : '',
    ...activeEntries.map((entry) => `Memory: ${entry.text}`),
  ].filter(Boolean)

  return {
    activeEntries,
    promptText: parts.join('\n'),
  }
}
