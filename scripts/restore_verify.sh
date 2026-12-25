#!/usr/bin/env bash
# ==============================================================================
# Isolated Backup Restore Verification Drill
# ==============================================================================
# Restores a `.dump` or `.dump.age` backup into a DISPOSABLE local Docker
# PostgreSQL 17 container (tmpfs, `--network none`), verifies SHA-256 checksum
# by default, prints row counts + exact NUMERIC(14,2) financial totals +
# invariant_diff + overpaid_loans + Kannada UTF-8 check, optionally diffs
# against a read-only source DB URI, then ALWAYS destroys the container on exit.
#
# NEVER writes to production Supabase or any external database!
#
# Usage:
#   ./scripts/restore_verify.sh <backup.dump|backup.dump.age> \
#     [--compare-url <readonly-uri>] [--allow-missing-checksum] [--allow-empty-schema]
#
# Optional env vars:
#   AGE_IDENTITY_FILE     Required when verifying an `.age` encrypted backup
#   RESTORE_PG_IMAGE      Docker image (default: postgres:17)
# ==============================================================================
set -euo pipefail
umask 077

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <backup.dump|backup.dump.age> [--compare-url <readonly-uri>] [--allow-missing-checksum] [--allow-empty-schema]" >&2
  exit 1
fi

BACKUP_INPUT="$1"
shift

COMPARE_URL=""
ALLOW_MISSING_CHECKSUM="false"
ALLOW_EMPTY_SCHEMA="false"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --compare-url)
      if [[ $# -lt 2 || -z "${2:-}" ]]; then
        echo "ERROR: --compare-url requires a PostgreSQL URI argument." >&2
        exit 1
      fi
      COMPARE_URL="$2"
      shift 2
      ;;
    --allow-missing-checksum)
      ALLOW_MISSING_CHECKSUM="true"
      shift
      ;;
    --allow-empty-schema)
      ALLOW_EMPTY_SCHEMA="true"
      shift
      ;;
    *)
      echo "ERROR: Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

if [[ ! -f "${BACKUP_INPUT}" ]]; then
  echo "ERROR: Backup file not found: ${BACKUP_INPUT}" >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker is required to run isolated restore verification." >&2
  exit 1
fi

# Mandatory SHA-256 checksum verification unless explicitly waived.
if [[ -f "${BACKUP_INPUT}.sha256" ]]; then
  echo "Verifying SHA-256 checksum..."
  BACKUP_DIR_ABS="$(cd "$(dirname "${BACKUP_INPUT}")" && pwd)"
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "${BACKUP_DIR_ABS}" && sha256sum -c "$(basename "${BACKUP_INPUT}").sha256")
  elif command -v shasum >/dev/null 2>&1; then
    (cd "${BACKUP_DIR_ABS}" && shasum -a 256 -c "$(basename "${BACKUP_INPUT}").sha256")
  else
    echo "ERROR: Neither sha256sum nor shasum is available to verify ${BACKUP_INPUT}.sha256." >&2
    exit 1
  fi
elif [[ "${ALLOW_MISSING_CHECKSUM}" == "true" ]]; then
  echo "WARNING: Proceeding without ${BACKUP_INPUT}.sha256 (--allow-missing-checksum specified)." >&2
else
  echo "ERROR: Missing checksum file ${BACKUP_INPUT}.sha256 (pass --allow-missing-checksum to waive for ad-hoc drills)." >&2
  exit 1
fi

WORK_DIR="$(mktemp -d)"
chmod 700 "${WORK_DIR}"
CONTAINER_NAME="finance-restore-verify-$$"
PG_IMAGE="${RESTORE_PG_IMAGE:-postgres:17}"
PG_USER="restore_verify"
PG_DB="restore_verify_db"
RESTORE_DUMP="${WORK_DIR}/input.dump"

