# System Design — Finance Ledger & Daily Collection Management System

> **Status:** Stage B Design Proposal (Pending Human/Architect Approval)  
> **Architecture Style:** Modular Monolith  
> **Deployment Topology:** Next.js (`Vercel`) → FastAPI (`Render`) → Supabase PostgreSQL `17.12` (`eu-west-1`)  
> **Last Updated:** 2026-12-24  

---

## 1. System Overview & Architectural Goals

This system digitizes an informal, trust-based private daily-collection lending business where:
- Borrowers are recorded in **Kannada** (with optional extra identification name), because the business owner reads Kannada.
- The operator records nightly collections quickly across active loans using minimal interaction (prefilled default amounts, `Paid` default, toggle `Not Paid`, `+` increment or custom amount, confirmation popup).
- Real money accuracy, non-destructive audit history, partial-failure resilience, and clear separation between **recorded cash collections** and **completion adjustments** are non-negotiable.

### Design Priorities
1. **Simplicity & Maintainability:** Modular monolith — **no** microservices, Redis, Kafka, Kubernetes, message queues, or dedicated analytics warehouse.
2. **Authoritative Backend:** Browser never touches PostgreSQL or Supabase directly; all validation, financial math, permissions, and audit logging happen in FastAPI + PostgreSQL.
3. **Financial Correctness:** Exact `NUMERIC(14,2)` + Python `Decimal` (`ROUND_HALF_UP`) + fixed 2-decimal JSON strings. Never float!
4. **Operational Resilience:** Independent per-row daily collection commits, idempotency keys, row-level locking, and non-destructive audited corrections.

---

## 2. Deployment & Runtime Topology

```mermaid
flowchart LR
    User["User Browser\n(Laptop / Mobile, India IST)"]
    Vercel["Vercel\nNext.js App Router\n(Frontend + /api/v1 Same-Origin Proxy)"]
    Render["Render Web Service\nPython 3.12 + FastAPI\n(Region: Frankfurt / eu-central)"]
    Supavisor["Supabase Supavisor Pooler\n(aws-0-eu-west-1.pooler.supabase.com)\nIPv4 compatible · SSL required"]
    PG[("Supabase PostgreSQL 17.12\n(eu-west-1, RLS locked down)")]

    User -->|"HTTPS (Same-Origin Cookie)"| Vercel
    Vercel -->|"HTTPS /api/v1/* proxy\n(+ X-Request-ID, Host/Cookie forwarding)"| Render
    Render -->|"Session Pooler :5432 or Tx Pooler :6543\n(SQLAlchemy + psycopg3)"| Supavisor
    Supavisor --> PG
```

### Latency & Regional Considerations
- Target Supabase DB is in **`eu-west-1` (Ireland)**.
- Users operate from **India (`Asia/Kolkata`)**.
- **Recommended Render Region:** **`Frankfurt` (`eu-central`)** to keep Backend ↔ Database round-trip latency low (~20–35 ms), avoiding compounding multiple DB round-trips per API request across continents.
- **Future optimization:** Moving Supabase to `ap-south-1` (Mumbai) + Render `Singapore` can cut user-perceived latency further if needed later.
- **Cold-start awareness:** Render Free tier spins down after idle periods (30–60s cold start). For smooth nightly collections, either upgrade Render to Starter (always-on) or expect the first request to wake the server cleanly with a friendly UI state (see `docs/deployment/infrastructure-requirements.md`).

---

## 3. Modular Monolith Module Boundaries

All backend code lives in one deployable FastAPI service, organized into strongly bounded domain modules under `backend/app/modules/`. Modules expose **service functions and Pydantic DTOs**; cross-module calls go through service interfaces, never ad-hoc raw SQL reaching across internal tables.

