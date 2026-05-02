import { useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  Bed,
  Circle,
  Crosshair,
  Dumbbell,
  HeartPulse,
  PencilLine,
  Smile,
  Sparkles,
  Target,
  X,
} from 'lucide-react'
import GlassCard from './GlassCard.jsx'
import {
  READINESS_NOTE_MAX_LENGTH,
  formatReadinessUpdatedLabel,
  getReadinessOptionLabel,
  isReadinessCheckinSameDay,
  readinessCheckinOptions,
} from '../utils/readinessCheckin.js'

const readinessFields = [
  { key: 'energy', label: 'Energy' },
  { key: 'mentalFocus', label: 'Focus' },
  { key: 'physicalState', label: 'Body' },
  { key: 'moodStress', label: 'Mood' },
]

const optionVisuals = {
  energy: {
    low: {
      Icon: BatteryLow,
      selected: 'border-rose-300/45 bg-rose-400/20 text-rose-100 shadow-[0_0_14px_rgba(251,113,133,0.16)]',
      idle: 'border-rose-200/12 bg-rose-400/7 text-rose-100/62 hover:bg-rose-400/12 hover:text-rose-100',
    },
    medium: {
      Icon: BatteryMedium,
      selected: 'border-amber-200/45 bg-amber-300/18 text-amber-100 shadow-[0_0_14px_rgba(252,211,77,0.14)]',
      idle: 'border-amber-200/12 bg-amber-300/7 text-amber-100/62 hover:bg-amber-300/12 hover:text-amber-100',
    },
    high: {
      Icon: BatteryFull,
      selected: 'border-emerald-200/45 bg-emerald-300/18 text-emerald-100 shadow-[0_0_14px_rgba(110,231,183,0.16)]',
      idle: 'border-emerald-200/12 bg-emerald-300/7 text-emerald-100/62 hover:bg-emerald-300/12 hover:text-emerald-100',
    },
  },
  mentalFocus: {
    scattered: {
      Icon: Sparkles,
      selected: 'border-orange-200/45 bg-orange-300/18 text-orange-100 shadow-[0_0_14px_rgba(253,186,116,0.14)]',
      idle: 'border-orange-200/12 bg-orange-300/7 text-orange-100/62 hover:bg-orange-300/12 hover:text-orange-100',
    },
    okay: {
      Icon: Target,
      selected: 'border-sky-200/45 bg-sky-300/18 text-sky-100 shadow-[0_0_14px_rgba(125,211,252,0.14)]',
      idle: 'border-sky-200/12 bg-sky-300/7 text-sky-100/62 hover:bg-sky-300/12 hover:text-sky-100',
    },
    locked_in: {
      Icon: Crosshair,
      selected: 'border-cyan-200/45 bg-cyan-300/18 text-cyan-100 shadow-[0_0_14px_rgba(103,232,249,0.16)]',
      idle: 'border-cyan-200/12 bg-cyan-300/7 text-cyan-100/62 hover:bg-cyan-300/12 hover:text-cyan-100',
    },
  },
  physicalState: {
    tired: {
      Icon: Bed,
      selected: 'border-orange-200/45 bg-orange-400/18 text-orange-100 shadow-[0_0_14px_rgba(251,146,60,0.14)]',
      idle: 'border-orange-200/12 bg-orange-400/7 text-orange-100/62 hover:bg-orange-400/12 hover:text-orange-100',
    },
    normal: {
      Icon: Activity,
      selected: 'border-slate-100/35 bg-slate-100/16 text-slate-100 shadow-[0_0_14px_rgba(226,232,240,0.10)]',
      idle: 'border-slate-100/12 bg-slate-100/7 text-slate-100/62 hover:bg-slate-100/12 hover:text-slate-100',
    },
    strong: {
      Icon: Dumbbell,
      selected: 'border-emerald-200/45 bg-emerald-300/18 text-emerald-100 shadow-[0_0_14px_rgba(110,231,183,0.16)]',
      idle: 'border-emerald-200/12 bg-emerald-300/7 text-emerald-100/62 hover:bg-emerald-300/12 hover:text-emerald-100',
    },
  },
  moodStress: {
    stressed: {
      Icon: AlertTriangle,
      selected: 'border-rose-300/45 bg-rose-400/20 text-rose-100 shadow-[0_0_14px_rgba(251,113,133,0.16)]',
      idle: 'border-rose-200/12 bg-rose-400/7 text-rose-100/62 hover:bg-rose-400/12 hover:text-rose-100',
    },
    neutral: {
      Icon: Circle,
      selected: 'border-slate-100/35 bg-slate-100/16 text-slate-100 shadow-[0_0_14px_rgba(226,232,240,0.10)]',
      idle: 'border-slate-100/12 bg-slate-100/7 text-slate-100/62 hover:bg-slate-100/12 hover:text-slate-100',
    },
    good: {
      Icon: Smile,
      selected: 'border-lime-200/45 bg-lime-300/18 text-lime-100 shadow-[0_0_14px_rgba(190,242,100,0.16)]',
      idle: 'border-lime-200/12 bg-lime-300/7 text-lime-100/62 hover:bg-lime-300/12 hover:text-lime-100',
    },
  },
}

