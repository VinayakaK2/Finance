# Test Execution Report — Finance Ledger & Daily Collection Management System

> **Document Status:** Final Fresh Verification Report (Post-Remediation)  
> **Owner:** QA & Test Engineering (`e2e-qa`)  
> **Repository:** `/home/antigravity/VinayakaK2/Finance`  
> **Execution Date:** 2026-12-25 (IST business date `2026-12-25`)  
> **Test Target Databases:** Isolated local PostgreSQL 17 Docker container (`finance-test-pg` on `127.0.0.1:55432`):  
> - `finance_ledger_test` for `backend/tests` (`pytest`)  
> - Throwaway `finance_ledger_e2e_test` (UTF-8, `en_US.UTF-8`, migrated to `0002_immutability_triggers`) for live Playwright E2E, invariants, and `TC-M12` backup/restore drill — **dropped immediately after completion**.  
> **Production Supabase (`dudvuoinkdyetcipwknf`):** **Untouched** (0 connections, 0 reads, 0 writes).  
> **Cross-References:** `docs/security/security-audit.md` (`0 open P0/P1/P2`), `docs/testing/code-review.md` (`All P1/P2 closed`).

---

## 1. Executive Summary

All unit, integration, typecheck, lint, production build, Docker image build, secret scan, live full-stack Playwright E2E (`TC-M01`–`TC-M11` + negative UI + CSV formula injection + mobile `390×844` sticky table), ledger invariant verification, and isolated backup/restore drill (`TC-M12`) checks executed cleanly and **PASSED** with **0 `P0`, 0 `P1`, and 0 `P2` defects**.

| Layer / Verification Suite | Total | Passed | Failed | Skipped | Pass Rate | Duration / Notes |
|---|---:|---:|---:|---:|---:|---|
| **Backend Unit & Integration (`pytest --cov=backend/app`)** | 26 | **26** | 0 | 0 | **100%** | `26.29s` · **90%** coverage (`3347` stmts, `341` miss) · 3 warnings |
| **Frontend Unit & Component (`vitest run --run`)** | 37 *(11 files)* | **37** | 0 | 0 | **100%** | `15.86s` |
| **Frontend Typecheck (`tsc --noEmit`)** | 1 | **1** | 0 | 0 | **100%** | 0 errors |
| **Frontend Lint (`eslint .`)** | 1 | **1** | 0 | 0 | **100%** | 0 errors, 1 warning (`DataTable.tsx:47`) |
| **Frontend Production Build (`next build` 16.5.3 Turbopack)** | 13 routes | **13** | 0 | 0 | **100%** | Compiled `3.9s`, TS `4.8s`, static gen `676ms` |
| **Backend Docker Image Build (`backend/Dockerfile`)** | 1 | **1** | 0 | 0 | **100%** | `302626755` bytes (~288.6 MiB); temp image removed immediately |
| **Secret & Bundle Scan (`./scripts/verify_secrets.sh --next-build`)** | 1 | **1** | 0 | 0 | **100%** | `0 findings` (repo + `frontend/.next/static`) |
| **Live Full-Stack Playwright E2E (`frontend/e2e/test_e2e_playwright.py`)** | 12 scenarios + checks | **All PASS** | 0 | 0 | **100%** | Headless `/usr/bin/google-chrome`, live FastAPI + Next.js prod |
| **Global Ledger Invariants (`python -m app.cli verify-invariants`)** | 6 gates | **6/6 PASS** | 0 | 0 | **100%** | `invariant_diff=0.00`, `overpaid_loans=0` |
| **Backup & Restore Drill (`TC-M12`: `backup_db.sh` + `restore_verify.sh`)** | 1 drill | **PASS** | 0 | 0 | **100%** | `69930` bytes dump, exact source vs restored diff = 0 |

---

## 2. Backend Unit & Integration Suite (`pytest`)

Command:
```bash
backend/.venv/bin/pytest backend/tests --cov=backend/app -v
```
Result: **`26 passed, 3 warnings in 26.29s`** · **Total coverage: `90%` (`3347` stmts, `341` miss)**.

