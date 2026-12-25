# Product Requirements Document (PRD)

**Product Name:** Finance Ledger & Daily Collection Management System  
**Document Version:** 1.0 (Draft — Pending Owner & Architect Sign-off)  
**Last Updated:** 2026-12-24  
**Status:** Specification Only — No application code implemented or verified yet  
**Source Material:**
- Repository transcript: [`ChatGPT-Ledger Software!-20261224-0802.md`](../../ChatGPT-Ledger%20Software!-20261224-0802.md) (including inline `<response-annotations>` corrections in Turns 3, 5, and 6)
- Note: `Ledger Software.txt` referenced inside Turn 5 of the transcript is **not present** in the repository or uploads. An external `image.webp` attachment URL referenced in Turn 2 is also **not stored** in the repository.

---

## 1. Problem Statement

A family-run, informal, trust-based private finance business lends money (for example, ₹10,000, ₹50,000, ₹1,00,000, or more) with an upfront deduction (commonly 10%, e.g., ₹5,000 deducted on a ₹50,000 loan so ₹45,000 cash is disbursed and ₹50,000 is repaid via daily collections). Today, all tracking happens manually on paper:

- The owner (father) carries a small pocketbook during daily field collections and records borrower entries.
- Each night, the operator (son) manually transcribes dates and collected amounts into a master ledger book and reconciles borrower passbooks.
- Writing dates and rupee amounts manually for every active borrower consumes **~30 minutes every night**, is error-prone, and makes computing total disbursed, total collected, remaining balances, and historical reconciliation tedious.
- Borrowers frequently hold **multiple concurrent loans** (e.g., ₹50,000, ₹1,00,000, and ₹10,000), and repayments have **variable real-world durations** (nominally ~3 months / ~100 collection days, but often extending to 4 months, 6 months, or 1 year due to holidays or work gaps, or finishing earlier with larger payments).
- Because the owner reads **Kannada** while data entry occurs on a laptop with an **English keyboard**, names and identification labels must be entered effortlessly in Kannada Unicode without requiring external software.

The product replaces nightly paper bookkeeping with a calm, fast, accurate, web-based **Digital Ledger & Daily Collection Management System** optimized for minimum nightly data-entry friction and trustworthy financial reconciliation.

---

## 2. Target Users & Personas

| User Role | Persona | Primary Language | Device & Context | Primary Jobs to Be Done |
|---|---|---|---|---|
| **Owner (Admin)** | Father — runs the trust-based finance business and collects daily cash in the field. | **Kannada** (reads borrower names and extra identification labels in Kannada script; minimal/no English fluency assumed for names). | Mobile phone or shared laptop; reviews overall position with operator. | View overall portfolio position (total loan amount, actual disbursed, recorded collections, completion adjustments, active outstanding, active/completed counts); verify borrower balances and settlement history; approve closure/correction policies (pending final RBAC confirmation). |
| **Operator (Staff / Admin-Son)** | Son — maintains nightly ledger entries on behalf of the owner. | Bilingual (**English UI labels + Kannada borrower names** via English keyboard). | Laptop with English keyboard (primary nightly workflow), occasionally mobile browser. | Create new loans (creating borrowers inline in one step); record repeat loans with `+`; complete nightly Daily Collection in a few minutes using prefilled defaults and `Not Paid` toggles; record backdated entries; apply audited corrections; mark fully repaid loans Completed with reconciliation; export CSV reports. |

> **Provisional Note on Roles:** Whether the Operator and Owner share identical permissions or enforce Owner-only restrictions for corrections, loan completion adjustments, reopening, and user management is tracked as an open policy question (see `docs/business/open-questions.md` once published and [decision-ledger.md](../decisions/decision-ledger.md)).

---

## 3. Product Goals & Success Criteria

### 3.1 Goals
1. **Slash Nightly Entry Time:** Reduce nightly recording of daily collections from ~30 minutes of handwriting dates and amounts down to **< 5 minutes** using auto-captured IST date, prefilled default daily installments, Paid-by-default status, `+` increment buttons, and single-click `Not Paid` toggles.
2. **Preserve Exact Financial Integrity:** Guarantee zero floating-point errors, server-authoritative calculations, strict separation between *actual recorded cash collections* and *completion adjustments*, and immutable audit trails (no silent deletes, no fake daily entries, no fake interest).
3. **Match Real-World Informal Lending:** Support combined inline borrower + loan creation (zero redundant People Management step), multiple independent loans per borrower (never merging balances by name), dynamic non-fixed repayment durations, backdated entries, and honest manual loan closure reconciliation.
4. **Effortless Kannada Workflow on English Keyboards:** Provide built-in offline-capable English → Kannada phonetic transliteration alongside native Unicode/OS Kannada keyboard support, rendered cleanly with `Noto Sans Kannada`.
5. **Simple, Calm, High-Legibility Interface:** Deliver compact, row-based tables and plain text financial summaries tailored for non-technical users—free of cluttered cards, decorative charts, progress bars, or visual noise.
6. **Production-Grade Reliability & Safety:** Prevent duplicate submissions via idempotency keys and database constraints, persist each daily collection row independently with partial-failure retry, secure financial records behind authenticated backend APIs, and maintain verifiable database backups and restores.

