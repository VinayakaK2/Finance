# Testing Strategy — Finance Ledger & Daily Collection Management System

> **Document Status:** Stage B Planning Artifact (Design Complete — Zero Tests Executed Yet)  
> **Owner:** QA & Test Engineering (`qa`)  
> **Repository:** `/home/antigravity/VinayakaK2/Finance`  
> **Primary Source:** [`ChatGPT-Ledger Software!-20261224-0802.md`](../../ChatGPT-Ledger%20Software!-20261224-0802.md) (including inline `<response-annotations>` corrections in Turns 3, 5, and 6)  
> **Last Updated:** 2026-12-24  

---

## 1. Purpose, Scope & Non-Negotiable Testing Principles

This document defines the actionable QA and Test Strategy for the **Finance Ledger & Daily Collection Management System** (Next.js/TypeScript on Vercel → FastAPI/Python 3.12 on Render → Supabase PostgreSQL 17). Because this system tracks **real money**, informal trust-based lending, and Kannada borrower records, every test gate emphasizes **financial precision, audit integrity, concurrency safety, security, and strict adherence to user-corrected workflows**.

### 1.1 Non-Negotiable Rules
1. **Never touch production Supabase (`dudvuoinkdyetcipwknf`)** for automated, integration, concurrency, migration-downgrade, load, or destructive tests. All automated database tests run against an isolated local **PostgreSQL 17** Docker container (or a dedicated throwaway test DB/schema).
2. **Never claim a test passed unless it was actually executed** with preserved output/evidence in this repo or CI. Currently, **no application code or automated test suite exists yet**; every test case below is **PLANNED (`NOT_RUN`)**.
3. **Zero floating-point tolerance.** Assertions verify exact `Decimal` / `NUMERIC(14,2)` or integer paise (`BIGINT`) values (whichever canonical representation is locked in the architecture ADR — never `float` / IEEE 754 `number` arithmetic for authoritative math).
4. **Independent row-save contract (NOT atomic batch rollback).** In [`ChatGPT-Ledger Software!-20261224-0802.md`](../../ChatGPT-Ledger%20Software!-20261224-0802.md) Turn 4, an AI draft proposed an all-or-nothing batch transaction. The user **explicitly rejected that twice** in Turn 5 (`b1982857-9d13-4728-91e7-1d128970472b`) and Turn 6 (`0efcb21e-7f75-4c1e-b21d-c44f8fe11980`). QA **must assert independent per-row persistence**: if 1 row fails during submission, all other valid rows **remain saved**, and retrying the failed row must not duplicate already-saved rows.
5. **Test negative requirements explicitly.** Requirements explicitly forbid a separate People Management page, Dashboard "Today's Collection", Dashboard progress bars/charts, card layouts on Daily Collection / All Loans, fake daily entries, fake interest, and browser-direct DB access. These are tested as **automated negative assertions**, not left to eyeballing.
6. **Zero secrets in tests or evidence.** Test fixtures, `.env.test`, logs, screenshots, and Playwright traces must never contain real Supabase keys, database passwords, session cookies from production, or personal data.

### 1.2 Known Requirements Gaps / Reference Notes
- `Ledger Software.txt` (referenced in Turn 5 of the chat export) and `image.webp` (referenced externally in Turn 2) are **not present** in the repository. Tests must not assume hidden rules from those missing assets.
- Open policy decisions (exact rounding mode for non-multiples of ₹100, overpayment reject vs confirm-override, loan reopening policy, same-day multiple payments policy, Sunday/holiday rules, Owner vs Operator permissions, exact canonical money type `NUMERIC(14,2)` vs `BIGINT` paise, auth strategy) are deferred to `docs/business/open-questions.md` and `docs/decisions/decision-ledger.md`. Test cases impacted by provisional defaults are explicitly tagged **`[POLICY-CONFIRM]`**.
- Evolution of `Not Paid`: Turn 2 mentioned entering `0`; Turn 3 refined the UX to **default `Paid` with only a `Not Paid` toggle** (no manual `Paid` selector and no typing `0`), persisting `status = 'NOT_PAID'` and `amount = 0`. QA tests the Turn 3 refined contract.

---

## 2. Environments & Verified Local Toolchain

### 2.1 Local QA Toolchain (Verified 2026-12-24)
| Tool | Verified Version / Path | Role in Testing |
|---|---|---|
| Python | `3.12.16` | Backend runtime & calculation tests |
| `pytest` | `/opt/pipx/bin/pytest` | Unit, integration, concurrency, migration & backup tests |
| Node.js / npm | `v22.23.5` / `12.2.2` | Frontend unit/component tests, build & bundle audit |
| Docker | `29.10.0` | Isolated `postgres:17` container for DB integration, concurrency & backup/restore tests |
| Google Chrome | `158.0.8127.36` (`/usr/bin/google-chrome`) | Real-browser E2E & visual verification |
| Playwright | `1.65.2` (`/opt/pyenv/shims/playwright`) | Full-stack E2E tests (desktop + mobile viewports) |
| `pg_dump` / `psql` | *Not installed on host PATH* | Run via `docker exec <pg17-container> pg_dump / pg_restore / psql` (or install `postgresql-client-17` in CI) |

> **Version Parity Rule:** Pin the test Docker image to `postgres:17` (matching Supabase PostgreSQL `17.12` major version) so partial unique indexes, `CHECK` constraints, `SELECT ... FOR UPDATE`, `pg_trgm`, and `pg_dump`/`pg_restore` behave identically to production.

### 2.2 Test Environments & Boundaries
| Environment | Database Target | Auth / Data | Allowed Actions |
|---|---|---|---|
| **Local Unit** | None (pure functions) | Synthetic in-memory fixtures | Fast developer & CI feedback |
| **Local / CI Integration** | Ephemeral Docker `postgres:17` (`localhost:54329` or random port) | Test DB seeded per suite; truncated or rolled back per test | Migrations up/down, constraints, concurrency, `pg_dump`/`pg_restore`, fault injection |
| **Local / CI E2E** | Ephemeral Docker `postgres:17` + live FastAPI + live Next.js (`next start` or dev server) | Dedicated test accounts (`owner_test`, `operator_test`) | Full Playwright matrix, route interception for 500/network drop, bundle inspection |
| **Pre-Prod / Staging** (optional) | Separate throwaway Supabase project or Render/Vercel preview + dedicated DB | Synthetic Kannada test data only | Cross-origin cookies, CORS, pooler mode (`6543`/`5432`), TLS, RLS audit |
| **Production** (`dudvuoinkdyetcipwknf`) | Real business DB | Real user accounts | **READ-ONLY smoke checks only** (health check, login load, unauthenticated `401`, RLS metadata check). **Never run destructive/write test suites.** |

---

## 3. Testing Pyramid & Layer Responsibilities

```mermaid
flowchart TB
    L5["L5: Operational, Security & Recovery\n(pg_dump/restore, bundle secret scan, RLS audit, N+1, prod smoke)"]
    L4["L4: End-to-End Tests — Playwright\n(Real Next.js + FastAPI + PG 17, Chromium Desktop + Mobile)"]
    L3["L3: Frontend Component & Unit Tests — Vitest + RTL\n(Kannada IME, INR format, Paid/Not Paid row UX, Retry FSM, Zod)"]
    L2["L2: Backend API & PostgreSQL 17 Integration — pytest + httpx\n(Constraints, partial unique indexes, FOR UPDATE, idempotency, migrations)"]
    L1["L1: Backend Unit Tests — pytest\n(Financial engine, Decimal/paise, IST dates, NFC, CSV sanitizer)"]
    L1 --> L2 --> L3 --> L4 --> L5
```

