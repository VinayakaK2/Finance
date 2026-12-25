# Data Flow Diagrams — Finance Ledger & Daily Collection Management System

> **Status:** Stage B Design Proposal (Pending Human/Architect Approval)  
> **Companion Docs:** [database-schema.md](../database/database-schema.md), [system-design.md](./system-design.md), [architecture.md](./architecture.md)  
> **Last Updated:** 2026-12-24  

---

## 1. First Loan Creation (Inline Borrower + Loan — No People Management Page)

Creates the borrower (`persons`) and their first loan (`loans`) atomically in **one** transaction, with server-authoritative `Decimal` calculations and Unicode NFC normalization.

```mermaid
sequenceDiagram
    actor Operator
    participant UI as Next.js UI<br/>(New Loan Form + Phonetic Helper)
    participant API as FastAPI<br/>(loans/router + service)
    participant Calc as Calculations Engine<br/>(pure Decimal)
    participant DB as Supabase PostgreSQL 17

    Operator->>UI: Types "ramesh" → selects "ರಮೇಶ್",<br/>extra_name "ಅಂಗಡಿ ರಮೇಶ್",<br/>₹50,000, date 2026-12-24 (IST default)
    Note over UI: Shows non-authoritative preview:<br/>Deduction ₹5,000 · Disbursed ₹45,000<br/>Default Daily ₹500
    Operator->>UI: Clicks "Create Loan"
    UI->>API: POST /api/v1/loans<br/>Header: Idempotency-Key: <uuid><br/>{ new_person: {name_kn, extra_name, search_alias},<br/>loan_amount: "50000.00", loan_date: "2026-12-24" }
    API->>API: Auth + CSRF + Pydantic Decimal validation
    API->>API: NFC normalize Kannada strings + spaces
    API->>Calc: compute_loan_terms(loan_amount, deduction_pct, daily_pct, rounding_mode)
    Calc-->>API: deduction="5000.00", disbursed="45000.00",<br/>target="50000.00", default_daily="500.00"
    API->>DB: BEGIN
    API->>DB: Claim idempotency_keys (INSERT ... ON CONFLICT)
    API->>DB: INSERT INTO persons (...) RETURNING id
    API->>DB: INSERT INTO loans (person_id, ..., status='ACTIVE', version=1) RETURNING id, loan_code
    API->>DB: INSERT INTO loan_status_history (NULL → 'ACTIVE')
    API->>DB: INSERT INTO audit_logs (PERSON_CREATED, LOAN_CREATED)
    API->>DB: UPDATE idempotency_keys SET status='COMPLETED', response=201
    API->>DB: COMMIT
    DB-->>API: Committed rows
    API-->>UI: 201 Created (authoritative loan DTO)
    UI-->>Operator: Shows loan saved; appears in All Loans & Daily Collection
```

> **Repeat Loan (`+` icon on borrower row):** Identical endpoint with `person_id` instead of `new_person`. Inside the transaction, FastAPI locks `persons` with `SELECT id FROM persons WHERE id = :person_id FOR SHARE` to verify existence before inserting the new independent `loans` row.

---

## 2. Independent Per-Row Daily Collection + Partial Failure Retry

Per explicit user requirements, submitting Daily Collection does **NOT** execute an all-or-nothing batch rollback. Each active loan row commits in its **own independent DB transaction**. A failure on one row leaves every other saved row permanently committed.

