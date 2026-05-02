import { normalizeInsightFeedbackState } from './insightFeedback.js'

const STORAGE_KEY = 'signal-ai-preferences-v1'
const PROFILE_VERSION = 1
const MAX_SUMMARY_LENGTH = 900
const MAX_RECENT_FEEDBACK_ITEMS = 30
const RECENT_FEEDBACK_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

export const DEFAULT_AI_PREFERENCE_FLAGS = {
  conciseCards: true,
  avoidGenericMotivation: true,
  specificDiningSuggestions: true,
  variedRelevantEvents: true,
  hideNonTimeSensitiveWaitingItemsFromAI: true,
  matchWorkToEnergy: true,
  preferDeepWorkWhenHighEnergy: true,
  preferAdminWhenLowEnergy: true,
}

export const AI_PREFERENCE_CONTROLS = [
  { key: 'conciseCards', label: 'Concise cards' },
  { key: 'avoidGenericMotivation', label: 'Avoid generic motivation' },
  { key: 'specificDiningSuggestions', label: 'Specific dining suggestions' },
  { key: 'variedRelevantEvents', label: 'Varied relevant events' },
  { key: 'hideNonTimeSensitiveWaitingItemsFromAI', label: 'Keep waiting items out of AI' },
  { key: 'matchWorkToEnergy', label: 'Match work to energy' },
  { key: 'preferDeepWorkWhenHighEnergy', label: 'Deep work when high energy' },
  { key: 'preferAdminWhenLowEnergy', label: 'Admin/light tasks when low energy' },
]

const RELEVANT_SETTING_MATCHERS = {
  lunchHalls: (name) => name.includes('lunch') && name.includes('hall'),
  dinnerHalls: (name) => name.includes('dinner') && name.includes('hall'),
  diningHalls: (name) => name.includes('dining') && name.includes('hall'),
  workoutSplit: (name) => name.includes('workout') && name.includes('split'),
  preferredFocusCategories: (name) =>
    name.includes('preferred') && name.includes('focus') && name.includes('categor'),
  directQuestionLimit: (name) =>
    name.includes('direct') && name.includes('question') && name.includes('limit'),
  briefingCooldown: (name) => name.includes('briefing') && name.includes('cooldown'),
  snoozeDefaults: (name) => name.includes('snooze') && name.includes('default'),
  insightStyle: (name) => name.includes('insight') && name.includes('style'),
  focusGoal: (name) => name.includes('focus') && name.includes('goal'),
  deepWorkPreference: (name) => name.includes('deep') && name.includes('work'),
  workoutTime: (name) => name.includes('workout') && name.includes('time'),
  diningPreferences: (name) => name.includes('dining') && name.includes('preference'),
  eventInterests: (name) => name.includes('event') && name.includes('interest'),
}

const EVENT_INTEREST_LABELS = [
  ['engineering', ['engineering', 'engineer']],
  ['design', ['design']],
  ['entrepreneurship', ['entrepreneur', 'startup', 'venture']],
  ['technology', ['technology', 'tech', 'software', 'ai', 'computer']],
  ['sustainability', ['sustainability', 'climate', 'environment']],
  ['career/networking', ['career', 'network', 'internship', 'recruit']],
  ['campus', ['campus', 'lecture', 'talk', 'workshop']],
  ['athletics', ['athletic', 'athletics', 'sport', 'sports', 'hockey', 'basketball', 'soccer', 'football', 'lacrosse', 'baseball', 'softball']],
]

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function toSingleLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function truncateText(value, maxLength) {
  const text = toSingleLine(value)

  if (text.length <= maxLength) {
    return text
  }

  return `${text.slice(0, maxLength - 3).trimEnd()}...`
}

function parseStoredDate(value) {
  if (!value) {
    return null
  }

  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? null : date
}

function dedupe(values) {
  const seen = new Set()

  return values.filter((value) => {
    const normalizedValue = toSingleLine(value)
    const key = normalizedValue.toLowerCase()

    if (!normalizedValue || seen.has(key)) {
      return false
    }

    seen.add(key)
    return true
  })
}

function splitList(value) {
  return dedupe(
    toSingleLine(value)
      .split(/[,;/|]+/)
      .map((item) => item.trim())
      .filter(Boolean),
  )
}

