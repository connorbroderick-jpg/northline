import {
  APP_LOCAL_TIMEZONE,
  getDateKey,
} from './dashboardStorage.js'

const DAY_IN_MS = 24 * 60 * 60 * 1000

const SHEET_SOURCE_TYPES = [
  'assignments',
  'projects',
  'exams',
  'admin',
  'applications',
]

const FOUR_STEP_STATUS = {
  'not started': { step: 0, label: 'Not Started' },
  todo: { step: 0, label: 'Not Started' },
  'to do': { step: 0, label: 'Not Started' },
  'early stages': { step: 1, label: 'Early Stages' },
  early: { step: 1, label: 'Early Stages' },
  started: { step: 1, label: 'Early Stages' },
  'in progress': { step: 2, label: 'In Progress' },
  active: { step: 2, label: 'In Progress' },
  open: { step: 2, label: 'In Progress' },
  working: { step: 2, label: 'In Progress' },
  draft: { step: 2, label: 'In Progress' },
  drafting: { step: 2, label: 'In Progress' },
  reviewing: { step: 3, label: 'Reviewing' },
  review: { step: 3, label: 'Reviewing' },
  submitted: { step: 4, label: 'Completed' },
  turned_in: { step: 4, label: 'Completed' },
  'turned in': { step: 4, label: 'Completed' },
  completed: { step: 4, label: 'Completed' },
  complete: { step: 4, label: 'Completed' },
  done: { step: 4, label: 'Completed' },
  closed: { step: 4, label: 'Completed' },
}

const EXAM_STATUS = {
  'not started': { step: 0, label: 'Not Started' },
  not_started: { step: 0, label: 'Not Started' },
  todo: { step: 0, label: 'Not Started' },
  'to do': { step: 0, label: 'Not Started' },
  studying: { step: 1, label: 'Studying' },
  study: { step: 1, label: 'Studying' },
  'in progress': { step: 1, label: 'Studying' },
  reviewing: { step: 1, label: 'Studying' },
  ready: { step: 2, label: 'Ready' },
  prepared: { step: 2, label: 'Ready' },
  completed: { step: 3, label: 'Completed' },
  complete: { step: 3, label: 'Completed' },
  done: { step: 3, label: 'Completed' },
}

const APPLICATION_STATUS = {
  considering: { step: 1, label: 'Considering', planningState: 'active_deadline' },
  'in progress': { step: 2, label: 'In Progress', planningState: 'active_deadline' },
  draft: { step: 2, label: 'In Progress', planningState: 'active_deadline' },
  drafting: { step: 2, label: 'In Progress', planningState: 'active_deadline' },
  submitted: { step: 3, label: 'Submitted', planningState: 'waiting' },
  reviewing: { step: 3, label: 'Reviewing', planningState: 'waiting' },
  interviewing: { step: 4, label: 'Interviewing', planningState: 'interview_prep' },
  offered: { step: 5, label: 'Offered', planningState: 'decision_needed' },
  accepted: { step: 6, label: 'Accepted', planningState: 'completed' },
  withdrawn: { step: 6, label: 'Withdrawn', planningState: 'completed' },
  declined: { step: 6, label: 'Declined', planningState: 'completed' },
}

const SOURCE_TYPE_SCORE_WEIGHT = {
  exam: 12,
  project: 10,
  assignment: 8,
  application: 6,
  admin: 3,
}

const APPLICATION_WAITING_STATES = new Set(['waiting'])
const APPLICATION_COMPLETED_STATES = new Set(['completed'])

function cleanText(value, maxLength = null) {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()

  if (!maxLength || text.length <= maxLength) {
    return text
  }

  return `${text.slice(0, maxLength - 3).trimEnd()}...`
}

