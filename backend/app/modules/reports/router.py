from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.modules.auth.dependencies import get_current_user
from app.modules.auth.models import User
from app.modules.reports.schemas import DashboardSummaryDTO, ReportResponseDTO
from app.modules.reports.service import get_dashboard_summary, get_report, stream_report_csv

dashboard_router = APIRouter(prefix="/dashboard", tags=["dashboard"])
reports_router = APIRouter(prefix="/reports", tags=["reports"])


@dashboard_router.get("/summary", response_model=DashboardSummaryDTO)
def read_dashboard_summary(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardSummaryDTO:
    return get_dashboard_summary(db)


@reports_router.get("/{report_type}/export")
def download_report_csv(
    report_type: str,
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    q: str | None = Query(default=None, max_length=120),
    status_filter: str = Query(default="ALL", alias="status", max_length=20),
    loan_id: int | None = Query(default=None, gt=0),
    gaps_only: bool = Query(default=False),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    chunks, filename, truncated = stream_report_csv(
        db,
        report_type,
        date_from=date_from,
        date_to=date_to,
        q=q,
        status_filter=status_filter,
        loan_id=loan_id,
        gaps_only=gaps_only,
    )
    headers = {
        "Content-Disposition": f'attachment; filename="{filename}"',
        "X-Content-Type-Options": "nosniff",
    }
    if truncated:
        headers["X-Export-Truncated"] = "true"
    return StreamingResponse(
        chunks,
        media_type="text/csv; charset=utf-8",
        headers=headers,
    )


@reports_router.get("/{report_type}", response_model=ReportResponseDTO)
def read_report(
    report_type: str,
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    q: str | None = Query(default=None, max_length=120),
    status_filter: str = Query(default="ALL", alias="status", max_length=20),
    loan_id: int | None = Query(default=None, gt=0),
    gaps_only: bool = Query(default=False),
    page: int = Query(default=1, ge=1, le=10_000),
    page_size: int = Query(default=50, ge=1, le=200),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReportResponseDTO:
    return get_report(
        db,
        report_type,
        date_from=date_from,
        date_to=date_to,
        q=q,
        status_filter=status_filter,
        loan_id=loan_id,
        gaps_only=gaps_only,
        page=page,
        page_size=page_size,
    )
