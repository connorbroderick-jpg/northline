import GlassCard from './GlassCard.jsx'

export default function QuoteCard({ quote }) {
  return (
    <GlassCard className="h-full">
      <div className="flex h-full flex-col justify-between gap-6">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-[color:var(--text-soft)]">
            Daily quote
          </p>
          <blockquote className="mt-4 max-w-sm font-[var(--font-display)] text-2xl leading-tight tracking-[-0.03em] text-[color:var(--text-primary)]">
            “{quote.text}”
          </blockquote>
        </div>

        <div className="rounded-3xl border border-white/10 bg-black/10 p-4">
          <p className="text-sm text-[color:var(--text-muted)]">{quote.author}</p>
          <p className="mt-2 text-sm leading-6 text-[color:var(--text-muted)]">
            Use this as a filter for the cards on the right: keep the suggestions that reduce noise and dismiss the ones that do not.
          </p>
        </div>
      </div>
    </GlassCard>
  )
}