function normalizeKey(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function normalizeStatusFromMap(rawStatus, map, fallback, issueContext, issues) {
  const raw = cleanText(rawStatus)
  const normalized = normalizeKey(raw)
  const mapped = map[normalized]

  if (mapped) {
    return mapped
  }

  if (raw) {
    issues.push({
      title: issueContext.title,
      sourceType: issueContext.sourceType,
      rawStatus: raw,
      issue: `Unmapped status; using ${fallback.label}.`,
    })
  }

  return fallback
}

function parseLocalSheetDate(value) {
  if (!value) {
    return null
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }

  const text = cleanText(value, 80)

  if (!text) {
    return null
  }

  const isoParts = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/)

  if (isoParts) {
    return buildLocalDate(Number(isoParts[1]), Number(isoParts[2]), Number(isoParts[3]))
  }

  const slashParts = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+.*)?$/)

  if (slashParts) {
    const year = slashParts[3].length === 2 ? Number(`20${slashParts[3]}`) : Number(slashParts[3])
    return buildLocalDate(year, Number(slashParts[1]), Number(slashParts[2]))
  }

  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function buildLocalDate(year, month, day) {
  const date = new Date(year, month - 1, day)

  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }

  return date
}

function dateKeyToUtcMs(dateKey) {
  const parts = String(dateKey ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/)

  if (!parts) {
    return null
  }

  return Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
}

function getLocalDaysUntil(date, now, timeZone = APP_LOCAL_TIMEZONE) {
  if (!date) {
    return null
  }

  const todayKey = getDateKey(now, timeZone)
  const dateKey = getDateKey(date, timeZone)
  const todayMs = dateKeyToUtcMs(todayKey)
  const dateMs = dateKeyToUtcMs(dateKey)

  return todayMs === null || dateMs === null ? null : Math.round((dateMs - todayMs) / DAY_IN_MS)
}

function formatDatePill(date) {
  if (!date) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date)
}

function getCountdownModel({
  daysUntil,
  date,
  isCompleted = false,
  isWaiting = false,
  waitingLabel = 'Waiting',
  noDateLabel = 'No date',
  review = false,
}) {
  if (isCompleted) {
    return {
      countdownLabel: 'Closed',
      urgency: 'completed',
      sortBucket: 7,
    }
  }

  if (isWaiting) {
    return {
      countdownLabel: waitingLabel,
      urgency: 'waiting',
      sortBucket: 6,
    }
  }

  if (daysUntil === null || daysUntil === undefined) {
    return {
      countdownLabel: noDateLabel,
      urgency: 'none',
      sortBucket: 5,
    }
  }

  if (daysUntil < 0) {
    return {
      countdownLabel: review ? 'Review overdue' : `Overdue ${Math.abs(daysUntil)}d`,
      urgency: 'overdue',
      sortBucket: 0,
    }
  }

  if (daysUntil === 0) {
    return {
      countdownLabel: 'Today',
      urgency: 'today',
      sortBucket: 1,
    }
  }

  if (daysUntil === 1) {
    return {
      countdownLabel: 'Tomorrow',
      urgency: 'tomorrow',
      sortBucket: 2,
    }
  }

  if (daysUntil <= 7) {
    return {
      countdownLabel: daysUntil === 7 ? 'Next week' : `${daysUntil} Days`,
      urgency: 'soon',
      sortBucket: 3,
    }
  }

  return {
    countdownLabel: formatDatePill(date),
    urgency: 'later',
    sortBucket: 4,
  }
}

function makeId(sourceType, row, index) {
  return `deadline-${sourceType}-${row?.id ?? row?.rowNumber ?? index}`
}

function getPriority(row) {
  return cleanText(row?.priority || row?.priorityLabel || row?.priorityValue)
}

function getPriorityWeight(priority) {
  const normalized = normalizeKey(priority)
  const numeric = Number(String(priority ?? '').match(/\d+/)?.[0] ?? NaN)

  if (Number.isFinite(numeric)) {
    return Math.min(20, Math.max(0, numeric * 4))
  }

  if (/\b(urgent|critical|highest)\b/.test(normalized)) {
    return 20
  }

  if (/\bhigh\b/.test(normalized)) {
    return 16
  }

  if (/\bmedium|normal\b/.test(normalized)) {
    return 8
  }

  if (/\blow\b/.test(normalized)) {
    return 2
  }

  return 0
}

function getEstimate(row, sourceType) {
  const candidates = [
    row?.estimate,
    row?.estimatedTimeCommitment,
    row?.estimatedTime,
    row?.timeCommitment,
    row?.duration,
    row?.time,
    row?.effort,
    row?.timeLeft,
    row?.hoursPerWeek,
  ]
    .map((value) => cleanText(value, 80))
    .filter(Boolean)

  if (sourceType === 'project' && row?.hoursPerWeek) {
    const weeklyHours = cleanText(row.hoursPerWeek, 80)

    if (weeklyHours && !candidates.includes(weeklyHours)) {
      candidates.push(weeklyHours)
    }
  }

  return candidates[0] ?? ''
}

