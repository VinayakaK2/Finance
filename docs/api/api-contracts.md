# API Contracts — Finance Ledger & Daily Collection Management System

> **Status:** Locked v1.0 (Source of truth for `backend/` and `frontend/`)  
> **Base Path:** `/api/v1`  
> **Auth:** DB-backed opaque HttpOnly session cookies (`__Host-fl_session` in HTTPS prod, `fl_session_dev` in local HTTP)  
> **Money:** Fixed 2-decimal **string** (`"50000.00"`) — raw JSON floats are **rejected**  
> **Dates:** IST (`Asia/Kolkata`) `"YYYY-MM-DD"` strings for business dates; UTC ISO-8601 `"YYYY-MM-DDTHH:MM:SSZ"` for timestamps  
> **Last Updated:** 2026-12-24

> **Note on route alignment:** `POST /api/v1/collections` is the single canonical per-row collection creation endpoint (superseding earlier draft mentions of `/collections/entries` in `data-flow.md`).

---

## 1. Cross-Cutting Protocol Rules

### 1.1 Headers

| Header | Direction | Required? | Purpose |
|---|---|---|---|
| `Content-Type: application/json` | Request | Mutating JSON routes | Standard JSON body |
| `X-Requested-With: FinanceLedger` | Request | All mutating routes (`POST`, `PUT`, `PATCH`, `DELETE`) | CSRF defense-in-depth (alternatively `X-CSRF-Token: <token>` from `/auth/login` or `/auth/me`) |
| `Origin` / `Referer` | Request | Checked when present | Must match allowed origins; disallowed origin returns `403 CSRF_REJECTED` |
| `Idempotency-Key` | Request | Financial writes (`POST /loans`, `POST /collections`, `POST /collections/{entry_id}/correct`, `POST /loans/{loan_id}/complete`, `POST /loans/{loan_id}/reopen`) | 16–128 char printable string (UUIDv4/v7 recommended). Missing → `400 MISSING_IDEMPOTENCY_KEY` |
| `X-Request-ID` | Request/Response | Optional inbound; always echoed | Alphanumeric/`-`/`_`, max 64 chars. Auto-generated UUID if absent |
| `X-Idempotent-Replay` | Response | Only on replay | Set to `"true"` when returning cached response for a completed `Idempotency-Key` |

### 1.2 Money & Percentage Serialization
- **PostgreSQL:** `NUMERIC(14,2)` for INR money, `NUMERIC(5,2)` for percentages.
- **API Responses:** Fixed 2-decimal JSON **string**, e.g. `"50000.00"`, `"0.00"`, `"10.00"`, `"3.40"`. Never JSON floats/numbers.
- **API Requests:** Accept JSON **string** (`"500"`, `"500.5"`, `"500.00"`) or JSON **integer** (`500`). **Reject raw JSON floats** (`500.5`, `10.5` as unquoted JSON numbers) with HTTP `400 INVALID_DECIMAL`. More than 2 decimal places or non-numeric strings return `422 VALIDATION_ERROR`.
- Percentages serialize as 2-decimal strings (`"0.00"` to `"100.00"`).

### 1.3 Standard Error Envelope

Every non-2xx API response returns:
```json
{
  "error": {
    "code": "ALREADY_RECORDED_FOR_DATE",
    "message": "A collection entry already exists for this loan on 2026-12-24.",
    "details": {
      "loan_id": 42,
      "collection_date": "2026-12-24",
      "existing_entry_id": 1088
    },
    "request_id": "550e8400-e29b-41d4-a716-446655440000"
  }
}
```

### 1.4 Error Codes

