# Edge Cases & Real-World Test Scenarios

> **Status:** Draft v1.0 (Phase 0 / Phase 1 Documentation)  
> **Companion Docs:** [`business-rules.md`](business-rules.md) · [`open-questions.md`](open-questions.md)  
> **Note:** Where an edge case depends on an unresolved policy (`OQ-XX`), expected behavior explicitly uses the **provisional safe default** and flags the dependency.

---

## 1. Person Identity & Kannada Input

### `EC-01` Duplicate Kannada Names (Two Different People)
- **Scenario:** Two unrelated borrowers are both named `ರಮೇಶ್` (e.g., Shop Ramesh `ಅಂಗಡಿ ರಮೇಶ್` and Hotel Ramesh `ಹೋಟೆಲ್ ರಮೇಶ್`, **or** even two borrowers where `extra_name` was left blank for both).
- **Preconditions:** Existing person `#P1` (`ರಮೇಶ್`, `ಅಂಗಡಿ ರಮೇಶ್`) has an active `₹50,000` loan.
- **Trigger:** Operator opens `+ New Loan` and types `ರಮೇಶ್`.
- **Expected Behavior:**
  - Non-blocking lookup suggests existing matching person(s): `ರಮೇಶ್ — ಅಂಗಡಿ ರಮೇಶ್ (1 active loan)`.
  - Operator can choose **"Add loan to existing person"** (binds to `#P1`) **OR** **"Create new person named `ರಮೇಶ್`"** (creates `#P2` with a brand-new unique internal `person_id`).
  - Database must **NOT** enforce `UNIQUE(name_kn)`.
  - In Daily Collection and All Loans, both borrowers render as distinct rows showing `extra_name` (and `loan_date` / `loan_amount` / short loan code if `extra_name` is also identical) so collections cannot be attributed to the wrong person.
- **Related Rules:** `BR-ID-02`, `BR-ID-03`, `BR-ID-06`, `BR-PL-03`.

### `EC-02` Kannada Unicode Normalization, Whitespace & Search
- **Scenario:** Operator types or pastes `"  ರಮೇಶ್  "` (extra spaces) or uses a different input method / transliteration producing slightly different Unicode combining sequence or invisible characters (e.g., accidental leading space or duplicate spaces inside `ಅಂಗಡಿ  ರಮೇಶ್`).
- **Expected Behavior:**
  - Backend trims leading/trailing whitespace, collapses runs of internal spaces to a single space, and applies Unicode **NFC normalization** while preserving valid Kannada ZWJ (`U+200D`) / ZWNJ (`U+200C`) sequences required for correct Kannada ligature/ottakshara rendering (e.g., conjunct consonants).
  - Search (`All Loans` / `Ledger` / `Daily Collection` / existing-person lookup) uses normalized prefix/substring matching and supports searching by `name_kn`, `extra_name`, or transliterated/romanized fallback if implemented.
  - Empty result after normalization (`"   "`) is rejected as invalid name (`422`).
- **Related Rules:** `BR-ID-04`, `BR-ID-05`.

### `EC-03` Invalid / Extreme / Mixed-Script Names & CSV Injection
- **Scenario:** Name is blank, whitespace-only, 500 characters long, contains English + Kannada (`Ramesh ರಮೇಶ್`), emojis, or starts with `=CMD(...)`, `+123`, `-foo`, `@sum`.
- **Expected Behavior:**
  - Blank / whitespace-only → rejected (`422`).
  - Length bounds enforced (e.g., `name_kn` 1–120 chars, `extra_name` 0–120 chars).
  - Mixed Kannada + English is allowed without stripping valid characters.
  - On CSV export, fields starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are safely neutralized (prefix `'`).
- **Related Rules:** `BR-ID-01`, `BR-FMT-07`.

### `EC-04` Repeat Loan via `+` Icon (Active or All-Completed History)
- **Scenario:** Borrower `ಸುರೇಶ್` (`#P3`) has 1 active loan and 2 completed loans (or 0 active, 1 completed loan). Operator clicks the `+` icon beside `ಸುರೇಶ್` and creates a new `₹1,00,000` loan.
- **Expected Behavior:**
  - Form opens pre-bound to `person_id = #P3` (Kannada name & extra name shown read-only; no duplicate person created).
  - New loan receives a new `loan_id` (`ACTIVE`), `disbursed_amount = ₹90,000` (at 10%), `repayment_amount = ₹1,00,000`, `remaining_amount = ₹1,00,000`.
  - Old loans (active and completed) remain completely untouched.
  - Daily Collection now includes the new loan as its own separate row.
