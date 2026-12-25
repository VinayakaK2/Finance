# Software Architecture — Finance Ledger & Daily Collection Management System

> **Status:** Stage B Design Proposal (Pending Human/Architect Approval)  
> **Style:** Layered Modular Monolith (`Next.js` frontend + `FastAPI` backend + `Supabase PostgreSQL 17.12`)  
> **Last Updated:** 2026-12-24  

---

## 1. Layered Architecture Overview

```mermaid
flowchart TB
    subgraph FE["Frontend — Next.js App Router (Vercel)"]
        UI["Presentation Layer\n(React Components, shadcn/ui, TanStack Table,\nKannada Phonetic Input, INR Formatter)"]
        Hooks["Client Data & State Layer\n(TanStack Query, RHF + Zod, Row Queue Manager)"]
        Proxy["Same-Origin BFF Proxy\n(/api/v1/[...path]/route.ts → Render Backend)"]
    end

    subgraph BE["Backend — FastAPI Modular Monolith (Render)"]
        API["API Layer (routers.py / schemas.py)\nHTTP parsing, Pydantic v2 validation,\nAuth/CSRF deps, Error envelope"]
        SVC["Service / Application Layer (service.py)\nTransaction boundaries, Locking, Idempotency,\nCross-module orchestration, Audit writes"]
        DOM["Domain Layer (calculations.py / rules.py)\nPure deterministic Decimal math, state transitions,\nUnicode NFC normalization (zero DB/HTTP imports)"]
        PER["Persistence Layer (models.py / repository.py)\nSQLAlchemy 2.x ORM, parameterized SQL,\nCTE aggregations, constraint mapping"]
    end

    DB[("Supabase PostgreSQL 17.12\n(Constraints, Partial Unique Indexes,\nRLS lockdown, Append-only Audit)")]

    UI --> Hooks --> Proxy -->|"HTTPS"| API
    API --> SVC
    SVC --> DOM
    SVC --> PER
    PER --> DB
```

### Layer Responsibilities

| Layer | Responsibility | Strictly Prohibited |
|---|---|---|
| **Presentation (Next.js UI)** | Rendering compact table-based ledger UI, Kannada phonetic typing widget, Indian INR display formatting (`₹1,00,000`), keyboard navigation, confirmation modals, retry buttons | Authoritative financial calculations (balance/outstanding/deduction/completion math), direct Supabase/DB calls, storing secrets |
| **Client Data & State** | TanStack Query caching/invalidation, Zod form validation (mirrors UX rules only), stable per-row `Idempotency-Key` generation, bounded-concurrency independent row submission queue | Treating optimistic UI state as committed money before backend confirms HTTP 2xx |
| **Same-Origin Proxy (`/api/v1/*`)** | Forwarding HTTPS calls + cookies + `X-Request-ID` + `Idempotency-Key` between Vercel origin and Render backend so cookies stay first-party (`SameSite=Lax`) | Running business logic or direct DB queries |
| **API Layer (`routers.py`, `schemas.py`)** | Dependency injection (`current_user`, `require_role`, `db_session`), strict Pydantic DTO validation, HTTP status mapping, response serialization (money as 2-decimal strings) | Raw SQL, financial math formulas, multi-step DB mutations directly inside route handlers |
| **Service Layer (`service.py`)** | Defining transaction scope (`COMMIT`/`ROLLBACK`), acquiring `SELECT ... FOR UPDATE` locks, invoking `idempotency` claims, orchestrating domain modules, writing `audit_logs` in the **same transaction** | Returning ORM objects directly to HTTP layer, swallowing `IntegrityError`, running external network calls inside DB transactions |
| **Domain Layer (`calculations.py`, `rules.py`)** | Pure Python `Decimal` math, `ROUND_HALF_UP` rounding, loan state machine checks, Kannada NFC normalization, IST business date validation, CSV formula-injection escaping | Importing FastAPI, SQLAlchemy, `psycopg`, environment variables, or `float` |
| **Persistence Layer (`models.py`, `repository.py`)** | SQLAlchemy 2.x table mappings, Alembic schema alignment, parameterized queries, single-SQL CTE aggregations, explicit locking helpers | Business policy decisions, implicit lazy-loading (`N+1`), string-interpolated SQL |

---

## 2. Repository Folder Structure