| HTTP | Code | Meaning |
|---|---|---|
| `400` | `BAD_REQUEST` | Malformed JSON or invalid request syntax |
| `400` | `INVALID_DECIMAL` | Raw JSON float rejected on money/percentage field |
| `400` | `MISSING_IDEMPOTENCY_KEY` | Missing or invalid `Idempotency-Key` header (must be 16–128 chars) |
| `401` | `UNAUTHENTICATED` | Missing or invalid session cookie |
| `401` | `SESSION_EXPIRED` | Session idle-expired, absolute-expired, or revoked |
| `401` | `INVALID_CREDENTIALS` | Wrong username/email or password (also returned uniformly for disabled or locked accounts to prevent enumeration) |
| `403` | `FORBIDDEN` | Insufficient role (e.g. `OPERATOR` calling `OWNER`-only endpoint) |
| `403` | `PASSWORD_CHANGE_REQUIRED` | Temporary password must be changed via `/auth/change-password` before accessing other endpoints |
| `403` | `CSRF_REJECTED` | Missing `X-Requested-With`/`X-CSRF-Token` or invalid `Origin`/`Referer` |
| `403` | `REOPEN_DISABLED` | `business_settings.allow_reopen_completed_loan` is `false` |
| `403` | `ACCOUNT_DISABLED` | Authenticated user account deactivated mid-session |
| `404` | `NOT_FOUND` | Requested entity not found |
| `409` | `ALREADY_RECORDED_FOR_DATE` | Active collection entry already exists for `(loan_id, collection_date)` |
| `409` | `LOAN_ALREADY_COMPLETED` | Collection, correction, or completion attempted on a `COMPLETED` loan |
| `409` | `LOAN_NOT_COMPLETED` | Reopen attempted on an `ACTIVE` loan |
| `409` | `ENTRY_ALREADY_SUPERSEDED` | Correction targeted an inactive/already-superseded entry |
| `409` | `VERSION_CONFLICT` | Optimistic lock mismatch (`expected_version != version`) |
| `409` | `STALE_RECONCILIATION_SNAPSHOT` | Completion `expected_recorded_collected` no longer matches fresh DB sum |
| `409` | `IDEMPOTENCY_KEY_REUSED` | Same `Idempotency-Key` sent with different method, endpoint, or payload hash |
| `409` | `IDEMPOTENCY_IN_PROGRESS` | Same `Idempotency-Key` is currently processing concurrently |
| `409` | `DUPLICATE_USERNAME` / `DUPLICATE_EMAIL` | User creation/update violates unique username/email |
| `409` | `OVERPAYMENT_ANOMALY` | Completion blocked because `recorded_collected > repayment_target` |
| `413` | `PAYLOAD_TOO_LARGE` | Request body exceeds maximum allowed size (1 MB default) |
| `422` | `VALIDATION_ERROR` | Schema or business validation error (field-level `details.errors`) |
| `422` | `OVERPAYMENT_NOT_ALLOWED` | Collection or correction pushes `recorded_collected > repayment_target` |
| `422` | `INVALID_COLLECTION_DATE` | Date is future (`> today_ist`), `< loan_date`, `< 2000-01-01`, or older than `max_backdate_days` |
| `422` | `INVALID_LOAN_DATE` | `loan_date > today_ist` or `< 2000-01-01` |
| `429` | `RATE_LIMITED` | Too many API or login requests from client IP |
| `500` | `INTERNAL_ERROR` | Unhandled server error (generic message; details logged server-side) |
| `503` | `degraded` (health body) | Health readiness returns `503 {"status": "degraded"}` on DB failure |

### 1.5 RBAC Matrix

| Capability | `OWNER` | `OPERATOR` |
|---|---|---|
| Read Dashboard, Daily Collection, All Loans, Loan Detail, Persons Search, Ledger, Reports, CSV Export, Settings | Yes | Yes |
| Create Loan (inline new person or existing `person_id`), Edit Loan Metadata / Person Metadata | Yes | Yes |
| Record Daily & Backdated Collection (`POST /api/v1/collections`) | Yes | Yes |
| Audited Correction (`POST /api/v1/collections/{id}/correct`, mandatory reason) | Yes | Yes |
| Mark Loan Completed & Reconcile (`POST /api/v1/loans/{id}/complete`, explicit confirmation) | Yes | Yes |
| Reopen Completed Loan (`POST /api/v1/loans/{id}/reopen`, when enabled in settings) | Yes | **No (`403`)** |
| Update Business Settings (`PATCH /api/v1/settings`) | Yes | **No (`403`)** |
| Manage Users (`GET/POST/PATCH /api/v1/auth/users`) | Yes | **No (`403`)** |
| View System Audit Logs (`GET /api/v1/audit`) | Yes | **No (`403`)** |

---

## 2. Shared Data Transfer Objects (DTOs)

### `UserDTO`
```json
{
  "id": 1,
  "username": "owner",
  "email": "owner@example.com",
  "display_name": "Papa",
  "role": "OWNER",
  "preferred_language": "kn",
  "is_active": true,
  "must_change_password": false,
  "last_login_at": "2026-12-24T15:30:00Z",
  "created_at": "2026-12-24T10:00:00Z",
  "updated_at": "2026-12-24T15:30:00Z"
}
```

