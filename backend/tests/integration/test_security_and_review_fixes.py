from __future__ import annotations

import csv
import io
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import InternalError, ProgrammingError

from app.cli import main as cli_main
from app.core.clock import today_ist
from app.core.config import Settings
from app.core.csv_sanitize import sanitize_csv_cell
from app.core.db import get_session_factory
from app.core.logging import is_sensitive_key
from app.core.middleware import InMemoryRateLimiter, get_client_ip
from app.main import create_app

pytestmark = pytest.mark.integration

CSRF_HDR = {"X-Requested-With": "FinanceLedger"}


def _idem_headers(key: str | None = None) -> dict[str, str]:
    return {**CSRF_HDR, "Idempotency-Key": key or str(uuid.uuid4())}


def _login(client: TestClient, username: str, password: str) -> dict:
    r = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
        headers=CSRF_HDR,
    )
    assert r.status_code == 200, r.text
    return r.json()


def test_security_unit_guards_prod_config_csv_and_limiter() -> None:
    # SEC-03: wildcard CORS, missing/weak/reused CSRF_SECRET_KEY, insecure sslmode rejected in prod
    with pytest.raises(ValueError, match="CORS_ORIGINS"):
        Settings(
            app_env="production",
            session_cookie_secure=True,
            session_secret_key="s" * 40,
            csrf_secret_key="c" * 40,
            cors_origins="*",
            database_url="postgresql://u:p@db.example.com:5432/db?sslmode=require",
            frontend_base_url="https://app.example.com",
        )
    with pytest.raises(ValueError, match="CSRF_SECRET_KEY"):
        Settings(
            app_env="production",
            session_cookie_secure=True,
            session_secret_key="s" * 40,
            csrf_secret_key="",
            cors_origins="https://app.example.com",
            database_url="postgresql://u:p@db.example.com:5432/db?sslmode=require",
            frontend_base_url="https://app.example.com",
        )
    with pytest.raises(ValueError, match="differ"):
        Settings(
            app_env="production",
            session_cookie_secure=True,
            session_secret_key="s" * 40,
            csrf_secret_key="s" * 40,
            cors_origins="https://app.example.com",
            database_url="postgresql://u:p@db.example.com:5432/db?sslmode=require",
            frontend_base_url="https://app.example.com",
        )
    with pytest.raises(ValueError, match="TLS"):
        Settings(
            app_env="production",
            session_cookie_secure=True,
            session_secret_key="s" * 40,
            csrf_secret_key="c" * 40,
            cors_origins="https://app.example.com",
            database_url="postgresql://u:p@db.example.com:5432/db?sslmode=disable",
            db_ssl_mode="require",
            frontend_base_url="https://app.example.com",
        )

    # Valid prod config passes
    prod = Settings(
        app_env="production",
        session_cookie_secure=True,
        session_secret_key="s" * 40,
        csrf_secret_key="c" * 40,
        cors_origins="https://app.example.com",
        database_url="postgresql://u:p@db.example.com:5432/db?sslmode=require",
        migration_database_url=None,
        frontend_base_url="https://app.example.com",
    )
    assert prod.effective_cookie_name == "__Host-fl_session"

    # SEC-10: CSV bypass variants neutralized
    assert sanitize_csv_cell(" \t=SUM(1+1)") == "' \t=SUM(1+1)"
    assert sanitize_csv_cell("\n=cmd") == "'\n=cmd"
    assert sanitize_csv_cell("\x0b+1") == "'\x0b+1"
    assert sanitize_csv_cell("\x0c-1") == "'\x0c-1"
    assert sanitize_csv_cell("\u00a0@SUM(1)") == "'\u00a0@SUM(1)"
    assert sanitize_csv_cell("|cmd|' /C calc'!A0") == "'|cmd|' /C calc'!A0"

    # SEC-18: substring secret scrubbing
    for k in ("x-csrf-token", "backup_database_url", "resend_api_key", "current_password", "dsn"):
        assert is_sensitive_key(k) is True
    assert is_sensitive_key("loan_amount") is False

    # SEC-02: bounded rate limiter evicts stale keys & caps size
    limiter = InMemoryRateLimiter(max_keys=5, sweep_interval=10)
    for i in range(20):
        limiter.allow(f"ip-{i}", 5, window_seconds=60.0)
    assert limiter.key_count() <= 5

    # SEC-02: get_client_ip ignores spoofed XFF when TRUSTED_PROXY_COUNT=0
    class _FakeClient:
        host = "198.51.100.7"

    class _FakeReq:
        headers = {"x-forwarded-for": "1.2.3.4, 203.0.113.9"}
        client = _FakeClient()

    assert get_client_ip(_FakeReq()) == "198.51.100.7"  # type: ignore[arg-type]


