# FreshKeep

**Recover more. Waste less.**

FreshKeep is an expiry-date, supplier-return and food-donation management platform for small shops, supermarkets, pharmacies, fruits & vegetables stores, grocery/wholesale packaged-food shops and restaurants. It tracks every batch of stock, warns you before products expire or a supplier's return window closes, helps you prepare supplier returns and record cashback, shows how much money you recovered versus lost each month, and lets shops and restaurants donate safe near-expiry stock or surplus prepared food to nearby NGOs. A dedicated NGO portal lets NGOs search and manage incoming donation requests around Udupi and Mangaluru (Dakshina Kannada).

The app is bilingual (**English + ಕನ್ನಡ**), works on desktop and mobile, and installs as a PWA. It is an **IPBL project**.

![FreshKeep owner dashboard](docs/screenshots/dashboard.png)

## Live demo

**Play it now:** **[https://ankithashanubhogh.github.io/FreshKeep/](https://ankithashanubhogh.github.io/FreshKeep/)**

> **Browser demo mode:** The live link is a static build of the React PWA running with a built-in browser-storage backend (`frontend/src/lib/demo.ts`) that mirrors the same API surface and business rules. Static hosts (GitHub Pages, Netlify) cannot run a persistent FastAPI process, PostgreSQL database or the APScheduler job, so data is saved in that browser's `localStorage` only — it is not shared between devices. The full multi-user backend lives in [`backend/`](backend/) and runs locally or with Docker Compose (see below).

### Demo credentials

| Role | Name | Username | Password | Access |
|---|---|---|---|---|
| **Owner** | Ananya Rao | `owner` | `Owner@1234` | Everything: dashboard, batches, scanning, supplier returns **and refunds**, food donations, NGO directory management, waste, alerts, monthly reports, suppliers and settings |
| **Staff** | Ravi Kumar | `staff` | `Staff@1234` | Dashboard, batches, scanning, preparing/sending/cancelling supplier returns, food donations, waste log, alerts, own password and language |
| **NGO** | Annapoorna Meal Trust | `ngo` | `Ngo@1234` | NGO portal only: view donation requests, accept with pickup time, decline with reason, mark picked up, edit contact details, accepted food types, coordinates and accepting status |

These accounts are created by the sample seed for evaluation. On the live demo page the same credentials are pre-filled by the three quick-login buttons. You can also create your own account from **Create an account** (`/register`) as an owner, staff member or NGO.

> The directory ships with **8 sample NGOs** around Udupi and Mangaluru with real coordinates but **fictional names and contacts** (`9000000001`–`9000000008`, `*.example` emails) for safe demoing. Owners can add, geocode and manage real NGOs.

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
| FR1 | **Login & role-based access** | JWT bearer login with scrypt-hashed passwords. Three roles: `owner`, `staff` and `ngo`. Owner-only actions (reports, suppliers, settings, staff accounts, recording refunds, NGO directory writes) are enforced in the API and hidden or disabled in the UI. NGO accounts only reach the NGO portal and are blocked from shop endpoints. Deactivated accounts are locked out immediately. |
| FR2 | **Supplier return rules** | Each supplier stores a return rule (`AFTER_EXPIRY` or `BEFORE_EXPIRY`), window in days (0–365), refund percentage (0–100), phone, notes and active/inactive status. The rule, window, refund % and computed deadline are **snapshotted onto each batch** when it is saved, so later supplier edits never change existing batches. Inactive suppliers cannot be chosen for new batches. |
| FR3 | **Batch tracking** | Register a batch with product name, brand, category, barcode, supplier, quantity, cost price and expiry date. Batches are listed earliest-expiry-first (FEFO) with stock left, cost per unit, return deadline and colour status. Filter by red / yellow / green / closed or search by product, brand, barcode or supplier. |
| FR4 | **Barcode autofill** | Type a barcode or scan it with the device camera (`@zxing/browser`). The backend checks the local product cache first, then Open Food Facts, caches the result and prefills product details. If the camera or lookup is unavailable, manual entry still works with clear guidance. |
| FR5 | **Red / yellow / green status** | Every active batch is coloured by the **worst** of its expiry urgency and open return-deadline urgency. Default thresholds: red ≤ 3 days, yellow ≤ 7 days, green later (configurable by the owner). Expired batches are always red; batches with zero stock left are closed and never forced red. |
| FR6 | **Return deadlines** | Computed at save time in the shop's timezone (Asia/Kolkata): `AFTER_EXPIRY` → expiry date + window; `BEFORE_EXPIRY` → expiry date − window. The deadline drives the return status, return list and return-deadline alerts. |
| FR7 | **Alerts & reminders** | Per-user alerts for expiry and return deadlines, deduplicated by user + batch + type + due date. Yellow alerts escalate to red (and become unread again) when thresholds are reached; alerts disappear automatically when no longer applicable. A daily 08:00 IST job checks everything, with a startup catch-up run, refreshes after mutations, and an owner-only “Run alert check now” button. Users can mark alerts read individually or all at once. |
| FR8 | **Supplier returns & refunds** | Pick returnable batches grouped by supplier, choose quantities and prepare a return. Expected cashback = quantity × cost price × refund % ÷ 100, rounded half-up to paise. A prepared (draft) return **reserves stock immediately**; cancelling restores it; marking as sent awaits the supplier; the owner records the actual refund received (with optional note and visible difference vs expected). Stock sent back is never added back as sellable stock. |
| FR9 | **Waste log** | Record expired, damaged or surplus stock against a batch with quantity and note. Stock is deducted immediately and the rupee loss is calculated at the batch cost price. The form previews the loss and shows remaining stock after logging. |
| FR10 | **Monthly recovered-vs-lost report** | Calendar month in Asia/Kolkata. **Recovered** = actual refunds recorded in the month (by refunded date); **Lost** = waste logged in the month. Shows net result, expected refund on completed returns, refund difference, refund/waste counts, recovered-vs-lost bars, waste breakdown by type, refunded return items and waste entries, with previous/next month navigation. **Donated** is reported separately (completed donations, units and estimated stock value) and never changes recovered, lost or net. |
| FR11 | **Self-registration & store types** | Public `/register` page with role cards for **Owner**, **Staff** and **NGO**, mirroring backend validation. Owners choose a store type — fruits & vegetables (`produce`), grocery/wholesale packaged foods (`grocery`) or restaurant (`restaurant`) — plus business name and city, and update them later in Settings. Staff sign up into the existing workspace. NGOs sign up with their organisation details and get an unverified, accepting NGO record linked to their login. Can be disabled with `ALLOW_REGISTRATION=false` (`403 REGISTRATION_DISABLED`). |
| FR12 | **Food donations** | Donate eligible near-expiry batches (`is_food`, stock left, not expired, expiring within yellow days) or standalone restaurant prepared-food surplus (food name, type, quantity + unit, best-before, pickup window, mandatory safety confirmation and contact). Batch stock is reserved immediately and restored on cancel or decline; reassigning a declined batch donation re-validates and re-reserves it. A Donate action on eligible batches opens the form pre-filled. Bilingual forms, safety checklist and donation history with timeline/details. |
| FR13 | **NGO directory & nearby search** | Search NGOs by real-time distance using device GPS or city chips (Udupi, Manipal, Kundapura, Karkala, Mangaluru, Surathkal, Moodbidri, Puttur; remembered in the browser), with radius (1–200 km), food-type, accepting-only and keyword filters. Cards show phone, full address, distance, accepted food types, pickup hours, notes and Call / WhatsApp / Maps actions. Owners add/edit/deactivate/verify NGOs, geocode addresses through OpenStreetMap Nominatim and link one login per NGO. Deleting an NGO with donation history is blocked (`409 NGO_HAS_DONATIONS`). |
| FR14 | **NGO portal** | Separate teal-themed layout (`/ngo`, `/ngo/profile`) with header and mobile bottom navigation. NGOs see only donations addressed to their NGO; they can accept with a pickup time inside the donor's window and before best-before, decline with a reason (releasing stock back to the shop), mark food collected (from `requested` or `scheduled`), and edit contact details, accepted food types, coordinates and availability. Identity, verification and active status stay owner-managed. |

### Business rules at a glance

- **Status** = worst of expiry days and open return-deadline days using the owner's thresholds (`days ≤ red_days` → red, `≤ yellow_days` → yellow, otherwise green). Zero days or overdue is red. Closed batches (no stock left) are excluded.
- **Money** is calculated with decimal arithmetic; expected refunds round half-up to paise (₹0.01).
- **Stock movements**: draft return → stock reserved (deducted); cancel → stock restored; sent/refunded → stock stays deducted; waste → stock deducted immediately. Requested/scheduled donation → stock reserved (deducted); cancel or NGO decline → stock restored; reassigning a declined batch donation re-validates and reserves again; completed donation → stock stays deducted. Donations never count as supplier returns, refunds or waste.
- **Return lifecycle**: `draft` (Prepared) → `sent` (awaiting refund) → `refunded`; a draft can be `cancelled`. Only an owner can record/correct the refund.
- **Donation eligibility**: product `is_food = true`, stock remaining > 0, not expired (`expiry_date >= today`), and expiring within the shop's `yellow_days` threshold. Batch donations reserve `units` at the batch cost price for estimated value; prepared donations have no batch and no estimated value (they still count in donated count/units).
- **Donation lifecycle**: `requested` → `scheduled` → `completed`; `requested` or `scheduled` → `cancelled`; NGO `declined` only from `requested` (donor can then `reassign`). NGO accept records a `scheduled` event. Pickup time must be in the future, inside the donor's pickup window and not after best-before (`PICKUP_TIME_IN_PAST`, `PICKUP_OUTSIDE_WINDOW`, `PICKUP_AFTER_BEST_BEFORE`); completing after best-before returns `DONATION_PAST_SAFE_TIME`. The NGO can complete from `requested` or `scheduled`.
- **Store types** are workspace-level (`settings.store_type`: `produce`, `grocery` or `restaurant`; default `grocery`). They tailor Add Batch and donation hints (produce → produce/kg, grocery → packaged/packs, restaurant → cooked/meals); batch donation food type defaults to `produce` for produce stores, otherwise `packaged`.
- **Registration & roles**: single-workspace model. An owner signup updates the workspace business name, store type and city; staff signup joins the same workspace with staff permissions; NGO signup creates an active, accepting, unverified NGO and one linked `ngo` login. `POST /users` still creates only `owner`/`staff`; NGO logins are managed from the NGO record (role/full-name changes are blocked with `409 NGO_ACCOUNT_MANAGED`; deactivation and password reset are allowed).
- **Reports**: donated totals use `completed_at`; estimated value is captured at donation creation from the batch cost price. Recovered, lost and net are unchanged by donations.
- **Alerts** are generated per active shop user (`owner`/`staff`) for batches with stock left: expiry within yellow days (including overdue) and return deadline within 0–yellow days. Each alert has its own read state; NGO accounts do not receive shop alerts.
- **Month boundaries** follow Asia/Kolkata for status dates, alert dates and reports; timestamps are stored in UTC.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19 + TypeScript + Vite, React Router, Lucide icons, `vite-plugin-pwa` (installable PWA, offline app shell), Nunito + Noto Sans Kannada fonts |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2, Alembic, Pydantic v2, PyJWT, APScheduler |
| Database | PostgreSQL (12 tables; `pg8000` driver by default) |
| Barcode lookup | Open Food Facts API with local product cache |
| NGO geocoding | OpenStreetMap Nominatim search (owner-only, optional) |
| Frontend tests | Vitest + Testing Library + jsdom |
| Backend tests | pytest + FastAPI TestClient against a migrated PostgreSQL test database |
| Packaging | Dockerfiles + Docker Compose + nginx (frontend and `/api` reverse proxy) |

### Data model (12 tables)

`users` · `suppliers` · `products` · `batches` · `returns` · `return_items` · `alerts` · `waste_logs` · `settings` · `ngos` · `donations` · `donation_events`

Alembic migrations:

- `0001_initial` — original shop schema, constraints (status/rule/percentage/quantity checks) and indexes.
- `0002_food_donations` — adds `ngos`, `donations` and `donation_events`; extends `users.role` to include `ngo` with a nullable unique `ngo_id` FK (one login per NGO) and paired-role check constraint; adds `products.is_food` (default `true`).
- `0003_registration_store_profile` — adds `settings.business_name` (default `Rao General Store`), `settings.store_type` (default `grocery`, check `produce|grocery|restaurant`) and `settings.city` (default `Udupi`).

## Project structure

```text
expiry-return-platform/
├── backend/
│   ├── app/
│   │   ├── main.py            FastAPI app, startup alert catch-up, scheduler lifecycle
│   │   ├── config.py          Runtime settings from environment / backend/.env
│   │   ├── database.py        SQLAlchemy engine and sessions
│   │   ├── models.py          SQLAlchemy models for the 12 tables
│   │   ├── schemas.py         Pydantic request/response models
│   │   ├── domain.py          Deadline, status, refund, donation, month and alert rules
│   │   ├── security.py        scrypt password hashing + JWT tokens
│   │   ├── seed.py            Idempotent seed: settings, owner, demo shop data, NGOs & logins
│   │   ├── scheduler.py       APScheduler daily 08:00 Asia/Kolkata alert job
│   │   ├── routers/           auth, users, suppliers, products, batches, returns,
│   │   │                      waste, alerts, reports, dashboard, settings,
│   │   │                      ngos, donations, ngo_portal
│   │   └── services/          Alert sync, monthly report, settings helpers, donation rules
│   ├── alembic/               Migration environment + 0001_initial, 0002_food_donations,
│   │                         0003_registration_store_profile
│   ├── tests/                 pytest suite (rules, API, registration, donations & NGOs)
│   ├── requirements.txt       Runtime dependencies
│   ├── requirements-dev.txt   + pytest and pgserver
│   ├── Dockerfile
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── pages/             Login, Register, Dashboard, Batches, AddBatch, Returns,
│   │   │                      Donations, NgoDonations, NgoProfile, Waste, Alerts,
│   │   │                      Reports, Suppliers, Settings
│   │   ├── components/        Layout/NgoLayout, NgoFinder, DonationBits, donations/*,
│   │   │                      modals, shared UI
│   │   ├── contexts/          Auth and toast providers
│   │   ├── lib/               API client, session storage, date/validation/link helpers,
│   │   │                      browser demo backend (demo.ts) + tests
│   │   ├── i18n.tsx           English + Kannada dictionary (1,024 keys each)
│   │   └── styles*.css        Colourful responsive design system + styles-donations.css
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
- `python -m app.seed` is idempotent. With `SEED_DEMO=true` it creates the owner, staff and NGO demo accounts plus the sample shop (suppliers, products, batches, returns, waste logs and alerts) and 8 sample NGOs around Udupi/Mangaluru, linking `NGO_USERNAME` to the first NGO (Annapoorna Meal Trust). With `SEED_DEMO=false` it creates only the owner account from the `OWNER_*` variables; add staff accounts from **Settings → Staff accounts** and NGOs/users from the app. Sample NGO contacts are fictional; add real NGOs from **Donations → NGO directory**.
- Visitors can sign up as owner, staff or NGO at `/register` unless `ALLOW_REGISTRATION=false`. Run `alembic upgrade head` after pulling to apply migrations `0002_food_donations` and `0003_registration_store_profile`.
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
# Frontend — demo backend rule tests (including registration, NGOs & donations) + EN/KN translation parity tests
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

- `VITE_DEMO_MODE=true` makes `frontend/src/lib/api.ts` route every API call to `frontend/src/lib/demo.ts`, an in-browser backend with the same methods, rules, seeded shop, alerts, reports, self-registration, store profile, NGO directory, donations and NGO portal, persisted in `localStorage` under `eg_demo_db_v1`. Older saved demo databases are migrated additively (new NGO/donation collections, business profile fields and food flags).
- Demo-mode extras: quick-login buttons for **owner**, **staff** and **NGO** on the login page, a “Browser demo mode” notice and **Settings → Reset demo data**, which restores the original sample shop, 8 sample NGOs and demo logins. The `/register` page works in demo mode too.
- NGO geocoding in demo mode calls OpenStreetMap Nominatim directly from the browser and fails soft (all-null result) when offline or blocked; coordinates can always be entered manually.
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
| `SEED_DEMO` | `false` | Seed sample shop + staff account + 8 sample NGOs with `python -m app.seed` |
| `OWNER_USERNAME` / `OWNER_PASSWORD` / `OWNER_FULL_NAME` | `owner` / `Owner@1234` / `Ananya Rao` | Initial owner account |
| `STAFF_USERNAME` / `STAFF_PASSWORD` / `STAFF_FULL_NAME` | `staff` / `Staff@1234` / `Ravi Kumar` | Sample staff account (when `SEED_DEMO=true`) |
| `NGO_USERNAME` / `NGO_PASSWORD` / `NGO_FULL_NAME` | `ngo` / `Ngo@1234` / `Annapoorna Meal Trust` | Demo NGO portal login linked to the first seeded NGO (when `SEED_DEMO=true`) |
| `ALLOW_REGISTRATION` | `true` | Allow public owner/staff/NGO signup at `/register`; `false` returns `403 REGISTRATION_DISABLED` |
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
| Auth | `POST /auth/login`, `POST /auth/register` (owner/staff/ngo; returns token, user and `shop`), `GET /auth/me`, `POST /auth/change-password` |
| Users (owner) | `GET /users`, `POST /users` (owner/staff only), `PATCH /users/{id}` (role, active flag, password reset; NGO accounts reject role/full-name edits with `409 NGO_ACCOUNT_MANAGED`) |
| Suppliers (owner) | `GET /suppliers`, `GET /suppliers/{id}`, `POST /suppliers`, `PATCH /suppliers/{id}` |
| Products | `GET /products/lookup/{barcode}` (local cache → Open Food Facts) |
| Batches | `POST /batches`, `GET /batches`, `GET /batches/{id}` (products carry `is_food`) |
| Returns | `GET /returns`, `GET /returns/returnable`, `POST /returns`, `PATCH /returns/{id}` (`send`, `cancel`, `refund`) |
| NGOs (shop read) | `GET /ngos` (`lat`+`lng`, `radius_km`, `q`, `food_type`, `accepting_only`, `include_inactive`), `GET /ngos/{id}` |
| NGO directory (owner) | `POST /ngos`, `PATCH /ngos/{id}`, `DELETE /ngos/{id}` (`409 NGO_HAS_DONATIONS` if history), `POST /ngos/{id}/account` (one login per NGO), `GET /ngos/geocode?q=` (Nominatim) |
| Donations (shop) | `GET /donations/eligible-batches`, `GET /donations`, `GET /donations/{id}`, `POST /donations` (batch or prepared), `PATCH /donations/{id}` (`schedule`, `complete`, `cancel`, `reassign`) |
| NGO portal | `GET /ngo/me`, `PATCH /ngo/me`, `GET /ngo/donations`, `PATCH /ngo/donations/{id}` (`accept`, `decline`, `complete`) |
| Waste | `GET /waste`, `POST /waste` |
| Alerts | `GET /alerts`, `PATCH /alerts/{id}/read`, `POST /alerts/read-all`, `POST /alerts/run-check` (owner) |
| Reports (owner) | `GET /reports/monthly?month=YYYY-MM` (includes `donated_count`, `donated_units`, `donated_value`, `donations`) |
| Dashboard | `GET /dashboard` (owner monthly summary includes `month_donated_*`) |
| Settings | `GET /settings`, `PATCH /settings` (owner; thresholds plus optional `business_name`, `store_type`, `city`) |
| Health | `GET /health` |

## Notes & limitations

- **Camera scanning** works on `localhost` or HTTPS only (browser requirement for camera access). Typing the barcode or skipping the scan always works.
- **Open Food Facts** lookups need internet access; unknown or offline barcodes fall back to manual product entry. The local product cache is searched first.
- **NGO directory sample data** includes 8 NGOs across Udupi and Mangaluru with real coordinates but fictional contacts/emails (`9000000001`–`9000000008`, `*.example`) for safe evaluation. Owners can add real NGOs, geocode their addresses through OpenStreetMap Nominatim (needs internet; errors return an all-null result so coordinates can be typed manually) and link one NGO login per record.
- **Donation safety** is declaration-based: donors must confirm the food is safe and not for sale, batch donations are limited to food items near expiry, and pickup/completion is blocked after best-before. The receiving NGO is responsible for final inspection on collection.
- **Single workspace**: FreshKeep stores one shop profile (`settings`). An owner signup updates that workspace profile; staff and additional owners share the same workspace data on a backend deployment.
- **Demo mode is a preview**, not a multi-user production deployment: data stays in one browser and can be reset, and demo passwords are not hashed. Use the FastAPI + PostgreSQL stack for real shop data.
- **GitHub Pages deep links** are rendered through `404.html`, so the initial document request for a direct link (e.g. `/FreshKeep/batches`) returns HTTP 404 from GitHub while the app itself loads and routes correctly. Navigating inside the app has no such status. Netlify serves deep links with HTTP 200 via `_redirects`.
- Run a single backend instance when `ENABLE_SCHEDULER=true` to avoid duplicate scheduler processes; alert generation is deduplicated, so repeated checks are safe.
- Change the seeded passwords and `JWT_SECRET` before using the app with real stock or accounts.

## Credits

Built as an **IPBL project** — FreshKeep · _Recover more. Waste less._
