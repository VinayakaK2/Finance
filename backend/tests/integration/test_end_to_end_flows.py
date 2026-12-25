from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.cli import main as cli_main
from app.core.clock import today_ist
from app.core.db import get_session_factory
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


def test_health_auth_csrf_rbac_and_lockout(client: TestClient) -> None:
    assert client.get("/api/v1/health/live").json() == {"status": "ok"}
    assert client.get("/api/v1/health/ready").json() == {"status": "ready"}

    # Unauthenticated blocked
    assert client.get("/api/v1/dashboard/summary").status_code == 401

    # Login as operator
    _login(client, "son", "OperatorPass#2026")
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["user"]["role"] == "OPERATOR"

    # Missing CSRF header on mutation blocked
    r_csrf = client.post(
        "/api/v1/loans",
        json={"new_person": {"name_kn": "ರಮೇಶ್"}, "loan_amount": "50000.00"},
        headers={"Idempotency-Key": str(uuid.uuid4())},
    )
    assert r_csrf.status_code == 403
    assert r_csrf.json()["error"]["code"] == "CSRF_REJECTED"

    # Disallowed Origin blocked
    r_origin = client.post(
        "/api/v1/loans",
        json={"new_person": {"name_kn": "ರಮೇಶ್"}, "loan_amount": "50000.00"},
        headers={
            **CSRF_HDR,
            "Origin": "https://evil.example.com",
            "Idempotency-Key": str(uuid.uuid4()),
        },
    )
    assert r_origin.status_code == 403
    assert r_origin.json()["error"]["code"] == "CSRF_REJECTED"

    # Operator blocked from Owner-only endpoints
    assert client.patch("/api/v1/settings", json={"expected_version": 1}, headers=CSRF_HDR).status_code == 403
    assert client.get("/api/v1/auth/users").status_code == 403
    assert client.get("/api/v1/audit").status_code == 403

    # Logout revokes session
    assert client.post("/api/v1/auth/logout", headers=CSRF_HDR).status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 401

    # Brute-force lockout after 5 failures returns uniform 401 INVALID_CREDENTIALS (no state enumeration!)
    for _ in range(5):
        bad = client.post(
            "/api/v1/auth/login",
            json={"username": "owner@example.com", "password": "wrong-password"},
            headers=CSRF_HDR,
        )
        assert bad.status_code == 401
    locked = client.post(
        "/api/v1/auth/login",
        json={"username": "owner", "password": "OwnerPass#2026"},
        headers=CSRF_HDR,
    )
    assert locked.status_code == 401
    assert locked.json()["error"]["code"] == "INVALID_CREDENTIALS"


