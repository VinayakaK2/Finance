from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import now_utc, today_ist
from app.core.errors import conflict, forbidden, map_integrity_error, not_found, unprocessable
from app.modules.audit.service import record_event
from app.modules.auth.models import User
from app.modules.calculations.engine import compute_completion_preview
from app.modules.closures.models import CompletionAdjustment
from app.modules.closures.schemas import (
    CompleteLoanRequest,
    CompletionPreviewDTO,
    ReopenLoanRequest,
)
from app.modules.idempotency.service import claim_idempotency_key, complete_idempotency_key
from app.modules.loans.models import Loan, LoanStatusHistory
from app.modules.loans.service import get_loan_detail, get_loan_recorded_collected
from app.modules.settings.service import get_business_settings


def get_completion_preview(db: Session, loan_id: int) -> CompletionPreviewDTO:
    loan = db.get(Loan, loan_id)
    if loan is None:
        raise not_found("Loan not found.")
    if loan.status != "ACTIVE":
        raise conflict(
            "LOAN_ALREADY_COMPLETED",
            f"Loan {loan.loan_code} is already completed.",
            details={"loan_id": loan.id, "loan_code": loan.loan_code},
        )
    recorded = get_loan_recorded_collected(db, loan.id)
    preview = compute_completion_preview(loan.repayment_target, recorded)
    return CompletionPreviewDTO(
        loan_id=loan.id,
        loan_code=loan.loan_code,
        status=loan.status,
        business_date=today_ist().isoformat(),
        repayment_target=preview.repayment_target,
        recorded_collected=preview.recorded_collected,
        proposed_adjustment=preview.proposed_adjustment,
        accounted_settled_after=preview.accounted_settled_after,
        remaining_after=preview.remaining_after,
        zero_recorded_warning=preview.zero_recorded_warning,
        overpayment_anomaly=preview.overpayment_anomaly,
        loan_version=loan.version,
    )


