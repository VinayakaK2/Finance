from __future__ import annotations

from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.money import DecimalStr, DeductionPct, NonNegativeMoney, PositiveMoney
from app.core.unicode_norm import normalize_optional_text
from app.modules.closures.schemas import CompletionAdjustmentDTO
from app.modules.collections.schemas import CollectionEntryDTO
from app.modules.persons.schemas import NewPersonInput, PersonRefDTO


class LoanStatusHistoryDTO(BaseModel):
    id: int
    loan_id: int
    from_status: str | None
    to_status: str
    reason: str | None
    metadata: dict[str, Any]
    changed_by: int
    changed_by_name: str
    changed_at: str


class SiblingLoanDTO(BaseModel):
    id: int
    loan_code: str
    loan_date: str
    loan_amount: DecimalStr
    recorded_collected: DecimalStr
    remaining: DecimalStr
    status: Literal["ACTIVE", "COMPLETED"]


class LoanListItemDTO(BaseModel):
    id: int
    loan_code: str
    person: PersonRefDTO
    loan_date: str
    loan_amount: DecimalStr
    deduction_pct: DecimalStr
    deduction_amount: DecimalStr
    disbursed_amount: DecimalStr
    repayment_target: DecimalStr
    default_daily_amount: DecimalStr
    expected_duration_days: int | None
    recorded_collected: DecimalStr
    completion_adjustment: DecimalStr
    accounted_settled: DecimalStr
    remaining: DecimalStr
    collection_pct: DecimalStr
    status: Literal["ACTIVE", "COMPLETED"]
    completed_at: str | None
    last_collection_date: str | None
    paid_entries_count: int
    not_paid_entries_count: int
    version: int
    created_at: str


class LoanDetailDTO(LoanListItemDTO):
    notes: str | None
    completed_by: int | None
    completed_by_name: str | None
    created_by: int
    created_by_name: str
    updated_by: int
    updated_at: str
    business_date: str
    active_completion_adjustment: CompletionAdjustmentDTO | None
    completion_adjustments_history: list[CompletionAdjustmentDTO]
    sibling_loans: list[SiblingLoanDTO]
    collection_entries: list[CollectionEntryDTO]
    collection_entries_total: int
    status_history: list[LoanStatusHistoryDTO]


class PaginatedLoansResponse(BaseModel):
    items: list[LoanListItemDTO]
    page: int
    page_size: int
    total: int
    total_pages: int


class CreateLoanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    person_id: int | None = Field(default=None, gt=0)
    new_person: NewPersonInput | None = None
    loan_date: date | None = None
    loan_amount: PositiveMoney
    deduction_pct: DeductionPct | None = None
    deduction_amount: NonNegativeMoney | None = None
    default_daily_amount: PositiveMoney | None = None
    expected_duration_days: int | None = Field(default=None, gt=0, le=36500)
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("notes")
    @classmethod
    def _norm_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value, "Notes", max_len=500)

    @model_validator(mode="after")
    def _validate_person_and_deduction(self) -> CreateLoanRequest:
        has_existing = self.person_id is not None
        has_new = self.new_person is not None
        if has_existing == has_new:
            raise ValueError("Provide exactly one of person_id or new_person.")
        if self.deduction_pct is not None and self.deduction_amount is not None:
            raise ValueError("Provide either deduction_pct or deduction_amount, not both.")
        if self.loan_date is not None and self.loan_date < date(2000, 1, 1):
            raise ValueError("Loan date cannot be earlier than 2000-01-01.")
        return self


class UpdateLoanMetadataRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_version: int = Field(ge=1)
    notes: str | None = Field(default=None, max_length=500)
    expected_duration_days: int | None = Field(default=None, gt=0, le=36500)

    @field_validator("notes")
    @classmethod
    def _norm_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value, "Notes", max_len=500)
