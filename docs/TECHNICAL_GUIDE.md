# DevPlanner Technical Guide

How DevPlanner is built, and why. It is written for students who want to understand, run, test, extend or
present the system as a software-engineering project.

> Companion documents: [USER_GUIDE.md](USER_GUIDE.md) shows every screen for every role, and the
> [README](../README.md) covers installation, commands and configuration.

---

## Contents

1. [System overview](#1-system-overview)
2. [Technology stack and why each piece was chosen](#2-technology-stack)
3. [Architecture](#3-architecture)
4. [Repository layout](#4-repository-layout)
5. [Data model](#5-data-model)
6. [Multi-tenancy: how companies are isolated](#6-multi-tenancy)
7. [Authentication and authorisation (RBAC)](#7-authentication-and-authorisation)
8. [The optimisation engine (CP-SAT)](#8-the-optimisation-engine)
9. [Schedule lifecycle and approval workflow](#9-schedule-lifecycle-and-approval-workflow)
10. [What-if scenarios](#10-what-if-scenarios)
11. [Background jobs and automatic re-planning](#11-background-jobs)
12. [Real-time updates (Server-Sent Events)](#12-real-time-updates)
13. [Time zones](#13-time-zones)
14. [AI assistant](#14-ai-assistant)
15. [CSV import and data validation](#15-csv-import-and-data-validation)
16. [REST API reference](#16-rest-api-reference)
17. [Frontend](#17-frontend)
18. [Testing strategy](#18-testing-strategy)
19. [Docker, environments and deployment](#19-docker-environments-and-deployment)
20. [Security checklist](#20-security-checklist)
21. [How to extend the system](#21-how-to-extend-the-system)
22. [Ideas for student projects](#22-ideas-for-student-projects)

---

## 1. System overview

DevPlanner solves a classic **production scheduling** problem. A factory has:

* **orders**: make *Q* units of a product by a due date;
* **routings**: each product passes through an ordered list of operations;
* **resources**: machines (grouped by type), workers with skills working shifts, maintenance windows and raw
  materials.

The question is: *at what time, and on which machine, should every operation run so that orders are on time,
machines are used well, and no rule is broken?* This is a **flexible job-shop scheduling problem**. It is
NP-hard, so the system uses a constraint-programming solver (Google OR-Tools **CP-SAT**) rather than a
hand-written heuristic.

Around the solver sits a complete business application:

```
 data entry / CSV import ──► validation ──► optimisation run ──► candidate schedule
        ▲                                                             │
        │                                        submit ─► approve ─► publish (live plan)
        │                                                             │
 exceptions / auto re-plan ◄── shop-floor execution & reporting ◄─────┘
```

It is a **multi-tenant SaaS**: many companies share one deployment and one database, but each company's data
is strictly isolated.

---

## 2. Technology stack

| Layer | Technology | Why |
|---|---|---|
| API | **FastAPI** (Python 3.12+, async) | Type hints double as validation and generate OpenAPI docs automatically, and async I/O handles many concurrent users. |
| Validation | **Pydantic v2** | One schema validates API bodies, CSV rows and solver inputs. |
| ORM | **SQLAlchemy 2.0** (async) + **asyncpg** | Mature ORM; session events let us enforce tenant isolation centrally. |
| Migrations | **Alembic** | Versioned, reviewable schema changes (`backend/alembic/versions`). |
| Database | **PostgreSQL 16** | Relational integrity, JSONB for snapshots and KPIs, transactional DDL. |
| Solver | **Google OR-Tools CP-SAT** | Industrial-strength open-source solver for scheduling with optional intervals, no-overlap and cumulative constraints. |
| Jobs | **Celery** + **Redis** | Optimisation runs take seconds to minutes, so they leave the request cycle. Redis also carries real-time events. |
| Auth | **JWT** (PyJWT) + **bcrypt** | Stateless access tokens, refresh tokens, salted password hashes. |
| AI (optional) | Anthropic and OpenAI SDKs | Each company configures its own provider and key. |
| Frontend | **Next.js 16** (App Router), **React 19**, TypeScript | File-based routing, fast dev server, production standalone build. |
| Data fetching | **TanStack Query** | Caching, background refetching, cache invalidation from server events. |
| Styling / charts | **Tailwind CSS 4**, custom design tokens, **Recharts** | Matches the Figma design system. |
| Tests | **pytest**, **pytest-asyncio**, **Playwright** | Unit, integration (real PostgreSQL) and browser end-to-end tests. |
| Delivery | **Docker** multi-stage images, **docker compose**, **nginx** | Same images from a laptop to production. |

---

## 3. Architecture

```
                         ┌──────────────────────── Browser ────────────────────────┐
                         │ Next.js app (React, TanStack Query, EventSource for SSE) │
                         └───────────────┬─────────────────────────────────────────┘
                                         │ HTTPS  (single domain)
                                ┌────────▼────────┐
                                │      nginx      │  /api/* → api      /* → web
                                └───┬─────────┬───┘
                        ┌───────────▼───┐ ┌───▼─────────┐
                        │  FastAPI api  │ │ Next.js web │
                        │ (gunicorn +   │ │ (standalone)│
                        │  uvicorn)     │ └─────────────┘
                        └──┬─────────┬──┘
           SQL (asyncpg)   │         │ enqueue / publish events
                  ┌────────▼──┐  ┌───▼────┐   consume   ┌──────────────┐
                  │PostgreSQL │  │ Redis  │◄───────────►│ Celery worker│── CP-SAT solver
                  └───────────┘  └────────┘             └──────────────┘
```

* In **local** mode the API and the web app are exposed directly on ports 8000 and 3000. Optimisations may
  run in-process (`CELERY_TASK_ALWAYS_EAGER=true`) so that only PostgreSQL and Redis are needed.
* In **staging/production**, nginx is the single entry point. The browser talks to one origin, so no CORS
  is needed and cookies or tokens never cross domains.

### Backend layers

| Layer | Folder | Responsibility |
|---|---|---|
| HTTP | `app/api/v1/endpoints/` | Routing, request and response schemas, permission dependencies. No business logic. |
| Dependencies | `app/api/deps.py` | Current user, database session bound to the user's company, pagination, `require(Perm…)`. |
| Schemas | `app/schemas/` | Pydantic models for input and output. |
| Services | `app/services/` | Business rules: planning CRUD, optimisation, approval state machine, exceptions, notifications, audit, AI, import. |
| Optimiser | `app/optimizer/` | Pure functions, no database: input model, calendar, CP-SAT model, KPIs, scenarios, validation. |
| Persistence | `app/models/`, `app/repositories/`, `app/db/` | SQLAlchemy models, a generic repository, session and tenancy hooks. |
| Tenancy | `app/tenancy/` | Industry templates and company provisioning. |
| Workers | `app/workers/` | Celery app and tasks (optimisation runs, automatic re-planning). |
| Core | `app/core/` | Settings, security (JWT, bcrypt), permissions, encryption, logging, error handling, time helpers. |

The optimiser deliberately **does not import the database**. It receives a `PlanningInput` (a Pydantic
model), returns a `SolveResult`, and can be unit-tested in milliseconds.

### Request flow example: "Approve schedule v5"

1. `POST /api/v1/schedules/{id}/approve?publish=true` with `{"lock_version": 3}`.
2. `get_current_user` decodes the JWT, loads the user and binds the DB session to the user's company.
3. `require(Perm.SCHEDULES_DECIDE)` returns 403 for anyone but a manager.
4. `services/approval.py` loads the schedule with a row lock and checks the state machine
   (`pending_approval → approved → published`) and the `lock_version` (optimistic concurrency).
5. The previous published schedule becomes `superseded`. Approval records, audit entries and notifications
   are written in the **same transaction**.
6. After commit, an event is published to Redis. Every connected browser of that company refreshes.

---

## 4. Repository layout

```
backend/
  app/
    api/v1/endpoints/   auth, users, planning, runs, schedules, scenarios, operations (exceptions,
                        notifications, audit, dashboard, reports, events), ai, platform
    core/               config, security, permissions, crypto, exceptions, logging, timeutil
    db/                 engine/session, base mixins, tenancy hooks
    models/             organization, user, planning, scheduling, operations, ai, enums
    optimizer/          inputs, calendar, solver, kpis, scenarios, validation
    services/           planning, optimisation, approval, exceptions_svc, notifications, audit,
                        insights, importer, ai, context, unit_of_work
    tenancy/            templates (industry templates), provisioning
    ai/                 provider adapters (Anthropic, OpenAI-compatible) and context builder
    workers/            celery_app, tasks, jobs
    cli/seed.py         platform admin + demo companies (idempotent)
  alembic/versions/     0001 initial schema, 0002 AI + execution, 0003 multi-tenant
  tests/                pytest suites (unit + integration against PostgreSQL)
frontend/
  src/app/(auth)/       login, register, forgot-password (+ success pages)
  src/app/(app)/        dashboard, orders, products, resources, import, validation, schedule,
                        schedules/[id], scenarios, approvals, published-schedule, exceptions,
                        reports, notifications, users, configuration, audit, profile, platform
  src/components/       AppShell, Gantt, DataTable, EntityForm, ResourceCrud, Assistant, charts …
  src/lib/              api client, auth context, nav and permissions, SSE events, formatting, types
  e2e/                  Playwright specs
docker/                 backend & frontend Dockerfiles, nginx config
docker-compose*.yml     base + local / staging / production overlays
scripts/run.sh, run.ps1 task runners (Linux/macOS and Windows), Makefile wraps run.sh
docs/                   this guide, user guide, screenshots, OpenAPI spec, design reference
```

---

## 5. Data model

All business tables carry `id` (UUID), `created_at`, `updated_at` and, apart from `organizations`, an
`organization_id` (see [§6](#6-multi-tenancy)).

```
organizations 1─* users
organizations 1─1 factory_config

products 1─* routing_operations          (sequence, machine_type, setup_minutes, run_minutes_per_unit, required_skill)
products 1─* product_materials *─1 materials      (bill of materials: qty_per_unit)
products 1─* production_orders           (code, quantity, priority 1-5, due_at, release_at, status)

machines   (code, machine_type, capacity, is_active)   1─* maintenance_windows (start_at, end_at, kind)
shifts     (start_time, end_time, days_of_week)        1─* workers (skills[])

optimisation_runs ─1 planning_snapshots   (the exact JSON input the solver saw: reproducible)
optimisation_runs ─0..1 schedules 1─* schedule_items   (order, operation, machine, worker, start/end, status, completed qty)
schedules 1─* approval_records            (submit / approve / reject / publish, actor, reason)
scenarios ─* optimisation_runs            (changes[] as JSON)

execution_exceptions, notifications, audit_logs (append-only), ai_providers (encrypted key)
```

Design decisions worth discussing in a report:

* **Snapshots:** every run stores its full input as JSON. You can always explain why a schedule looks the
  way it does, even after master data changes.
* **Immutable versions:** schedules are never edited after submission. A re-plan creates a new version, and
  publishing marks the old one `superseded`. Only execution fields (status, completed quantity) change on a
  published schedule.
* **Optimistic locking:** `lock_version` columns stop two managers from deciding the same schedule
  simultaneously. The second request receives HTTP 409.
* **Per-company uniqueness:** codes such as `ORD-001` or `M03` are unique *within* a company
  (`UNIQUE(organization_id, code)`), so two companies can use the same codes.

The enums (order status, schedule status, exception types …) live in `app/models/enums.py`.

---

## 6. Multi-tenancy

**Model:** shared database, shared schema, with a tenant column (`organization_id`) on every tenant table
(`TenantMixin`). It is cheap to operate and easy to migrate, but the risk is that one forgotten
`WHERE organization_id = …` leaks data. DevPlanner therefore enforces isolation **centrally**, in
`app/db/tenancy.py`, instead of trusting every query:

1. When a request is authenticated, the session is bound to the user's company: `set_tenant(session, org_id)`.
2. A SQLAlchemy `do_orm_execute` listener adds `with_loader_criteria(TenantMixin, organization_id == org)` to
   **every** SELECT, UPDATE and DELETE, including relationship loads and joins.
3. A `before_flush` listener stamps `organization_id` on new rows and raises `TenantViolationError` if code
   tries to write a row for another company.
4. **Fail closed:** a session with no company sees *no* tenant rows at all.
5. Code that must cross companies (login lookup by email, platform administration, background-job bootstrap)
   opts out explicitly and visibly with `with unscoped(session): …`.

Other layers add defence in depth:

* every request re-loads the user and company from the database, and suspended companies are rejected;
* SSE events carry `organization_id`, and the stream drops events of other companies;
* the AI context builder runs inside the tenant-bound session;
* `tests/test_tenancy.py` and the Playwright `isolation.spec.ts` prove that a furniture user cannot read,
  update or even detect steel-company records (they get 404, not 403).

**Provisioning:** `app/tenancy/provisioning.py` creates an organisation, applies an **industry template**
(`app/tenancy/templates.py`: machines, shifts, workers, products, routings, materials, optional sample
orders) and creates its first admin, all in one transaction.

**One domain:** companies are identified by their account, not their URL. A workspace code is only needed at
self-registration. Subdomains per company could be added later (see [§22](#22-ideas-for-student-projects)).

---

## 7. Authentication and authorisation

### Authentication

* Passwords are hashed with **bcrypt**. Login is **rate limited** per IP and email
  (`LOGIN_RATE_LIMIT_PER_MINUTE`, stored in Redis).
* `POST /auth/login` returns an **access token** (JWT, 30 min) and a **refresh token** (JWT, 7 days). Each
  token has a `type` claim so a refresh token can't be used as an access token.
* The frontend stores both tokens in `localStorage`. On a `401` it calls `/auth/refresh` once (shared by
  concurrent requests) and retries. Tokens are stateless: `/auth/logout` records the event in the audit log
  and the client discards its tokens. A server-side deny-list is a possible extension.
* Every request re-loads the user and their company: deactivated users and **suspended companies** are
  rejected immediately, even with a valid token.
* Self-registration creates an **inactive** user, whom a company admin must activate. Admin can't be
  requested this way.
* `forgot-password` gives the same response whether or not the email exists, which prevents account
  enumeration. It notifies the company admins.

### Authorisation (RBAC)

`app/core/permissions.py` is the **single source of truth**: a `Perm` enum and a role → permission set map.

| Permission | admin | planner | manager | supervisor |
|---|:-:|:-:|:-:|:-:|
| `users:manage`, `config:write`, `ai:manage` | ✅ | | | |
| `planning:read` | ✅ | ✅ | ✅ | ✅ |
| `planning:write`, `runs:create`, `scenarios:write`, `schedules:submit` | | ✅ | | |
| `runs:read` | ✅ | ✅ | ✅ | |
| `scenarios:read`, `schedules:read` (all versions) | | ✅ | ✅ | |
| `schedules:published` (live plan only) | ✅ | ✅ | ✅ | ✅ |
| `schedules:decide`, `schedules:publish` | | | ✅ | |
| `execution:update` | | | | ✅ |
| `exceptions:report`, `exceptions:read` | | ✅ | ✅ | ✅ |
| `exceptions:resolve` | | ✅ | ✅ | |
| `audit:read_all` / `audit:read_own` | all | own | all | own |
| `ai:use` | ✅ | ✅ | ✅ | ✅ |

`platform_admin` only has `platform:manage` and may only call `/platform/*` and `/auth/*`. The platform
operator **cannot** read company data, by design.

Endpoints declare what they need: `dependencies=[require(Perm.SCHEDULES_DECIDE)]`. The frontend reads the
user's permission list from `/auth/me` to build the menu (`src/lib/nav.ts`), but that is only cosmetic: the
API enforces everything. `tests/test_rbac.py` checks the matrix endpoint by endpoint.

Separation of duties is built in: the planner who creates a schedule cannot approve it, and the manager who
approves it cannot edit planning data.

---

## 8. The optimisation engine

Files: `app/optimizer/inputs.py` (typed input), `calendar.py` (shifts → time intervals), `solver.py` (the
model), `kpis.py`, `validation.py`, `scenarios.py`.

### 8.1 Time representation

The horizon (e.g. 7 days) is discretised into **minutes from the horizon start**. All dates (due, release,
maintenance, shifts) are converted to integers in `[0, H]`.

### 8.2 Decision variables

For every order *o* and every operation *k* of its product's routing:

| Variable | Meaning |
|---|---|
| `start[o,k]`, `end[o,k]` ∈ [release, H] | integer minute |
| `interval[o,k]` | interval variable of fixed duration `d = setup + run_per_unit × quantity` |
| `x[o,k,m]` ∈ {0,1} | operation runs on machine *m* (one per eligible machine) |
| optional interval on *m* | present only if `x[o,k,m] = 1` |

### 8.3 Constraints

The `BR` codes are the business-rule IDs used in the code comments.

| Rule | Constraint | CP-SAT construct |
|---|---|---|
| BR4 eligibility | only machines whose `machine_type` matches the operation | one optional interval per eligible machine, `AddExactlyOne(x[o,k,*])` |
| BR1 machine capacity | a machine runs one job at a time (or *capacity* jobs) | `AddNoOverlap` (capacity 1) or `AddCumulative` (capacity > 1) |
| BR2 maintenance | no work during maintenance or breakdown windows | fixed intervals added to the machine's no-overlap / cumulative set |
| BR3 precedence | operation *k+1* starts after *k* ends | `start[o,k+1] ≥ end[o,k]` |
| BR5/6 workforce | at any minute, running operations ≤ workers on shift; operations needing skill *s* ≤ skilled workers on shift | time-varying capacity: `AddCumulative` with "reserved" fixed intervals that fill the gap between peak and actual staffing |
| BR7 materials | an order cannot start before its materials are available (stock, or incoming delivery date). Orders whose materials never arrive are reported as **unscheduled** | lower bound on the first operation's start |
| release date | `start[o,1] ≥ release_at` | variable domain |

### 8.4 Objective

Lateness of order *o*: `late[o] = max(0, end[o,last] − due[o])`, weighted by priority.

| Objective (configuration) | Minimised expression |
|---|---|
| `min_lateness` (default) | `w_tardiness × Σ priority[o]·late[o] + w_makespan × makespan` |
| `max_throughput` | `100 × makespan + w_tardiness × Σ priority·late` |
| `balance_utilisation` | `10 × peak_machine_load + w_tardiness × Σ priority·late + w_makespan × makespan` |

The weights are configurable per company (*Configuration → Optimisation policy*).

### 8.5 Solving

* `max_time_in_seconds` = the company's *solver time limit*, solved in parallel (`num_workers`).
* Outcome mapping: `OPTIMAL` (proven best), `FEASIBLE` (valid, not proven), `INFEASIBLE` (no valid
  schedule exists), `UNKNOWN` (time ran out before any solution).
* **Warm start:** re-plans add the published schedule as a *hint*, so the new plan stays close to the old
  one. This "schedule stability" matters on a real shop floor.
* After solving, workers are assigned to operations greedily (skill + shift availability).
* Diagnostics (solver status, wall time, model size, best bound) are stored with the run.

### 8.6 KPIs (`kpis.py`)

Throughput, on-time completion %, total lateness, late orders, machine utilisation (busy ÷ available
machine-minutes), target attainment, makespan and unscheduled orders. `compare()` produces the
baseline-vs-candidate deltas used by scenarios and the approval screen, with a flag for whether higher is
better.

### 8.7 Try it yourself (no database needed)

```python
from datetime import datetime, timedelta, UTC
from uuid import uuid4
from app.optimizer.inputs import *
from app.optimizer.solver import solve

t0 = datetime(2026, 12, 7, tzinfo=UTC)
cut, asm = uuid4(), uuid4()
data = PlanningInput(
    horizon_start=t0, horizon_end=t0 + timedelta(days=2),
    config=SolverConfig(enforce_workforce=False, time_limit_seconds=5),
    machines=[MachineIn(id=cut, code="CUT", machine_type="cutting"),
              MachineIn(id=asm, code="ASM", machine_type="assembly")],
    products=[ProductIn(id=(p := uuid4()), code="TABLE", operations=[
        OperationIn(id=uuid4(), sequence=1, name="Cut", machine_type="cutting", run_minutes_per_unit=5),
        OperationIn(id=uuid4(), sequence=2, name="Assemble", machine_type="assembly", run_minutes_per_unit=8)])],
    orders=[OrderIn(id=uuid4(), code=f"O{i}", product_id=p, quantity=10, priority=i,
                    due_at=t0 + timedelta(hours=3)) for i in (1, 5)],
)
r = solve(data)
print(r.outcome, r.objective, [(a.start, a.end) for a in r.assignments])
```

Run it from `backend/` with the virtualenv active. It prints something like
`optimal 510.0 [(0, 50), (50, 130), (50, 100), (130, 210)]`. Both orders are due at minute 180 and cannot
both finish by then, so the solver finishes the **priority-5** order first (at 130) and lets the priority-1
order be 30 minutes late: objective = 10 × (30 × 1) + 210 (makespan) = 510. Change the priorities and see
what happens.

---

## 9. Schedule lifecycle and approval workflow

`app/services/approval.py` implements an explicit **state machine**:

```
generated ──submit──► pending_approval ──approve──► approved ──publish──► published ──(newer published)──► superseded
                              └──reject(reason)──► rejected
```

* Invalid transitions return **409 Conflict**, e.g. approving a `generated` schedule.
* `approve?publish=true` approves and publishes in one step (the UI's *Approve Version N*).
* Every transition writes an `approval_records` row, an audit entry and notifications to the right roles.
* Only one schedule per company is `published` at a time. Supervisors only ever read that one.
* Execution updates (`PATCH /schedules/items/{id}`) are only allowed on the published schedule, by a user
  with `execution:update`.

---

## 10. What-if scenarios

A scenario is a list of typed changes (`app/optimizer/scenarios.py`, a Pydantic discriminated union):

| Type | Fields | Effect on the solver input |
|---|---|---|
| `machine_downtime` | machine, start, end | extra downtime interval |
| `urgent_order` | product, quantity, due, priority | extra order |
| `priority_change` | order, priority, due (optional) | modified order |
| `shift_reduction` | shift, workers_removed | fewer workers available on that shift |
| `material_delay` | material, new arrival date | later material readiness |

Running a scenario copies the *live* planning input, applies the changes **in memory**, solves, and stores
the result as a separate candidate linked to the scenario. The baseline is never modified (business rule
BR9). The comparison endpoint returns KPI deltas against the published schedule.

---

## 11. Background jobs

* `POST /runs` stores a run (`queued`) and its input snapshot, then dispatches `optimisation.run` to Celery
  **after the transaction commits**, so the worker never sees a missing row.
* The worker binds its own DB session to the run's company, solves, and stores the items and KPIs. It then
  publishes a `run.updated` event.
* **Automatic re-planning:** when planning data changes (e.g. a breakdown exception, a new maintenance
  window) and the company enabled *Auto re-optimise*, `auto_reoptimise` is requested. Requests are
  **debounced per company** (`REOPTIMISE_DEBOUNCE_SECONDS`), so a burst of edits causes one run. Its result
  is only a *candidate*: a human still approves it.
* Local development can set `CELERY_TASK_ALWAYS_EAGER=true` to run jobs in-process without a worker.

---

## 12. Real-time updates

`GET /api/v1/events/stream` is a **Server-Sent Events** endpoint. Services queue events during a
transaction (`unit_of_work.queue_event`), and they are published to Redis pub/sub **only after commit**.
Each API process forwards the events of the user's company (and, for user-targeted events, that user) to the
browser. A keep-alive is sent every 15 s.

The browser opens an `EventSource` (the token travels as a query parameter, because `EventSource` cannot set
headers). On each event, `src/lib/events.ts` invalidates the matching TanStack Query caches, which then
refetch. nginx is configured with `proxy_buffering off` for this path.

Why SSE rather than WebSockets? Updates flow one way (server → client), SSE works over plain HTTP through
proxies and reconnects automatically.

---

## 13. Time zones

A factory in Colombo and one in London must both see "06:00–14:00" as *their* local shift.

* All timestamps are stored in UTC (`timestamptz`).
* Each company has a factory time zone (IANA name, e.g. `Asia/Colombo`).
* `optimizer/calendar.py` expands shifts **day by day in local time** using `zoneinfo`, then converts the
  result to UTC minutes. Overnight shifts and **daylight-saving transitions** are therefore handled correctly
  (`tests/test_timezones.py` covers a London DST weekend).
* The dashboard's "today" and the report periods use local day boundaries (`core/timeutil.py`).
* The frontend formats times in the factory zone, not the browser's.

---

## 14. AI assistant

**Goal:** answer questions about live production data in plain language, without ever leaking data or
changing anything.

```
question ─► POST /ai/chat ─► build_context(user) ─► provider adapter ─► answer
                              (only data the user's role may read)
```

* **Bring your own provider:** each company admin configures Anthropic, OpenAI or any OpenAI-compatible
  endpoint (Azure OpenAI, Gemini, Groq, OpenRouter, Ollama …). The code ships with **no API key**.
* **Key storage:** keys are encrypted with **Fernet** (`core/crypto.py`, key from `AI_ENCRYPTION_KEY` or
  derived from `SECRET_KEY`), never returned by the API, and never logged.
* **Permission-scoped context** (`app/ai/context.py`): the context is built with the *asking user's*
  permissions. A supervisor's context contains the published schedule but no candidates; a manager's
  includes pending approvals. The model can only "see" what the user could see on screen.
* **Read-only:** the assistant has no tools that write. The system prompt tells it so, and the API exposes
  nothing for it to call.
* **Adapters** (`app/ai/providers.py`) wrap the official SDKs behind one `ChatAdapter` protocol
  (`async chat(system, messages) -> ChatReply`). Adding a provider means adding one class.
* Rate limited per user (`AI_CHAT_RATE_LIMIT_PER_MINUTE`). Answers are rendered with a small safe Markdown
  renderer (`src/components/Markdown.tsx`) that builds React elements, never raw HTML.

---

## 15. CSV import and data validation

`app/services/importer.py` describes each importable entity **once** as an `ImportSpec`: columns, natural
key, references (`product_code → product_id`) and list fields (`skills = a|b`). From that single description
the system derives:

* the downloadable template (`GET /planning/import/{entity}/template`);
* row parsing, reference resolution and validation with the *same Pydantic schema as the API*;
* **upsert** by natural key, which makes re-importing idempotent;
* **all-or-nothing** semantics: any error means nothing is written, and every error is reported with its
  line number.

`app/optimizer/validation.py` checks planning data before optimisation. **Errors** block a run: no open
orders or active machines, a product without a routing, an operation with no active machine of its type, a
required skill nobody has, an order needing more processing time than the horizon, duplicate codes. **Warnings**
are allowed: a due date already in the past, a worker without a shift, no workers at all (workforce
constraints are then skipped).

---

## 16. REST API reference

Interactive docs: **http://localhost:8000/docs** (local and staging). The full machine-readable spec is in
[`docs/openapi.json`](openapi.json). All paths are prefixed with `/api/v1`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/register`, `/auth/forgot-password`; `GET/PATCH /auth/me` |
| Users | `GET/POST /users`, `PATCH /users/{id}` |
| Planning CRUD | `GET/POST /planning/{products, routing-operations, bom, machines, shifts, workers, maintenance, materials, orders}` and `GET/PATCH/DELETE …/{id}` |
| Planning data | `GET /planning/validation`, `GET /planning/import/entities`, `GET /planning/import/{entity}/template`, `POST /planning/import/{entity}` (CSV) and `/json`, `GET/PATCH /planning/config` |
| Optimisation | `POST/GET /runs`, `GET /runs/{id}`, `POST /runs/{id}/retry` |
| Schedules | `GET /schedules`, `/schedules/published`, `/schedules/{id}`, `/schedules/{id}/compare`, `/schedules/{id}/export.csv`; `POST /schedules/{id}/submit`, `/approve`, `/reject`, `/publish`; `PATCH /schedules/items/{id}` |
| Scenarios | `GET/POST /scenarios`, `GET/DELETE /scenarios/{id}`, `POST /scenarios/{id}/run`, `GET /scenarios/{id}/comparison` |
| Operations | `GET/POST /exceptions`, `PATCH /exceptions/{id}`; `GET /notifications`, `/notifications/unread-count`, `POST /notifications/read`; `GET /audit`, `/dashboard`, `/reports/summary`; `GET /events/stream` (SSE) |
| AI | `GET /ai/status`, `/ai/presets`, `/ai/providers`; `POST /ai/providers`, `PATCH/DELETE /ai/providers/{id}`, `POST /ai/providers/{id}/activate`, `/ai/providers/{id}/test`, `/ai/disable`, `/ai/chat` |
| Platform | `GET /platform/templates`, `/platform/stats`, `/platform/audit`; `GET/POST /platform/organizations`, `GET/PATCH /platform/organizations/{id}` |
| Health | `GET /health` (database + Redis) |

**Conventions**

* Lists are paginated: `?limit=50&offset=0&q=search` returns `{items, total, limit, offset}`.
* Errors always use one envelope:
  `{"error": {"code": "validation_error", "message": "quantity: Input should be greater than 0", "details": [...]}}`
  with codes such as `unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` / `stale` (409),
  `validation_error` (422) and `rate_limited` (429).
* Concurrency-sensitive actions take a `lock_version`.

**Try it with curl**

```bash
TOKEN=$(curl -s localhost:8000/api/v1/auth/login -H 'content-type: application/json' \
  -d '{"email":"planner@furniture.demo","password":"Password@123"}' | jq -r .access_token)
curl -s localhost:8000/api/v1/planning/orders -H "Authorization: Bearer $TOKEN" | jq '.items[].code'
curl -s -X POST localhost:8000/api/v1/runs -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"horizon_days":7}' | jq '{id,status}'
```

---

## 17. Frontend

* **Routing:** `src/app/(auth)` holds the public pages; `src/app/(app)` holds the signed-in pages wrapped in
  `AppShell` (sidebar, top bar, assistant, toasts). Route groups `( )` organise folders without changing URLs.
* **API client** (`src/lib/api.ts`): typed `request<T>()` adds the bearer token, refreshes on 401, and
  converts the error envelope into an `ApiError` with a readable message.
* **Auth context** (`src/lib/auth.tsx`): loads `/auth/me`, redirects by role (`homeFor`), and guards routes
  with the same permission names as the backend (`src/lib/nav.ts`).
* **Server state:** TanStack Query hooks (`src/lib/hooks.ts`). SSE events invalidate queries, so screens stay
  live without polling.
* **Reusable building blocks:** `DataTable` (search, filters, pagination), `EntityForm` (form described by
  a field list, client validation in `lib/validate.ts`, server errors mapped to fields), `ResourceCrud`
  (a full CRUD page from a config), `Gantt`, `ScheduleView`, `charts`. Most CRUD screens are
  configuration rather than new code, which keeps them DRY.
* **Design system:** colours, radii and typography are CSS variables in `globals.css`, derived from the Figma
  file. Layouts are responsive, with a drawer menu on phones.
* **Production build:** `next build` with `output: "standalone"` produces a small Node server for the
  `runtime` Docker image.

---

## 18. Testing strategy

| Level | Where | What | Run |
|---|---|---|---|
| Unit | `tests/test_optimizer.py`, `test_scenarios.py`, `test_activity.py` | solver constraints (precedence, capacity, maintenance, workforce, materials, objectives), scenario changes, KPI maths, activity wording | `pytest -k optimizer` |
| Integration | `test_auth.py`, `test_planning.py`, `test_workflow.py`, `test_rbac.py`, `test_tenancy.py`, `test_timezones.py`, `test_ai*.py` | real HTTP calls against a real PostgreSQL test database: auth flows, CRUD, import, plan → approve → publish → execute, permission matrix, tenant isolation, DST, AI context scoping (AI providers are faked, no network) | `make test` or `make test-local` |
| End-to-end | `frontend/e2e/*.spec.ts` (Playwright) | a real browser against the running app: role landing pages, wrong password, tenant isolation, platform company creation, admin activation and AI provider test, full planner/manager/supervisor workflow | `cd frontend && npm run test:e2e` |
| Static | ruff, ESLint, `tsc --noEmit` | style and type errors | `make lint` |

At the time of writing: **140 backend tests** and **13 end-to-end tests** pass.

`tests/conftest.py` creates the test database and builds the schema **with the Alembic migrations**, so the
migrations are tested too. Before each test, all tables are truncated and the platform admin and two demo
companies are re-seeded, so tests are independent. `tests/factories.py` builds valid objects with sensible
defaults.

**Example: a solver unit test reads like a specification** (`tests/test_optimizer.py`)

```python
def test_maintenance_window_is_respected():
    data = make_input()
    weld = next(m for m in data.machines if m.machine_type == "welding")
    data.downtimes.append(DowntimeIn(machine_id=weld.id, start_at=START, end_at=START + timedelta(hours=10)))
    result = solver.solve(data)
    assert result.has_schedule
    assert_hard_constraints(data, result)
    assert min(a.start for a in result.assignments if a.machine_id == weld.id) >= 600
```

---

## 19. Docker, environments and deployment

| Image | Stages | Notes |
|---|---|---|
| `docker/backend.Dockerfile` | `dev` (reload, test tools) / `runtime` (gunicorn + uvicorn workers, non-root) | wheels are built in a builder stage, so the runtime image has no compilers |
| `docker/frontend.Dockerfile` | `dev` (next dev) / `runtime` (standalone server, non-root) | |

Compose files: `docker-compose.yml` (shared services: db, redis, migrate, api, worker, web) plus one overlay
per environment:

* **local**: dev images, source bind-mounted, hot reload, ports published, demo data;
* **staging**: runtime images, nginx on one port, JSON logs, demo data, secrets required;
* **production**: like staging, without demo data or API docs, with 2 worker replicas and log rotation.

The `migrate` service runs `alembic upgrade head` and the seed **once** before `api` and `worker` start
(`depends_on: condition: service_completed_successfully`). Health checks gate start-up order: PostgreSQL
`pg_isready`, Redis `ping`, API `/health`, Celery `inspect ping`.

The same commands work everywhere: `make up ENV=production`, `./scripts/run.sh up`, or
`.\scripts\run.ps1 up -Env production` on Windows. Staging and production **refuse to start** with
placeholder secrets.

Deploying to a single VM: install Docker, copy the repo, `make setup ENV=production`, fill in
`.env.production`, `make up ENV=production`, then put a TLS terminator (e.g. Caddy, Traefik or a cloud load
balancer) in front of nginx. Back up with `make backup ENV=production`.

---

## 20. Security checklist

| Threat | Mitigation |
|---|---|
| Cross-tenant data access | ORM-level tenant filter, fail-closed sessions, write guard, per-tenant SSE filtering, tests |
| Privilege escalation | server-side RBAC on every endpoint; admin role not self-requestable; cannot demote yourself |
| Password guessing | bcrypt hashing, login rate limiting, identical errors for unknown users |
| Token theft | short-lived (30 min) access tokens, `type` claim checks, user and company re-checked on every request |
| Leaking AI keys | Fernet encryption at rest, never returned or logged, per-company keys |
| Prompt injection → data leak | the AI context is limited to what the user can already see, and the assistant cannot act |
| XSS | React escaping; Markdown renderer builds elements, never `innerHTML` |
| SQL injection | SQLAlchemy parameterised queries only |
| Weak production config | startup refuses default secrets or `change-me` placeholders outside local |
| Repudiation | append-only audit log for every significant action, with actor and IP |
| Concurrent conflicting decisions | optimistic locking (`lock_version`) and row locks in the approval service |

---

## 21. How to extend the system

### Add a field to an entity (example: `colour` on products)

1. `app/models/planning.py`: `colour: Mapped[str | None] = mapped_column(String(30))`.
2. `alembic revision --autogenerate -m "product colour"`, review the file, then `make migrate`.
3. `app/schemas/planning.py`: add `colour` to `ProductBase`, and it appears in the API and OpenAPI docs.
4. CSV import: add `"colour"` to the `products` `ImportSpec` columns.
5. Frontend: add `{ name: "colour", label: "Colour" }` to the product form fields and a column to the table.
6. Add a test in `tests/test_planning.py`.

### Add a new industry template

Add an `IndustryTemplate(...)` in `app/tenancy/templates.py` (machines, shifts, workers, products with
routings, materials, sample orders), add its value to the `Industry` enum, write an Alembic migration that
adds the value to the PostgreSQL `industry` enum type (`ALTER TYPE industry ADD VALUE '…'`), and add a label in `frontend/src/lib/format.ts` (`industryLabel`). It then appears automatically in the
*Create company* dialog.

### Add a constraint to the optimiser (example: machine setup families)

1. Add the data to `PlanningInput` (`inputs.py`) and fill it in `services/planning.py` (snapshot builder).
2. Model it in `solver.py`, for example sequence-dependent setups with `AddCircuit` or transition variables.
3. Write unit tests that build a tiny `PlanningInput` and assert the property.
4. Expose a switch in `FactoryConfig` if it should be optional.

### Add a permission or a role

Add the `Perm`, grant it in `ROLE_PERMISSIONS`, use `require(Perm.X)` on the endpoint, add the menu entry
in `src/lib/nav.ts`, and extend `tests/test_rbac.py`.

### Add an AI provider type

Implement the `ChatAdapter` protocol (`async chat(system, messages) -> ChatReply`) in `app/ai/providers.py`,
register it in `build_adapter`, and add the enum value and a preset.

---

## 22. Ideas for student projects

* **E-mail service**: real password-reset links and e-mail notifications (SMTP or a transactional e-mail
  API).
* **Sequence-dependent setup times**: e.g. switching paint colours costs time.
* **Rolling horizon & frozen zone**: never move operations starting in the next *N* hours.
* **Machine learning**: predict operation durations from execution history and feed them back to the
  solver.
* **Multi-site planning**: several factories per company, with transfers between them.
* **Per-company subdomains** (`furniture.devplanner.io`) and SSO (OIDC/SAML).
* **Mobile app** for supervisors using the same REST API and SSE stream.
* **Gantt drag-and-drop** with constraint checking, re-validated by the solver.
* **Benchmarking**: compare CP-SAT with a dispatching heuristic (EDD, SPT) on generated instances and plot
  quality against runtime.
* **Observability**: OpenTelemetry traces and Prometheus metrics for solver time and queue length.
