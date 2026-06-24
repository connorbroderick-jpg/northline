import crypto from 'node:crypto'

const BROWN_EVENTS_LOOKAHEAD_DAYS = 14
const MAX_RELEVANT_EVENTS = 10
const MAX_DEBUG_SAMPLE_TITLES = 10
const MAX_EVENT_DESCRIPTION_LENGTH = 600

const INTEREST_KEYWORDS = [
  { keyword: 'undergraduate research', category: 'Research', score: 10 },
  { keyword: 'research symposium', category: 'Research', score: 10 },
  { keyword: 'engineering', category: 'Engineering', score: 8 },
  { keyword: 'computer science', category: 'Computer Science', score: 7 },
  { keyword: 'technology', category: 'Technology', score: 6 },
  { keyword: 'innovation', category: 'Innovation', score: 6 },
  { keyword: 'entrepreneurship', category: 'Entrepreneurship', score: 6 },
  { keyword: 'sustainability', category: 'Sustainability', score: 6 },
  { keyword: 'symposium', category: 'Research', score: 6 },
  { keyword: 'robotics', category: 'Engineering', score: 6 },
  { keyword: 'electrical', category: 'Engineering', score: 5 },
  { keyword: 'career', category: 'Career', score: 5 },
  { keyword: 'networking', category: 'Career', score: 5 },
  { keyword: 'research', category: 'Research', score: 5 },
  { keyword: 'workshop', category: 'Workshop', score: 5 },
  { keyword: 'climate', category: 'Sustainability', score: 5 },
  { keyword: 'startup', category: 'Entrepreneurship', score: 5 },
  { keyword: 'energy', category: 'Energy', score: 5 },
  { keyword: 'design', category: 'Design', score: 5 },
  { keyword: 'maker', category: 'Design', score: 5 },
  { keyword: 'systems', category: 'Engineering', score: 4 },
  { keyword: 'lecture', category: 'Lecture', score: 4 },
  { keyword: 'tech', category: 'Technology', score: 4 },
  { keyword: 'ai', category: 'AI', score: 4 },
  { keyword: 'data science', category: 'Data Science', score: 4 },
  { keyword: 'campus', category: 'Campus', score: 1 },
  { keyword: 'community', category: 'Community', score: 1 },
]

const ATHLETICS_KEYWORDS = [
  { keyword: 'athletics', reason: 'athletics', score: 6 },
  { keyword: 'athletic', reason: 'athletics', score: 6 },
  { keyword: 'sports', reason: 'athletics', score: 5 },
  { keyword: 'sport', reason: 'athletics', score: 5 },
  { keyword: 'baseball', reason: 'baseball', score: 8 },
  { keyword: 'basketball', reason: 'basketball', score: 8 },
  { keyword: 'hockey', reason: 'hockey', score: 8 },
  { keyword: 'football', reason: 'football', score: 8 },
  { keyword: 'soccer', reason: 'soccer', score: 8 },
  { keyword: 'lacrosse', reason: 'lacrosse', score: 8 },
  { keyword: 'tennis', reason: 'tennis', score: 8 },
  { keyword: 'track', reason: 'track', score: 6 },
  { keyword: 'field', reason: 'athletics', score: 4 },
  { keyword: 'softball', reason: 'softball', score: 8 },
  { keyword: 'volleyball', reason: 'volleyball', score: 8 },
  { keyword: 'wrestling', reason: 'wrestling', score: 8 },
  { keyword: 'crew', reason: 'crew', score: 8 },
  { keyword: 'rowing', reason: 'rowing', score: 8 },
  { keyword: 'swimming', reason: 'swimming', score: 8 },
  { keyword: 'diving', reason: 'diving', score: 8 },
  { keyword: 'golf', reason: 'golf', score: 8 },
  { keyword: 'rugby', reason: 'rugby', score: 8 },
  { keyword: 'squash', reason: 'squash', score: 8 },
  { keyword: 'water polo', reason: 'water polo', score: 8 },
  { keyword: 'game', reason: 'athletics', score: 5 },
  { keyword: 'match', reason: 'athletics', score: 5 },
  { keyword: 'meet', reason: 'athletics', score: 5 },
  { keyword: 'tournament', reason: 'athletics', score: 6 },
  { keyword: 'vs', reason: 'athletics', score: 5 },
  { keyword: 'versus', reason: 'athletics', score: 5 },
  { keyword: 'bears', reason: 'athletics', score: 5 },
  { keyword: 'brown bears', reason: 'athletics', score: 7 },
]
const WEAK_ATHLETICS_KEYWORDS = new Set([
  'field',
  'game',
  'match',
  'meet',
  'tournament',
  'vs',
  'versus',
  'bears',
  'brown bears',
])
const PRIORITY_INTEREST_CATEGORIES = new Set([
  'AI',
  'Career',
  'Computer Science',
  'Data Science',
  'Design',
  'Energy',
  'Engineering',
  'Entrepreneurship',
  'Innovation',
  'Lecture',
  'Research',
  'Sustainability',
  'Technology',
  'Workshop',
])
const PRIORITY_INTEREST_TERMS = INTEREST_KEYWORDS
  .map(({ keyword }) => keyword)
  .filter((keyword) => !['campus', 'community'].includes(keyword))

function startOfLocalDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addDays(date, days) {
  const nextDate = new Date(date)
  nextDate.setDate(nextDate.getDate() + days)
  return nextDate
}

function getSnapshotWindow(now = new Date()) {
  const startsAt = startOfLocalDay(now)
  const endsAt = addDays(startsAt, BROWN_EVENTS_LOOKAHEAD_DAYS + 1)

  return {
    startsAt,
    endsAt,
  }
}

function parseIcsDate(value) {
  if (!value) {
    return null
  }

  const normalizedValue = value.trim()
  const dateOnlyMatch = normalizedValue.match(/^(\d{4})(\d{2})(\d{2})$/)

  if (dateOnlyMatch) {
    return new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
  }

  const dateTimeMatch = normalizedValue.match(
    /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/,
  )

  if (!dateTimeMatch) {
    const parsedDate = new Date(normalizedValue)
    return Number.isNaN(parsedDate.getTime()) ? null : parsedDate
  }

  const [, year, month, day, hour, minute, second, isUtc] = dateTimeMatch

  if (isUtc) {
    return new Date(
      Date.UTC(
        Number(year),
        Number(month) - 1,
        Number(day),
        Number(hour),
        Number(minute),
        Number(second),
      ),
    )
  }

  return new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  )
}

function unescapeIcsText(value = '') {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim()
}