```mermaid
sequenceDiagram
    actor Operator
    participant UI as Daily Collection UI<br/>(Row Queue, concurrency = 4)
    participant API as FastAPI<br/>POST /api/v1/collections/entries
    participant DB as Supabase PostgreSQL 17

    Operator->>UI: Reviews sheet (25 active loan rows, auto IST date 2026-12-24)<br/>Adjusts Row 2: ₹500 → ₹700 · Toggles Row 5: Not Paid (₹0)
    Operator->>UI: Clicks "Submit Daily Collection"
    UI-->>Operator: Confirmation Modal:<br/>Paid: 24 · Not Paid: 1 · Total: ₹12,200 · Date: 2026-12-24
    Operator->>UI: Clicks "Confirm & Save"
    Note over UI: Generates 1 stable Idempotency-Key UUID per row<br/>+ 1 shared client_submission_id (trace only)

    par Row 1 (Paid ₹500)
        UI->>API: POST /entries (key_1, loan_1, PAID, "500.00")
        API->>DB: TX1: claim key_1 → FOR UPDATE loan_1 → check remaining<br/>→ INSERT entry → INSERT audit → complete key_1 → COMMIT
        DB-->>API: COMMIT OK
        API-->>UI: 201 Created (row_1 = Saved)
    and Row 2 (Custom Paid ₹700)
        UI->>API: POST /entries (key_2, loan_2, PAID, "700.00")
        API->>DB: TX2: independent commit
        DB-->>API: COMMIT OK
        API-->>UI: 201 Created (row_2 = Saved)
    and Row 5 (Not Paid ₹0)
        UI->>API: POST /entries (key_5, loan_5, NOT_PAID, "0.00")
        API->>DB: TX5: independent commit (amount=0 CHECK satisfied)
        DB-->>API: COMMIT OK
        API-->>UI: 201 Created (row_5 = Saved · Not Paid)
    and Row 7 (Transient DB/network error or loan completed elsewhere)
        UI->>API: POST /entries (key_7, loan_7, PAID, "500.00")
        API->>DB: TX7: ERROR (e.g., 500 timeout or 409 LOAN_ALREADY_COMPLETED)
        DB-->>API: ROLLBACK TX7 ONLY
        API-->>UI: 503/500 or 409 (row_7 = Failed)
    end

    Note over UI: Rows 1,2,5... remain SAVED & locked!<br/>Row 7 shows error badge + "Retry" button.
    Operator->>UI: Clicks "Retry Failed (1)"
    UI->>API: POST /entries (SAME key_7, loan_7, PAID, "500.00")
    API->>DB: TX7b: claim/reset failed key_7 → FOR UPDATE loan_7<br/>→ INSERT entry → INSERT audit → complete key_7 → COMMIT
    DB-->>API: COMMIT OK
    API-->>UI: 201 Created (row_7 = Saved)
    Note over UI: Refreshing browser anytime calls GET /collections/daily<br/>and reflects exact DB truth (already-saved rows shown Recorded).
```

---

## 3. Idempotency & Duplicate Retry Protection (Double-Click / Timeout / Concurrent Devices)

Three layers protect every collection row from duplication:
1. **UI layer:** Disables Confirm button on click; reuses per-row `Idempotency-Key`.
2. **Application layer:** `idempotency_keys` table replays identical requests and rejects mutated payloads with the same key.
3. **Database layer:** Partial unique index `uq_collection_entries_active_loan_date (loan_id, collection_date) WHERE is_active = true` + unique `collection_entries.idempotency_key`.

```mermaid
flowchart TD
    Req["POST /api/v1/collections/entries\n(user_id, Idempotency-Key, loan_id, date, payload)"]
    Claim["INSERT INTO idempotency_keys (status='IN_PROGRESS')\nON CONFLICT (user_id, idempotency_key) DO NOTHING"]
    Inserted{"Inserted\nnew row?"}
    CheckExisting["SELECT existing idempotency_keys row"]
    HashMatch{"Same\nrequest_hash?"}
    ConflictHash["409 IDEMPOTENCY_KEY_REUSED\n(No DB mutation)"]
    StatusCheck{"Existing\nstatus?"}
    Replay["Return saved HTTP 201 JSON verbatim\n+ Header: X-Idempotent-Replay: true\n(Zero duplicate insert!)"]
    InProg["409 IDEMPOTENCY_IN_PROGRESS\n(Client retries after backoff)"]
    ResetFail["Reset FAILED row → IN_PROGRESS\n(same transaction retry)"]
    LockLoan["SELECT ... FROM loans WHERE id = :loan_id FOR UPDATE"]
    InsertEntry["INSERT INTO collection_entries (...)"]
    UniqueErr{"Unique violation on\n(loan_id, collection_date)\nWHERE is_active = true?"}
    AlreadyRec["409 ALREADY_RECORDED_FOR_DATE\n+ existing active entry summary\n(UI displays 'Already Recorded')"]
    Commit["Write audit_logs → Mark key COMPLETED → COMMIT → 201"]

    Req --> Claim --> Inserted
    Inserted -->|"Yes"| LockLoan
    Inserted -->|"No"| CheckExisting --> HashMatch
    HashMatch -->|"No"| ConflictHash
    HashMatch -->|"Yes"| StatusCheck
    StatusCheck -->|"COMPLETED"| Replay
    StatusCheck -->|"IN_PROGRESS"| InProg
    StatusCheck -->|"FAILED"| ResetFail --> LockLoan
    LockLoan --> InsertEntry --> UniqueErr
    UniqueErr -->|"Yes (different key / 2nd device)"| AlreadyRec
    UniqueErr -->|"No"| Commit
```

---

## 4. Backdated Collection Entry

Keeps the historical IST payment date (`collection_date`) strictly separate from the actual UTC write timestamp (`created_at`).

