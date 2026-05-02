import {
  createElement,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import GlassCard from './GlassCard.jsx'
import { commonIconMap, focusMetaIconMap, getFocusCategoryIcon } from '../utils/iconMap.js'
import {
  clearActiveFocusSession,
  getDateKey,
  loadActiveFocusSession,
  saveActiveFocusSession,
} from '../utils/dashboardStorage.js'

const TIMER_PRESETS = [15, 25, 45, 60]
const SESSION_CATEGORIES = ['School', 'Coding', 'Project', 'Admin', 'Workout']
const DEFAULT_TIMER_MINUTES = 25
const DEFAULT_CUSTOM_MINUTES = '35'

function createClearedTimerState(currentState = {}) {
  return {
    selectedMinutes: currentState.selectedMinutes ?? DEFAULT_TIMER_MINUTES,
    customMinutes: currentState.customMinutes ?? DEFAULT_CUSTOM_MINUTES,
    selectedCategory: currentState.selectedCategory ?? 'Coding',
    elapsedSeconds: 0,
    isRunning: false,
    sessionId: null,
    startedAt: null,
    pausedAt: null,
    sessionStartedAt: null,
    elapsedBeforePauseSeconds: 0,
    isIndefinite: false,
    dateKey: null,
    restoredShouldComplete: false,
    sessionLabel: '',
  }
}

function getElapsedSecondsForStoredSession(session, now = new Date()) {
  const elapsedBeforePauseSeconds = Math.max(
    0,
    Math.floor(Number(session.elapsedBeforePauseSeconds ?? 0)),
  )

  if (!session.isRunning) {
    return elapsedBeforePauseSeconds
  }

  const startedAtTime = new Date(session.startedAt).getTime()

  if (Number.isNaN(startedAtTime)) {
    return elapsedBeforePauseSeconds
  }

  const elapsedCurrentRunSeconds = Math.max(
    0,
    Math.floor((now.getTime() - startedAtTime) / 1000),
  )

  return elapsedBeforePauseSeconds + elapsedCurrentRunSeconds
}

function createInitialTimerState() {
  const activeSession = loadActiveFocusSession()

  if (!activeSession) {
    return createClearedTimerState()
  }

  const isIndefinite = activeSession.isIndefinite === true
  const durationMinutes = isIndefinite
    ? DEFAULT_TIMER_MINUTES
    : Math.max(1, Math.round(activeSession.durationSeconds / 60))
  const elapsedSeconds = getElapsedSecondsForStoredSession(activeSession)
  const restoredShouldComplete = !isIndefinite && elapsedSeconds >= activeSession.durationSeconds

  return {
    selectedMinutes: durationMinutes,
    customMinutes: String(durationMinutes),
    selectedCategory: activeSession.category ?? 'Coding',
    elapsedSeconds: isIndefinite ? elapsedSeconds : Math.min(elapsedSeconds, activeSession.durationSeconds),
    isRunning: activeSession.isRunning && !restoredShouldComplete,
    sessionId: activeSession.sessionId,
    startedAt: activeSession.startedAt,
    pausedAt: activeSession.pausedAt,
    sessionStartedAt: activeSession.sessionStartedAt,
    elapsedBeforePauseSeconds: activeSession.elapsedBeforePauseSeconds,
    isIndefinite,
    dateKey: activeSession.dateKey,
    restoredShouldComplete,
    sessionLabel: activeSession.label ?? '',
  }
}

function calculateCurrentElapsedSeconds(timerState, targetSeconds, now = new Date()) {
  if (!timerState.isRunning || !timerState.startedAt) {
    return targetSeconds === null
      ? timerState.elapsedSeconds
      : Math.min(timerState.elapsedSeconds, targetSeconds)
  }

  const startedAtTime = new Date(timerState.startedAt).getTime()

  if (Number.isNaN(startedAtTime)) {
    return targetSeconds === null
      ? timerState.elapsedSeconds
      : Math.min(timerState.elapsedSeconds, targetSeconds)
  }

  const currentRunSeconds = Math.max(0, Math.floor((now.getTime() - startedAtTime) / 1000))
  const elapsedSeconds = (timerState.elapsedBeforePauseSeconds ?? 0) + currentRunSeconds

  return targetSeconds === null ? elapsedSeconds : Math.min(elapsedSeconds, targetSeconds)
}

function createSessionId(now = new Date()) {
  return `focus-active-${now.getTime()}`
}

function formatTimer(seconds) {
  const minutes = Math.floor(seconds / 60)
  const remainderSeconds = seconds % 60

  return `${String(minutes).padStart(2, '0')}:${String(remainderSeconds).padStart(2, '0')}`
}

function formatSessionTime(timestamp) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(timestamp))
}

