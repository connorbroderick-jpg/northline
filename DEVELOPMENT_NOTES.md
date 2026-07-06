# Development Notes

## Current Architecture

The app is a React + Vite frontend with most view-state coordinated in `src/App.jsx`, plus a minimal Express backend in `server/`.

The user-facing product brand is Northline. Internal `signal-dashboard`, `signal-*` localStorage keys, backend route names, and backend service names intentionally remain stable to avoid breaking integrations.

The frontend owns:

- layout and visual state
- local persistence with `localStorage`
- suggestion filtering, dismissal, and prompt flow
- Insights-tab Daily AI Briefing cards
- Todoist-derived local suggestion cards
- Google Sheets and Google Calendar-derived suggestion cards
- Brown Events-derived campus suggestion cards
- Brown Dining-derived food decision cards

The backend currently owns:

- health checks
- Ask Northline suggestion generation scaffold
- Daily AI Briefing generation and compact cross-source context
- Todoist token handling
- Todoist read-only normalization
- Google service account auth
- Google Sheets and Google Calendar read-only normalization
- Brown Events public feed normalization and relevance scoring
- Brown Dining public menu normalization and preference scoring
- WHOOP OAuth, token refresh, and read-only snapshot normalization

## Why The Backend Exists

The backend is intentionally minimal right now.

Its purpose is to:

- provide a local server foundation
- support simple health and status checks
- route sensitive integrations safely
- protect API keys and tokens from the frontend
- host future integration logic that should not live in the browser

## Current Backend Endpoints

- `GET /api/health`
- `POST /api/ai/suggestions`
- `POST /api/briefing/daily`
- `GET /api/todoist/tasks`
- `GET /api/google-sheets/snapshot`
- `GET /api/google-calendar/snapshot`
- `GET /api/brown-events/snapshot`
- `GET /api/brown-dining/snapshot`
- `GET /api/whoop/auth/start`
- `GET /api/whoop/auth/callback`
- `POST /api/whoop/disconnect`
- `GET /api/whoop/status`
- `GET /api/whoop/snapshot`

## AI Integration Notes

AI requests go through the backend only.

Important constraints:

- the frontend never sees the OpenAI API key
- `OPENAI_API_KEY` is read from `.env` on the backend only
- Daily AI Briefing reads `OPENAI_BRIEFING_MODEL` from `.env` and falls back to `gpt-5-mini`
- Daily AI Briefing reads `OPENAI_REASONING_LEVEL` from `.env` and falls back to `low`
- Ask Northline reads `OPENAI_ASK_MODEL` from `.env`, then falls back to `OPENAI_BRIEFING_MODEL`, then `gpt-5-mini`
- Ask Northline reads `OPENAI_ASK_REASONING_LEVEL` from `.env`, then falls back to `OPENAI_REASONING_LEVEL`, then `low`
- `DEBUG_BRIEFING_CONTEXT=true` logs a small sanitized compact-context summary for development only
- if `OPENAI_API_KEY` is missing, the backend returns an explicit mock/fallback AI card in Insights
- if OpenAI fails during Daily AI Briefing, the backend returns a safe fallback briefing
- if the backend is offline, the frontend falls back to a local prompt card
- frontend-side AI usage protections run before backend calls
- Daily AI Briefing uses compact source context, not full raw integration dumps

## Local AI Usage Protections

Northline keeps lightweight AI usage protections in `localStorage`.

Current settings:

- `briefingDailyLimit` defaults to `null`
- `briefingCooldownMinutes` defaults to `5`
- `maxDirectQuestionsPerDay` defaults to `3`
- `directQuestionCooldownMinutes` defaults to `1`
- `maxWebResearchCallsPerDay` defaults to `3`
- `modelPreference` defaults to `cost_saver`
- `reasoningLevel` defaults to `low`
- `autoRefreshEnabled` defaults to `false`

Current counters:

- briefing refreshes today
- direct Ask Northline questions today
- web research calls used today
- last briefing refresh timestamp
- last direct question timestamp

