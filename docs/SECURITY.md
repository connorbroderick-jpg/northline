# Security

Northline is a local-first app with backend-only secrets.

## What Must Stay Out Of Git

- `.env` and `.env.*`, except `.env.example`
- `server/tokens/**` and `tokens/**` legacy local token fallbacks
- `server/cache/**`
- `server/credentials/**`
- Google service account JSON files
- WHOOP OAuth token and state files
- `node_modules/**`
- `dist/**`, `dist-electron/**`, and `release/**`
- logs and local cache files

## Screenshot Safety

Screenshots should not include private calendar items, real tasks, emails, API keys, OAuth pages, private names, service account data, or sensitive personal information. Use neutral demo states when generating portfolio screenshots.

## Packaged Desktop Runtime

Packaged builds should keep runtime configuration outside the repository:

```text
%APPDATA%\Northline\.env
%APPDATA%\Northline\credentials\
%APPDATA%\Northline\tokens\
%APPDATA%\Northline\cache\
```

The app should not depend on source-checkout secrets after packaging.
