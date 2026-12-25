# ==============================================================================
# Finance Ledger API — Production Container Image (Render / Docker)
# ==============================================================================
# Build context: `backend/` (`dockerContext: .` under `rootDir: backend`).
# Runtime: Python 3.12 slim, non-root user, UTC system clock + tzdata so
# `ZoneInfo("Asia/Kolkata")` always resolves reliably for IST business dates.
#
# Supply-chain hardening note (SEC-22):
#   Before public/regulated release, pin the base image by SHA-256 digest
#   (e.g. `FROM python:3.12-slim@sha256:<verified-digest>`) and install from a
#   hash-locked requirements file (`pip install --require-hashes -r ...`).
#
# Migrations are NOT auto-run on container startup to prevent multi-instance
# race conditions or unbacked schema changes. Run `alembic upgrade head` via a
# controlled operator shell or Render's paid-plan `preDeployCommand`.
# ==============================================================================

FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    TZ=UTC \
    APP_TIMEZONE=Asia/Kolkata \
    PORT=8000 \
    FORWARDED_ALLOW_IPS=127.0.0.1

# Install tzdata (for ZoneInfo("Asia/Kolkata")) and CA certificates (for TLS
# verification to Supabase PostgreSQL and outbound HTTPS).
RUN apt-get update \
    && apt-get install -y --no-install-recommends tzdata ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Create dedicated unprivileged runtime user and group.
RUN groupadd --system --gid 10001 appgroup \
    && useradd --system --uid 10001 --gid appgroup --home-dir /app --no-create-home --shell /usr/sbin/nologin appuser

WORKDIR /app

# Copy packaging metadata and application source together (editable-free install
# compatible with PEP 517/518 `pyproject.toml` using setuptools/hatchling).
COPY pyproject.toml alembic.ini ./
COPY alembic ./alembic
COPY app ./app

RUN pip install --no-cache-dir . \
    && rm -rf /root/.cache

# Switch to unprivileged user (files remain root-owned read-only to appuser).
USER appuser

EXPOSE 8000

# Lightweight stdlib healthcheck (Render also polls `healthCheckPath` directly).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import os, urllib.request; port = os.getenv('PORT', '8000'); urllib.request.urlopen(f'http://127.0.0.1:{port}/api/v1/health/live', timeout=4).read()" || exit 1

# Use `exec` so uvicorn receives SIGTERM directly for graceful shutdown.
# Explicitly pass `--forwarded-allow-ips` (defaults strictly to loopback unless
# configured in Render env) so clients cannot spoof X-Forwarded-For/Proto.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips=\"${FORWARDED_ALLOW_IPS:-127.0.0.1}\""]
