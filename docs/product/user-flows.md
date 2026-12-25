# User Flows

**Product:** Finance Ledger & Daily Collection Management System  
**Version:** 1.0 (Draft)  
**Last Updated:** 2026-12-24  

Each flow maps directly to functional requirements in [`functional-requirements.md`](./functional-requirements.md) and acceptance tests in [`acceptance-criteria.md`](./acceptance-criteria.md).

---

## Flow 1 — Login & Session Handling (`FR-AUTH-01` – `FR-AUTH-05`)

```mermaid
flowchart TD
    A["Open app URL"] --> B{"Valid session?"}
    B -- "No" --> C["Redirect to /login"]
    C --> D["Enter username/email & password"]
    D --> E["POST /auth/login (FastAPI)"]
    E --> F{"Valid credentials?"}
    F -- "No (401 / 429)" --> G["Show safe error message; clear password field"]
    G --> D
    F -- "Yes" --> H["Server creates session; returns HttpOnly cookie / token"]
    H --> I["Navigate to Dashboard (or intended route)"]
    B -- "Yes" --> I
    I --> J{"API returns 401 later?"}
    J -- "Yes (Expired)" --> K["Show Session Expired notice; redirect to /login"]
    J -- "No" --> L["Continue normally"]
```

**Steps:**
1. Unauthenticated access to any protected page redirects to `/login`.
2. User enters credentials and clicks **Sign In**. Button disables while request is in flight.
3. FastAPI verifies password hash (Argon2id/bcrypt), checks account active status, creates session, and returns secure session response.
4. Invalid credentials return generic `"Invalid username or password"` (no user enumeration). Repeated failures trigger basic rate limiting (`429`).
5. On **Logout**, FastAPI invalidates session server-side, client clears local state/query cache, and user returns to `/login`.

---

## Flow 2 — First Loan (Creates New Borrower Inline) (`FR-LOAN-01` – `FR-LOAN-11`, `FR-KAN-01`)

> There is **NO separate People Management page**. Creating the first loan creates the borrower inline in a single transaction.

```mermaid
flowchart TD
    A["Click '+ New Loan' (Dashboard or All Loans)"] --> B["Open New Loan modal/form"]
    B --> C["Type borrower name using English phonetic or OS Kannada keyboard"]
    C --> D["Offline transliterator suggests Kannada (e.g. 'ramesh' -> 'ರಮೇಶ್')"]
    D --> E{"Existing match selected?"}
    E -- "No (New Borrower)" --> F["Keep new Kannada name + optional Extra Name (e.g. 'ಅಂಗಡಿ ರಮೇಶ್')"]
    F --> G{"Similar name exists?"}
    G -- "Yes" --> H["Show non-blocking hint: 'Did you mean existing borrower?'"]
    H --> I["Confirm creating distinct new borrower"]
    G -- "No" --> J["Enter Loan Date (default IST today), Loan Amount (e.g. ₹50,000), Deduction % (default 10%)"]
    I --> J
    E -- "Yes" --> J
    J --> K["Optional: adjust Deduction ₹/% or Default Daily Installment (e.g. ₹500)"]
    K --> L["Review non-authoritative preview: Target ₹50,000 · Deduction ₹5,000 · Disbursed ₹45,000"]
    L --> M["Click 'Create Loan'"]
    M --> N["FastAPI validates, NFC-normalizes, recomputes authoritative totals"]
    N --> O{"Valid?"}
    O -- "No (422)" --> P["Show field-level errors; preserve form input"]
    O -- "Yes" --> Q["Single DB transaction: insert person (if new) + loan + audit_log"]
    Q --> R["Loan active in All Loans, Dashboard & Daily Collection"]
```