def test_full_ledger_lifecycle_t01_to_t16(client: TestClient, capsys: pytest.CaptureFixture) -> None:
    _login(client, "owner", "OwnerPass#2026")
    today = today_ist()
    d_minus_400 = (today - timedelta(days=400)).isoformat()
    d_minus_10 = (today - timedelta(days=10)).isoformat()
    d_minus_3 = (today - timedelta(days=3)).isoformat()
    d_minus_1 = (today - timedelta(days=1)).isoformat()

    # Reject raw JSON float money!
    r_float = client.post(
        "/api/v1/loans",
        content='{"new_person":{"name_kn":"ರಮೇಶ್"},"loan_amount":50000.5}',
        headers={**_idem_headers(), "Content-Type": "application/json"},
    )
    assert r_float.status_code == 400
    assert r_float.json()["error"]["code"] == "INVALID_DECIMAL"

    # Reject missing Idempotency-Key
    r_nokey = client.post(
        "/api/v1/loans",
        json={"new_person": {"name_kn": "ರಮೇಶ್"}, "loan_amount": "50000.00"},
        headers=CSRF_HDR,
    )
    assert r_nokey.status_code == 400
    assert r_nokey.json()["error"]["code"] == "MISSING_IDEMPOTENCY_KEY"

    # Atomic rollback: invalid loan leaves 0 orphan persons
    r_bad_loan = client.post(
        "/api/v1/loans",
        json={
            "new_person": {"name_kn": "ಅನಾಥ್"},
            "loan_amount": "10000.00",
            "deduction_amount": "10000.00",
        },
        headers=_idem_headers(),
    )
    assert r_bad_loan.status_code == 422
    assert client.get("/api/v1/persons/search?q=ಅನಾಥ್").json()["items"] == []

    # T-01: Inline person + first loan (Kannada NFC + extra_name + alias)
    loan1_key = str(uuid.uuid4())
    r_l1 = client.post(
        "/api/v1/loans",
        json={
            "new_person": {
                "name_kn": "  ರಮೇಶ್  ",
                "extra_name": "ಅಂಗಡಿ  ರಮೇಶ್",
                "search_alias": "ramesh angadi",
            },
            "loan_date": d_minus_10,
            "loan_amount": "50000.00",
        },
        headers=_idem_headers(loan1_key),
    )
    assert r_l1.status_code == 201, r_l1.text
    l1 = r_l1.json()
    p1_id = l1["person"]["id"]
    l1_id = l1["id"]
    assert l1["person"]["name_kn"] == "ರಮೇಶ್"
    assert l1["person"]["extra_name"] == "ಅಂಗಡಿ ರಮೇಶ್"
    assert l1["deduction_amount"] == "5000.00"
    assert l1["disbursed_amount"] == "45000.00"
    assert l1["repayment_target"] == "50000.00"
    assert l1["default_daily_amount"] == "500.00"

    # Idempotency replay on loan creation
    r_l1_replay = client.post(
        "/api/v1/loans",
        json={
            "new_person": {
                "name_kn": "  ರಮೇಶ್  ",
                "extra_name": "ಅಂಗಡಿ  ರಮೇಶ್",
                "search_alias": "ramesh angadi",
            },
            "loan_date": d_minus_10,
            "loan_amount": "50000.00",
        },
        headers=_idem_headers(loan1_key),
    )
    assert r_l1_replay.status_code == 201
    assert r_l1_replay.headers.get("X-Idempotent-Replay") == "true"
    assert r_l1_replay.json()["id"] == l1_id

    # T-02: Duplicate Kannada name creates a second distinct person
    r_l2 = client.post(
        "/api/v1/loans",
        json={
            "new_person": {
                "name_kn": "ರಮೇಶ್",
                "extra_name": "ಹೋಟೆಲ್ ರಮೇಶ್",
                "search_alias": "ramesh hotel",
            },
            "loan_date": d_minus_400,  # T-14: 400 days old — dynamic duration!
            "loan_amount": "10000.00",
        },
        headers=_idem_headers(),
    )
    assert r_l2.status_code == 201
    l2 = r_l2.json()
    assert l2["person"]["id"] != p1_id
    l2_id = l2["id"]
    assert l2["remaining"] == "10000.00"

    # T-03: Repeat loan via existing person_id (+)
    r_l3 = client.post(
        "/api/v1/loans",
        json={
            "person_id": p1_id,
            "loan_date": d_minus_10,
            "loan_amount": "100000.00",
        },
        headers=_idem_headers(),
    )
    assert r_l3.status_code == 201
    l3 = r_l3.json()
    l3_id = l3["id"]
    assert l3["person"]["id"] == p1_id
    assert l3["default_daily_amount"] == "1000.00"

    # T-04: Daily collection sheet lists all 3 active loans
    sheet = client.get(f"/api/v1/collections/daily?date={today.isoformat()}")
    assert sheet.status_code == 200
    assert len(sheet.json()["items"]) == 3

    # Record collections independently: L1 Paid 40000 (backdated + today), L2 Not Paid, L3 Paid 1000
    sub_id = str(uuid.uuid4())
    # Record 39,500 on L1 as backdated entry (testing custom + backdate)
    r_c1_bd = client.post(
        "/api/v1/collections",
        json={
            "loan_id": l1_id,
            "collection_date": d_minus_3,
            "status": "PAID",
            "amount": "39500.00",
            "entry_source": "BACKDATED",
            "reason": "Paper book entries consolidated",
        },
        headers=_idem_headers(),
    )
    assert r_c1_bd.status_code == 201
    assert r_c1_bd.json()["entry"]["is_backdated"] is True
    assert r_c1_bd.json()["entry"]["collection_date"] == d_minus_3

    # Today entry on L1: Paid 500 with stable key for replay test (T-06)
    c1_today_key = str(uuid.uuid4())
    r_c1_today = client.post(
        "/api/v1/collections",
        json={
            "loan_id": l1_id,
            "collection_date": today.isoformat(),
            "status": "PAID",
            "amount": "500.00",
            "entry_source": "DAILY",
            "client_submission_id": sub_id,
        },
        headers=_idem_headers(c1_today_key),
    )
    assert r_c1_today.status_code == 201
    assert r_c1_today.json()["loan_summary"]["recorded_collected"] == "40000.00"

    # T-06: Replay same key returns 201 with X-Idempotent-Replay: true
    r_c1_rep = client.post(
        "/api/v1/collections",
        json={
            "loan_id": l1_id,
            "collection_date": today.isoformat(),
            "status": "PAID",
            "amount": "500.00",
            "entry_source": "DAILY",
            "client_submission_id": sub_id,
        },
        headers=_idem_headers(c1_today_key),
    )
    assert r_c1_rep.status_code == 201
    assert r_c1_rep.headers.get("X-Idempotent-Replay") == "true"

    # Reusing same key with mutated amount -> 409 IDEMPOTENCY_KEY_REUSED
    r_c1_reuse = client.post(
        "/api/v1/collections",
        json={
            "loan_id": l1_id,
            "collection_date": today.isoformat(),
            "status": "PAID",
            "amount": "700.00",
            "entry_source": "DAILY",
            "client_submission_id": sub_id,
        },
        headers=_idem_headers(c1_today_key),
    )
    assert r_c1_reuse.status_code == 409
    assert r_c1_reuse.json()["error"]["code"] == "IDEMPOTENCY_KEY_REUSED"

    # Different key on same (loan_id, date) -> 409 ALREADY_RECORDED_FOR_DATE
    r_c1_dup = client.post(
        "/api/v1/collections",
        json={
            "loan_id": l1_id,
            "collection_date": today.isoformat(),
            "status": "PAID",
            "amount": "500.00",
            "entry_source": "DAILY",
        },
        headers=_idem_headers(),
    )
    assert r_c1_dup.status_code == 409
    assert r_c1_dup.json()["error"]["code"] == "ALREADY_RECORDED_FOR_DATE"
    assert r_c1_dup.json()["error"]["details"]["existing_entry_id"] == r_c1_today.json()["entry"]["id"]

    # Backdated entry validation (future and before loan_date)
    r_future = client.post(
        "/api/v1/collections",
        json={
            "loan_id": l2_id,
            "collection_date": (today + timedelta(days=1)).isoformat(),
            "status": "PAID",
            "amount": "100.00",
            "entry_source": "DAILY",
        },
        headers=_idem_headers(),
    )
    assert r_future.status_code == 422
    assert r_future.json()["error"]["code"] == "INVALID_COLLECTION_DATE"

    r_before = client.post(
        "/api/v1/collections",
        json={
            "loan_id": l1_id,
            "collection_date": (today - timedelta(days=15)).isoformat(),
            "status": "PAID",
            "amount": "500.00",
            "entry_source": "BACKDATED",
        },
        headers=_idem_headers(),
    )
    assert r_before.status_code == 422

    # T-08 & T-09: Record NOT_PAID on L2 yesterday, then correct to PAID 5000 (typo), then down to 500
    r_l2_np = client.post(
        "/api/v1/collections",
        json={
            "loan_id": l2_id,
            "collection_date": d_minus_1,
            "status": "NOT_PAID",
            "amount": "0.00",
            "entry_source": "BACKDATED",
            "reason": "=SUM(A1:A2) missed",  # Also exercises CSV formula neutralization!
        },
        headers=_idem_headers(),
    )
    assert r_l2_np.status_code == 201
    l2_entry1_id = r_l2_np.json()["entry"]["id"]

    # Duplicate backdate against existing NOT_PAID rejected
    r_l2_dup = client.post(
        "/api/v1/collections",
        json={
            "loan_id": l2_id,
            "collection_date": d_minus_1,
            "status": "PAID",
            "amount": "500.00",
            "entry_source": "BACKDATED",
        },
        headers=_idem_headers(),
    )
    assert r_l2_dup.status_code == 409

    # Audited correction 1: NOT_PAID -> PAID 5000 (typo)
    r_corr1 = client.post(
        f"/api/v1/collections/{l2_entry1_id}/correct",
        json={"status": "PAID", "amount": "5000.00", "reason": "Borrower actually paid"},
        headers=_idem_headers(),
    )
    assert r_corr1.status_code == 200
    l2_entry2_id = r_corr1.json()["entry"]["id"]
    assert r_corr1.json()["superseded_entry"]["is_active"] is False
    assert r_corr1.json()["superseded_entry"]["superseded_by_id"] == l2_entry2_id

    # Correcting already-superseded entry fails cleanly with 409
    r_corr_stale = client.post(
        f"/api/v1/collections/{l2_entry1_id}/correct",
        json={"status": "PAID", "amount": "500.00", "reason": "Should fail"},
        headers=_idem_headers(),
    )
    assert r_corr_stale.status_code == 409
    assert r_corr_stale.json()["error"]["code"] == "ENTRY_ALREADY_SUPERSEDED"

    # Audited correction 2: 5000 -> 500 (typo fix)
    r_corr2 = client.post(
        f"/api/v1/collections/{l2_entry2_id}/correct",
        json={"status": "PAID", "amount": "500.00", "reason": "Zero typo fix"},
        headers=_idem_headers(),
    )
    assert r_corr2.status_code == 200
    assert r_corr2.json()["loan_summary"]["recorded_collected"] == "500.00"
    assert r_corr2.json()["loan_summary"]["remaining"] == "9500.00"

    # T-10: Overpayment guard on collection AND correction
    r_over = client.post(
        "/api/v1/collections",
        json={
            "loan_id": l2_id,
            "collection_date": today.isoformat(),
            "status": "PAID",
            "amount": "9600.00",
            "entry_source": "DAILY",
        },
        headers=_idem_headers(),
    )
    assert r_over.status_code == 422
    assert r_over.json()["error"]["code"] == "OVERPAYMENT_NOT_ALLOWED"

    l2_entry3_id = r_corr2.json()["entry"]["id"]
    r_over_corr = client.post(
        f"/api/v1/collections/{l2_entry3_id}/correct",
        json={"status": "PAID", "amount": "10001.00", "reason": "Too big"},
        headers=_idem_headers(),
    )
    assert r_over_corr.status_code == 422
    assert r_over_corr.json()["error"]["code"] == "OVERPAYMENT_NOT_ALLOWED"

    # T-11: Complete L1 with 40,000 recorded / 50,000 target -> 10,000 completion adjustment!
    prev_l1 = client.get(f"/api/v1/loans/{l1_id}/completion-preview").json()
    assert prev_l1["repayment_target"] == "50000.00"
    assert prev_l1["recorded_collected"] == "40000.00"
    assert prev_l1["proposed_adjustment"] == "10000.00"

    # Stale snapshot rejected
    r_stale_comp = client.post(
        f"/api/v1/loans/{l1_id}/complete",
        json={
            "expected_version": prev_l1["loan_version"],
            "expected_recorded_collected": "39500.00",
            "closure_date": today.isoformat(),
            "reason": "Stale test",
            "confirmed_full_repayment": True,
        },
        headers=_idem_headers(),
    )
    assert r_stale_comp.status_code == 409
    assert r_stale_comp.json()["error"]["code"] == "STALE_RECONCILIATION_SNAPSHOT"

    r_comp_l1 = client.post(
        f"/api/v1/loans/{l1_id}/complete",
        json={
            "expected_version": prev_l1["loan_version"],
            "expected_recorded_collected": "40000.00",
            "closure_date": today.isoformat(),
            "reason": "Full 50000 confirmed settled by owner",
            "confirmed_full_repayment": True,
        },
        headers=_idem_headers(),
    )
    assert r_comp_l1.status_code == 200
    l1_done = r_comp_l1.json()
    assert l1_done["status"] == "COMPLETED"
    assert l1_done["recorded_collected"] == "40000.00"
    assert l1_done["completion_adjustment"] == "10000.00"
    assert l1_done["accounted_settled"] == "50000.00"
    assert l1_done["remaining"] == "0.00"
    assert l1_done["collection_pct"] == "100.00"
    assert len(l1_done["collection_entries"]) == 2  # ZERO fake daily entries created!

    # Collection blocked on completed loan (409 LOAN_ALREADY_COMPLETED)
    r_coll_done = client.post(
        "/api/v1/collections",
        json={
            "loan_id": l1_id,
            "collection_date": d_minus_1,
            "status": "PAID",
            "amount": "500.00",
            "entry_source": "BACKDATED",
        },
        headers=_idem_headers(),
    )
    assert r_coll_done.status_code == 409
    assert r_coll_done.json()["error"]["code"] == "LOAN_ALREADY_COMPLETED"

    # Reopen disabled by default -> 403 REOPEN_DISABLED
    r_reopen_off = client.post(
        f"/api/v1/loans/{l1_id}/reopen",
        json={"expected_version": l1_done["version"], "reason": "Try reopen"},
        headers=_idem_headers(),
    )
    assert r_reopen_off.status_code == 403
    assert r_reopen_off.json()["error"]["code"] == "REOPEN_DISABLED"

    # L1 excluded from Daily Collection sheet
    sheet_after = client.get(f"/api/v1/collections/daily?date={today.isoformat()}").json()
    assert [row["loan_id"] for row in sheet_after["items"]] == [l2_id, l3_id]

    # T-12: Create L4 and complete with 0 recorded collections
    r_l4 = client.post(
        "/api/v1/loans",
        json={"person_id": p1_id, "loan_date": today.isoformat(), "loan_amount": "5000.00"},
        headers=_idem_headers(),
    )
    l4_id = r_l4.json()["id"]
    prev_l4 = client.get(f"/api/v1/loans/{l4_id}/completion-preview").json()
    assert prev_l4["zero_recorded_warning"] is True
    r_comp_l4 = client.post(
        f"/api/v1/loans/{l4_id}/complete",
        json={
            "expected_version": prev_l4["loan_version"],
            "expected_recorded_collected": "0.00",
            "reason": "Settled fully offline",
            "confirmed_full_repayment": True,
        },
        headers=_idem_headers(),
    )
    assert r_comp_l4.status_code == 200
    assert r_comp_l4.json()["completion_adjustment"] == "5000.00"

    # T-13: Record exact repayment on L3 (100000) -> complete with 0.00 adjustment
    r_c3 = client.post(
        "/api/v1/collections",
        json={
            "loan_id": l3_id,
            "collection_date": today.isoformat(),
            "status": "PAID",
            "amount": "100000.00",
            "entry_source": "DAILY",
        },
        headers=_idem_headers(),
    )
    assert r_c3.status_code == 201
    prev_l3 = client.get(f"/api/v1/loans/{l3_id}/completion-preview").json()
    assert prev_l3["proposed_adjustment"] == "0.00"
    r_comp_l3 = client.post(
        f"/api/v1/loans/{l3_id}/complete",
        json={
            "expected_version": prev_l3["loan_version"],
            "expected_recorded_collected": "100000.00",
            "reason": "Exact repayment received",
            "confirmed_full_repayment": True,
        },
        headers=_idem_headers(),
    )
    assert r_comp_l3.status_code == 200
    assert r_comp_l3.json()["completion_adjustment"] == "0.00"

    # T-16: Dashboard summary excludes today_collection and maintains exact invariant!
    dash = client.get("/api/v1/dashboard/summary").json()
    assert "today_collection" not in dash
    assert "todays_collection" not in dash
    assert dash["total_repayment_target"] == "165000.00"  # 50k + 10k + 100k + 5k
    assert dash["total_recorded_collections"] == "140500.00"  # 40k + 500 + 100k + 0
    assert dash["total_completion_adjustments"] == "15000.00"  # 10k + 5k + 0
    assert dash["total_accounted_settled"] == "155500.00"
    assert dash["active_outstanding"] == "9500.00"  # L2 only (400 days old, zero drift!)
    assert (
        Decimal(dash["total_recorded_collections"])
        + Decimal(dash["total_completion_adjustments"])
        + Decimal(dash["active_outstanding"])
        == Decimal(dash["total_repayment_target"])
    )

    # Ledger separates cash vs adjustment and supports include_superseded
    led = client.get("/api/v1/ledger").json()
    assert led["summary"]["recorded_cash_total"] == "140500.00"
    assert led["summary"]["completion_adjustment_total"] == "15000.00"
    led_all = client.get("/api/v1/ledger?include_superseded=true").json()
    assert led_all["total"] > led["total"]

    # All 7 reports + CSV export with UTF-8 BOM & Kannada + formula sanitization
    for rep in (
        "daily-collection",
        "monthly-collection",
        "active-outstanding",
        "completed-loans",
        "not-paid-history",
        "loan-wise",
        "reconciliation",
    ):
        rj = client.get(f"/api/v1/reports/{rep}")
        assert rj.status_code == 200, f"Report {rep} failed: {rj.text}"
        rcsv = client.get(f"/api/v1/reports/{rep}/export")
        assert rcsv.status_code == 200
        assert rcsv.content.startswith(b"\xef\xbb\xbf")
        assert "text/csv" in rcsv.headers["content-type"]

    # Check reconciliation gaps_only=true excludes exact-match L3
    recon_gaps = client.get("/api/v1/reports/reconciliation?gaps_only=true").json()
    assert recon_gaps["totals"]["closure_count"] == 2

    # Record NOT_PAID on L2 today with formula injection reason and verify CSV neutralization
    client.post(
        "/api/v1/collections",
        json={
            "loan_id": l2_id,
            "collection_date": today.isoformat(),
            "status": "NOT_PAID",
            "amount": "0.00",
            "entry_source": "DAILY",
            "reason": "=SUM(A1:A2)",
        },
        headers=_idem_headers(),
    )
    np_csv = client.get("/api/v1/reports/not-paid-history/export").content.decode("utf-8-sig")
    assert "ರಮೇಶ್" in np_csv
    assert "'=SUM(A1:A2)" in np_csv

    # Owner enables reopen in settings and reopens L4 cleanly
    s = client.get("/api/v1/settings").json()
    r_upd = client.patch(
        "/api/v1/settings",
        json={"expected_version": s["version"], "allow_reopen_completed_loan": True},
        headers=CSRF_HDR,
    )
    assert r_upd.status_code == 200
    l4_curr = client.get(f"/api/v1/loans/{l4_id}").json()
    r_reopen = client.post(
        f"/api/v1/loans/{l4_id}/reopen",
        json={"expected_version": l4_curr["version"], "reason": "Reopened to fix offline entry"},
        headers=_idem_headers(),
    )
    assert r_reopen.status_code == 200
    assert r_reopen.json()["status"] == "ACTIVE"
    assert r_reopen.json()["completion_adjustment"] == "0.00"
    assert r_reopen.json()["completion_adjustments_history"][0]["is_active"] is False

    # Verify CLI invariant check passes with diff == 0.00
    assert cli_main(["verify-invariants"]) == 0
    captured = capsys.readouterr()
    assert '"invariant_diff": "0.00"' in captured.out

    # Owner audit logs populated
    aud = client.get("/api/v1/audit").json()
    assert aud["total"] >= 10