```text
Finance/
├── .env.example                          # Template env vars (ZERO real secrets)
├── render.yaml                           # Render web service blueprint (rootDir: backend)
├── README.md
├── docs/
│   ├── business/                         # business-rules.md, open-questions.md, edge-cases.md
│   ├── product/                          # PRD, scope, FRs, NFRs, flows, acceptance criteria
│   ├── decisions/                        # decision-ledger.md
│   ├── design/                           # design-system.md, page-design.md
│   ├── architecture/                     # system-design.md, architecture.md, data-flow.md
│   ├── database/                         # database-schema.md
│   ├── testing/                          # testing-strategy.md
│   └── deployment/                       # infrastructure-requirements.md
├── phases/                               # phases.md, current-status.md
│
├── frontend/                             # Vercel root directory (Next.js App Router + TS)
│   ├── package.json
│   ├── next.config.ts
│   ├── tailwind.config.ts
│   ├── tsconfig.json
│   ├── src/
│   │   ├── app/
│   │   │   ├── layout.tsx                # Loads Inter + Noto Sans Kannada fonts
│   │   │   ├── globals.css
│   │   │   ├── (auth)/
│   │   │   │   └── login/page.tsx
│   │   │   ├── (app)/                    # Authenticated shell (EXACTLY 6 nav items!)
│   │   │   │   ├── layout.tsx            # Sidebar/header nav (NO People Management item)
│   │   │   │   ├── dashboard/page.tsx    # Plain text totals (NO Today's Collection / charts)
│   │   │   │   ├── daily-collection/page.tsx
│   │   │   │   ├── loans/
│   │   │   │   │   ├── page.tsx          # All Loans table (+ icon for repeat loan)
│   │   │   │   │   ├── new/page.tsx      # Optional dedicated route (or modal trigger)
│   │   │   │   │   └── [loanId]/page.tsx # Loan Detail, Corrections, Complete & Reconcile
│   │   │   │   ├── ledger/page.tsx       # Unified chronological ledger
│   │   │   │   ├── reports/page.tsx      # 7 reports + CSV export
│   │   │   │   └── settings/page.tsx     # Business rules, Kannada default, users/logout
│   │   │   └── api/v1/[...path]/route.ts # Same-origin BFF proxy to Render FastAPI
│   │   ├── components/
│   │   │   ├── ui/                       # shadcn/ui primitives
│   │   │   ├── layout/                   # AppShell, Nav (6 items), SessionExpiredDialog
│   │   │   ├── kannada/                  # PhoneticTransliterationInput, SuggestionPopover
│   │   │   ├── money/                    # InrAmount (tabular-nums display only)
│   │   │   └── data-table/               # Compact row-based TanStack Table wrapper
│   │   ├── features/                     # Feature-sliced UI, API client hooks, Zod schemas
│   │   │   ├── auth/
│   │   │   ├── dashboard/
│   │   │   ├── daily-collection/         # Includes independent row submission queue
│   │   │   ├── loans/                    # Inline person+loan form & + repeat loan dialog
│   │   │   ├── ledger/
│   │   │   ├── reports/
│   │   │   └── settings/
│   │   └── lib/
│   │       ├── api-client.ts             # fetch wrapper (credentials: 'same-origin', headers)
│   │       ├── format-inr.ts             # Pure display formatter (en-IN, string → ₹1,00,000)
│   │       ├── format-date.ts            # Pure "YYYY-MM-DD" IST display helpers (no UTC shift)
│   │       └── kannada-transliterate.ts  # Offline English→Kannada phonetic engine
│   └── tests/                            # Component tests (Vitest/RTL) + Playwright E2E
│
└── backend/                              # Render root directory (Python 3.12 + FastAPI)
    ├── Dockerfile                        # Installs tzdata, non-root user, uvicorn
    ├── pyproject.toml
    ├── alembic.ini
    ├── alembic/
    │   ├── env.py                        # Uses MIGRATION_DATABASE_URL + NullPool
    │   └── versions/                     # Ordered migrations (0001_... to 000N_...)
    ├── app/
    │   ├── main.py                       # App factory, middleware, exception handlers, routers
    │   ├── cli.py                        # create-owner, verify-invariants, backup checks
    │   ├── core/
    │   │   ├── config.py                 # Pydantic BaseSettings (env vars)
    │   │   ├── db.py                     # SQLAlchemy engine/session factory (pooler-safe!)
    │   │   ├── clock.py                  # Asia/Kolkata business date helper
    │   │   ├── errors.py                 # AppError hierarchy & IntegrityError constraint mapper
    │   │   ├── logging.py                # Structured JSON logger + secret scrubbing
    │   │   ├── middleware.py             # Request-ID, CSRF Origin check, security headers
    │   │   ├── money.py                  # Strict Decimal parsing, ROUND_HALF_UP, JSON serializer
    │   │   └── unicode_utils.py          # Kannada NFC normalization & whitespace cleanup
    │   └── modules/
    │       ├── auth/                     # router.py, schemas.py, service.py, models.py, security.py
    │       ├── settings/                 # router.py, schemas.py, service.py, models.py
    │       ├── persons/                  # router.py, schemas.py, service.py, models.py, repository.py
    │       ├── calculations/             # engine.py (pure Decimal functions — zero DB/HTTP!)
    │       ├── loans/                    # router.py, schemas.py, service.py, models.py, repository.py
    │       ├── collections/              # router.py, schemas.py, service.py, models.py, repository.py
    │       ├── closures/                 # router.py, schemas.py, service.py, models.py, repository.py
    │       ├── ledger/                   # router.py, schemas.py, service.py, repository.py
    │       ├── reports/                  # router.py, schemas.py, service.py, repository.py, csv_export.py
    │       ├── audit/                    # router.py, schemas.py, service.py, models.py
    │       └── idempotency/              # service.py, models.py
    └── tests/
        ├── unit/                         # Pure calculation, Unicode, IST, CSV escaping tests
        ├── integration/                  # Real PostgreSQL 17.12 Docker tests (constraints, locks, migrations)
        └── conftest.py
```