function getTimeCommitmentWeight(estimate) {
  const text = normalizeKey(estimate)
  const rawText = cleanText(estimate).toLowerCase()
  const number = Number(rawText.match(/\b(\d+(?:\.\d+)?)\b/)?.[1] ?? NaN)

  if (text.includes('very long')) return 12
  if (text.includes('very quick')) return 0
  if (text.includes('quick')) return 2
  if (text.includes('moderate')) return 5
  if (text.includes('long')) return 8

  if (Number.isFinite(number)) {
    if (/\b(h|hr|hrs|hour|hours)\b/.test(rawText)) {
      if (number > 3) return 12
      if (number >= 1) return 8
      return 5
    }

    if (/\b(m|min|mins|minute|minutes)\b/.test(rawText)) {
      if (number < 15) return 0
      if (number <= 30) return 2
      if (number <= 60) return 5
      if (number <= 180) return 8
      return 12
    }

    if (number > 3) return 12
    if (number >= 1) return 8
  }

  return 0
}

function getProgressPercent(sourceType, statusStep, statusMax) {
  if (sourceType === 'exam') {
    return [0, 33, 67, 100][statusStep] ?? 0
  }

  if (sourceType === 'application') {
    return [0, 17, 33, 50, 67, 83, 100][statusStep] ?? 0
  }

  if (statusMax <= 0) {
    return 0
  }

  return Math.min(100, Math.max(0, Math.round((statusStep / statusMax) * 100)))
}

function getSortBucket(deadline, daysUntil) {
  if (deadline.isCompleted) return 8
  if (deadline.isWaiting) return 7
  if (daysUntil === null || daysUntil === undefined) return 6
  if (daysUntil < 0) return 0
  if (daysUntil === 0) return 1
  if (daysUntil === 1) return 2
  if (daysUntil <= 3) return 3
  if (daysUntil <= 7) return 4
  return 5
}

function getDueSoonWeight(daysUntil) {
  if (daysUntil === null || daysUntil === undefined) return 0
  if (daysUntil < 0) return 160
  if (daysUntil === 0) return 140
  if (daysUntil === 1) return 120
  if (daysUntil <= 3) return 90
  if (daysUntil <= 7) return 60
  return Math.max(0, 30 - Math.min(30, daysUntil))
}

function getDeadlineSortModel(deadline, dueDate, now) {
  const daysUntil = dueDate ? getLocalDaysUntil(dueDate, now) : null
  const overdueDays = daysUntil !== null && daysUntil < 0 ? Math.abs(daysUntil) : 0
  const scoreBreakdown = {
    overdue: overdueDays * 20,
    dueSoon: getDueSoonWeight(daysUntil),
    priority: getPriorityWeight(deadline.priority),
    timeCommitment: getTimeCommitmentWeight(deadline.estimate),
    lowProgress: deadline.isCompleted || deadline.isWaiting
      ? 0
      : Math.round((100 - deadline.progressPercent) / 10),
    sourceType: SOURCE_TYPE_SCORE_WEIGHT[deadline.sourceType] ?? 0,
  }
  const score = Object.values(scoreBreakdown).reduce((total, value) => total + value, 0)

  return {
    sortBucket: getSortBucket(deadline, daysUntil),
    sortDays: daysUntil ?? 9999,
    score,
    scoreBreakdown,
  }
}

function buildDetails(row, entries) {
  return entries
    .map(([label, value]) => ({
      label,
      value: cleanText(value, 180),
    }))
    .filter((entry) => entry.value)
}