### `PersonRefDTO`
```json
{
  "id": 17,
  "name_kn": "ರಮೇಶ್",
  "extra_name": "ಅಂಗಡಿ ರಮೇಶ್",
  "search_alias": "ramesh angadi"
}
```

### `PersonSummaryDTO`
```json
{
  "id": 17,
  "name_kn": "ರಮೇಶ್",
  "extra_name": "ಅಂಗಡಿ ರಮೇಶ್",
  "search_alias": "ramesh angadi",
  "notes": null,
  "version": 1,
  "active_loan_count": 2,
  "completed_loan_count": 1,
  "total_loans": 3,
  "active_outstanding": "135000.00",
  "created_at": "2026-12-01T10:00:00Z",
  "updated_at": "2026-12-01T10:00:00Z"
}
```

### `CollectionEntryDTO`
```json
{
  "id": 105,
  "loan_id": 42,
  "collection_date": "2026-12-24",
  "status": "PAID",
  "amount": "500.00",
  "default_amount_snapshot": "500.00",
  "is_custom_amount": false,
  "entry_source": "DAILY",
  "is_backdated": false,
  "reason": null,
  "client_submission_id": "2c191a20-45f3-4d7c-9dc0-4e20b039d9f1",
  "supersedes_entry_id": null,
  "superseded_by_id": null,
  "is_active": true,
  "created_by": 2,
  "created_by_name": "Son",
  "created_at": "2026-12-24T15:45:00Z"
}
```
(`is_custom_amount` is `status == "PAID" and amount != default_amount_snapshot`.)

### `CompletionAdjustmentDTO`
```json
{
  "id": 9,
  "loan_id": 42,
  "closure_date": "2026-12-24",
  "repayment_target_snapshot": "50000.00",
  "recorded_collected_snapshot": "40000.00",
  "adjustment_amount": "10000.00",
  "accounted_settled": "50000.00",
  "reason": "Full 50000 confirmed received by father",
  "is_active": true,
  "confirmed_by": 1,
  "confirmed_by_name": "Papa",
  "confirmed_at": "2026-12-24T16:10:00Z",
  "reversed_by": null,
  "reversed_by_name": null,
  "reversed_at": null,
  "reversal_reason": null
}
```

### `LoanBalanceSummaryDTO`
```json
{
  "loan_id": 42,
  "loan_code": "LN-000042",
  "status": "ACTIVE",
  "repayment_target": "50000.00",
  "recorded_collected": "40000.00",
  "completion_adjustment": "0.00",
  "accounted_settled": "40000.00",
  "remaining": "10000.00",
  "collection_pct": "80.00",
  "version": 4
}
```

### `LoanListItemDTO`
```json
{
  "id": 42,
  "loan_code": "LN-000042",
  "person": {
    "id": 17,
    "name_kn": "ರಮೇಶ್",
    "extra_name": "ಅಂಗಡಿ ರಮೇಶ್",
    "search_alias": "ramesh angadi"
  },
  "loan_date": "2026-12-01",
  "loan_amount": "50000.00",
  "deduction_pct": "10.00",
  "deduction_amount": "5000.00",
  "disbursed_amount": "45000.00",
  "repayment_target": "50000.00",
  "default_daily_amount": "500.00",
  "expected_duration_days": null,
  "recorded_collected": "40000.00",
  "completion_adjustment": "0.00",
  "accounted_settled": "40000.00",
  "remaining": "10000.00",
  "collection_pct": "80.00",
  "status": "ACTIVE",
  "completed_at": null,
  "last_collection_date": "2026-12-23",
  "paid_entries_count": 80,
  "not_paid_entries_count": 2,
  "version": 1,
  "created_at": "2026-12-01T10:00:00Z"
}
```

### `LoanStatusHistoryDTO`
```json
{
  "id": 5,
  "loan_id": 42,
  "from_status": null,
  "to_status": "ACTIVE",
  "reason": "Loan created",
  "metadata": {},
  "changed_by": 2,
  "changed_by_name": "Son",
  "changed_at": "2026-12-01T10:00:00Z"
}
```

### `LoanDetailDTO`
Extends `LoanListItemDTO` with:
```json
{
  "notes": "Regular borrower",
  "completed_by": null,
  "completed_by_name": null,
  "created_by": 2,
  "created_by_name": "Son",
  "updated_by": 2,
  "updated_at": "2026-12-01T10:00:00Z",
  "business_date": "2026-12-24",
  "active_completion_adjustment": null,
  "completion_adjustments_history": [],
  "sibling_loans": [
    {
      "id": 55,
      "loan_code": "LN-000055",
      "loan_date": "2026-12-10",
      "loan_amount": "10000.00",
      "recorded_collected": "1500.00",
      "remaining": "8500.00",
      "status": "ACTIVE"
    }
  ],
  "collection_entries": [],
  "status_history": []
}
```

