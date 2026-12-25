# Acceptance Criteria & E2E Traceability Matrix

**Product:** Finance Ledger & Daily Collection Management System  
**Version:** 1.0 (Draft)  
**Last Updated:** 2026-12-24  
**Status:** Specification Only — **0 tests executed yet** (code not yet implemented)

All acceptance criteria follow **Given / When / Then** format and map directly to Functional Requirements ([`functional-requirements.md`](./functional-requirements.md)) and the 12 mandatory E2E scenarios tracked by QA (`docs/testing/testing-strategy.md`).

---

## 1. Mandatory 12 E2E Scenarios (Master Traceability)

| E2E ID | Scenario Name | Mapped FRs / NFRs | Given / When / Then Acceptance Criteria |
|---|---|---|---|
| **E2E-01** | **Create New Loan (Inline Borrower)** | `FR-LOAN-01`..`07`, `FR-CALC-01`..`02`, `FR-KAN-01`..`03` | **Given** an authenticated operator on Dashboard or All Loans with no borrower named `ರಮೇಶ್` (`ಅಂಗಡಿ ರಮೇಶ್`), **when** they click `+ New Loan`, type `ramesh` (selecting `ರಮೇಶ್` suggestion), add extra name `ಅಂಗಡಿ ರಮೇಶ್`, enter loan amount `₹50,000`, keep default `10%` deduction, and submit, **then** one borrower record and one active loan record are created atomically with authoritative values: `repayment_target = ₹50,000`, `deduction = ₹5,000`, `actual_disbursed = ₹45,000`, `default_daily_installment = ₹500`, `remaining = ₹50,000`, and the loan immediately appears in All Loans, Dashboard totals, and Daily Collection. |
| **E2E-02** | **Daily Collection (Default Paid)** | `FR-COLL-01`..`04`, `06`..`09`, `NFR-TZ-01` | **Given** an active loan of `₹50,000` (`default_daily_installment = ₹500`, `remaining = ₹50,000`) with no entry yet for today IST, **when** the operator opens Daily Collection (auto IST date shown in header, row prefilled `₹500` and status `Paid`), clicks `Submit Daily Collection`, verifies Paid count = 1 / Not Paid = 0 / Total = `₹500` in Confirmation Modal, and clicks `Confirm & Save`, **then** an active `PAID` entry of `₹500` (`default_amount_snapshot = ₹500`) is saved under `today_ist`, row updates to `Saved`, and authoritative `recorded_collections = ₹500`, `remaining = ₹49,500`, `collection = 1%`. |
| **E2E-03** | **Custom Collection Amount** | `FR-COLL-05`, `08`, `09`, `FR-CALC-03` | **Given** an active loan prefilled at `₹500` in Daily Collection, **when** the operator either clicks `+` (`₹500 → ₹1,000`) or types custom `₹700`, confirms the modal showing `₹700`, and saves, **then** `collection_entries` stores `amount = ₹700`, `status = PAID`, and preserves `default_amount_snapshot = ₹500`; loan remaining drops by exactly `₹700` (not `₹500`). |
| **E2E-04** | **Not Paid Entry** | `FR-COLL-06`, `08`, `09`, `FR-CALC-03` | **Given** an active loan with `remaining = ₹49,500`, **when** the operator toggles `Not Paid` on that row (amount displays `₹0`), confirms the modal (counting it under Not Paid, excluding from total), and saves, **then** a record is persisted with `status = NOT_PAID`, `amount = ₹0`, `remaining` stays exactly `₹49,500`, and the missed day appears in Loan Detail Payment History, Ledger, and Not Paid Report. |
| **E2E-05** | **Multiple Loans per Borrower** | `FR-LOAN-03`, `08`, `09`, `FR-COLL-01`, `FR-ALL-01` | **Given** borrower `ರಮೇಶ್` has an active `₹50,000` loan, **when** the operator clicks `+` next to `ರಮೇಶ್` on All Loans and creates a `₹1,00,000` loan (`₹1,000` default daily) and a `₹10,000` loan (`₹100` default daily), **then** all 3 loans appear as 3 independent rows in Daily Collection and All Loans under the same internal `person_id`; paying `₹500` on loan 1 and toggling `Not Paid` on loan 2 leaves loan 3 untouched with distinct balances and payment histories. |
| **E2E-06** | **Backdated Collection** | `FR-BACK-01`..`05`, `NFR-TZ-02` | **Given** today is `2026-12-23` IST and an active loan dated `2026-12-01` has no entry for `2026-12-21`, **when** the operator opens Backdated Entry, picks `2026-12-21`, enters `₹500` (`Paid`), and saves, **then** the row stores `collection_date = 2026-12-21`, `created_at` = real UTC timestamp on `2026-12-23`, `is_backdated = true`, `entry_source = BACKDATED`; it appears under `21 Dec 2026` with a `Backdated` badge in Payment History, Ledger, and Date-wise Reports, while updating current remaining immediately. Future dates (`> today_ist`) and dates `< loan_date` are rejected. |
| **E2E-07** | **Completion & Reconciliation** | `FR-COMP-01`..`06`, `FR-DASH-01`..`02`, `NFR-AUD-03` | **Given** an active loan with `repayment_target = ₹50,000` and `recorded_collections = ₹40,000` (`remaining = ₹10,000`), **when** the operator clicks `Mark Completed & Reconcile`, verifies the modal shows `Recorded: ₹40,000`, `Completion Adjustment: ₹10,000`, `Remaining: ₹0`, explicit notice of no fake daily entries/interest, enters a reason, checks confirmation, and submits, **then** NO new `collection_entries` rows are inserted, one `completion_adjustments` row of `₹10,000` is created, loan becomes `COMPLETED` (`accounted_repaid = ₹50,000`, `remaining = ₹0`, `100%`), loan disappears from Daily Collection, Dashboard shows `Recorded Collections: ₹40,000` and `Completion Adjustments: ₹10,000` separately with `Active Outstanding` reduced by `₹50,000`, and history remains permanently in All Loans (`Completed`), Ledger, and Reports. |
| **E2E-08** | **Duplicate Submission Prevention** | `FR-COLL-10`, `NFR-REL-02`, `NFR-CON-03` | **Given** an active loan for `today_ist`, **when** the operator rapidly double-clicks submit, refreshes mid-submit and retries, or sends two identical POST requests carrying the same `idempotency_key` (or a second POST for the same `(loan_id, collection_date)` with a different key), **then** strictly **one** active `collection_entries` row exists in PostgreSQL; the duplicate request either returns the original committed result idempotently or fails safely with `409 Conflict`, and balances reflect the payment exactly once. |
| **E2E-09** | **Partial Failure & Independent Retry** | `FR-COLL-09`, `11`, `NFR-REL-01`, `03` | **Given** 4 eligible active rows submitted in Daily Collection where Row 3 fails server-side (e.g., mocked `500`, network drop, or concurrently completed loan), **when** the operator confirms submit, **then** Rows 1, 2, and 4 **remain committed and marked `Saved`** in PostgreSQL and UI (NO batch rollback!), Row 3 is marked `Failed` with error detail and `Retry` button; once the transient fault clears and operator clicks `Retry` / `Retry Failed Rows`, **only Row 3** is submitted and committed, leaving exactly 4 saved entries total with zero duplicates. |
| **E2E-10** | **Concurrent Updates** | `NFR-CON-01`..`03`, `FR-COMP-03`, `FR-COLL-12` | **Given** an active loan with `remaining = ₹500`, **when** two parallel requests execute simultaneously (e.g., Device A pays `₹500` while Device B clicks `Mark Completed`, or two devices both try to pay `₹500` for today), **then** row-level locking (`SELECT ... FOR UPDATE`) serializes both transactions; NO negative balance, NO duplicate active date entry, and NO collection posted against a completed loan occurs—one succeeds cleanly and the second receives a deterministic `409 Conflict` / accurate remaining state. |
| **E2E-11** | **Security Controls** | `FR-AUTH-01`..`06`, `FR-REP-04`, `NFR-SEC-01`..`08` | **Given** an unauthenticated user, an unauthorized role, or malicious inputs, **when** requests hit protected endpoints without session (`401`), with negative/float/NaN/SQLi payloads (`422`), with disallowed CORS origin, or with CSV cell `=CMD()` exported, **then** unauthenticated & unauthorized requests are blocked, invalid inputs rejected safely with zero stack traces/secrets leaked, browser JS bundle contains zero DB/Supabase secret keys, and CSV export neutralizes formula-leading characters with `'`. |
| **E2E-12** | **Backup & Restore Integrity** | `NFR-OPS-01`..`02` | **Given** a seeded database containing multiple borrowers (Kannada names), active & completed loans, `PAID`/`NOT_PAID`/backdated/corrected entries, and completion adjustments, **when** `pg_dump` exports a backup and it is restored into a clean isolated PostgreSQL 17 database, **then** restore succeeds with zero errors, and every table row count, Kannada UTF-8 name, total `repayment_target`, `recorded_collections`, `completion_adjustment`, and `active_outstanding` match the source database **to the exact rupee/paise**. |

