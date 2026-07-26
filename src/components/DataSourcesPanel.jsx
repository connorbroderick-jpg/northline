import { createElement, useEffect, useState } from 'react'
import {
  commonIconMap,
  getDataSourceIcon,
  getSourceStatusIcon,
} from '../utils/iconMap.js'
import { BACKGROUND_MODE_OPTIONS } from '../utils/backgroundPreferences.js'
import { DEFAULT_AI_CONTEXT_TEXT } from '../utils/aiContextMemory.js'

const SOURCE_ORDER = [
  'Local backend',
  'OpenAI',
  'Todoist',
  'Google Sheets',
  'Google Calendar',
  'Brown Events',
  'Dining Menus',
  'Weather',
  'Focus',
  'WHOOP',
]

const DEVELOPER_DIAGNOSTIC_WINDOWS = [
  ['AI planning telemetry', '__NORTHLINE_AI_PLANNING_TELEMETRY__'],
  ['AI model routing', '__NORTHLINE_AI_MODEL_ROUTING_DIAGNOSTIC__'],
  ['AI refresh health', '__NORTHLINE_AI_STABILITY_DIAGNOSTIC__'],
  ['AI card selection', '__NORTHLINE_AI_CARD_SELECTION_DIAGNOSTIC__'],
  ['Source refresh', '__NORTHLINE_SOURCE_REFRESH_DIAGNOSTIC__'],
  ['AI memory', '__NORTHLINE_AI_MEMORY_DIAGNOSTIC__'],
  ['AI question', '__NORTHLINE_AI_QUESTION_DIAGNOSTIC__'],
  ['Look Ahead text', '__NORTHLINE_LOOKAHEAD_TEXT_DIAGNOSTIC__'],
  ['Grouped cards', '__NORTHLINE_GROUPED_CARD_DIAGNOSTIC__'],
  ['Schedule validation', '__NORTHLINE_SCHEDULE_VALIDATION_DIAGNOSTIC__'],
  ['Desktop backend', '__NORTHLINE_DESKTOP_DIAGNOSTIC__'],
  ['Snooze state', '__NORTHLINE_CARD_ACTION_DIAGNOSTIC__'],
  ['Deadline tracker', '__NORTHLINE_DEADLINE_DIAGNOSTIC__'],
]

function getStatusClasses(status) {
  if (status === 'error') {
    return 'border-rose-300/25 bg-rose-300/10 text-[color:var(--text-primary)]'
  }

  if (status === 'backend_ready') {
    return 'border-sky-300/20 bg-sky-300/10 text-[color:var(--text-primary)]'
  }

  if (status === 'unavailable') {
    return 'border-amber-300/25 bg-amber-300/10 text-[color:var(--text-primary)]'
  }

  if (status === 'live') {
    return 'border-emerald-300/25 bg-emerald-300/10 text-[color:var(--text-primary)]'
  }

  if (status === 'loading') {
    return 'border-sky-300/25 bg-sky-300/10 text-[color:var(--text-primary)]'
  }

  if (status === 'mock') {
    return 'border-sky-300/25 bg-sky-300/12 text-[color:var(--text-primary)]'
  }

  if (status === 'future') {
    return 'border-amber-300/25 bg-amber-300/10 text-[color:var(--text-primary)]'
  }

  return 'border-white/10 bg-white/6 text-[color:var(--text-muted)]'
}

function getPanelStatusLabel(status) {
  if (status === 'live') {
    return 'Live'
  }

  if (status === 'error') {
    return 'Error'
  }

  if (status === 'unavailable') {
    return 'Unavailable'
  }

  if (status === 'backend_ready') {
    return 'Backend ready'
  }

  if (status === 'loading') {
    return 'Loading'
  }

  if (status === 'mock') {
    return 'AI fallback'
  }

  return 'Not connected'
}

