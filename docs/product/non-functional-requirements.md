# Non-Functional Requirements (NFR)

**Product:** Finance Ledger & Daily Collection Management System  
**Version:** 1.0 (Draft)  
**Last Updated:** 2026-12-24  

Every NFR carries an ID traceable to testing gates in `docs/testing/testing-strategy.md` and architectural designs in `docs/architecture/`.

---

## 1. Financial Precision & Integrity (`NFR-FIN`)

| ID | Requirement | Verification |
|---|---|---|
| **NFR-FIN-01** | **Zero Floating-Point Math:** Monetary amounts shall NEVER be stored, serialized as floats, or computed using IEEE-754 binary floating-point in PostgreSQL, Python, or authoritative TypeScript logic. Backend uses Python `Decimal` / exact integers; DB uses `NUMERIC(14,2)` or `BIGINT` paise (single canonical choice documented in `docs/database/database-schema.md`). | Static code check + unit tests (e.g., `0.1 + 0.2` class rounding checks, odd loan splits like ₹10,001). |
| **NFR-FIN-02** | **Server-Authoritative Ledger:** All balances, deductions, disbursements, percentages, completion adjustments, and dashboard aggregates are computed strictly on the FastAPI backend from persisted records. Frontend previews are non-authoritative. | API tests sending tampered client totals confirm server ignores them and computes authoritative amounts. |
| **NFR-FIN-03** | **Database-Level Invariants:** Critical invariants are enforced via PostgreSQL `CHECK` constraints, `NOT NULL`, `FOREIGN KEY ... ON DELETE RESTRICT`, and partial unique indexes—not application `if`-checks alone. | PostgreSQL 17 integration tests attempting direct constraint violations. |
| **NFR-FIN-04** | **No Double Counting / No Silent Loss:** Cash collections and completion adjustments live in separate tables/columns; aggregate SQL queries must avoid fan-out joins that multiply totals across multiple loans or entries. | Integration test verifying multi-loan borrower + adjustment sums equal hand-computed totals. |

---

## 2. Security & Privacy (`NFR-SEC`)

| ID | Requirement | Verification |
|---|---|---|
| **NFR-SEC-01** | **No Direct Browser DB Access:** The Next.js browser bundle shall NEVER contain `DATABASE_URL`, `SUPABASE_SECRET_KEY`, service-role keys, or Supabase PostgREST queries. All traffic flows `Browser → FastAPI → Supabase PG`. | Build bundle scan + code review + network inspection. |
| **NFR-SEC-02** | **Supabase RLS Lockdown:** Enable Row-Level Security (RLS) on all `public` schema tables with no permissive `anon`/`authenticated` policies so accidental PostgREST exposure cannot leak or modify financial records. | Supabase security check / SQL verification after migrations. |
| **NFR-SEC-03** | **Transport & CORS Security:** Production traffic enforces HTTPS only. FastAPI CORS allows only explicitly configured frontend origin(s) (never `*` with credentials). Set standard security headers (`X-Content-Type-Options`, `X-Frame-Options`/`frame-ancestors`, strict `Referrer-Policy`, sensible CSP). | Security header & CORS preflight integration test. |
| **NFR-SEC-04** | **Credential & Secret Hygiene:** Zero secrets committed to Git, docs, logs, or client responses. Passwords hashed with Argon2id or bcrypt (appropriate work factor). Session tokens/cookies use `HttpOnly`, `Secure` (prod), `SameSite` flags with CSRF protection if cookie-based. | Secret scan (`gitleaks`/rg) + auth security test suite. |
| **NFR-SEC-05** | **Input Validation & Safe Errors:** All inputs validated via Pydantic schemas (reject negatives, NaN, oversized payloads, SQL injection payloads, invalid dates). Errors return safe structured JSON without raw SQL, tracebacks, or internal secrets. | API fuzz/negative-input security tests (E2E-11). |
| **NFR-SEC-06** | **CSV Formula Injection Protection:** Exported CSV text fields beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` are escaped/prefixed (`'`) to neutralize spreadsheet formula execution. | Unit test + E2E CSV download verification. |
| **NFR-SEC-07** | **Secret Rotation Reminder:** The previously shared Supabase key must be rotated before production launch; production DB credentials are entered privately only in Render/local `.env`. | Pre-launch security checklist gate. |
| **NFR-SEC-08** | **Basic Abuse Protection:** Apply sensible rate limiting on login endpoints (e.g., throttling repeated failed logins) to deter credential stuffing without disrupting legitimate operator usage. | Security verification test. |

---

## 3. Auditability & Data Provenance (`NFR-AUD`)