function cleanDescription(value = '') {
  const normalizedValue = unescapeIcsText(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (normalizedValue.length <= MAX_EVENT_DESCRIPTION_LENGTH) {
    return normalizedValue
  }

  return `${normalizedValue.slice(0, MAX_EVENT_DESCRIPTION_LENGTH - 3).trimEnd()}...`
}

function getIcsLineName(line) {
  const separatorIndex = line.indexOf(':')

  if (separatorIndex === -1) {
    return ''
  }

  return line.slice(0, separatorIndex).split(';')[0].toUpperCase()
}

function getIcsLineValue(line) {
  const separatorIndex = line.indexOf(':')

  if (separatorIndex === -1) {
    return ''
  }

  return unescapeIcsText(line.slice(separatorIndex + 1))
}

function getStableEventId(event) {
  if (event.id) {
    return String(event.id)
  }

  return crypto
    .createHash('sha1')
    .update(`${event.title}-${event.start}-${event.location}-${event.url}`)
    .digest('hex')
    .slice(0, 16)
}

function inferCategory(searchText, fallbackCategory = 'Campus') {
  if (getAthleticsMatches(searchText).length) {
    return 'Athletics'
  }

  const keywordMatch = INTEREST_KEYWORDS.find(({ keyword }) => matchesKeyword(searchText, keyword))

  if (keywordMatch) {
    return keywordMatch.category
  }

  return fallbackCategory || 'Campus'
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function matchesKeyword(searchText, keyword) {
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(keyword)}([^a-z0-9]|$)`, 'i').test(searchText)
}

function getAthleticsMatches(searchText) {
  return ATHLETICS_KEYWORDS.filter(({ keyword }) => matchesKeyword(searchText, keyword))
}

function getAthleticsMatchesForEvent(event) {
  const broadSearchText = [
    event.title,
    event.description,
    event.location,
    event.category,
    event.calendarName,
    event.url,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  const titleLevelSearchText = [
    event.title,
    event.category,
    event.calendarName,
    event.url,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  return ATHLETICS_KEYWORDS.filter(({ keyword }) => {
    const searchText = WEAK_ATHLETICS_KEYWORDS.has(keyword)
      ? titleLevelSearchText
      : broadSearchText

    return matchesKeyword(searchText, keyword)
  })
}

function isAthleticEvent(event) {
  return getAthleticsMatchesForEvent(event).length > 0 || event.category === 'Athletics'
}

function isCancelledEvent(event) {
  return /(^|[^a-z0-9])(cancelled|canceled)([^a-z0-9]|$)/i.test(
    [event.title, event.description, event.category].filter(Boolean).join(' '),
  )
}

function getEventSearchText(event) {
  return [
    event.title,
    event.description,
    event.location,
    event.category,
    event.calendarName,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function scoreEvent(event) {
  const searchText = getEventSearchText(event)
  const matchedKeywords = INTEREST_KEYWORDS.filter(({ keyword }) => matchesKeyword(searchText, keyword))
  const athleticsMatches = getAthleticsMatchesForEvent(event)
  const athleticsReasons = athleticsMatches.map((match) => match.reason)
  const uniqueCategories = [
    ...new Set([
      ...matchedKeywords.map((match) => match.category),
      ...(athleticsMatches.length ? ['Athletics'] : []),
    ]),
  ]
  const relevanceReasons = [
    ...new Set([
      ...athleticsReasons,
      ...matchedKeywords.map((match) => match.keyword),
    ]),
  ]

  return {
    relevanceScore:
      matchedKeywords.reduce((score, match) => score + match.score, 0) +
      athleticsMatches.reduce((score, match) => score + match.score, 0),
    relevanceReasons,
    category: uniqueCategories[0] ?? event.category ?? 'Campus',
  }
}

function normalizeEvent(event) {
  const scoredEvent = scoreEvent(event)

  return {
    id: getStableEventId(event),
    title: event.title || 'Brown event',
    start: event.start || null,
    end: event.end || null,
    location: event.location || '',
    description: cleanDescription(event.description),
    url: event.url || '',
    category: scoredEvent.category,
    calendarName: event.calendarName || '',
    source: 'Brown Events',
    relevanceScore: scoredEvent.relevanceScore,
    relevanceReasons: scoredEvent.relevanceReasons,
  }
}

function isPriorityInterestEvent(event) {
  if (isAthleticEvent(event)) {
    return false
  }

  const category = event.category ?? ''
  const searchText = getEventSearchText(event)
  const relevanceText = (event.relevanceReasons ?? []).join(' ').toLowerCase()

  return (
    PRIORITY_INTEREST_CATEGORIES.has(category) ||
    PRIORITY_INTEREST_TERMS.some((term) => matchesKeyword(searchText, term)) ||
    PRIORITY_INTEREST_TERMS.some((term) => matchesKeyword(relevanceText, term))
  )
}

function getEventRankScore(event) {
  const baseScore = Number(event.relevanceScore) || 0
  const priorityBoost = isPriorityInterestEvent(event) ? 20 : 0

  return baseScore + priorityBoost
}

function compareEventsForSelection(left, right) {
  const leftScore = getEventRankScore(left)
  const rightScore = getEventRankScore(right)

  if (rightScore !== leftScore) {
    return rightScore - leftScore
  }

  return new Date(left.start).getTime() - new Date(right.start).getTime()
}

function parseIcsEvents(icsText) {
  const unfoldedLines = icsText.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
  const events = []
  let currentEvent = null
  let calendarName = ''

  for (const line of unfoldedLines) {
    const lineName = getIcsLineName(line)
    const value = getIcsLineValue(line)

    if (!currentEvent && lineName === 'X-WR-CALNAME') {
      calendarName = value
      continue
    }

    if (lineName === 'BEGIN' && value.toUpperCase() === 'VEVENT') {
      currentEvent = {
        calendarName,
      }
      continue
    }

    if (lineName === 'END' && value.toUpperCase() === 'VEVENT') {
      if (currentEvent) {
        events.push(normalizeEvent(currentEvent))
      }

      currentEvent = null
      continue
    }

    if (!currentEvent) {
      continue
    }

    if (lineName === 'UID') {
      currentEvent.id = value
    } else if (lineName === 'SUMMARY') {
      currentEvent.title = value
    } else if (lineName === 'DTSTART') {
      currentEvent.start = parseIcsDate(value)?.toISOString() ?? null
    } else if (lineName === 'DTEND') {
      currentEvent.end = parseIcsDate(value)?.toISOString() ?? null
    } else if (lineName === 'LOCATION') {
      currentEvent.location = value
    } else if (lineName === 'DESCRIPTION') {
      currentEvent.description = value
    } else if (lineName === 'URL') {
      currentEvent.url = value
    } else if (lineName === 'CATEGORIES') {
      currentEvent.category = inferCategory(value.toLowerCase(), value.split(',')[0]?.trim())
    }
  }

  return events
}

function isIcsResponse(sourceUrl, contentType, bodyText) {
  return (
    contentType.includes('text/calendar') ||
    contentType.includes('application/ics') ||
    sourceUrl.toLowerCase().includes('.ics') ||
    (bodyText.includes('BEGIN:VCALENDAR') && bodyText.includes('BEGIN:VEVENT'))
  )
}

function normalizeCalendarSourceUrl(sourceUrl) {
  const trimmedSourceUrl = String(sourceUrl ?? '').trim()

  if (!trimmedSourceUrl) {
    return ''
  }

  if (/^webcal:\/\//i.test(trimmedSourceUrl)) {
    return `https://${trimmedSourceUrl.slice('webcal://'.length)}`
  }

  return trimmedSourceUrl
}