function notifyDesktopFocusComplete(payload) {
  if (typeof window === 'undefined') {
    return
  }

  const desktopApi = window.northlineDesktop

  if (!desktopApi?.isDesktop || typeof desktopApi.notifyFocusComplete !== 'function') {
    return
  }

  try {
    const result = desktopApi.notifyFocusComplete(payload)

    if (result && typeof result.catch === 'function') {
      void result.catch(() => {})
    }
  } catch {
    // Desktop notifications are optional; focus completion should still save.
  }
}

function FocusRing({ minutes, progress }) {
  const radius = 34
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (progress / 100) * circumference

  return (
    <div className="relative flex h-[88px] w-[88px] items-center justify-center">
      <svg className="h-[88px] w-[88px] -rotate-90" viewBox="0 0 88 88" fill="none">
        <circle cx="44" cy="44" r={radius} stroke="rgba(255,255,255,0.12)" strokeWidth="6" />
        <circle
          cx="44"
          cy="44"
          r={radius}
          stroke="rgba(184,200,255,0.96)"
          strokeLinecap="round"
          strokeWidth="6"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[1.6rem] font-medium leading-none text-[color:var(--text-primary)]">
          {minutes}
        </span>
        <span className="mt-1 text-[13px] leading-none text-[color:var(--text-soft)]">
          min
        </span>
      </div>
    </div>
  )
}