Daily AI Briefing refreshes use `briefingRefreshesToday` and
`lastBriefingRefreshAt` for display and cooldown only. There is no hard daily
briefing cap by default. Direct Ask Northline questions use `directQuestionsToday`
and `lastDirectQuestionAt`, with a default three-question daily cap and one-minute
cooldown. All tab refreshes are deterministic source refreshes and do not touch AI
usage counters.

Allowed briefing and direct prompt attempts count locally even when the backend
returns explicit mock or fallback AI cards. Blocked attempts do not increment counters.

Storage keys:

- `signal-ai-usage-settings-v1`
- `signal-ai-usage-counters-v1`

## Daily AI Briefing Flow

`POST /api/briefing/daily` is the first scaffold for AI-generated decision cards in the Insights tab.

Flow:

1. The frontend checks the local Daily Briefing cooldown.
2. The frontend sends only browser-owned compact inputs: current date, Weather, Focus totals, AI settings, and lightweight active unresolved insight summaries.
3. The backend gathers Todoist, Google Sheets, Google Calendar, Brown Events, Brown Dining, and WHOOP snapshots using backend-only credentials. Missing integrations return not-connected or unavailable snapshots instead of fake source data.
4. `server/dailyBriefing.js` compresses every source into a small decision context that is richer than the All tab display but still avoids raw source dumps.
5. If `OPENAI_API_KEY` exists, the backend calls OpenAI through `/v1/responses` using `OPENAI_BRIEFING_MODEL` and `OPENAI_REASONING_LEVEL`, with fallbacks to `gpt-5-mini` and `low`.
6. If the key is missing, the backend returns explicit mock briefing cards in Insights.
7. If OpenAI fails or returns unusable output, the backend returns a deterministic safe fallback briefing.

Compact context keeps:

- Todoist overdue, due-today, high-priority, stale, and due-soon tasks; waiting or blocked tasks are grouped separately when labels or task text reveal them
- Sheets assignments due soon, overdue, high priority, high estimated time, or incomplete; topics due for review or weak understanding; compact topic digitization counts from the Obsidian checkbox; active/in-progress project risks; admin deadlines; active applications needing follow-up or waiting monitoring; and relevant Settings preferences
- Calendar today timed events, next event, busiest day in the next seven days, important upcoming events, and realistic usable windows such as deep work, workout, or light admin blocks instead of giant raw free-block totals
- Brown Events relevant to engineering, entrepreneurship, sustainability, research, AI, design, athletics, and hockey
- Brown Dining lunch and dinner context for primary dining halls, with main options, simple/protein-forward options, less ideal options, and meal hours when available
- WHOOP recovery, sleep, strain, workout logged today, readiness, and kilojoule/estimated-calorie context when OAuth is connected
- Weather only if it affects planning
- Focus today total, weekly total, daily goal, sessions, streak, and whether the user is behind or ahead of goal
- Settings/preferences needed to understand usage mode

Compact context excludes API keys, backend credentials, WHOOP access tokens, WHOOP refresh tokens, raw WHOOP API dumps, low-priority task noise unless there are very few signals overall, completed or low-risk sheet rows, raw calendar dumps, most routine events, unrelated Brown events, full menus, dining IDs, station IDs, allergens, location IDs, empty descriptions, irrelevant metadata, and weather that does not change planning.

Briefing cards return richer insight fields: `id`, `category`, `decisionLabel`, `title`, `short`, `details`, `why`, `recommendedAction`, `urgency`, `source`, `sourcesUsed`, `dueDate`, `estimatedTime`, and `createdAt`.

Prompt behavior goals:

