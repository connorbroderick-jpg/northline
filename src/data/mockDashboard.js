export const suggestionCategories = [
  'All',
  'Urgent',
  'Admin',
  'School',
  'Projects',
  'Health',
  'Campus',
  'Food',
  'Skills',
]

export const mockWeather = {
  location: 'Concord, NH',
  condition: 'Partly cloudy',
  temperature: 72,
  high: 76,
  low: 63,
  accent: 'clear',
  isFallbackLocation: true,
}

export const mockFocus = {
  minutesComplete: 185,
  goalMinutes: 240,
  sessionsToday: 3,
  streakDays: 6,
  nextBlock: '2:30 PM - Strategy sprint',
  winRate: '77%',
}

export const dashboardQuote = {
  text: 'Clarity compounds when your environment helps the next good decision happen faster.',
  author: 'Northline daily note',
}

export const aiPromptPresets = [
  'Turn my top three priorities into a calm, realistic afternoon plan.',
  'Draft a 15-minute reset routine before my next focus block.',
  'Summarize today into a short momentum note I can revisit tonight.',
]

export const mockDataSources = [
  {
    name: 'Todoist',
    status: 'future',
    statusLabel: 'Future',
    lastSynced: null,
    usedForSuggestions: true,
    role: 'Tasks',
    description:
      'Would surface stale tasks, due-soon items, and friction-heavy to-dos that deserve suggestion feed priority.',
  },
  {
    name: 'Google Calendar',
    status: 'future',
    statusLabel: 'Future',
    lastSynced: null,
    usedForSuggestions: true,
    role: 'Time blocks',
    description:
      'Would provide open work blocks, meeting pressure, and scheduling context for focus and pacing suggestions.',
  },
  {
    name: 'Google Sheets',
    status: 'future',
    statusLabel: 'Future',
    lastSynced: null,
    usedForSuggestions: true,
    role: 'Projects',
    description:
      'Would eventually supply project pacing, assignment tracking, and structured planning data instead of a separate tracker inside Northline.',
  },
  {
    name: 'Weather',
    status: 'mock',
    statusLabel: 'Mock',
    lastSynced: '2026-04-27T18:42:00.000Z',
    usedForSuggestions: true,
    role: 'Environment',
    description:
      'Currently powers the weather widget and can load live forecast data in the browser, with mock fallback if the request fails.',
  },
  {
    name: 'Brown Events',
    status: 'future',
    statusLabel: 'Future',
    lastSynced: null,
    usedForSuggestions: true,
    role: 'Campus events',
    description:
      'Would provide relevant campus events and help the feed suggest optional opportunities that fit real schedule openings.',
  },
  {
    name: 'Dining Menus',
    status: 'future',
    statusLabel: 'Future',
    lastSynced: null,
    usedForSuggestions: true,
    role: 'Food timing',
    description:
      'Would support meal timing and low-friction dining suggestions that protect energy and focus windows.',
  },
  {
    name: 'WHOOP',
    status: 'not_connected',
    statusLabel: 'Not connected',
    lastSynced: null,
    usedForSuggestions: false,
    role: 'Recovery',
    description:
      'Would eventually add recovery-aware timing signals for workouts, rest, and energy-sensitive planning.',
  },
  {
    name: 'OpenAI',
    status: 'future',
    statusLabel: 'Future',
    lastSynced: null,
    usedForSuggestions: false,
    role: 'AI generation',
    description:
      'Would power real prompt completions and suggestion generation later, but the dashboard is currently local-only and mocked.',
  },
]

