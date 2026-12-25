# Decision Ledger (ADRs)

**Product:** Finance Ledger & Daily Collection Management System  
**Last Updated:** 2026-12-24  

Status legend:
- **CONFIRMED** — Settled directly by explicit user instruction or fixed platform constraint.
- **ACCEPTED** — Settled architectural/technical baseline aligned with project goals.
- **PROVISIONAL** — Safe working default pending final owner confirmation or specialist artifact sign-off (see `docs/business/open-questions.md`).

---

## ADR-001 — Modular Monolith Architecture
- **Status:** ACCEPTED (2026-12-24)
- **Context:** This is a single-business family finance tool serving ~2–10 concurrent users (Owner + Operator). Microservices, Redis, Kafka, or Kubernetes would multiply failure modes, operational cost, and dev time with zero benefit.
- **Decision:** Build a single FastAPI **Modular Monolith** cleanly separated into cohesive domain modules (`auth`, `persons`, `loans`, `calculations`, `collections`, `closures`, `ledger`, `reports`, `settings`, `audit`).
- **Consequences:** Single deployable backend, simple ACID DB transactions, zero distributed tracing overhead, clear refactor path if scale ever demands extraction.

## ADR-002 — Fixed Cloud Hosting Stack (Vercel + Render + Supabase PostgreSQL)
- **Status:** CONFIRMED (2026-12-24)
- **Context:** Team stack and provisioned cloud services are selected upfront.
- **Decision:**
  - Frontend: Next.js + React + TypeScript + Tailwind CSS + shadcn/ui + TanStack Table/Query + RHF + Zod on **Vercel**.
  - Backend: Python 3.12 + FastAPI + Pydantic + SQLAlchemy + Alembic on **Render**.
  - Database: **Supabase PostgreSQL 17.12** (`dudvuoinkdyetcipwknf`, `eu-west-1`, `public` schema).
- **Trade-offs / Note:** Supabase is in `eu-west-1` while users are in India (`Asia/Kolkata`); place Render service near DB (e.g., Frankfurt) and keep queries bounded (no N+1). Region move to `ap-south-1` remains a future option if latency bothers users.

## ADR-003 — FastAPI as Sole Authoritative Data & Calculation Boundary
- **Status:** CONFIRMED (2026-12-24)
- **Context:** Direct browser-to-database access via Supabase Data API risks leaking financial records, bypassing audit trails, and duplicating financial formulas across client and server.
- **Decision:** Browser **NEVER** connects directly to PostgreSQL or Supabase PostgREST. All reads, writes, auth checks, validations, audit logging, and financial calculations pass strictly through FastAPI. Supabase `public` tables enable RLS with no permissive `anon`/`authenticated` policies as defense-in-depth.
- **Consequences:** Slightly higher hop count than direct BaaS, dramatically stronger financial security, single source of truth for calculations, zero exposed DB credentials in client bundle.

## ADR-004 — Authentication Strategy (FastAPI DB-Backed Session Cookies vs Supabase Auth JWT)
- **Status:** PROVISIONAL (Pending architect & owner sign-off; detailed trade-offs in `docs/architecture/system-design.md`)
- **Context:** Two viable approaches exist: (a) FastAPI DB-backed `HttpOnly` session cookies (`users` + `sessions` tables in PG with Argon2id/bcrypt), or (b) Supabase Auth issuing JWTs verified server-side by FastAPI.
- **Working Preference:** Lean toward whichever gives simplest server-side revocation, zero direct Supabase JS client dependency in the browser, and clean Owner/Operator separation. No real secrets or keys ever touch client bundles or Git.
- **Open Action:** Lock final choice before Phase 3 implementation starts.

## ADR-005 — Exact Monetary Representation (Zero Floating-Point Math)
- **Status:** CONFIRMED (principle) / PROVISIONAL (exact DB storage type pending `docs/database/database-schema.md`)
- **Context:** Binary floating-point (`float`/`double`) causes silent rounding errors unacceptable in a real-money ledger.
- **Decision:** **Zero floating-point math** anywhere in DB, Python, or authoritative TypeScript. Canonical DB column type is either PostgreSQL **`NUMERIC(14,2)`** (mapped to Python `Decimal`) OR **`BIGINT` paise** (integer minor units). Final canonical choice across DB + Python + API JSON will be locked by `db-architect` in `docs/database/database-schema.md` before migrations run.
- **Rounding Policy Note:** Rounding rule for non-multiples of ₹100 (e.g., `ROUND_HALF_UP` to nearest rupee vs exact paise) is **provisional** pending owner confirmation.

