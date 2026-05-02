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
