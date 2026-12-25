# Open Questions & Unresolved Policy Decisions

> **Status:** Draft v1.0 (Phase 0 / Phase 1 Documentation)  
> **Rule:** Never silently invent final financial policies where the source transcript is ambiguous. Every unresolved decision below lists options, system impact, and a **safe, reversible provisional default** clearly flagged until the owner/operator confirms.  
> **Source Export:** [`ChatGPT-Ledger Software!-20261224-0802.md`](../../ChatGPT-Ledger%20Software%21-20261224-0802.md)

---

## Summary Index

| ID | Topic | Priority | Status |
|---|---|---|---|
| `OQ-01` | Overpayment handling (payment exceeding `remaining_amount`) | **Blocking** | Open |
| `OQ-02` | Reopening completed loans | **High** | Open |
| `OQ-03` | Multiple same-day payments per loan (& `NOT_PAID` overwrite) | **Blocking** | Open |
| `OQ-04` | Sunday / holiday / non-collection day handling | **Medium** | Open |
| `OQ-05` | Rounding & installment rule for non-multiples of `₹100` | **Blocking** | Open |
| `OQ-06` | Default deduction override rules & `repayment_amount` flexibility | **High** | Open |
| `OQ-07` | Authentication strategy (FastAPI local auth vs Supabase Auth) | **Blocking** | Open |
| `OQ-08` | Role permissions (Owner/Father vs Operator/Son) | **High** | Open |
| `OQ-09` | Completion adjustment edit / reversal / post-closure backdate policy | **Blocking** | Open |
| `OQ-10` | Auto-completion vs manual confirmation when remaining reaches `₹0` | **Medium** | Open |
| `OQ-11` | Explicit `NOT_PAID` row vs omitted/skipped row in Daily Collection | **High** | Open |
| `OQ-12` | UI language mode & "yesterday's payment status" indicator | **Medium** | Open |
| `OQ-13` | Editing loan terms & voiding/cancelling a loan entered by mistake | **High** | Open |
| `OQ-14` | Dashboard "Disbursed" vs "Issued" display & final-installment prefill | **Medium** | Open |
| `OQ-15` | Backdated entry window & future-date policy | **Medium** | Open |
| `OQ-16` | `+` increment button behavior (step size, decrement, cap) | **Low** | Open |
| `OQ-17` | Migrating existing mid-cycle paper ledger loans (opening balances) | **High** | Open |
| `OQ-18` | Backups, exports, retention, and compliance awareness | **Medium** | Open |
| `OQ-19` | Missing source artifacts (`Ledger Software.txt`, `image.webp`, Turn 6 truncation) | **Artifact Gap** | Open |

---

## OQ-01: Overpayment Handling

- **Priority:** Blocking (Financial Engine & DB Constraints)
- **Context:** What happens if a borrower has `₹2,000` remaining and the operator submits `₹2,500` (either by typo, pressing `+`, custom entry, or editing an older entry upward)? GPT-6 recommended rejecting overpayment by default (Turn 4, L1694–1700), but the user did **not** confirm this.
- **Options:**
  1. **Reject overpayment** — Hard block whenever `proposed_total_recorded > repayment_amount`; return clear error displaying exact remaining balance.
  2. **Cap / prompt to reduce** — Block auto-save and offer a one-click option to cap at `remaining_amount` (`₹2,000`).
  3. **Allow overpayment as negative remaining / excess credit** — Track `excess_amount` separately (complex; creates refund/credit liability accounting).
  4. **Redirect excess to another loan** — Violates `BR-ML-04` (independent loans); not recommended.
- **Impact:**
  - *Financial Records:* Governs whether `remaining_amount >= 0` is a strict invariant and whether excess/refund records exist.
  - *Database:* `CHECK` constraints, optional `credit_balance` / `overpayment_entries` table if Option 3 is chosen.
  - *UI/API:* Validation error copy (`422 Unprocessable Entity`), cap prompt, negative-balance display.
- **Safe Provisional Default:** **Option 1 (Reject overpayment)** — enforces `remaining_amount >= 0`, prevents costly typos (e.g., typing `₹5,000` instead of `₹500`), requires zero speculative credit-account schema, and can be relaxed later without losing data.

---