function filterWindowEvents(events, now = new Date()) {
  const { startsAt, endsAt } = getSnapshotWindow(now)

  return events
    .filter((event) => {
      if (!event.start && !event.end) {
        return false
      }

      const startDate = event.start ? new Date(event.start) : null
      const endDate = event.end ? new Date(event.end) : null

      if (startDate && Number.isNaN(startDate.getTime())) {
        return false
      }

      if (endDate && Number.isNaN(endDate.getTime())) {
        return false
      }

      const safeStartDate = startDate ?? endDate
      const safeEndDate = endDate && startDate && endDate > startDate
        ? endDate
        : safeStartDate

      return safeStartDate < endsAt && safeEndDate >= startsAt
    })
    .sort((left, right) => new Date(left.start).getTime() - new Date(right.start).getTime())
}

function getAthleticEvents(events) {
  return events
    .filter((event) => isAthleticEvent(event) && !isCancelledEvent(event))
    .sort((left, right) => {
      if (right.relevanceScore !== left.relevanceScore) {
        return right.relevanceScore - left.relevanceScore
      }

      return new Date(left.start).getTime() - new Date(right.start).getTime()
    })
}

function rankRelevantEvents(events) {
  const sortedEvents = events
    .filter((event) => !isCancelledEvent(event))
    .sort(compareEventsForSelection)
  const rankedEvents = []
  const pushUnique = (event) => {
    if (!event || rankedEvents.length >= MAX_RELEVANT_EVENTS) {
      return
    }

    if (!rankedEvents.some((rankedEvent) => rankedEvent.id === event.id)) {
      rankedEvents.push(event)
    }
  }

  pushUnique(sortedEvents.find((event) => isPriorityInterestEvent(event)))
  pushUnique(sortedEvents.find((event) => isAthleticEvent(event)))
  pushUnique(sortedEvents.find((event) => !isAthleticEvent(event) && !isPriorityInterestEvent(event)))

  for (const event of sortedEvents) {
    if (event.relevanceScore <= 0 && rankedEvents.length >= 3) {
      continue
    }

    pushUnique(event)
  }

  for (const event of sortedEvents) {
    pushUnique(event)
  }

  return rankedEvents
}

function getCategoryCounts(events) {
  return events.reduce((counts, event) => {
    const category = event.category || (isAthleticEvent(event) ? 'Athletics' : 'Campus')

    counts[category] = (counts[category] ?? 0) + 1
    return counts
  }, {})
}

function getTopCategory(events) {
  const categoryScores = events.reduce((scores, event) => {
    const currentScore = scores.get(event.category) ?? {
      count: 0,
      relevanceScore: 0,
    }

    scores.set(event.category, {
      count: currentScore.count + 1,
      relevanceScore: currentScore.relevanceScore + event.relevanceScore,
    })
    return scores
  }, new Map())

  return (
    Array.from(categoryScores.entries()).sort((left, right) => {
      if (right[1].relevanceScore !== left[1].relevanceScore) {
        return right[1].relevanceScore - left[1].relevanceScore
      }

      if (right[1].count !== left[1].count) {
        return right[1].count - left[1].count
      }

      return left[0].localeCompare(right[0])
    })[0]?.[0] ?? null
  )
}

