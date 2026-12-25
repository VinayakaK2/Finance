# Product Scope

**Product:** Finance Ledger & Daily Collection Management System  
**Version:** 1.0 (MVP Production Release Scope)  
**Last Updated:** 2026-12-24  
**Status:** Draft — Pending Sign-off

---

## 1. Scope Philosophy

MVP v1 delivers a **complete, trustworthy, production-ready replacement** for the nightly paper ledger—prioritizing speed of entry, exact financial math, zero silent history loss, Kannada usability on English keyboards, and operational safety—while ruthlessly excluding speculative infrastructure and visual bloat that would slow delivery or complicate maintenance.

---

## 2. In-Scope (MVP Production v1)

### 2.1 Navigation & Application Shell
- **EXACTLY 6 primary navigation items:**
  1. `Dashboard`
  2. `Daily Collection`
  3. `All Loans`
  4. `Ledger`
  5. `Reports`
  6. `Settings`
- Responsive desktop-first (laptop nightly workflow) and mobile-usable layout (compact table rows, horizontal scroll / sticky key column, no card bloat).
- Loading skeletons, empty states, error + retry states, session-expired redirect, and disabled in-flight states on every interactive screen.

### 2.2 Core Functional Capabilities
- **Authentication & Access Control (M1):**
  - Secure login/logout with password hashing, expiring authenticated session, separate accounts for Owner and Operator, and strict backend authorization on every protected endpoint.
- **Combined Person & Loan Creation (M2):**
  - Single `+ New Loan` workflow accessible from Dashboard and All Loans.
  - Inline creation of a new borrower (Kannada name + optional extra name/identification) OR selection of an existing borrower—no separate `People Management` page or two-step onboarding.
  - Unique internal ID per person (same Kannada name allowed for distinct borrowers).
  - Multiple independent loans per person.
  - `+` quick-action icon beside borrower name in All Loans / Loan Detail to add another loan pre-bound to that person.
- **Authoritative Financial Calculation Engine (M3):**
  - Server-side exact decimal / integer-paise arithmetic (zero floats).
  - Configurable upfront deduction (default 10%), computing Deduction Amount, Actual Disbursed Amount, and Repayment Target.
  - Configurable default daily installment suggestion (provisional rule: 1% of loan amount, e.g., ₹500 on ₹50,000, editable at loan creation).
  - Dynamic duration: **never** derives outstanding, overdue, or completion from fixed 3-month / 90-day / 100-day formulas.
  - Strict Indian Rupee formatting (`₹1,00,000`) and `tabular-nums`.