## OQ-02: Reopening Completed Loans

- **Priority:** High
- **Context:** A loan is mistakenly marked `COMPLETED` (e.g., wrong borrower row clicked). Turn 4 (L1785, L2216) flagged this as an open question ("Only through authorized reversal workflow").
- **Options:**
  1. **Strictly disallowed** — Completed loans are permanent; mistakes require an external note or manual replacement loan (risky if accidental click happens).
  2. **Authorized reversal / reopen** — Owner/Admin reverses the closure record (`loan_closures.is_active = false` with `reversed_at`, `reversed_by`, `reversal_reason`, keeping the original closure row permanently in history!), restores `status = 'ACTIVE'`, and writes an immutable `audit_events` row.
  3. **Time-limited undo window** — Same as Option 2, allowed only within e.g. 24 hours of closure.
- **Impact:**
  - *Financial Records:* Changes `Total Completion Adjustments`, `Total Accounted Repaid`, and `Total Outstanding` dynamically if reopened.
  - *Database:* `loan_closures` needs soft-reversal columns (`is_active`, `reversed_at`, `reversed_by`, `reversal_reason`) instead of hard deletion.
  - *UI/API:* `POST /loans/{id}/reopen` endpoint + Reopen modal requiring reason text; confirmation state showing restored `remaining_amount`.
- **Safe Provisional Default:** Design the DB schema to **support Option 2 (non-destructive soft-reversal of closure)**, while keeping the reopen UI button **disabled/restricted to Admin role** until the business approves who may reopen and under what conditions.

---

## OQ-03: Multiple Same-Day Payments per Loan

- **Priority:** Blocking (Database Unique Constraint Design)
- **Context:** Can the same loan legitimately receive two separate cash payments on the same IST calendar date (e.g., `₹300` in the morning and `₹200` in the evening)? Notice the contradiction inside GPT-6's Turn 4 draft: line 2181 listed `"Same loan duplicate date → Duplicate prevented"` as a test, while line 2213 listed `"Same loan mein same day multiple payments?"` as an open question. Also interacts directly with backdating onto a date that already has a `NOT_PAID` entry ([`EC-23`](edge-cases.md#ec-23-backdated-entry-for-a-date-that-already-has-not_paid)).
- **Options:**
  1. **One active entry per `(loan_id, collection_date)`** — Enforce DB unique index on active rows; if the borrower paid twice on one day, the operator edits/corrects the single day's entry (`₹300 → ₹500`) via the audited correction flow (and a `NOT_PAID ₹0` row is converted to `PAID ₹500` via audited correction).
  2. **Multiple timestamped entries per `(loan_id, collection_date)`** — Only reject exact idempotency-key duplicates; allow morning `₹300` + evening `₹200` as two distinct rows (plus warn in UI if an entry already exists for today to stop accidental double entry).
  3. **One Daily Collection row + optional "Additional/Top-up Payment" type** — Keeps normal daily grid unique while allowing extra audited receipts same day.
- **Impact:**
  - *Financial Records:* Determines whether payment history is daily-granular (1 row/date) or receipt-granular (N rows/date).
  - *Database:* `UNIQUE (loan_id, collection_date) WHERE is_voided = false` (Option 1) vs non-unique index + `entry_sequence` / `idempotency_key` unique only (Option 2).
  - *UI/API:* Duplicate warning vs hard conflict (`409`), Daily Collection re-load state, correction workflow for `NOT_PAID` dates.
- **Safe Provisional Default:** **Option 1 (One active entry per `(loan_id, collection_date)`)** with idempotency keys and an explicit audited **Correct Entry** flow (converting `NOT_PAID → PAID` or adjusting `₹300 → ₹500` with audit trail). This matches the paper-book reality (one line per date written at night by the son) and prevents accidental double-counting while awaiting confirmation.

---

## OQ-04: Sunday / Holiday / Non-Collection Day Handling

