# Security & Reliability Audit — Finance Ledger & Daily Collection Management System

> **Auditor:** Agent 9 — Security & Reliability Auditor (`security`)  
> **Mode:** Independent, adversarial, **READ-ONLY** audit (no source, test, migration, or script files modified)  
> **Scope:** Part 1 (`backend/`, `docs/api/api-contracts.md`, `scripts/`, `render.yaml`, `.env.example`, `.gitignore`, `Dockerfile`) + Part 2 (`frontend/` incl. BFF proxy `src/app/api/v1/[...path]/route.ts` and `.next/static` build output)  
> **Audit Date:** 2026-12-25  
> **Secret Scan Result:** `./scripts/verify_secrets.sh --next-build` → **PASS (0 findings)**

---

## 1. Executive Summary

| Severity | Count | Backend (`@backend`) | Frontend (`@frontend`) | DevOps/Scripts (`@devops`) | Shared / Multi-owner |
|---|---:|---:|---:|---:|---:|
| **P0 (Blocker)** | **0** | 0 | 0 | 0 | 0 |
| **P1 (Critical)** | **5** | 3 | 0 | 1 | 1 (`@frontend` + `@devops`) |
| **P2 (Major)** | **11** | 8 | 2 | 1 | 0 |
| **P3 (Minor)** | **10** | 6 | 2 | 1 | 1 (`@devops` + `@backend`) |
| **INFO** | **7** | 5 | 0 | 1 | 1 (`@backend` + `@frontend`) |
| **Total** | **33** | 22 | 4 | 4 | 3 |

**Overall Posture:** Strong baseline architecture — zero SQL injection, zero raw JSON float acceptance in money paths, Argon2id password hashing, 256-bit opaque session tokens stored as SHA-256 digests, strict `ENABLE ROW LEVEL SECURITY` + `REVOKE ALL` on all 10 application tables and `alembic_version`, `ON DELETE RESTRICT` on every foreign key, consistent `persons → loans → collection_entries/completion_adjustments` locking hierarchy, zero XSS sinks (`dangerouslySetInnerHTML`/`innerHTML`), zero `localStorage`/`sessionStorage` token storage, and clean secret scans across repo + `.next/static`.

**Highest-priority items requiring remediation before production launch:**
1. **`SEC-01` (`P1`, `@frontend` + `@devops`)**: BFF proxy strips `; Secure` from `Set-Cookie` based on an untrusted `X-Forwarded-Proto` header.
2. **`SEC-02` (`P1`, `@backend`)**: Login rate limiter trusts first hop of `X-Forwarded-For` (spoofable bypass) and retains expired keys indefinitely (512 MB OOM risk).
3. **`SEC-03` (`P1`, `@backend`)**: Production config validator allows wildcard `*` CORS origins (Starlette `1.10.0` reflects arbitrary origins with `Allow-Credentials: true`), omits `CSRF_SECRET_KEY` check, and does not enforce TLS `sslmode=require`.
4. **`SEC-04` (`P1`, `@backend`)**: Pre-auth user enumeration & lockout DoS on `/auth/login`, race on `failed_login_attempts`, stale counter re-lockout, and unauthenticated `audit_logs` write amplification.
5. **`REL-01` (`P1`, `@devops`)**: `scripts/restore_verify.sh` references non-existent column `persons.display_name` (actual column `name_kn`), silently skipping the financial reconciliation invariant check while still reporting `PASS`.

---

## 2. Audit Checklist Status