## ADR-006 — Combined Person + Inline Loan Creation (NO People Management Page)
- **Status:** CONFIRMED (User correction — Turn 5 annotations, 2026-12-24)
- **Context:** Earlier AI draft proposed a separate `People Management` page plus separate `Add Person` and `Add Loan` buttons. The user explicitly rejected this as unnecessary friction.
- **Decision:**
  - Keep **EXACTLY 6 navigation items**: `Dashboard`, `Daily Collection`, `All Loans`, `Ledger`, `Reports`, `Settings`.
  - Provide a single `+ New Loan` workflow that creates a new borrower **inline** (Kannada name + optional extra name) OR selects an existing borrower.
  - Keep `persons` and `loans` **strictly separate relational tables** internally so one borrower (unique ID, never name) can hold multiple independent loans, and support duplicate Kannada names cleanly.
  - Add a `+` quick-action icon beside each borrower name in All Loans / Loan Detail for frictionless repeat loans.

## ADR-007 — Independent Per-Row Daily Collection Persistence (NO Batch Rollback)
- **Status:** CONFIRMED (User correction — Turns 5 & 6 annotations, 2026-12-24)
- **Context:** Earlier AI drafts proposed all-or-nothing atomic batch rollback where one failed row aborts all 25 rows. The user explicitly overruled this twice: *"batch mein save mat karo. Submit dabane ke baad un-un entry ka entry ho jaaye."*
- **Decision:** After the Confirmation Modal is approved, persist each Daily Collection row inside **its own independent backend transaction** with a unique `idempotency_key`. One failed row never rolls back already-saved rows; failed rows display error reasons and individual / bulk `Retry` controls without duplicating succeeded rows.
- **Note on Conflict Resolution:** Turn 3 AI summary also loosely said "saari entries ek saath save hongi" — superseded explicitly by Turns 5 & 6.

## ADR-008 — Paid by Default, Toggle `Not Paid` Only
- **Status:** CONFIRMED (User correction — Turn 3 annotations, 2026-12-24)
- **Context:** Most borrowers pay each day; only a small subset (~4–5) miss payment. Clicking `Paid` on 20+ rows or manually typing `₹0` wastes time.
- **Decision:** All unsubmitted Daily Collection rows default to `Paid` with prefilled `default_daily_installment`. Operator only toggles `Not Paid` for missed rows (automatically zeroing amount to `₹0` and saving `status = NOT_PAID` without lowering `remaining_amount`).

## ADR-009 — Separate Completion Adjustment Record (NO Fake Entries, NO Fake Interest)
- **Status:** CONFIRMED (User correction — Turns 2 & 3, 2026-12-24)
- **Context:** Borrowers sometimes repay a loan in full (e.g., ₹50,000) while only ₹40,000 was logged in daily entries due to forgotten/missed bookkeeping days. User requires completed loans to show ₹50,000 settled and ₹0 remaining without faking missed daily records or calling the gap "interest".
- **Decision:** Create a separate `completion_adjustments` record (`adjustment_amount = repayment_target - recorded_collections`). Keep **Recorded Cash Collections (`₹40,000`)** strictly distinct from **Completion Adjustments (`₹10,000`)** across Dashboard, Loan Detail, Ledger, and Reports. Never insert fake `collection_entries` and never generate fake interest.

## ADR-010 — Dynamic Repayment Duration (No Fixed 3-Month / 90-Day Math)
- **Status:** CONFIRMED (User correction — Turns 5 & 6 annotations, 2026-12-24)
- **Context:** The user cited "3 months" as a rough norm alongside "₹500/day for ₹50,000" (100 collection days) and explained loans often run 1, 4, 6, or 12 months in practice.
- **Decision:** Duration is strictly **dynamic** and informational only (never a required authoritative calculation field). Never calculate `remaining_amount`, overdue totals, or auto-completion from elapsed calendar days. Balances derive strictly from actual recorded entries and completion adjustments.