def complete_loan(
    db: Session,
    *,
    loan_id: int,
    payload: CompleteLoanRequest,
    actor: User,
    idempotency_key: str | None,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> tuple[dict[str, Any], int, bool]:
    """Complete and reconcile a loan via a separate CompletionAdjustment (zero fake entries!)."""
    endpoint = f"/api/v1/loans/{loan_id}/complete"
    claim = claim_idempotency_key(
        db,
        user_id=actor.id,
        raw_key=idempotency_key,
        method="POST",
        endpoint=endpoint,
        payload=payload.model_dump(mode="json"),
    )
    if claim.is_replay:
        return claim.response_body or {}, claim.response_status_code or 200, True

    loan = db.execute(select(Loan).where(Loan.id == loan_id).with_for_update()).scalar_one_or_none()
    if loan is None:
        raise not_found("Loan not found.")
    if loan.status != "ACTIVE":
        raise conflict(
            "LOAN_ALREADY_COMPLETED",
            f"Loan {loan.loan_code} is already completed.",
            details={"loan_id": loan.id, "loan_code": loan.loan_code},
        )
    if loan.version != payload.expected_version:
        raise conflict(
            "VERSION_CONFLICT",
            "Loan state changed since you opened completion preview. Refresh and try again.",
            details={"expected_version": payload.expected_version, "current_version": loan.version},
        )

    today = today_ist()
    closure_date = payload.closure_date or today
    if closure_date.year < 2000 or closure_date > today or closure_date < loan.loan_date:
        raise unprocessable(
            "INVALID_COLLECTION_DATE",
            f"Closure date must be between {loan.loan_date.isoformat()} and {today.isoformat()} (IST).",
            details={
                "closure_date": closure_date.isoformat(),
                "loan_date": loan.loan_date.isoformat(),
                "today_ist": today.isoformat(),
            },
        )

    recorded = get_loan_recorded_collected(db, loan.id)
    if recorded != payload.expected_recorded_collected:
        raise conflict(
            "STALE_RECONCILIATION_SNAPSHOT",
            "Recorded collections changed after preview loaded. Review the updated totals before completing.",
            details={
                "expected_recorded_collected": f"{payload.expected_recorded_collected:.2f}",
                "actual_recorded_collected": f"{recorded:.2f}",
            },
        )

    preview = compute_completion_preview(loan.repayment_target, recorded)
    if preview.overpayment_anomaly:
        raise conflict(
            "OVERPAYMENT_ANOMALY",
            "Recorded collections exceed the repayment target; manual review is required before closing.",
            details={
                "repayment_target": f"{loan.repayment_target:.2f}",
                "recorded_collected": f"{recorded:.2f}",
            },
        )

    now = now_utc()
    adj = CompletionAdjustment(
        loan_id=loan.id,
        closure_date=closure_date,
        repayment_target_snapshot=preview.repayment_target,
        recorded_collected_snapshot=preview.recorded_collected,
        adjustment_amount=preview.proposed_adjustment,
        reason=payload.reason,
        is_active=True,
        confirmed_by=actor.id,
        confirmed_at=now,
    )
    db.add(adj)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise map_integrity_error(exc) from exc

    old_status = loan.status
    loan.status = "COMPLETED"
    loan.completed_at = now
    loan.completed_by = actor.id
    loan.version += 1
    loan.updated_by = actor.id
    loan.updated_at = now
    db.flush()

    db.add(
        LoanStatusHistory(
            loan_id=loan.id,
            from_status=old_status,
            to_status="COMPLETED",
            reason=payload.reason,
            metadata_={
                "completion_adjustment_id": adj.id,
                "closure_date": closure_date.isoformat(),
                "recorded_collected": f"{preview.recorded_collected:.2f}",
                "adjustment_amount": f"{preview.proposed_adjustment:.2f}",
            },
            changed_by=actor.id,
            changed_at=now,
        )
    )
    record_event(
        db,
        entity_type="LOAN",
        entity_id=loan.id,
        action="LOAN_COMPLETED",
        actor_user_id=actor.id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
        old_values={"status": "ACTIVE", "version": loan.version - 1},
        new_values={
            "status": "COMPLETED",
            "version": loan.version,
            "completion_adjustment_id": adj.id,
            "closure_date": closure_date,
            "recorded_collected": preview.recorded_collected,
            "adjustment_amount": preview.proposed_adjustment,
        },
        reason=payload.reason,
    )

    detail = get_loan_detail(db, loan_id=loan.id, include_superseded=False)
    body = detail.model_dump(mode="json")
    complete_idempotency_key(
        db,
        record_id=claim.record_id,
        status_code=200,
        response_body=body,
        resource_type="LOAN",
        resource_id=loan.id,
    )
    db.commit()
    return body, 200, False


def reopen_loan(
    db: Session,
    *,
    loan_id: int,
    payload: ReopenLoanRequest,
    actor: User,
    idempotency_key: str | None,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> tuple[dict[str, Any], int, bool]:
    """Owner-only, policy-gated audited reopen reversing the active completion adjustment."""
    endpoint = f"/api/v1/loans/{loan_id}/reopen"
    claim = claim_idempotency_key(
        db,
        user_id=actor.id,
        raw_key=idempotency_key,
        method="POST",
        endpoint=endpoint,
        payload=payload.model_dump(mode="json"),
    )
    if claim.is_replay:
        return claim.response_body or {}, claim.response_status_code or 200, True

    settings = get_business_settings(db)
    if not settings.allow_reopen_completed_loan:
        raise forbidden(
            "REOPEN_DISABLED",
            "Reopening completed loans is currently disabled in business settings.",
        )

    loan = db.execute(select(Loan).where(Loan.id == loan_id).with_for_update()).scalar_one_or_none()
    if loan is None:
        raise not_found("Loan not found.")
    if loan.status != "COMPLETED":
        raise conflict("LOAN_NOT_COMPLETED", f"Loan {loan.loan_code} is already active.")
    if loan.version != payload.expected_version:
        raise conflict(
            "VERSION_CONFLICT",
            "Loan state changed. Refresh and try again.",
            details={"expected_version": payload.expected_version, "current_version": loan.version},
        )

    adj = db.execute(
        select(CompletionAdjustment)
        .where(CompletionAdjustment.loan_id == loan.id, CompletionAdjustment.is_active.is_(True))
        .with_for_update()
    ).scalar_one_or_none()

    now = now_utc()
    reversed_adj_id: int | None = None
    reversed_adj_amount: str = "0.00"
    if adj is not None:
        reversed_adj_id = adj.id
        reversed_adj_amount = f"{adj.adjustment_amount:.2f}"
        adj.is_active = False
        adj.reversed_by = actor.id
        adj.reversed_at = now
        adj.reversal_reason = payload.reason

    loan.status = "ACTIVE"
    loan.completed_at = None
    loan.completed_by = None
    loan.version += 1
    loan.updated_by = actor.id
    loan.updated_at = now
    db.flush()

    db.add(
        LoanStatusHistory(
            loan_id=loan.id,
            from_status="COMPLETED",
            to_status="ACTIVE",
            reason=payload.reason,
            metadata_={
                "reversed_completion_adjustment_id": reversed_adj_id,
                "reversed_adjustment_amount": reversed_adj_amount,
            },
            changed_by=actor.id,
            changed_at=now,
        )
    )
    record_event(
        db,
        entity_type="LOAN",
        entity_id=loan.id,
        action="LOAN_REOPENED",
        actor_user_id=actor.id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
        old_values={
            "status": "COMPLETED",
            "version": loan.version - 1,
            "completion_adjustment_id": reversed_adj_id,
        },
        new_values={
            "status": "ACTIVE",
            "version": loan.version,
        },
        reason=payload.reason,
    )

    detail = get_loan_detail(db, loan_id=loan.id, include_superseded=False)
    body = detail.model_dump(mode="json")
    complete_idempotency_key(
        db,
        record_id=claim.record_id,
        status_code=200,
        response_body=body,
        resource_type="LOAN",
        resource_id=loan.id,
    )
    db.commit()
    return body, 200, False