---

## 3. Enforced Dependency Rules

1. **No business math in UI:** Frontend preview on the New Loan form may compute an approximate preview for responsiveness, labeled *"Preview — server confirms on save"*, using integer/string-safe helpers; FastAPI `modules/calculations/engine.py` is the **sole authoritative source** of persisted amounts, balances, percentages, and completion adjustments.
2. **No raw SQL in routers:** FastAPI `router.py` files only validate DTOs, check auth dependencies, call `service.py`, and return response models. All SQL/ORM queries reside in `repository.py`.
3. **Pure domain leaf module:** `modules/calculations/` MUST NOT import `sqlalchemy`, `fastapi`, `os`, or `app.core.db`. Every formula is 100% unit-testable in milliseconds without a database.
4. **No cross-module table writes:** Only a module's own `service.py`/`repository.py` mutates its owned tables (e.g., `closures` calls `loans` service to flip status rather than writing `loans` directly; all modules call `audit.service.record_event(session, ...)` inside the active DB transaction).
5. **No `float` in financial code paths:** Enforce via Ruff/lint rule review + Pydantic strict `MoneyAmount` annotated type (`Decimal`, rejecting Python `float` instances and >2 decimal places) + PostgreSQL `NUMERIC(14,2)`.
6. **No `lazy="select"` N+1 queries:** Use explicit `selectinload`/`joinedload` or dedicated CTE queries in `repository.py` (`data-n-plus-one.md`).
7. **Navigation constraint:** Sidebar/top nav has **EXACTLY 6 items**: `Dashboard`, `Daily Collection`, `All Loans`, `Ledger`, `Reports`, `Settings`. No separate People Management route or nav item.

---

## 4. Kannada Phonetic Transliteration Architecture

The operator uses an **English QWERTY keyboard**, while borrower names are written in **Kannada** for the business owner (`"but laptop is of engilish keyboard how we can write it in kannada"`).

### Design: Zero-Latency Offline Client Helper + Server Canonical NFC Normalization

