from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Header, Query, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.middleware import get_client_ip
from app.modules.auth.dependencies import get_current_user
from app.modules.auth.models import User
from app.modules.collections.schemas import (
    CollectionEntryDTO,
    CollectionWriteResponse,
    CorrectCollectionRequest,
    CorrectCollectionResponse,
    DailyCollectionSheetResponse,
    RecordCollectionRequest,
)
from app.modules.collections.service import (
    correct_collection_entry,
    get_collection_entry,
    get_daily_collection_sheet,
    record_collection,
)

router = APIRouter(prefix="/collections", tags=["collections"])


@router.get("/daily", response_model=DailyCollectionSheetResponse)
def get_daily_sheet(
    target_date: date | None = Query(default=None, alias="date"),
    q: str | None = Query(default=None, max_length=120),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DailyCollectionSheetResponse:
    return get_daily_collection_sheet(db, target_date=target_date, q=q)


@router.post("", response_model=CollectionWriteResponse, status_code=status.HTTP_201_CREATED)
def post_collection(
    payload: RecordCollectionRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JSONResponse:
    body, code, is_replay = record_collection(
        db,
        payload=payload,
        actor=user,
        idempotency_key=idempotency_key,
        request_id=getattr(request.state, "request_id", None),
        ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    headers = {"X-Idempotent-Replay": "true"} if is_replay else None
    return JSONResponse(status_code=code, content=body, headers=headers)


@router.get("/{entry_id}", response_model=CollectionEntryDTO)
def get_entry(
    entry_id: int,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CollectionEntryDTO:
    return get_collection_entry(db, entry_id)


@router.post("/{entry_id}/correct", response_model=CorrectCollectionResponse)
def post_correct_entry(
    entry_id: int,
    payload: CorrectCollectionRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JSONResponse:
    body, code, is_replay = correct_collection_entry(
        db,
        entry_id=entry_id,
        payload=payload,
        actor=user,
        idempotency_key=idempotency_key,
        request_id=getattr(request.state, "request_id", None),
        ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    headers = {"X-Idempotent-Replay": "true"} if is_replay else None
    return JSONResponse(status_code=code, content=body, headers=headers)