function normalizeSettingName(value) {
  return toSingleLine(value).toLowerCase()
}

function normalizeSettingValue(row) {
  return truncateText([row?.value, row?.notes].filter(Boolean).join(', '), 120)
}

function getSettingBuckets(settingsRows) {
  const buckets = Object.keys(RELEVANT_SETTING_MATCHERS).reduce((accumulator, key) => {
    accumulator[key] = []
    return accumulator
  }, {})

  for (const row of Array.isArray(settingsRows) ? settingsRows : []) {
    const settingName = normalizeSettingName(row?.setting)
    const settingValue = normalizeSettingValue(row)

    if (!settingName || !settingValue) {
      continue
    }

    for (const [bucketName, matcher] of Object.entries(RELEVANT_SETTING_MATCHERS)) {
      if (matcher(settingName)) {
        buckets[bucketName].push(settingValue)
      }
    }
  }

  return Object.fromEntries(
    Object.entries(buckets).map(([key, values]) => [key, dedupe(values)]),
  )
}

function createDefaultProfile(now = new Date()) {
  return {
    version: PROFILE_VERSION,
    explicit: { ...DEFAULT_AI_PREFERENCE_FLAGS },
    updatedAt: now.toISOString(),
  }
}

function normalizeExplicitPreferences(value) {
  const explicit = isPlainObject(value) ? value : {}

  return Object.fromEntries(
    Object.entries(DEFAULT_AI_PREFERENCE_FLAGS).map(([key, defaultValue]) => [
      key,
      typeof explicit[key] === 'boolean' ? explicit[key] : defaultValue,
    ]),
  )
}

export function normalizeAiPreferenceProfile(value, now = new Date()) {
  if (!isPlainObject(value)) {
    return createDefaultProfile(now)
  }

  return {
    version: PROFILE_VERSION,
    explicit: normalizeExplicitPreferences(value.explicit),
    updatedAt: parseStoredDate(value.updatedAt)?.toISOString() ?? now.toISOString(),
  }
}

function loadJson(key, fallbackValue) {
  if (typeof window === 'undefined') {
    return fallbackValue
  }

  try {
    const rawValue = window.localStorage.getItem(key)

    return rawValue ? JSON.parse(rawValue) : fallbackValue
  } catch {
    return fallbackValue
  }
}

export function loadAiPreferenceProfile(now = new Date()) {
  const normalizedProfile = normalizeAiPreferenceProfile(loadJson(STORAGE_KEY, null), now)

  saveAiPreferenceProfile(normalizedProfile, now)
  return normalizedProfile
}

export function saveAiPreferenceProfile(profile, now = new Date()) {
  if (typeof window === 'undefined') {
    return normalizeAiPreferenceProfile(profile, now)
  }

  const normalizedProfile = normalizeAiPreferenceProfile(profile, now)

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizedProfile))
  } catch {
    // Local AI preferences should never block Northline.
  }

  return normalizedProfile
}

export function updateAiPreferenceFlag(profile, key, value, now = new Date()) {
  const normalizedProfile = normalizeAiPreferenceProfile(profile, now)

  if (!(key in DEFAULT_AI_PREFERENCE_FLAGS)) {
    return normalizedProfile
  }

  return {
    ...normalizedProfile,
    explicit: {
      ...normalizedProfile.explicit,
      [key]: Boolean(value),
    },
    updatedAt: now.toISOString(),
  }
}

function getEnabledPreferencePhrases(explicit) {
  const phrases = []

  if (explicit.conciseCards) {
    phrases.push('concise cards')
  }

  if (explicit.avoidGenericMotivation) {
    phrases.push('avoid generic motivation')
  }

  if (explicit.specificDiningSuggestions) {
    phrases.push('specific dining suggestions')
  }

  if (explicit.variedRelevantEvents) {
    phrases.push('varied relevant events')
  }

  if (explicit.hideNonTimeSensitiveWaitingItemsFromAI) {
    phrases.push('keep non-time-sensitive waiting items out of AI')
  }

  if (explicit.matchWorkToEnergy) {
    phrases.push('match work type to energy/readiness')
  }

  if (explicit.preferDeepWorkWhenHighEnergy) {
    phrases.push('high energy favors deep work/projects')
  }

  if (explicit.preferAdminWhenLowEnergy) {
    phrases.push('low energy favors admin/review/light tasks')
  }

  return phrases
}