```mermaid
sequenceDiagram
    actor Operator
    participant UI as Daily Collection / Backdate Drawer
    participant API as FastAPI
    participant Clock as core/clock.py (IST)
    participant DB as Supabase PostgreSQL 17

    Note over Operator,Clock: Today in IST = 2026-12-24 (e.g., 21:15 IST = 15:45 UTC)
    Operator->>UI: Opens Backdated Entry for Loan #42 (loan_date = 2026-12-01)<br/>Selects collection_date = 2026-12-21, amount = ₹500 (Paid)
    UI->>API: POST /api/v1/collections/entries<br/>Header: Idempotency-Key: <uuid><br/>{ loan_id: 42, collection_date: "2026-12-21", status: "PAID",<br/>amount: "500.00", entry_source: "BACKDATED", reason: "Missed entry from paper book" }
    API->>Clock: today_ist() → 2026-12-24
    API->>DB: BEGIN → Claim idempotency key → SELECT loan #42 FOR UPDATE
    API->>API: Validate: loan.status == 'ACTIVE'<br/>AND 2026-12-01 <= 2026-12-21 < 2026-12-24<br/>AND (max_backdate_days is NULL OR within window)<br/>AND amount <= remaining
    Note over API: Sets is_backdated = true,<br/>collection_date = '2026-12-21' (DATE),<br/>created_at = now() ('2026-12-24T15:45:00Z' UTC)
    API->>DB: INSERT collection_entries<br/>(catches duplicate date via uq_collection_entries_active_loan_date!)
    Note over DB: If 2026-12-21 already has an active NOT_PAID entry,<br/>returns 409 ALREADY_RECORDED_FOR_DATE guiding operator<br/>to use Audited Correction instead!
    API->>DB: INSERT audit_logs (COLLECTION_RECORDED, is_backdated=true, both dates)
    API->>DB: Complete idempotency key → COMMIT
    API-->>UI: 201 Created (with Backdated badge + updated loan balance)
```

---

## 5. Audited Correction (3-Step Supersede Pattern — Zero History Deletion)

Corrects an active entry (e.g., typo ₹5,000 → ₹500, or changing `NOT_PAID` on 21 Dec → `PAID` ₹500) **without** deleting or overwriting historical data and **without** violating `uq_collection_entries_active_loan_date` or immediate `CHECK` constraints.

```mermaid
sequenceDiagram
    actor User as Owner / Authorized Operator
    participant UI as Loan Detail<br/>(Correction Modal)
    participant API as FastAPI<br/>POST /collections/entries/{old_id}/correct
    participant DB as Supabase PostgreSQL 17

    User->>UI: Clicks "Correct" on entry #105 (2026-12-21, PAID ₹5,000)<br/>Enters new amount ₹500 + mandatory reason "Zero typo"
    UI->>API: POST /api/v1/collections/entries/105/correct<br/>Header: Idempotency-Key: <uuid><br/>{ status: "PAID", amount: "500.00", reason: "Zero typo" }
    API->>DB: BEGIN → Claim idempotency key
    API->>DB: SELECT loan FOR UPDATE (lock parent loan first — deadlock order!)
    API->>DB: SELECT entry #105 FOR UPDATE (assert is_active = true)
    API->>API: Validate loan.status == 'ACTIVE'<br/>(unless reopen policy); recompute post-correction<br/>recorded_collected <= repayment_target
    Note over API,DB: Exact 3-step supersede satisfies all immediate CHECK & partial UNIQUE indexes:
    API->>DB: Step 1: INSERT new entry #118<br/>(entry_source='CORRECTION', supersedes_entry_id=105,<br/>is_active=false, amount='500.00', same collection_date='2026-12-21',<br/>preserves default_amount_snapshot & is_backdated)
    API->>DB: Step 2: UPDATE entry #105<br/>SET is_active=false, superseded_by_id=118<br/>WHERE id=105 AND is_active=true (assert rowcount=1)
    API->>DB: Step 3: UPDATE entry #118<br/>SET is_active=true WHERE id=118
    API->>DB: INSERT audit_logs (COLLECTION_CORRECTED,<br/>old_values={id:105, amount:"5000.00"},<br/>new_values={id:118, amount:"500.00"}, reason="Zero typo")
    API->>DB: Complete idempotency key → COMMIT
    API-->>UI: 200 OK (new active entry + updated balance + superseded trail preserved)
    UI-->>User: Active balance reflects ₹500; History shows #105 "Superseded by #118"
```

---

## 6. Loan Completion & Reconciliation (No Fake Daily Entries or Fake Interest)

Example: Loan target = ₹50,000, active recorded daily entries sum to ₹40,000, borrower has paid the full ₹50,000 in reality (₹10,000 unrecorded).