### Passing Tests (26/26)
- `backend/tests/integration/test_end_to_end_flows.py::test_health_auth_csrf_rbac_and_lockout` — **PASSED**
- `backend/tests/integration/test_end_to_end_flows.py::test_full_ledger_lifecycle_t01_to_t16` — **PASSED**
- `backend/tests/integration/test_end_to_end_flows.py::test_concurrent_collection_race_ec14` — **PASSED**
- `backend/tests/integration/test_end_to_end_flows.py::test_independent_per_row_partial_fail_keeps_saved_rows_t05` — **PASSED**
- `backend/tests/integration/test_migrations_and_rls.py::test_rls_enabled_on_all_public_tables_zero_policies` — **PASSED**
- `backend/tests/integration/test_migrations_and_rls.py::test_append_only_triggers_and_restrict_fks_and_constraints` — **PASSED**
- `backend/tests/integration/test_secondary_endpoints.py::test_users_password_change_persons_loans_filters_and_cli` — **PASSED**
- `backend/tests/integration/test_security_and_review_fixes.py::test_security_unit_guards_prod_config_csv_and_limiter` — **PASSED**
- `backend/tests/integration/test_security_and_review_fixes.py::test_update_immutability_triggers_sec11` — **PASSED**
- `backend/tests/integration/test_security_and_review_fixes.py::test_owner_protection_must_change_password_logout_csrf_and_invariants` — **PASSED**
- `backend/tests/integration/test_security_and_review_fixes.py::test_reopen_idempotency_replay_csv_parity_filters_and_prune` — **PASSED**
- `backend/tests/integration/test_security_and_review_fixes.py::test_concurrent_complete_vs_collection_race` — **PASSED**
- `backend/tests/unit/test_calculations.py::test_calculations_module_has_zero_db_or_http_imports` — **PASSED**
- `backend/tests/unit/test_calculations.py::test_compute_loan_terms_confirmed_examples[50000.00-5000.00-45000.00-500.00]` — **PASSED**
- `backend/tests/unit/test_calculations.py::test_compute_loan_terms_confirmed_examples[10000.00-1000.00-9000.00-100.00]` — **PASSED**
- `backend/tests/unit/test_calculations.py::test_compute_loan_terms_confirmed_examples[100000.00-10000.00-90000.00-1000.00]` — **PASSED**
- `backend/tests/unit/test_calculations.py::test_compute_loan_terms_fractional_and_rounding_ec06_ec35` — **PASSED**
- `backend/tests/unit/test_calculations.py::test_compute_loan_terms_fixed_deduction_amount_and_errors` — **PASSED**
- `backend/tests/unit/test_calculations.py::test_round_to_step_positive_floor_and_modes` — **PASSED**
- `backend/tests/unit/test_calculations.py::test_balance_completion_and_portfolio_invariant_examples` — **PASSED**
- `backend/tests/unit/test_core_utils.py::test_ist_midnight_boundary_t15` — **PASSED**
- `backend/tests/unit/test_core_utils.py::test_kannada_unicode_normalization_preserves_zwj_zwnj` — **PASSED**
- `backend/tests/unit/test_core_utils.py::test_csv_utf8_bom_kannada_and_formula_sanitization_ec39` — **PASSED**
- `backend/tests/unit/test_core_utils.py::test_strict_money_rejects_raw_floats_and_excess_precision` — **PASSED**
- `backend/tests/unit/test_core_utils.py::test_security_hashing_csrf_and_origin` — **PASSED**
- `backend/tests/unit/test_core_utils.py::test_config_pooler_detection_and_prod_guards` — **PASSED**

### Coverage Highlights (`backend/app`)
- Financial calculations (`calculations/engine.py`): **93%**
- Loans (`loans/service.py` / `router.py` / `models.py`): **95% / 100% / 100%**
- Reports (`reports/service.py` / `router.py`): **98% / 96%**
- Closures (`closures/service.py` / `router.py`): **87% / 100%**
- Collections (`collections/service.py` / `router.py`): **83% / 100%**
- Auth (`auth/dependencies.py` / `router.py` / `service.py`): **100% / 93% / 80%**
- Security/Config/CSV (`core/config.py`, `core/csv_sanitize.py`, `core/unicode_norm.py`, `core/security.py`): **90% / 91% / 89% / 88%**

### Warnings (3 non-blocking)
- `StarletteDeprecationWarning`: `httpx` with `starlette.testclient` (`httpx2` suggested upstream).
- Two Pydantic `UnsupportedFieldAttributeWarning` entries for `alias` (`include_superseded` and `payload`) in integration tests.