**Steps:**
1. Operator clicks **`+ New Loan`** on Dashboard or All Loans.
2. In the Borrower field, operator types `ramesh` (with built-in phonetic mode active) → inline suggestion `ರಮೇಶ್` appears → operator presses `Space`/`Enter` or clicks it. (Native OS Kannada keyboard works seamlessly too.)
3. Operator optionally fills Extra Name (`ಅಂಗಡಿ ರಮೇಶ್`) to distinguish from any other borrower named `ರಮೇಶ್`.
4. Operator enters **Loan Amount** (`₹50,000`), confirms **Loan Date** (auto-defaults to today in `Asia/Kolkata`), checks **Deduction %** (defaults to `10%` from Settings, editable per loan), and optionally overrides suggested **Daily Installment** (`₹500`). Notice: **no mandatory fixed duration field**.
5. Preview displays: `Repayment Target: ₹50,000 · Deduction: ₹5,000 (10%) · Actual Disbursed: ₹45,000 · Default Daily: ₹500`.
6. Upon clicking **Create Loan**, FastAPI trims & NFC-normalizes Kannada text, ignores client-sent totals, recomputes authoritative figures using exact decimal math, and persists `persons` + `loans` + `audit_logs` atomically.
7. Newly created active loan immediately reflects on Dashboard, All Loans, Ledger, and Daily Collection.

---

## Flow 3 — Repeat Loan via `+` Action on Existing Borrower (`FR-LOAN-08`, `FR-LOAN-09`)

