# Pulsedeck

Independent DJ mixer product. Frontend and API are deployed separately; Neon database is independent from OneDock.

## API
- Node 20+, PostgreSQL via Neon.
- Set `DATABASE_URL` and `ALLOWED_ORIGIN`.
- Health: `/health`.
- Account API: `/api/auth/register`, `/api/auth/login`, `/api/auth/logout`, `/api/me`.
- Track metadata and playlists are account-scoped.

## Music
Local files should be loaded and decoded in the browser for live mixing; do not upload every local file to Pulsedeck cloud storage.
OneDock Premium streaming is a separate OAuth integration. It is intentionally not represented as connected until OneDock issues a Pulsedeck-specific, revocable read-only music token and a secure media-stream endpoint. Do not pass OneDock session cookies or broad Companion tokens to this service.

## Render
API service root: repository root; build `npm install`; start `npm start`; health check `/health`.
Frontend static site remains `https://pulsedeck-ym2j.onrender.com`.