def test_update_immutability_triggers_sec11(
    seeded_users: dict[str, dict[str, str | int]],
) -> None:
    owner_id = int(seeded_users["owner"]["id"])
    sf = get_session_factory()
    today = today_ist()

    with sf() as db:
        pid = int(
            db.execute(
                text("INSERT INTO public.persons (name_kn, created_by) VALUES ('ರಮೇಶ್', :u) RETURNING id"),
                {"u": owner_id},
            ).scalar_one()
        )
        lid = int(
            db.execute(
                text(
                    "INSERT INTO public.loans (person_id, loan_date, loan_amount, deduction_pct, "
                    "deduction_amount, disbursed_amount, repayment_target, default_daily_amount, "
                    "status, created_by, updated_by) "
                    "VALUES (:p, :d, 10000.00, 10.00, 1000.00, 9000.00, 10000.00, 100.00, "
                    "'ACTIVE', :u, :u) RETURNING id"
                ),
                {"p": pid, "d": today, "u": owner_id},
            ).scalar_one()
        )
        ce_id = int(
            db.execute(
                text(
                    "INSERT INTO public.collection_entries (loan_id, collection_date, status, amount, "
                    "default_amount_snapshot, entry_source, is_backdated, idempotency_key, is_active, created_by) "
                    "VALUES (:l, :d, 'PAID', 100.00, 100.00, 'DAILY', false, 'immut-key-00000001', true, :u) "
                    "RETURNING id"
                ),
                {"l": lid, "d": today, "u": owner_id},
            ).scalar_one()
        )
        ca_id = int(
            db.execute(
                text(
                    "INSERT INTO public.completion_adjustments (loan_id, closure_date, "
                    "repayment_target_snapshot, recorded_collected_snapshot, adjustment_amount, "
                    "reason, is_active, confirmed_by) "
                    "VALUES (:l, :d, 10000.00, 100.00, 9900.00, 'Closed test', true, :u) RETURNING id"
                ),
                {"l": lid, "d": today, "u": owner_id},
            ).scalar_one()
        )
        db.commit()

    # Mutating immutable financial columns on collection_entries & completion_adjustments is blocked
    for sql, params in [
        ("UPDATE public.collection_entries SET amount = 999.00 WHERE id = :id", {"id": ce_id}),
        ("UPDATE public.collection_entries SET is_active = false WHERE id = :id", {"id": ce_id}),
        ("UPDATE public.completion_adjustments SET adjustment_amount = 0.00 WHERE id = :id", {"id": ca_id}),
        ("DELETE FROM public.completion_adjustments WHERE id = :id", {"id": ca_id}),
    ]:
        with sf() as db:
            with pytest.raises((InternalError, ProgrammingError)):
                db.execute(text(sql), params)
                db.flush()
            db.rollback()