```mermaid
flowchart LR
    Key["User types English\n(e.g., 'ramesh' or 'angadi')"]
    Mode{"Input Mode"}
    Native["Native OS Keyboard\n(Direct Kannada Unicode)"]
    Engine["Client Phonetic Engine\n(kannada-transliterate.ts)\nDeterministic rule-based offline map"]
    Suggest["Suggestion Popover\n(1. ರಮೇಶ್  2. ರಮೇಶ ...)\nSpace/Enter commits, Esc keeps English"]
    Payload["API Request JSON\n{ name_kn: 'ರಮೇಶ್', extra_name: 'ಅಂಗಡಿ ರಮೇಶ್',\nsearch_alias: 'ramesh angadi' }"]
    Norm["FastAPI unicode_utils.py\n1. unicodedata.normalize('NFC', s)\n2. Trim & collapse ASCII spaces\n3. Preserve ZWJ (U+200D) / ZWNJ (U+200C)\n4. Reject control chars (C0/C1)"]
    DB[("PostgreSQL persons\nname_kn, extra_name,\nsearch_alias, search_text")]

    Key --> Mode
    Mode -->|"NATIVE"| Native --> Payload
    Mode -->|"PHONETIC (default)"| Engine --> Suggest --> Payload
    Payload --> Norm --> DB
```

### Key Design Properties
- **100% Offline & Privacy-Safe:** No external Google Input Tools API call needed! Every keystroke transliterates locally in `< 1 ms` with zero network latency and zero borrower-name leakage to third-party servers.
- **Deterministic Phonetic Engine:** Rule-based Kannada barakhadi/akshara syllable parser (vowels, consonants, halant/virama `್`, ottakshara conjuncts, common name dictionary tweaks like `sh` → `ಶ`/`ಷ`, `l` → `ಲ`/`ಳ`, `ramesh` → `ರಮೇಶ್`, `mahesh` → `ಮಹೇಶ್`, `suresh` → `ಸುರೇಶ್`, `angadi` → `ಅಂಗಡಿ`, `hotel` → `ಹೋಟೆಲ್`, `gowda` → `ಗೌಡ`).
- **Seamless Coexistence with Native IMEs:** User can toggle `ಕ Phonetic` ↔ `EN / Native OS` (default controlled by `business_settings.default_kannada_input_mode`). Composition events (`onCompositionStart` / `onCompositionEnd`) bypass interception so native Windows/macOS/Android/iOS Kannada keyboards work flawlessly without double-characters!
- **Dual-Script Search (`search_alias`):** When a name is entered via the phonetic helper, the client optionally attaches the typed Roman string as `search_alias` (e.g., `"ramesh angadi"`). That way, searching either `ರಮೇಶ್` **or** `ramesh` in All Loans / Daily Collection / New Loan Borrower Picker matches immediately!
- **Server-Side Canonicalization (`unicode_utils.py`):**
  - Always apply `unicodedata.normalize("NFC", text)`.
  - Trim leading/trailing whitespace and collapse repeated spaces/tabs to a single space.
  - Preserve `U+200C` (ZWNJ) and `U+200D` (ZWJ) where valid inside Indic conjuncts; strip zero-width BOM (`\ufeff`) and non-printable ASCII control chars.
  - Apply the **exact same normalization** to search query parameters before querying `persons.search_text`.
- **Font Rendering:** Self-host or load **`Noto Sans Kannada`** alongside **`Inter`** (via `next/font/google` for bundled caching + crisp fallback stack) with `tabular-nums` for rupee columns.

---

## 5. Key Cross-Cutting Data Contracts

### 5.1 Money & Dates on the Wire
```json
{
  "loan_id": 42,
  "loan_code": "LN-000042",
  "person": {
    "id": 17,
    "name_kn": "ರಮೇಶ್",
    "extra_name": "ಅಂಗಡಿ ರಮೇಶ್"
  },
  "loan_date": "2026-12-01",
  "loan_amount": "50000.00",
  "deduction_pct": "10.00",
  "deduction_amount": "5000.00",
  "disbursed_amount": "45000.00",
  "repayment_target": "50000.00",
  "default_daily_amount": "500.00",
  "recorded_collected": "40000.00",
  "completion_adjustment": "0.00",
  "accounted_settled": "40000.00",
  "remaining": "10000.00",
  "collection_pct": "80.00",
  "status": "ACTIVE",
  "version": 4
}
```
- **Dates:** Always ISO-8601 `"YYYY-MM-DD"` strings for IST business dates; UTC ISO-8601 with `Z` (e.g., `"2026-12-24T16:15:02Z"`) for audit timestamps.
- **Money:** Always fixed 2-decimal strings — **never** JSON numbers!
- **Headers:** `Idempotency-Key` (required on mutating financial writes), `X-Requested-With: FinanceLedger` (CSRF defense), `X-Request-ID` (correlation).
