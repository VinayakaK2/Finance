from __future__ import annotations

from collections.abc import Generator
from functools import lru_cache
from typing import Any

from sqlalchemy import Engine, MetaData, create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import Settings, get_settings

NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_N_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


def _attach_tx_pooler_timeouts(engine: Engine) -> None:
    """Apply UTC timezone and safety timeouts per transaction for Supavisor :6543."""

    @event.listens_for(engine, "begin")
    def _set_local_safety_gucs(conn: Any) -> None:
        conn.execute(text("SET LOCAL timezone = 'UTC'"))
        conn.execute(text("SET LOCAL statement_timeout = '10s'"))
        conn.execute(text("SET LOCAL lock_timeout = '3s'"))
        conn.execute(text("SET LOCAL idle_in_transaction_session_timeout = '15s'"))


def build_engine(settings: Settings | None = None, *, for_migrations: bool = False) -> Engine:
    """Create a SQLAlchemy 2.x psycopg v3 engine safe for Supabase Supavisor poolers."""
    cfg = settings or get_settings()
    url = cfg.effective_migration_url if for_migrations else cfg.effective_database_url
    if not url:
        raise RuntimeError("DATABASE_URL is not configured.")

    connect_args: dict[str, Any] = {
        "connect_timeout": cfg.db_connect_timeout_seconds,
    }
    if cfg.db_ssl_mode and "sslmode=" not in url:
        connect_args["sslmode"] = cfg.db_ssl_mode

    if for_migrations:
        return create_engine(
            url,
            poolclass=NullPool,
            pool_pre_ping=True,
            hide_parameters=cfg.is_production,
            connect_args=connect_args,
        )

    if cfg.disables_prepared_statements:
        connect_args["prepare_threshold"] = None
    else:
        connect_args["options"] = (
            "-c timezone=UTC "
            "-c statement_timeout=10000 "
            "-c lock_timeout=3000 "
            "-c idle_in_transaction_session_timeout=15000"
        )

    if cfg.uses_null_pool:
        engine = create_engine(
            url,
            poolclass=NullPool,
            hide_parameters=cfg.is_production,
            connect_args=connect_args,
        )
    else:
        engine = create_engine(
            url,
            pool_size=cfg.db_pool_size,
            max_overflow=cfg.db_max_overflow,
            pool_timeout=cfg.db_pool_timeout_seconds,
            pool_recycle=cfg.db_pool_recycle_seconds,
            pool_pre_ping=True,
            hide_parameters=cfg.is_production,
            connect_args=connect_args,
        )

    if cfg.disables_prepared_statements:
        _attach_tx_pooler_timeouts(engine)

    return engine


@lru_cache
def get_engine() -> Engine:
    return build_engine(get_settings())


@lru_cache
def get_session_factory() -> sessionmaker[Session]:
    return sessionmaker(bind=get_engine(), autoflush=False, expire_on_commit=False)


def reset_engine_cache() -> None:
    """Dispose cached engine and reset caches (used by tests)."""
    if get_engine.cache_info().currsize:
        get_engine().dispose()
    get_engine.cache_clear()
    get_session_factory.cache_clear()


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding one isolated sync DB session per request."""
    session = get_session_factory()()
    try:
        yield session
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