## ADR-011 — Dashboard Restraint (Plain Text, No Today's Collection, No Charts/Bars)
- **Status:** CONFIRMED (User correction — Turn 2, 2026-12-24)
- **Context:** User rejected graphical progress bars (Turn 2 `image.webp` comment), card-heavy layouts, and putting "Today's Collection" on the Dashboard.
- **Decision:** Dashboard renders clean, compact **plain-text totals** (explicitly separating Recorded Collections from Completion Adjustments) + `+ New Loan` quick action. Zero progress bars, zero charts/graphs, zero oversized KPI cards, and zero "Today's Collection" section on Dashboard. Daily Collection & All Loans use strict table rows, not cards.

## ADR-012 — Audited Correction via Immutable Supersede Pattern
- **Status:** ACCEPTED (2026-12-24)
- **Context:** Mistaken entries (e.g., ₹5,000 instead of ₹500) inevitably occur during nightly entry, yet silent edits or deletes destroy financial trustworthiness.
- **Decision:** Use a partial unique index (`WHERE is_active = true`) on `(loan_id, collection_date)` paired with `supersedes_entry_id` / `superseded_by_id` links, mandatory reason text, and immutable `audit_logs` records. Old entries remain preserved and inspectable; only active entries drive current balances and cash totals.

## ADR-013 — Built-In Offline Kannada Phonetic Transliteration + `Noto Sans Kannada`
- **Status:** CONFIRMED (2026-12-24)
- **Context:** Owner reads Kannada; operator types on an English keyboard. Sending borrower names to external third-party transliteration APIs introduces latency, offline failures, and privacy exposure.
- **Decision:** Ship a lightweight **client-side offline English → Kannada phonetic transliteration input** (with `ಕ / En` toggle and native OS IME compatibility), normalize Kannada strings with **Unicode NFC** server-side, and render with **`Noto Sans Kannada` + `Inter`** (`tabular-nums`).

## ADR-014 — Canonical Business Timezone (`Asia/Kolkata` / IST)
- **Status:** CONFIRMED (2026-12-24)
- **Context:** Hosting runs in UTC/EU (`eu-west-1` DB, Render), while collections occur in India (IST, UTC+05:30). Using server UTC date breaks nightly entry dates between `00:00–05:30 IST`.
- **Decision:** Compute all business dates (`today_ist`) server-side in `Asia/Kolkata` using Python `zoneinfo` and store business dates as SQL `DATE`. Store write/audit timestamps as UTC `TIMESTAMPTZ` and format to IST for display.

## ADR-015 — Provisional Operational Policies Pending Owner Sign-Off
- **Status:** PROVISIONAL (2026-12-24)
- **Decision (Safe Interim Defaults):**
  1. **Overpayment:** Reject entries pushing `recorded_collections > repayment_target` (`422`) rather than allowing negative balances.
  2. **Multiple same-day payments per loan:** Disallowed initially (1 active entry per `(loan_id, collection_date)`); use custom amount or audited correction.
  3. **Reopening completed loans:** Disabled by default for Operator; Owner-only reversal workflow kept configurable behind policy decision.
  4. **Sunday / holiday handling:** No automatic skipping or fake `Not Paid` rows generated; operator marks `Not Paid` or leaves day unrecorded as appropriate.
  5. **Default daily installment rule:** Configurable in Settings (provisional default `1%` of loan amount, e.g., `₹500` for `₹50,000`, `₹100` for `₹10,000`), overridable per loan.
  6. **Owner vs Operator RBAC:** Exact permission split (e.g., whether Operator can apply corrections or complete loans) pending owner confirmation.
  7. **CSV Export:** **In scope for MVP v1** (superseding Turn 4 AI suggestion to defer CSV to future); PDF export remains deferred.
  8. **Core Loan Edits After Collections:** Block editing `loan_amount` / `repayment_target` once collections exist unless an explicit audited workflow is approved later.

## ADR-016 — Missing Reference Artifacts Acknowledgement
- **Status:** CONFIRMED FACT (2026-12-24)
- **Decision:** Document explicitly that `Ledger Software.txt` (referenced in Turn 5 of the ChatGPT transcript) and `image.webp` (referenced in Turn 2) are absent from the repository/uploads. Baseline all requirements strictly on `ChatGPT-Ledger Software!-20261224-0802.md` and explicit project instructions; confirm with owner if any missing detail matters.
