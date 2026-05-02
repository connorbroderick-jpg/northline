const TODOIST_API_BASE_URL = 'https://api.todoist.com/api/v1'
const DAY_IN_MS = 24 * 60 * 60 * 1000

function getDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function inferDueDate(task) {
  return (
    task.due?.datetime ??
    task.due?.date ??
    task.dueDate ??
    task.due_date ??
    null
  )
}

function parseTodoistDate(value) {
  if (!value) {
    return null
  }

  const normalizedValue = String(value).trim()
  const dateOnlyMatch = normalizedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const parsedDate = dateOnlyMatch
    ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
    : new Date(normalizedValue)

  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate
}

function inferAgeDays(task) {
  const createdAt = task.created_at ?? task.createdAt ?? task.added_at ?? task.addedAt ?? null

  if (!createdAt) {
    return null
  }

  const createdTime = new Date(createdAt).getTime()

  if (Number.isNaN(createdTime)) {
    return null
  }

  return Math.max(0, Math.floor((Date.now() - createdTime) / DAY_IN_MS))
}

function inferIsOverdue(dueDate) {
  if (!dueDate) {
    return false
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return dueDate < getDateKey()
  }

  const dueTime = new Date(dueDate).getTime()

  if (Number.isNaN(dueTime)) {
    return false
  }

  return dueTime < Date.now()
}

function normalizeLabelName(label, labelNameById = new Map()) {
  if (label === undefined || label === null) {
    return ''
  }

  if (typeof label === 'object') {
    const labelName = label.name ?? label.title

    if (labelName) {
      return String(labelName).trim()
    }

    if (label.id) {
      return labelNameById.get(String(label.id)) ?? String(label.id)
    }

    return ''
  }

  const labelKey = String(label).trim()
  return labelNameById.get(labelKey) ?? labelKey
}

function normalizeLabels(value, labelNameById = new Map()) {
  if (Array.isArray(value)) {
    return value.map((label) => normalizeLabelName(label, labelNameById)).filter(Boolean)
  }

  if (typeof value === 'string') {
    return value
      .split(/[,;]/)
      .map((label) => normalizeLabelName(label, labelNameById))
      .filter(Boolean)
  }

  return []
}

function normalizeTask(task, projectNameById, labelNameById = new Map()) {
  const projectId = task.project_id ?? task.projectId ?? null
  const dueDate = inferDueDate(task)
  const normalizedProjectId = projectId ? String(projectId) : null

  return {
    id: String(task.id),
    content: task.content ?? 'Untitled task',
    description: task.description ?? '',
    projectId: normalizedProjectId,
    projectName: normalizedProjectId ? projectNameById.get(normalizedProjectId) ?? null : null,
    priority: Number(task.priority ?? 1),
    dueDate,
    isOverdue: inferIsOverdue(dueDate),
    ageDays: inferAgeDays(task),
    url: task.url ?? null,
    labels: normalizeLabels(
      task.labels ?? task.label_names ?? task.labelNames ?? task.label_ids ?? task.labelIds,
      labelNameById,
    ),
  }
}

function sortTasks(tasks) {
  return [...tasks].sort((left, right) => {
    if (left.isOverdue !== right.isOverdue) {
      return Number(right.isOverdue) - Number(left.isOverdue)
    }

    if (right.priority !== left.priority) {
      return right.priority - left.priority
    }

    if ((right.ageDays ?? -1) !== (left.ageDays ?? -1)) {
      return (right.ageDays ?? -1) - (left.ageDays ?? -1)
    }

    if (left.dueDate && right.dueDate) {
      return (parseTodoistDate(left.dueDate)?.getTime() ?? Infinity) -
        (parseTodoistDate(right.dueDate)?.getTime() ?? Infinity)
    }

    if (left.dueDate) {
      return -1
    }

    if (right.dueDate) {
      return 1
    }

    return left.content.localeCompare(right.content)
  })
}

function unwrapCollection(payload) {
  if (Array.isArray(payload)) {
    return payload
  }

  if (Array.isArray(payload?.results)) {
    return payload.results
  }

  return []
}

async function fetchTodoistCollection(path, token) {
  const response = await fetch(`${TODOIST_API_BASE_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!response.ok) {
    throw new Error(`Todoist request failed with ${response.status}`)
  }

  return unwrapCollection(await response.json())
}

async function fetchTodoistLabels(token) {
  try {
    return await fetchTodoistCollection('/labels?limit=100', token)
  } catch {
    return []
  }
}

function buildMockTodoistTasks() {
  const projectNameById = new Map([
    ['proj-signal', 'Signal Dashboard'],
    ['proj-admin', 'Admin'],
    ['proj-school', 'School'],
  ])

  const mockTasks = [
    {
      id: 'mock-todoist-overdue',
      content: 'Reply to advisor onboarding email',
      description: 'Confirm the requested onboarding documents and next steps.',
      project_id: 'proj-admin',
      priority: 4,
      due: { date: '2026-04-26' },
      created_at: '2026-04-20T15:30:00.000Z',
      url: 'https://todoist.com/showTask?id=mock-todoist-overdue',
    },
    {
      id: 'mock-todoist-priority',
      content: 'Outline the next Signal dashboard polish pass',
      description: 'Decide which visual and interaction fixes should land in the next demo.',
      project_id: 'proj-signal',
      priority: 4,
      due: { date: '2026-04-28' },
      created_at: '2026-04-24T17:45:00.000Z',
      url: 'https://todoist.com/showTask?id=mock-todoist-priority',
      labels: ['waiting'],
    },
    {
      id: 'mock-todoist-stale',
      content: 'Review class notes and extract one reusable study guide',
      description: 'Convert the loose note pile into one compact review asset.',
      project_id: 'proj-school',
      priority: 2,
      due: null,
      created_at: '2026-04-12T13:00:00.000Z',
      url: 'https://todoist.com/showTask?id=mock-todoist-stale',
    },
  ]

  return sortTasks(mockTasks.map((task) => normalizeTask(task, projectNameById)))
}

function isMockSourceFallbackEnabled() {
  return ['1', 'true', 'yes', 'on'].includes(
    String(process.env.ENABLE_MOCK_SOURCE_FALLBACKS ?? '').toLowerCase(),
  )
}

async function fetchLiveTodoistTasks(token) {
  const [taskPayload, projectPayload, labelPayload] = await Promise.all([
    fetchTodoistCollection('/tasks?limit=100', token),
    fetchTodoistCollection('/projects?limit=100', token),
    fetchTodoistLabels(token),
  ])

  const projectNameById = new Map(
    projectPayload.map((project) => [String(project.id), project.name ?? 'Project']),
  )
  const labelNameById = new Map(
    labelPayload.map((label) => [String(label.id), label.name ?? String(label.id)]),
  )

  return sortTasks(taskPayload.map((task) => normalizeTask(task, projectNameById, labelNameById)))
}

export async function getTodoistTasksSnapshot() {
  const token = process.env.TODOIST_API_TOKEN

  if (!token) {
    if (isMockSourceFallbackEnabled()) {
      return {
        mode: 'mock',
        tasks: buildMockTodoistTasks(),
        syncedAt: new Date().toISOString(),
        message: 'TODOIST_API_TOKEN is not configured; explicit mock source fallback is enabled',
      }
    }

    return {
      mode: 'not_connected',
      tasks: [],
      syncedAt: new Date().toISOString(),
      message: 'TODOIST_API_TOKEN is not configured',
    }
  }

  const tasks = await fetchLiveTodoistTasks(token)

  return {
    mode: 'live',
    tasks,
    syncedAt: new Date().toISOString(),
  }
}