| Layer | Framework / Tools | What MUST Be Real (No Mocking) | Allowed Fakes / Stubs | Target Runtime | Minimum Coverage / Scope Gate |
|---|---|---|---|---|---|
| **L1 — Backend Unit** | `pytest`, `hypothesis` (optional property tests) | Calculation engine, rounding rules, `Decimal`/paise math, IST `zoneinfo` helpers, Unicode NFC normalizer, CSV formula sanitizer | None (pure functions) | `< 5 s` | **100% branch coverage** on financial calculation engine & CSV sanitizer |
| **L2 — API + DB Integration** | `pytest`, `httpx.AsyncClient` / FastAPI `TestClient`, real Docker `postgres:17`, Alembic | PostgreSQL 17, SQLAlchemy ORM, Alembic migrations, `CHECK` constraints, partial unique indexes, FK `ON DELETE RESTRICT`, `SELECT ... FOR UPDATE`, transaction commits/rollbacks, idempotency keys, auth/RBAC middleware | Injectable `clock` (`Asia/Kolkata` boundary), fault-injection flag on test DB hook for simulated row error | `< 60 s` | Every API endpoint, status code, constraint, race condition & RBAC rule covered |
| **L3 — Frontend Unit / Component** | Vitest + React Testing Library + `@testing-library/user-event` + MSW (contract-aligned mocks only) | React components, form state, Zod schemas, Kannada phonetic transliteration engine, INR formatter, confirmation modal summary math, partial-failure retry state machine | HTTP layer mocked via MSW using OpenAPI-derived fixtures | `< 20 s` | All critical interactive components, validation errors, Kannada typing & negative DOM checks |
| **L4 — End-to-End (E2E)** | Playwright (`1.65.2`) against built/running Next.js + FastAPI + Docker `postgres:17` | Full browser DOM, real cookies/CORS, real HTTP, real FastAPI validation, real PostgreSQL 17 persistence & reload persistence | Playwright `page.route()` **only** to simulate HTTP `500` / network timeout on a single targeted row request in TC-M09 | `< 5 min` | All 12 mandatory scenarios + Kannada flow + IST/UI negative checks + mobile viewport |
| **L5 — Security, Recovery & Perf** | `docker exec pg_dump/pg_restore`, SQLAlchemy query counter, Next.js `.next/` grep, `pip-audit`/`npm audit`, `curl` smoke | Real `pg_dump` custom archive + restore to clean PG 17, real query counts on large seed (200 persons / 500 loans / 25k entries), real built production bundle | None | `< 3 min` | 100% checksum & rupee-total match on restore; 0 secrets in bundle; `O(1)` query count per list endpoint |

> **Why we never mock the database for L2:** SQLite and in-memory mocks silently ignore PostgreSQL partial unique indexes, `SELECT ... FOR UPDATE` row locks, `NUMERIC(14,2)` scale behavior, `TIMESTAMPTZ` vs `DATE` semantics, `pg_trgm` Kannada search, and `ON DELETE RESTRICT` errors.

---

## 4. Test Data Architecture & Fixtures

### 4.1 Canonical Domain Fixtures
Use deterministic factories (no random unseeded test data in assertions):

| Fixture Alias | Borrower Name (`name_kn`) | Extra Name (`extra_name`) | Loans / Purpose |
|---|---|---|---|
| `ramesh_multi` | `ರಮೇಶ್` | `ಅಂಗಡಿ ರಮೇಶ್` | 3 independent loans: **₹50,000** (10% deduction → ₹45,000 disbursed, ₹500/day default), **₹1,00,000** (₹90,000 disbursed, ₹1,000/day), **₹10,000** (₹9,000 disbursed, ₹100/day) |
| `ramesh_twin` | `ರಮೇಶ್` | `ಮನೆ ರಮೇಶ್` | Duplicate Kannada name testing — **must have distinct internal UUID/PK** and never merge with `ramesh_multi` |
| `mahesh_std` | `ಮಹೇಶ್` | `ಹೋಟೆಲ್ ಮಹೇಶ್` | ₹30,000 loan (₹27,000 disbursed, ₹300/day) — used for custom payment, `Not Paid`, and backdated tests |
| `suresh_close` | `ಸುರೇಶ್` | `ಸುರೇಶ್ ಗೌಡ` | ₹50,000 loan pre-seeded with **₹40,000** active `PAID` entries (80 × ₹500) for completion reconciliation (`+₹10,000` adjustment) |
| `edge_unicode` | `ಶ್ರೀನಿವಾಸ` / `ಲಕ್ಷ್ಮಿ` | `ಕನ್ನಡ  ಟೆಸ್ಟ್ ` (extra spaces, combining vowel signs / ottakshara, NFD vs NFC variants) | Unicode normalization, trimming, whitespace-tolerant search & CSV UTF-8 fidelity |
| `edge_csv_inject` | `=CMD\|'/C calc'!A0` | `@SUM(1+1)` / `+1-2` / `-500` / `\t=1+1` | CSV formula-injection neutralization tests (separate `name_kn` & `reason` strings) |
| `edge_long_term` | `ವಿನಯ್` | `1 Year Test` | Dynamic duration loans spanning 30, 100, 180, and 365+ elapsed days with irregular payment intervals |
| `perf_dataset` | 200 generated Kannada/mixed borrowers | Unique extra names | 500 loans (350 Active, 150 Completed), 25,000 `collection_entries` for pagination & N+1 checks |

### 4.2 Deterministic Clock Strategy
- Backend reads business date via an injectable `get_today_ist()` / `get_now_utc()` dependency (defaulting to `datetime.now(ZoneInfo("Asia/Kolkata")).date()` and `datetime.now(timezone.utc)`).
- In **test mode only** (gated behind `APP_ENV=test` — never enabled in staging/production), tests can pin UTC instant (e.g., `2026-12-24T18:29:59Z` and `2026-12-24T18:30:01Z`) to verify exact `Asia/Kolkata` midnight rollover without sleeping or mutating OS clock.

### 4.3 Test Isolation Rules
- Each L2 test runs against a clean state (transaction rollback for single-connection tests; explicit `TRUNCATE ... RESTART IDENTITY CASCADE` — or fresh DB/schema — for multi-connection concurrency tests, since uncommitted transactions are invisible across connections).
- Each L4 Playwright test creates uniquely scoped records or resets the Docker test DB between test files (never relying on prior test ordering).
- Browser contexts are created fresh per Playwright test; saved auth `storageState` is generated programmatically against the test API login endpoint.

---

## 5. Master Test Matrix — 12 Mandatory Scenarios

Status legend: All rows start **`NOT_RUN`** until Stage C/D code lands. `[POLICY-CONFIRM]` flags assertions dependent on open questions.

### TC-M01 — Create New Loan (Inline Borrower Creation)
- **Layers:** L1, L2, L3, L4
- **Preconditions:** Authenticated user on Dashboard / All Loans. Database has 0 persons named `ರಮೇಶ್`.
- **Steps:**
  1. Verify navigation bar has **exactly 6 items** (`Dashboard`, `Daily Collection`, `All Loans`, `Ledger`, `Reports`, `Settings`) — NO `People Management` page.
  2. Click `+ New Loan` (from Dashboard or All Loans).
  3. Type phonetic `ramesh` into borrower field → pick/accept `ರಮೇಶ್` (verify inline new-person creation, no prerequisite page).
  4. Enter extra name `ಅಂಗಡಿ ರಮೇಶ್`, Loan Amount `50000`, Deduction `10%`, Loan Date `2026-12-24`.
  5. Confirm live preview shows: Repayment Target `₹50,000`, Deduction `₹5,000`, Actual Disbursed `₹45,000`, Suggested Daily Installment `₹500` (duration optional / NOT mandatory fixed 90 days).
  6. Submit and reload page.
