import { createElement, useEffect, useMemo, useState } from 'react'
import { commonIconMap } from '../utils/iconMap.js'
import { buildDeadlinesDiagnostic } from '../utils/sheetDeadlines.js'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'due-soon', label: 'Due soon' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'exam', label: 'Exams' },
  { id: 'project', label: 'Projects' },
  { id: 'admin', label: 'Admin' },
  { id: 'application', label: 'Applications' },
]

const urgencyClassName = {
  overdue: 'border-rose-300/35 bg-rose-300/16 text-rose-100',
  today: 'border-amber-200/40 bg-amber-200/18 text-amber-50',
  tomorrow: 'border-orange-200/38 bg-orange-200/16 text-orange-50',
  soon: 'border-yellow-200/30 bg-yellow-200/12 text-yellow-50',
  later: 'border-white/10 bg-white/7 text-[color:var(--text-muted)]',
  waiting: 'border-sky-200/22 bg-sky-300/10 text-sky-100',
  none: 'border-white/8 bg-black/12 text-[color:var(--text-soft)]',
  completed: 'border-white/8 bg-white/5 text-[color:var(--text-soft)]',
}

function getFilteredItems(items, filter) {
  if (filter === 'all') {
    return items
  }

  if (filter === 'due-soon') {
    return items.filter((item) => ['overdue', 'today', 'tomorrow', 'soon'].includes(item.urgency))
  }

  if (filter === 'overdue') {
    return items.filter((item) => item.urgency === 'overdue')
  }

  return items.filter((item) => item.sourceType === filter)
}

function getDueSoonCount(items) {
  return items.filter((item) => ['overdue', 'today', 'tomorrow', 'soon'].includes(item.urgency)).length
}

function ProgressSegments({ step, max }) {
  const segments = Array.from({ length: max }, (_, index) => index < step)

  return (
    <div className="flex shrink-0 items-center gap-1" aria-hidden="true" title={`${step}/${max}`}>
        {segments.map((filled, index) => (
          <span
            key={index}
            className={`h-3.5 w-2 rounded-[3px] border ${
              filled
                ? 'border-cyan-100/45 bg-cyan-100/80 shadow-[0_0_14px_rgba(165,243,252,0.18)]'
                : 'border-white/12 bg-white/5'
            }`}
          />
        ))}
    </div>
  )
}

