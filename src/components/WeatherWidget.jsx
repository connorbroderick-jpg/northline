import { createElement, useState } from 'react'
import GlassCard from './GlassCard.jsx'
import { commonIconMap, getWeatherConditionIcon } from '../utils/iconMap.js'

function formatDegree(value) {
  return Number.isFinite(Number(value)) ? `${Math.round(Number(value))}°` : ''
}

export default function WeatherWidget({ weather, onLocationChange }) {
  const WeatherIcon = getWeatherConditionIcon(weather.condition)
  const LocationIcon = commonIconMap.location ?? null
  const [isEditingLocation, setIsEditingLocation] = useState(false)
  const [draftLocation, setDraftLocation] = useState(weather.location ?? '')

  const cancelLocationEdit = () => {
    setDraftLocation(weather.location ?? '')
    setIsEditingLocation(false)
  }

  const saveLocationEdit = () => {
    const nextLocation = draftLocation.replace(/\s+/g, ' ').trim()

    if (!nextLocation || nextLocation === weather.location) {
      cancelLocationEdit()
      return
    }

    setIsEditingLocation(false)
    onLocationChange?.(nextLocation)
  }

  return (
    <GlassCard className="aspect-square min-h-0 rounded-[16px] border-white/12 bg-white/7 p-3.5 shadow-none">
      <div className="flex h-full min-h-0 flex-col justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium leading-tight text-[color:var(--text-primary)]">
            Weather
          </p>
          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] leading-tight text-[color:var(--text-soft)]">
            {LocationIcon
              ? createElement(LocationIcon, {
                  className: 'h-3 w-3 shrink-0 text-[color:var(--icon-soft)]',
                  strokeWidth: 1.8,
                })
              : null}
            {isEditingLocation ? (
              <input
                autoFocus
                type="text"
                value={draftLocation}
                onChange={(event) => setDraftLocation(event.target.value)}
                onBlur={saveLocationEdit}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    saveLocationEdit()
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    cancelLocationEdit()
                  }
                }}
                className="min-w-0 flex-1 rounded-full border border-white/10 bg-white/8 px-2 py-1 text-left text-[11px] leading-none text-[color:var(--text-primary)] outline-none placeholder:text-[color:var(--text-soft)] focus:border-white/22"
                aria-label="Weather location"
              />
            ) : (
              <button
                type="button"
                className="min-w-0 truncate text-left transition duration-200 hover:text-[color:var(--text-primary)]"
                onClick={() => {
                  setDraftLocation(weather.location ?? '')
                  setIsEditingLocation(true)
                }}
                aria-label={`Edit weather location, currently ${weather.location}`}
                title="Edit location"
              >
                {weather.location}
              </button>
            )}
          </div>
        </div>

        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-white/10 bg-white/8 text-[color:var(--icon-primary)]">
            {createElement(WeatherIcon, { className: 'h-7 w-7', strokeWidth: 1.75 })}
          </div>
          <div className="min-w-0">
            <p className="text-[30px] font-semibold leading-none text-[color:var(--text-primary)]">
              {formatDegree(weather.temperature)}
            </p>
            <p className="mt-1 truncate text-[12px] leading-4 text-[color:var(--text-muted)]">
              {weather.condition}
            </p>
          </div>
        </div>

        <p className="truncate text-[12px] leading-4 text-[color:var(--text-muted)]">
          High {formatDegree(weather.high)} · Low {formatDegree(weather.low)}
        </p>
      </div>
    </GlassCard>
  )
}
