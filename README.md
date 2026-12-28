# Pulsedeck

Standalone DJ frontend. Render Static Site settings:
- Branch: main
- Root directory: .
- Build command: leave blank
- Publish directory: .

The full DJ app depends on OneDock API routes for authentication, account storage, track streaming and uploads. Those routes require a same-origin proxy or a secure API-origin/CORS/CSRF implementation before this frontend can run as a truly separate origin.