- Northline should act like a private productivity decision layer, not a chat assistant
- cards should answer what matters, what is risky, what should happen next, when it should happen, what can wait, and what is actually worth scheduling or reviewing
- the model should usually return 3 to 7 cards
- the model should never create filler or source-by-source summaries
- the model can surface flexible one-off signals when they would change what the user should do, consider, schedule, avoid, review, or monitor
- the model should make tradeoffs between competing signals and can say lower-priority items can wait
- the model should prefer concrete recommendations with named assignments, projects, time blocks, dining halls, and events when available
- the model should keep cards concise, decision-oriented, and calibrated so optional food or event cards do not look as urgent as deadlines
- the model should avoid productivity cliches and hallucinated obligations

Output hardening:

- live AI cards are normalized into the existing frontend card shape before sending them to the client
- cards missing `title` or at least one useful content field (`short`, `details`, `why`, or `recommendedAction`) are dropped
- missing optional fields are repaired with safe defaults such as `category: "AI"`, `decisionLabel: "Insight"`, `source: "AI Briefing"`, `urgency: 3`, generated IDs, and current timestamps
- urgency is clamped to `1` through `5`
- missing IDs and timestamps are generated safely
- if OpenAI returns no cards, the backend returns one safe fallback insight card instead of a successful empty feed
- invalid JSON or unusable output falls back to the deterministic safe briefing

Request compatibility notes:

- `server/dailyBriefing.js` omits `temperature` because GPT-5 models can reject it when reasoning is enabled
- the live request now prefers plain JSON instructions instead of structured response formatting for better `gpt-5-mini` compatibility
- if OpenAI rejects `reasoning`, the backend retries once without the `reasoning` field
- the backend uses a robust extraction helper in `server/dailyBriefing.js` to read JSON text from multiple Responses API output shapes before parsing
- OpenAI errors are logged with a sanitized summary only: status, message, type, code, and param, plus a small request summary that excludes the API key and compact source context
- if no text is extractable, the backend logs only a sanitized response shape summary: top-level keys, output item types, and content block types
- if JSON parsing fails, the backend logs a safe parse summary and then uses the safe fallback briefing
- card normalization logs only safe counts: parsed cards, accepted cards, rejected cards, and rejection reasons
- if `DEBUG_BRIEFING_CONTEXT=true`, the backend logs only counts and booleans from the compact context, not the full payload

Current tab behavior:

- Insights shows Daily AI Briefing and Ask Northline cards and represents AI reasoning over compact context
- All keeps deterministic/source-derived evidence cards for source inspection
- dismissed cards stay hidden for the current day in both tabs
- undo restores the most recently dismissed card in the active tab
- dismissed-card history stores card-shaped data for 5 days and can restore individual cards
- refreshing All re-fetches live source snapshots, including WHOOP when connected, without calling AI or creating history
- refreshing Insights refreshes source snapshots first, then passes active unresolved insight summaries, deduplicates returned cards, and removes obvious stale schedule/event/dining cards
- the Data Sources panel shows live, Not connected, Error, Unavailable, or explicit AI fallback status
- the settings/status badge uses configured or required health only: green when expected sources are healthy, red for configured/required errors or unexpected disconnects, and neutral when no external integration is configured

## Deadlines Tracker

The Deadlines view is a read-only Google Sheets tracker built from Assignments,
Projects, Exams, Admin, and Applications. It intentionally excludes Topics,
Todoist tasks, Google Calendar events, Brown Events, and Brown Dining so it stays
focused on sheet-owned deadlines.

Compact rows show title, source type, timing pill, and a thin full-width progress
bar. Expanded rows can show status text, progress fraction, priority, estimate,
deadline/date metadata, notes, next step, and source tab.

Progress percent mappings:

- Assignments, Projects, Admin: Not Started 0%, Early Stages 25%, In Progress 50%, Reviewing 75%, Completed 100%
- Exams: Not Started 0%, Studying 33%, Ready 67%, Completed 100%
- Applications: Considering 17%, In Progress 33%, Submitted/Reviewing 50%, Interviewing 67%, Offered 83%, Accepted/Withdrawn/Declined 100%

