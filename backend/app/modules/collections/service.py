from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import format_utc_iso, today_ist
from app.core.errors import (
    conflict,
    map_integrity_error,
    not_found,
    unprocessable,
)
from app.core.unicode_norm import normalize_search_query
from app.modules.audit.service import record_event
from app.modules.auth.models import User
from app.modules.calculations.engine import (
    ZERO,
    compute_loan_balance,
    compute_suggested_daily_amount,
)
from app.modules.collections.models import CollectionEntry
from app.modules.collections.schemas import (
    CollectionEntryDTO,
    CollectionWriteResponse,
    CorrectCollectionRequest,
    CorrectCollectionResponse,
    DailyCollectionRowDTO,
    DailyCollectionSheetResponse,
    DailyCollectionSummaryDTO,
    LoanBalanceSummaryDTO,
    RecordCollectionRequest,
)
from app.modules.idempotency.service import (
    claim_idempotency_key,
    complete_idempotency_key,
    validate_idempotency_key,
)
from app.modules.loans.models import Loan
from app.modules.loans.service import get_loan_recorded_collected
from app.modules.persons.schemas import PersonRefDTO
from app.modules.settings.service import get_business_settings


def _entry_to_dto(entry: CollectionEntry, created_by_name: str) -> CollectionEntryDTO:
    return CollectionEntryDTO(
        id=entry.id,
        loan_id=entry.loan_id,
        collection_date=entry.collection_date.isoformat(),
        status=entry.status,  # type: ignore[arg-type]
        amount=entry.amount,
        default_amount_snapshot=entry.default_amount_snapshot,
        is_custom_amount=(
            entry.status == "PAID" and entry.amount != entry.default_amount_snapshot
        ),
        entry_source=entry.entry_source,  # type: ignore[arg-type]
        is_backdated=entry.is_backdated,
        reason=entry.reason,
        client_submission_id=str(entry.client_submission_id)
        if entry.client_submission_id
        else None,
        supersedes_entry_id=entry.supersedes_entry_id,
        superseded_by_id=entry.superseded_by_id,
        is_active=entry.is_active,
        created_by=entry.created_by,
        created_by_name=created_by_name,
        created_at=format_utc_iso(entry.created_at) or "",
    )


def _loan_summary_dto(loan: Loan, recorded_collected: Decimal) -> LoanBalanceSummaryDTO:
    bal = compute_loan_balance(
        repayment_target=loan.repayment_target,
        recorded_collected=recorded_collected,
        completion_adjustment=ZERO,
        status=loan.status,
    )
    return LoanBalanceSummaryDTO(
        loan_id=loan.id,
        loan_code=loan.loan_code,
        status=loan.status,  # type: ignore[arg-type]
        repayment_target=bal.repayment_target,
        recorded_collected=bal.recorded_collected,
        completion_adjustment=bal.completion_adjustment,
        accounted_settled=bal.accounted_settled,
        remaining=bal.remaining,
        collection_pct=bal.collection_pct,
        version=loan.version,
    )


def _fetch_existing_active_entry_details(
    db: Session, *, loan_id: int, collection_date: date
) -> dict[str, Any] | None:
    row = db.execute(
        text(
            """
            SELECT ce.id, ce.status, ce.amount, ce.created_at, u.display_name AS created_by_name
            FROM public.collection_entries ce
            JOIN public.users u ON u.id = ce.created_by
            WHERE ce.loan_id = :loan_id
              AND ce.collection_date = :collection_date
              AND ce.is_active = true
            """
        ),
        {"loan_id": loan_id, "collection_date": collection_date},
    ).mappings().one_or_none()
    if row is None:
        return None
    return {
        "loan_id": loan_id,
        "collection_date": collection_date.isoformat(),
        "existing_entry_id": int(row["id"]),
        "existing_status": str(row["status"]),
        "existing_amount": f"{Decimal(row['amount']):.2f}",
        "existing_created_by_name": str(row["created_by_name"]),
        "existing_created_at": format_utc_iso(row["created_at"]),
    }