def test_owner_protection_must_change_password_logout_csrf_and_invariants(
    client: TestClient,
) -> None:
    _login(client, "owner", "OwnerPass#2026")
    owner_id = client.get("/api/v1/auth/me").json()["user"]["id"]

    # P1-2: Owner cannot self-demote or demote/deactivate last active OWNER
    r_demote = client.patch(
        f"/api/v1/auth/users/{owner_id}",
        json={"role": "OPERATOR"},
        headers=CSRF_HDR,
    )
    assert r_demote.status_code == 422

    # SEC-09: Cross-column username/email collision rejected cleanly (409, not 500)
    r_coll = client.post(
        "/api/v1/auth/users",
        json={
            "username": "owner@example.com",
            "display_name": "Collision",
            "password": "TempPassword#123",
            "role": "OPERATOR",
        },
        headers=CSRF_HDR,
    )
    assert r_coll.status_code == 409

    # SEC-23: Control chars in email sanitized or rejected
    r_ctrl = client.post(
        "/api/v1/auth/users",
        json={
            "username": "tempuser",
            "email": "temp\x00@example.com",
            "display_name": "Temp User",
            "password": "TempPassword#123",
            "role": "OPERATOR",
            "must_change_password": True,
        },
        headers=CSRF_HDR,
    )
    assert r_ctrl.status_code == 422

    # Create valid temp user with must_change_password=True (SEC-08)
    r_temp = client.post(
        "/api/v1/auth/users",
        json={
            "username": "tempuser",
            "email": "temp@example.com",
            "display_name": "Temp User",
            "password": "TempPassword#123",
            "role": "OPERATOR",
            "must_change_password": True,
        },
        headers=CSRF_HDR,
    )
    assert r_temp.status_code == 201

    # SEC-07: Logout with session cookie missing CSRF header is rejected (403)
    assert client.post("/api/v1/auth/logout").status_code == 403
    assert client.post("/api/v1/auth/logout", headers=CSRF_HDR).status_code == 200

    # Login as tempuser -> blocked from financial routes until password changed
    _login(client, "tempuser", "TempPassword#123")
    r_blocked = client.get("/api/v1/dashboard/summary")
    assert r_blocked.status_code == 403
    assert r_blocked.json()["error"]["code"] == "PASSWORD_CHANGE_REQUIRED"
    assert client.get("/api/v1/auth/me").status_code == 200

    old_cookie = client.cookies.get("fl_session_test")
    assert old_cookie is not None
    r_ch = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "TempPassword#123", "new_password": "ChangedPass#456"},
        headers=CSRF_HDR,
    )
    assert r_ch.status_code == 200
    assert client.get("/api/v1/dashboard/summary").status_code == 200

    # Verify old session cookie is now invalidated (401)
    with TestClient(create_app()) as old_client:
        old_client.cookies.set("fl_session_test", old_cookie)
        assert old_client.get("/api/v1/auth/me").status_code == 401

    # P2-4: allow_overpayment_override=True rejected in v1
    client.post("/api/v1/auth/logout", headers=CSRF_HDR)
    _login(client, "owner", "OwnerPass#2026")
    s = client.get("/api/v1/settings").json()
    r_ov = client.patch(
        "/api/v1/settings",
        json={"expected_version": s["version"], "allow_overpayment_override": True},
        headers=CSRF_HDR,
    )
    assert r_ov.status_code == 422

    # SEC-12: Body size limit rejects > 1 MB payload with 413
    r_big = client.post(
        "/api/v1/loans",
        content=b'{"x":"' + b"a" * 1_100_000 + b'"}',
        headers={**CSRF_HDR, "Content-Type": "application/json"},
    )
    assert r_big.status_code == 413
    assert r_big.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_reopen_idempotency_replay_csv_parity_filters_and_prune(
    client: TestClient, capsys: pytest.CaptureFixture
) -> None:
    _login(client, "owner", "OwnerPass#2026")
    today = today_ist()
    d_str = today.isoformat()
    d_prev = (today - timedelta(days=2)).isoformat()

    # Create loan & verify collection_entries_total, date_from > date_to, enum validation
    l1 = client.post(
        "/api/v1/loans",
        json={"new_person": {"name_kn": "ವಿಜಯ್"}, "loan_date": d_prev, "loan_amount": "10000.00"},
        headers=_idem_headers(),
    ).json()
    assert l1["collection_entries_total"] == 0
    l1_id = l1["id"]

    # P3-2: invalid enum & date_from > date_to -> 422
    assert client.get(f"/api/v1/loans?date_from={d_str}&date_to={d_prev}").status_code == 422
    assert client.get("/api/v1/loans?sort_by=drop_table").status_code == 422
    assert client.get("/api/v1/ledger?event_type=BOGUS").status_code == 422
    assert client.get("/api/v1/reports/loan-wise?status=BOGUS").status_code == 422

    # No-op correction rejected (P3-5)
    c1 = client.post(
        "/api/v1/collections",
        json={"loan_id": l1_id, "collection_date": d_str, "status": "PAID", "amount": "500.00"},
        headers=_idem_headers(),
    ).json()["entry"]
    assert (
        client.post(
            f"/api/v1/collections/{c1['id']}/correct",
            json={"status": "PAID", "amount": "500.00", "reason": "No change"},
            headers=_idem_headers(),
        ).status_code
        == 422
    )

    # Report CSV row/value parity against JSON report output
    r_json = client.get("/api/v1/reports/loan-wise").json()
    r_csv = client.get("/api/v1/reports/loan-wise/export")
    assert r_csv.status_code == 200
    parsed = list(csv.DictReader(io.StringIO(r_csv.content.decode("utf-8-sig"))))
    assert len(parsed) == len(r_json["items"]) == 1
    assert parsed[0]["loan_code"] == r_json["items"][0]["loan_code"]
    assert parsed[0]["recorded_collected"] == r_json["items"][0]["recorded_collected"] == "500.00"
    assert parsed[0]["remaining"] == r_json["items"][0]["remaining"] == "9500.00"
    assert parsed[0]["name_kn"] == "ವಿಜಯ್"

    # Complete & enable reopen -> reopen -> disable reopen -> replay original reopen key returns 200 (SEC-21)
    prev = client.get(f"/api/v1/loans/{l1_id}/completion-preview").json()
    done = client.post(
        f"/api/v1/loans/{l1_id}/complete",
        json={
            "expected_version": prev["loan_version"],
            "expected_recorded_collected": "500.00",
            "reason": "Settled",
            "confirmed_full_repayment": True,
        },
        headers=_idem_headers(),
    ).json()

    s = client.get("/api/v1/settings").json()
    s2 = client.patch(
        "/api/v1/settings",
        json={"expected_version": s["version"], "allow_reopen_completed_loan": True},
        headers=CSRF_HDR,
    ).json()

    reopen_key = str(uuid.uuid4())
    r_reopen = client.post(
        f"/api/v1/loans/{l1_id}/reopen",
        json={"expected_version": done["version"], "reason": "Reopen test"},
        headers=_idem_headers(reopen_key),
    )
    assert r_reopen.status_code == 200

    # Disable reopen setting and replay original reopen_key -> MUST replay 200!
    client.patch(
        "/api/v1/settings",
        json={"expected_version": s2["version"], "allow_reopen_completed_loan": False},
        headers=CSRF_HDR,
    )
    r_replay = client.post(
        f"/api/v1/loans/{l1_id}/reopen",
        json={"expected_version": done["version"], "reason": "Reopen test"},
        headers=_idem_headers(reopen_key),
    )
    assert r_replay.status_code == 200
    assert r_replay.headers.get("X-Idempotent-Replay") == "true"

    # Verify SEC-20 prune-expired deletes expired rows cleanly
    sf = get_session_factory()
    with sf() as db:
        db.execute(
            text(
                "UPDATE public.idempotency_keys "
                "SET created_at = :old_c, expires_at = :old_e "
                "WHERE idempotency_key = :k"
            ),
            {
                "old_c": datetime.now(UTC) - timedelta(days=100),
                "old_e": datetime.now(UTC) - timedelta(days=1),
                "k": reopen_key,
            },
        )
        db.commit()
    assert cli_main(["prune-expired"]) == 0
    assert '"idempotency_keys_deleted": 1' in capsys.readouterr().out

    # Verify P2-1 verify-invariants passes strictly
    assert cli_main(["verify-invariants"]) == 0
    out = capsys.readouterr().out
    assert '"overpaid_loans": 0' in out
    assert '"active_loans_with_active_adjustment": 0' in out
    assert '"loan_terms_mismatch": 0' in out


