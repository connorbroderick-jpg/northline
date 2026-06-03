import { getGoogleAccessToken } from './googleAuth.js'

const GOOGLE_SHEETS_VALUES_URL = 'https://sheets.googleapis.com/v4/spreadsheets'
const GOOGLE_SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly'

const SHEET_DEFINITIONS = [
  {
    key: 'assignments',
    tabName: 'Assignments',
    range: 'Assignments!A:I',
    columns: [
      'assignment',
      'status',
      'dueDate',
      'timeLeft',
      'course',
      'priority',
      'type',
      'estimatedTimeCommitment',
      'notes',
    ],
  },
  {
    key: 'topics',
    tabName: 'Topics',
    range: 'Topics!A:I',
    columns: [
      'topic',
      'level',
      'course',
      'learnedDate',
      'reviewDate',
      'timeLeft',
      'priority',
      'obsidian',
      'notes',
    ],
  },
  {
    key: 'projects',
    tabName: 'Projects',
    range: 'Projects!A:I',
    columns: [
      'project',
      'category',
      'status',
      'priority',
      'hoursPerWeek',
      'deadline',
      'lastWork',
      'nextStep',
      'notes',
    ],
  },
  {
    key: 'applications',
    tabName: 'Applications',
    range: 'Applications!A:I',
    columns: [
      'company',
      'position',
      'location',
      'wage',
      'type',
      'deadline',
      'status',
      'nextAction',
      'notes',
    ],
  },
  {
    key: 'admin',
    tabName: 'Admin',
    range: 'Admin!A:H',
    columns: ['item', 'area', 'deadline', 'status', 'priority', 'waitingOn', 'link', 'notes'],
  },
  {
    key: 'settings',
    tabName: 'Settings',
    range: 'Settings!A:C',
    columns: ['setting', 'value', 'notes'],
  },
]

const OPTIONAL_SHEET_DEFINITIONS = [
  {
    key: 'exams',
    tabName: 'Exams',
    range: 'Exams!A:I',
    columns: [
      'title',
      'course',
      'type',
      'date',
      'location',
      'status',
      'priority',
      'topics',
      'notes',
    ],
  },
]

const ALL_SHEET_DEFINITIONS = [...SHEET_DEFINITIONS, ...OPTIONAL_SHEET_DEFINITIONS]

const COLUMN_ALIASES = {
  admin: ['admin', 'item'],
  application: ['application', 'company'],
  assignment: ['assignment'],
  category: ['category'],
  company: ['company'],
  course: ['course'],
  deadline: ['deadline'],
  dueDate: ['due date', 'due'],
  estimatedTimeCommitment: ['estimated time commitment', 'estimated time', 'time commitment'],
  hoursPerWeek: ['hours', 'hours per week', 'hours/week', 'hr per week', 'minimum hours', 'weekly minimum'],
  item: ['item'],
  lastWork: ['last work', 'last worked'],
  learnedDate: ['learned date'],
  level: ['level', 'understanding level', 'level understanding level'],
  link: ['link', 'url', 'source link'],
  location: ['location'],
  nextAction: ['next action', 'next-action', 'follow up', 'follow-up'],
  nextStep: ['next step'],
  notes: ['notes', 'note'],
  obsidian: ['obsidian'],
  position: ['position', 'role'],
  priority: ['priority'],
  project: ['project'],
  reviewDate: ['review date'],
  setting: ['setting'],
  status: ['status'],
  timeLeft: ['time left', 'time left to review', 'time left review'],
  title: ['title'],
  topic: ['topic'],
  topics: ['topics'],
  type: ['type'],
  value: ['value'],
  waitingOn: ['waiting on', 'waiting-on', 'blocked by', 'blocker'],
  wage: ['wage', 'pay'],
}

const CHECKBOX_TRUE_VALUES = new Set(['1', 'checked', 'true', 'x', 'yes'])

function normalizeCell(value) {
  if (value === undefined || value === null) {
    return ''
  }

  return String(value).trim()
}

function hasMeaningfulRowCell(value) {
  if (value === false) {
    return false
  }

  return Boolean(normalizeCell(value))
}