### 3.2 Non-Goals (MVP v1)
- Not a full double-entry accounting ERP, GST/tax billing suite, or bank loan origination system.
- Not a borrower self-service portal, SMS/WhatsApp reminder engine, or online payment gateway.
- Not a regulatory legal/compliance engine (state money-lending law applicability should be verified independently by the business owner).
- Not a microservices or distributed streaming platform (no Redis, Kafka, Kubernetes).
- Not an analytics/BI dashboard with charts, graphs, progress bars, or "Today's Collection" widgets on the Dashboard.

---

## 4. Core Product Constraints & Navigation

### 4.1 Fixed Navigation (EXACTLY 6 Items)
Per explicit user corrections, there is **NO separate People Management page** and **NO separate Completed Loans top-level menu item** (completed loans live as a status filter/tab inside All Loans, Ledger, and Reports).

| # | Navigation Item | Purpose |
|---|---|---|
| 1 | **Dashboard** | Overall business position in clean plain-text totals + `+ New Loan` quick action. **No Today's Collection, no progress bars, no charts/graphs, no bloated cards.** |
| 2 | **Daily Collection** | Primary nightly fast-entry table (one row per active loan). Auto IST date, prefilled default daily amount, `+` / custom amount, default `Paid` / toggle `Not Paid`, confirm modal, independent per-row save + retry, and backdated entry flow. |
| 3 | **All Loans** | Strict row-based loan register (Active / Completed / All filters). Inline `+` button beside borrower name to create a repeat loan for the same person. Search, sort, pagination. Click row → Loan Detail. |
| 4 | **Ledger** | Unified chronological transaction & reconciliation history (collections, `Not Paid`, backdated entries, audited corrections/superseded records, completion adjustments). |
| 5 | **Reports** | Operational & reconciliation reports with date/person/status filters and **CSV export** matching active filters. |
| 6 | **Settings** | Business name, default deduction %, default daily collection rule %, Kannada input default preference, backup/export info, user profile/logout (and owner-only user management if enabled). |

### 4.2 Fixed Cloud Deployment & Security Architecture
- **Frontend:** Next.js + React + TypeScript + Tailwind CSS + shadcn/ui + TanStack Table + TanStack Query + React Hook Form + Zod, deployed on **Vercel**.
- **Backend:** Python 3.12 + FastAPI + Pydantic + SQLAlchemy + Alembic, deployed on **Render**.
- **Database:** **Supabase PostgreSQL 17.12** (project `dudvuoinkdyetcipwknf`, region `eu-west-1`, `public` schema).
- **Hard Boundary:** The browser **NEVER** connects directly to PostgreSQL or Supabase Data API / PostgREST. All reads, writes, authentication checks, validations, and financial calculations flow strictly through FastAPI.
- **Architectural Style:** Modular Monolith (single FastAPI backend cleanly separated into domain modules).

---

## 5. Product Modules Overview (12 Core Modules + Cross-Cutting Kannada Input)