const APP_LOCAL_TIMEZONE = 'America/New_York'

function getLocalDateKey(date, timeZone = APP_LOCAL_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const partValue = (type) => parts.find((part) => part.type === type)?.value ?? ''

  return [partValue('year'), partValue('month'), partValue('day')].filter(Boolean).join('-')
}

function buildDiagnosticEventSample(event) {
  const startDate = event.start ? new Date(event.start) : null

  return {
    title: event.title || 'Brown event',
    date:
      startDate && !Number.isNaN(startDate.getTime())
        ? getLocalDateKey(startDate)
        : null,
    time:
      startDate && !Number.isNaN(startDate.getTime())
        ? new Intl.DateTimeFormat('en-US', {
            hour: 'numeric',
            minute: '2-digit',
          }).format(startDate)
        : null,
    start: event.start ?? null,
    end: event.end ?? null,
    location: event.location || '',
  }
}

function buildSnapshot({
  mode,
  events,
  loadedEventCount,
  rawEventCount = loadedEventCount,
  windowEventCount = loadedEventCount,
  windowEventsForDiagnostics = events,
  configuredSourceLooksAthletic = false,
  syncedAt,
  message = '',
  now = new Date(),
}) {
  const athleticEvents = getAthleticEvents(events)
  const diagnosticEvents = Array.isArray(windowEventsForDiagnostics)
    ? windowEventsForDiagnostics.filter((event) => !isCancelledEvent(event))
    : []
  const diagnosticAthleticEvents = diagnosticEvents.filter(isAthleticEvent)
  const diagnosticPriorityInterestEvents = diagnosticEvents.filter(isPriorityInterestEvent)
  const athleticRatio = diagnosticEvents.length
    ? diagnosticAthleticEvents.length / diagnosticEvents.length
    : 0
  const sourceScope =
    diagnosticEvents.length > 0 && diagnosticAthleticEvents.length === diagnosticEvents.length
      ? 'athletics_only'
      : diagnosticEvents.length >= 6 &&
          athleticRatio >= 0.85 &&
          diagnosticPriorityInterestEvents.length === 0
        ? 'athletics_heavy'
      : diagnosticEvents.length > 0
        ? 'mixed'
        : 'unknown'
  let sourceIssue = ''

  if (
    configuredSourceLooksAthletic &&
    (sourceScope === 'athletics_only' || sourceScope === 'athletics_heavy')
  ) {
    sourceIssue =
      'The configured Brown Events URL appears athletics-specific. Use a broader Events@Brown calendar feed to get engineering, career, sustainability, lecture, workshop, and campus/community events.'
  } else if (sourceScope === 'athletics_only') {
    sourceIssue =
      'The configured Brown Events source only returned athletic events in the current lookahead window. Use a broader Events@Brown calendar feed to get engineering, career, sustainability, lecture, workshop, and campus/community events.'
  } else if (sourceScope === 'athletics_heavy') {
    sourceIssue =
      'The configured Brown Events source returned an overwhelmingly athletic event mix in the current lookahead window. Use a broader Events@Brown calendar feed to get engineering, career, sustainability, lecture, workshop, and campus/community events.'
  }
  const nextRelevantEvent = events
    .slice()
    .sort((left, right) => new Date(left.start).getTime() - new Date(right.start).getTime())[0] ?? null
  const nextAthleticEvent = athleticEvents
    .slice()
    .sort((left, right) => new Date(left.start).getTime() - new Date(right.start).getTime())[0] ?? null
  const snapshotWindow = getSnapshotWindow(now)
  const next7DaysEnd = addDays(snapshotWindow.startsAt, 8)
  const next7DaysEventCount = diagnosticEvents.filter((event) => {
    const startDate = event.start ? new Date(event.start) : null

    return startDate && !Number.isNaN(startDate.getTime()) &&
      startDate >= snapshotWindow.startsAt &&
      startDate < next7DaysEnd
  }).length

  return {
    mode,
    events,
    athleticEvents,
    syncedAt,
    message,
    window: {
      startsAt: snapshotWindow.startsAt.toISOString(),
      endsAt: snapshotWindow.endsAt.toISOString(),
      lookaheadDays: BROWN_EVENTS_LOOKAHEAD_DAYS,
    },
    summary: {
      eventsLoaded: loadedEventCount,
      rawEventsParsed: rawEventCount,
      windowEvents: windowEventCount,
      relevantEvents: events.length,
      athleticEvents: athleticEvents.length,
      nonAthleticWindowEvents: Math.max(0, diagnosticEvents.length - diagnosticAthleticEvents.length),
      priorityInterestWindowEvents: diagnosticPriorityInterestEvents.length,
      categoryCounts: getCategoryCounts(diagnosticEvents),
      sourceScope,
      sourceIssue,
      configuredSourceLooksAthletic,
      nextRelevantEvent,
      nextAthleticEvent,
      topCategory: getTopCategory(events),
    },
    diagnostics: {
      rawEventCount,
      windowEventCount,
      next7DaysEventCount,
      samples: diagnosticEvents.slice(0, 5).map(buildDiagnosticEventSample),
    },
  }
}