- **Priority:** Medium
- **Context:** In Turn 1 (L14), the user notes borrowers sometimes pause due to holidays/lack of work. Turn 1 reply (L378–384) and Turn 4 (L2211) asked whether Sundays/holidays are skipped automatically or recorded normally.
- **Options:**
  1. **Every day identical (no automatic holiday logic)** — Active loans appear every day; if no one collects on a Sunday/festival, the operator simply does not submit that day (or submits `Not Paid`). Zero missed-day penalty either way because duration is dynamic (`BR-DUR-02`).
  2. **Configurable non-collection weekday (e.g., Sunday off)** — Settings toggle hides/marks Daily Collection as rest day on Sundays while still allowing ad-hoc entries if someone pays.
  3. **Custom holiday calendar** — Table of specific business holidays.
- **Impact:**
  - *Financial Records:* None on balances (`BR-DUR-02` forbids day-based balance math!). Affects only `Not Paid` counts/rates in reports.
  - *Database:* Option 1 needs no table; Option 2 needs a `settings.non_collection_weekdays` array; Option 3 needs a `holidays` table.
  - *UI/API:* Daily Collection banner / default skip behavior; "Not Paid Report" filtering.
- **Safe Provisional Default:** **Option 1 (Every calendar day treated identically; no automatic skips or penalties)**. Optional future setting can be added without breaking historical rows.

---

## OQ-05: Rounding & Daily Installment for Non-Multiples of `₹100`

- **Priority:** Blocking (Financial Calculation Engine)
- **Context:** Confirmed examples are clean multiples of `₹100` (`₹50,000 → ₹5,000 / ₹45,000 / ₹500`, `₹10,000 → ₹1,000 / ₹9,000 / ₹100`). Real-world loans or custom deduction percentages (e.g., `₹25,550` loan, `₹33,333` loan, or `7.5%` deduction on `₹10,125 = ₹759.375`) will produce fractional rupees or paise.
- **Options:**
  1. **Exact paise (`2` decimal places), `ROUND_HALF_UP`** — Store `NUMERIC(14,2)` or `BIGINT` paise; round deductions/installments half-up to nearest `₹0.01`. Allow whole-rupee entry by default in UI (optional decimals).
  2. **Round to nearest whole Rupee (`₹1`), `ROUND_HALF_UP`** — Disallow paise in business transactions; e.g., `₹759.38 → ₹759`, `₹759.50 → ₹760`.
  3. **Floor/Ceil to nearest `₹10` or `₹50` for `daily_installment` preview** — e.g., `₹25,550 → ₹256` or `₹250` suggested daily installment, always editable at loan creation.
- **Impact:**
  - *Financial Records:* Prevents 1-paisa or 1-rupee drift (`D + A` must always equal `L`!).
  - *Database:* `BIGINT` paise vs `NUMERIC(14,2)` vs integer rupees.
  - *UI/API:* Input step (`1` vs `0.01`), validation rules, `D` / `I` preview.
- **Safe Provisional Default:** Store **exact 2-decimal precision (`NUMERIC(14,2)` or `BIGINT` paise)** so no future decimals are truncated; use **`ROUND_HALF_UP`** for deduction calculations (enforcing `disbursed_amount = loan_amount - deduction_amount` **after** rounding so `D + A == L` always holds!); and default suggested `daily_installment = round_half_up(loan_amount / 100, 0)` (editable at loan creation). Confirm with the owner whether paise are ever collected in practice.

---

## OQ-06: Default Deduction Override Rules & Repayment Flexibility

- **Priority:** High
- **Context:** Turn 1 (L14–18) specifies `10%` upfront deduction (`₹50,000 → ₹45,000` given, `₹50,000` repaid) and notes `"Wo sab person ke upar jaata hai, wo uske upar trust kaisa hai"` — suggesting deduction may vary per borrower/loan. It is unclear whether deduction can be `0%`, overridden freely as either `%` or flat `₹`, capped, or restricted by role, and whether `repayment_amount` can ever differ from `loan_amount`.
- **Options:**
  1. **Default `10%` from Settings; per-loan override allowed** (either `%` or flat `₹` deduction, `0% <= rate < 100%`), while `repayment_amount` always equals `loan_amount`.
  2. **Fixed `10%` always** — Locked unless Admin changes global setting (does not match "trust kaisa hai").
  3. **Fully independent `disbursed_amount` and `repayment_amount`** — e.g., borrower gets `₹50,000` cash and repays `₹55,000` (add-on model instead of upfront deduction).
