export const APPLICATION_PLANNING_STATES = Object.freeze({
  activeDeadline: 'active_deadline',
  waiting: 'waiting',
  interviewPrep: 'interview_prep',
  decisionNeeded: 'decision_needed',
  completed: 'completed',
})

function normalizeStatusText(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
}

export function getApplicationPlanningState(status) {
  const text = normalizeStatusText(status)

  if (!text) {
    return APPLICATION_PLANNING_STATES.activeDeadline
  }

  if (/\b(interviewing|interview)\b/.test(text)) {
    return APPLICATION_PLANNING_STATES.interviewPrep
  }

  if (/\boffer(?:ed)?\b/.test(text)) {
    return APPLICATION_PLANNING_STATES.decisionNeeded
  }

  if (/\b(withdrawn|declined|accepted)\b/.test(text)) {
    return APPLICATION_PLANNING_STATES.completed
  }

  if (/\b(submitted|reviewing|under review|pending review)\b/.test(text)) {
    return APPLICATION_PLANNING_STATES.waiting
  }

  if (/\b(considering|in progress|active|working|drafting|follow up|follow-up)\b/.test(text)) {
    return APPLICATION_PLANNING_STATES.activeDeadline
  }

  return APPLICATION_PLANNING_STATES.activeDeadline
}

export function getApplicationPlanningLabel(status) {
  switch (getApplicationPlanningState(status)) {
    case APPLICATION_PLANNING_STATES.waiting:
      return 'Waiting'
    case APPLICATION_PLANNING_STATES.interviewPrep:
      return 'Interview prep'
    case APPLICATION_PLANNING_STATES.decisionNeeded:
      return 'Decision needed'
    case APPLICATION_PLANNING_STATES.completed:
      return 'Completed'
    case APPLICATION_PLANNING_STATES.activeDeadline:
    default:
      return 'Active deadline'
  }
}

export function isApplicationWaitingState(status) {
  return getApplicationPlanningState(status) === APPLICATION_PLANNING_STATES.waiting
}

export function isApplicationCompletedState(status) {
  return getApplicationPlanningState(status) === APPLICATION_PLANNING_STATES.completed
}

export function canApplicationCreateActiveDeadline(status) {
  return getApplicationPlanningState(status) === APPLICATION_PLANNING_STATES.activeDeadline
}

export function canApplicationCreatePrepOrDecision(status) {
  const state = getApplicationPlanningState(status)
  return state === APPLICATION_PLANNING_STATES.interviewPrep ||
    state === APPLICATION_PLANNING_STATES.decisionNeeded
}
