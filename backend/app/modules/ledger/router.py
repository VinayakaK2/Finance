from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.modules.auth.dependencies import get_current_user
from app.modules.auth.models import User
from app.modules.ledger.schemas import PaginatedLedgerResponse
from app.modules.ledger.service import get_unified_ledger

router = APIRouter(prefix="/ledger", tags=["ledger"])


@router.get("", response_model=PaginatedLedgerResponse)
def get_ledger(
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    event_type: str = Query(default="ALL", max_length=32),
    loan_id: int | None = Query(default=None, gt=0),
    person_id: int | None = Query(default=None, gt=0),
    q: str | None = Query(default=None, max_length=120),
    include_superseded: bool = Query(default=False),
    page: int = Query(default=1, ge=1, le=10_000),
    page_size: int = Query(default=25, ge=1, le=100),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PaginatedLedgerResponse:
    return get_unified_ledger(
        db,
        date_from=date_from,
        date_to=date_to,
        event_type=event_type,
        loan_id=loan_id,
        person_id=person_id,
        q=q,
        include_superseded=include_superseded,
        page=page,
        page_size=page_size,
    )
