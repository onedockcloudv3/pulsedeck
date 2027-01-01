# Pulsedeck — Google Cloud deployment

This repository is configured for Google Cloud Run. Render is not part of the target deployment.

## Target architecture

- GitHub: `onedockcloudv3/pulsedeck`, branch `main`
- Build: Cloud Build using the repository's `cloudbuild.yaml`
- Image: `us-west1-docker.pkg.dev/PROJECT_ID/onedock/pulsedeck:COMMIT_SHA`
- Runtime: Cloud Run service `pulsedeck`, region `us-west1`
- Public hostname: `https://pulsedeck.onedock.cloud`
- Database: existing Neon PostgreSQL database (not hosted on Render)

The Dockerfile starts the Node server on Cloud Run's `PORT` (8080), binds to `0.0.0.0`, and serves both the web app and API from the same service.

## 1. Select the correct Google Cloud project

1. Open https://console.cloud.google.com/
2. Use the project selector at the top and select the project that owns the existing OneDock/DOSCloud resources.
3. Copy the **Project ID** (not the project name and not the project number). Use it wherever this guide says `PROJECT_ID`.
4. Confirm billing is enabled.

Do not create a second project unless you deliberately want Pulsedeck isolated from the existing OneDock infrastructure.

## 2. Enable required APIs

In **APIs & Services → Library**, enable:

- Cloud Run API (`run.googleapis.com`)
- Cloud Build API (`cloudbuild.googleapis.com`)
- Artifact Registry API (`artifactregistry.googleapis.com`)
- Cloud Resource Manager API (`cloudresourcemanager.googleapis.com`)

## 3. Create the Artifact Registry repository

1. Open **Artifact Registry → Repositories → Create repository**.
2. Name: `onedock`
3. Format: **Docker**
4. Mode: Standard
5. Region: **us-west1**
6. Create.

The repository must be in `us-west1`, because `cloudbuild.yaml` pushes to `us-west1-docker.pkg.dev/$PROJECT_ID/onedock/pulsedeck`.

If the `onedock` Docker repository already exists in this project and region, keep and reuse it; do not create a duplicate.

## 4. Connect GitHub to Cloud Build

1. Open **Cloud Build → Triggers**.
2. If prompted, connect the GitHub account that owns `onedockcloudv3/pulsedeck`.
3. Grant the Cloud Build GitHub App access to that repository.
4. Create a trigger:
   - Name: `pulsedeck-main-deploy`
   - Region: **us-west1**
   - Event: Push to a branch
   - Source: `onedockcloudv3/pulsedeck`
   - Branch: `^main$`
   - Configuration: Cloud Build configuration file
   - Location: repository
   - File: `cloudbuild.yaml`
5. Save the trigger.

Do not choose a Dockerfile-only build configuration here. The repository's `cloudbuild.yaml` performs all three operations: build, push, and deploy.

## 5. Give the build identity permission to deploy

Open **IAM & Admin → IAM** and identify the service account used by Cloud Build for this project. Depending on the project's age and configuration, this may be the legacy Cloud Build service account or the newer Compute Engine default service account.

Grant the identity actually shown for the trigger/build these roles:

- Artifact Registry Writer (`roles/artifactregistry.writer`)
- Cloud Run Admin (`roles/run.admin`)
- Service Account User (`roles/iam.serviceAccountUser`)

For least privilege, grant Service Account User on the specific runtime service account rather than broadly across the project, where practical. Do not grant Owner just to make the deployment pass.

## 6. Configure the Cloud Run service and secrets

The first successful Cloud Build deployment creates the service `pulsedeck` in `us-west1`. Before expecting account features to work, open **Cloud Run → pulsedeck → Edit and deploy new revision → Variables & Secrets**.

Set these runtime variables:

| Name | Value |
| --- | --- |
| `ALLOWED_ORIGIN` | `https://pulsedeck.onedock.cloud` |
| `DATABASE_URL` | Neon PostgreSQL connection string for the production database |
| `APP_SECRET` | A long, random secret generated for Pulsedeck |

For `DATABASE_URL` and `APP_SECRET`, prefer **Secret Manager** references rather than plaintext environment variables. Create the secrets, grant the Cloud Run runtime service account Secret Manager Secret Accessor (`roles/secretmanager.secretAccessor`) on those secrets, and attach the secret versions to the service.

