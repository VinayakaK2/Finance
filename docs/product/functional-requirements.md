# Functional Requirements

**Product:** Finance Ledger & Daily Collection Management System  
**Version:** 1.0 (Draft)  
**Last Updated:** 2026-12-24  
**Priority Legend:** **P0** = Mandatory MVP Launch Blocker · **P1** = Required MVP Feature · **P2** = Nice-to-have / Provisional (flagged)

> **Module Organization:** The system covers **12 core product modules (M1–M12)** plus **cross-cutting Kannada Input & Unicode Search (`FR-KAN`)**. Every requirement uses a unique, stable ID traceable to [`acceptance-criteria.md`](./acceptance-criteria.md).

---

## M1 — Authentication & Session Management (`FR-AUTH`)

| ID | Priority | Requirement |
|---|---|---|
| **FR-AUTH-01** | P0 | The system shall require authentication to access all application screens (except `/login`) and all protected FastAPI endpoints. Unauthenticated API requests shall return HTTP `401`. |
| **FR-AUTH-02** | P0 | The system shall support username/email + password login with secure server-side password hashing (e.g., Argon2id or bcrypt). Plaintext passwords shall never be stored, logged, or returned. |
| **FR-AUTH-03** | P0 | The system shall issue secure, expiring sessions and support explicit Logout that invalidates the session server-side (when DB-backed sessions are used) and clears client session state. |
| **FR-AUTH-04** | P0 | The system shall support separate accounts for Owner (`owner`/`admin`) and Operator (`operator`/`staff`) so every financial record and audit event records the exact `created_by` / `performed_by` user. |
| **FR-AUTH-05** | P0 | On session expiry mid-session, the UI shall display a clear session-expired state/redirect to `/login` without silently showing stale data or fake success messages. |
| **FR-AUTH-06** | P1 | Role-based access control (RBAC) shall be enforced server-side on every privileged mutation (settings updates, user management, corrections, completion adjustments, loan reopening if enabled). *Note: exact Owner vs Operator permission matrix is provisional pending owner confirmation.* |
| **FR-AUTH-07** | P1 | Auth strategy (DB-backed HttpOnly FastAPI session cookies vs Supabase Auth JWT verified server-side) shall avoid exposing any DB/service keys to the browser. *(Final strategy provisional — see ADR-004 in [`decision-ledger.md`](../decisions/decision-ledger.md).)* |

---

## M2 — Combined Person & Loan Management (`FR-LOAN`)

> Incorporates explicit Turn 5 user correction: **NO separate People Management page** and **NO separate Add Person + Add Loan buttons**.