### `BusinessSettingsDTO`
```json
{
  "business_name": "Finance Ledger",
  "default_deduction_pct": "10.00",
  "default_daily_pct": "1.00",
  "timezone": "Asia/Kolkata",
  "currency_code": "INR",
  "rounding_mode": "ROUND_HALF_UP",
  "installment_rounding_step": "1.00",
  "allow_overpayment_override": false,
  "allow_reopen_completed_loan": false,
  "default_kannada_input_mode": "PHONETIC",
  "max_backdate_days": null,
  "version": 1,
  "updated_by": null,
  "updated_at": "2026-12-24T10:00:00Z"
}
```

---

## 3. Endpoints

### 3.1 Health (Unauthenticated)

- **`GET /api/v1/health/live`** → `200 {"status": "ok"}`
- **`GET /api/v1/health/ready`** → runs `SELECT 1` with short timeout → `200 {"status": "ready"}` or `503 {"status": "degraded"}`

---

### 3.2 Authentication & Users (`/api/v1/auth`)

- **`POST /api/v1/auth/login`**
  - Request: `{ "username": "owner", "password": "..." }` (`username` accepts username or email, case-insensitive).
  - Sets `HttpOnly`, `SameSite=Lax`, `Secure` (env-gated) session cookie + returns:
  - Response `200`: `{ "user": UserDTO, "csrf_token": "<hex>", "business_date": "2026-12-24" }`
  - Errors: `401 INVALID_CREDENTIALS`, `403 ACCOUNT_DISABLED`, `429 ACCOUNT_LOCKED`, `429 RATE_LIMITED`.

- **`POST /api/v1/auth/logout`**
  - Response `200`: `{ "status": "logged_out" }` (revokes server session & clears cookie).

- **`GET /api/v1/auth/me`**
  - Response `200`: `{ "user": UserDTO, "csrf_token": "<hex>", "business_date": "2026-12-24" }`
  - Errors: `401 UNAUTHENTICATED`, `401 SESSION_EXPIRED`.

- **`POST /api/v1/auth/change-password`**
  - Request: `{ "current_password": "...", "new_password": "..." }` (min 10 chars).
  - Revokes all existing sessions, issues a fresh rotated session cookie, clears `must_change_password`.
  - Response `200`: `{ "status": "password_changed", "user": UserDTO, "csrf_token": "<hex>" }`

- **`GET /api/v1/auth/users`** *(OWNER only)*
  - Response `200`: `{ "items": [UserDTO, ...] }`

- **`POST /api/v1/auth/users`** *(OWNER only)*
  - Request: `{ "username": "son", "email": null, "display_name": "Son", "password": "...", "role": "OPERATOR", "preferred_language": "kn", "must_change_password": true }`
  - Response `201`: `UserDTO`

- **`PATCH /api/v1/auth/users/{user_id}`** *(OWNER only)*
  - Request (partial): `{ "display_name"?, "email"?, "role"?, "is_active"?, "preferred_language"?, "reset_password"?, "must_change_password"? }`
  - Note: Deactivating or resetting password revokes all active sessions for that user. Owner cannot deactivate self.
  - Response `200`: `UserDTO`

---

### 3.3 Business Settings (`/api/v1/settings`)

- **`GET /api/v1/settings`** *(OWNER & OPERATOR)*
  - Response `200`: `BusinessSettingsDTO`

- **`PATCH /api/v1/settings`** *(OWNER only)*
  - Request:
    ```json
    {
      "expected_version": 1,
      "business_name": "Sri Vinayaka Finance",
      "default_deduction_pct": "10.00",
      "default_daily_pct": "1.00",
      "rounding_mode": "ROUND_HALF_UP",
      "installment_rounding_step": "1.00",
      "allow_overpayment_override": false,
      "allow_reopen_completed_loan": false,
      "default_kannada_input_mode": "PHONETIC",
      "max_backdate_days": null
    }
    ```
    All fields except `expected_version` are optional.
  - Response `200`: `BusinessSettingsDTO`
  - Errors: `403 FORBIDDEN`, `409 VERSION_CONFLICT`, `422 VALIDATION_ERROR`.

---

### 3.4 Persons (Internal Lookup for Inline Loan Flow — NO People Page)

