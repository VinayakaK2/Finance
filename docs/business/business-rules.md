# Business Rules — Finance Ledger & Daily Collection Management System

> **Status:** Draft v1.0 (Phase 0 / Phase 1 Documentation)  
> **Primary Source:** [`ChatGPT-Ledger Software!-20261224-0802.md`](../../ChatGPT-Ledger%20Software%21-20261224-0802.md) (all 6 turns, including inline `<response-annotations>` blocks in Turn 3, Turn 5, and Turn 6).  
> **Scope Notice:** `Ledger Software.txt` (referenced in Turn 5, line 2314) and the external `image.webp` attachment (referenced in Turn 2, line 405) are **not present** in this repository. See [`open-questions.md`](open-questions.md#oq-19-missing-source-artifacts--transcript-gaps).

---

## 1. Rule Classification Legend

Every rule in this document is explicitly tagged so engineering never confuses a settled requirement with a provisional assumption:

| Tag | Meaning | Policy Authority |
|---|---|---|
| **CONFIRMED** | Directly stated or explicitly approved by the user in the chat export | Locked product requirement |
| **CONFIRMED (CORRECTED)** | Explicitly corrected by the user via text or `<response-annotations>`, overriding an earlier AI proposal | Locked requirement; overrides prior draft |
| **INFERRED / PROPOSED** | Sensible technical/operational default derived from domain context; **not** explicitly approved by the user | Safe baseline pending confirmation |
| **UNRESOLVED (`OQ-XX`)** | Ambiguous or undecided financial/policy rule | Tracked in [`open-questions.md`](open-questions.md); do **not** hardcode as final policy |

---

## 2. Informal Lending Workflow & Context

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-WF-01` | The business is an informal, trust-based private lending operation run by the owner ("Papa") without formal legal loan paperwork. Borrowers receive cash loans based on personal trust. | **CONFIRMED** | Turn 1, L12–18 |
| `BR-WF-02` | Today's manual workflow uses two physical books: a small pocket book held by each borrower (written during daytime collection) and a master ledger book maintained at night by the operator ("son"). | **CONFIRMED** | Turn 1, L20 |
| `BR-WF-03` | The primary operational pain point is spending ~30 minutes nightly manually rewriting dates and repeating daily amounts for every borrower. Minimizing daily entry effort is the core product goal. | **CONFIRMED** | Turn 1, L22; Turn 4, L1188 |
| `BR-WF-04` | The software is a **digital record-keeping and reconciliation tool** for the business operator (son) and owner (father), **not** a traditional double-entry accounting ERP or bank loan-origination suite. | **INFERRED / PROPOSED** | Turn 2, L690 |
| `BR-WF-05` | The physical pocket book held by the borrower continues to exist outside the software unless the owner decides otherwise. The software must remain accurate regardless of paper-book delays. | **INFERRED / PROPOSED** | Turn 1, L20 |

> **Compliance Awareness Note (Non-Legal):** Private money-lending businesses in India may be subject to state-specific statutes (e.g., Karnataka Money Lenders Act, licensing requirements, statutory caps, receipt requirements). This software is designed strictly for internal ledger record-keeping and reconciliation; applicability of local laws should be verified independently with a qualified legal advisor. (Ref: Turn 2, L692; [`OQ-18`](open-questions.md#oq-18-backups-exports-retention-and-compliance-awareness)).

---

## 3. Kannada Naming & Unique Person Identity

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-ID-01` | Borrower names are stored and displayed in **Kannada script** because the owner (father) reads Kannada. | **CONFIRMED** | Turn 1, L31 |
| `BR-ID-02` | Each borrower record has two name fields: (1) `name_kn` — primary Kannada name (required), and (2) `extra_name` — optional identification/disambiguator in Kannada (e.g., shop name, village, family qualifier such as `ಅಂಗಡಿ ರಮೇಶ್` or `ಹೋಟೆಲ್ ಮಹೇಶ್`). | **CONFIRMED** | Turn 1, L28–31; Turn 4, L1069–1071 |
| `BR-ID-03` | **Identity is NEVER determined by name alone.** Two distinct real-world borrowers may share the exact same Kannada name (e.g., two people both named `ರಮೇಶ್`). Every person record receives a system-generated unique internal ID (`UUID` or surrogate PK). | **CONFIRMED** (structurally required; reinforced in Turn 4, L1096) | Turn 1, L28–31; Turn 4, L1096 |
| `BR-ID-04` | The UI must accept both native Kannada Unicode typing/OS IME input **and** phonetic transliteration (English-to-Kannada) as a convenience helper, storing canonical UTF-8 Kannada text. | **INFERRED / PROPOSED** | Turn 1, L31 (operational requirement for fast nightly entry) |
| `BR-ID-05` | Before comparison/search, text inputs should trim leading/trailing whitespace, collapse internal repeated whitespace, and normalize to Unicode **NFC**. Original display casing/characters (for mixed scripts) and valid Kannada ZWJ/ZWNJ sequences must not be corrupted. See [`EC-02`](edge-cases.md#ec-02-kannada-unicode-normalization-whitespace--search). | **INFERRED / PROPOSED** | Technical data-integrity best practice |
| `BR-ID-06` | Creating a loan with a name matching an existing person should surface a non-blocking suggestion ("Did you mean existing `ರಮೇಶ್ — ಅಂಗಡಿ ರಮೇಶ್`?") so the operator can either attach the loan to the existing person or explicitly confirm creating a new distinct person. | **INFERRED / PROPOSED** | Prevents accidental duplicate person profiles without blocking legitimate same-name borrowers |
| `BR-ID-07` | UI labels/chrome language (English vs bilingual English+Kannada vs Kannada toggle) is **unresolved**. All borrower names and extra names must always render in Kannada using a legible Kannada font (e.g., `Noto Sans Kannada`). | **UNRESOLVED (`OQ-12`)** | Turn 4, L928; [`open-questions.md`](open-questions.md#oq-12-ui-language-mode--yesterdays-status-indicator) |

---

## 4. Combined Person + Loan Creation (No Separate People Management Page)

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-PL-01` | There is **NO separate "People Management" page** and **NO prerequisite "first create person, then create loan" workflow**. All person fields live inside the single loan creation flow. | **CONFIRMED (CORRECTED)** | Turn 5, Annotation 2 (`98ca121a-2f42-4a19-ae17-e40932ac8a23`) |
| `BR-PL-02` | Do **NOT** render two separate primary buttons ("Add Person" and "Add Loan") on the Dashboard or navigation. Provide **one** unified loan-creation action (e.g., `+ New Loan`). | **CONFIRMED (CORRECTED)** | Turn 5, Annotation 1 (`06c6dc7e-5169-43c7-9c74-1cb60c540d3e`) |
| `BR-PL-03` | When creating a **first loan** for a new borrower, entering `name_kn` (+ optional `extra_name`), `loan_date`, and `loan_amount` (plus loan parameters) creates both the `persons` record and the `loans` record atomically in a single backend transaction. | **CONFIRMED (CORRECTED)** | Turn 5, Annotations 1–2; Turn 5, L2320–2328 |
| `BR-PL-04` | Next to an existing person's name (e.g., in All Loans / Ledger / Loan Detail), provide a **`+` icon/action** that opens the loan-creation form **pre-bound to that existing person's internal ID** so adding a repeat loan never requires retyping their name or risking a duplicate person profile. | **CONFIRMED (CORRECTED)** | Turn 5, Annotation 1 (`06c6dc7e-5169-43c7-9c74-1cb60c540d3e`); Turn 5, L2356–2360 |
| `BR-PL-05` | At the **database/domain level**, `persons` and `loans` **remain separate relational tables** (`1 person : N loans`). Combining them in the UI does **not** flatten them in the database. | **CONFIRMED / ARCHITECTURAL** | Turn 4, L1795–1811; needed for `BR-ID-03` & `BR-ML-01` |
| `BR-PL-06` | The main navigation contains **no** standalone People page. Person-level consolidated views (all loans belonging to one person + `+` button) are accessed inline via All Loans / Ledger rows. | **CONFIRMED (CORRECTED)** | Turn 5, Annotation 2 |

---

## 5. Multiple Independent Loans per Person

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-ML-01` | One person can hold **multiple simultaneous and historical loans** (e.g., `₹50,000`, `₹1,00,000`, and `₹10,000` active at the same time, or repeat loans after prior loans complete). | **CONFIRMED** | Turn 1, L46; Turn 5, L2332–2360 |
| `BR-ML-02` | Each loan is a **completely independent financial account** with its own `loan_date`, `loan_amount`, `deduction_rate`/`deduction_amount`, `disbursed_amount`, `repayment_amount`, `daily_installment`, payment history, remaining balance, completion adjustment, and status. | **CONFIRMED** | Turn 1, L46; Turn 2, L417; Turn 2, L540 |
| `BR-ML-03` | Every active loan appears as its **own separate row** in Daily Collection and All Loans / Ledger. Repeating the person's Kannada name across rows is expected and acceptable; each row must display disambiguating context (`extra_name`, `loan_date`, `loan_amount`). | **CONFIRMED** | Turn 2, L415–419, L472–526 |
| `BR-ML-04` | Payments are **always** recorded against a specific `loan_id`. The system must **never** auto-merge loans, auto-split a lump sum across multiple loans, or spill excess payment from one loan into another loan of the same person. | **CONFIRMED** | Turn 2, L417, L540 |
| `BR-ML-05` | If a person pays on Loans 1 and 2 (`₹50,000` and `₹1,00,000`) but does not pay on Loan 3 (`₹10,000`), only Loans 1 and 2 record payments; Loan 3 records `Not Paid` (`₹0`) (see [`OQ-11`](open-questions.md#oq-11-explicit-not_paid-row-vs-omitted--skipped-entry) for explicit `NOT_PAID` vs skip). | **CONFIRMED** | Turn 2, L417; Turn 3, L703–709 |

---

## 6. Loan Amounts & Configurable Upfront Deduction

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-LN-01` | The system operates an **upfront deduction model**: when a borrower asks for a loan amount (e.g., `₹50,000`), a percentage is deducted upfront (`10% = ₹5,000`), the borrower actually receives cash of `₹45,000` (`disbursed_amount`), and the total repayment target is `₹50,000` (`repayment_amount`). | **CONFIRMED** | Turn 1, L14–16 |
| `BR-LN-02` | The **default deduction rate is `10%`** (configurable in Settings and overridable per loan because actual deduction depends on trust in the borrower). | **CONFIRMED** (default 10% & person-dependent trust); **Settings/override guardrails `UNRESOLVED` (`OQ-06`)** | Turn 1, L14–18 |
| `BR-LN-03` | **`disbursed_amount` (actual cash handed out) and `repayment_amount` (total amount to be collected back) MUST be stored separately** and never conflated in calculations or dashboard metrics. | **CONFIRMED** | Turn 1, L16; Turn 1 reply L100, L148 |
| `BR-LN-04` | Exact deduction calculation rule for non-integer/fractional results (e.g., `7.5%` on `₹10,125`) and whether `repayment_amount` can ever be manually set different from `loan_amount` are **unresolved**. | **UNRESOLVED (`OQ-05`, `OQ-06`)** | [`open-questions.md`](open-questions.md#oq-05-rounding--daily-installment-for-non-multiples-of-100) |
| `BR-LN-05` | `loan_amount` must be strictly greater than `0` (`> 0`). `deduction_amount` must be `>= 0` and strictly less than `loan_amount` (so `disbursed_amount > 0`). | **INFERRED / PROPOSED** | Fundamental financial validation (see [`EC-05`](edge-cases.md#ec-05-loan-amount-0-negative-non-numeric-or-invalid-deduction)) |
| `BR-LN-06` | Once a loan has been saved with collection entries, core monetary terms (`loan_amount`, `deduction_amount`, `disbursed_amount`, `repayment_amount`) must **not** be silently mutated. Any change policy for erroneous loans is unresolved. | **INFERRED / PROPOSED (`OQ-13`)** | Financial audit integrity |
| `BR-LN-07` | Minimum required loan creation fields: `name_kn` (or existing `person_id`), `loan_date`, `loan_amount`. Optional field: `extra_name`. System previews `deduction_amount`, `disbursed_amount`, `repayment_amount`, and `daily_installment` (derived or editable) before save. | **CONFIRMED** (core fields); **auto-preview & editability `INFERRED / PROPOSED`** | Turn 1, L24–31; Turn 4, L1165–1174 |

**Confirmed Examples from Source:**
- Loan `₹50,000` at `10%` deduction → Deduction `₹5,000`, Actual Disbursed `₹45,000`, Repayment Target `₹50,000`, Example Daily Installment `₹500`.
- Loan `₹10,000` at `10%` deduction → Deduction `₹1,000`, Actual Disbursed `₹9,000`, Repayment Target `₹10,000`, Example Daily Installment `₹100`.

---

## 7. Dynamic Duration (NO Duration-Based Calculations)

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-DUR-01` | Duration is **completely dynamic, NOT fixed or mandatory**. While "3 months" or "~100 days" is an informal baseline, real loans may finish in **1 month, 3 months, 4 months, 6 months, 1 year, or any duration** depending on borrower circumstances, holidays, or extra payments. | **CONFIRMED (CORRECTED)** | Turn 1, L14; Turn 5, Annotation 3 (`d42c7559-88c0-49a2-b94b-b4e38ebb3e09`); Turn 6, Annotation 1 (`99756365-4e3b-4e27-8724-b3feab879dbc`) |
| `BR-DUR-02` | **CRITICAL PROHIBITION:** The calculation engine must **NEVER** calculate `repayment_amount`, `recorded_collections`, `remaining_amount`, `completion_percentage`, overdue balance, or penalties from elapsed days, expected duration, or a fixed 90-day / 3-month / 100-day formula. | **CONFIRMED (CORRECTED)** | Turn 5, Annotation 3; Turn 6, Annotation 1 ("tum entries ke basis pe calculate karo aur entered amount ke basis pe calculate karo") |
| `BR-DUR-03` | All loan balances derive **strictly from `repayment_amount` and actual entered collection records** (plus `completion_adjustment` only when manually marked Completed). | **CONFIRMED (CORRECTED)** | Turn 5, Annotation 3; Turn 6, L2384 |
| `BR-DUR-04` | If an `expected_duration_days` or `expected_end_date` field is stored at all, it must be **optional and purely informational** — never driving status transitions, overdue blocking, or financial formulas. | **INFERRED / PROPOSED** | Consistent with `BR-DUR-01` and `BR-DUR-02` |
| `BR-DUR-05` | Passing 90 days, 100 days, 3 months, or 1 year does **NOT** automatically close, freeze, penalize, or add interest to a loan. A loan stays `ACTIVE` until explicitly marked `COMPLETED` (see [`OQ-10`](open-questions.md#oq-10-auto-completion-vs-manual-completion-when-remaining--0)). | **CONFIRMED (CORRECTED)** | Turn 6, L2385 |

> **Historical Note on the "3 Months vs 100 Days" Confusion:**  
> In Turn 1, the user casually said "3 months" while also giving `₹50,000 → ₹500/day` and `₹10,000 → ₹100/day` (which equals `100` paying days, ~3.3 months). GPT-6 repeatedly treated this as a blocking conflict (`₹500 × 90 = ₹45,000`). In **Turn 5 and Turn 6**, the user explicitly resolved this: **do not calculate from 3 months or any fixed duration at all** — calculate solely from entered payment amounts!

---

## 8. Daily Collection Rules

### 8.1 Layout & Row Contents

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-DC-01` | Daily Collection uses a **compact table/row layout**, **NOT cards**. One horizontal row per active loan, stacked vertically. | **CONFIRMED** | Turn 2, L419–421 |
| `BR-DC-02` | Each row displays: (1) Person Kannada name (plus `extra_name` for disambiguation), (2) `loan_date` (when the loan was taken), (3) `loan_amount`, (4) collection amount input/control (prefilled), (5) **`Not Paid` toggle** (only manual status selector), (6) derived Status indicator (`Paid` / `Not Paid`). | **CONFIRMED** | Turn 1, L31; Turn 2, L419; Turn 3, L703–709 |
| `BR-DC-03` | Showing a small read-only indicator of **previous collection status** (e.g., whether the borrower paid yesterday: `"kal diye the ki nahi"`) was mentioned in the user's initial prompt. | **INFERRED / PROPOSED** (needs UI/rule confirmation; see [`OQ-12`](open-questions.md#oq-12-ui-language-mode--yesterdays-status-indicator)) | Turn 1, L31 |
| `BR-DC-04` | Only **active loans** appear in Daily Collection. Completed (and cancelled) loans are strictly excluded. | **CONFIRMED** | Turn 1 reply L318; Turn 2, L606; Turn 4, L2184 |

### 8.2 Date Behavior (Automatic IST)

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-DC-05` | The collection date for normal daily collection is **captured automatically by the backend/system using IST (`Asia/Kolkata`)**. The operator does **not** manually pick or retype the date for every row. | **CONFIRMED** | Turn 1, L33; Turn 2, L419; Turn 4, L1289–1291 |
| `BR-DC-06` | The collection date should **not** be cluttered/repeated as an editable input inside every row. Displaying it once cleanly in the page header and confirmation popup keeps context clear (especially near IST midnight — see [`EC-22`](edge-cases.md#ec-22-ist-midnight-date-rollover--utc-drift)). | **CONFIRMED** (no manual per-row date); **header/popup display `INFERRED / PROPOSED`** | Turn 2, L419 ("Wo humein dikhna nahi chahiye"); Turn 3, L707 (loan date IS shown per row) |

> **Important Disambiguation — Loan Date vs Collection Date:**  
> In Turn 2 (L419), the user says the **auto collection date** shouldn't require manual entry/display clutter. In Turn 3 (L707), the user confirms **loan date** (`"loan kab liya tha, wo date"`) **should** be shown in each Daily Collection row so multiple loans for the same person can be told apart.

### 8.3 Amount Prefill, Increment (`+`), and Custom Amounts

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-DC-07` | Each row's collection amount is **automatically prefilled** with the loan's `daily_installment` (e.g., `₹50,000 → ₹500`, `₹10,000 → ₹100`). | **CONFIRMED** | Turn 1, L33–35 |
| `BR-DC-08` | Default `daily_installment` formula when creating a loan is **1% of `loan_amount`** (`₹10,000 → ₹100`, `₹50,000 → ₹500`, `₹1,00,000 → ₹1,000`), editable per loan at creation time. | **INFERRED / PROPOSED** (matches both user examples; non-multiples of ₹100 unresolved — see [`OQ-05`](open-questions.md#oq-05-rounding--daily-installment-for-non-multiples-of-100)) | Turn 1, L18, L33 |
| `BR-DC-09` | Each row provides a **`+` / increment icon** that steps the amount up by one default daily installment unit (e.g., `₹500 → ₹1,000 → ₹1,500`). | **CONFIRMED** (`+` doubles ₹500 to ₹1,000); **subsequent step / `-` / cap behavior `UNRESOLVED` (`OQ-16`)** | Turn 1, L35 |
| `BR-DC-10` | Each row allows direct manual entry of **any custom positive amount** (e.g., `₹600`, `₹700`, `₹250`). | **CONFIRMED** | Turn 1, L35 |
| `BR-DC-11` | The system should store **both** the actual `amount` collected **and** the `default_installment_snapshot` (the loan's default daily amount at the time of entry) so audit/history can tell whether a payment matched the default or was custom. | **INFERRED / PROPOSED** | Turn 4, L2218 |
| `BR-DC-12` | If a loan's `remaining_amount` is less than its `daily_installment` (e.g., ₹300 left on a ₹500/day loan), prefill policy is unresolved. Provisional safe default: prefill `min(daily_installment, remaining_amount)` and display the original `₹500` default as reference text. | **UNRESOLVED (`OQ-14`)** | Derived edge case ([`EC-08`](edge-cases.md#ec-08-final-installment-smaller-than-default-daily-amount)) |

### 8.4 Default Paid & `Not Paid` Toggle

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-DC-13` | Every row defaults to **`Paid`** status on page load. There is **NO manual "Paid" selection button or checkbox** because most borrowers pay daily and forcing clicks on every Paid row wastes time. | **CONFIRMED (CORRECTED)** | Turn 3, L703–705 ("Sirf not paid select karne ka option hoga, paid select karne ka option nahi hoga") |
| `BR-DC-14` | Only a **`Not Paid` toggle/control** is offered for selection per row. When toggled ON, the row's status displays `Not Paid`, its effective collection amount for that day is **`₹0`**, and it does **not** reduce the loan's `remaining_amount`. | **CONFIRMED (CORRECTED)** | Turn 3, L703–709 |
| `BR-DC-15` | Toggling `Not Paid` OFF before submitting reverts the row to `Paid` and restores the previous amount (prefilled default or user's custom entry). | **INFERRED / PROPOSED** | Prevents accidental misclick lock-in ([`EC-18`](edge-cases.md#ec-18-accidental-not-paid-toggle-before-submit)) |
| `BR-DC-16` | A row with Status = `Paid` and typed Amount = `₹0` (or blank/negative) must **fail client & server validation** — operator must either enter a positive amount (`> 0`) or toggle `Not Paid`. | **INFERRED / PROPOSED** | Prevents ambiguous `Paid ₹0` corrupt records ([`EC-17`](edge-cases.md#ec-17-paid-row-with-amount-0-or-blank)) |
| `BR-DC-17` | Whether rows left unaddressed should explicitly submit `NOT_PAID` records vs allowing "skip / no entry" for a loan is unresolved. | **UNRESOLVED (`OQ-11`)** | Turn 2, L417 vs Turn 3, L703–709 |

### 8.5 Confirmation Popup & Independent Per-Row Persistence

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-DC-18` | Clicking the bottom **Submit** button does **NOT** immediately write to the database. It opens a **Confirmation Popup** displaying: target IST collection date, total rows, `Paid` count and `₹` sum, `Not Paid` count, and list of Not Paid / modified-amount rows for review. Writes begin only after clicking **Confirm & Save**. | **CONFIRMED** | Turn 3, L705–707; Turn 3 reply L796 |
| `BR-DC-19` | **CRITICAL — NO ALL-OR-NOTHING BATCH ROLLBACK:** After confirmation, **each row is persisted independently in its own database transaction.** If 24 out of 25 rows succeed and 1 row fails (e.g., validation error, conflict, loan already completed, transient DB error), **the 24 valid rows MUST remain saved.** The system must **NOT** roll back all 25 rows. | **CONFIRMED (CORRECTED)** | Turn 5, Annotation 4 (`b1982857-9d13-4728-91e7-1d128970472b`); Turn 6, Annotation 2 (`0efcb21e-7f75-4c1e-b21d-c44f8fe11980`) |
| `BR-DC-20` | The post-submit UI reports exact **per-row results**: `Saved` rows are locked/visually confirmed as saved, and `Failed` rows stay actionable with their specific error message and a **Retry** action (single-row or "Retry Failed Rows"). | **CONFIRMED (CORRECTED)** (direct consequence of `BR-DC-19`) | Turn 5, Annotation 4; Turn 6, Annotation 2 |
| `BR-DC-21` | If the backend accepts a list payload or stores a `submission_run_id` for reporting/debugging convenience, that grouping is **strictly informational metadata** — never a shared rollback transaction boundary. | **INFERRED / PROPOSED** | Implementation safeguard honoring `BR-DC-19` |

### 8.6 Retry & Duplicate Prevention

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-DC-22` | Every row submission carries a client-generated **idempotency key** (e.g., UUID generated per unsaved row intent and preserved across retries). Retrying after a network drop, timeout, or double-click must return the existing saved outcome without creating a duplicate entry. | **INFERRED / PROPOSED** | Essential reliability safeguard for `BR-DC-19` ([`EC-11`](edge-cases.md#ec-11-double-click--rapid-tap-on-confirm--save), [`EC-13`](edge-cases.md#ec-13-network-drop--timeout-after-server-commit)) |
| `BR-DC-23` | Duplicate same-day entries for the same `loan_id` + `collection_date` must be guarded against (via unique DB constraint or explicit confirmation). Whether legitimate **multiple same-day payments** on the same loan are permitted is **unresolved**. | **INFERRED / PROPOSED** (duplicate prevention) / **UNRESOLVED (`OQ-03`)** (legitimate multi-payment) | Turn 4, L2181 vs Turn 4, L2213 |
| `BR-DC-24` | Server must verify inside the per-row transaction (locking the loan row) that the loan is still `ACTIVE` and validate the amount against the current server-side `remaining_amount` (see [`OQ-01`](open-questions.md#oq-01-overpayment-handling)). | **INFERRED / PROPOSED** | Prevents races between two devices or stale tabs ([`EC-14`](edge-cases.md#ec-14-concurrent-updates-from-two-devices), [`EC-15`](edge-cases.md#ec-15-direct-api-call-attempting-to-collect-against-a-completed--cancelled-loan)) |

---

## 9. Backdated Collections

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-BD-01` | Operators **can record missed collections for past dates** (e.g., today is 23 Dec IST, recording a payment actually received on 21 Dec IST). | **CONFIRMED** | Turn 3, Annotation 2 (`226f484e-3832-4199-b556-8557157a37e7`: `"haan"`) |
| `BR-BD-02` | Every collection record **MUST store two distinct timestamps/dates**: (1) `collection_date` (`DATE` — the actual business date the cash was received in IST, editable for backdated entries), and (2) `created_at` (`TIMESTAMPTZ` — immutable UTC timestamp when the record was entered in software, displayed in IST). | **CONFIRMED** | Turn 3 reply L842–844 |
| `BR-BD-03` | Backdated entries must be marked distinctly (e.g., `is_backdated = (collection_date < created_at_ist_date)`) or visually tagged in Ledger/History and Audit logs for transparency. | **INFERRED / PROPOSED** | Audit clarity |
| `BR-BD-04` | Future `collection_date` values (`> today_ist`) must be rejected. Whether `collection_date < loan_date` or very old backdates (e.g., > 30 days) are blocked or warned is unresolved. | **INFERRED / PROPOSED (`OQ-15`)** | [`open-questions.md`](open-questions.md#oq-15-backdated-entry-window--future-date-policy) |
| `BR-BD-05` | If a backdated entry targets a `(loan_id, collection_date)` that already has a `NOT_PAID` or `PAID` record, the system must **NOT** silently overwrite or silently duplicate it — see [`OQ-03`](open-questions.md#oq-03-multiple-same-day-payments-per-loan) and [`EC-23`](edge-cases.md#ec-23-backdated-entry-for-a-date-that-already-has-not_paid). | **INFERRED / PROPOSED (`OQ-03`)** | Data integrity |

---

## 10. Controlled Corrections & Audit Trail

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-AU-01` | Financial history must **NEVER be silently overwritten or hard-deleted**. Collection entries, loans, and completion records cannot be permanently erased from the database. | **CONFIRMED / NON-NEGOTIABLE** | Turn 1 reply L323; Turn 4, L1905–1916, L2102–2112 |
| `BR-AU-02` | Payment mistakes (e.g., typing `₹5,000` instead of `₹500`, or marking `Not Paid` when borrower actually paid) are fixed via a **controlled correction workflow** that records an immutable `audit_events` entry containing: `entity_type`, `entity_id`, `action`, `old_values`, `new_values`, `reason`, `performed_by`, and `created_at`. | **INFERRED / PROPOSED** (suggested in Turn 1 reply L396 & Turn 4 L2104–2112; role restrictions in [`OQ-08`](open-questions.md#oq-08-role-permissions-matrix-owneradmin-vs-operatorstaff)) | Turn 1 reply L396; Turn 4, L1905–1916 |
| `BR-AU-03` | Correcting a payment recalculates the loan's `recorded_collections`, `remaining_amount`, `completion_percentage`, Dashboard metrics, and Reports immediately on the backend upon transaction commit. | **CONFIRMED** (authoritative recalculation) | Turn 4, L1765–1784 |
| `BR-AU-04` | If editing a historical payment upward would cause `remaining_amount < 0`, the edit is blocked pending overpayment policy ([`OQ-01`](open-questions.md#oq-01-overpayment-handling)). See [`EC-27`](edge-cases.md#ec-27-editing-historical-payment-upward-causing-remaining--0). | **INFERRED / PROPOSED (`OQ-01`)** | Turn 4, L1694–1700 |
| `BR-AU-05` | Audit records are **append-only** (no UPDATE/DELETE endpoints exposed in application code). | **INFERRED / PROPOSED** | Financial integrity |

---

## 11. Loan Completion & Reconciliation

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-CP-01` | Marking a loan `COMPLETED` means the owner confirms the borrower has **repaid the full repayment target in real life**, even if some daily entries were missed/unrecorded in the software. | **CONFIRMED** | Turn 2, L423–429 |
| `BR-CP-02` | **CRITICAL — NO FAKE ENTRIES, NO FAKE INTEREST:** When completing a loan with unrecorded entries (e.g., `₹40,000` recorded on a `₹50,000` loan), the system must **NEVER** invent fake daily payment rows, **NEVER** modify past daily collection dates, and **NEVER** label the difference as "interest". | **CONFIRMED (CORRECTED)** | Turn 3, L703 ("fake interest nahi banana chahiye"); Turn 2 reply L634–646; Turn 3 reply L822–826 |
| `BR-CP-03` | Instead, completion creates a separate immutable **Completion Adjustment** (reconciliation) record (`loan_closures` / `completion_adjustments`) storing `recorded_collections_snapshot`, `completion_adjustment`, `accounted_repaid_amount`, `closure_date` (IST), optional/required `reason` note, `confirmed_by`, and `created_at`. | **CONFIRMED** (concept & distinction) | Turn 2 reply L636–646; Turn 3 reply L824–828; Turn 4, L1890–1903 |
| `BR-CP-04` | **Worked Completion Rule (`₹40,000` recorded, `₹50,000` target):** | **CONFIRMED** | Turn 2, L425–429; Turn 2 reply L586–630; Turn 3 reply L802–828 |

| Field | Value on Completion | Meaning |
|---|---|---|
| Repayment Target (`repayment_amount`) | `₹50,000` | Full loan repayment amount |
| Actual Recorded Collections (`recorded_collections`) | `₹40,000` | Sum of actual entered `PAID` daily/backdated rows (unchanged!) |
| Completion Adjustment (`completion_adjustment`) | `₹10,000` | Separate reconciliation record — NOT a daily cash entry, NOT interest |
| Total Accounted Repaid (`accounted_repaid`) | `₹50,000` | `₹40,000 + ₹10,000` |
| Remaining Balance (`remaining_amount`) | `₹0` | Eliminated from active outstanding |
| Completion Percentage | `100%` | Fully settled |
| Status | `COMPLETED` | Moved out of Active & Daily Collection |

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-CP-05` | If `recorded_collections == repayment_amount` (exact match, e.g., `₹50,000 / ₹50,000`), `completion_adjustment` is `₹0` (`₹0` recorded on closure row or no adjustment line in reconciliation report). | **INFERRED / PROPOSED** | See [`EC-31`](edge-cases.md#ec-31-completing-a-loan-with-exact-match-50000--50000) |
| `BR-CP-06` | Completing a loan requires an **explicit confirmation modal** displaying: `repayment_amount`, `recorded_collections`, `completion_adjustment` (the gap being reconciled), warning if `recorded_collections == ₹0`, and confirmation checkbox/button that full repayment was actually received. | **CONFIRMED** | Turn 4, L1450–1455, L1475 |
| `BR-CP-07` | Once completed, the loan is **immediately excluded from Daily Collection** and from Active Loans count/outstanding, while preserving 100% of its payment history and closure reconciliation record permanently. | **CONFIRMED** | Turn 2 reply L606–608; Turn 4, L1433–1435 |
| `BR-CP-08` | **Completion Adjustment Reporting Separation:** The `₹10,000` completion adjustment must **NOT** be counted inside Daily Collection reports or "Actual Recorded Cash Collections" totals. It appears strictly in the Reconciliation / Completion Adjustments metric and reports. | **CONFIRMED** | Turn 3 reply L826; Turn 4, L1035–1047, L1692 |
| `BR-CP-09` | Reopening a completed loan, editing/reversing a completion adjustment, and adding a backdated payment to a completed loan are **unresolved**. | **UNRESOLVED (`OQ-02`, `OQ-09`)** | [`open-questions.md`](open-questions.md#oq-02-reopening-completed-loans) |
| `BR-CP-10` | Whether reaching `remaining_amount == ₹0` through daily entries automatically marks a loan `COMPLETED` or keeps it `ACTIVE` awaiting manual confirmation is unresolved (provisional default: manual confirmation required, matching Turn 6 L2385). | **UNRESOLVED (`OQ-10`)** | Turn 6, L2385 |

---

## 12. Dashboard & Navigation Rules

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-DB-01` | **NO "Today's Collection" on the Dashboard.** Today's collection total belongs exclusively inside Daily Collection (and date-filtered Reports). | **CONFIRMED (CORRECTED)** | Turn 2, L415 ("Dashboard mein tumne bola ki today's collection hai na, but dashboard mein wo nahi chahiye") |
| `BR-DB-02` | **NO graphical progress bars, decorative charts, donut rings, or oversized promotional KPI cards.** Progress summaries must be **plain text** (e.g., `Collected: ₹15,000`, `Remaining: ₹35,000`, `Percentage: 30%`). | **CONFIRMED (CORRECTED)** | Turn 2, L407–413 ("is tarah image jaisa nahi, ye is tarah hona chahiye ki text mein hona chahiye") |
| `BR-DB-03` | Dashboard must **explicitly distinguish** between: (a) **Recorded Collections** (actual cash entries logged, e.g., `₹40,000`), (b) **Completion Adjustments** (unrecorded gap reconciled at closure, e.g., `₹10,000`), and (c) **Total Accounted Repaid** (`a + b`, e.g., `₹50,000`). Never mislead the owner by summing adjustments into "Cash Collected". | **CONFIRMED** | Turn 2 reply L640–646; Turn 4, L1035–1047 |
| `BR-DB-04` | **Dashboard Core Metrics (all-time unless filtered):** | **CONFIRMED** (core figures; exact display label/disbursed vs issued choice noted in [`OQ-14`](open-questions.md#oq-14-dashboard-disbursed-vs-repayment-issued--final-installment-prefill)) | Turn 1, L31; Turn 2 reply L456–465; Turn 4, L1026–1047 |

| Metric | Definition | Includes Completed Loans? |
|---|---|---|
| Total Disbursed (Cash Given) | `SUM(disbursed_amount)` — actual cash handed out (e.g., `₹45,000` on a `₹50,000` loan) | Yes (all non-cancelled loans) |
| Total Repayment Target (Issued) | `SUM(repayment_amount)` — total value owed back (e.g., `₹50,000` on a `₹50,000` loan) | Yes (optional/companion figure — see `OQ-14`) |
| Total Recorded Collections | `SUM(collection_entries.amount WHERE status = 'PAID')` | Yes |
| Total Completion Adjustments | `SUM(loan_closures.completion_adjustment WHERE is_active)` | Yes (only completed loans have these) |
| Total Accounted Repaid (Settled) | `Total Recorded Collections + Total Completion Adjustments` | Yes |
| Total Outstanding (Remaining) | `SUM(remaining_amount)` across `ACTIVE` loans (`₹0` for `COMPLETED`) | No (`ACTIVE` only) |
| Active Loans Count | `COUNT(loans WHERE status = 'ACTIVE')` | No |
| Completed Loans Count | `COUNT(loans WHERE status = 'COMPLETED')` | Yes |

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-DB-05` | **All Loans / Ledger uses compact table rows, NOT cards.** Clicking a loan row opens its full detail view (loan info, payment history, reconciliation record if completed, audit log, correction & completion actions). | **CONFIRMED** | Turn 2, L421 ("wo bhi same rows mein hona chahiye, is tarah card mein nahi") |
| `BR-DB-06` | Dashboard has a single unified `+ New Loan` action (creating a person inline if new), **NOT** separate "Add Person" and "Add Loan" buttons. | **CONFIRMED (CORRECTED)** | Turn 5, Annotations 1–2 |
| `BR-DB-07` | Main navigation excludes any standalone "People Management" section. (Settled 6-item nav for MVP: `Dashboard`, `Daily Collection`, `All Loans`, `Ledger`, `Reports`, `Settings`, with Completed Loans accessible as a filter/tab in All Loans, Ledger, and Reports.) | **CONFIRMED** (no People page) / **INFERRED** (grouping Completed under All Loans/Ledger) | Turn 5, Annotation 2; aligned with MVP product blueprint |

---

## 13. Exact Financial Formulas & Precision Rules

### 13.1 Numeric Representation (Non-Negotiable)

| ID | Rule | Status | Source |
|---|---|---|---|
| `BR-FM-01` | **NO floating-point arithmetic (`float`, IEEE 754 `double`, JS `Number` arithmetic)** is permitted for money anywhere — database, backend, or frontend. | **CONFIRMED / NON-NEGOTIABLE** | Turn 4, L2097–2098 |
| `BR-FM-02` | **Authoritative Storage:** Store all money values either as **`BIGINT` integer paise** (`1 ₹ = 100 paise`, e.g., `₹50,000.00 → 5_000_000`) **OR** PostgreSQL **`NUMERIC(14, 2)`** paired with Python **`Decimal`**. The engineering architecture/DB spec selects one canonical column type project-wide (no mixing). | **CONFIRMED** (exact fixed-point/integer); **choice between `BIGINT` paise vs `NUMERIC(14,2)` is an architecture decision** | Turn 4, L2097; project engineering constraint |
| `BR-FM-03` | **Server-Side Authority:** All financial calculations execute in one centralized backend calculation service (`FastAPI` + Python `Decimal` / exact integer paise). Frontend values are display-only previews; the backend always recomputes and returns authoritative totals after commit. | **CONFIRMED** | Turn 4, L1520–1524, L1767–1769 |
| `BR-FM-04` | **JSON Serialization:** Transmit monetary values in API responses as decimal strings (e.g., `"50000.00"`) or integer paise (e.g., `5000000`) — never unquoted JS floats that could lose precision on large totals. | **INFERRED / PROPOSED** | Preserves exact precision across Python ↔ TypeScript boundary |
| `BR-FM-05` | **Rounding Rule:** Provisional default is **`ROUND_HALF_UP`** to `2` decimal places (1 paisa) for intermediate/stored money, or nearest whole rupee (`₹1`) **only if** business confirms whole-rupee-only amounts. Exact rounding rule for non-multiples of `₹100` (and deduction rates yielding paise) is **unresolved**. | **UNRESOLVED (`OQ-05`)** | [`open-questions.md`](open-questions.md#oq-05-rounding--daily-installment-for-non-multiples-of-100) |

### 13.2 Canonical Formulas

Let for a single loan `l`:
- `L` = `loan_amount` (principal requested, `> 0`)
- `r` = `deduction_rate` (percentage, default `10%`, `0 <= r < 100`)
- `D` = `deduction_amount`
- `A` = `disbursed_amount` (actual cash handed to borrower)
- `R` = `repayment_amount` (total target to recover; equals `L` under confirmed upfront-deduction workflow — see `OQ-06`)
- `I` = `daily_installment` (default daily prefill amount; provisional default `L × 1%` — see `OQ-05`)
- `C_i` = `amount` of collection entry `i` (`> 0` if `status = 'PAID'`, exactly `0` if `status = 'NOT_PAID'`)
- `C` = `recorded_collections` = `SUM(C_i)` for all active (non-voided) `PAID` entries of loan `l`
- `U` = `completion_adjustment` (`0` while `ACTIVE`; `R - C` at moment of manual `COMPLETED` closure)
- `S` = `accounted_repaid` (recognized repayment settlement)
- `B` = `remaining_amount` (outstanding balance)
- `P` = `completion_percentage`

```text
1. Upfront Deduction (at loan creation):
   D = round_money(L × r / 100)          [default r = 10; rounding per OQ-05]
   A = L - D
   R = L                                  [pending OQ-06 if R ≠ L ever needed]
   I = round_money(L / 100)               [INFERRED default; editable per loan; OQ-05]

2. Recorded Collections (sum of actual entered payments only):
   C = Σ amount   for entries where loan_id = l AND status = 'PAID' AND voided = false
   (Note: NOT_PAID entries have amount = 0 and contribute 0 to C.)

3. Active Loan (status = 'ACTIVE'):
   U = 0
   S = C
   B = R - C                              [invariant: B >= 0 under reject-overpayment default, OQ-01]
   P = round_half_up((C / R) × 100, 1)    [display: e.g., 3.4% or 30%; if integer exact, 30%]

4. Completed Loan (status = 'COMPLETED', manually confirmed):
   U = R - C                              [stored as separate Completion Adjustment record; U >= 0]
   S = C + U                              [equals R exactly]
   B = R - S = 0
   P = 100%

5. Cancelled / Voided Loan (status = 'CANCELLED', if enabled per OQ-13):
   Excluded from ALL active, disbursed, collected, and outstanding dashboard totals.
```

> **Note:** Elapsed days (`today - loan_date`) and `expected_duration` appear in **NONE** of the formulas above, strictly honoring `BR-DUR-02`.

### 13.3 Global Ledger Reconciliation Invariant

Across all non-cancelled loans (`ACTIVE` + `COMPLETED`), the following identity **must hold to the exact paisa at all times**:

```text
SUM(repayment_amount)
  == SUM(recorded_collections)
   + SUM(completion_adjustments)
   + SUM(remaining_amount)
```

If this invariant ever fails (e.g., due to a bug, manual SQL edit, or race condition), it is a **critical financial integrity defect**.

### 13.4 Worked Financial Examples

| Scenario | `L` (Loan) | `D` (10%) | `A` (Disbursed) | `R` (Target) | `C` (Recorded) | `U` (Adjustment) | `S` (Accounted) | `B` (Remaining) | `P` (%) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| New `₹50,000` loan | `₹50,000` | `₹5,000` | `₹45,000` | `₹50,000` | `₹0` | `₹0` | `₹0` | `₹50,000` | `0%` |
| After 30× `₹500` Paid | `₹50,000` | `₹5,000` | `₹45,000` | `₹50,000` | `₹15,000` | `₹0` | `₹15,000` | `₹35,000` | `30%` |
| Day 1 `₹500`, Day 2 `₹500`, Day 3 Not Paid (`₹0`), Day 4 Custom `₹700` | `₹50,000` | `₹5,000` | `₹45,000` | `₹50,000` | `₹1,700` | `₹0` | `₹1,700` | `₹48,300` | `3.4%` |
| Completed with missed entries (`₹40,000` logged) | `₹50,000` | `₹5,000` | `₹45,000` | `₹50,000` | `₹40,000` | `₹10,000` | `₹50,000` | `₹0` | `100%` |
| Completed with exact match | `₹50,000` | `₹5,000` | `₹45,000` | `₹50,000` | `₹50,000` | `₹0` | `₹50,000` | `₹0` | `100%` |
| Small `₹10,000` loan, mid-way | `₹10,000` | `₹1,000` | `₹9,000` | `₹10,000` | `₹3,000` | `₹0` | `₹3,000` | `₹7,000` | `30%` |
| Large `₹1,00,000` loan, day 1 Paid (`₹1,000`) | `₹1,00,000` | `₹10,000` | `₹90,000` | `₹1,00,000` | `₹1,000` | `₹0` | `₹1,000` | `₹99,000` | `1%` |

**Portfolio Aggregation Check (combining rows 4, 6, 7 above):**
- Total Disbursed (`SUM(A)`): `₹45,000 + ₹9,000 + ₹90,000 = ₹1,44,000`
- Total Repayment Target (`SUM(R)`): `₹50,000 + ₹10,000 + ₹1,00,000 = ₹1,60,000`
- Total Recorded Collections (`SUM(C)`): `₹40,000 + ₹3,000 + ₹1,000 = ₹44,000`
- Total Completion Adjustments (`SUM(U)`): `₹10,000 + ₹0 + ₹0 = ₹10,000`
- Total Accounted Repaid (`SUM(S)`): `₹44,000 + ₹10,000 = ₹54,000`
- Total Outstanding (`SUM(B)`): `₹0 + ₹7,000 + ₹99,000 = ₹1,06,000`
- **Invariant:** `₹44,000 + ₹10,000 + ₹1,06,000 = ₹1,60,000 == SUM(R)` ✅

---

## 14. Indian Currency (INR) & Timezone Formatting Rules

| ID | Rule | Status | Example |
|---|---|---|---|
| `BR-FMT-01` | Format all monetary values using the **Indian numbering system (`en-IN` lakh/crore grouping)** with the Rupee symbol `₹` (`U+20B9`). Never use Western millions grouping (`100,000`). | **CONFIRMED** | `₹0`, `₹500`, `₹5,000`, `₹50,000`, `₹1,00,000`, `₹8,50,000`, `₹1,25,00,000` |
| `BR-FMT-02` | Suppress `.00` for display when paise equal zero (`₹50,000` not `₹50,000.00`). If non-zero paise exist, display exact 2 decimal places (`₹1,234.50`). Internal storage and CSV exports may retain `.00` precision consistently. | **INFERRED / PROPOSED** | `₹45,000` / `₹1,234.50` |
| `BR-FMT-03` | All table numeric columns use `tabular-nums` right-aligned styling for instant visual comparison. | **INFERRED / PROPOSED** | UI standard |
| `BR-FMT-04` | Canonical business timezone is **`Asia/Kolkata` (IST, UTC+05:30)**. All `collection_date` and `loan_date` values are calendar `DATE` types evaluated in IST; all event timestamps (`created_at`, `updated_at`) are stored in UTC (`TIMESTAMPTZ`) and converted to IST for display. | **INFERRED / PROPOSED** (India-based operation) | Store `2026-12-23T18:35:00Z` → Display `24 Dec 2026, 12:05 AM IST` |
| `BR-FMT-05` | Recommended display date format: `DD MMM YYYY` (e.g., `23 Dec 2026`) or `DD/MM/YYYY` (`23/12/2026`). Avoid ambiguous US `MM/DD/YYYY`. | **INFERRED / PROPOSED** | `23 Dec 2026` |
| `BR-FMT-06` | Completion percentage displays as plain text: `0%`, `30%`, `3.4%`, `100%` (suppress trailing `.0` for exact integers). | **CONFIRMED** (plain text format) | `Collected: ₹15,000 · Remaining: ₹35,000 · 30%` |
| `BR-FMT-07` | CSV exports must use **UTF-8 with BOM (`\uFEFF`)** so Microsoft Excel renders Kannada names cleanly, and neutralize leading formula characters (`=`, `+`, `-`, `@`). See [`EC-39`](edge-cases.md#ec-39-csv-export-kannada-encoding--formula-injection). | **INFERRED / PROPOSED** | Operational safety |

---

## 15. Traceability: Rejected / Superseded Earlier Proposals

This table records proposals made by GPT-6 in [`ChatGPT-Ledger Software!-20261224-0802.md`](../../ChatGPT-Ledger%20Software%21-20261224-0802.md) that the user **explicitly rejected or corrected**, so no developer reintroduces them:

| Superseded Proposal | Where Proposed | User Correction / Override | Current Rule |
|---|---|---|---|
| Graphical progress bar / image (`30%` visual bar) | Turn 1 reply, L94–98; Turn 2 `image.webp` | Turn 2, L407–413: plain text only | `BR-DB-02` |
| "Today's Collection" metric on Dashboard | Turn 1 reply, L132–145 | Turn 2, L415: remove from Dashboard | `BR-DB-01` |
| Card-based layout for Daily Collection & All Loans | Turn 1 reply, L225–296 | Turn 2, L419–421: row-based tables only | `BR-DC-01`, `BR-DB-05` |
| Typing `₹0` manually for unpaid borrowers | Turn 2 reply, L533, L678 | Turn 3, L703–709: use `Not Paid` toggle instead | `BR-DC-13`, `BR-DC-14` |
| Manual `Paid` selector option on each row | Turn 1 reply, L235; Turn 2 reply, L498 | Turn 3, L703–705: default `Paid`; only `Not Paid` selectable | `BR-DC-13` |
| Fake daily entries or "fake interest" on loan completion | General risk noted in Turn 2 reply, L634 | Turn 3, L703: no fake interest; separate Completion Adjustment | `BR-CP-02`, `BR-CP-03` |
| Separate "Add Person" and "Add Loan" buttons | Turn 4 reply, L1020, L1049–1057 | Turn 5, Annotation 1 (`06c6dc7e-...`): single action + `+` icon on person | `BR-PL-02`, `BR-PL-04` |
| Standalone "People Management" section/workflow | Turn 4 reply, L950, L1061–1097 | Turn 5, Annotation 2 (`98ca121a-...`): merge into Add Loan | `BR-PL-01`, `BR-PL-06` |
| Fixed 3-month / 90-day / 100-day duration calculation | Turn 1 reply, L368–370; Turn 4 reply, L1151–1176 | Turn 5, Annotation 3 (`d42c7559-...`) & Turn 6, Annotation 1 (`99756365-...`): fully dynamic, calculate from entries only | `BR-DUR-01`–`BR-DUR-05` |
| All-or-nothing atomic batch rollback on Daily Collection Submit | Turn 4 reply, L1327–1335, L2187 | Turn 5, Annotation 4 (`b1982857-...`) & Turn 6, Annotation 2 (`0efcb21e-...`): save independently per row *(Note: GPT-6's Turn 6 reply got cut off before confirming point 2)* | `BR-DC-19`, `BR-DC-20` |
