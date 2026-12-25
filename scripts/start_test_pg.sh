#!/usr/bin/env bash
# ==============================================================================
# Start isolated local PostgreSQL 17 Docker container for tests & dev ONLY.
# NEVER connects to or modifies production Supabase (`dudvuoinkdyetcipwknf`).
#
# Usage:
#   ./scripts/start_test_pg.sh           # Start (or reuse) container on 127.0.0.1:55432
#   ./scripts/start_test_pg.sh --reset   # Remove container/volume and start clean
#   ./scripts/start_test_pg.sh --stop    # Stop and remove test container
# ==============================================================================
set -euo pipefail

CONTAINER_NAME="${TEST_PG_CONTAINER:-finance-test-pg}"
PG_IMAGE="${TEST_PG_IMAGE:-postgres:17}"
PG_PORT="${TEST_PG_PORT:-55432}"
PG_USER="${TEST_PG_USER:-finance_test}"
PG_PASSWORD="${TEST_PG_PASSWORD:-local_test_only}"
PG_DB="${TEST_PG_DB:-finance_ledger_test}"

# Safety guard: refuse to manage arbitrary containers not prefixed with finance-test-pg
if [[ "${CONTAINER_NAME}" != finance-test-pg* ]]; then
  echo "ERROR: TEST_PG_CONTAINER must start with 'finance-test-pg' (got: ${CONTAINER_NAME})" >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker is required to run isolated PostgreSQL 17 tests." >&2
  exit 1
fi

ACTION="start"
if [[ "${1:-}" == "--stop" ]]; then
  ACTION="stop"
elif [[ "${1:-}" == "--reset" ]]; then
  ACTION="reset"
elif [[ -n "${1:-}" ]]; then
  echo "Usage: $0 [--reset|--stop]" >&2
  exit 1
fi

if [[ "${ACTION}" == "stop" ]]; then
  if docker ps -a --format '{{.Names}}' | grep -qx "${CONTAINER_NAME}"; then
    docker rm -f -v "${CONTAINER_NAME}" >/dev/null
    echo "Stopped and removed isolated test container '${CONTAINER_NAME}'."
  else
    echo "Test container '${CONTAINER_NAME}' is not present."
  fi
  exit 0
fi

if [[ "${ACTION}" == "reset" ]]; then
  if docker ps -a --format '{{.Names}}' | grep -qx "${CONTAINER_NAME}"; then
    docker rm -f -v "${CONTAINER_NAME}" >/dev/null
    echo "Reset: removed previous container '${CONTAINER_NAME}'."
  fi
fi

if docker ps --format '{{.Names}}' | grep -qx "${CONTAINER_NAME}"; then
  echo "Container '${CONTAINER_NAME}' is already running."
elif docker ps -a --format '{{.Names}}' | grep -qx "${CONTAINER_NAME}"; then
  docker start "${CONTAINER_NAME}" >/dev/null
  echo "Started existing container '${CONTAINER_NAME}'."
else
  # Match Supabase PG 17 collation (en_US.UTF-8) for Kannada UTF-8 parity.
  docker run -d \
    --name "${CONTAINER_NAME}" \
    -e POSTGRES_USER="${PG_USER}" \
    -e POSTGRES_PASSWORD="${PG_PASSWORD}" \
    -e POSTGRES_DB="${PG_DB}" \
    -e POSTGRES_INITDB_ARGS="--encoding=UTF8 --locale=en_US.UTF-8" \
    -e TZ=UTC \
    -p "127.0.0.1:${PG_PORT}:5432" \
    --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=512m \
    "${PG_IMAGE}" \
    -c timezone=UTC \
    -c log_min_duration_statement=500 \
    >/dev/null
  echo "Created isolated tmpfs container '${CONTAINER_NAME}' (${PG_IMAGE}) on 127.0.0.1:${PG_PORT}."
fi

echo -n "Waiting for PostgreSQL readiness"
for _ in $(seq 1 40); do
  if docker exec "${CONTAINER_NAME}" pg_isready -U "${PG_USER}" -d "${PG_DB}" >/dev/null 2>&1; then
    echo " — READY."
    cat <<EOF
Local isolated test database ready (ephemeral tmpfs — destroyed on --stop/--reset):
  TEST_DATABASE_URL=postgresql+psycopg://${PG_USER}:${PG_PASSWORD}@127.0.0.1:${PG_PORT}/${PG_DB}
EOF
    exit 0
  fi
  echo -n "."
  sleep 0.5
done

echo ""
echo "ERROR: PostgreSQL did not become ready in time. Inspect logs with: docker logs ${CONTAINER_NAME}" >&2
exit 1