- **`GET /api/v1/persons/search?q=<string>&limit=15`**
  - Matches NFC-normalized lowercase substring across `name_kn`, `extra_name`, and `search_alias`.
  - If `q` is empty, returns most recently created persons (`limit`, max 50).
  - Response `200`: `{ "items": [PersonSummaryDTO, ...] }`

- **`GET /api/v1/persons/{person_id}?page=1&page_size=100`**
  - Response `200`: `PersonSummaryDTO` plus `"loans": [LoanListItemDTO, ...]`, `"loans_total": int`, `"loans_page": int`, `"loans_page_size": int`.

- **`PATCH /api/v1/persons/{person_id}`**
  - Request: `{ "expected_version": 1, "name_kn"?, "extra_name"?, "search_alias"?, "notes"? }`
  - Response `200`: `PersonSummaryDTO` (audited).

---

### 3.5 Dashboard (`/api/v1/dashboard`)

- **`GET /api/v1/dashboard/summary`**
  - Single CTE SQL aggregation (zero N+1, zero double-counting).
  - **Intentionally excludes `today_collection` and chart/progress-bar data.**
  - Response `200`:
    ```json
    {
      "business_date": "2026-12-24",
      "total_loans": 12,
      "active_loan_count": 9,
      "completed_loan_count": 3,
      "total_persons": 8,
      "total_loan_amount": "500000.00",
      "total_disbursed": "450000.00",
      "total_repayment_target": "500000.00",
      "total_recorded_collections": "210000.00",
      "total_completion_adjustments": "15000.00",
      "total_accounted_settled": "225000.00",
      "active_outstanding": "275000.00",
      "recorded_collection_pct": "42.00",
      "overall_collection_pct": "45.00"
    }
    ```
  - **Guaranteed invariant:** `total_recorded_collections + total_completion_adjustments + active_outstanding == total_repayment_target` (exact to `"0.00"`).

---

### 3.6 Loans (`/api/v1/loans`)

- **`GET /api/v1/loans`**
  - Query params:
    - `status`: `ACTIVE` | `COMPLETED` | `ALL` (default `ALL`)
    - `q`: string (matches `loan_code`, `name_kn`, `extra_name`, `search_alias`)
    - `person_id`: integer (optional)
    - `date_from`, `date_to`: `"YYYY-MM-DD"` (filters `loan_date`)
    - `sort_by`: `loan_date` | `remaining` | `loan_amount` | `recorded_collected` | `borrower_name` | `id` (default `loan_date`)
    - `sort_dir`: `asc` | `desc` (default `desc`)
    - `page`: int ≥ 1 (default `1`)
    - `page_size`: int 1–100 (default `25`)
  - Response `200`:
    ```json
    {
      "items": [LoanListItemDTO],
      "page": 1,
      "page_size": 25,
      "total": 42,
      "total_pages": 2
    }
    ```

- **`POST /api/v1/loans`** *(Requires `Idempotency-Key`)*
  - Request (supply **exactly one** of `person_id` or `new_person`):
    ```json
    {
      "new_person": {
        "name_kn": "ರಮೇಶ್",
        "extra_name": "ಅಂಗಡಿ ರಮೇಶ್",
        "search_alias": "ramesh angadi",
        "notes": null
      },
      "loan_date": "2026-12-24",
      "loan_amount": "50000.00",
      "deduction_pct": "10.00",
      "default_daily_amount": "500.00",
      "expected_duration_days": null,
      "notes": null
    }
    ```
    - Repeat loan (`+` action): omit `new_person`, pass `"person_id": 17`.
    - `deduction_pct` (optional, default from `business_settings`) OR `deduction_amount` (optional, mutually exclusive with `deduction_pct`).
    - `default_daily_amount` (optional; if omitted, calculated from `loan_amount * settings.default_daily_pct / 100` rounded to `settings.installment_rounding_step` using `settings.rounding_mode`).
    - `repayment_target` is always set authoritatively to `loan_amount`.
    - `loan_date` defaults to `today_ist` if omitted; rejected if `> today_ist`.
    - `expected_duration_days` is nullable and purely informational.
  - Response `201`: `LoanDetailDTO`.

- **`GET /api/v1/loans/{loan_id}?include_superseded=false`**
  - Response `200`: `LoanDetailDTO`.

- **`PATCH /api/v1/loans/{loan_id}`** *(Non-financial metadata only)*
  - Request: `{ "expected_version": 1, "notes"?: string | null, "expected_duration_days"?: int | null }`
  - Response `200`: `LoanDetailDTO`.