Sorting is deterministic. It buckets active items by overdue, today, tomorrow,
2-3 days, 4-7 days, later dated, no-date, waiting, then completed/closed. Within
each bucket it scores overdue pressure, due-soon weight, priority, time
commitment, low progress, and source type. Submitted/Reviewing applications are
waiting items and should not be treated as overdue.

Diagnostic: `window.__NORTHLINE_DEADLINES_DIAGNOSTIC__`.

## Snooze Rules

Snooze availability is centralized in `canSnoozeCard(card)` in
`src/utils/cardActions.js`.

Snooze is disabled for structural dashboard cards: Today/Daily Schedule and Look
Ahead/Week Ahead. Normal actionable/source-backed cards can be snoozed, including
assignments, projects, exams, topics, admin items, applications, Todoist tasks,
and normal dining/event suggestion cards. AI-enhanced cards remain snoozable when
the underlying card is a normal source-backed card.

Diagnostic: `window.__NORTHLINE_SNOOZE_DIAGNOSTIC__`.

## Ask Northline Prompt Flow

`POST /api/ai/suggestions` handles one-off prompt responses for the dashboard
composer. The frontend stores returned cards in `signal-prompt-suggestions-v1`,
hydrates them after refresh, and shows them only in Insights. All remains
deterministic source evidence.

Before any OpenAI call, `server/aiSuggestions.js` detects the prompt intent with
deterministic keyword routing. Supported intents include:

- `athletic_event_recommendation`
- `event_recommendation`
- `dining_recommendation`
- `what_to_work_on`
- `schedule_help`
- `task_followup`
- `project_help`
- `study_review`
- `general_question`

Prompt-specific context rules:

- athletic event prompts prioritize Brown Events, filter for athletics/sports/game terms, and use Calendar only for conflict/fit
- general event prompts prioritize Brown Events and relevance reasons, with Calendar only for fit
- dining prompts prioritize Brown Dining halls, meal windows, and concrete menu items
- work prompts prioritize active Sheets rows, actionable Todoist tasks, Calendar usable blocks, and Focus
- schedule prompts prioritize Calendar, active deadlines, usable blocks, and tradeoffs
- follow-up prompts include waiting items only as check-status/follow-up/archive actions
- project prompts prioritize active/in-progress Sheets projects, next step, deadline, priority, last work, and hours per week
- study prompts prioritize assignments due soon and topics needing review
- WHOOP context is included only as compact planning/readiness context for dining, work, schedule, project, study, and general prompts
- if WHOOP shows a workout already logged today, Ask Northline should not recommend another normal workout unless the user explicitly asks for more training
- dining prompts may use WHOOP workout/energy context to prefer a more substantial balanced option, but must not prescribe exact calories or give nutrition/medical advice

Waiting items are not active work. Ask Northline excludes ordinary waiting/blocked
items unless the prompt asks about follow-ups/waiting/blocked items or the item is
time-sensitive. It must not say to schedule Waiting On items into a work block.

The direct prompt instruction tells the model to answer the prompt directly, use
only relevant source groups, say clearly when relevant data is missing, avoid
inventing events/menus/tasks/times, and return one concise card with direct answer,
why it fits, next action, and sources used. If no OpenAI key is configured or the
OpenAI call fails, the backend returns an intent-aware mock/fallback card.

Ask Northline model configuration:

- model fallback order: `OPENAI_ASK_MODEL`, then `OPENAI_BRIEFING_MODEL`, then `gpt-5-mini`
- reasoning fallback order: `OPENAI_ASK_REASONING_LEVEL`, then `OPENAI_REASONING_LEVEL`, then `low`
- the backend sends `reasoning.effort` when configured and retries once without `reasoning` if the selected model rejects that parameter
- safe logs include the selected model name and reasoning level but never the API key

Safe direct prompt logs include only the detected intent, included source groups,
source counts, selected model, selected reasoning level, and whether no API key is
configured. They do not log source dumps or credentials.