- **Related Rules:** `BR-PL-04`, `BR-ML-01`, `BR-ML-02`.

---

## 2. Loan Creation & Validation

### `EC-05` Loan Amount `₹0`, Negative, Non-Numeric, or Invalid Deduction
- **Scenario:** Operator submits `loan_amount = 0`, `-50000`, `"abc"`, or `deduction_rate = -5%`, `100%`, `120%`.
- **Expected Behavior:**
  - Both client (Zod) and server (Pydantic + DB `CHECK`) reject cleanly with explicit field-level messages.
  - `loan_amount > 0` required.
  - `0 <= deduction_rate < 100` (and `0 <= deduction_amount < loan_amount`, ensuring `disbursed_amount > 0`).
  - Zero DB rows written; no orphan `persons` row created when loan validation fails during combined inline creation (`BR-PL-03` atomic person+loan tx!).
- **Related Rules:** `BR-LN-05`, `BR-PL-03`.

### `EC-06` Non-Multiple of `₹100` Loan Amount & Fractional Deduction
- **Scenario:** Loan amount is `₹25,550` or `₹33,333`, or deduction rate is `7.5%` on `₹10,125` (`759.375`).
- **Expected Behavior (Provisional per `OQ-05`):**
  - No floating-point truncation error (`Decimal` / integer paise).
  - `deduction_amount = round_half_up(10125 × 7.5 / 100, 2) = ₹759.38`.
  - `disbursed_amount = loan_amount - deduction_amount = ₹9,365.62` (enforces `D + A == L` strictly!).
  - Preview shows suggested `daily_installment` (editable by operator before saving).
  - Confirm UI clearly shows exact figures before creation.
- **Related Rules:** `BR-FM-01`, `BR-FM-02`, `BR-FM-05`, `OQ-05`.

### `EC-07` Loan Created with Past or Future `loan_date`
- **Scenario:** Operator creates a loan today (`24 Dec 2026`) with `loan_date = 01 Dec 2026` (late entry of paper loan) or `loan_date = 28 Dec 2026` (typo / future date).
- **Expected Behavior:**
  - Past `loan_date` allowed (shows mild confirmation hint if > 30 days old; allows onboarding historical loans).
  - Future `loan_date` rejected (or flagged per business confirmation; provisional default: reject `> today_ist`).
  - Backdated collections on that loan are permitted only on or after `loan_date`.
- **Related Rules:** `BR-LN-07`, `BR-BD-04`, `OQ-15`.

### `EC-08` Final Installment Smaller Than Default Daily Amount
- **Scenario:** `₹50,000` loan (`₹500/day` default) has `₹49,700` collected; only `₹300` remains.
- **Expected Behavior (Provisional per `OQ-14`):**
  - Daily Collection prefills `₹300` (`min(daily_installment, remaining_amount)`) and shows muted label `Default: ₹500 · Rem: ₹300`.
  - Pressing `+` or entering `₹500` is blocked/capped at `₹300` (`OQ-01`).
  - After saving `₹300`, `remaining_amount = ₹0`, loan displays `"Ready to Complete"` prompt awaiting manual confirmation (`OQ-10`).
- **Related Rules:** `BR-DC-12`, `OQ-01`, `OQ-10`, `OQ-14`.

### `EC-09` Very Short (1 Month) or Very Long (1 Year+) Repayment Duration
- **Scenario:** Borrower A repays `₹50,000` in 28 days via large custom payments; Borrower B is still repaying a `₹50,000` loan 400 days later due to illness/holidays.
- **Expected Behavior:**
  - Borrower A: Balance strictly reflects entered amounts; no early-repayment penalty or duration error.
  - Borrower B: Loan stays `ACTIVE` cleanly in Daily Collection; **ZERO** auto-added interest, **ZERO** overdue penalty, **ZERO** duration-derived balance drift, **ZERO** auto-closure.
- **Related Rules:** `BR-DUR-01`–`BR-DUR-05`.

---

## 3. Daily Collection — Partial Failure, Idempotency, Concurrency & Network

