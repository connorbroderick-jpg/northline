import { createElement, useEffect, useMemo, useState } from 'react'
import { commonIconMap } from '../utils/iconMap.js'
import { buildDeadlinesDiagnostic } from '../utils/sheetDeadlines.js'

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

function getDueSoonCount(items) {
  return items.filter((item) => ['overdue', 'today', 'tomorrow', 'soon'].includes(item.urgency)).length
}

function getProgressBarClassName(percent) {
  if (percent >= 83) {
    return 'bg-emerald-300/72 shadow-[0_0_14px_rgba(110,231,183,0.12)]'
  }

  if (percent >= 67) {
    return 'bg-lime-200/68 shadow-[0_0_14px_rgba(217,249,157,0.1)]'
  }

  if (percent >= 50) {
    return 'bg-amber-200/70 shadow-[0_0_14px_rgba(253,230,138,0.1)]'
  }

  if (percent >= 25) {
    return 'bg-orange-300/68 shadow-[0_0_14px_rgba(253,186,116,0.1)]'
  }

  return 'bg-rose-300/62 shadow-[0_0_14px_rgba(253,164,175,0.1)]'
}

function ProgressBar({ percent }) {
  const safePercent = Math.min(100, Math.max(0, Number(percent) || 0))

  return (
    <div
      className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/8"
      aria-hidden="true"
      title={`${safePercent}%`}
    >
      <span
        className={`block h-full rounded-full transition-[width] duration-300 ${getProgressBarClassName(safePercent)}`}
        style={{ width: `${safePercent}%` }}
      />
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
        className="block w-full px-3 py-3 text-left"
        onClick={onToggle}
        aria-expanded={expanded}
      >
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0 flex-1 pr-1">
            <p className="truncate text-sm font-semibold text-[color:var(--text-primary)]">
              {item.title}
            </p>
            <p className="mt-1 truncate text-[11px] text-[color:var(--text-soft)]">
              {item.sourceTypeLabel}
            </p>
          </div>
          <span className={`max-w-[7.6rem] shrink-0 truncate rounded-full border px-2.5 py-1 text-[11px] font-semibold ${urgencyClassName[item.urgency] ?? urgencyClassName.none}`}>
            {item.countdownLabel}
          </span>
        </div>
        <ProgressBar percent={item.progressPercent} />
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
  const [expandedRows, setExpandedRows] = useState({})
  const BackIcon = commonIconMap.back ?? commonIconMap.close
  const CalendarIcon = commonIconMap.deadlines ?? commonIconMap.weekAhead
  const baseItems = useMemo(
    () => model?.visibleItems ?? [],
    [model?.visibleItems],
  )
  const dueSoonCount = getDueSoonCount(baseItems)
  const isLoading = ['idle', 'loading'].includes(model?.status) && !model?.sheetsConnected
  const isNotConnected = model?.status === 'not_connected'

  useEffect(() => {
    if (typeof window === 'undefined' || !model) {
      return
    }

    window.__NORTHLINE_DEADLINES_DIAGNOSTIC__ = buildDeadlinesDiagnostic(model, true, baseItems)
  }, [baseItems, model])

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
          ) : baseItems.length ? (
            baseItems.map((item) => (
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