function normalizeHeader(value) {
  return normalizeCell(value)
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeTabName(value) {
  return normalizeCell(value).toLowerCase().replace(/\s+/g, ' ')
}

function normalizeCheckbox(value) {
  if (value === true) {
    return true
  }

  if (value === false) {
    return false
  }

  return CHECKBOX_TRUE_VALUES.has(normalizeCell(value).toLowerCase())
}

function normalizePriority(value) {
  const normalizedValue = normalizeCell(value)
  const numericPriority = Number(normalizedValue)

  if (!Number.isNaN(numericPriority) && numericPriority > 0) {
    return numericPriority
  }

  const loweredValue = normalizedValue.toLowerCase()

  if (['urgent', 'critical', 'high'].includes(loweredValue)) {
    return 3
  }

  if (['medium', 'normal'].includes(loweredValue)) {
    return 2
  }

  if (['low'].includes(loweredValue)) {
    return 1
  }

  return null
}

function buildHeaderIndexByColumn(headerRow, definition) {
  if (!Array.isArray(headerRow) || headerRow.length === 0) {
    return null
  }

  const normalizedHeaders = headerRow.map(normalizeHeader)
  const indexByColumn = new Map()

  for (const columnName of definition.columns) {
    const aliases = (COLUMN_ALIASES[columnName] ?? [columnName]).map(normalizeHeader)
    const columnIndex = normalizedHeaders.findIndex((header) => aliases.includes(header))

    if (columnIndex >= 0) {
      indexByColumn.set(columnName, columnIndex)
    }
  }

  return indexByColumn.size >= 2 ? indexByColumn : null
}

function getRowValue(row, columnName, fallbackIndex, headerIndexByColumn) {
  const headerIndex = headerIndexByColumn?.get(columnName)

  return row[headerIndex ?? fallbackIndex]
}

function normalizeRow(row, definition, rowIndex, headerIndexByColumn = null) {
  const priorityColumnIndex = definition.columns.findIndex((columnName) =>
    columnName.toLowerCase().includes('priority'),
  )
  const priorityValue = getRowValue(row, 'priority', priorityColumnIndex, headerIndexByColumn)

  return definition.columns.reduce(
    (normalizedRow, columnName, columnIndex) => {
      const value = getRowValue(row, columnName, columnIndex, headerIndexByColumn)
      normalizedRow[columnName] =
        columnName === 'obsidian' ? normalizeCheckbox(value) : normalizeCell(value)
      return normalizedRow
    },
    {
      id: `${definition.key}-${rowIndex + 2}`,
      rowNumber: rowIndex + 2,
      priorityValue: normalizePriority(priorityValue),
    },
  )
}

function normalizeValueRange(valueRange, definition) {
  const rows = Array.isArray(valueRange?.values) ? valueRange.values : []
  const headerIndexByColumn = buildHeaderIndexByColumn(rows[0], definition)
  const dataRows = rows.slice(1).filter((row) => row.some(hasMeaningfulRowCell))

  return dataRows.map((row, rowIndex) =>
    normalizeRow(row, definition, rowIndex, headerIndexByColumn),
  )
}

function getValueRangeDiagnostics(valueRange) {
  const rows = Array.isArray(valueRange?.values) ? valueRange.values : []

  return {
    rawRowCount: rows.length,
    rawDataRowCount: rows.slice(1).filter((row) => row.some(hasMeaningfulRowCell)).length,
  }
}

function buildEmptyTabs() {
  return ALL_SHEET_DEFINITIONS.reduce((tabs, definition) => {
    tabs[definition.key] = []
    return tabs
  }, {})
}

function buildMockSheetsTabs() {
  return {
    ...buildEmptyTabs(),
    assignments: [
      {
        id: 'mock-assignment-1',
        rowNumber: 2,
        assignment: 'Data structures problem set',
        status: 'In progress',
        dueDate: '2026-04-29',
        timeLeft: '1 day',
        course: 'CSCI 0200',
        priority: 'High',
        priorityValue: 3,
        type: 'Homework',
        estimatedTimeCommitment: '2 hours',
        notes: 'Needs one focused pass before submission.',
      },
      {
        id: 'mock-assignment-2',
        rowNumber: 3,
        assignment: 'History reading response',
        status: 'Not started',
        dueDate: '2026-05-03',
        timeLeft: '5 days',
        course: 'HIST 0150',
        priority: 'Medium',
        priorityValue: 2,
        type: 'Writing',
        estimatedTimeCommitment: '45 min',
        notes: 'Small enough to batch after the main block.',
      },
    ],
    topics: [
      {
        id: 'mock-topic-1',
        rowNumber: 2,
        topic: 'Recursion proofs',
        level: 'Shaky',
        course: 'CSCI 0200',
        learnedDate: '2026-04-22',
        reviewDate: '2026-04-28',
        timeLeft: 'Today',
        priority: 'High',
        priorityValue: 3,
        obsidian: false,
        notes: 'Review before the problem set gets harder.',
      },
    ],
    projects: [
      {
        id: 'mock-project-1',
        rowNumber: 2,
        project: 'Signal Dashboard',
        category: 'Product',
        status: 'Active',
        priority: 'High',
        priorityValue: 3,
        hoursPerWeek: '6',
        deadline: '2026-05-02',
        lastWork: '2026-04-24',
        nextStep: 'Connect Google Sheets read-only suggestions',
        notes: 'Integration should produce decision cards, not raw rows.',
      },
    ],
    applications: [
      {
        id: 'mock-application-1',
        rowNumber: 2,
        company: 'Campus Lab',
        position: 'Research assistant',
        location: 'Providence, RI',
        wage: '$18/hr',
        type: 'Part-time',
        deadline: '2026-05-05',
        status: 'Drafting',
        nextAction: 'Send resume draft to lab coordinator',
        notes: 'Needs resume polish before sending.',
      },
    ],
    admin: [
      {
        id: 'mock-admin-1',
        rowNumber: 2,
        item: 'Upload onboarding document',
        area: 'Brown',
        deadline: '2026-04-30',
        status: 'Open',
        priority: 'High',
        priorityValue: 3,
        waitingOn: 'Registrar',
        link: 'https://brown.edu/',
        notes: 'Quick but time-sensitive.',
      },
    ],
    settings: [
      {
        id: 'mock-setting-1',
        rowNumber: 2,
        setting: 'Weekly project hours',
        value: '6',
        notes: 'Used as pacing context later.',
      },
      {
        id: 'mock-setting-2',
        rowNumber: 3,
        setting: 'Lunch halls',
        value: 'Ratty, Andrews',
        notes: '',
      },
      {
        id: 'mock-setting-3',
        rowNumber: 4,
        setting: 'Dining halls',
        value: 'V-Dub, Jo\'s',
        notes: '',
      },
      {
        id: 'mock-setting-4',
        rowNumber: 5,
        setting: 'Workout split',
        value: 'Upper / lower',
        notes: '',
      },
    ],
    exams: [
      {
        id: 'mock-exam-1',
        rowNumber: 2,
        title: 'Data Structures Quiz',
        course: 'CSCI 0200',
        type: 'quiz',
        date: '2026-05-01',
        location: 'in-person',
        status: 'studying',
        priority: 'High',
        priorityValue: 3,
        topics: 'Trees, heaps',
        notes: 'Review practice problems.',
      },
    ],
  }
}

function isMockSourceFallbackEnabled() {
  return ['1', 'true', 'yes', 'on'].includes(
    String(process.env.ENABLE_MOCK_SOURCE_FALLBACKS ?? '').toLowerCase(),
  )
}

async function fetchSpreadsheetTabNames(spreadsheetId, accessToken) {
  const url = new URL(`${GOOGLE_SHEETS_VALUES_URL}/${spreadsheetId}`)
  url.searchParams.set('fields', 'sheets.properties.title')

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  })

  if (!response.ok) {
    throw new Error(`Google Sheets metadata request failed with ${response.status}`)
  }

  const payload = await response.json()

  return new Set(
    (Array.isArray(payload.sheets) ? payload.sheets : [])
      .map((sheet) => normalizeTabName(sheet?.properties?.title))
      .filter(Boolean),
  )
}