function formatSyncLabel(lastSynced) {
  if (!lastSynced) {
    return 'Not connected'
  }

  const date = new Date(lastSynced)

  if (Number.isNaN(date.getTime())) {
    return String(lastSynced)
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function formatMetricValue(value) {
  if (value === null || value === undefined || value === '') {
    return 'None'
  }

  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }

  return String(value)
}

function sortSources(sources) {
  return [...sources].sort((left, right) => {
    const leftIndex = SOURCE_ORDER.indexOf(left.name)
    const rightIndex = SOURCE_ORDER.indexOf(right.name)
    const safeLeftIndex = leftIndex === -1 ? SOURCE_ORDER.length : leftIndex
    const safeRightIndex = rightIndex === -1 ? SOURCE_ORDER.length : rightIndex

    if (safeLeftIndex !== safeRightIndex) {
      return safeLeftIndex - safeRightIndex
    }

    return left.name.localeCompare(right.name)
  })
}

function buildBackendSource(backendStatus) {
  const status =
    backendStatus.status === 'connected'
      ? 'live'
      : backendStatus.status === 'checking'
        ? 'loading'
        : 'error'

  return {
    name: 'Local backend',
    status,
    statusLabel: backendStatus.label || getPanelStatusLabel(status),
    lastSynced: backendStatus.health?.checkedAt ?? backendStatus.health?.timestamp ?? null,
    lastSyncedLabel: backendStatus.status === 'connected' ? 'Connected now' : null,
    usedForSuggestions: backendStatus.status === 'connected',
    role: 'API bridge',
    description:
      backendStatus.status === 'connected'
        ? 'Local source snapshot routes and backend-only AI calls are reachable.'
        : backendStatus.error || 'The local backend is not reachable.',
    metrics: [
      { label: 'Health check', value: backendStatus.label || getPanelStatusLabel(status) },
      { label: 'Source snapshots', value: backendStatus.status === 'connected' },
      { label: 'AI proxy', value: backendStatus.status === 'connected' },
    ],
  }
}

function SourceMetric({ label, value }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/6 px-3 py-2">
      <p className="text-[11px] uppercase tracking-[0.18em]">{label}</p>
      <p className="mt-1 break-words text-[color:var(--text-primary)]">
        {formatMetricValue(value)}
      </p>
    </div>
  )
}