| Module | Primary Responsibility | Owned Tables | Key Cross-Module Dependencies |
|---|---|---|---|
| `auth` | Login, logout, password hashing (Argon2id), session cookie management, CSRF origin verification, user management (Owner-only), rate/lockout tracking | `users`, `sessions` | `audit` |
| `settings` | Singleton business rules (default deduction %, default daily %, rounding mode, policy flags, Kannada input default) | `business_settings` | `auth`, `audit` |
| `persons` | Inline borrower creation, NFC Unicode normalization, duplicate-safe Kannada + extra-name + alias search, borrower loan summary | `persons` | `auth`, `audit` |
| `calculations` | **Pure deterministic financial math engine** (zero DB/HTTP imports!): upfront deduction, disbursed amount, default daily installment, remaining balance, completion %, reconciliation gap, rounding | *(none — pure Python `Decimal`)* | *(none — leaf domain module)* |
| `loans` | First loan (inline person + loan), repeat loan (`+` existing person), All Loans table query, Loan Detail view, guarded loan edits | `loans`, `loan_status_history` | `persons`, `calculations`, `settings`, `audit` |
| `collections` | Daily Collection active-loan sheet query, independent per-row entry recording (`DAILY` / `BACKDATED`), idempotency handling, audited supersede corrections | `collection_entries` | `loans`, `calculations`, `settings`, `audit`, `idempotency` |
| `closures` | Loan completion preview, explicit confirmation + separate `Completion Adjustment` creation (NO fake entries/interest), optional policy-gated reopen | `completion_adjustments` | `loans`, `collections` (read totals), `calculations`, `settings`, `audit`, `idempotency` |
| `ledger` | Unified chronological transaction feed combining active/superseded collections and completion adjustments with keyset/offset filters | *(read-only query projection)* | `loans`, `persons`, `collection_entries`, `completion_adjustments` |
| `reports` | Dashboard single-SQL aggregate (NO Today's Collection!), Date-wise, Monthly, Active Outstanding, Completed Loans, Not Paid, Loan-wise, Reconciliation reports + CSV export (formula-injection sanitized) | *(read-only query projections)* | `loans`, `persons`, `collection_entries`, `completion_adjustments` |
| `audit` | Append-only audit log writer (inside caller's transaction so audit never drifts from mutation!) + Owner-only audit viewer | `audit_logs` | `auth` (actor context) |
| `idempotency` | Shared idempotency claim/replay/conflict engine for mutating endpoints | `idempotency_keys` | *(shared platform helper)* |

> **Critical rule on `audit`:** Audit rows are inserted **within the same database transaction** as the domain mutation they describe. If the business write rolls back, its audit row rolls back; if it commits, its audit row is guaranteed to exist.

---

## 4. Authentication & Session Design Comparison

Because Vercel (`*.vercel.app`) and Render (`*.onrender.com`) are different registrable domains, **cross-site cookie behavior directly dictates auth architecture**.

### Comparison: Option A (FastAPI DB-Backed Sessions) vs Option B (Supabase Auth JWT)

| Dimension | Option A: FastAPI DB-Backed Opaque Session Cookies (**RECOMMENDED**) | Option B: Supabase Auth (GoTrue JWT) |
|---|---|---|
| **Browser → Supabase Isolation** | **100% isolated.** Browser never receives Supabase URL or keys. | Weakens isolation: browser talks to Supabase Auth directly (or backend proxies GoTrue). |
| **Revocation & Lockout** | **Instant** — setting `sessions.revoked_at = now()` invalidates cookie on next request. | Access JWT remains valid until expiry unless paired with a DB deny-list anyway. |
| **Identity & Backup Portability** | Single `public.users` table backed up/restored cleanly with `pg_dump` in any PG 17 container. | Splits identity across Supabase-managed `auth.users` and `public.users`. |
| **Local / CI Testing** | Works natively against vanilla Docker PostgreSQL 17 with zero mocking. | Requires Supabase Auth emulator/mock or live test project. |
| **Role Control (`OWNER` / `OPERATOR`)** | Direct single-query lookup via `sessions JOIN users`. | Requires syncing claims/metadata or extra lookup in `public.users`. |
| **Email / MFA / Self-Service Reset** | Not built-in (admin/owner creates accounts and resets passwords; fits 2-person private business cleanly). | Built-in managed email flows, magic link, MFA. |
| **Maintenance Responsibility** | Team owns Argon2id hashing, login throttling, CSRF checks, cookie headers. | Offloaded to Supabase Auth service. |

### Recommendation for Approval: **Option A — FastAPI DB-Backed Opaque Session Cookies**
- **Cookie attributes:** `HttpOnly`, `Secure` (in HTTPS/prod), `SameSite=Lax`, `Path=/`, name `__Host-fl_session` (in prod HTTPS, guarantees domain-locked host-only cookie with no subdomain leakage; `fl_session` in local HTTP dev).
- **Token storage:** 32 bytes from `secrets.token_urlsafe(32)`; **only SHA-256 hex digest** stored in `sessions.token_hash`.
- **Password hashing:** `argon2-cffi` (Argon2id with OWASP-recommended parameters).
- **Session lifecycle:** 24-hour sliding idle timeout (`idle_expires_at`), 14-day absolute cap (`expires_at`), throttled `last_seen_at` updates (at most once every 5 minutes), instant revocation on logout/password reset/deactivation.
- **Session fixation prevention:** Always mint a brand-new session token on successful login (and revoke any prior cookie token).
- **Cross-site cookie solution (MANDATORY for Vercel + Render):**
  - **Preferred MVP setup:** Configure **Next.js App Router same-origin API proxy** (`/api/v1/[...path]/route.ts` or carefully verified `next.config` rewrites) forwarding requests server-side from `https://<frontend>.vercel.app/api/v1/*` to `https://<backend>.onrender.com/api/v1/*`.
    - Makes session cookies strictly **first-party** (`SameSite=Lax` works on Safari/iOS/Chrome!).
    - Eliminates cross-origin CORS preflight round-trips.
    - Keeps Render backend URL out of client bundle if desired.
    - Forwards `Set-Cookie`, `X-Request-ID`, `Idempotency-Key`, and client IP safely (stripping spoofable hop-by-hop headers!).
  - **Alternative when custom domain is attached:** Same-site subdomains (`app.<domain>` → Vercel, `api.<domain>` → Render) with strict `CORS_ALLOWED_ORIGINS` allowlist.
  - **Avoid `SameSite=None; Secure`:** Increasingly blocked by Safari ITP and mobile privacy controls.
- **CSRF Protection (defense-in-depth):**
  1. `SameSite=Lax` cookie via same-origin proxy.
  2. Strict `Origin` / `Referer` header verification on all mutating methods (`POST`, `PUT`, `PATCH`, `DELETE`).
  3. Require custom non-simple header `X-Requested-With: FinanceLedger` (or JSON `Content-Type: application/json`) on mutating endpoints so cross-origin HTML forms cannot trigger state changes.
- **Brute-force protection:** Per-username lockout (`failed_login_attempts`, exponential delay / 15-min lockout after 5 failures) + in-memory/per-IP basic rate limiting (note: single Render instance MVP; if horizontally scaled later, add gateway-level rate limit via Cloudflare/Vercel WAF).
- **Initial owner bootstrap:** One-time CLI management command (`python -m app.cli create-owner`) reading password from env/stdin interactively — **never** hardcoded seed passwords in code or migrations!

> **Pending Owner Approval:** Option A vs Option B is documented in `docs/decisions/decision-ledger.md` and `docs/business/open-questions.md` for explicit confirmation before Phase 1 coding.

---

## 5. Authorization (Provisional RBAC Matrix)

| Capability | `OWNER` | `OPERATOR` *(Provisional — Confirm!)* |
|---|---|---|
| View Dashboard, All Loans, Loan Detail, Ledger, Reports | Yes | Yes |
| Export CSV Reports | Yes | Yes |
| Create Loan (inline new person or `+` existing person) | Yes | Yes |
| Record Daily Collection / Backdated Collection | Yes | Yes |
| Audited Correction of Past Collection Entry | Yes | Provisional: Yes with mandatory reason (or Owner-only — confirm!) |
| Mark Loan Completed & Reconcile | Yes | Provisional: Owner-only (or allowed with confirmation — confirm!) |
| Reopen Completed Loan *(if policy enabled)* | Yes | **No** (Owner-only) |
| Edit Business Settings | Yes | **No** (Owner-only) |
| Manage Users / Reset Passwords / View Audit Logs | Yes | **No** (Owner-only) |

Every protected endpoint resolves `current_user` from the session cookie and checks role via a FastAPI dependency (`require_role("OWNER")`). Missing/expired cookie → `401 Unauthorized`; insufficient role → `403 Forbidden`.

---

## 6. Timezone Design (`Asia/Kolkata` / IST)

India does **not** observe Daylight Saving Time (`UTC+05:30` year-round), making IST deterministic and clean.

- **Server / DB Clock:** Always UTC (`TIMESTAMPTZ`, `datetime.now(timezone.utc)`).
- **Business Date Helper (Single Source of Truth in `backend/app/core/clock.py`):**
  ```python
  from datetime import date, datetime
  from zoneinfo import ZoneInfo

  IST = ZoneInfo("Asia/Kolkata")

  def today_ist(now_utc: datetime | None = None) -> date:
      ref = now_utc or datetime.now(timezone.utc)
      return ref.astimezone(IST).date()
  ```
- **API Behavior:**
  - `GET /api/v1/collections/daily` returns `business_date: "YYYY-MM-DD"` (defaulting to `today_ist()`).
  - Normal Daily Collection requests **do not require** the user to type a date; client sends the `business_date` loaded on the sheet (plus server validates against `today_ist()`!).
  - **IST Midnight Rollover Safeguard:** If the operator opens the Daily Collection page at 11:55 PM IST (`2026-12-24`) and hits Confirm at 12:03 AM IST (`2026-12-25`), the submitted `collection_date` is `"2026-12-24"` (explicitly shown in the confirmation modal!), so the server records `"2026-12-24"` (`is_backdated = true` relative to 12:03 AM UTC+5:30 write time, `entry_source = 'DAILY'` only if explicitly allowed within the grace window or clearly flagged as `is_backdated = true` with `created_at` = UTC timestamp of 12:03 AM IST!). This prevents silently shifting late-night collections onto the next day.
- **Database Dates:** `loan_date`, `collection_date`, `closure_date` are pure PostgreSQL `DATE` values — never converted through browser local timezone (`new Date("2026-12-24")` JS UTC-shift bug avoided by treating dates as `"YYYY-MM-DD"` strings in TypeScript!).
- **Runtime Requirement:** Ensure `tzdata` package is installed in `backend` Docker image (`python:3.12-slim` does not always ship `/usr/share/zoneinfo`!).

---

## 7. Idempotency & Partial-Failure Reliability

- **Client-generated `Idempotency-Key` header** (UUIDv4/v7) is sent on every mutating action:
  - Daily Collection rows: Each row gets its **own** stable `idempotency_key` generated when the confirmation modal opens (persisted in React state / `sessionStorage` keyed to `(loan_id, collection_date)` until row succeeds!).
  - If a network timeout happens or user retries a failed row, the **same** `idempotency_key` is re-sent.
  - On HTTP `200`/`201` (or `409 ALREADY_RECORDED_FOR_DATE` from another device), the row is marked permanently saved for that date.
- **Double-click prevention:** Submit button disables immediately on click; modal Confirm button enters in-flight state while dispatching. Backend `idempotency_keys` + DB partial unique index enforce safety even if frontend guards are bypassed.
- **Independent per-row dispatch (NOT atomic batch):**
  - Client dispatches rows with **bounded concurrency (default: 4 parallel requests)** to `POST /api/v1/collections/entries`.
  - FastAPI processes each request in its own isolated DB transaction (no shared lock, no batch rollback).
  - If Row 7 fails (e.g., transient 500, network blip, loan completed on another device), Rows 1–6 and 8–25 **commit and stay saved**. Row 7 shows exact error + **Retry** button (or **Retry All Failed**).
  - Server-side `409` on duplicate `(loan_id, collection_date)` returns existing active record metadata so the UI transitions the row to `Already Recorded` rather than showing a false failure!
- **Browser refresh mid-submit:** Re-loading Daily Collection calls `GET /api/v1/collections/daily?date=YYYY-MM-DD`, which immediately reflects every row already committed in PostgreSQL as `Recorded` (disabled from accidental re-entry, showing amount/status and a link to edit via Audited Correction if needed!).

---

## 8. Error Handling Contract

Consistent structured JSON error envelope across all FastAPI routes (never raw tracebacks or SQL strings):

```json
{
  "error": {
    "code": "ALREADY_RECORDED_FOR_DATE",
    "message": "A collection entry already exists for this loan on 2026-12-24.",
    "details": {
      "loan_id": 42,
      "collection_date": "2026-12-24",
      "existing_entry_id": 1088
    },
    "request_id": "req_01J..."
  }
}
```

### Standard Error Codes & HTTP Mapping

| HTTP Status | Error Code | Trigger |
|---|---|---|
| `400` | `BAD_REQUEST` / `INVALID_DECIMAL` | Malformed JSON, float money value rejected, missing `Idempotency-Key` |
| `401` | `UNAUTHENTICATED` / `SESSION_EXPIRED` | Missing, invalid, idle-expired, or revoked cookie |
| `403` | `FORBIDDEN` / `CSRF_REJECTED` | Role check failure or invalid `Origin` |
| `404` | `NOT_FOUND` | Missing person/loan/entry |
| `409` | `ALREADY_RECORDED_FOR_DATE` | Partial unique index conflict on `(loan_id, collection_date)` |
| `409` | `LOAN_ALREADY_COMPLETED` | Collection/edit/completion attempted on completed loan |
| `409` | `VERSION_CONFLICT` | Optimistic lock mismatch (`expected_version != current version`) |
| `409` | `STALE_RECONCILIATION_SNAPSHOT` | Completion preview `recorded_collected` no longer matches DB |
| `409` | `IDEMPOTENCY_KEY_REUSED` / `IDEMPOTENCY_IN_PROGRESS` | Same key with different payload or concurrent in-flight request |
| `422` | `VALIDATION_ERROR` / `OVERPAYMENT_NOT_ALLOWED` / `INVALID_COLLECTION_DATE` | Business/Pydantic validation failure |
| `429` | `RATE_LIMITED` / `ACCOUNT_LOCKED` | Login throttling / brute-force lockout |
| `500` | `INTERNAL_ERROR` | Unhandled server error (logged with `request_id`; generic message returned!) |

- Map SQLAlchemy `IntegrityError` by PostgreSQL constraint name (e.g., `uq_collection_entries_active_loan_date` → `409 ALREADY_RECORDED_FOR_DATE`) cleanly — never leak table/constraint internals to clients.

---

## 9. Security Controls Summary

1. **Transport & Headers:** HTTPS only; security headers on both Next.js and FastAPI (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Content-Security-Policy` tailored for Next.js + Google Fonts / self-hosted `Noto Sans Kannada`).
2. **CORS:** Strict origin allowlist (`CORS_ALLOWED_ORIGINS`), `allow_credentials=True`, explicit allowed methods and headers — never `*`! (Minimized when using same-origin Vercel proxy.)
3. **Input Validation & SQL Safety:** 100% parameterized SQLAlchemy queries; strict Pydantic v2 models (`extra="forbid"`, length caps, `Decimal` money parsing). Zero string-concatenated SQL.
4. **CSV Formula Injection Protection:** Exported CSV cells beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'` (single quote) before RFC 4180 quoting (`Content-Type: text/csv; charset=utf-8` with UTF-8 BOM `\ufeff` so Microsoft Excel opens Kannada Unicode cleanly!).
5. **Secrets Hygiene:** Environment variables only (Render / Vercel dashboards, local untracked `.env`). Never commit `.env`, API keys, or DB URLs; never log `Authorization`, `Cookie`, `password`, or `DATABASE_URL`.
6. **Supabase Data API Lockdown:** RLS enabled on every `public` table with zero `anon`/`authenticated` policies + `REVOKE ALL` (see `docs/database/database-schema.md` §6).

---

## 10. Observability & Health Checks

- **Structured JSON Logging (stdout):** Every request emits one JSON log line with `timestamp`, `level`, `request_id`, `method`, `path`, `status_code`, `duration_ms`, `actor_user_id` (nullable), `error_code` (nullable). No PII/secrets/passwords/full request bodies logged.
- **Correlation IDs:** FastAPI middleware reads inbound `X-Request-ID` (validated length/charset) or generates a new UUID; echoes `X-Request-ID` on every response and stores it in `audit_logs.request_id`.
- **Health Endpoints (unauthenticated, zero sensitive metadata):**
  - `GET /health/live` → `200 {"status": "ok"}` (process liveness — Render health check; no DB dependency so DB blip doesn't cause crash-restart loops).
  - `GET /health/ready` → runs `SELECT 1` with short timeout (2s); returns `200 {"status": "ready"}` or `503 {"status": "degraded"}` (for uptime monitoring & deploy smoke checks; **never** returns DB host, version, or credentials).
- **Optional external monitoring:** Sentry (Free tier) for unhandled backend/frontend exceptions with PII scrubbing enabled. Not mandatory to run MVP.
- **Financial invariant check:** Optional Owner-only endpoint or CLI script (`python -m app.cli verify-invariants`) asserting `recorded_collections + completion_adjustments + active_outstanding == total_repayment_target` and zero dangling `is_active = false AND superseded_by_id IS NULL` rows.