| ID | Requirement | Verification |
|---|---|---|
| **NFR-AUD-01** | **Immutable Financial Trail:** No silent deletes or in-place destructive overwrites on `collection_entries`, `completion_adjustments`, `loan_status_history`, or `audit_logs`. Corrections use the supersede pattern linking old and new rows. | DB constraint & integration test confirming superseded row preserved. |
| **NFR-AUD-02** | **Complete Attribution:** Every create, correction, completion, settings change, and (if enabled) reopen logs actor (`user_id`), UTC timestamp (`created_at`), action type, entity ID, old/new values JSON snapshot, and mandatory reason where required. | Audit log assertions in integration tests. |
| **NFR-AUD-03** | **Clear Cash vs Adjustment Separation:** Every screen, ledger row, and report maintains exact provenance between recorded daily/backdated cash (`collection_entries`) and unrecorded closure reconciliation (`completion_adjustments`). | E2E-07 reconciliation checks across UI + API + DB. |

---

## 4. Reliability, Idempotency & Partial Failure Handling (`NFR-REL`)

| ID | Requirement | Verification |
|---|---|---|
| **NFR-REL-01** | **Independent Row Persistence:** Daily Collection submits each row in its own DB transaction. A failure on row `k` must NEVER roll back already-committed rows `1..k-1` or block rows `k+1..n`. | E2E-09 partial failure simulation. |
| **NFR-REL-02** | **Idempotent Mutations:** Collection writes (and optionally loan completion/creation retries) accept a unique `idempotency_key` so retries, double-clicks, or network drops cannot create duplicate financial rows. | E2E-08 duplicate request & double-click tests. |
| **NFR-REL-03** | **Fail-Closed UI Feedback:** The UI never displays `Saved` until the backend returns a committed `2xx` confirmation. Failed rows remain visibly flagged with retry action and preserve user-edited draft values. | Playwright network-abort test. |
| **NFR-REL-04** | **Cold-Start Resilience:** Graceful handling of Render Free/Starter wake-up latency (appropriate request timeouts, clear loading messages, idempotent retry affordance) and Supabase connection recovery. | UX review + simulated slow-network test. |

---

## 5. Concurrency & Consistency (`NFR-CON`)

| ID | Requirement | Verification |
|---|---|---|
| **NFR-CON-01** | **Row-Level Locking:** Mutations affecting a loan's balance or status (collections, backdated entries, audited corrections, loan completion) acquire `SELECT ... FOR UPDATE` on the parent `loans` row inside the transaction before checking remaining balance or status. | E2E-10 parallel request race tests. |
| **NFR-CON-02** | **Optimistic Concurrency Guard (Where Applicable):** Loan edit / completion modals include version or expected-state checks so two operators on separate devices cannot silently overwrite each other's changes. | Concurrent API conflict test (`409 Conflict`). |
| **NFR-CON-03** | **Partial Unique Index Safety:** Unique active entry per `(loan_id, collection_date)` is enforced directly in PostgreSQL (`WHERE is_active = true`), preventing race conditions even under simultaneous inserts. | Parallel duplicate POST test returning one `201` and one `409`/idempotent response. |

---

## 6. Timezone & Localization (`NFR-TZ` & `NFR-I18N`)

| ID | Requirement | Verification |
|---|---|---|
| **NFR-TZ-01** | **Canonical Business Timezone (`Asia/Kolkata` / IST, UTC+05:30):** "Today's date" for Daily Collection, default Loan Date, and backdated validation (`<= today_ist`) is ALWAYS evaluated in `Asia/Kolkata` on the backend via Python `zoneinfo`—never trusting browser clock or UTC server date. | Unit test around `23:55 IST` (`18:25 UTC`) and `00:05 IST` (`18:35 UTC`). |
| **NFR-TZ-02** | **Strict Storage Separation:** Business dates use SQL `DATE` (`YYYY-MM-DD`). Write/audit timestamps use SQL `TIMESTAMPTZ` (UTC) and format to IST (`DD MMM YYYY, hh:mm A IST`) in UI/reports. | DB inspection + IST rollover integration test. |
| **NFR-I18N-01** | **Kannada Unicode Fidelity:** Full UTF-8 end-to-end (Next.js → JSON → FastAPI → PostgreSQL `UTF8` → CSV UTF-8 w/ BOM). All Kannada text undergoes Unicode NFC normalization server-side prior to save/search. | Round-trip tests with complex Kannada conjuncts (`ಕ್ಷ`, `ಜ್ಞ`, `ರ್`, ottaksharas, zero-width non-joiners). |
| **NFR-I18N-02** | **Typography:** Load `Noto Sans Kannada` + `Inter` reliably (e.g., via `next/font/google` self-hosted fallback) with `tabular-nums` for rupee columns. Verify zero clipped ascenders/descenders or tofu boxes. | Visual check in Chrome/Playwright across desktop & mobile viewports. |
| **NFR-I18N-03** | **Offline Transliteration:** Built-in English → Kannada phonetic typing works client-side with zero external network dependency and respects IME `isComposing`. | Offline/blocked-network Playwright test typing `ramesh` → `ರಮೇಶ್`. |
| **NFR-I18N-04** | **Indian Number Formatting:** Format currency as `en-IN` grouping (`₹1,00,000`, `₹12,34,567`) consistently across UI. | Unit test on formatting helper (`0`, `500`, `50000`, `100000`, `1250000`). |

