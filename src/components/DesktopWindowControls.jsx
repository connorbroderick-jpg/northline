import { Maximize2, Minus, Square, X } from 'lucide-react'
import { useState } from 'react'

function getDesktopApi() {
  if (typeof window === 'undefined') {
    return null
  }

  return window.northlineDesktop
}

function WindowControlButton({ children, label, onClick, tone = 'default' }) {
  const toneClasses = tone === 'close'
    ? 'hover:border-rose-300/45 hover:bg-rose-500/22 hover:text-rose-50'
    : 'hover:border-white/18 hover:bg-white/10 hover:text-[color:var(--icon-primary)]'

  return (
    <button
      type="button"
      aria-label={label}
      className={`desktop-window-control inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/6 text-[color:var(--icon-muted)] backdrop-blur-xl transition duration-200 ${toneClasses}`}
      onClick={onClick}
      title={label}
    >
      {children}
    </button>
  )
}

export default function DesktopWindowControls() {
  const [isDesktop] = useState(() => Boolean(getDesktopApi()?.isDesktop))
  const [isMaximized, setIsMaximized] = useState(true)

  if (!isDesktop) {
    return null
  }

  const desktopApi = getDesktopApi()

  return (
    <div
      className="desktop-window-controls fixed right-3 top-3 z-50 flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-[color:var(--panel-bg)]/85 p-1 shadow-[0_10px_28px_rgba(0,0,0,0.22)] backdrop-blur-2xl"
      aria-label="Window controls"
    >
      <WindowControlButton
        label="Minimize"
        onClick={() => {
          void desktopApi?.minimizeWindow?.()
        }}
      >
        <Minus className="h-3.5 w-3.5" strokeWidth={2} />
      </WindowControlButton>
      <WindowControlButton
        label={isMaximized ? 'Restore' : 'Maximize'}
        onClick={() => {
          void desktopApi?.toggleMaximizeWindow?.().then((nextIsMaximized) => {
            if (typeof nextIsMaximized === 'boolean') {
              setIsMaximized(nextIsMaximized)
            }
          })
        }}
      >
        {isMaximized
          ? <Square className="h-3.5 w-3.5" strokeWidth={1.8} />
          : <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.8} />}
      </WindowControlButton>
      <WindowControlButton
        label="Close"
        onClick={() => {
          void desktopApi?.closeWindow?.()
        }}
        tone="close"
      >
        <X className="h-3.5 w-3.5" strokeWidth={2} />
      </WindowControlButton>
    </div>
  )
}