cleanup() {
  docker rm -f -v "${CONTAINER_NAME}" >/dev/null 2>&1 || true
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

# Decrypt if `.age` file.
if [[ "${BACKUP_INPUT}" == *.age ]]; then
  if [[ -z "${AGE_IDENTITY_FILE:-}" || ! -f "${AGE_IDENTITY_FILE}" ]]; then
    echo "ERROR: Encrypted .age backup requires AGE_IDENTITY_FILE pointing to offline private key." >&2
    exit 1
  fi
  if ! command -v age >/dev/null 2>&1; then
    echo "ERROR: 'age' CLI is required to decrypt .age backups." >&2
    exit 1
  fi
  echo "Decrypting backup into private temporary workspace..."
  age -d -i "${AGE_IDENTITY_FILE}" -o "${RESTORE_DUMP}" "${BACKUP_INPUT}"
else
  cp "${BACKUP_INPUT}" "${RESTORE_DUMP}"
fi
chmod 600 "${RESTORE_DUMP}"

echo "Starting disposable PostgreSQL 17 container '${CONTAINER_NAME}'..."
docker run -d \
  --name "${CONTAINER_NAME}" \
  -e POSTGRES_USER="${PG_USER}" \
  -e POSTGRES_HOST_AUTH_METHOD=trust \
  -e POSTGRES_DB="${PG_DB}" \
  -e POSTGRES_INITDB_ARGS="--encoding=UTF8 --locale=en_US.UTF-8" \
  -e TZ=UTC \
  --network none \
  --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=512m \
  "${PG_IMAGE}" >/dev/null

for _ in $(seq 1 40); do
  if docker exec "${CONTAINER_NAME}" pg_isready -U "${PG_USER}" -d "${PG_DB}" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

if ! docker exec "${CONTAINER_NAME}" pg_isready -U "${PG_USER}" -d "${PG_DB}" >/dev/null 2>&1; then
  echo "ERROR: Disposable PostgreSQL container failed to start." >&2
  exit 1
fi

echo "Restoring dump via pg_restore (--no-owner --no-acl --exit-on-error)..."
docker cp "${RESTORE_DUMP}" "${CONTAINER_NAME}:/tmp/restore.dump"
docker exec "${CONTAINER_NAME}" pg_restore \
  --username="${PG_USER}" \
  --dbname="${PG_DB}" \
  --no-owner \
  --no-acl \
  --exit-on-error \
  /tmp/restore.dump

# Schema-exact financial reconciliation summary matching alembic/versions/0001_initial_schema.py.
VERIFY_SCRIPT=$(cat <<'SQL'
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
SELECT 'TABLE|' || tablename || '|' ||
       (xpath('/row/cnt/text()', query_to_xml(format('SELECT count(*) AS cnt FROM public.%I', tablename), false, true, '')))[1]::text
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

SELECT CASE WHEN to_regclass('public.loans') IS NOT NULL
             AND to_regclass('public.collection_entries') IS NOT NULL
             AND to_regclass('public.completion_adjustments') IS NOT NULL THEN
  (WITH entry_totals AS (
     SELECT loan_id, COALESCE(SUM(amount), 0.00)::numeric(14,2) AS recorded_collected
     FROM public.collection_entries
     WHERE is_active = true AND status = 'PAID'
     GROUP BY loan_id
   ),
   adj_totals AS (
     SELECT loan_id, adjustment_amount::numeric(14,2) AS adjustment_amount
     FROM public.completion_adjustments
     WHERE is_active = true
   ),
   per_loan AS (
     SELECT
       l.loan_amount,
       l.disbursed_amount,
       l.repayment_target,
       l.status,
       COALESCE(e.recorded_collected, 0.00)::numeric(14,2) AS recorded_collected,
       COALESCE(a.adjustment_amount, 0.00)::numeric(14,2) AS adjustment_amount
     FROM public.loans l
     LEFT JOIN entry_totals e ON e.loan_id = l.id
     LEFT JOIN adj_totals a ON a.loan_id = l.id
   ),
   rollup AS (
     SELECT
       COALESCE(SUM(loan_amount), 0.00)::numeric(14,2) AS total_loan_amount,
       COALESCE(SUM(disbursed_amount), 0.00)::numeric(14,2) AS total_disbursed,
       COALESCE(SUM(repayment_target), 0.00)::numeric(14,2) AS total_repayment_target,
       COALESCE(SUM(recorded_collected), 0.00)::numeric(14,2) AS total_recorded_collections,
       COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN adjustment_amount ELSE 0.00 END), 0.00)::numeric(14,2) AS total_completion_adjustments,
       COALESCE(SUM(CASE WHEN status = 'ACTIVE' THEN (repayment_target - recorded_collected) ELSE 0.00 END), 0.00)::numeric(14,2) AS active_outstanding,
       COUNT(*) FILTER (WHERE recorded_collected > repayment_target) AS overpaid_loans
     FROM per_loan
   )
   SELECT 'FIN_TOTALS|loan_amount=' || total_loan_amount
       || '|disbursed=' || total_disbursed
       || '|target=' || total_repayment_target
       || '|recorded=' || total_recorded_collections
       || '|adjustments=' || total_completion_adjustments
       || '|active_outstanding=' || active_outstanding
       || '|overpaid_loans=' || overpaid_loans
       || '|invariant_diff=' || (total_repayment_target - (total_recorded_collections + total_completion_adjustments + active_outstanding))::numeric(14,2)
   FROM rollup)