def test_concurrent_complete_vs_collection_race(client: TestClient) -> None:
    _login(client, "owner", "OwnerPass#2026")
    today = today_ist().isoformat()
    loan = client.post(
        "/api/v1/loans",
        json={"new_person": {"name_kn": "ಕಿರಣ್"}, "loan_date": today, "loan_amount": "10000.00"},
        headers=_idem_headers(),
    ).json()
    cookie_val = client.cookies.get("fl_session_test")
    assert cookie_val is not None

    def _collect() -> int:
        with TestClient(create_app()) as c:
            c.cookies.set("fl_session_test", cookie_val)
            return c.post(
                "/api/v1/collections",
                json={"loan_id": loan["id"], "collection_date": today, "status": "PAID", "amount": "500.00"},
                headers=_idem_headers(),
            ).status_code

    def _complete() -> int:
        with TestClient(create_app()) as c:
            c.cookies.set("fl_session_test", cookie_val)
            return c.post(
                f"/api/v1/loans/{loan['id']}/complete",
                json={
                    "expected_version": loan["version"],
                    "expected_recorded_collected": "0.00",
                    "reason": "Race complete",
                    "confirmed_full_repayment": True,
                },
                headers=_idem_headers(),
            ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(_collect)
        f2 = pool.submit(_complete)
        c_code, comp_code = f1.result(), f2.result()

    # Valid serializable outcomes: either collection commits first (complete sees stale snapshot 409)
    # OR complete commits first (collection sees completed loan 409). NEVER both 200/201!
    assert sorted([c_code, comp_code]) in ([200, 409], [201, 409])
    assert cli_main(["verify-invariants"]) == 0