function getFeedbackItems(feedbackState, now = new Date()) {
  const cutoff = now.getTime() - RECENT_FEEDBACK_WINDOW_MS

  return Object.values(normalizeInsightFeedbackState(feedbackState, now).items)
    .filter((item) => {
      const updatedAt = parseStoredDate(item.updatedAt)

      return updatedAt && updatedAt.getTime() >= cutoff
    })
    .sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime())
    .slice(0, MAX_RECENT_FEEDBACK_ITEMS)
}

function getFeedbackSearchText(item) {
  return [
    item.type,
    item.promptIntent,
    item.title,
    item.snapshot?.summary,
    item.snapshot?.details,
    item.snapshot?.why,
    item.snapshot?.recommendedAction,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function isFeedbackCategory(item, category) {
  const searchText = getFeedbackSearchText(item)

  if (category === 'event') {
    return /event|campus|lecture|talk|workshop|athletic|sport|hockey|basketball|soccer|football/.test(searchText)
  }

  if (category === 'dining') {
    return /dining|food|meal|lunch|dinner|ratty|andrews|ivy|v-dub|vdub|jo'?s/.test(searchText)
  }

  if (category === 'project') {
    return /project|next step|pace|pacing|build|northline|application/.test(searchText)
  }

  if (category === 'waiting') {
    return /waiting|blocked|follow[- ]?up|status check|already done|handled/.test(searchText)
  }

  return false
}

function getObservedEventInterests(items) {
  const usefulEventItems = items.filter(
    (item) => item.value === 'useful' && isFeedbackCategory(item, 'event'),
  )
  const interestCounts = EVENT_INTEREST_LABELS.map(([label, terms]) => {
    const count = usefulEventItems.filter((item) => {
      const searchText = getFeedbackSearchText(item)

      return terms.some((term) => {
        const pattern = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)

        return pattern.test(searchText)
      })
    }).length

    return [label, count]
  })

  return interestCounts
    .filter(([, count]) => count >= 2)
    .map(([label]) => label)
}

function buildFeedbackPreferenceParts(feedbackState, now) {
  const items = getFeedbackItems(feedbackState, now)

  if (!items.length) {
    return []
  }

  const countValue = (value, category = null) =>
    items.filter((item) => item.value === value && (!category || isFeedbackCategory(item, category))).length
  const parts = []
  const tooGenericCount = countValue('too_generic')
  const notUsefulEventCount = countValue('not_useful', 'event')
  const usefulDiningCount = countValue('useful', 'dining')
  const notUsefulWaitingCount = countValue('not_useful', 'waiting')
  const usefulProjectCount = countValue('useful', 'project')
  const alreadyDoneCount = countValue('already_done')
  const observedEventInterests = getObservedEventInterests(items)

  if (tooGenericCount >= 2) {
    parts.push('several cards marked too generic; include exact next actions and clear tradeoffs')
  }

  if (usefulDiningCount >= 1) {
    parts.push('dining cards are useful when they name a specific hall and items')
  }

  if (notUsefulEventCount >= 2) {
    parts.push('only include events when timing and reason to attend are clear')
  }

  if (observedEventInterests.length) {
    parts.push(`observed useful event areas: ${observedEventInterests.slice(0, 4).join(', ')}`)
  }

  if (notUsefulWaitingCount >= 2) {
    parts.push('avoid non-time-sensitive waiting items in AI recommendations')
  }

  if (usefulProjectCount >= 2) {
    parts.push('project pacing and concrete next-step cards are useful')
  }

  if (alreadyDoneCount >= 1) {
    parts.push('avoid repeating actions locally marked already done or handled')
  }

  return parts
}

function formatLimitedList(values, maxItems = 4) {
  return dedupe(values.flatMap(splitList)).slice(0, maxItems).join(', ')
}

function buildSettingsPreferenceParts(settingsRows) {
  const buckets = getSettingBuckets(settingsRows)
  const parts = []
  const lunchHalls = formatLimitedList(buckets.lunchHalls)
  const dinnerHalls = formatLimitedList([...buckets.dinnerHalls, ...buckets.diningHalls])
  const diningPreferences = formatLimitedList(buckets.diningPreferences, 3)
  const eventInterests = formatLimitedList(buckets.eventInterests, 6)
  const focusCategories = formatLimitedList(buckets.preferredFocusCategories, 5)
  const insightStyle = formatLimitedList(buckets.insightStyle, 4)
  const workoutSplit = buckets.workoutSplit[0]
  const workoutTime = buckets.workoutTime[0]
  const deepWorkPreference = buckets.deepWorkPreference[0]
  const focusGoal = buckets.focusGoal[0]
  const cadence = [
    buckets.directQuestionLimit[0] ? `direct question limit ${buckets.directQuestionLimit[0]}` : '',
    buckets.briefingCooldown[0] ? `briefing cooldown ${buckets.briefingCooldown[0]}` : '',
    buckets.snoozeDefaults[0] ? `snooze defaults ${buckets.snoozeDefaults[0]}` : '',
  ].filter(Boolean)

  if (insightStyle) {
    parts.push(`insight style: ${insightStyle}`)
  }

  if (focusCategories) {
    parts.push(`preferred focus categories: ${focusCategories}`)
  }

  if (focusGoal) {
    parts.push(`focus goal: ${focusGoal}`)
  }

  if (deepWorkPreference) {
    parts.push(`deep work preference: ${truncateText(deepWorkPreference, 80)}`)
  }

  if (lunchHalls || dinnerHalls || diningPreferences) {
    parts.push(
      [
        lunchHalls ? `lunch halls ${lunchHalls}` : '',
        dinnerHalls ? `dinner/dining halls ${dinnerHalls}` : '',
        diningPreferences ? `dining preferences ${diningPreferences}` : '',
      ].filter(Boolean).join('; '),
    )
  }

  if (workoutSplit || workoutTime) {
    parts.push(
      [
        workoutSplit ? `workout split ${truncateText(workoutSplit, 60)}` : '',
        workoutTime ? `workout time ${truncateText(workoutTime, 60)}` : '',
      ].filter(Boolean).join('; '),
    )
  }

  if (eventInterests) {
    const hasAthletics = splitList(eventInterests).some((interest) =>
      EVENT_INTEREST_LABELS.find(([label]) => label === 'athletics')?.[1].some((term) =>
        interest.toLowerCase().includes(term),
      ),
    )
    const athleticsQualifier = hasAthletics ? '; athletics only when relevant or explicitly asked' : ''

    parts.push(`event interests: ${eventInterests}${athleticsQualifier}`)
  }

  if (cadence.length) {
    parts.push(`local AI cadence: ${cadence.join('; ')}`)
  }

  return parts
}

function capSummaryLength(summary, maxLength = MAX_SUMMARY_LENGTH) {
  if (summary.length <= maxLength) {
    return summary
  }

  const clipped = summary.slice(0, maxLength - 3).trimEnd()
  const sentenceEnd = clipped.lastIndexOf('. ')

  return `${(sentenceEnd > 220 ? clipped.slice(0, sentenceEnd + 1) : clipped).trimEnd()}...`
}

export function buildAiPreferenceSummary({
  localPreferences,
  settingsRows,
  feedbackState,
  now = new Date(),
  maxLength = MAX_SUMMARY_LENGTH,
} = {}) {
  const profile = normalizeAiPreferenceProfile(localPreferences, now)
  const explicit = profile.explicit
  const basePreferences = getEnabledPreferencePhrases(explicit)
  const settingsParts = buildSettingsPreferenceParts(settingsRows)
  const feedbackParts = buildFeedbackPreferenceParts(feedbackState, now)
  const parts = []

  if (basePreferences.length) {
    parts.push(`Local preferences: ${basePreferences.join('; ')}.`)
  }

  if (settingsParts.length) {
    parts.push(`Settings: ${settingsParts.slice(0, 7).join('. ')}.`)
  }

  parts.push(
    explicit.variedRelevantEvents
      ? 'Events should be a varied, relevant mix from source data and explicit interests: engineering, design, entrepreneurship, technology, sustainability, career/networking, useful campus events, and athletics only when relevant or explicitly asked.'
      : 'Events should be relevant to source data and explicit interests; do not default to athletics.',
  )

  if (feedbackParts.length) {
    parts.push(`Recent feedback: ${feedbackParts.join('; ')}.`)
  }

  const summary = capSummaryLength(parts.join(' '), maxLength)

  return truncateText(summary, maxLength)
}