function makeDeadline({
  sourceType,
  row,
  index,
  now,
  title,
  category,
  status,
  statusMax,
  dueDate,
  dueRaw,
  countdown,
  metadata = '',
  details,
  applicationPlanningState,
  sortBoost = 0,
}) {
  const dueDateKey = dueDate ? getDateKey(dueDate) : null
  const sourceTypeLabel = getCompactSourceTypeLabel(sourceType)
  const progressPercent = getProgressPercent(sourceType, status.step, statusMax)
  const priority = getPriority(row)
  const estimate = getEstimate(row, sourceType)
  const isCompleted =
    countdown.urgency === 'completed' ||
    APPLICATION_COMPLETED_STATES.has(applicationPlanningState)
  const isWaiting =
    countdown.urgency === 'waiting' ||
    APPLICATION_WAITING_STATES.has(applicationPlanningState)
  const sortModel = getDeadlineSortModel(
    {
      sourceType,
      priority,
      estimate,
      progressPercent,
      isCompleted,
      isWaiting,
    },
    dueDate,
    now,
  )

  return {
    id: makeId(sourceType, row, index),
    title: cleanText(title, 100) || 'Untitled',
    sourceType,
    category: cleanText(category, 80),
    status: cleanText(row?.status ?? row?.level ?? status.label),
    statusStep: status.step,
    statusMax,
    statusLabel: status.label,
    dueDate: dueDateKey,
    dueDateDisplay: dueDate ? formatDatePill(dueDate) : cleanText(dueRaw, 80),
    countdownLabel: countdown.countdownLabel,
    urgency: countdown.urgency,
    metadata: cleanText(metadata, 100),
    priority,
    estimate,
    notes: cleanText(row?.notes, 220),
    nextStep: cleanText(row?.nextStep || row?.nextAction, 180),
    sourceSheet: getSourceSheetLabel(sourceType),
    sourceTypeLabel,
    details,
    progressPercent,
    isCompleted,
    isWaiting,
    sortBucket: sortModel.sortBucket + sortBoost,
    sortDays: sortModel.sortDays,
    score: sortModel.score,
    scoreBreakdown: sortModel.scoreBreakdown,
    applicationPlanningState,
  }
}

function getSourceSheetLabel(sourceType) {
  const labels = {
    assignment: 'Assignments',
    project: 'Projects',
    exam: 'Exams',
    topic: 'Topics',
    admin: 'Admin',
    application: 'Applications',
  }

  return `Google Sheets ${labels[sourceType] ?? sourceType}`
}

function getCompactSourceTypeLabel(sourceType) {
  const labels = {
    assignment: 'Assignment',
    project: 'Project',
    exam: 'Exam',
    admin: 'Admin',
    application: 'Application',
  }

  return labels[sourceType] ?? cleanText(sourceType, 40)
}

function getRows(tabs, key) {
  return Array.isArray(tabs?.[key]) ? tabs[key] : []
}

function buildAssignmentDeadline(row, index, now, issues) {
  const title = row.assignment || row.title
  const dueDate = parseLocalSheetDate(row.dueDate || row.deadline)
  const daysUntil = dueDate ? getLocalDaysUntil(dueDate, now) : null
  const status = normalizeStatusFromMap(
    row.status,
    FOUR_STEP_STATUS,
    FOUR_STEP_STATUS['in progress'],
    { title: title || 'Untitled assignment', sourceType: 'assignment' },
    issues,
  )
  const countdown = getCountdownModel({
    daysUntil,
    date: dueDate,
    isCompleted: status.step === 4,
  })

  return makeDeadline({
    sourceType: 'assignment',
    row,
    index,
    now,
    title,
    category: [row.course, row.type || 'Assignment'].filter(Boolean).join(' / '),
    status,
    statusMax: 4,
    dueDate,
    dueRaw: row.dueDate || row.deadline,
    countdown,
    metadata: row.estimatedTimeCommitment,
    details: buildDetails(row, [
      ['Source type', 'Assignment'],
      ['Course/category', [row.course, row.type || 'Assignment'].filter(Boolean).join(' / ')],
      ['Deadline', row.dueDate],
      ['Due time', row.dueTime],
      ['Status', status.label],
      ['Progress', `${status.step}/4`],
      ['Priority', row.priority],
      ['Estimate', row.estimatedTimeCommitment],
      ['Notes', row.notes],
      ['Source sheet/tab', 'Google Sheets Assignments'],
    ]),
  })
}