| Domain | Status | Key Verification Notes |
|---|---|---|
| **1. Authentication & Sessions** | **PASS w/ Findings** | Argon2id (`t=2, m=19456, p=1`), `secrets.token_urlsafe(32)` (256-bit entropy), SHA-256 storage, `HttpOnly`/`SameSite=Lax`/`Path=/`, rotation on login (`prior_raw_token` revoked) and password change (`revoke_all_user_sessions`), revocation on logout & user deactivation. Issues: `SEC-01`, `SEC-02`, `SEC-04`, `SEC-08`, `SEC-09`, `SEC-16`, `SEC-17`. |
| **2. Authorization & RBAC** | **PASS** | Every route in `backend/app/modules/*/router.py` enforces `get_current_user` / `get_current_session` / `require_role("OWNER")` (see Section 5 matrix). Owner-only enforced on `/settings` PATCH, `/auth/users` GET/POST/PATCH, `/audit` GET, and `/loans/{id}/reopen` POST. Matches `docs/api/api-contracts.md` §1.5. Issues: `SEC-08`, `SEC-09`. |
| **3. CSRF & CORS** | **PASS w/ Findings** | Origin/Referer check + custom header check present on cookie-authenticated mutations; `Origin: null` rejected; `allow_credentials=True`. Issues: `SEC-03`, `SEC-06`, `SEC-07`. |
| **4. Input Validation & Injection** | **PASS w/ Findings** | Strict `Decimal` validator rejects raw JSON `float` and `bool` with `400 INVALID_DECIMAL` (`money.py:15-65`). Zero SQLi: all `text()` queries bind parameters; search uses `strpos(..., :q)` (no unescaped `ILIKE`); `sort_by` uses `_SORT_COLUMNS` allowlist (`loans/service.py:38-45,127-128`). Pydantic request schemas use `extra="forbid"`. Kannada NFC normalization strips C0/C1 control chars while preserving ZWJ/ZWNJ (`unicode_norm.py:7-18`). Issues: `SEC-10`, `SEC-12`, `SEC-19`, `SEC-23`. |
| **5. Secrets & Info Disclosure** | **PASS w/ Findings** | `./scripts/verify_secrets.sh --next-build` passed (0 findings). No tracked `.env`, `.dump`, `.sql`, `.key`, `.pem`, or `.age` files. `errors.py` maps known constraint names safely without leaking SQL/stack traces; `/health/live` & `/health/ready` return minimal JSON only. Non-root `appuser` (`uid 10001`) in `Dockerfile`. Issues: `SEC-05`, `SEC-15`, `SEC-18`, `SEC-22`. |
| **6. Database & Supabase Security** | **PASS w/ Findings** | All 10 tables + `alembic_version` (when present) enable RLS with zero `anon`/`authenticated` policies; `REVOKE ALL` executed for `PUBLIC`, `anon`, `authenticated` on schema, tables, sequences, functions, and default privileges; every FK uses `ON DELETE RESTRICT`; partial unique indexes enforce active entry/adjustment uniqueness; CHECK constraints protect money/status/balance invariants; consistent `FOR UPDATE` hierarchy prevents deadlocks. Issues: `SEC-11`, `SEC-13`, `SEC-20`. |
| **7. Reliability, Idempotency & Concurrency** | **PASS w/ Findings** | `idempotency/service.py` uses atomic `INSERT ... ON CONFLICT DO NOTHING` + `SELECT ... FOR UPDATE`, returns `409 IDEMPOTENCY_KEY_REUSED` on hash/method/endpoint mismatch and `409 IDEMPOTENCY_IN_PROGRESS` on concurrent reuse, and executes inside caller's transaction so unhandled/5xx rollbacks release the key cleanly. Collections execute per-row independent transactions. `closures/service.py:complete_loan` locks `Loan` `FOR UPDATE` and rejects stale `expected_recorded_collected` with `409 STALE_RECONCILIATION_SNAPSHOT`. `get_db()` calls `session.rollback()` on exceptions (`db.py:99-101`). Issues: `REL-01`, `SEC-12`, `SEC-13`, `SEC-20`, `SEC-21`. |
| **8. Frontend & BFF Proxy** | **PASS w/ Findings** | Zero `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `localStorage`, `sessionStorage`, open redirects (`router.push`/`replace` use static/internal routes only), or `supabase.co` references. Zero float arithmetic in `format-inr.ts` (`BigInt` paise). CSRF token kept strictly in JS memory. Issues: `SEC-01`, `SEC-05`, `SEC-14`, `SEC-24`, `SEC-25`. |

---

## 3. Detailed Findings — Part 1 (Backend, Database, Infra & Scripts)

### P1 (Critical)

#### `SEC-02` — Login rate limiter bypassed via spoofable `X-Forwarded-For` + unbounded memory leak
- **Severity:** `P1 (Critical)` | **Owner:** `@backend`
- **Location:** `backend/app/core/middleware.py:29-38`, `backend/app/core/middleware.py:41-63` (compounded by `frontend/src/app/api/v1/[...path]/route.ts:133-134`)
- **Failure / Abuse Mechanism:**
  1. `get_client_ip()` reads the **first** (leftmost) comma-separated IP from `X-Forwarded-For` (`xff.split(",", 1)[0]`). Standard reverse proxies (Render, Vercel) *append* the true client IP to the right of any client-supplied header. An attacker sending a different arbitrary `X-Forwarded-For` header per request completely bypasses the per-IP login rate limit (`login:{client_ip}`).
  2. `InMemoryRateLimiter._hits` (`defaultdict(deque)`) never removes keys whose deques expire or empty. Combined with spoofed IPs, a login spray allocates unbounded dictionary entries in Python RAM until the 512 MB Render container OOM-kills.
- **Concrete Fix:**
  - Read `request.client.host` when Uvicorn runs with `--proxy-headers` and an explicit `--forwarded-allow-ips` (matching Render's proxy/VPC), or take the trusted hop from the **right** side of `X-Forwarded-For` according to a configured `TRUSTED_PROXY_COUNT` env var.
  - Add periodic/amortized eviction in `InMemoryRateLimiter.allow()` (drop keys with empty deques and cap `len(self._hits)` with LRU/oldest-timestamp eviction, e.g., `max_keys=10_000`) and ensure the Next.js proxy does not forward unvalidated client `X-Forwarded-For` prefixes verbatim.

#### `SEC-03` — Incomplete production security validation (CORS wildcard reflection, CSRF key fallback, TLS enforcement)
- **Severity:** `P1 (Critical)` | **Owner:** `@backend`
- **Location:** `backend/app/core/config.py:72-81`, `backend/app/core/config.py:113-122`, `backend/app/core/db.py:36-37`, `backend/app/main.py:71-86`
- **Failure / Abuse Mechanism:**
  1. `_validate_prod_security()` does not reject `"*"` in `CORS_ORIGINS` / `CORS_ALLOWED_ORIGINS`. Verified directly in installed Starlette `1.10.0` (`CORSMiddleware.__init__`, `preflight_response`, and `send`): when `allow_origins=["*"]` and `allow_credentials=True`, Starlette sets `Access-Control-Allow-Credentials: true` and **explicitly reflects any attacker `Origin` header** on both preflight and simple responses.
  2. `CSRF_SECRET_KEY` is never required in production (`config.py:121` reuses `SESSION_SECRET_KEY` or falls back to the hardcoded literal `"dev-only-csrf-key-not-for-prod"`).
  3. Neither `config.py` nor `db.py` enforces TLS (`sslmode=require` / `verify-full`) in production. Moreover, `db.py:36` only applies `cfg.db_ssl_mode` if `"sslmode="` is absent from the URL, so an explicit `?sslmode=disable` in `DATABASE_URL` silently overrides `DB_SSL_MODE=require`.
- **Concrete Fix:**
  - In `_validate_prod_security()`, fail startup if: any origin in `cors_origin_list` is `"*"` or contains a wildcard/non-`https://` scheme; `csrf_secret_key` is missing, `< 32` chars, or equal to `session_secret_key`; `db_ssl_mode` is not in `{"require", "verify-ca", "verify-full"}` or `database_url`/`migration_database_url` explicitly specifies `sslmode=disable`/`allow`/`prefer`; or `session_cookie_samesite == "none"` without HTTPS.
  - Also consider validating `docs_enabled` is `False` in production (or logging a startup warning).

#### `SEC-04` — Pre-auth user enumeration, permanent-window lockout DoS, race on attempt counter & unauthenticated audit log bloat
- **Severity:** `P1 (Critical)` | **Owner:** `@backend`
- **Location:** `backend/app/modules/auth/service.py:76-141`
- **Failure / Abuse Mechanism:**
  1. **User/state enumeration:** For unknown usernames, `/auth/login` returns `401 INVALID_CREDENTIALS`. For disabled accounts (`L99-113`), it returns `403 ACCOUNT_DISABLED` *before* checking the password. For locked accounts (`L115-121`), it returns `429 ACCOUNT_LOCKED` with `retry_after_seconds` *before* checking the password. Attackers can confirm valid usernames and distinguish disabled/locked states without credentials.
  2. **Lockout TOCTOU & persistent re-lock:** `user` is queried without `.with_for_update()`, allowing concurrent login guesses to race past `login_lockout_threshold`. When `locked_until` expires, `failed_login_attempts` is **never reset** unless a login succeeds — so a single wrong guess after the 15-minute cooldown immediately re-locks the account for another 15 minutes (trivial ongoing DoS against the Owner account, especially combined with `SEC-02`).
  3. **Unauthenticated append-only DB bloat:** Every failed login (including unknown usernames) inserts a row into append-only `audit_logs` (`L85-96`, `L101-112`), and disabled-account failures attribute `actor_user_id=user.id` without authentication. Under spray traffic this fills Supabase Free's 500 MB storage quota with non-deletable rows.
- **Concrete Fix:**
  - Verify the password (or dummy hash) consistently; return generic `401 INVALID_CREDENTIALS` for disabled accounts and avoid leaking account state prior to valid credential proof (keep lockout generic or rate-limited per `(ip, username)` tuple rather than locking the entire account globally solely from anonymous guesses).
  - Lock the `User` row with `with_for_update()` before incrementing `failed_login_attempts`; when `user.locked_until is not None and user.locked_until <= now`, reset `failed_login_attempts = 0` and `locked_until = None` before checking the new attempt.
  - Do not set `actor_user_id` on unauthenticated failures; emit high-volume unknown-user login failures to structured logs (rate-limited) rather than unbounded inserts into append-only `audit_logs`.

