from __future__ import annotations

import unicodedata
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from pydantic import BaseModel, ValidationError

from app.core.clock import format_utc_iso, today_ist
from app.core.config import Settings, normalize_database_url
from app.core.csv_sanitize import UTF8_BOM, render_csv_bytes, sanitize_csv_cell
from app.core.money import DeductionPct, PositiveMoney, format_decimal
from app.core.security import (
    derive_csrf_token,
    generate_session_token,
    hash_password,
    hash_session_token,
    is_origin_allowed,
    verify_csrf_token,
    verify_password,
)
from app.core.unicode_norm import (
    build_search_text,
    escape_like,
    normalize_optional_text,
    normalize_required_name,
    normalize_search_query,
)


def test_ist_midnight_boundary_t15() -> None:
    # 2026-12-24 18:35 UTC == 2026-12-25 00:05 IST
    utc_dt = datetime(2026, 12, 24, 18, 35, 0, tzinfo=UTC)
    assert today_ist(utc_dt) == date(2026, 12, 25)
    assert format_utc_iso(utc_dt) == "2026-12-24T18:35:00Z"

    # 2026-12-24 18:29 UTC == 2026-12-24 23:59 IST
    utc_before = datetime(2026, 12, 24, 18, 29, 0, tzinfo=UTC)
    assert today_ist(utc_before) == date(2026, 12, 24)


def test_kannada_unicode_normalization_preserves_zwj_zwnj() -> None:
    nfd_sample = unicodedata.normalize("NFD", "  ಅಂಗಡಿ   ರಮೇಶ್\u200d  ")
    cleaned = normalize_required_name(nfd_sample, "Name")
    assert cleaned == unicodedata.normalize("NFC", "ಅಂಗಡಿ ರಮೇಶ್\u200d")
    assert "\u200d" in cleaned

    # ZWNJ preserved, BOM and control chars stripped
    with_zwnj = "\ufeffರಮೇಶ್\u200c\x07  "
    assert normalize_optional_text(with_zwnj) == unicodedata.normalize("NFC", "ರಮೇಶ್\u200c")
    assert normalize_optional_text("   \t  ") is None

    with pytest.raises(ValueError):
        normalize_required_name("   ", "Name")
    with pytest.raises(ValueError):
        normalize_required_name("abc\x00def", "Name")

    assert build_search_text("ರಮೇಶ್", "ಅಂಗಡಿ ರಮೇಶ್", "Ramesh Angadi") == "ರಮೇಶ್ ಅಂಗಡಿ ರಮೇಶ್ ramesh angadi"
    assert normalize_search_query("  RAMESH  ") == "ramesh"
    assert escape_like("50%_test\\") == "50\\%\\_test\\\\"


def test_csv_utf8_bom_kannada_and_formula_sanitization_ec39() -> None:
    assert sanitize_csv_cell("=SUM(A1:A2)") == "'=SUM(A1:A2)"
    assert sanitize_csv_cell("+cmd|' /C calc'!A0") == "'+cmd|' /C calc'!A0"
    assert sanitize_csv_cell("-100+200") == "'-100+200"
    assert sanitize_csv_cell("@SUM(1+1)") == "'@SUM(1+1)"
    assert sanitize_csv_cell("\t=1") == "'\t=1"
    assert sanitize_csv_cell(" =HYPERLINK('x')") == "' =HYPERLINK('x')"
    assert sanitize_csv_cell(Decimal("50000.00"), is_numeric=True) == "50000.00"
    assert sanitize_csv_cell("ರಮೇಶ್") == "ರಮೇಶ್"

    raw = render_csv_bytes(
        ["name_kn", "amount", "reason"],
        [["ರಮೇಶ್", Decimal("50000.00"), "=SUM(A1:A2)"]],
        numeric_indices={1},
    )
    assert raw.startswith(UTF8_BOM.encode("utf-8"))
    text = raw.decode("utf-8-sig")
    assert "ರಮೇಶ್,50000.00,'=SUM(A1:A2)" in text


class _MoneyPayload(BaseModel):
    amount: PositiveMoney
    pct: DeductionPct


def test_strict_money_rejects_raw_floats_and_excess_precision() -> None:
    ok = _MoneyPayload(amount="50000", pct="7.5")
    assert ok.amount == Decimal("50000.00")
    assert ok.pct == Decimal("7.50")
    assert format_decimal(ok.amount) == "50000.00"

    ok_int = _MoneyPayload(amount=500, pct=10)
    assert ok_int.amount == Decimal("500.00")

    with pytest.raises(ValidationError) as exc_float:
        _MoneyPayload(amount=500.5, pct="10")  # type: ignore[arg-type]
    assert exc_float.value.errors()[0]["type"] == "invalid_decimal"

    with pytest.raises(ValidationError):
        _MoneyPayload(amount="500.123", pct="10")

    with pytest.raises(ValidationError):
        _MoneyPayload(amount="1e4", pct="10")

    with pytest.raises(ValidationError):
        _MoneyPayload(amount="0.00", pct="10")

    with pytest.raises(ValidationError):
        _MoneyPayload(amount=True, pct="10")  # type: ignore[arg-type]


def test_security_hashing_csrf_and_origin() -> None:
    pw_hash = hash_password("SecurePass#2026")
    assert pw_hash.startswith("$argon2id$")
    assert verify_password(pw_hash, "SecurePass#2026") is True
    assert verify_password(pw_hash, "wrong-password") is False

    token = generate_session_token()
    th = hash_session_token(token)
    assert len(th) == 64

    csrf = derive_csrf_token(token, "secret-key")
    assert verify_csrf_token(token, csrf, "secret-key") is True
    assert verify_csrf_token(token, csrf + "x", "secret-key") is False

    assert is_origin_allowed("https://app.example.com", None, ["https://app.example.com"]) is True
    assert is_origin_allowed("https://evil.example.com", None, ["https://app.example.com"]) is False
    assert is_origin_allowed("null", None, ["https://app.example.com"]) is False
    assert is_origin_allowed(None, None, ["https://app.example.com"]) is True


def test_config_pooler_detection_and_prod_guards() -> None:
    assert normalize_database_url("postgres://u:p@host:5432/db") == "postgresql+psycopg://u:p@host:5432/db"
    cfg_tx = Settings(
        app_env="development",
        database_url="postgresql://u:p@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require",
    )
    assert cfg_tx.disables_prepared_statements is True
    assert cfg_tx.uses_null_pool is True

    with pytest.raises(ValueError):
        Settings(app_env="production", session_cookie_secure=False, session_secret_key="x" * 40)

    with pytest.raises(ValueError):
        Settings(app_env="production", session_cookie_secure=True, session_secret_key="short")

    cfg_prod = Settings(
        app_env="production",
        session_cookie_secure=True,
        session_secret_key="a" * 40,
        csrf_secret_key="b" * 40,
        session_cookie_name="fl_session",
        cors_origins="https://app.example.com",
        frontend_base_url="https://app.example.com",
        database_url="postgresql://u:p@db.example.com:5432/db?sslmode=require",
        migration_database_url=None,
    )
    assert cfg_prod.effective_cookie_name == "__Host-fl_session"