function buildProjectDeadline(row, index, now, issues) {
  const title = row.project || row.title
  const dueDate = parseLocalSheetDate(row.dueDate || row.deadline)
  const daysUntil = dueDate ? getLocalDaysUntil(dueDate, now) : null
  const status = normalizeStatusFromMap(
    row.status,
    FOUR_STEP_STATUS,
    FOUR_STEP_STATUS['in progress'],
    { title: title || 'Untitled project', sourceType: 'project' },
    issues,
  )
  const countdown = getCountdownModel({
    daysUntil,
    date: dueDate,
    isCompleted: status.step === 4,
  })

  return makeDeadline({
    sourceType: 'project',
    row,
    index,
    now,
    title,
    category: row.category ? `${row.category} / Project` : 'Project',
    status,
    statusMax: 4,
    dueDate,
    dueRaw: row.dueDate || row.deadline,
    countdown,
    metadata: row.nextStep || row.hoursPerWeek,
    details: buildDetails(row, [
      ['Source type', 'Project'],
      ['Course/category', row.category || 'Project'],
      ['Deadline', row.deadline || row.dueDate],
      ['Status', status.label],
      ['Progress', `${status.step}/4`],
      ['Priority', row.priority],
      ['Estimate', row.estimate || row.hoursPerWeek],
      ['Next step', row.nextStep],
      ['Notes', row.notes],
      ['Source sheet/tab', 'Google Sheets Projects'],
    ]),
  })
}

function buildExamDeadline(row, index, now, issues) {
  const title = row.title || row.exam || row.name
  const dueDate = parseLocalSheetDate(row.date || row.dueDate)
  const daysUntil = dueDate ? getLocalDaysUntil(dueDate, now) : null
  const status = normalizeStatusFromMap(
    row.status,
    EXAM_STATUS,
    EXAM_STATUS.studying,
    { title: title || 'Untitled exam', sourceType: 'exam' },
    issues,
  )
  const countdown = getCountdownModel({
    daysUntil,
    date: dueDate,
    isCompleted: status.step === 3,
  })

  return makeDeadline({
    sourceType: 'exam',
    row,
    index,
    now,
    title,
    category: [row.course, row.type || 'Exam'].filter(Boolean).join(' / '),
    status,
    statusMax: 3,
    dueDate,
    dueRaw: row.date || row.dueDate,
    countdown,
    metadata: row.location,
    details: buildDetails(row, [
      ['Source type', 'Exam'],
      ['Course/category', [row.course, row.type || 'Exam'].filter(Boolean).join(' / ')],
      ['Date', row.date || row.dueDate],
      ['Location', row.location],
      ['Status', status.label],
      ['Readiness', `${status.step}/3`],
      ['Priority', row.priority],
      ['Topics', row.topics],
      ['Notes', row.notes],
      ['Source sheet/tab', 'Google Sheets Exams'],
    ]),
  })
}

function buildAdminDeadline(row, index, now, issues) {
  const title = row.item || row.title
  const dueDate = parseLocalSheetDate(row.dueDate || row.deadline)
  const daysUntil = dueDate ? getLocalDaysUntil(dueDate, now) : null
  const status = normalizeStatusFromMap(
    row.status,
    FOUR_STEP_STATUS,
    FOUR_STEP_STATUS['in progress'],
    { title: title || 'Untitled admin item', sourceType: 'admin' },
    issues,
  )
  const countdown = getCountdownModel({
    daysUntil,
    date: dueDate,
    isCompleted: status.step === 4,
  })

  return makeDeadline({
    sourceType: 'admin',
    row,
    index,
    now,
    title,
    category: row.area ? `${row.area} / Admin` : 'Admin',
    status,
    statusMax: 4,
    dueDate,
    dueRaw: row.dueDate || row.deadline,
    countdown,
    metadata: row.waitingOn ? `Waiting on ${row.waitingOn}` : '',
    details: buildDetails(row, [
      ['Source type', 'Admin'],
      ['Course/category', row.area || 'Admin'],
      ['Deadline', row.deadline || row.dueDate],
      ['Status', status.label],
      ['Progress', `${status.step}/4`],
      ['Priority', row.priority],
      ['Waiting on', row.waitingOn],
      ['Notes', row.notes],
      ['Source sheet/tab', 'Google Sheets Admin'],
    ]),
  })
}

