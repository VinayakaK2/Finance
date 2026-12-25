# Database Schema Design — Finance Ledger & Daily Collection Management System

> **Status:** Stage B Design Proposal (Pending Human/Architect Approval — **NO migrations applied to Supabase yet**)  
> **Target Database:** Supabase PostgreSQL `17.12` (Project ref: `dudvuoinkdyetcipwknf`, region: `eu-west-1`, `public` schema currently empty, 0 migrations)  
> **ORM / Migrations:** SQLAlchemy 2.x + Alembic (`psycopg` v3 driver)  
> **Last Updated:** 2026-12-24  

---

## 1. Core Architectural & Schema Decisions

### 1.1 Access Topology
- **Next.js (Vercel) → FastAPI (Render) → Supabase PostgreSQL.**
- The browser **NEVER** connects directly to PostgreSQL or the Supabase PostgREST Data API (`anon` / `authenticated` keys are never exposed to the frontend).
- FastAPI is the single authoritative gateway for all reads, writes, calculations, and audit logging.

### 1.2 Canonical Money Representation — Decision: `NUMERIC(14,2)` (INR Rupees)

| Criterion | `NUMERIC(14,2)` INR Rupees (**CHOSEN**) | `BIGINT` Paise (`100` = ₹1.00) |
|---|---|---|
| **Exactness** | Arbitrary-precision base-10 decimal; zero floating-point error (`0.10 + 0.20 = 0.30` exact) | Exact integer; zero floating-point error |
| **Skill & Repo Alignment** | Recommended by `supabase-postgres-best-practices` (`schema-data-types.md`: *"Money: use numeric, not float"*) and matches requirements export | Requires documenting 100× scaling convention everywhere |
| **Human Readability** | `50000.00` = ₹50,000 in `psql`, Supabase Studio, `pg_dump`, audit JSON, and SQL reports (eliminates 100× misread errors) | `5000000` is easy to misread during manual audits or emergency SQL recovery |
| **Range** | Up to `999,999,999,999.99` (≈ ₹1 lakh crore / ₹1 trillion INR) | Up to `92,233,720,368,547,758.07` (JS `MAX_SAFE_INTEGER` ≈ ₹9,007 crore) |
| **Python Mapping** | Maps 1:1 to `decimal.Decimal` via SQLAlchemy `Numeric(14, 2, asdecimal=True)` and `psycopg` v3 | Requires `/ 100` and `* 100` helpers at every serialization/display boundary |
| **API JSON Contract** | Fixed 2-decimal **string** (`"50000.00"`), NEVER JSON float/number | Integer (risks confusion with rupees) or string |
| **Sub-rupee / Paise Future-Proofing** | Natively supports paise (`0.01`) with zero schema migration if rules ever require fractional rupees | Also supports paise |
| **Storage / Speed Overhead** | ~8–12 bytes/value; negligible at expected lending book scale (thousands–low millions of rows) | 8 bytes fixed |

**Mandatory Money Rules Across All Layers:**
1. **PostgreSQL:** `NUMERIC(14,2)` with `CHECK (col = round(col, 2))` on monetary columns. Never `REAL`, `DOUBLE PRECISION`, or `MONEY` (PostgreSQL `MONEY` depends on `lc_monetary` locale and is discouraged).
2. **Python / FastAPI:** `decimal.Decimal` strictly, quantized to `Decimal("0.01")` using `ROUND_HALF_UP` (matching `business_settings.rounding_mode`). Reject raw JSON floats in strict Pydantic request parsing (`Decimal(str(v))` prohibited on unvalidated floats — require string or integer inputs, or validate `not isinstance(v, float)`).
3. **JSON API:** Always serialize monetary values as 2-decimal strings (e.g., `"50000.00"`, `"45000.00"`, `"500.00"`).
4. **Frontend (TypeScript):** Never run authoritative financial math in JS `number`. Parse string values only for display formatting (`Intl.NumberFormat('en-IN')`, e.g., `₹1,00,000` / `₹500`) or lightweight live UI preview clearly labeled as preview (server recalculates authoritatively on save).

### 1.3 Primary Key Strategy — `BIGINT GENERATED ALWAYS AS IDENTITY`
- Following `supabase-postgres-best-practices` (`schema-primary-keys.md`), all internal table PKs use **`BIGINT GENERATED ALWAYS AS IDENTITY`**:
  - 8 bytes (half the size of UUID, smaller FK columns and B-tree indexes).
  - Sequential inserts → optimal B-tree index locality, zero random UUIDv4 page fragmentation.
  - Native SQL standard on PostgreSQL 17.12 (no `pg_uuidv7` extension required; native `uuidv7()` arrived in PG 18).
- Non-guessable opaque identifiers are used strictly where appropriate:
  - `sessions.token_hash` (SHA-256 hex of a 256-bit CSPRNG token).
  - `idempotency_keys.idempotency_key` (client-generated UUID v4/v7 string).
  - `collection_entries.client_submission_id` (optional UUID correlating rows from one UI submit click).
  - `loans.loan_code` (human-readable unique code, e.g., `LN-000123`, for quick cross-reference alongside Kannada borrower names).

### 1.4 Identifier & Timezone Conventions
- All table, column, index, and constraint names are unquoted lowercase `snake_case` (`schema-lowercase-identifiers.md`).
- Business dates (loan start date, collection payment date, loan closure date): **`DATE`**, representing an **`Asia/Kolkata` (IST)** calendar date.
- System audit timestamps (row creation, update, login, closure confirmation, reversal): **`TIMESTAMPTZ`**, stored in **UTC** (`DEFAULT now()`).
- **`collection_entries.collection_date` (`DATE`) is strictly separate from `collection_entries.created_at` (`TIMESTAMPTZ`).** Backdated entries set `collection_date` to the historical IST date while `created_at` always reflects the true UTC write time.

### 1.5 No People Management Page, Still Normalized Relational Identity
- Even though the UI has **no separate People Management page** (person creation is inline in New Loan, and `+` next to a borrower creates a repeat loan), `persons` and `loans` remain separate tables (`persons` 1 : N `loans`).
- Borrower name (`name_kn`) is **never** a unique key or natural PK: two distinct people may share the identical Kannada name (`ರಮೇಶ್`).

