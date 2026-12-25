# Infrastructure Requirements & Deployment Plan

**Project:** Finance Ledger & Daily Collection Management System  
**Repository:** `VinayakaK2/Finance`  
**Document Owner:** DevOps & Deployment Engineering (`devops`)  
**Status:** Stage B — Infrastructure Planning (no cloud resources provisioned yet)  
**Last Verified Pricing Check:** December 24, 2026 (all vendor prices are subject to change; confirm on official pricing pages before purchasing)

> [!CAUTION]
> **Security Notice — Rotate Exposed Supabase Secret Key & Separate DB Credentials**  
> During initial project setup, Supabase API keys were shared in chat. **Before going live (and ideally immediately after setup)**, rotate `SUPABASE_SECRET_KEY` and review/rotate any other exposed project API keys via the Supabase Dashboard (`Project Settings → API Keys`). Follow Supabase's guide: <https://supabase.com/docs/guides/security/rotate-leaked-api-key> (or check Dashboard → Security).
>
> **Important distinction:** The PostgreSQL database password and `DATABASE_URL` connection string are **separate credentials** from Supabase HTTP API keys (`publishable` / `secret` / `anon` / `service_role`). Never paste database passwords, API keys, JWTs, or tokens into chat, docs, `.env.example`, or Git. Enter secrets privately inside Render Environment Variables, Vercel Environment Variables, GitHub Actions Secrets, or a git-ignored local `.env` file.
>
> **Repository prerequisite:** As of commit `6bac980`, no root `.gitignore` exists in `VinayakaK2/Finance`. Create `.gitignore` (ignoring `.env`, `.env.*`, `!.env.example`, `*.sql`, `*.dump`, `*.age`, etc.) **before** any developer creates a local `.env` file or runs `pg_dump`.

---

## 1. Fixed Hosting Architecture Overview

The application uses a **Modular Monolith** split cleanly across three managed services:

| Layer | Platform | Runtime / Scope | Current Status (Dec 24, 2026) | Automation Available in Session |
| :--- | :--- | :--- | :--- | :--- |
| **Source & CI** | GitHub | `VinayakaK2/Finance` (`main` branch) | Active repo (`6bac980`) | `gh` CLI connected |
| **Frontend** | Vercel | Next.js (React, TypeScript), root dir `frontend/` | **Not created yet** (`team_4yPIR3fcf25qXPs2tqkSn2wY` has 7 unrelated projects) | Vercel MCP connected |
| **Backend API** | Render | FastAPI (Python 3.12, Docker), root dir `backend/` | **Not created yet** | **None** (human login & service creation required; repo will ship `render.yaml` + `backend/Dockerfile`) |
| **Database** | Supabase PostgreSQL | PostgreSQL `17.12.0.012`, project `Finanace` (`dudvuoinkdyetcipwknf`), `eu-west-1` | `ACTIVE_HEALTHY`, empty `public` schema | Supabase MCP connected |

**Hard architectural boundary:** The browser **never** connects directly to PostgreSQL or the Supabase Data API. Every read, write, calculation, auth check, and export flows through FastAPI on Render.

---

## 2. Classification: Mandatory vs. Recommended vs. Optional

### A. Mandatory (App Cannot Run in Production Without These)

1. **GitHub account & repository (`VinayakaK2/Finance`)** — Hosts source code, drives Vercel and Render Git deployments, and stores CI workflows. Free plan is sufficient (private repos include `$12/month` of GitHub Actions compute = `2,000` standard 2-core Linux minutes/month; public repos are free for standard runners). Verify at <https://github.com/pricing>.
2. **Vercel project (`frontend/`)** — Builds and serves the Next.js UI over HTTPS with global CDN PoPs (including India).
   - **Plan/Terms warning:** Vercel **Hobby** (`$0`) is restricted to personal, non-commercial projects. For a live commercial/business lending ledger, review Vercel **Pro** (`$20/developer seat/month`, includes `$20` usage credit; viewer seats free; taxes/GST excluded) and Fair Use terms. Verify at <https://vercel.com/pricing> and <https://vercel.com/docs/plans/hobby>.
3. **Render web service (`backend/`)** — Runs the FastAPI Docker container over HTTPS.
   - **Free vs. Paid warning:**
     - Hobby workspace: `$0/month` workspace fee (up to 25 services, 5 GB outbound bandwidth included).
     - Free web service (`free`, 0.1 CPU, 512 MB RAM, `750` free instance hours/month per workspace): **spins down after 15 minutes of inactivity** and takes **~1 minute** to wake on the next request. Suitable for staging/demo/early testing only, **not** recommended for daily business operations. Also cannot attach persistent disks, cannot access SSH shell, and blocks outbound SMTP ports (`25`, `465`, `587`).
     - Paid web service **`0.5c-512mb`** (formerly Starter): **`$7/month`** (<1 CPU, 512 MB RAM, always-on, no spin-down). Next step up is `1c-2g` (`$25/month`, 1 CPU, 2 GB RAM). Note there is no 1 GB web service tier. Outbound bandwidth past the included plan allowance is `$0.15/GB`. Verify at <https://render.com/pricing> and <https://render.com/docs/free>.
     - Note: We are **not** using Render Postgres (Free Render Postgres expires after 30 days with no backups).
