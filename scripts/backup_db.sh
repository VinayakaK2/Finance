#!/usr/bin/env bash
# ==============================================================================
# Logical PostgreSQL backup (`pg_dump` custom format) + SHA-256 + optional `age`
# asymmetric encryption + optional dead-man's switch Healthchecks ping.
#
# Security:
#   - Uses `umask 077` and `chmod 700` on BACKUP_DIR.
#   - Passes credentials strictly via libpq environment variables (PGHOST,
#     PGUSER, PGPASSWORD, ...) — NEVER on command-line argv in local or Docker mode!
#
# Uses local `pg_dump` if installed, otherwise falls back automatically to
# `docker run --rm postgres:17 pg_dump`.
#
# Required env var:
#   BACKUP_DATABASE_URL   PostgreSQL connection URI (prefer read-only role and
#                         Supavisor Session Pooler :5432 with sslmode=require).
#
# Optional env vars:
#   BACKUP_DIR            Output directory (default: ./backups, git-ignored!)
#   BACKUP_PG_IMAGE       Docker fallback image (default: postgres:17)
#   BACKUP_AGE_PUBLIC_KEY If set and `age` is installed, encrypts to .dump.age
#                         and removes plaintext .dump (unless --keep-plaintext)
#   HEALTHCHECK_PING_URL  GET URL pinged strictly on exit code 0
#
# Usage:
#   BACKUP_DATABASE_URL='postgresql://...' ./scripts/backup_db.sh [--keep-plaintext]
# ==============================================================================
set -euo pipefail
umask 077

KEEP_PLAINTEXT="false"
if [[ "${1:-}" == "--keep-plaintext" ]]; then
  KEEP_PLAINTEXT="true"
elif [[ -n "${1:-}" ]]; then
  echo "Usage: $0 [--keep-plaintext]" >&2
  exit 1
fi

if [[ -z "${BACKUP_DATABASE_URL:-}" ]]; then
  echo "ERROR: BACKUP_DATABASE_URL is required (never hardcode credentials)." >&2
  exit 1
fi

BACKUP_DIR="${BACKUP_DIR:-./backups}"
PG_IMAGE="${BACKUP_PG_IMAGE:-postgres:17}"
TIMESTAMP_UTC="$(date -u +%Y%m%dT%H%M%SZ)"
BASE_NAME="finance-ledger-${TIMESTAMP_UTC}.dump"
mkdir -p "${BACKUP_DIR}"
ABS_BACKUP_DIR="$(cd "${BACKUP_DIR}" && pwd)"
chmod 700 "${ABS_BACKUP_DIR}"
DUMP_PATH="${ABS_BACKUP_DIR}/${BASE_NAME}"

echo "Starting logical backup -> ${DUMP_PATH}"

if command -v pg_dump >/dev/null 2>&1; then
  PG_DUMP_MODE="local"
elif command -v docker >/dev/null 2>&1; then
  PG_DUMP_MODE="docker (${PG_IMAGE})"
else
  echo "ERROR: Neither 'pg_dump' nor 'docker' is available." >&2
  exit 1
fi

# Parse URI in Python and pass strictly via libpq env vars (never argv!).
ABS_BACKUP_DIR="${ABS_BACKUP_DIR}" \
BASE_NAME="${BASE_NAME}" \
DUMP_PATH="${DUMP_PATH}" \
PG_IMAGE="${PG_IMAGE}" \
PG_DUMP_MODE="${PG_DUMP_MODE}" \
python3 - <<'PY'
import os
import subprocess
import sys
from urllib.parse import parse_qs, unquote, urlparse

raw = os.environ["BACKUP_DATABASE_URL"].strip()
for prefix in ("postgresql+psycopg://", "postgresql+asyncpg://", "postgres://"):
    if raw.startswith(prefix):
        raw = "postgresql://" + raw[len(prefix):]
        break

