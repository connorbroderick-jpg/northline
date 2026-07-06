# Northline

Northline is a local AI productivity dashboard that brings tasks, calendar events, school and work tracking, campus resources, weather, readiness data, and AI planning into one desktop workspace.

It is built with a Vite and React frontend, a local Express backend, and an Electron desktop wrapper. The app separates deterministic source evidence from AI generated recommendations, so the user can see both what the system knows and how the AI is reasoning from it.

![Northline dashboard](docs/screenshots/dashboard.png)

## Overview

Northline is designed around two main views: Insights and All.

### Insights

The Insights tab contains AI generated recommendations and planning cards.

Examples include:

- Daily AI Briefing
- Ask Northline direct responses
- Week Ahead Forecast
- Next best action
- Risk radar
- Schedule planning
- Project and study guidance
- Dining suggestions
- Readiness aware recommendations
- Feedback tuned AI preferences

![Insights tab](docs/screenshots/insights.png)

### All

The All tab is the deterministic source evidence layer.

It includes source cards from:

- Todoist
- Google Sheets
- Google Calendar
- Brown Events
- Brown Dining
- Weather
- WHOOP
- Local focus and readiness state

Each source card can include freshness, source health, inclusion reasons, and source links when available.

![All source evidence tab](docs/screenshots/all-sources.png)

## Features

### Dashboard

- Full screen dashboard layout
- Daily changing Pexels background
- Manual background refresh
- Overlay and blur controls for readability
- Weather widget with saved manual location
- Manual readiness check in
- Focus timer with timed and indefinite sessions
- Daily and weekly focus totals
- Ask Northline prompt composer
- Right side suggestions panel with Insights and All tabs

### AI planning

- Daily AI Briefing
- Week Ahead Forecast
- Ask Northline direct question flow
- AI preference memory
- Feedback buttons on AI cards
- Manual readiness included in AI context
- WHOOP readiness and workout context
- Controlled AI usage with cooldowns and limits
- Optional once per day auto Daily Briefing
- Developer AI refresh health panel in development builds

### Source evidence

- Deterministic All tab
- Grouped source cards
- Source health and freshness
- Inclusion reasons
- Open source links where available
- Search across source cards
- Deadlines tracker for Google Sheets assignments, projects, exams, admin items, and applications
- Waiting items separated from normal urgency
- Clear separation between source evidence and AI reasoning

### Deadlines tracker

The Deadlines view opens from the Suggestions panel and shows a simple sorted list of Google Sheets deadlines. It includes Assignments, Projects, Exams, Admin, and Applications. Topics, Todoist tasks, Google Calendar events, Brown Events, and Brown Dining are intentionally excluded from this tracker.

Rows use title, source type, timing pill, and a thin progress bar. Expanded rows keep status, progress fraction, priority, estimate, deadline, next step, notes, and source-tab metadata when available.

Progress bars map source status to percent filled:

- Assignments, Projects, and Admin: Not Started 0%, Early Stages 25%, In Progress 50%, Reviewing 75%, Completed 100%
- Exams: Not Started 0%, Studying 33%, Ready 67%, Completed 100%
- Applications: Considering 17%, In Progress 33%, Submitted/Reviewing 50%, Interviewing 67%, Offered 83%, Accepted/Withdrawn/Declined 100%

Sorting groups active items by urgency first, then scores priority, time commitment, low progress, and source type. Submitted and Reviewing applications are waiting items, not overdue work.

### Card actions

- Expand and collapse cards
- Snooze normal actionable/source-backed cards
- Mark cards handled
- Dismiss cards
- Undo and history
- Open source
- Start focus from relevant cards
- Local persistence for card state

Snooze is disabled for structural dashboard cards such as Today/Daily Schedule and Look Ahead/Week Ahead. AI-enhanced source cards remain snoozable when the underlying card is a normal assignment, project, exam, topic, admin, application, Todoist task, event, dining, or other deferable source-backed card.

### Desktop app

- Electron desktop app
- Auto starts or reuses the local backend
- Tray show, hide, and quit
- Startup on login toggle
- Native focus timer notification
- Packaged Windows build
- Runtime config stored outside the app package

![Desktop app](docs/screenshots/desktop-app.png)

## Tech stack

### Frontend

- React
- Vite
- CSS
- localStorage for local UI state
- PWA manifest and service worker

### Backend

- Node.js
- Express
- Backend only API keys and OAuth tokens
- Local runtime storage for tokens, cache, and credentials

### Desktop packaging

- Electron
- electron-builder
- ASAR packaging
- Windows NSIS installer
- Portable executable

### Integrations

- OpenAI
- Todoist
- Google Sheets
- Google Calendar
- WHOOP
- Brown Events
- Brown Dining
- Open-Meteo weather
- Pexels daily backgrounds