Brown Events debug logging is controlled by `BROWN_EVENTS_DEBUG=true`. It logs only
safe counts and up to ten sample titles: raw ICS events parsed, events in the
14-day window before relevance filtering, relevant events after filtering, and
events matching athletics/sports terms. It never logs the full ICS feed.

## WHOOP Data Flow

WHOOP is optional, read-only, and backend-only.

Environment:

```env
WHOOP_CLIENT_ID=
WHOOP_CLIENT_SECRET=
WHOOP_REDIRECT_URI=http://localhost:3001/api/whoop/auth/callback
WHOOP_REQUEST_OFFLINE=true
WHOOP_DEBUG=false
```

OAuth routes:

1. `GET /api/whoop/auth/start` builds the WHOOP authorization URL.
2. The expected local redirect URI is exactly `http://localhost:3001/api/whoop/auth/callback`.
3. Common redirect mismatches are `localhost` vs `127.0.0.1`, `http` vs `https`, missing port, a trailing slash, or a different callback path.
4. The default authorization scope string is `offline read:recovery read:sleep read:cycles read:workout`.
5. `offline` is included manually because WHOOP documents it as the refresh-token scope even if the developer dashboard does not show it as a selectable permission.
6. If WHOOP returns an invalid-scope authorization error, `WHOOP_REQUEST_OFFLINE=false` temporarily omits `offline` while preserving all read scopes.
7. Auth start generates a one-time crypto-random state value, stores it in the shared runtime token directory, and includes it in the WHOOP authorization URL.
8. The callback requires the returned state to be present, at least 8 characters, matching, and no older than 10 minutes.
9. State is cleared after validation succeeds or fails.
10. `WHOOP_DEBUG=true` logs safe auth/start diagnostics: authorization host/path, redirect URI, requested scopes, client ID present yes/no, redirect URI warnings, and state presence/length.
11. Debug logs never include the client secret, full sensitive authorization URL, state value, authorization code, access token, or refresh token.
12. `GET /api/whoop/auth/callback` exchanges the code for tokens using backend-only client credentials only after state validation passes.
13. Callback error diagnostics log safe `error`, `error_description`, `error_uri`, state present/missing, state length, state validity, token-exchange HTTP status, and redacted WHOOP response bodies only.
14. The callback stores token metadata at `%APPDATA%\Northline\tokens\whoop-token.json` on Windows, or the shared runtime token directory for the current OS. Repo-local `server/tokens` is only a fallback when no runtime app data path can be resolved.

Token rules:

- frontend code never receives the WHOOP client secret, access token, or refresh token
- access tokens are refreshed when expired or within roughly five minutes of expiry if a refresh token exists
- refresh uses `grant_type=refresh_token`, `client_id`, `client_secret`, `refresh_token`, and `scope=offline`
- WHOOP returns a new refresh token on refresh, so the newest token pair is saved immediately
- if auth succeeds without a refresh token, status remains connected while the access token is usable but reports refresh unavailable/reconnect required after expiration
- refresh failures return safe error mode and do not crash the app
- `POST /api/whoop/disconnect` deletes only the shared runtime WHOOP token file
- the Data Sources panel shows a single WHOOP card; connected WHOOP shows Disconnect WHOOP, configured but disconnected WHOOP shows Connect WHOOP, and missing env vars show Not configured without a connect attempt
- after disconnect, the frontend clears the WHOOP snapshot to Not connected and WHOOP does not make the top health indicator red just because it is disconnected

Snapshot:

- `GET /api/whoop/status` returns safe configured/connected status, scopes, expiry, and last sync metadata only
- `GET /api/whoop/snapshot` reads WHOOP v2 recovery, sleep, cycle, and workout collections
- recovery, sleep, and cycles use about a 7-day window; workouts use about a 14-day window
- collection pagination follows `next_token`/`nextToken` lightly and keeps only recent records needed for a useful dashboard snapshot
- normalized output includes recovery score/HRV/RHR, sleep duration/performance/need/efficiency, strain today/yesterday, recent workouts, `workouts.loggedToday`, `workouts.todayCount`, `workouts.latestWorkoutToday`, energy, readiness, and sync time
- a workout is treated as logged today when its WHOOP start timestamp falls on the local current date

