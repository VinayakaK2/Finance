# Current Project Status

**Last updated:** 2026-12-25 (UTC)  
**Repository:** `VinayakaK2/Finance` (`main`)  
**Overall status:** **LIVE END-TO-END.** Frontend live on **Vercel** (`https://finance-ledger-wheat.vercel.app`), backend live on **Render** (`https://finance-ledger-api-g5iu.onrender.com`, `free`, `frankfurt`), database migrated & RLS-locked on **Supabase PostgreSQL 17** (`okyhzhkqnmsdwjodvlsu`, `eu-west-2`, Supavisor Session Pooler `:5432`).

---

## Phase Status Summary

| Phase | Name | Status | Evidence / Notes |
|---|---|---|---|
| Phase 0 | Workspace Inspection & Business Rule Finalization | Done | Inspected repo & chat export (`Ledger Software.txt` absent); `docs/business/*` complete (`open-questions.md` lists `OQ-01`–`OQ-19`) |
| Phase 1 | Product Specification | Done | `docs/product/*`, `docs/decisions/decision-ledger.md`, `phases/phases.md` complete |
| Phase 2 | Architecture & Database Design | Done | `docs/database/database-schema.md`, `docs/architecture/*`, `docs/api/api-contracts.md` locked |
| Phase 3 | UI/UX Design | Done | `docs/design/design-system.md`, `docs/design/page-design.md` complete |
| Phase 4 | Application Foundation | Done | `backend/` (FastAPI, SQLAlchemy 2.x, Alembic), `frontend/` (Next.js 16, TS strict, Tailwind 4), `backend/Dockerfile`, `render.yaml`, `.gitignore`, `.env.example`, `scripts/*` |
| Phase 5 | Authentication & Security | Done | Argon2id, DB-backed SHA-256 `__Host-fl_session` cookies, CSRF checks, `TrustedHostMiddleware`, rate limiting, `must_change_password` server + `MustChangePasswordGate` UI enforcement, Owner protection, RLS lockdown |
| Phase 6 | Person & Loan Management | Done | Inline borrower + loan creation (no People page), `+` repeat loan action, offline English→Kannada phonetic typing + IME safety, dynamic duration |
| Phase 7 | Financial Calculation Engine | Done | Pure leaf `Decimal` math (`ROUND_HALF_UP`), `NUMERIC(14,2)`, fixed 2-decimal JSON strings, zero floats across backend & frontend |
| Phase 8 | Daily Collection | Done | Flat table rows, auto IST date, prefilled amount + `+` + custom, default Paid / `Not Paid` (`₹0`) toggle, confirm modal, independent per-row persistence + `Retry Failed (N)` + idempotency |
| Phase 9 | Ledger & Collection History | Done | All Loans, Loan Detail w/ `Show superseded`, Backdated entries, 3-step audited supersede corrections, unified Ledger |
| Phase 10 | Completion & Reconciliation | Done | Separate non-cash `completion_adjustments` (zero fake entries/interest), checkbox confirmation, Owner-only policy-gated reopen |
| Phase 11 | Dashboard & Reports | Done | Plain-text Dashboard (no Today's Collection / progress bars / charts), 7 reports + full-filter formula-safe UTF-8 BOM CSV exports |
| Phase 12 | Full-System Quality Audit | Done | Backend `pytest` **26/26** (90% cov), Frontend `vitest` **37/37**, `tsc`/`eslint`/`next build` PASS, Docker build PASS, live Playwright E2E **ALL_E2E_PASSED** (`TC-M01`–`TC-M12`), Security R2 **0 open P0/P1/P2**, Code Review R2 all P1/P2 closed, backup/restore drill PASS (`invariant_diff=0.00`), secret scan PASS |
| Phase 13 | Production Deployment & Handover | Done (Live) | **Supabase PG (`okyhzhkqnmsdwjodvlsu`, `eu-west-2`):** migrations `0001_initial_schema` & `0002_immutability_triggers` applied & verified (11 tables, RLS enabled, 0 policies, 6 triggers, initial `owner` bootstrapped w/ `must_change_password=true`). **Render (`finance-ledger-api`, `srv-dcnalqtckfvc73db22v0`, `frankfurt`, `free`):** live at `https://finance-ledger-api-g5iu.onrender.com` via Supavisor Session Pooler (`aws-1-eu-west-2.pooler.supabase.com:5432`, `sslmode=require`). **Vercel (`finance-ledger`):** live at `https://finance-ledger-wheat.vercel.app` with `BACKEND_INTERNAL_URL` wired; live HTTPS smoke test PASS (`health/ready=200`, login/cookie/CSRF/`must_change_password` gate/logout/all 8 routes=200). |

---

## Verified Checks (2026-12-25)

- `backend/.venv/bin/pytest backend/tests --cov=backend/app`: **26/26 passed** (90% coverage)
- `frontend` `npm test` (`vitest run`): **37/37 passed** (11/11 files)
- `frontend` `npm run typecheck` (`tsc --noEmit`): **0 errors**
- `frontend` `npm run lint` (`eslint .`): **0 errors, 1 warning** (`aria-description` ARIA 1.3 in `DataTable.tsx`)
- `frontend` `npm run build` (`next build`): **PASS** (14/14 routes incl. `/icon.svg`)
- `docker build -t finance-ledger-api:verify backend`: **PASS**
- Live headless Chrome Playwright E2E (`frontend/e2e/test_e2e_playwright.py`): **ALL_E2E_PASSED** (`docs/testing/test-report.md`, 7 screenshots in `docs/testing/evidence/`)
- Backup & isolated restore drill (`scripts/backup_db.sh` + `scripts/restore_verify.sh --compare-url`): **PASS** (`invariant_diff=0.00`, `overpaid_loans=0`, `non_nfc_names=0`)
- `./scripts/verify_secrets.sh --next-build`: **PASS (0 findings)**
- Live Production Supabase `okyhzhkqnmsdwjodvlsu` (`eu-west-2`): **11 tables, all `rls_enabled=true`, 0 policies, 6 triggers, `alembic_head=0002_immutability_triggers`**
- Live Production Stack Smoke Test: **`health/live=200`, `health/ready=200` (Render & Vercel BFF), `__Host-fl_session` HttpOnly/Secure/SameSite=Lax cookie, `403 PASSWORD_CHANGE_REQUIRED` gate, logout=`200`, all 8 routes=`200`**

---

## Post-Launch Operational Follow-Ups

1. **Change temporary `owner` password immediately** on first login via the built-in `Set Your New Password` gate.
2. **Consider upgrading Render `free` → `0.5c-512mb` (`\$7/mo`)** once live in daily use to eliminate 15-min idle sleep (~1 min cold start), and confirm Vercel Hobby vs Pro billing compliance for commercial lending use.
3. **Configure encrypted nightly backups** (`scripts/backup_db.sh` + off-site storage + `age` keypair) and monthly restore drills (`scripts/restore_verify.sh`).
4. **Confirm provisional business policies** in `docs/business/open-questions.md` (`OQ-01`–`OQ-19`).
5. **Optional non-blocking P3 follow-ups:** `QA-P3-02`–`QA-P3-05` (`test-report.md`), streaming DB cursor for very large CSV exports, ASGI streaming body-limit wrapper, scheduled `cli.py prune-expired`, and Docker base-image digest pinning.
