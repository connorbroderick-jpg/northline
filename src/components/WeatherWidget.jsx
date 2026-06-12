import { createElement, useState } from 'react'
import GlassCard from './GlassCard.jsx'
import { commonIconMap, getWeatherConditionIcon } from '../utils/iconMap.js'

export default function WeatherWidget({ weather, weatherState, onLocationChange, onRefresh }) {
  const WeatherIcon = getWeatherConditionIcon(weather.condition)
  const RefreshIcon = commonIconMap.refresh
  const LocationIcon = commonIconMap.location ?? null
  const [isEditingLocation, setIsEditingLocation] = useState(false)
  const [draftLocation, setDraftLocation] = useState(weather.location ?? '')
  const isRefreshDisabled =
    weatherState.isLoading || (weatherState.isLive && !weatherState.isCached)
  const statusLabel = weatherState.isLive
    ? weatherState.isCached
      ? 'Cached'
      : 'Live'
    : 'Mock'
  const statusTone = weatherState.isLoading
    ? 'bg-[color:var(--text-soft)]'
    : weatherState.isLive && !weatherState.isCached
      ? 'bg-emerald-300'
      : weatherState.isCached
        ? 'bg-sky-200'
      : 'bg-amber-200'
  const precipitationChance = Number(weather.precipitationChance ?? weather.current?.precipitationChance)
  const rainLabel = Number.isFinite(precipitationChance) && precipitationChance >= 50
    ? 'Rain likely'
    : Number.isFinite(precipitationChance) && precipitationChance >= 25
      ? 'Rain possible'
      : 'Rain not expected'
  const hourlyPreview = (Array.isArray(weather.hourly) ? weather.hourly : [])
    .slice()
    .sort((left, right) => new Date(left.time).getTime() - new Date(right.time).getTime())
    .slice(0, 4)
  const nextLikelyRainDay = (Array.isArray(weather.daily) ? weather.daily : [])
    .find((day) => Number(day.precipitationChance) >= 50)
  const dailyPreview = (Array.isArray(weather.daily) ? weather.daily : [])
    .filter((day, index) => {
      const chance = Number(day.precipitationChance)
      const high = Number(day.high)
      const low = Number(day.low)

      return index < 2 || chance >= 25 || high >= 90 || low <= 20
    })
    .slice(0, 3)
  const impactSentence = Number(weather.high) >= 90
    ? 'Hot today; keep outdoor blocks short.'
    : Number.isFinite(precipitationChance) && precipitationChance >= 50
      ? 'Rain likely; have indoor backup.'
      : nextLikelyRainDay
        ? `Rain likely ${nextLikelyRainDay.label || nextLikelyRainDay.date}; have indoor backup.`
      : 'No major weather impact.'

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
    <GlassCard className="h-auto min-h-0 rounded-[16px] border-white/12 bg-white/7 p-3.5 shadow-none sm:p-3.5">
      <div className="grid h-full min-h-0 grid-rows-[auto_1fr_auto] gap-3">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <p className="text-[13px] font-medium leading-tight text-[color:var(--text-primary)]">
            Weather
          </p>
          <div className="flex min-w-0 max-w-[7.75rem] items-start justify-end gap-1.5 text-right text-[11px] leading-tight text-[color:var(--text-soft)]">
            {LocationIcon
              ? createElement(LocationIcon, {
                  className: 'mt-px h-3 w-3 shrink-0 text-[color:var(--icon-soft)]',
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
                className="min-w-0 [overflow-wrap:anywhere] text-right transition duration-200 hover:text-[color:var(--text-primary)]"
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

        <div className="min-h-0">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-white/10 bg-white/8 text-[color:var(--icon-primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
              {createElement(WeatherIcon, { className: 'h-7 w-7', strokeWidth: 1.75 })}
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold leading-tight text-[color:var(--text-primary)]">
                {weather.condition}
              </p>
              <p className="mt-0.5 text-[22px] font-semibold leading-none text-[color:var(--text-primary)]">
                {weather.temperature}&deg;
                {Number.isFinite(Number(weather.feelsLike)) ? (
                  <span className="ml-1.5 text-[12px] font-medium text-[color:var(--text-muted)]">
                    {' '}feels {weather.feelsLike}&deg;
                  </span>
                ) : null}
              </p>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-1.5">
            <span className="rounded-[10px] border border-white/8 bg-white/5 px-2 py-1.5 text-[10.5px] leading-4 text-[color:var(--text-muted)]">
              High {weather.high}&deg;
            </span>
            <span className="rounded-[10px] border border-white/8 bg-white/5 px-2 py-1.5 text-[10.5px] leading-4 text-[color:var(--text-muted)]">
              Low {weather.low}&deg;
            </span>
            <span className="rounded-[10px] border border-white/8 bg-white/5 px-2 py-1.5 text-[10.5px] leading-4 text-[color:var(--text-muted)]">
              {rainLabel}
            </span>
          </div>

          {hourlyPreview.length ? (
            <div className="mt-3 grid grid-cols-4 gap-1.5">
              {hourlyPreview.map((hour) => (
                <span key={hour.time} className="rounded-[10px] bg-black/10 px-2 py-1.5 text-center text-[10.5px] leading-4 text-[color:var(--text-muted)]">
                  <span className="block text-[color:var(--text-soft)]">{hour.timeLocal || hour.time}</span>
                  {Number.isFinite(Number(hour.temperature)) ? `${hour.temperature}\u00b0` : hour.condition}
                </span>
              ))}
            </div>
          ) : null}

          {dailyPreview.length ? (
            <div className="mt-3 space-y-1 text-[11px] leading-4 text-[color:var(--text-muted)]">
              {dailyPreview.map((day) => (
                <p key={day.date || day.label} className="truncate">
                  {day.label || day.date} · {Number(day.precipitationChance) >= 25 ? `${day.precipitationChance}% rain` : day.condition} · {day.high}&deg;/{day.low}&deg;
                </p>
              ))}
            </div>
          ) : null}
        </div>

        <div className="min-w-0">
          {weatherState.error ? (
            <p className="mb-1 line-clamp-1 min-w-0 max-w-full text-[10.5px] leading-4 text-amber-100/82">
              {weatherState.error}
            </p>
          ) : null}
          <div className="flex min-w-0 items-center justify-between gap-3">
            <p className="min-w-0 truncate text-[12px] leading-none text-[color:var(--text-muted)]">
              {impactSentence}
            </p>

            <div className="flex shrink-0 items-center gap-2">
              <span
                className={`h-1.5 w-1.5 rounded-full ${statusTone}`}
                aria-label={weatherState.isLoading ? 'Loading weather' : `${statusLabel} weather`}
                title={weatherState.isLoading ? 'Loading weather' : `${statusLabel} weather`}
              />
              <button
                type="button"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/6 text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/12 hover:text-[color:var(--icon-primary)] disabled:cursor-default disabled:opacity-45"
                onClick={onRefresh}
                disabled={isRefreshDisabled}
                aria-label="Refresh weather"
                title={isRefreshDisabled ? 'Live weather is already current' : 'Refresh weather'}
              >
                {createElement(RefreshIcon, {
                  className: `h-3.5 w-3.5 ${weatherState.isLoading ? 'animate-spin' : ''}`,
                  strokeWidth: 1.8,
                })}
              </button>
            </div>
          </div>
        </div>
      </div>
    </GlassCard>
  )
}