- **Expected Assertions:**
  - **API:** `201 Created`; response returns server-calculated exact values (`loan_amount=50000.00`, `deduction_amount=5000.00`, `disbursed_amount=45000.00`, `repayment_target=50000.00`, `daily_installment=500.00`, `status="ACTIVE"`). Server ignores any tampered client-supplied `disbursed_amount` / `repayment_target`.
  - **DB:** 1 new `persons` row (`name_kn = 'ರಮೇಶ್'`, NFC normalized, UUID/PK assigned) + 1 new `loans` row linked via `person_id` + 1 `audit_logs` creation event.
  - **UI:** Person & loan appear immediately and after reload in **All Loans** (row layout), **Daily Collection** (1 active row prefilled `₹500`), and **Dashboard** (`Total Disbursed +₹45,000`, `Active Loans +1`, `Outstanding +₹50,000`).
- **Negative Assertions:** No `People` nav item; no floating-point decimals like `45000.00000001`; no mandatory fixed "3 months / 90 days" constraint blocking save; reloading does not duplicate loan.

### TC-M02 — Daily Collection (Default Prefill, Auto Date, Balance Update)
- **Layers:** L2, L3, L4
- **Preconditions:** Active loan `ramesh_multi` Loan 1 (`₹50,000` target, `₹500` default, `₹0` collected, `₹50,000` remaining). No entry exists for today IST (`2026-12-24`).
- **Steps:**
  1. Open **Daily Collection**.
  2. Observe table row (NOT card): shows `ರಮೇಶ್`, `ಅಂಗಡಿ ರಮೇಶ್`, loan date, loan amount `₹50,000`, default `₹500`, editable amount prefilled `₹500`, status defaulted to **Paid** (no manual click needed to mark Paid), NO manual date input box for normal daily entry.
  3. Click **Submit Daily Collection**.
  4. Verify Confirmation Modal displays: `Total Rows: 1`, `Paid: 1`, `Not Paid: 0`, `Total Collection: ₹500`, IST date `24 Dec 2026`.
  5. Confirm & Save. Reload Daily Collection, All Loans, Loan Detail, Ledger, Dashboard.
- **Expected Assertions:**
  - **API:** `POST` saves entry with server-assigned IST `collection_date = 2026-12-24` (ignoring missing/empty date), UTC `created_at`, `entry_source = 'DAILY'`, `is_backdated = false`, `status = 'PAID'`, `amount = 500`, `default_amount_snapshot = 500`.
  - **DB:** 1 active `collection_entries` row; 1 `audit_logs` row.
  - **UI & Totals:** `Recorded Collected = ₹500`, `Remaining = ₹49,500`, `Collection = 1%` (plain text, NO progress bar); row reflects `Saved` / `Already Recorded` state on reload; Ledger shows chronological entry; Dashboard updates `Recorded Collections` and `Outstanding`.
- **Negative Assertions:** No manual date required; user did NOT have to click a "Paid" button/checkbox; Dashboard still has NO "Today's Collection" section.

### TC-M03 — Custom Collection Amount (Direct Input & `+` Increment)
- **Layers:** L2, L3, L4
- **Preconditions:** Active loans `ramesh_multi` Loan 1 (`₹500` default) and `mahesh_std` (`₹300` default).
- **Steps:**
  1. On Daily Collection, edit Loan 1 amount directly from `500` → `700`.
  2. On a second loan (or separate test run on Loan 2 `₹500` default), click the `+` increment button once → verify amount becomes `1000` (check spec step increment = default daily amount or configured step).
  3. Submit → verify Confirmation Modal sums `₹700` (+ other rows accurately).
  4. Confirm & Save.
- **Expected Assertions:**
  - **DB:** `amount = 700.00` (and `1000.00`), **`default_amount_snapshot = 500.00` preserved** (never overwritten with `700`!). `status = 'PAID'`.
  - **Balances:** Loan 1 remaining decreases by exact `₹700` (from `₹50,000` to `₹49,300`); Loan 2 decreases by exact `₹1,000`.
  - **Audit & Detail:** Loan Detail displays `₹700` collected alongside original default `₹500` (e.g., custom badge/indicator).
- **Negative Assertions:** Entering `0` in custom amount while status is `Paid` is blocked (must use `Not Paid` toggle); entering non-numeric, negative, or `> 2` decimal places (or fractional paise if whole-rupee policy) fails validation.

### TC-M04 — Not Paid Entry (`₹0` Record, Balance Unchanged)
- **Layers:** L2, L3, L4
- **Preconditions:** Active loan `mahesh_std` (`₹30,000` target, `₹300` default, `₹12,000` previously collected, `₹18,000` remaining).
- **Steps:**
  1. Open Daily Collection; verify default is `Paid` with `₹300`.
  2. Click **Not Paid** toggle on `mahesh_std` row. Verify visual state changes to `Not Paid` and effective collection amount becomes `₹0` (not added to modal summary total).
  3. Submit → verify Confirmation Modal shows `Not Paid: 1`, `Paid: 0` (or accurate mixed counts), `Total Collection: ₹0`.
  4. Confirm & Save. Check Loan Detail, Dashboard, Ledger, Reports (`Not Paid Report`).
- **Expected Assertions:**
  - **DB:** `collection_entries` row exists with `status = 'NOT_PAID'`, **`amount = 0.00`**, `default_amount_snapshot = 300.00`, `collection_date = today IST`, `is_active = true`. Direct DB `CHECK` constraint verified: `(status='NOT_PAID' AND amount=0) OR (status='PAID' AND amount>0)`.
  - **Balances:** Recorded collected stays `₹12,000`; remaining stays `₹18,000`; Dashboard totals unchanged.
  - **History/Reports:** Appears in Loan Detail payment history as `₹0 · Not Paid`, in Unified Ledger, and in **Not Paid Report**.
  - **Next Day:** Loan remains `ACTIVE` and reappears on the next IST day's Daily Collection screen prefilled at `₹300` default.
- **Negative Assertions:** No "Paid" selector widget required; `Not Paid` NEVER auto-completes, NEVER increases remaining debt (no penalty interest!), and NEVER increments total cash collected.

### TC-M05 — Multiple Loans per Borrower (Complete Independence)
- **Layers:** L2, L3, L4
- **Preconditions:** Borrower `ramesh_multi` (`ರಮೇಶ್` / `ಅಂಗಡಿ ರಮೇಶ್`) exists with Loan 1 (`₹50,000`).
- **Steps:**
  1. On **All Loans**, click the **`+` quick action** button on `ರಮೇಶ್`'s row → verify borrower is pre-selected (no duplicate `persons` row created!).
  2. Create Loan 2 (`₹1,00,000`, 10% deduction → `₹90,000` disbursed, `₹1,000/day`) and Loan 3 (`₹10,000`, 10% deduction → `₹9,000` disbursed, `₹100/day`).
  3. Open **Daily Collection**: verify **3 separate table rows** appear for `ರಮೇಶ್` (distinguishable by Loan Date, Loan Amount, Default Amount).
  4. Record: Loan 1 = `₹500` Paid, Loan 2 = `Not Paid` (`₹0`), Loan 3 = `₹200` Custom Paid.
  5. Complete Loan 3 (after test setup / reconciliation).
- **Expected Assertions:**
  - **DB:** Exactly **1** `persons` row, **3** distinct `loans` rows sharing `person_id`; each `collection_entries` row targets its own `loan_id`.
  - **UI & Balances:** Loan 1 collected `₹500` / remaining `₹49,500` (Active); Loan 2 collected `₹0` / remaining `₹1,00,000` (Active); Loan 3 completed & removed from Daily Collection while Loans 1 & 2 stay active.
  - **Duplicate Name Guard:** Repeat test with `ramesh_twin` (`ರಮೇಶ್` / `ಮನೆ ರಮೇಶ್`) — verify **2** distinct `persons` rows exist and their loans never mix.
- **Negative Assertions:** Zero cross-loan payment auto-allocation; no card stacking hiding individual loans on Daily Collection.

