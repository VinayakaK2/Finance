from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.modules.audit.schemas import PaginatedAuditLogsResponse
from app.modules.audit.service import list_audit_logs
from app.modules.auth.dependencies import require_role
from app.modules.auth.models import User

router = APIRouter(prefix="/audit", tags=["audit"])


@router.get("", response_model=PaginatedAuditLogsResponse)
def get_audit_logs(
    entity_type: str | None = Query(default=None, max_length=64),
    entity_id: int | None = Query(default=None, gt=0),
    action: str | None = Query(default=None, max_length=64),
    actor_user_id: int | None = Query(default=None, gt=0),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    page: int = Query(default=1, ge=1, le=10_000),
    page_size: int = Query(default=50, ge=1, le=100),
    _owner: User = Depends(require_role("OWNER")),
    db: Session = Depends(get_db),
) -> PaginatedAuditLogsResponse:
    return list_audit_logs(
        db,
        entity_type=entity_type,
        entity_id=entity_id,
        action=action,
        actor_user_id=actor_user_id,
        date_from=date_from,
        date_to=date_to,
        page=page,
        page_size=page_size,
    )