def test_concurrent_collection_race_ec14(client: TestClient) -> None:
    _login(client, "owner", "OwnerPass#2026")
    today = today_ist().isoformat()

    r_loan = client.post(
        "/api/v1/loans",
        json={"new_person": {"name_kn": "ಸುರೇಶ್"}, "loan_date": today, "loan_amount": "10000.00"},
        headers=_idem_headers(),
    )
    assert r_loan.status_code == 201
    loan_id = r_loan.json()["id"]

    # Extract session cookie for independent concurrent clients
    cookie_val = client.cookies.get("fl_session_test")
    assert cookie_val is not None

    def _submit(_: int) -> int:
        app = create_app()
        with TestClient(app) as c:
            c.cookies.set("fl_session_test", cookie_val)
            res = c.post(
                "/api/v1/collections",
                json={
                    "loan_id": loan_id,
                    "collection_date": today,
                    "status": "PAID",
                    "amount": "100.00",
                    "entry_source": "DAILY",
                },
                headers=_idem_headers(),
            )
            return res.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        codes = sorted(pool.map(_submit, [1, 2]))

    assert codes == [201, 409]
    sf = get_session_factory()
    with sf() as db:
        cnt = int(
            db.execute(
                text(
                    "SELECT COUNT(*)::bigint FROM public.collection_entries "
                    "WHERE loan_id = :lid AND is_active = true"
                ),
                {"lid": loan_id},
            ).scalar_one()
        )
    assert cnt == 1


