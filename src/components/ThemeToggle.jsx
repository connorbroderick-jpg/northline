import { createElement } from 'react'
import { commonIconMap } from '../utils/iconMap.js'

export default function ThemeToggle({ theme, onToggle }) {
  const nextTheme = theme === 'dark' ? 'light' : 'dark'
  const Icon = theme === 'dark' ? commonIconMap.themeLight : commonIconMap.themeDark

  return (
    <button
      type="button"
      aria-label={`Switch to ${nextTheme} mode`}
      className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/7 text-[color:var(--icon-primary)] backdrop-blur-xl transition duration-200 hover:-translate-y-0.5 hover:bg-white/10"
      onClick={onToggle}
      title={`Switch to ${nextTheme} mode`}
    >
      {createElement(Icon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
    </button>
  )
}
