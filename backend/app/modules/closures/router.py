from __future__ import annotations

from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.middleware import get_client_ip
from app.modules.auth.dependencies import get_current_user, require_role
from app.modules.auth.models import User
from app.modules.closures.schemas import (
    CompleteLoanRequest,
    CompletionPreviewDTO,
    ReopenLoanRequest,
)
from app.modules.closures.service import complete_loan, get_completion_preview, reopen_loan
from app.modules.loans.schemas import LoanDetailDTO

router = APIRouter(prefix="/loans", tags=["closures"])


@router.get("/{loan_id}/completion-preview", response_model=CompletionPreviewDTO)
def completion_preview(
    loan_id: int,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CompletionPreviewDTO:
    return get_completion_preview(db, loan_id)


@router.post("/{loan_id}/complete", response_model=LoanDetailDTO)
def post_complete_loan(
    loan_id: int,
    payload: CompleteLoanRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JSONResponse:
    body, code, is_replay = complete_loan(
        db,
        loan_id=loan_id,
        payload=payload,
        actor=user,
        idempotency_key=idempotency_key,
        request_id=getattr(request.state, "request_id", None),
        ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    headers = {"X-Idempotent-Replay": "true"} if is_replay else None
    return JSONResponse(status_code=code, content=body, headers=headers)


@router.post("/{loan_id}/reopen", response_model=LoanDetailDTO)
def post_reopen_loan(
    loan_id: int,
    payload: ReopenLoanRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    owner: User = Depends(require_role("OWNER")),
    db: Session = Depends(get_db),
) -> JSONResponse:
    body, code, is_replay = reopen_loan(
        db,
        loan_id=loan_id,
        payload=payload,
        actor=owner,
        idempotency_key=idempotency_key,
        request_id=getattr(request.state, "request_id", None),
        ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    headers = {"X-Idempotent-Replay": "true"} if is_replay else None
    return JSONResponse(status_code=code, content=body, headers=headers)