function SourceRow({ onConnectWhoop, onDisconnectWhoop, onResetAiUsage, showMetrics = false, source }) {
  const SourceIcon = getDataSourceIcon(source.name)
  const StatusIcon = getSourceStatusIcon(source.status)
  const displayName = source.displayName ?? source.name
  const statusLabel = source.statusLabel ?? getPanelStatusLabel(source.status)
  const metrics = [
    {
      label: 'Last synced',
      value: source.lastSyncedLabel ?? formatSyncLabel(source.lastSynced),
    },
    {
      label: 'Used for suggestions',
      value: source.usedForSuggestions,
    },
    {
      label: 'Source role',
      value: source.role,
    },
    ...(source.metrics ?? []),
  ]
  const showResetAiUsage = source.name === 'OpenAI' && typeof onResetAiUsage === 'function'
  const showWhoopConnect =
    source.name === 'WHOOP' &&
    source.whoopConfigured &&
    source.status !== 'live' &&
    !source.whoopConnected &&
    typeof onConnectWhoop === 'function'
  const showWhoopDisconnect =
    source.name === 'WHOOP' &&
    source.whoopConfigured &&
    source.whoopConnected &&
    typeof onDisconnectWhoop === 'function'

  return (
    <article className="rounded-[22px] border border-white/10 bg-black/10 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {createElement(SourceIcon, {
              className: 'h-[18px] w-[18px] shrink-0 text-[color:var(--icon-primary)]',
              strokeWidth: 1.8,
            })}
            <h3 className="text-base font-semibold text-[color:var(--text-primary)]">
              {displayName}
            </h3>
          </div>
          <p className="mt-2 max-w-md text-sm leading-6 text-[color:var(--text-muted)]">
            {source.description}
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs uppercase tracking-[0.18em] ${getStatusClasses(source.status)}`}
        >
          {createElement(StatusIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
          {statusLabel}
        </span>
      </div>

      {showMetrics ? (
        <div className="mt-4 grid gap-2 text-sm text-[color:var(--text-soft)] sm:grid-cols-2">
          {metrics.map((metric) => (
            <SourceMetric
              key={`${source.name}-${metric.label}`}
              label={metric.label}
              value={metric.value}
            />
          ))}
        </div>
      ) : null}

      {showResetAiUsage || showWhoopConnect || showWhoopDisconnect ? (
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {showWhoopConnect ? (
            <button
              type="button"
              className="rounded-full border border-white/10 px-3 py-2 text-xs uppercase tracking-[0.18em] text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
              onClick={onConnectWhoop}
            >
              Connect WHOOP
            </button>
          ) : null}

          {showWhoopDisconnect ? (
            <button
              type="button"
              className="rounded-full border border-white/10 px-3 py-2 text-xs uppercase tracking-[0.18em] text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
              onClick={onDisconnectWhoop}
            >
              Disconnect WHOOP
            </button>
          ) : null}

          {showResetAiUsage ? (
            <button
              type="button"
              className="rounded-full border border-white/10 px-3 py-2 text-xs uppercase tracking-[0.18em] text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
              onClick={onResetAiUsage}
            >
              Reset AI telemetry/debug counters
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

function SettingsGroup({ children, description = '', title }) {
  return (
    <section className="space-y-3">
      <div className="px-1">
        <h3 className="text-sm font-semibold uppercase tracking-[0.2em] text-[color:var(--text-soft)]">
          {title}
        </h3>
        {description ? (
          <p className="mt-1 text-sm leading-6 text-[color:var(--text-muted)]">
            {description}
          </p>
        ) : null}
      </div>
      {children}
    </section>
  )
}

function AiContextMemorySection({
  memory,
  onContextReset,
  onContextSave,
  onPreferenceChange,
}) {
  const [draftContext, setDraftContext] = useState(memory?.contextText || DEFAULT_AI_CONTEXT_TEXT)

  if (!memory || typeof onContextSave !== 'function') {
    return null
  }

  const savedContext = memory.contextText || DEFAULT_AI_CONTEXT_TEXT
  const hasUnsavedChanges = draftContext !== savedContext
  const updatedAt = memory.updatedAt ? formatSyncLabel(memory.updatedAt) : 'Not saved yet'
  const updatedBy = memory.updatedBy ? String(memory.updatedBy).toUpperCase() : 'SYSTEM'

  return (
    <section className="rounded-[22px] border border-white/10 bg-black/10 p-4">
      <div>
        <h3 className="text-base font-semibold text-[color:var(--text-primary)]">
          AI Context &amp; Memory
        </h3>
        <p className="mt-1 text-sm leading-6 text-[color:var(--text-muted)]">
          Soft planning context stored locally.
        </p>
      </div>

      <label className="mt-4 block text-sm text-[color:var(--text-muted)]">
        <span className="mb-2 block text-xs uppercase tracking-[0.18em] text-[color:var(--text-soft)]">
          Editable context
        </span>
        <textarea
          className="min-h-44 w-full resize-y rounded-2xl border border-white/10 bg-white/6 px-3 py-2 text-sm leading-6 text-[color:var(--text-primary)] outline-none transition duration-200 placeholder:text-[color:var(--text-soft)] focus:border-white/22"
          value={draftContext}
          onChange={(event) => setDraftContext(event.target.value)}
          placeholder={DEFAULT_AI_CONTEXT_TEXT}
        />
      </label>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="rounded-full border border-white/10 bg-white/8 px-3 py-2 text-xs font-medium text-[color:var(--text-primary)] transition duration-200 hover:border-white/20 disabled:cursor-not-allowed disabled:opacity-45"
          onClick={() => onContextSave(draftContext)}
          disabled={!hasUnsavedChanges}
        >
          Save context
        </button>
        <button
          type="button"
          className="rounded-full border border-white/10 px-3 py-2 text-xs text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
          onClick={() => {
            setDraftContext(DEFAULT_AI_CONTEXT_TEXT)
            onContextReset?.()
          }}
        >
          Reset to default
        </button>
        <span className="text-xs text-[color:var(--text-soft)]">
          Last updated: {updatedAt} / {updatedBy}
        </span>
      </div>

      <div className="mt-4 grid gap-2 text-sm text-[color:var(--text-soft)]">
        <label className="flex min-h-11 items-start gap-3 rounded-2xl border border-white/10 bg-white/6 px-3 py-2 text-[color:var(--text-muted)]">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-[color:var(--icon-primary)]"
            checked={memory.allowAiQuestions !== false}
            onChange={(event) => onPreferenceChange?.({ allowAiQuestions: event.target.checked })}
          />
          <span>Allow AI questions</span>
        </label>
        <label className="flex min-h-11 items-start gap-3 rounded-2xl border border-white/10 bg-white/6 px-3 py-2 text-[color:var(--text-muted)]">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-[color:var(--icon-primary)]"
            checked={memory.allowAiSuggestedMemory !== false}
            onChange={(event) => onPreferenceChange?.({ allowAiSuggestedMemory: event.target.checked })}
          />
          <span>Allow AI-suggested memory</span>
        </label>
      </div>
    </section>
  )
}

function DeveloperDiagnosticsSection({
  aiPlanningTelemetry,
  devShowAiRefreshHealth,
  onConnectWhoop,
  onDevShowAiRefreshHealthChange,
  onDisconnectWhoop,
  onResetAiUsage,
  panelSources,
}) {
  const copyDiagnosticJson = (key) => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined' || !navigator.clipboard) {
      return
    }

    const value = window[key]
    navigator.clipboard.writeText(JSON.stringify(value ?? null, null, 2)).catch(() => {})
  }
  const routing = aiPlanningTelemetry?.modelRouting
  const routeRows = routing
    ? [
        [
          'Planning',
          routing.planning?.model,
          routing.planning?.reasoningLevel,
        ],
        [
          'Card insights',
          routing.cardInsight?.model,
          routing.cardInsight?.reasoningLevel,
        ],
        [
          'Ask / questions',
          routing.ask?.model,
          routing.ask?.reasoningLevel,
        ],
      ]
    : []

  return (
    <details className="rounded-[22px] border border-white/10 bg-black/10 p-4">
      <summary className="cursor-pointer text-sm font-semibold text-[color:var(--text-primary)]">
        Developer / Diagnostics
      </summary>
      <p className="mt-2 text-sm leading-6 text-[color:var(--text-muted)]">
        Technical source metrics and developer-only refresh controls.
      </p>

      {routeRows.length ? (
        <div className="mt-4 grid gap-2 text-sm">
          {routeRows.map(([label, model, reasoningLevel]) => (
            <div
              key={label}
              className="rounded-2xl border border-white/10 bg-white/6 px-3 py-2"
            >
              <span className="block text-[color:var(--text-primary)]">{label}</span>
              <span className="mt-0.5 block text-xs text-[color:var(--text-soft)]">
                {formatMetricValue(model || 'Unknown')} / {formatMetricValue(reasoningLevel || 'Unknown')} reasoning
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {import.meta.env?.DEV ? (
        <label className="mt-4 flex min-h-11 items-start gap-3 rounded-2xl border border-white/10 bg-white/6 px-3 py-2 text-sm text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-[color:var(--icon-primary)]"
            checked={Boolean(devShowAiRefreshHealth)}
            onChange={(event) => onDevShowAiRefreshHealthChange?.(event.target.checked)}
          />
          <span>
            <span className="block text-[color:var(--text-primary)]">
              Show AI Refresh Health
            </span>
            <span className="mt-0.5 block text-xs text-[color:var(--text-soft)]">
              Shows the floating AI refresh diagnostic panel.
            </span>
          </span>
        </label>
      ) : null}

      <div className="mt-4 grid gap-2 text-sm">
        {DEVELOPER_DIAGNOSTIC_WINDOWS.map(([label, key]) => (
          <div
            key={key}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/6 px-3 py-2"
          >
            <span>
              <span className="block text-[color:var(--text-primary)]">{label}</span>
              <span className="mt-0.5 block break-all text-xs text-[color:var(--text-soft)]">
                window.{key}
              </span>
            </span>
            <button
              type="button"
              className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
              onClick={() => copyDiagnosticJson(key)}
            >
              Copy JSON
            </button>
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-3">
        {panelSources.map((source) => (
          <SourceRow
            key={`diagnostic-${source.name}`}
            onConnectWhoop={onConnectWhoop}
            onDisconnectWhoop={onDisconnectWhoop}
            onResetAiUsage={onResetAiUsage}
            showMetrics
            source={source}
          />
        ))}
      </div>
    </details>
  )
}

function AutomationSettingsSection({
  onSourceAutoRefreshChange,
  sourceAutoRefreshState,
}) {
  const sourceLastCompleted = sourceAutoRefreshState?.lastSourceRefreshCompletedAt
  const sourceStatus = sourceAutoRefreshState?.lastSourceRefreshStatus

  return (
    <section className="rounded-[22px] border border-white/10 bg-black/10 p-4">
      <div>
        <h3 className="text-base font-semibold text-[color:var(--text-primary)]">
          Source refresh
        </h3>
        <p className="mt-1 text-sm leading-6 text-[color:var(--text-muted)]">
          Live sources update separately from AI planning.
        </p>
      </div>

      <div className="mt-4 grid gap-2 text-sm text-[color:var(--text-soft)]">
        <label className="flex min-h-11 items-start gap-3 rounded-2xl border border-white/10 bg-white/6 px-3 py-2 text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-[color:var(--icon-primary)]"
            checked={sourceAutoRefreshState?.autoRefreshEnabled !== false}
            onChange={(event) => onSourceAutoRefreshChange?.(event.target.checked)}
          />
          <span>
            <span className="block text-[color:var(--text-primary)]">
              Auto-refresh sources every 10 minutes
            </span>
            {sourceLastCompleted || sourceStatus ? (
              <span className="mt-0.5 block text-xs text-[color:var(--text-soft)]">
                {sourceLastCompleted ? `Last refreshed ${formatSyncLabel(sourceLastCompleted)}` : 'Not refreshed yet'}
                {sourceStatus && sourceStatus !== 'idle' ? ` / ${sourceStatus}` : ''}
              </span>
            ) : null}
          </span>
        </label>

      </div>
    </section>
  )
}

function AiPlanningSettingsSection({ telemetry }) {
  const display = telemetry?.display ?? {}
  const fields = [
    ['Status', display.status ?? 'Unavailable'],
    ['AI cache age', display.aiCacheAge ?? 'No cached AI result'],
    ['Last run', display.lastRun ?? 'Never'],
    ['Time between last runs', display.timeBetweenLastRuns ?? 'Not tracked yet'],
    ['Times run today', display.timesRunToday ?? '0'],
    ['AI model', display.planningModel ?? display.aiModel ?? 'Unknown'],
    ['Planning reasoning', display.planningReasoning ?? 'Unknown'],
    ['AI insights generated', display.aiInsightsGenerated ?? 'Not tracked yet'],
    ['AI cards generated', display.aiCardsGenerated ?? 'Not tracked yet'],
    ['AI questions asked', display.aiQuestionsAsked ?? 'Not tracked yet'],
    ['Times asked Northline today', display.timesAskedNorthlineToday ?? '0'],
  ]

  return (
    <section className="rounded-[22px] border border-white/10 bg-black/10 p-4">
      <div>
        <h3 className="text-base font-semibold text-[color:var(--text-primary)]">
          AI Planning
        </h3>
        <p className="mt-1 text-sm leading-6 text-[color:var(--text-muted)]">
          Current Northline planning surfaces.
        </p>
      </div>

      <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
        {fields.map(([label, value]) => (
          <div
            key={label}
            className="rounded-2xl border border-white/10 bg-white/6 px-3 py-2"
          >
            <span className="block text-xs uppercase tracking-[0.16em] text-[color:var(--text-soft)]">
              {label}
            </span>
            <span className="mt-1 block text-sm font-medium text-[color:var(--text-primary)]">
              {formatMetricValue(value)}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

function GeneralPlanningSettingsSection() {
  const planningDefaults = [
    ['Preferred wake time', 'Used by Today Schedule when source context provides a planning day.'],
    ['Preferred sleep time', 'Used to cap late work and wind-down timing.'],
    ['Daily focus goal', 'Used by focus tracking and work-block planning.'],
    ['Minimum useful work block', 'Protects the schedule from tiny ineffective work rows.'],
    ['Ideal deep work block', 'Guides large assignment/project blocks.'],
    ['Default planning style', 'Balanced source-backed planning.'],
    ['Risk tolerance', 'Deadline-first when due-today work is active.'],
  ]

  return (
    <section className="rounded-[22px] border border-white/10 bg-black/10 p-4">
      <h3 className="text-base font-semibold text-[color:var(--text-primary)]">
        Planning defaults
      </h3>
      <div className="mt-4 grid gap-2 text-sm text-[color:var(--text-soft)]">
        {planningDefaults.map(([label, description]) => (
          <div
            key={label}
            className="rounded-2xl border border-white/10 bg-white/6 px-3 py-2"
          >
            <span className="block text-[color:var(--text-primary)]">{label}</span>
            <span className="mt-0.5 block leading-5 text-[color:var(--text-muted)]">
              {description}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

function DesktopSettingsSection() {
  const getDesktopApi = () =>
    typeof window === 'undefined' ? null : window.northlineDesktop
  const [isDesktop] = useState(() => Boolean(getDesktopApi()?.isDesktop))
  const [startupEnabled, setStartupEnabled] = useState(false)
  const [isLoading, setIsLoading] = useState(isDesktop)
  const [statusMessage, setStatusMessage] = useState('')

  useEffect(() => {
    if (!isDesktop) {
      return
    }

    const desktopApi = getDesktopApi()

    let isMounted = true

    desktopApi
      .getStartupEnabled()
      .then((enabled) => {
        if (isMounted) {
          setStartupEnabled(Boolean(enabled))
        }
      })
      .catch(() => {
        if (isMounted) {
          setStatusMessage('Startup setting is unavailable.')
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsLoading(false)
        }
      })

    return () => {
      isMounted = false
    }
  }, [isDesktop])

  if (!isDesktop) {
    return null
  }

  const handleStartupChange = async (event) => {
    const nextEnabled = event.target.checked

    setStartupEnabled(nextEnabled)
    setIsLoading(true)
    setStatusMessage('')

    try {
      const persistedValue = await getDesktopApi().setStartupEnabled(nextEnabled)
      const persistedEnabled = Boolean(persistedValue)

      setStartupEnabled(persistedEnabled)
      setStatusMessage(persistedEnabled ? 'Northline opens at login.' : 'Startup at login is off.')
    } catch {
      setStartupEnabled(!nextEnabled)
      setStatusMessage('Startup setting could not be updated.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <section className="rounded-[22px] border border-white/10 bg-black/10 p-4">
      <div>
        <h3 className="text-base font-semibold text-[color:var(--text-primary)]">
          Desktop
        </h3>
        <p className="mt-1 text-sm leading-6 text-[color:var(--text-muted)]">
          Native app preferences.
        </p>
      </div>

      <div className="mt-4 grid gap-2 text-sm text-[color:var(--text-soft)]">
        <label className="flex min-h-11 items-start gap-3 rounded-2xl border border-white/10 bg-white/6 px-3 py-2 text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-[color:var(--icon-primary)]"
            checked={startupEnabled}
            disabled={isLoading}
            onChange={handleStartupChange}
          />
          <span>
            <span className="block text-[color:var(--text-primary)]">
              Open Northline at login
            </span>
            <span className="mt-0.5 block text-xs text-[color:var(--text-soft)]">
              Starts the desktop app when Windows starts.
            </span>
            {statusMessage ? (
              <span className="mt-0.5 block text-xs text-[color:var(--text-soft)]">
                {statusMessage}
              </span>
            ) : null}
          </span>
        </label>
      </div>
    </section>
  )
}

function getBackgroundStatusLabel(background) {
  if (!background) {
    return 'Loading'
  }

  if (background.provider === 'pexels' && background.status === 'live') {
    return 'Pexels live'
  }

  if (background.provider === 'pexels' && background.status === 'cached') {
    return 'Pexels cached'
  }

  return 'Fallback'
}

function WallpaperPreview({ background, title }) {
  if (!background?.imageUrl) {
    return (
      <div className="flex min-h-28 items-center justify-center rounded-[22px] border border-white/10 bg-white/5 px-4 text-center text-sm text-[color:var(--text-soft)]">
        Wallpaper preview unavailable.
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-[22px] border border-white/10 bg-white/5">
      <div
        className="h-28 w-full bg-slate-950/35 bg-cover bg-center"
        style={{ backgroundImage: `url("${background.imageUrl}")` }}
        role="img"
        aria-label={title}
      />
    </div>
  )
}

function SavedWallpaperCard({
  isActive,
  isPinned,
  onPin,
  onRemove,
  onSetCurrent,
  wallpaper,
}) {
  const meta = wallpaper.credit || wallpaper.provider || 'Saved wallpaper'

  return (
    <article className="rounded-[22px] border border-white/10 bg-white/6 p-3">
      <WallpaperPreview background={wallpaper} title={wallpaper.alt || meta} />
      <div className="mt-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-[color:var(--text-primary)]">
            {meta}
          </p>
          <p className="mt-1 text-xs text-[color:var(--text-soft)]">
            {isPinned ? 'Pinned wallpaper' : isActive ? 'Current wallpaper' : wallpaper.provider || 'Saved'}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-full border border-white/10 px-3 py-2 text-xs text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
          onClick={() => onSetCurrent?.(wallpaper.id)}
        >
          Set as current
        </button>
        <button
          type="button"
          className="rounded-full border border-white/10 px-3 py-2 text-xs text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
          onClick={() => onPin?.(wallpaper.id)}
        >
          Pin
        </button>
        <button
          type="button"
          className="rounded-full border border-white/10 px-3 py-2 text-xs text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
          onClick={() => onRemove?.(wallpaper.id)}
        >
          Remove
        </button>
      </div>
    </article>
  )
}

function BackgroundSettingsSection({
  background,
  onPinCurrentWallpaper,
  onPinSavedWallpaper,
  onPreferenceChange,
  onRefresh,
  onRemoveSavedWallpaper,
  onSaveCurrentWallpaper,
  onSetSavedWallpaperCurrent,
  onUnpinWallpaper,
  preferences,
  refreshState,
}) {
  if (!preferences || typeof onPreferenceChange !== 'function') {
    return null
  }

  const statusLabel = getBackgroundStatusLabel(background)
  const RefreshIcon = commonIconMap.refresh
  const refreshCooldownSeconds = refreshState?.cooldownSeconds ?? 0
  const isRefreshDisabled = Boolean(refreshState?.isRefreshing || refreshCooldownSeconds > 0)
  const refreshStatus = refreshState?.isRefreshing
    ? 'Refreshing background...'
    : refreshCooldownSeconds > 0
      ? `Refresh available in ${refreshCooldownSeconds}s.`
      : refreshState?.error || refreshState?.message || ''
  const wallpaperModeLabel =
    preferences.wallpaperMode === 'pinned' && preferences.pinnedWallpaperId
      ? 'Pinned wallpaper active'
      : 'Daily refresh active'
  const savedWallpapers = Array.isArray(preferences.savedWallpapers)
    ? preferences.savedWallpapers
    : []
  const currentWallpaperId = background?.id || ''

  return (
    <section className="rounded-[22px] border border-white/10 bg-black/10 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-[color:var(--text-primary)]">
            Wallpaper
          </h3>
          <p className="mt-1 text-sm leading-6 text-[color:var(--text-muted)]">
            {wallpaperModeLabel} · {statusLabel}
          </p>
        </div>
        <button
          type="button"
          className="inline-flex min-h-9 items-center gap-2 rounded-full border border-white/10 bg-white/6 px-3 py-2 text-xs font-medium text-[color:var(--text-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-55"
          onClick={onRefresh}
          disabled={isRefreshDisabled || typeof onRefresh !== 'function'}
          aria-label="Refresh background"
          title={
            refreshCooldownSeconds > 0
              ? `Refresh available in ${refreshCooldownSeconds}s`
              : 'Refresh background'
          }
        >
          {createElement(RefreshIcon, {
            className: `h-3.5 w-3.5 shrink-0 ${refreshState?.isRefreshing ? 'animate-spin' : ''}`,
            strokeWidth: 1.8,
          })}
          <span>Refresh background</span>
        </button>
      </div>

      {refreshStatus ? (
        <p
          className={`mt-3 rounded-2xl border border-white/8 bg-white/5 px-3 py-2 text-xs leading-5 ${
            refreshState?.error
              ? 'text-amber-100/82'
              : 'text-[color:var(--text-soft)]'
          }`}
        >
          {refreshStatus}
        </p>
      ) : null}

      <div className="mt-4 space-y-3">
        <WallpaperPreview
          background={background}
          title={background?.alt || 'Current wallpaper preview'}
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-full border border-white/10 px-3 py-2 text-xs text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-55"
            onClick={onSaveCurrentWallpaper}
            disabled={typeof onSaveCurrentWallpaper !== 'function' || !background?.imageUrl}
          >
            Save current
          </button>
          <button
            type="button"
            className="rounded-full border border-white/10 px-3 py-2 text-xs text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-55"
            onClick={onPinCurrentWallpaper}
            disabled={typeof onPinCurrentWallpaper !== 'function' || !background?.imageUrl}
          >
            Pin current
          </button>
          {preferences.wallpaperMode === 'pinned' && preferences.pinnedWallpaperId ? (
            <button
              type="button"
              className="rounded-full border border-white/10 px-3 py-2 text-xs text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
              onClick={onUnpinWallpaper}
            >
              Unpin
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        {BACKGROUND_MODE_OPTIONS.map((option) => {
          const isActive = preferences.mode === option.id
          const ModeIcon = commonIconMap[option.icon] ?? commonIconMap.backgroundDaily

          return (
            <button
              key={option.id}
              type="button"
              className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-2xl border px-2.5 py-2 text-xs font-medium transition duration-200 ${
                isActive
                  ? 'border-white/16 bg-white/12 text-[color:var(--text-primary)]'
                  : 'border-white/8 bg-white/5 text-[color:var(--text-muted)] hover:border-white/16 hover:text-[color:var(--text-primary)]'
              }`}
              onClick={() => onPreferenceChange({ mode: option.id })}
            >
              {createElement(ModeIcon, { className: 'h-3.5 w-3.5 shrink-0', strokeWidth: 1.8 })}
              <span className="truncate">{option.label}</span>
            </button>
          )
        })}
      </div>

      <div className="mt-4 grid gap-3 text-sm text-[color:var(--text-muted)]">
        <label className="block rounded-2xl border border-white/10 bg-white/6 px-3 py-2">
          <span className="flex items-center justify-between gap-3">
            <span>Overlay strength</span>
            <span className="text-[color:var(--text-soft)]">{preferences.overlayStrength}%</span>
          </span>
          <input
            type="range"
            min="0"
            max="100"
            value={preferences.overlayStrength}
            onChange={(event) =>
              onPreferenceChange({ overlayStrength: Number(event.target.value) })
            }
            className="mt-2 h-2 w-full accent-[color:var(--icon-primary)]"
          />
        </label>

        <label className="block rounded-2xl border border-white/10 bg-white/6 px-3 py-2">
          <span className="flex items-center justify-between gap-3">
            <span>Blur strength</span>
            <span className="text-[color:var(--text-soft)]">{preferences.blurStrength}px</span>
          </span>
          <input
            type="range"
            min="0"
            max="12"
            value={preferences.blurStrength}
            onChange={(event) =>
              onPreferenceChange({ blurStrength: Number(event.target.value) })
            }
            className="mt-2 h-2 w-full accent-[color:var(--icon-primary)]"
          />
        </label>
      </div>

      <div className="mt-5">
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-sm font-semibold text-[color:var(--text-primary)]">
            Saved wallpapers
          </h4>
          <p className="text-xs text-[color:var(--text-soft)]">
            {savedWallpapers.length}
          </p>
        </div>

        {savedWallpapers.length ? (
          <div className="mt-3 grid gap-3">
            {savedWallpapers.map((wallpaper) => (
              <SavedWallpaperCard
                key={wallpaper.id}
                isActive={currentWallpaperId === wallpaper.id}
                isPinned={preferences.pinnedWallpaperId === wallpaper.id}
                onPin={onPinSavedWallpaper}
                onRemove={onRemoveSavedWallpaper}
                onSetCurrent={onSetSavedWallpaperCurrent}
                wallpaper={wallpaper}
              />
            ))}
          </div>
        ) : (
          <p className="mt-3 rounded-[22px] border border-white/10 bg-white/5 px-3 py-3 text-sm text-[color:var(--text-soft)]">
            Save a wallpaper to keep it available here later.
          </p>
        )}
      </div>

    </section>
  )
}