---

## 3. Frontend Checks, Build & Docker Verification

| Check | Command | Output |
|---|---|---|
| **Vitest** | `npm test -- --run` | **11/11 test files, 37/37 tests passed** (`15.86s`) |
| **TypeScript** | `npm run typecheck` | **0 errors** |
| **ESLint** | `npm run lint` | **0 errors, 1 warning** (`src/components/data-table/DataTable.tsx:47` `jsx-a11y/role-supports-aria-props` for `aria-description` on `<button>`) |
| **Next.js Build** | `npm run build` | **PASS** — Next.js `16.5.3` (Turbopack), compiled `3.9s`, TypeScript `4.8s`, 13 routes (`/`, `/_not-found`, `/api/v1/[...path]`, `/daily-collection`, `/dashboard`, `/ledger`, `/loans`, `/loans/[loanId]`, `/loans/new`, `/login`, `/reports`, `/settings`) |
| **Docker Build** | `docker build -t finance-ledger-api:verify backend && docker rmi finance-ledger-api:verify` | **PASS** — `Size=302626755` bytes (~288.6 MiB); temp image immediately removed |
| **Secret Scan** | `./scripts/verify_secrets.sh --next-build` | **PASS** — `Secret scan clean (0 findings)` (including `frontend/.next/static`) |

### Vitest Test Files (11/11, 37/37 tests)
- `tests/dashboard-and-login.test.tsx` (2 tests) — **PASSED**
- `tests/settings-and-paise.test.tsx` (3 tests) — **PASSED**
- `tests/daily-collection-view.test.tsx` (2 tests) — **PASSED**
- `tests/submission-queue.test.ts` (3 tests) — **PASSED**
- `tests/money-input.test.tsx` (3 tests) — **PASSED**
- `tests/phonetic-input.test.tsx` (2 tests) — **PASSED**
- `tests/kannada-transliterate.test.ts` (5 tests) — **PASSED**
- `tests/format-inr.test.ts` (6 tests) — **PASSED**
- `tests/bff-proxy.test.ts` (5 tests) — **PASSED**
- `tests/format-date.test.ts` (5 tests) — **PASSED**
- `tests/app-nav.test.ts` (1 test) — **PASSED**

---

## 4. Live Full-Stack Playwright E2E Verification (`frontend/e2e/test_e2e_playwright.py`)

Executed in **real headless Google Chrome (`/usr/bin/google-chrome`)** against:
- Live FastAPI backend: `uvicorn app.main:app --host 127.0.0.1 --port 8000` (`APP_ENV=test`, `SESSION_COOKIE_SECURE=false`, `ALLOWED_HOSTS=localhost,127.0.0.1`, `CORS_ORIGINS=http://127.0.0.1:3000,http://localhost:3000`, ephemeral `SESSION_SECRET_KEY`/`CSRF_SECRET_KEY`, `finance_ledger_e2e_test` migrated to `0002_immutability_triggers`, Owner bootstrapped via `python -m app.cli create-owner`)
- Live Next.js production server: `npm run start -- -H 127.0.0.1 -p 3000` (`BACKEND_INTERNAL_URL=http://127.0.0.1:8000`)
- Ephemeral runtime credentials injected strictly via a temporary `chmod 600` file outside the repo (zero passwords committed).

