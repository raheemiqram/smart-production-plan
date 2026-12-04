# DevPlanner — Smart Production Planning & Schedule Optimisation Platform

A multi-tenant SaaS for manufacturing companies. It turns production orders, routings, machines, shifts,
skills, maintenance windows and material availability into an **optimised, approved and published
production schedule**. The engine is Google OR-Tools CP-SAT. Around it sit what-if scenarios, an approval
workflow, shop-floor execution tracking, KPIs, an append-only audit trail and an optional AI assistant.

The platform was first designed for a furniture manufacturer (DevMatrix / Nagarro, University of Moratuwa
brief). It is now industry-neutral: every company gets its own isolated workspace, and an **industry
template** (Furniture, Metal fabrication, Food & beverage, Apparel, or Blank) gives it a working
factory model on day one.

## Documentation

| Document | For |
|---|---|
| **[User Guide](docs/USER_GUIDE.md)** | Step-by-step manual with screenshots for every role: platform admin, company admin, planner, manager, supervisor. Ends with an end-to-end exercise. |
| **[Technical Guide](docs/TECHNICAL_GUIDE.md)** | How it works inside: architecture, data model, multi-tenancy, the CP-SAT optimisation model, API, security, testing, deployment and how to extend it. |
| [OpenAPI spec](docs/openapi.json) | Machine-readable API description (also live at `/docs`). |

---