- **`GET /api/v1/loans/{loan_id}/collections?include_superseded=false&page=1&page_size=100`**
  - Response `200`: `{ "items": [CollectionEntryDTO], "page": 1, "page_size": 100, "total": 12, "total_pages": 1 }`

- **`GET /api/v1/loans/{loan_id}/completion-preview`**
  - Response `200`:
    ```json
    {
      "loan_id": 42,
      "loan_code": "LN-000042",
      "status": "ACTIVE",
      "business_date": "2026-12-24",
      "repayment_target": "50000.00",
      "recorded_collected": "40000.00",
      "proposed_adjustment": "10000.00",
      "accounted_settled_after": "50000.00",
      "remaining_after": "0.00",
      "zero_recorded_warning": false,
      "overpayment_anomaly": false,
      "loan_version": 4
    }
    ```

- **`POST /api/v1/loans/{loan_id}/complete`** *(Requires `Idempotency-Key`)*
  - Request:
    ```json
    {
      "expected_version": 4,
      "expected_recorded_collected": "40000.00",
      "closure_date": "2026-12-24",
      "reason": "Full ₹50,000 confirmed received",
      "confirmed_full_repayment": true
    }
    ```
    - `confirmed_full_repayment` MUST be `true` (else `422`).
    - `reason` must be ≥ 3 trimmed chars.
    - `closure_date` defaults to `today_ist`; must satisfy `loan.loan_date <= closure_date <= today_ist`.
    - Creates a `completion_adjustments` row (even with `"0.00"` on exact match!). **Never** creates fake `collection_entries` or fake interest.
  - Response `200`: `LoanDetailDTO`.

- **`POST /api/v1/loans/{loan_id}/reopen`** *(OWNER only, Requires `Idempotency-Key`, policy-gated)*
  - Request: `{ "expected_version": 5, "reason": "Completed wrong loan by mistake" }`
  - Fails with `403 REOPEN_DISABLED` if `business_settings.allow_reopen_completed_loan == false`.
  - Marks active `completion_adjustments` row `is_active = false` with reversal metadata; flips loan back to `ACTIVE`.
  - Response `200`: `LoanDetailDTO`.

---

### 3.7 Collections (`/api/v1/collections`)

- **`GET /api/v1/collections/daily?date=YYYY-MM-DD&q=`**
  - `date` optional; defaults to `today_ist()`. Rejected (`422 INVALID_COLLECTION_DATE`) if `> today_ist()`.
  - Returns **all `ACTIVE` loans** (matching optional `q`) along with any existing active entry for that date.
  - Response `200`:
    ```json
    {
      "business_date": "2026-12-24",
      "server_today_ist": "2026-12-24",
      "is_past_date": false,
      "summary": {
        "active_loan_count": 25,
        "recorded_count": 12,
        "pending_count": 13,
        "recorded_paid_count": 10,
        "recorded_not_paid_count": 2,
        "recorded_paid_total": "5200.00"
      },
      "items": [
        {
          "loan_id": 42,
          "loan_code": "LN-000042",
          "person": {
            "id": 17,
            "name_kn": "ರಮೇಶ್",
            "extra_name": "ಅಂಗಡಿ ರಮೇಶ್",
            "search_alias": "ramesh angadi"
          },
          "loan_date": "2026-12-01",
          "loan_amount": "50000.00",
          "repayment_target": "50000.00",
          "default_daily_amount": "500.00",
          "suggested_amount": "500.00",
          "recorded_collected": "40000.00",
          "remaining": "10000.00",
          "collection_pct": "80.00",
          "previous_day_status": "PAID",
          "loan_version": 1,
          "existing_entry": null
        }
      ]
    }
    ```
  - `suggested_amount` = `min(default_daily_amount, remaining)` (or `"0.00"` if `remaining == 0`).
  - `previous_day_status` = `"PAID"` | `"NOT_PAID"` | `"NONE"` (entry on `business_date - 1 day`, read-only context).

