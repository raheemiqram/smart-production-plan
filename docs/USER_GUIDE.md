# DevPlanner User Guide

A step-by-step manual for every kind of DevPlanner user, with a screenshot of each screen.

> **Who this is for:** students and evaluators who want to learn how the system is used, from signing in
> for the first time to publishing a production schedule.
> The companion document [TECHNICAL_GUIDE.md](TECHNICAL_GUIDE.md) explains how it works inside:
> architecture, database, optimiser, API, security, testing and deployment.

All screenshots use the built-in **demo data** (fictional companies and people). Nothing in them belongs to
a real company or account.

---

## Contents

1. [Before you start](#1-before-you-start)
2. [Key ideas in five minutes](#2-key-ideas-in-five-minutes)
3. [Signing in, registering and passwords](#3-signing-in-registering-and-passwords)
4. [The screen layout](#4-the-screen-layout)
5. [Platform administrator (SaaS operator)](#5-platform-administrator-saas-operator)
6. [Company administrator](#6-company-administrator)
7. [Production planner](#7-production-planner)
8. [Production manager](#8-production-manager)
9. [Production supervisor](#9-production-supervisor)
10. [Features everyone has](#10-features-everyone-has)
11. [Using DevPlanner on a phone](#11-using-devplanner-on-a-phone)
12. [End-to-end exercise for students](#12-end-to-end-exercise-for-students)
13. [Frequently asked questions](#13-frequently-asked-questions)
14. [Glossary](#14-glossary)

---

## 1. Before you start

Start the system first. The [README](../README.md#quick-start-docker) has the full instructions; in short:

```bash
make setup && make up             # Linux / macOS / WSL
.\scripts\run.ps1 setup; .\scripts\run.ps1 up      # Windows PowerShell
```

Then open **http://localhost:3000** in a browser.

### Demo accounts

Local and staging installations come with four demo companies. Every company has one user per role, all with
the password **`Password@123`**.

| Company (workspace code) | Industry | Admin | Planner | Manager | Supervisor |
|---|---|---|---|---|---|
| Moratuwa Furniture Works (`moratuwa-furniture`) | Furniture | `admin@furniture.demo` | `planner@furniture.demo` | `manager@furniture.demo` | `supervisor@furniture.demo` |
| Colombo Steelworks (`colombo-steelworks`) | Metal fabrication | `admin@steel.demo` | `planner@steel.demo` | `manager@steel.demo` | `supervisor@steel.demo` |
| Ceylon Bakehouse (`ceylon-bakehouse`) | Food & beverage | `admin@bakery.demo` | `planner@bakery.demo` | `manager@bakery.demo` | `supervisor@bakery.demo` |
| Kandy Apparel (`kandy-apparel`) | Apparel & textile | `admin@apparel.demo` | `planner@apparel.demo` | `manager@apparel.demo` | `supervisor@apparel.demo` |

The **platform administrator** is `admin@devplanner.io` / `Admin@12345` on a local installation. Staging
and production use whatever `FIRST_ADMIN_EMAIL` / `FIRST_ADMIN_PASSWORD` you put in the env file.

> Tip: open two different browsers (or one normal and one private window) to be signed in as a planner and a
> manager at the same time. You can then watch an approval move between them in real time.

---

## 2. Key ideas in five minutes

| Idea | What it means |
|---|---|
| **Company / workspace** | Each manufacturing company has its own isolated workspace, identified by a short **workspace code** such as `moratuwa-furniture`. Users of one company can never see another company's data. |
| **Role** | Your role is fixed by your account, not chosen on screen. It decides which menu items you see and what you may do. |
| **Production order** | A request to make a quantity of one product by a due date, with a priority from 1 (low) to 5 (urgent). |
| **Routing** | The ordered list of operations needed to make a product, e.g. *Cut → Sand → Assemble → Paint*. Each operation needs a machine type, has a setup time and a run time per unit, and can require a worker skill. |
| **Resources** | Machines, workers (with skills), shifts, maintenance windows and materials. These limit what can be scheduled. |
| **Optimisation run** | The optimiser takes all orders and resources and works out the best start time and machine for every operation. Each run produces a **candidate schedule**. |
| **Schedule version** | Every candidate gets a version number (Plan v1, v2 …). Versions are never edited in place, so history is kept. |
| **Approval workflow** | A planner **submits** a candidate, a manager **approves** (or **rejects** with a reason), and an approved schedule is **published**. Publishing replaces the previous live schedule, which becomes *superseded*. |
| **Published schedule** | The single live plan the shop floor follows. Supervisors only ever see this one. |
| **What-if scenario** | A "sandbox" copy of reality with hypothetical changes (machine down, rush order …). It never changes the live schedule. |
| **Exception** | A problem reported from the shop floor (breakdown, shortage, quality issue). Planners review it and re-plan if needed. |

### Who does what

```
 Platform admin ── creates companies ──► Company admin ── creates users, configures factory & AI
                                              │
             ┌────────────────────────────────┴───────────────────────────────┐
             ▼                                ▼                                ▼
          Planner ── submits plan ──►      Manager ── approves & publishes ──► Supervisor
     (data, optimisation, scenarios)   (decisions, KPIs)                  (executes, reports problems)
             ▲                                                                 │
             └───────────────────── exceptions trigger re-planning ◄───────────┘
```

| Capability | Platform admin | Company admin | Planner | Manager | Supervisor |
|---|:-:|:-:|:-:|:-:|:-:|
| Create / suspend companies | ✅ | | | | |
| Manage users, factory settings, AI providers | | ✅ | | | |
| View planning data (orders, products, resources) | | ✅ (read) | ✅ | ✅ (read) | ✅ (read) |
| Edit planning data, import CSV | | | ✅ | | |
| Run optimisation, what-if scenarios | | | ✅ | view | |
| Submit a schedule for approval | | | ✅ | | |
| Approve / reject / publish | | | | ✅ | |
| See the published schedule | | ✅ | ✅ | ✅ | ✅ |
| Update operation progress | | | | | ✅ |
| Report exceptions | | | ✅ | ✅ | ✅ |
| Resolve exceptions | | | ✅ | ✅ | |
| Full company audit log | | ✅ | own | ✅ | own |
| AI assistant | | ✅ | ✅ | ✅ | ✅ |

The backend checks every one of these rules on every request. Hiding a button is only a convenience.

---

## 3. Signing in, registering and passwords

### 3.1 Sign in

![Login screen](images/guide/01-login.png)

1. Enter your **work email** and **password**.
2. Click **Sign In**. You land on the home screen for your role: a dashboard for company users, or the
   *Companies* console for the platform administrator.

If the email or password is wrong, a red message appears and you stay on the page. After too many failed
attempts in one minute, sign-in is temporarily rate limited, which protects accounts from password guessing.

![Wrong password](images/guide/05-login-error.png)

Your session stays signed in while you work. Access tokens are short-lived (30 minutes) and are renewed
automatically in the background with a refresh token (7 days). **Log out** at the bottom of the sidebar ends
the session.

### 3.2 Request access (self-registration)

New staff can ask to join their company without an administrator typing everything in.

![Request access](images/guide/02-register.png)

1. Click **Request access** on the sign-in page.
2. Fill in your full name, work email and the **company workspace code** (ask your administrator for it,
   e.g. `moratuwa-furniture`).
3. Optionally add your department, and choose the role you need: *Planner*, *Manager* or *Supervisor*.
   Administrator access cannot be requested this way.
4. Choose a password that meets the shown rules (8+ characters, one number, one uppercase letter), confirm
   it, tick the terms box and click **Request Access**.

![Request sent](images/guide/03-register-success.png)

Your account is created **inactive**. You can sign in once a company administrator activates it (see
[6.2](#62-user-management)). The administrator can also change the requested role.

### 3.3 Forgot password

![Forgot password](images/guide/04-forgot-password.png)

Enter your work email and click **Send Reset Link**. For privacy the page always shows the same
confirmation, whether or not the email exists. This version has no e-mail service: your company
administrators instead get a *Password reset requested* notification, and one of them sets a temporary
password for you in **User Management**. Sending real reset e-mails is a good extension project (see the
technical guide).

---

## 4. The screen layout

Every signed-in screen has the same frame:

| Area | Contents |
|---|---|
| **Left sidebar** | DevPlanner logo, the menu for *your role*, a **Workspace** card (company name and workspace code), your name and role, a ⚙️ profile button and **Log out**. |
| **Top bar** | Company name and workspace code, **Ask DevPlanner AI** (if your company enabled the assistant), the 🔔 notification bell with an unread count, and your avatar. |
| **Page header** | Page title, a one-line description, and the main action buttons on the right. |
| **Floating ✦ button** | Bottom-right shortcut to open the AI assistant. |

Times are always shown in the **factory's time zone** (set by the company admin, e.g. *Asia/Colombo*), not
your computer's time zone. Everyone in the company therefore sees the same shift times.

Data updates **live**. When someone publishes a schedule, reports an exception or a run finishes, other open
screens refresh by themselves through a server-sent event stream.

---

## 5. Platform administrator (SaaS operator)

The platform administrator runs the DevPlanner service itself. They create and manage **companies**, but by
design they **cannot open any company's planning data**. This is a privacy guarantee for customers.

Sign in as `admin@devplanner.io` (local default).

### 5.1 Companies console

![Companies console](images/guide/10-platform-companies.png)

* **Summary cards:** total companies, suspended workspaces, users across all companies, users waiting for
  activation, published schedules and optimisation runs in the last 7 days.
* **Company workspaces table:** company name and country, workspace code, industry, active/total users,
  open orders, last activity and status. Search by name or code, and filter by status.
* **Companies by industry:** how many customers use each industry template.

Click a company row to view its usage, change its name or time zone (**Save Changes**), or **Suspend
Company**. A suspended company's users cannot sign in, and **Reactivate Company** restores access. Suspension
never deletes data.

### 5.2 Create a company

![Create company](images/guide/11-platform-create-company.png)

1. Click **Create Company**.
2. Enter the **company name**, a **workspace code** (lowercase letters, numbers and hyphens; it must be
   unique, and employees type it when registering), the factory **time zone** and optionally the country.
3. Pick an **industry template**:
   * **Furniture**: cutting, sanding, assembly, painting and packing lines;
   * **Metal fabrication**: laser, bending, welding, powder coating;
   * **Food & beverage**: mixing, baking, cooling, packing with hygiene skills;
   * **Apparel & textile**: cutting, sewing, finishing, pressing;
   * **Blank workspace**: nothing pre-filled.

   A template creates sample machines, shifts, workers with skills, products with routings, materials and
   factory settings, so the company can try optimisation on day one. Untick *Load sample orders…* to start
   without orders.
4. Enter the **first administrator** of the company: name, email and an initial password.
5. Click **Create Company**. The new admin can sign in immediately.

### 5.3 Platform audit

![Platform audit](images/guide/12-platform-audit.png)

Every platform action (company created, updated, suspended) is recorded with who did it and when. The log is
append-only: entries cannot be edited or deleted from the application.

---

## 6. Company administrator

The company administrator sets the company up: users, factory settings, optimisation policy and the AI
assistant. They can read planning data and the published schedule, but they do not plan or approve.

Sign in as `admin@furniture.demo`.

### 6.1 Admin dashboard

![Admin dashboard](images/guide/20-admin-dashboard.png)

* Number of users, active users, **pending registrations** and the AI assistant status.
* Users by role, recent sign-ins and recent administrative activity.
* Shortcuts to the screens below.

### 6.2 User management

![User management](images/guide/21-admin-users.png)

The table lists every user in **your company only**, with role, department, status and last sign-in.

* **Activate a registration:** users who registered themselves show as *Pending*. Click **Activate** on
  the row. Use the status filter (*Active / Pending activation / Deactivated*) to find them quickly.
* **Edit user:** change the name, role, department or the *Account active* switch.
* **Deactivate:** blocks sign-in immediately while keeping the user's history in the audit log.

You cannot deactivate or demote **your own** account, so a company always keeps an administrator.

![Add user](images/guide/22-admin-add-user.png)

**Add User** creates an account directly: name, work email, role, department and a **temporary password**.
Share it securely; the user changes it under **Profile → Change password**.

### 6.3 Factory configuration

![Factory configuration](images/guide/23-admin-configuration.png)

**Planning & optimisation** (applies to the next optimisation run):

| Setting | Meaning |
|---|---|
| Factory name | Shown across the app. |
| Time zone | The factory's local time. Shifts like *06:00–14:00* are read in this zone, including daylight-saving changes. Dashboards count "today" in this zone too. |
| Default planning horizon | How many days ahead a run plans when none is given (e.g. 7). |
| Solver time limit | Maximum seconds the optimiser may search. Longer limits can find better schedules for big factories. |
| Lateness weight | Penalty for each hour an order finishes after its due date (multiplied by the order's priority). |
| Makespan weight | Penalty for the total length of the schedule. Higher values pack work closer together. |
| Target units per day | Used for the "target attainment" KPI (0 = off). |
| Enforce workforce | Operations need a qualified worker on shift. Turn off to plan machines only. |
| Enforce materials | Orders wait until their raw materials are in stock or delivered. |
| Auto re-optimise | Automatically create a new *candidate* when planning data changes (e.g. a breakdown is reported). The candidate still needs approval. |

Click **Save Configuration**.

### 6.4 AI assistant providers

The bottom of the configuration page manages the optional **AI assistant**. Each company chooses and pays
for its own AI provider. No key is built into DevPlanner.

1. Click **Add Provider** and pick the type:
   * **Anthropic (Claude)**: needs an API key from the Anthropic console;
   * **OpenAI**: needs an OpenAI API key;
   * **OpenAI-compatible**: any service with an OpenAI-style API, such as Azure OpenAI, Google Gemini,
     Groq, OpenRouter or a local **Ollama** server. It needs a *Base URL*; the key is optional for local
     servers.
2. Enter a display name, the model name, the maximum answer length and, optionally, extra instructions
   (e.g. "Answer in Sinhala").
3. **Save Provider**, then **Test Connection**: a short test message is sent and the result shown.
4. Click **Activate**. Only one provider is active at a time, and **Disable Assistant** turns the assistant
   off for everyone in the company.

API keys are **encrypted** before they are stored and are never shown again or sent to the browser. The
screen only says whether a key is stored. The screenshot shows a local test model with no key.

### 6.5 Audit log

![Audit log](images/guide/24-admin-audit.png)

The company audit log records every important action: sign-ins, data changes, optimisation runs, approvals,
exceptions and configuration changes. Each entry shows who, what, when and the changed values. Search by
person, action or summary, and filter by entity type and date. Entries cannot be edited or deleted.

---

## 7. Production planner

The planner owns planning data and produces schedules. This is the role with the most screens.

Sign in as `planner@furniture.demo`.

### 7.1 Planner dashboard

![Planner dashboard](images/guide/30-planner-dashboard.png)

* **KPI cards:** active orders, available machines, scheduled operations (and how many are today), and
  orders at risk of being late.
* **Production schedule preview:** today's part of the published schedule as a timeline per machine.
  *Open workspace* goes to the optimisation page.
* **Production performance:** planned vs completed operations over the last 7 days.
* **Alerts & activity:** open exceptions, maintenance, approvals and recent activity in plain language (e.g.
  *"Plan v8 submitted for approval"*).

### 7.2 Production orders

![Production orders](images/guide/31-orders.png)

The list of orders with product, quantity, priority, due date, status and customer. Search, filter by
**status** or **priority**, and page through results.

![Add order](images/guide/32-order-add.png)

**Add Order**: choose the product, quantity, priority (1–5), due date and optionally a release date (the
earliest moment work may start) and a customer. The order code must be unique in your company. Edit an
order from its row; setting its status to *Cancelled* removes it from planning. Completed and cancelled
orders are not scheduled.

### 7.3 Products & routings

![Products and routings](images/guide/33-products.png)

Each product has:

* a **routing**: the sequence of operations. For each operation you set the machine type it needs (any
  machine of that type may be chosen), the setup minutes, the run minutes per unit and, optionally, the
  required worker skill;
* a **bill of materials (BOM)**: how much of each material one unit consumes.

> Operation time = setup minutes + run minutes per unit × order quantity. For example, 20 tables at 6 min/unit
> with 15 min setup take 15 + 6 × 20 = 135 minutes on the machine.

### 7.4 Resources

The **Resources** page has one tab per resource type.

| Tab | Screenshot | What to maintain |
|---|---|---|
| **Machines** | ![Machines](images/guide/34-resources-machines.png) | Code, name, machine type (e.g. *cutting*), capacity (how many jobs at once) and active flag. Inactive machines are not scheduled. |
| **Maintenance** | ![Maintenance](images/guide/35-resources-maintenance.png) | Planned maintenance or breakdown windows. The optimiser will not schedule work on a machine during its window. |
| **Workforce** | ![Workforce](images/guide/36-resources-workforce.png) | Workers, their skills (e.g. *painting*) and their shift. |
| **Shifts** | ![Shifts](images/guide/37-resources-shifts.png) | Shift name, start and end time (factory time; overnight shifts like 22:00–06:00 are allowed) and working days. |
| **Materials** | ![Materials](images/guide/38-resources-materials.png) | Stock on hand, incoming quantity and its arrival date. |

### 7.5 Planning data import (CSV)

![Data import](images/guide/39-import.png)

Large amounts of data are faster to import from spreadsheets:

1. Choose the **data type**: products, machines, materials, shifts, workers, routing operations, BOM,
   maintenance or orders.
2. Click **Download Template** to get a CSV with the right columns and an example row. The expected columns
   are also listed under the selector.
3. Fill it in Excel or Google Sheets and save it as CSV.
4. Drop the file on the upload area (CSV, UTF-8, max 10 MB). The system validates **every row** with the
   same rules as the forms and reports errors by line number, e.g. *line 4: quantity: Input should be
   greater than 0*. Import is **all-or-nothing**: if any row has an error, nothing is saved.
5. Rows are **upserted**: an existing code is updated and a new code is created. Re-importing the same file is
   therefore safe.

Columns refer to other records by **code**, e.g. `product_code`, `machine_code`. List columns use `|`, e.g.
skills `welding|assembly` or days `0|1|2|3|4` (Monday = 0).

### 7.6 Validation report

![Validation report](images/guide/40-validation.png)

Before optimising, the **validation report** checks planning data for problems:

* **Errors** block optimisation, e.g. a product with no routing, an operation needing a machine type that no
  active machine has, a skill no worker has, or an order needing more time than the whole horizon.
* **Warnings** do not block, but deserve attention, e.g. a due date already in the past (the order will be
  late) or a worker with no shift.

Fix the issues, then **Re-run Checks**. You can also open this report from
*Check data quality* on the optimisation page.

### 7.7 Schedule optimisation

![Optimisation setup](images/guide/41-schedule-setup.png)

1. **Horizon start** and **days**: the planning window (e.g. from tomorrow, 7 days).
2. **Orders included**: all open orders, or only those of medium, high or urgent priority.
3. **Optimisation objective**:
   * **Minimise late deliveries** (default): meet due dates, favouring high priorities;
   * **Maximise throughput**: finish all the work as early as possible;
   * **Balance utilisation**: spread work evenly so no machine is overloaded.
4. The **Active constraints** box shows what the optimiser will respect (machines, shifts, maintenance,
   materials, workforce).
5. Click **Generate Schedule**. The run is processed in the background, normally in a few seconds; the page
   updates by itself.

![Optimisation result](images/guide/42-schedule-result.png)

The result shows:

* **Run status:** *Optimal* (provably the best for the chosen objective), *Feasible* (a good valid
  schedule, but the time limit ended before proof of optimality) or *Infeasible* (impossible with the
  current data, e.g. a due date before the release date; the diagnostics explain why);
* the **schedule version** created, the **makespan** (time from the first start to the last finish) and
  **late orders**;
* a **Gantt chart**: one row per machine, one coloured bar per operation, coloured by order. Switch between
  *Hours* and *Days*, filter by order and **Export** to CSV.

### 7.8 Reviewing and submitting a schedule

![Schedule detail](images/guide/43-schedule-detail.png)

Open a version (from the result, a notification or *Schedule Approvals*) to see its timeline, its KPIs and
its approval history:

| KPI | Meaning |
|---|---|
| Scheduled throughput | Units produced within the horizon. |
| Projected on-time completion | Share of orders finishing by their due date. |
| Projected lateness / late orders | Total hours late, and the number of late orders. |
| Planned machine utilisation | Busy machine time ÷ available machine time. |
| Target attainment | Average daily output ÷ target units per day. |
| Makespan | Length of the whole plan. |
| Unscheduled orders | Orders that could not be planned (e.g. materials will not arrive in time). |

If you are happy, click **Submit for Approval**. The schedule becomes *Pending approval* and every manager is
notified. A submitted version is locked and can no longer be changed.

### 7.9 What-if scenarios

![What-if scenarios](images/guide/44-scenarios.png)

Scenarios answer "what happens if…?" **without touching the live schedule**:

1. Click **Create Scenario**, give it a name and add one or more hypothetical changes:
   * **Machine downtime**: a machine is unavailable for a time window;
   * **Urgent order**: a new rush order with quantity, due date and priority;
   * **Priority change**: an existing order's priority or due date changes;
   * **Shift reduction**: fewer workers on a shift;
   * **Material delay**: a delivery arrives later.
2. Choose the objective and run the scenario.
3. Compare **Baseline vs Scenario** for every KPI: green shows an improvement, red a worsening.
4. If the scenario result is better, **Select as Proposal** turns it into a normal candidate, which still
   needs manager approval.

The example shows that the CNC router M05 being down for 6 hours *and* a 20-table rush order still give
**0 late orders**. The plan absorbs both.

### 7.10 Schedule approvals (planner view)

![Planner approvals](images/guide/45-planner-approvals.png)

Track the status of every version you submitted: pending, approved, rejected (with the manager's reason) or
published.

### 7.11 Reports & KPIs

![Reports](images/guide/46-reports.png)

Performance of the **published** schedule against what was actually done on the shop floor: schedule
adherence, utilisation per machine, on-time delivery and throughput, for a period you choose (last 7, 14, 30
or 90 days). **Export** downloads the figures as CSV for your own analysis.

### 7.12 Handling exceptions

When a supervisor reports a problem you get a notification. Open the exceptions page (click the
notification or the dashboard alert), read the details under *Exception history*, and then:

* **re-plan**: run a new optimisation. If *Auto re-optimise* is on, a candidate may already be waiting. Add
  a maintenance window for a broken machine first so the optimiser avoids it;
* **resolve** the exception with a note describing what was done.

---

## 8. Production manager

The manager makes decisions: approves, rejects and publishes schedules, and watches the KPIs.

Sign in as `manager@furniture.demo`.

### 8.1 Manager dashboard

![Manager dashboard](images/guide/50-manager-dashboard.png)

Pending approvals, on-time delivery, utilisation, open exceptions and the live schedule at a glance.

### 8.2 Pending approvals

![Pending approvals](images/guide/51-manager-approvals.png)

The sidebar badge shows how many schedules wait for you. Each row shows the version, when it was submitted and
its status.

![Review a schedule](images/guide/52-manager-review.png)

Click **Review** to open the version beside the list:

* result quality (optimal or feasible), late orders, utilisation and makespan;
* the Gantt timeline;
* **Approve Version N**: approves *and publishes* it. It becomes the live schedule, the previous one is
  marked *superseded*, and supervisors and planners are notified immediately;
* **Reject Schedule**: you must give a reason, which the planner sees.

If two managers act on the same version at the same moment, the second gets a clear message (*"Record was
modified by someone else; reload and retry"*) instead of overwriting the first decision. This is called
*optimistic locking*.

![Approval history](images/guide/53-manager-history.png)

**Approval history** lists every decision ever made, with who decided, when and why.

### 8.3 Orders and reports

Managers can read **Production Orders** and use **Reports & KPIs** exactly like the planner
([7.2](#72-production-orders), [7.11](#711-reports--kpis)), but they cannot change planning data.

---

## 9. Production supervisor

The supervisor runs the shop floor using the **published** schedule. They never see drafts or candidates, so
there is no confusion about which plan is real.

Sign in as `supervisor@furniture.demo`.

### 9.1 Supervisor home

![Supervisor home](images/guide/60-supervisor-home.png)

* The current operation and the next ones, with progress;
* today's counts: done, in progress, pending and blocked;
* a shortcut to report a problem.

### 9.2 Approved schedule

![Approved schedule](images/guide/61-supervisor-schedule.png)

Each card is one operation: status, order, operation name, planned time, machine, assigned worker and
completed / planned quantity.

1. Pick the **day** (tabs at the top) and, optionally, one machine.
2. Click a card and set its status: *Pending*, *In progress*, *Done* or *Blocked*, and enter the
   **completed quantity**. Marking *Done* without a quantity counts the full planned quantity.
3. Updates are saved instantly. Planners' and managers' dashboards and the *Reports* adherence figures
   update live. The operation in progress is highlighted with a blue edge.
4. **Report Issue** at the bottom opens the exception form.

### 9.3 Report an exception

![Report exception](images/guide/62-supervisor-exception.png)

1. Choose the **affected task** (optional) and the **machine / station**.
2. Choose the **exception type** (machine breakdown, workforce shortage, material shortage, quality issue or
   other) and the **severity** (low to critical).
3. Give a short **title** and a **description** of what happened and what was done.
4. Click **Submit Exception**.

Reporting does **not** change the published schedule. Planners and managers are notified and decide whether
to re-plan. Follow progress under **Exception history**.

---

## 10. Features everyone has

### 10.1 Notifications

![Notifications](images/guide/47-notifications.png)

The 🔔 bell shows unread notifications: schedules submitted, approved, rejected or published, exceptions
reported, runs finished, password reset requests and so on. Click one to open the related page, or use
**Mark All as Read**.

### 10.2 AI assistant

![AI assistant](images/guide/48-ai-assistant.png)

If your administrator enabled it, click **Ask DevPlanner AI** (or the ✦ button) and ask in plain language:

* "Which orders are at risk this week?"
* "Why is ORD-004 scheduled on Monday?"
* "Which machine is the bottleneck?"
* "Summarise the pending schedule for me."

The assistant answers from your company's **live data**, but only data **your role may see**. A supervisor's
assistant, for example, knows the published schedule but not unapproved drafts. The assistant is read-only:
it explains and suggests, and **cannot change** schedules, data or permissions. Always check important
answers before acting on them.

### 10.3 Profile

![Profile](images/guide/70-profile.png)

See your personal details and your workspace (company, workspace code, industry, time zone, role). Edit
your name and department (**Save Changes**) or **Change password**: enter the current password and the new one
twice, then click **Update Password**.

---

## 11. Using DevPlanner on a phone

The interface adapts to small screens, which is useful for supervisors walking the shop floor.

| Sign in | Home | Menu | Schedule |
|---|---|---|---|
| ![Mobile login](images/guide/80-mobile-login.png) | ![Mobile home](images/guide/81-mobile-dashboard.png) | ![Mobile menu](images/guide/82-mobile-menu.png) | ![Mobile schedule](images/guide/83-mobile-schedule.png) |

Open the menu with the ☰ button. On the supervisor home, a bottom bar gives quick access to the schedule,
reporting and alerts.

---

## 12. End-to-end exercise for students

Follow this exercise to see the whole system work. It takes about 15 minutes. Use two browser windows.

1. **Planner window:** sign in as `planner@furniture.demo`.
   1. *Production Orders → Add Order*: product *Wooden Table*, quantity 30, priority 5, due in 3 days.
   2. *Resources → Maintenance*: add a 4-hour planned window for machine **M03** tomorrow morning.
   3. *Validation*: confirm "Ready to optimise".
   4. *Schedule Optimisation*: 7 days, *Minimise late deliveries*, **Generate Schedule**.
   5. In the Gantt chart, check that **nothing is scheduled on M03 during the maintenance window**, and that
      the new order's operations follow its routing order.
   6. Open the version and **Submit for Approval**.
2. **Manager window:** sign in as `manager@furniture.demo`.
   1. Watch the *Pending Approvals* badge increase without refreshing.
   2. **Review** the version. Try **Reject** with a reason, and see the planner receive it.
3. **Planner:** create a *what-if scenario* "M05 breakdown" (machine downtime 8 hours) and compare the
   KPIs. Generate a new schedule and submit it again.
4. **Manager:** **Approve** it. It is now published.
5. **Supervisor window:** sign in as `supervisor@furniture.demo`.
   1. *Approved Schedule*: click the first pending operation, set it *In progress*, then *Done*.
   2. *Report Exception*: *Machine breakdown* on M05, severity *High*.
6. **Planner:** see the exception notification and resolve it with a note.
7. **Manager:** *Reports & KPIs*: schedule adherence now reflects the completed operation.
8. **Admin:** sign in as `admin@furniture.demo` and open the *Audit Log*. Every step above is recorded.
9. **Isolation check:** sign in as `planner@steel.demo`. None of the furniture data is visible, because each
   company is isolated.

**Questions to think about**

* Why must a manager, not the planner, publish a schedule? (*Separation of duties.*)
* What changed in the KPIs when M05 broke down, and why?
* Change *Lateness weight* to 1 and *Makespan weight* to 10, then re-run. How does the schedule change?

---

## 13. Frequently asked questions

**I can't sign in after registering.** Your account is inactive until a company administrator activates it.

**A menu item described here is missing.** Menus depend on your role. For example, supervisors have no
*Production Orders* page.

**The run says *Infeasible*.** The data makes a valid schedule impossible: for example, no active machine of a
required type, a release date after the due date, or materials that never arrive. Open the *Validation*
report and the run's diagnostics.

**The run says *Feasible*, not *Optimal*.** The solver found a valid schedule but ran out of time before it
could prove it was the best. Increase the *Solver time limit* in configuration.

**Times look shifted by a few hours.** Check the factory **time zone** in configuration. All times are shown
in factory time.

**The AI button is missing.** Your administrator has not activated an AI provider.

**I changed data but the live schedule did not change.** The published schedule only changes through the
approval workflow. Changes create a new *candidate* (automatically if *Auto re-optimise* is on), which a
manager must approve.

---

## 14. Glossary

| Term | Definition |
|---|---|
| BOM | Bill of materials: the materials one unit of a product needs. |
| Candidate | A schedule produced by a run that has not been approved yet. |
| CP-SAT | Google OR-Tools' constraint-programming solver, used by the optimiser. |
| Gantt chart | A timeline with one row per machine and one bar per operation. |
| Horizon | The time window being planned, e.g. the next 7 days. |
| Makespan | Time from the first operation's start to the last operation's finish. |
| Priority | 1 (low) to 5 (urgent). A higher priority weighs lateness more. |
| Release date | The earliest time work on an order may begin. |
| Routing | The ordered list of operations to make a product. |
| Schedule adherence | How closely actual execution follows the published plan. |
| Superseded | A published schedule that a newer published version replaced. |
| Tardiness | How late an order finishes after its due date (zero if on time). |
| Utilisation | Share of available machine time that is planned or used for work. |
| Workspace code | The short unique identifier of a company, used at registration. |