### 1.6 Dynamic Duration (Never Static)
- `loans.expected_duration_days` is **nullable and purely informational**.
- Outstanding balance, collected totals, completion percentage, and loan status are **never** calculated from duration or elapsed calendar days — only from actual active `collection_entries` and active `completion_adjustments`.

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    users ||--o{ sessions : "has"
    users ||--o{ persons : "creates"
    users ||--o{ loans : "creates_or_completes"
    users ||--o{ collection_entries : "records"
    users ||--o{ completion_adjustments : "confirms_or_reverses"
    users ||--o{ loan_status_history : "changes"
    users ||--o{ audit_logs : "performs"
    users ||--o{ idempotency_keys : "owns"
    users ||--o{ business_settings : "updates"

    persons ||--o{ loans : "holds_many_independent"

    loans ||--o{ collection_entries : "receives"
    loans ||--o{ completion_adjustments : "reconciled_by_max_1_active"
    loans ||--o{ loan_status_history : "tracks_status"

    collection_entries ||--o| collection_entries : "supersedes_chain"

    users {
        bigint id PK
        text username UK
        text email UK
        text password_hash
        text display_name
        text role "OWNER | OPERATOR"
        text preferred_language "kn | en"
        boolean is_active
        boolean must_change_password
        integer failed_login_attempts
        timestamptz locked_until
        timestamptz last_login_at
        timestamptz created_at
        timestamptz updated_at
    }

    sessions {
        bigint id PK
        bigint user_id FK
        text token_hash UK
        timestamptz created_at
        timestamptz last_seen_at
        timestamptz idle_expires_at
        timestamptz expires_at
        timestamptz revoked_at
        inet ip_address
        text user_agent
    }

    business_settings {
        smallint id PK "singleton CHECK id=1"
        text business_name
        numeric default_deduction_pct
        numeric default_daily_pct
        text timezone "Asia/Kolkata"
        text currency_code "INR"
        text rounding_mode "ROUND_HALF_UP"
        numeric installment_rounding_step
        boolean allow_overpayment_override
        boolean allow_reopen_completed_loan
        text default_kannada_input_mode "PHONETIC | NATIVE"
        integer max_backdate_days "nullable"
        integer version
        bigint updated_by FK
        timestamptz updated_at
    }

    persons {
        bigint id PK
        text name_kn "NOT UNIQUE - duplicates allowed"
        text extra_name "nullable"
        text search_alias "nullable romanized hint"
        text search_text "GENERATED STORED NFC lower"
        text notes "nullable"
        integer version
        bigint created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    loans {
        bigint id PK
        text loan_code UK "LN-000001"
        bigint person_id FK
        date loan_date "IST business date"
        numeric loan_amount
        numeric deduction_pct
        numeric deduction_amount
        numeric disbursed_amount
        numeric repayment_target
        numeric default_daily_amount
        integer expected_duration_days "nullable informational"
        text status "ACTIVE | COMPLETED"
        timestamptz completed_at "nullable"
        bigint completed_by FK "nullable"
        text notes "nullable"
        integer version
        bigint created_by FK
        bigint updated_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    collection_entries {
        bigint id PK
        bigint loan_id FK
        date collection_date "IST business date"
        text status "PAID | NOT_PAID"
        numeric amount "0 if NOT_PAID, >0 if PAID"
        numeric default_amount_snapshot
        text entry_source "DAILY | BACKDATED | CORRECTION"
        boolean is_backdated
        text reason "required for CORRECTION"
        uuid client_submission_id "nullable trace only"
        text idempotency_key UK
        bigint supersedes_entry_id FK "nullable UK"
        bigint superseded_by_id FK "nullable UK"
        boolean is_active "partial UK on loan_id+date"
        bigint created_by FK
        timestamptz created_at "UTC actual write time"
    }

    completion_adjustments {
        bigint id PK
        bigint loan_id FK "partial UK where is_active"
        date closure_date "IST business date"
        numeric repayment_target_snapshot
        numeric recorded_collected_snapshot
        numeric adjustment_amount ">= 0"
        text reason
        boolean is_active
        bigint confirmed_by FK
        timestamptz confirmed_at
        bigint reversed_by FK "nullable"
        timestamptz reversed_at "nullable"
        text reversal_reason "nullable"
    }

    loan_status_history {
        bigint id PK
        bigint loan_id FK
        text from_status "nullable | ACTIVE | COMPLETED"
        text to_status "ACTIVE | COMPLETED"
        text reason "nullable"
        jsonb metadata
        bigint changed_by FK
        timestamptz changed_at
    }

    audit_logs {
        bigint id PK
        text entity_type
        bigint entity_id "nullable"
        text action
        bigint actor_user_id FK "nullable"
        text request_id "nullable"
        inet ip_address "nullable"
        text user_agent "nullable"
        jsonb old_values "nullable"
        jsonb new_values "nullable"
        text reason "nullable"
        timestamptz created_at
    }

    idempotency_keys {
        bigint id PK
        bigint user_id FK
        text idempotency_key "UK with user_id"
        text method
        text endpoint
        text request_hash
        text status "IN_PROGRESS | COMPLETED | FAILED"
        integer response_status_code "nullable"
        jsonb response_body "nullable"
        text resource_type "nullable"
        bigint resource_id "nullable"
        timestamptz created_at
        timestamptz expires_at
    }
```

---

## 3. Table-by-Table Specification

> All financial and audit foreign keys use **`ON DELETE RESTRICT`**. Silent cascading deletes are strictly prohibited on financial records (`persons`, `loans`, `collection_entries`, `completion_adjustments`, `loan_status_history`, `audit_logs`). Users are deactivated (`is_active = false`), never deleted.

### 3.1 `users`
Application accounts (e.g., Owner/Father and Operator/Son). Separate from Supabase Auth.

| Column | Type | Null | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `BIGINT` | NO | `GENERATED ALWAYS AS IDENTITY` | PK (`pk_users`) |
| `username` | `TEXT` | NO | — | `CHECK (length(btrim(username)) >= 3 AND username = lower(btrim(username)))`; unique index (`uq_users_username`) |
| `email` | `TEXT` | YES | `NULL` | Optional; if set, lowercase trimmed; partial unique index (`uq_users_email`) `WHERE email IS NOT NULL` |
| `password_hash` | `TEXT` | NO | — | Argon2id PHC string (never plaintext, never returned in API/logs) |
| `display_name` | `TEXT` | NO | — | `CHECK (length(btrim(display_name)) >= 1)` |
| `role` | `TEXT` | NO | — | `CHECK (role IN ('OWNER', 'OPERATOR'))` |
| `preferred_language` | `TEXT` | NO | `'kn'` | `CHECK (preferred_language IN ('kn', 'en'))` |
| `is_active` | `BOOLEAN` | NO | `true` | Disabled users cannot log in and active sessions are revoked |
| `must_change_password` | `BOOLEAN` | NO | `false` | Forces password change on first login after admin creation/reset |
| `failed_login_attempts` | `INTEGER` | NO | `0` | `CHECK (failed_login_attempts >= 0)` |
| `locked_until` | `TIMESTAMPTZ` | YES | `NULL` | Temporary brute-force lockout window |
| `last_login_at` | `TIMESTAMPTZ` | YES | `NULL` | Updated on successful login |
| `created_at` | `TIMESTAMPTZ` | NO | `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | NO | `now()` | UTC (updated by trigger or ORM `onupdate`) |

### 3.2 `sessions`
Server-side opaque session records for DB-backed HttpOnly cookie auth (Option A).

| Column | Type | Null | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `BIGINT` | NO | `GENERATED ALWAYS AS IDENTITY` | PK (`pk_sessions`) |
| `user_id` | `BIGINT` | NO | — | FK → `users(id) ON DELETE RESTRICT` |
| `token_hash` | `TEXT` | NO | — | SHA-256 hex (64 chars) of 32-byte CSPRNG cookie value; `CHECK (length(token_hash) = 64)`; unique (`uq_sessions_token_hash`) |
| `created_at` | `TIMESTAMPTZ` | NO | `now()` | UTC |
| `last_seen_at` | `TIMESTAMPTZ` | NO | `now()` | Throttled update (e.g., max once per 5 min) to limit write amplification |
| `idle_expires_at` | `TIMESTAMPTZ` | NO | — | Sliding idle timeout (e.g., +24h) |
| `expires_at` | `TIMESTAMPTZ` | NO | — | Absolute session cap (e.g., +14d); `CHECK (expires_at > created_at)` |
| `revoked_at` | `TIMESTAMPTZ` | YES | `NULL` | Set on logout, password change, or user deactivation |
| `ip_address` | `INET` | YES | `NULL` | Client IP from trusted proxy headers |
| `user_agent` | `TEXT` | YES | `NULL` | Truncated to 512 chars in app layer |

### 3.3 `business_settings`
Singleton business rules table (no hardcoded deduction or rounding rules in application code).

| Column | Type | Null | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `SMALLINT` | NO | `1` | PK (`pk_business_settings`), `CHECK (id = 1)` (enforces singleton row) |
| `business_name` | `TEXT` | NO | `'Finance Ledger'` | `CHECK (length(btrim(business_name)) >= 1)` |
| `default_deduction_pct` | `NUMERIC(5,2)` | NO | `10.00` | `CHECK (default_deduction_pct >= 0 AND default_deduction_pct < 100)` |
| `default_daily_pct` | `NUMERIC(5,2)` | NO | `1.00` | `CHECK (default_daily_pct > 0 AND default_daily_pct <= 100)` (1.00% of ₹50,000 = ₹500) |
| `timezone` | `TEXT` | NO | `'Asia/Kolkata'` | `CHECK (timezone = 'Asia/Kolkata')` (locked for MVP; expandable later) |
| `currency_code` | `TEXT` | NO | `'INR'` | `CHECK (currency_code = 'INR')` |
| `rounding_mode` | `TEXT` | NO | `'ROUND_HALF_UP'` | `CHECK (rounding_mode IN ('ROUND_HALF_UP', 'ROUND_DOWN', 'ROUND_HALF_EVEN'))` |
| `installment_rounding_step` | `NUMERIC(14,2)` | NO | `1.00` | Provisional default (₹1); `CHECK (installment_rounding_step > 0 AND installment_rounding_step = round(installment_rounding_step, 2))` |
| `allow_overpayment_override` | `BOOLEAN` | NO | `false` | Provisional default (strict reject until owner approves policy) |
| `allow_reopen_completed_loan` | `BOOLEAN` | NO | `false` | Provisional default (owner-only reopen disabled until approved) |
| `default_kannada_input_mode` | `TEXT` | NO | `'PHONETIC'` | `CHECK (default_kannada_input_mode IN ('PHONETIC', 'NATIVE'))` |
| `max_backdate_days` | `INTEGER` | YES | `NULL` | `NULL` = allow backdating any date `>= loan_date` and `< today_ist`; `CHECK (max_backdate_days IS NULL OR max_backdate_days > 0)` |
| `version` | `INTEGER` | NO | `1` | Optimistic lock counter (`CHECK (version >= 1)`) |
| `updated_by` | `BIGINT` | YES | `NULL` | FK → `users(id) ON DELETE RESTRICT` |
| `updated_at` | `TIMESTAMPTZ` | NO | `now()` | UTC |

### 3.4 `persons`
Borrower identity table. Created inline during New Loan creation (or reused via `+` repeat loan action). **Duplicate Kannada names are intentionally permitted.**

| Column | Type | Null | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `BIGINT` | NO | `GENERATED ALWAYS AS IDENTITY` | PK (`pk_persons`) — canonical identity, never name |
| `name_kn` | `TEXT` | NO | — | Unicode NFC-normalized Kannada name; `CHECK (length(btrim(name_kn)) >= 1)` — **NO UNIQUE constraint** |
| `extra_name` | `TEXT` | YES | `NULL` | Optional identifier (e.g., `ಅಂಗಡಿ ರಮೇಶ್` / shop / village); NFC-normalized; `CHECK (extra_name IS NULL OR length(btrim(extra_name)) >= 1)` |
| `search_alias` | `TEXT` | YES | `NULL` | Optional romanized/phonetic search hint (e.g., `ramesh angadi`) saved from transliteration helper or manual entry to speed English keyboard lookup |
| `search_text` | `TEXT` | NO | `GENERATED ALWAYS AS (...) STORED` | `lower(name_kn || ' ' || coalesce(extra_name, '') || ' ' || coalesce(search_alias, ''))` — immutable expression for fast substring/trigram search |
| `notes` | `TEXT` | YES | `NULL` | Optional informal notes (never identity) |
| `version` | `INTEGER` | NO | `1` | Optimistic lock counter (`CHECK (version >= 1)`) |
| `created_by` | `BIGINT` | NO | — | FK → `users(id) ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | NO | `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | NO | `now()` | UTC |

> **Why `search_text` works cleanly:** `lower()` on `text` is immutable in PostgreSQL when used strictly with standard case folding. Before creating the generated column in Alembic, verify the target database locale; if `lower()` triggers immutability errors on non-C locales, store `search_text` via a lightweight `BEFORE INSERT OR UPDATE` trigger normalized in Python (`unicodedata.normalize("NFC", ...)`).

### 3.5 `loans`
One row per independent loan. Multiple active or completed loans per `person_id` are fully independent.

| Column | Type | Null | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `BIGINT` | NO | `GENERATED ALWAYS AS IDENTITY` | PK (`pk_loans`) |
| `loan_code` | `TEXT` | NO | `'LN-' || lpad(id::text, 6, '0')` *or sequence* | Note: PostgreSQL forbids referencing an IDENTITY column inside another column's `DEFAULT`. Use a dedicated sequence `loans_code_seq` OR generated stored column `'LN-' || lpad(id::text, 6, '0')` (`STORED`)! **Recommended:** `GENERATED ALWAYS AS ('LN-' || lpad(id::text, 6, '0')) STORED` + unique index (`uq_loans_loan_code`) |
| `person_id` | `BIGINT` | NO | — | FK → `persons(id) ON DELETE RESTRICT` |
| `loan_date` | `DATE` | NO | — | IST business date when loan was issued |
| `loan_amount` | `NUMERIC(14,2)` | NO | — | Principal face value (e.g., `50000.00`); `CHECK (loan_amount > 0 AND loan_amount = round(loan_amount, 2))` |
| `deduction_pct` | `NUMERIC(5,2)` | NO | — | Snapshot of applied deduction % (e.g., `10.00`); `CHECK (deduction_pct >= 0 AND deduction_pct < 100)` |
| `deduction_amount` | `NUMERIC(14,2)` | NO | — | Upfront deduction (e.g., `5000.00`); `CHECK (deduction_amount >= 0 AND deduction_amount < loan_amount AND deduction_amount = round(deduction_amount, 2))` |
| `disbursed_amount` | `NUMERIC(14,2)` | NO | — | Cash actually handed over (e.g., `45000.00`); `CHECK (disbursed_amount = loan_amount - deduction_amount AND disbursed_amount > 0)` |
| `repayment_target` | `NUMERIC(14,2)` | NO | — | Total repayment expected (typically `= loan_amount`, e.g., `50000.00`); `CHECK (repayment_target > 0 AND repayment_target = round(repayment_target, 2))` |
| `default_daily_amount` | `NUMERIC(14,2)` | NO | — | Prefilled daily collection default (e.g., `500.00`); `CHECK (default_daily_amount > 0 AND default_daily_amount <= repayment_target AND default_daily_amount = round(default_daily_amount, 2))` |
| `expected_duration_days` | `INTEGER` | YES | `NULL` | Informational only (e.g., `90` / `100` / `NULL`). **Never used in balance, status, or completion math.** `CHECK (expected_duration_days IS NULL OR expected_duration_days > 0)` |
| `status` | `TEXT` | NO | `'ACTIVE'` | `CHECK (status IN ('ACTIVE', 'COMPLETED'))` |
| `completed_at` | `TIMESTAMPTZ` | YES | `NULL` | UTC timestamp of active completion |
| `completed_by` | `BIGINT` | YES | `NULL` | FK → `users(id) ON DELETE RESTRICT` |
| `notes` | `TEXT` | YES | `NULL` | Optional loan notes |
| `version` | `INTEGER` | NO | `1` | Optimistic lock counter incremented on loan edits, completion, or reopen (`CHECK (version >= 1)`) |
| `created_by` | `BIGINT` | NO | — | FK → `users(id) ON DELETE RESTRICT` |
| `updated_by` | `BIGINT` | NO | — | FK → `users(id) ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | NO | `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | NO | `now()` | UTC |

**Cross-Column Table CHECK Constraints on `loans`:**
- `ck_loans_disbursed_math`: `CHECK (disbursed_amount = loan_amount - deduction_amount)`
- `ck_loans_completion_state`: `CHECK ((status = 'ACTIVE' AND completed_at IS NULL AND completed_by IS NULL) OR (status = 'COMPLETED' AND completed_at IS NOT NULL AND completed_by IS NOT NULL))`

> **Note on `repayment_target` vs `loan_amount`:** In the business's standard upfront-deduction lending model, `repayment_target = loan_amount` (₹50,000 borrowed, ₹5,000 deducted, ₹45,000 disbursed, ₹50,000 repaid). Storing `repayment_target` explicitly keeps historical loans accurate if business policy ever varies.

### 3.6 `collection_entries`
Immutable append-and-supersede ledger of daily, backdated, and corrected collection records. **Rows are never deleted or overwritten in place** (only `is_active` and `superseded_by_id` are updated when superseded by a newer audited correction entry).

| Column | Type | Null | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `BIGINT` | NO | `GENERATED ALWAYS AS IDENTITY` | PK (`pk_collection_entries`) |
| `loan_id` | `BIGINT` | NO | — | FK → `loans(id) ON DELETE RESTRICT` |
| `collection_date` | `DATE` | NO | — | **IST business date** of collection (strictly separate from `created_at`) |
| `status` | `TEXT` | NO | — | `CHECK (status IN ('PAID', 'NOT_PAID'))` |
| `amount` | `NUMERIC(14,2)` | NO | — | `CHECK (((status = 'NOT_PAID' AND amount = 0) OR (status = 'PAID' AND amount > 0)) AND amount = round(amount, 2))` |
| `default_amount_snapshot` | `NUMERIC(14,2)` | NO | — | Loan's `default_daily_amount` captured at entry time; `CHECK (default_amount_snapshot > 0 AND default_amount_snapshot = round(default_amount_snapshot, 2))` |
| `entry_source` | `TEXT` | NO | — | `CHECK (entry_source IN ('DAILY', 'BACKDATED', 'CORRECTION'))` |
| `is_backdated` | `BOOLEAN` | NO | `false` | `true` when `collection_date < (created_at AT TIME ZONE 'Asia/Kolkata')::date` |
| `reason` | `TEXT` | YES | `NULL` | Mandatory for corrections; optional note for daily/backdated |
| `client_submission_id` | `UUID` | YES | `NULL` | Optional client UUID tying independent per-row requests from one submit dialog (traceability only — **NOT** an atomic batch!) |
| `idempotency_key` | `TEXT` | NO | — | Stable per-row key preventing duplicates on double-click/network retry; unique index (`uq_collection_entries_idempotency_key`) |
| `supersedes_entry_id` | `BIGINT` | YES | `NULL` | FK → `collection_entries(id) ON DELETE RESTRICT`; unique partial index when `NOT NULL` |
| `superseded_by_id` | `BIGINT` | YES | `NULL` | FK → `collection_entries(id) ON DELETE RESTRICT`; unique partial index when `NOT NULL` |
| `is_active` | `BOOLEAN` | NO | `true` | Only `is_active = true` rows count toward balances, reports, and uniqueness per `(loan_id, collection_date)` |
| `created_by` | `BIGINT` | NO | — | FK → `users(id) ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | NO | `now()` | **UTC actual write timestamp** |

**Critical Constraints & Partial Unique Indexes on `collection_entries`:**
1. **One active entry per loan per IST date:**
   ```sql
   CREATE UNIQUE INDEX uq_collection_entries_active_loan_date
       ON public.collection_entries (loan_id, collection_date)
       WHERE is_active = true;
   ```
   - Prevents duplicate daily entries (normal retries, double-clicks, concurrent devices).
   - Allows legitimate audited **corrections** to supersede an entry without deleting history!
2. **No branching supersede chains:**
   ```sql
   CREATE UNIQUE INDEX uq_collection_entries_supersedes
       ON public.collection_entries (supersedes_entry_id)
       WHERE supersedes_entry_id IS NOT NULL;

   CREATE UNIQUE INDEX uq_collection_entries_superseded_by
       ON public.collection_entries (superseded_by_id)
       WHERE superseded_by_id IS NOT NULL;
   ```
3. **Key CHECK constraints:**
   - `ck_collection_entries_amount_status`: `((status = 'NOT_PAID' AND amount = 0) OR (status = 'PAID' AND amount > 0))`
   - `ck_collection_entries_correction_fields`: `(entry_source <> 'CORRECTION') OR (supersedes_entry_id IS NOT NULL AND reason IS NOT NULL AND length(btrim(reason)) >= 3)`
   - `ck_collection_entries_backdated_source`: `(entry_source <> 'BACKDATED') OR (is_backdated = true)`
   - `ck_collection_entries_no_self_supersede`: `(supersedes_entry_id IS DISTINCT FROM id AND superseded_by_id IS DISTINCT FROM id)`
   - `ck_collection_entries_active_not_superseded`: `(is_active = false OR superseded_by_id IS NULL)`

**3-Step Safe Supersede Order (satisfies ALL immediate constraints without deferred triggers):**
Within a single transaction after locking `loans` row (`SELECT ... FROM loans WHERE id = :loan_id FOR UPDATE`) and verifying the target row is currently `is_active = true`:
```sql
-- Step 1: Insert replacement entry temporarily inactive (does not collide with active unique index)
INSERT INTO public.collection_entries (
    loan_id, collection_date, status, amount, default_amount_snapshot,
    entry_source, is_backdated, reason, idempotency_key,
    supersedes_entry_id, is_active, created_by
) VALUES (
    :loan_id, :collection_date, :new_status, :new_amount, :old_default_snapshot,
    'CORRECTION', :old_is_backdated, :reason, :idempotency_key,
    :old_entry_id, false, :actor_user_id
) RETURNING id;

-- Step 2: Deactivate old entry and link forward to replacement
UPDATE public.collection_entries
SET is_active = false,
    superseded_by_id = :new_entry_id
WHERE id = :old_entry_id
  AND is_active = true;
-- Assert rowcount = 1 (else rollback with 409 Conflict)

-- Step 3: Activate replacement entry
UPDATE public.collection_entries
SET is_active = true
WHERE id = :new_entry_id;
```
> Notice: At every single statement boundary, `uq_collection_entries_active_loan_date`, `ck_collection_entries_active_not_superseded`, and both self-referencing FKs remain 100% valid.

> **Defense-in-depth note on `collection_date >= loan.loan_date` and `<= today_ist`:** Enforced inside the locked FastAPI transaction (`loans` row locked via `FOR UPDATE`). A `BEFORE INSERT` trigger on `collection_entries` can also enforce `collection_date >= loan.loan_date` if desired to guard against manual SQL mistakes; leave IST "today" check in FastAPI (or DB function `((now() AT TIME ZONE 'Asia/Kolkata')::date)`) so historical seed imports remain clean.

### 3.7 `completion_adjustments`
Stores the separate reconciliation record created when a loan is marked `COMPLETED`. **Never creates fake daily `collection_entries` and never records interest.**

| Column | Type | Null | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `BIGINT` | NO | `GENERATED ALWAYS AS IDENTITY` | PK (`pk_completion_adjustments`) |
| `loan_id` | `BIGINT` | NO | — | FK → `loans(id) ON DELETE RESTRICT` |
| `closure_date` | `DATE` | NO | — | IST business date of completion |
| `repayment_target_snapshot` | `NUMERIC(14,2)` | NO | — | `loans.repayment_target` at completion; `CHECK (> 0 AND = round(..., 2))` |
| `recorded_collected_snapshot` | `NUMERIC(14,2)` | NO | — | Exact sum of active `PAID` entries at completion; `CHECK (>= 0 AND = round(..., 2))` |
| `adjustment_amount` | `NUMERIC(14,2)` | NO | — | Unrecorded confirmed gap (e.g., `10000.00` for ₹40k recorded / ₹50k target; `0.00` for exact match); `CHECK (>= 0 AND = round(..., 2))` |
| `reason` | `TEXT` | NO | — | Mandatory confirmation note; `CHECK (length(btrim(reason)) >= 3)` |
| `is_active` | `BOOLEAN` | NO | `true` | At most one active adjustment per loan |
| `confirmed_by` | `BIGINT` | NO | — | FK → `users(id) ON DELETE RESTRICT` |
| `confirmed_at` | `TIMESTAMPTZ` | NO | `now()` | UTC confirmation timestamp |
| `reversed_by` | `BIGINT` | YES | `NULL` | FK → `users(id) ON DELETE RESTRICT` (only if owner-approved reopen reverses closure) |
| `reversed_at` | `TIMESTAMPTZ` | YES | `NULL` | UTC reversal timestamp |
| `reversal_reason` | `TEXT` | YES | `NULL` | Mandatory if reversed |

**Key Constraints & Partial Unique Index:**
- `ck_completion_adj_balance`: `CHECK (recorded_collected_snapshot + adjustment_amount = repayment_target_snapshot)`
- `ck_completion_adj_reversal_state`: `CHECK ((is_active = true AND reversed_at IS NULL AND reversed_by IS NULL AND reversal_reason IS NULL) OR (is_active = false AND reversed_at IS NOT NULL AND reversed_by IS NOT NULL AND reversal_reason IS NOT NULL AND length(btrim(reversal_reason)) >= 3))`
- Partial unique index:
  ```sql
  CREATE UNIQUE INDEX uq_completion_adjustments_active_loan
      ON public.completion_adjustments (loan_id)
      WHERE is_active = true;
  ```
- **Policy note:** Even on an exact ₹50,000 / ₹50,000 repayment, creating a `completion_adjustments` row with `adjustment_amount = 0.00` (or leaving `adjustment_amount` optional vs explicit `0.00` — **recommended: always insert a row with `adjustment_amount = 0.00`**) gives every completed loan a uniform closure snapshot and reconciliation timestamp for reports (`Reconciliation Report` filters `adjustment_amount > 0` when showing gaps, while `Completed Loans` always finds the closure snapshot!).

### 3.8 `loan_status_history`
Append-only state machine log for every loan lifecycle transition.

| Column | Type | Null | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `BIGINT` | NO | `GENERATED ALWAYS AS IDENTITY` | PK (`pk_loan_status_history`) |
| `loan_id` | `BIGINT` | NO | — | FK → `loans(id) ON DELETE RESTRICT` |
| `from_status` | `TEXT` | YES | `NULL` | `NULL` on initial creation; else `CHECK (from_status IN ('ACTIVE', 'COMPLETED'))` |
| `to_status` | `TEXT` | NO | — | `CHECK (to_status IN ('ACTIVE', 'COMPLETED'))` |
| `reason` | `TEXT` | YES | `NULL` | Mandatory in service layer on `COMPLETED` and reopen transitions |
| `metadata` | `JSONB` | NO | `'{}'::jsonb` | Snapshots (e.g., `completion_adjustment_id`, `recorded_collected`, `adjustment_amount`) |
| `changed_by` | `BIGINT` | NO | — | FK → `users(id) ON DELETE RESTRICT` |
| `changed_at` | `TIMESTAMPTZ` | NO | `now()` | UTC |

- `ck_loan_status_history_transition`: `CHECK (from_status IS DISTINCT FROM to_status)`

### 3.9 `audit_logs`
Append-only security and domain audit trail. Application DB role has **`INSERT, SELECT` ONLY** (no `UPDATE`, no `DELETE`).

| Column | Type | Null | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `BIGINT` | NO | `GENERATED ALWAYS AS IDENTITY` | PK (`pk_audit_logs`) |
| `entity_type` | `TEXT` | NO | — | e.g., `'USER'`, `'PERSON'`, `'LOAN'`, `'COLLECTION_ENTRY'`, `'COMPLETION_ADJUSTMENT'`, `'BUSINESS_SETTINGS'`, `'AUTH'` |
| `entity_id` | `BIGINT` | YES | `NULL` | Target row ID (nullable for failed logins) |
| `action` | `TEXT` | NO | — | e.g., `'LOGIN_SUCCESS'`, `'LOGIN_FAILED'`, `'PERSON_CREATED'`, `'LOAN_CREATED'`, `'LOAN_UPDATED'`, `'COLLECTION_RECORDED'`, `'COLLECTION_CORRECTED'`, `'LOAN_COMPLETED'`, `'LOAN_REOPENED'`, `'SETTINGS_UPDATED'` |
| `actor_user_id` | `BIGINT` | YES | `NULL` | FK → `users(id) ON DELETE RESTRICT` (nullable for unauthenticated failed logins) |
| `request_id` | `TEXT` | YES | `NULL` | Correlation ID from FastAPI middleware |
| `ip_address` | `INET` | YES | `NULL` | Client IP |
| `user_agent` | `TEXT` | YES | `NULL` | Truncated to 512 chars |
| `old_values` | `JSONB` | YES | `NULL` | Prior state snapshot (sanitized — NEVER passwords, hashes, tokens, or secrets) |
| `new_values` | `JSONB` | YES | `NULL` | New state snapshot (sanitized) |
| `reason` | `TEXT` | YES | `NULL` | Operator-provided reason if applicable |
| `created_at` | `TIMESTAMPTZ` | NO | `now()` | UTC |

### 3.10 `idempotency_keys`
Cross-endpoint idempotency ledger supporting safe retries on **all** mutating endpoints (`POST /loans`, `POST /collections/entries`, `POST /collections/entries/{id}/correct`, `POST /loans/{id}/complete`, etc.).

| Column | Type | Null | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `BIGINT` | NO | `GENERATED ALWAYS AS IDENTITY` | PK (`pk_idempotency_keys`) |
| `user_id` | `BIGINT` | NO | — | FK → `users(id) ON DELETE RESTRICT` (scopes key per authenticated user) |
| `idempotency_key` | `TEXT` | NO | — | `CHECK (length(btrim(idempotency_key)) BETWEEN 16 AND 128)` (UUID v4/v7 recommended) |
| `method` | `TEXT` | NO | — | HTTP method (`'POST'`, `'PATCH'`, etc.) |
| `endpoint` | `TEXT` | NO | — | Normalized route template (e.g., `'/api/v1/collections/entries'`) |
| `request_hash` | `TEXT` | NO | — | SHA-256 hex of canonical JSON payload (`CHECK (length(request_hash) = 64)`) |
| `status` | `TEXT` | NO | `'IN_PROGRESS'` | `CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'FAILED'))` |
| `response_status_code` | `INTEGER` | YES | `NULL` | Saved HTTP status code on completion |
| `response_body` | `JSONB` | YES | `NULL` | Saved JSON response returned verbatim on retry |
| `resource_type` | `TEXT` | YES | `NULL` | e.g., `'COLLECTION_ENTRY'`, `'LOAN'` |
| `resource_id` | `BIGINT` | YES | `NULL` | Created/affected entity ID |
| `created_at` | `TIMESTAMPTZ` | NO | `now()` | UTC |
| `expires_at` | `TIMESTAMPTZ` | NO | — | Retention TTL (e.g., `created_at + interval '90 days'`); `CHECK (expires_at > created_at)` |

- Unique index: `uq_idempotency_keys_user_key` on `(user_id, idempotency_key)`.
- **Conflict rule:** If `(user_id, idempotency_key)` exists with:
  - Same `request_hash` + `status = 'COMPLETED'` → return stored `response_status_code` & `response_body` with header `X-Idempotent-Replay: true` (zero DB mutation).
  - Same `request_hash` + `status = 'IN_PROGRESS'` → return `409 Conflict` (`IDEMPOTENCY_IN_PROGRESS`, client retries shortly).
  - Different `request_hash` (or different `endpoint`/`method`) → return `409 Conflict` (`IDEMPOTENCY_KEY_REUSED`).
  - `status = 'FAILED'` (e.g., transient 5xx rolled back) → delete or reset row inside new transaction before retrying (note: `4xx` deterministic validation failures should either not lock the key forever or allow retrying with a fresh key!).

---

## 4. Index Strategy & Kannada Search Design

Following `supabase-postgres-best-practices` (`schema-foreign-key-indexes.md`, `query-partial-indexes.md`, `query-composite-indexes.md`, `query-covering-indexes.md`, `query-index-types.md`):

### 4.1 Complete Index Catalog

| Table | Index Name | Definition | Purpose / Rule Satisfied |
|---|---|---|---|
| `users` | `uq_users_username` | `UNIQUE (username)` | Fast login lookup |
| `users` | `uq_users_email` | `UNIQUE (email) WHERE email IS NOT NULL` | Optional email uniqueness (partial) |
| `sessions` | `uq_sessions_token_hash` | `UNIQUE (token_hash)` | Auth middleware lookup |
| `sessions` | `ix_sessions_user_active` | `(user_id) WHERE revoked_at IS NULL` | FK index + fast logout-all / deactivation |
| `sessions` | `ix_sessions_expires_at` | `(expires_at)` | Periodic expired-session pruning |
| `business_settings` | `ix_business_settings_updated_by` | `(updated_by) WHERE updated_by IS NOT NULL` | FK index |
| `persons` | `ix_persons_created_by` | `(created_by)` | FK index |
| `persons` | `ix_persons_created_at_id` | `(created_at DESC, id DESC)` | Stable cursor pagination |
| `persons` | `ix_persons_search_trgm` | `GIN (search_text extensions.gin_trgm_ops)` *(see §4.2 locale caveat!)* | Fast Kannada + alias substring search |
| `loans` | `uq_loans_loan_code` | `UNIQUE (loan_code)` | Human-friendly loan lookup |
| `loans` | `ix_loans_person_status_id` | `(person_id, status, id DESC)` | FK index + person's loans & repeat-loan modal |
| `loans` | `ix_loans_status_date_id` | `(status, loan_date DESC, id DESC)` | All Loans filter/sort + Daily Collection active list |
| `loans` | `ix_loans_active_date_id` | `(loan_date ASC, id ASC) WHERE status = 'ACTIVE'` | Compact Daily Collection active-loans scan |
| `loans` | `ix_loans_created_by` | `(created_by)` | FK index |
| `loans` | `ix_loans_updated_by` | `(updated_by)` | FK index |
| `loans` | `ix_loans_completed_by` | `(completed_by) WHERE completed_by IS NOT NULL` | FK index |
| `collection_entries` | `uq_collection_entries_active_loan_date` | `UNIQUE (loan_id, collection_date DESC) WHERE is_active = true` | Duplicate protection + FK index + Loan Detail history |
| `collection_entries` | `uq_collection_entries_idempotency_key` | `UNIQUE (idempotency_key)` | DB-level duplicate write guard |
| `collection_entries` | `uq_collection_entries_supersedes` | `UNIQUE (supersedes_entry_id) WHERE supersedes_entry_id IS NOT NULL` | FK index + prevents branching corrections |
| `collection_entries` | `uq_collection_entries_superseded_by` | `UNIQUE (superseded_by_id) WHERE superseded_by_id IS NOT NULL` | FK index + enforces linear supersede chain |
| `collection_entries` | `ix_collection_entries_loan_date_all` | `(loan_id, collection_date DESC, id DESC)` | Full Loan Detail history including superseded rows |
| `collection_entries` | `ix_collection_entries_active_paid_cov` | `(loan_id) INCLUDE (amount) WHERE is_active = true AND status = 'PAID'` | **Covering partial index** → index-only scan for balance & dashboard `SUM(amount)` |
| `collection_entries` | `ix_collection_entries_active_date_id` | `(collection_date DESC, id DESC) WHERE is_active = true` | Date-wise Collection Report & Ledger pagination |
| `collection_entries` | `ix_collection_entries_not_paid_date` | `(collection_date DESC, loan_id) WHERE is_active = true AND status = 'NOT_PAID'` | Compact partial index for Not Paid Report |
| `collection_entries` | `ix_collection_entries_created_at_id` | `(created_at DESC, id DESC)` | Unified Ledger chronological sort |
| `collection_entries` | `ix_collection_entries_created_by` | `(created_by)` | FK index |
| `collection_entries` | `ix_collection_entries_submission_id` | `(client_submission_id) WHERE client_submission_id IS NOT NULL` | Traceability of a single submit session |
| `completion_adjustments` | `uq_completion_adjustments_active_loan` | `UNIQUE (loan_id) WHERE is_active = true` | At most 1 active closure adjustment per loan + FK index |
| `completion_adjustments` | `ix_completion_adjustments_loan_id` | `(loan_id, confirmed_at DESC)` | Full adjustment/reversal history per loan |
| `completion_adjustments` | `ix_completion_adjustments_active_date` | `(closure_date DESC, id DESC) WHERE is_active = true` | Reconciliation Report |
| `completion_adjustments` | `ix_completion_adjustments_confirmed_by` | `(confirmed_by)` | FK index |
| `completion_adjustments` | `ix_completion_adjustments_reversed_by` | `(reversed_by) WHERE reversed_by IS NOT NULL` | FK index |
| `loan_status_history` | `ix_loan_status_history_loan_changed` | `(loan_id, changed_at DESC, id DESC)` | FK index + Loan Detail timeline |
| `loan_status_history` | `ix_loan_status_history_changed_by` | `(changed_by)` | FK index |
| `audit_logs` | `ix_audit_logs_entity_created` | `(entity_type, entity_id, created_at DESC)` | Entity audit trail drawer |
| `audit_logs` | `ix_audit_logs_created_id` | `(created_at DESC, id DESC)` | System-wide audit browser (keyset pagination) |
| `audit_logs` | `ix_audit_logs_actor_created` | `(actor_user_id, created_at DESC) WHERE actor_user_id IS NOT NULL` | FK index + per-user activity audit |
| `idempotency_keys` | `uq_idempotency_keys_user_key` | `UNIQUE (user_id, idempotency_key)` | FK index + request replay lookup |
| `idempotency_keys` | `ix_idempotency_keys_expires_at` | `(expires_at)` | Periodic expired-key cleanup |

### 4.2 Kannada Unicode Search & `pg_trgm` Locale Caveat
- **Unicode Block:** Kannada spans `U+0C80–U+0CFF`. Visually identical Kannada conjuncts (ottakshara) and vowel signs can have different byte sequences across IMEs.
- **Server-side normalization rule:** Normalize `name_kn`, `extra_name`, and `search_alias` using Python `unicodedata.normalize("NFC", value)`, strip outer whitespace, and collapse repeated ASCII spaces (`re.sub(r"[ \t]+", " ", s)`). **Preserve** intentional `ZWJ` (`U+200D`) and `ZWNJ` (`U+200C`) characters used inside valid Kannada ligatures!
- **Why `pg_trgm` must be verified on Supabase PG 17:**
  - Install `pg_trgm` in the Supabase `extensions` schema (`CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;`).
  - **CRITICAL CHECK:** PostgreSQL `pg_trgm` splits tokens using the database's `LC_CTYPE` `iswalnum()` rules. Under `C` or `C.UTF-8` locales, Kannada combining marks (`U+0CBE–U+0CD6`, vowel matras, virama `U+0CCD`) or Kannada letters may NOT be treated as word characters — causing `pg_trgm` to produce empty trigrams and miss results or fall back unexpectedly!
  - **Verification step before Phase 2:** Run `SELECT extensions.show_trgm('ರಮೇಶ್ ಅಂಗಡಿ');` against the actual Supabase PG 17.12 instance (`SHOW lc_ctype;`).
    - **If `show_trgm` returns Kannada trigrams correctly** → keep `GIN (search_text extensions.gin_trgm_ops)` and query `search_text ILIKE :pattern` (parameterized!).
    - **If `show_trgm` drops Kannada characters** → do **NOT** rely on `pg_trgm` for Kannada text; use parameterized `search_text ILIKE '%' || :q || '%'` (or `strpos(search_text, :q) > 0` for exact NFC substring matching, which is immune to `LIKE` wildcard escaping issues!) — for a single private finance book (hundreds to ~50k borrowers), a scan over `persons` takes `< 2 ms` in PostgreSQL 17. Use `pg_trgm` strictly on `search_alias` (ASCII/Romanized) if helpful.
- **Always normalize query input** (`NFC` + lowercase + trimmed) and escape `%`, `_`, `\` when using `ILIKE` (or use `strpos()` / SQLAlchemy `.contains(..., autoescape=True)`).

---

## 5. Authoritative Aggregation Query (Avoiding N+1 & Double-Counting)

Joining `loans` directly to both `collection_entries` and `completion_adjustments` in a single `GROUP BY` causes **row multiplication (fan-out)** and silently inflates totals (e.g., 50 entries × 1 loan duplicates `loan_amount` 50×).

**Canonical Dashboard Summary Query (1 round-trip, zero N+1, zero fan-out):**
```sql
WITH entry_totals AS (
    SELECT
        loan_id,
        SUM(amount) AS recorded_collected
    FROM public.collection_entries
    WHERE is_active = true
      AND status = 'PAID'
    GROUP BY loan_id
),
adj_totals AS (
    SELECT
        loan_id,
        adjustment_amount
    FROM public.completion_adjustments
    WHERE is_active = true
)
SELECT
    COUNT(*)::bigint AS total_loans,
    COUNT(*) FILTER (WHERE l.status = 'ACTIVE')::bigint AS active_loan_count,
    COUNT(*) FILTER (WHERE l.status = 'COMPLETED')::bigint AS completed_loan_count,
    (SELECT COUNT(*)::bigint FROM public.persons) AS total_persons,
    COALESCE(SUM(l.loan_amount), 0.00)::numeric(14,2) AS total_loan_amount,
    COALESCE(SUM(l.disbursed_amount), 0.00)::numeric(14,2) AS total_disbursed,
    COALESCE(SUM(l.repayment_target), 0.00)::numeric(14,2) AS total_repayment_target,
    COALESCE(SUM(COALESCE(e.recorded_collected, 0.00)), 0.00)::numeric(14,2) AS total_recorded_collections,
    COALESCE(SUM(CASE WHEN l.status = 'COMPLETED' THEN COALESCE(a.adjustment_amount, 0.00) ELSE 0.00 END), 0.00)::numeric(14,2) AS total_completion_adjustments,
    COALESCE(SUM(COALESCE(e.recorded_collected, 0.00)), 0.00)::numeric(14,2)
      + COALESCE(SUM(CASE WHEN l.status = 'COMPLETED' THEN COALESCE(a.adjustment_amount, 0.00) ELSE 0.00 END), 0.00)::numeric(14,2) AS total_accounted_settled,
    COALESCE(SUM(CASE WHEN l.status = 'ACTIVE' THEN (l.repayment_target - COALESCE(e.recorded_collected, 0.00)) ELSE 0.00 END), 0.00)::numeric(14,2) AS active_outstanding
FROM public.loans l
LEFT JOIN entry_totals e ON e.loan_id = l.id
LEFT JOIN adj_totals a ON a.loan_id = l.id;
```
> **Sanity invariant:** `total_recorded_collections + total_completion_adjustments + active_outstanding = total_repayment_target`! Both the integration test suite and an optional health/reconciliation check verify this identity holds exactly to `0.00`.

> **Note:** Dashboard intentionally excludes `Today's Collection` per confirmed user requirements.

---

## 6. Supabase Row-Level Security (RLS) Lockdown Strategy

Even though the browser **never** calls Supabase PostgREST directly, Supabase exposes `public` schema tables via its Data API by default. Following `supabase-postgres-best-practices` (`security-rls-basics.md`, `security-privileges.md`):

### 6.1 Mandatory Lockdown (Applied in Initial & Every Subsequent Migration)
1. **Enable RLS on every table in `public`** — including `alembic_version`:
   ```sql
   ALTER TABLE public.<table_name> ENABLE ROW LEVEL SECURITY;
   ```
   With **zero policies** created for `anon` or `authenticated`, PostgreSQL RLS **default-denies every row** (`SELECT`/`INSERT`/`UPDATE`/`DELETE`) via PostgREST.
2. **Revoke default PostgREST/public privileges:**
   ```sql
   REVOKE ALL ON SCHEMA public FROM PUBLIC, anon, authenticated;
   REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
   REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
   REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;

   ALTER DEFAULT PRIVILEGES IN SCHEMA public
       REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public
       REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public
       REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated;
   ```
3. **Disable Supabase Data API** in Supabase Dashboard (*Project Settings → API / Data API*) if not needed for admin tooling — extra defense-in-depth layer alongside RLS.

### 6.2 Recommended Least-Privilege Backend Role (Hardened Production)
- **MVP Bootstrap:** Migrations run as `postgres` (or dedicated migration role). FastAPI initially connects using the restricted backend connection string configured exclusively in Render secrets.
- **Hardened Role (`finance_app`):** Create a dedicated `NOLOGIN` group role (or login role with strong rotated password) with `NOINHERIT` / minimal privileges:
  - `GRANT USAGE ON SCHEMA public TO finance_app;`
  - `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO finance_app;`
  - `GRANT SELECT, INSERT, UPDATE ON public.users, public.sessions, public.business_settings, public.persons, public.loans, public.collection_entries, public.completion_adjustments, public.idempotency_keys TO finance_app;`
  - **`GRANT SELECT, INSERT ON public.audit_logs, public.loan_status_history TO finance_app;`** (strictly **NO `UPDATE` or `DELETE`** — database-enforced append-only audit trail!)
  - **`GRANT DELETE ON public.sessions, public.idempotency_keys TO finance_app;`** (only for expired cleanup jobs).
  - **NO `DELETE` privilege** on `persons`, `loans`, `collection_entries`, `completion_adjustments`, `users`, `business_settings`, `audit_logs`, `loan_status_history`.
  - Pair with `ALTER TABLE ... FORCE ROW LEVEL SECURITY` and explicit scoped policies `TO finance_app USING (true) WITH CHECK (true)` (plus `SELECT, INSERT` policy for audit tables) so even table owners cannot accidentally bypass controls, while `anon`/`authenticated` remain 100% blocked.
  - Set safe role-level timeouts (`conn-idle-timeout.md`, `lock-short-transactions.md`):
    ```sql
    ALTER ROLE finance_app SET statement_timeout = '10s';
    ALTER ROLE finance_app SET lock_timeout = '3s';
    ALTER ROLE finance_app SET idle_in_transaction_session_timeout = '15s';
    ```

---

## 7. Transaction Boundaries & Concurrency Control

### 7.1 Daily Collection Submission — **Independent Per-Row Transactions (CRITICAL!)**
Per the user's explicit correction (Chat export turns 5 & 6 `<response-annotations>`), daily collection submission is **NOT** an all-or-nothing batch transaction.

- Each row is submitted as its own independent `POST /api/v1/collections/entries` request carrying a stable per-row `idempotency_key` (and optional `client_submission_id` for UI-session traceability).
- **Inside each single-row transaction:**
  1. Check/claim `idempotency_keys` row `(user_id, idempotency_key)` with `INSERT ... ON CONFLICT DO NOTHING` (`data-upsert.md`). If already `COMPLETED` with same `request_hash`, return cached response immediately (`X-Idempotent-Replay: true`). If `IN_PROGRESS` → `409`. If `request_hash` differs → `409`.
  2. Lock the target loan row: `SELECT * FROM public.loans WHERE id = :loan_id FOR UPDATE;`
  3. Validate:
     - `loan.status == 'ACTIVE'` (else `409 LOAN_ALREADY_COMPLETED`).
     - `collection_date >= loan.loan_date` and `collection_date <= today_ist` (else `422 INVALID_COLLECTION_DATE`).
     - If `entry_source == 'BACKDATED'`, check `max_backdate_days` if set.
     - Compute `is_backdated = collection_date < today_ist`.
     - If `status == 'PAID'`, compute `recorded_collected` from active `PAID` entries and validate `amount <= remaining` (unless `allow_overpayment_override` policy is approved later; provisional default: reject with `422 OVERPAYMENT_NOT_ALLOWED`).
  4. Insert `collection_entries` row (unique partial index `uq_collection_entries_active_loan_date` catches any race even outside our lock → map `IntegrityError` to `409 ALREADY_RECORDED_FOR_DATE` and return existing entry summary!).
  5. Insert `audit_logs` row (`COLLECTION_RECORDED`).
  6. Update `idempotency_keys` to `COMPLETED` with HTTP `201` and serialized response JSON (including updated `recorded_collected`, `remaining`, `collection_pct`).
  7. **`COMMIT`** — lock held for only milliseconds! One row failing **never** rolls back any other row.

### 7.2 Other Critical Transaction Boundaries

| Workflow | Transaction Scope | Locking Strategy |
|---|---|---|
| **First Loan (Inline Person + Loan)** | Single transaction: insert `persons` → insert `loans` → insert `loan_status_history (NULL → ACTIVE)` → insert `audit_logs` × 2 → update `idempotency_keys` → `COMMIT` | Insert-only (no row lock contention) |
| **Repeat Loan (`+` Existing Person)** | Single transaction: lock `persons` row (`FOR SHARE` verifies exists) → insert `loans` → `loan_status_history` → `audit_logs` → `idempotency_keys` → `COMMIT` | `FOR SHARE` on `persons` |
| **Audited Correction** | Single transaction: check idempotency → lock `loans` row (`FOR UPDATE`) → lock old active entry (`FOR UPDATE`) → validate balance won't go `< 0` (or loan isn't `COMPLETED` without reopen policy) → 3-step supersede (`INSERT new inactive` → `UPDATE old inactive + link` → `UPDATE new active`) → `audit_logs` → `idempotency_keys` → `COMMIT` | `FOR UPDATE` on `loans`, then `collection_entries` |
| **Loan Completion & Reconciliation** | Single transaction: check idempotency → lock `loans` row (`FOR UPDATE`) → check optimistic `expected_version == loan.version` (409 on mismatch!) → assert `loan.status == 'ACTIVE'` → recompute `recorded_collected` fresh from DB → compute `adjustment_amount = repayment_target - recorded_collected` (fail if `< 0`!) → assert preview matches server (`expected_recorded_collected`, preventing stale-screen surprise!) → insert `completion_adjustments` → update `loans` (`status='COMPLETED'`, `completed_at`, `completed_by`, `version=version+1`) → insert `loan_status_history` → insert `audit_logs` → `idempotency_keys` → `COMMIT` | `FOR UPDATE` on `loans` + optimistic `version` |
| **Loan Reopen (Only if policy enabled)** | Owner-only single transaction: lock `loans` row (`FOR UPDATE`) → check `business_settings.allow_reopen_completed_loan == true` → check `version` → mark active `completion_adjustments` inactive + set reversal fields → update `loans` to `ACTIVE`, clear `completed_at`/`completed_by`, `version+1` → `loan_status_history` → `audit_logs` → `COMMIT` | `FOR UPDATE` on `loans` + optimistic `version` |

### 7.3 Deadlock Prevention
- Always acquire locks in strict canonical hierarchy: **`persons` → `loans` (ascending `id`) → `collection_entries` (ascending `id`)** (`lock-deadlock-prevention.md`).
- Never perform external network calls, email sends, or slow CSV generation inside a database transaction (`lock-short-transactions.md`).

---

## 8. Supabase Connection Pooling & Render IPv4 Notes

### 8.1 Why Pooler Host Matters (Render IPv4 vs Supabase Direct IPv6)
- Supabase **Direct connection** (`db.dudvuoinkdyetcipwknf.supabase.co:5432`) resolves to **IPv6 only** unless the paid IPv4 add-on is purchased.
- **Render** outbound networking uses **IPv4**. Connecting directly to `db.<ref>.supabase.co` from Render typically fails with `OSError: Network is unreachable`.
- **Mandatory solution:** Connect via Supabase's **Supavisor Pooler** (`aws-0-eu-west-1.pooler.supabase.com` — verify exact `aws-0-` / `aws-1-` host prefix from Supabase Dashboard → *Connect*!):

| Mode | Port | IPv4? | Prepared Statements | Best Use Case |
|---|---|---|---|---|
| **Session Pooler** | `5432` | **Yes** | Supported | **Alembic migrations (`MIGRATION_DATABASE_URL`)** AND MVP FastAPI backend with small SQLAlchemy pool (`pool_size=3, max_overflow=2`) |
| **Transaction Pooler** | `6543` | **Yes** | **NOT supported** across transactions | High-concurrency FastAPI runtime (`DATABASE_URL`) with prepared statements disabled |
| **Direct Connection** | `5432` | IPv6 only (unless add-on) | Supported | Local IPv6 workstations / CI runners with IPv6 only |

### 8.2 SQLAlchemy 2.x + `psycopg` v3 Configuration Rules
- **If using Transaction Pooler (port `6543`) for FastAPI runtime:**
  - Use SQLAlchemy **`NullPool`** (let Supavisor handle pooling without double-pooling idle connections!).
  - Disable `psycopg` v3 server-side prepared statements (`conn-prepared-statements.md`):
    ```python
    connect_args={
        "prepare_threshold": None,
        "options": "-c timezone=UTC -c statement_timeout=10000 -c lock_timeout=3000 -c idle_in_transaction_session_timeout=15000",
    }
    ```
  - *(Note: if `asyncpg` were ever used instead, both `prepared_statement_cache_size=0` and `statement_cache_size=0` would be required. With sync/async `psycopg` v3, `prepare_threshold=None` is the exact equivalent.)*
  - Note: Transaction pooler may reject startup `options` on certain Supavisor setups — test during Phase 1! If rejected, configure timeouts via `ALTER ROLE ... SET ...` instead.
- **If using Session Pooler (port `5432`) for FastAPI runtime (simplest MVP option):**
  - Small pool (`pool_size=3, max_overflow=2, pool_timeout=10, pool_recycle=300, pool_pre_ping=True`) stays well under Supabase Free/Micro pooler limits (`conn-limits.md`).
- **For Alembic Migrations (`MIGRATION_DATABASE_URL`):**
  - **ALWAYS use Session Pooler (port `5432`)** (or Direct IPv6) — DDL migrations, transactional DDL locks, and advisory locks are unreliable over Transaction Pooler port `6543`.
  - Use `poolclass=NullPool` in `alembic/env.py` so migrations close cleanly immediately after finishing.
- **SSL:** Always enforce `sslmode=require` (or `verify-full` with Supabase CA cert in hardened prod) in connection strings. Never commit real credentials or connection URLs.

---

## 9. Alembic Migration Strategy

1. **Zero schema mutation until Stage B sign-off.** All migrations live under `backend/alembic/versions/` and are version-controlled in Git.
2. **Idempotent migration authoring discipline:**
   - Standard Alembic revisions track state via `public.alembic_version`.
   - Any manual raw-SQL constraint creation uses `DO $$ IF NOT EXISTS ... END $$;` (`schema-constraints.md` — PostgreSQL does NOT support `ADD CONSTRAINT IF NOT EXISTS`).
3. **Planned Initial Migration Breakdown (clean, reviewable, reversible):**
   - `0001_baseline_extensions_and_lockdown.py` — Check/install `pg_trgm` in `extensions`, revoke default `public` privileges from `PUBLIC, anon, authenticated`, set default privileges.
   - `0002_auth_and_settings.py` — `users`, `sessions`, `business_settings` (with singleton row seed `id = 1`), RLS enable.
   - `0003_core_ledger_tables.py` — `persons`, `loans`, `collection_entries`, `completion_adjustments`, `loan_status_history`, all CHECK constraints, FKs (`ON DELETE RESTRICT`), partial unique indexes, covering indexes, RLS enable.
   - `0004_audit_and_idempotency.py` — `audit_logs`, `idempotency_keys`, indexes, RLS enable.
   - `0005_app_role_grants.py` *(optional/prod script)* — Create/grant `finance_app` role (executed separately or gated on env flag so local tests without superuser still pass).
4. **Release rule:** Run `alembic upgrade head` in a controlled deploy step (or CI pre-deploy command) — **never** run `Base.metadata.create_all()` in FastAPI startup! Test both `upgrade head` and `downgrade base` → `upgrade head` against isolated Docker PostgreSQL 17.12 before applying to Supabase.
5. **Expand-and-contract** for future breaking changes: add nullable column → backfill → dual-read/write → add `NOT NULL`/constraint → drop old column in a later deploy.

---

## 10. Backup, Recovery & Data Integrity Verification

- **Supabase Free tier limitation:** Free tier does **not** guarantee Point-in-Time Recovery (PITR) or downloadable daily backups, and pauses after 7 days of inactivity.
- **Independent automated backup plan (see `docs/deployment/infrastructure-requirements.md`):**
  - Scheduled `pg_dump --format=custom --no-owner --no-privileges` targeting `public` schema via Session Pooler (`port 5432`) stored encrypted off-site (e.g., private S3/R2/Backblaze bucket or encrypted GitHub Actions artifact / local scheduled backup).
  - **Restore drill (mandatory before go-live & periodically):** Restore dump into an isolated PostgreSQL 17 container (`pg_restore`), then compare:
    1. Exact row counts per table (`persons`, `loans`, `collection_entries`, `completion_adjustments`, `loan_status_history`, `audit_logs`).
    2. Financial checksum totals: `SUM(loan_amount)`, `SUM(disbursed_amount)`, `SUM(repayment_target)`, `SUM(active PAID amount)`, `SUM(active adjustment_amount)`, `active_outstanding`.
    3. Verify invariant: `recorded_collections + completion_adjustments + active_outstanding = total_repayment_target`.
    4. Verify Kannada UTF-8 strings (`ರಮೇಶ್`, `ಅಂಗಡಿ ರಮೇಶ್`) round-trip byte-identically in NFC form.
- **Retention:** Never auto-purge `collection_entries`, `completion_adjustments`, `loan_status_history`, or `audit_logs`. Only prune expired `sessions` (`revoked_at IS NOT NULL OR expires_at < now() - interval '30 days'`) and expired `idempotency_keys` (`expires_at < now()`).

---

## 11. Open Schema-Impacting Questions (Flagged for Approval)

1. **Money Rounding for Non-Multiples of ₹100 / Percentages:** `NUMERIC(14,2)` handles paise seamlessly; confirm whether `default_daily_amount` should round to nearest whole rupee (`installment_rounding_step = 1.00`, provisional default) or nearest ₹10.
2. **Overpayment Handling:** Provisional default rejects `PAID` entries exceeding `remaining` (`422 OVERPAYMENT_NOT_ALLOWED`). Confirm if an owner-approved override flow is needed later.
3. **Reopening Completed Loans:** Schema supports immutable reversal history on `completion_adjustments` (`is_active = false`, `reversed_by`, `reversed_at`, `reversal_reason`). Provisional default disables reopening via `business_settings.allow_reopen_completed_loan = false`.
4. **Role Permissions (`OWNER` vs `OPERATOR`):** Schema includes `role IN ('OWNER', 'OPERATOR')`. Confirm exact permission matrix (e.g., whether Operator can complete loans, correct entries, edit settings, or view audit logs).
5. **Backdate Limit:** Provisional default `max_backdate_days = NULL` (any date `>= loan_date` and `< today_ist`). Confirm whether a window (e.g., 30 days) is preferred.
6. **Same-Day Multiple Payments:** Confirmed design uses 1 active entry per `(loan_id, collection_date)` (edited via audited correction). Confirm no separate same-day multiple-receipts requirement exists.
