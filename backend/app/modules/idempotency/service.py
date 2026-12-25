from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.clock import now_utc
from app.core.errors import bad_request, conflict
from app.modules.idempotency.models import IdempotencyKey

IDEMPOTENCY_TTL_DAYS = 90


def validate_idempotency_key(raw_key: str | None) -> str:
    if not raw_key:
        raise bad_request(
            "MISSING_IDEMPOTENCY_KEY",
            "The Idempotency-Key header is required for this operation.",
        )
    key = raw_key.strip()
    if len(key) < 16 or len(key) > 128 or any(ord(c) < 33 or ord(c) > 126 for c in key):
        raise bad_request(
            "MISSING_IDEMPOTENCY_KEY",
            "Idempotency-Key must be 16 to 128 printable ASCII characters without spaces.",
        )
    return key


def _canonicalize(obj: Any) -> Any:
    if isinstance(obj, Decimal):
        return f"{obj:.2f}"
    if isinstance(obj, dict):
        return {str(k): _canonicalize(v) for k, v in sorted(obj.items(), key=lambda item: str(item[0]))}
    if isinstance(obj, (list, tuple)):
        return [_canonicalize(v) for v in obj]
    return obj


def compute_request_hash(method: str, endpoint: str, payload: dict[str, Any]) -> str:
    canonical = json.dumps(
        {
            "method": method.upper(),
            "endpoint": endpoint,
            "payload": _canonicalize(payload),
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        default=str,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class ClaimResult:
    record_id: int
    is_replay: bool
    response_status_code: int | None = None
    response_body: dict[str, Any] | None = None


def claim_idempotency_key(
    session: Session,
    *,
    user_id: int,
    raw_key: str | None,
    method: str,
    endpoint: str,
    payload: dict[str, Any],
) -> ClaimResult:
    """Claim an idempotency key inside the caller's active transaction.

    - New key -> inserts IN_PROGRESS and returns is_replay=False.
    - Existing COMPLETED with matching hash -> returns stored response (is_replay=True).
    - Existing IN_PROGRESS with matching hash -> raises 409 IDEMPOTENCY_IN_PROGRESS.
    - Existing with mismatched method/endpoint/hash -> raises 409 IDEMPOTENCY_KEY_REUSED.
    - Existing FAILED with matching hash -> resets to IN_PROGRESS for safe retry.
    """
    key = validate_idempotency_key(raw_key)
    req_hash = compute_request_hash(method, endpoint, payload)
    created = now_utc()
    expires = created + timedelta(days=IDEMPOTENCY_TTL_DAYS)

    stmt = (
        pg_insert(IdempotencyKey)
        .values(
            user_id=user_id,
            idempotency_key=key,
            method=method.upper(),
            endpoint=endpoint,
            request_hash=req_hash,
            status="IN_PROGRESS",
            created_at=created,
            expires_at=expires,
        )
        .on_conflict_do_nothing(index_elements=["user_id", "idempotency_key"])
        .returning(IdempotencyKey.id)
    )
    inserted_id = session.execute(stmt).scalar_one_or_none()
    if inserted_id is not None:
        return ClaimResult(record_id=int(inserted_id), is_replay=False)

    existing = session.execute(
        select(IdempotencyKey)
        .where(
            IdempotencyKey.user_id == user_id,
            IdempotencyKey.idempotency_key == key,
        )
        .with_for_update()
    ).scalar_one()

    now = now_utc()
    if existing.expires_at <= now:
        existing.method = method.upper()
        existing.endpoint = endpoint
        existing.request_hash = req_hash
        existing.status = "IN_PROGRESS"
        existing.response_status_code = None
        existing.response_body = None
        existing.resource_type = None
        existing.resource_id = None
        existing.created_at = now
        existing.expires_at = now + timedelta(days=IDEMPOTENCY_TTL_DAYS)
        session.flush()
        return ClaimResult(record_id=existing.id, is_replay=False)

    if (
        existing.request_hash != req_hash
        or existing.method != method.upper()
        or existing.endpoint != endpoint
    ):
        raise conflict(
            "IDEMPOTENCY_KEY_REUSED",
            "This Idempotency-Key was already used with a different request payload or endpoint.",
        )

    if existing.status == "COMPLETED":
        return ClaimResult(
            record_id=existing.id,
            is_replay=True,
            response_status_code=existing.response_status_code or 200,
            response_body=existing.response_body or {},
        )

    if existing.status == "IN_PROGRESS":
        raise conflict(
            "IDEMPOTENCY_IN_PROGRESS",
            "A request with this Idempotency-Key is currently being processed. Please retry shortly.",
        )

    existing.status = "IN_PROGRESS"
    existing.response_status_code = None
    existing.response_body = None
    session.flush()
    return ClaimResult(record_id=existing.id, is_replay=False)


def complete_idempotency_key(
    session: Session,
    *,
    record_id: int,
    status_code: int,
    response_body: dict[str, Any],
    resource_type: str | None = None,
    resource_id: int | None = None,
) -> None:
    record = session.get(IdempotencyKey, record_id)
    if record is None:
        return
    record.status = "COMPLETED"
    record.response_status_code = status_code
    record.response_body = response_body
    record.resource_type = resource_type
    record.resource_id = resource_id
    session.flush()
