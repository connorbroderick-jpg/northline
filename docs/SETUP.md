# Setup

Northline is designed to run locally with a Vite frontend, Express backend, and optional Electron desktop wrapper.

## Local Development

1. Install dependencies:

   ```powershell
   npm install
   ```

2. Copy the safe environment template:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Fill `.env` with your local API keys, IDs, source URLs, and OAuth settings. Do not commit `.env`.

   Common variables:

   ```env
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
   ```

4. Start the backend:

   ```powershell
   npm.cmd run server
   ```

5. Start the frontend in another terminal:

   ```powershell
   npm.cmd run dev
   ```

6. For Electron development:

   ```powershell
   npm.cmd run desktop:dev
   ```

## Checks

Use the scripts that exist in `package.json`:

```powershell
npm.cmd run lint
npm.cmd run build
```

There is currently no `npm test` script.

In development builds, Settings includes `Developer: Show AI Refresh Health`. It shows the floating AI refresh diagnostic panel and also publishes refresh-health snapshots on `window.__NORTHLINE_AI_REFRESH_HEALTH__`.

## Desktop Packaging

Only package when you intentionally want production build output:

```powershell
npm.cmd run desktop:dist
```

Release artifacts are written under `release/` and are ignored by Git.

## Runtime Configuration

Source development uses local `.env`. Packaged desktop builds should use:

```text
%APPDATA%\Northline\.env
%APPDATA%\Northline\credentials\
%APPDATA%\Northline\tokens\
%APPDATA%\Northline\cache\
```
