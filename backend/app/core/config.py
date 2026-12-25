from __future__ import annotations

from functools import lru_cache
from typing import Literal
from urllib.parse import parse_qs, urlparse

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_database_url(url: str) -> str:
    """Normalize postgresql:// or postgres:// URLs to SQLAlchemy psycopg v3 dialect."""
    raw = url.strip()
    if raw.startswith("postgres://"):
        return "postgresql+psycopg://" + raw[len("postgres://") :]
    if raw.startswith("postgresql://"):
        return "postgresql+psycopg://" + raw[len("postgresql://") :]
    return raw


def _url_sslmode(url: str) -> str | None:
    try:
        qs = parse_qs(urlparse(url).query)
    except ValueError:
        return None
    vals = qs.get("sslmode")
    if not vals:
        return None
    return vals[-1].strip().lower()


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_env: str = "development"
    app_name: str = "Finance Ledger API"
    app_timezone: str = "Asia/Kolkata"
    default_currency: str = "INR"
    api_v1_prefix: str = "/api/v1"
    docs_enabled: bool = True
    log_level: str = "INFO"

    # Database
    database_url: str = ""
    migration_database_url: str | None = None
    db_pool_size: int = Field(default=3, ge=1, le=20)
    db_max_overflow: int = Field(default=2, ge=0, le=20)
    db_pool_timeout_seconds: int = Field(default=10, ge=1, le=60)
    db_connect_timeout_seconds: int = Field(default=10, ge=1, le=60)
    db_pool_recycle_seconds: int = Field(default=300, ge=30, le=3600)
    db_ssl_mode: str | None = None
    db_use_null_pool: bool = False
    db_disable_prepared_statements: bool = False

    # Sessions / Auth / CSRF
    session_secret_key: str = ""
    csrf_secret_key: str = ""
    session_cookie_name: str = "fl_session_dev"
    session_cookie_secure: bool = False
    session_cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    session_cookie_domain: str | None = None
    session_ttl_hours: int = Field(default=336, ge=1, le=720)
    session_idle_timeout_minutes: int = Field(default=1440, ge=5, le=10080)

    # CORS / Hosts / Proxy
    cors_origins: str = "http://localhost:3000"
    cors_allowed_origins: str | None = None
    allowed_hosts: str = "localhost,127.0.0.1"
    frontend_base_url: str = "http://localhost:3000"
    trusted_proxy_count: int = Field(default=0, ge=0, le=5)
    max_request_body_bytes: int = Field(default=1_048_576, ge=1024, le=10_485_760)

    # Rate Limiting & Lockout
    rate_limit_enabled: bool = True
    login_rate_limit_per_minute: int = Field(default=10, ge=1, le=1000)
    api_rate_limit_per_minute: int = Field(default=240, ge=10, le=10000)
    login_lockout_threshold: int = Field(default=5, ge=3, le=50)
    login_lockout_minutes: int = Field(default=15, ge=1, le=1440)

    @model_validator(mode="after")
    def _validate_prod_security(self) -> Settings:
        if not self.is_production:
            return self

        if not self.session_cookie_secure:
            raise ValueError("SESSION_COOKIE_SECURE must be true in production.")
        if self.session_cookie_samesite == "none" and not self.session_cookie_secure:
            raise ValueError("SameSite=None requires Secure cookies.")
        if not self.session_secret_key or len(self.session_secret_key) < 32:
            raise ValueError(
                "SESSION_SECRET_KEY must be set to at least 32 chars in production."
            )
        if not self.csrf_secret_key or len(self.csrf_secret_key) < 32:
            raise ValueError(
                "CSRF_SECRET_KEY must be set to at least 32 chars in production."
            )
        if self.csrf_secret_key == self.session_secret_key:
            raise ValueError("CSRF_SECRET_KEY must differ from SESSION_SECRET_KEY in production.")

        origins = self.cors_origin_list
        for origin in origins:
            if "*" in origin or not origin.lower().startswith("https://"):
                raise ValueError(
                    "Production CORS_ORIGINS must use explicit https:// origins (no wildcards)."
                )

        if self.frontend_base_url:
            fb = self.frontend_base_url.strip().rstrip("/")
            if "*" in fb or not fb.lower().startswith("https://"):
                raise ValueError("Production FRONTEND_BASE_URL must use explicit https:// URL.")

        allowed_ssl = {"require", "verify-ca", "verify-full"}
        for label, raw_url in (
            ("DATABASE_URL", self.database_url),
            ("MIGRATION_DATABASE_URL", self.migration_database_url or ""),
        ):
            if not raw_url:
                continue
            url_mode = _url_sslmode(raw_url)
            if url_mode is not None:
                if url_mode not in allowed_ssl:
                    raise ValueError(
                        f"{label} must enforce TLS (sslmode=require/verify-ca/verify-full) in production."
                    )
            else:
                env_mode = (self.db_ssl_mode or "").strip().lower()
                if env_mode not in allowed_ssl:
                    raise ValueError(
                        f"{label} requires TLS sslmode=require (or DB_SSL_MODE=require) in production."
                    )

        return self

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() == "production"

    @property
    def effective_database_url(self) -> str:
        return normalize_database_url(self.database_url)

    @property
    def effective_migration_url(self) -> str:
        raw = self.migration_database_url or self.database_url
        return normalize_database_url(raw)

    @property
    def db_port(self) -> int | None:
        if not self.database_url:
            return None
        try:
            return urlparse(normalize_database_url(self.database_url)).port
        except ValueError:
            return None

    @property
    def disables_prepared_statements(self) -> bool:
        return self.db_disable_prepared_statements or self.db_port == 6543

    @property
    def uses_null_pool(self) -> bool:
        return self.db_use_null_pool or self.disables_prepared_statements

    @property
    def cors_origin_list(self) -> list[str]:
        raw = self.cors_allowed_origins if self.cors_allowed_origins else self.cors_origins
        return [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]

    @property
    def allowed_host_list(self) -> list[str]:
        return [h.strip().lower() for h in self.allowed_hosts.split(",") if h.strip()]

    @property
    def effective_csrf_secret(self) -> str:
        if self.csrf_secret_key:
            return self.csrf_secret_key
        if self.is_production:
            raise RuntimeError("CSRF_SECRET_KEY is required in production.")
        return self.session_secret_key or "dev-only-csrf-key-not-for-prod"

    @property
    def effective_cookie_name(self) -> str:
        if self.is_production and self.session_cookie_secure:
            if not self.session_cookie_domain and not self.session_cookie_name.startswith("__Host-"):
                return "__Host-fl_session"
        return self.session_cookie_name


@lru_cache
def get_settings() -> Settings:
    return Settings()
