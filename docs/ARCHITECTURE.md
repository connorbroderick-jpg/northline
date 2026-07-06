# Architecture

Northline has three main runtime layers.

## Frontend

The React/Vite app in `src/` renders the dashboard, local state, source cards, focus timer, settings, and prompt UI. It calls the local backend for protected integrations and keeps browser-only state in `localStorage`.

The Suggestions panel is the main decision surface. It renders deterministic source-backed cards, local card actions, the Deadlines view, and optional AI enhancement text. Deadlines are built in `src/utils/sheetDeadlines.js` and rendered by `src/components/DeadlinesView.jsx`.

The Deadlines tracker is read-only. It includes Google Sheets Assignments, Projects, Exams, Admin, and Applications, while excluding Topics, Todoist, Calendar, Brown Events, and Brown Dining. Its sort model buckets by urgency and scores priority, time commitment, progress, and source type. Application statuses such as Submitted and Reviewing are waiting states rather than overdue deadlines.

Local card actions live in `src/utils/cardActions.js`. Snooze availability is centralized in `canSnoozeCard(card)`: Today/Daily Schedule and Look Ahead/Week Ahead are structural and cannot be snoozed; normal source-backed cards can be snoozed even when AI-enhanced.

## Backend

The Express backend in `server/` owns API keys, OAuth token handling, service account access, source normalization, and AI request preparation. Backend adapters return compact, UI-safe snapshots instead of exposing raw credentials or provider responses.

Google Sheets, Todoist, Google Calendar, Brown Events, Brown Dining, WHOOP, OpenAI, Pexels, and Open-Meteo are all expected to be backend-mediated or public-read integrations. Google Sheets, Todoist, and Calendar behavior is read-only; no source write-back is part of the current architecture.

## Diagnostics

Development builds publish browser diagnostics for feature verification. Current useful globals include:

- `window.__NORTHLINE_DEADLINES_DIAGNOSTIC__`
- `window.__NORTHLINE_SNOOZE_DIAGNOSTIC__`
- `window.__NORTHLINE_AI_REFRESH_HEALTH__`
- `window.__NORTHLINE_AI_REFRESH_HEALTH_HISTORY__`

The AI refresh health panel is toggled from Settings with `Developer: Show AI Refresh Health` in development builds.

## Desktop

The Electron wrapper in `electron/` loads the Vite dev server during development and the built app through a local protocol when packaged. It can manage the local backend process and stores packaged runtime data under `%APPDATA%\Northline`.

## Packaging

The Vite PWA configuration prepares install assets and service worker output for the static frontend shell. Electron Builder creates Windows desktop artifacts under `release/`.
