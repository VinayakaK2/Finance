# Independent Code Review — Finance Ledger & Daily Collection Management System

> **Reviewer:** Agent 11 (`reviewer`) — Independent Read-Only Review  
> **Scope:** Part 1 (`backend/`, `backend/Dockerfile`, `render.yaml`, `scripts/`, `docs/api/api-contracts.md`) & Part 2 (`frontend/`)  
> **Date:** 2026-12-25  
> **Status:** Findings ready for author remediation (no code/tests/scripts modified by reviewer)

---

## Executive Summary

| Severity | Part 1 (Backend / Infra / Scripts / Contracts) | Part 2 (Frontend / BFF) | Total |
|---|---:|---:|---:|
| **P0 (Release Blocker)** | 0 | 0 | **0** |
| **P1 (Critical Functional / Integrity)** | 3 *(1 shared cross-stack)* | 2 *(1 shared cross-stack)* | **4 unique** |
| **P2 (Major Correctness / Reliability / Perf)** | 11 | 6 | **17** |
| **P3 (Minor / Maintainability / Edge Case)** | 5 | 3 | **8** |

**Overall Assessment:** The core financial architecture is genuinely strong — zero floating-point money math on both stacks, exact `ROUND_HALF_UP` / `BigInt` paise arithmetic, dynamic loan duration, separate non-cash `completion_adjustments`, immutable 3-step supersede corrections with consistent lock ordering, independent per-row Daily Collection persistence, strict RLS/trigger lockdown, and clean offline Kannada transliteration with negative UI assertions honoured.

However, **4 unique P1 bugs** must be fixed before sign-off (one of which — `scripts/restore_verify.sh` — silently hides a broken financial reconciliation query and falsely reports `PASS`, and another — `"ENGLISH"` in `default_kannada_input_mode` — causes `PATCH /api/v1/settings` to always return `422`).

---

## What Passed Verification (Confirmed Strengths)

