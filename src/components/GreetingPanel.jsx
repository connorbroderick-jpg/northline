const dateFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
})

function getGreeting(hour) {
  if (hour < 12) {
    return 'Good morning'
  }

  if (hour < 18) {
    return 'Good afternoon'
  }

  return 'Good evening'
}

export default function GreetingPanel({ now, quote }) {
  const greeting = getGreeting(now.getHours())

  return (
    <section className="signal-fade-up relative flex flex-1 flex-col justify-start">
      <div className="max-w-[44rem]">
        <p className="mb-4 text-[12px] uppercase tracking-[0.28em] text-[color:var(--text-soft)]">
          {dateFormatter.format(now)}
        </p>
        <h1 className="font-[var(--font-display)] leading-[0.94] font-semibold text-[color:var(--text-primary)]">
          <span className="block text-[clamp(4rem,5vw,5.4rem)] tracking-[-0.045em]">
            {greeting},
          </span>
          <span className="block text-[clamp(4.8rem,5.8vw,6.2rem)] tracking-[-0.05em]">
            Connor
          </span>
        </h1>

        <blockquote className="mt-5 max-w-[34rem]">
          <p className="text-[1.04rem] leading-7 text-[color:var(--text-muted)]">
            "{quote.text}"
          </p>
          <footer className="mt-2 text-[12px] uppercase tracking-[0.2em] text-[color:var(--text-soft)]">
            {quote.author}
          </footer>
        </blockquote>
      </div>
    </section>
  )
}