## Architecture

Northline uses a local backend so API keys and OAuth tokens never need to be exposed to the frontend.

    React frontend
      |
      | cards, widgets, local UI state, prompt composer
      |
    Express backend
      |
      | backend only API keys, OAuth tokens, service account credentials
      |
    External services
      |
      | OpenAI
      | Todoist
      | Google Sheets
      | Google Calendar
      | WHOOP
      | Pexels
      | Brown Events
      | Brown Dining
      | Open-Meteo

The core design principle is separation between source evidence and AI reasoning:

- All tab: deterministic source evidence
- Insights tab: AI generated interpretation and recommendations

## Security model

Northline is designed as a local personal dashboard, not a hosted multi user SaaS product.

Security choices include:

- API keys stay backend only
- OAuth tokens stay out of the frontend
- `.env` is ignored by Git
- token folders are ignored by Git
- credential folders are ignored by Git
- runtime cache is ignored by Git
- PWA service worker does not cache `/api/*` responses
- packaged app keeps secrets outside the installed app files

The packaged desktop app reads runtime configuration from:

    %APPDATA%\Northline\.env
    %APPDATA%\Northline\tokens
    %APPDATA%\Northline\cache
    %APPDATA%\Northline\credentials

## Setup

Install dependencies:

    npm install

Copy the example environment file:

    copy .env.example .env

Fill in the environment variables for the integrations you want to use.

Common variables include:

    OPENAI_API_KEY=
    OPENAI_BRIEFING_MODEL=
    OPENAI_REASONING_LEVEL=
    OPENAI_ASK_MODEL=
    OPENAI_ASK_REASONING_LEVEL=

    TODOIST_API_TOKEN=

    GOOGLE_SERVICE_ACCOUNT_KEY_PATH=
    GOOGLE_SHEETS_SPREADSHEET_ID=
    GOOGLE_CALENDAR_ID=

    WHOOP_CLIENT_ID=
    WHOOP_CLIENT_SECRET=
    WHOOP_REDIRECT_URI=http://localhost:3001/api/whoop/auth/callback
    WHOOP_REQUEST_OFFLINE=true
    WHOOP_DEBUG=false

    PEXELS_API_KEY=
    NORTHLINE_BACKGROUND_PROVIDER=
    NORTHLINE_BACKGROUND_QUERY=
    NORTHLINE_BACKGROUND_ORIENTATION=
    NORTHLINE_BACKGROUND_CACHE_HOURS=

    BROWN_EVENTS_SOURCE_URL=
    BROWN_DINING_SOURCE_URL=

Do not commit `.env`.

## Running locally

Start the backend:

    npm.cmd run server

Start the frontend:

    npm.cmd run dev

Then open the local Vite URL in the browser.

Useful checks:

    npm.cmd run lint
    npm.cmd run build

There is no `npm test` script at the moment.

## Running the Electron desktop app in development

    npm.cmd run desktop:dev

This launches Northline in an Electron window and starts or reuses the local backend.

## Building the desktop app

    npm.cmd run desktop:dist

Build output is created in:

    release/

Typical outputs:

    release/win-unpacked/Northline.exe
    release/Northline 0.1.0.exe
    release/Northline Setup 0.1.0.exe

The packaged app expects runtime configuration at:

    %APPDATA%\Northline\.env

For Google integrations, place the service account file in:

    %APPDATA%\Northline\credentials

Then set `GOOGLE_SERVICE_ACCOUNT_KEY_PATH` to that file path.

## Project structure

    src/                 React frontend
    server/              Express backend and integrations
    electron/            Electron main and preload scripts
    scripts/             Development and build helper scripts
    public/              Static public assets
    build/               Desktop app icon assets
    docs/screenshots/    Portfolio screenshots


## Current status

Northline currently supports:

- Browser development mode
- PWA install mode
- Electron desktop mode
- Windows packaged build
- Local backend auto start in Electron
- External AppData based runtime configuration
- Source evidence and AI recommendations
- Local card state, focus tracking, and readiness check ins

## Limitations

- Live integrations require the local backend
- Most integrations require personal API keys or OAuth credentials
- The app is built for local personal use, not hosted multi user deployment
- Desktop packaging is currently focused on Windows
- Most external integrations are read only
- Packaged builds are unsigned unless code signing is added later

## Why I built it

I built Northline to solve a real workflow problem: my tasks, calendar events, assignments, projects, admin deadlines, health signals, and campus resources were spread across too many places.

Northline gives me one place to see the evidence, understand what matters, and decide what to do next. The important design choice is that the app does not hide the source data behind AI. The All tab shows what the system knows. The Insights tab shows what the AI recommends based on that information.