| ID | Priority | Requirement |
|---|---|---|
| **FR-LOAN-01** | P0 | The system shall provide a unified `+ New Loan` workflow accessible from **Dashboard** and **All Loans** (and triggered via the `+` button next to a borrower's name). |
| **FR-LOAN-02** | P0 | Inside `+ New Loan`, the user shall be able to **either** select an existing borrower (via searchable dropdown matching Kannada name and extra name) **or** create a new borrower inline by entering Kannada name (required) and extra name/identification (optional). |
| **FR-LOAN-03** | P0 | Each borrower shall be stored in a separate relational entity identified strictly by a unique immutable internal ID (UUID/PK). Duplicate Kannada names across **distinct** borrowers shall be allowed without merging their records. |
| **FR-LOAN-04** | P0 | When creating a new loan with a new inline borrower, both the borrower record and the loan record shall be created inside a single backend DB transaction so no orphan partial creation occurs if validation fails. |
| **FR-LOAN-05** | P0 | Required fields for creating a loan: Borrower (existing ID or new inline Kannada name), Loan Date (defaults to today IST, editable for historical entry), Loan Amount (`> 0`). Deduction % (default from Settings, e.g., 10%) or Deduction Amount shall be configurable per loan. |
| **FR-LOAN-06** | P0 | Optional fields: Extra Name (when creating a new borrower), Expected/Informational Duration Note (purely non-authoritative), Notes/Remarks, and override of suggested Daily Installment Amount (`> 0`). |
| **FR-LOAN-07** | P0 | Before saving a loan, the UI shall display a live calculation preview showing: **Loan Amount / Repayment Target**, **Deduction (% and ₹)**, **Actual Disbursed Amount**, and **Default Daily Installment**. Upon submit, the backend shall recompute and persist authoritative values—ignoring any client-computed totals. |
| **FR-LOAN-08** | P0 | A single borrower shall support **multiple independent loans** simultaneously (e.g., ₹50,000, ₹1,00,000, and ₹10,000). Each loan maintains its own start date, deduction, disbursed amount, repayment target, default daily installment, collection history, completion adjustment, status, and remaining balance. |
| **FR-LOAN-09** | P0 | On `All Loans` (and `Loan Detail`), a `+` quick-action button next to a borrower's name shall open `+ New Loan` pre-bound to that borrower's internal ID so creating a repeat loan requires zero re-typing of the borrower's name. |
| **FR-LOAN-10** | P0 | The system shall reject loan amounts `<= 0`, deduction amounts `< 0` or `>= loan_amount`, daily installment `<= 0`, NaN/non-numeric/floating-point precision violations, and invalid dates. |
| **FR-LOAN-11** | P1 | An optional soft warning (non-blocking) should alert the operator when adding a new borrower whose normalized Kannada name closely matches an existing borrower (to reduce accidental duplicate person creation when the operator meant to use `+` on the existing borrower). |

---

## M3 — Financial Calculation Engine & Dynamic Duration (`FR-CALC`)

| ID | Priority | Requirement |
|---|---|---|
| **FR-CALC-01** | P0 | All monetary values shall be calculated and persisted using exact arithmetic (PostgreSQL `NUMERIC(14,2)` + Python `Decimal`, OR canonical `BIGINT` paise—final canonical type governed by `docs/database/database-schema.md`). Binary floating-point (`float`/`double`) shall **never** be used for storage, API payloads, or backend arithmetic. |
| **FR-CALC-02** | P0 | Loan creation formulas (authoritative backend):<br>- `repayment_target = loan_amount` (unless policy overrides)<br>- `deduction_amount = round_currency(loan_amount * deduction_rate / 100)` (or user-overridden fixed deduction)<br>- `actual_disbursed = loan_amount - deduction_amount`<br>- `default_daily_installment = user_override ?? round_currency(loan_amount * default_daily_rate / 100)` (provisional default rule: 1%, e.g., ₹50,000 → ₹500, ₹10,000 → ₹100). |
| **FR-CALC-03** | P0 | Per-loan authoritative balance formulas (active and completed):<br>- `recorded_collections = SUM(active collection_entries.amount WHERE status = 'PAID')`<br>- `completion_adjustment = SUM(active completion_adjustments.adjustment_amount)` (0 if active)<br>- `accounted_repaid = recorded_collections + completion_adjustment`<br>- `remaining_amount = MAX(0, repayment_target - accounted_repaid)` (overpayment handling governed by `FR-COLL-11` / open policy)<br>- `collection_percentage = (accounted_repaid / repayment_target) * 100` (displayed cleanly to 0–2 decimals; 100% when completed). |
| **FR-CALC-04** | P0 | **Dynamic Duration Rule:** The system shall **never** compute `remaining_amount`, `accounted_repaid`, `overdue_amount`, or auto-complete a loan based on 3 months, 90 days, 100 days, or elapsed calendar days. Balances derive strictly from actual recorded entries and completion adjustments. |
| **FR-CALC-05** | P0 | Monetary rounding rules (e.g., `ROUND_HALF_UP` to nearest rupee vs paise for non-multiples of ₹100) shall be centralized inside the single backend calculation module—never duplicated across routes or frontend files. *(Exact rounding for non-multiples of ₹100 flagged as provisional pending owner confirmation.)* |
| **FR-CALC-06** | P0 | All rupee outputs in UI and CSV displays shall use Indian numbering format (`₹1,00,000`, `₹45,000`, `₹12,50,000`) and tabular numerals in UI tables. |

---

## M4 — Daily Collection Engine (`FR-COLL`)

> Incorporates explicit Turn 2, Turn 3, Turn 5, and Turn 6 user corrections: **Table rows only**, **Paid default / Not Paid toggle only**, **auto IST date**, **confirm modal**, and **independent per-row persistence (NO batch rollback)**.

| ID | Priority | Requirement |
|---|---|---|
| **FR-COLL-01** | P0 | Daily Collection shall display a **strict row-based table** (NOT cards), containing **one row per `ACTIVE` loan**. If one borrower has 3 active loans, 3 separate independent rows shall appear (repeating the borrower's name is expected). `COMPLETED` loans shall never appear in Daily Collection. |
| **FR-COLL-02** | P0 | Each row shall display: Borrower Kannada name (+ extra name), Loan Date, Loan Amount, Default Daily Amount, Editable Collection Amount input, Status control (`Paid` default / `Not Paid` toggle), and Row Persistence Status indicator (`Pending`, `Saving`, `Saved`, `Already Recorded`, `Failed` + `Retry`). |
| **FR-COLL-03** | P0 | For normal daily collection, the system shall **automatically capture the current business date in IST (`Asia/Kolkata`)** on the backend. The operator shall NOT type a date manually, and the date shall appear once in the page header rather than repeated inside every row. |
| **FR-COLL-04** | P0 | Each row's Collection Amount input shall be **prefilled with that loan's `default_daily_installment`** (e.g., ₹500 for ₹50,000 loan). The original default value shall be snapshotted into the persisted collection entry (`default_amount_snapshot`). |
| **FR-COLL-05** | P0 | Each row shall provide a **`+` increment button** that adds one `default_daily_installment` step per click (e.g., ₹500 → ₹1,000 → ₹1,500) **and** allow direct typing of any valid custom positive amount (e.g., ₹600, ₹700). |
| **FR-COLL-06** | P0 | Every unsubmitted row shall default to **`Paid`**. The operator shall NOT have to manually select `Paid` on each row. Each row shall provide a quick toggle exclusively to mark **`Not Paid`**, which visually disables/zeros the amount (`₹0`) for that row and persists `status = NOT_PAID`, `amount = 0` without reducing `remaining_amount`. Toggling back restores the prefilled default amount. |
| **FR-COLL-07** | P0 | A live bottom/header summary bar on the Daily Collection screen (NOT on Dashboard) shall update as rows are edited, showing: Total Active Rows, Paid Count, Not Paid Count, and Draft Total Collection Amount. |
| **FR-COLL-08** | P0 | Clicking **`Submit Daily Collection`** shall **never** write immediately; it shall open a **Confirmation Modal** summarizing the IST business date, Paid count, Not Paid count, Total Collection Amount (excluding already-saved rows), and any warnings (e.g., custom overrides or rows nearing completion). Writes begin only after clicking `Confirm & Save`. |
| **FR-COLL-09** | P0 | **Independent Per-Row Persistence:** Upon confirmation, each eligible row shall be sent and committed **independently** in its own backend database transaction—**NOT** inside one all-or-nothing batch rollback transaction. If Row 7 fails (e.g., network error, conflict, loan completed concurrently, invalid input, simulated 500), Rows 1–6 and 8–25 **shall remain saved**. |
| **FR-COLL-10** | P0 | **Idempotency & Duplicate Prevention:** Every row submission shall carry a unique client-generated `idempotency_key`. Backend + database constraints (idempotency table/unique key + partial unique index on active `(loan_id, collection_date)`) shall prevent duplicates across double-clicks, browser refreshes, or retries. Re-submitting an already-succeeded key returns the original saved result (`Already Recorded` / idempotent `200`). |
| **FR-COLL-11** | P0 | **Partial Failure Retry:** Failed rows shall display a clear per-row error message and an individual **`Retry`** button plus a **`Retry Failed Rows`** button. Retrying must submit **only** failed rows without modifying or duplicating already-saved rows. |
| **FR-COLL-12** | P0 | **Overpayment Guard (Provisional Safe Default):** If a `PAID` collection amount would cause `recorded_collections > repayment_target` (making `remaining_amount < 0`), the backend shall **reject** the entry with a structured validation error (`422` / conflict) showing the exact remaining amount unless an authorized overpayment policy is later explicitly enabled. |
| **FR-COLL-13** | P0 | Already-recorded active entries for the selected IST date shall load clearly marked as `Saved` / `Already Recorded` (read-only by default in Daily Collection; changes must go through Audited Correction in Loan Detail or Ledger). |
| **FR-COLL-14** | P1 | **Keyboard Efficiency:** Daily Collection rows shall support smooth keyboard navigation (`Tab` between inputs, `Enter` advancing rows, `Space`/shortcut toggling `Not Paid`, `+` shortcut incrementing) and disable buttons during in-flight requests. |
| **FR-COLL-15** | P1 | If the operator opens the Daily Collection page near IST midnight and submits after midnight rollover, the backend shall validate the submitted business date explicitly (preventing silent mis-dating between yesterday and today; warn if date changed). |

---

## M5 — Backdated Collection Entries (`FR-BACK`)

| ID | Priority | Requirement |
|---|---|---|
| **FR-BACK-01** | P0 | The system shall allow recording a missed payment (or missed `Not Paid` status) for a past IST business date via a dedicated **Backdated Entry** drawer/switcher (available from Daily Collection and Loan Detail). |
| **FR-BACK-02** | P0 | Backdated entry submission shall reject future dates (`collection_date > today_ist`) and dates earlier than the loan's `loan_date` (or warn/block strictly—provisional default: block `< loan_date`). |
| **FR-BACK-03** | P0 | The database shall store `collection_date` (`DATE`, IST business date) strictly separate from `created_at` (`TIMESTAMPTZ`, actual UTC write time), set `is_backdated = true` (whenever `collection_date < today_ist`), and set `entry_source = BACKDATED`. |
| **FR-BACK-04** | P0 | Backdated entries shall run through the exact same validation rules: active-loan check, overpayment check, idempotency check, and unique active `(loan_id, collection_date)` check. If an entry already exists for that loan + past date (e.g., previously marked `Not Paid`), the user shall be routed to **Audited Correction** rather than inserting a duplicate row. |
| **FR-BACK-05** | P0 | Backdated entries shall appear under their true `collection_date` in Payment History, Ledger, and Date-wise Reports, displaying a subtle `Backdated` badge alongside the actual entry timestamp (`created_at` rendered in IST). |

---

## M6 — All Loans Register (`FR-ALL`)

| ID | Priority | Requirement |
|---|---|---|
| **FR-ALL-01** | P0 | All Loans shall render a **strict table/row layout** (NOT cards) displaying: Borrower Kannada Name (+ extra name), `+` repeat-loan icon, Loan Date, Loan Amount, Recorded Collections, Completion Adjustment (shown cleanly when > ₹0 or `—`), Remaining, Collection %, and Status (`Active` / `Completed`). |
| **FR-ALL-02** | P0 | Progress values shall be displayed strictly as **plain text** (no progress bars, no charts). |
| **FR-ALL-03** | P0 | Filter tabs/controls shall support `Active` (default or quick toggle), `Completed`, and `All`, plus search (by Kannada name and extra name) and column sorting (e.g., Loan Date, Remaining, Borrower Name, Loan Amount). |
| **FR-ALL-04** | P0 | Clicking any loan row shall navigate to that loan's **Loan Detail** page. Clicking the `+` icon beside the borrower name shall open `+ New Loan` pre-bound to that borrower without navigating away unexpectedly. |
| **FR-ALL-05** | P1 | All Loans shall implement server-side pagination (e.g., default 25 rows, selectable 25/50/100) and avoid N+1 database queries by computing loan totals in SQL aggregations. |

---

## M7 — Loan Details & Payment History (`FR-DET`)

| ID | Priority | Requirement |
|---|---|---|
| **FR-DET-01** | P0 | Loan Detail shall show full borrower identity (Kannada name, extra name, internal reference ID), a summary of any *other* loans under that same borrower (with links to switch quickly), and a `+ New Loan` button for that borrower. |
| **FR-DET-02** | P0 | Loan Detail shall display authoritative financial breakdown in plain text: Loan Date, Loan Amount / Repayment Target, Deduction (% and ₹), Actual Disbursed Amount, Default Daily Installment, Recorded Collections, Completion Adjustment (distinct line item), Total Accounted / Settled, Remaining Amount, Collection %, Status, and Completed timestamp/note if closed. |
| **FR-DET-03** | P0 | Loan Detail shall show a chronological **Payment History table** (newest or oldest sortable) with: Business Date (`collection_date`), Status (`Paid` / `Not Paid`), Default Snapshot, Actual Amount, Source badge (`Daily` / `Backdated` / `Correction`), Actual Entry Time (`created_at` IST), Entered By, Notes/Reason, and Correction action. Superseded historical entries shall be viewable via toggle or inline trail—never silently hidden/deleted. |
| **FR-DET-04** | P0 | Contextual actions on active loans: `Add Backdated Entry`, `Correct Entry` (per row), `Mark Completed & Reconcile`. On completed loans: daily collection and new entries are disabled (read-only history), with optional controlled `Reopen` action if enabled by policy (provisional — see open questions). |
| **FR-DET-05** | P1 | Authorized users may edit non-financial metadata (e.g., notes, optional informational duration note) or borrower extra name with full audit logging. Editing core loan amounts after collections exist shall be restricted or require explicit audited recalculation (provisional: block editing `loan_amount` / `repayment_target` once collections exist). |

---

## M8 — Audited Corrections (`FR-CORR`)

| ID | Priority | Requirement |
|---|---|---|
| **FR-CORR-01** | P0 | The system shall allow correcting an existing active `collection_entries` record (e.g., changing ₹5,000 typo → ₹500, or changing `Not Paid` ₹0 → `Paid` ₹500 when cash was actually collected). |
| **FR-CORR-02** | P0 | **No Silent Delete / Overwrite:** Corrections shall use an immutable supersede pattern—marking the prior entry inactive (`is_active = false`, `superseded_by_id = <new_id>`) and inserting a new active entry (`entry_source = CORRECTION`, `supersedes_entry_id = <old_id>`) referencing the same `(loan_id, collection_date)` inside a single DB transaction with row lock on the loan. |
| **FR-CORR-03** | P0 | Every correction shall require a **mandatory non-empty Reason** and record `created_by` and `created_at`. An `audit_logs` record capturing old values, new values, reason, actor, and timestamp shall be created atomically. |
| **FR-CORR-04** | P0 | Corrections shall enforce overpayment validation (cannot push `recorded_collections > repayment_target`). Attempting to correct an entry belonging to a `COMPLETED` loan shall be blocked unless reopened through an authorized workflow (provisional safe default). |
| **FR-CORR-05** | P0 | Immediately after correction commit, Loan Detail, All Loans, Ledger, Dashboard, and Reports shall reflect the corrected balance from authoritative backend queries. |

---

## M9 — Loan Completion & Reconciliation (`FR-COMP`)

> Incorporates explicit Turn 2 & Turn 3 user corrections: **NO fake daily entries, NO fake interest, separate Completion Adjustment record**.

| ID | Priority | Requirement |
|---|---|---|
| **FR-COMP-01** | P0 | Clicking `Mark Completed & Reconcile` on an `ACTIVE` loan shall open a **Completion & Reconciliation Modal** showing: Repayment Target, Recorded Collections (actual cash entered), **Proposed Completion Adjustment** (`repayment_target - recorded_collections`), Final Accounted Repaid (`repayment_target`), and Resulting Remaining (`₹0`). |
| **FR-COMP-02** | P0 | The modal shall state explicitly that **no fake daily collection entries and no fake interest will be created**, require a **Reason / Reconciliation Note** (e.g., `"Cash settled in full; missed entries reconciled"`), and require an **explicit confirmation checkbox** confirming full repayment was received before enabling the Confirm button. |
| **FR-COMP-03** | P0 | Upon confirmation, inside a single backend transaction with `SELECT ... FOR UPDATE` row lock on the loan:<br>1. Re-verify loan is still `ACTIVE` and compute authoritative `recorded_collections` and `adjustment_amount = repayment_target - recorded_collections` (`>= 0`).<br>2. If `adjustment_amount >= 0`, create an active `completion_adjustments` record (exact-match ₹50k/₹50k creates ₹0 adjustment or closure record per DB schema, zero fake `collection_entries`).<br>3. Transition `loans.status` to `COMPLETED` and write `loan_status_history` + `audit_logs`. |
| **FR-COMP-04** | P0 | Completing a loan with ₹40,000 recorded on a ₹50,000 target shall result in: Recorded Collections = `₹40,000`, Completion Adjustment = `₹10,000`, Accounted Repaid = `₹50,000`, Remaining = `₹0`, Collection % = `100%`, Status = `COMPLETED`. |
| **FR-COMP-05** | P0 | Immediately upon completion: the loan is **excluded from Daily Collection**, decrements `Active Loans`, increments `Completed Loans`, reduces `Active Outstanding` by the full remaining balance, and remains permanently visible in All Loans (`Completed`), Ledger, and Reports. |
| **FR-COMP-06** | P0 | Any subsequent attempt to record a daily or backdated collection against a `COMPLETED` loan shall be rejected by the backend (`409 Conflict` / structured error). |
| **FR-COMP-07** | P2 | Controlled reopening / reversal of a mistakenly completed loan (voiding the completion adjustment with audit log and restoring `ACTIVE` status) is **provisional**—only Owner/Admin may perform it if enabled by final business policy (see `docs/business/open-questions.md`). |

---

## M10 — Unified Ledger & Audit History (`FR-LED`)

| ID | Priority | Requirement |
|---|---|---|
| **FR-LED-01** | P0 | The Ledger page shall display a unified, chronological, row-based transaction history spanning: `PAID` collections, `NOT_PAID` entries, `BACKDATED` entries, `CORRECTION` entries (with option to show superseded originals), `COMPLETION_ADJUSTMENT` records, and key loan lifecycle events (`LOAN_CREATED`, `LOAN_COMPLETED`). |
| **FR-LED-02** | P0 | Each row shall clearly distinguish event type (text badge), Borrower Kannada Name (+ extra name), Loan Reference/Amount, Business Date (`collection_date` / `closure_date`), Amount (₹), Recorded Timestamp (`created_at` IST), Actor, and Reason/Notes. |
| **FR-LED-03** | P0 | Completion Adjustments and Superseded entries shall never be silently blended into Cash Collection totals; summary headers (if shown) must separate **Recorded Cash** from **Completion Adjustments**. |
| **FR-LED-04** | P1 | Ledger shall support filtering by Date Range, Event Type, Borrower/Loan, Status (`Active` / `Include Superseded`), search (Kannada name & extra name), and server-side pagination. |

---

## M11 — Dashboard Overview (`FR-DASH`)

> Incorporates explicit Turn 2 corrections: **NO Today's Collection, NO progress bars, NO charts/graphs, NO bloated big cards**.

| ID | Priority | Requirement |
|---|---|---|
| **FR-DASH-01** | P0 | Dashboard shall display a clean, compact, **plain-text financial overview** computed by a single authoritative backend aggregation endpoint (avoiding double-counting and N+1 queries):<br>- Total Loan Amount (all loans repayment target)<br>- Total Actual Disbursed<br>- Total Recorded Collections (actual cash entered)<br>- Total Completion Adjustments (explicitly separate!)<br>- Total Accounted / Settled (`Recorded Collections + Completion Adjustments`)<br>- Total Active Outstanding (sum of remaining on `ACTIVE` loans)<br>- Active Loans Count<br>- Completed Loans Count |
| **FR-DASH-02** | P0 | Dashboard shall include a concise plain-text overall progress summary line (e.g., `Collected: ₹15,000 · Remaining: ₹35,000 · Collection: 30%`, plus adjustment note when > ₹0). |
| **FR-DASH-03** | P0 | Dashboard shall **NOT** display a "Today's Collection" section, **NOT** display progress bars, **NOT** display charts/graphs, and **NOT** render oversized hero KPI cards. |
| **FR-DASH-04** | P0 | Dashboard shall provide the primary **`+ New Loan`** quick action button (opening the combined inline borrower + loan creation flow) and optional plain text links to `Daily Collection` and `All Loans`. |

---

## M12 — Reports & CSV Export (`FR-REP`)

| ID | Priority | Requirement |
|---|---|---|
| **FR-REP-01** | P1 | Reports shall provide the following structured table views with accurate backend SQL aggregations:<br>1. **Daily Collection Report** (date-wise recorded cash collections & Paid/Not Paid counts)<br>2. **Monthly Collection Report** (month-wise recorded cash totals vs completion adjustments)<br>3. **Active Outstanding Report** (all active loans with target, recorded, remaining)<br>4. **Completed Loans Report** (all closed loans showing target, recorded, adjustment, closure date)<br>5. **Not Paid History Report** (missed collection dates by borrower/loan)<br>6. **Loan-wise Collection Report** (per-loan totals and percentage)<br>7. **Completion Adjustments / Reconciliation Report** (strictly distinguishing recorded cash vs unrecorded completion adjustments) |
| **FR-REP-02** | P1 | Reports shall support filters appropriate to each report (date range, month, borrower/Kannada search, loan status). |
| **FR-REP-03** | P1 | Every report shall provide a **CSV Export** action that downloads data **matching the currently active filters**, using **UTF-8 with BOM (`\uFEFF`)** so Kannada names open cleanly in Excel/Sheets without mojibake. |
| **FR-REP-04** | P0 | **CSV Formula Injection Sanitization:** Any exported text cell starting with `=`, `+`, `-`, `@`, `\t`, or `\r` shall be neutralized (e.g., prefixed with `'`) before RFC-4180 CSV escaping so exported spreadsheets cannot execute formulas. |

---

## Cross-Cutting — Settings & Kannada Input / Search (`FR-SET` & `FR-KAN`)

| ID | Priority | Requirement |
|---|---|---|
| **FR-SET-01** | P1 | Settings shall allow viewing and updating business configuration: Business Name, Default Deduction % (default `10%`), Default Daily Collection Rule % (provisional default `1%`), Default Kannada Input Mode (`Phonetic` / `OS Native` / `English`). Changes affect **new** loans only—never silently retroactively alter existing loans. |
| **FR-SET-02** | P1 | Settings shall show Backup & Export guidance (last verified backup metadata if tracked, quick link to Reports CSV export) and User Profile / Logout controls. |
| **FR-SET-03** | P2 | Owner-only User Management (create/deactivate Operator accounts, reset passwords) — included as configurable capability depending on final auth strategy. |
| **FR-KAN-01** | P0 | Every borrower Kannada name field and extra name field (in `+ New Loan`, search inputs when toggled, edit metadata) shall integrate a **built-in, offline-capable English → Kannada phonetic transliteration engine** (e.g., typing `ramesh` suggests `ರಮೇಶ್`, selectable via `Space`, `Enter`, arrows, or click/tap) with a quick `ಕ / En` toggle. |
| **FR-KAN-02** | P0 | Native OS Kannada keyboards (Android/Windows/macOS phonetic IMEs, pasted Unicode text) shall continue to work identically alongside the built-in transliteration tool without hijacking IME composition events (`isComposing`). |
| **FR-KAN-03** | P0 | Backend shall trim leading/trailing whitespace, collapse repeated internal spaces, and apply **Unicode NFC normalization** to all Kannada names, extra names, and search queries before persistence and lookup. |
| **FR-KAN-04** | P0 | Search across All Loans, Daily Collection, Ledger, Reports, and Existing Borrower picker shall match partial substrings against normalized Kannada `name_kn` and `extra_name` (and optionally English phonetic fallback query client-side if typed in English mode). |
| **FR-KAN-05** | P0 | Kannada glyphs shall render crisply across desktop and mobile using **`Noto Sans Kannada`** paired with `Inter` (Latin/digits) with no tofu boxes (`□`) or clipped vowel signs (`ottakshara` / `matra`). |