def test_independent_per_row_partial_fail_keeps_saved_rows_t05(client: TestClient) -> None:
    _login(client, "owner", "OwnerPass#2026")
    today = today_ist().isoformat()

    l_ok1 = client.post(
        "/api/v1/loans",
        json={"new_person": {"name_kn": "ಗಣೇಶ್"}, "loan_date": today, "loan_amount": "10000.00"},
        headers=_idem_headers(),
    ).json()["id"]
    l_closed = client.post(
        "/api/v1/loans",
        json={"new_person": {"name_kn": "ಮಹೇಶ್"}, "loan_date": today, "loan_amount": "10000.00"},
        headers=_idem_headers(),
    ).json()
    l_ok2 = client.post(
        "/api/v1/loans",
        json={"new_person": {"name_kn": "ಪ್ರಕಾಶ್"}, "loan_date": today, "loan_amount": "10000.00"},
        headers=_idem_headers(),
    ).json()["id"]

    # Complete middle loan before submitting daily collection rows
    client.post(
        f"/api/v1/loans/{l_closed['id']}/complete",
        json={
            "expected_version": l_closed["version"],
            "expected_recorded_collected": "0.00",
            "reason": "Closed on another device",
            "confirmed_full_repayment": True,
        },
        headers=_idem_headers(),
    )

    # Submit 3 independent rows: row 1 succeeds, row 2 fails (409), row 3 succeeds
    r1 = client.post(
        "/api/v1/collections",
        json={"loan_id": l_ok1, "collection_date": today, "status": "PAID", "amount": "100.00"},
        headers=_idem_headers(),
    )
    r2 = client.post(
        "/api/v1/collections",
        json={"loan_id": l_closed["id"], "collection_date": today, "status": "PAID", "amount": "100.00"},
        headers=_idem_headers(),
    )
    r3 = client.post(
        "/api/v1/collections",
        json={"loan_id": l_ok2, "collection_date": today, "status": "PAID", "amount": "100.00"},
        headers=_idem_headers(),
    )
    assert r1.status_code == 201
    assert r2.status_code == 409
    assert r2.json()["error"]["code"] == "LOAN_ALREADY_COMPLETED"
    assert r3.status_code == 201

    dash = client.get("/api/v1/dashboard/summary").json()
    assert dash["total_recorded_collections"] == "200.00"