const FocusWidget = forwardRef(function FocusWidget({
  focus,
  focusDetails,
  onActiveSessionChange,
  onCompleteSession,
  onGoalChange,
}, ref) {
  const [timerState, setTimerState] = useState(createInitialTimerState)
  const [customGoal, setCustomGoal] = useState(() => String(focus.goalMinutes))
  const [isExpanded, setIsExpanded] = useState(false)
  const completedSessionIdsRef = useRef(new Set())
  const notifiedSessionIdsRef = useRef(new Set())
  const {
    selectedMinutes,
    customMinutes,
    selectedCategory,
    elapsedSeconds,
    isRunning,
    sessionId,
    startedAt,
    pausedAt,
    sessionStartedAt,
    elapsedBeforePauseSeconds,
    isIndefinite,
    dateKey,
    restoredShouldComplete,
    sessionLabel,
  } = timerState

  const CloseIcon = commonIconMap.close
  const GoalIcon = focusMetaIconMap.goal
  const TimerIcon = focusMetaIconMap.main
  const StreakIcon = focusMetaIconMap.streak
  const WeeklyIcon = focusMetaIconMap.weekly

  const targetSeconds = isIndefinite ? null : selectedMinutes * 60
  const compactProgress = Math.min(
    (focus.minutesComplete / Math.max(focus.goalMinutes, 1)) * 100,
    100,
  )
  const sessionProgress = isIndefinite
    ? 100
    : Math.min((elapsedSeconds / targetSeconds) * 100, 100)
  const hasStartedSession = Boolean(sessionId)
  const hasActiveSession = elapsedSeconds > 0
  const hasReachedTarget = !isIndefinite && elapsedSeconds >= targetSeconds
  const timerRunning = isRunning && !hasReachedTarget
  const sessionCountLabel =
    focus.sessionsToday === 1 ? '1 session' : `${focus.sessionsToday} sessions`
  const activeTimerStatus = timerRunning ? 'Running' : hasStartedSession ? 'Paused' : ''
  const activeTimerCaption = isIndefinite ? 'No limit' : `${selectedMinutes} min target`
  const activeTimerDotClass = timerRunning ? 'bg-emerald-300' : 'bg-amber-200'

  useImperativeHandle(
    ref,
    () => ({
      startFromCard(request = {}) {
        if (hasStartedSession && !hasReachedTarget) {
          return 'blocked'
        }

        const now = new Date()
        const nextIsIndefinite = request.indefinite === true
        const requestedMinutes = Number(request.minutes)
        const nextMinutes = Number.isFinite(requestedMinutes)
          ? Math.min(180, Math.max(1, Math.round(requestedMinutes)))
          : DEFAULT_TIMER_MINUTES
        const nextCategory = SESSION_CATEGORIES.includes(request.category)
          ? request.category
          : 'Project'
        const nextLabel = String(request.label || 'Northline focus block')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 120)

        setTimerState((currentState) => ({
          ...createClearedTimerState(currentState),
          selectedMinutes: nextMinutes,
          customMinutes: String(nextMinutes),
          selectedCategory: nextCategory,
          isIndefinite: nextIsIndefinite,
          isRunning: true,
          sessionId: createSessionId(now),
          startedAt: now.toISOString(),
          sessionStartedAt: now.toISOString(),
          dateKey: getDateKey(now),
          sessionLabel: nextLabel,
        }))

        return 'started'
      },
    }),
    [hasReachedTarget, hasStartedSession],
  )

  useEffect(() => {
    if (!timerRunning) {
      return undefined
    }

    const intervalId = window.setInterval(() => {
      setTimerState((currentState) => ({
        ...currentState,
          elapsedSeconds: calculateCurrentElapsedSeconds(
            currentState,
            currentState.isIndefinite ? null : currentState.selectedMinutes * 60,
          ),
        }))
    }, 1000)

    return () => window.clearInterval(intervalId)
  }, [timerRunning])

  useEffect(() => {
    if (!isExpanded) {
      return undefined
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsExpanded(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isExpanded])

  useEffect(() => {
    if (isIndefinite || !hasReachedTarget || !sessionId) {
      return
    }

    if (completedSessionIdsRef.current.has(sessionId)) {
      return
    }

    completedSessionIdsRef.current.add(sessionId)
    clearActiveFocusSession()
    onActiveSessionChange?.(null)

    if (!restoredShouldComplete && !notifiedSessionIdsRef.current.has(sessionId)) {
      notifiedSessionIdsRef.current.add(sessionId)
      notifyDesktopFocusComplete({
        category: selectedCategory,
        label: sessionLabel,
        minutes: selectedMinutes,
      })
    }

    onCompleteSession(selectedMinutes, selectedMinutes, selectedCategory, {
      id: sessionId,
      label: sessionLabel,
    })
    setTimerState((currentState) => createClearedTimerState(currentState))
  }, [
    hasReachedTarget,
    isIndefinite,
    onActiveSessionChange,
    onCompleteSession,
    restoredShouldComplete,
    selectedCategory,
    selectedMinutes,
    sessionLabel,
    sessionId,
  ])

  useEffect(() => {
    if (!hasStartedSession || hasReachedTarget || !sessionId) {
      clearActiveFocusSession()
      return
    }

    saveActiveFocusSession({
      sessionId,
      isRunning: timerRunning,
      isPaused: hasStartedSession && !timerRunning,
      startedAt,
      pausedAt,
      sessionStartedAt,
      durationMinutes: isIndefinite ? null : selectedMinutes,
      durationSeconds: targetSeconds,
      isIndefinite,
      elapsedBeforePauseSeconds: timerRunning ? elapsedBeforePauseSeconds : elapsedSeconds,
      category: selectedCategory,
      label: sessionLabel,
      goalMinutes: focus.goalMinutes,
      dateKey,
      updatedAt: new Date().toISOString(),
    })
  }, [
    dateKey,
    elapsedBeforePauseSeconds,
    elapsedSeconds,
    focus.goalMinutes,
    hasStartedSession,
    hasReachedTarget,
    isIndefinite,
    pausedAt,
    selectedCategory,
    selectedMinutes,
    sessionLabel,
    sessionId,
    sessionStartedAt,
    startedAt,
    targetSeconds,
    timerRunning,
  ])

  useEffect(() => {
    if (!hasStartedSession || hasReachedTarget || !sessionId) {
      onActiveSessionChange?.(null)
      return
    }

    onActiveSessionChange?.({
      sessionId,
      elapsedSeconds,
      durationMinutes: isIndefinite ? null : selectedMinutes,
      durationSeconds: targetSeconds,
      isIndefinite,
      isRunning: timerRunning,
      isPaused: hasStartedSession && !timerRunning,
      category: selectedCategory,
      label: sessionLabel,
      dateKey: dateKey ?? getDateKey(new Date(sessionStartedAt ?? startedAt ?? Date.now())),
    })
  }, [
    dateKey,
    elapsedSeconds,
    hasStartedSession,
    hasReachedTarget,
    isIndefinite,
    onActiveSessionChange,
    selectedCategory,
    selectedMinutes,
    sessionLabel,
    sessionId,
    sessionStartedAt,
    startedAt,
    targetSeconds,
    timerRunning,
  ])

  const categoryBreakdown = useMemo(() => {
    return SESSION_CATEGORIES.map((category) => ({
      category,
      minutes: focusDetails.recentWeekSessions
        .filter((session) => (session.category ?? 'Coding') === category)
        .reduce((totalMinutes, session) => totalMinutes + session.minutes, 0),
    })).filter((entry) => entry.minutes > 0)
  }, [focusDetails.recentWeekSessions])

  const handlePresetSelect = (minutes) => {
    clearActiveFocusSession()
    onActiveSessionChange?.(null)
    setTimerState((currentState) => ({
      ...createClearedTimerState(currentState),
      selectedMinutes: minutes,
      customMinutes: String(minutes),
      isIndefinite: false,
    }))
  }

  const handleIndefiniteSelect = () => {
    clearActiveFocusSession()
    onActiveSessionChange?.(null)
    setTimerState((currentState) => ({
      ...createClearedTimerState(currentState),
      selectedMinutes: currentState.selectedMinutes,
      customMinutes: currentState.customMinutes,
      isIndefinite: true,
    }))
  }

  const handleApplyCustomMinutes = () => {
    const parsedMinutes = Number(customMinutes)

    if (!Number.isFinite(parsedMinutes) || parsedMinutes < 1) {
      return
    }

    const nextMinutes = Math.min(180, Math.round(parsedMinutes))
    clearActiveFocusSession()
    onActiveSessionChange?.(null)
    setTimerState((currentState) => ({
      ...createClearedTimerState(currentState),
      selectedMinutes: nextMinutes,
      customMinutes: String(nextMinutes),
      isIndefinite: false,
    }))
  }

  const handleApplyGoal = () => {
    const parsedGoal = Number(customGoal)

    if (!Number.isFinite(parsedGoal) || parsedGoal < 30) {
      return
    }

    const nextGoal = Math.min(600, Math.round(parsedGoal))
    setCustomGoal(String(nextGoal))
    onGoalChange(nextGoal)
  }

  const handleToggleTimer = () => {
    const now = new Date()

    if (hasReachedTarget) {
      setTimerState((currentState) => ({
        ...createClearedTimerState(currentState),
        isRunning: true,
        sessionId: createSessionId(now),
        startedAt: now.toISOString(),
        sessionStartedAt: now.toISOString(),
        dateKey: getDateKey(now),
      }))
      return
    }

    setTimerState((currentState) => {
      if (currentState.isRunning) {
        const currentElapsedSeconds = calculateCurrentElapsedSeconds(
          currentState,
          currentState.isIndefinite ? null : currentState.selectedMinutes * 60,
          now,
        )

        return {
          ...currentState,
          elapsedSeconds: currentElapsedSeconds,
          isRunning: false,
          pausedAt: now.toISOString(),
          elapsedBeforePauseSeconds: currentElapsedSeconds,
        }
      }

      return {
        ...currentState,
        isRunning: true,
        sessionId: currentState.sessionId ?? createSessionId(now),
        startedAt: now.toISOString(),
        pausedAt: null,
        sessionStartedAt: currentState.sessionStartedAt ?? now.toISOString(),
        elapsedBeforePauseSeconds: currentState.elapsedSeconds,
        dateKey: currentState.dateKey ?? getDateKey(now),
      }
    })
  }

  const handleResetTimer = () => {
    clearActiveFocusSession()
    onActiveSessionChange?.(null)
    setTimerState((currentState) => createClearedTimerState(currentState))
  }

  const handleComplete = () => {
    if (!hasActiveSession && !hasReachedTarget) {
      return
    }

    const finalElapsedSeconds = calculateCurrentElapsedSeconds(timerState, targetSeconds, new Date())
    const completedMinutes = hasReachedTarget
      ? selectedMinutes
      : Math.max(1, Math.ceil(finalElapsedSeconds / 60))
    const targetMinutes = isIndefinite ? completedMinutes : selectedMinutes

    const completedSessionId = sessionId ?? createSessionId()

    completedSessionIdsRef.current.add(completedSessionId)
    clearActiveFocusSession()
    onActiveSessionChange?.(null)
    onCompleteSession(completedMinutes, targetMinutes, selectedCategory, {
      id: completedSessionId,
      label: sessionLabel,
    })
    setTimerState((currentState) => createClearedTimerState(currentState))
  }

  return (
    <>
      <GlassCard className="aspect-[1.04/1] h-auto min-h-0 rounded-[18px] border-white/12 bg-white/7 p-0 shadow-[0_12px_30px_rgba(0,0,0,0.10)]">
        <button
          type="button"
          className="flex h-full w-full flex-col gap-2.5 rounded-[18px] text-left transition duration-300"
          onClick={() => setIsExpanded(true)}
          aria-label="Open focus studio"
        >
          <div className="flex w-full items-start justify-between gap-3">
            <p className="text-[13px] font-medium leading-tight text-[color:var(--text-primary)]">
              Focus Time
            </p>
            <TimerIcon className="h-4 w-4 shrink-0 text-[color:var(--icon-soft)]" strokeWidth={1.8} />
          </div>

          <div className="flex flex-1 items-center justify-center py-1">
            <FocusRing minutes={focus.minutesComplete} progress={compactProgress} />
          </div>

          <div className="flex w-full min-w-0 items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="whitespace-nowrap text-[12px] font-medium leading-tight text-[color:var(--text-primary)]">
                Goal {focus.goalMinutes} min
              </p>
              <p className="mt-0.5 truncate whitespace-nowrap text-[11px] leading-tight text-[color:var(--text-muted)]">
                {hasStartedSession && sessionLabel ? sessionLabel : `${sessionCountLabel} today`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-[color:var(--text-soft)]">
              <span className="inline-flex items-center gap-1">
                <StreakIcon className="h-3.5 w-3.5 text-[color:var(--icon-soft)]" strokeWidth={1.8} />
                {focus.streakDays}d
              </span>
              <span className="inline-flex items-center gap-1">
                <WeeklyIcon className="h-3.5 w-3.5 text-[color:var(--icon-soft)]" strokeWidth={1.8} />
                {focusDetails.weeklyMinutes}m
              </span>
            </div>
          </div>
        </button>
      </GlassCard>

      {isExpanded ? (
        <div className="fixed inset-0 z-40" onClick={() => setIsExpanded(false)}>
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-slate-950/55 backdrop-blur-[2px]"
          />

          <div className="absolute inset-x-4 bottom-4 top-4 flex items-end justify-center sm:inset-x-6 sm:bottom-6 sm:top-6">
            <section
              aria-labelledby="focus-panel-title"
              aria-modal="true"
              className="glass-panel signal-fade-up relative flex h-full w-full max-w-[64rem] flex-col overflow-hidden rounded-[34px] border border-[color:var(--panel-border)] bg-[color:var(--panel-bg-strong)] shadow-[var(--panel-shadow)] backdrop-blur-2xl"
              onClick={(event) => event.stopPropagation()}
              role="dialog"
            >
              <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-5 sm:px-6">
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-[0.24em] text-[color:var(--text-soft)]">
                    Focus studio
                  </p>
                  <h2
                    id="focus-panel-title"
                    className="mt-3 font-[var(--font-display)] text-4xl font-semibold tracking-[-0.05em] text-[color:var(--text-primary)]"
                  >
                    Protect the next block
                  </h2>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-[color:var(--text-muted)]">
                    Start a session quickly, tune your daily goal, and keep a short local history
                    of what actually moved the day forward.
                  </p>
                </div>

                <div className="flex shrink-0 items-start gap-3">
                  {hasStartedSession ? (
                    <div className="min-w-[8.25rem] rounded-[22px] border border-white/10 bg-[color:var(--surface-soft)] px-3.5 py-3 text-right shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                      <div className="flex items-center justify-end gap-2">
                        <span className={`h-1.5 w-1.5 rounded-full ${activeTimerDotClass}`} />
                        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-soft)]">
                          {activeTimerStatus}
                        </p>
                      </div>
                      <p className="mt-1.5 font-[var(--font-display)] text-2xl font-semibold leading-none tracking-normal text-[color:var(--text-primary)]">
                        {formatTimer(elapsedSeconds)}
                      </p>
                      <p className="mt-1 text-[11px] leading-none text-[color:var(--text-muted)]">
                        {activeTimerCaption}
                      </p>
                    </div>
                  ) : null}

                  <button
                    type="button"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 text-[color:var(--icon-primary)] transition duration-200 hover:border-white/20"
                    onClick={() => setIsExpanded(false)}
                    aria-label="Close focus panel"
                    title="Close"
                  >
                    <CloseIcon className="h-4 w-4" strokeWidth={1.8} />
                  </button>
                </div>
              </div>

              <div className="signal-scrollbar flex-1 overflow-y-auto px-5 py-5 sm:px-6">
                <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
                  <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-4">
                      <div className="rounded-[24px] border border-white/10 bg-[color:var(--surface-soft)] p-4">
                        <div className="flex items-center gap-2 text-[color:var(--icon-soft)]">
                          <TimerIcon className="h-4 w-4" strokeWidth={1.8} />
                          <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--text-soft)]">
                            Today
                          </p>
                        </div>
                        <p className="mt-2 text-3xl font-semibold text-[color:var(--text-primary)]">
                          {focus.minutesComplete}
                        </p>
                        <p className="mt-1 text-sm text-[color:var(--text-muted)]">minutes</p>
                      </div>
                      <div className="rounded-[24px] border border-white/10 bg-[color:var(--surface-soft)] p-4">
                        <div className="flex items-center gap-2 text-[color:var(--icon-soft)]">
                          <GoalIcon className="h-4 w-4" strokeWidth={1.8} />
                          <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--text-soft)]">
                            Goal
                          </p>
                        </div>
                        <p className="mt-2 text-3xl font-semibold text-[color:var(--text-primary)]">
                          {focus.goalMinutes}
                        </p>
                        <p className="mt-1 text-sm text-[color:var(--text-muted)]">minutes</p>
                      </div>
                      <div className="rounded-[24px] border border-white/10 bg-[color:var(--surface-soft)] p-4">
                        <div className="flex items-center gap-2 text-[color:var(--icon-soft)]">
                          <WeeklyIcon className="h-4 w-4" strokeWidth={1.8} />
                          <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--text-soft)]">
                            Week
                          </p>
                        </div>
                        <p className="mt-2 text-3xl font-semibold text-[color:var(--text-primary)]">
                          {focusDetails.weeklyMinutes}
                        </p>
                        <p className="mt-1 text-sm text-[color:var(--text-muted)]">minutes</p>
                      </div>
                      <div className="rounded-[24px] border border-white/10 bg-[color:var(--surface-soft)] p-4">
                        <div className="flex items-center gap-2 text-[color:var(--icon-soft)]">
                          <StreakIcon className="h-4 w-4" strokeWidth={1.8} />
                          <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--text-soft)]">
                            Streak
                          </p>
                        </div>
                        <p className="mt-2 text-3xl font-semibold text-[color:var(--text-primary)]">
                          {focus.streakDays}
                        </p>
                        <p className="mt-1 text-sm text-[color:var(--text-muted)]">days</p>
                      </div>
                    </div>

                    <div className="rounded-[30px] border border-white/10 bg-black/10 p-5">
                      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
                        <label className="rounded-[24px] border border-white/10 bg-white/6 px-4 py-3">
                          <div className="flex items-center gap-2 text-[color:var(--icon-soft)]">
                            <GoalIcon className="h-4 w-4" strokeWidth={1.8} />
                            <span className="text-[11px] uppercase tracking-[0.2em] text-[color:var(--text-soft)]">
                              Daily focus goal
                            </span>
                          </div>
                          <div className="mt-2 flex items-center gap-3">
                            <input
                              type="number"
                              min="30"
                              max="600"
                              step="5"
                              value={customGoal}
                              onChange={(event) => setCustomGoal(event.target.value)}
                              className="w-full bg-transparent text-base text-[color:var(--text-primary)] outline-none"
                            />
                            <span className="text-sm text-[color:var(--text-soft)]">min</span>
                          </div>
                        </label>
                        <button
                          type="button"
                          className="rounded-full border border-white/10 px-5 py-3 text-sm text-[color:var(--text-primary)] transition duration-200 hover:border-white/20"
                          onClick={handleApplyGoal}
                        >
                          Save goal
                        </button>
                      </div>
                    </div>

                    <div className="rounded-[30px] border border-white/10 bg-black/10 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium text-[color:var(--text-primary)]">
                            Quick start focus
                          </p>
                          <p className="mt-1 text-sm text-[color:var(--text-muted)]">
                            Use a preset, a custom duration, or a no-timer session.
                          </p>
                        </div>
                        <div className="rounded-full border border-white/10 px-4 py-2 text-sm font-medium text-[color:var(--text-primary)]">
                          {formatTimer(elapsedSeconds)}
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap gap-2">
                        {TIMER_PRESETS.map((minutes) => (
                          <button
                            key={minutes}
                            type="button"
                            className={`rounded-full border px-3 py-2 text-sm transition duration-200 ${
                              !isIndefinite && selectedMinutes === minutes
                                ? 'border-sky-300/30 bg-sky-300/12 text-[color:var(--text-primary)]'
                                : 'border-white/10 bg-white/6 text-[color:var(--text-muted)] hover:border-white/20 hover:text-[color:var(--text-primary)]'
                            }`}
                            onClick={() => handlePresetSelect(minutes)}
                          >
                            {minutes} min
                          </button>
                        ))}
                        <button
                          type="button"
                          className={`rounded-full border px-3 py-2 text-sm transition duration-200 ${
                            isIndefinite
                              ? 'border-sky-300/30 bg-sky-300/12 text-[color:var(--text-primary)]'
                              : 'border-white/10 bg-white/6 text-[color:var(--text-muted)] hover:border-white/20 hover:text-[color:var(--text-primary)]'
                          }`}
                          onClick={handleIndefiniteSelect}
                        >
                          Indefinite
                        </button>
                      </div>

                      <label className="mt-4 block rounded-[24px] border border-white/10 bg-white/6 px-4 py-3">
                        <span className="text-[11px] uppercase tracking-[0.2em] text-[color:var(--text-soft)]">
                          Session label
                        </span>
                        <input
                          type="text"
                          value={sessionLabel}
                          onChange={(event) =>
                            setTimerState((currentState) => ({
                              ...currentState,
                              sessionLabel: event.target.value.slice(0, 120),
                            }))
                          }
                          placeholder="Focus block"
                          className="mt-2 w-full bg-transparent text-base text-[color:var(--text-primary)] outline-none placeholder:text-[color:var(--text-soft)]"
                        />
                      </label>

                      <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
                        <label className="rounded-[24px] border border-white/10 bg-white/6 px-4 py-3">
                          <span className="text-[11px] uppercase tracking-[0.2em] text-[color:var(--text-soft)]">
                            Custom duration
                          </span>
                          <div className="mt-2 flex items-center gap-3">
                            <input
                              type="number"
                              min="1"
                              max="180"
                              value={customMinutes}
                              onChange={(event) =>
                                setTimerState((currentState) => ({
                                  ...currentState,
                                  customMinutes: event.target.value,
                                }))
                              }
                              className="w-full bg-transparent text-base text-[color:var(--text-primary)] outline-none"
                            />
                            <span className="text-sm text-[color:var(--text-soft)]">min</span>
                          </div>
                        </label>
                        <button
                          type="button"
                          className="rounded-full border border-white/10 px-5 py-3 text-sm text-[color:var(--text-primary)] transition duration-200 hover:border-white/20"
                          onClick={handleApplyCustomMinutes}
                        >
                          Apply
                        </button>
                      </div>

                      <div className="mt-4">
                        <p className="text-[11px] uppercase tracking-[0.2em] text-[color:var(--text-soft)]">
                          Session category
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {SESSION_CATEGORIES.map((category) => (
                            <button
                              key={category}
                              type="button"
                              className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-sm transition duration-200 ${
                                selectedCategory === category
                                  ? 'border-white/18 bg-white/14 text-[color:var(--text-primary)]'
                                  : 'border-white/10 bg-white/6 text-[color:var(--text-muted)] hover:border-white/18 hover:text-[color:var(--text-primary)]'
                              }`}
                              onClick={() =>
                                setTimerState((currentState) => ({
                                  ...currentState,
                                  selectedCategory: category,
                                }))
                              }
                            >
                              {createElement(getFocusCategoryIcon(category), {
                                className: 'h-4 w-4',
                                strokeWidth: 1.8,
                              })}
                              <span>{category}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/8">
                        <div
                          className="h-full rounded-full bg-[color:var(--accent)] transition-[width] duration-300"
                          style={{ width: `${sessionProgress}%` }}
                        />
                      </div>

                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="rounded-full bg-[color:var(--accent)] px-5 py-3 text-sm font-semibold text-slate-950 transition duration-200 hover:-translate-y-0.5 hover:brightness-105"
                          onClick={handleToggleTimer}
                        >
                          {timerRunning
                            ? 'Pause timer'
                            : hasStartedSession
                              ? 'Resume timer'
                              : isIndefinite
                                ? 'Start no timer'
                                : 'Start timer'}
                        </button>
                        <button
                          type="button"
                          className="rounded-full border border-white/10 px-5 py-3 text-sm text-[color:var(--text-primary)] transition duration-200 hover:border-white/20 disabled:cursor-not-allowed disabled:opacity-50"
                          onClick={handleComplete}
                          disabled={!hasActiveSession && !hasReachedTarget}
                        >
                          {hasReachedTarget
                            ? `Log ${selectedMinutes} min`
                            : isIndefinite
                              ? 'Stop and log'
                              : 'Complete session'}
                        </button>
                        <button
                          type="button"
                          className="rounded-full border border-white/10 px-5 py-3 text-sm text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
                          onClick={handleResetTimer}
                        >
                          Reset
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="rounded-[30px] border border-white/10 bg-black/10 p-5">
                      <p className="text-sm font-medium text-[color:var(--text-primary)]">
                        Weekly distribution
                      </p>
                      <p className="mt-1 text-sm text-[color:var(--text-muted)]">
                        A soft view of where your time has gone recently.
                      </p>
                      <div className="mt-4 space-y-3">
                        {categoryBreakdown.length ? (
                          categoryBreakdown.map((entry) => (
                            <div key={entry.category} className="space-y-2">
                              <div className="flex items-center justify-between gap-3 text-sm">
                                <div className="flex min-w-0 items-center gap-2">
                                  {createElement(getFocusCategoryIcon(entry.category), {
                                    className: 'h-4 w-4 shrink-0 text-[color:var(--icon-soft)]',
                                    strokeWidth: 1.8,
                                  })}
                                  <span className="truncate text-[color:var(--text-primary)]">
                                    {entry.category}
                                  </span>
                                </div>
                                <span className="text-[color:var(--text-soft)]">
                                  {entry.minutes} min
                                </span>
                              </div>
                              <div className="h-2 overflow-hidden rounded-full bg-white/8">
                                <div
                                  className="h-full rounded-full bg-[color:var(--accent-strong)]"
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      (entry.minutes / Math.max(focusDetails.weeklyMinutes, 1)) *
                                        100,
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>
                          ))
                        ) : (
                          <p className="text-sm leading-6 text-[color:var(--text-muted)]">
                            Your weekly category mix will appear here as local focus sessions are
                            logged.
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="rounded-[30px] border border-white/10 bg-black/10 p-5">
                      <p className="text-sm font-medium text-[color:var(--text-primary)]">
                        Recent history
                      </p>
                      <p className="mt-1 text-sm text-[color:var(--text-muted)]">
                        The most recent completed sessions from local storage.
                      </p>
                      <div className="mt-4 space-y-3">
                        {focusDetails.recentHistory.length ? (
                          focusDetails.recentHistory.map((session) => (
                            <div
                              key={session.id}
                              className="rounded-[22px] border border-white/10 bg-white/5 px-4 py-3"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="flex min-w-0 items-center gap-2 text-sm font-medium text-[color:var(--text-primary)]">
                                    {createElement(getFocusCategoryIcon(session.category), {
                                      className: 'h-4 w-4 shrink-0 text-[color:var(--icon-soft)]',
                                      strokeWidth: 1.8,
                                    })}
                                    <span className="truncate">
                                      {session.label || `${session.minutes} min ${session.category ?? 'Focus'}`}
                                    </span>
                                  </p>
                                  <p className="mt-1 text-xs text-[color:var(--text-soft)]">
                                    {session.label
                                      ? `${session.minutes} min ${session.category ?? 'Focus'} / target ${session.targetMinutes} min`
                                      : `Target ${session.targetMinutes} min`}
                                  </p>
                                </div>
                                <span className="text-xs text-[color:var(--text-soft)]">
                                  {formatSessionTime(session.completedAt)}
                                </span>
                              </div>
                            </div>
                          ))
                        ) : (
                          <p className="text-sm leading-6 text-[color:var(--text-muted)]">
                            Complete a focus block and it will appear here.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      ) : null}
    </>
  )
})

export default FocusWidget