- **Daily Collection Engine (M4):**
  - Row-based table (NOT cards); one row per active loan; completed loans excluded.
  - Automatic current business date in IST (`Asia/Kolkata`) captured by backend/system (no manual date entry for normal daily workflow; date shown once in header, not repeated on every row).
  - Prefilled default daily installment per row, `+` increment button (adds one default step, e.g., ₹500 → ₹1,000), and direct custom amount entry (e.g., ₹600, ₹700).
  - Default status is `Paid`; operator only needs to toggle `Not Paid` (sets day's amount to ₹0, saves missed-payment record without reducing remaining balance).
  - Single `Submit Daily Collection` button opening a Confirmation Modal summarizing date, Paid count, Not Paid count, and Total collection amount.
  - **Independent per-row persistence** (NOT all-or-nothing batch rollback): each row commits independently with its own idempotency key and returns per-row status (`Saved`, `Failed`, `Retry`, `Already Recorded`).
  - Partial failure handling: failed rows stay editable/retryable without duplicating rows that already succeeded.
- **Backdated Collection Entries (M5):**
  - Dedicated date picker / backdated entry flow to record missed entries for past IST business dates.
  - Stores `collection_date` (business date) separately from `created_at` (actual UTC write time), flags `is_backdated`, and prevents duplicate active entries on the same `(loan_id, collection_date)`.
- **All Loans Register & Loan Detail (M6 & M7):**
  - Strict table/row view with search (Kannada name & extra name), sort, pagination, and status filters (`Active`, `Completed`, `All`).
  - Plain-text progress display (`Collected`, `Adjustment`, `Remaining`, `%`).
  - Loan Detail page displaying borrower identity, loan metadata, authoritative financial breakdown, full chronological payment history (showing `Paid`, `Not Paid`, backdated badge, default vs actual snapshot, correction trail, timestamps), and actions.
- **Audited Corrections (M8):**
  - Controlled edit/correction flow for mistaken entries (e.g., ₹5,000 typed instead of ₹500) using a supersede/audit pattern that preserves the original row, requires a reason, logs actor & timestamp, and recalculates authoritative balances.
- **Loan Completion & Reconciliation (M9):**
  - Manual `Mark Completed & Reconcile` modal showing repayment target, recorded collections, proposed completion adjustment (`target - recorded`), and explicit confirmation checkbox + reason.
  - Creates a separate **Completion Adjustment** record (never fake daily entries, never fake interest).
  - Sets remaining to ₹0, accounted repaid to repayment target (100%), status to `Completed`, excludes loan from Daily Collection, and preserves history permanently in All Loans (`Completed`), Ledger, and Reports.
- **Unified Ledger / Audit Trail (M10):**
  - Chronological transaction view covering collections, `Not Paid` records, backdated entries, superseded/corrected records, completion adjustments, and loan status events with search, filters, and pagination.
- **Dashboard Overview (M11):**
  - Calm, compact plain-text financial summary showing: Total Loan Amount, Actual Disbursed, Recorded Collections, Completion Adjustments (explicitly separated), Total Accounted/Settled, Active Outstanding, Active Loan Count, Completed Loan Count, and `+ New Loan` quick action.
- **Reports & CSV Export (M12):**
  - Date-wise Daily Collection Report, Monthly Collection Report, Active Outstanding Report, Completed Loans Report, Not Paid History Report, Loan-wise Collection Report, and Completion Adjustments / Reconciliation Report.
  - Date, borrower, and status filters + **CSV export** matching active filters (with spreadsheet formula-injection sanitization and UTF-8 BOM support for Kannada compatibility in Excel).
- **Settings & Kannada Phonetic Input (CC1):**
  - Business name, default deduction %, default daily collection rule %, default Kannada input mode preference, backup/export info, user profile/logout (and owner-only user management if enabled by final auth policy).
  - Built-in offline-capable English → Kannada phonetic transliteration input + seamless native OS Kannada keyboard support + Unicode NFC normalization + `Noto Sans Kannada` font.

### 2.3 Security, Reliability & Operations (MVP Mandatory)
- Strict browser → FastAPI → Supabase PostgreSQL boundary (browser never connects directly to DB or Supabase Data API).
- Supabase RLS locked down on `public` tables so accidental PostgREST exposure cannot read/write financial rows.
- Strict CORS, HTTPS in production, security headers, generic client-safe errors (no leaked stack traces/secrets).
- SQLAlchemy + Alembic migrations with FK `ON DELETE RESTRICT`, `CHECK` constraints, partial unique indexes, and row-level locking (`SELECT ... FOR UPDATE`).
- Automated tests (unit, PG 17 integration, Playwright E2E) + backup (`pg_dump`) & isolated restore verification drill.
- Deployment configuration for Vercel (`frontend/`), Render (`backend/Dockerfile`, `render.yaml`), and Supabase PostgreSQL.

---

## 3. Explicitly Out-of-Scope (MVP v1)

The following items are **strictly excluded** from MVP v1 by user instruction or architectural restraint:

| Excluded Item | Reason |
|---|---|
| **Separate `People Management` page / nav item** | Explicitly rejected by user in Turn 5 annotations. Borrowers are created inline during `+ New Loan`. |
| **Separate `Completed Loans` top-level nav item** | Nav is locked to exactly 6 items; completed loans live as a filter/tab inside All Loans, Ledger, and Reports. |
| **`Today's Collection` section on Dashboard** | Explicitly rejected by user in Turn 2; belongs strictly on the Daily Collection page. |
| **Progress bars, charts, graphs, or bloated KPI cards** | Explicitly rejected by user in Turn 2 (`image.webp` annotation). Summaries must be clean plain text; lists must be table rows. |
| **Fake daily collection entries / fake interest on completion** | Explicitly rejected by user in Turns 2 & 3. Shortfalls at completion use a separate Completion Adjustment record. |
| **Fixed 3-month / 90-day / 100-day authoritative math** | Explicitly rejected by user in Turns 5 & 6. Duration is dynamic and never governs outstanding balances. |
| **All-or-nothing atomic batch rollback on Daily Collection** | Explicitly rejected by user in Turns 5 & 6. Each row persists independently with retry support. |
| **Direct browser → PostgreSQL / Supabase Data API access** | Security & architectural mandate. All data access passes through FastAPI. |
| **Client-side authoritative financial math** | Financial correctness mandate. UI previews are informational; backend computes and persists authoritative values. |
| **Microservices, Redis, Kafka, Kubernetes, event streaming, data warehouse** | Over-engineering for this business scale; Modular Monolith handles load cleanly. |
| **AI/LLM features or chatbot integrations** | Out of scope; not requested. |
| **PDF report export** | Deferred past MVP v1 (CSV export IS in scope for v1). |
| **SMS / WhatsApp automated payment reminders** | Out of scope for v1. |
| **Borrower-facing login / mobile app / online payments (UPI/Razorpay)** | Trust-based cash collection workflow; internal operator/owner tool only. |
| **Paid third-party transliteration APIs** | Privacy & offline reliability; built-in local phonetic transliteration only. |
| **Full multi-language UI translation (Kannada UI chrome)** | MVP v1 uses English labels with Kannada borrower names & extra names. Full Kannada UI toggle is deferred. |

---

## 4. Future Enhancements (Post-MVP Roadmap Candidates)

These items may be considered in future versions after MVP v1 is stable in daily production use:

1. **Full Kannada UI Translation (i18n):** Toggle entire interface labels, statuses, and modals between English and Kannada for direct independent owner navigation.
2. **PDF Printable Receipts & Borrower Statements:** Formatted printable ledger sheet matching the borrower's physical pocketbook (including Kannada names).
3. **Offline-First PWA Queue:** Local IndexedDB draft buffering when mobile connectivity drops during field collection, syncing via the existing idempotency keys once back online.
4. **Automated Scheduled Cloud Backups:** Off-site encrypted `pg_dump` snapshots pushed on cron (e.g., nightly IST) to object storage with automated restore verification and alerting.
5. **Multiple Same-Day Payments / Partial Split Payments:** If business operations confirm needing >1 payment entry on the same loan on the same calendar date (currently restricted to 1 active entry per `(loan_id, collection_date)` pending open-question resolution).
6. **SMS / WhatsApp Receipt Notifications:** Optional summary message to borrowers upon payment or completion (requires opt-in, phone number field, and messaging provider).
7. **Borrower Contact Details & Trust Notes:** Optional phone number, address/area, or referral/trust note fields once needed beyond Kannada name + extra name.
8. **Region Migration to Mumbai (`ap-south-1`):** Migrating Supabase PostgreSQL from `eu-west-1` to `ap-south-1` if India-based latency warrants lower round-trip times.
9. **Multi-Branch / Collector Support:** Collector assignment routes if the business expands beyond one owner collecting cash.
10. **Soft-Reopen / Reverse Completion Audit Workflow:** Formal Owner-approved workflow for reopening a loan accidentally marked Completed (tracked as open question for MVP).

---

## 5. Scope Change Control

Any change that alters the **6-item navigation**, introduces a **non-reconciled financial mutation**, changes **independent per-row persistence**, or adds **external paid infrastructure** must be recorded as a new ADR entry in [`docs/decisions/decision-ledger.md`](../decisions/decision-ledger.md) and approved by the business owner before implementation.