#### `REL-01` — Backup restore verification silently skips financial reconciliation and Unicode checks
- **Severity:** `P1 (Critical)` | **Owner:** `@devops`
- **Location:** `scripts/restore_verify.sh:181-201`, `scripts/restore_verify.sh:223` (vs `backend/alembic/versions/0001_initial_schema.py:275`)
- **Failure / Abuse Mechanism:**
  - Line 182 queries `COUNT(*) FILTER (WHERE display_name ~ '[^\x00-\x7F]') FROM public.persons`, but `public.persons` has column **`name_kn`**, not `display_name`.
  - Under `\set ON_ERROR_STOP on`, `psql` aborts the entire `VERIFY_SCRIPT` (losing `FIN_TOTALS`, `invariant_diff`, `COLLECTION_META`, and `UNICODE_CHECK`). The fallback block at `L191-201` catches the error, prints table row counts only, and `L223` still prints `PASS: Isolated restore verification succeeded` with exit code `0` — creating false confidence in untested backups.
- **Concrete Fix:**
  - Replace `display_name` with `name_kn` at `scripts/restore_verify.sh:182`.
  - Remove the silent fallback that masks schema errors, fail non-zero if `FIN_TOTALS` is missing or `invariant_diff != 0.00`, and add an automated test in CI/QA asserting `restore_verify.sh` emits `FIN_TOTALS|...|invariant_diff=0.00` and `UNICODE_CHECK|`.

---

### P2 (Major)

#### `SEC-06` — `ALLOWED_HOSTS` is unenforced and CSRF origin check trusts `X-Forwarded-Host`
- **Severity:** `P2 (Major)` | **Owner:** `@backend`
- **Location:** `backend/app/main.py:57-86`, `backend/app/core/config.py:62`, `backend/app/modules/auth/dependencies.py:24-32`, `backend/app/core/security.py:102-105`
- **Failure / Abuse Mechanism:**
  - `Settings.allowed_hosts` is configured in `.env.example` and `render.yaml`, yet `TrustedHostMiddleware` is never registered in `main.py`.
  - `enforce_origin_check()` passes `request.headers.get("x-forwarded-host") or request.headers.get("host")` straight into `is_origin_allowed()`, which trusts `https://{host_lower}` / `http://{host_lower}` unconditionally. If an untrusted proxy or client influences `X-Forwarded-Host` (forwarded by `route.ts:126-130`), the same-host check accepts arbitrary origins.
- **Concrete Fix:**
  - Mount `TrustedHostMiddleware(allowed_hosts=...)` in `main.py` when `settings.is_production` (ensuring Render health check host/IP or internal probe is allowed or health endpoint is excluded).
  - Remove blind fallback to `request_host` in `is_origin_allowed()`, matching strictly against the explicit `CORS_ORIGINS` + `FRONTEND_BASE_URL` allowlist (or validate `request_host` against `ALLOWED_HOSTS` first).

#### `SEC-07` — `POST /auth/logout` omits custom CSRF header check and `is_origin_allowed` fails open on missing Origin/Referer
- **Severity:** `P2 (Major)` | **Owner:** `@backend`
- **Location:** `backend/app/modules/auth/router.py:106-133`, `backend/app/modules/auth/dependencies.py:45-58`, `backend/app/core/security.py:90-93`
- **Failure / Abuse Mechanism:**
  - `logout()` calls `enforce_origin_check()`, but does not require `X-Requested-With: FinanceLedger` or `X-CSRF-Token`. Meanwhile, `is_origin_allowed()` returns `True` when both `Origin` and `Referer` are absent (`L91-93`). Any cross-site POST context where those headers are stripped can trigger forced logout CSRF.
  - Additionally, `dependencies.py:49` accepts the static header `X-Requested-With: FinanceLedger` as an OR alternative to `verify_csrf_token()`, weakening defense-in-depth by making the per-session HMAC CSRF token unused whenever a CORS misconfiguration (see `SEC-03`) or proxy quirk permits custom headers.
- **Concrete Fix:**
  - Require `X-Requested-With: FinanceLedger` or valid `X-CSRF-Token` on `POST /auth/logout` (matching all other mutating routes; `frontend/src/lib/api-client.ts:92-96` already sends both!).
  - Require `X-CSRF-Token` on cookie-authenticated mutations once confirmed wired in all clients (keeping `X-Requested-With` as an additional AND check rather than OR fallback). Consider failing closed when `Origin` and `Referer` are both absent on cookie-authenticated browser requests.

#### `SEC-08` — `must_change_password` flag is never enforced server-side
- **Severity:** `P2 (Major)` | **Owner:** `@backend`
- **Location:** `backend/app/modules/auth/service.py:179-214`, `backend/app/modules/auth/dependencies.py:35-60`
- **Failure / Abuse Mechanism:**
  - Newly provisioned Operator accounts default to `must_change_password=True` (`auth/schemas.py:85`), and Owner password resets set it back to `True` (`auth/service.py:400`). However, no backend dependency checks `user.must_change_password`. A user with a temporary password can access all financial endpoints and mutate records without ever changing it.
- **Concrete Fix:**
  - Enforce in `get_current_session()` (or a dedicated dependency): when `auth_sess.user.must_change_password` is `True`, return `403 PASSWORD_CHANGE_REQUIRED` for all routes except `GET /auth/me`, `POST /auth/change-password`, and `POST /auth/logout`. (Also prompt a forced password-change flow in the frontend UI.)

#### `SEC-09` — Owner self-demotion / last-Owner lockout & `username`/`email` collision causing login 500
- **Severity:** `P2 (Major)` | **Owner:** `@backend`
- **Location:** `backend/app/modules/auth/service.py:77-79`, `backend/app/modules/auth/service.py:367-406`
- **Failure / Abuse Mechanism:**
  1. `update_user()` blocks self-deactivation (`L371`), but allows an Owner to demote themselves to `OPERATOR` (`L388-389`), or demote/deactivate the **last remaining active `OWNER`**. That permanently locks out Owner-only endpoints (`/settings`, `/auth/users`, `/audit`, `/reopen`) until direct SQL recovery.
  2. `authenticate_and_create_session()` queries `or_(User.username == lookup, func.lower(User.email) == lookup)` with `.scalar_one_or_none()`. Because uniqueness is separate per column, if User A's `username` equals User B's `email`, login raises `MultipleResultsFound` → `500 INTERNAL_ERROR` for both accounts.
  3. Changing a user's `role` does not revoke active sessions (mitigated for RBAC since `require_role` reads live DB role, though session revocation is recommended on privilege downgrades).
- **Concrete Fix:**
  - Lock active `OWNER` rows in `update_user()` and reject any update leaving zero active `OWNER` accounts (`422` / `409`). Revoke sessions when `role` changes.
  - Validate in `create_user`/`update_user` that `username` does not match another user's `email` (and vice versa), or query username match first with deterministic precedence (and avoid `.scalar_one_or_none()` crashing on cross-column collision).

#### `SEC-10` — CSV formula-injection sanitizer bypass via leading LF / control / Unicode whitespace
- **Severity:** `P2 (Major)` | **Owner:** `@backend`
- **Location:** `backend/app/core/csv_sanitize.py:10`, `backend/app/core/csv_sanitize.py:31-40`
- **Failure / Abuse Mechanism:**
  - `_FORMULA_PREFIXES` omits `"\n"` (`0x0A`), `"\v"` (`0x0B`), and `"\f"` (`0x0C`).
  - Line 37 uses `text.lstrip(" ")`, which strips only ASCII space (`0x20`). Values starting with a space followed by a tab/CR/LF or Unicode whitespace (`"\t"`, `"\r"`, `"\n"`, `"\u00a0"`, `"\u200b"`, `"\u2028"`, `"\ufeff"`) before `=`, `+`, `-`, or `@` (e.g., `" \t=..."`, `"\n=..."`) bypass neutralization completely.
  - Pipe (`|`) is not checked as a leading defense-in-depth trigger (relevant for legacy DDE contexts when combined with formula syntax).