- **Impact:**
  - *Financial Records:* Changes whether `R == L` always holds or `R` can exceed `L` (important for reports/invariants).
  - *Database:* `deduction_rate`, `deduction_amount`, `disbursed_amount`, `repayment_amount` stored explicitly on `loans` in all options (already future-proof!).
  - *UI/API:* Loan creation form fields, validation bounds, audit logging of non-default deductions.
- **Safe Provisional Default:** **Option 1** — prefill `deduction_rate` from Settings (`10%`), allow per-loan override (`0%` to `< 100%`, logged in audit event if non-default), default `repayment_amount = loan_amount`, and store `loan_amount`, `deduction_rate`, `deduction_amount`, `disbursed_amount`, and `repayment_amount` separately on every loan row. Confirm whether add-on loans (`R > L`) ever happen.

---

## OQ-07: Authentication Strategy

- **Priority:** Blocking (Security & Deployment Architecture)
- **Context:** Cloud stack is fixed: Next.js (Vercel) → FastAPI (Render) → Supabase PostgreSQL. **Browser NEVER connects directly to Postgres/Supabase DB.** Turn 4 (L2061, L2089–2093) specifies secure login, separate accounts for father and son, password hashing, and session expiry, but did not finalize the auth provider.
- **Options:**
  1. **FastAPI Local Auth (recommended for clean modularity)** — `users` table in Postgres with Argon2id/bcrypt password hashing, opaque HttpOnly/Secure/SameSite session tokens (stored hashed in `sessions` table in Postgres) or short-lived JWT + rotating refresh token; zero third-party auth coupling, works cleanly with Render + Vercel + server-side Next.js proxy/CORS.
  2. **Supabase Auth (verified server-side in FastAPI)** — Email/password managed by Supabase Auth; FastAPI proxies login/logout or verifies Supabase JWTs via JWKS. Requires careful handling so the browser never gains direct DB/PostgREST access.
  3. **Passcode / PIN login** — Easier for owner on phone, but weaker security for real financial records unless layered on top of device session + rate limiting.
