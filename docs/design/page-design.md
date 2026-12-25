# Page Design & Wireframe Specification

> **Status:** Design Specification (Stage B) — No application code implemented yet.
> **Companion Document:** [design-system.md](file:///home/antigravity/VinayakaK2/Finance/docs/design/design-system.md)
> **Conventions:** All amounts below are illustrative examples formatted in Indian INR (`en-IN`). Dates use IST (`Asia/Kolkata`). Borrower names use Kannada Unicode (`lang="kn"`).

---

## 0. App Shell, Navigation & Route Map

### Exact 6 Primary Navigation Items (STRICT)

No `People Management` page. No separate `Completed Loans` top-level nav item.

| # | Label | Route | Purpose |
| :--- | :--- | :--- | :--- |
| 1 | `Dashboard` | `/` | Overall business financial summary (plain text only) + `+ New Loan` |
| 2 | `Daily Collection` | `/daily-collection` | Primary fast-entry nightly collection table (default `Paid`, toggle `Not Paid`) |
| 3 | `All Loans` | `/loans` | Row-based register of Active / Completed / All loans + inline `+` repeat loan button |
| 4 | `Ledger` | `/ledger` | Unified chronological audit/transaction history across all loans |
| 5 | `Reports` | `/reports` | 7 tabular financial reports + filter-matched CSV exports |
| 6 | `Settings` | `/settings` | Business rules, Kannada input default, user profile, owner user mgmt, backup info |

**Sub-routes / Modals (Not extra nav items):**
- `/login` — Authentication screen (unauthenticated shell)
- `/loans/new` — Unified New Loan flow (also accessible as modal/drawer from Dashboard `+ New Loan` & All Loans `+` repeat loan)
- `/loans/[id]` — Loan Detail, payment history, Audited Correction drawer, Mark Completed & Reconcile modal

### Desktop Shell Layout (`>= 1024px`)

```text
┌──────────────────────┬───────────────────────────────────────────────────────────────────┐
│  [Business Name]     │  Page Title (<h1>)         Today: 24 Dec 2026 (IST)   Owner ▾    │
│  Finance Ledger      ├───────────────────────────────────────────────────────────────────┤
├──────────────────────┤                                                                   │
│  ▸ Dashboard         │                                                                   │
│    Daily Collection  │                                                                   │
│    All Loans         │                      <main> Content Area                          │
│    Ledger            │              (fluid width, max 1440px, 24px pad)                  │
│    Reports           │                                                                   │
│    Settings          │                                                                   │
│                      │                                                                   │
│                      │                                                                   │
│──────────────────────│                                                                   │
│  + New Loan          │                                                                   │
│  Log out             │                                                                   │
└──────────────────────┴───────────────────────────────────────────────────────────────────┘
```

- **Skip Link:** Hidden until focused (`Skip to main content` → focuses `<h1 tabindex="-1">`).
- **Session Expired Overlay:** Native `<dialog>` appears over the active page without unmounting underlying React state (preserves unsaved Daily Collection drafts!).

---

## 1. Login (`/login`)

**Purpose:** Calm, fast, secure sign-in for owner and operator. No self-registration link.

### Wireframe (Desktop & Mobile Centered)

```text
                     ┌────────────────────────────────────────┐
                     │          Finance Ledger                │
                     │     Sign in to manage daily records    │
                     │                                        │
                     │  Email / Username *                    │
                     │  ┌──────────────────────────────────┐  │
                     │  │ operator@example.com             │  │
                     │  └──────────────────────────────────┘  │
                     │                                        │
                     │  Password *                            │
                     │  ┌──────────────────────────┬───────┐  │
                     │  │ ••••••••••••             │ Show  │  │
                     │  └──────────────────────────┴───────┘  │
                     │                                        │
                     │  [            Sign In              ]   │
                     │                                        │
                     │  Business date timezone: IST (UTC+5:30)│
                     └────────────────────────────────────────┘
```

### Controls & States
- **Fields:** `Email / Username` (`autocomplete="username"`, `autocorrect="off"`, `autocapitalize="none"`), `Password` (`autocomplete="current-password"`, allow paste, accessible `Show`/`Hide` button with `aria-pressed`).
- **States:**
  - *Loading:* Full centered skeleton disabled only during auth redirect check.
  - *Empty / Ready:* Focus starts on Email field; password visible toggle defaults hidden.
  - *Error:* Inline crimson alert above button (`"Invalid username or password."`, never reveals which field failed; rate-limit message `"Too many attempts. Please wait 5 minutes."`).
  - *Session Expired:* Redirected with subtle amber banner (`"Your session expired. Sign in again to continue."`).
  - *In-Flight:* `Sign In` button disabled with spinner `"Signing in…"`.

---

## 2. Dashboard (`/`)

**Purpose:** Clean, calm, **text-based** business-wide financial overview for the owner (reads Kannada).

### Strict Dashboard Exclusions
- **NO "Today's Collection" section** (removed explicitly by user).
- **NO progress bars or radial gauges.**
- **NO decorative charts, sparklines, or graphs.**
- **NO bloated colorful card grid.**

### Wireframe (Desktop)

```text
Dashboard                                    Today: Thu, 24 Dec 2026 (IST)   [ + New Loan ]
────────────────────────────────────────────────────────────────────────────────────────────

Business Financial Summary (All Time)
Plain-text overview — recorded cash collections and completion adjustments are shown separately.

  Total Loan Amount (Target)       ₹15,00,000        Active Loans          24
  Actual Disbursed (Cash Out)      ₹13,50,000        Completed Loans       18
  Recorded Collections (Cash In)    ₹9,40,000
  Completion Adjustments              ₹30,000        (Reconciled — not cash entries)
  Active Outstanding                ₹5,30,000

  Overall text summary:
  Collected: ₹9,40,000   Adjustments: ₹30,000   Remaining: ₹5,30,000   Accounted: 64.7%

  Quick Links:   [ Go to Daily Collection → ]   [ View All Loans → ]   [ View Reports → ]

────────────────────────────────────────────────────────────────────────────────────────────
Recent Active Loans                                                      View All Loans →

| Borrower               | Loan Amt   | Summary (Plain Text)                                   |
|------------------------|------------|--------------------------------------------------------|
| ರಮೇಶ್            [+]   |   ₹50,000  | Collected: ₹15,000   Remaining: ₹35,000   Collection: 30% |
| ಅಂಗಡಿ ರಮೇಶ್           |            |                                                        |
| ಮಹೇಶ್            [+]   |   ₹30,000  | Collected: ₹12,000   Remaining: ₹18,000   Collection: 40% |
| ಹೋಟೆಲ್ ಮಹೇಶ್          |            |                                                        |
| ಸುರೇಶ್            [+]   |   ₹20,000  | Collected: ₹10,000   Remaining: ₹10,000   Collection: 50% |
| ಗೌಡ                    |            |                                                        |
```

> **Note on plain-text format:** The `Overall text summary` and `Summary (Plain Text)` column mirror the exact format requested by the user (`Collected: ₹15,000  Remaining: ₹35,000  Collection: 30%`). All numeric alignment uses `tabular-nums`. `Total Loan Amount = Completed Target + Active Target`; `Accounted Repaid = Recorded Collections + Completion Adjustments`.

### Universal States
- **Loading Skeleton:** Matching 2-column hairline key-value rows + 5 skeleton table rows (`44px` each).
- **Empty State (New Business):** Summary displays `₹0` cleanly + calm prompt box: `"No loans recorded yet. Add your first borrower and loan to start tracking daily collections."` + `[+ New Loan]`.
- **Error + Retry:** Crimson banner above summary (`"Could not load business totals."`) + `[Retry]` (keeps nav and `+ New Loan` accessible).
- **Session Expired:** Re-auth modal overlay.
- **In-Flight:** Refresh icon disables briefly while re-fetching.

---

## 3. Daily Collection (`/daily-collection`)

**Purpose:** The core nightly fast-entry workflow. Replaces 30 minutes of handwriting dates & amounts in paper ledger books with under 2 minutes of keyboard/tap confirmation.

### Strict Rules
- **Table rows ONLY (NOT cards)** — one independent row per **active loan** (same borrower with 3 loans = 3 separate rows, borrower name repeated!).
- **Completed loans NEVER appear** here.
- **Auto IST date** captured by system — **NO manual date column/input per row**.
- **Default status = `Paid`**, amount prefilled with each loan's `default_daily_amount`.
- **Only `Not Paid` requires manual toggling** (sets effective day amount to `₹0`).
- **Independent per-row persistence** on confirm — **NO all-or-nothing batch rollback**.

### Wireframe (Desktop — Main Entry View)

```text
Daily Collection                              [ ◷ Backdated Entry ]   [ + New Loan ]
Business Date: Thu, 24 Dec 2026 (Auto · IST)  ·  Draft auto-kept until you submit or reload
────────────────────────────────────────────────────────────────────────────────────────────
<search> [ Search Kannada name or extra name...            ]   Filter: [All] [Paid] [Not Paid]

Summary: 25 Active Loans  ·  21 Paid  ·  2 Not Paid  ·  2 Already Recorded  ·  ₹10,700 Total
────────────────────────────────────────────────────────────────────────────────────────────
| # | Borrower (Sticky)        | Loan Amt | Loan Date   | Default | Amount Today       | Status / Action        | Save State       |
|---|--------------------------|----------|-------------|---------|--------------------|------------------------|------------------|
| 1 | ರಮೇಶ್                    |  ₹50,000 | 12 Dec 2026 |    ₹500 | [₹  500 ] [ + ]    | ● Paid    [Not Paid]   | Pending          |
|   | ಅಂಗಡಿ ರಮೇಶ್ · Loan #1    |          |             |         |                    |                        |                  |
| 2 | ರಮೇಶ್                    |₹1,00,000 | 15 Dec 2026 |  ₹1,000 | [₹1,000 ] [ + ]    | ● Paid    [Not Paid]   | Pending          |
|   | ಅಂಗಡಿ ರಮೇಶ್ · Loan #2    |          |             |         |                    |                        |                  |
| 3 | ಮಹೇಶ್                    |  ₹30,000 | 01 Dec 2026 |    ₹300 | [₹  700 ] [ + ] ≠  | ● Paid    [Not Paid]   | Pending          |
|   | ಹೋಟೆಲ್ ಮಹೇಶ್            |          |             |         | (Custom: +₹400)    |                        |                  |
| 4 | ಸುರೇಶ್                   |  ₹20,000 | 10 Dec 2026 |    ₹200 | [₹    0 ] (locked) | ⊘ Not Paid [Undo]      | Pending          |
|   | ಸುರೇಶ್ ಗೌಡ               |          |             |         |                    |                        |                  |
| 5 | ಮಂಜುನಾಥ್                 |  ₹10,000 | 05 Dec 2026 |    ₹100 |  ₹100              | ● Paid                 | ✓ Recorded       |
|   | ಮಾರ್ಕೆಟ್                 |          |             |         |                    |                        | [Correct]        |
────────────────────────────────────────────────────────────────────────────────────────────
Sticky Footer Bar:
  To Submit: 23 rows (21 Paid · 2 Not Paid)  ·  Total Cash: ₹10,700  ·  2 already recorded
                                                      [ Submit Daily Collection (23) ]
```

### Column Specification

| Column | Alignment | Width (Desktop / Mobile) | Behavior |
| :--- | :--- | :--- | :--- |
| `#` | Right | `40px` / hidden on `<640px` | Sequential display index |
| `Borrower` (`sticky`) | Left | `200px` / `142px` sticky | Kannada name (`lang="kn"`, `600`) + extra name & loan badge (`Loan #1` if person has `>1` active loans) |
| `Loan Amt` | Right | `100px` / `88px` | Original repayment target (`tabular-nums`) |
| `Loan Date` | Left | `108px` / `96px` | IST date (`12 Dec 2026`) |
| `Default` | Right | `84px` / `72px` | Loan's `default_daily_amount` (muted reference) |
| `Amount Today` | Right | `168px` / `156px` | `MoneyInput` (`type="text" inputmode="decimal"`, prefilled) + compact **`+`** button (`+1× default`, e.g., `500 → 1,000`). Shows small `≠ Custom` marker when `amount != default`. Disabled at `₹0` when `Not Paid`. |
| `Status / Action` | Left | `176px` / `148px` | Displays `● Paid` + **`Not Paid`** button (single click → `⊘ Not Paid`, swaps button to `Undo` / `Restore Paid`). Never forces clicking `Paid`. |
| `Save State` | Left | `124px` / `116px` | `Pending` / `Saving…` / `✓ Saved` / `✓ Recorded` (+ `Correct` link) / `! Failed` (+ `Retry` button) |

### Sub-View 3A: Submit Confirmation Modal (`<dialog closedby="closerequest">`)

```text
┌──────────────────────────────────────────────────────────┐
│  Confirm Daily Collection                            [×] │
│  Business Date: Thu, 24 Dec 2026 (IST)                   │
├──────────────────────────────────────────────────────────┤
│  Rows to save now:      23 active loans                  │
│  Paid:                  21 loans                         │
│  Not Paid (₹0):          2 loans                         │
│  Total cash collection: ₹10,700                          │
│                                                          │
│  Not Paid list (please double-check):                    │
│   • ಸುರೇಶ್ (ಸುರೇಶ್ ಗೌಡ) — ₹20,000 loan                  │
│   • ರವಿ (ಆಟೋ ರವಿ) — ₹15,000 loan                         │
│                                                          │
│  Custom amounts changed from default (1):                │
│   • ಮಹೇಶ್ (ಹೋಟೆಲ್) — ₹300 → ₹700 (+₹400)                │
│                                                          │
│  Note: Each row is saved independently. If one row       │
│  fails, the other rows will remain safely saved.         │
│                                                          │
│                   [ Cancel ]   [ Confirm & Save (23) ]   │
└──────────────────────────────────────────────────────────┘
```

- **Overpayment safety check before modal opens:** If ANY row has `amount > loan.remaining_amount`, highlight that row inline with crimson border + `"Exceeds remaining ₹300"` + `[Set to ₹300]` quick-fix button, and scroll/focus to the first offending row (provisional reject policy; never silently creates negative balance!).
- **`Cancel`** stays cleanly separated from **`Confirm & Save`** (safe button layout).

### Sub-View 3B: Per-Row Progress & Partial-Failure Retry State

```text
Banner (Persistent — does NOT auto-dismiss!):
┌────────────────────────────────────────────────────────────────────────────────────────┐
│  !  22 of 23 rows saved. 1 row failed and was NOT saved.                               │
│     Saved rows are safe and will NOT be re-sent.              [ Retry Failed (1) ]     │
└────────────────────────────────────────────────────────────────────────────────────────┘

Failed Row Example (inline in table):
| 3 | ಮಹೇಶ್      | ₹30,000 | 01 Dec 2026 | ₹300 | [₹ 700] [+] | ● Paid [Not Paid] | ! Failed   [Retry] |
|   | ಹೋಟೆಲ್      |         |             |      |             |                   | Network timeout    |

Conflict Example (completed concurrently on another device):
| 8 | ಕಿರಣ್      | ₹20,000 | 02 Nov 2026 | ₹200 |   ₹200      | ● Paid            | ! Failed (Closed)  |
|   |             |         |             |      |             |                   | Loan was completed |
|   |             |         |             |      |             |                   | [Reload list]      |
```

- **Idempotency guarantee:** Each draft row generates a stable `idempotency_key` (UUID) when the user clicks `Confirm & Save`. Retrying a failed network row sends the **same key** so double-saving is impossible even if the first request had actually landed right as the connection dropped!
- Already-saved rows lock to `✓ Saved` (inputs disabled) and are **excluded** from `Retry Failed`.
- Editing a failed row's amount (e.g., fixing an overpayment conflict) generates a fresh `idempotency_key` on retry.

### Sub-View 3C: Backdated Entry Drawer / Mode (`<dialog>` side drawer)

Triggered by `[ ◷ Backdated Entry ]` in the Daily Collection header. Keeps Today's active draft completely untouched!

```text
┌────────────────────────────────────────────────────────┐
│  ◷ Backdated Collection Entry                      [×] │
│  ⚠ Entries will be marked Backdated. Actual entry time │
│    (24 Dec 2026 IST) is preserved separately in audit. │
├────────────────────────────────────────────────────────┤
│  Payment Date (IST) *                                  │
│  [ 2026-12-21 ]  (Cannot be future or before loan date)│
│                                                        │
│  Search / Select Active Loan *                         │
│  [ ರಮೇಶ್ — ₹50,000 (Loan date: 12 Dec 2026)        ▾ ] │
│                                                        │
│  Existing record on 21 Dec 2026:                       │
│  None — ready to add.                                  │
│  (OR: "Already Recorded: Not Paid ₹0 · [Correct →]")   │
│                                                        │
│  Status: (●) Paid    ( ) Not Paid (₹0)                 │
│  Amount (₹) *   [ ₹  500 ] [ + ]                       │
│  Reason (Optional / Required if policy demands)        │
│  [ Missed entering Saturday notebook page            ] │
│                                                        │
│                           [ Cancel ]  [ Save Entry ]   │
└────────────────────────────────────────────────────────┘
```

> **If 21 Dec 2026 already has a `Not Paid` record:** Do NOT silently insert a second row! Display `"Already recorded as Not Paid (₹0) on 21 Dec 2026."` + button `[Open Audited Correction →]` (preserves uniqueness & full audit trail!).

### Universal States (Daily Collection)
- **Loading Skeleton:** 10 table rows (`52px` high) with shimmering input & pill placeholders.
- **Empty State:** `"No active loans due for collection. Create a loan to start daily entry."` + `[+ New Loan]`.
- **Error + Retry:** Crimson banner if initial list fetch fails + `[Retry]`.
- **Session Expired:** Native modal re-auth preserving all unsaved row amounts & `Not Paid` toggles in memory!
- **In-Flight:** Each row shows `Saving…` spinner independently; `Submit Daily Collection` disabled while any submission wave is active; `beforeunload` warning if user tries to close tab with unsaved edits.

---

## 4. New Loan Modal / Page (`/loans/new`)

**Purpose:** Single unified flow that **creates a new borrower inline** OR **adds a loan under an existing borrower** — NO separate People Management page!

### Wireframe (Desktop Modal `max-width: 640px` or Full Page `/loans/new`)

```text
┌──────────────────────────────────────────────────────────────────────┐
│  New Loan                                                        [×] │
│  Add a loan for an existing borrower or type a new name in Kannada.  │
├──────────────────────────────────────────────────────────────────────┤
│  Borrower                                                            │
│  (●) New Borrower       ( ) Existing Borrower                        │
│                                                                      │
│  ── If New Borrower selected ──                                      │
│  Borrower Name (Kannada) *                              [ KN ● | EN ]│
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ ramesh                                                         │  │
│  └────────────────────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ ▸ 1. ರಮೇಶ್   2. ರಮೇಶ   3. ರಮೇಷ   4. ramesh (Keep English)      │  │
│  └────────────────────────────────────────────────────────────────┘  │
│  Type in English (e.g. ramesh → ರಮೇಶ್) · Native Kannada IME works    │
│                                                                      │
│  Extra Name / Shop / Identification (Optional)          [ KN ● | EN ]│
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ ಅಂಗಡಿ ರಮೇಶ್                                                    │  │
│  └────────────────────────────────────────────────────────────────┘  │
│                                                                      │
│  ⚠ Soft duplicate notice (shown only if matching Kannada name exists)│
│  "ರಮೇಶ್ (ಅಂಗಡಿ ರಮೇಶ್) already exists with 1 active loan."            │
│  [ Use Existing ರಮೇಶ್ ]   [ ] Create as a different person          │
│                                                                      │
│  ── If opened via '+' icon on an existing borrower row ──            │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ Adding repeat loan for: ರಮೇಶ್ (ಅಂಗಡಿ ರಮೇಶ್)         [ Change ] │  │
│  └────────────────────────────────────────────────────────────────┘  │
│                                                                      │
├──────────────────────────────────────────────────────────────────────┤
│  Loan Terms                                                          │
│  Loan Date (IST) *                    Loan Amount (Target) *         │
│  [ 2026-12-24      ]                  [ ₹  50,000             ]      │
│                                                                      │
│  Upfront Deduction                    Default Daily Amount (₹) *     │
│  [ % Rate | ₹ Flat ]  [ 10 % ]        [ ₹     500             ]      │
│                                       Auto-suggested (1% of target)  │
│                                                                      │
│  Note / Optional Memo (Never used for balance calculations)          │
│  [ e.g., Usual ~3 months flexible                                 ]  │
│                                                                      │
├──────────────────────────────────────────────────────────────────────┤
│  Live Calculation Preview  (Verified by server on save)              │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ Loan Amount (Repayment Target)          ₹50,000                │  │
│  │ Deduction (10%)                         −₹5,000                │  │
│  │ Actual Disbursed (Cash to Give)         ₹45,000                │  │
│  │ Suggested Default Daily Installment        ₹500                │  │
│  │ Duration: Flexible (no fixed days — balance updates only from  │  │
│  │           actual recorded entries & manual completion).        │  │
│  └────────────────────────────────────────────────────────────────┘  │
│                                                                      │
│                                    [ Cancel ]     [ Create Loan ]    │
└──────────────────────────────────────────────────────────────────────┘
```

### Key UX Rules
- **NO mandatory duration field** (no `90 days` / `100 days` / `3 months` lock!).
- **Duplicate Kannada names allowed safely:** Two different people can share the name `ರಮೇಶ್` (e.g., `ಅಂಗಡಿ ರಮೇಶ್` vs `ಆಟೋ ರಮೇಶ್`) because identity uses internal UUID/ID, never name. Soft warning nudges operator to reuse existing person when appropriate instead of creating accidental duplicates.
- **Deduction override:** Defaults to Business Setting (`10%`), toggleable between `%` and flat `₹` amount per loan (marked provisional if owner later restricts operator overrides).
- **Validation:** `loan_amount > 0`, `0 <= deduction < loan_amount`, `default_daily_amount > 0`, `default_daily_amount <= loan_amount`, `loan_date <= today IST` (or warn if past date > 30 days).

### Universal States
- **Loading (Existing borrower dropdown):** Skeleton search row.
- **Empty (Search existing):** `"No matching borrower found."` + quick button `[+ Create as New Borrower]`.
- **Error + Retry:** Field-level errors + form error summary banner preserving all entered text.
- **Session Expired:** Re-auth modal preserving form inputs.
- **In-Flight:** `Create Loan` shows spinner `"Creating loan…"` and disables to prevent duplicate loans on double-click (also send idempotency key!).

---

## 5. All Loans (`/loans`)

**Purpose:** Master row-based register of every loan (Active & Completed) with fast repeat-loan creation (`+` icon) and click-through to Loan Detail.

### Wireframe (Desktop)

```text
All Loans                                                               [ + New Loan ]
────────────────────────────────────────────────────────────────────────────────────────
<search> [ Search Kannada name or extra name...  ]   [ Active (24) | Completed (18) | All (42) ]

Summary (Active): 24 loans  ·  Target: ₹12,50,000  ·  Recorded: ₹4,80,000  ·  Remaining: ₹7,70,000
(When Completed/All selected, also displays:  ·  Completion Adj.: ₹30,000)
────────────────────────────────────────────────────────────────────────────────────────
| Borrower (Sticky)        | Loan Amt  | Loan Date   | Default | Recorded  | Adj.     | Remaining | Coll. % | Status     |
|--------------------------|-----------|-------------|---------|-----------|----------|-----------|---------|------------|
| ರಮೇಶ್             [ + ]  |   ₹50,000 | 12 Dec 2026 |    ₹500 |   ₹15,000 |        — |   ₹35,000 |     30% | ● Active   |
| ಅಂಗಡಿ ರಮೇಶ್ (2 loans)    |           |             |         |           |          |           |         |            |
| ರಮೇಶ್             [ + ]  | ₹1,00,000 | 15 Dec 2026 |  ₹1,000 |   ₹40,000 |        — |   ₹60,000 |     40% | ● Active   |
| ಅಂಗಡಿ ರಮೇಶ್ (2 loans)    |           |             |         |           |          |           |         |            |
| ಮಹೇಶ್             [ + ]  |   ₹30,000 | 01 Dec 2026 |    ₹300 |   ₹12,000 |        — |   ₹18,000 |     40% | ● Active   |
| ಹೋಟೆಲ್ ಮಹೇಶ್             |           |             |         |           |          |           |         |            |
| ಸುರೇಶ್            [ + ]  |   ₹50,000 | 10 Sep 2026 |    ₹500 |   ₹40,000 |  ₹10,000 |        ₹0 |    100% | ✓ Completed|
| ಸುರೇಶ್ ಗೌಡ               |           |             |         |           |          |           |         |            |
────────────────────────────────────────────────────────────────────────────────────────
Showing 1–24 of 24   Rows: [25 ▾]                              [ ← Prev ]  1 / 1  [ Next → ]
```

### Interaction Details
- **Flat loan rows (NOT nested cards/accordions):** Guarantees accurate sorting, server pagination, screen-reader simplicity, and predictable scanning. Borrowers with multiple loans show a tiny muted tag `(2 loans)` and repeat cleanly with distinct loan dates/amounts.
- **`[ + ]` Repeat Loan button:** Placed inline next to borrower name inside the `Borrower` cell. Uses `e.stopPropagation()` so clicking `+` opens **New Loan** pre-locked to that borrower's unique ID — does NOT trigger row navigation! Accessible label: `"Add another loan for ರಮೇಶ್ (ಅಂಗಡಿ ರಮೇಶ್)"`.
- **Row click:** Clicking the borrower name link (real `<a href="/loans/{id}">` for keyboard/new-tab support!) or row body navigates to `/loans/[id]`.
- **NO progress bars** in `Coll. %` — plain text right-aligned (`30%`, `100%`).
- **Sorting:** Clicking sortable column headers (`Borrower`, `Loan Amt`, `Loan Date`, `Recorded`, `Remaining`, `Coll. %`) toggles `aria-sort` ascending/descending via server query params.

### Universal States
- **Loading Skeleton:** 10 table rows (`44px`).
- **Empty State:** Active tab empty → `"No active loans."` + `[+ New Loan]`. Search no match → `"No loans match '…'."` + `[Clear Search]`.
- **Error + Retry:** Crimson banner + `[Retry]`.
- **Session Expired:** Re-auth overlay.
- **In-Flight (Filter/Sort):** Subtle top hairline progress indicator + previous rows stay readable at `0.6` opacity (`aria-busy="true"`).

---

## 6. Loan Detail (`/loans/[id]`)

**Purpose:** Single source of truth for one loan — metadata, authoritative breakdown, sibling loans of same borrower, immutable payment history + correction trail, and Completion & Reconciliation workflow.

### Wireframe (Desktop)

```text
← All Loans  /  ರಮೇಶ್ (ಅಂಗಡಿ ರಮೇಶ್)
────────────────────────────────────────────────────────────────────────────────────────────
ರಮೇಶ್  (ಅಂಗಡಿ ರಮೇಶ್)   ● Active               [ + Add Loan for Borrower ]  [ Mark Completed & Reconcile ]
Loan ID: LN-0042  ·  Created 12 Dec 2026 by Owner
────────────────────────────────────────────────────────────────────────────────────────────

Financial Breakdown (Authoritative)
  Loan Amount (Target)         ₹50,000        Recorded Collections (Cash)    ₹40,000
  Deduction (10%)               ₹5,000        Completion Adjustment                —
  Actual Disbursed (Cash Out)  ₹45,000        Accounted Repaid               ₹40,000
  Loan Date                12 Dec 2026        Remaining                      ₹10,000
  Default Daily Amount            ₹500        Collection (Plain Text)            80%

  Collected: ₹40,000   Remaining: ₹10,000   Collection: 80%

Other Loans for ರಮೇಶ್ (1)
  • ₹1,00,000 · 15 Dec 2026 · Remaining: ₹60,000 · ● Active                        [ View → ]

────────────────────────────────────────────────────────────────────────────────────────────
Collection History                        [ ◷ Add Backdated ]   [ ] Show superseded entries

| Payment Date | Recorded At (IST)     | Amount  | Default | Status     | Flags        | By       | Action     |
|--------------|-----------------------|---------|---------|------------|--------------|----------|------------|
| 23 Dec 2026  | 23 Dec 2026, 9:40 PM  |    ₹500 |    ₹500 | ● Paid     |              | Operator | [Correct]  |
| 22 Dec 2026  | 22 Dec 2026, 9:55 PM  |      ₹0 |    ₹500 | ⊘ Not Paid |              | Operator | [Correct]  |
| 21 Dec 2026  | 23 Dec 2026, 9:42 PM  |    ₹700 |    ₹500 | ● Paid     | Backdated    | Operator | [Correct]  |
|              |                       |         |         |            | ≠ Custom     |          |            |
| 20 Dec 2026  | 21 Dec 2026, 10:15 AM |    ₹500 |    ₹500 | ● Paid     | ↺ Correction | Owner    | [Correct]  |
| 20 Dec 2026  | 20 Dec 2026, 9:30 PM  |   ₹5000 |    ₹500 | ● Paid     | Superseded   | Operator | —          |
| (struck)     |                       | (struck)|         |            |              |          |            |
────────────────────────────────────────────────────────────────────────────────────────────

Reconciliation & Audit Trail (Shown when Completed or Corrections exist)
  Completion Adjustment Record (separate from daily cash history):
  Target: ₹50,000  ·  Recorded Cash: ₹40,000  ·  Adjustment: ₹10,000 (Not a cash entry)
  Reason: "Customer paid balance offline over final 20 days; missed daily notebook entries."
  Confirmed by: Owner  ·  24 Dec 2026, 10:02 PM IST                          [ Reopen Loan ]*
                                                          (*Owner-only · Policy-gated)
```

### Sub-View 6A: Audited Correction Drawer (`<dialog closedby="none">`)

Never deletes or overwrites history! Creates a replacement entry linked via `supersedes_entry_id`.

```text
┌────────────────────────────────────────────────────────┐
│  Correct Payment Entry                             [×] │
│  Payment Date: 20 Dec 2026 (IST)                       │
├────────────────────────────────────────────────────────┤
│  Current Record (will be kept as Superseded):          │
│  Paid · ₹5,000 · Entered 20 Dec 2026, 9:30 PM          │
│                                                        │
│  Corrected Status *                                    │
│  (●) Paid    ( ) Not Paid (₹0)                         │
│                                                        │
│  Corrected Amount (₹) *                                │
│  [ ₹  500 ]                                            │
│                                                        │
│  Reason for Correction * (Required — min 5 characters) │
│  [ Typed extra zero by mistake (₹5000 instead of ₹500) ]│
│                                                        │
│  Balance Impact Preview:                               │
│  Change:            −₹4,500                            │
│  New Remaining:     ₹14,500 (was ₹10,000)              │
│                                                        │
│  ℹ Original ₹5,000 entry stays visible in audit trail  │
│    as Superseded. It is never deleted.                 │
│                                                        │
│                          [ Cancel ]  [ Save Correction]│
└────────────────────────────────────────────────────────┘
```

### Sub-View 6B: Mark Completed & Reconcile Modal (`<dialog closedby="closerequest">`)

```text
┌──────────────────────────────────────────────────────────────┐
│  Mark Completed & Reconcile                              [×] │
│  ರಮೇಶ್ (ಅಂಗಡಿ ರಮೇಶ್) · ₹50,000 Loan (12 Dec 2026)           │
├──────────────────────────────────────────────────────────────┤
│  Reconciliation Summary                                      │
│  ┌────────────────────────────────────────────────────────┐  │
│  │ Repayment Target                           ₹50,000     │  │
│  │ Recorded Cash Collections (actual entries) ₹40,000     │  │
│  │ Proposed Completion Adjustment             ₹10,000     │  │
│  │ Final Accounted Repaid                     ₹50,000     │  │
│  │ Resulting Remaining Amount                      ₹0     │  │
│  │ Resulting Collection %                        100%     │  │
│  └────────────────────────────────────────────────────────┘  │
│                                                              │
│  ⓘ No fake daily entries or fake interest will be created.   │
│    Recorded daily collections stay ₹40,000. The ₹10,000 is   │
│    stored as a separate Completion Adjustment record.        │
│    This loan will be removed from Daily Collection.          │
│                                                              │
│  Reason / Reconciliation Note * (Required)                   │
│  [ All cash received; last 20 days not entered in ledger   ] │
│                                                              │
│  [ ] I confirm full repayment of ₹50,000 has actually been   │
│      received and understand ₹10,000 will be recorded as     │
│      a Completion Adjustment (not a cash entry).             │
│                                                              │
│                        [ Cancel ]  [ Confirm Completion ]    │
└──────────────────────────────────────────────────────────────┘
```

- **Edge case — Exact Match (`₹50,000 / ₹50,000`):** `Proposed Completion Adjustment` displays `₹0` (no shortfall needed); checkbox wording adjusts cleanly (`"I confirm full repayment of ₹50,000 has been received and close this loan."`).
- **Edge case — `₹0` Recorded (`₹0 / ₹50,000`):** Displays an **amber high-attention warning**: `"Warning: No cash collections have been recorded for this loan. Completing now will record a ₹50,000 Completion Adjustment."`
- **`autofocus`** placed on **`Cancel`** (safe action). `Confirm Completion` stays visibly disabled until checkbox is checked AND reason meets minimum length (with inline helper text directly beneath).

### Sub-View 6C: Controlled Reopen Modal (Policy-Gated / Provisional)
- **Only shown** if `role === OWNER` AND policy enables reopening completed loans (pending open business-policy confirmation).
- Explains clearly: reverses/marks inactive the Completion Adjustment, restores previous remaining balance (`₹10,000`), adds loan back to Daily Collection, preserves closure history in Audit Trail, requires mandatory reason + explicit checkbox.

### Universal States
- **Loading Skeleton:** Breakdown key-value skeleton + 6 history table skeleton rows.
- **Empty State (New Loan History):** `"No collection entries yet. Entries will appear here after Daily Collection submission."` + `[◷ Add Backdated Entry]`.
- **Error / 404 Not Found:** `"Loan not found or you do not have access."` + `[← Back to All Loans]`.
- **Session Expired:** Re-auth modal preserving open drawer draft.
- **In-Flight:** Completion / Correction modals disable inputs & buttons with spinner while committing.

---

## 7. Ledger (`/ledger`)

**Purpose:** Unified chronological transaction register across every loan and borrower (cash payments, `Not Paid`, backdated entries, audited corrections/superseded entries, and completion adjustments).

### Wireframe (Desktop)

```text
Ledger                                                                   [ Export CSV ]
────────────────────────────────────────────────────────────────────────────────────────
<search> [ Search Kannada / extra name / reason... ]   From: [2026-12-01]  To: [2026-12-24]
Type: [ All | Paid | Not Paid | Backdated | Corrections | Completion Adj. ]
[ ] Include superseded history

Totals for current filter (cash & adjustments shown separately):
  Recorded Cash Paid: ₹1,84,200   ·   Not Paid Entries: 14   ·   Completion Adj.: ₹10,000
────────────────────────────────────────────────────────────────────────────────────────
| Eff. Date   | Recorded At (IST)     | Borrower       | Type             | Amount    | Loan Ref  | Note / Reason          | By       |
|-------------|-----------------------|----------------|------------------|-----------|-----------|------------------------|----------|
| 24 Dec 2026 | 24 Dec 2026, 10:02 PM | ಸುರೇಶ್ (ಗೌಡ)   | Completion Adj.  |  ₹10,000  | ₹50,000   | Paid offline; missed   | Owner    |
|             |                       |                | (Non-cash)       |           | 10 Sep    | daily entries          |          |
| 23 Dec 2026 | 23 Dec 2026, 9:40 PM  | ರಮೇಶ್ (ಅಂಗಡಿ) | ● Paid           |     ₹500  | ₹50,000   | —                      | Operator |
| 22 Dec 2026 | 22 Dec 2026, 9:55 PM  | ರಮೇಶ್ (ಅಂಗಡಿ) | ⊘ Not Paid       |       ₹0  | ₹50,000   | —                      | Operator |
| 21 Dec 2026 | 23 Dec 2026, 9:42 PM  | ರಮೇಶ್ (ಅಂಗಡಿ) | ◷ Backdated Paid |     ₹700  | ₹50,000   | Missed Sat notebook    | Operator |
| 20 Dec 2026 | 21 Dec 2026, 10:15 AM | ರಮೇಶ್ (ಅಂಗಡಿ) | ↺ Correction     |     ₹500  | ₹50,000   | Extra zero typo fixed  | Owner    |
────────────────────────────────────────────────────────────────────────────────────────
Showing 1–50 of 412   Rows: [50 ▾]                            [ ← Prev ]  1 / 9  [ Next → ]
```

### Design Rules
- **Honest accounting totals:** Never sum `Completion Adj.` inside `Recorded Cash Paid`! Always render separate totals in the header bar and CSV columns (`entry_category`: `CASH` vs `ADJUSTMENT`).
- `Eff. Date` = `collection_date` (or closure date for adjustments); `Recorded At` = `created_at` formatted in IST.
- Click borrower or row link → `/loans/[id]`.
- Server-side pagination (`25 / 50 / 100` rows per page) — never load thousands of ledger rows into memory.
- **All 5 universal states** (Skeleton, Empty / No Matches, Error + Retry, Session Expired, Exporting CSV In-Flight spinner).

---

## 8. Reports (`/reports`)

**Purpose:** Actionable, clean tabular financial reports with filter-matched CSV exports. **Zero charts, zero graphs, zero progress bars.**

### Report Tabs (7 Reports — Horizontal Scrollable Tab Bar on Mobile)

1. `Date-wise Collection` — Date | Paid Count | Not Paid Count | Total Cash Collected *(excludes adjustments)*
2. `Monthly Collection` — Month (`Dec 2026`) | Collection Days | Paid Count | Not Paid Count | Cash Collected | Loans Closed
3. `Active Outstanding` — Borrower | Loan Amt | Loan Date | Default | Recorded | Remaining | Coll. % *(plain text)*
4. `Completed Loans` — Borrower | Loan Amt | Disbursed | Closed Date | Recorded Cash | Completion Adj. | Reason | Confirmed By
5. `Not Paid History` — Date | Borrower | Loan Amt | Default Missed | Entered By
6. `Loan-wise Collection` — Borrower | Status | Target | Disbursed | Recorded Cash | Adj. | Accounted Repaid | Remaining | Coll. %
7. `Completion Adjustments` — Closure Date | Borrower | Target Snapshot | Recorded Snapshot | Adjustment (Non-Cash) | Reason | Confirmed By

### Wireframe (Desktop — Example: Date-wise Collection)

```text
Reports                                                     [ Export CSV (24 rows) ]
────────────────────────────────────────────────────────────────────────────────────
[ Date-wise ] [ Monthly ] [ Active Outst. ] [ Completed ] [ Not Paid ] [ Loan-wise ] [ Adjustments ]

Filters:   [ Last 7 days | This Month | Last Month | Custom ]   From: [2026-12-01]  To: [2026-12-24]

Plain-text summary (Cash only):
  Period: 01 Dec 2026 – 24 Dec 2026   ·   Total Cash Recorded: ₹3,12,400   ·   Paid: 540   ·   Not Paid: 62
────────────────────────────────────────────────────────────────────────────────────
| Date (IST)  | Paid Entries | Not Paid | Total Cash Collected | Notes             |
|-------------|--------------|----------|----------------------|-------------------|
| 24 Dec 2026 |           21 |        2 |              ₹10,700 | 2 backdated added |
| 23 Dec 2026 |           23 |        1 |              ₹11,500 | —                 |
| 22 Dec 2026 |           20 |        4 |               ₹9,800 | —                 |
────────────────────────────────────────────────────────────────────────────────────
Total (24 days)          540         62            ₹3,12,400
```

### CSV Export & Security Note
- `Export CSV` button explicitly displays the active filter scope/count (e.g., `Export CSV (24 rows)`), triggers backend-generated UTF-8 BOM CSV (so Kannada opens cleanly in Microsoft Excel!).
- Backend sanitizes CSV cells against spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **All 5 universal states:** Skeleton rows while tab switches, Empty `"No records for selected date range"` + `[Reset Dates]`, Error + Retry, Session Expired, `Exporting…` disabled state.

---

## 9. Settings (`/settings`)

**Purpose:** Lightweight configuration & account page (`max-width: 720px` single-column stack).

### Wireframe (Desktop)

```text
Settings
────────────────────────────────────────────────────────────────────────

Business Profile
  Business Name                                             [ KN ● | EN ]
  [ ಶ್ರೀ ವಿನಾಯಕ ಫೈನಾನ್ಸ್                                                ]
  Timezone (fixed)
  Asia/Kolkata (IST, UTC+5:30)

Default Loan Rules  (Applies to NEW loans only — never alters existing loans)
  Default Upfront Deduction (%)            Default Daily Collection Rule (%)
  [ 10   ] %                               [ 1    ] % of Loan Target

Input & Display Preferences
  Default Kannada Phonetic Mode            [ (●) On (KN)   ( ) Off (EN) ]
  Default Table Rows per Page              [ 25 ▾ ]
                                                     [ Save Settings ]

User Profile & Session
  Signed in as: Vinayaka  ·  vinayaka@example.com  ·  Role: Owner
  [ Change Password ]                                      [ Log Out ]

User Management (Owner-only · Provisional)
  | Name      | Email                | Role     | Status  | Action      |
  |-----------|----------------------|----------|---------|-------------|
  | Father    | owner@example.com    | Owner    | Active  | —           |
  | Son       | operator@example.com | Operator | Active  | [Edit/Lock] |
  [ + Add Operator ]

Backup & Export Information
  Database backups: Automated server-side backups (verify restore periodically).
  Manual spreadsheet backup: Export full Loan-wise & Ledger CSVs from Reports.
                                                      [ Go to Reports → ]
```

### Rules & Universal States
- Unsaved-changes warning banner / `cancel` guard if operator edits a setting and navigates away.
- Read-only mode for `Operator` on `Default Loan Rules` and `User Management` (only `Owner` can edit business rules and accounts — marked provisional pending role policy sign-off).
- Owner **cannot** deactivate their own account if they are the last active `Owner`.
- **All 5 universal states** (Skeleton form, Empty user table impossible since current user exists, Error + Retry, Session Expired, `Saving…` disabled button).

---

## 10. Mobile Responsive Rules (`< 640px` & Tablet `640px–1023px`)

### Strict Mobile Rule: Compact Scrollable Tables — NO Card Bloat!

| Screen / Element | Mobile Layout (`< 640px`, tested down to `360px` & `320px`) |
| :--- | :--- |
| **App Navigation** | Slim `52px` top header: `[≡ Menu]` opens left slide-out native `<dialog>` drawer containing all **6 exact navigation items** verbatim (`Dashboard`, `Daily Collection`, `All Loans`, `Ledger`, `Reports`, `Settings`) + `+ New Loan` + `Log Out`. Header shows concise page title + date pill (`24 Dec`). |
| **Data Tables** (`Daily Collection`, `All Loans`, `Ledger`, `Reports`) | Remain **semantic `<table>` rows** inside `overflow-x: auto` (`role="region"`, `tabindex="0"`, `aria-labelledby`). **`Borrower` column is sticky left** (`min-width: 132px`, `max-width: 152px`, opaque `#FFFFFF` + subtle right scroll shadow). Remaining columns keep crisp `min-width` so `₹1,00,000` never wraps mid-number! Show subtle caption hint `"Swipe table →"`. |
| **Daily Collection Entry** | Hide `#` index column on `< 640px` to reclaim `40px`. Row height `56px` min. `Amount` input `font-size: 16px` (prevents iOS zoom!), height `48px`, paired with `44×44px` `+` button and `44px`-tall `Not Paid` toggle. Sticky bottom Submit bar respects `env(safe-area-inset-bottom)` and shows compact 2-line summary (`21 Paid · 2 Not Paid · ₹10,700` + full-width `Submit (23)` button). |
| **All Loans** | Sticky `Borrower` cell keeps the **`+` repeat loan icon** (`44×44px` tap target cleanly padded beside Kannada name). Numeric columns scroll smoothly horizontally. |
| **Dashboard** | Single-column key-value list (`label` left, `₹amount` right `.num`), plain-text overall summary wraps gracefully onto 2 crisp lines. `+ New Loan` full-width button near top. Recent loans table scrolls horizontally (NO cards!). |
| **Modals / Drawers** (`New Loan`, `Confirm Submit`, `Mark Completed`, `Backdated`, `Correction`) | Render as near-full-width native `<dialog>` sheets (`width: calc(100vw - 16px)`, `max-height: 92dvh`, scrollable body, sticky header & footer CTA row). |
| **Kannada Phonetic Popover** | Renders **above** the input when bottom viewport clearance `< 180px` (e.g., when mobile virtual keyboard is open). Touch candidates are `44px` min-height. |
| **Horizontal Margins** | `12px`–`16px` outer page padding on `< 640px`. Zero unintentional page-level horizontal overflow (`overflow-x` contained inside table wrappers only!). |

---

## 11. Requirements Traceability Checklist

| User Requirement / Feedback | Where Satisfied |
| :--- | :--- |
| Exactly 6 nav items, NO People Management page | App Shell (§0), New Loan (§4) |
| English keyboard → Kannada typing offline | `KannadaPhoneticInput` (`design-system.md` §6), New Loan (§4), Settings (§9) |
| Native OS Kannada keyboard seamless support | `isComposing || keyCode === 229` & `U+0C80–U+0CFF` pass-through |
| No Today's Collection on Dashboard | Dashboard (§2) |
| No progress bars, charts, or bloated cards | Dashboard (§2), All Loans (§5), Loan Detail (§6), Reports (§8) |
| Plain text summary (`Collected: ₹15,000  Remaining: ₹35,000  Collection: 30%`) | Dashboard (§2), Loan Detail (§6) |
| Strict row/table layout (not cards) on Daily Collection & All Loans | Daily Collection (§3), All Loans (§5), Mobile (§10) |
| Default Paid; only Not Paid toggle needed (`₹0`) | Daily Collection (§3), `design-system.md` §5.4 |
| Prefilled default daily amount, `+` increment, custom entry | Daily Collection (§3) |
| Confirmation popup before saving Daily Collection | Daily Collection Sub-View 3A (§3) |
| Independent per-row save + partial failure retry (NO batch rollback) | Daily Collection Sub-View 3B (§3) |
| Backdated entry preserving `created_at` separately | Daily Collection Sub-View 3C (§3), Ledger (§7) |
| `+` icon next to borrower name for repeat loans | Dashboard (§2), All Loans (§5), Loan Detail (§6) |
| Multiple independent loans per borrower | Daily Collection (§3), All Loans (§5), Loan Detail (§6) |
| Dynamic duration (no mandatory 3-month/90-day field) | New Loan (§4), `design-system.md` §1 |
| Completion Adjustment separate, no fake entries/interest | Loan Detail Sub-View 6B (§6), Ledger (§7), Reports (§8) |
| Audited corrections preserving superseded history | Loan Detail Sub-View 6A (§6), Ledger (§7) |
| `Noto Sans Kannada`, `tabular-nums`, Indian INR (`₹1,00,000`), WCAG AA | `design-system.md` §2, §3, §9 |
| All 5 universal states on every screen | `design-system.md` §7 + every screen (§1–§9) |