def get_daily_collection_sheet(
    db: Session,
    *,
    target_date: date | None = None,
    q: str | None = None,
) -> DailyCollectionSheetResponse:
    server_today = today_ist()
    biz_date = target_date or server_today
    if biz_date > server_today:
        raise unprocessable(
            "INVALID_COLLECTION_DATE",
            f"Collection date cannot be in the future (today IST is {server_today.isoformat()}).",
            details={"collection_date": biz_date.isoformat(), "today_ist": server_today.isoformat()},
        )

    prev_date = biz_date - timedelta(days=1)
    params: dict[str, Any] = {
        "biz_date": biz_date,
        "prev_date": prev_date,
    }
    search_clause = ""
    norm_q = normalize_search_query(q)
    if norm_q:
        search_clause = "AND (strpos(p.search_text, :q) > 0 OR strpos(lower(l.loan_code), :q) > 0)"
        params["q"] = norm_q

    sql = text(
        f"""
        WITH entry_totals AS (
            SELECT
                ce.loan_id,
                COALESCE(SUM(ce.amount), 0.00)::numeric(14,2) AS recorded_collected,
                MAX(ce.collection_date) AS last_paid_date
            FROM public.collection_entries ce
            JOIN public.loans l2 ON l2.id = ce.loan_id
            WHERE ce.is_active = true AND ce.status = 'PAID' AND l2.status = 'ACTIVE'
            GROUP BY ce.loan_id
        ),
        date_entries AS (
            SELECT
                ce.id, ce.loan_id, ce.collection_date, ce.status, ce.amount,
                ce.default_amount_snapshot, ce.entry_source, ce.is_backdated,
                ce.reason, ce.client_submission_id, ce.supersedes_entry_id,
                ce.superseded_by_id, ce.is_active, ce.created_by,
                u.display_name AS created_by_name, ce.created_at
            FROM public.collection_entries ce
            JOIN public.users u ON u.id = ce.created_by
            WHERE ce.is_active = true AND ce.collection_date = :biz_date
        ),
        prev_entries AS (
            SELECT loan_id, status
            FROM public.collection_entries
            WHERE is_active = true AND collection_date = :prev_date
        )
        SELECT
            l.id AS loan_id,
            l.loan_code,
            l.person_id,
            p.name_kn,
            p.extra_name,
            p.search_alias,
            l.loan_date,
            l.loan_amount,
            l.repayment_target,
            l.default_daily_amount,
            l.version AS loan_version,
            COALESCE(e.recorded_collected, 0.00)::numeric(14,2) AS recorded_collected,
            e.last_paid_date AS last_paid_date,
            pe.status AS previous_day_status,
            de.id AS entry_id,
            de.collection_date AS entry_collection_date,
            de.status AS entry_status,
            de.amount AS entry_amount,
            de.default_amount_snapshot AS entry_default_snapshot,
            de.entry_source AS entry_source,
            de.is_backdated AS entry_is_backdated,
            de.reason AS entry_reason,
            de.client_submission_id AS entry_client_submission_id,
            de.supersedes_entry_id AS entry_supersedes_entry_id,
            de.superseded_by_id AS entry_superseded_by_id,
            de.is_active AS entry_is_active,
            de.created_by AS entry_created_by,
            de.created_by_name AS entry_created_by_name,
            de.created_at AS entry_created_at
        FROM public.loans l
        JOIN public.persons p ON p.id = l.person_id
        LEFT JOIN entry_totals e ON e.loan_id = l.id
        LEFT JOIN date_entries de ON de.loan_id = l.id
        LEFT JOIN prev_entries pe ON pe.loan_id = l.id
        WHERE l.status = 'ACTIVE'
          AND l.loan_date <= :biz_date
          {search_clause}
        ORDER BY l.loan_date ASC, l.id ASC
        """
    )
    rows = db.execute(sql, params).mappings().all()

    items: list[DailyCollectionRowDTO] = []
    recorded_count = 0
    recorded_paid_count = 0
    recorded_not_paid_count = 0
    recorded_paid_total = ZERO

    for r in rows:
        bal = compute_loan_balance(
            repayment_target=Decimal(r["repayment_target"]),
            recorded_collected=Decimal(r["recorded_collected"]),
            completion_adjustment=ZERO,
            status="ACTIVE",
        )
        default_amt = Decimal(r["default_daily_amount"])
        suggested = compute_suggested_daily_amount(default_amt, bal.remaining)

        existing: CollectionEntryDTO | None = None
        if r["entry_id"] is not None:
            recorded_count += 1
            entry_amt = Decimal(r["entry_amount"])
            entry_status = str(r["entry_status"])
            if entry_status == "PAID":
                recorded_paid_count += 1
                recorded_paid_total += entry_amt
            else:
                recorded_not_paid_count += 1
            existing = CollectionEntryDTO(
                id=int(r["entry_id"]),
                loan_id=int(r["loan_id"]),
                collection_date=r["entry_collection_date"].isoformat(),
                status=entry_status,  # type: ignore[arg-type]
                amount=entry_amt,
                default_amount_snapshot=Decimal(r["entry_default_snapshot"]),
                is_custom_amount=(
                    entry_status == "PAID" and entry_amt != Decimal(r["entry_default_snapshot"])
                ),
                entry_source=str(r["entry_source"]),  # type: ignore[arg-type]
                is_backdated=bool(r["entry_is_backdated"]),
                reason=r["entry_reason"],
                client_submission_id=str(r["entry_client_submission_id"])
                if r["entry_client_submission_id"]
                else None,
                supersedes_entry_id=int(r["entry_supersedes_entry_id"])
                if r["entry_supersedes_entry_id"] is not None
                else None,
                superseded_by_id=int(r["entry_superseded_by_id"])
                if r["entry_superseded_by_id"] is not None
                else None,
                is_active=bool(r["entry_is_active"]),
                created_by=int(r["entry_created_by"]),
                created_by_name=str(r["entry_created_by_name"]),
                created_at=format_utc_iso(r["entry_created_at"]) or "",
            )

        prev_status = str(r["previous_day_status"]) if r["previous_day_status"] else "NONE"
        items.append(
            DailyCollectionRowDTO(
                loan_id=int(r["loan_id"]),
                loan_code=str(r["loan_code"]),
                person=PersonRefDTO(
                    id=int(r["person_id"]),
                    name_kn=str(r["name_kn"]),
                    extra_name=r["extra_name"],
                    search_alias=r["search_alias"],
                ),
                loan_date=r["loan_date"].isoformat(),
                loan_amount=Decimal(r["loan_amount"]),
                repayment_target=bal.repayment_target,
                default_daily_amount=default_amt,
                suggested_amount=suggested,
                recorded_collected=bal.recorded_collected,
                remaining=bal.remaining,
                collection_pct=bal.collection_pct,
                previous_day_status=prev_status,  # type: ignore[arg-type]
                last_paid_date=r["last_paid_date"].isoformat()
                if r["last_paid_date"] is not None
                else None,
                loan_version=int(r["loan_version"]),
                existing_entry=existing,
            )
        )

    active_count = len(items)
    summary = DailyCollectionSummaryDTO(
        active_loan_count=active_count,
        recorded_count=recorded_count,
        pending_count=active_count - recorded_count,
        recorded_paid_count=recorded_paid_count,
        recorded_not_paid_count=recorded_not_paid_count,
        recorded_paid_total=recorded_paid_total,
    )
    return DailyCollectionSheetResponse(
        business_date=biz_date.isoformat(),
        server_today_ist=server_today.isoformat(),
        is_past_date=(biz_date < server_today),
        summary=summary,
        items=items,
    )


