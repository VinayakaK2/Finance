from __future__ import annotations

from datetime import date

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.money import DecimalStr, NonNegativeMoney
from app.core.unicode_norm import normalize_required_name


class CompletionAdjustmentDTO(BaseModel):
    id: int
    loan_id: int
    closure_date: str
    repayment_target_snapshot: DecimalStr
    recorded_collected_snapshot: DecimalStr
    adjustment_amount: DecimalStr
    accounted_settled: DecimalStr
    reason: str
    is_active: bool
    confirmed_by: int
    confirmed_by_name: str
    confirmed_at: str
    reversed_by: int | None = None
    reversed_by_name: str | None = None
    reversed_at: str | None = None
    reversal_reason: str | None = None


class CompletionPreviewDTO(BaseModel):
    loan_id: int
    loan_code: str
    status: str
    business_date: str
    repayment_target: DecimalStr
    recorded_collected: DecimalStr
    proposed_adjustment: DecimalStr
    accounted_settled_after: DecimalStr
    remaining_after: DecimalStr
    zero_recorded_warning: bool
    overpayment_anomaly: bool
    loan_version: int


class CompleteLoanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_version: int = Field(ge=1)
    expected_recorded_collected: NonNegativeMoney
    closure_date: date | None = None
    reason: str = Field(min_length=3, max_length=500)
    confirmed_full_repayment: bool

    @field_validator("reason")
    @classmethod
    def _norm_reason(cls, value: str) -> str:
        cleaned = normalize_required_name(value, "Reason", max_len=500)
        if len(cleaned) < 3:
            raise ValueError("Reason must be at least 3 characters.")
        return cleaned

    @field_validator("confirmed_full_repayment")
    @classmethod
    def _must_confirm(cls, value: bool) -> bool:
        if not value:
            raise ValueError("You must confirm that full repayment was actually received.")
        return value


class ReopenLoanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_version: int = Field(ge=1)
    reason: str = Field(min_length=3, max_length=500)

    @field_validator("reason")
    @classmethod
    def _norm_reason(cls, value: str) -> str:
        cleaned = normalize_required_name(value, "Reason", max_len=500)
        if len(cleaned) < 3:
            raise ValueError("Reason must be at least 3 characters.")
        return cleaned
