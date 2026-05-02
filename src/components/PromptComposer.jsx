import { createElement } from 'react'
import { commonIconMap } from '../utils/iconMap.js'

export default function PromptComposer({
  isSubmitting,
  onPromptChange,
  onPromptSubmit,
  placeholderText,
  prompt,
  submitError,
}) {
  const PromptIcon = commonIconMap.prompt
  const SendIcon = commonIconMap.send ?? commonIconMap.details

  return (
    <section className="signal-fade-up mt-8 w-full max-w-[620px]">
      <form className="space-y-3" onSubmit={onPromptSubmit}>
        <div
          className="flex h-16 w-full max-w-[min(52vw,620px)] items-center rounded-[30px] border border-white/12 bg-white/6 px-5 shadow-[0_16px_36px_rgba(0,0,0,0.1)] backdrop-blur-xl"
          aria-busy={isSubmitting}
        >
          <span className="mr-3 flex shrink-0 items-center justify-center text-[color:var(--icon-soft)]">
            {createElement(PromptIcon, { className: 'h-[18px] w-[18px]', strokeWidth: 1.8 })}
          </span>
          <input
            type="text"
            value={prompt}
            placeholder={placeholderText}
            onChange={(event) => onPromptChange(event.target.value)}
            disabled={isSubmitting}
            className="w-full bg-transparent text-[15px] text-[color:var(--text-primary)] outline-none placeholder:text-[color:var(--text-soft)]"
          />
          <button
            type="submit"
            className="ml-3 inline-flex h-10 min-w-10 items-center justify-center rounded-full border border-white/12 bg-white/10 text-[color:var(--icon-primary)] transition duration-200 hover:bg-white/14 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isSubmitting}
            aria-label="Send prompt"
            title="Send prompt"
          >
            {isSubmitting ? (
              <span className="text-[12px] leading-none">...</span>
            ) : (
              createElement(SendIcon, { className: 'h-[17px] w-[17px]', strokeWidth: 1.8 })
            )}
          </button>
        </div>

        {submitError ? (
          <p className="max-w-[36rem] text-sm leading-6 text-[color:var(--text-soft)]">
            {submitError}
          </p>
        ) : isSubmitting ? (
          <p className="max-w-[36rem] text-sm leading-6 text-[color:var(--text-soft)]">
            Asking Northline...
          </p>
        ) : null}
      </form>
    </section>
  )
}