### Exact End-to-End Execution Log (`ALL_E2E_PASSED`, exit `0`)
| Scenario / Check | Result | Verified Outcome |
|---|---|---|
| **READINESS** | **PASS** | FastAPI & Next.js BFF `/api/v1/health/ready` → `200 {"status": "ready"}` |
| **IST_DATE** | **PASS** | Authoritative IST business date `2026-12-25` |
| **AUTH_REDIRECT** | **PASS** | Unauthenticated `/dashboard` redirected to `/login` |
| **AUTH_INVALID_PW** | **PASS** | Wrong password rejected with HTTP `401` and visible friendly alert (`Invalid username or password.`) |
| **NAV_AND_DASH_GUARDS** | **PASS** | Exact 6 sidebar nav items: `['Dashboard', 'Daily Collection', 'All Loans', 'Ledger', 'Reports', 'Settings']` (no People Management, no Completed Loans nav). Dashboard has **NO** "Today's Collection", **NO** progress bars (`[role=progressbar]` / `<progress>`), **NO** `<canvas>`, **NO** `<svg>` chart (`>36px`). |
| **`TC-M01`** | **PASS** | `+ New Loan` → offline Kannada phonetic input `ramesh` → `ರಮೇಶ್`, extra name `angadi` → `ಅಂಗಡಿ` → `₹50,000`, 10% deduction → preview `₹45,000` disbursed, `₹50,000` target, `₹500` daily, **no fixed duration field** (`expected_duration_days: null`) → created Loan `1`, Unicode Kannada saved and visible in flat `<table>` on `/loans`. |
| **`TC-M02`** | **PASS** | `/daily-collection` renders flat `<table>` (not cards), auto IST date (`25 Dec 2026 (Auto · IST)`), prefilled `500` → confirmation `<dialog>` shows `1 active loan` & `₹500` → confirmed → `Saved` → Loan 1 balance updated to `₹49,500`. |
| **`TC-M03`, `TC-M04`, `TC-M05`** | **PASS** | Used inline `+` repeat-loan button next to `ರಮೇಶ್` to add Loan `2` (`₹20,000`, disbursed `₹18,000`) and Loan `3` (`₹10,000`, disbursed `₹9,000`) → verified 3 independent rows (`Loan #1`, `Loan #2`, `Loan #3`) on `/daily-collection`. Tested `+` increment (`200 → 400`) + custom amount `₹700` (`Custom` badge) on Loan 2 and toggled `Not Paid` (`₹0`, input disabled, `Undo` shown) on Loan 3 → confirm modal listed Paid (`1 loan`), Not Paid (`1 loan`), custom delta, `₹700` total → verified independent balances (`₹49,500`, `₹19,300`, `₹10,000`). |
| **`TC-M06`** | **PASS** | Backdated collection drawer on Loan 1 (`₹500` for `2026-12-23` IST) → verified `Backdated` badge, separate `Payment Date` (`23 Dec 2026`) vs `Recorded At (IST)` (`25 Dec 2026`), and Loan 1 remaining updated to `₹49,000` (`₹1,000` recorded). |
| **`TC-M07`** | **PASS** | Created `ಮಹೇಶ್` (`mahesh` phonetic input) `₹50,000` loan (id `4`), recorded `₹40,000` (`₹20,000` backdated + `₹20,000` today) → `Mark Completed & Reconcile` previewed **`₹10,000`** adjustment + `"No fake daily collection entries"` / `"not a cash entry"` notice → `Confirm Completion` stayed **disabled** until both reason (`>=3` chars) and checkbox were filled/checked → after confirm: recorded remained `₹40,000`, adjustment `₹10,000`, accounted `₹50,000`, remaining `₹0`, **removed from `/daily-collection`**, visible in `/loans` (`Completed`), `/ledger` (`Completion Adj.` non-cash), `/reports`, and separated on `/dashboard` (`Recorded Collections` vs `Completion Adjustments`). |
| **`TC-M08`** | **PASS** | Exact same `Idempotency-Key` replay returned same `entry.id` with `X-Idempotent-Replay: true`; different key for same `(loan_id, date)` blocked with HTTP **`409`**. |
| **`TC-M09`** | **PASS** | Playwright `page.route` forced HTTP `500` on `ಗಣೇಶ್` (`ganesh`) while `ಸುರೇಶ್` (`suresh`) succeeded → `ಸುರೇಶ್` stayed `Saved`, `ಗಣೇಶ್` marked `Failed`, persistent banner showed `1 saved · 1 failed` with `Retry Failed (1)` → lifted route intercept → clicked `Retry Failed (1)` → verified **only `ganesh_loan_id` was POSTed** (not `suresh`), succeeded `201` (`Saved`), **0 duplicate entries** in DB. |
| **`TC-M10`** | **PASS** | `ThreadPoolExecutor` concurrent races: **Race A** (duplicate date race) → `[201, 409]`; **Race B** (completion vs collection race) → `complete=200, collect=409` (run 2: `complete=409, collect=201`), exact invariant `recorded + adjustment + remaining = 10000.00` both runs! |
| **`TC-M11`** | **PASS** | Unauthenticated `GET /api/v1/loans` → `401`. `OPERATOR` account allowed `GET /api/v1/loans` (`200`), blocked (`403`) on `GET /api/v1/auth/users`, `PATCH /api/v1/settings`, and `GET /api/v1/audit`. Raw JSON float rejected **`400 INVALID_DECIMAL`** (documented API contract); negative loan/collection rejected **`422`**. **0 `supabase.co` browser requests, 0 uncaught page errors, 0 React hydration warnings, 0 app console errors** (1 `P3` `/favicon.ico` 404 noted below). |
| **CSV Formula Injection** | **PASS** | Created borrower `ರವಿ` with `extra_name="=1+1"` and loan `notes="+SUM(A1:A2)"`; downloaded `loan-wise-2026-12-25.csv` (`1213 bytes`) via `/reports` UI → starts with UTF-8 BOM (`\xef\xbb\xbf`), preserves Kannada `ರವಿ`, and neutralizes `=1+1` as `'=1+1` (zero raw `,=1+1` cells). |
| **Mobile `390×844`** | **PASS** | `/daily-collection`: `docOverflow=0`, `tableOverflow=588`, `position=sticky`, `scrolled=220`, `beforeLeft=1`, `afterLeft=1`. `/loans`: `docOverflow=0`, `tableOverflow=563`, `position=sticky`, `scrolled=220`, `beforeLeft=1`, `afterLeft=1`. Zero body horizontal overflow; sticky borrower column remains pinned at `1px`. |

