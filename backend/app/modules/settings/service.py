from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import now_utc
from app.core.errors import conflict, not_found
from app.modules.audit.service import record_event
from app.modules.auth.models import User
from app.modules.settings.models import BusinessSettings
from app.modules.settings.schemas import UpdateBusinessSettingsRequest


def get_business_settings(db: Session, *, for_update: bool = False) -> BusinessSettings:
    stmt = select(BusinessSettings).where(BusinessSettings.id == 1)
    if for_update:
        stmt = stmt.with_for_update()
    row = db.execute(stmt).scalar_one_or_none()
    if row is None:
        raise not_found("Business settings row is missing; run database migrations.")
    return row


def update_business_settings(
    db: Session,
    *,
    payload: UpdateBusinessSettingsRequest,
    actor: User,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> BusinessSettings:
    row = get_business_settings(db, for_update=True)
    if row.version != payload.expected_version:
        raise conflict(
            "VERSION_CONFLICT",
            "Business settings were updated by someone else. Refresh and try again.",
            details={"expected_version": payload.expected_version, "current_version": row.version},
        )

    old_values = {
        "business_name": row.business_name,
        "default_deduction_pct": row.default_deduction_pct,
        "default_daily_pct": row.default_daily_pct,
        "rounding_mode": row.rounding_mode,
        "installment_rounding_step": row.installment_rounding_step,
        "allow_overpayment_override": row.allow_overpayment_override,
        "allow_reopen_completed_loan": row.allow_reopen_completed_loan,
        "default_kannada_input_mode": row.default_kannada_input_mode,
        "max_backdate_days": row.max_backdate_days,
        "version": row.version,
    }

    fields = payload.model_fields_set
    if "business_name" in fields and payload.business_name is not None:
        row.business_name = payload.business_name
    if "default_deduction_pct" in fields and payload.default_deduction_pct is not None:
        row.default_deduction_pct = payload.default_deduction_pct
    if "default_daily_pct" in fields and payload.default_daily_pct is not None:
        row.default_daily_pct = payload.default_daily_pct
    if "rounding_mode" in fields and payload.rounding_mode is not None:
        row.rounding_mode = payload.rounding_mode
    if "installment_rounding_step" in fields and payload.installment_rounding_step is not None:
        row.installment_rounding_step = payload.installment_rounding_step
    if "allow_overpayment_override" in fields and payload.allow_overpayment_override is not None:
        if payload.allow_overpayment_override:
            from app.core.errors import unprocessable

            raise unprocessable(
                "VALIDATION_ERROR",
                "Overpayment override is disabled in v1 to preserve the exact ledger reconciliation invariant.",
            )
        row.allow_overpayment_override = False
    if "allow_reopen_completed_loan" in fields and payload.allow_reopen_completed_loan is not None:
        row.allow_reopen_completed_loan = payload.allow_reopen_completed_loan
    if "default_kannada_input_mode" in fields and payload.default_kannada_input_mode is not None:
        row.default_kannada_input_mode = payload.default_kannada_input_mode
    if "max_backdate_days" in fields:
        row.max_backdate_days = payload.max_backdate_days

    row.version += 1
    row.updated_by = actor.id
    row.updated_at = now_utc()
    db.flush()

    new_values = {
        "business_name": row.business_name,
        "default_deduction_pct": row.default_deduction_pct,
        "default_daily_pct": row.default_daily_pct,
        "rounding_mode": row.rounding_mode,
        "installment_rounding_step": row.installment_rounding_step,
        "allow_overpayment_override": row.allow_overpayment_override,
        "allow_reopen_completed_loan": row.allow_reopen_completed_loan,
        "default_kannada_input_mode": row.default_kannada_input_mode,
        "max_backdate_days": row.max_backdate_days,
        "version": row.version,
    }
    record_event(
        db,
        entity_type="BUSINESS_SETTINGS",
        entity_id=1,
        action="SETTINGS_UPDATED",
        actor_user_id=actor.id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
        old_values=old_values,
        new_values=new_values,
    )
    db.commit()
    db.refresh(row)
    return row
