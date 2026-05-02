import GlassCard from './GlassCard.jsx'

export default function DataSourcesWidget({ onOpen, sources }) {
  const liveCount = sources.filter((source) => source.status === 'live').length
  const issueCount = sources.filter((source) =>
    ['error', 'not_connected', 'unavailable'].includes(source.status),
  ).length

  return (
    <GlassCard className="h-full min-h-[82px] rounded-[25px] border-white/14 bg-white/8 p-3 shadow-[0_10px_28px_rgba(0,0,0,0.1)]">
      <button type="button" className="flex h-full w-full flex-col justify-between gap-2 text-left" onClick={onOpen}>
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-[0.2em] text-[color:var(--text-soft)]">
            Sources
          </p>
          <p className="mt-1 text-[1.55rem] font-semibold tracking-[-0.035em] text-[color:var(--text-primary)]">
            {liveCount} live
          </p>
          <p className="mt-0.5 truncate text-[11px] text-[color:var(--text-muted)]">
            {issueCount} need attention
          </p>
        </div>

        <div className="flex items-center justify-between text-[11px] text-[color:var(--text-muted)]">
          <span>Status</span>
          <span>Open</span>
        </div>
      </button>
    </GlassCard>
  )
}