1. Operator navigates to **All Loans** (or opens an existing borrower's **Loan Detail** page).
2. Next to borrower `ರಮೇಶ್ (ಅಂಗಡಿ ರಮೇಶ್)`, operator clicks the **`+`** icon button.
3. The **New Loan** modal opens **pre-bound** to that borrower's immutable internal ID (Kannada name & extra name shown read-only/locked, avoiding duplicate person creation).
4. Operator enters the new loan's amount (e.g., `₹1,00,000`), date, deduction (default `10%`), and optional daily installment (`₹1,000`).
5. FastAPI verifies `person_id` exists, computes authoritative totals, and inserts a **separate independent loan** row linked to `person_id`.
6. Borrower now holds two independent active loans (`₹50,000` and `₹1,00,000`), appearing as **two separate rows** in Daily Collection and All Loans with zero balance mixing.

---

## Flow 4 — Daily Collection with Independent Per-Row Saves & Partial Failure Retry (`FR-COLL-01` – `FR-COLL-15`)

> Core nightly workflow — explicitly implements **auto IST date**, **Paid by default**, **Not Paid toggle only**, **confirm modal**, and **independent per-row persistence (NO batch rollback)**.

```mermaid
sequenceDiagram
    participant Op as Operator (Browser)
    participant API as FastAPI (Render)
    participant DB as Supabase PostgreSQL

    Op->>API: GET /collections/daily (auto IST date)
    API->>DB: Query all ACTIVE loans + existing active entries for today_ist
    DB-->>API: Active loan rows + saved flags
    API-->>Op: Render table rows (prefilled default amounts, status Paid)

    Note over Op: Row 1 (₹500): untouched (Paid ₹500)<br/>Row 2 (₹500): click '+' -> ₹1,000 (Paid)<br/>Row 3 (₹300): type custom ₹700 (Paid)<br/>Row 4 (₹200): toggle Not Paid -> ₹0

    Op->>Op: Click "Submit Daily Collection"
    Op->>Op: Confirmation Modal opens (IST Date, Paid: 3, Not Paid: 1, Total: ₹2,200)
    Op->>Op: Click "Confirm & Save"

    par Independent per-row submissions (with unique idempotency_key per row)
        Op->>API: POST /collections (Row 1, key_1)
        API->>DB: TX1: LOCK loan 1 -> check active/date/overpay -> INSERT + audit
        DB-->>API: Commit OK
        API-->>Op: 201 Saved (Row 1 = Saved)
    and
        Op->>API: POST /collections (Row 2, key_2)
        API->>DB: TX2: LOCK loan 2 -> INSERT ₹1,000 + audit
        DB-->>API: Commit OK
        API-->>Op: 201 Saved (Row 2 = Saved)
    and
        Op->>API: POST /collections (Row 3, key_3)
        API-->>Op: 500 / Network error / 409 Conflict (Row 3 = Failed)
    and
        Op->>API: POST /collections (Row 4, key_4)
        API->>DB: TX4: LOCK loan 4 -> INSERT NOT_PAID ₹0 + audit
        DB-->>API: Commit OK
        API-->>Op: 201 Saved (Row 4 = Saved)
    end

    Note over Op: Rows 1, 2, 4 REMAIN SAVED!<br/>Row 3 stays editable with Retry button.

    Op->>API: Click "Retry" / "Retry Failed Rows" (Row 3, key_3)
    API->>DB: TX3: LOCK loan 3 -> INSERT ₹700 + audit
    DB-->>API: Commit OK
    API-->>Op: 201 Saved (Row 3 = Saved)
```

**Step-by-Step UX Behavior:**
1. Open **Daily Collection**. Header displays current **IST date** (captured automatically from backend).
2. All `ACTIVE` loans appear as **table rows** (one row per loan; completed loans excluded). Unrecorded rows default to `Paid` with prefilled `default_daily_installment`. Previously saved rows show `Already Recorded` (read-only).
3. Adjust only exceptions:
   - Press **`+`** to add one default increment (e.g., `₹500` → `₹1,000`).
   - Type custom amount directly (e.g., `₹700`).
   - Toggle **`Not Paid`** for borrowers who did not pay (amount becomes `₹0`, remaining balance unchanged when saved).
4. Review live draft summary bar (Total Rows, Paid Count, Not Paid Count, Total Collection Amount).
5. Click **`Submit Daily Collection`** → **Confirmation Modal** appears → verify summary → click **`Confirm & Save`**.
6. Each row submits **independently** with its own client-generated `idempotency_key` (persisted per draft row until succeeded or explicitly changed so double-click/refresh cannot duplicate). Note: concurrency from browser can be bounded (e.g., sequential or small pool of 3–5 concurrent requests) to stay gentle on the backend/pooler.
7. Already-committed rows turn **`Saved`** with authoritative updated remaining balance; any failed row turns **`Failed`** with a clear human-readable reason and **`Retry`** button (+ top-level **`Retry Failed Rows`**).
8. Operator clicks **`Retry`** on failed row(s) — saved rows are **never** re-inserted or rolled back.

---

## Flow 5 — Backdated Collection Entry (`FR-BACK-01` – `FR-BACK-05`)

```mermaid
flowchart TD
    A["Open Backdated Entry (from Daily Collection or Loan Detail)"] --> B["Select past business date (collection_date < today_ist)"]
    B --> C["Choose active loan & Paid amount (or Not Paid ₹0) + optional note"]
    C --> D["Click 'Save Backdated Entry'"]
    D --> E["POST /collections with collection_date, entry_source=BACKDATED, idempotency_key"]
    E --> F{"Validation checks"}
    F -- "Future date or < loan_date" --> G["Reject 422 with clear date rule message"]
    F -- "Loan COMPLETED" --> H["Reject 409: Loan already completed"]
    F -- "Active entry already exists for date" --> I["Reject 409: Prompt operator to use Audited Correction"]
    F -- "Exceeds remaining balance" --> J["Reject 422: Overpayment blocked; show exact remaining"]
    F -- "Valid" --> K["DB TX: save collection_date separately from UTC created_at, is_backdated=true, audit_log"]
    K --> L["Shown under past date with 'Backdated' badge + actual entry timestamp"]
```

**Key Distinction:** If today is `23 Dec 2026` and cash was received on `21 Dec 2026`, `collection_date` is stored as `2026-12-21`, `created_at` stores the real UTC timestamp of the `23 Dec 2026` entry, and `is_backdated` is `true`.

---

## Flow 6 — Audited Correction (Supersede Pattern) (`FR-CORR-01` – `FR-CORR-05`)

```mermaid
flowchart TD
    A["Open Loan Detail -> Payment History (or Ledger)"] --> B["Click 'Correct' on mistaken active entry (e.g. ₹5,000 instead of ₹500)"]
    B --> C["Open Audited Correction modal (shows original date, status, amount)"]
    C --> D["Enter corrected status (Paid / Not Paid), corrected amount (₹500), and mandatory Reason"]
    D --> E["Click 'Save Correction'"]
    E --> F["FastAPI TX: SELECT loan FOR UPDATE"]
    F --> G{"Valid? (Loan ACTIVE, reason present, no overpayment)"}
    G -- "No" --> H["Reject 409/422; original entry untouched"]
    G -- "Yes" --> I["Mark original entry is_active=false, superseded_by_id=new_id"]
    I --> J["Insert new active entry (entry_source=CORRECTION, supersedes_entry_id=old_id, same collection_date)"]
    J --> K["Insert audit_logs record (old JSON, new JSON, reason, actor, timestamp)"]
    K --> L["Commit; recalculate loan balance & invalidate UI caches"]
    L --> M["Original entry preserved in audit trail; new entry drives balance & reports"]
```

---

## Flow 7 — Loan Completion & Reconciliation (`FR-COMP-01` – `FR-COMP-06`)

```mermaid
flowchart TD
    A["Open Loan Detail for ACTIVE loan (e.g. Target ₹50,000, Recorded ₹40,000)"] --> B["Click 'Mark Completed & Reconcile'"]
    B --> C["Reconciliation Modal displays:<br/>Target: ₹50,000<br/>Recorded Cash: ₹40,000<br/>Completion Adjustment: ₹10,000<br/>Remaining After Close: ₹0 (100%)"]
    C --> D["Explicit notice: 'No fake daily entries or fake interest will be created.'"]
    D --> E["Enter mandatory Reason + check confirmation box"]
    E --> F["Click 'Confirm Completion'"]
    F --> G["FastAPI TX: SELECT loan FOR UPDATE"]
    G --> H{"Still ACTIVE?"}
    H -- "No (concurrent close)" --> I["Reject 409 Conflict; refresh view"]
    H -- "Yes" --> J["Recompute recorded_collections (₹40,000) & adjustment (₹10,000)"]
    J --> K["Insert completion_adjustments row (₹10,000)"]
    K --> L["Update loan status=COMPLETED + insert loan_status_history + audit_log"]
    L --> M["Commit: Active -1, Completed +1, Active Outstanding -₹50,000"]
    M --> N["Loan removed from Daily Collection; visible in All Loans (Completed), Ledger & Reports"]
```

**Exact-Match Case:** If `Recorded Cash` already equals `Repayment Target` (e.g., ₹50,000 / ₹50,000), the modal clearly shows `Completion Adjustment: ₹0` and still creates a closure record without fabricating any payment entries.

---

## Flow 8 — Reports Filtering & CSV Export (`FR-REP-01` – `FR-REP-04`)

1. Operator opens **Reports** from the 6-item sidebar/nav.
2. Selects a report tab (e.g., **Completion Adjustments / Reconciliation Report** or **Daily Collection Report**).
3. Applies filters (Date range / Month / Borrower Kannada search / Status).
4. FastAPI executes bounded aggregate SQL query and displays crisp tabular preview separating **Recorded Cash** from **Completion Adjustments**.
5. Operator clicks **Export CSV**.
6. FastAPI runs the **exact same filter query**, neutralizes any text field starting with `=`, `+`, `-`, `@`, `\t`, or `\r` (preventing CSV formula injection), prepends UTF-8 BOM (`\uFEFF`) so Kannada script renders properly in Microsoft Excel, and streams the `.csv` download with `Content-Disposition: attachment`.
7. If export fails (e.g., timeout/session expiry), UI displays an error alert instead of downloading a broken/empty file.