| Module ID | Module Name | Summary |
|---|---|---|
| **M1** | Authentication & Session Management | Secure login/logout, password hashing, separate Owner/Operator accounts, session expiration, RBAC enforcement, unauthenticated rejection. |
| **M2** | Combined Person & Loan Management | Single `+ New Loan` workflow creating a new borrower inline (Kannada name + optional extra name) or selecting an existing borrower. Multiple independent loans per borrower; `+` repeat-loan icon next to borrower name. No separate People Management page. |
| **M3** | Financial Calculation Engine & Dynamic Duration | Server-authoritative exact arithmetic (zero floats). Configurable upfront deduction (default 10%), actual disbursed vs repayment target separation, suggested daily installment (configurable rule, provisional 1%). **Dynamic duration:** never computes outstanding/completion from calendar days or fixed 3-month/90-day formulas. |
| **M4** | Daily Collection Engine | Row-based nightly entry screen for all active loans (completed excluded). Auto IST date (`Asia/Kolkata`), prefilled default amount, `+` increment and direct custom input, Paid by default with `Not Paid` toggle (₹0), confirmation modal showing Paid/Not Paid counts & total, **independent per-row saves** (NOT all-or-nothing batch rollback), idempotent duplicate protection, per-row status (`Saved` / `Failed` / `Retry` / `Already Recorded`). |
| **M5** | Backdated Collection Entries | Ability to record missed payments for a past IST business date while preserving actual UTC write timestamp (`created_at`), `is_backdated` flag, audit source, and duplicate checks. |
| **M6** | All Loans Register | Strict table/row view of loans with Active/Completed/All filter tabs, search (Kannada name & extra name), sort, pagination, plain-text progress metrics (`Collected`, `Adjustment`, `Remaining`, `%`), and `+` quick action for repeat loans. |
| **M7** | Loan Details & Payment History | Complete single-loan view displaying borrower identity, loan metadata, authoritative financial breakdown, full chronological payment history (showing backdated badges, `Not Paid` rows, correction trails, default vs actual amount snapshots), and contextual actions. |
| **M8** | Audited Corrections | Controlled edit/supersede workflow for wrong historical entries (e.g., ₹5,000 entered instead of ₹500). Preserves original entry (marked superseded/inactive), requires reason, records actor & timestamp, recalculates balances accurately on server. Zero silent deletes. |
| **M9** | Loan Completion & Reconciliation | Manual closure workflow confirming full repayment received. If recorded collections < repayment target (e.g., ₹40,000 recorded on ₹50,000 loan), creates a separate **Completion Adjustment** (₹10,000) — **NO fake daily entries, NO fake interest**. Remaining becomes ₹0, accounted repaid becomes ₹50,000, status `Completed`, removed from Daily Collection, preserved permanently in register/ledger/reports. |
| **M10** | Unified Ledger & Audit History | Chronological ledger combining recorded collections, `Not Paid` entries, backdated entries, superseded/corrected records, completion adjustments, and key status/audit events with filters and pagination. |
| **M11** | Dashboard Overview | Calm, compact plain-text business overview: Total Loan Amount, Actual Disbursed, Recorded Collections, Completion Adjustments (explicitly separated), Total Settled/Accounted, Active Outstanding, Active Loan Count, Completed Loan Count, and `+ New Loan` action. **Excludes** Today's Collection, progress bars, charts, and big cards. |
| **M12** | Reports & CSV Export | Operational & reconciliation reports (Daily Collection, Monthly Collection, Active Outstanding, Completed Loans, Not Paid History, Loan-wise Collection, Completion Adjustments / Reconciliation) with date/person/status filters and sanitized CSV export matching filters. |
| **CC1** | Settings & Kannada Language Support | Configurable business settings (business name, default deduction %, default daily collection rule %, Kannada input default mode), backup/export info, user profile/logout, **built-in offline-capable English → Kannada phonetic transliteration** (`ramesh` → `ರಮೇಶ್`), native OS Unicode compatibility, Unicode NFC normalization, and `Noto Sans Kannada` typography. |

> Note: Detailed functional requirements with numbered `FR-*` IDs are specified in [`functional-requirements.md`](./functional-requirements.md), and non-functional requirements (`NFR-*`) in [`non-functional-requirements.md`](./non-functional-requirements.md).

---

## 6. Kannada Input & Language Strategy

Because the owner reads Kannada while the operator uses an English keyboard:
1. **UI Language:** Clean English UI labels in MVP v1 with crisp Indian rupee (`₹`) and Indian numbering formatting (`₹1,00,000`), paired with full **Kannada Unicode** borrower names and extra identification labels everywhere a person appears. (Full Kannada UI translation is tracked as a future enhancement.)
2. **Built-In Phonetic Transliteration (English → Kannada):**
   - Available inside every Kannada text field (New Loan borrower name, extra name, and search inputs when toggled).
   - Typing English phonetics (e.g., `ramesh`, `angadi`, `mahesh`, `suresh`) displays inline Kannada suggestions (`ರಮೇಶ್`, `ಅಂಗಡಿ`, `ಮಹೇಶ್`, `ಸುರೇಶ್`) selectable via `Space`, `Enter`, arrow keys, or click/tap.
   - Includes a quick English / Kannada mode toggle (`ಕ / En`).
   - Operates **100% client-side and offline** without external paid transliteration APIs that would send borrower names to third parties.
   - Seamlessly coexists with native OS Kannada keyboards (Google Input Tools, Windows/macOS/Android Kannada phonetic IMEs).
3. **Typography & Normalization:**
   - Render Kannada text using `Noto Sans Kannada` paired with `Inter` for Latin/numeric legibility and `tabular-nums` on all rupee columns.
   - Normalize stored and searched Kannada strings using **Unicode NFC** (plus trim/collapse extra whitespace) server-side so visually identical Kannada glyphs match reliably across devices and keyboards.

---

## 7. Key Business Rules Summary (Non-Negotiable)