- **Concrete Fix:**
  - Expand `_FORMULA_PREFIXES` to include `"\n"`, `"\v"`, `"\f"`, and optionally `"|"`.
  - Strip all Unicode whitespace and control/format characters (`unicodedata.category(c)` in `{"Zs", "Zl", "Zp", "Cc", "Cf"}` or `text.lstrip(" \t\r\n\v\f\u00a0\u200b\u200c\u200d\ufeff")`) when inspecting the first meaningful character before prepending `'`. Add unit tests for mixed whitespace + LF + Unicode space + pipe cases.

#### `SEC-11` — Missing `BEFORE UPDATE` immutability triggers on financial ledger columns
- **Severity:** `P2 (Major)` | **Owner:** `@backend`
- **Location:** `backend/alembic/versions/0001_initial_schema.py:839-846`
- **Failure / Abuse Mechanism:**
  - `collection_entries` and `completion_adjustments` have `BEFORE DELETE` triggers only (because `UPDATE` is needed for the supersede step and reversal step). However, nothing at the PostgreSQL layer prevents an application bug or accidental SQL statement from modifying immutable columns (`amount`, `status`, `collection_date`, `loan_id`, `default_amount_snapshot`, `entry_source`, `is_backdated`, `idempotency_key`, `created_by`, `created_at`, or `adjustment_amount`, `recorded_collected_snapshot`, `repayment_target_snapshot`), or reactivating a superseded row (`is_active: false → true`).
- **Concrete Fix:**
  - Add a new Alembic migration with `BEFORE UPDATE` triggers on `collection_entries` (allowing only `is_active: true → false` and `superseded_by_id: NULL → <id>` on previously active rows, and `is_active: false → true` strictly once during step-3 activation where `superseded_by_id IS NULL` and `entry_source = 'CORRECTION'`) and on `completion_adjustments` (allowing only `is_active: true → false`, `reversed_by`, `reversed_at`, `reversal_reason` once).

#### `SEC-12` — Unwired global API rate limit, missing FastAPI body-size limit, and unbounded memory loads on 512 MB container
- **Severity:** `P2 (Major)` | **Owner:** `@backend`
- **Location:** `backend/app/core/config.py:68`, `backend/app/main.py:69`, `backend/app/modules/reports/service.py:860,895`, `backend/app/modules/collections/service.py:125-215`
- **Failure / Abuse Mechanism:**
  1. `api_rate_limit_per_minute` is defined in `config.py`, `.env.example`, and `render.yaml` but never enforced anywhere.
  2. No middleware enforces a maximum request body size (`Content-Length` check + streaming guard, e.g., 1 MB cap for JSON APIs). Multi-megabyte payloads can exhaust memory on the `0.5c-512mb` container.
  3. `_execute_report()` fetches **all** matching rows into Python memory before paginating (`_paginate_list`) or slicing `[:CSV_EXPORT_LIMIT]` (`100_000` rows), and `get_daily_collection_sheet()` returns all active loans with no upper bound. On large histories, concurrent report exports can trigger OOM kills.
- **Concrete Fix:**
  - Add a request-size limit middleware (e.g., 256 KB–1 MB returning `413 PAYLOAD_TOO_LARGE`) and wire per-user/IP API rate limiting with bounded LRU key eviction.
  - Paginate report queries in SQL (`LIMIT`/`OFFSET` + aggregate CTE for totals) and stream CSV exports in batches (`yield_per` / `StreamingResponse`).

#### `SEC-13` — Supavisor Transaction Pooler mode silently drops PostgreSQL safety timeouts and UTC timezone
- **Severity:** `P2 (Major)` | **Owner:** `@backend`
- **Location:** `backend/app/core/db.py:47-56`
- **Failure / Abuse Mechanism:**
  - `connect_args["options"]` setting `timezone=UTC`, `statement_timeout=10000`, `lock_timeout=3000`, and `idle_in_transaction_session_timeout=15000` is placed inside the `else:` branch of `if cfg.disables_prepared_statements:`. Switching `DATABASE_URL` to Supabase Transaction Pooler (`:6543`) disables all four safety timeouts and session timezone guarantees, risking hung connections and pool starvation.
- **Concrete Fix:**
  - Apply `SET LOCAL` timeouts via SQLAlchemy transaction event listener (`after_begin`) when `disables_prepared_statements` is `True`, and document verifying default role timezone is `UTC` on Supabase. Also verify pooler port `5432` (Session Mode) stays default for `0.5c-512mb` and consider adding a small read timeout/guard if `/health/ready` is polled heavily.

#### `SEC-15` — Backup/restore scripts expose DB URIs in `ps`/argv, skip `umask 077`, and allow missing checksums
- **Severity:** `P2 (Major)` | **Owner:** `@devops`
- **Location:** `scripts/backup_db.sh:47-61`, `scripts/backup_db.sh:83-97`, `scripts/restore_verify.sh:54-62`, `scripts/restore_verify.sh:211`
- **Failure / Abuse Mechanism:**
  1. Local `pg_dump` (`backup_db.sh:61`) and local `psql` (`restore_verify.sh:211`) receive the full PostgreSQL URI including password on the command line (visible to local users via `ps` / `/proc/<pid>/cmdline`), even though the Docker fallback branches properly passed URIs via environment variables.
  2. `backup_db.sh` does not set `umask 077` before creating `BACKUP_DIR` or writing plaintext `.dump` files, risking group/world-readable financial dumps on shared hosts.
  3. `restore_verify.sh:54` silently skips SHA-256 verification when `<backup>.sha256` is absent.
- **Concrete Fix:**
  - Pass `PGPASSWORD` / parse URI or use a `0600` temp `.pgpass` file (or `psql` env vars `PGHOST`/`PGPORT`/`PGUSER`/`PGDATABASE`/`PGPASSWORD`/`PGSSLMODE`) instead of passing credentialed URIs in argv.
  - Add `umask 077` at the top of `backup_db.sh` and `chmod 700 "${ABS_BACKUP_DIR}"`.
  - Require `.sha256` by default in `restore_verify.sh` (adding an explicit `--allow-missing-checksum` flag for ad-hoc local drills).

---

### P3 (Minor)

#### `SEC-16` — `render.yaml` cookie name relies on runtime override & session TTL defaults diverge
- **Severity:** `P3 (Minor)` | **Owner:** `@devops` + `@backend`
- **Location:** `render.yaml:92,97-102`, `backend/app/core/config.py:56-57,124-129`
- **Mechanism:** `render.yaml` sets `SESSION_COOKIE_NAME: fl_session` (only overridden to `__Host-fl_session` at runtime when `SESSION_COOKIE_DOMAIN` is unset). If an operator populates `SESSION_COOKIE_DOMAIN` in Render Dashboard, `__Host-` binding is silently disabled. Also `config.py` defaults (`336h` / `1440m`) differ from `render.yaml` (`12h` / `60m`).
- **Fix:** Set `SESSION_COOKIE_NAME: __Host-fl_session` in `render.yaml`, leave `SESSION_COOKIE_DOMAIN` unset/empty (remove or document strictly blank), and align `config.py` defaults with the shorter policy (or document intentionally).