async function fetchValueRanges(spreadsheetId, accessToken, definitions, options = {}) {
  const url = new URL(`${GOOGLE_SHEETS_VALUES_URL}/${spreadsheetId}/values:batchGet`)

  for (const definition of definitions) {
    url.searchParams.append('ranges', definition.range)
  }

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  })

  if (!response.ok) {
    throw new Error(`Google Sheets request failed with ${response.status}`)
  }

  const payload = await response.json()
  const valueRanges = Array.isArray(payload.valueRanges) ? payload.valueRanges : []

  const diagnostics = {}
  const tabs = definitions.reduce((normalizedTabs, definition, index) => {
    const valueRange = valueRanges[index]
    normalizedTabs[definition.key] = normalizeValueRange(valueRange, definition)
    diagnostics[definition.key] = getValueRangeDiagnostics(valueRange)
    return normalizedTabs
  }, {})

  return options.includeDiagnostics ? { tabs, diagnostics } : tabs
}

async function fetchLiveSheetsTabs(spreadsheetId, accessToken) {
  const tabNames = await fetchSpreadsheetTabNames(spreadsheetId, accessToken)
  const tabs = {
    ...buildEmptyTabs(),
    ...(await fetchValueRanges(spreadsheetId, accessToken, SHEET_DEFINITIONS)),
  }
  const tabErrors = {}
  const availableOptionalDefinitions = OPTIONAL_SHEET_DEFINITIONS.filter((definition) =>
    tabNames.has(normalizeTabName(definition.tabName)),
  )

  for (const definition of availableOptionalDefinitions) {
    try {
      const { tabs: optionalTabs, diagnostics } = await fetchValueRanges(
        spreadsheetId,
        accessToken,
        [definition],
        { includeDiagnostics: true },
      )
      tabs[definition.key] = optionalTabs[definition.key] ?? []
      if (
        definition.key === 'exams' &&
        diagnostics?.[definition.key]?.rawDataRowCount > 0 &&
        !tabs[definition.key].length
      ) {
        tabErrors[definition.key] = `${definition.tabName} tab returned rows, but no exam rows could be parsed.`
      }
    } catch (error) {
      tabs[definition.key] = []
      tabErrors[definition.key] =
        error instanceof Error ? error.message : `Unable to load ${definition.tabName}.`
    }
  }

  return { tabs, tabErrors }
}

