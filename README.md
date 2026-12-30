# NimbusLab

## Project overview

**NimbusLab** · Cloud Hackathon 2026 · Problem 1

Student name and roll number: add your own details before submission.

A mini IaaS console that places lab VMs, tracks their lifecycle and meters tenant usage.

## System parameters

All simulation parameters and the OS catalogue live in `src/config.js`.

| Parameter | Value |
|---|---|
| Physical hosts | 4 |
| Physical capacity per host | 16 cores, 32 GB RAM |
| CPU overcommit | 1.5 ×, giving 24 vCPU per host |
| RAM overcommit | None |
| Default placement | Best-Fit, switchable to First-Fit |
| Billing | ₹3 per vCPU-hour and ₹0.50 per GB-hour |

## Technical architecture

![Architecture diagram](outputs/architecture.png)

The browser serves HTML, CSS and JavaScript from the same Node.js/Express application. The API handles placement and lifecycle transitions. PostgreSQL stores hosts, VMs, users, sessions, settings, events and allocation snapshots. A database transaction serializes resource-changing operations so simultaneous requests cannot allocate the same capacity twice.

The proposed deployment uses a Render web service for the application runtime (PaaS) and Neon for managed PostgreSQL (database PaaS). The browser is the client layer. The simulated hosts represent IaaS resources. No actual VMs or payment processing occur. The API keeps no durable application state on local disk.

## Proof of zero cost

The proposed deployment uses the free Render and Neon plans and GitHub Free. No cloud account has been provisioned by this project package. Confirm the selected plans and record your own confirmation that no card was entered and no paid plan was started after setup. Free-tier limits can change.

## Scaling to 800 users

A burst of 800 users can exceed the free runtime's request capacity or the database connection limit. Placement writes share a PostgreSQL advisory transaction lock, so write throughput is bounded by the time each transaction holds it. The UI fetches several endpoints per refresh, which also increases read load.

More stateless API instances can distribute reads. A connection pooler, bounded connections, shorter transactions, pagination and cached read-only summaries would reduce pressure on the database. At higher load, partition placement locks by host with a consistent allocation strategy and load test before increasing concurrency. The simulated pool still has only 96 vCPU and 128 GB RAM. Elasticity of the web service does not expand that pool.

## Setup and API

Requirements are Node.js 22.13 or newer and PostgreSQL for a cloud deployment.

```sh
npm ci
npm test
npm start
```

Open http://localhost:3000. Local development uses an in-memory SQLite database when `DATABASE_URL` is absent. Set `SQLITE_PATH=work/nimbus.sqlite` for local persistence. Production requires PostgreSQL and a session secret. Environment variables can be exported in the shell or set in the hosting dashboard. The application does not automatically load a .env file.

Local test accounts are `admin`, `atlas` and `orbit`, each with password `nimbus-demo`. For cloud setup set `DEMO_PASSWORD` to a chosen password before the first start. The initial accounts are inserted only if absent. Changing the variable later does not change existing passwords. Share evaluator credentials separately.

| Variable | Purpose |
|---|---|
| DATABASE_URL | PostgreSQL connection string from Neon |
| SESSION_SECRET | Session signing secret |
| DEMO_PASSWORD | Initial password for the three demo accounts |
| ROLL_NO | Your university roll number for /health |
| PORT | HTTP port, defaults to 3000 |
| NODE_ENV | Set to production on the hosted service |
| SQLITE_PATH | Optional local SQLite file |
| COMMIT_SHA | Optional fallback commit identifier |

### Vercel deployment

The `api/` directory exposes the Express application as Vercel functions. The browser files remain in `public/`, and `/health` routes to the health function. Import the GitHub repository into a Vercel project with the Node.js runtime. Configure `DATABASE_URL` with a persistent PostgreSQL database, and set the other production variables listed above in the hosting dashboard. Set `ROLL_NO` to your university roll number. The application requires a database connection and production session settings at startup.

### Cloud setup using Render

1. Create a free Neon PostgreSQL project and copy its connection string. Use its pooled connection URL if available.
2. Create a public GitHub repository from your own account and commit the project files. Do not commit .env or database files.
3. Create a free Render web service from the repository. The included `render.yaml` provides a blueprint. Set the environment variables above, including `NODE_ENV=production`.
4. Deploy and open the public URL. Check `/health` against the repository commit. Test an evaluator login and create a VM.
5. After submission, follow the organizer's no-redeploy rule and keep the free service and database available through evaluation. Free services can sleep, so the first request may take longer.

### API reference

All endpoints except `GET /health` and `POST /api/login` require a signed-in session. JSON request bodies use `Content-Type: application/json`.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /health | Roll number, problem and deployed commit |
| POST | /api/login | Sign in with username and password |
| POST | /api/logout | End session |
| GET | /api/me | Current user |
| GET | /api/catalog | OS images, tenants and rates |
| GET | /api/hosts | Physical and virtual capacity, live allocation |
| GET | /api/vms | Visible VMs for the current user |
| POST | /api/vms | Create a running VM |
| PATCH | /api/vms/:id | Start, stop, terminate or migrate a VM |
| GET | /api/tenants/:id/bill | Event-based tenant bill |
| GET | /api/events | Visible event log |
| GET | /api/policy | Current placement policy |
| PATCH | /api/policy | Admin changes policy |
| POST | /api/consolidate | Admin drains hosts and powers off empty hosts |
| GET | /api/history | Admin CPU allocation snapshots |

Example create body

```json
{"name":"Python lab","tenant":"atlas","cpu":4,"ram":8,"image":"ubuntu"}
```

Example lifecycle bodies are `{"action":"stop"}`, `{"action":"start"}`, `{"action":"terminate"}` and `{"action":"migrate","target":"host-02"}`. Migration and policy changes require the admin role. Stopped VMs retain their host assignment and release capacity. Restart checks the old host first, then places the VM elsewhere if needed.

Billing sums each running period in hours multiplied by its CPU and RAM rates. Migration leaves the running interval open. Charges are simulated. The consolidation estimate uses 120 W for an online host and 10 W for a powered-off host, as configured in `src/config.js`. The heatmap shows the latest 48 allocation snapshots.

## Important links

- Live frontend: pending deployment
- Backend health: pending deployment
- Public repository: pending publication
- Demo video: pending recording and upload

## Declaration

This package was developed with assistance from OpenAI Codex for implementation, testing, documentation and slides. The student should review the code, complete their own account setup, and declare the assistance accurately in the submission form.
