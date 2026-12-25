from __future__ import annotations

from pydantic import BaseModel

from app.core.money import DecimalStr
from app.modules.persons.schemas import PersonRefDTO


class LedgerSummaryDTO(BaseModel):
    recorded_cash_total: DecimalStr
    completion_adjustment_total: DecimalStr
    paid_count: int
    not_paid_count: int
    adjustment_count: int


class LedgerRowDTO(BaseModel):
    row_key: str
    event_type: str
    business_date: str
    occurred_at: str
    loan_id: int
    loan_code: str
    person: PersonRefDTO
    amount: DecimalStr
    status: str | None
    entry_source: str | None
    is_backdated: bool
    is_active: bool
    is_superseded: bool
    entity_id: int
    actor_name: str
    reason: str | None


class PaginatedLedgerResponse(BaseModel):
    summary: LedgerSummaryDTO
    items: list[LedgerRowDTO]
    page: int
    page_size: int
    total: int
    total_pages: int