### TC-M06 — Backdated Collection Entry
- **Layers:** L1, L2, L3, L4
- **Preconditions:** Active loan `mahesh_std` created on `2026-12-01`. Current IST time is `2026-12-24 21:00 IST` (`2026-12-24T15:30:00Z`). Date `2026-12-21` has no entry yet; date `2026-12-20` already has an active `NOT_PAID` entry; date `2026-12-19` already has an active `PAID` entry.
- **Steps:**
  1. Open Backdated Collection drawer/switcher; select `2026-12-21`, enter `₹300` Paid, enter optional/required reason (`"Papa collected on 21 Dec, missed entry"`), save.
  2. Attempt backdated entry for **future IST date** (`2026-12-25`).
  3. Attempt backdated entry **before `loan_date`** (`2026-11-30`).
  4. Attempt normal backdated insert on `2026-12-20` (already has `NOT_PAID`) and `2026-12-19` (already has `PAID`).
- **Expected Assertions:**
  - Step 1 (**DB**): `collection_date = '2026-12-21'` (`DATE`), `created_at` ≈ `2026-12-24T15:30:00Z` (`TIMESTAMPTZ`), `is_backdated = true`, `entry_source = 'BACKDATED'`, `created_by = <user_id>`, `reason` stored, `audit_logs` records backdated flag + actor.
  - Step 1 (**UI/Reports**): Appears chronologically under `21 Dec 2026` in Loan Detail, Ledger, and Daily Collection Report for `2026-12-21` with a **`Backdated`** badge and separate `Entered on 24 Dec 2026` timestamp; current remaining balance drops by `₹300`.
  - Steps 2 & 3: Rejected with `422 Unprocessable Entity` (no DB row created).
  - Step 4: Normal insert rejected with `409 Conflict` (duplicate active `(loan_id, collection_date)`), directing user to the **Audited Correction** workflow (TC-A05) instead of silently overwriting or double-counting.
- **Negative Assertions:** Backdated entry NEVER overwrites `created_at` with the past date; NEVER creates gap-filling entries between `21 Dec` and `24 Dec`.

### TC-M07 — Loan Completion & Reconciliation (No Fake Entries / No Fake Interest)
- **Layers:** L1, L2, L3, L4
- **Preconditions:** `suresh_close` loan (`repayment_target = ₹50,000`, 80 active `PAID` entries totaling **`₹40,000`**, remaining `₹10,000`).
- **Steps:**
  1. Open Loan Detail → click **Mark Completed**.
  2. Verify modal clearly displays: Repayment Target `₹50,000`, Recorded Collections `₹40,000`, **Proposed Completion Adjustment `₹10,000`**, Final Accounted/Settled `₹50,000`, Remaining `₹0`, explicit note that **no fake daily entries or interest will be generated**.
  3. Attempt to confirm WITHOUT checking the confirmation checkbox / without reason (if required) → blocked.
  4. Enter reason (`"Full ₹50,000 received; 20 daily slips missed"`), check confirmation box, confirm completion.
  5. Inspect Daily Collection, All Loans (Active vs Completed filter), Loan Detail, Unified Ledger, Dashboard, and Reports (Cash Collection Report vs Reconciliation Report).
  6. Attempt to submit a new collection against the now-completed loan via API.
  7. Repeat variants: **(b) Exact match** (`₹50,000` recorded / `₹50,000` target → `adjustment_amount = ₹0`) and **(c) Zero recorded** (`₹0` recorded / `₹50,000` target → `adjustment_amount = ₹50,000`, confirm explicit warning displays!).
- **Expected Assertions:**
  - **DB:**
    - `loans.status = 'COMPLETED'`, `completed_at` set, `version` incremented.
    - **Exactly 1** active `completion_adjustments` row: `recorded_collected_snapshot = 40000.00`, `adjustment_amount = 10000.00`, `repayment_target_snapshot = 50000.00`, `reason`, `confirmed_by`, `confirmed_at`.
    - `COUNT(collection_entries WHERE loan_id = ...)` is **UNCHANGED (still 80 rows, sum = ₹40,000.00)** — **ZERO fake daily entries inserted!**
    - `loan_status_history` + `audit_logs` record `ACTIVE → COMPLETED` transition.
  - **Totals & Separation:**
    - Loan Detail: Recorded Collections `₹40,000`, Completion Adjustment `₹10,000`, Total Accounted/Settled `₹50,000`, Remaining `₹0`, Collection `100%`.
    - Dashboard: `Active Loans -1`, `Completed Loans +1`, `Outstanding -₹10,000` (from ₹10k remaining to ₹0; cumulatively ₹50k accounted off target), **`Recorded Collections` remains `₹40,000`** and **`Completion Adjustments` shows `₹10,000` separately** (never blended silently into cash collections!).
    - Reports: Daily/Monthly Cash Collection Report totals **`₹40,000`**; Reconciliation / Completed Loans Report shows **`₹40,000` recorded + `₹10,000` adjustment = `₹50,000` settled**.
  - **Exclusion & Guard:** Loan no longer appears in **Daily Collection**; remains visible in **All Loans** (`Completed` / `All` filters), Ledger, and Reports. Direct API collection attempt returns `409 Conflict`.
- **Negative Assertions:** Zero fake `collection_entries`; zero fake "interest" labels; zero deletion of prior payment history; zero double-counting of `₹50,000 + ₹10,000 = ₹60,000` anywhere.

### TC-M08 — Duplicate Submission Prevention (3-Layer Defense)
- **Layers:** L2, L3, L4
- **Preconditions:** Active loan `ramesh_multi` Loan 1 with no entry today IST.
- **Steps:**
  1. **Frontend double-click:** In Playwright, rapidly click `Confirm & Save` twice (and press `Enter` repeatedly) while artificial latency delays response by 500 ms. Verify button disables immediately in-flight (`aria-busy` / `disabled`).
  2. **Backend idempotency key replay:** Send two identical `POST` requests carrying the **same `idempotency_key`** (sequentially AND in parallel).
  3. **Browser refresh mid-submit:** Trigger submit, reload page, re-open Daily Collection → verify row already reflects `Saved` / `Already Recorded` and cannot be resubmitted normally.
  4. **DB partial unique index backstop:** Send a second `POST` for the same `(loan_id, collection_date)` with a **different `idempotency_key`** (and also test direct SQL `INSERT` into `collection_entries`).
- **Expected Assertions:**
  - Step 1: Only **1** `collection_entries` row created; balance reduced by `₹500` once.
  - Step 2: Second call returns deterministic replay response (same created entry ID, `200`/`201` idempotent replay flag or documented status — NOT a duplicate row and NOT an unhandled `500`).
  - Step 4: API rejects with `409 Conflict` (`ALREADY_RECORDED`); raw SQL `INSERT` raises PostgreSQL `UniqueViolation` (`23505`).
- **Negative Assertions:** Never creates 2 active rows for `(loan_id, collection_date)`; never double-decrements balance.

### TC-M09 — Partial Failure During Multi-Row Daily Collection Submit
- **Layers:** L2, L3, L4
- **Preconditions:** 5 active loan rows displayed on Daily Collection: **L1, L2, L3, L4, L5**.
- **Fault Setup (run all 3 sub-cases):**
  - **Sub-case A (Business conflict):** Before clicking `Confirm & Save`, complete **L4** via another session/API call (`409 Conflict`: loan completed).
  - **Sub-case B (Simulated server 500):** In Playwright, intercept the per-row request for **L5** with `page.route()` returning HTTP `500` once, then remove the intercept for retry.
  - **Sub-case C (Network drop mid-flight):** Abort **L3**'s request with `connectionreset` after L1 & L2 return `201`; verify retry with the **same `idempotency_key`** is safe whether the server actually committed L3 before dropping the TCP response or not!
- **Steps:**
  1. Click **Submit Daily Collection** → **Confirm & Save** for all 5 rows.
  2. Inspect UI per-row statuses AND query PostgreSQL directly immediately after first pass.
  3. Reload page (or keep open) and click **Retry Failed** (and single-row **Retry** button on L5) after clearing the simulated 500.