function isDebugEnabled() {
  return ['1', 'true', 'yes', 'on'].includes(String(process.env.BROWN_EVENTS_DEBUG ?? '').toLowerCase())
}

function logBrownEventsDebug({
  mode,
  parsedEvents = [],
  windowEvents = [],
  relevantEvents = [],
}) {
  if (!isDebugEnabled()) {
    return
  }

  const sportsEvents = windowEvents.filter(isAthleticEvent)
  const sampleTitles = sportsEvents.length
    ? sportsEvents.slice(0, MAX_DEBUG_SAMPLE_TITLES).map((event) => event.title)
    : windowEvents.slice(0, MAX_DEBUG_SAMPLE_TITLES).map((event) => event.title)

  console.log('Brown Events debug', {
    mode,
    rawIcsEventsParsed: parsedEvents.length,
    windowEventsBeforeRelevance: windowEvents.length,
    relevantEventsAfterFiltering: relevantEvents.length,
    sportsTermEventsInWindow: sportsEvents.length,
    sampleTitles,
  })
}

function buildMockBrownEvents(now = new Date()) {
  const todayStart = startOfLocalDay(now)
  const makeDate = (dayOffset, hour, minute = 0) => {
    const date = addDays(todayStart, dayOffset)
    date.setHours(hour, minute, 0, 0)
    return date
  }

  return [
    normalizeEvent({
      id: 'mock-brown-engineering-energy',
      title: 'Engineering pathways in clean energy systems',
      start: makeDate(2, 16).toISOString(),
      end: makeDate(2, 17, 15).toISOString(),
      location: 'Barus and Holley',
      description:
        'A Brown engineering talk on electrical systems, energy storage, and sustainability research.',
      url: 'https://events.brown.edu/',
      category: 'Engineering',
    }),
    normalizeEvent({
      id: 'mock-brown-startup-design',
      title: 'Student founders design critique',
      start: makeDate(5, 18).toISOString(),
      end: makeDate(5, 19, 30).toISOString(),
      location: 'Nelson Center',
      description:
        'Entrepreneurship workshop for startup teams working through product, design, and launch questions.',
      url: 'https://events.brown.edu/',
      category: 'Entrepreneurship',
    }),
    normalizeEvent({
      id: 'mock-brown-cs-ai-research',
      title: 'Computer science research mixer: AI and society',
      start: makeDate(8, 15, 30).toISOString(),
      end: makeDate(8, 17).toISOString(),
      location: 'CIT',
      description:
        'Research groups share current AI and computer science projects with students interested in joining labs.',
      url: 'https://events.brown.edu/',
      category: 'AI',
    }),
    normalizeEvent({
      id: 'mock-brown-hockey-home',
      title: 'Brown Bears hockey home game',
      start: makeDate(11, 19).toISOString(),
      end: makeDate(11, 21, 30).toISOString(),
      location: 'Meehan Auditorium',
      description: 'Athletics event for Brown hockey.',
      url: 'https://events.brown.edu/',
      category: 'Athletics',
    }),
  ]
}

function isMockSourceFallbackEnabled() {
  return ['1', 'true', 'yes', 'on'].includes(
    String(process.env.ENABLE_MOCK_SOURCE_FALLBACKS ?? '').toLowerCase(),
  )
}