- **Zero float math in financial paths:** Backend `rg` confirms `float` appears only in `backend/app/core/middleware.py:45,48` (monotonic rate-limit timestamps). `backend/app/core/money.py:15-65` rejects raw JSON floats (`400 INVALID_DECIMAL`), bools, scientific notation, commas, and `>2` decimal places. Frontend `rg` confirms zero `parseFloat`, zero `toFixed`, and zero `Number()` calls on money/percentages (`BigInt` paise used throughout `frontend/src/lib/format-inr.ts`).
- **Exact rounding & upfront deduction:** `backend/app/modules/calculations/engine.py:33-168` uses `Decimal` + `ROUND_HALF_UP` and keeps `deduction_amount + disbursed_amount == loan_amount`, enforced by DB CHECK `ck_loans_disbursed_math`.
- **Dynamic duration:** Zero `90`/`100`-day or 3-month math anywhere in outstanding or completion logic (`engine.py:178-235`, `loans/service.py`, `collections/service.py`, `closures/service.py`).
- **Completion adjustments (zero fake entries):** `closures/service.py:54-205` writes strictly to `completion_adjustments` (even `"0.00"` on exact match), locks `loans` `FOR UPDATE`, validates `expected_version` and `expected_recorded_collected`, and never synthesizes fake `collection_entries` or fake interest.
- **`NOT_PAID` invariant:** Enforced in Pydantic (`collections/schemas.py:97-103,126-132`) and PostgreSQL (`ck_collection_entries_amount_status`: `status = 'NOT_PAID' AND amount = 0`).
- **Backdated entries & IST handling:** `backend/app/core/clock.py:6-40` derives IST dates safely; `collections/service.py:362-398` rejects future dates (`> today_ist`) and dates `< loan_date`, auto-computes `is_backdated = (coll_date < today)`, and preserves UTC `created_at`. Frontend `format-date.ts` avoids `new Date("YYYY-MM-DD")` UTC-shift bugs.
- **3-step supersede correction:** `collections/service.py:488-654` locks parent `loans` first, verifies `ACTIVE` loan + `is_active` entry + overpayment guard, inserts inactive replacement, deactivates & links old entry, then activates replacement (no partial unique index collision).
- **Independent per-row persistence:** Backend commits one isolated DB transaction per `POST /api/v1/collections`. Frontend `submission-queue.ts` runs bounded concurrency (3) without batch rollback and retains exact `Idempotency-Key` for transient retries.
- **Database security & integrity:** `0001_initial_schema.py` enables RLS with zero permissive policies on all 10 tables plus `alembic_version`, revokes privileges from `PUBLIC`/`anon`/`authenticated`, uses `ON DELETE RESTRICT` on all FKs, and installs append-only/no-delete triggers on `audit_logs`, `loan_status_history`, `collection_entries`, and `completion_adjustments`.
- **Frontend discipline & negative UI assertions:** Exactly 6 nav items in `AppShell.tsx:28-35` (no People Management, no Completed Loans nav), plain-text Dashboard (no Today's Collection, no progress bars, no charts), flat semantic `<table>` rows, zero `dangerouslySetInnerHTML`, zero `localStorage`/`sessionStorage`, zero `NEXT_PUBLIC_` secrets, zero `supabase.co` URLs, zero mock data in `frontend/src/`.
- **Offline Kannada input & IME safety:** `kannada-transliterate.ts` is 100% offline; `PhoneticTransliterationInput.tsx:182-188` properly guards `isComposing` and `keyCode === 229`, handles `Alt+K`, blocks `Enter` from submitting parent forms, and offers a non-mutating blur suggestion chip.
- **CSV export filter parity:** Both JSON report responses and CSV exports route through `_execute_report(...)` (`backend/app/modules/reports/service.py:860-908`), and all 7 `numeric_indices` sets match their header positions exactly.

---

## P1 Findings (Critical — Fix Before Release)

### P1-1 — `scripts/restore_verify.sh` references non-existent `persons.display_name`, silently skipping financial invariant & Unicode checks
- **Location:** `scripts/restore_verify.sh:182, 191-201, 210-214`
- **Owner:** `devops` / `scripts`
- **Defect:** `public.persons` uses column `name_kn` (not `display_name`). Line 182 (`WHERE display_name ~ '[^\x00-\x7F]'`) **always fails** in PostgreSQL. Lines 191–201 catch the non-zero exit and silently fall back to printing table row counts only — **exiting `0` (`PASS`) without verifying `FIN_TOTALS`, `invariant_diff = 0.00`, `COLLECTION_META`, or `UNICODE_CHECK`!** Furthermore, `--compare-url` (lines 210–214) runs `VERIFY_SCRIPT` with no fallback and fails completely.
- **Fix:** Replace `display_name` with `name_kn` (and optionally also check `extra_name`), remove the silent fallback that masks SQL errors, and explicitly assert `invariant_diff=0.00` (exit non-zero otherwise). Add an automated test running `backup_db.sh` + `restore_verify.sh` against the populated test DB.

### P1-2 — `update_user` allows self-demotion or removing the last active `OWNER`
- **Location:** `backend/app/modules/auth/service.py:371-395`
- **Owner:** `backend`
- **Defect:** `update_user` prevents an Owner from deactivating themselves (line 371), but allows changing `role` from `"OWNER"` to `"OPERATOR"` (self-demotion) or deactivating/demoting the last active `OWNER` via another Owner account or self-edit, permanently locking out all `OWNER`-only endpoints (`settings`, `auth/users`, `audit`, `reopen`).
- **Fix:** Inside the `with_for_update()` transaction, if the target user is currently an active `OWNER` and the update sets `role == "OPERATOR"` or `is_active is False`, lock/count remaining active `OWNER` rows (`id != user.id`) and raise `422 VALIDATION_ERROR` if count is `0` (and disallow self-demotion explicitly).

### P1-3 — Cross-stack contract break: `default_kannada_input_mode = "ENGLISH"` fails with HTTP `422`
- **Location:**
  - Frontend: `frontend/src/app/(app)/settings/page.tsx:481-483, 503, 601-618`, `frontend/src/lib/api-types.ts:11, 201`, `frontend/src/features/loans/NewLoanModal.tsx:60-61`
  - Backend / DB: `backend/app/modules/settings/schemas.py:23, 60`, `backend/app/modules/settings/models.py:48`, `backend/alembic/versions/0001_initial_schema.py:230`
- **Owner:** `frontend` (or `backend` + DB migration if `"ENGLISH"` is desired)
- **Defect:** The Settings UI exposes an `"English (EN)"` radio option that submits `default_kannada_input_mode: "ENGLISH"` to `PATCH /api/v1/settings`. Backend Pydantic schema and DB CHECK `ck_business_settings_kannada_mode_enum` accept only `('PHONETIC', 'NATIVE')`, so saving always returns `422 VALIDATION_ERROR`.
- **Fix:** Align on a single contract. Fastest fix (no schema migration): remove `"ENGLISH"` from `BusinessSettingsDTO.default_kannada_input_mode` / Settings radio group and keep `PHONETIC | NATIVE` (or add a migration + schema update if English-default persistence is required).

### P1-4 — `ChangePasswordDialog` wipes `businessDate` to `""`, breaking dates across the app until reload
- **Location:** `frontend/src/app/(app)/settings/page.tsx:276-280`, `frontend/src/components/providers/AppProviders.tsx:91`
- **Owner:** `frontend`
- **Defect:** After password change, `ChangePasswordDialog` calls `onSuccess({ user: res.user, csrf_token: res.csrf_token, business_date: "" })`. `setAuthenticatedSession` executes `setBusinessDate("")`. Because `""` is non-nullish, `businessDate ?? getTodayIst()` in `AppShell.tsx:183`, `reports/page.tsx:55`, `BackdatedEntryDrawer.tsx:76`, and `NewLoanModal.tsx:55` evaluates to `""`, rendering `"—"` in the header and breaking date bounds / presets until a full page refresh.
- **Fix:** In `SettingsPage`, pass `business_date: existingBusinessDate ?? getTodayIst()` (or in `AppProviders.setAuthenticatedSession`, only call `setBusinessDate` when `session.business_date` is truthy).

---

## P2 Findings (Major)

### Part 1 — Backend / Infra / Scripts

1. **P2-1 (`backend/app/cli.py:173`) — `verify-invariants` omits `overpaid_loans` from pass/fail gate & misses active-loan adjustment check:**  
   Line 173 computes `ok = diff == Decimal("0.00") and dangling_superseded == 0 and completed_without_adj == 0`, ignoring `overpaid_loans` (line 169). It also fails to check for `ACTIVE` loans carrying an active `completion_adjustments` row, or `deduction_amount + disbursed_amount != loan_amount` / `repayment_target != loan_amount`.  
   *Fix:* Add `and overpaid_loans == 0`, add `active_loans_with_adjustment` and `loan_terms_mismatch` checks, and gate `ok` on all of them.

2. **P2-2 (`backend/app/modules/loans/service.py:438-444`) — `get_loan_detail` silently truncates `collection_entries` at 200 rows:**  
   Calls `get_loan_collections(..., page=1, page_size=200).items` with no pagination or truncation indicator. Long-running loans (or loans with superseded entries) silently hide history in Loan Detail.  
   *Fix:* Either paginate collection history via `GET /api/v1/loans/{loan_id}/collections` in the UI (recommended) and/or include `collection_entries_total` in `LoanDetailDTO`.

3. **P2-3 (`backend/app/modules/persons/router.py:39`) — `GET /api/v1/persons/{person_id}` silently truncates loans at 100:**  
   `list_loans(db, person_id=person_id, page=1, page_size=100).items` drops loans beyond 100 for high-volume repeat borrowers.  
   *Fix:* Expose pagination params or return `total_loans` warning if truncated.

4. **P2-4 (`backend/app/modules/collections/service.py:412-415, 549-551`, `backend/app/modules/settings/service.py:65-66`) — Enabling `allow_overpayment_override` breaks `SUM(R) == SUM(C) + SUM(U) + SUM(B)`:**  
   Overpayments push `recorded_collected > repayment_target`, while `engine.py:194-195`, `loans/service.py:181`, and `reports/service.py:69` clamp `remaining` to `0.00`, causing negative `invariant_diff` and blocking closure with `OVERPAYMENT_ANOMALY`.  
   *Fix:* Either prevent enabling `allow_overpayment_override` until an explicit overpayment/refund accounting bucket is designed, or surface `overpaid_excess` separately in balance/dashboard/invariants.

5. **P2-5 (`backend/app/modules/auth/service.py:99-140`) — Non-atomic `failed_login_attempts` increment & pre-password status leakage:**  
   `User` is queried without `with_for_update()`, allowing parallel brute-force requests to race and bypass `login_lockout_threshold`. Also returns `403 ACCOUNT_DISABLED` and `429 ACCOUNT_LOCKED` before checking the password (account-state enumeration).  
   *Fix:* Lock `User` row with `with_for_update()` (or use atomic SQL `UPDATE ... RETURNING`) and consider uniform failure timing/ordering for disabled accounts.

6. **P2-6 (`backend/app/core/middleware.py:29-38, 41-63`, `backend/Dockerfile:57`) — Spoofable `X-Forwarded-For` leftmost IP & unbounded `InMemoryRateLimiter` growth:**  
   `get_client_ip` takes `xff.split(",", 1)[0]` (client-spoofable leftmost hop), letting attackers bypass login rate limiting and grow `self._hits` infinitely because stale keys are never deleted. Also `Dockerfile:57` uses `--proxy-headers` without configuring `--forwarded-allow-ips` (uvicorn defaults to `127.0.0.1`).  
   *Fix:* Extract the trusted hop behind Render's proxy (document `FORWARDED_ALLOW_IPS`), and periodically evict empty/expired keys with a max-key cap in `InMemoryRateLimiter`.

7. **P2-7 (`backend/app/modules/reports/service.py:860-908`) — Unbounded in-memory report loading & silent 100k CSV truncation:**  
   `get_report` loads the entire report result into Python memory via `_execute_report` before slicing a single page via `_paginate_list` (OOM risk on `0.5c-512mb` Render container as history grows). `export_report_csv` silently truncates at `CSV_EXPORT_LIMIT = 100_000` with no header/warning.  
   *Fix:* Push `LIMIT`/`OFFSET` and aggregate totals into SQL for JSON endpoints; stream CSV rows with `StreamingResponse`; return `422` or an `X-Export-Truncated: true` header if hitting the export limit.

8. **P2-8 (`loans/service.py:142-157`, `collections/service.py:153-158`, `persons/service.py:66-71, 134-139`, `reports/service.py:301-309, 584-598`, `ledger/service.py:173-199`) — Unfiltered full-table CTE aggregations & double 3-way `UNION ALL` in `ledger`:**  
   These queries aggregate all rows in `collection_entries` across every loan before joining filtered loans (e.g., `get_person_summary` scans all loans' collections just to fetch one person). `get_unified_ledger` runs its full 3-way `UNION ALL` twice per request (summary + page rows) with filters only outside the CTE.  
   *Fix:* Push predicates (`person_id`, `loan_id`, `status = 'ACTIVE'`, `date_from`/`date_to`, `is_active = true`) inside the CTEs/UNION branches (or paginate loans first for non-aggregate sorts).

9. **P2-9 (`backend/app/modules/idempotency/service.py:18, 69-148`) — `expires_at` (90-day TTL) is never enforced or purged:**  
   `idempotency_keys.expires_at` is stored and indexed, yet never checked during claims and no cleanup CLI/task exists for expired `idempotency_keys` or expired/revoked `sessions` (unbounded table growth).  
   *Fix:* Add a `purge-expired` CLI command (scheduled via cron/Render job) and reclaim/expire keys past `expires_at`.

10. **P2-10 (`backend/app/core/db.py:47-56`) — Supavisor Transaction Pooler (`:6543`) skips `timezone=UTC` and timeouts:**  
    When `cfg.disables_prepared_statements` is `True`, startup `options` (`timezone=UTC`, `statement_timeout=10000`, `lock_timeout=3000`, `idle_in_transaction_session_timeout=15000`) are omitted completely.  
    *Fix:* Set `statement_timeout` and `lock_timeout` via `SET LOCAL` per transaction (or verify role-level defaults on Supabase when deploying on `:6543`).

11. **P2-11 (`backend/app/core/csv_sanitize.py:31-40`) — Formula-injection bypass with `" \t=..."` or leading `\n`/`\x0b`/`\x0c`:**  
    `_neutralize_formula` checks `text[0]` against `("=", "+", "-", "@", "\t", "\r")`, then checks `text.lstrip(" ")[0]` against `("=", "+", "-", "@")`. A cell starting with `" \t=cmd"` or `"\n=cmd"` slips through unprefixed.  
    *Fix:* Add `"\n"`, `"\x0b"`, `"\x0c"` to `_FORMULA_PREFIXES` and strip `" \t\r\n\x0b\x0c"` before checking `("=", "+", "-", "@")`.

### Part 2 — Frontend & BFF Proxy

12. **P2-12 (`frontend/src/app/api/v1/[...path]/route.ts:45-55, 57-66, 174`) — BFF proxy path-traversal hardening & spoofable `x-forwarded-proto` cookie stripping:**  
    - `buildTargetUrl` runs `encodeURIComponent(s)` per segment, which leaves `"."` and `".."` untouched so `new URL(...)` resolves dot-segments outside `/api/v1/`.  
    - `rewriteSetCookieForHost` strips `; Secure` whenever raw `x-forwarded-proto !== "https"` (fragile on multi-hop comma-separated headers like `"https, http"`, and would break `__Host-` cookies in browsers if spoofed or misconfigured).  
    *Fix:* Explicitly reject `.`, `..`, `%2e`, `%2f`, and `\` segments with `400`; split `x-forwarded-proto` on `,` (take first trimmed token) and strip `; Secure` **only** when `process.env.NODE_ENV !== "production"` (or strict localhost dev check).

13. **P2-13 (`BackdatedEntryDrawer.tsx:115, 188, 242, 311`, `AuditedCorrectionDrawer.tsx:179`, `NewLoanModal.tsx:627`) — BigInt `/ 100n` truncates paise:**  
    Dividing paise by `100n` with `BigInt` integer division silently discards fractional paise (e.g. `75938n` → `"759"`, losing `.38`).  
    *Fix:* Export `paiseToPlainRupeeInput` from `frontend/src/lib/format-inr.ts` (matching `DailyCollectionView.tsx:63-69`) and replace all 6 `/ 100n` string conversions.

14. **P2-14 (`frontend/src/features/daily-collection/DailyCollectionView.tsx:434, 612-617, 635, 671-678`) — Three Daily Collection state edge bugs:**  
    - Lines 434 & 635 coerce blank/invalid `amountRaw` via `parsePositiveRupeeInput(...) ?? 0n`, sending `status: "PAID", amount: "0.00"` instead of blocking confirmation client-side.  
    - Lines 671–678 handle `ALREADY_RECORDED_FOR_DATE` by setting `saveState: "recorded"` without populating `savedEntry` or invalidating `["daily-collection"]`, so the `Correct` link never appears and the rejected draft amount stays displayed instead of the server's actual entry.  
    - Lines 612–617 never clear `submissionBatchIdRef.current` after a batch completes, reusing the same `client_submission_id` for unrelated later batches on the same tab.  
    *Fix:* Flag blank/`null` `PAID` rows in `openConfirmModal`; invalidate `["daily-collection"]` (or fetch entry) on `ALREADY_RECORDED_FOR_DATE`; reset `submissionBatchIdRef.current = ""` when starting a new non-retry batch.

15. **P2-15 (`frontend/src/app/(app)/reports/page.tsx:58-59`) — `active-outstanding` and `loan-wise` default to current month only:**  
    `dateFrom` defaults to `startOfMonthIst(todayIst)` globally across all 7 tabs, so switching to `Active Outstanding` or `Loan-wise Collection` hides all loans started in previous months unless the operator manually clicks `All Time`.  
    *Fix:* Default `dateFrom`/`dateTo` to empty (All Time) when viewing portfolio-snapshot tabs (`active-outstanding`, `loan-wise`).

16. **P2-16 (`frontend/src/features/loans/NewLoanModal.tsx:60, 86`) — Hardcoded `"10"` / `"KN"` locked in if `settings` loads after mount:**  
    Navigating directly to `/loans/new` before `["settings"]` finishes initializes `deductionValueRaw` to `"10"` and ignores the fetched business setting (e.g. `8%`).  
    *Fix:* Use `deductionValueOverride: string | null` (matching the clean `dailyAmountOverride` pattern on line 87) and derive the default from `settings` during render.

17. **P2-17 (`frontend/src/app/(app)/loans/[loanId]/page.tsx:614, 748-752`) — `overpayment_anomaly` silently disables Confirm with misleading hint:**  
    No banner renders when `preview.overpayment_anomaly` is `true`, and line 749 instructs the user to enter a reason and check the box even though the button stays disabled.  
    *Fix:* Render an `<ErrorBanner>` explaining that recorded collections exceed the repayment target and manual review is required.

---

## P3 Findings (Minor / Maintainability / Contract Drift)

### Part 1 — Backend / Infra / Contracts

1. **P3-1 (`backend/app/modules/auth/router.py:117, 122`) — Broad `except Exception:` in `logout` & missing CSRF header check:** Catch `AppError` only (don't swallow DB failures), hoist deferred import `resolve_session` to module top, and consider requiring `X-Requested-With` / `X-CSRF-Token` on `logout` in addition to `enforce_origin_check`.
2. **P3-2 (`ledger/service.py:56-70, 145`, `loans/service.py:127-128`, `reports/service.py:414, 566-569`) — Unvalidated filter enums, missing `date_from > date_to` check, `LOAN_CREATED` business date, and `INNER JOIN` discrepancy:**  
   - Unknown `event_type`, `sort_by`/`sort_dir`, and `status` silently fall back instead of returning `422`.  
   - `date_from > date_to` is never rejected across `loans`, `ledger`, `audit`, or `reports`.  
   - `ledger/service.py:145` uses `changed_at` (IST entry date) for `LOAN_CREATED` instead of `l.loan_date` (confirm intended behavior for backdated loans).  
   - `reports/service.py:414` uses `INNER JOIN completion_adjustments` (unlike `LEFT JOIN` in `get_dashboard_summary`), hiding an orphaned completed loan lacking an active adjustment row.
3. **P3-3 (`audit/service.py:15-25`, `audit/router.py:20, 22`) — Minor redaction & param bounds:** Add `current_password`, `new_password`, `secret`, `database_url` to `_SENSITIVE_KEYS` (parity with `logging.py`); add `gt=0` to `entity_id` and `actor_user_id`.
4. **P3-4 (`render.yaml:47-128`, `config.py:62,68`, `pyproject.toml:10-20`, `loans/service.py:683`, `docs/api/api-contracts.md:82,315,336`) — Config drift, unpinned deps, dead code & doc inconsistencies:**  
   - Unused `render.yaml` vars: `DEFAULT_DEDUCTION_PERCENT`, `RUN_MIGRATIONS_ON_STARTUP`, `AUTH_MODE`, `PASSWORD_HASH_SCHEME`, `BACKEND_BASE_URL`, `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_TRACES_SAMPLE_RATE`.  
   - Unused `config.py` fields: `allowed_hosts` (`TrustedHostMiddleware` not mounted) and `api_rate_limit_per_minute` (not wired).  
   - `render.yaml:68,70` sets `DB_POOL_SIZE=5` + `DB_MAX_OVERFLOW=5` (10 total) vs `config.py` `3 + 2 = 5`; tight on Supabase Session Pooler connection cap when running backups/migrations.  
   - `backend/pyproject.toml` uses open ranges without a pinned lockfile/hashes.  
   - Unused dead code: `loans/service.py:683` (`get_loan_count_for_invariant`) and `idempotency_keys.status == 'FAILED'` branch (`idempotency/service.py:143-148`).  
   - `docs/api/api-contracts.md:82` lists `503 DATABASE_UNAVAILABLE`, whereas line 315 & `main.py:198` return `503 {"status": "degraded"}`. Line 336 says "Revokes other sessions", whereas `auth/service.py:283` revokes all sessions and creates a new one (net equivalent; clarify wording).
5. **P3-5 (`collections/service.py:520-560`, `closures/service.py:96, 220-237`, `loans/models.py:47`) — Minor domain edge cases:**  
   - `correct_collection_entry` permits no-op corrections (`old status/amount == new status/amount`).  
   - `reopen_loan` checks `allow_reopen_completed_loan` before `claim_idempotency_key` (network retry after disabling policy gets `403` instead of replaying `200`).  
   - `complete_loan` does not check `settings.max_backdate_days` on `closure_date` (confirm intent).  
   - `loans` table CHECK enforces `repayment_target > 0` rather than `repayment_target = loan_amount` (app always enforces equality).

### Part 2 — Frontend

6. **P3-6 (`frontend/src/lib/api-types.ts:168, 343`, `frontend/src/app/(app)/ledger/page.tsx:35-44, 111-128`) — Minor DTO type drift & ledger filter/badge gaps:**  
   - `LoanStatusHistoryDTO.reason` should be `string | null` (`loans/schemas.py:20`).  
   - `AuditLogItemDTO.entity_id` should be `number | null` (`audit/schemas.py:14`).  
   - `ledger/page.tsx`: `EVENT_TYPES` omits `LOAN_REOPENED`; `CORRECTION` badge row omits `status`/`is_backdated`; `BACKDATED` badge row omits `SupersededBadge` when `item.is_superseded`.
7. **P3-7 (`frontend/src/lib/api-client.ts:44, 171, 247`) — Minor API client polish:**  
   - `OVERPAYMENT_NOT_ALLOWED` message prints ungrouped `₹45000` instead of `formatInr(rem)` (`₹45,000`).  
   - Line 171 calls `response.json()` directly without handling non-JSON 2xx responses cleanly.  
   - Line 44 fallback uses `Math.random()` instead of `crypto.getRandomValues`.
8. **P3-8 (`NewLoanModal.tsx:75, 421-429, 506`, `loans/[loanId]/page.tsx:45, 636-638`, `PhoneticTransliterationInput.tsx:233`, `format-inr.ts:37`, `settings/page.tsx:180-192`) — Minor UX & hygiene:**  
   - `NewLoanModal.tsx`: `ackDuplicate` checkbox is never checked in `handleSubmit`; `"Create as New Borrower"` from empty search sets `newNameKn = personSearch` without capturing `search_alias`.  
   - `loans/[loanId]/page.tsx`: use `Number.isInteger(loanId)` instead of `Number.isFinite(loanId)` to reject `"1.5"`; rotate `idempotencyKeyRef` on non-transient 409/422 errors in `CompleteReconcileForm`.  
   - `PhoneticTransliterationInput.tsx:233`: clear blur `setTimeout` on unmount.  
   - `format-inr.ts:37`: rename `parsePositiveRupeeInput` → `parseNonNegativeRupeeInput` since it accepts `"0"`.  
   - `settings/page.tsx`: UI does not yet expose user password-reset/role-edit or `rounding_mode` / `installment_rounding_step` / `max_backdate_days` (supported by backend API).

---

## Test Quality & Coverage Blind Spots

### `backend/tests/`
- **Reports CSV parity missing (`test_end_to_end_flows.py:561-575`):** Asserts `200`, UTF-8 BOM, and `text/csv` for all 7 reports, but never parses and compares CSV rows/values/totals against JSON report output (only checks two substrings in `not-paid-history`).
- **Weak assertions on secondary filters (`test_secondary_endpoints.py:175-190`):** Only checks `status_code == 200` on ledger `event_type` filters and filtered reports — zero assertions on returned items or totals.
- **Missing concurrency races:** Only duplicate same-date `record_collection` is tested (`test_concurrent_collection_race_ec14`). Missing: `complete_loan` vs `record_collection`, `complete_loan` vs `correct_collection_entry`, concurrent `correct_collection_entry`, and concurrent duplicate `Idempotency-Key` in-flight test.
- **Missing lifecycle/security cases:**
  - `change_password` verifying the **old** session cookie returns `401` (`test_secondary_endpoints.py:89-95` only tests the new cookie).
  - Deactivated user's existing active session rejected; `reset_password` revoking sessions and setting `must_change_password=True`.
  - `OPERATOR` blocked from `POST /loans/{id}/reopen` (`403`).
  - Correction flipping `PAID -> NOT_PAID`; correction blocked on a `COMPLETED` loan (`409`).
  - `settings.max_backdate_days` enforcement, `allow_overpayment_override`, `date_from > date_to`, `INVALID_DECIMAL` on `POST /collections` and `PATCH /settings`.
  - `Idempotency-Key` payload mismatch on `/loans`, `/complete`, `/reopen`, and `/correct`.
  - `update_loan_metadata` clearing `notes`/`expected_duration_days` to `null`.
- **Missing trigger/CHECK tests (`test_migrations_and_rls.py:167-178`):** Does not test `DELETE FROM public.completion_adjustments` no-delete trigger, `ck_completion_adjustments_balance`, or `ck_loans_disbursed_math`.
- **Missing script tests:** No automated backup/restore drill test for `scripts/backup_db.sh` and `scripts/restore_verify.sh` (would have caught P1-1 immediately).
- **Trivial assertion:** `test_secondary_endpoints.py:100` asserts `os.getenv("BOOTSTRAP_OWNER_PASSWORD")` equals the value `monkeypatch.setenv` just wrote two lines earlier.

### `frontend/tests/`
- Good coverage on `format-inr`, `format-date`, `kannada-transliterate`, `MoneyInput`, `PhoneticTransliterationInput`, `submission-queue`, `DailyCollectionView`, `Dashboard`/`Login`, and 6-item `NAV_ITEMS`.
- Missing unit/component tests for `BackdatedEntryDrawer`, `AuditedCorrectionDrawer`, `NewLoanModal` (especially fractional paise — would have caught P2-13!), `ChangePasswordDialog` (would have caught P1-4!), `SettingsPage` save round-trip (would have caught P1-3!), and BFF `route.ts` (dot-segment rejection + `Set-Cookie` rewrite).

---

## Round 2 — Post-Remediation Independent Re-Verification (2026-12-25)

Re-inspected actual modified source files following fixes from `devops` (#33), `frontend` (#36), and `backend` (#37).

### P1 Status — All 4 Unique P1 Findings Verified Closed

| ID | Status | Verification Evidence |
|---|---|---|
| **P1-1** | **VERIFIED CLOSED** | `scripts/restore_verify.sh:223-224` queries `persons.name_kn` + `IS NOT NORMALIZED`; silent fallback removed (`ON_ERROR_STOP=1` at line 233); explicitly gates `TABLE|`, `FIN_TOTALS|`, `invariant_diff=0.00`, `overpaid_loans=0`, `UNICODE_CHECK|` (lines 237-260). |
| **P1-2** | **VERIFIED CLOSED** | `backend/app/modules/auth/service.py:410-441` locks active `OWNER` rows (`ORDER BY id ASC FOR UPDATE`), blocks self-deactivation & self-demotion, and blocks demoting/deactivating the last active `OWNER` (`422`). |
| **P1-3** | **VERIFIED CLOSED** | `frontend/src/app/(app)/settings/page.tsx:605-619`, `NewLoanModal.tsx:61-62`, and `api-types.ts` align strictly on `PHONETIC | NATIVE` matching `settings/schemas.py` & `0001_initial_schema.py`. |
| **P1-4** | **VERIFIED CLOSED** | `frontend/src/app/(app)/settings/page.tsx:223,283` passes `existingBusinessDate` (`businessDate ?? getTodayIst()`); `AppProviders.tsx:91-93` guards `if (session.business_date)` before updating state. |

### Key P2 Verification & Remaining Operational Notes

- **Verified Closed in Code:**
  - **P2-1** (`backend/app/cli.py:200-208`): `verify-invariants` now gates `ok` on `diff == 0.00`, `dangling_superseded == 0`, `completed_without_adj == 0`, `active_with_adj == 0`, `loan_terms_mismatch == 0`, and `overpaid_loans == 0`; added `prune-expired` (lines 211-235).
  - **P2-2 / P2-3** (`loans/schemas.py:76`, `persons/router.py:18-51`): `collection_entries_total` added on `LoanDetailDTO`; `GET /persons/{person_id}` now accepts `page`/`page_size` and returns `loans_total`/`loans_page`/`loans_page_size`.
  - **P2-4** (`settings/service.py:65-73`): setting `allow_overpayment_override=True` rejected (`422`) in v1 to preserve global reconciliation invariant.
  - **P2-6** (`middleware.py:32-109`): `TRUSTED_PROXY_COUNT` right-side XFF parsing (default `0` → peer IP) + `OrderedDict` TTL sweep & `max_keys` eviction; `api_rate_limiter` & `BodySizeLimitMiddleware` wired.
  - **P2-10** (`db.py:26-34,88-89`): `after_begin` listener sets `SET LOCAL` UTC timezone + `statement_timeout`/`lock_timeout`/`idle_in_transaction_session_timeout` on `:6543` pooler.
  - **P2-11** (`csv_sanitize.py:11-51`): `_DIRECT_CONTROL_PREFIXES` covers `\n`, `\v`, `\f`, `|`; Unicode `Zs`/`Zl`/`Zp`/`Cc`/`Cf` leading scan closes mixed `" \t=..."` bypass.
  - **P2-12** (`frontend/src/app/api/v1/[...path]/route.ts:54-125,188-256`): `buildSafeTargetUrl` rejects `.`, `..`, `/`, `\`, `\0`, and decoded `%2e`/`%2f`/`%5c` + asserts `target.origin === baseUrl.origin && target.pathname.startsWith("/api/v1/")`; `shouldStripSecureCookie` ignores `X-Forwarded-Proto` completely and only strips in non-prod HTTP loopback for non-`__Host-` cookies; adds 1 MB cap (`413`), `AbortSignal.timeout(30_000)` (`504`), and drops untrusted inbound `X-Forwarded-*`.
  - **P2-13** (`rg '/ 100n' frontend/src`): all remaining `/ 100n` divisions are strictly inside `format-inr.ts` helpers (all truncating call sites in drawers/modals replaced with `paiseToPlainRupeeInput`).
  - **P2-14** (`DailyCollectionView.tsx:585-608,633-654,711-718,741-756`): blank/zero `PAID` rows blocked client-side before Confirm modal; `ALREADY_RECORDED_FOR_DATE` clears `dirty` and invalidates `["daily-collection"]` so `Correct` link & real entry appear; `submissionBatchIdRef` resets when `failedCount === 0` or on non-retry batch.
  - **P2-15** (`reports/page.tsx:191-197`): switching to `active-outstanding`/`loan-wise` clears date range to All Time; switching back restores current-month default if both were empty.
  - **P2-16** (`NewLoanModal.tsx:87-89`): `deductionValueOverride` prevents late-loading `settings.default_deduction_pct` from being locked to hardcoded `"10"`.
  - **P2-17** (`loans/[loanId]/page.tsx:697-702,759`): explicit `<ErrorBanner>` displays for `overpayment_anomaly` and suppresses the misleading hint.
  - **New Security Migration** (`backend/alembic/versions/0002_update_immutability_triggers.py`): column-level `BEFORE UPDATE` immutability triggers on `collection_entries` (Step-2 supersede & Step-3 activation only) and `completion_adjustments` (one-time reversal only), with `REVOKE ALL` from `PUBLIC`/`anon`/`authenticated`.
  - **Frontend Security Headers** (`frontend/next.config.ts:9-46`): strict CSP (`connect-src 'self'`, `frame-ancestors 'none'`, no `'unsafe-eval'` in prod) + prod HSTS.

- **Partially Closed / Minor Residual Follow-ups (Non-Blocking for v1 Launch):**
  1. **P2-7 partial (`backend/app/modules/reports/service.py:911-926`):** `stream_report_csv` fixes silent truncation (`X-Export-Truncated`) and streams HTTP chunks (`iter_csv_chunks`), **but `_execute_report` still materializes the full result list in Python memory** before slicing/chunking. Follow up with SQL-level pagination / DB cursor streaming once history grows large.
  2. **P3 residual (`backend/app/core/middleware.py:147`):** `BodySizeLimitMiddleware` calls `await request.body()` before checking `len(body) > max_bytes` when `Content-Length` is omitted (a large chunked upload is buffered in memory prior to returning `413`; use an ASGI receive wrapper when hardening further).
  3. **P3 residual (`frontend/src/lib/api-types.ts`):** `LoanDetailDTO` can optionally add `collection_entries_total: number` to mirror `backend/app/modules/loans/schemas.py:76`.
  4. **Operational note (`api_rate_limiter` behind BFF):** Since `route.ts:188` strips untrusted `X-Forwarded-For`, Render sees Vercel's egress IP shared across users — verify `API_RATE_LIMIT_PER_MINUTE` (`120` in `render.yaml`) gives enough headroom for concurrent Daily Collection saves (25+ rows/batch across 2 devices).