---

## 2. Additional Core Functional Acceptance Criteria

### AC-AUTH — Login, Logout & Session Expiry (`FR-AUTH-01` – `FR-AUTH-05`)
- **Given** a signed-out browser visiting `/daily-collection`, **when** the page loads, **then** it redirects to `/login` and makes zero unauthenticated data renders.
- **Given** a valid session that expires on the server, **when** the operator clicks any mutating action, **then** the UI surfaces a clear Session Expired notice (never showing fake `Saved` state) and directs them to `/login`.

### AC-DASH — Dashboard Layout Constraints (`FR-DASH-01` – `FR-DASH-04`)
- **Given** an authenticated user opening **Dashboard**, **when** the page renders, **then**:
  - Total Loan Amount, Total Actual Disbursed, Total Recorded Collections, Total Completion Adjustments, Total Accounted/Settled, Active Outstanding, Active Loan Count, and Completed Loan Count match authoritative SQL totals.
  - Plain-text summary line renders (e.g., `Collected: ₹15,000 · Remaining: ₹35,000 · Collection: 30%`).
  - **NO** "Today's Collection" section exists anywhere on Dashboard.
  - **NO** `<progress>`, progress bars, charts, SVG graphs, or oversized decorative cards exist on Dashboard.
  - Navigation contains **EXACTLY 6 items**: `Dashboard`, `Daily Collection`, `All Loans`, `Ledger`, `Reports`, `Settings`.