export const mockSuggestions = [
  {
    id: 'todoist-stale-review',
    category: 'Urgent',
    tone: 'Overdue signal',
    urgency: 3,
    title: 'A stale task is still blocking your next move',
    summary:
      'A future Todoist sync would likely surface one neglected task that keeps slipping. The dashboard is flagging it as the highest-friction item in the queue.',
    detail:
      'Treat this like a realism prompt for the future product. One stale task can distort the whole day when it stays vague, so the ideal behavior is to rewrite it into a single visible next action.',
    bullets: [
      'Rename the task into one concrete action',
      'Give it a tighter due window instead of leaving it floating',
      'Decide whether it belongs in today or should be archived',
    ],
    actionLabel: 'Triage the task',
    source: 'Todoist later',
    sourceStatus: 'Future task sync',
    estimatedTime: '8 min',
    dueDate: '2026-04-27T16:30:00.000Z',
    createdAt: '2026-04-27T17:52:00.000Z',
  },
  {
    id: 'brown-onboarding-admin',
    category: 'Admin',
    tone: 'Time sensitive',
    urgency: 3,
    title: 'Brown onboarding form still needs a final pass',
    summary:
      'There is a likely admin loose end in your Brown setup flow. The future dashboard should catch this before it turns into a same-day scramble.',
    detail:
      'This is the kind of item that often looks small until it blocks everything else. The product should eventually pull deadlines and reminder context automatically, but for now the mock feed is surfacing it directly.',
    bullets: [
      'Check whether any signature or upload step is missing',
      'Verify the submission cutoff before dinner',
      'Leave a note if follow-up from staff is needed',
    ],
    actionLabel: 'Finish the admin pass',
    source: 'Mock',
    sourceStatus: 'Brown placeholder',
    estimatedTime: '12 min',
    dueDate: '2026-04-27T20:00:00.000Z',
    createdAt: '2026-04-27T17:35:00.000Z',
  },
  {
    id: 'calendar-open-block',
    category: 'Projects',
    tone: 'Opportunity window',
    urgency: 2,
    title: 'A clean calendar block is open this afternoon',
    summary:
      'Your future calendar integration would likely show a 90-minute open pocket that is ideal for moving one important project forward.',
    detail:
      'This feed should eventually combine time availability with project pressure. For now the mock version is nudging you toward protecting open time instead of letting shallow tasks fill it.',
    bullets: [
      'Choose one project deliverable before the block starts',
      'Use the AI prompt box to define the win condition',
      'Keep admin tasks out of the block entirely',
    ],
    actionLabel: 'Protect the block',
    source: 'Calendar later',
    sourceStatus: 'Future calendar sync',
    estimatedTime: '90 min',
    dueDate: '2026-04-27T18:30:00.000Z',
    createdAt: '2026-04-27T17:20:00.000Z',
  },
  {
    id: 'assignment-tracker-placeholder',
    category: 'School',
    tone: 'Academic pressure',
    urgency: 3,
    title: 'Assignment tracker should probably surface one due-soon deliverable',
    summary:
      'The future school view needs to make due-soon coursework impossible to miss. This mock card represents that missing assignment signal.',
    detail:
      'The command center should eventually reconcile course deadlines, pacing, and available work blocks. Today this placeholder exists to keep the interface honest about where academic pressure would appear.',
    bullets: [
      'Identify the next assignment with real deadline risk',
      'Estimate the smallest useful work session',
      'Pair it with the next open calendar block',
    ],
    actionLabel: 'Review school deadlines',
    source: 'Sheets later',
    sourceStatus: 'Assignment placeholder',
    estimatedTime: '25 min',
    dueDate: '2026-04-28T03:00:00.000Z',
    createdAt: '2026-04-27T17:48:00.000Z',
  },
  {
    id: 'topic-review-placeholder',
    category: 'School',
    tone: 'Retention nudge',
    urgency: 2,
    title: 'One topic review session would prevent drift',
    summary:
      'Future academic tracking should notice when a class topic has not been revisited in several days and suggest a short review loop.',
    detail:
      'This is less about urgent deadlines and more about staying ahead. The product should eventually recommend review work when you still have room to absorb it calmly.',
    bullets: [
      'Pick one topic that still feels fuzzy',
      'Review notes for a short focused pass',
      'End with a one-sentence summary to lock it in',
    ],
    actionLabel: 'Do the topic review',
    source: 'Mock',
    sourceStatus: 'Study placeholder',
    estimatedTime: '20 min',
    dueDate: null,
    createdAt: '2026-04-27T17:10:00.000Z',
  },
  {
    id: 'project-pacing-placeholder',
    category: 'Projects',
    tone: 'Pacing insight',
    urgency: 2,
    title: 'Project pacing looks fine, but the middle milestone needs attention',
    summary:
      'The future Google Sheets project feed should show pacing, not just status. This placeholder highlights the kind of early warning that belongs here.',
    detail:
      'Instead of another tracker inside Northline, project data will eventually come from Google Sheets. Until that exists, this card represents how pacing guidance should feel: specific, quiet, and actionable.',
    bullets: [
      'Check whether the next milestone is truly on track',
      'Write down the one dependency that could slip',
      'Use the next project block to reduce schedule ambiguity',
    ],
    actionLabel: 'Review project pacing',
    source: 'Sheets later',
    sourceStatus: 'Future pacing signal',
    estimatedTime: '18 min',
    dueDate: '2026-04-30T17:00:00.000Z',
    createdAt: '2026-04-27T16:55:00.000Z',
  },
  {
    id: 'workout-timing',
    category: 'Health',
    tone: 'Recovery-aware',
    urgency: 2,
    title: 'There is still a good window for movement tonight',
    summary:
      'A short workout or walk will likely fit better after the main focus block than before it. The command center should help make that timing decision feel easy.',
    detail:
      'This is the kind of personal rhythm suggestion the dashboard can eventually get very good at: not just recommending movement, but recommending it at the time you are most likely to follow through.',
    bullets: [
      'Keep the workout short and realistic',
      'Avoid placing it right before your highest-focus block',
      'Treat a walk as a win if energy is low',
    ],
    actionLabel: 'Plan the workout slot',
    source: 'Mock',
    sourceStatus: 'Health timing placeholder',
    estimatedTime: '30 min',
    dueDate: '2026-04-27T23:00:00.000Z',
    createdAt: '2026-04-27T16:40:00.000Z',
  },
  {
    id: 'skill-building',
    category: 'Skills',
    tone: 'Long-term compounding',
    urgency: 1,
    title: 'A small skill-building block would pay off tonight',
    summary:
      'If energy remains after required work, this is a good day for a short deliberate practice session instead of passive scrolling.',
    detail:
      'The future dashboard should preserve space for compounding effort, not just urgent tasks. This kind of suggestion keeps long-term growth visible alongside short-term pressure.',
    bullets: [
      'Pick one tiny exercise, not a full course',
      'Cap the session so it stays easy to start',
      'Capture one takeaway before you stop',
    ],
    actionLabel: 'Schedule the skill block',
    source: 'Mock',
    sourceStatus: 'Growth placeholder',
    estimatedTime: '20 min',
    dueDate: null,
    createdAt: '2026-04-27T16:18:00.000Z',
  },
  {
    id: 'brown-campus-event',
    category: 'Campus',
    tone: 'Optional but timely',
    urgency: 1,
    title: 'A Brown campus event placeholder fits your open evening',
    summary:
      'A future campus feed could surface events that actually match your schedule instead of burying them in email or scattered calendars.',
    detail:
      'This placeholder represents a lighter-weight recommendation engine. Not every card should be urgent; some should simply help you use available time more intentionally.',
    bullets: [
      'Check whether the event aligns with your energy tonight',
      'Skip it if it fragments deeper work',
      'Go only if the event supports a real goal or relationship',
    ],
    actionLabel: 'Review the event',
    source: 'Web later',
    sourceStatus: 'Campus event placeholder',
    estimatedTime: '45 min',
    dueDate: '2026-04-27T23:30:00.000Z',
    createdAt: '2026-04-27T15:58:00.000Z',
  },
  {
    id: 'dining-hall-placeholder',
    category: 'Food',
    tone: 'Energy support',
    urgency: 1,
    title: 'A dining hall placeholder should help you avoid the late-energy dip',
    summary:
      'Food planning belongs in the dashboard when it protects focus. A timely meal suggestion can prevent the second half of the day from getting flatter than it needs to be.',
    detail:
      'This feed should eventually connect timing, energy, and location. For now the mock version simply nudges you to plan food before hunger starts steering the schedule.',
    bullets: [
      'Pick the meal window before your next long block',
      'Favor the option with the lowest friction to reach',
      'Use it as a real break rather than a screen-side meal',
    ],
    actionLabel: 'Plan dinner timing',
    source: 'Web later',
    sourceStatus: 'Dining placeholder',
    estimatedTime: '35 min',
    dueDate: '2026-04-27T22:00:00.000Z',
    createdAt: '2026-04-27T15:42:00.000Z',
  },
]