---

## 7. Performance & Scalability (`NFR-PERF`)

| ID | Requirement | Target / Constraint |
|---|---|---|
| **NFR-PERF-01** | **Query Efficiency (EU-West-1 DB ↔ India Users):** Avoid N+1 queries on Dashboard, Daily Collection, All Loans, Ledger, and Reports. Use single/bounded SQL aggregate queries. | SQLAlchemy query count assertions in integration tests. |
| **NFR-PERF-02** | **Pagination:** All Loans, Ledger, Reports (preview), and Payment History support server-side pagination (default 25 rows, max 100 per page). Daily Collection loads all active loans cleanly (hundreds of rows supported smoothly; note pagination/search if active loans ever exceed ~500). | Integration test with seeded multi-loan dataset. |
| **NFR-PERF-03** | **Interactive Responsiveness:** Excluding initial Render cold-start wake-up, warm interactive UI actions (editing amounts, toggling `Not Paid`, transliteration suggestions) feel instantaneous (`< 50 ms` local input latency); typical warm API reads target `< 500–800 ms` across EU-region DB. | Manual/Playwright timing check post-deployment. |
| **NFR-PERF-04** | **Concurrency Capacity:** Comfortably handle concurrent usage by Owner + Operator (2–10 simultaneous users) with SQLAlchemy pooling configured properly for Supabase Transaction/Session Pooler (`aws-0-eu-west-1.pooler.supabase.com`). | Load sanity check during QA. |

---

## 8. Accessibility & Usability (`NFR-A11Y`)

| ID | Requirement |
|---|---|
| **NFR-A11Y-01** | **WCAG 2.1 AA Baseline:** Text and status badge contrast ≥ 4.5:1 (≥ 3:1 for large text/UI controls); focus-visible rings on every interactive element; semantic HTML (`<table>`, `<thead>`, `<th>`, `<label>`, `<dialog>`). |
| **NFR-A11Y-02** | **Keyboard Operability:** Complete Daily Collection workflow, Confirmation Modal, `+ New Loan` modal, Kannada transliteration suggestion picker, and Completion Modal operable via keyboard (`Tab`, `Shift+Tab`, `Enter`, `Escape`, Arrow keys, `Space`). |
| **NFR-A11Y-03** | **Status Beyond Color:** Paid / Not Paid / Saved / Failed / Backdated / Completed statuses always include explicit text labels (never color dots alone). |
| **NFR-A11Y-04** | **Touch Targets & Mobile Layout:** Minimum comfortable tap targets on mobile (≥ 40–44px for `+`, `Not Paid`, `Retry`, submit controls) with clean horizontal scroll or sticky borrower column—no card bloat. |
| **NFR-A11Y-05** | **Clear Non-Technical Copy:** Error messages and confirmation modals use plain language matching the operator's mental model (e.g., `"₹500 entered exceeds remaining ₹300"` instead of raw HTTP codes). |

---

## 9. Backups, Recovery & Maintainability (`NFR-OPS`)

| ID | Requirement | Target |
|---|---|---|
| **NFR-OPS-01** | **Verifiable Backups:** Documented `pg_dump` backup script + isolated restore test verifying exact table row counts and rupee-sum checksums (`loans`, `collection_entries`, `completion_adjustments`). Note Supabase Free tier limitations and 7-day inactivity pause risk in `docs/deployment/infrastructure-requirements.md`. | E2E-12 backup & restore drill before production go-live. |
| **NFR-OPS-02** | **RPO / RTO Target (Initial Small-Scale):** Daily backup snapshot target (RPO ≤ 24h once automated cron backup is configured; manual export available immediately via Reports + `pg_dump` script). Restore RTO ≤ 1 hour on fresh Postgres 17 instance. | Operational runbook validation. |
| **NFR-OPS-03** | **Observability & Health Checks:** FastAPI exposes `/health` (liveness) and `/health/ready` (DB connectivity check without leaking connection details). Structured JSON logs with request correlation IDs (`X-Request-ID`) and **zero** PII/secrets/passwords logged. | Deployment smoke test. |
| **NFR-OPS-04** | **Schema Migrations:** All database changes managed exclusively via versioned Alembic migrations tested both `upgrade head` and rollback (`downgrade`) in isolated PG 17 before applying to production Supabase. | CI/local migration test gate. |
| **NFR-OPS-05** | **Maintainable Codebase:** Modular Monolith boundaries (`auth`, `persons`, `loans`, `calculations`, `collections`, `closures`, `ledger`, `reports`, `settings`, `audit`), strict TypeScript typing, Pydantic request/response schemas, Ruff/ESLint formatting, and documented API contracts. | Code review & automated lint/typecheck gates. |