### AC-NAV-01 — No Separate People Management Page (`FR-LOAN-01` – `02`)
- **Given** the application navigation bar/sidebar, **when** inspected on desktop and mobile, **then** there is NO `People` or `People Management` page and NO separate `Add Person` button alongside `Add Loan`.

### AC-CORR — Audited Correction / Supersede Pattern (`FR-CORR-01` – `FR-CORR-05`)
- **Given** an active loan (`remaining = ₹45,000`) with an erroneous `PAID` entry of `₹5,000` on `2026-12-20`, **when** the operator opens `Correct`, changes amount to `₹500`, leaves reason blank, **then** submit is blocked (`Reason required`).
- **When** the operator enters reason `"Typo: extra zero"` and saves, **then**:
  - The `₹5,000` row remains in the database with `is_active = false` and `superseded_by_id` pointing to the new row.
  - A new active `CORRECTION` row of `₹500` exists for `2026-12-20` with `supersedes_entry_id` pointing to the old row.
  - An `audit_logs` record captures old value `₹5,000`, new value `₹500`, actor, reason, and timestamp.
  - `remaining` recalculates to exactly `₹49,500` across Loan Detail, All Loans, Dashboard, Ledger, and Reports.

### AC-OVERPAY — Negative Balance / Overpayment Protection (`FR-COLL-12`)
- **Given** an active loan with `remaining = ₹300`, **when** the operator attempts to submit `₹500` (`PAID`), **then** the backend rejects with `422` showing `"Amount ₹500 exceeds remaining balance ₹300"`, nothing is written, and `remaining` stays `₹300`.

### AC-KAN — Kannada Phonetic Typing, Normalization & Search (`FR-KAN-01` – `FR-KAN-05`)
- **Given** network requests to external transliteration APIs are blocked (offline), **when** the operator types `ramesh` in `+ New Loan` borrower name field in Phonetic mode, **then** `ರಮೇಶ್` appears as a selectable suggestion via `Space`/`Enter` or click.
- **Given** two distinct borrowers share the exact Kannada name `ರಮೇಶ್` with extra names `ಅಂಗಡಿ ರಮೇಶ್` and `ಹೋಟೆಲ್ ರಮೇಶ್`, **when** stored and searched, **then** both stay distinct by UUID/PK, trailing/repeated spaces are trimmed/collapsed, NFC normalization matches canonically, and searching `ರಮೇಶ್` returns both while searching `ಹೋಟೆಲ್` narrows to the second borrower.
- **Given** rendered UI in desktop Chrome and mobile viewport, **when** viewing Kannada conjuncts (`ಕ್ಷ`, `ಜ್ಞ`, `ಅಂಗಡಿ`), **then** `Noto Sans Kannada` renders cleanly with no tofu boxes (`□`) or clipped matras.

### AC-DYNAMIC-DURATION — No Fixed 3-Month Math (`FR-CALC-04`)
- **Given** a loan created `2026-01-01` for `₹50,000` (`default_daily_installment = ₹500`) that is still open on `2026-12-24` (nearly 1 year later) with `₹25,000` recorded, **when** viewing Dashboard, Daily Collection, All Loans, and Loan Detail, **then** status remains `ACTIVE`, `remaining = ₹25,000`, `collection = 50%`, and the system does NOT auto-close or invent overdue penalties based on 90 or 100 calendar days.

### AC-IST — IST Midnight Rollover (`NFR-TZ-01` – `02`)
- **Given** server clock mocked to `2026-12-24T18:35:00Z` (which is `2026-12-25 00:05 IST`), **when** Daily Collection loads, **then** the automatic business date is `2026-12-25` (NOT UTC `2026-12-24`).

### AC-CSV — Kannada UTF-8 & Filter Parity (`FR-REP-03` – `04`)
- **Given** Reports filtered to `Completed Loans` between `2026-12-01` and `2026-12-31`, **when** the operator exports CSV, **then** downloaded CSV rows match the filtered UI table exactly, start with UTF-8 BOM (`\uFEFF`) so Kannada names open cleanly in Excel, separate `Recorded Collections` and `Completion Adjustment` columns, and neutralize formula-leading characters.