- **Expected Assertions:**
  - After Pass 1 (**DB**): **L1, L2, L3 (in A/B) ARE COMMITTED AND STAY SAVED** (explicitly **NOT** rolled back!). L4 (completed) and L5 (500) have **NO** new row.
  - After Pass 1 (**UI**): Explicit partial-outcome banner (`"3 of 5 saved · 2 failed — saved entries are safe"`). L1–L3 show **`Saved`** (green, locked from accidental resubmit); L4 shows **`Failed: Loan already completed`**; L5 shows **`Failed: Server error — Retry`**.
  - After Retry (Pass 2): L5 succeeds (`Saved`); L4 remains clearly flagged (business rule cannot bypass completed status).
  - **Final DB Row Count:** Exactly **1** active row each for L1, L2, L3, L5 (**zero duplicates**!), **0** new rows for L4.
- **Negative Assertions:** **NEVER** assert all-or-nothing rollback (that would contradict Turn 5 & Turn 6 user annotations!). Retrying must NEVER re-send or duplicate L1–L3 without their idempotent guard.

### TC-M10 — Concurrent Updates (Row-Level Locking & Balance Integrity)
- **Layers:** L2 (real multi-connection async PostgreSQL 17 pool)
- **Preconditions:** Dedicated non-transactional test DB state (cleaned via `TRUNCATE`). Use `asyncio.gather` with a synchronization barrier so parallel HTTP requests enter the service layer simultaneously.
- **Sub-Cases:**
  1. **Completion vs Collection race:** Request A collects `₹500` on Loan X while Request B marks Loan X `COMPLETED`.
     - *Expected:* Serialized by `SELECT ... FOR UPDATE` on `loans`. Valid outcomes ONLY:
       - **(A wins then B):** Collection saved (`₹40,500` recorded), Completion sees `₹40,500` and records `adjustment = ₹9,500` (total settled = `₹50,000`, remaining `₹0`).
       - **(B wins then A):** Completion saves (`adjustment = ₹10,000`), Collection returns `409 Conflict` (`loan already completed`).
     - *Forbidden:* Collection saved AND `adjustment = ₹10,000` (would total `₹50,500`!), or completion with negative adjustment.
  2. **Double Collection race (different idempotency keys):** Two parallel `POST` requests for same `(loan_id, collection_date)`.
     - *Expected:* Exactly **1** succeeds (`201`), **1** fails (`409 Conflict`); DB holds exactly 1 active row.
  3. **Overpayment race:** Loan has `₹400` remaining. Request A (`collection_date = D1`, `₹300`) and Request B (`collection_date = D2`, `₹300`) fire simultaneously.
     - *Expected:* With `SELECT ... FOR UPDATE` on `loans`, first commits (`remaining = ₹100`); second sees `₹100 < ₹300` and is rejected (`422`/`409`) `[POLICY-CONFIRM]`. Remaining **never** drops below `₹0`.
  4. **Correction vs Completion race:** Editing historical payment while completing the loan.
     - *Expected:* Serialized; `completion_adjustments.recorded_collected_snapshot` matches the actual sum of active `collection_entries` in DB after both complete!
  5. **Optimistic lock conflict:** Two concurrent loan metadata edits with stale `version`.
     - *Expected:* Winner increments `version`; loser receives `409 Conflict` (`stale version`).
- **Invariant Check After Every Race:** Run SQL reconciliation query verifying `recorded_collected == SUM(active PAID entries)`, `settled == recorded_collected + active adjustment`, `remaining >= 0`, `COUNT(active entries per loan_id, collection_date) <= 1`.

### TC-M11 — Security, Authorization & Input Hardening
- **Layers:** L1, L2, L4, L5
- **Test Cases:**
  1. **Unauthenticated access (`401`):** Call every private endpoint (`/api/v1/dashboard`, `/loans`, `/collections`, `/ledger`, `/reports`, `/reports/export`, `/settings`, `/audit`) without cookie/token, with expired session, and with tampered cookie/JWT → **all return `401`** (no partial JSON leakage).
  2. **Role / Authorization (`403`):** `[POLICY-CONFIRM]` Operator account attempts Owner-only actions (e.g., Settings financial defaults, user management, loan reopen, high-value adjustment, raw audit export if restricted) → returns `403 Forbidden` and logs denied attempt where applicable.
  3. **Session & Cookie Security:** Verify `HttpOnly`, `SameSite=Lax` (or `None; Secure` only if cross-origin Vercel↔Render — verify exact CSRF token/Origin check!), `Secure` flag in prod/HTTPS config, session revocation on logout (old cookie immediately returns `401`), password hashes use Argon2id/bcrypt (never plaintext or MD5/SHA-256).
  4. **Input Validation & Injection:**
     - Negative loan amount (`-50000`), zero loan amount (`0`), deduction `< 0%` or `>= 100%` (or `> 100%` per rule), `amount < 0`, `PAID` with `amount = 0`, `NOT_PAID` with `amount = 500`.
     - Float / malformed numbers: `"500.555"`, `"1e5"`, `"NaN"`, `"Infinity"`, `true`, `null`, string overflow (`99999999999999999`).
     - SQLi payloads (`' OR 1=1 --`, `'; DROP TABLE loans; --`) in Kannada search, `extra_name`, `reason`, sort column, and filter params → safely parameterized, zero SQL syntax errors.
     - XSS payloads (`<script>alert(1)</script>`, `<img src=x onerror=alert(1)>`) in `name_kn`, `extra_name`, `reason` → escaped in UI DOM and JSON/CSV exports; verify no `dangerouslySetInnerHTML`.
     - Mass assignment: inject `status="COMPLETED"`, `created_by=<other_id>`, `is_active=false`, `disbursed_amount=999999` into create/update payloads → ignored or rejected (`extra="forbid"`).
  5. **CORS Strictness:** `Origin: https://evil.example.com` receives **NO** `Access-Control-Allow-Origin` reflection and no `Access-Control-Allow-Credentials: true` for untrusted origins; configured Vercel origin succeeds.
  6. **Error Hygiene & Stack Traces:** Force unhandled error / malformed UUID / missing FK → response returns structured JSON error with correlation ID only — **NO Python tracebacks, SQL statements, file paths, or DB connection strings**.
  7. **Secrets Scan (Bundle & API & Repo):** Scan built `frontend/.next/`, API responses, OpenAPI schema, and `git diff` for `SUPABASE_SECRET_KEY`, `service_role`, `DATABASE_URL`, `postgres://`, passwords, raw tokens → **0 matches**.
  8. **Brute-Force / Rate Limiting:** Repeated failed logins trigger rate limiting / lockout delay without leaking whether username exists (`"Invalid credentials"` generic message).
  9. **Supabase RLS Lockdown (Staging/Prod Metadata Check):** Verify via read-only `pg_tables`/`pg_policies` check that every table in `public` has `rowsecurity = true` and **zero** `anon`/`authenticated` `SELECT/INSERT/UPDATE/DELETE` policies, preventing accidental PostgREST data leaks. (Browser network inspection in Playwright confirms **zero** requests to `*.supabase.co`.)