#### `SEC-17` — `change-password` lacks rate limit & row lock; `logout` swallows broad exceptions
- **Severity:** `P3 (Minor)` | **Owner:** `@backend`
- **Location:** `backend/app/modules/auth/router.py:122,148-171`, `backend/app/modules/auth/service.py:271-277`
- **Mechanism:** If a session cookie is temporarily hijacked, `POST /auth/change-password` permits unlimited `current_password` guesses without rate limiting. `change_password()` loads `User` via `db.get()` without `with_for_update()`. `logout()` catches `except Exception:` when resolving the session, masking DB errors instead of catching `AppError` only.
- **Fix:** Rate-limit `change-password` by `user_id` + IP, lock `User` `FOR UPDATE` (also clearing `failed_login_attempts`/`locked_until`), and narrow `except Exception:` in `logout()` to `except AppError:`.

#### `SEC-18` — Log & audit redaction lists are exact-match only and incomplete; tracebacks may log SQL params
- **Severity:** `P3 (Minor)` | **Owner:** `@backend`
- **Location:** `backend/app/core/logging.py:9-25,52-53`, `backend/app/modules/audit/service.py:15-25`
- **Mechanism:** `logging._REDACTED_KEYS` misses `x-csrf-token`, `db_password`, `migration_database_url`, `backup_database_url`, `session_secret_key`, `csrf_secret_key`, `sentry_dsn`, `resend_api_key`, `raw_token`, `token_hash`. `formatException()` emits full exception messages — SQLAlchemy exceptions can include bound SQL parameter values (PII, borrower names, amounts). `audit/service.py:_SENSITIVE_KEYS` omits `current_password`, `new_password`, `secret`, `cookie`, `authorization`.
- **Fix:** Match key substrings (`password`, `secret`, `token`, `cookie`, `authorization`, `dsn`, `api_key`, `database_url`) case-insensitively in both scrubbers, and set SQLAlchemy `hide_parameters=True` on production engines (`build_engine`) to prevent parameter leakage in exception logs.

#### `SEC-19` — Unbounded query string lengths, unbounded `page` OFFSET, and no lower bound on business dates
- **Severity:** `P3 (Minor)` | **Owner:** `@backend`
- **Location:** `backend/app/modules/collections/router.py:34`, `backend/app/modules/loans/router.py:34,40,113`, `backend/app/modules/persons/router.py:24`, `backend/app/modules/ledger/router.py:24,26`, `backend/app/modules/reports/router.py:32,64,68`, `backend/app/modules/audit/router.py:19,21,25`
- **Mechanism:** Query params `q`, `entity_type`, and `action` have no `max_length`, and `page` has no `le=` bound (allowing huge `OFFSET` scans and excessive CPU/DB work). `loan_date` / `closure_date` accept dates back to `0001-01-01`.
- **Fix:** Add `max_length=120` on `q` and `max_length=64` on `entity_type`/`action`, cap `page` (e.g., `le=10_000`), and reject implausible dates (e.g., `< date(2000, 1, 1)`) unless historically required.

#### `SEC-20` — `idempotency_keys.expires_at` never checked; no retention cleanup for expired sessions or keys
- **Severity:** `P3 (Minor)` | **Owner:** `@backend`
- **Location:** `backend/app/modules/idempotency/service.py:89,110-148`, `backend/alembic/versions/0001_initial_schema.py:150,815`
- **Mechanism:** `expires_at` (90 days) is stored but never evaluated in `claim_idempotency_key()`. Neither `sessions` nor `idempotency_keys` has a scheduled pruning command/job, so rows (including cached JSONB `response_body` PII) accumulate indefinitely against Supabase Free's 500 MB quota.
- **Fix:** Add a CLI cleanup subcommand (e.g., `python -m app.cli prune-expired`) deleting expired `sessions` and `idempotency_keys` where `expires_at < now()`, run weekly via GitHub Actions or cron, and ignore/replace expired idempotency rows on key reuse.

#### `SEC-21` — `reopen_loan` checks feature toggle before idempotency replay
- **Severity:** `P3 (Minor)` | **Owner:** `@backend`
- **Location:** `backend/app/modules/closures/service.py:220-237`
- **Mechanism:** If an Owner successfully reopens a loan and then disables `allow_reopen_completed_loan`, retrying the original request with the same `Idempotency-Key` returns `403 REOPEN_DISABLED` instead of replaying the committed `200` response.
- **Fix:** Run `claim_idempotency_key()` first (returning cached replay if `claim.is_replay`), then check `allow_reopen_completed_loan` before mutating.

#### `SEC-22` — Supply-chain pinning & Uvicorn `--forwarded-allow-ips` in `Dockerfile`
- **Severity:** `P3 (Minor)` | **Owner:** `@devops`
- **Location:** `backend/Dockerfile:13,41-42,57`, `backend/pyproject.toml:10-20`
- **Mechanism:** `FROM python:3.12-slim` is not digest-pinned; `pip install --upgrade pip` and range constraints (`>=,<`) in `pyproject.toml` produce non-reproducible builds without dependency hashes; `--proxy-headers` relies on Uvicorn's default `127.0.0.1` for `--forwarded-allow-ips`, which may need explicit env configuration behind Render's proxy.
- **Fix:** Pin base image by SHA-256 digest, commit a locked requirements file with `--require-hashes` (e.g., `uv pip compile --generate-hashes` or `pip-tools`), and pass `--forwarded-allow-ips "${FORWARDED_ALLOW_IPS:-127.0.0.1}"` (configure explicitly on Render).

#### `SEC-23` — `CreateUserRequest._norm_email` skips control-character sanitization
- **Severity:** `P3 (Minor)` | **Owner:** `@backend`
- **Location:** `backend/app/modules/auth/schemas.py:95-106`
- **Mechanism:** Unlike `UpdateUserRequest._norm_email` (`L136`), `CreateUserRequest._norm_email` does not pass input through `normalize_optional_text()`, permitting embedded C0/C1 control characters (e.g., `\x00`, `\r`, `\n`).
- **Fix:** Call `normalize_optional_text(value, "Email", max_len=160)` and validate with a proper email pattern (or `email-validator` / Pydantic `EmailStr`).

---

## 4. Detailed Findings — Part 2 (Frontend & BFF Proxy)

### P1 (Critical)

#### `SEC-01` — BFF proxy strips `; Secure` cookie flag using spoofable `X-Forwarded-Proto` header
- **Severity:** `P1 (Critical)` | **Owner:** `@frontend` + `@devops`
- **Location:** `frontend/src/app/api/v1/[...path]/route.ts:57-66`, `frontend/src/app/api/v1/[...path]/route.ts:127-131`, `frontend/src/app/api/v1/[...path]/route.ts:174`
- **Failure / Abuse Mechanism:**
  - `isHttps` is computed from `req.headers.get("x-forwarded-proto") === "https"`. On any host/proxy setup where a client-supplied `X-Forwarded-Proto: http` header reaches Next.js, `rewriteSetCookieForHost()` strips `; Secure` from every upstream `Set-Cookie` header.
  - This either **downgrades** `fl_session` to a plaintext-transmissible cookie or **breaks** `__Host-fl_session` (browsers reject `__Host-` cookies lacking `; Secure`).
