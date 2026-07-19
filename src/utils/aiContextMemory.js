export const AI_CONTEXT_MEMORY_STORAGE_KEY = 'northline-ai-context-memory-v1'

const DEFAULT_AI_CONTEXT_MEMORY = Object.freeze({
  manualContext: '',
  entries: [],
  allowAiQuestions: true,
  allowAiSuggestedMemory: true,
})

function cleanText(value, maxLength = 500) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > maxLength ? `${text.slice(0, maxLength - 3).trimEnd()}...` : text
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
    manualContext: cleanText(source.manualContext, 900),
    entries: (Array.isArray(source.entries) ? source.entries : [])
      .map(normalizeEntry)
      .filter(Boolean)
      .slice(0, 12),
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
    normalized.manualContext ? `User context: ${normalized.manualContext}` : '',
    ...activeEntries.map((entry) => `Memory: ${entry.text}`),
  ].filter(Boolean)

  return {
    activeEntries,
    promptText: parts.join('\n'),
  }
}