### TC-M12 — Backup and Restore Verification
- **Layers:** L5 (automated shell/`pytest` test against two isolated Docker `postgres:17` containers or two DBs)
- **Preconditions:** Source DB `finance_src` migrated to `head` and seeded with rich realistic data: Kannada names (`ರಮೇಶ್`, `ಲಕ್ಷ್ಮಿ`, combining marks), multiple loans, `PAID`/`NOT_PAID`/`BACKDATED`/superseded `CORRECTION` entries, `completion_adjustments`, `loan_status_history`, `audit_logs`, `business_settings`, `users`, and `idempotency_keys`.
- **Steps:**
  1. Capture **baseline snapshot manifest** (JSON) from `finance_src`:
     - `alembic_version`
     - Exact row count per table in `public`
     - Exact `SUM()` totals: `loans.loan_amount`, `loans.deduction_amount`, `loans.disbursed_amount`, `loans.repayment_amount`, `collection_entries.amount` (all rows AND active-only), `completion_adjustments.adjustment_amount` (active-only)
     - Per-loan reconciled balance digest (`ORDER BY loan_id`)
     - Deterministic SHA-256 hash over ordered canonical JSON rows (including UTF-8 Kannada strings)
  2. Run `docker exec <pg17> pg_dump --format=custom --no-owner --no-privileges -U postgres -d finance_src -f /tmp/backup.dump` (also record archive byte size & SHA-256).
  3. Create fresh empty DB `finance_restore`.
  4. Run `docker exec <pg17> pg_restore --exit-on-error --no-owner --no-privileges -U postgres -d finance_restore /tmp/backup.dump` and time elapsed restore duration (RTO measurement).
  5. Capture identical manifest from `finance_restore` and diff against baseline.
  6. **Negative backup test:** Truncate/corrupt copy of `/tmp/backup.dump` → assert `pg_restore` fails loudly with non-zero exit code (silent partial restore forbidden).
  7. Boot FastAPI briefly against `finance_restore` and hit Dashboard, All Loans, Kannada search, and Loan Detail endpoints.
- **Expected Assertions:**
  - **100% exact equality** on `alembic_version`, every table row count, every rupee sum, every per-loan balance, and UTF-8 Kannada SHA-256 row digests.
  - Restored API serves identical totals & Kannada text with zero errors.
  - Elapsed restore time recorded in evidence manifest.

---

## 6. Additional Critical Test Suites

| ID | Test Area | Key Scenarios & Exact Assertions | Layers |
|---|---|---|---|
| **TC-A01** | **Kannada Unicode, NFC, Search & Phonetic Transliteration** | Store `ರಮೇಶ್`, `ಅಂಗಡಿ ರಮೇಶ್`, `ಶ್ರೀನಿವಾಸ`, `ಲಕ್ಷ್ಮಿ` (ottakshara/virama/ZWJ); submit NFD-equivalent decomposed string → server stores canonical **NFC**; search matches trimmed/whitespace-normalized exact & partial Kannada and extra name (`ರಮೇ`, `ಅಂಗಡಿ`); duplicate Kannada names keep separate PKs; built-in **phonetic transliteration** input (`ramesh` → suggestion `ರಮೇಶ್`, accept via `Space`/`Enter`/click, toggle English↔Kannada mode, works fully offline with zero external API calls, preserves native OS Kannada IME input); `Noto Sans Kannada` font loaded in `document.fonts` (no tofu/boxes). | L1, L2, L3, L4 |
| **TC-A02** | **IST Midnight Boundary (`Asia/Kolkata`, UTC+05:30)** | Pin clock to `2026-12-24T18:29:59Z` (`23:59:59 IST`) → auto `collection_date` is **`2026-12-24`**, `created_at` is `2026-12-24T18:29:59Z`. Advance 2 seconds to `2026-12-24T18:30:01Z` (`00:00:01 IST` on 25 Dec) → auto `collection_date` flips to **`2026-12-25`**, `is_backdated` for `2026-12-24` flips to `true`, while `2026-12-24` entry entered at `18:29:59Z` has `is_backdated = false`. Verify Daily/Ledger/Report date filters use IST day boundaries (an entry at `2026-12-24T20:00:00Z` belongs to `25 Dec IST`, NOT `24 Dec UTC`). Overnight open tab: if server IST date rolled over before submit, server rejects/flags mismatch cleanly rather than silently saving against stale client date. | L1, L2, L4 |
| **TC-A03** | **Pagination, Sorting & N+1 Query Budget** | Seed `perf_dataset` (200 persons, 500 loans, 25,000 collection entries). Attach SQLAlchemy `before_cursor_execute` query counter: assert Dashboard, All Loans, Daily Collection, Ledger, Reports each execute **`O(1)` constant queries** (e.g., `<= 5` SQL statements regardless of page size 20 vs 100 — zero per-row lazy loading!). Verify `page_size` max cap (e.g., `<= 100`, rejecting `100000`), stable deterministic ordering tie-breakers (`(date DESC, id DESC)` so pagination never skips or repeats rows), and accurate `total_count`. Benchmark local p95 latency (`< 300 ms` API). | L2, L5 |
| **TC-A04** | **Overpayment Rejection / Confirmation Guard `[POLICY-CONFIRM]`** | Loan target `₹50,000`, collected `₹49,500`, remaining `₹500`. Attempt: (a) daily payment `₹700`, (b) `₹55,000` on fresh `₹50,000` loan, (c) historical correction changing `₹500` → `₹2,000` causing total `₹51,000 > ₹50,000`. Default provisional assertion: **all rejected** (`422`/`409`) with clear message showing exact remaining `₹500`, leaving DB unchanged and remaining `>= 0`. Exact payment `₹500` succeeds (`remaining = ₹0`) and prompts/highlights completion eligibility without auto-creating fake adjustments. (If business confirms confirm-override later, update test to assert explicit confirmation flag + reason + audit log.) | L1, L2, L3, L4 |
| **TC-A05** | **Audited Correction (Supersede Pattern)** | Entry E1: `2026-12-20`, `PAID`, `₹5,000` (typo). Correct E1 → `₹500` with reason `"Typo: extra zero"`. Verify: (1) **E1 is NOT deleted or silently mutated in amount** — E1 gets `is_active = false`, `superseded_by_id = E2.id`; (2) **E2** inserted with `is_active = true`, `supersedes_entry_id = E1.id`, `entry_source = 'CORRECTION'`, `amount = 500`, `collection_date = '2026-12-20'`, `reason`, `created_by`, fresh `created_at`; (3) DB partial unique index (`WHERE is_active = true`) permits E1+E2 on same date while still blocking a second active E3; (4) `audit_logs` records before/after diff; (5) Balances, Dashboard, Cash Reports include **ONLY E2 (`₹500`)** — never `₹5,500` or `₹5,000`; (6) Test `PAID → NOT_PAID` and `NOT_PAID → PAID` transitions; (7) Loan Detail shows full superseded history visually struck/badged; (8) Chained correction (E1 → E2 → E3) preserves entire chain; (9) Correction on `COMPLETED` loan is blocked unless authorized reopen workflow exists `[POLICY-CONFIRM]`. | L2, L3, L4 |
| **TC-A06** | **CSV Export Filter Parity & Formula-Injection Sanitization** | Apply filters (date range, `Not Paid` only, `Completed` only, specific Kannada borrower `ರಮೇಶ್`) in Reports UI and export CSV. Assert: (1) Exported row count, loan IDs, dates, and rupee sum match the exact filtered API JSON & UI table (zero pagination truncation bug — export pulls ALL matching rows across pages, not just page 1!). (2) Kannada UTF-8 bytes survive round-trip parsing (verify UTF-8 BOM if Excel compatibility chosen). (3) **Formula-injection defense:** seed `edge_csv_inject` values starting with `=`, `+`, `-`, `@`, `\t=`, `\r+`, `"  =SUM(1,2)"`; assert every dangerous **text** cell is neutralized (e.g., prefixed with `'`, or RFC-4180 quoted + apostrophe-prefixed per OWASP CSV guidelines) so spreadsheet apps never evaluate formulas, while legitimate numeric amount columns remain clean exact decimals (`500.00`, `-` never injected on positive rupee fields). (4) Filename in `Content-Disposition` strips `\r\n`, quotes, and path traversal `../`. | L1, L2, L4 |
| **TC-A07** | **Financial Precision, Non-Multiples of ₹100 & INR Formatting** | Property/unit tests across values like `₹10,000`, `₹50,000`, `₹1,00,000`, `₹12,34,567`, `₹33,333`, `₹10,555`, `₹999`, deduction `10%`, `7.5%`, `0%`, custom rupee deduction. Assert invariants: `disbursed + deduction == loan_amount`, `recorded + completion_adjustment == settled`, `remaining == target - settled >= 0`. Zero IEEE 754 drift (e.g., summing `1000 × 0.10` equals exact `100.00`, not `99.9999999999986`). Rounding mode (`ROUND_HALF_UP` `[POLICY-CONFIRM]`) tested on half-paise / half-rupee boundaries. Indian grouping UI formatter: `100000 → ₹1,00,000`, `1234567 → ₹12,34,567`, `0 → ₹0`; `tabular-nums` CSS class present on numeric table columns. | L1, L3 |
| **TC-A08** | **UI/UX Negative Assertions & Resilience States** | Automated Playwright DOM checks: (1) Nav has **exactly 6 items**, zero `People` link/route (`/people` → `404` or redirect); (2) Dashboard contains **NO** `"Today's Collection"` text, **NO** `<progress>` / `[role="progressbar"]` / `<canvas>` / Recharts/Chart.js SVG graphs; (3) Daily Collection & All Loans use semantic `<table>`/`<thead>`/`<tbody>`/`<tr>` (NOT card divs); (4) Mobile viewport (`390×844`) keeps key columns usable with clean horizontal scroll / sticky name column and zero clipped buttons; (5) Loading skeleton, empty state, API error + retry state, session-expired redirect, and disabled in-flight button states verified. | L3, L4 |
| **TC-A09** | **Dynamic Duration Independence** | Create loans dated 30, 100, 180, and 400 days ago. Assert: zero auto-completion after 90/100 days; zero auto-generated `NOT_PAID` rows for skipped days or Sundays `[POLICY-CONFIRM]`; zero elapsed-days multiplier on remaining balance (`remaining` strictly equals `repayment_target - active_paid_sum - active_adjustment`); loan can be collected and completed cleanly regardless of elapsed months. | L1, L2 |
| **TC-A10** | **Alembic Migrations Up/Down & Direct DB Constraint Enforcement** | On empty PG 17: `alembic upgrade head` → inspect tables/indexes/FKs/CHECKs → seed sample row → verify invalid raw SQL fails (`amount = -1`, `PAID` with `0`, `NOT_PAID` with `100`, duplicate active `(loan_id, collection_date)`, `DELETE FROM persons` blocked by `ON DELETE RESTRICT` when loans exist, `DELETE FROM loans` blocked when entries exist) → reset & run `alembic downgrade base` → verify clean empty `public` schema → `alembic upgrade head` again. Verify `alembic check` shows zero drift against SQLAlchemy models. | L2 |