- **Concrete Fix:**
  - Never disable `; Secure` based on an inbound request header in production. Only strip `; Secure` when `process.env.NODE_ENV !== "production"` **and** the parsed `req.nextUrl.hostname` is `localhost` or `127.0.0.1` **and** `req.nextUrl.protocol === "http:"`.

---

### P2 (Major)

#### `SEC-05` — BFF proxy path traversal above `/api/v1/`, unbounded request body, missing upstream timeout & error detail leak
- **Severity:** `P2 (Major)` | **Owner:** `@frontend`
- **Location:** `frontend/src/app/api/v1/[...path]/route.ts:45-55`, `frontend/src/app/api/v1/[...path]/route.ts:103-115`, `frontend/src/app/api/v1/[...path]/route.ts:126-150`
- **Failure / Abuse Mechanism:**
  1. **Path traversal:** `encodeURIComponent(".")` returns `"."` and `encodeURIComponent("..")` returns `".."`. Passing `..` segments into `new URL(\`${base}/api/v1/${safeSegments.join("/")}\`)` normalizes out of `/api/v1/` (reaching `/docs`, `/redoc`, `/openapi.json`, or any other route on `BACKEND_INTERNAL_URL`).
  2. **Header forwarding:** Lines `126-134` blindly forward client-supplied `x-forwarded-host`, `x-forwarded-proto`, and `x-forwarded-for`, compounding `SEC-02` and `SEC-06`.
  3. **DoS / availability:** Line `140` calls `await req.arrayBuffer()` with no max-size guard, and line `144` calls `fetch()` with no timeout (`AbortSignal.timeout`).
  4. **Info disclosure:** Line `109` exposes raw `err.message` in `details.reason` on HTTP `500` (`PROXY_MISCONFIGURED`).
- **Concrete Fix:**
  - Reject any segment matching `.`, `..`, empty, or containing `/`, `\`, or `\0` (`400 BAD_REQUEST`); after constructing `target`, assert `target.origin === baseUrl.origin` and `target.pathname.startsWith("/api/v1/")`.
  - Enforce a max body size (e.g., 1 MB returning `413`), add `signal: AbortSignal.timeout(15_000)` to `fetch()`, log `err.message` server-side instead of returning it to clients, and stop blindly forwarding client-controlled `x-forwarded-host` (set explicitly or let platform ingress handle it).

#### `SEC-14` — Missing `Content-Security-Policy` (CSP) and `Strict-Transport-Security` (HSTS) headers
- **Severity:** `P2 (Major)` | **Owner:** `@frontend`
- **Location:** `frontend/next.config.ts:9-24`
- **Failure / Abuse Mechanism:**
  - Although `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, and `Permissions-Policy` are set, the app omits `Content-Security-Policy` (no script/connect/frame/form origin restriction) and `Strict-Transport-Security` (no browser HTTPS downgrade protection on custom/non-Vercel domains).
- **Concrete Fix:**
  - Add HSTS (`max-age=63072000; includeSubDomains; preload` in production only) and a strict CSP (Next.js nonce-based middleware for `script-src`, plus `default-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; connect-src 'self'; img-src 'self' data: blob:; font-src 'self'`).

---

### P3 (Minor)

#### `SEC-24` — BFF proxy drops `User-Agent`, losing forensic context in `sessions` and `audit_logs`
- **Severity:** `P3 (Minor)` | **Owner:** `@frontend`
- **Location:** `frontend/src/app/api/v1/[...path]/route.ts:15-26`
- **Mechanism:** `REQUEST_FORWARD_HEADERS` omits `"user-agent"`. Every proxied request records `user_agent = NULL` in `sessions` and `audit_logs`.
- **Fix:** Add `"user-agent"` to `REQUEST_FORWARD_HEADERS` (backend already truncates to 512 chars).