- **Impact:**
  - *Database:* `users` + `sessions` tables (Option 1) vs `user_profiles` mapped to Supabase `auth.users.id` (Option 2).
  - *Security:* Cookie domain / CSRF / CORS setup across `vercel.app` and `onrender.com`, password reset flow, session revocation.
  - *UI/API:* Login screen, session-expiry draft preservation ([`EC-38`](edge-cases.md#ec-38-session-expiry-mid-entry)), `/auth/*` endpoints.
- **Safe Provisional Default:** **Option 1 (FastAPI local auth with Argon2id + HttpOnly Secure session cookie stored server-side)** with strict rate limiting and no self-registration endpoint (accounts seeded/created by Admin). Defer final choice to Architecture ADR confirmation.

---

## OQ-08: Role Permissions Matrix (Owner/Admin vs Operator/Staff)

- **Priority:** High
- **Context:** Real-world nuance from Turn 1: the **father** is the legal/business **Owner** (primarily reads Kannada summaries), while the **son** is the **Operator** who actually runs daily entry, adds loans, marks completions, and corrects mistakes. Standard enterprise RBAC ("Owner does everything, Operator is restricted") may actually invert their daily reality unless confirmed!
- **Proposed Permission Dimensions to Decide:**

| Action | Owner / Admin | Operator / Staff | Viewer (Read-only)? |
|---|---|---|---|
| View Dashboard, All Loans, Ledger, Reports | Yes | Yes | Yes |
| Create Loan (inline Person) / Repeat Loan (`+`) | Yes | Yes | No |
| Submit Daily Collection (today IST) | Yes | Yes | No |
| Submit Backdated Collection | Yes | ? | No |
| Edit / Correct Historical Payment | Yes | ? | No |
| Override Deduction % (non-10%) | Yes | ? | No |
| Mark Loan Completed (creates adjustment) | Yes | ? | No |
| Reopen Completed Loan / Reverse Adjustment | Yes | No / ? | No |
| Cancel / Void Erroneous Loan | Yes | No / ? | No |
| Export CSV Reports | Yes | Yes / ? | Yes / ? |
| Modify Settings & Manage Users | Yes | No / ? | No |

- **Impact:**
  - *Security / Audit:* Prevents accidental unauthorized edits/reversals; ensures `performed_by` correctly attributes every action to father's vs son's separate login.
  - *Database:* `users.role` enum (`ADMIN`, `OPERATOR`, optional `VIEWER`).
  - *UI/API:* Route guards (`403 Forbidden`), conditional action buttons.
- **Safe Provisional Default:** Support `ADMIN` and `OPERATOR` roles in the schema and auth layer from Day 1 (two separate accounts — never share one login!). Provisionally grant `ADMIN` full access and allow `OPERATOR` loan creation, daily collection, and backdated entry, while **restricting** loan reopen/reversal, loan cancellation, user management, and global Settings changes to `ADMIN` until the family confirms who needs which account permissions.

---

## OQ-09: Completion Adjustment Edit / Reversal & Post-Closure Backdates

- **Priority:** Blocking (Reconciliation Integrity)
- **Context:** Suppose Ramesh's `₹50,000` loan had `₹40,000` recorded and was marked Completed (`₹10,000` Completion Adjustment). Later, the operator discovers a forgotten `₹500` payment from before closure, or realizes the adjustment reason had a typo, or wants to edit the adjustment directly.
- **Options:**
  1. **Immutable closure record; block post-closure payments** — Adjustments can never be edited directly. Adding a missed `₹500` payment requires an authorized **Reopen** (`OQ-02`), entering the `₹500` backdated payment (`recorded` becomes `₹40,500`), then re-completing (`adjustment` becomes `₹9,500`). Original closure stays in history as superseded.
  2. **Immutable adjustment + automatic compensating delta** — Allow backdated entry on a completed loan and auto-post a `-₹500` reversal adjustment (high complexity, easy to confuse owner).
  3. **Editable adjustment amount/reason** — Breaks auditability; **not recommended**.
- **Impact:**
  - *Financial Records:* Determines audit trail clarity for reconciliation reports and `recorded_collections + completion_adjustment == repayment_amount`.
  - *Database:* `loan_closures` append-only/soft-reversal flags; `loans.status` lock check before collection insert.
  - *UI/API:* Clear error message when attempting backdated collection against a completed loan.
- **Safe Provisional Default:** **Option 1 (Immutable Completion Adjustment; block new payments against `COMPLETED` loans)**. Only `reason`/notes amendment via audit log (if ever needed) or authorized Reopen → Add Entry → Re-Complete preserves a crystal-clear, uncorrupted reconciliation trail.

---

## OQ-10: Auto-Completion vs Manual Completion When `remaining == ₹0`

- **Priority:** Medium
- **Context:** If a borrower pays exact daily entries until `recorded_collections == ₹50,000` (`remaining_amount == ₹0`), should the loan automatically flip to `COMPLETED` or stay `ACTIVE` until explicitly marked Completed? Turn 6 (L2385) says: *"Loan tabhi complete hoga jab manually Completed mark karoge."*
- **Options:**
  1. **Manual confirmation always** — When `remaining == ₹0`, loan stays `ACTIVE` (disappears from due expectation or shows `₹0 remaining — Ready to Complete` badge/prompt) until operator clicks **Mark Completed** and confirms (`completion_adjustment = ₹0`).
  2. **Auto-complete on exact `₹0` remaining** — Automatically flips to `COMPLETED` (with `completion_adjustment = ₹0`) the moment the final payment commits.
- **Impact:**
  - *Financial Records:* No difference in amounts; affects `Active Loans` vs `Completed Loans` counts and Daily Collection inclusion (an `ACTIVE` loan with `₹0` remaining must be prevented from accepting further payments!).
  - *UI/API:* Completion prompt/banner on `₹0 remaining` row; Daily Collection handling.
- **Safe Provisional Default:** **Option 1 (Manual confirmation required)** — honors Turn 6 literally, and surfaces a prominent `"₹0 remaining — Mark Completed"` action on the row while blocking any further positive payment submission (`OQ-01`).

---

## OQ-11: Explicit `NOT_PAID` Row vs Omitted / Skipped Entry

- **Priority:** High
- **Context:** In Turn 2 (L417), the user said: *"10,000 ka nahi diya hai to 10,000 ka entry nahi daalte."* In Turn 3 (L703–709), the user refined Daily Collection to: every active loan is shown; default is `Paid`; toggle `Not Paid` for the 4–5 who didn't pay; submitting writes both Paid and Not Paid (`₹0`).
- **Options:**
  1. **Submit explicit `NOT_PAID` (`₹0`) record** — Every active loan row shown in Daily Collection commits either `PAID` (`> ₹0`) or `NOT_PAID` (`₹0`), creating a complete daily attendance/missed-payment history for Reports.
  2. **Skip row (write no DB record)** — Only `PAID` rows hit the DB; `Not Paid` simply omits creating a record for that date. (Loses distinction between "operator forgot to submit today" vs "borrower explicitly did not pay today"!)
- **Impact:**
  - *Financial Records:* Zero impact on balances (`₹0` vs absent both add `₹0`). Major impact on "Not Paid Report", "yesterday's payment status" (`BR-DC-03`), and audit certainty.
  - *Database:* `collection_entries` `status` enum (`PAID`, `NOT_PAID`) with `CHECK ((status = 'NOT_PAID' AND amount = 0) OR (status = 'PAID' AND amount > 0))`.
- **Safe Provisional Default:** **Option 1 (Explicit `NOT_PAID` record with `amount = ₹0`)** — matches the user's more recent, more explicit Turn 3 correction and clearly distinguishes "checked and didn't pay" from "never logged today."

---

## OQ-12: UI Language Mode & "Yesterday's Status" Indicator

- **Priority:** Medium
- **Context:**
  - Turn 1 (L31) states borrower names must be in Kannada because the owner reads only Kannada. Turn 4 (L928) suggests English UI labels with Kannada names. Should the UI offer a Kannada language toggle for buttons/headers/status labels (`ಪಾವತಿ` / `ಬಾಕಿ` / `ಪೂರ್ಣಗೊಂಡಿದೆ`) as well, or English labels only?
  - Turn 1 (L31) also mentioned showing `"kal diye the ki nahi"` (whether they paid yesterday) inside Daily Collection rows — not reiterated in Turns 2–3.
- **Options:**
  - *UI Language:* (A) English UI labels + Kannada borrower names/extra names (MVP fast), (B) Bilingual English/Kannada labels on key metrics & buttons, (C) Full i18n toggle (`en` / `kn`).
  - *Yesterday Indicator:* (A) Include compact read-only badge (`Yesterday: Paid / Not Paid / —`), (B) Omit from Daily Collection table to reduce column width.
- **Impact:** UI layout, translation maintenance (`i18n` files), one extra indexed query (`MAX`/previous-date status lookup per active loan) in Daily Collection GET endpoint.
- **Safe Provisional Default:** Start with **English chrome + Kannada borrower data (`Noto Sans Kannada`)** with clean label keys structured for future Kannada i18n (`Option A`, ready for `C`), and **include a compact read-only `Prev Day` indicator** (`Paid ₹500` / `Not Paid` / `—`) if screen width allows cleanly without horizontal crowding.

---

## OQ-13: Editing Loan Terms & Voiding/Cancelling Erroneous Loans

- **Priority:** High
- **Context:** What if the operator creates a loan with a typo (`₹5,00,000` instead of `₹50,000`, or attached to the wrong `ರಮೇಶ್`, or wrong `loan_date`)? Hard deletion is forbidden (`BR-AU-01`).
- **Options:**
  1. **No edits once collections exist; allow `CANCELLED` / `VOIDED` status** (Admin only, mandatory reason, full audit event; excluded from all dashboard sums; allowed cleanly when `0` payments exist, or only after explicit void policy if payments exist). Allow editing non-financial metadata (`extra_name`, notes) and `daily_installment` (affects future prefills only, not past snapshots).
  2. **Allow editing `loan_amount` / `deduction_amount` even after collections exist** (risks cascading recalculations, negative remaining, or invalid past `completion_adjustment`!).
- **Impact:**
  - *Financial Records:* Prevents silent retroactive changes to principal/disbursement totals.
  - *Database:* `loans.status` includes `CANCELLED` (or separate `voided_at`/`void_reason`); `loan_amount` immutability enforced in service layer when `collection_count > 0`.
  - *UI/API:* Edit Loan form restricts financial fields once payments exist; Void/Cancel confirmation dialog.
- **Safe Provisional Default:** **Option 1** — financial principal/deduction fields editable only when **zero** active collection entries exist (with audit trail); otherwise locked. Changing `daily_installment` allowed anytime (updates future prefills only). `CANCELLED` status reserved for Admin with mandatory reason and zero active `PAID` entries.

---

## OQ-14: Dashboard "Disbursed" vs "Repayment Issued" & Final-Installment Prefill

- **Priority:** Medium
- **Context:**
  - Turn 1 asks for *"ab tak humne kitna money diye hain"*. On a `₹50,000` loan with `10%` deduction, actual cash handed out is `₹45,000` (`disbursed_amount`), while total money to collect back is `₹50,000` (`repayment_amount`). Showing both removes ambiguity, whereas showing only one risks confusing the owner.
  - Also, when a loan has only `₹300` remaining (on a `₹500`/day loan), should Daily Collection prefill `₹300` or `₹500`?
- **Options:**
  - *Dashboard:* (A) Show `Total Disbursed (Cash Out: ₹45,000)` **and** `Total Repayment Target (₹50,000)` side-by-side in plain text; (B) Show only `Total Disbursed`.
  - *Final Installment:* (A) Prefill `min(daily_installment, remaining_amount)` (`₹300`); (B) Always prefill `daily_installment` (`₹500` — triggers overpayment rejection on submit).
- **Impact:** Dashboard summary clarity; avoids pointless validation error on the final day of every loan.
- **Safe Provisional Default:** **Option A for both** — display both `Total Disbursed` (cash given) and `Total Repayment Target` (plus `Recorded Collections`, `Completion Adjustments`, `Accounted Repaid`, `Outstanding`) cleanly in plain text, and prefill `min(daily_installment, remaining_amount)` while displaying the loan's normal default amount for reference.

---

## OQ-15: Backdated Entry Window & Future-Date Policy

- **Priority:** Medium
- **Context:** Backdated entries are confirmed (`BR-BD-01`), but boundaries were not specified.
- **Options:**
  1. **Reject future dates (`> today_ist`); allow backdates back to `loan_date`** (reject `< loan_date`).
  2. **Same as 1, plus soft warning if backdate is > 30 days old** (stops year-typo like `2025` instead of `2026`).
  3. **Hard cap at 7 / 30 days** (might block legitimate reconciliation of old forgotten entries).
- **Impact:** Validation logic in Backdated Entry form & API.
- **Safe Provisional Default:** **Option 2** — reject `> today_ist` and `< loan_date`; show confirmation warning if `today_ist - collection_date > 30 days` (do not hard-block).

---

## OQ-16: `+` Increment Button Behavior

- **Priority:** Low
- **Context:** Turn 1 (L35) says: *"500 hai to plus aur upar ka icon dabaye to ₹1,000 ho jaye"*. Unclear: what happens on a second press (`₹1,500`?), should there be a `-` decrement button, and should `+` stop at `remaining_amount`?
- **Options:**
  1. **`+` adds `+1 × loan.daily_installment` each press** (`500 → 1,000 → 1,500`), include `-` button (floors at `daily_installment` or `₹1`, never `₹0` unless `Not Paid` toggled), cap at `remaining_amount` (per `OQ-01`).
  2. **`+` simply toggles between `1×` and `2×`** (`500 ↔ 1,000`), rely on custom input for `3×`.
- **Safe Provisional Default:** **Option 1** — intuitive, supports 2×/3× catch-up payments rapidly, caps at `remaining_amount` with tooltip/inline hint.

---

## OQ-17: Migrating Existing Mid-Cycle Paper Ledger Loans (Opening Balances)

- **Priority:** High (Before Production Go-Live)
- **Context:** The father already has active paper-book borrowers mid-way through repayment (e.g., Ramesh borrowed `₹50,000` on `01 Nov 2026` and has already paid `₹15,000` on paper before Day 1 of using the software). The chat export never discussed Day-1 data migration.
- **Options:**
  1. **Record a single "Opening Balance" historical collection entry** (with `is_opening_balance = true`, `collection_date = migration_date` or `loan_date`, `note = "Brought forward from paper ledger"`), preserving exact remaining balance (`₹35,000`) without fabricating fake daily rows.
  2. **Manual backfill of every historical daily entry** (extremely slow; error-prone).
  3. **Separate `opening_collected_amount` column on `loans`** (keeps daily collection reports unpolluted from migration lumps!).
- **Impact:**
  - *Financial Records:* Prevents Day-1 migration lump sum from inflating "Today's/Monthly Recorded Cash Collection" reports.
  - *Database:* `entry_type` enum (`DAILY`, `BACKDATED`, `OPENING_BALANCE`) on `collection_entries` (or dedicated field on `loans`).
  - *UI/API:* Optional "Already collected (paper ledger)" input during onboarding/loan creation.
- **Safe Provisional Default:** Support an explicit **`OPENING_BALANCE` entry type** (distinct from `DAILY` and `BACKDATED` cash collections in reports, while counted in `recorded_collections` toward the loan's `remaining_amount`) **or** confirm with the owner before production go-live whether existing paper loans will finish on paper or migrate on Day 1.

---

## OQ-18: Backups, Exports, Retention, and Compliance Awareness

- **Priority:** Medium
- **Context:** Turn 4 (L1499, L2115–2120) recommends CSV/PDF exports, automated backups, and restore testing. Concrete retention/RPO/RTO targets and whether PDF export is needed for MVP are unconfirmed. Also Turn 2 (L692) notes Indian state money-lending compliance (e.g., Karnataka Money Lenders Act applicability).
- **Options:**
  - *Exports:* CSV (UTF-8 BOM for Kannada in Excel) in MVP; defer PDF generation (complex Kannada font shaping) to post-MVP unless requested.
  - *Backups:* Rely on Supabase automated daily backups + periodic tested `pg_dump` export to secure off-site storage.
  - *Retention:* Retain financial ledger records indefinitely (minimum 7–8 years typical for financial record-keeping; verify exact statutory duration with a CA/lawyer).
- **Safe Provisional Default:** Ship CSV export (UTF-8 BOM + formula-injection protection) in MVP, verify Supabase backup schedule + run at least one restore test into a scratch DB before go-live, keep records indefinitely (never hard-delete), and flag legal/compliance verification to the business owner.

---

## OQ-19: Missing Source Artifacts & Transcript Gaps

- **Priority:** Artifact Gap (Documentation Completeness)
- **Items Identified:**
  1. **Missing `Ledger Software.txt`:** In Turn 5 (line 2314 of [`ChatGPT-Ledger Software!-20261224-0802.md`](../../ChatGPT-Ledger%20Software%21-20261224-0802.md)), GPT-6 states: *"Maine tumhari saari corrections, previous requirements aur `Ledger Software.txt` mein available blueprint ko review kiya hai."* This file **does NOT exist** anywhere in `/home/antigravity/VinayakaK2/Finance` or attached uploads.
     - *Impact:* Any constraints, field lists, or business rules unique to `Ledger Software.txt` could not be verified.
     - *Owner Action:* Upload/commit `Ledger Software.txt` if it contains additional requirements not repeated in the chat export.
  2. **Inaccessible External Attachment `image.webp`:** Turn 2 (line 405) embeds `https://chatgpt.com/backend-api/estuary/content?id=file_000000008dd09211b0400052360053ee&fn=image.webp...`, which requires an authenticated ChatGPT session and cannot be retrieved.
     - *Impact:* Low — surrounding text (lines 407–413) explicitly indicates it was a visual screenshot showing a graphical progress bar (`50,000 collected` / `30%`) that the user rejected in favor of plain text.
     - *Owner Action:* Confirm no other requirements were shown inside that screenshot (or commit the image under `docs/references/`).
  3. **Truncated Final Assistant Reply (Turn 6):** In Turn 6 (lines 2364–2387), the user re-pasted **two** annotations (`99756365-...` on dynamic duration and `0efcb21e-...` on independent per-row persistence instead of batch rollback) asking `"samjhe?"`. GPT-6's reply stopped after confirming point 1 (dynamic duration) and omitted point 2.
     - *Impact:* Mitigated — both user annotations are present in full in the export JSON and are treated as **CONFIRMED (CORRECTED)** in [`business-rules.md`](business-rules.md) (`BR-DUR-01`–`05` and `BR-DC-19`–`20`).