## Contents
1. [Features](#features)
2. [Architecture](#architecture)
3. [Repository layout](#repository-layout)
4. [Quick start (Docker)](#quick-start-docker)
5. [Demo companies and accounts](#demo-companies-and-accounts)
6. [Running without Docker](#running-without-docker)
7. [Environments: local, staging, production](#environments-local-staging-production)
8. [Command reference (make / run.sh / run.ps1)](#command-reference)
9. [Multi-tenancy (SaaS)](#multi-tenancy-saas)
10. [Roles and permissions](#roles-and-permissions)
11. [Planning workflow](#planning-workflow)
12. [AI assistant setup](#ai-assistant-setup)
13. [Configuration reference](#configuration-reference)
14. [Testing](#testing)
15. [Deployment](#deployment)
16. [Backup and restore](#backup-and-restore)
17. [Security notes](#security-notes)
18. [Troubleshooting](#troubleshooting)

---

## Features

| Area | What you get |
|---|---|
| **SaaS / multi-company** | Isolated company workspaces. A platform console creates companies from industry templates and can suspend or reactivate them. Per-company users, data, schedules, AI settings and audit trail. |
| **Planning data** | Products, routings (sequenced operations with setup and run times and required skills), bills of materials, machines, shifts, workers with skills, maintenance windows, materials with incoming stock, production orders. Full CRUD, search, and CSV import with templates, dry-run preview and all-or-nothing commits that report errors by line. |
| **Validation** | A pre-flight report (unroutable products, missing machine types or skills, impossible due dates and more). The optimiser refuses invalid input instead of producing a misleading plan. |
| **Optimisation** | CP-SAT scheduling with precedence, machine capacity, shifts and calendars, maintenance, worker skills and material arrival constraints. It minimises weighted tardiness and makespan. Runs are asynchronous on Celery with a frozen input snapshot. Re-optimisation is debounced and triggers automatically when inputs change. |
| **Scenarios** | What-if experiments (rush orders, machine down, extra shift, and so on), compared against the published baseline. |
| **Approval workflow** | generated → submitted → approved/rejected → published, with optimistic locking. Exactly one published schedule per company, and full approval history. |
| **Execution** | Supervisors see the published schedule and record start, finish and completed quantities. Exception reporting and resolution. |
| **Dashboards and reports** | Role-aware dashboards, KPIs (on-time rate, utilisation, adherence, planned vs completed), CSV export. |
| **Live updates** | Server-sent events, scoped per company and per user. In-app notifications. |
| **Audit** | An append-only audit log (enforced by a database trigger). Secrets are always scrubbed. |
| **AI assistant (optional)** | Company admins configure Claude, OpenAI or any OpenAI-compatible endpoint. Answers are grounded in that company's data and limited to the asking user's permissions. Keys are encrypted at rest. |

## Architecture

```
                  ┌────────────── nginx (staging / production) ──────────────┐
 browser ───────► │  /            → web  (Next.js, standalone server)          │
                  │  /api, /docs  → api  (FastAPI + gunicorn/uvicorn)         │
                  └───────────────────────────────────────────────────────────┘
                                   │                    ▲ SSE (Redis pub/sub)
                                   ▼                    │
     PostgreSQL 17  ◄──── SQLAlchemy 2 (async) ──── api ─┴─► Redis 7 ◄── Celery worker (OR-Tools CP-SAT)
     (Alembic migrations, tenant-scoped rows)                (broker, rate limits, debounce, events)
```

* **Backend**: FastAPI, SQLAlchemy 2 (async, asyncpg), Alembic, Pydantic v2, JWT access and refresh
  tokens, bcrypt, Celery and Redis, OR-Tools. Layering: `api` (routers) → `services` (business rules)
  → `repositories` (one generic repository) → `models`. One CRUD router factory serves every
  master-data entity (DRY).
* **Frontend**: Next.js (App Router, TypeScript) and Tailwind CSS. It follows the "DevPlanner Enterprise
  Web App" Figma design (see `docs/design-reference/`). What a user sees comes from their login
  (role and permissions), never from a client-side switch.
* **Scalability**: the API is stateless, so you can scale replicas. Solver work runs on Celery workers
  (`WORKER_REPLICAS`). Redis holds events, rate limits and debounce state. Database pools are
  configurable. Without a worker (`CELERY_TASK_ALWAYS_EAGER=true`), runs execute inside the API
  process, which is convenient for development.

## Repository layout

```
backend/                 FastAPI service
  app/api/               routers (v1), dependencies, generic CRUD router factory
  app/core/              settings, security, permissions, events, crypto, logging
  app/db/                engine/session, base model, tenancy enforcement
  app/models/            SQLAlchemy models (every tenant table carries organization_id)
  app/services/          business logic (planning, optimisation, approval, insights, AI ...)
  app/optimizer/         CP-SAT model, calendars, input building
  app/tenancy/           industry templates + company provisioning
  app/ai/                provider adapters (Claude, OpenAI, OpenAI-compatible) + grounding context
  app/workers/           Celery app, tasks, job bodies
  app/cli/seed.py        idempotent bootstrap / demo data
  alembic/               migrations (the only source of schema)
  tests/                 pytest suite (real PostgreSQL + Redis)
frontend/                Next.js app (+ Playwright e2e tests in frontend/e2e)
docker/                  Dockerfiles (backend, frontend), nginx config
docker-compose*.yml      base stack + local / staging / production overlays
scripts/run.sh           task runner (Linux, macOS, WSL, Git Bash)
scripts/run.ps1          task runner (Windows PowerShell)
Makefile                 thin wrapper over scripts/run.sh
docs/                    design reference screenshots, OpenAPI export
.env.<env>.example       configuration templates per environment
```

## Quick start (Docker)

Requirements: Docker Desktop or Docker Engine with Compose v2.

**Linux / macOS / WSL**
```bash
make setup        # creates .env.local from .env.local.example
make up           # builds and starts db, redis, migrate (+ demo seed), api, worker, web
```

**Windows (PowerShell)**
```powershell
.\scripts\run.ps1 setup
.\scripts\run.ps1 up
```
If script execution is blocked, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.
Without `make`, `./scripts/run.sh up` works the same on Linux and macOS.

Then open:

| URL | What |
|---|---|
| http://localhost:3000 | Web app |
| http://localhost:8000/docs | Interactive API docs (Swagger). Disabled in production. |
| http://localhost:8000/health | Health check (database + Redis) |

The local stack hot-reloads both backend and frontend code. If ports clash with services already on your
machine, change `DB_PORT`, `REDIS_PORT`, `API_PORT` and `WEB_PORT` in `.env.local`.

## Demo companies and accounts

With `SEED_ARGS=--demo` (the default for local and staging), seeding creates one **platform administrator**
and **four demo companies**, one per industry template. Seeding is idempotent: running it again changes
nothing.

| Workspace code | Company | Industry | Logins (password `Password@123`) |
|---|---|---|---|
| `moratuwa-furniture` | Moratuwa Furniture Works | Furniture | `admin@ / planner@ / manager@ / supervisor@furniture.demo` |
| `colombo-steelworks` | Colombo Steelworks | Metal fabrication | `…@steel.demo` |
| `ceylon-bakehouse` | Ceylon Bakehouse | Food & beverage | `…@bakery.demo` |
| `kandy-apparel` | Kandy Apparel | Apparel / textile | `…@apparel.demo` |

**Platform administrator**: `FIRST_ADMIN_EMAIL` / `FIRST_ADMIN_PASSWORD` from your env file
(local default `admin@devplanner.io` / `Admin@12345`). This account manages companies only. It cannot open
any company's planning data.

New staff can request access on the **Register** page with their company's **workspace code**. The account
stays inactive until that company's admin activates it under **Users**. Administrator access cannot be
requested this way.

## Running without Docker

Requirements: Python 3.12+, Node 20+, PostgreSQL 14+, Redis 6+.

```bash
make setup                       # or: ./scripts/run.sh setup   /  .\scripts\run.ps1 setup
# edit .env.local: POSTGRES_* and REDIS_URL for your local services
make install                     # backend/.venv + npm install
make dev-api                     # migrate, seed, API on :8000 (optimisations run in-process)
make dev-web                     # in a second terminal: Next.js on :3000
```
Create the database first, for example: `createuser -P devplanner && createdb -O devplanner devplanner`.

## Environments: local, staging, production

| | local | staging | production |
|---|---|---|---|
| Env file | `.env.local` | `.env.staging` | `.env.production` |
| Images | `dev` targets, source bind-mounted, hot reload | `runtime` targets (immutable, non-root) | `runtime` targets |
| Entry | web :3000, api :8000, db and redis published | nginx on `HTTP_PORT` only | nginx on `HTTP_PORT` only |
| Demo data | yes | yes (`SEED_ARGS=--demo`) | no (platform admin only) |
| API docs | yes | yes | disabled |
| Logs | text | JSON | JSON, rotated |
| Workers | 1 | 1 replica | 2 replicas (`WORKER_REPLICAS`) |
| Secrets | safe dev defaults | **must** be replaced | **must** be replaced |

Choose an environment with `ENV=` (make or run.sh) or `-Env` (PowerShell):
```bash
make setup ENV=production        # creates .env.production; edit every "change-me" value
make up ENV=production
```
In staging and production the API **refuses to start** with a weak `SECRET_KEY` or any remaining
`change-me` placeholder. The scripts check for placeholders before starting too.

## Command reference

`make <target> [ENV=…]` = `ENV=… ./scripts/run.sh <target>` = `.\scripts\run.ps1 <target> [-Env …]`

| Command | Description |
|---|---|
| `setup` | Create `.env.<env>` from its example (never overwrites) |
| `up` / `down` / `restart [svc]` / `build` | Manage the stack (`down` keeps data volumes) |
| `logs [svc]` / `ps` | Follow logs / list containers and health |
| `migrate` | `alembic upgrade head` |
| `seed` / `seed-demo` | Create the platform admin / add the four demo companies (idempotent) |
| `shell` / `psql` | Shell in the API container / PostgreSQL console |
| `backup` / `restore FILE=…` | Database dump to `backups/`, or restore one (asks for confirmation) |
| `test` | Backend test suite inside Docker (local only) |
| `clean` | Stop and **delete** volumes (asks for confirmation) |
| `install` / `dev-api` / `dev-web` / `test-local` / `lint` | Workflow without Docker |

Pass extra arguments with `ARGS=`, for example `make logs ARGS=api` or `make test ARGS="-k tenancy"`.

## Multi-tenancy (SaaS)

* **Model**: a shared database with an `organization_id` on every company-owned table. Codes (orders,
  machines, products and so on) are unique **per company**, so two companies can both have `ORD-001`.
  The rule "one published schedule" also applies per company.
* **Enforcement in one place** (`app/db/tenancy.py`): every ORM query in a request is filtered to the
  signed-in user's company, including `session.get`, updates, deletes and relationship loads. It
  **fails closed**: a session with no company bound sees nothing. Writes are stamped with the company,
  and a write to another company's row raises an error before reaching the database. Platform code
  bypasses the filter only through an explicit `unscoped(session)` block.
* **Background work**: optimisation runs, debounced auto re-plans, notifications and SSE events all carry
  the company id. Live events are only delivered to users of that company.
* **Platform console** (`/api/v1/platform/*`, platform admin only):
  * list companies with usage (users, open orders, machines, last activity), and platform stats;
  * create a company: name, workspace code, industry template, timezone, sample data, first admin;
  * suspend or reactivate a company (all its users are signed out at their next request);
  * platform audit trail.
* **One domain for everyone**: all companies sign in at the same URL. The user's e-mail is unique across
  the platform and identifies their company, so no workspace code is needed to sign in. The code is only
  used to request access on the Register page. Per-company subdomains
  (`<workspace>.your-domain.com`, using wildcard DNS and a wildcard certificate) are a possible future
  addition and need no data changes: each company's workspace code would become its subdomain.
* **Industry templates** (`app/tenancy/templates.py`) are plain data. To add an industry, add one
  entry: machines, shifts, crew skills, materials, products with routings and BOMs, and sample orders.
  A test checks that every template validates and produces a feasible schedule.

## Roles and permissions

The backend decides access (`app/core/permissions.py`, the single source of truth). The UI only hides what
the API would refuse anyway.

| Capability | Platform admin | Admin | Planner | Manager | Supervisor |
|---|:-:|:-:|:-:|:-:|:-:|
| Manage companies (platform console) | ✔ | | | | |
| Manage users, factory configuration, AI providers | | ✔ | | | |
| View planning data | | ✔ | ✔ | ✔ | ✔ |
| Edit planning data, import CSV | | | ✔ | | |
| Run optimisation, scenarios, submit schedules | | | ✔ | | |
| View all schedule versions | | | ✔ | ✔ | |
| Approve / reject / publish schedules | | | | ✔ | |
| View the published schedule | | ✔ | ✔ | ✔ | ✔ |
| Update execution (item status, quantities) | | | ✔ | | ✔ |
| Report exceptions / resolve exceptions | | | ✔ / ✔ | ✔ / ✔ | ✔ / – |
| Audit log | | all | own | all | own |
| Use the AI assistant (when enabled) | | ✔ | ✔ | ✔ | ✔ |

## Planning workflow

1. **Admin** sets factory configuration: horizon, solver time limit, objective weights, constraint toggles,
   auto re-optimisation and daily target.
2. **Planner** maintains master data or imports CSVs (`Import`: download template → dry run → commit),
   then checks **Validation**.
3. **Planner** generates a schedule. The run is queued and solved by a worker; progress arrives live.
   The planner then reviews the Gantt chart and KPIs, optionally compares what-if **scenarios**, and
   **submits** the schedule.
4. **Manager** reviews the schedule against the published baseline, then **approves & publishes** it or
   **rejects** it with a reason. Stale decisions are refused (optimistic locking).
5. **Supervisor** runs the shift from the published schedule, updates item progress and reports
   exceptions. KPIs and adherence update from these actuals.
6. When inputs change, a debounced automatic re-plan runs if enabled, and the planner is notified.

## AI assistant setup

The assistant is **off** until a company admin enables it. Each company configures its own provider.

1. Sign in as the company **admin** and open **Configuration → AI assistant**.
2. **Add provider** and pick a preset:
   * **Anthropic Claude**: model, for example `claude-opus-5-5`; API key from console.anthropic.com.
   * **OpenAI**: model, for example `gpt-5`; API key from platform.openai.com.
   * **OpenAI-compatible**: any server with the `/v1/chat/completions` API (Azure OpenAI, Groq, Together,
     a local Ollama or vLLM, and so on). Set the **base URL** and model; the key is optional for local
     servers.
3. **Test connection**, then **Activate**. Only one provider is active per company.
   **Disable AI** turns the assistant off for everyone in the company.

Keys are encrypted with Fernet (`AI_ENCRYPTION_KEY`, or a key derived from `SECRET_KEY`), are never
returned by the API (only a masked hint), and are never written to the audit log. Chat content is not
logged; only model and token counts are. The assistant answers from the asking user's own permitted data.
For example, a supervisor's question never sees unpublished schedules. Guard rails:
`AI_CHAT_RATE_LIMIT_PER_MINUTE`, `AI_MAX_OUTPUT_TOKENS`, `AI_REQUEST_TIMEOUT_SECONDS`.

## Configuration reference

All settings are environment variables (see `backend/app/core/config.py` and the `.env.*.example` files).

| Variable | Default | Notes |
|---|---|---|
| `APP_ENV` | `local` | `local`, `staging`, `production` (`test` for the suite) |
| `SECRET_KEY` | dev value | JWT signing key; ≥32 characters and no placeholder in staging and production |
| `ACCESS_TOKEN_EXPIRE_MINUTES` / `REFRESH_TOKEN_EXPIRE_MINUTES` | 30 / 10080 | |
| `CORS_ORIGINS` | `http://localhost:3000` | comma-separated |
| `LOGIN_RATE_LIMIT_PER_MINUTE` | 10 | per IP and e-mail |
| `POSTGRES_HOST/PORT/USER/PASSWORD/DB` | localhost… | or `DATABASE_URL` for a managed database |
| `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` | 10 / 20 | per API process |
| `REDIS_URL` | `redis://localhost:6379/0` | also the Celery broker unless `CELERY_BROKER_URL` is set |
| `CELERY_TASK_ALWAYS_EAGER` | false | true = run optimisations in the API process (no worker) |
| `WORKER_CONCURRENCY` / `WORKER_REPLICAS` | 2 / 1–2 | solver throughput |
| `SOLVER_TIME_LIMIT_SECONDS` / `SOLVER_WORKERS` | 20 / 8 | defaults; companies can override the time limit |
| `REOPTIMISE_DEBOUNCE_SECONDS` | 5 | collapses bursts of edits into one re-plan |
| `FIRST_ADMIN_EMAIL` / `FIRST_ADMIN_PASSWORD` | | platform administrator created by the seed |
| `SEED_ARGS` | `--demo` (local, staging) | empty = no demo companies |
| `AI_ENCRYPTION_KEY` | derived | Fernet key for stored AI provider keys |
| `NEXT_PUBLIC_API_URL` | `/api/v1` | API base URL used by the browser |
| `API_INTERNAL_URL` | `http://api:8000` | where the Next.js server proxies `/api` when no nginx sits in front |
| `HTTP_PORT` | 80 | nginx port (staging, production) |
| `BUILD_CA_BUNDLE` / `BUILD_NETWORK` | none / default | only for builds behind a TLS-inspecting proxy (see Troubleshooting) |

## Testing

**Backend.** Integration tests run against a real PostgreSQL migrated by Alembic, plus Redis. Every test
starts from freshly seeded companies.
```bash
make test                         # inside Docker
make test-local                   # host: backend/.venv + local PostgreSQL/Redis (creates devplanner_test)
make test ARGS="-k tenancy -x"
```
Coverage includes:
* authentication, refresh rotation, registration with a workspace code, rate limits;
* the full role × endpoint permission matrix;
* the schedule lifecycle, including optimistic locking and republishing;
* execution tracking, exceptions, dashboards, reports and CSV export;
* audit immutability and debounced auto re-optimisation;
* CSV import with line-numbered errors;
* the optimiser's constraints;
* AI provider management and chat with fake adapters;
* cross-company isolation (reads by id, updates, deletes, schedules, users, audit, AI settings, the session
  guard);
* the platform console, and every industry template validating and optimising.

**Frontend.** `npm run lint`, `npm run build`, and the Playwright end-to-end tests in `frontend/e2e`.
They run against a running stack with demo data and cover each role's journey, the platform console and
company isolation.

## Deployment

1. Provision a host with Docker, or a container platform using the same images.
2. `make setup ENV=production`, then edit `.env.production`:
   * a strong `SECRET_KEY`, `POSTGRES_PASSWORD`, `FIRST_ADMIN_PASSWORD` and a Fernet `AI_ENCRYPTION_KEY`;
   * your domain in `CORS_ORIGINS`;
   * `DATABASE_URL` if you use a managed PostgreSQL.
3. `make up ENV=production`. The `migrate` service applies migrations before the API and workers start.
4. Put TLS in front of nginx (load balancer, Caddy or Traefik) or extend `docker/nginx/nginx.conf`
   with certificates.
5. Sign in as the platform administrator and create your first company (Companies → New company).

Upgrades: pull the new code, then `make up ENV=production`. Migrations run automatically. Take a backup
first.

## Backup and restore

```bash
make backup ENV=production                                    # → backups/production-YYYYmmdd-HHMMSS.sql.gz
make restore ENV=production FILE=backups/production-….sql.gz  # asks for confirmation
```
PowerShell: `.\scripts\run.ps1 backup -Env production` and
`.\scripts\run.ps1 restore -Env production -File backups\….sql.gz`. Schedule `backup` with cron or Task
Scheduler, and copy `backups/` off the host.

## Security notes

* JWT access and refresh tokens (refresh rotation; access tokens cannot refresh), bcrypt password
  hashes, and a rate-limited login, registration and password-reset request.
* Responses do not reveal whether an account exists (login errors, forgot-password).
* Every company's data is isolated by the session-level tenant guard. Platform admins cannot read
  company data. Suspending a company locks all its users out immediately.
* An append-only audit trail (a database trigger blocks UPDATE and DELETE); secrets are scrubbed before
  writing.
* Containers run as non-root. Only nginx is published in staging and production. API docs are off in
  production.
* Environment files with secrets (`.env.*`) are git-ignored; only the `*.example` templates are
  committed.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Port already in use | Change `DB_PORT` / `REDIS_PORT` / `API_PORT` / `WEB_PORT` in `.env.local` |
| `Missing .env.<env>` | Run `setup` for that environment |
| API exits with "Replace the 'change-me' placeholder values" | Edit `.env.staging` / `.env.production` |
| Optimisations stay "queued" | Check `make logs ARGS=worker`, or set `CELERY_TASK_ALWAYS_EAGER=true` for a worker-less setup |
| Builds fail with `CERTIFICATE_VERIFY_FAILED` behind a corporate proxy | `BUILD_CA_BUNDLE=/path/to/corporate-ca.pem make up` passes the CA to pip and npm as a build secret (not stored in images). If the proxy only listens on the host, also set `BUILD_NETWORK=host`. |
| Windows: `run.ps1 cannot be loaded` | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| "Your company workspace is suspended" | A platform admin must reactivate the company in the platform console |