### `EC-10` Partial Failure During Daily Collection Submit (NO Batch Rollback!)
- **Scenario:** Operator has 25 active loan rows on Daily Collection (21 `Paid`, 4 `Not Paid`), reviews the Confirmation Popup, and clicks **Confirm & Save**. Rows 1–18 and 20–25 succeed; **Row 19 fails** (e.g., another device just marked Loan #19 completed, or transient DB timeout, or overpayment conflict).
- **Expected Behavior:**
  - **24 valid rows (1–18, 20–25) MUST remain permanently committed in PostgreSQL.** Do **NOT** roll back!
  - Confirmation / Results view clearly displays: `24 Saved · 1 Failed`.
  - Saved rows are immediately marked `Saved` and disabled from re-submission.
  - Row 19 stays visible and highlighted in an error state showing the exact reason (e.g., *"Loan already completed"* or *"Connection error — not saved"*).
  - If the failure is retryable (transient error/timeout), show a **`Retry`** button for Row 19 using its preserved `idempotency_key`. If non-retryable (loan completed), show **`Dismiss / Refresh`**.
  - Dashboard and Ledger immediately reflect the 24 committed entries.
- **Related Rules:** `BR-DC-19`, `BR-DC-20`, `BR-DC-21`, `BR-DC-22`.

### `EC-11` Double-Click / Rapid Tap on "Confirm & Save"
- **Scenario:** On a laggy phone screen, operator taps **Confirm & Save** 3 times in 1 second.
- **Expected Behavior:**
  - Client immediately disables the button on first click (`submitting` state).
  - Even if duplicate HTTP requests reach the backend (e.g., mobile browser retry or API replay), identical client-generated `idempotency_key` values per row hit the DB idempotency uniqueness guard and return the **original saved response** without inserting duplicate rows or double-counting money!
- **Related Rules:** `BR-DC-22`, `BR-DC-23`.

### `EC-12` Browser Refresh / App Close Mid-Submit
- **Scenario:** While 25 independent row requests are in flight, 12 have committed on the server when the phone battery dies or the user hits Refresh.
- **Expected Behavior:**
  - Reloading Daily Collection fetches authoritative state from the backend for `today_ist`.
  - The 12 already-committed rows display as **`Already Saved Today`** (showing saved amount/status, read-only with an `Edit/Correct` link — **NOT** defaulted back to an unsaved `Paid` input!).
  - The 13 remaining unsaved loans load normally as unsaved rows ready for entry and submission.
  - Zero duplicate payments occur when submitting the remaining 13.
- **Related Rules:** `BR-DC-19`, `BR-DC-22`, `BR-DC-23`.

### `EC-13` Network Drop / Timeout After Server Commit
- **Scenario:** Son submits Row #7 (`₹500` Paid). Render/Postgres commits the row, **but** mobile data drops before the HTTP `200 OK` reaches the browser. The UI displays `"Timeout — status unknown / Retry"`.
- **Expected Behavior:**
  - Son taps **Retry** on Row #7.
  - Browser sends the **exact same `idempotency_key`**.
  - Backend detects the existing committed entry for that `idempotency_key`, skips re-insertion, and returns `200 OK` with the saved entry & updated loan balance (`idempotent replay`).
  - Total collected increases by `₹500` **once**, never `₹1,000`.
- **Related Rules:** `BR-DC-22`.

### `EC-14` Concurrent Updates from Two Devices
- **Scenario:** Father (phone) and Son (laptop) both open Daily Collection for `24 Dec 2026` at `21:00 IST`.
  - *Sub-case A:* Son saves Ramesh's loan as `Paid ₹500`. Five seconds later, Father clicks Submit with Ramesh as `Not Paid ₹0`.
  - *Sub-case B:* Son marks Ramesh's loan `COMPLETED` on All Loans while Father's stale Daily Collection tab still shows Ramesh as active and submits `₹500`.
  - *Sub-case C:* Two tabs both submit `₹500` when only `₹500` remains on the loan.
- **Expected Behavior:**
  - All writes acquire a row-level lock (`SELECT ... FOR UPDATE`) on the target `loans` row inside the per-row transaction.
  - *Sub-case A:* Father's row receives `409 Conflict` (*"Entry already recorded today as Paid ₹500 by Son — refresh to view or use Correct Entry"*). Existing entry is preserved untouched.
  - *Sub-case B:* Father's row receives `409 Conflict` (*"Loan is already Completed"*). Other valid rows in Father's submit still succeed independently (`BR-DC-19`).
  - *Sub-case C:* First request commits (`remaining = ₹0`); second request sees `remaining = ₹0` (or existing same-day entry) and fails cleanly with `409`/`422`. Never produces `remaining = -₹500`.
- **Related Rules:** `BR-DC-19`, `BR-DC-23`, `BR-DC-24`.

### `EC-15` Direct API Call Attempting to Collect Against a Completed / Cancelled Loan
- **Scenario:** Someone sends `POST /collections` for a `loan_id` whose status is `COMPLETED` or `CANCELLED`.
- **Expected Behavior:** Backend rejects with `409 Conflict` (invalid loan state). Zero rows written; loan remains `COMPLETED` with unchanged `recorded_collections` and `completion_adjustment`.
- **Related Rules:** `BR-DC-04`, `BR-CP-07`, `OQ-09`.

### `EC-16` All Borrowers Marked `Not Paid` on a Day (Rain / Bandh / Festival)
- **Scenario:** Heavy rain stops collection. All 25 active rows are toggled `Not Paid` and submitted.
- **Expected Behavior:**
  - Confirmation popup explicitly highlights: `Paid: 0 (₹0) · Not Paid: 25`.
  - Confirming saves 25 `NOT_PAID` rows with `amount = ₹0`.
  - Dashboard `Total Recorded Collections` and `Total Outstanding` change by `₹0`.
  - Reports accurately show 25 missed entries on that date.
- **Related Rules:** `BR-DC-14`, `BR-DC-18`, `OQ-11`.

### `EC-17` `Paid` Row with Amount `₹0` or Blank
- **Scenario:** Operator clears the `₹500` input box (leaving blank) or types `0` without toggling `Not Paid`, then clicks Submit.
- **Expected Behavior:**
  - Client blocks opening Confirmation Popup (or flags row inline): *"Enter an amount greater than ₹0, or toggle Not Paid."*
  - Server enforces `CHECK ((status = 'NOT_PAID' AND amount = 0) OR (status = 'PAID' AND amount > 0))` as defense-in-depth.
- **Related Rules:** `BR-DC-16`.

### `EC-18` Accidental `Not Paid` Toggle Before Submit
- **Scenario:** Operator changes Suresh's row to custom `₹700`, accidentally taps `Not Paid` (amount becomes `₹0`), then immediately untoggles `Not Paid`.
- **Expected Behavior:**
  - Amount restores cleanly to `₹700` (previous entered value before toggle; or default `₹500` if unmodified).
  - Status reverts to `Paid`. No DB call occurs until Confirm & Save.
- **Related Rules:** `BR-DC-15`.

### `EC-19` Repeated `+` Taps Exceeding Remaining Balance
- **Scenario:** Loan has `₹1,200` remaining and `₹500` daily default. Operator presses `+` three times (`500 → 1,000 → 1,500`).
- **Expected Behavior (Provisional per `OQ-01`, `OQ-16`):**
  - Second tap moves to `₹1,000`.
  - Third tap caps at `₹1,200` (remaining balance) with subtle inline hint *"Max remaining: ₹1,200"*.
- **Related Rules:** `BR-DC-09`, `OQ-01`, `OQ-16`.

### `EC-20` Empty State (0 Active Loans)
- **Scenario:** Fresh installation (or all loans completed). Operator opens Daily Collection.
- **Expected Behavior:** Clean empty state (`"No active loans due for collection"`) with disabled/hidden Submit button and a single `+ New Loan` action link. Dashboard shows `₹0` values cleanly (never `NaN%` on `0 / 0` division!).
- **Related Rules:** `BR-FM-03`, `BR-PL-02`.

### `EC-21` Loan Created Today — Inclusion in Today's Daily Collection
- **Scenario:** Son creates a new `₹50,000` loan with `loan_date = 24 Dec 2026` at `10:00 AM IST`, then opens Daily Collection at `21:00 IST` the same night.
- **Expected Behavior (Needs verification / Provisional note):**
  - Since `BR-DC-04` lists all `ACTIVE` loans, the newly created loan appears with default `Paid ₹500`. If borrowers typically do NOT start paying until Day 2 (next day after disbursement), operator simply toggles `Not Paid` today (or confirms business preference if `loan_date < collection_date` should be filtered).
  - *Implementation note:* Defaulting to showing all `ACTIVE` loans matches `BR-DC-04`; confirm with owner whether same-day-disbursed loans begin collection on Day 0 or Day +1.

---

## 4. Dates, Timezone & Backdated Collections

### `EC-22` IST Midnight Date Rollover & UTC Drift
- **Scenario:** Render backend and Supabase PostgreSQL run in **UTC**.
  - *Sub-case A:* Son records collections at `00:15 IST` on `25 Dec 2026` (which is `18:45 UTC` on `24 Dec 2026`!).
  - *Sub-case B:* Son opens Daily Collection at `23:55 IST` on `24 Dec 2026` and taps **Confirm & Save** at `00:02 IST` on `25 Dec 2026`.
- **Expected Behavior:**
  - *Sub-case A:* Backend computes `today_ist = datetime.now(ZoneInfo("Asia/Kolkata")).date()` → **`2026-12-25`**, NEVER UTC `2026-12-24`!
  - *Sub-case B:* The Confirmation Popup displays the **exact `collection_date` that will be written** (e.g., frozen to the page's loaded `target_date` `2026-12-24` when the operator started entering last night's collections, **with a warning banner** if midnight IST has passed since page load so the operator knows which date receives the entries!).
  - `created_at` is stored in UTC (`2026-12-24T18:32:00Z`) and rendered in IST (`25 Dec 2026, 12:02 AM IST`).
- **Related Rules:** `BR-DC-05`, `BR-DC-06`, `BR-BD-02`, `BR-FMT-04`.

### `EC-23` Backdated Entry for a Date That Already Has `NOT_PAID`
- **Scenario:** On `21 Dec 2026`, Ramesh's `₹50,000` loan was recorded as `Not Paid` (`₹0`). On `23 Dec 2026`, Father checks the paper pocket book and realizes Ramesh actually paid `₹500` on `21 Dec 2026`. Operator opens Backdated Collection and selects `21 Dec 2026`, `₹500`.
- **Expected Behavior (Provisional per `OQ-03`):**
  - System detects the existing `NOT_PAID (₹0)` entry for `(loan_id, 2026-12-21)`.
  - It must **NOT** silently create a duplicate second row **and must NOT** silently overwrite history!
  - UI surfaces clear prompt: *"21 Dec 2026 is currently recorded as Not Paid (₹0). Convert this entry to Paid ₹500 via audited correction?"*
  - Upon confirmation (with optional/required note), updates status/amount via controlled correction (`NOT_PAID ₹0 → PAID ₹500`), logs `audit_events` with `old_values`, `new_values`, `performed_by`, `created_at` (23 Dec IST), and updates `recorded_collections` (`+₹500`), `remaining_amount` (`-₹500`), and Dashboard totals.
- **Related Rules:** `BR-BD-01`–`BR-BD-05`, `BR-AU-02`, `OQ-03`.

### `EC-24` Backdated Entry for a Date That Already Has `PAID`
- **Scenario:** `21 Dec 2026` already has `PAID ₹500`. Operator attempts a backdated `₹200` entry for `21 Dec 2026`.
- **Expected Behavior (Provisional per `OQ-03`):**
  - Rejected as duplicate date conflict (`409 Conflict`) with message pointing to the existing `₹500` entry and offering a direct link to **Correct Entry** (e.g., `₹500 → ₹700` with audit reason).
- **Related Rules:** `BR-DC-23`, `BR-BD-05`, `OQ-03`.

### `EC-25` Backdated Entry Before `loan_date` or in the Future
- **Scenario:** Loan started `10 Dec 2026`; today is `24 Dec 2026`. Operator selects `05 Dec 2026` or `25 Dec 2026` in Backdated Entry.
- **Expected Behavior:** Both rejected (`422`) with clear messages (*"Payment date cannot be before loan start date (10 Dec 2026)"* / *"Payment date cannot be in the future"*).
- **Related Rules:** `BR-BD-04`, `OQ-15`.

### `EC-26` Backdated Entry Against a Completed Loan
- **Scenario:** Loan was marked `COMPLETED` on `20 Dec` (`₹40,000` recorded + `₹10,000` completion adjustment). On `24 Dec`, operator tries to add a forgotten `₹500` backdated payment for `18 Dec`.
- **Expected Behavior (Provisional per `OQ-02`, `OQ-09`):**
  - Blocked (`409 Conflict`): *"Loan is Completed with a ₹10,000 Completion Adjustment. To add missed entries, an Admin must reopen the loan first."*
  - Prevents silently breaking `recorded_collections + completion_adjustment == repayment_amount`.
- **Related Rules:** `BR-CP-07`, `OQ-02`, `OQ-09`.

---

## 5. Corrections & Loan Completion Reconciliation

### `EC-27` Editing Historical Payment Upward Causing `remaining < 0`
- **Scenario:** `₹50,000` loan currently has `₹49,500` recorded (`₹500` remaining). Operator tries to edit an earlier `₹500` entry to `₹2,000` (which would raise total to `₹51,000`, making `remaining = -₹1,000`).
- **Expected Behavior (Provisional per `OQ-01`):**
  - Rejected (`422`): *"Cannot increase by ₹1,500; only ₹500 remains on this loan (max allowed value for this entry: ₹1,000)."*
  - Original `₹500` entry and balances remain unchanged; no negative remaining ever stored.
- **Related Rules:** `BR-AU-04`, `OQ-01`.

### `EC-28` Editing Historical Payment Downward (Typo Fix)
- **Scenario:** Operator accidentally saved `₹5,000` instead of `₹500` on `22 Dec`.
- **Expected Behavior:**
  - Operator opens Loan Detail → Payment History → Correct Entry → enters `₹500` and reason `"Typing error, cash received was 500"`.
  - Backend updates entry inside a transaction, inserts append-only `audit_events` row (`old: {amount: "5000.00"}`, `new: {amount: "500.00"}`), increases `remaining_amount` by `₹4,500`, and updates Dashboard & Reports immediately.
  - Viewing the payment's audit history shows both original `₹5,000` and corrected `₹500`.
- **Related Rules:** `BR-AU-01`–`BR-AU-03`.

### `EC-29` Attempting to Hard-Delete a Payment, Loan, or Closure Record
- **Scenario:** User or client attempts `DELETE /collections/{id}`, `DELETE /loans/{id}`, or `DELETE /closures/{id}`.
- **Expected Behavior:**
  - No hard-delete endpoints exist (`405 Method Not Allowed` or `403 Forbidden`).
  - Erroneous entries use controlled correction (`PAID → NOT_PAID ₹0` with audit reason if entered for someone who didn't pay, or `CANCELLED` loan if `0` active payments per `OQ-13`).
- **Related Rules:** `BR-AU-01`, `OQ-13`.

### `EC-30` Completing a Loan with `₹0` Recorded Collections
- **Scenario:** Borrower took `₹50,000` (`₹45,000` disbursed) and paid it back completely offline / lump sum without a single software entry (`recorded_collections = ₹0`). Operator clicks **Mark Completed**.
- **Expected Behavior:**
  - Completion confirmation modal displays prominent **high-friction warning**: *"Recorded Collections: ₹0. Completion Adjustment will be ₹50,000 (100% unrecorded). Confirm full ₹50,000 repayment was actually received."*
  - Upon confirmation: `recorded_collections = ₹0`, `completion_adjustment = ₹50,000`, `accounted_repaid = ₹50,000`, `remaining_amount = ₹0`, `100%`, `status = COMPLETED`.
  - **No fake daily entries created.** Excluded from Daily Collection. Dashboard clearly shows `Recorded Cash: ₹0`, `Completion Adjustments: ₹50,000`, `Total Accounted Repaid: ₹50,000`.
- **Related Rules:** `BR-CP-01`–`BR-CP-08`.

### `EC-31` Completing a Loan with Exact Match (`₹50,000 / ₹50,000`)
- **Scenario:** Every single payment was recorded accurately: `recorded_collections = ₹50,000`, `repayment_amount = ₹50,000`, `remaining_amount = ₹0`. Operator clicks **Mark Completed**.
- **Expected Behavior:**
  - Confirmation modal shows: `Recorded: ₹50,000 · Completion Adjustment: ₹0 · Final Settled: ₹50,000`.
  - Creates closure record with `completion_adjustment = ₹0.00` (excluded/zero in unrecorded adjustment reports).
  - Loan status becomes `COMPLETED`, leaves Daily Collection and Active Loans count (`-1`), increments Completed Loans (`+1`).
- **Related Rules:** `BR-CP-05`, `BR-CP-07`, `OQ-10`.

### `EC-32` Completing a Loan with Partial Entries (`₹40,000` Recorded / `₹50,000` Target)
- **Scenario:** Core confirmed user example: ₹50,000 loan, ₹40,000 entered, ₹10,000 missed in daily logs though actually repaid.
- **Expected Behavior:**
  - `recorded_collections` stays **`₹40,000`**.
  - Separate `loan_closures` record captures `completion_adjustment = ₹10,000`, `accounted_repaid = ₹50,000`.
  - `remaining_amount = ₹0`, `completion_percentage = 100%`, `status = COMPLETED`.
  - **Zero** fake daily rows created; **zero** fake interest labels created.
  - Daily Collection reports for historical dates still sum strictly to actual entered `₹40,000`.
  - Reconciliation Report shows `₹40,000 recorded + ₹10,000 adjustment = ₹50,000 settled`.
  - Dashboard Outstanding decreases by `₹10,000` (from remaining `₹10,000` to `₹0` — bringing total settled reduction on that loan to the full `₹50,000`!).
- **Related Rules:** `BR-CP-01`–`BR-CP-08`, `BR-DB-03`.

### `EC-33` Double-Click "Confirm Complete" on Loan Closure
- **Scenario:** Operator double-clicks **Confirm Complete** (or two Admin tabs click Complete simultaneously).
- **Expected Behavior:**
  - Row lock (`SELECT ... FOR UPDATE`) on `loans` inside transaction ensures **only one** active `loan_closures` row (`UNIQUE (loan_id) WHERE is_active = true`) is created.
  - Second request gets idempotent replay (if same idempotency key) or `409 Conflict` (*"Loan already completed"*). Never double-counts `₹10,000` adjustment into `₹20,000`!
- **Related Rules:** `BR-CP-03`, `BR-DC-22`.

### `EC-34` Anomaly Guard: Recorded Collections Already Exceed Target
- **Scenario:** Due to corrupted imported data or a future policy change enabling overpayment, `recorded_collections = ₹51,000` on a `₹50,000` loan when completing.
- **Expected Behavior:** Completion guard refuses to silently create a **negative** `completion_adjustment` (`-₹1,000`); surfaces explicit anomaly alert for Admin review.
- **Related Rules:** `BR-CP-03`, `OQ-01`.

---

## 6. Precision, Aggregation, Session & Export

### `EC-35` Floating-Point Precision Trap
- **Scenario:** Sum 100 payments of `₹33.33` or `₹0.10 + ₹0.20` or compute `10%` of `₹33,333.33`.
- **Expected Behavior:** Exact fixed-point arithmetic (`Decimal` / integer paise) yields `₹3,333.00`, `₹0.30`, and `₹3,333.33` with zero `0.30000000000000004` drift. Global invariant `SUM(R) == SUM(C) + SUM(U) + SUM(B)` passes with `0.00` discrepancy.
- **Related Rules:** `BR-FM-01`, `BR-FM-02`, Section 13.3 of `business-rules.md`.

### `EC-36` Dashboard vs All Loans vs Reports Cross-Check
- **Scenario:** After a sequence of new loans, partial Daily Collection submit, backdated entry, payment correction, and loan completion.
- **Expected Behavior:**
  - `Dashboard.Total Recorded Collections` == `SUM(All Loans.recorded_collections)` == `Reports.Collection Summary (All Time)`.
  - `Dashboard.Total Completion Adjustments` == `SUM(Completed Loans.completion_adjustment)` == `Reports.Reconciliation Adjustments`.
  - `Dashboard.Total Outstanding` == `SUM(Active Loans.remaining_amount)`.
  - Dashboard displays **no** "Today's Collection" and **no** progress bars/charts.
- **Related Rules:** `BR-DB-01`–`BR-DB-04`, Section 13.3 of `business-rules.md`.

### `EC-37` Large Dataset & Pagination
- **Scenario:** Business grows to 500 active loans, 2,000 completed loans, and 100,000+ collection entries.
- **Expected Behavior:**
  - Dashboard and Reports use SQL aggregate queries (`SUM`, `COUNT`, `GROUP BY`) — never pulling 100k rows to FastAPI memory or browser JS.
  - All Loans, Ledger, and Payment History are paginated server-side (with stable sort + index on `(loan_id, collection_date)` and `status`).
  - Daily Collection renders all active loans cleanly (or searchable/virtualized rows if > 200 active loans) without losing unsaved edits while searching/filtering!
- **Related Rules:** `BR-FM-03`.

### `EC-38` Session Expiry Mid-Entry
- **Scenario:** Operator spends 20 minutes entering custom amounts & toggling 5 `Not Paid` rows on Daily Collection. Auth session expires right before clicking **Confirm & Save**.
- **Expected Behavior:**
  - Backend returns `401 Unauthorized`; zero rows written.
  - Frontend **preserves unsaved draft edits temporarily in memory / non-persistent tab state** (no sensitive auth tokens or secrets stored in `localStorage`) and prompts re-login so the operator does **not** lose 20 minutes of work!
  - If session expires mid-submit (e.g., 10 rows succeeded, 15 hit `401`), re-auth + refresh shows 10 already saved and 15 ready to retry cleanly (`BR-DC-19`, `BR-DC-22`).
- **Related Rules:** `BR-DC-19`, `BR-DC-22`, `OQ-07`.

### `EC-39` CSV Export Kannada Encoding & Formula Injection
- **Scenario:** Operator exports Person Ledger / Reconciliation Report containing `ರಮೇಶ್`, `₹1,00,000`, and a note starting with `=SUM(A1:A2)` and opens it in Microsoft Excel.
- **Expected Behavior:**
  - Response includes `Content-Type: text/csv; charset=utf-8` and starts with UTF-8 BOM (`\xef\xbb\xbf`) so Excel renders Kannada script accurately.
  - Numeric columns export clean machine-readable exact values (e.g., `100000.00`) or clearly labelled INR text consistently.
  - Any text cell beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` is neutralized with a leading apostrophe `'`.
- **Related Rules:** `BR-FMT-07`, `OQ-18`.

---

## 7. Real-World Acceptance Test Scenarios Matrix

These scenarios serve as concrete inputs for automated Pytest/Playwright suites and manual UAT before production go-live:

| Test ID | Scenario | Setup / Action | Expected Pass Criteria |
|---|---|---|---|
| `T-01` | Inline First Loan (Kannada) | `+ New Loan`: `ರಮೇಶ್` / `ಅಂಗಡಿ ರಮೇಶ್`, `₹50,000`, `10%`, `24 Dec 2026` | 1 person + 1 loan created atomically; `disbursed=₹45,000`, `repayment=₹50,000`, `daily=₹500`; appears in Daily Collection |
| `T-02` | Duplicate Kannada Name Disambiguation | `+ New Loan`: `ರಮೇಶ್` / `ಹೋಟೆಲ್ ರಮೇಶ್`, `₹10,000` → choose "Create new person" | 2 distinct `person_id`s; 2 separate rows in Daily Collection & All Loans |
| `T-03` | Repeat Loan via `+` Icon | Click `+` beside `ರಮೇಶ್` (`#P1`) → add `₹1,00,000` loan | Still same `#P1`; 2 active loans under `#P1`; 2 independent rows in Daily Collection (`₹500` & `₹1,000` default) |
| `T-04` | Daily Collection Defaults & `Not Paid` Toggle | Leave Loan 1 `₹500` (default Paid), tap `+` on Loan 2 (`₹1,000→₹2,000`), type `₹700` on Loan 3, toggle `Not Paid` on Loan 4 (`₹0`) | No manual Paid button shown; confirmation modal reads `Paid: 3 (₹3,200) · Not Paid: 1`; DB saves exact 4 rows independently |
| `T-05` | Partial Failure Independence | Force server conflict/error on 1 of 4 rows during Submit | 3 valid rows **stay committed**; 1 row shows error + Retry; NO rollback of the 3 |
| `T-06` | Network Timeout Retry / Double-Click | Simulate dropped response after commit, click Retry with same `idempotency_key` | Exactly **1** row exists in DB; balance deducted once |
| `T-07` | Backdated Entry on Empty Date | Today `24 Dec`, enter `₹500` for `21 Dec` | `collection_date = 2026-12-21`, `created_at` = `24 Dec` (UTC stored, IST shown); flagged backdated |
| `T-08` | Backdated Entry on Existing `Not Paid` Date | `21 Dec` already `NOT_PAID (₹0)`; backdate `₹500` for `21 Dec` | Prompts audited correction (`NOT_PAID→PAID`); 1 active row on `21 Dec`; audit event recorded |
| `T-09` | Controlled Payment Correction | Edit `₹5,000` typo down to `₹500` with reason | `remaining` increases by `₹4,500`; audit log retains `old=5000.00`, `new=500.00`, reason, actor |
| `T-10` | Overpayment Guard | Loan remaining `₹500`; attempt `₹600` daily entry or edit causing remaining `< 0` | Rejected (`422`); `remaining` stays `>= ₹0` |
| `T-11` | Completion Reconciliation (`₹40k` of `₹50k`) | Loan target `₹50,000`, recorded `₹40,000` → click **Mark Completed** & confirm | `recorded=₹40,000`, `adjustment=₹10,000`, `accounted=₹50,000`, `remaining=₹0`, `100%`; zero fake entries; excluded from Daily Collection |
| `T-12` | Zero-Recorded Completion | Loan target `₹50,000`, recorded `₹0` → confirm high-friction modal | `recorded=₹0`, `adjustment=₹50,000`, `remaining=₹0`, `COMPLETED` |
| `T-13` | Exact-Match Completion | Loan target `₹50,000`, recorded `₹50,000` → confirm complete | `adjustment=₹0`, `remaining=₹0`, `COMPLETED` |
| `T-14` | Dynamic Duration Independence | Backdate loan `loan_date` 400 days ago with `₹10,000` paid of `₹50,000` | `remaining` is **still `₹40,000`**; zero overdue fee/interest; stays `ACTIVE` |
| `T-15` | IST Midnight Boundary | Execute submit at `2026-12-24T18:35:00Z` (`2026-12-25 00:05 IST`) | Default `collection_date` is **`2026-12-25`** (IST), never `2026-12-24` (UTC) |
| `T-16` | Dashboard Rules & Invariant Check | Open Dashboard after `T-01`–`T-15` | No "Today's Collection"; no progress bars/charts; Recorded vs Completion Adjustments clearly separated; `SUM(R) == SUM(C) + SUM(U) + SUM(B)` exact to `₹0.00` |
