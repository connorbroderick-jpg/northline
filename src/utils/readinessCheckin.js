import { getDateKey } from './dashboardStorage.js'

export const READINESS_CHECKIN_STORAGE_KEY = 'signal-readiness-checkin-v1'
export const READINESS_NOTE_MAX_LENGTH = 160

const READINESS_HISTORY_LIMIT = 7
const READINESS_STALE_MS = 12 * 60 * 60 * 1000
const SUMMARY_MAX_LENGTH = 500

export const readinessCheckinOptions = {
  energy: [
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' },
  ],
  mentalFocus: [
    { value: 'scattered', label: 'Scattered' },
    { value: 'okay', label: 'Okay' },
    { value: 'locked_in', label: 'Locked in' },
  ],
  physicalState: [
    { value: 'tired', label: 'Tired' },
    { value: 'normal', label: 'Normal' },
    { value: 'strong', label: 'Strong' },
  ],
  moodStress: [
    { value: 'stressed', label: 'Stressed' },
    { value: 'neutral', label: 'Neutral' },
    { value: 'good', label: 'Good' },
  ],
}

const DEFAULT_CHECKIN_VALUES = {
  energy: 'medium',
  mentalFocus: 'okay',
  physicalState: 'normal',
  moodStress: 'neutral',
  note: '',
}

function getOptionValues(field) {
  return new Set(readinessCheckinOptions[field].map((option) => option.value))
}

function normalizeText(value, maxLength = READINESS_NOTE_MAX_LENGTH) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
}

function parseDate(value) {
  const parsedDate = new Date(value)

  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate
}

function normalizeEnum(field, value) {
  return getOptionValues(field).has(value) ? value : DEFAULT_CHECKIN_VALUES[field]
}

function normalizeCheckin(value, fallbackDate = new Date()) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const updatedAtDate = parseDate(value.updatedAt) ?? fallbackDate
  const date = typeof value.date === 'string' && value.date
    ? value.date.slice(0, 10)
    : getDateKey(updatedAtDate)

  return {
    date,
    energy: normalizeEnum('energy', value.energy),
    mentalFocus: normalizeEnum('mentalFocus', value.mentalFocus),
    physicalState: normalizeEnum('physicalState', value.physicalState),
    moodStress: normalizeEnum('moodStress', value.moodStress),
    note: normalizeText(value.note),
    updatedAt: updatedAtDate.toISOString(),
  }
}

function readStore() {
  if (typeof window === 'undefined') {
    return { version: 1, current: null, history: [] }
  }

  try {
    const rawValue = window.localStorage.getItem(READINESS_CHECKIN_STORAGE_KEY)

    if (!rawValue) {
      return { version: 1, current: null, history: [] }
    }

    const parsedValue = JSON.parse(rawValue)
    const history = Array.isArray(parsedValue?.history)
      ? parsedValue.history.map((item) => normalizeCheckin(item)).filter(Boolean)
      : []

    return {
      version: 1,
      current: normalizeCheckin(parsedValue?.current),
      history: pruneHistory(history),
    }
  } catch {
    return { version: 1, current: null, history: [] }
  }
}

function writeStore(store) {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(READINESS_CHECKIN_STORAGE_KEY, JSON.stringify(store))
  } catch {
    // Keep the widget responsive if localStorage is full or unavailable.
  }
}

function pruneHistory(history) {
  const seenDates = new Set()

  return history
    .filter(Boolean)
    .sort((left, right) => new Date(right.updatedAt) - new Date(left.updatedAt))
    .filter((item) => {
      if (seenDates.has(item.date)) {
        return false
      }

      seenDates.add(item.date)
      return true
    })
    .slice(0, READINESS_HISTORY_LIMIT)
}

export function loadReadinessCheckinStore() {
  return readStore()
}

export function isReadinessCheckinSameDay(checkin, now = new Date()) {
  return Boolean(checkin?.date) && checkin.date === getDateKey(now)
}

export function isReadinessCheckinStale(checkin, now = new Date()) {
  if (!checkin?.updatedAt) {
    return true
  }

  const updatedAt = parseDate(checkin.updatedAt)

  if (!updatedAt) {
    return true
  }

  return now.getTime() - updatedAt.getTime() > READINESS_STALE_MS
}

