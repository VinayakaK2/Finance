from __future__ import annotations

from typing import Any

from pydantic import BaseModel

from app.core.money import DecimalStr


class DashboardSummaryDTO(BaseModel):
    """Plain authoritative portfolio totals (intentionally NO Today's Collection, NO chart series)."""

    business_date: str
    total_loans: int
    active_loan_count: int
    completed_loan_count: int
    total_persons: int
    total_loan_amount: DecimalStr
    total_disbursed: DecimalStr
    total_repayment_target: DecimalStr
    total_recorded_collections: DecimalStr
    total_completion_adjustments: DecimalStr
    total_accounted_settled: DecimalStr
    active_outstanding: DecimalStr
    recorded_collection_pct: DecimalStr
    overall_collection_pct: DecimalStr


class ReportResponseDTO(BaseModel):
    report_type: str
    generated_at: str
    filters: dict[str, Any]
    totals: dict[str, Any]
    items: list[dict[str, Any]]
    page: int
    page_size: int
    total: int
    total_pages: int