Energy handling:

- WHOOP energy comes from `score.kilojoule` on cycle and workout records
- estimated calories burned are computed as `kilojoule / 4.184`
- labels must say WHOOP estimated calories burned or energy estimate
- energy includes recent workout estimates and today workout estimated calories when a workout is logged today
- planning labels include `normal output`, `high output day`, `workout already logged`, and `recovery-focused day`
- these values are planning context only, not exact calorie, nutrition, or medical guidance

Frontend behavior:

- Data Sources shows one WHOOP row with Connect WHOOP and Disconnect WHOOP controls
- unconfigured WHOOP and never-connected WHOOP do not make the top health indicator red
- token refresh failure, a connected token that cannot be used, or a snapshot fetch error does make WHOOP unhealthy
- All may generate at most one factual WHOOP card when recovery, sleep debt, strain, high readiness, workout logged today, high output day, or recent workout load is useful
- Insights receives compact WHOOP readiness, workout logged today, and energy context and must not receive raw WHOOP API dumps
- AI should avoid recommending a normal workout block when WHOOP already shows a workout logged today; recovery, mobility, walking, stretching, or free time are safer defaults
- Daily AI Briefing Lunch/Dinner cards may use WHOOP workout or high-output labels to choose more substantial protein-forward Brown Dining options without calorie targets
- AI guardrails forbid medical advice, diagnosis, nutrition claims, exact calorie claims, and overruling hard deadlines purely because readiness is low

Manual auth debugging:

1. Set `WHOOP_DEBUG=true`.
2. Restart the backend so `.env` is reloaded.
3. Open `http://localhost:3001/api/whoop/auth/start`.
4. Confirm the redirect URL includes a `state` parameter of at least 32 characters.
5. If WHOOP redirects back with an error, inspect the safe backend log fields and the browser page headed `WHOOP authorization failed`.
6. Verify the WHOOP dashboard redirect URI matches exactly.
7. If the safe error mentions invalid scope, temporarily set `WHOOP_REQUEST_OFFLINE=false`, restart, and try again.
8. If auth succeeds without `offline`, refresh may be unavailable unless WHOOP still returns a refresh token.
9. With WHOOP connected, confirm the Data Sources card shows Disconnect WHOOP.
10. Confirm `/api/whoop/snapshot` includes `workouts.loggedToday` and `energy.todayWorkoutEstimatedCalories` when data is available.
11. Refresh Insights after a same-day WHOOP workout and confirm the Daily Schedule does not default to another normal workout block.

## Todoist Data Flow

Todoist is currently read-only.

Flow:

1. The backend reads `TODOIST_API_TOKEN` from `.env`
2. `GET /api/todoist/tasks` fetches Todoist tasks on the backend only
3. If a token is missing, the backend returns `mode: "not_connected"` with no tasks
4. If a real fetch succeeds, the backend returns normalized active task data
5. The frontend uses that snapshot for:
   - Data Sources panel status
   - Todoist preview counts
   - a few high-value derived suggestion cards

Important constraints:

- never expose the Todoist token to the frontend
- no task creation
- no task editing
- no task completion
- no task deletion
- no write actions of any kind yet

## Google Sheets Data Flow

Google Sheets is read-only and uses backend-only service account credentials.

Flow:

1. The backend reads `GOOGLE_SERVICE_ACCOUNT_KEY_PATH` and `GOOGLE_SHEETS_SPREADSHEET_ID`
2. The DashboardData spreadsheet must be shared with the service account as a viewer
3. `GET /api/google-sheets/snapshot` reads configured tabs on the backend only
4. If credentials or spreadsheet ID are missing, the backend returns `mode: "not_connected"` with empty tabs
5. If live Sheets access fails, the backend returns `mode: "error"` without fake rows
6. The frontend uses normalized rows for a few decision cards, not raw spreadsheet dumps