export function saveReadinessCheckinUpdate(updates, now = new Date()) {
  const store = readStore()
  const base = isReadinessCheckinSameDay(store.current, now)
    ? store.current
    : {
        ...DEFAULT_CHECKIN_VALUES,
        date: getDateKey(now),
        updatedAt: now.toISOString(),
      }
  const nextCurrent = normalizeCheckin({
    ...base,
    ...updates,
    date: getDateKey(now),
    updatedAt: now.toISOString(),
    note:
      Object.prototype.hasOwnProperty.call(updates, 'note')
        ? normalizeText(updates.note)
        : base.note,
  }, now)
  const nextStore = {
    version: 1,
    current: nextCurrent,
    history: pruneHistory([nextCurrent, ...store.history]),
  }

  writeStore(nextStore)
  return nextStore
}

export function clearCurrentReadinessCheckin(now = new Date()) {
  const store = readStore()
  const todayKey = getDateKey(now)
  const nextStore = {
    version: 1,
    current: null,
    history: pruneHistory(store.history.filter((item) => item.date !== todayKey)),
  }

  writeStore(nextStore)
  return nextStore
}

export function getReadinessOptionLabel(field, value) {
  return readinessCheckinOptions[field].find((option) => option.value === value)?.label ?? ''
}

export function formatReadinessUpdatedLabel(updatedAt, now = new Date()) {
  const updatedAtDate = parseDate(updatedAt)

  if (!updatedAtDate) {
    return ''
  }

  const elapsedMinutes = Math.max(0, Math.floor((now.getTime() - updatedAtDate.getTime()) / 60000))

  if (elapsedMinutes < 1) {
    return 'Updated just now'
  }

  if (elapsedMinutes < 60) {
    return `Updated ${elapsedMinutes} min ago`
  }

  return `Updated ${updatedAtDate.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  })}`
}

function getReadinessPreference(checkin) {
  const lowCapacitySignals = [
    checkin.energy === 'low',
    checkin.mentalFocus === 'scattered',
    checkin.physicalState === 'tired',
    checkin.moodStress === 'stressed',
  ].filter(Boolean).length
  const highCapacitySignals = [
    checkin.energy === 'high',
    checkin.mentalFocus === 'locked_in',
    checkin.physicalState === 'strong',
    checkin.moodStress === 'good',
  ].filter(Boolean).length

  if (lowCapacitySignals >= 2) {
    return 'Prefer lighter, concrete recommendations: smaller next actions, admin/review, reduced scope, recovery buffers, and fewer competing cards. Avoid overload or generic motivation.'
  }

  if (highCapacitySignals >= 2) {
    return 'Prefer protecting a good focus window: deeper work, harder next actions, and momentum if calendar and WHOOP allow. Keep urgency realistic.'
  }

  if (checkin.physicalState === 'tired') {
    return 'Prefer recovery, mobility, walking, or lighter movement over normal training, while still respecting hard deadlines.'
  }

  if (checkin.mentalFocus === 'scattered') {
    return 'Prefer short setup steps, admin batching, review, or one clear next action instead of a large deep-work push.'
  }

  if (checkin.moodStress === 'stressed') {
    return 'Prefer reduced scope, clear can-wait tradeoffs, and low-friction next actions.'
  }

  if (checkin.moodStress === 'good') {
    return 'Use the good window without making everything urgent.'
  }

  return 'Use this subjective state to tune intensity and scope.'
}

function formatNoteForSummary(note) {
  if (!note) {
    return ''
  }

  return /[.!?]$/.test(note) ? note : `${note}.`
}

export function buildReadinessSummary(checkin, now = new Date()) {
  if (!isReadinessCheckinSameDay(checkin, now)) {
    return ''
  }

  const updatedAtDate = parseDate(checkin.updatedAt)
  const updatedLabel = updatedAtDate
    ? updatedAtDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : 'unknown time'
  const staleText = isReadinessCheckinStale(checkin, now) ? ' (may be stale)' : ''
  const preference = getReadinessPreference(checkin)
  const note = normalizeText(checkin.note, READINESS_NOTE_MAX_LENGTH)
  const noteSentence = formatNoteForSummary(note)
  const summaryParts = [
    `Manual readiness check-in today at ${updatedLabel}${staleText}: energy ${checkin.energy}, focus ${checkin.mentalFocus.replace('_', ' ')}, body ${checkin.physicalState}, mood ${checkin.moodStress}.`,
    noteSentence ? `Note: "${noteSentence}"` : '',
    preference,
  ].filter(Boolean)

  return summaryParts.join(' ').slice(0, SUMMARY_MAX_LENGTH)
}
