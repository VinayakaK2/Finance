from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.middleware import get_client_ip
from app.modules.auth.dependencies import get_current_user
from app.modules.auth.models import User
from app.modules.loans.schemas import LoanListItemDTO
from app.modules.loans.service import list_loans
from app.modules.persons.schemas import PersonSearchResponse, PersonSummaryDTO, UpdatePersonRequest
from app.modules.persons.service import get_person_summary, search_persons, update_person_metadata

router = APIRouter(prefix="/persons", tags=["persons"])


class PersonDetailWithLoansDTO(PersonSummaryDTO):
    loans: list[LoanListItemDTO]
    loans_total: int
    loans_page: int
    loans_page_size: int


@router.get("/search", response_model=PersonSearchResponse)
def get_persons_search(
    q: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=15, ge=1, le=50),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PersonSearchResponse:
    return PersonSearchResponse(items=search_persons(db, q=q, limit=limit))


@router.get("/{person_id}", response_model=PersonDetailWithLoansDTO)
def get_person(
    person_id: int,
    page: int = Query(default=1, ge=1, le=10_000),
    page_size: int = Query(default=100, ge=1, le=200),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PersonDetailWithLoansDTO:
    summary = get_person_summary(db, person_id)
    loans_page = list_loans(db, person_id=person_id, page=page, page_size=page_size)
    return PersonDetailWithLoansDTO(
        **summary.model_dump(),
        loans=loans_page.items,
        loans_total=loans_page.total,
        loans_page=loans_page.page,
        loans_page_size=loans_page.page_size,
    )


@router.patch("/{person_id}", response_model=PersonSummaryDTO)
def patch_person(
    person_id: int,
    payload: UpdatePersonRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PersonSummaryDTO:
    return update_person_metadata(
        db,
        person_id=person_id,
        payload=payload,
        actor=user,
        request_id=getattr(request.state, "request_id", None),
        ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