Important:
- Use the production Neon connection string, not a development branch.
- Do not put database credentials or application secrets in GitHub, `cloudbuild.yaml`, or this repository.
- Keep the existing Neon database; this deployment does not migrate or replace it.
- Confirm the database schema required by `server.js` exists before testing registration and playlists. The application expects `users`, `sessions`, `tracks`, `playlists`, and `playlist_tracks` tables. The health endpoint only checks database connectivity; it does not prove that all application tables exist.

Deploy the revision after setting the variables/secrets.

## 7. Run the first deployment

1. Open **Cloud Build → Triggers**.
2. Select `pulsedeck-main-deploy`.
3. Click **Run** and select branch `main`.
4. Open the build details and wait for all steps to succeed:
   - `build-image`
   - `push-image`
   - `deploy-cloud-run`
5. Open **Cloud Run → pulsedeck** and confirm the latest revision is Ready and receiving 100% of traffic.
6. Open the generated `run.app` URL.

The same trigger will deploy future commits pushed to `main`.

## 8. Map pulsedeck.onedock.cloud

The repository targets Cloud Run in `us-west1`. Google currently lists `us-west1` as a supported region for Cloud Run domain mappings, but the direct Cloud Run domain-mapping feature is still Preview and Google says it is not recommended for production due to latency limitations.

For a quick initial cutover:
1. Open **Cloud Run → Domain mappings**.
2. Add mapping for service `pulsedeck`, region `us-west1`, domain `pulsedeck.onedock.cloud`.
3. Verify ownership of the base domain `onedock.cloud` if Google asks. Add the exact TXT verification record Google supplies at the DNS provider.
4. Once Google displays the mapping's DNS records, open the DNS management page for `onedock.cloud` at Spaceship.
5. Add the exact A/AAAA/CNAME records Google provides for host `pulsedeck`. Do not guess IP addresses or use the old Render target.
6. Remove or replace only conflicting records for the `pulsedeck` hostname. Do not change nameservers or unrelated OneDock/DOSCloud records.
7. Wait for DNS and Google's managed TLS certificate to become active.

For a production-grade front door, use Firebase Hosting rewrites or a global external Application Load Balancer in front of Cloud Run instead of relying on the Preview domain-mapping feature. Firebase Hosting can proxy all paths to the Cloud Run service, preserving the current single-service frontend/API arrangement.

## 9. Verification checklist

Check each item after deployment and DNS cutover:

- `https://pulsedeck.onedock.cloud/` loads the Pulsedeck landing page.
- `https://pulsedeck.onedock.cloud/studio.html` loads the DJ studio.
- `https://pulsedeck.onedock.cloud/health` returns JSON with `ok: true`.
- Browser developer tools show no failed JS/CSS asset requests.
- Register a test account, sign out, sign in, and confirm `/api/me` works.
- Create a test playlist/track and confirm data persists after signing out and back in.
- Check Cloud Run logs for database, CORS, or startup errors.
- Confirm the domain's DNS no longer points at a Render hostname.

Do not disable or delete the old Render service until the Cloud Run URL, custom domain, login, and database-backed features have all passed these checks.

## Troubleshooting

- **Build cannot push image:** check that Artifact Registry repository `onedock` exists in `us-west1` and the build service account has Artifact Registry Writer.
- **Build cannot deploy:** check Cloud Run Admin and Service Account User permissions for the build identity.
- **Cloud Run revision fails to start:** inspect Logs Explorer; confirm Node dependencies install, the process listens on `0.0.0.0:$PORT`, and the container port is 8080.
- **Health endpoint returns 500:** check `DATABASE_URL`, Neon network/SSL access, and database availability.
- **Registration or playlist calls return 500:** check the required PostgreSQL tables and columns; a successful `/health` response alone does not validate the schema.
- **Browser reports CORS errors:** set `ALLOWED_ORIGIN` to the exact public origin `https://pulsedeck.onedock.cloud` (no trailing slash).
- **Domain mapping is pending:** verify the exact DNS records Google supplied and wait for managed certificate provisioning.

## Official Google documentation

- Cloud Run continuous deployment from Git: https://docs.cloud.google.com/run/docs/continuous-deployment
- Cloud Build Git deployment quickstart: https://docs.cloud.google.com/run/docs/quickstarts/deploy-continuously
- Cloud Run custom domains: https://docs.cloud.google.com/run/docs/mapping-custom-domains