function getApplicationDate(row, planningState) {
  if (planningState === 'interview_prep') {
    return row.interviewDate || row.date || row.deadline
  }

  if (planningState === 'decision_needed') {
    return row.decisionDate || row.deadline
  }

  if (planningState === 'active_deadline') {
    return row.deadline
  }

  return null
}

function buildApplicationDeadline(row, index, now, issues) {
  const title = [row.company || row.title, row.position].filter(Boolean).join(' - ')
  const status = normalizeStatusFromMap(
    row.status,
    APPLICATION_STATUS,
    APPLICATION_STATUS['in progress'],
    { title: title || 'Untitled application', sourceType: 'application' },
    issues,
  )
  const planningState = status.planningState
  const rawDate = getApplicationDate(row, planningState)
  const dueDate = parseLocalSheetDate(rawDate)
  const daysUntil = dueDate ? getLocalDaysUntil(dueDate, now) : null
  const countdown = getCountdownModel({
    daysUntil,
    date: dueDate,
    isCompleted: planningState === 'completed',
    isWaiting: planningState === 'waiting',
    waitingLabel:
      planningState === 'interview_prep'
        ? 'Interviewing'
        : planningState === 'decision_needed'
          ? 'Decision'
          : 'Waiting',
    noDateLabel:
      planningState === 'interview_prep'
        ? 'Interviewing'
        : planningState === 'decision_needed'
          ? 'Decision'
          : 'No date',
  })

  return makeDeadline({
    sourceType: 'application',
    row,
    index,
    now,
    title,
    category: row.type ? `${row.type} / Application` : 'Application',
    status,
    statusMax: 6,
    dueDate,
    dueRaw: rawDate,
    countdown,
    metadata: row.nextAction || row.location,
    applicationPlanningState: planningState,
    details: buildDetails(row, [
      ['Source type', 'Application'],
      ['Course/category', row.type || 'Application'],
      ['Deadline', row.deadline],
      ['Interview date', row.interviewDate],
      ['Decision date', row.decisionDate],
      ['Status', status.label],
      ['Progress', `${status.step}/6`],
      ['Priority', row.priority],
      ['Next step', row.nextAction],
      ['Notes', row.notes],
      ['Source sheet/tab', 'Google Sheets Applications'],
    ]),
  })
}

function sortDeadlines(left, right) {
  if (left.sortBucket !== right.sortBucket) {
    return left.sortBucket - right.sortBucket
  }

  if ((left.score ?? 0) !== (right.score ?? 0)) {
    return (right.score ?? 0) - (left.score ?? 0)
  }

  if ((left.sortDays ?? 9999) !== (right.sortDays ?? 9999)) {
    return (left.sortDays ?? 9999) - (right.sortDays ?? 9999)
  }

  return left.title.localeCompare(right.title)
}

function buildExcludedItems(counts = {}) {
  return [
    ['topics', counts.topicsExcluded, 'topics_excluded_from_deadlines_view'],
    ['Todoist', counts.todoistExcluded, 'Todoist tasks are excluded from the Sheets deadline tracker.'],
    ['Google Calendar', counts.calendarEventsExcluded, 'Google Calendar events are excluded from the Sheets deadline tracker.'],
    ['Brown Events', counts.brownEventsExcluded, 'Brown Events are excluded from the Sheets deadline tracker.'],
  ]
    .filter(([, count]) => Number(count) > 0)
    .map(([source, count, reason]) => ({
      source,
      title: `${count} ${source} item${Number(count) === 1 ? '' : 's'}`,
      reason,
    }))
}