```mermaid
sequenceDiagram
    actor User as Owner / Authorized User
    participant UI as Loan Detail<br/>(Mark Completed Modal)
    participant API as FastAPI<br/>/loans/{id}/completion-preview & /complete
    participant DB as Supabase PostgreSQL 17

    User->>UI: Clicks "Mark Completed"
    UI->>API: GET /api/v1/loans/42/completion-preview
    API->>DB: Read loan #42 + SUM(active PAID entries)
    API-->>UI: { repayment_target: "50000.00", recorded_collected: "40000.00",<br/>proposed_adjustment: "10000.00", loan_version: 18 }
    UI-->>User: Displays reconciliation breakdown:<br/>Target ₹50,000 · Recorded ₹40,000 · Adjustment ₹10,000<br/>"No fake daily entries or interest will be created."<br/>Requires reason + explicit confirmation checkbox!

    User->>UI: Checks confirmation box, enters reason<br/>"Full ₹50,000 confirmed received by father", clicks Confirm
    UI->>API: POST /api/v1/loans/42/complete<br/>Header: Idempotency-Key: <uuid><br/>{ expected_version: 18, expected_recorded_collected: "40000.00",<br/>closure_date: "2026-12-24", reason: "...", confirmed_full_repayment: true }
    API->>DB: BEGIN → Claim idempotency key
    API->>DB: SELECT * FROM loans WHERE id = 42 FOR UPDATE
    API->>API: Verify status == 'ACTIVE'<br/>Verify version == 18 (else 409 VERSION_CONFLICT)<br/>Recompute recorded_collected fresh inside lock!
    API->>API: Verify fresh recorded_collected == "40000.00"<br/>(else 409 STALE_RECONCILIATION_SNAPSHOT — protects against concurrent collection!)
    API->>API: adjustment = 50000.00 - 40000.00 = 10000.00 (>= 0)
    API->>DB: INSERT INTO completion_adjustments<br/>(loan_id=42, repayment_target_snapshot="50000.00",<br/>recorded_collected_snapshot="40000.00", adjustment_amount="10000.00",<br/>is_active=true, confirmed_by, confirmed_at)
    Note over DB: ZERO rows inserted into collection_entries!
    API->>DB: UPDATE loans SET status='COMPLETED', completed_at=now(),<br/>completed_by=:uid, version=19 WHERE id=42
    API->>DB: INSERT INTO loan_status_history (ACTIVE → COMPLETED, metadata)
    API->>DB: INSERT INTO audit_logs (LOAN_COMPLETED)
    API->>DB: Complete idempotency key → COMMIT
    API-->>UI: 200 OK (recorded="40000.00", adjustment="10000.00",<br/>accounted_settled="50000.00", remaining="0.00", pct="100.00", status="COMPLETED")
    UI-->>User: Loan removed from Daily Collection;<br/>Dashboard: Recorded ₹40k · Adjustment ₹10k · Settled ₹50k · Outstanding -₹50k
```

> **Exact ₹50,000 / ₹50,000 completion:** Identical flow with `adjustment_amount = "0.00"`, creating a uniform closure snapshot record while `Reconciliation Report` highlights rows where `adjustment_amount > 0`.

---

## 7. Dashboard Aggregation Query (Single SQL — Zero N+1, Zero Double-Counting)

```mermaid
flowchart LR
    Req["GET /api/v1/dashboard/summary"]
    API["FastAPI reports/repository.py"]

    subgraph SQL["Single PostgreSQL Round-Trip (CTEs prevent JOIN fan-out!)"]
        E["CTE 1: entry_totals\nSELECT loan_id, SUM(amount)\nFROM collection_entries\nWHERE is_active = true AND status = 'PAID'\nGROUP BY loan_id\n(Uses covering partial index — Index-Only Scan!)"]
        A["CTE 2: adj_totals\nSELECT loan_id, adjustment_amount\nFROM completion_adjustments\nWHERE is_active = true\n(Max 1 row per loan via partial unique index!)"]
        L["Main Query: loans l\nLEFT JOIN entry_totals e ON e.loan_id = l.id\nLEFT JOIN adj_totals a ON a.loan_id = l.id\n(1 row per loan guaranteed → ZERO duplication!)"]
        E --> L
        A --> L
    end

    Out["JSON Response (fixed 2-decimal strings)\n• total_loan_amount\n• total_disbursed\n• total_recorded_collections (actual cash only!)\n• total_completion_adjustments (separate!)\n• total_accounted_settled (recorded + adj)\n• active_outstanding (ACTIVE loans only)\n• active_loan_count / completed_loan_count\n• NO Today's Collection · NO chart series!"]

    Req --> API --> SQL --> Out
```

**Why CTE Pre-Aggregation Matters:**
- **Without CTEs (buggy join):** `FROM loans JOIN collection_entries JOIN completion_adjustments` multiplies each loan row by its `N` daily entries (e.g., 50 entries turns a ₹50,000 loan into ₹25,00,000 in `SUM(loan_amount)`!).
- **With CTEs:** Both `entry_totals` and `adj_totals` have **at most 1 row per `loan_id`**, so the final join preserves exactly 1 row per loan — **single round-trip, zero N+1, zero double-counting**, and guaranteed invariant:
  `total_recorded_collections + total_completion_adjustments + active_outstanding == total_repayment_target`.
