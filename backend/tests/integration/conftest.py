from __future__ import annotations

import os
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text

from alembic import command
from app.core.config import get_settings
from app.core.db import get_engine, get_session_factory, reset_engine_cache
from app.core.middleware import login_rate_limiter
from app.core.security import hash_password
from app.main import create_app
from app.modules.auth.models import User

TEST_DB_URL = os.getenv(
    "TEST_DATABASE_URL",
    "postgresql+psycopg://finance_test:local_test_only@127.0.0.1:55432/finance_ledger_test",
)


def _alembic_config() -> Config:
    backend_dir = Path(__file__).resolve().parents[2]
    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    return cfg


@pytest.fixture(scope="session")
def pg_migrated() -> Generator[str, None, None]:
    # Safety guard: refuse to ever run integration tests against non-localhost DB URLs.
    if "127.0.0.1" not in TEST_DB_URL and "localhost" not in TEST_DB_URL:
        raise RuntimeError(f"Refusing to run integration tests against remote DB: {TEST_DB_URL}")

    os.environ["APP_ENV"] = "test"
    os.environ["DATABASE_URL"] = TEST_DB_URL
    os.environ["MIGRATION_DATABASE_URL"] = TEST_DB_URL
    os.environ["SESSION_COOKIE_SECURE"] = "false"
    os.environ["SESSION_COOKIE_NAME"] = "fl_session_test"
    os.environ["RATE_LIMIT_ENABLED"] = "true"
    os.environ["LOGIN_RATE_LIMIT_PER_MINUTE"] = "100"
    os.environ["LOGIN_LOCKOUT_THRESHOLD"] = "5"
    os.environ["CORS_ORIGINS"] = "http://localhost:3000,http://testserver"
    os.environ["FRONTEND_BASE_URL"] = "http://localhost:3000"

    get_settings.cache_clear()
    reset_engine_cache()

    cfg = _alembic_config()
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    # Also verify full reversibility round-trip once
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")

    yield TEST_DB_URL
    reset_engine_cache()


@pytest.fixture()
def clean_db(pg_migrated: str) -> Generator[None, None, None]:
    """Reset mutable tables between tests while preserving append-only trigger protections."""
    engine = get_engine()
    with engine.begin() as conn:
        # Temporarily disable append-only triggers strictly on isolated local test container.
        conn.execute(text("ALTER TABLE public.audit_logs DISABLE TRIGGER trg_audit_logs_append_only"))
        conn.execute(
            text(
                "ALTER TABLE public.loan_status_history DISABLE TRIGGER trg_loan_status_history_append_only"
            )
        )
        conn.execute(
            text(
                "ALTER TABLE public.collection_entries DISABLE TRIGGER trg_collection_entries_no_delete"
            )
        )
        conn.execute(
            text(
                "ALTER TABLE public.completion_adjustments DISABLE TRIGGER trg_completion_adjustments_no_delete"
            )
        )
        conn.execute(
            text(
                "TRUNCATE TABLE "
                "public.idempotency_keys, "
                "public.audit_logs, "
                "public.loan_status_history, "
                "public.completion_adjustments, "
                "public.collection_entries, "
                "public.loans, "
                "public.persons, "
                "public.sessions, "
                "public.business_settings, "
                "public.users "
                "RESTART IDENTITY"
            )
        )
        conn.execute(
            text(
                """
                INSERT INTO public.business_settings (
                    id, business_name, default_deduction_pct, default_daily_pct,
                    timezone, currency_code, rounding_mode, installment_rounding_step,
                    allow_overpayment_override, allow_reopen_completed_loan,
                    default_kannada_input_mode, max_backdate_days, version, updated_by
                ) VALUES (
                    1, 'Finance Ledger', 10.00, 1.00,
                    'Asia/Kolkata', 'INR', 'ROUND_HALF_UP', 1.00,
                    false, false, 'PHONETIC', NULL, 1, NULL
                )
                ON CONFLICT (id) DO UPDATE SET
                    business_name = EXCLUDED.business_name,
                    default_deduction_pct = EXCLUDED.default_deduction_pct,
                    default_daily_pct = EXCLUDED.default_daily_pct,
                    rounding_mode = EXCLUDED.rounding_mode,
                    installment_rounding_step = EXCLUDED.installment_rounding_step,
                    allow_overpayment_override = EXCLUDED.allow_overpayment_override,
                    allow_reopen_completed_loan = EXCLUDED.allow_reopen_completed_loan,
                    default_kannada_input_mode = EXCLUDED.default_kannada_input_mode,
                    max_backdate_days = EXCLUDED.max_backdate_days,
                    version = EXCLUDED.version,
                    updated_by = EXCLUDED.updated_by
                """
            )
        )
        conn.execute(text("ALTER TABLE public.audit_logs ENABLE TRIGGER trg_audit_logs_append_only"))
        conn.execute(
            text(
                "ALTER TABLE public.loan_status_history ENABLE TRIGGER trg_loan_status_history_append_only"
            )
        )
        conn.execute(
            text(
                "ALTER TABLE public.collection_entries ENABLE TRIGGER trg_collection_entries_no_delete"
            )
        )
        conn.execute(
            text(
                "ALTER TABLE public.completion_adjustments ENABLE TRIGGER trg_completion_adjustments_no_delete"
            )
        )
    login_rate_limiter.reset()
    yield


@pytest.fixture()
def seeded_users(clean_db: None) -> dict[str, dict[str, str | int]]:
    sf = get_session_factory()
    with sf() as db:
        owner = User(
            username="owner",
            email="owner@example.com",
            password_hash=hash_password("OwnerPass#2026"),
            display_name="Papa",
            role="OWNER",
            preferred_language="kn",
            is_active=True,
        )
        operator = User(
            username="son",
            email="son@example.com",
            password_hash=hash_password("OperatorPass#2026"),
            display_name="Son",
            role="OPERATOR",
            preferred_language="kn",
            is_active=True,
        )
        db.add_all([owner, operator])
        db.commit()
        db.refresh(owner)
        db.refresh(operator)
        return {
            "owner": {"id": owner.id, "username": "owner", "password": "OwnerPass#2026"},
            "operator": {"id": operator.id, "username": "son", "password": "OperatorPass#2026"},
        }


@pytest.fixture()
def client(seeded_users: dict[str, dict[str, str | int]]) -> Generator[TestClient, None, None]:
    app = create_app()
    with TestClient(app) as tc:
        yield tc
