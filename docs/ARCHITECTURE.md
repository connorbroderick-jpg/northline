# Architecture

Northline has three main runtime layers.

## Frontend

The React/Vite app in `src/` renders the dashboard, local state, source cards, focus timer, settings, and prompt UI. It calls the local backend for protected integrations and keeps browser-only state in `localStorage`.

## Backend

The Express backend in `server/` owns API keys, OAuth token handling, service account access, source normalization, and AI request preparation. Backend adapters return compact, UI-safe snapshots instead of exposing raw credentials or provider responses.

## Desktop

The Electron wrapper in `electron/` loads the Vite dev server during development and the built app through a local protocol when packaged. It can manage the local backend process and stores packaged runtime data under `%APPDATA%\Northline`.

## Packaging

The Vite PWA configuration prepares install assets and service worker output for the static frontend shell. Electron Builder creates Windows desktop artifacts under `release/`.