- **`POST /api/v1/collections`** *(Requires `Idempotency-Key` — **ONE loan entry per independent DB transaction!**)*
  - Request:
    ```json
    {
      "loan_id": 42,
      "collection_date": "2026-12-24",
      "status": "PAID",
      "amount": "500.00",
      "entry_source": "DAILY",
      "reason": null,
      "client_submission_id": "2c191a20-45f3-4d7c-9dc0-4e20b039d9f1"
    }
    ```
    - `collection_date`: optional; defaults to `today_ist()` if omitted.
    - `status`: `"PAID"` (`amount > 0`) or `"NOT_PAID"` (`amount == "0.00"`).
    - `entry_source`: `"DAILY"` or `"BACKDATED"` (server sets `is_backdated = (collection_date < today_ist)` automatically; if `entry_source == "BACKDATED"` and `collection_date == today_ist`, returns `422 INVALID_COLLECTION_DATE`).
    - `client_submission_id`: optional UUID for tracing rows clicked in the same UI modal (NOT a batch transaction!).
  - Response `201`:
    ```json
    {
      "entry": CollectionEntryDTO,
      "loan_summary": LoanBalanceSummaryDTO
    }
    ```
  - Key Errors:
    - `409 ALREADY_RECORDED_FOR_DATE` (`details`: `loan_id`, `collection_date`, `existing_entry_id`, `existing_status`, `existing_amount`, `existing_created_by_name`, `existing_created_at`)
    - `409 LOAN_ALREADY_COMPLETED`
    - `422 OVERPAYMENT_NOT_ALLOWED` (`details`: `remaining`, `attempted_amount`, `max_allowed`)
    - `422 INVALID_COLLECTION_DATE`

- **`GET /api/v1/collections/{entry_id}`**
  - Response `200`: `CollectionEntryDTO`

- **`POST /api/v1/collections/{entry_id}/correct`** *(Requires `Idempotency-Key`)*
  - Uses the 3-step immutable supersede pattern (zero deletion/overwrite!).
  - Request:
    ```json
    {
      "status": "PAID",
      "amount": "500.00",
      "reason": "Typing error: cash received was 500 not 5000"
    }
    ```
    - `reason`: required, min 3 chars.
    - Enforces loan is `ACTIVE` (else `409 LOAN_ALREADY_COMPLETED`), entry is `is_active = true` (else `409 ENTRY_ALREADY_SUPERSEDED`), and post-correction total does not exceed `repayment_target` (unless `allow_overpayment_override`).
  - Response `200`:
    ```json
    {
      "entry": CollectionEntryDTO,
      "superseded_entry": CollectionEntryDTO,
      "loan_summary": LoanBalanceSummaryDTO
    }
    ```

---

### 3.8 Ledger (`/api/v1/ledger`)

- **`GET /api/v1/ledger`**
  - Query params:
    - `date_from`, `date_to`: `"YYYY-MM-DD"` (filters business date)
    - `event_type`: `ALL` | `PAID` | `NOT_PAID` | `BACKDATED` | `CORRECTION` | `COMPLETION_ADJUSTMENT` | `LOAN_CREATED` | `LOAN_COMPLETED` | `LOAN_REOPENED` (default `ALL`)
    - `loan_id`: int (optional)
    - `person_id`: int (optional)
    - `q`: string (Kannada `name_kn`, `extra_name`, `search_alias`, `loan_code`)
    - `include_superseded`: bool (default `false`)
    - `page`: int ≥ 1 (default `1`)
    - `page_size`: int 1–100 (default `25`)
  - Response `200`:
    ```json
    {
      "summary": {
        "recorded_cash_total": "12500.00",
        "completion_adjustment_total": "10000.00",
        "paid_count": 25,
        "not_paid_count": 3,
        "adjustment_count": 1
      },
      "items": [
        {
          "row_key": "entry:105",
          "event_type": "PAID",
          "business_date": "2026-12-24",
          "occurred_at": "2026-12-24T15:45:00Z",
          "loan_id": 42,
          "loan_code": "LN-000042",
          "person": {
            "id": 17,
            "name_kn": "ರಮೇಶ್",
            "extra_name": "ಅಂಗಡಿ ರಮೇಶ್",
            "search_alias": "ramesh angadi"
          },
          "amount": "500.00",
          "status": "PAID",
          "entry_source": "DAILY",
          "is_backdated": false,
          "is_active": true,
          "is_superseded": false,
          "entity_id": 105,
          "actor_name": "Son",
          "reason": null
        }
      ],
      "page": 1,
      "page_size": 25,
      "total": 29,
      "total_pages": 2
    }
    ```

---

### 3.9 Reports & CSV Export (`/api/v1/reports`)