function DeadlineRow({ item, expanded, onToggle }) {
  return (
    <article
      className={`rounded-[18px] border bg-black/12 transition duration-200 ${
        expanded
          ? 'border-white/16 bg-white/8'
          : 'border-white/9 hover:border-white/16 hover:bg-white/6'
      }`}
    >
      <button
        type="button"
        className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-3 py-3 text-left sm:grid-cols-[minmax(280px,1fr)_auto_auto] sm:gap-4"
        onMouseUp={onToggle}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') {
            return
          }

          event.preventDefault()
          onToggle()
        }}
        aria-expanded={expanded}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[color:var(--text-primary)]">
            {item.title}
          </p>
          <p className="mt-1 truncate text-[11px] text-[color:var(--text-soft)]">
            {item.sourceTypeLabel}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <p className="max-w-[7.5rem] truncate text-xs font-medium text-[color:var(--text-muted)]">
            {item.statusLabel}
          </p>
          <ProgressSegments step={item.statusStep} max={item.statusMax} />
        </div>
        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${urgencyClassName[item.urgency] ?? urgencyClassName.none}`}>
          {item.countdownLabel}
        </span>
      </button>
      {expanded ? (
        <div className="border-t border-white/8 px-3 pb-3 pt-2">
          <dl className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
            {item.details.map((detail) => (
              <div key={`${item.id}-${detail.label}`} className="min-w-0">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--text-soft)]">
                  {detail.label}
                </dt>
                <dd className="mt-0.5 break-words text-xs leading-5 text-[color:var(--text-muted)]">
                  {detail.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </article>
  )
}

export default function DeadlinesView({
  model,
  onBack,
}) {
  const [activeFilter, setActiveFilter] = useState('all')
  const [expandedRows, setExpandedRows] = useState({})
  const BackIcon = commonIconMap.back ?? commonIconMap.close
  const CalendarIcon = commonIconMap.deadlines ?? commonIconMap.weekAhead
  const baseItems = useMemo(
    () => model?.visibleItems ?? [],
    [model?.visibleItems],
  )
  const filteredItems = useMemo(
    () => getFilteredItems(baseItems, activeFilter),
    [activeFilter, baseItems],
  )
  const dueSoonCount = getDueSoonCount(baseItems)
  const isLoading = ['idle', 'loading'].includes(model?.status) && !model?.sheetsConnected
  const isNotConnected = model?.status === 'not_connected'

  useEffect(() => {
    if (typeof window === 'undefined' || !model) {
      return
    }

    window.__NORTHLINE_DEADLINES_DIAGNOSTIC__ = buildDeadlinesDiagnostic(model, true, filteredItems)
  }, [filteredItems, model])

  return (
    <>
      <div className="border-b border-white/8 px-4.5 py-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/9 hover:text-[color:var(--icon-primary)]"
              onClick={onBack}
              aria-label="Back to Suggestions"
              title="Back to Suggestions"
            >
              {createElement(BackIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
            </button>
            {createElement(CalendarIcon, {
              className: 'h-[18px] w-[18px] shrink-0 text-[color:var(--icon-primary)]',
              strokeWidth: 1.8,
            })}
            <div className="min-w-0">
              <h2 className="font-[var(--font-display)] text-[1.34rem] font-semibold tracking-[-0.035em] text-[color:var(--text-primary)]">
                Deadlines
              </h2>
              <p className="mt-0.5 truncate text-[11px] text-[color:var(--text-soft)]">
                {baseItems.length} item{baseItems.length === 1 ? '' : 's'} · {dueSoonCount} due soon
              </p>
            </div>
          </div>
        </div>
        <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {FILTERS.map((filter) => {
            const isActive = activeFilter === filter.id

            return (
              <button
                key={filter.id}
                type="button"
                className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium transition duration-200 ${
                  isActive
                    ? 'border-white/16 bg-white/12 text-[color:var(--text-primary)]'
                    : 'border-white/8 bg-white/4 text-[color:var(--text-muted)] hover:text-[color:var(--text-primary)]'
                }`}
                onClick={() => setActiveFilter(filter.id)}
              >
                {filter.label}
              </button>
            )
          })}
        </div>
        {model?.warningMessages?.length ? (
          <p className="mt-2 rounded-[14px] border border-amber-200/18 bg-amber-200/8 px-3 py-2 text-[11px] leading-5 text-amber-50/85">
            Some sheets failed; showing available deadlines.
          </p>
        ) : null}
      </div>
      <div className="signal-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3.5">
        <div className="flex min-w-0 flex-col gap-2 py-3.5">
          {isLoading ? (
            <div className="flex min-h-[16rem] items-center justify-center rounded-[24px] border border-dashed border-white/12 bg-black/8 p-8 text-center text-sm text-[color:var(--text-muted)]">
              Loading deadlines...
            </div>
          ) : isNotConnected ? (
            <div className="flex min-h-[16rem] items-center justify-center rounded-[24px] border border-dashed border-white/12 bg-black/8 p-8 text-center text-sm text-[color:var(--text-muted)]">
              Connect Google Sheets to show deadlines.
            </div>
          ) : filteredItems.length ? (
            filteredItems.map((item) => (
              <DeadlineRow
                key={item.id}
                item={item}
                expanded={Boolean(expandedRows[item.id])}
                onToggle={() =>
                  setExpandedRows((currentRows) => ({
                    ...currentRows,
                    [item.id]: !currentRows[item.id],
                  }))
                }
              />
            ))
          ) : (
            <div className="flex min-h-[16rem] items-center justify-center rounded-[24px] border border-dashed border-white/12 bg-black/8 p-8 text-center text-sm text-[color:var(--text-muted)]">
              No sheet deadlines found.
            </div>
          )}
        </div>
      </div>
    </>
  )
}