parsed = urlparse(raw)
if parsed.scheme != "postgresql" or not parsed.hostname:
    sys.exit("ERROR: Invalid BACKUP_DATABASE_URL PostgreSQL URI.")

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

env = os.environ.copy()
env.update(pg_env)

if os.environ["PG_DUMP_MODE"] == "local":
    cmd = [
        "pg_dump",
        "--no-password",
        "--format=custom",
        "--compress=6",
        "--no-owner",
        "--no-acl",
        f"--file={os.environ['DUMP_PATH']}",
    ]
else:
    cmd = [
        "docker",
        "run",
        "--rm",
        "--network",
        "host",
        "--user",
        f"{os.getuid()}:{os.getgid()}",
    ]
    for k, v in pg_env.items():
        if v:
            cmd.extend(["-e", k])
    cmd.extend([
        "-v", f"{os.environ['ABS_BACKUP_DIR']}:/backups",
        os.environ["PG_IMAGE"],
        "sh",
        "-c",
        'umask 077 && exec pg_dump --no-password --format=custom --compress=6 --no-owner --no-acl --file="/backups/$1"',
        "_",
        os.environ["BASE_NAME"],
    ])

rc = subprocess.run(cmd, env=env).returncode
if rc != 0:
    sys.exit(rc)
PY

if [[ ! -s "${DUMP_PATH}" ]]; then
  echo "ERROR: Backup file is missing or empty: ${DUMP_PATH}" >&2
  exit 1
fi
chmod 600 "${DUMP_PATH}"

FINAL_PATH="${DUMP_PATH}"

if [[ -n "${BACKUP_AGE_PUBLIC_KEY:-}" ]]; then
  if ! command -v age >/dev/null 2>&1; then
    echo "ERROR: BACKUP_AGE_PUBLIC_KEY is set, but 'age' CLI is not installed." >&2
    exit 1
  fi
  ENC_PATH="${DUMP_PATH}.age"
  age -r "${BACKUP_AGE_PUBLIC_KEY}" -o "${ENC_PATH}" "${DUMP_PATH}"
  chmod 600 "${ENC_PATH}"
  if [[ "${KEEP_PLAINTEXT}" != "true" ]]; then
    rm -f "${DUMP_PATH}"
  fi
  FINAL_PATH="${ENC_PATH}"
  echo "Encrypted backup created -> ${FINAL_PATH}"
else
  echo "WARNING: BACKUP_AGE_PUBLIC_KEY not set; backup is unencrypted. Keep strictly local/private!" >&2
fi

SHA_FILE="${FINAL_PATH}.sha256"
if command -v sha256sum >/dev/null 2>&1; then
  (cd "${ABS_BACKUP_DIR}" && sha256sum "$(basename "${FINAL_PATH}")") > "${SHA_FILE}"
  chmod 600 "${SHA_FILE}"
elif command -v shasum >/dev/null 2>&1; then
  (cd "${ABS_BACKUP_DIR}" && shasum -a 256 "$(basename "${FINAL_PATH}")") > "${SHA_FILE}"
  chmod 600 "${SHA_FILE}"
else
  echo "ERROR: Neither sha256sum nor shasum found; cannot produce required checksum file." >&2
  exit 1
fi

BYTES="$(wc -c < "${FINAL_PATH}" | tr -d ' ')"
echo "Backup complete (${PG_DUMP_MODE}):"
echo "  File:     ${FINAL_PATH} (${BYTES} bytes)"
echo "  SHA-256:  $(cat "${SHA_FILE}")"
echo "REMINDER: Verify restore with ./scripts/restore_verify.sh and NEVER commit backups to Git."

if [[ -n "${HEALTHCHECK_PING_URL:-}" ]]; then
  if command -v curl >/dev/null 2>&1; then
    curl -fsS -m 10 --retry 3 "${HEALTHCHECK_PING_URL}" >/dev/null
    echo "Healthcheck ping succeeded."
  else
    echo "WARNING: HEALTHCHECK_PING_URL set, but curl is unavailable." >&2
  fi
fi