ELSE 'FIN_TOTALS|CORE_TABLES_NOT_PRESENT' END;

SELECT CASE WHEN to_regclass('public.collection_entries') IS NOT NULL THEN
  (SELECT 'COLLECTION_META|active_not_paid_cnt=' || COUNT(*) FILTER (WHERE is_active = true AND status = 'NOT_PAID')
       || '|max_date=' || COALESCE(MAX(collection_date)::text, 'NONE')
       || '|max_created_at=' || COALESCE(MAX(created_at)::text, 'NONE')
   FROM public.collection_entries)
ELSE 'COLLECTION_META|TABLE_NOT_PRESENT' END;

SELECT CASE WHEN to_regclass('public.persons') IS NOT NULL THEN
  (SELECT 'UNICODE_CHECK|persons=' || COUNT(*)
       || '|non_ascii_names=' || COUNT(*) FILTER (WHERE name_kn ~ '[^\x00-\x7F]')
       || '|non_nfc_names=' || COUNT(*) FILTER (WHERE name_kn IS NOT NORMALIZED)
   FROM public.persons)
ELSE 'UNICODE_CHECK|TABLE_NOT_PRESENT' END;
SQL
)

# Run psql strictly with ON_ERROR_STOP and NO silent fallback!
echo "Computing restored database integrity summary..."
RESTORED_OUT="${WORK_DIR}/restored.out"
printf '%s\n' "${VERIFY_SCRIPT}" | docker exec -i "${CONTAINER_NAME}" psql -U "${PG_USER}" -d "${PG_DB}" -v ON_ERROR_STOP=1 -At > "${RESTORED_OUT}"
cat "${RESTORED_OUT}"

# Enforce mandatory summary lines & exact financial invariants.
if ! grep -q '^TABLE|' "${RESTORED_OUT}"; then
  echo "FAIL: Restored database reported no public tables." >&2
  exit 1
fi

FIN_LINE="$(grep '^FIN_TOTALS|' "${RESTORED_OUT}" || true)"
if [[ -z "${FIN_LINE}" ]]; then
  echo "FAIL: Missing FIN_TOTALS line from restore verification output." >&2
  exit 1
fi

if [[ "${FIN_LINE}" == "FIN_TOTALS|CORE_TABLES_NOT_PRESENT" ]]; then
  if [[ "${ALLOW_EMPTY_SCHEMA}" != "true" ]]; then
    echo "FAIL: Core ledger tables missing in restored backup (pass --allow-empty-schema if expected)." >&2
    exit 1
  fi
else
  if ! printf '%s' "${FIN_LINE}" | grep -q '|invariant_diff=0\.00$'; then
    echo "FAIL: Financial invariant mismatch in restored backup: ${FIN_LINE}" >&2
    exit 1
  fi
  if ! printf '%s' "${FIN_LINE}" | grep -q '|overpaid_loans=0|'; then
    echo "FAIL: Overpaid loan(s) detected in restored backup: ${FIN_LINE}" >&2
    exit 1
  fi
fi

