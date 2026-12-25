# Execution Roadmap — 14 Phases (Phase 0 – Phase 13)

**Product:** Finance Ledger & Daily Collection Management System  
**Last Updated:** 2026-12-24  
**Rule:** Phases proceed sequentially on dependencies; no phase is marked `Complete` until its **Exit Gate** is actually verified with evidence.

---

| Phase | Name | Primary Owner(s) | Objective | Key Deliverables | Depends On | Exit Gate |
|---|---|---|---|---|---|---|
| **Phase 0** | **Discovery, Audit & Grounding** | Coordinator, Analyst, Docs | Audit repo, transcript annotations, cloud accounts/resources, and missing artifacts; align constraints. | Repo audit, transcript annotation extraction, missing file log (`Ledger Software.txt`, `image.webp`), stack verification (Vercel/Render/Supabase PG 17.12). | — | All source material reviewed; conflicting AI drafts identified and logged. |
| **Phase 1** | **Product, Domain & Requirements Spec** | Analyst, Docs | Freeze product scope, functional/non-functional requirements, business rules, open questions, edge cases, and ADRs. | `docs/business/*`, `docs/product/*`, `docs/decisions/decision-ledger.md`, `phases/phases.md`, `phases/current-status.md`. | Phase 0 | PRD, scope, FRs, NFRs, flows, ACs, ADRs cross-referenced; critical open questions flagged for owner sign-off. |
| **Phase 2** | **Architecture, DB Design, UX & Infra Blueprint** | DB Architect, UX Designer, DevOps, QA | Design Modular Monolith, PG 17 schema, RLS, API contracts, Kannada UX specs, infra report, and test strategy. | `docs/database/database-schema.md`, `docs/architecture/*`, `docs/design/*`, `docs/deployment/infrastructure-requirements.md`, `.env.example`, `docs/testing/testing-strategy.md`. | Phase 1 | Canonical money type locked; auth strategy decided; schema, RLS, pooler, and UI wireframes approved before code/migrations. |
| **Phase 3** | **Project Scaffolding & CI Foundation** | DevOps, Backend, Frontend | Initialize `backend/` (FastAPI + SQLAlchemy + Alembic + Pydantic) and `frontend/` (Next.js + TS + Tailwind + shadcn/ui + RHF + Zod + TanStack), Docker PG 17 local test setup, lint/typecheck. | Repo scaffold, `backend/Dockerfile`, `render.yaml`, health endpoints (`/health`, `/health/ready`), `Noto Sans Kannada` + `Inter` fonts, 6-item app shell skeleton. | Phase 2 | Backend & frontend build/lint/typecheck pass; isolated local PG 17 starts cleanly; zero secrets committed. |
| **Phase 4** | **Database Schema, Migrations & RLS Lockdown** | DB Architect, Backend | Implement Alembic initial migration with all tables, `CHECK` constraints, `ON DELETE RESTRICT`, partial unique indexes, `pg_trgm`/Kannada search support, and Supabase RLS lockdown. | Alembic revision(s), SQLAlchemy models, migration up/down test script, RLS policy SQL, seed script (synthetic dev/test data only). | Phase 3 | `upgrade head` and `downgrade` pass on local PG 17; constraint violation tests pass; RLS locked down when applied to staging/Supabase. |
| **Phase 5** | **Authentication, Security & Settings Module** | Backend, Frontend | Build auth (`login`/`logout`/session check/RBAC), rate limiting, strict CORS, security headers, audit logger, and Settings API + UI (`business_settings`). | `/auth/*`, `/settings`, Login UI, Session-expired handler, Settings UI, Auth security unit/integration tests. | Phase 4 | Unauthenticated requests blocked (`401`); RBAC enforced; passwords hashed; zero secrets in client bundle. |
| **Phase 6** | **Financial Calculation Engine & Combined Person/Loan Module** | Backend, Frontend | Implement deterministic decimal/paise calculation service, NFC normalization, offline Kannada phonetic input component, combined `+ New Loan` (inline borrower), repeat `+`, All Loans table, Loan Detail shell. | `calculations` module + unit tests, `/persons`, `/loans`, Kannada transliteration component + unit tests, `+ New Loan` modal, All Loans table (row-based, filter/sort/pagination). | Phase 5 | `E2E-01`, `E2E-05`, dynamic duration, and rounding unit tests pass; no floats anywhere; no People Management page. |
| **Phase 7** | **Daily Collection Engine (Core Nightly Workflow)** | Backend, Frontend | Implement Daily Collection table (auto IST date, prefilled default, `+` / custom, Paid default / `Not Paid` toggle), Confirmation Modal, independent per-row persistence, idempotency keys, retry UX. | `/collections/daily`, `POST /collections`, idempotency handling, Daily Collection UI + keyboard shortcuts + partial-failure retry UI. | Phase 6 | `E2E-02`, `E2E-03`, `E2E-04`, `E2E-08`, `E2E-09` pass against real PG 17 (saved rows stay saved when 1 row fails!). |
| **Phase 8** | **Backdated Entries & Audited Corrections** | Backend, Frontend | Implement backdated entry drawer/validation (`collection_date` vs `created_at`, `is_backdated`), Loan Detail Payment History, immutable supersede correction flow + mandatory reason + audit logging. | Backdated flow, `POST /collections/{id}/correct`, Payment History table, Audited Correction modal, supersede trail display. | Phase 7 | `E2E-06`, overpayment guard, and supersede audit preservation pass; old entries preserved and balances exact. |
| **Phase 9** | **Loan Completion & Reconciliation** | Backend, Frontend | Implement `Mark Completed & Reconcile` workflow with `SELECT ... FOR UPDATE`, separate `completion_adjustments` record (NO fake entries/interest), exclusion from Daily Collection, status history. | `/loans/{id}/complete`, Completion Modal with explicit checkbox + reason, completed state lock, concurrent race handling. | Phase 8 | `E2E-07` and `E2E-10` pass: ₹40k recorded + ₹10k adjustment = ₹50k accounted, ₹0 remaining, 0 fake entries created. |
| **Phase 10** | **Unified Ledger, Dashboard & Reports (CSV Export)** | Backend, Frontend | Build single-SQL Dashboard aggregation (plain text only, no Today's Collection, no bars/charts), Unified Ledger chronological table, all 7 Reports + sanitized UTF-8 BOM CSV export. | `/dashboard`, `/ledger`, `/reports/*` + CSV streaming endpoint, Dashboard UI, Ledger UI, Reports UI. | Phase 9 | Zero N+1 queries; Dashboard strictly omits Today's Collection/bars/charts; CSV matches filters, opens Kannada in Excel, sanitizes formula prefixes. |
| **Phase 11** | **Comprehensive QA, Security & Backup/Restore Verification** | QA, DevOps | Execute full testing pyramid: Pytest unit + PG 17 integration + Vitest/RTL + Playwright E2E (all 12 scenarios), accessibility audit (WCAG AA), Kannada visual check, `pg_dump` → isolated restore drill. | Test reports, screenshots (desktop + mobile Kannada), defect triage closure (0 P0/P1 open), `pg_dump`/restore parity report (`E2E-12`). | Phase 10 | All 12 mandatory E2E scenarios (`E2E-01`–`E2E-12`) PASS; secret scan clean; zero open P0/P1 defects. |
| **Phase 12** | **Cloud Deployment & Production Readiness** | DevOps, Human Owner | Apply approved migrations to Supabase PG (`dudvuoinkdyetcipwknf`), deploy Render FastAPI backend (`render.yaml`, private env vars), deploy Vercel Next.js frontend, rotate previously shared Supabase key, configure backups/monitoring, run prod smoke tests. | Live HTTPS URLs, verified CORS/cookies/RLS, rotated credentials checklist, human deployment runbook completed, smoke test evidence. | Phase 11 | Prod login → create synthetic smoke check (or clean DB) → health checks green; secrets rotated; RLS enabled on Supabase `public`. |
| **Phase 13** | **Handover, Operator Walkthrough & Post-Launch Stabilization** | Docs, Owner, Operator | Conduct real nightly workflow walkthrough with operator (laptop English keyboard → Kannada) and owner (Kannada readability), verify < 5 min nightly target, document ops runbook & backlog for post-MVP enhancements. | Updated `current-status.md`, operator quick-start guide, backup drill schedule, prioritized v1.1 backlog. | Phase 12 | Owner sign-off on live nightly usage; ongoing backup verification scheduled; Supabase inactivity monitoring noted. |

---

## Dependency Overview

```mermaid
flowchart LR
    P0["P0 Discovery"] --> P1["P1 Product & Domain"]
    P1 --> P2["P2 Arch / DB / UX / Infra / QA"]
    P2 --> P3["P3 Scaffold"]
    P3 --> P4["P4 DB Migrations & RLS"]
    P4 --> P5["P5 Auth & Settings"]
    P5 --> P6["P6 Calc + New Loan + All Loans"]
    P6 --> P7["P7 Daily Collection"]
    P7 --> P8["P8 Backdated + Corrections"]
    P8 --> P9["P9 Completion & Reconcile"]
    P9 --> P10["P10 Ledger + Dashboard + Reports"]
    P10 --> P11["P11 Full QA + Backup Drill"]
    P11 --> P12["P12 Prod Deploy"]
    P12 --> P13["P13 Handover & Stabilize"]
```

> **Note:** Remember to update [`current-status.md`](./current-status.md) honestly after every milestone—never mark a phase complete until its Exit Gate evidence exists.