---

## 5. Global Ledger Invariants & Backup/Restore Drill (`TC-M12`)

### `python -m app.cli verify-invariants` (Populated `finance_ledger_e2e_test`)
```json
{
  "total_loans": 10,
  "total_loan_amount": "192000.00",
  "total_disbursed": "172800.00",
  "total_repayment_target": "192000.00",
  "total_recorded_collections": "42170.00",
  "total_completion_adjustments": "20000.00",
  "active_outstanding": "129830.00",
  "invariant_diff": "0.00",
  "dangling_superseded_entries": 0,
  "completed_loans_without_active_adjustment": 0,
  "active_loans_with_active_adjustment": 0,
  "loan_terms_mismatch": 0,
  "overpaid_loans": 0
}
```
Arithmetic check: `42170.00 + 20000.00 + 129830.00 = 192000.00` (`invariant_diff = 0.00`).

### `./scripts/backup_db.sh` + `./scripts/restore_verify.sh --compare-url`
- Logical dump created via `docker (postgres:17)` custom format (`69930 bytes`, temp directory `chmod 700` deleted immediately after).
- SHA-256 checksum verified: `OK`.
- Restored into disposable `--network none` PostgreSQL 17 container (`pg_restore --no-owner --no-acl --exit-on-error`).
- Exact table row counts matched source 1:1 (`alembic_version=1`, `audit_logs=39`, `business_settings=1`, `collection_entries=10`, `completion_adjustments=2`, `idempotency_keys=22`, `loan_status_history=12`, `loans=10`, `persons=8`, `sessions=7`, `users=2`).
- `FIN_TOTALS|loan_amount=192000.00|disbursed=172800.00|target=192000.00|recorded=42170.00|adjustments=20000.00|active_outstanding=129830.00|overpaid_loans=0|invariant_diff=0.00`
- `COLLECTION_META|active_not_paid_cnt=1|max_date=2026-12-25|max_created_at=2026-12-25 08:01:08.901296+00`
- `UNICODE_CHECK|persons=8|non_ascii_names=8|non_nfc_names=0`
- Verdict: **`PASS: Restored backup matches source row counts, financial totals, and Unicode checks exactly.`**

---

## 6. Visual Evidence Screenshots (`docs/testing/evidence/`)

All 7 screenshots were captured from the live Next.js production server rendered in headless Google Chrome and visually inspected:

| File | Viewport | Size | Visual Inspection Summary |
|---|---|---|---|
| `docs/testing/evidence/dashboard-desktop.png` | `1440×900` | `148 KB` | Exact 6 nav items, crisp Kannada text, plain-text summary separating Recorded (`₹41,700`) vs Adjustments (`₹10,000`), zero charts/progress bars/Today's Collection. |
| `docs/testing/evidence/daily-collection-desktop.png` | `1440×900` | `132 KB` | Flat semantic `<table>`, auto IST date, `Loan #1/#2/#3` repeat loans, `Custom` (`₹700`) and `Not Paid` (`₹0`) badges, pending `₹150`/`₹120` rows, sticky bottom submit bar. |
| `docs/testing/evidence/daily-collection-mobile.png` | `390×844` | `74 KB` | Zero body overflow, mobile hint text, sticky borrower column pinned during horizontal scroll, full-width sticky bottom submit button. |
| `docs/testing/evidence/all-loans-desktop.png` | `1440×900` | `138 KB` | Flat register showing all 6 loans (5 Active, 1 Completed), inline `+` repeat-loan icon, independent balances, Indian comma formatting. |
| `docs/testing/evidence/loan-detail-reconciled.png` | `1440×900` | `145 KB` | `ಮಹೇಶ್` (`LN-000004`) Completed: `₹40,000` recorded cash (`Backdated` + `Custom` badges), `₹10,000` Completion Adj. (`Not a cash entry`), `₹50,000` accounted, `₹0` remaining. |
| `docs/testing/evidence/ledger-desktop.png` | `1440×900` | `247 KB` | Chronological unified history clearly separating `Recorded Cash Paid: ₹41,700`, `Not Paid: 1`, and `Completion Adj. (non-cash): ₹10,000`. |
| `docs/testing/evidence/reports-desktop.png` | `1440×900` | `144 KB` | `Loan-wise Collection` tab across all 6 loans, filter bar, 7 report tabs, `Export CSV (6)` button, aligned INR totals. |

---

## 7. Defect & Minor Observation Log

**Open `P0` / `P1` / `P2` Defects: `0`.**

Non-blocking `P3` UX / polish observations surfaced during real-browser QA:

1. **`QA-P3-01` — Missing `/favicon.ico` returns HTTP `404` (`frontend/src/app/`)**:  
   Confirmed via CDP `Network.responseReceived` (`http://127.0.0.1:3000/favicon.ico` → `404`) and Chrome console log. No `public/` or `src/app/icon.svg` exists yet. *Suggestion:* Add a minimal `frontend/src/app/icon.svg` so browser tab icons load cleanly with zero 404 console noise.
2. **`QA-P3-02` — ESLint warning on `aria-description` (`frontend/src/components/data-table/DataTable.tsx:47`)**:  
   `jsx-a11y/role-supports-aria-props` flags `aria-description="Sortable"` on `<button>` (0 errors, 1 warning). *Suggestion:* Keep `aria-sort` on `<th>` and omit `aria-description` (or use screen-reader text) for zero ESLint warnings.
3. **`QA-P3-03` — Ledger `LOAN CREATED` `Eff. Date` displays `changed_at` IST date rather than `loan_date` (`backend/app/modules/ledger/service.py:66`)**:  
   On `ledger-desktop.png`, loans `LN-000001` (`ರಮೇಶ್`) and `LN-000004` (`ಮಹೇಶ್`) were dated `22 Dec 2026`, yet the `LOAN CREATED` ledger row displays `Eff. Date: 25 Dec 2026` (the creation timestamp date in IST). Intentional per `loan_status_history.changed_at`, though using `l.loan_date` or labeling `Event Date` avoids minor confusion for backdated loan entry.
4. **`QA-P3-04` — Zero `Adj.` cell formatting inconsistency (`all-loans` vs `reports`)**:  
   `All Loans` displays `—` when `completion_adjustment == 0.00`, while `Reports → Loan-wise Collection` displays `₹0` in purple. Aligning on one style (`—` recommended for visual calm) is a minor polish item.
5. **`QA-P3-05` — Vitest jsdom warning on HTML5 `<search>` tag (`daily-collection-view.test.tsx`)**:  
   jsdom logs `The tag <search> is unrecognized in this browser` during Vitest unit runs. Real Chromium renders `<search>` cleanly with zero console warnings.

---

## 8. Cleanup Verification

- FastAPI (`127.0.0.1:8000`) & Next.js (`127.0.0.1:3000`) test servers stopped cleanly (ports confirmed closed).
- Temporary throwaway DB `finance_ledger_e2e_test` dropped (`WITH (FORCE)`).
- Temporary env file `/tmp/e2e_env.sh` and temporary `TC-M12` backup directories deleted.
- Temporary Docker image `finance-ledger-api:verify` removed (`docker rmi`).
- Note: `frontend/src/` and `backend/app/` were **not** modified by `e2e-qa`.
