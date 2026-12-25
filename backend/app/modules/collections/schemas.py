from __future__ import annotations

import uuid
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.money import DecimalStr, NonNegativeMoney
from app.core.unicode_norm import normalize_optional_text, normalize_required_name
from app.modules.persons.schemas import PersonRefDTO


class CollectionEntryDTO(BaseModel):
    id: int
    loan_id: int
    collection_date: str
    status: Literal["PAID", "NOT_PAID"]
    amount: DecimalStr
    default_amount_snapshot: DecimalStr
    is_custom_amount: bool
    entry_source: Literal["DAILY", "BACKDATED", "CORRECTION"]
    is_backdated: bool
    reason: str | None
    client_submission_id: str | None
    supersedes_entry_id: int | None
    superseded_by_id: int | None
    is_active: bool
    created_by: int
    created_by_name: str
    created_at: str


class LoanBalanceSummaryDTO(BaseModel):
    loan_id: int
    loan_code: str
    status: Literal["ACTIVE", "COMPLETED"]
    repayment_target: DecimalStr
    recorded_collected: DecimalStr
    completion_adjustment: DecimalStr
    accounted_settled: DecimalStr
    remaining: DecimalStr
    collection_pct: DecimalStr
    version: int


class DailyCollectionRowDTO(BaseModel):
    loan_id: int
    loan_code: str
    person: PersonRefDTO
    loan_date: str
    loan_amount: DecimalStr
    repayment_target: DecimalStr
    default_daily_amount: DecimalStr
    suggested_amount: DecimalStr
    recorded_collected: DecimalStr
    remaining: DecimalStr
    collection_pct: DecimalStr
    previous_day_status: Literal["PAID", "NOT_PAID", "NONE"]
    last_paid_date: str | None = None
    loan_version: int
    existing_entry: CollectionEntryDTO | None = None


class DailyCollectionSummaryDTO(BaseModel):
    active_loan_count: int
    recorded_count: int
    pending_count: int
    recorded_paid_count: int
    recorded_not_paid_count: int
    recorded_paid_total: DecimalStr


class DailyCollectionSheetResponse(BaseModel):
    business_date: str
    server_today_ist: str
    is_past_date: bool
    summary: DailyCollectionSummaryDTO
    items: list[DailyCollectionRowDTO]


class RecordCollectionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    loan_id: int = Field(gt=0)
    collection_date: date | None = None
    status: Literal["PAID", "NOT_PAID"] = "PAID"
    amount: NonNegativeMoney
    entry_source: Literal["DAILY", "BACKDATED"] = "DAILY"
    reason: str | None = Field(default=None, max_length=500)
    client_submission_id: uuid.UUID | None = None

    @field_validator("reason")
    @classmethod
    def _norm_reason(cls, value: str | None) -> str | None:
        return normalize_optional_text(value, "Reason", max_len=500)

    @model_validator(mode="after")
    def _check_amount_matches_status(self) -> RecordCollectionRequest:
        if self.status == "NOT_PAID" and self.amount != 0:
            raise ValueError("Amount must be 0.00 when status is NOT_PAID.")
        if self.status == "PAID" and self.amount <= 0:
            raise ValueError("Amount must be greater than 0.00 when status is PAID (or mark NOT_PAID).")
        return self


class CollectionWriteResponse(BaseModel):
    entry: CollectionEntryDTO
    loan_summary: LoanBalanceSummaryDTO


class CorrectCollectionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["PAID", "NOT_PAID"]
    amount: NonNegativeMoney
    reason: str = Field(min_length=3, max_length=500)

    @field_validator("reason")
    @classmethod
    def _norm_reason(cls, value: str) -> str:
        cleaned = normalize_required_name(value, "Reason", max_len=500)
        if len(cleaned) < 3:
            raise ValueError("Reason must be at least 3 characters.")
        return cleaned

    @model_validator(mode="after")
    def _check_amount_matches_status(self) -> CorrectCollectionRequest:
        if self.status == "NOT_PAID" and self.amount != 0:
            raise ValueError("Amount must be 0.00 when status is NOT_PAID.")
        if self.status == "PAID" and self.amount <= 0:
            raise ValueError("Amount must be greater than 0.00 when status is PAID (or mark NOT_PAID).")
        return self


class CorrectCollectionResponse(BaseModel):
    entry: CollectionEntryDTO
    superseded_entry: CollectionEntryDTO
    loan_summary: LoanBalanceSummaryDTO


class PaginatedCollectionEntriesResponse(BaseModel):
    items: list[CollectionEntryDTO]
    page: int
    page_size: int
    total: int
    total_pages: int