UNICODE_LINE="$(grep '^UNICODE_CHECK|' "${RESTORED_OUT}" || true)"
if [[ -z "${UNICODE_LINE}" ]]; then
  echo "FAIL: Missing UNICODE_CHECK line from restore verification output." >&2
  exit 1
fi
if [[ "${UNICODE_LINE}" != "UNICODE_CHECK|TABLE_NOT_PRESENT" ]]; then
  if ! printf '%s' "${UNICODE_LINE}" | grep -q '|non_nfc_names=0$'; then
    echo "FAIL: Non-NFC Kannada name(s) detected in restored backup: ${UNICODE_LINE}" >&2
    exit 1
  fi
fi

# Compare against read-only source DB without placing credentialed URI in argv.
if [[ -n "${COMPARE_URL}" ]]; then
  echo "Comparing restored summary against source read-only database..."
  SOURCE_OUT="${WORK_DIR}/source.out"
  VERIFY_SQL_FILE="${WORK_DIR}/verify.sql"
  printf '%s\n' "${VERIFY_SCRIPT}" > "${VERIFY_SQL_FILE}"
  chmod 600 "${VERIFY_SQL_FILE}"

  COMPARE_URI_ENV="${COMPARE_URL}" \
  VERIFY_SQL_FILE="${VERIFY_SQL_FILE}" \
  SOURCE_OUT="${SOURCE_OUT}" \
  PG_IMAGE="${PG_IMAGE}" \
  python3 - <<'PY'
import os
import shutil
import subprocess
import sys
from urllib.parse import parse_qs, unquote, urlparse

raw = os.environ["COMPARE_URI_ENV"].strip()
for prefix in ("postgresql+psycopg://", "postgresql+asyncpg://", "postgres://"):
    if raw.startswith(prefix):
        raw = "postgresql://" + raw[len(prefix):]
        break

parsed = urlparse(raw)
if parsed.scheme != "postgresql" or not parsed.hostname:
    sys.exit("ERROR: Invalid --compare-url PostgreSQL URI.")

qs = parse_qs(parsed.query)
pg_env = {
    "PGHOST": parsed.hostname,
    "PGPORT": str(parsed.port or 5432),
    "PGUSER": unquote(parsed.username or ""),
    "PGPASSWORD": unquote(parsed.password or ""),
    "PGDATABASE": unquote((parsed.path or "/postgres").lstrip("/") or "postgres"),
}
if "sslmode" in qs and qs["sslmode"]:
    pg_env["PGSSLMODE"] = qs["sslmode"][0]
if "sslrootcert" in qs and qs["sslrootcert"]:
    pg_env["PGSSLROOTCERT"] = qs["sslrootcert"][0]

sql_file = os.environ["VERIFY_SQL_FILE"]
out_file = os.environ["SOURCE_OUT"]

if shutil.which("psql"):
    env = os.environ.copy()
    env.update(pg_env)
    with open(sql_file, "rb") as fin, open(out_file, "wb") as fout:
        rc = subprocess.run(
            ["psql", "-v", "ON_ERROR_STOP=1", "-At"],
            stdin=fin,
            stdout=fout,
            env=env,
        ).returncode
else:
    cmd = ["docker", "run", "--rm", "-i", "--network", "host"]
    for k, v in pg_env.items():
        if v:
            cmd.extend(["-e", k])
    cmd.extend([os.environ["PG_IMAGE"], "psql", "-v", "ON_ERROR_STOP=1", "-At"])
    env = os.environ.copy()
    env.update(pg_env)
    with open(sql_file, "rb") as fin, open(out_file, "wb") as fout:
        rc = subprocess.run(cmd, stdin=fin, stdout=fout, env=env).returncode

if rc != 0:
    sys.exit(rc)
PY

  if diff -u "${SOURCE_OUT}" "${RESTORED_OUT}"; then
    echo "PASS: Restored backup matches source row counts, financial totals, and Unicode checks exactly."
  else
    echo "FAIL: Mismatch detected between source DB and restored backup!" >&2
    exit 1
  fi
fi

echo "PASS: Isolated restore verification succeeded (disposable container cleaned up on exit)."
