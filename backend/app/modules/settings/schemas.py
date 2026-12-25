from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.clock import format_utc_iso
from app.core.money import DailyPct, DecimalStr, DeductionPct, PositiveMoney
from app.core.unicode_norm import normalize_required_name
from app.modules.settings.models import BusinessSettings


class BusinessSettingsDTO(BaseModel):
    business_name: str
    default_deduction_pct: DecimalStr
    default_daily_pct: DecimalStr
    timezone: str
    currency_code: str
    rounding_mode: Literal["ROUND_HALF_UP", "ROUND_DOWN", "ROUND_HALF_EVEN"]
    installment_rounding_step: DecimalStr
    allow_overpayment_override: bool
    allow_reopen_completed_loan: bool
    default_kannada_input_mode: Literal["PHONETIC", "NATIVE"]
    max_backdate_days: int | None
    version: int
    updated_by: int | None
    updated_at: str

    @classmethod
    def from_model(cls, row: BusinessSettings) -> BusinessSettingsDTO:
        return cls(
            business_name=row.business_name,
            default_deduction_pct=row.default_deduction_pct,
            default_daily_pct=row.default_daily_pct,
            timezone=row.timezone,
            currency_code=row.currency_code,
            rounding_mode=row.rounding_mode,  # type: ignore[arg-type]
            installment_rounding_step=row.installment_rounding_step,
            allow_overpayment_override=row.allow_overpayment_override,
            allow_reopen_completed_loan=row.allow_reopen_completed_loan,
            default_kannada_input_mode=row.default_kannada_input_mode,  # type: ignore[arg-type]
            max_backdate_days=row.max_backdate_days,
            version=row.version,
            updated_by=row.updated_by,
            updated_at=format_utc_iso(row.updated_at) or "",
        )


class UpdateBusinessSettingsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_version: int = Field(ge=1)
    business_name: str | None = Field(default=None, max_length=120)
    default_deduction_pct: DeductionPct | None = None
    default_daily_pct: DailyPct | None = None
    rounding_mode: Literal["ROUND_HALF_UP", "ROUND_DOWN", "ROUND_HALF_EVEN"] | None = None
    installment_rounding_step: PositiveMoney | None = None
    allow_overpayment_override: bool | None = None
    allow_reopen_completed_loan: bool | None = None
    default_kannada_input_mode: Literal["PHONETIC", "NATIVE"] | None = None
    max_backdate_days: int | None = Field(default=None, ge=1, le=3650)

    @field_validator("business_name")
    @classmethod
    def _norm_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return normalize_required_name(value, "Business name", max_len=120)