export async function getGoogleSheetsSnapshot() {
  const spreadsheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID

  if (!spreadsheetId) {
    if (isMockSourceFallbackEnabled()) {
      return {
        mode: 'mock',
        tabs: buildMockSheetsTabs(),
        syncedAt: new Date().toISOString(),
        message: 'GOOGLE_SHEETS_SPREADSHEET_ID is not configured; explicit mock source fallback is enabled',
      }
    }

    return {
      mode: 'not_connected',
      tabs: {},
      syncedAt: new Date().toISOString(),
      message: 'GOOGLE_SHEETS_SPREADSHEET_ID is not configured',
    }
  }

  try {
    const accessToken = await getGoogleAccessToken(GOOGLE_SHEETS_SCOPE)
    const { tabs, tabErrors } = await fetchLiveSheetsTabs(spreadsheetId, accessToken)

    return {
      mode: 'live',
      tabs,
      tabErrors,
      syncedAt: new Date().toISOString(),
    }
  } catch (error) {
    if (isMockSourceFallbackEnabled()) {
      return {
        mode: 'mock',
        tabs: buildMockSheetsTabs(),
        syncedAt: new Date().toISOString(),
        message:
          error instanceof Error
            ? `${error.message}. Explicit mock source fallback is enabled.`
            : 'Unable to load Google Sheets. Explicit mock source fallback is enabled.',
      }
    }

    return {
      mode: isMissingGoogleCredentialsError(error) ? 'not_connected' : 'error',
      tabs: {},
      syncedAt: new Date().toISOString(),
      message:
        error instanceof Error
          ? error.message
          : 'Unable to load Google Sheets.',
    }
  }
}

function isMissingGoogleCredentialsError(error) {
  if (!(error instanceof Error)) {
    return false
  }

  return (
    error.message.includes('GOOGLE_SERVICE_ACCOUNT_KEY_PATH is not configured') ||
    error.message.includes('missing client_email or private_key') ||
    error.message.includes('ENOENT')
  )
}