#### `SEC-25` — Non-CSPRNG idempotency fallback & unsanitized `Content-Disposition` filename parsing
- **Severity:** `P3 (Minor)` | **Owner:** `@frontend`
- **Location:** `frontend/src/lib/api-client.ts:40-46`, `frontend/src/lib/api-client.ts:222-224`
- **Mechanism:** `createIdempotencyKey()` falls back to `Math.random()` if `crypto.randomUUID` is unavailable. `downloadCsvExport()` passes the regex-captured `filename` directly into `link.download`.
- **Fix:** Fall back to `crypto.getRandomValues(new Uint8Array(16))` instead of `Math.random()`, and strip any `/`, `\`, `..`, and control characters from parsed `filename` values.

---

## 5. Informational Notes (`INFO`)

1. **`INFO-01` (`@devops`) — Public Supabase project ref in docs/scripts:** `render.yaml:9`, `scripts/start_test_pg.sh:4`, and several `docs/` files reference the non-secret Supabase project ID `dudvuoinkdyetcipwknf`. Non-sensitive by itself, though redacting before making the repo public reduces reconnaissance context. Also ensure previously chat-shared Supabase keys remain rotated as noted in `.env.example:144-148`.
2. **`INFO-02` (`@backend`) — `FORCE ROW LEVEL SECURITY` intentionally omitted:** `0001_initial_schema.py:852-853` sets `ENABLE ROW LEVEL SECURITY` without `FORCE`. This is correct because the backend connects as the table owner (`postgres`) with zero PostgREST policies; enabling `FORCE` without explicit backend policies would break queries. Note `ALTER DEFAULT PRIVILEGES` (`L45-57`) only governs objects created by the executing migration role.
3. **`INFO-03` (`@backend`) — `/api/v1/health/ready` unauthenticated DB probe:** `main.py:192-198` returns minimal `{"status": "ready"}` / `{"status": "degraded"}` (zero info leak), but executes `SELECT 1` without caching or rate limit — aggressive polling could consume the small pool (`pool_size=5, max_overflow=5`). Consider a 1–2s in-process cache if exposed publicly.
4. **`INFO-04` (`@backend`) — Middleware LIFO ordering:** In `main.py:69-86`, `CORSMiddleware` wraps *outside* `RequestContextMiddleware`, so CORS preflight `OPTIONS` responses skip `X-Request-ID`, security headers, and JSON access logs. Swap registration order if access logging/headers are desired on preflights.
5. **`INFO-05` (`@backend`) — Minor business/schema hardening items:** `PATCH /api/v1/loans/{loan_id}` permits editing `notes`/`expected_duration_days` on `COMPLETED` loans (`loans/service.py:628-680`); `collection_entries` checks `is_active = false OR superseded_by_id IS NULL` without enforcing the converse (`is_active = true OR superseded_by_id IS NOT NULL`) (`0001_initial_schema.py:471-474`); `cli.py:30-46` enforces only `len >= 10` without checking common passwords; `auth/dependencies.py:20-21` `get_session_cookie` is unused dead code.
6. **`INFO-06` (`@backend`) — Production `DB_POOL_SIZE` sizing on Render `0.5c-512mb`:** `render.yaml` configures `pool_size=5, max_overflow=5` (max 10 connections), which is safe for Supabase Free Session Pooler and a single Uvicorn worker. Watch for pool contention if concurrent CSV exports hold connections (FastAPI sync threadpool defaults to 40 threads vs 10 DB connections with `pool_timeout=10s`).
7. **`INFO-07` (`@backend` + `@frontend`) — CSV numeric cell edge case & `api-client.ts` `OPTIONS`:** In `reports/service.py`, all `num_idx` sets were checked against their `headers` lists and match strictly numeric/ID columns (no string column is bypassed with `is_numeric=True`). In `route.ts`, consider rejecting `OPTIONS` or handling locally instead of forwarding to backend when purely same-origin.

---

## 6. Complete Route Authentication & RBAC Matrix

| Method & Path | Router File:Line | Auth Dependency | Role | CSRF Check | Idempotency |
|---|---|---|---|---|---|
| `GET /api/v1/health/live` | `main.py:188` | Public (intentional) | Any | N/A | No |
| `GET /api/v1/health/ready` | `main.py:192` | Public (intentional) | Any | N/A | No |
| `POST /api/v1/auth/login` | `auth/router.py:66` | Public (rate-limited + Origin + JSON/XRW) | Any | Origin + JSON/XRW | No |
| `POST /api/v1/auth/logout` | `auth/router.py:106` | Cookie (best-effort revoke) | Any | **Origin only (`SEC-07`)** | No |
| `GET /api/v1/auth/me` | `auth/router.py:136` | `get_current_session` | `OWNER`, `OPERATOR` | N/A | No |
| `POST /api/v1/auth/change-password` | `auth/router.py:148` | `get_current_session` | `OWNER`, `OPERATOR` | Origin + XRW/CSRF | No |
| `GET /api/v1/auth/users` | `auth/router.py:174` | `require_role("OWNER")` | `OWNER` | N/A | No |
| `POST /api/v1/auth/users` | `auth/router.py:182` | `require_role("OWNER")` | `OWNER` | Origin + XRW/CSRF | No |
| `PATCH /api/v1/auth/users/{user_id}` | `auth/router.py:200` | `require_role("OWNER")` | `OWNER` | Origin + XRW/CSRF | No |
| `GET /api/v1/settings` | `settings/router.py:16` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `PATCH /api/v1/settings` | `settings/router.py:24` | `require_role("OWNER")` | `OWNER` | Origin + XRW/CSRF | No |
| `GET /api/v1/persons/search` | `persons/router.py:22` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `GET /api/v1/persons/{person_id}` | `persons/router.py:32` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `PATCH /api/v1/persons/{person_id}` | `persons/router.py:43` | `get_current_user` | `OWNER`, `OPERATOR` | Origin + XRW/CSRF | No |
| `GET /api/v1/dashboard/summary` | `reports/router.py:19` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `GET /api/v1/loans` | `loans/router.py:31` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `POST /api/v1/loans` | `loans/router.py:59` | `get_current_user` | `OWNER`, `OPERATOR` | Origin + XRW/CSRF | Required |
| `GET /api/v1/loans/{loan_id}` | `loans/router.py:80` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `PATCH /api/v1/loans/{loan_id}` | `loans/router.py:90` | `get_current_user` | `OWNER`, `OPERATOR` | Origin + XRW/CSRF | No |
| `GET /api/v1/loans/{loan_id}/collections` | `loans/router.py:109` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `GET /api/v1/loans/{loan_id}/completion-preview` | `closures/router.py:22` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `POST /api/v1/loans/{loan_id}/complete` | `closures/router.py:31` | `get_current_user` | `OWNER`, `OPERATOR` | Origin + XRW/CSRF | Required |
| `POST /api/v1/loans/{loan_id}/reopen` | `closures/router.py:54` | `require_role("OWNER")` | `OWNER` | Origin + XRW/CSRF | Required |
| `GET /api/v1/collections/daily` | `collections/router.py:31` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `POST /api/v1/collections` | `collections/router.py:41` | `get_current_user` | `OWNER`, `OPERATOR` | Origin + XRW/CSRF | Required |
| `GET /api/v1/collections/{entry_id}` | `collections/router.py:62` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `POST /api/v1/collections/{entry_id}/correct` | `collections/router.py:71` | `get_current_user` | `OWNER`, `OPERATOR` | Origin + XRW/CSRF | Required |
| `GET /api/v1/ledger` | `ledger/router.py:17` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `GET /api/v1/reports/{report_type}/export` | `reports/router.py:27` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `GET /api/v1/reports/{report_type}` | `reports/router.py:59` | `get_current_user` | `OWNER`, `OPERATOR` | N/A | No |
| `GET /api/v1/audit` | `audit/router.py:17` | `require_role("OWNER")` | `OWNER` | N/A | No |

---

## 7. Secret Scan Verification Output

```text
$ ./scripts/verify_secrets.sh --next-build
Scanning extra/build target: /home/antigravity/VinayakaK2/Finance/frontend/.next/static
PASS: Secret scan clean (0 findings).
```

- Verified `git ls-files` tracks zero `.env`, `.dump`, `.sql`, `.key`, `.pem`, or `.age` files.
- Verified `frontend/src/` contains zero `NEXT_PUBLIC_` secret references or `supabase.co` URLs.
- Verified `backend/app/` contains zero `eval()`, `exec()`, `pickle`, `subprocess`, or `os.system` calls.
- Verified `frontend/src/` contains zero `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval()`, `new Function`, `localStorage`, or `sessionStorage` usage.

---

## 8. Remediation Re-Verification Pass (Post-Fix Audit — 2026-12-25)

Re-verified actual code across `backend/`, `frontend/`, `scripts/`, `render.yaml`, and `backend/Dockerfile` after `@devops` (#33), `@frontend` (#36), and `@backend` (#37) fixes. Secret scan re-run: `./scripts/verify_secrets.sh --next-build` → **PASS (0 findings)**.

| Finding | Severity | Status | Verification Evidence |
|---|---|---|---|
| `SEC-01` | `P1` | **VERIFIED FIXED** | `route.ts:104-125` never uses `x-forwarded-proto`; strips `; Secure` only when `NODE_ENV !== "production"` on loopback HTTP and never strips on `__Host-` cookies. |
| `SEC-02` | `P1` | **VERIFIED FIXED** | `middleware.py:32-50` extracts rightmost trusted hop via `TRUSTED_PROXY_COUNT` (default `0` → socket peer); `OrderedDict` rate limiter (`L53-109`) evicts expired/LRU keys with `max_keys`. |
| `SEC-03` | `P1` | **VERIFIED FIXED** | `config.py:85-137` rejects wildcard/non-`https://` CORS & `FRONTEND_BASE_URL`, requires strong distinct `CSRF_SECRET_KEY`, and enforces TLS `sslmode` (`require`/`verify-ca`/`verify-full`) even if embedded in DB URL. |
| `SEC-04` | `P1` | **VERIFIED FIXED** | `auth/service.py:68-176` returns uniform `401 INVALID_CREDENTIALS` with dummy Argon2 timing on unknown/disabled/locked accounts, locks `User` `FOR UPDATE`, resets expired lockouts, and audits only `LOGIN_LOCKED` transition (no anonymous spray bloat). |
| `REL-01` | `P1` | **VERIFIED FIXED** | `scripts/restore_verify.sh:221-274` uses `persons.name_kn` + `IS NOT NORMALIZED`, removes silent fallback, runs `psql -v ON_ERROR_STOP=1 -At`, and enforces `FIN_TOTALS`/`invariant_diff=0.00`/`overpaid_loans=0`/`non_nfc_names=0`. |
| `SEC-05` | `P2` | **VERIFIED FIXED (residual note)** | `route.ts:54-97` blocks `.`, `..`, `/`, `\`, `\0`, and decoded `%2e`/`%2f`/`%5c` + enforces origin & `/api/v1/` prefix; drops inbound `X-Forwarded-*`; adds `AbortSignal.timeout(30_000)` and hides `err.message`. *Residual (`P3`):* chunked requests without `Content-Length` still buffer in `req.arrayBuffer()` before the 1 MB byte check (`L215`). |
| `SEC-06` | `P2` | **VERIFIED FIXED** | `main.py:97-98` mounts `TrustedHostMiddleware` in prod; `auth/dependencies.py:34-37` drops `X-Forwarded-Host` and checks `host` against `allowed_host_list`. |
| `SEC-07` | `P2` | **VERIFIED FIXED (residual note)** | `auth/router.py:121-122` now enforces `enforce_csrf_header()` on `POST /auth/logout` when cookie is present. *Residual (`P3`):* `X-Requested-With: FinanceLedger` remains an OR fallback to HMAC `X-CSRF-Token` (`dependencies.py:49`), and `is_origin_allowed()` still allows missing both `Origin` and `Referer` (`security.py:91-93`). |
| `SEC-08` | `P2` | **VERIFIED FIXED** | `auth/dependencies.py:74-80` returns `403 PASSWORD_CHANGE_REQUIRED` for `must_change_password=True` outside `/auth/me`, `/auth/change-password`, and `/auth/logout`. |
| `SEC-09` | `P2` | **VERIFIED FIXED** | `auth/service.py:68-105,409-473` locks active `OWNER` rows `FOR UPDATE`, blocks self-demotion and last-active-`OWNER` demotion/deactivation, revokes sessions on role change, and prevents cross-column `username`/`email` collisions. |
| `SEC-10` | `P2` | **VERIFIED FIXED** | `csv_sanitize.py:11-51` blocks `\n`, `\v`, `\f`, `|` and scans past all Unicode `Zs`/`Zl`/`Zp`/`Cc`/`Cf` leading chars before checking formula prefixes. |
| `SEC-11` | `P2` | **VERIFIED FIXED** | `0002_update_immutability_triggers.py` (rev `0002_immutability_triggers`) adds `BEFORE UPDATE` column-immutability triggers on `collection_entries` (Step-2 supersede & Step-3 activation only) and `completion_adjustments` (one-time reversal only), with `REVOKE ALL` from `PUBLIC`/`anon`/`authenticated`. |
| `SEC-12` | `P2` | **VERIFIED FIXED (residual note)** | `middleware.py:112-204` wires `BodySizeLimitMiddleware` (1 MB) and `api_rate_limiter`; `reports` streams CSV chunks (`iter_csv_chunks`). *Residual (`P3`):* chunked bodies without `Content-Length` buffer in `request.body()` before length check (`L147`). |
| `SEC-13` | `P2` | **VERIFIED FIXED** | `db.py:26-35,88-89` applies `SET LOCAL` UTC timezone + `statement_timeout`/`lock_timeout`/`idle_in_transaction_session_timeout` via `begin` listener when `disables_prepared_statements=True`. |
| `SEC-14` | `P2` | **VERIFIED FIXED (residual note)** | `next.config.ts:9-45` adds strict CSP (`connect-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, zero `unsafe-eval` in prod) + prod HSTS. *Residual (`INFO`):* `'unsafe-inline'` retained in `script-src`/`style-src` for Next.js static prerendered App Router hydration (nonce middleware optional future hardening). |
| `SEC-15` | `P2` | **VERIFIED FIXED** | `backup_db.sh` & `restore_verify.sh` enforce `umask 077`, `chmod 700`/`600`, mandatory `.sha256` (unless `--allow-missing-checksum`), and Python `urllib.parse` → `libpq` env vars (no credentialed URIs in argv). |
| `SEC-16` | `P3` | **VERIFIED FIXED** | `render.yaml:89-90` sets `SESSION_COOKIE_NAME: __Host-fl_session` and removes `SESSION_COOKIE_DOMAIN`. |
| `SEC-17` | `P3` | **VERIFIED FIXED** | `auth/router.py:128,164-170` narrows `logout` catch to `AppError` and rate-limits `change-password` (`5/min`); `auth/service.py:308-322` locks `User` `FOR UPDATE` and clears lockout fields. |
| `SEC-18` | `P3` | **VERIFIED FIXED** | `logging.py:9-23` & `audit/service.py:12,25` share substring-based `is_sensitive_key()`; `db.py:55,73,84` sets `hide_parameters=cfg.is_production`. |
| `SEC-19` | `P3` | **VERIFIED FIXED** | All FastAPI `Query()` parameters across `reports`, `collections`, `persons`, `loans`, `audit`, and `ledger` routers enforce `max_length`, `gt=0`, and `page <= 10_000`. |
| `SEC-20` | `P3` | **VERIFIED FIXED** | `idempotency/service.py:119-132` reclaims expired keys past `expires_at`; `cli.py` adds `prune-expired` (per #37; schedule externally via cron/GitHub Actions). |
| `SEC-21` | `P3` | **VERIFIED FIXED** | `closures/service.py:221-237` claims/replays idempotency key before checking `allow_reopen_completed_loan`. |
| `SEC-22` | `P3` | **PARTIAL / DOCUMENTED** | `Dockerfile:27,47,62` removed `pip install --upgrade pip` and set explicit `--forwarded-allow-ips="${FORWARDED_ALLOW_IPS:-127.0.0.1}"`; base-image SHA-256 digest pinning and hash-locked requirements remain documented in `Dockerfile:8-11` for pre-release hardening. |
| `SEC-23` | `P3` | **VERIFIED FIXED** | `auth/schemas.py:95-107` calls `normalize_optional_text()` and validates local/domain structure in `CreateUserRequest._norm_email`. |
| `SEC-24` | `P3` | **VERIFIED FIXED** | `route.ts:26` forwards `user-agent` through the BFF proxy. |
| `SEC-25` | `P3` | **VERIFIED FIXED** | `api-client.ts:45-48,250` uses `crypto.getRandomValues()` fallback and `sanitizeDownloadFilename()`. |
| `INFO-04` | `INFO` | **VERIFIED FIXED** | `main.py:74-95` wraps `CORSMiddleware` inside `RequestContextMiddleware`. |

**Re-Verification Verdict:** **0 open `P0`, 0 open `P1`, 0 open `P2`.** All critical and major findings are closed in code with only low-risk defense-in-depth residuals noted above (`SEC-05`/`SEC-12` chunked body streaming guard, `SEC-07` strict `Origin`+HMAC AND mode, `SEC-14` nonce-based CSP, `SEC-22` Docker digest + hash-locked requirements, and operational scheduling of `cli.py prune-expired` + setting `FORWARDED_ALLOW_IPS` / `TRUSTED_PROXY_COUNT` on Render).
