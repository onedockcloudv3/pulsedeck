# Pulsedeck

Independent DJ mixer product. Frontend and API run together on Google Cloud Run. Neon database is independent from OneDock.

## API
- Node 20+, PostgreSQL via Neon.
- Set `DATABASE_URL` and `ALLOWED_ORIGIN` on the Cloud Run service.
- Health: `/health`.
- Account API: `/api/auth/register`, `/api/auth/login`, `/api/auth/logout`, `/api/me`.
- Track metadata and playlists are account-scoped.
- The same service serves the website (`/`, `/studio.html`, assets) and the API.

## Music
Local files should be loaded and decoded in the browser for live mixing; do not upload every local file to Pulsedeck cloud storage.
OneDock Premium streaming is a separate OAuth integration. It is intentionally not represented as connected until OneDock issues a Pulsedeck-specific, revocable read-only music token and a secure media-stream endpoint. Do not pass OneDock session cookies or broad Companion tokens to this service.

## Google Cloud
- Cloud Build config: `cloudbuild.yaml`
- Image: `us-west1-docker.pkg.dev/$PROJECT_ID/onedock/pulsedeck`
- Cloud Run service: `pulsedeck` in `us-west1`
- Public URL: `https://pulsedeck.onedock.cloud` (map the custom domain to this Cloud Run service)
- Required env: `DATABASE_URL`, `APP_SECRET`, `ALLOWED_ORIGIN=https://pulsedeck.onedock.cloud`

## Deployment

See [GOOGLE_CLOUD_DEPLOYMENT.md](./GOOGLE_CLOUD_DEPLOYMENT.md) for the complete Google Cloud Run, Cloud Build, Artifact Registry, secrets, custom-domain, and verification setup.
