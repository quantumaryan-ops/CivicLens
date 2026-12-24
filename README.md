# CivicLens

CivicLens is a full-stack civic-issue triage application. Citizens submit photo and location-backed reports in English, Hindi or Marathi. The system records an AI assessment or clearly labelled mock assessment, detects nearby possible duplicates, and applies a separate rule-based priority score for officers.

## Problem and solution

CivicLens provides:

- a public report map and feed;
- citizen registration, authentication and report tracking;
- multipart image submission with server-side validation;
- separate AI assessment and deterministic priority results;
- nearby duplicate suggestions requiring an explicit citizen decision;
- officer queue, assignment, status, notes, merge and analytics workflows;
- English, Hindi and Marathi interfaces.

## Key features

### Citizens
- Register and sign in.
- Submit reports with an image, note, coordinates, landmark and location tags.
- Review category, severity, hazards and complaint text.
- Choose a candidate duplicate or create a new report.
- Support an existing report and view report timelines.

### Officers
- Filter and sort a priority-ranked queue.
- Assign reports and change status.
- Update category, severity and priority override.
- Add public or internal notes.
- Merge reports and view analytics.
- Generate or retrieve a language-specific weekly brief.

### Platform
- JWT authentication with citizen/officer role checks.
- Public and role-aware report responses.
- Mock AI mode that does not inspect photos or call Gemini.
- Optional live Gemini text, vision and embedding integration.
- Responsive React interface with dark mode and Leaflet/OpenStreetMap.

## Screenshots

Place approved screenshots in [docs/screenshots](docs/screenshots). Do not include private data or credentials.

| Preview | Description |
|---|---|
| Home | Public statistics and report map |
| Report | Citizen submission and AI review |
| Officer queue | Assignment and priority workflow |
| Insights | Analytics and weekly brief |

## Technology

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, JavaScript, Tailwind CSS 4 |
| Routing/UI | React Router, Lucide, Recharts |
| Maps | Leaflet and OpenStreetMap |
| Backend | Python, FastAPI, SQLAlchemy 2, Pydantic 2 |
| Authentication | bcrypt password hashing, PyJWT |
| Database | SQLite locally; `DATABASE_URL` can be configured |
| AI | Google Gemini SDK, with a labelled mock provider |
| Tests | pytest, Vitest, Testing Library |

## Architecture

```mermaid
flowchart LR
    Browser[React/Vite] -->|/api REST + JWT| API[FastAPI]
    Browser -->|map tiles| OSM[OpenStreetMap]
    API --> DB[(SQLAlchemy database)]
    API --> Uploads[(Re-encoded uploads)]
    API -->|AI_MODE=live| Gemini[Gemini API]
    API -->|AI_MODE=mock| Mock[Keyword/mock provider]
```

- The browser never receives Gemini credentials.
- JSON APIs are served under `/api`.
- Citizen uploads use `multipart/form-data`.
- JWT claims are checked against current database user role and active state.
- Category/severity assessments are distinct from rule-based priority.

See [System Architecture](docs/ARCHITECTURE.md), [API Contract](docs/API.md), [Database](docs/DATABASE.md), [Authentication](docs/AUTHENTICATION.md), [AI Integration](docs/AI_INTEGRATION.md), [Local Development](docs/DEVELOPMENT.md), and [Deployment](docs/DEPLOYMENT.md).

## Requirements

- Python 3.11 or newer; Python 3.12 recommended
- Node.js 24 or newer
- npm
- Git

## Windows setup

### 1. Clone

```powershell
git clone <repository-url>
cd civiclens
```

### 2. Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Generate a local secret and copy the output into `SECRET_KEY=` in `backend/.env`:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Set `AI_MODE=mock` for local development unless a Gemini key is intentionally configured.

```powershell
python -m app.cli seed
python -m uvicorn app.main:app_factory --factory --reload --port 8000
```

Endpoints:

- <http://127.0.0.1:8000/api/health>
- <http://127.0.0.1:8000/api/meta>
- <http://127.0.0.1:8000/docs>

### 3. Frontend

Open a second PowerShell window:

```powershell
cd frontend
npm install
npm run dev
```

Open <http://127.0.0.1:5173>.

## Configuration

Backend settings are documented in [backend/.env.example](backend/.env.example).

| Variable | Purpose |
|---|---|
| `APP_ENV` | `development`, `test` or `production` |
| `SECRET_KEY` | JWT signing secret |
| `DATABASE_URL` | SQLAlchemy database URL |
| `UPLOAD_DIR` | Server-side image storage directory |
| `CORS_ORIGINS` | Allowed browser origins |
| `AI_MODE` | `mock` or `live` |
| `GEMINI_API_KEY` | Backend-only Gemini credential |
| `GEMINI_MODEL` | Gemini model setting |
| `DEMO_PASSWORD` | Local seeded-account password |

Frontend settings belong in `frontend/.env`. Never place Gemini keys or signing secrets in frontend variables.

## Mock AI

Mock mode uses deterministic keyword rules and does not inspect uploaded images. The UI and API label these results `mock_ai`. It is suitable for local development and tests, not AI quality evaluation.

## Live Gemini AI

Set `AI_MODE=live` and provide `GEMINI_API_KEY` in `backend/.env`, then verify:

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
python -m app.cli check-ai
python -m app.cli check-ai --image C:\path\to\photo.jpg --language mr
```

Live mode does not silently fall back to mock mode. Runtime Gemini failures are returned as API errors.

## Testing

Backend:

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
python -m pytest -v
```

Frontend:

```powershell
cd frontend
npm test
npm run build
```

Live contract tests require a running mock backend:

```powershell
cd frontend
npm run test:contract
```

## Production build

```powershell
cd frontend
npm run build
npm run preview
```

A production deployment should use HTTPS, a persistent database, a stable secret key, restricted CORS origins, persistent image storage, controlled role provisioning and regular database backups.

## API and database

- [API Contract](docs/API.md)
- [Database Design](docs/DATABASE.md)
- [Authentication Flow](docs/AUTHENTICATION.md)
- [AI Integration](docs/AI_INTEGRATION.md)
- [Local Development](docs/DEVELOPMENT.md)
- [Deployment](docs/DEPLOYMENT.md)

## API documentation and deployment configuration

- Swagger UI: `/docs`
- ReDoc: `/redoc`
- OpenAPI 3: `/openapi.json`
- Application health: `/health`
- Database readiness: `/health/db`

The GitHub Pages workflow builds only the frontend and uses the production API URL in
`frontend/.env.production`. To override it, set the repository Actions variable
`VITE_API_BASE_URL` to the hosted backend URL including `/api`. Never put a backend secret
in a `VITE_*` variable.

## Security

- Never commit `.env`, databases or uploaded files.
- Keep API keys outside frontend code.
- Do not reuse demo credentials outside local development.
- Report vulnerabilities using [SECURITY.md](SECURITY.md).
- The included in-process SQLite/rate-limiter setup is designed for local and small deployments.

## Repository structure

```text
civiclens/
├── backend/       FastAPI, SQLAlchemy, AI providers and tests
├── frontend/      React 19, Vite and Vitest
├── docs/          Architecture, API and operation documentation
├── .github/       CI, issue and pull request templates
├── README.md
└── LICENSE
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Follow the existing architecture and add or update tests for behavioral changes.

## Roadmap

- Managed PostgreSQL and migrations
- External/replaced rate limiting
- Notifications
- Image similarity for duplicate detection
- Ward or municipal boundary data
- Officer escalation rules
- Larger datasets for AI accuracy evaluation
- Offline/PWA support

## License

CivicLens is available under the [MIT License](LICENSE).