export default function DataSourcesPanel({
  aiContextMemory,
  aiPlanningTelemetry,
  background,
  backgroundPreferences,
  backendStatus,
  devShowAiRefreshHealth,
  isOpen,
  onClose,
  onAiContextMemoryReset,
  onAiContextMemorySave,
  onAiContextMemoryPreferenceChange,
  onDevShowAiRefreshHealthChange,
  onPinCurrentWallpaper,
  onPinSavedWallpaper,
  onBackgroundRefresh,
  onBackgroundPreferenceChange,
  onConnectWhoop,
  onDisconnectWhoop,
  onRemoveSavedWallpaper,
  onResetAiUsage,
  onSaveCurrentWallpaper,
  onSetSavedWallpaperCurrent,
  onSourceAutoRefreshChange,
  onUnpinWallpaper,
  backgroundRefreshState,
  sources,
  sourceAutoRefreshState,
}) {
  if (!isOpen) {
    return null
  }

  const CloseIcon = commonIconMap.close
  const PanelIcon = commonIconMap.sourcePanelTitle
  const panelSources = sortSources([buildBackendSource(backendStatus), ...(sources ?? [])])
  const userSourceNames = new Set([
    'Google Calendar',
    'Google Sheets',
    'Todoist',
    'Brown Events',
    'Dining Menus',
    'Weather',
    'WHOOP',
  ])
  const userSources = panelSources.filter((source) => userSourceNames.has(source.name))

  return (
    <div className="fixed inset-0 z-40">
      <button
        type="button"
        aria-label="Close data sources panel"
        className="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]"
        onClick={onClose}
      />

      <div className="absolute inset-y-0 right-0 w-full max-w-[34rem] p-4 sm:p-6">
        <section className="glass-panel flex h-full flex-col overflow-hidden rounded-[32px] border border-[color:var(--panel-border)] bg-[color:var(--panel-bg)] shadow-[var(--panel-shadow)] backdrop-blur-2xl">
          <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-5 sm:px-6">
            <div>
              <div className="flex items-center gap-2 text-[color:var(--icon-primary)]">
                {createElement(PanelIcon, { className: 'h-[18px] w-[18px]', strokeWidth: 1.8 })}
                <p className="text-xs uppercase tracking-[0.24em] text-[color:var(--text-soft)]">
                  Settings
                </p>
              </div>
              <h2 className="mt-3 font-[var(--font-display)] text-3xl font-semibold tracking-[-0.03em] text-[color:var(--text-primary)]">
                Settings.
              </h2>
              <p className="mt-2 max-w-lg text-sm leading-6 text-[color:var(--text-muted)]">
                Core preferences, AI context, and live source status in one place.
              </p>
            </div>

            <button
              type="button"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 text-[color:var(--icon-primary)] transition duration-200 hover:border-white/20"
              onClick={onClose}
              aria-label="Close"
              title="Close"
            >
              {createElement(CloseIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
            </button>
          </div>

          <div className="signal-scrollbar flex-1 space-y-3 overflow-y-auto px-5 py-5 sm:px-6">
            <SettingsGroup title="Appearance">
              <BackgroundSettingsSection
                background={background}
                onPinCurrentWallpaper={onPinCurrentWallpaper}
                onPinSavedWallpaper={onPinSavedWallpaper}
                onPreferenceChange={onBackgroundPreferenceChange}
                onRefresh={onBackgroundRefresh}
                onRemoveSavedWallpaper={onRemoveSavedWallpaper}
                onSaveCurrentWallpaper={onSaveCurrentWallpaper}
                onSetSavedWallpaperCurrent={onSetSavedWallpaperCurrent}
                onUnpinWallpaper={onUnpinWallpaper}
                preferences={backgroundPreferences}
                refreshState={backgroundRefreshState}
              />
              <DesktopSettingsSection />
            </SettingsGroup>

            <SettingsGroup title="General Planning">
              <GeneralPlanningSettingsSection />
            </SettingsGroup>

            <SettingsGroup title="Sources">
              <AutomationSettingsSection
                onSourceAutoRefreshChange={onSourceAutoRefreshChange}
                sourceAutoRefreshState={sourceAutoRefreshState}
              />
              {userSources.map((source) => (
                <SourceRow
                  key={source.name}
                  onConnectWhoop={onConnectWhoop}
                  source={source}
                />
              ))}
            </SettingsGroup>

            <SettingsGroup title="AI Planning">
              <AiPlanningSettingsSection telemetry={aiPlanningTelemetry} />
            </SettingsGroup>

            <SettingsGroup title="AI Context & Memory">
              <AiContextMemorySection
                key={`${aiContextMemory?.updatedAt ?? ''}:${aiContextMemory?.contextText ?? ''}`}
                memory={aiContextMemory}
                onContextReset={onAiContextMemoryReset}
                onContextSave={onAiContextMemorySave}
                onPreferenceChange={onAiContextMemoryPreferenceChange}
              />
            </SettingsGroup>

            <DeveloperDiagnosticsSection
              aiPlanningTelemetry={aiPlanningTelemetry}
              devShowAiRefreshHealth={devShowAiRefreshHealth}
              onConnectWhoop={onConnectWhoop}
              onDevShowAiRefreshHealthChange={onDevShowAiRefreshHealthChange}
              onDisconnectWhoop={onDisconnectWhoop}
              onResetAiUsage={onResetAiUsage}
              panelSources={panelSources}
            />
          </div>
        </section>
      </div>
    </div>
  )
}