function sourceUrlLooksAthleticsSpecific(sourceUrl) {
  const normalizedSourceUrl = normalizeCalendarSourceUrl(sourceUrl)

  try {
    const parsedUrl = new URL(normalizedSourceUrl)
    const safeParts = [
      parsedUrl.hostname,
      parsedUrl.pathname,
      parsedUrl.search,
      parsedUrl.searchParams.get('calendar'),
      parsedUrl.searchParams.get('group_id'),
      parsedUrl.searchParams.get('sport_id'),
      parsedUrl.searchParams.get('category'),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()

    return /\b(athletics?|sports?|brownbears|sidearm)\b/.test(safeParts) ||
      parsedUrl.searchParams.has('sport_id')
  } catch {
    return /athletics?|sports?|brownbears|sidearm/i.test(normalizedSourceUrl)
  }
}

async function fetchLiveBrownEvents(sourceUrl) {
  const normalizedSourceUrl = normalizeCalendarSourceUrl(sourceUrl)

  if (!/^https?:\/\//i.test(normalizedSourceUrl)) {
    throw new Error('Brown Events source must be an http, https, or webcal calendar URL')
  }

  const response = await fetch(normalizedSourceUrl, {
    headers: {
      Accept: 'text/calendar, application/ics, text/plain;q=0.9, */*;q=0.5',
    },
  })

  if (!response.ok) {
    throw new Error(`Brown Events request failed with ${response.status}`)
  }

  const contentType = response.headers.get('content-type') ?? ''
  const bodyText = await response.text()

  if (!isIcsResponse(normalizedSourceUrl, contentType, bodyText)) {
    throw new Error('Brown Events source is not a supported ICS/iCal feed')
  }

  return parseIcsEvents(bodyText)
}

export async function getBrownEventsSnapshot() {
  const sourceUrl = process.env.BROWN_EVENTS_SOURCE_URL
  const now = new Date()

  if (!sourceUrl) {
    if (isMockSourceFallbackEnabled()) {
      const parsedEvents = buildMockBrownEvents(now)
      const windowEvents = filterWindowEvents(parsedEvents, now)
      const events = rankRelevantEvents(windowEvents)

      logBrownEventsDebug({
        mode: 'mock',
        parsedEvents,
        windowEvents,
        relevantEvents: events,
      })

      return buildSnapshot({
        mode: 'mock',
        events,
        loadedEventCount: parsedEvents.length,
        rawEventCount: parsedEvents.length,
        windowEventCount: windowEvents.length,
        windowEventsForDiagnostics: windowEvents,
        syncedAt: new Date().toISOString(),
        message: 'BROWN_EVENTS_SOURCE_URL is not configured; explicit mock source fallback is enabled',
        now,
      })
    }

    logBrownEventsDebug({
      mode: 'not_connected',
      parsedEvents: [],
      windowEvents: [],
      relevantEvents: [],
    })

    return buildSnapshot({
      mode: 'not_connected',
      events: [],
      loadedEventCount: 0,
      rawEventCount: 0,
      windowEventCount: 0,
      syncedAt: new Date().toISOString(),
      message: 'BROWN_EVENTS_SOURCE_URL is not configured',
      now,
    })
  }

  try {
    const parsedEvents = await fetchLiveBrownEvents(sourceUrl)
    const windowEvents = filterWindowEvents(parsedEvents, now)
    const relevantEvents = rankRelevantEvents(windowEvents)

    logBrownEventsDebug({
      mode: 'live',
      parsedEvents,
      windowEvents,
      relevantEvents,
    })

    return buildSnapshot({
      mode: 'live',
      events: relevantEvents,
      loadedEventCount: parsedEvents.length,
      rawEventCount: parsedEvents.length,
      windowEventCount: windowEvents.length,
      windowEventsForDiagnostics: windowEvents,
      configuredSourceLooksAthletic: sourceUrlLooksAthleticsSpecific(sourceUrl),
      syncedAt: new Date().toISOString(),
      now,
    })
  } catch (error) {
    logBrownEventsDebug({
      mode: 'error',
    })

    return buildSnapshot({
      mode: 'error',
      events: [],
      loadedEventCount: 0,
      rawEventCount: 0,
      windowEventCount: 0,
      syncedAt: new Date().toISOString(),
      message:
        error instanceof Error
          ? error.message
          : 'Unable to load Brown Events.',
      now,
    })
  }
}