Topics schema:

```text
Topic, Level (understanding level), Course, Learned Date, Review Date, Time Left (to review), Priority, Obsidian, Notes
```

`Obsidian` is a checkbox column before `Notes`. The normalizer maps `true`, `TRUE`, `yes`, `checked`, `1`, and `x` to `obsidian: true`; blank, false, unchecked, no, and `0` become `false`. Older Topics sheets without the Obsidian column still parse, and missing `obsidian` defaults to `false`.

All-tab source cards:

- `Topics to Digitize: N` is one grouped Google Sheets card for live Topics rows with `obsidian: false`
- the card lists topic, course, level, review date, and priority when available
- urgency is normally 2, rises to 3 for high-priority or soon-review topics, and reaches 4 only when several high-priority soon-review topics are undigitized
- the stable issue key is `topics:obsidian-missing`, so dismissal stays scoped to the current day and the card regenerates on future refreshes if still relevant
- the compact AI briefing context includes `undigitizedTopicCount`, `highPriorityUndigitizedTopics`, and `reviewDueUndigitizedTopics`, but those fields do not force an AI card

Important constraints:

- never expose the spreadsheet ID or service account JSON to frontend code
- no writes to Google Sheets
- no separate project tracker inside Northline
- Sheets cards should explain decisions, risks, and next actions

## Google Calendar Data Flow

Google Calendar is read-only and uses the same backend-only service account credentials.

Flow:

1. The backend reads `GOOGLE_SERVICE_ACCOUNT_KEY_PATH` and `GOOGLE_CALENDAR_ID`
2. The calendar must be shared with the service account using "See all event details"
3. `GET /api/google-calendar/snapshot` reads events from the start of today through the end of seven days from now
4. If credentials or calendar ID are missing, the backend returns `mode: "not_connected"` with no events or fake free blocks
5. If live Calendar access fails, the backend returns `mode: "error"` with a safe message
6. The frontend uses the snapshot for source status, compact preview counts, and a few derived cards

Important constraints:

- use `https://www.googleapis.com/auth/calendar.readonly`
- never expose calendar ID or service account JSON to frontend code
- no OAuth user login
- no event creation
- no event editing
- no event deletion
- no calendar write actions of any kind

Free block computation:

- computed on the backend for today only
- not computed for the full week yet
- uses a local waking-day window from 7:00 AM to 11:00 PM
- timed events are treated as busy
- transparent events are ignored
- all-day events do not block time unless Google explicitly marks them busy
- busy blocks are clamped to the waking-day window and merged before gaps are calculated
- only blocks of 30 minutes or longer are returned

Calendar cards:

- best free block today
- upcoming important event within seven days when it creates prep value
- crowded-day warning when one day has several events
- light schedule opportunity when today has few events and a useful open block
- raw events should stay out of the feed unless they create a decision or risk
- Daily AI Briefing consumes this compact calendar summary instead of raw full event dumps

## Brown Events Data Flow

Brown Events is read-only and uses an optional public source URL.

Flow:

1. The backend reads `BROWN_EVENTS_SOURCE_URL`
2. If no source URL is configured, `GET /api/brown-events/snapshot` returns `mode: "not_connected"` with no events
3. If a source URL is configured, the backend attempts to fetch it as a public ICS/iCal feed
4. The backend normalizes events into a 14-day lookahead window
5. Events are scored by relevance and only a reasonable number of relevant events are returned
6. If the configured source fails or is not supported, the backend returns `mode: "error"` with a safe message

Important constraints:

- no authentication
- no Google auth changes
- no event writes
- no fragile HTML scraping
- public Events@Brown feed parsing may need adjustment depending on the feed URL format

Relevance scoring currently favors:

- engineering, electrical, energy, and sustainability
- entrepreneurship, startup, and design
- computer science, AI, and research
- athletics and hockey

Brown Events cards:

- campus event worth considering
- engineering, entrepreneurship, or research event soon
- athletics or hockey event when relevant
- raw event lists should stay out of the feed

## Brown Dining Data Flow

Brown Dining is read-only and uses an optional public menu source URL.

Flow:

1. The backend reads `BROWN_DINING_SOURCE_URL`
2. If no source URL is configured, `GET /api/brown-dining/snapshot` returns `mode: "not_connected"` with no meals
3. If a source URL is configured, the backend attempts to parse it as clean JSON or RSS/XML
4. If the source is unsupported HTML or another uncertain format, the backend returns `mode: "unavailable"` with no fake meals
5. If a configured clean source fails, the backend returns `mode: "error"` with a safe message
6. The frontend uses summary fields and a few decision cards, not raw menu dumps

Important constraints:

- no authentication
- no browser automation
- no writes
- no fragile dynamic HTML scraping
- live parsing depends on finding a stable public Brown Dining menu source

Preference scoring currently favors:

- high-protein and simple options
- chicken, rice, eggs, vegetables, yogurt, fruit, sandwiches, and lean proteins
- fewer unclear heavy options

Less ideal fit signals include:

- mostly pasta, fried food, desserts, or unclear heavy options
- language should stay preference-based, not health-claim based

Brown Dining cards:

- best dining hall for today
- best simple higher-protein meal option
- less ideal meal only when the comparison is useful
- raw menu lists should stay out of the feed

## Where Mock Data Lives

Static mock dashboard data lives in `src/data/mockDashboard.js`, but normal source cards no longer use it.

This includes:

- weather fallback content
- quote content
- prompt presets
- data sources preview content
- suggestion categories
- built-in suggestion cards

Explicit source mock helpers remain in the backend files for development, but default behavior is empty/not-connected unless `ENABLE_MOCK_SOURCE_FALLBACKS=true` is set.

## Where Components Live

Dashboard UI components live in `src/components/`.

Current key components:

- `DataSourcesWidget.jsx`
- `DataSourcesPanel.jsx`
- `GreetingPanel.jsx`
- `PromptComposer.jsx`
- `WeatherWidget.jsx`
- `FocusWidget.jsx`
- `QuoteCard.jsx`
- `SuggestionFeed.jsx`
- `ThemeToggle.jsx`
- `GlassCard.jsx`

## Local Storage Behavior

Local persistence helpers live in `src/utils/dashboardStorage.js`.

Current storage behavior:

- theme is stored under `signal-theme`
- AI usage settings are stored under `signal-ai-usage-settings-v1`
- AI usage counters are stored under `signal-ai-usage-counters-v1`
- dismissed suggestion cards are stored under `signal-dismissed-suggestions-v1`
- dismissed IDs are date-aware and keep cards hidden for the current day
- dismissal undo stacks and 5-day card-shaped history also live under `signal-dismissed-suggestions-v1`
- focus sessions are stored under `signal-focus-sessions-v1`
- active focus timer state is stored locally under `signal-focus-active-session-v1` so running or paused timers can resume after refresh
- focus today total is displayed as completed minutes for today plus the live active timer minutes; only completed sessions are written to history
- focus today completed-session totals reset when the date changes
- weekly focus total and streak are computed from stored real completed sessions; legacy mock sessions are ignored during load
- focus sessions remain local-only; if a timer crosses midnight, Northline logs the completed session on the completion date and avoids double-counting the live active contribution
- the focus panel closes from the X, Escape, or a click on the backdrop outside the panel
- prompt-created suggestion cards are stored under `signal-prompt-suggestions-v1`
- weather cache is stored under `signal-weather-cache-v1`

## What Should Not Be Added Yet

Do not add any of the following in this stage:

- database code
- authentication
- Todoist write actions
- external UI libraries
- a separate project tracker inside Northline
- real web research

The current priority is a clean local-first demo with safe backend-only token handling and a small number of meaningful integrations. Project and schedule data should continue flowing through protected backend integrations instead of becoming separate frontend-only trackers.