All 7 report endpoints return JSON `{ "report_type", "generated_at", "filters", "totals", "items", "page", "page_size", "total", "total_pages" }`.
Every report supports CSV download at `GET /api/v1/reports/{report_type}/export?...same filters...` returning `text/csv; charset=utf-8` with UTF-8 BOM (`\ufeff`), `Content-Disposition: attachment; filename="<report_type>-<today_ist>.csv"`, and formula-injection sanitization (leading `'`).

| `report_type` | Filters | Columns in `items[]` | `totals` object |
|---|---|---|---|
| `daily-collection` | `date_from`, `date_to`, `q`, `page`, `page_size` | `collection_date`, `paid_count`, `not_paid_count`, `custom_count`, `backdated_count`, `recorded_cash_total` | `paid_count`, `not_paid_count`, `recorded_cash_total` |
| `monthly-collection` | `date_from`, `date_to`, `q`, `page`, `page_size` | `month` (`"YYYY-MM"`), `paid_count`, `not_paid_count`, `recorded_cash_total`, `completion_adjustment_total`, `accounted_total` | `recorded_cash_total`, `completion_adjustment_total`, `accounted_total` |
| `active-outstanding` | `date_from`, `date_to`, `q`, `page`, `page_size` | `loan_id`, `loan_code`, `person_id`, `name_kn`, `extra_name`, `loan_date`, `loan_amount`, `disbursed_amount`, `repayment_target`, `default_daily_amount`, `recorded_collected`, `remaining`, `collection_pct`, `last_collection_date` | `loan_count`, `total_repayment_target`, `total_recorded_collected`, `total_remaining` |
| `completed-loans` | `date_from`, `date_to`, `q`, `page`, `page_size` | `loan_id`, `loan_code`, `person_id`, `name_kn`, `extra_name`, `loan_date`, `closure_date`, `loan_amount`, `disbursed_amount`, `repayment_target`, `recorded_collected`, `completion_adjustment`, `accounted_settled`, `reason`, `confirmed_by_name`, `confirmed_at` | `loan_count`, `total_repayment_target`, `total_recorded_collected`, `total_completion_adjustments` |
| `not-paid-history` | `date_from`, `date_to`, `loan_id`, `q`, `page`, `page_size` | `entry_id`, `collection_date`, `loan_id`, `loan_code`, `person_id`, `name_kn`, `extra_name`, `default_amount_snapshot`, `entry_source`, `is_backdated`, `reason`, `created_by_name`, `created_at` | `not_paid_count` |
| `loan-wise` | `status` (`ALL`/`ACTIVE`/`COMPLETED`), `date_from`, `date_to`, `q`, `page`, `page_size` | `loan_id`, `loan_code`, `person_id`, `name_kn`, `extra_name`, `loan_date`, `status`, `loan_amount`, `deduction_amount`, `disbursed_amount`, `repayment_target`, `recorded_collected`, `completion_adjustment`, `accounted_settled`, `remaining`, `collection_pct`, `paid_entries_count`, `not_paid_entries_count` | `loan_count`, `total_loan_amount`, `total_disbursed`, `total_recorded_collected`, `total_completion_adjustments`, `total_remaining` |
| `reconciliation` | `date_from`, `date_to`, `q`, `gaps_only` (bool), `page`, `page_size` | `adjustment_id`, `closure_date`, `loan_id`, `loan_code`, `person_id`, `name_kn`, `extra_name`, `loan_date`, `repayment_target`, `recorded_collected`, `adjustment_amount`, `accounted_settled`, `has_gap`, `reason`, `confirmed_by_name`, `confirmed_at` | `closure_count`, `gap_count`, `total_repayment_target`, `total_recorded_collected`, `total_completion_adjustments` |

---

### 3.10 Audit Logs (`/api/v1/audit`)

- **`GET /api/v1/audit`** *(OWNER only)*
  - Query params: `entity_type`, `entity_id`, `action`, `actor_user_id`, `date_from`, `date_to`, `page`, `page_size`
  - Response `200`:
    ```json
    {
      "items": [
        {
          "id": 10,
          "entity_type": "COLLECTION_ENTRY",
          "entity_id": 118,
          "action": "COLLECTION_CORRECTED",
          "actor_user_id": 1,
          "actor_name": "Papa",
          "request_id": "...",
          "old_values": { "id": 105, "amount": "5000.00", "status": "PAID" },
          "new_values": { "id": 118, "amount": "500.00", "status": "PAID" },
          "reason": "Zero typo",
          "created_at": "2026-12-24T16:12:00Z"
        }
      ],
      "page": 1,
      "page_size": 50,
      "total": 10,
      "total_pages": 1
    }
    ```