function makeDiagnostic({
  viewMounted = false,
  sheetsConnected,
  sourceCounts,
  totalDeadlines,
  visibleDeadlines,
  deadlines,
  excludedItems,
  statusMappingIssues,
}) {
  return {
    viewMounted,
    sheetsConnected,
    sourceCounts,
    totalDeadlines,
    visibleDeadlines,
    deadlines: deadlines.map((deadline) => ({
      id: deadline.id,
      title: deadline.title,
      sourceType: deadline.sourceType,
      status: deadline.status || null,
      statusStep: deadline.statusStep,
      statusMax: deadline.statusMax,
      statusLabel: deadline.statusLabel,
      progressPercent: deadline.progressPercent,
      dueDate: deadline.dueDate,
      countdownLabel: deadline.countdownLabel,
      urgency: deadline.urgency,
      priority: deadline.priority || null,
      estimate: deadline.estimate || null,
      score: deadline.score ?? 0,
      scoreBreakdown: deadline.scoreBreakdown ?? {},
      ...(deadline.applicationPlanningState
        ? { applicationPlanningState: deadline.applicationPlanningState }
        : {}),
    })),
    filtersRemoved: true,
    rowLayout: 'title-subtitle-pill-full-width-progress',
    progressRenderMode: 'bar',
    sorting: {
      strategy: 'urgency-priority-time-status-source',
      items: deadlines.map((deadline) => ({
        id: deadline.id,
        title: deadline.title,
        sourceType: deadline.sourceType,
        dueDate: deadline.dueDate,
        urgency: deadline.urgency,
        priority: deadline.priority || null,
        estimate: deadline.estimate || null,
        progressPercent: deadline.progressPercent,
        score: deadline.score ?? 0,
        scoreBreakdown: deadline.scoreBreakdown ?? {},
      })),
    },
    excludedItems,
    statusMappingIssues,
  }
}

export function buildGoogleSheetsDeadlineModel(
  tabs = {},
  status = 'idle',
  now = new Date(),
  options = {},
) {
  const statusMappingIssues = []
  const sourceCounts = {
    assignments: getRows(tabs, 'assignments').length,
    projects: getRows(tabs, 'projects').length,
    exams: getRows(tabs, 'exams').length,
    admin: getRows(tabs, 'admin').length,
    applications: getRows(tabs, 'applications').length,
    topicsExcluded: getRows(tabs, 'topics').length,
    todoistExcluded: Number(options.excludedCounts?.todoistExcluded) || 0,
    calendarEventsExcluded: Number(options.excludedCounts?.calendarEventsExcluded) || 0,
    brownEventsExcluded: Number(options.excludedCounts?.brownEventsExcluded) || 0,
  }
  const builders = [
    ['assignments', buildAssignmentDeadline],
    ['projects', buildProjectDeadline],
    ['exams', buildExamDeadline],
    ['admin', buildAdminDeadline],
    ['applications', buildApplicationDeadline],
  ]
  const deadlines = builders.flatMap(([key, builder]) =>
    getRows(tabs, key)
      .map((row, index) => {
        return builder(row, index, now, statusMappingIssues)
      })
      .filter(Boolean),
  )
  const sortedDeadlines = deadlines.sort(sortDeadlines)
  const visibleDeadlines = sortedDeadlines.filter((deadline) => !deadline.isCompleted)
  const excludedItems = buildExcludedItems(sourceCounts)
  const sheetsConnected = ['live', 'mock'].includes(status) || SHEET_SOURCE_TYPES.some((key) => sourceCounts[key] > 0)
  const warningMessages = Object.entries(options.tabErrors ?? {})
    .filter(([, message]) => Boolean(message))
    .map(([key, message]) => `${key}: ${message}`)

  return {
    status,
    sheetsConnected,
    warningMessages,
    sourceCounts,
    totalDeadlines: sortedDeadlines.length,
    visibleDeadlines: visibleDeadlines.length,
    deadlines: sortedDeadlines,
    visibleItems: visibleDeadlines,
    excludedItems,
    statusMappingIssues,
    diagnostic: makeDiagnostic({
      viewMounted: false,
      sheetsConnected,
      sourceCounts,
      totalDeadlines: sortedDeadlines.length,
      visibleDeadlines: visibleDeadlines.length,
      deadlines: sortedDeadlines,
      excludedItems,
      statusMappingIssues,
    }),
  }
}

export function buildDeadlinesDiagnostic(model, viewMounted = false, visibleItems = null) {
  const items = Array.isArray(visibleItems) ? visibleItems : model.deadlines

  return makeDiagnostic({
    viewMounted,
    sheetsConnected: Boolean(model.sheetsConnected),
    sourceCounts: model.sourceCounts ?? {},
    totalDeadlines: Number(model.totalDeadlines) || 0,
    visibleDeadlines: Array.isArray(visibleItems) ? visibleItems.length : Number(model.visibleDeadlines) || 0,
    deadlines: items,
    excludedItems: model.excludedItems ?? [],
    statusMappingIssues: model.statusMappingIssues ?? [],
  })
}
