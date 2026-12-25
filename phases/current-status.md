# Current Project Status

**Last updated:** 2026-12-25 (UTC)  
**Repository:** `VinayakaK2/Finance` (`main`)  
**Overall status:** Application complete, verified locally (`pytest` 26/26, `vitest` 37/37, live Playwright E2E `ALL_E2E_PASSED`, Security R2 `0 open P0/P1/P2`, Code Review R2 all P1/P2 closed, backup/restore drill PASS), Supabase PG (`dudvuoinkdyetcipwknf`) migrated and RLS-locked, **Vercel frontend deployed live** (`https://finance-ledger-wheat.vercel.app`), **Render backend awaiting human setup/secrets** (`render.yaml` & `backend/Dockerfile` verified).

---

## Phase Status Summary

| Phase | Name | Status | Evidence / Notes |
|---|---|---|---|
| Phase 0 | Workspace Inspection & Business Rule Finalization | Done | Inspected repo & chat export (`Ledger Software.txt` absent); `docs/business/*` complete (`open-questions.md` lists `OQ-01`–`OQ-19`) |
| Phase 1 | Product Specification | Done | `docs/product/*`, `docs/decisions/decision-ledger.md`, `phases/phases.md` complete |
| Phase 2 | Architecture & Database Design | Done | `docs/database/database-schema.md`, `docs/architecture/*`, `docs/api/api-contracts.md` locked |
| Phase 3 | UI/UX Design | Done | `docs/design/design-system.md`, `docs/design/page-design.md` complete |
| Phase 4 | Application Foundation | Done | `backend/` (FastAPI, SQLAlchemy 2.x, Alembic), `frontend/` (Next.js 16, TS strict, Tailwind 4), `backend/Dockerfile`, `render.yaml`, `.gitignore`, `.env.example`, `scripts/*` |
| Phase 5 | Authentication & Security | Done | Argon2id, DB-backed SHA-256 `__Host-fl_session` cookies, CSRF checks, `TrustedHostMiddleware`, rate limiting, `must_change_password` server enforcement, Owner protection, RLS lockdown |
| Phase 6 | Person & Loan Management | Done | Inline borrower + loan creation (no People page), `+` repeat loan action, offline English→Kannada phonetic typing + IME safety, dynamic duration |
| Phase 7 | Financial Calculation Engine | Done | Pure leaf `Decimal` math (`ROUND_HALF_UP`), `NUMERIC(14,2)`, fixed 2-decimal JSON strings, zero floats across backend & frontend |
| Phase 8 | Daily Collection | Done | Flat table rows, auto IST date, prefilled amount + `+` + custom, default Paid / `Not Paid` (`₹0`) toggle, confirm modal, independent per-row persistence + `Retry Failed (N)` + idempotency |
| Phase 9 | Ledger & Collection History | Done | All Loans, Loan Detail w/ `Show superseded`, Backdated entries, 3-step audited supersede corrections, unified Ledger |
| Phase 10 | Completion & Reconciliation | Done | Separate non-cash `completion_adjustments` (zero fake entries/interest), checkbox confirmation, Owner-only policy-gated reopen |
| Phase 11 | Dashboard & Reports | Done | Plain-text Dashboard (no Today's Collection / progress bars / charts), 7 reports + full-filter formula-safe UTF-8 BOM CSV exports |
| Phase 12 | Full-System Quality Audit | Done | Backend `pytest` **26/26** (90% cov), Frontend `vitest` **37/37**, `tsc`/`eslint`/`next build` PASS, Docker build PASS, live Playwright E2E **ALL_E2E_PASSED** (`TC-M01`–`TC-M12`), Security R2 **0 open P0/P1/P2**, Code Review R2 **all P1/P2 closed**, backup/restore drill PASS (`invariant_diff=0.00`), secret scan PASS |
| Phase 13 | Production Deployment & Handover | Human Boundary | **Supabase PG (`dudvuoinkdyetcipwknf`):** migrations `0001_initial_schema` & `0002_immutability_triggers` applied & verified (11 tables, RLS enabled, 0 policies, 6 triggers). **Vercel (`finance-ledger`):** deployed `READY` at `https://finance-ledger-wheat.vercel.app` (`/login` 200, `/icon.svg` 200, CSP+HSTS verified; `/api/v1/health/live` safely returns `PROXY_MISCONFIGURED` until `BACKEND_INTERNAL_URL` is set). **Render:** `render.yaml` & `backend/Dockerfile` ready; requires human account login, secret entry, Owner creation, and wiring `BACKEND_INTERNAL_URL` back to Vercel. |

---

## Verified Local Checks (2026-12-25)

- `backend/.venv/bin/pytest backend/tests --cov=backend/app`: **26/26 passed** (90% coverage)
- `frontend` `npm test` (`vitest run`): **37/37 passed** (11/11 files)
- `frontend` `npm run typecheck` (`tsc --noEmit`): **0 errors**
- `frontend` `npm run lint` (`eslint .`): **0 errors, 1 warning** (`aria-description` ARIA 1.3 in `DataTable.tsx`)
- `frontend` `npm run build` (`next build`): **PASS** (14/14 routes incl. `/icon.svg`)
- `docker build -t finance-ledger-api:verify backend`: **PASS**
- Live headless Chrome Playwright E2E (`frontend/e2e/test_e2e_playwright.py`): **ALL_E2E_PASSED** (`docs/testing/test-report.md`, 7 screenshots in `docs/testing/evidence/`)
- Backup & isolated restore drill (`scripts/backup_db.sh` + `scripts/restore_verify.sh --compare-url`): **PASS** (`invariant_diff=0.00`, `overpaid_loans=0`, `non_nfc_names=0`)
- `./scripts/verify_secrets.sh --next-build`: **PASS (0 findings)**
- Supabase `dudvuoinkdyetcipwknf`: **11 tables, all `rls_enabled=true`, 0 policies, 6 triggers, `alembic_head=0002_immutability_triggers`**

---

## Remaining Human Actions / Pending Decisions

1. **Rotate exposed `SUPABASE_SECRET_KEY`** in Supabase Dashboard (it was shared in chat earlier; never stored in repo).
2. **Deploy FastAPI backend on Render** using `render.yaml` (`rootDir: backend`, region `frankfurt` for `eu-west-1` Supabase), supply secrets (`DATABASE_URL`, `MIGRATION_DATABASE_URL`, `SECRET_KEY`, `CSRF_SECRET_KEY`, `CORS_ORIGINS`, `ALLOWED_HOSTS`, `FRONTEND_BASE_URL`, `FORWARDED_ALLOW_IPS`, `TRUSTED_PROXY_COUNT`), and create the initial Owner account via `python -m app.cli create-owner`.
3. **Wire Vercel `BACKEND_INTERNAL_URL`** to the live Render backend URL and redeploy Vercel production.
4. **Configure encrypted nightly backups** (`scripts/backup_db.sh` + off-site storage + `age` keypair) and monthly restore drills (`scripts/restore_verify.sh`).
5. **Confirm provisional business policies** in `docs/business/open-questions.md` (`OQ-01`–`OQ-19`) and confirm Vercel Hobby vs Pro billing compliance for commercial lending use.
6. **Optional non-blocking P3 follow-ups:** `QA-P3-02`–`QA-P3-05` (`test-report.md`), streaming DB cursor for very large CSV exports, ASGI streaming body-limit wrapper, scheduled `cli.py prune-expired`, and Docker base-image digest pinning.
