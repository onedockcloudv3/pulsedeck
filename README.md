# Pulsedeck

Standalone DJ Studio frontend migrated from OneDock's `apps/web`.

## Migrated files
- `index.html` (from `dj.html`)
- `dj.js`
- `dj.css`
- `dj-analysis.js`
- `upload-transfer.js`
- `brand.css`
- `onedock-design-system.css`
- `pulsedeck-icon.svg`

## Render
Static site, publish directory `.`, no build command.

## Important integration limitation
The copied frontend still calls OneDock account endpoints at relative `/api/account/drive/*` paths. Those calls resolve against the Pulsedeck static-site domain and will not work until a secure API integration is configured. This requires an API origin/proxy plus verified CORS, session-cookie, and CSRF handling. Local audio loading and browser-side mixing are separate from that account-library integration.

The supplied official Pulsedeck and Pulsedeck Premium logo files have not yet been added; the heading currently uses a temporary music glyph rather than reusing the old OneDock DJ logo.