4. **Supabase PostgreSQL database (`dudvuoinkdyetcipwknf`)** — Persistent relational store for users, sessions, persons, loans, collection entries, completion adjustments, status history, audit logs, and settings.
   - Free plan (`$0`): 2 active projects, **500 MB database**, 5 GB egress, **NO automated backups**, **pauses after 7 days of low activity**.
   - Pro plan (`$25/month` base): **8 GB disk**, no inactivity pause, **daily automated backups (7-day retention)**. Point-in-Time Recovery (PITR) is a paid add-on (reported at `$100/month` per 7-day retention; verify current pricing at <https://supabase.com/pricing>).
5. **Independent off-site backup pipeline (mandatory operationally while on Supabase Free)** — Because Supabase Free has **zero** platform backups and financial records cannot be lost, automated `pg_dump` backups + isolated restore verification are mandatory before entering real borrower/loan money (see Section 8).
6. **Strict TLS/SSL, CORS, secure session cookies, and RLS lockdown** — All Supabase `public` tables must enable Row Level Security (RLS) with no `anon`/`authenticated` policies so accidental PostgREST exposure cannot leak ledger data. Database connections must enforce `sslmode=require` (or `sslmode=verify-full` with Supabase's root CA cert).

### B. Recommended (Strongly Advised Before Real Business Go-Live)

1. **Always-on Render compute (`0.5c-512mb`, `$7/month`)** — Eliminates 1-minute cold starts during daily field/counter collection entries.
2. **Supabase Pro (`$25/month`) OR verified automated encrypted `pg_dump` + off-site R2 storage + restore drill** — Prevents the 7-day inactivity pause and guarantees recoverable backups. (Even on Pro, keeping an independent off-site encrypted `pg_dump` protects against account lockouts or accidental destructive migrations.)
3. **Database region alignment closer to India (`ap-south-1` Mumbai + Render `singapore`)** — Recommended while the database schema is still empty (details in Section 3).
4. **Custom domain with matching subdomains (`app.<domain>` + `api.<domain>`)** — Simplifies HttpOnly session cookies (avoids cross-site cookie blocking between `vercel.app` and `onrender.com`) and looks professional for operators.
5. **Error monitoring (Sentry Developer Free)** — Catches FastAPI 500s and Next.js client errors immediately instead of silently losing daily collection submissions.
6. **Uptime & backup dead-man's switch monitoring (UptimeRobot Free + Healthchecks.io Free)** — Alerts if the API goes down or a nightly backup stops running.
7. **Same-origin Next.js API proxy (`/api/*` → Render backend)** — Eliminates cross-origin CORS preflights and third-party cookie issues even before attaching a custom domain.

### C. Optional (Nice-to-Have / Future Scale)

1. **Transactional email provider (Resend Free)** — Only needed once email password-reset, automated backup failure emails, or daily owner summary digests are implemented.
2. **APM / distributed tracing / external log drain (Better Stack / Grafana Cloud Free)** — Useful once query volume or multiple services justify tracing beyond Render/Vercel built-in logs and Sentry.
3. **Dedicated object storage for user uploads/receipts (Cloudflare R2 / Supabase Storage)** — Needed for encrypted off-site backups (recommended above) or *future* borrower ID photos, signed loan agreements, or exported PDF receipts (not required for MVP ledger core).
4. **Supabase Point-in-Time Recovery (PITR)** — Needed only if losing even a few hours of transactions between daily backups is unacceptable.
5. **Render Pro workspace (`$25/month` + compute)** — Only needed for multiple team seats, full-stack PR previews, horizontal autoscaling, workspace audit logs, or dedicated outbound IPs.

---

## 3. Region Latency Mismatch Analysis (India vs. `eu-west-1`)

> [!WARNING]
> **Current mismatch:** The existing Supabase project `Finanace` (`dudvuoinkdyetcipwknf`) is provisioned in **`eu-west-1` (West EU — Ireland)**, while the business and users operate in **India (`Asia/Kolkata`, IST)**.  
> Per Supabase documentation (<https://supabase.com/docs/guides/platform/regions>), **a Supabase project's region cannot be changed after creation**—moving requires creating a new project and migrating data. Likewise, **a Render service's region cannot be changed after creation** (<https://render.com/docs/regions>).

### Supported Regions Comparison

- **Render supports 5 regions:** `oregon` (US West, default), `ohio` (US East), `virginia` (US East), **`frankfurt` (EU)**, **`singapore` (Asia)**. Render does **not** have a Mumbai region.
- **Supabase supports exact AWS regions including:** `eu-west-1` (Ireland — current), `eu-central-1` (Frankfurt), **`ap-south-1` (Mumbai)**, **`ap-southeast-1` (Singapore)**.

### Latency Impact & Topology Options

```mermaid
flowchart LR
    subgraph Opt1["Option A: Keep Existing Supabase (eu-west-1)"]
        U1["Users in India (IST)"] -->|"~120-180 ms RTT"| R1["Render Web Service (frankfurt)"]
        R1 -->|"~15-25 ms RTT (multi-query OK)"| DB1["Supabase PG (eu-west-1 Ireland)"]
    end

    subgraph Bad["ANTI-PATTERN: Avoid This"]
        U0["Users in India (IST)"] -->|"~40-60 ms RTT"| R0["Render Web Service (singapore)"]
        R0 -->|"~150-200 ms RTT per SQL query!"| DB0["Supabase PG (eu-west-1 Ireland)"]
    end

    subgraph Opt2["Option B: Best Long-Term for India (New Project)"]
        U2["Users in India (IST)"] -->|"~40-60 ms RTT"| R2["Render Web Service (singapore)"]
        R2 -->|"~45-55 ms RTT (or ~1-5 ms if SG DB)"| DB2["Supabase PG (ap-south-1 Mumbai)"]
    end
```

*(RTT figures above are approximate typical internet/cloud ranges, not measured SLAs. Always measure after deployment.)*

### Recommendation

1. **Immediate (keeping `dudvuoinkdyetcipwknf` in `eu-west-1`):** Deploy Render to **`frankfurt`**. This minimizes Backend ↔ Database latency for multi-query transactions (`SELECT ... FOR UPDATE`, loan ledger aggregation, daily collection batch submits), incurring only a single India ↔ Frankfurt round trip per HTTP request instead of compounding EU ↔ Asia round trips on every SQL statement.
2. **Preferred before live production data exists (optional human decision):** Because `dudvuoinkdyetcipwknf` currently has an **empty `public` schema**, it is zero-risk right now to create a **new** Supabase project in **`ap-south-1` (Mumbai)** (best data residency proximity for India; ~45–55 ms to Render `singapore`) or **`ap-southeast-1` (Singapore)** (~1–5 ms to Render `singapore`), pair it with Render in **`singapore`**, and keep or delete the `eu-west-1` project. Note that Supabase Free allows **2 active projects** per organization.
3. **Critical rule:** **Never** pair Render `singapore` with Supabase `eu-west-1` — per-query latency will make transactional endpoints noticeably sluggish.

---

## 4. Supabase Connection Pooling, IPv4 & TLS Requirements

Per Supabase's current Postgres connection docs (<https://supabase.com/docs/guides/database/connecting-to-postgres>):

| Mode | Host Pattern | Port | IP Version | Use Case in This Project |
| :--- | :--- | :--- | :--- | :--- |
| **Direct connection** | `db.<project-ref>.supabase.co` | `5432` | **IPv6-only** (IPv4 add-on requires Pro+) | Local dev / CI *only* if network has IPv6 |
| **Shared pooler (Supavisor) — Session Mode** | `aws-<INDEX>-<region>.pooler.supabase.com` | **`5432`** | **IPv4** (all plans) | **Alembic migrations**, `pg_dump`, and **recommended default for persistent Render FastAPI container** (supports prepared statements & session-level features) |
| **Shared pooler (Supavisor) — Transaction Mode** | `aws-<INDEX>-<region>.pooler.supabase.com` | **`6543`** | **IPv4** (all plans) | High-concurrency / short-lived serverless connections (**prepared statements NOT supported**; SQLAlchemy/psycopg must disable prepared statement caching!). *Note: Supabase deprecated Session Mode on port `6543` in Feb 2025.* |

**Important connection details:**
- **`<INDEX>` is NOT hardcoded to `0`** — copy the exact pooler hostname from **Supabase Dashboard → Connect** (e.g., it may be `aws-0-eu-west-1.pooler.supabase.com` or `aws-1-eu-west-1.pooler.supabase.com`).
- **Username format on shared pooler:** `postgres.<project-ref>` (for current project: `postgres.dudvuoinkdyetcipwknf`), **not** bare `postgres`.
- **Password encoding:** Percent-encode reserved URI characters (`&`, `#`, `?`, `@`, `:`, `/`, `%`, spaces) inside `DATABASE_URL`.
- **SSL enforcement:** Always append `sslmode=require` (minimum) so the driver refuses plaintext fallback. For full MITM protection, download the Supabase root CA certificate from Database Settings and configure `sslmode=verify-full` + `sslrootcert`. Also enable **"Enforce SSL"** in Supabase Database Settings.
- **SQLAlchemy pool sizing (Render 512 MB RAM):** Keep app pool modest (e.g., `pool_size=5`, `max_overflow=5`, `pool_pre_ping=True`, `pool_recycle=300`) so a restart/deploy never exhausts Supavisor client limits. During zero-downtime rolling deploys on Render, two containers briefly coexist (`2 × 10 = 20` max connections).

---

## 5. Environment Variables & Configuration Matrix

> **ZERO real secrets appear below.** Variable names and descriptions only. Never prefix secrets with `NEXT_PUBLIC_`.

### A. Backend (`backend/` on Render & Local FastAPI)

| Variable | Classification | Local | Preview / Staging | Production (Render) | Description / Rules |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `APP_ENV` | Config | `development` | `staging` | `production` | Controls security defaults, docs exposure, and cookie flags |
| `APP_NAME` | Config | `Finance Ledger API` | `Finance Ledger API (Staging)` | `Finance Ledger API` | Display/log identifier |
| `APP_TIMEZONE` | Config | `Asia/Kolkata` | `Asia/Kolkata` | `Asia/Kolkata` | Canonical business timezone (IST) for `collection_date` defaults & rollover |
| `DEFAULT_CURRENCY` | Config | `INR` | `INR` | `INR` | Currency code (no float math) |
| `DEFAULT_DEDUCTION_PERCENT` | Config | `10` | `10` | `10` | Fallback default before `business_settings` row overrides |
| `API_V1_PREFIX` | Config | `/api/v1` | `/api/v1` | `/api/v1` | Versioned API prefix |
| `LOG_LEVEL` | Config | `DEBUG` | `INFO` | `INFO` | Structured JSON logs in staging/prod; never log secrets or full PII |
| `DOCS_ENABLED` | Config | `true` | `true` (or gated) | `false` | Disable public `/docs` and `/redoc` in production |
| `RUN_MIGRATIONS_ON_STARTUP` | Config | `false` | `false` | `false` | Run Alembic explicitly as a controlled step/pre-deploy command, not blindly across workers |
| `DATABASE_URL` | **SECRET** | Local Docker PG 17 URL | Separate staging DB/schema URL | Supabase Supavisor Session Pooler (`:5432`, `sslmode=require`) | Runtime app connection string (`postgres.<ref>:<url-encoded-pw>@...`) |
| `MIGRATION_DATABASE_URL` | **SECRET** | Local Docker PG 17 URL | Staging session/direct URL | Supabase Supavisor Session Pooler (`:5432`, `sslmode=require`) | Dedicated migration URL (avoids Transaction Pooler prepared-statement errors) |
| `DB_POOL_SIZE` | Config | `5` | `3` | `5` | SQLAlchemy steady pool size |
| `DB_MAX_OVERFLOW` | Config | `5` | `3` | `5` | SQLAlchemy burst connections |
| `DB_POOL_TIMEOUT_SECONDS` | Config | `10` | `10` | `10` | Fail fast if pool exhausted |
| `DB_CONNECT_TIMEOUT_SECONDS` | Config | `10` | `10` | `10` | TCP/TLS connect timeout |
| `DB_SSL_MODE` | Config | `disable` | `require` | `require` (`verify-full` w/ cert) | Enforce TLS to remote Postgres |
| `DB_DISABLE_PREPARED_STATEMENTS` | Config | `false` | `true` (if port `6543`) | `false` (port `5432`) / `true` (port `6543`) | Set `true` ONLY when using Transaction Mode port `6543` |
| `SESSION_SECRET_KEY` | **SECRET** | Dev random 32+ bytes | Unique staging secret | Unique CSPRNG ≥ 32-byte hex/base64 | Signs/HMACs session tokens or cookies (`openssl rand -hex 32`) |
| `CSRF_SECRET_KEY` | **SECRET** | Dev random 32+ bytes | Unique staging secret | Unique CSPRNG ≥ 32-byte hex/base64 | Separate secret for CSRF double-submit / origin tokens |
| `SESSION_COOKIE_NAME` | Config | `fl_session_dev` | `fl_session_stg` | `fl_session` | Prefix `__Host-` when same-origin HTTPS and no `Domain` attribute |
| `SESSION_COOKIE_SECURE` | Config | `false` (http localhost) | `true` | `true` | Must be `true` over HTTPS |
| `SESSION_COOKIE_SAMESITE` | Config | `lax` | `lax` (proxied) / `none` (cross-site) | `lax` (recommended via proxy or shared root domain) | Avoid `none` unless strictly required |
| `SESSION_COOKIE_DOMAIN` | Config | *(empty)* | *(empty)* | *(empty)* or `.yourdomain.com` | Leave empty for host-only `__Host-` cookie with proxy |
| `SESSION_TTL_HOURS` | Config | `12` | `12` | `12` | Absolute session lifetime |
| `SESSION_IDLE_TIMEOUT_MINUTES` | Config | `120` | `60` | `60` | Idle expiry timeout |
| `CORS_ORIGINS` | Config | `http://localhost:3000` | Exact preview/staging URL | Exact prod frontend URL (comma-separated) | **NEVER** `*` when `allow_credentials=true` |
| `ALLOWED_HOSTS` | Config | `localhost,127.0.0.1` | `*.onrender.com` (exact host) | Exact API hostname (`api.yourdomain.com` / `<svc>.onrender.com`) | Mitigates Host header injection |
| `FRONTEND_BASE_URL` | Config | `http://localhost:3000` | Staging Vercel URL | Prod Vercel/custom URL | Used for origin validation and future links |
| `RATE_LIMIT_ENABLED` | Config | `false` (or `true`) | `true` | `true` | Brute-force & abuse protection |
| `LOGIN_RATE_LIMIT_PER_MINUTE` | Config | `20` | `10` | `5` | Strict throttling on `/auth/login` |
| `BOOTSTRAP_OWNER_EMAIL` | **SECRET** *(one-time)* | Dev seed | *(unset at runtime)* | *(unset after CLI seed)* | Used only by one-time CLI bootstrap script |
| `BOOTSTRAP_OWNER_PASSWORD` | **SECRET** *(one-time)* | Dev seed | *(unset at runtime)* | *(unset after CLI seed)* | Remove immediately after creating Owner user |
| `SENTRY_DSN` | **SECRET** *(optional)* | *(empty)* | Staging Sentry DSN | Prod Sentry DSN | Backend error reporting |
| `SENTRY_ENVIRONMENT` | Config *(optional)* | `development` | `staging` | `production` | Tag events in Sentry |
| `SENTRY_TRACES_SAMPLE_RATE` | Config *(optional)* | `0.0` | `0.1` | `0.1` | Stay well inside free quota |
| `RESEND_API_KEY` | **SECRET** *(optional)* | *(empty)* | *(empty)* | Resend API key | Only if email feature enabled |
| `EMAIL_FROM_ADDRESS` | Config *(optional)* | *(empty)* | *(empty)* | `noreply@yourdomain.com` | Verified sender domain |

### B. Frontend (`frontend/` on Vercel & Local Next.js)

| Variable | Exposure | Local | Preview (Vercel) | Production (Vercel) | Description / Rules |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_APP_NAME` | Public | `Finance Ledger` | `Finance Ledger (Preview)` | `Finance Ledger` | UI title (safe in client bundle) |
| `NEXT_PUBLIC_APP_URL` | Public | `http://localhost:3000` | Preview URL | `https://app.yourdomain.com` (or `.vercel.app`) | Canonical UI origin |
| `NEXT_PUBLIC_API_BASE_URL` | Public | `http://localhost:8000/api/v1` (or `/api/v1` if proxied) | `/api/v1` (recommended proxy) | `/api/v1` (recommended proxy) or `https://api.yourdomain.com/api/v1` | API base path called by browser |
| `NEXT_PUBLIC_DEFAULT_TIMEZONE` | Public | `Asia/Kolkata` | `Asia/Kolkata` | `Asia/Kolkata` | Display formatting hint only (server remains authoritative!) |
| `NEXT_PUBLIC_LOCALE` | Public | `en-IN` | `en-IN` | `en-IN` | INR number grouping display (`₹1,25,000`) |
| `BACKEND_INTERNAL_URL` | **Server-only** *(no `NEXT_PUBLIC_`)* | `http://localhost:8000` | Staging Render URL | Production Render URL (`https://<svc>.onrender.com`) | Used by `next.config.*` rewrite proxy (`/api/*` → Render) so cookies stay same-origin |
| `NEXT_PUBLIC_SENTRY_DSN` | Public *(optional)* | *(empty)* | Staging DSN | Prod DSN | Client error capture (public DSN by design) |

> **Never set in Vercel Frontend:** `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `SESSION_SECRET_KEY`, `CSRF_SECRET_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `BACKUP_*`, or `RESEND_API_KEY`.

### C. Secret Names Inventory (Values Stored Privately Only)

| Secret Name | Where Stored | Rotation Cadence / Notes |
| :--- | :--- | :--- |
| `DATABASE_URL` | Render Env Vars (Prod/Staging), local `.env` | Rotate DB password immediately if leaked; reset breaks existing connections |
| `MIGRATION_DATABASE_URL` | Operator local shell / CI secret only (not needed on runtime container if migrations run externally) | Same DB password unless using a separate least-privilege app role (recommended later) |
| `BACKUP_DATABASE_URL` | GitHub Actions Secret (`BACKUP_DATABASE_URL`) | Prefer a **read-only** Postgres backup role once created |
| `SESSION_SECRET_KEY` | Render Env Vars | Rotating invalidates active sessions; rotate on compromise or annually |
| `CSRF_SECRET_KEY` | Render Env Vars | Rotate on compromise or annually |
| `SUPABASE_SECRET_KEY` *(not used by MVP FastAPI)* | **ROTATE & DELETE if unused** | **Shared in chat earlier — MUST be rotated in Supabase Dashboard** |
| `SENTRY_DSN` *(optional)* | Render Env Vars | Revocable in Sentry project settings |
| `RESEND_API_KEY` *(optional)* | Render Env Vars | Rotate on compromise |
| `BACKUP_STORAGE_ACCESS_KEY_ID` / `BACKUP_STORAGE_SECRET_ACCESS_KEY` *(optional)* | GitHub Actions Secrets | Scoped strictly to single backup bucket (write/list only; no delete in compromised CI if using Object Lock/versioning) |
| `BACKUP_AGE_PUBLIC_KEY` | GitHub Actions Secret (public half only!) | Private decryption key stays **offline** with the business owner (password manager / encrypted USB) |
| `HEALTHCHECK_PING_URL` *(optional)* | GitHub Actions Secret | Dead-man's switch ping URL for nightly backup job |

---

## 6. Domain, HTTPS, Cookie & CORS Rules

1. **HTTPS Everywhere:** Both Vercel and Render automatically issue and renew TLS certificates for default domains (`*.vercel.app`, `*.onrender.com`) and custom domains. Configure `Strict-Transport-Security` (`max-age=31536000; includeSubDomains`) in production responses.
2. **Same-Origin Cookie Strategy (CRITICAL for `vercel.app` ↔ `onrender.com`):**
   - `vercel.app` and `onrender.com` are different registrable domains on the Public Suffix List. Sending `HttpOnly` session cookies cross-site requires `SameSite=None; Secure`, which Safari ITP and strict privacy browsers frequently block or partition.
   - **Recommended Option 1 (works on free `.vercel.app` too):** Proxy browser API requests through **Next.js rewrites** (`/api/v1/:path*` → `${BACKEND_INTERNAL_URL}/api/v1/:path*`). The browser sees one origin (`https://<app>.vercel.app`), so cookies can use **`SameSite=Lax; Secure; HttpOnly`** (even `__Host-` prefix) with zero third-party cookie failures! Note: verify Next.js proxy preserves `Set-Cookie`, `X-Forwarded-For`, and handles Render cold-start timeouts gracefully (Vercel Hobby serverless/proxy timeout limits apply — check <https://vercel.com/docs/limits>).
   - **Recommended Option 2 (best with custom domain):** Attach `app.<domain>` → Vercel and `api.<domain>` → Render. Both share the registrable root `<domain>`, allowing secure first-party cookie scoping (`SameSite=Lax; Secure; HttpOnly`).
3. **Strict CORS Rules (on FastAPI):**
   - Explicit allowlist from `CORS_ORIGINS` (exact scheme + host + port, no trailing slash).
   - **Never** combine `allow_origins=["*"]` with `allow_credentials=True`.
   - Restrict `allow_methods` to `["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]` and `allow_headers` explicitly (`Content-Type`, `Authorization`, `X-CSRF-Token`, `Idempotency-Key`, `X-Request-ID`).
   - For Vercel Preview branches: **do not** whitelist `https://*.vercel.app` (that trusts every Vercel customer's app!). Use either a strict team-scoped regex matching only this project's preview slug, or route previews through the Next.js rewrite proxy.
4. **Security Response Headers:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` (and CSP `frame-ancestors 'none'`), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.

---

## 7. Additional Infrastructure Assessment (All 6 Questions per Item)

Pricing verified Dec 2026 via public vendor pages and December 2026 comparisons. **Verify final checkout pricing (plus 18% GST / FX fees for India billing)** before purchasing.

### 7.1 Custom Domain (e.g., `ledger.yourdomain.com` or `.in`)
1. **Why needed:** Branded stable URL for the business/operators, avoids `.vercel.app`/`.onrender.com` confusion, enables first-party cookies across `app.` and `api.` subdomains, required for clean custom-sender email (SPF/DKIM/DMARC).
2. **Feature dependent on it:** Branded access URL, optional email sender domain, first-party cross-subdomain cookies.
3. **Mandatory vs. Optional:** **Optional** for MVP; **Recommended** for production business use.
4. **Free tier sufficient?** No free tier for reliable `.com`/`.in` domains (avoid disposable free TLDs for a finance ledger).
5. **Expected recurring cost:**
   - `.com` renewal: Cloudflare Registrar at-cost **`~$11.17/year`** (post–Nov 1, 2026 registry increase; USD billing, no `.in` support); Indian registrars (Hostinger India, BigRock, GoDaddy India) ~`₹1,000–₹1,400/year` renewal before 18% GST.
   - `.in` renewal: ~`₹549–₹950/year` (approx. `$5.80–$9.50/year`) before 18% GST on Indian registrars. Verify at <https://www.cloudflare.com/products/registrar/> or chosen registrar.
6. **Can app run without it?** **Yes** — works on `*.vercel.app` + `*.onrender.com` (using Next.js rewrite proxy for cookies).

### 7.2 Transactional Email Provider (e.g., Resend / Postmark)
1. **Why needed:** Delivers password reset links, suspicious-login alerts, backup-failure alerts, or optional daily collection summaries. (Note: Render Free also blocks outbound SMTP ports `25`, `465`, `587`, so an HTTPS API provider is required.)
2. **Feature dependent on it:** Self-service password reset, email notifications/digests.
3. **Mandatory vs. Optional:** **Optional** (MVP can reset passwords via Owner admin panel or CLI script).
4. **Free tier sufficient?** **Yes** — Resend Free covers **`3,000` emails/month (`100`/day)**, far more than a small lending team needs. Verify at <https://resend.com/pricing>.
5. **Expected recurring cost:** `$0/month` on Resend Free; paid plans only if exceeding 3,000/month or needing higher daily caps (Postmark/Resend paid tiers start at ~$15–$20/month — verify current pricing).
6. **Can app run without it?** **Yes** — core loan/collection/ledger/report workflows do not require email.

### 7.3 Error Monitoring (e.g., Sentry)
1. **Why needed:** Captures unhandled exceptions, stack traces, failed daily collection saves, and browser JS crashes (especially Kannada font/input edge cases or network retries) with instant alerts—without exposing stack traces to users.
2. **Feature dependent on it:** Operational reliability & incident debugging across Vercel + Render.
3. **Mandatory vs. Optional:** **Recommended** (strongly advised once real money is recorded).
4. **Free tier sufficient?** **Yes** — Sentry Developer Free covers **`5,000` errors/month, 1 user**. Verify at <https://sentry.io/pricing/>.
5. **Expected recurring cost:** `$0/month` for 1 developer/owner user; Team plan is **`$26/month` billed annually (`$29/month` monthly)** for 50,000 errors/month and unlimited users.
6. **Can app run without it?** **Yes** — Render and Vercel provide basic runtime logs, though you lose automatic crash grouping and alerting.

### 7.4 APM, Metrics & External Log Drain (e.g., Better Stack / Grafana Cloud)
1. **Why needed:** Long-term log retention (debugging a month-old audit discrepancy), slow SQL query latency tracking (`eu-west-1` ↔ India), and OpenTelemetry traces.
2. **Feature dependent on it:** Deep latency profiling and searchable multi-week log archives.
3. **Mandatory vs. Optional:** **Optional** for MVP (Render/Vercel dashboards + DB `audit_logs` cover core business auditing).
4. **Free tier sufficient?** **Yes** — Better Stack Free includes 10 monitors/heartbeats and `3 GB` logs retained for 3 days; Grafana Cloud also offers a free tier (verify current quotas at <https://betterstack.com/pricing> and <https://grafana.com/pricing/>).
5. **Expected recurring cost:** `$0/month` initially; Better Stack paid starts around **`$29/responder/month` billed annually (`$34/month` monthly)** plus telemetry bundles.
6. **Can app run without it?** **Yes** — financial audit history lives permanently inside PostgreSQL `audit_logs`, not in log drains.

### 7.5 Scheduled Backups & Background Jobs (e.g., GitHub Actions Cron / Render Cron / Supabase Pro Backups)
1. **Why needed:** Supabase Free has **zero automated backups** and **pauses after 7 days of inactivity**. Automated nightly `pg_dump` protects financial history against accidental edits, bad migrations, or project suspension; a light scheduled check also prevents Supabase inactivity pauses.
2. **Feature dependent on it:** Disaster recovery, pre-migration safety nets, keeping Free-tier DB awake.
3. **Mandatory vs. Optional:** **Mandatory operationally** before storing real loan money (either Supabase Pro daily backups **OR** automated GitHub Actions `pg_dump`, ideally **both**).
4. **Free tier sufficient?** **Yes** for `pg_dump` execution — GitHub Actions on a **private** repo includes **`$12/month` compute (`2,000` Linux 2-core minutes/month)** and `500 MB` artifact storage (`$0` on public repos, though **never** make a financial repo public!). A nightly 2-minute backup uses only ~60 min/month (~3% of allowance). Verify at <https://docs.github.com/billing/managing-billing-for-github-actions/about-billing-for-github-actions>.
5. **Expected recurring cost:**
   - GitHub Actions + encrypted off-site R2: **`$0/month`** (within free quotas).
   - Supabase Pro (platform daily backups, 7-day retention + no pause): **`$25/month`**. Verify at <https://supabase.com/pricing>.
   - Render Cron Jobs (alternative to GH Actions): billed per active minute — verify current pricing at <https://render.com/pricing>.
6. **Can app run without it?** **Technically yes** (it boots and serves HTTP), **operationally UNSAFE** for real financial data on Supabase Free.

### 7.6 Object Storage (e.g., Cloudflare R2 / Supabase Storage)
1. **Why needed:** Stores encrypted off-site `pg_dump` backup archives independently from Supabase (so a Supabase outage/account lock doesn't wipe backups too). Future use: borrower ID docs, promissory notes, signed PDF receipts.
2. **Feature dependent on it:** Off-site backup retention (now); file attachments / stored PDF exports (future only).
3. **Mandatory vs. Optional:** **Recommended** for encrypted backups; **Optional** for app runtime features (MVP has no file-upload feature).
4. **Free tier sufficient?** **Yes** — Cloudflare R2 free tier includes **`10 GB` storage/month, `1M` Class A writes, `10M` Class B reads, zero egress**. A compressed ledger `pg_dump` is typically <1–5 MB, so 30–60 daily snapshots fit easily under 500 MB. Verify at <https://developers.cloudflare.com/r2/pricing/>. *(Note: Cloudflare announced a Standard storage rate increase from `$0.015` to `$0.0185/GB-month` effective Jan 1, 2027 for new/reactivated pay-as-you-go accounts beyond the 10 GB free allowance.)*
5. **Expected recurring cost:** **`$0/month`** within 10 GB free tier (requires Cloudflare account; payment method may be requested on signup for overage protection).
6. **Can app run without it?** **Yes** — CSV exports stream directly from FastAPI; backups can alternatively be pulled to the owner's encrypted local drive/external disk (less automated).

### 7.7 Uptime Monitoring & Backup Dead-Man's Switch (e.g., UptimeRobot + Healthchecks.io)
1. **Why needed:** Alerts via email/app push if Render/Vercel/DB goes unreachable, detects broken deploys fast, and (via Healthchecks.io) alerts if the nightly backup **silently fails to run**. Also keeps a Supabase Free DB active if hitting a DB-backed `/health/ready` endpoint periodically.
2. **Feature dependent on it:** Proactive outage alerting & silent-backup-failure detection.
3. **Mandatory vs. Optional:** **Recommended**.
4. **Free tier sufficient?** **Yes** — UptimeRobot Free allows commercial use with 5-minute interval checks (verify monitor count at <https://uptimerobot.com/pricing/>); Healthchecks.io Hobbyist Free includes **`20` checks** (100 log entries/job, <https://healthchecks.io/pricing/>); Better Stack Free includes **`10` monitors/heartbeats**.
5. **Expected recurring cost:** **`$0/month`** on free tiers (paid upgrades e.g. UptimeRobot Solo ~$7–$10/mo, Healthchecks.io Business `$20/mo` or `$16/mo` annual).
6. **Can app run without it?** **Yes** — you would simply discover downtime when an operator opens the app.

---

## 8. Free Tier Pausing / Spin-Down Behavior & Operational Risks

| Platform | Idle / Limit Behavior | Impact on Users | Mitigation |
| :--- | :--- | :--- | :--- |
| **Supabase Free** | Pauses project after **7 days of low activity** (<https://supabase.com/docs/guides/platform/free-project-pausing>). No automated backups. | Complete DB outage until manually restored from Supabase Dashboard (up to ~1 min–few min downtime; paused projects remain restorable for a limited window — historically up to 1 year, verify official docs). | Nightly `pg_dump` backup naturally queries the DB every 24h (preventing 7-day idle pause!). For guaranteed no-pause SLA, upgrade to **Supabase Pro (`$25/mo`)**. |
| **Render Free Web Service** | Spins down after **15 minutes** without inbound HTTP/WS traffic; **~1 minute cold start**. Workspace gets **`750` free instance hours/month** across all Free services. | First collection entry after a 15-min break hangs ~45–60s (may confuse operators or trigger client retry). Keeping 1 service awake 24×7 consumes `744` hrs in a 31-day month — almost 100% of the quota (leaving zero headroom for a second Free service!). | Use **`0.5c-512mb` (`$7/mo`)** for production! For demo/staging only, accept cold starts or configure frontend timeout/loading copy cleanly. |
| **Vercel Hobby** | Non-commercial fair use limit; exceeding quotas pauses feature/team (up to 30 days on certain limits). | Compliance risk if used for live commercial business operations; hard stop if quota hit. | Upgrade to **Vercel Pro (`$20/mo`)** once serving a live commercial business. |

---

## 9. Backup, Restore & Disaster Recovery Plan

### Why Platform Defaults Alone Are Not Enough
- **Supabase Free (`$0`):** **0 automated backups**, **0 PITR**. Accidental `DELETE`, bad migration, or corruption = **permanent loss of borrower ledger records** unless you run your own backups.
- **Supabase Pro (`$25/mo`):** Daily automated backups kept **7 days** (RPO up to 24h). PITR is a paid add-on (reported at `$100/mo` per 7-day retention). Still wise to keep **one independent off-site copy** outside Supabase.

### Recommended Backup Architecture (Zero Extra Monthly Cost)

1. **Daily Encrypted Logical Backup (`pg_dump`) via GitHub Actions** (`schedule: cron '30 20 * * *'` UTC = **02:00 AM IST**, after day's collections settle):
   - Uses PostgreSQL 17 client (`pg_dump --format=custom --no-owner --no-acl "$BACKUP_DATABASE_URL"`), connecting via Supavisor Session Pooler (`:5432`) with `sslmode=require`.
   - Compresses + **asymmetrically encrypts** via [`age`](https://age-encryption.org/) (public key in GitHub Secret `BACKUP_AGE_PUBLIC_KEY`; **private key stored offline by the owner**, never in GitHub or Render!).
   - Uploads encrypted `.dump.age` file + SHA-256 checksum to private **Cloudflare R2** bucket (`s3://finance-ledger-backups/daily/YYYY-MM-DD.dump.age`).
   - Pings **Healthchecks.io** ONLY on exit code `0` (alerts immediately if missed/failed!).
   - **NEVER** commit `.dump`, `.sql`, or `.dump.age` files to the Git repository or store unencrypted financial data in GitHub Actions artifacts!
2. **Pre-Migration Mandatory Backup:** Before running any `alembic upgrade head` against production, trigger the backup workflow manually (`workflow_dispatch`) and confirm the artifact checksum exists in R2.
3. **Retention Policy (GFS):**
   - Daily backups: **14–30 days**
   - Weekly backups (Sundays): **12 weeks**
   - Monthly backups (1st of month): **12–24 months** (financial record keeping)
   - Configure R2 bucket lifecycle rules (or pruning script with a non-delete CI key + separate lifecycle policy so a leaked CI key cannot wipe older backups!).
4. **Isolated Restore Verification Drill (Monthly + Before Go-Live):**
   - Pull latest encrypted `.dump.age` from R2.
   - Decrypt locally using the offline `age` private key.
   - Restore into a **disposable local Docker PostgreSQL 17 container** (`docker run --rm postgres:17`), **NEVER** into production!
   - Run automated SQL integrity comparison against read-only production summary totals:
     - Row counts for `persons`, `loans`, `collection_entries`, `completion_adjustments`, `loan_status_history`, `audit_logs`
     - Exact rupee/paise sums: total principal, total disbursed, total recorded collected (`PAID`), total completion adjustments, remaining balances (zero drift!)
     - Kannada Unicode spot check (NFC names round-trip intact)
     - Latest `collection_date` and `created_at`
   - Record date, backup filename, checksum, row counts, and totals in a private restore-drill log (never commit real borrower PII to public/shared repos).

### Target RPO & RTO

| Setup Tier | Estimated RPO (max data loss) | Estimated RTO (time to restore) | Monthly Cost |
| :--- | :--- | :--- | :--- |
| **Free Tier + Nightly GH Actions `pg_dump` → R2** | Up to **24 hours** (lower if run twice daily, e.g., 14:00 & 02:00 IST) | **~30–60 min** (provision new PG 17 + `pg_restore` + swap `DATABASE_URL`) | **`$0/mo`** |
| **Supabase Pro Daily Backups + Off-site R2** | Up to **24 hours** | **~10–30 min** (one-click dashboard restore) | **`$25/mo`** |
| **Supabase Pro + PITR Add-on + Off-site R2** | **Minutes** (WAL continuous archiving) | **~10–20 min** | **`~$125/mo+`** *(verify)* |

---

## 10. Estimated Monthly Operating Cost Summary

*(USD list prices checked Dec 24, 2026; excludes applicable 18% GST and bank forex fees on India cards. Always verify live pricing before purchasing.)*

| Item | Tier 1: Dev / Demo / Staging | Tier 2: Lean Production (Recommended Start) | Tier 3: Production Commercial + Managed Backups |
| :--- | :--- | :--- | :--- |
| **GitHub** (private repo + Actions backups) | `$0` (within 2,000 Linux min) | `$0` | `$0` |
| **Vercel** (`frontend/`) | `$0` (Hobby — non-commercial only) | `$0` *(only if eligible under Hobby terms)* or **`$20`** (Pro, 1 dev seat) | **`$20`** (Pro, 1 dev seat) |
| **Render** (`backend/`, FastAPI Docker) | `$0` (Free, sleeps 15 min) | **`$7`** (`0.5c-512mb`, always-on) | **`$7`** (`0.5c-512mb`) or `$25` (`1c-2g`) |
| **Supabase PG** (`dudvuoinkdyetcipwknf` / Mumbai) | `$0` (Free, 500 MB, pauses 7d) | `$0` (Free + nightly encrypted `pg_dump` keeping active) | **`$25`** (Pro, 8 GB, no pause, daily backups) |
| **Cloudflare R2** (encrypted backup archive) | `$0` (10 GB free) | `$0` (10 GB free) | `$0` (10 GB free) |
| **Sentry + UptimeRobot + Healthchecks.io** | `$0` (free tiers) | `$0` (free tiers) | `$0` (free tiers; +`$26/mo` if 2+ Sentry users) |
| **Custom Domain** (`.com` / `.in` amortized) | Optional (`$0`) | Optional (`~$0.50–$1/mo`) | `~$0.50–$1/mo` |
| **Resend Email** (if enabled later) | `$0` (not needed) | `$0` (3,000/mo free) | `$0` (3,000/mo free) |
| **Estimated Total** | **`$0 / month`** | **`$7–$28 / month`** *(excl. taxes)* | **`~$53–$71 / month`** *(excl. taxes)* |

*(Reference links to confirm current pricing: [Vercel Pricing](https://vercel.com/pricing) · [Render Pricing](https://render.com/pricing) · [Supabase Pricing](https://supabase.com/pricing) · [Cloudflare R2 Pricing](https://developers.cloudflare.com/r2/pricing/) · [Sentry Pricing](https://sentry.io/pricing/) · [GitHub Actions Billing](https://docs.github.com/billing/managing-billing-for-github-actions/about-billing-for-github-actions))*

---

## 11. Exact Steps Requiring Human Intervention

Because **no Render CLI/MCP is available** in this environment and secrets must **never** pass through chat, the following steps require direct owner action:

1. **Security & Key Rotation (Immediate)**
   - In Supabase Dashboard (`dudvuoinkdyetcipwknf` → `Project Settings → API Keys`), **rotate `SUPABASE_SECRET_KEY`** and any other key previously shared in chat.
   - Verify **RLS** is enabled with no open policies on all `public` tables once migrations apply.
2. **Region Decision (Before First Production Migration)**
   - Decide whether to:
     - **Option A:** Keep `dudvuoinkdyetcipwknf` (`eu-west-1` Ireland) and deploy Render in **`frankfurt`**, **OR**
     - **Option B (Recommended for India):** Create a **new** Supabase project in **`ap-south-1` (Mumbai)** (or `ap-southeast-1` Singapore) and deploy Render in **`singapore`**.
3. **Retrieve Supabase Database Connection Strings Privately**
   - In Supabase Dashboard → click **Connect** (top bar).
   - Copy **Session Pooler** URI (`aws-<INDEX>-<region>.pooler.supabase.com:5432`, user `postgres.<project-ref>`) and **Transaction Pooler** URI (port `6543`, if ever needed).
   - Retrieve (or reset under `Database Settings → Password access`) the **database password** and percent-encode special characters. **Do not paste it in chat.**
   - Turn on **Enforce SSL** in Supabase Database Settings.
4. **Create & Configure Render Backend Service (Human Login Required)**
   - Sign in / create account at <https://dashboard.render.com> and connect GitHub account (`VinayakaK2`).
   - Once the repo ships `render.yaml` and `backend/Dockerfile`, create a Blueprint (or New Web Service → Root Directory `backend/` → Runtime `Docker`).
   - Select Region: **`frankfurt`** (for `eu-west-1` DB) or **`singapore`** (for `ap-south-1`/`ap-southeast-1` DB).
   - Select Plan: `free` (testing only) or **`0.5c-512mb` ($7/mo)** (production).
   - Enter private secrets in Render → **Environment**: `DATABASE_URL` (with `sslmode=require`), `SESSION_SECRET_KEY`, `CSRF_SECRET_KEY`, `CORS_ORIGINS` (placeholder initially, updated in step 5), `APP_ENV=production`, `APP_TIMEZONE=Asia/Kolkata`, `DOCS_ENABLED=false`, plus optional `SENTRY_DSN`.
   - Confirm Health Check Path matches backend (e.g., `/health/ready`).
   - Record the resulting backend URL (`https://<service>.onrender.com`).
5. **Link & Configure Vercel Frontend Project (MCP-Assisted + Human Confirmation)**
   - Confirm whether deploying to Hobby (non-commercial) or Pro (commercial business compliance) under team `team_4yPIR3fcf25qXPs2tqkSn2wY`.
   - Create Vercel project pointing to `VinayakaK2/Finance`, Root Directory `frontend/`, Framework Preset `Next.js`.
   - Set Vercel Environment Variables: `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_API_BASE_URL=/api/v1` (if using proxy), `BACKEND_INTERNAL_URL=https://<service>.onrender.com` (server-only!), `NEXT_PUBLIC_DEFAULT_TIMEZONE=Asia/Kolkata`, `NEXT_PUBLIC_LOCALE=en-IN`.
   - Copy the final Vercel production URL and **paste it back into Render's `CORS_ORIGINS` & `FRONTEND_BASE_URL`**, then redeploy Render.
6. **Seed Initial Owner Account (One-Time, CLI)**
   - Run the backend's one-time Owner bootstrap CLI locally against the production Session Pooler URL (or temporarily set `BOOTSTRAP_OWNER_*` and remove immediately after creation). Never hardcode default passwords in code or migrations.
7. **Set Up Automated Off-Site Backups**
   - Create a private Cloudflare R2 bucket (e.g., `finance-ledger-backups`) + scoped API token.
   - Generate an `age` keypair locally (`age-keygen -o backup-key.txt`). Save the **private key offline** (password manager / encrypted USB) and add **only the public key** to GitHub Actions Secrets along with `BACKUP_DATABASE_URL`, `BACKUP_STORAGE_*`, and `HEALTHCHECK_PING_URL`.
   - Trigger the backup workflow once manually and verify an isolated restore into local Docker PostgreSQL 17.
8. **Optional Custom Domain & Monitoring**
   - Purchase domain (Cloudflare Registrar for `.com`, or Hostinger/BigRock for `.in`), configure DNS records (`app.` → Vercel, `api.` → Render), update `CORS_ORIGINS` / cookie settings / `NEXT_PUBLIC_APP_URL`.
   - Configure UptimeRobot / Better Stack monitor on `/health/ready` and Sentry project DSNs if desired.

---

## 12. Pre-Go-Live Readiness Checklist

- [ ] Root `.gitignore` exists and ignores `.env*` (except `.env.example`), `*.sql`, `*.dump`, `*.age`
- [ ] Exposed `SUPABASE_SECRET_KEY` rotated in Supabase Dashboard
- [ ] Region mismatch addressed (Render `frankfurt` ↔ `eu-west-1` OR migrated to `ap-south-1` + `singapore`)
- [ ] Supabase SSL enforcement ON + `DATABASE_URL` uses Supavisor IPv4 pooler + `sslmode=require`
- [ ] RLS enabled on all `public` tables with zero `anon`/`authenticated` policies
- [ ] `CORS_ORIGINS` contains exact frontend URL(s) only (no `*`)
- [ ] `SESSION_COOKIE_SECURE=true`, `HttpOnly`, and same-origin proxy (or shared root domain) verified in browser DevTools
- [ ] First Owner user seeded cleanly; `BOOTSTRAP_OWNER_PASSWORD` removed from runtime env
- [ ] `DOCS_ENABLED=false` and stack traces hidden in production error responses
- [ ] First automated encrypted `pg_dump` ran, uploaded to R2, decrypted offline, and restored cleanly into disposable PG 17 container with matching row counts and rupee totals
- [ ] Monitoring/alerting active (Healthchecks.io backup ping + uptime check + Sentry if enabled)
