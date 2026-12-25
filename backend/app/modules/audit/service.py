from __future__ import annotations

from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import IST
from app.core.errors import unprocessable
from app.core.logging import is_sensitive_key
from app.modules.audit.models import AuditLog
from app.modules.audit.schemas import AuditLogDTO, PaginatedAuditLogsResponse
from app.modules.auth.models import User


def _sanitize_json(value: Any) -> Any:
    if isinstance(value, Decimal):
        return f"{value:.2f}"
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, dict):
        return {
            str(k): ("[REDACTED]" if is_sensitive_key(str(k)) else _sanitize_json(v))
            for k, v in value.items()
        }
    if isinstance(value, list):
        return [_sanitize_json(v) for v in value]
    return value


def record_event(
    session: Session,
    *,
    entity_type: str,
    entity_id: int | None,
    action: str,
    actor_user_id: int | None,
    request_id: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
    old_values: dict[str, Any] | None = None,
    new_values: dict[str, Any] | None = None,
    reason: str | None = None,
) -> AuditLog:
    """Insert an append-only audit row inside the caller's active transaction."""
    row = AuditLog(
        entity_type=entity_type,
        entity_id=entity_id,
        action=action,
        actor_user_id=actor_user_id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent[:512] if user_agent else None,
        old_values=_sanitize_json(old_values) if old_values is not None else None,
        new_values=_sanitize_json(new_values) if new_values is not None else None,
        reason=reason,
    )
    session.add(row)
    return row


def list_audit_logs(
    session: Session,
    *,
    entity_type: str | None = None,
    entity_id: int | None = None,
    action: str | None = None,
    actor_user_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = 1,
    page_size: int = 50,
) -> PaginatedAuditLogsResponse:
    if date_from is not None and date_to is not None and date_from > date_to:
        raise unprocessable("VALIDATION_ERROR", "date_from cannot be after date_to.")
    filters = []
    if entity_type:
        filters.append(AuditLog.entity_type == entity_type.upper().strip())
    if entity_id is not None:
        filters.append(AuditLog.entity_id == entity_id)
    if action:
        filters.append(AuditLog.action == action.upper().strip())
    if actor_user_id is not None:
        filters.append(AuditLog.actor_user_id == actor_user_id)
    if date_from is not None:
        start_utc = datetime.combine(date_from, time.min, tzinfo=IST)
        filters.append(AuditLog.created_at >= start_utc)
    if date_to is not None:
        end_utc = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=IST)
        filters.append(AuditLog.created_at < end_utc)

    count_stmt = select(func.count(AuditLog.id)).where(*filters)
    total = int(session.execute(count_stmt).scalar_one())

    stmt = (
        select(AuditLog, User.display_name)
        .outerjoin(User, User.id == AuditLog.actor_user_id)
        .where(*filters)
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = session.execute(stmt).all()
    items = [AuditLogDTO.from_row(row, actor_name) for row, actor_name in rows]
    total_pages = max(1, (total + page_size - 1) // page_size) if total > 0 else 0
    return PaginatedAuditLogsResponse(
        items=items,
        page=page,
        page_size=page_size,
        total=total,
        total_pages=total_pages,
    )