1. **Identity by ID, never by name:** Two distinct borrowers can share the exact same Kannada name (e.g., two people named `ರಮೇಶ್`); internal UUID/integer primary key uniquely identifies each borrower, while optional `extra_name` (e.g., `ಅಂಗಡಿ ರಮೇಶ್`) helps humans distinguish them.
2. **No silent deletes:** Financial records (`persons` with loans, `loans`, `collection_entries`, `completion_adjustments`, `audit_logs`) are never silently deleted.
3. **Recorded Cash vs Completion Adjustment:** A loan with ₹40,000 recorded collections and ₹10,000 completion adjustment MUST report:
   - Recorded Collections = ₹40,000
   - Completion Adjustment = ₹10,000
   - Total Accounted / Settled = ₹50,000
   - Remaining = ₹0 (100% settled, `Completed`)
   - Never fabricate daily cash entries for the ₹10,000 and never label it as interest.
4. **Dynamic duration:** Expected duration is purely informational or omitted; calculations derive strictly from loan target and actual entered collections + adjustments.
5. **Independent per-row Daily Collection save:** Submitting Daily Collection persists each row in its own backend transaction with its own idempotency key. Failure on one row MUST NOT roll back other valid saved rows.
6. **Date semantics:** Business date (`collection_date`) is always IST (`Asia/Kolkata`, `YYYY-MM-DD`). Write timestamp (`created_at`) is stored in UTC (`TIMESTAMPTZ`) and rendered in IST.

*(Full canonical business rules, confirmed vs inferred breakdown, and open questions are maintained by the Business Analyst in `docs/business/`.)*

---

## 8. Key Performance Indicators (KPIs) & Operational Targets

| Metric | Baseline (Manual Paper) | MVP Target | How Measured |
|---|---|---|---|
| Nightly collection recording time (25–50 active loans) | ~30 minutes | **≤ 5 minutes** | Timed operator walkthrough post-launch |
| Duplicate collection entries from double-clicks / retries | Unprotected on paper | **0** | Automated tests + DB partial unique index / idempotency constraint audit |
| Silent data loss / un-audited edits | Paper overwrites/tears | **0** | Audit trail coverage & database constraint verification |
| Floating-point rounding discrepancies | N/A (manual arithmetic errors) | **₹0.00 (exact)** | Backend unit tests + DB reconciliation checks |
| Partial-failure data integrity | Manual re-entry errors | **100% saved rows preserved; failed rows retryable** | Playwright + API integration tests (E2E-09) |
| Reconciliation visibility (recorded vs adjusted) | Undifferentiated on paper | **100% separated in Dashboard, Detail, Ledger & Reports** | Acceptance tests (E2E-07) |
| Backup restore verification | None | **Successful isolated restore with exact row count & rupee sum parity** | Scheduled & pre-launch restore drill (E2E-12) |

---

## 9. Assumptions, Dependencies & Risks

| Type | Item | Impact & Mitigation |
|---|---|---|
| **Missing Artifact** | `Ledger Software.txt` referenced in Turn 5 of the chat transcript is absent from repo/uploads. | Requirements rely strictly on `ChatGPT-Ledger Software!-20261224-0802.md` and explicit user prompts. Confirm with owner whether any rules existed exclusively in that missing file. |
| **Missing Attachment** | `image.webp` from Turn 2 is an expiring ChatGPT URL not present locally. | Context inferred from user's text directly beneath it rejecting graphical progress bars. Confirm visually only if needed. |
| **Hosting Latency** | Supabase PostgreSQL is provisioned in `eu-west-1` (Ireland) while users are in India (`Asia/Kolkata`). | Host Render backend close to DB (e.g., Frankfurt) to avoid chatty Backend↔DB round-trips, minimize SQL queries per page (avoid N+1), and evaluate Mumbai (`ap-south-1`) migration later if latency bothers users. |
| **Cold Starts / Pausing** | Render Free tier spins down on idle; Supabase Free tier pauses after 7 days of inactivity. | Documented in `docs/deployment/infrastructure-requirements.md`; nightly operational usage keeps DB active, and UX shows clear loading/retry states during wake-up. |
| **Provisional Policies** | Overpayment handling, reopening completed loans, multiple same-day payments per loan, Sunday/holiday calendar rules, non-multiple-of-₹100 rounding, auth strategy, RBAC split. | Explicitly flagged in [`decision-ledger.md`](../decisions/decision-ledger.md) and `docs/business/open-questions.md`; built behind clean configurable validation boundaries rather than hidden hard-coding. |
| **Regulatory Note** | Informal lending operates within India; state money-lending statutes and interest caps may apply depending on jurisdiction. | Product stays neutral as a digital record-keeping tool; owner should consult local legal advice independently. |