---

## 7. Defect Severity Rubric & Reporting Format

### 7.1 Severity Classification
| Severity | Label | Definition & Financial Examples | Release / Merge Gate |
|---|---|---|---|
| **P0** | **Blocker** | **Money loss, silent corruption, security breach, or data loss.** Examples: wrong balance/outstanding math, float drift, duplicate active payment created, fake daily entry/interest generated on completion, partial failure rolling back valid saved rows (or losing failed rows silently), unauthenticated access to ledger/export, secret leaked in bundle/git, RLS disabled with anon policies on Supabase, backup restore mismatch. | **HARD STOP.** Immediate fix required; blocks merge and deployment. |
| **P1** | **Critical** | **Core workflow broken with no safe workaround.** Examples: Daily Collection submit stuck/broken, Kannada names corrupted or unsearchable, `Not Paid` charging money or failing to save, completion leaving loan on Daily Collection, backdated entry overwriting `created_at`, CSV formula injection unescaped, IST date wrong around midnight, migration failing on fresh DB. | **BLOCKS release/phase exit.** Must fix + add regression test before sign-off. |
| **P2** | **Major** | **Degraded behavior, missing safeguard, or contract violation with workaround.** Examples: N+1 query slowdown, confirmation modal missing count summary, missing Retry button label (manual reload works), missing `Backdated` badge in one view, Dashboard accidentally showing a progress bar or Today's Collection, non-blocking mobile horizontal overflow clipping minor secondary column. | **Fix before Production Launch** (MVP v1 gate); may be tracked across intermediate dev milestones with coordinator approval. |
| **P3** | **Minor** | **Cosmetic / polish issue with zero financial, security, or workflow impact.** Examples: spacing tweak, minor typo in English helper text, tooltip alignment, slightly suboptimal keyboard tab order on Settings. | Backlog / non-blocking. |

### 7.2 Mandatory Defect Report Fields
Every defect filed (board post or issue tracker) must include:
1. **ID & Severity** (`BUG-001 [P0]`) + Scenario ID (`TC-M09`).
2. **Environment** (Git SHA, Layer, PG version, browser/OS, IST clock value).
3. **Exact Repro Steps** (copy-pasteable API payload or Playwright trace reference).
4. **Expected vs Actual** (including exact rupee amounts and DB row state).
5. **Financial / Data Integrity Impact** (e.g., `"₹500 double-counted on Loan ID …"`).
6. **Attached Evidence** (sanitized log snippet, SQL query output, screenshot/trace path).

---

## 8. Local & CI Execution Plan

> **Note:** Commands below are the **target execution contract** once Stage C/D creates `backend/` and `frontend/`. They have **not** been run yet.

### 8.1 Proposed Directory Layout for Tests
```text
backend/tests/
  conftest.py              # Docker PG 17 fixture, clock override, auth helpers, SQL query counter
  factories.py             # Deterministic Kannada/loan/collection builders
  unit/                    # L1: financial engine, rounding, IST dates, NFC, CSV sanitizer
  integration/             # L2: API endpoints, RBAC, constraints, partial failure, idempotency
  concurrency/             # L2: asyncio.gather + multi-connection FOR UPDATE race tests
  migrations/              # L2: alembic upgrade/downgrade/drift + direct SQL constraints
  ops/                     # L5: pg_dump/pg_restore manifest diff & N+1 query budget checks
frontend/
  src/**/__tests__/        # L3: Vitest + RTL component, transliteration, INR & retry FSM tests
e2e/
  playwright.config.ts     # L4: Chromium desktop (1440×900) + mobile (390×844)
  fixtures/                # Auth state, seed script, fault-injection helpers
  specs/                   # One spec file per scenario group (01-loans, 02-collections, ...)
```

### 8.2 Execution Cadence & Target Commands
1. **Fast PR / Pre-Commit Gate (`< 60 s`):**
   - Backend L1 unit + L2 integration (against `postgres:17` service container): `pytest backend/tests/unit backend/tests/integration --junitxml=...`
   - Frontend L3 unit/component + typecheck + lint: `npm --prefix frontend run typecheck && npm --prefix frontend run lint && npm --prefix frontend test`
   - Static secret & hygiene scan on staged diff.
2. **Full Merge / Release Gate (`< 10 min`):**
   - Start isolated PG 17 container: `docker run --rm -d --name finance-pg-test -e POSTGRES_PASSWORD=test_only_local -e POSTGRES_DB=finance_test -p 54329:5432 postgres:17`
   - Migrations up/down/re-up: `pytest backend/tests/migrations`
   - Concurrency races: `pytest backend/tests/concurrency -v`
   - Backup & restore verification: `pytest backend/tests/ops -v`
   - Frontend production build + secret grep on `.next/`: `npm --prefix frontend run build`
   - Full Playwright E2E against running app + test DB: `npx playwright test` (with `trace: 'retain-on-failure'`, `screenshot: 'only-on-failure'`, `video: 'retain-on-failure'`).
3. **Flakiness Policy:**
   - **Zero blind retries masking financial/concurrency bugs** (`retries: 0` locally, max `1` in CI only to classify infra flakes — any retry-pass on a financial assertion is investigated as a real defect, especially race conditions!).
   - All Playwright waits use explicit locator/response assertions (`waitForResponse`, `toBeVisible`), never arbitrary `waitForTimeout`.

---

## 9. Pass / Fail Exit Gates per Phase

Aligned to the project's phased roadmap (`phases/phases.md`):