function ReadinessFieldRow({ checkin, field, onUpdate }) {
  return (
    <div className="grid grid-cols-[2.45rem_minmax(0,1fr)] items-center gap-2">
      <p className="text-[10px] font-medium leading-none text-[color:var(--text-soft)]">
        {field.label}
      </p>
      <div className="grid grid-cols-3 gap-1.5">
        {readinessCheckinOptions[field.key].map((option) => {
          const isSelected = checkin?.[field.key] === option.value
          const visual = optionVisuals[field.key][option.value]
          const OptionIcon = visual.Icon

          return (
            <button
              key={option.value}
              type="button"
              className={`readiness-option inline-flex h-6 min-w-0 items-center justify-center rounded-full border transition duration-200 ${isSelected ? visual.selected : visual.idle}`}
              onClick={() => onUpdate({ [field.key]: option.value })}
              aria-label={`${field.label}: ${option.label}${isSelected ? ', selected' : ''}`}
              aria-pressed={isSelected}
              title={`${field.label}: ${option.label}`}
            >
              <OptionIcon className="h-3.5 w-3.5" strokeWidth={1.85} />
              <span className="sr-only">{option.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export default function ReadinessCheckinWidget({ checkin, now, onClear, onUpdate }) {
  const [isNoteOpen, setIsNoteOpen] = useState(false)
  const activeCheckin = isReadinessCheckinSameDay(checkin, now) ? checkin : null
  const updatedLabel = activeCheckin
    ? formatReadinessUpdatedLabel(activeCheckin.updatedAt, now)
    : ''
  const noteText = activeCheckin?.note ?? ''
  const hasNote = Boolean(noteText)
  const compactStateLabel = useMemo(() => {
    if (!activeCheckin) {
      return 'How are you feeling?'
    }

    return [
      getReadinessOptionLabel('energy', activeCheckin.energy),
      getReadinessOptionLabel('mentalFocus', activeCheckin.mentalFocus),
      getReadinessOptionLabel('physicalState', activeCheckin.physicalState),
      getReadinessOptionLabel('moodStress', activeCheckin.moodStress),
    ]
      .filter(Boolean)
      .join(' · ')
  }, [activeCheckin])

  const handleClear = () => {
    setIsNoteOpen(false)
    onClear()
  }

  const handleNoteClear = () => {
    onUpdate({ note: '' })
    setIsNoteOpen(false)
  }

  return (
    <GlassCard className="aspect-[1.04/1] h-auto min-h-0 rounded-[18px] border-white/12 bg-white/7 p-2.5 shadow-[0_12px_30px_rgba(0,0,0,0.10)] sm:p-2.5">
      <div className="flex h-full min-h-0 flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <HeartPulse className="h-3.5 w-3.5 shrink-0 text-[color:var(--icon-soft)]" strokeWidth={1.8} />
              <p className="text-[13px] font-medium leading-tight text-[color:var(--text-primary)]">
                Check in
              </p>
            </div>
            <p className="mt-1 truncate text-[11px] leading-tight text-[color:var(--text-muted)]">
              {compactStateLabel}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              className={`relative inline-flex h-6 w-6 items-center justify-center rounded-full border text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/12 hover:text-[color:var(--icon-primary)] ${
                hasNote ? 'border-cyan-200/24 bg-cyan-300/10' : 'border-white/8 bg-white/5'
              }`}
              onClick={() => setIsNoteOpen(true)}
              aria-label={hasNote ? 'Edit note' : 'Add note'}
              title={hasNote ? 'Edit note' : 'Add note'}
            >
              <PencilLine className="h-3.5 w-3.5" strokeWidth={1.8} />
              {hasNote ? (
                <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-cyan-200" />
              ) : null}
            </button>

            {activeCheckin ? (
              <button
                type="button"
                className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/12 hover:text-[color:var(--icon-primary)]"
                onClick={handleClear}
                aria-label="Clear check-in"
                title="Clear"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.8} />
              </button>
            ) : null}
          </div>
        </div>

        <div className="space-y-1">
          {readinessFields.map((field) => (
            <ReadinessFieldRow
              key={field.key}
              checkin={activeCheckin}
              field={field}
              onUpdate={onUpdate}
            />
          ))}
        </div>

        <div className="mt-auto space-y-1.5">
          {isNoteOpen ? (
            <div className="flex items-center gap-1.5">
              <label className="min-w-0 flex-1">
                <span className="sr-only">Note</span>
                <input
                  autoFocus
                  type="text"
                  className="h-6 w-full rounded-full border border-white/10 bg-white/6 px-2.5 text-[11px] leading-none text-[color:var(--text-primary)] outline-none transition duration-200 placeholder:text-[color:var(--text-soft)] focus:border-white/24 focus:bg-white/10"
                  maxLength={READINESS_NOTE_MAX_LENGTH}
                  onBlur={() => setIsNoteOpen(false)}
                  onChange={(event) => onUpdate({ note: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === 'Escape') {
                      event.currentTarget.blur()
                    }
                  }}
                  placeholder="Note"
                  value={noteText}
                />
              </label>
              {hasNote ? (
                <button
                  type="button"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/12 hover:text-[color:var(--icon-primary)]"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={handleNoteClear}
                  aria-label="Clear note"
                  title="Clear note"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.8} />
                </button>
              ) : null}
            </div>
          ) : hasNote ? (
            <button
              type="button"
              className="flex h-5 w-full min-w-0 items-center gap-1.5 rounded-full border border-white/8 bg-white/5 px-2 text-left text-[10.5px] leading-none text-[color:var(--text-muted)] transition duration-200 hover:bg-white/10 hover:text-[color:var(--text-primary)]"
              onClick={() => setIsNoteOpen(true)}
              aria-label={`Edit note: ${noteText}`}
              title={noteText}
            >
              <PencilLine className="h-3 w-3 shrink-0 text-[color:var(--icon-soft)]" strokeWidth={1.8} />
              <span className="truncate">{noteText}</span>
            </button>
          ) : null}

          <div className="flex min-h-[0.75rem] items-center justify-between gap-2">
            <p className="truncate text-[10.5px] leading-none text-[color:var(--text-soft)]">
              {updatedLabel || 'Set today'}
            </p>
            {hasNote ? (
              <p className="shrink-0 text-[10.5px] leading-none text-[color:var(--text-soft)]">
                Note
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </GlassCard>
  )
}
