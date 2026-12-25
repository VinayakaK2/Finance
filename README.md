# Finance Ledger & Daily Collection Management System

A production-ready digital ledger and daily collection application built for a private daily-collection lending business, with **Kannada** borrower name support, offline **English → Kannada phonetic typing**, exact decimal financial math, independent per-row daily collection persistence, audited corrections, and manual loan completion reconciliation.

## Architecture

```text
User's Browser
    |  HTTPS (first-party HttpOnly session cookies)
    v
Next.js 16 Frontend  (Vercel — rootDir: frontend/)
    |  Same-origin BFF proxy: /api/v1/[...path]
    v
FastAPI Modular Monolith  (Render — rootDir: backend/, Docker)
    |  SQLAlchemy 2.x + psycopg v3 (NUMERIC(14,2), Decimal, RLS lockdown)
    v
Supabase PostgreSQL 17  (dudvuoinkdyetcipwknf, eu-west-1)
```

The browser never connects directly to PostgreSQL or Supabase. All financial calculations, validations, state transitions, and audit writes execute authoritatively inside FastAPI.

## Key Features

- **Exact 6-item navigation:** `Dashboard`, `Daily Collection`, `All Loans`, `Ledger`, `Reports`, `Settings` (no separate People Management or Completed Loans top-level pages).
- **Combined Borrower + Loan Creation:** Create a new borrower inline while adding their first loan; use the `+` icon next to any borrower to add additional independent loans under the same person ID.
- **Offline Kannada Phonetic Input:** Type English letters (e.g., `ramesh`, `angadi`) on a standard English laptop keyboard to get offline Unicode Kannada suggestions (`ರಮೇಶ್`, `ಅಂಗಡಿ`), with `KN | EN` toggle and full native OS Kannada phonetic keyboard (IME-safe) support.
- **Fast Daily Collection Table:** Flat row-based table (not cards), automatic IST (`Asia/Kolkata`) business date, prefilled default daily amount with `+` increment and custom entry, default **Paid** with single **Not Paid** (`₹0`) toggle, confirmation popup, and **independent per-row saves** with `Retry Failed (N)` and idempotency keys (no all-or-nothing batch rollback).
- **Dynamic Duration:** Outstanding balances are calculated strictly from recorded entries and adjustments — never from fixed 90/100-day formulas.
- **Completion & Reconciliation:** Closing a loan with missed entries (e.g., `₹40,000` recorded out of `₹50,000`) records the `₹10,000` gap as a separate non-cash `completion_adjustments` record — never fake daily entries or fake interest.
- **Audited Corrections & History:** Append-only `audit_logs` and `loan_status_history`, column-level immutability triggers (`0002_immutability_triggers`), and 3-step supersede corrections preserving original entries.
- **7 Reports & Safe CSV Exports:** Date-wise collection, monthly collection, active outstanding, completed loans, not-paid history, loan-wise collection, and reconciliation reports with filter-matched UTF-8 BOM CSV exports neutralized against formula injection.

## Local Development

### Prerequisites
- Python `3.12+`
- Node.js `22+`
- Docker `24+` (for isolated PostgreSQL 17)

### 1. Start Isolated PostgreSQL 17
```bash
./scripts/start_test_pg.sh
```
This launches `postgres:17` (`en_US.UTF-8`) on `127.0.0.1:55432` without touching Supabase.

### 2. Configure & Run Backend (`backend/`)
Copy `.env.example` to `backend/.env` (never commit `.env`), set `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `SECRET_KEY`, and `CSRF_SECRET_KEY`, then:
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
alembic upgrade head
python -m app.cli create-owner --username owner --display-name "Owner" --email owner@example.com
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 3. Configure & Run Frontend (`frontend/`)
Set `BACKEND_INTERNAL_URL=http://127.0.0.1:8000` in `frontend/.env.local`, then:
```bash
cd frontend
npm install
npm run dev
```
Open `http://127.0.0.1:3000`.

## Running Tests & Checks

```bash
# Backend unit & PG17 integration tests
backend/.venv/bin/pytest backend/tests --cov=backend/app

# Backend lint
backend/.venv/bin/ruff check --ignore E501 backend/app backend/tests

# Frontend unit/component tests, typecheck, lint, build
cd frontend && npm test && npm run typecheck && npm run lint && npm run build

# Live Playwright E2E (against local FastAPI + Next.js + isolated PG17)
# See docs/testing/test-report.md and frontend/e2e/test_e2e_playwright.py

# Secret scan (repo + .next build)
./scripts/verify_secrets.sh --next-build

# Backup & isolated restore verification
./scripts/backup_db.sh --db-url "$DATABASE_URL" --out-dir ./backups
./scripts/restore_verify.sh --backup ./backups/<file>.dump --compare-url "$DATABASE_URL"
```

## Documentation Index

- **Product:** [PRD.md](docs/product/PRD.md), [product-scope.md](docs/product/product-scope.md), [functional-requirements.md](docs/product/functional-requirements.md), [non-functional-requirements.md](docs/product/non-functional-requirements.md), [user-flows.md](docs/product/user-flows.md), [acceptance-criteria.md](docs/product/acceptance-criteria.md)
- **Business Rules:** [business-rules.md](docs/business/business-rules.md), [open-questions.md](docs/business/open-questions.md), [edge-cases.md](docs/business/edge-cases.md)
- **Architecture & DB:** [system-design.md](docs/architecture/system-design.md), [architecture.md](docs/architecture/architecture.md), [data-flow.md](docs/architecture/data-flow.md), [database-schema.md](docs/database/database-schema.md), [api-contracts.md](docs/api/api-contracts.md)
- **Design & UX:** [design-system.md](docs/design/design-system.md), [page-design.md](docs/design/page-design.md)
- **Quality & Security:** [testing-strategy.md](docs/testing/testing-strategy.md), [test-report.md](docs/testing/test-report.md), [code-review.md](docs/testing/code-review.md), [security-audit.md](docs/security/security-audit.md)
- **Operations & Deployment:** [infrastructure-requirements.md](docs/deployment/infrastructure-requirements.md), [USER_GUIDE.md](docs/USER_GUIDE.md), [decision-ledger.md](docs/decisions/decision-ledger.md), [phases.md](phases/phases.md), [current-status.md](phases/current-status.md)