| Gate | Project Milestone | Mandatory Passing Criteria | Blockers That Fail the Gate |
|---|---|---|---|
| **G0 — Spec Freeze** | Phase 0–1 (Docs & Planning) | `testing-strategy.md`, `business-rules.md`, `database-schema.md`, `api-contracts.md`, `page-design.md` reviewed; key contradictions resolved (esp. independent row saves, no People page, no Dashboard charts/Today's Collection); open policy defaults tagged. | Unresolved schema contradiction or missing test oracle for any of TC-M01–M12. |
| **G1 — DB & Foundation** | Phase 2–3 (Scaffold, Auth, Migrations) | L2 `migrations` green on PG 17 (`upgrade head` → `downgrade base` → `upgrade head`, `alembic check` clean); direct SQL constraints verified; auth `401`/`403` + cookie flags + CORS green; RLS lockdown verified in DDL. | Any migration failure, missing partial unique index, float column for money, or missing `ON DELETE RESTRICT`. |
| **G2 — Financial Engine** | Phase 4–5 (Calculations, Persons/Loans) | **100% branch coverage** in L1 calculation engine; TC-M01, TC-M05, TC-A01 (NFC/transliteration backend), TC-A07, TC-A09 green. | Even ₹0.01 / 1-paisa mismatch, float usage, or mandatory static duration calculation. |
| **G3 — Collections & Reconciliation** | Phase 6–8 (Daily Collection, Ledger, Closure) | TC-M02, TC-M03, TC-M04, TC-M06, TC-M07, TC-M08, TC-M09, TC-M10, TC-A02, TC-A04, TC-A05 green in L2; L3 component/retry FSM tests green. | Any batch rollback on partial failure, duplicate entry under race, fake entry/interest on completion, or negative remaining balance. |
| **G4 — UI, Reports & Security Hardening** | Phase 9–11 (Dashboard, Reports, Security) | TC-A03 (N+1 `O(1)` query budget), TC-A06 (CSV filter parity + formula-injection sanitization), TC-A08 (negative UI assertions + mobile), TC-M11 (security, bundle scan, error hygiene) green. | Any P0/P1 open defect, secret in `.next/` bundle, unescaped CSV formula, or forbidden Dashboard elements. |
| **G5 — Full E2E & Recovery Sign-Off** | Phase 12 (Release Candidate) | Full Playwright L4 suite (TC-M01–M11 + TC-A01/A02/A06/A08) green on desktop + mobile; **TC-M12 (`pg_dump`/`pg_restore` checksum parity)** green; **0 P0, 0 P1, 0 financial P2 defects** open; complete evidence bundle archived. | Any unrun mandatory scenario, failed restore checksum, or flaky concurrency test. |
| **G6 — Post-Deploy Prod Smoke** | Phase 13 (Vercel + Render + Supabase Go-Live) | Read-only smoke checks on live URLs: frontend loads with `Noto Sans Kannada`, `/health` returns `200`, unauthenticated `/api/v1/*` returns `401`, browser makes **0** calls to `*.supabase.co`, Supabase `public` tables have RLS enabled with zero anon/auth policies, CORS blocks untrusted origins, TLS valid. | Any `500`, CORS failure, exposed Supabase table, or console error on initial load. |

---

## 10. Evidence Preservation Format

For every formal gate run (`G1`–`G6`), store sanitized evidence under `docs/testing/evidence/<YYYYMMDD-HHMMSS>-<gate>-<short-sha>/` (or CI downloadable artifact linked from `phases/current-status.md`; keep heavy videos/dumps out of git unless compressed summary manifests only):

```text
<run-id>/
  summary.json            # Gate ID, git SHA, timestamp (UTC + IST), env, tool versions, pass/fail/skip counts
  summary.md              # Human-readable sign-off table mapping TC-M01..M12 & TC-A01..A10 -> PASS/FAIL/NOT_RUN
  pytest-junit.xml        # L1/L2/L5 machine-readable results
  coverage-engine.xml     # L1 financial engine branch coverage report
  vitest-report.json      # L3 frontend test report
  playwright-report/      # L4 HTML report + traces/screenshots of failures (sanitized!)
  backup-restore-diff.json# TC-M12 baseline vs restored row counts, rupee sums, SHA-256 digests, RTO seconds
  query-budget.json       # TC-A03 SQL statement counts & p95 timings per endpoint
  security-checks.txt     # Bundle secret grep (0 hits), pip-audit/npm audit summary, RLS metadata check
```

**Retention & Integrity Rules:**
- **Never commit** `.dump` files containing real data, `.env` files, cookies, tokens, or HAR files containing auth headers.
- Every `summary.md` explicitly distinguishes `PASS` (verified with artifact), `FAIL` (linked defect ID), `BLOCKED` (reason), and `NOT_RUN` (never omitted or rounded into `PASS`).
- Production sign-off records: Git SHA, Alembic revision ID, operator/reviewer approval, and Supabase key-rotation confirmation check (for keys previously shared outside secret stores).

---

## 11. Critical Edge Cases & Implementation Risks to Enforce Early

Designers, backend engineers, and frontend engineers should prevent these **top 10 high-risk failure modes** before writing code:

1. **Inverted batch transaction (P0 risk):** Do **not** wrap the Daily Collection submission in a single all-or-nothing transaction! Each row persists independently with its own idempotency key so valid rows survive when one row fails (Turn 5/6 user requirement).
2. **Duplicate entries across retry / double-click / concurrency (P0 risk):** Enforce **all three**: disabled submit button + `idempotency_key` table/column + PostgreSQL **partial unique index** `ON collection_entries (loan_id, collection_date) WHERE is_active = true`. Do *not* use a plain `UNIQUE (loan_id, collection_date)` constraint or audited corrections (superseding old rows) will break!
3. **Completion vs Collection race & double-counting (P0 risk):** Always `SELECT ... FOR UPDATE` on the parent `loans` row before inserting a collection entry, superseding an entry, or creating a `completion_adjustments` record. Never insert fake `collection_entries` or fake interest on completion, and never blend `completion_adjustments` silently into Cash Collection reports.
4. **Static duration math leak (P0/P1 risk):** Never derive `repayment_target`, `remaining`, `overdue`, or `completed` from `90` days / `100` days / `3 months` or `loan_date`. Duration is strictly dynamic.
5. **Silent history mutation / deletion (P0 risk):** Never `UPDATE collection_entries SET amount = ...` or `DELETE` financial rows. Use `ON DELETE RESTRICT` FKs and supersede rows (`is_active = false`, `superseded_by_id`, `supersedes_entry_id`, `audit_logs`).
6. **UTC vs IST date drift (P1 risk):** Render/Docker/PostgreSQL servers run in UTC. Comparing `CURRENT_DATE` in SQL or `new Date().toISOString().slice(0, 10)` in JS causes wrong collection dates between **00:00 and 05:30 IST**! Derive business `collection_date` authoritatively on the backend using `ZoneInfo("Asia/Kolkata")`.
7. **Kannada identity & normalization bugs (P1 risk):** Never deduplicate or key borrowers by Kannada name (`ರಮೇಶ್` can belong to two distinct people!). Always normalize input strings to Unicode **NFC** and trim/collapse search whitespace; ship offline English→Kannada phonetic transliteration since operators use English laptop keyboards.
8. **Overpayment & negative balance under concurrency (P0/P1 risk):** Validate remaining balance inside the `FOR UPDATE` lock on `loans` for both new collections and historical amount corrections so `remaining` cannot go negative silently.
9. **CSV formula injection & page-1-only exports (P1 risk):** Export must apply the full filtered query (not just the visible table page) and neutralize cells starting with `=`, `+`, `-`, `@`, `\t`, `\r` (and leading whitespace before them) in text fields without altering pure numeric rupee columns.
10. **Unintended UI/Supabase regressions (P1/P2 risk):** Keep navigation strictly at 6 items (no People Management page), exclude Dashboard "Today's Collection" / progress bars / charts, keep Daily Collection & All Loans as table rows (not cards), keep `supabase.co` completely out of browser code, and enable RLS with zero `anon`/`authenticated` policies on every `public` table.
