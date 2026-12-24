# Deployment Guidance

The frontend is published to GitHub Pages, and `render.yaml` defines a Render backend deployment. These are separate services: GitHub Pages cannot run the API.

## Frontend

- Run `npm run build`.
- Serve `frontend/dist` from a static host or web server.
- Configure reverse proxy routing for `/api`.
- Set `VITE_API_BASE_URL` only when a direct API origin is intentionally used.
- GitHub Pages deployment is automated by `.github/workflows/deploy.yml`; its project-site base path is `/CivicLens/`.
- The production API URL is set in `frontend/.env.production`. To override it, set the repository Actions variable `VITE_API_BASE_URL` to the backend's public URL including `/api`.

## Deploy the backend to Render

1. Sign in to Render and create a new **Blueprint** from this GitHub repository. Render will read the root `render.yaml`.
2. Review the service and persistent-disk pricing before deploying. The Blueprint uses a persistent disk for the SQLite database and uploaded images.
3. Wait for the `civiclens-api` service to become healthy. Check `https://<your-render-service>.onrender.com/api/meta`; it should return JSON.
4. Confirm the Render service is healthy at `/health/db` and allows the GitHub Pages origin in `CORS_ORIGINS`.
5. In **Actions → Deploy CivicLens frontend to GitHub Pages**, run the workflow on `main` if an immediate rebuild is needed.
6. Open the Pages site and register an account, then sign in. The deployment uses mock AI mode and does not automatically create demo accounts.

The backend CORS allow-list is set to the GitHub Pages origin by the Blueprint. Do not put backend secrets in `VITE_*` variables or GitHub Actions variables.

## Backend

- The Render Blueprint starts the API with Uvicorn behind HTTPS.
- It sets `APP_ENV=production`, generates a high-entropy `SECRET_KEY`, and configures `CORS_ORIGINS` for the Pages site.
- Do not enable demo seeding in production.
- Provision persistent uploads and database storage.

## Database

SQLite is not suitable for every production workload. For multi-instance deployments, use a managed SQL database and introduce migrations before deploying schema changes.

## AI

- Store `GEMINI_API_KEY` in a secret manager or host environment.
- Never expose it through `VITE_*` variables.
- Choose mock or live AI explicitly.
- Monitor quotas and runtime provider failures.

## Operations

- Use HTTPS and an appropriate reverse proxy.
- Add centralized logs and metrics.
- Replace in-process rate limiting for multi-instance deployments.
- Back up the database and uploaded files.
- Use private vulnerability reporting and dependency update tooling.
