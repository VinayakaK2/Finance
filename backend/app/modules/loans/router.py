from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Header, Query, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.middleware import get_client_ip
from app.modules.auth.dependencies import get_current_user
from app.modules.auth.models import User
from app.modules.collections.schemas import PaginatedCollectionEntriesResponse
from app.modules.loans.schemas import (
    CreateLoanRequest,
    LoanDetailDTO,
    PaginatedLoansResponse,
    UpdateLoanMetadataRequest,
)
from app.modules.loans.service import (
    create_loan,
    get_loan_collections,
    get_loan_detail,
    list_loans,
    update_loan_metadata,
)

router = APIRouter(prefix="/loans", tags=["loans"])


@router.get("", response_model=PaginatedLoansResponse)
def get_loans(
    status_filter: str = Query(default="ALL", alias="status", max_length=20),
    q: str | None = Query(default=None, max_length=120),
    person_id: int | None = Query(default=None, gt=0),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    sort_by: str = Query(default="loan_date", max_length=32),
    sort_dir: str = Query(default="desc", max_length=8),
    page: int = Query(default=1, ge=1, le=10_000),
    page_size: int = Query(default=25, ge=1, le=100),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PaginatedLoansResponse:
    return list_loans(
        db,
        status=status_filter,
        q=q,
        person_id=person_id,
        date_from=date_from,
        date_to=date_to,
        sort_by=sort_by,
        sort_dir=sort_dir,
        page=page,
        page_size=page_size,
    )


@router.post("", response_model=LoanDetailDTO, status_code=status.HTTP_201_CREATED)
def post_loan(
    payload: CreateLoanRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JSONResponse:
    body, code, is_replay = create_loan(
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


@router.get("/{loan_id}", response_model=LoanDetailDTO)
def get_loan(
    loan_id: int,
    include_superseded: bool = Query(default=False),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LoanDetailDTO:
    return get_loan_detail(db, loan_id=loan_id, include_superseded=include_superseded)


@router.patch("/{loan_id}", response_model=LoanDetailDTO)
def patch_loan(
    loan_id: int,
    payload: UpdateLoanMetadataRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LoanDetailDTO:
    return update_loan_metadata(
        db,
        loan_id=loan_id,
        payload=payload,
        actor=user,
        request_id=getattr(request.state, "request_id", None),
        ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )


@router.get("/{loan_id}/collections", response_model=PaginatedCollectionEntriesResponse)
def get_loan_collection_history(
    loan_id: int,
    include_superseded: bool = Query(default=False),
    page: int = Query(default=1, ge=1, le=10_000),
    page_size: int = Query(default=100, ge=1, le=200),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PaginatedCollectionEntriesResponse:
    return get_loan_collections(
        db,
        loan_id=loan_id,
        include_superseded=include_superseded,
        page=page,
        page_size=page_size,
    )
