# FreshKeep

**Recover more. Waste less.**

FreshKeep is an expiry-date and supplier-return management platform for small shops, supermarkets and pharmacies. It tracks every batch of stock, warns you before products expire or a supplier's return window closes, helps you prepare supplier returns and record cashback, and shows how much money you recovered versus lost each month.

The app is bilingual (**English + ಕನ್ನಡ**), works on desktop and mobile, and installs as a PWA. It is an **IPBL project**.

![FreshKeep owner dashboard](docs/screenshots/dashboard.png)

## Live demo

**Play it now:** **[https://ankithashanubhogh.github.io/FreshKeep/](https://ankithashanubhogh.github.io/FreshKeep/)**

> **Browser demo mode:** The live link is a static build of the React PWA running with a built-in browser-storage backend (`frontend/src/lib/demo.ts`) that mirrors the same API surface and business rules. Static hosts (GitHub Pages, Netlify) cannot run a persistent FastAPI process, PostgreSQL database or the APScheduler job, so data is saved in that browser's `localStorage` only — it is not shared between devices. The full multi-user backend lives in [`backend/`](backend/) and runs locally or with Docker Compose (see below).

### Demo credentials

| Role | Name | Username | Password | Access |
|---|---|---|---|---|
| **Owner** | Ananya Rao | `owner` | `Owner@1234` | Everything: dashboard, batches, scanning, supplier returns **and refunds**, waste, alerts, monthly reports, suppliers and settings |
| **Staff** | Ravi Kumar | `staff` | `Staff@1234` | Dashboard, batches, scanning, preparing/sending/cancelling supplier returns, waste log, alerts, own password and language |

These accounts are created by the sample seed for evaluation. On the live demo page the same credentials are pre-filled by the two quick-login buttons.

## Screenshots

| Owner dashboard | Dashboard in Kannada |
|---|---|
| ![Owner dashboard](docs/screenshots/dashboard.png) | ![Dashboard in Kannada](docs/screenshots/dashboard-kannada.png) |

| Scan & add batch | Supplier returns |
|---|---|
| ![Scan and add batch](docs/screenshots/add-batch.png) | ![Supplier returns](docs/screenshots/returns.png) |

| Monthly report | Suppliers & return rules |
|---|---|
| ![Monthly report](docs/screenshots/reports.png) | ![Suppliers](docs/screenshots/suppliers.png) |

| Mobile dashboard | Mobile dashboard (ಕನ್ನಡ) | Mobile menu |
|---|---|---|
| ![Mobile dashboard](docs/screenshots/mobile-dashboard.png) | ![Mobile Kannada dashboard](docs/screenshots/mobile-dashboard-kannada.png) | ![Mobile menu](docs/screenshots/mobile-more.png) |

More screenshots (login, batches, alerts, waste, settings, mobile returns) are in [`docs/screenshots/`](docs/screenshots/).

## Features

| # | Requirement | How FreshKeep implements it |
|---|---|---|
| FR1 | **Login & role-based access** | JWT bearer login with scrypt-hashed passwords. Two roles: `owner` and `staff`. Owner-only actions (reports, suppliers, settings, staff accounts, recording refunds) are enforced in the API and hidden or disabled in the UI. Deactivated accounts are locked out immediately. |
| FR2 | **Supplier return rules** | Each supplier stores a return rule (`AFTER_EXPIRY` or `BEFORE_EXPIRY`), window in days (0–365), refund percentage (0–100), phone, notes and active/inactive status. The rule, window, refund % and computed deadline are **snapshotted onto each batch** when it is saved, so later supplier edits never change existing batches. Inactive suppliers cannot be chosen for new batches. |
| FR3 | **Batch tracking** | Register a batch with product name, brand, category, barcode, supplier, quantity, cost price and expiry date. Batches are listed earliest-expiry-first (FEFO) with stock left, cost per unit, return deadline and colour status. Filter by red / yellow / green / closed or search by product, brand, barcode or supplier. |
| FR4 | **Barcode autofill** | Type a barcode or scan it with the device camera (`@zxing/browser`). The backend checks the local product cache first, then Open Food Facts, caches the result and prefills product details. If the camera or lookup is unavailable, manual entry still works with clear guidance. |
| FR5 | **Red / yellow / green status** | Every active batch is coloured by the **worst** of its expiry urgency and open return-deadline urgency. Default thresholds: red ≤ 3 days, yellow ≤ 7 days, green later (configurable by the owner). Expired batches are always red; batches with zero stock left are closed and never forced red. |
| FR6 | **Return deadlines** | Computed at save time in the shop's timezone (Asia/Kolkata): `AFTER_EXPIRY` → expiry date + window; `BEFORE_EXPIRY` → expiry date − window. The deadline drives the return status, return list and return-deadline alerts. |
| FR7 | **Alerts & reminders** | Per-user alerts for expiry and return deadlines, deduplicated by user + batch + type + due date. Yellow alerts escalate to red (and become unread again) when thresholds are reached; alerts disappear automatically when no longer applicable. A daily 08:00 IST job checks everything, with a startup catch-up run, refreshes after mutations, and an owner-only “Run alert check now” button. Users can mark alerts read individually or all at once. |
| FR8 | **Supplier returns & refunds** | Pick returnable batches grouped by supplier, choose quantities and prepare a return. Expected cashback = quantity × cost price × refund % ÷ 100, rounded half-up to paise. A prepared (draft) return **reserves stock immediately**; cancelling restores it; marking as sent awaits the supplier; the owner records the actual refund received (with optional note and visible difference vs expected). Stock sent back is never added back as sellable stock. |
| FR9 | **Waste log** | Record expired, damaged or surplus stock against a batch with quantity and note. Stock is deducted immediately and the rupee loss is calculated at the batch cost price. The form previews the loss and shows remaining stock after logging. |
| FR10 | **Monthly recovered-vs-lost report** | Calendar month in Asia/Kolkata. **Recovered** = actual refunds recorded in the month (by refunded date); **Lost** = waste logged in the month. Shows net result, expected refund on completed returns, refund difference, refund/waste counts, recovered-vs-lost bars, waste breakdown by type, refunded return items and waste entries, with previous/next month navigation. |

### Business rules at a glance

- **Status** = worst of expiry days and open return-deadline days using the owner's thresholds (`days ≤ red_days` → red, `≤ yellow_days` → yellow, otherwise green). Zero days or overdue is red. Closed batches (no stock left) are excluded.
- **Money** is calculated with decimal arithmetic; expected refunds round half-up to paise (₹0.01).
- **Stock movements**: draft return → stock reserved (deducted); cancel → stock restored; sent/refunded → stock stays deducted; waste → stock deducted immediately.
- **Return lifecycle**: `draft` (Prepared) → `sent` (awaiting refund) → `refunded`; a draft can be `cancelled`. Only an owner can record/correct the refund.
- **Alerts** are generated per active user for batches with stock left: expiry within yellow days (including overdue) and return deadline within 0–yellow days. Each alert has its own read state.
- **Month boundaries** follow Asia/Kolkata for status dates, alert dates and reports; timestamps are stored in UTC.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19 + TypeScript + Vite, React Router, Lucide icons, `vite-plugin-pwa` (installable PWA, offline app shell), Nunito + Noto Sans Kannada fonts |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2, Alembic, Pydantic v2, PyJWT, APScheduler |
| Database | PostgreSQL (9 tables; `pg8000` driver by default) |
| Barcode lookup | Open Food Facts API with local product cache |
| Frontend tests | Vitest + Testing Library + jsdom |
| Backend tests | pytest + FastAPI TestClient against a migrated PostgreSQL test database |
| Packaging | Dockerfiles + Docker Compose + nginx (frontend and `/api` reverse proxy) |

### Data model (9 tables)

`users` · `suppliers` · `products` · `batches` · `returns` · `return_items` · `alerts` · `waste_logs` · `settings`

Alembic migration `0001_initial` creates the full schema, constraints (status/rule/percentage/quantity checks) and indexes.

## Project structure

```text
expiry-return-platform/
├── backend/
│   ├── app/
│   │   ├── main.py            FastAPI app, startup alert catch-up, scheduler lifecycle
│   │   ├── config.py          Runtime settings from environment / backend/.env
│   │   ├── database.py        SQLAlchemy engine and sessions
│   │   ├── models.py          SQLAlchemy models for the 9 tables
│   │   ├── schemas.py         Pydantic request/response models
│   │   ├── domain.py          Deadline, status, refund, month and alert rules
│   │   ├── security.py        scrypt password hashing + JWT tokens
│   │   ├── seed.py            Idempotent seed: settings, owner, demo shop data
│   │   ├── scheduler.py       APScheduler daily 08:00 Asia/Kolkata alert job
│   │   ├── routers/           auth, users, suppliers, products, batches, returns,
│   │   │                      waste, alerts, reports, dashboard, settings
│   │   └── services/          Alert sync, monthly report, settings helpers
│   ├── alembic/               Migration environment + 0001_initial
│   ├── tests/                 pytest suite (rules + API integration)
│   ├── requirements.txt       Runtime dependencies
│   ├── requirements-dev.txt   + pytest and pgserver
│   ├── Dockerfile
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── pages/             Login, Dashboard, Batches, AddBatch, Returns, Waste,
│   │   │                      Alerts, Reports, Suppliers, Settings
│   │   ├── components/        Layout/navigation, modals, shared UI
│   │   ├── contexts/          Auth and toast providers
│   │   ├── lib/               API client, session storage, date helpers,
│   │   │                      browser demo backend (demo.ts) + tests
│   │   ├── i18n.tsx           English + Kannada dictionary (531 keys each)
│   │   └── styles*.css        Colourful responsive design system
│   ├── public/                PWA icons, favicon, robots.txt, _redirects
│   ├── scripts/               github-pages-postbuild.mjs (404.html fallback)
│   ├── Dockerfile
│   ├── nginx.conf
│   ├── .env.development       VITE_DEMO_MODE=false (local dev)
│   ├── .env.netlify           VITE_DEMO_MODE=true (Netlify demo build)
│   └── .env.github            VITE_DEMO_MODE=true, VITE_BASE=/FreshKeep/
├── docs/screenshots/
├── docker-compose.yml
├── netlify.toml               Netlify build settings (demo mode)
├── .env.example               Docker Compose settings
├── .gitignore
└── README.md
```

## Run it locally (full stack)

Prerequisites: **Python 3.11+**, **Node.js 20+** and a running **PostgreSQL 14+** server. Commands are shown for bash; on Windows PowerShell use `Copy-Item` instead of `cp` and `.venv\Scripts\Activate.ps1` to activate the virtual environment.

### 1. Database

Create a database (and optionally a separate test database):

```bash
createdb freshkeep
createdb expiryguard_test   # only needed for backend tests
```

### 2. Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
# Edit .env: set DATABASE_URL to your PostgreSQL user/password, e.g.
# DATABASE_URL=postgresql+pg8000://postgres:postgres@127.0.0.1:5432/freshkeep
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload --port 8000
```

- API: `http://127.0.0.1:8000` · interactive docs: `http://127.0.0.1:8000/docs` · health: `http://127.0.0.1:8000/health`
- `python -m app.seed` is idempotent. With `SEED_DEMO=true` it creates the owner and staff demo accounts plus the sample shop (suppliers, products, batches, returns, waste logs and alerts). With `SEED_DEMO=false` it creates only the owner account from the `OWNER_*` variables; add staff accounts from **Settings → Staff accounts**.
- The daily alert job runs inside the API process at 08:00 `TIMEZONE` when `ENABLE_SCHEDULER=true`; a catch-up run executes at startup.

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open **http://127.0.0.1:5173**. Vite proxies `/api/*` to the backend at `http://127.0.0.1:8000` (stripping the `/api` prefix). `frontend/.env.development` keeps `VITE_DEMO_MODE=false`, so the UI talks to the real API.

### Tests

```bash
# Backend — needs an empty PostgreSQL database named expiryguard_test
cd backend
TEST_DATABASE_URL=postgresql+pg8000://postgres:postgres@127.0.0.1:5432/expiryguard_test pytest
```

```bash
# Frontend — demo backend rule tests + EN/KN translation parity tests
cd frontend
npm test
npm run build
```

The backend test suite migrates the test database and truncates its tables between tests; never point `TEST_DATABASE_URL` at your real database.

## Run with Docker Compose

Docker files are provided for a one-command deployment:

```bash
cp .env.example .env       # review passwords and JWT_SECRET
docker compose up --build
```

- Frontend (built PWA behind nginx): **http://localhost:8080**
- Backend (FastAPI, also exposed for `/docs`): **http://localhost:8000**
- PostgreSQL 16 data persists in the `freshkeep_pgdata` volume.
- On startup the backend container runs `alembic upgrade head`, `python -m app.seed`, then uvicorn. The frontend container proxies `/api/` to `backend:8000` internally, so the browser only talks to one origin.
- Set `SEED_DEMO=false` and change the default passwords and `JWT_SECRET` for a real shop deployment.

The Docker files follow the same commands as the native setup; the flows described in this README were verified with a native PostgreSQL + uvicorn + Vite stack.

## Browser demo mode, GitHub Pages & Netlify

The public deployment is a pure static PWA in **browser demo mode**. Both static-host builds share the same demo backend; they only differ in the base path.

- `VITE_DEMO_MODE=true` makes `frontend/src/lib/api.ts` route every API call to `frontend/src/lib/demo.ts`, an in-browser backend with the same methods, rules, seeded shop, alerts and reports, persisted in `localStorage` under `eg_demo_db_v1`.
- Demo-mode extras: quick-login buttons on the login page, a “Browser demo mode” notice and **Settings → Reset demo data**, which restores the original sample shop.
- Passwords in demo mode are stored locally in plain text for preview convenience only; the real backend stores scrypt hashes.

### GitHub Pages (live demo)

The live demo at **[ankithashanubhogh.github.io/FreshKeep](https://ankithashanubhogh.github.io/FreshKeep/)** is served from the `gh-pages` branch.

```bash
cd frontend
npm run build:github    # tsc --noEmit && vite build --mode github && 404.html fallback
```

- `.env.github` sets `VITE_BASE=/FreshKeep/` and `VITE_DEMO_MODE=true`; Vite, the manifest (`start_url`, `scope`, icons), the service worker and the React Router basename all use that base path.
- `frontend/scripts/github-pages-postbuild.mjs` copies `dist/index.html` to `dist/404.html` so direct deep links (for example `/FreshKeep/batches`) still boot the app, and writes `.nojekyll`.
- Publish the contents of `frontend/dist` to the `gh-pages` branch (GitHub **Settings → Pages → Source: gh-pages / root**).

### Netlify

[`netlify.toml`](netlify.toml) at the repo root contains the ready-made Netlify settings, so importing this Git repository into Netlify needs no manual build configuration (or run `netlify deploy --prod` from the repo root with the Netlify CLI):

```bash
cd frontend
npm run build:netlify   # tsc --noEmit && vite build --mode netlify (reads .env.netlify)
npm run preview         # http://127.0.0.1:4173
```

| Setting | Value |
|---|---|
| Base directory | `frontend` |
| Build command | `npm run build:netlify` |
| Publish directory | `dist` (i.e. `frontend/dist` from the repo root) |
| Environment variable | `VITE_DEMO_MODE=true` (also set by `.env.netlify` during the netlify mode build) |

- `frontend/public/_redirects` (`/* /index.html 200`) provides SPA routing on Netlify.
- The `gh-pages` branch is a built artifact branch; Netlify should build from `main`.

## Configuration

Backend settings live in environment variables or `backend/.env` (see [`backend/.env.example`](backend/.env.example)):

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | `postgresql+pg8000://postgres@127.0.0.1:55432/expiryguard` | SQLAlchemy PostgreSQL URL |
| `JWT_SECRET` | dev-only placeholder | Signing key for login tokens — **change in production** |
| `ACCESS_TOKEN_MINUTES` | `720` | Login token lifetime (12 hours) |
| `TIMEZONE` | `Asia/Kolkata` | Timezone for statuses, alert days and reports |
| `CORS_ORIGINS` | empty | Comma-separated extra browser origins allowed to call the API |
| `ENABLE_SCHEDULER` | `true` | Start the in-process daily alert scheduler |
| `SCHEDULER_HOUR` / `SCHEDULER_MINUTE` | `8` / `0` | Daily alert check time |
| `SEED_DEMO` | `false` | Seed sample shop + staff account with `python -m app.seed` |
| `OWNER_USERNAME` / `OWNER_PASSWORD` / `OWNER_FULL_NAME` | `owner` / `Owner@1234` / `Ananya Rao` | Initial owner account |
| `STAFF_USERNAME` / `STAFF_PASSWORD` / `STAFF_FULL_NAME` | `staff` / `Staff@1234` / `Ravi Kumar` | Sample staff account (when `SEED_DEMO=true`) |
| `OFF_TIMEOUT_SECONDS` | `6.0` | Timeout for Open Food Facts lookups |

Frontend build-time variables:

| Variable | Where | Purpose |
|---|---|---|
| `VITE_DEMO_MODE` | `frontend/.env.development` (`false`), `frontend/.env.netlify` and `.env.github` (`true`), Docker build arg (`false`) | Use the browser demo backend instead of HTTP calls |
| `VITE_BASE` | `frontend/.env.github` (`/FreshKeep/`), otherwise `/` | Sub-path the PWA is hosted under (Vite base, router basename, manifest scope) |

## API overview

All API routes are prefixed with `/api` from the browser (Vite/nginx proxy strips the prefix). FastAPI exposes full schemas at `/docs`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login`, `GET /auth/me`, `POST /auth/change-password` |
| Users (owner) | `GET /users`, `POST /users`, `PATCH /users/{id}` (role, active flag, password reset) |
| Suppliers (owner) | `GET /suppliers`, `GET /suppliers/{id}`, `POST /suppliers`, `PATCH /suppliers/{id}` |
| Products | `GET /products/lookup/{barcode}` (local cache → Open Food Facts) |
| Batches | `POST /batches`, `GET /batches`, `GET /batches/{id}` |
| Returns | `GET /returns`, `GET /returns/returnable`, `POST /returns`, `PATCH /returns/{id}` (`send`, `cancel`, `refund`) |
| Waste | `GET /waste`, `POST /waste` |
| Alerts | `GET /alerts`, `PATCH /alerts/{id}/read`, `POST /alerts/read-all`, `POST /alerts/run-check` (owner) |
| Reports (owner) | `GET /reports/monthly?month=YYYY-MM` |
| Dashboard | `GET /dashboard` |
| Settings | `GET /settings`, `PATCH /settings` (owner) |
| Health | `GET /health` |

## Notes & limitations

- **Camera scanning** works on `localhost` or HTTPS only (browser requirement for camera access). Typing the barcode or skipping the scan always works.
- **Open Food Facts** lookups need internet access; unknown or offline barcodes fall back to manual product entry. The local product cache is searched first.
- **Demo mode is a preview**, not a multi-user production deployment: data stays in one browser and can be reset, and demo passwords are not hashed. Use the FastAPI + PostgreSQL stack for real shop data.
- **GitHub Pages deep links** are rendered through `404.html`, so the initial document request for a direct link (e.g. `/FreshKeep/batches`) returns HTTP 404 from GitHub while the app itself loads and routes correctly. Navigating inside the app has no such status. Netlify serves deep links with HTTP 200 via `_redirects`.
- Run a single backend instance when `ENABLE_SCHEDULER=true` to avoid duplicate scheduler processes; alert generation is deduplicated, so repeated checks are safe.
- Change the seeded passwords and `JWT_SECRET` before using the app with real stock or accounts.

## Credits

Built as an **IPBL project** — FreshKeep · _Recover more. Waste less._
