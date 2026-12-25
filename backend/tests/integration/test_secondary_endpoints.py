from __future__ import annotations

import os
import uuid
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app.cli import main as cli_main
from app.core.clock import today_ist

pytestmark = pytest.mark.integration

CSRF_HDR = {"X-Requested-With": "FinanceLedger"}


def _idem_headers() -> dict[str, str]:
    return {**CSRF_HDR, "Idempotency-Key": str(uuid.uuid4())}


def _login(client: TestClient, username: str, password: str) -> dict:
    r = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
        headers=CSRF_HDR,
    )
    assert r.status_code == 200, r.text
    return r.json()


def test_users_password_change_persons_loans_filters_and_cli(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _login(client, "owner", "OwnerPass#2026")

    # Owner creates new operator, updates, deactivates, cannot self-deactivate
    r_u = client.post(
        "/api/v1/auth/users",
        json={
            "username": "helper1",
            "email": "helper1@example.com",
            "display_name": "Helper One",
            "password": "TempPassword#123",
            "role": "OPERATOR",
            "preferred_language": "en",
        },
        headers=CSRF_HDR,
    )
    assert r_u.status_code == 201, r_u.text
    h_id = r_u.json()["id"]

    # Duplicate username -> 409
    r_dup = client.post(
        "/api/v1/auth/users",
        json={
            "username": "helper1",
            "display_name": "Dup",
            "password": "TempPassword#123",
            "role": "OPERATOR",
        },
        headers=CSRF_HDR,
    )
    assert r_dup.status_code == 409
    assert r_dup.json()["error"]["code"] == "DUPLICATE_USERNAME"

    # List users
    assert len(client.get("/api/v1/auth/users").json()["items"]) == 3

    # Update & deactivate helper1
    r_upd = client.patch(
        f"/api/v1/auth/users/{h_id}",
        json={"display_name": "Helper Renamed", "is_active": False},
        headers=CSRF_HDR,
    )
    assert r_upd.status_code == 200
    assert r_upd.json()["display_name"] == "Helper Renamed"
    assert r_upd.json()["is_active"] is False

    # Self-deactivation blocked
    me_id = client.get("/api/v1/auth/me").json()["user"]["id"]
    assert (
        client.patch(f"/api/v1/auth/users/{me_id}", json={"is_active": False}, headers=CSRF_HDR)
        .status_code
        == 422
    )

    # Change own password rotates cookie & works with new password
    r_pw = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "OwnerPass#2026", "new_password": "NewOwnerPass#999"},
        headers=CSRF_HDR,
    )
    assert r_pw.status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 200

    # CLI create-owner creates an owner cleanly via env var
    monkeypatch.setenv("BOOTSTRAP_OWNER_PASSWORD", "BootOwnerPass#2026")
    assert cli_main(["create-owner", "--username", "coowner", "--display-name", "CoOwner"]) == 0
    assert os.getenv("BOOTSTRAP_OWNER_PASSWORD") == "BootOwnerPass#2026"

    # Loan + Person endpoints, search, metadata PATCH, optimistic conflict
    today = today_ist()
    d_from = (today - timedelta(days=5)).isoformat()
    d_to = today.isoformat()
    l1 = client.post(
        "/api/v1/loans",
        json={
            "new_person": {
                "name_kn": "ಬಸವರಾಜ್",
                "extra_name": "ಮಾರ್ಕೆಟ್",
                "search_alias": "basavaraj market",
            },
            "loan_date": d_from,
            "loan_amount": "25000.00",
        },
        headers=_idem_headers(),
    ).json()
    p_id = l1["person"]["id"]
    l_id = l1["id"]

    # Person detail + metadata edit + optimistic lock
    pd = client.get(f"/api/v1/persons/{p_id}")
    assert pd.status_code == 200
    assert len(pd.json()["loans"]) == 1
    pu = client.patch(
        f"/api/v1/persons/{p_id}",
        json={"expected_version": 1, "notes": "Near bus stand"},
        headers=CSRF_HDR,
    )
    assert pu.status_code == 200
    assert pu.json()["version"] == 2
    pu_stale = client.patch(
        f"/api/v1/persons/{p_id}",
        json={"expected_version": 1, "notes": "Stale"},
        headers=CSRF_HDR,
    )
    assert pu_stale.status_code == 409

    # Loan list filters (status, q alias, person_id, dates, sort)
    ll = client.get(
        f"/api/v1/loans?status=ACTIVE&q=basavaraj&person_id={p_id}"
        f"&date_from={d_from}&date_to={d_to}&sort_by=remaining&sort_dir=asc"
    )
    assert ll.status_code == 200
    assert ll.json()["total"] == 1

    # Loan metadata PATCH + version conflict
    lu = client.patch(
        f"/api/v1/loans/{l_id}",
        json={"expected_version": 1, "notes": "Informational", "expected_duration_days": 120},
        headers=CSRF_HDR,
    )
    assert lu.status_code == 200
    assert lu.json()["expected_duration_days"] == 120
    assert (
        client.patch(
            f"/api/v1/loans/{l_id}",
            json={"expected_version": 1, "notes": "Stale"},
            headers=CSRF_HDR,
        ).status_code
        == 409
    )

    # Collection entry GET & loan collections history endpoint
    ce = client.post(
        "/api/v1/collections",
        json={"loan_id": l_id, "collection_date": d_to, "status": "PAID", "amount": "250.00"},
        headers=_idem_headers(),
    ).json()["entry"]
    assert client.get(f"/api/v1/collections/{ce['id']}").status_code == 200
    assert client.get(f"/api/v1/loans/{l_id}/collections").json()["total"] == 1

    # Ledger event_type filters + search
    for et in ("PAID", "NOT_PAID", "BACKDATED", "CORRECTION", "COMPLETION_ADJUSTMENT", "LOAN_CREATED"):
        lr = client.get(f"/api/v1/ledger?event_type={et}&q=basavaraj&date_from={d_from}&date_to={d_to}")
        assert lr.status_code == 200

    # Reports with filters
    for rep in (
        "daily-collection",
        "monthly-collection",
        "active-outstanding",
        "completed-loans",
        "not-paid-history",
        "loan-wise",
        "reconciliation",
    ):
        rr = client.get(f"/api/v1/reports/{rep}?q=basavaraj&date_from={d_from}&date_to={d_to}")
        assert rr.status_code == 200

    # Audit log filters
    ar = client.get(f"/api/v1/audit?entity_type=LOAN&entity_id={l_id}&date_from={d_from}&date_to={d_to}")
    assert ar.status_code == 200
    assert ar.json()["total"] >= 1