def get_collection_entry(db: Session, entry_id: int) -> CollectionEntryDTO:
    row = db.execute(
        select(CollectionEntry, User.display_name)
        .join(User, User.id == CollectionEntry.created_by)
        .where(CollectionEntry.id == entry_id)
    ).first()
    if row is None:
        raise not_found("Collection entry not found.")
    entry, created_by_name = row
    return _entry_to_dto(entry, created_by_name)


def record_collection(
    db: Session,
    *,
    payload: RecordCollectionRequest,
    actor: User,
    idempotency_key: str | None,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> tuple[dict[str, Any], int, bool]:
    """Record ONE loan collection entry in its own isolated transaction (never batch rollback!)."""
    validated_key = validate_idempotency_key(idempotency_key)
    claim = claim_idempotency_key(
        db,
        user_id=actor.id,
        raw_key=validated_key,
        method="POST",
        endpoint="/api/v1/collections",
        payload=payload.model_dump(mode="json"),
    )
    if claim.is_replay:
        return claim.response_body or {}, claim.response_status_code or 201, True

    # Lock parent loan row first (deadlock prevention hierarchy: persons -> loans -> collection_entries).
    loan = db.execute(
        select(Loan).where(Loan.id == payload.loan_id).with_for_update()
    ).scalar_one_or_none()
    if loan is None:
        raise not_found("Loan not found.")
    if loan.status != "ACTIVE":
        raise conflict(
            "LOAN_ALREADY_COMPLETED",
            f"Loan {loan.loan_code} is already completed. Collections cannot be recorded against completed loans.",
            details={"loan_id": loan.id, "loan_code": loan.loan_code, "status": loan.status},
        )

    today = today_ist()
    coll_date = payload.collection_date or today
    if coll_date < date(2000, 1, 1):
        raise unprocessable(
            "INVALID_COLLECTION_DATE",
            "Collection date cannot be earlier than 2000-01-01.",
            details={"collection_date": coll_date.isoformat()},
        )
    if coll_date > today:
        raise unprocessable(
            "INVALID_COLLECTION_DATE",
            f"Collection date cannot be in the future (today IST is {today.isoformat()}).",
            details={"collection_date": coll_date.isoformat(), "today_ist": today.isoformat()},
        )
    if coll_date < loan.loan_date:
        raise unprocessable(
            "INVALID_COLLECTION_DATE",
            f"Collection date ({coll_date.isoformat()}) cannot be before loan start date ({loan.loan_date.isoformat()}).",
            details={
                "collection_date": coll_date.isoformat(),
                "loan_date": loan.loan_date.isoformat(),
            },
        )
    if payload.entry_source == "BACKDATED" and coll_date == today:
        raise unprocessable(
            "INVALID_COLLECTION_DATE",
            "Backdated entry date must be earlier than today (IST).",
            details={"collection_date": coll_date.isoformat(), "today_ist": today.isoformat()},
        )

    settings = get_business_settings(db)
    is_backdated = coll_date < today
    if is_backdated and settings.max_backdate_days is not None:
        oldest_allowed = today - timedelta(days=settings.max_backdate_days)
        if coll_date < oldest_allowed:
            raise unprocessable(
                "INVALID_COLLECTION_DATE",
                f"Backdated entries cannot be older than {settings.max_backdate_days} days.",
                details={
                    "collection_date": coll_date.isoformat(),
                    "oldest_allowed": oldest_allowed.isoformat(),
                },
            )

    # Check existing active entry for clear contextual 409 error.
    existing_details = _fetch_existing_active_entry_details(
        db, loan_id=loan.id, collection_date=coll_date
    )
    if existing_details is not None:
        raise conflict(
            "ALREADY_RECORDED_FOR_DATE",
            f"A collection entry already exists for this loan on {coll_date.isoformat()}.",
            details=existing_details,
        )

    recorded_before = get_loan_recorded_collected(db, loan.id)
    if payload.status == "PAID" and not settings.allow_overpayment_override:
        remaining = max(ZERO, loan.repayment_target - recorded_before)
        if recorded_before + payload.amount > loan.repayment_target:
            raise unprocessable(
                "OVERPAYMENT_NOT_ALLOWED",
                f"Amount exceeds remaining balance ({remaining:.2f}).",
                details={
                    "remaining": f"{remaining:.2f}",
                    "attempted_amount": f"{payload.amount:.2f}",
                    "max_allowed": f"{remaining:.2f}",
                },
            )

    entry = CollectionEntry(
        loan_id=loan.id,
        collection_date=coll_date,
        status=payload.status,
        amount=payload.amount,
        default_amount_snapshot=loan.default_daily_amount,
        entry_source=payload.entry_source,
        is_backdated=is_backdated,
        reason=payload.reason,
        client_submission_id=payload.client_submission_id,
        idempotency_key=f"{actor.id}:{validated_key}",
        is_active=True,
        created_by=actor.id,
    )
    db.add(entry)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise map_integrity_error(exc) from exc
    db.refresh(entry)

    recorded_after = recorded_before + (payload.amount if payload.status == "PAID" else ZERO)
    record_event(
        db,
        entity_type="COLLECTION_ENTRY",
        entity_id=entry.id,
        action="COLLECTION_RECORDED",
        actor_user_id=actor.id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
        new_values={
            "loan_id": loan.id,
            "loan_code": loan.loan_code,
            "collection_date": entry.collection_date,
            "status": entry.status,
            "amount": entry.amount,
            "default_amount_snapshot": entry.default_amount_snapshot,
            "entry_source": entry.entry_source,
            "is_backdated": entry.is_backdated,
            "reason": entry.reason,
        },
        reason=entry.reason,
    )

    resp = CollectionWriteResponse(
        entry=_entry_to_dto(entry, actor.display_name),
        loan_summary=_loan_summary_dto(loan, recorded_after),
    )
    body = resp.model_dump(mode="json")
    complete_idempotency_key(
        db,
        record_id=claim.record_id,
        status_code=201,
        response_body=body,
        resource_type="COLLECTION_ENTRY",
        resource_id=entry.id,
    )
    db.commit()
    return body, 201, False


def correct_collection_entry(
    db: Session,
    *,
    entry_id: int,
    payload: CorrectCollectionRequest,
    actor: User,
    idempotency_key: str | None,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> tuple[dict[str, Any], int, bool]:
    """Execute immutable 3-step supersede correction without deleting or overwriting history."""
    validated_key = validate_idempotency_key(idempotency_key)
    endpoint = f"/api/v1/collections/{entry_id}/correct"
    claim = claim_idempotency_key(
        db,
        user_id=actor.id,
        raw_key=validated_key,
        method="POST",
        endpoint=endpoint,
        payload=payload.model_dump(mode="json"),
    )
    if claim.is_replay:
        return claim.response_body or {}, claim.response_status_code or 200, True

    # Lookup loan_id first so we always lock parent `loans` before `collection_entries` (deadlock order).
    target_loan_id = db.execute(
        select(CollectionEntry.loan_id).where(CollectionEntry.id == entry_id)
    ).scalar_one_or_none()
    if target_loan_id is None:
        raise not_found("Collection entry not found.")

    loan = db.execute(
        select(Loan).where(Loan.id == target_loan_id).with_for_update()
    ).scalar_one()
    if loan.status != "ACTIVE":
        raise conflict(
            "LOAN_ALREADY_COMPLETED",
            f"Loan {loan.loan_code} is completed. Entries cannot be modified while closed.",
            details={"loan_id": loan.id, "loan_code": loan.loan_code},
        )

    old_entry = db.execute(
        select(CollectionEntry).where(CollectionEntry.id == entry_id).with_for_update()
    ).scalar_one_or_none()
    if old_entry is None:
        raise not_found("Collection entry not found.")
    if not old_entry.is_active:
        raise conflict(
            "ENTRY_ALREADY_SUPERSEDED",
            "This collection entry has already been superseded by a newer correction.",
            details={"entry_id": old_entry.id, "superseded_by_id": old_entry.superseded_by_id},
        )
    if old_entry.status == payload.status and old_entry.amount == payload.amount:
        raise unprocessable(
            "VALIDATION_ERROR",
            "Corrected status and amount must differ from the current entry.",
        )

    settings = get_business_settings(db)
    recorded_before = get_loan_recorded_collected(db, loan.id)
    old_paid_amt = old_entry.amount if old_entry.status == "PAID" else ZERO
    new_paid_amt = payload.amount if payload.status == "PAID" else ZERO
    base_without_old = recorded_before - old_paid_amt
    projected_total = base_without_old + new_paid_amt

    if payload.status == "PAID" and not settings.allow_overpayment_override:
        if projected_total > loan.repayment_target:
            max_allowed = max(ZERO, loan.repayment_target - base_without_old)
            raise unprocessable(
                "OVERPAYMENT_NOT_ALLOWED",
                f"Corrected amount exceeds remaining loan balance (max allowed for this entry: {max_allowed:.2f}).",
                details={
                    "remaining": f"{max(ZERO, loan.repayment_target - recorded_before):.2f}",
                    "attempted_amount": f"{payload.amount:.2f}",
                    "max_allowed": f"{max_allowed:.2f}",
                },
            )

    old_creator_name = (
        db.execute(select(User.display_name).where(User.id == old_entry.created_by)).scalar_one()
    )

    # Step 1: Insert replacement temporarily inactive (avoids partial unique index collision).
    new_entry = CollectionEntry(
        loan_id=loan.id,
        collection_date=old_entry.collection_date,
        status=payload.status,
        amount=payload.amount,
        default_amount_snapshot=old_entry.default_amount_snapshot,
        entry_source="CORRECTION",
        is_backdated=old_entry.is_backdated,
        reason=payload.reason,
        idempotency_key=f"{actor.id}:{validated_key}",
        supersedes_entry_id=old_entry.id,
        is_active=False,
        created_by=actor.id,
    )
    db.add(new_entry)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise map_integrity_error(exc) from exc

    # Step 2: Deactivate old entry and link forward.
    res = db.execute(
        text(
            """
            UPDATE public.collection_entries
            SET is_active = false,
                superseded_by_id = :new_id
            WHERE id = :old_id AND is_active = true
            """
        ),
        {"new_id": new_entry.id, "old_id": old_entry.id},
    )
    if res.rowcount != 1:
        db.rollback()
        raise conflict("ENTRY_ALREADY_SUPERSEDED", "Entry was corrected concurrently. Refresh and retry.")

    # Step 3: Activate replacement entry.
    db.execute(
        text("UPDATE public.collection_entries SET is_active = true WHERE id = :new_id"),
        {"new_id": new_entry.id},
    )
    db.refresh(old_entry)
    db.refresh(new_entry)

    record_event(
        db,
        entity_type="COLLECTION_ENTRY",
        entity_id=new_entry.id,
        action="COLLECTION_CORRECTED",
        actor_user_id=actor.id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
        old_values={
            "id": old_entry.id,
            "loan_id": loan.id,
            "collection_date": old_entry.collection_date,
            "status": old_entry.status,
            "amount": old_entry.amount,
        },
        new_values={
            "id": new_entry.id,
            "loan_id": loan.id,
            "collection_date": new_entry.collection_date,
            "status": new_entry.status,
            "amount": new_entry.amount,
            "supersedes_entry_id": old_entry.id,
        },
        reason=payload.reason,
    )

    resp = CorrectCollectionResponse(
        entry=_entry_to_dto(new_entry, actor.display_name),
        superseded_entry=_entry_to_dto(old_entry, old_creator_name),
        loan_summary=_loan_summary_dto(loan, projected_total),
    )
    body = resp.model_dump(mode="json")
    complete_idempotency_key(
        db,
        record_id=claim.record_id,
        status_code=200,
        response_body=body,
        resource_type="COLLECTION_ENTRY",
        resource_id=new_entry.id,
    )
    db.commit()
    return body, 200, False
