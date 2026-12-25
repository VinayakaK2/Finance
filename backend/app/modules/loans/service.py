from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.clock import format_utc_iso, now_utc, today_ist
from app.core.errors import conflict, not_found, unprocessable
from app.core.unicode_norm import normalize_search_query
from app.modules.audit.service import record_event
from app.modules.auth.models import User
from app.modules.calculations.engine import (
    ZERO,
    CalculationError,
    compute_loan_balance,
    compute_loan_terms,
)
from app.modules.closures.schemas import CompletionAdjustmentDTO
from app.modules.collections.schemas import CollectionEntryDTO, PaginatedCollectionEntriesResponse
from app.modules.idempotency.service import claim_idempotency_key, complete_idempotency_key
from app.modules.loans.models import Loan, LoanStatusHistory
from app.modules.loans.schemas import (
    CreateLoanRequest,
    LoanDetailDTO,
    LoanListItemDTO,
    LoanStatusHistoryDTO,
    PaginatedLoansResponse,
    SiblingLoanDTO,
    UpdateLoanMetadataRequest,
)
from app.modules.persons.schemas import PersonRefDTO
from app.modules.persons.service import create_person_in_tx
from app.modules.settings.service import get_business_settings

_SORT_COLUMNS = {
    "loan_date": "l.loan_date",
    "remaining": "remaining_calc",
    "loan_amount": "l.loan_amount",
    "recorded_collected": "recorded_collected_calc",
    "borrower_name": "p.name_kn",
    "id": "l.id",
}


def _row_to_loan_list_item(r: Any) -> LoanListItemDTO:
    status_val = str(r["status"])
    bal = compute_loan_balance(
        repayment_target=Decimal(r["repayment_target"]),
        recorded_collected=Decimal(r["recorded_collected"]),
        completion_adjustment=Decimal(r["completion_adjustment"]),
        status=status_val,
    )
    last_coll = r["last_collection_date"]
    return LoanListItemDTO(
        id=int(r["id"]),
        loan_code=str(r["loan_code"]),
        person=PersonRefDTO(
            id=int(r["person_id"]),
            name_kn=str(r["name_kn"]),
            extra_name=r["extra_name"],
            search_alias=r["search_alias"],
        ),
        loan_date=r["loan_date"].isoformat(),
        loan_amount=Decimal(r["loan_amount"]),
        deduction_pct=Decimal(r["deduction_pct"]),
        deduction_amount=Decimal(r["deduction_amount"]),
        disbursed_amount=Decimal(r["disbursed_amount"]),
        repayment_target=bal.repayment_target,
        default_daily_amount=Decimal(r["default_daily_amount"]),
        expected_duration_days=r["expected_duration_days"],
        recorded_collected=bal.recorded_collected,
        completion_adjustment=bal.completion_adjustment,
        accounted_settled=bal.accounted_settled,
        remaining=bal.remaining,
        collection_pct=bal.collection_pct,
        status=status_val,  # type: ignore[arg-type]
        completed_at=format_utc_iso(r["completed_at"]),
        last_collection_date=last_coll.isoformat() if last_coll is not None else None,
        paid_entries_count=int(r["paid_entries_count"]),
        not_paid_entries_count=int(r["not_paid_entries_count"]),
        version=int(r["version"]),
        created_at=format_utc_iso(r["created_at"]) or "",
    )


def list_loans(
    db: Session,
    *,
    status: str = "ALL",
    q: str | None = None,
    person_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    sort_by: str = "loan_date",
    sort_dir: str = "desc",
    page: int = 1,
    page_size: int = 25,
) -> PaginatedLoansResponse:
    if date_from is not None and date_to is not None and date_from > date_to:
        raise unprocessable("VALIDATION_ERROR", "date_from cannot be after date_to.")

    status_norm = status.upper().strip()
    if status_norm not in ("ALL", "ACTIVE", "COMPLETED"):
        raise unprocessable("VALIDATION_ERROR", "status must be one of ALL, ACTIVE, COMPLETED.")
    if sort_by not in _SORT_COLUMNS:
        raise unprocessable(
            "VALIDATION_ERROR",
            f"sort_by must be one of {', '.join(sorted(_SORT_COLUMNS))}.",
        )
    sort_dir_norm = sort_dir.lower().strip()
    if sort_dir_norm not in ("asc", "desc"):
        raise unprocessable("VALIDATION_ERROR", "sort_dir must be asc or desc.")

    clauses: list[str] = []
    cte_clauses: list[str] = ["ce.is_active = true"]
    params: dict[str, Any] = {
        "limit": page_size,
        "offset": (page - 1) * page_size,
    }
    if status_norm in ("ACTIVE", "COMPLETED"):
        clauses.append("l.status = :status")
        cte_clauses.append("l2.status = :status")
        params["status"] = status_norm
    if person_id is not None:
        clauses.append("l.person_id = :person_id")
        cte_clauses.append("l2.person_id = :person_id")
        params["person_id"] = person_id
    if date_from is not None:
        clauses.append("l.loan_date >= :date_from")
        params["date_from"] = date_from
    if date_to is not None:
        clauses.append("l.loan_date <= :date_to")
        params["date_to"] = date_to

    norm_q = normalize_search_query(q)
    if norm_q:
        clauses.append("(strpos(p.search_text, :q) > 0 OR strpos(lower(l.loan_code), :q) > 0)")
        params["q"] = norm_q

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    cte_where = " AND ".join(cte_clauses)
    sort_col = _SORT_COLUMNS[sort_by]
    direction = "ASC" if sort_dir_norm == "asc" else "DESC"

    count_sql = text(
        f"""
        SELECT COUNT(*)::bigint
        FROM public.loans l
        JOIN public.persons p ON p.id = l.person_id
        {where_sql}
        """
    )
    total = int(db.execute(count_sql, params).scalar_one())

    data_sql = text(
        f"""
        WITH entry_totals AS (
            SELECT
                ce.loan_id,
                COALESCE(SUM(ce.amount) FILTER (WHERE ce.status = 'PAID'), 0.00)::numeric(14,2) AS recorded_collected,
                COUNT(*) FILTER (WHERE ce.status = 'PAID')::bigint AS paid_entries_count,
                COUNT(*) FILTER (WHERE ce.status = 'NOT_PAID')::bigint AS not_paid_entries_count,
                MAX(ce.collection_date) AS last_collection_date
            FROM public.collection_entries ce
            JOIN public.loans l2 ON l2.id = ce.loan_id
            WHERE {cte_where}
            GROUP BY ce.loan_id
        ),
        adj_totals AS (
            SELECT loan_id, adjustment_amount
            FROM public.completion_adjustments
            WHERE is_active = true
        )
        SELECT
            l.id,
            l.loan_code,
            l.person_id,
            p.name_kn,
            p.extra_name,
            p.search_alias,
            l.loan_date,
            l.loan_amount,
            l.deduction_pct,
            l.deduction_amount,
            l.disbursed_amount,
            l.repayment_target,
            l.default_daily_amount,
            l.expected_duration_days,
            l.status,
            l.completed_at,
            l.version,
            l.created_at,
            COALESCE(e.recorded_collected, 0.00)::numeric(14,2) AS recorded_collected,
            COALESCE(e.recorded_collected, 0.00)::numeric(14,2) AS recorded_collected_calc,
            CASE WHEN l.status = 'COMPLETED' THEN COALESCE(a.adjustment_amount, 0.00) ELSE 0.00 END::numeric(14,2) AS completion_adjustment,
            CASE WHEN l.status = 'COMPLETED' THEN 0.00
                 ELSE GREATEST(0.00, l.repayment_target - COALESCE(e.recorded_collected, 0.00))
            END::numeric(14,2) AS remaining_calc,
            COALESCE(e.paid_entries_count, 0)::bigint AS paid_entries_count,
            COALESCE(e.not_paid_entries_count, 0)::bigint AS not_paid_entries_count,
            e.last_collection_date
        FROM public.loans l
        JOIN public.persons p ON p.id = l.person_id
        LEFT JOIN entry_totals e ON e.loan_id = l.id
        LEFT JOIN adj_totals a ON a.loan_id = l.id
        {where_sql}
        ORDER BY {sort_col} {direction}, l.id DESC
        LIMIT :limit OFFSET :offset
        """
    )
    rows = db.execute(data_sql, params).mappings().all()
    items = [_row_to_loan_list_item(r) for r in rows]
    total_pages = max(1, (total + page_size - 1) // page_size) if total > 0 else 0
    return PaginatedLoansResponse(
        items=items,
        page=page,
        page_size=page_size,
        total=total,
        total_pages=total_pages,
    )


def get_loan_recorded_collected(db: Session, loan_id: int) -> Decimal:
    """Compute exact sum of active PAID collection entries for a single loan."""
    val = db.execute(
        text(
            """
            SELECT COALESCE(SUM(amount), 0.00)::numeric(14,2)
            FROM public.collection_entries
            WHERE loan_id = :loan_id AND is_active = true AND status = 'PAID'
            """
        ),
        {"loan_id": loan_id},
    ).scalar_one()
    return Decimal(val)


def get_loan_collections(
    db: Session,
    *,
    loan_id: int,
    include_superseded: bool = False,
    page: int = 1,
    page_size: int = 100,
) -> PaginatedCollectionEntriesResponse:
    exists = db.execute(text("SELECT 1 FROM public.loans WHERE id = :id"), {"id": loan_id}).first()
    if exists is None:
        raise not_found("Loan not found.")

    active_clause = "" if include_superseded else "AND ce.is_active = true"
    total = int(
        db.execute(
            text(
                f"SELECT COUNT(*)::bigint FROM public.collection_entries ce "
                f"WHERE ce.loan_id = :loan_id {active_clause}"
            ),
            {"loan_id": loan_id},
        ).scalar_one()
    )
    rows = db.execute(
        text(
            f"""
            SELECT
                ce.id, ce.loan_id, ce.collection_date, ce.status, ce.amount,
                ce.default_amount_snapshot, ce.entry_source, ce.is_backdated,
                ce.reason, ce.client_submission_id, ce.supersedes_entry_id,
                ce.superseded_by_id, ce.is_active, ce.created_by,
                u.display_name AS created_by_name, ce.created_at
            FROM public.collection_entries ce
            JOIN public.users u ON u.id = ce.created_by
            WHERE ce.loan_id = :loan_id {active_clause}
            ORDER BY ce.collection_date DESC, ce.id DESC
            LIMIT :limit OFFSET :offset
            """
        ),
        {"loan_id": loan_id, "limit": page_size, "offset": (page - 1) * page_size},
    ).mappings().all()

    items = [
        CollectionEntryDTO(
            id=int(r["id"]),
            loan_id=int(r["loan_id"]),
            collection_date=r["collection_date"].isoformat(),
            status=r["status"],
            amount=Decimal(r["amount"]),
            default_amount_snapshot=Decimal(r["default_amount_snapshot"]),
            is_custom_amount=(
                r["status"] == "PAID"
                and Decimal(r["amount"]) != Decimal(r["default_amount_snapshot"])
            ),
            entry_source=r["entry_source"],
            is_backdated=bool(r["is_backdated"]),
            reason=r["reason"],
            client_submission_id=str(r["client_submission_id"])
            if r["client_submission_id"]
            else None,
            supersedes_entry_id=int(r["supersedes_entry_id"])
            if r["supersedes_entry_id"] is not None
            else None,
            superseded_by_id=int(r["superseded_by_id"])
            if r["superseded_by_id"] is not None
            else None,
            is_active=bool(r["is_active"]),
            created_by=int(r["created_by"]),
            created_by_name=str(r["created_by_name"]),
            created_at=format_utc_iso(r["created_at"]) or "",
        )
        for r in rows
    ]
    total_pages = max(1, (total + page_size - 1) // page_size) if total > 0 else 0
    return PaginatedCollectionEntriesResponse(
        items=items,
        page=page,
        page_size=page_size,
        total=total,
        total_pages=total_pages,
    )


def get_loan_detail(
    db: Session,
    *,
    loan_id: int,
    include_superseded: bool = False,
) -> LoanDetailDTO:
    row = db.execute(
        text(
            """
            WITH entry_totals AS (
                SELECT
                    loan_id,
                    COALESCE(SUM(amount) FILTER (WHERE status = 'PAID'), 0.00)::numeric(14,2) AS recorded_collected,
                    COUNT(*) FILTER (WHERE status = 'PAID')::bigint AS paid_entries_count,
                    COUNT(*) FILTER (WHERE status = 'NOT_PAID')::bigint AS not_paid_entries_count,
                    MAX(collection_date) AS last_collection_date
                FROM public.collection_entries
                WHERE is_active = true AND loan_id = :loan_id
                GROUP BY loan_id
            ),
            adj_totals AS (
                SELECT loan_id, adjustment_amount
                FROM public.completion_adjustments
                WHERE is_active = true AND loan_id = :loan_id
            )
            SELECT
                l.id, l.loan_code, l.person_id, p.name_kn, p.extra_name, p.search_alias,
                l.loan_date, l.loan_amount, l.deduction_pct, l.deduction_amount,
                l.disbursed_amount, l.repayment_target, l.default_daily_amount,
                l.expected_duration_days, l.status, l.completed_at, l.completed_by,
                l.notes, l.version, l.created_by, l.updated_by, l.created_at, l.updated_at,
                cu.display_name AS created_by_name,
                compu.display_name AS completed_by_name,
                COALESCE(e.recorded_collected, 0.00)::numeric(14,2) AS recorded_collected,
                CASE WHEN l.status = 'COMPLETED' THEN COALESCE(a.adjustment_amount, 0.00) ELSE 0.00 END::numeric(14,2) AS completion_adjustment,
                COALESCE(e.paid_entries_count, 0)::bigint AS paid_entries_count,
                COALESCE(e.not_paid_entries_count, 0)::bigint AS not_paid_entries_count,
                e.last_collection_date
            FROM public.loans l
            JOIN public.persons p ON p.id = l.person_id
            JOIN public.users cu ON cu.id = l.created_by
            LEFT JOIN public.users compu ON compu.id = l.completed_by
            LEFT JOIN entry_totals e ON e.loan_id = l.id
            LEFT JOIN adj_totals a ON a.loan_id = l.id
            WHERE l.id = :loan_id
            """
        ),
        {"loan_id": loan_id},
    ).mappings().one_or_none()
    if row is None:
        raise not_found("Loan not found.")

    base = _row_to_loan_list_item(row)

    # Completion adjustments history
    adj_rows = db.execute(
        text(
            """
            SELECT
                ca.*,
                cu.display_name AS confirmed_by_name,
                ru.display_name AS reversed_by_name
            FROM public.completion_adjustments ca
            JOIN public.users cu ON cu.id = ca.confirmed_by
            LEFT JOIN public.users ru ON ru.id = ca.reversed_by
            WHERE ca.loan_id = :loan_id
            ORDER BY ca.confirmed_at DESC, ca.id DESC
            """
        ),
        {"loan_id": loan_id},
    ).mappings().all()

    adj_history: list[CompletionAdjustmentDTO] = []
    active_adj: CompletionAdjustmentDTO | None = None
    for ar in adj_rows:
        dto = CompletionAdjustmentDTO(
            id=int(ar["id"]),
            loan_id=int(ar["loan_id"]),
            closure_date=ar["closure_date"].isoformat(),
            repayment_target_snapshot=Decimal(ar["repayment_target_snapshot"]),
            recorded_collected_snapshot=Decimal(ar["recorded_collected_snapshot"]),
            adjustment_amount=Decimal(ar["adjustment_amount"]),
            accounted_settled=Decimal(ar["recorded_collected_snapshot"])
            + Decimal(ar["adjustment_amount"]),
            reason=str(ar["reason"]),
            is_active=bool(ar["is_active"]),
            confirmed_by=int(ar["confirmed_by"]),
            confirmed_by_name=str(ar["confirmed_by_name"]),
            confirmed_at=format_utc_iso(ar["confirmed_at"]) or "",
            reversed_by=int(ar["reversed_by"]) if ar["reversed_by"] is not None else None,
            reversed_by_name=ar["reversed_by_name"],
            reversed_at=format_utc_iso(ar["reversed_at"]),
            reversal_reason=ar["reversal_reason"],
        )
        adj_history.append(dto)
        if dto.is_active:
            active_adj = dto

    # Sibling loans for same borrower
    sib_rows = db.execute(
        text(
            """
            WITH entry_totals AS (
                SELECT ce.loan_id, COALESCE(SUM(ce.amount), 0.00)::numeric(14,2) AS recorded_collected
                FROM public.collection_entries ce
                JOIN public.loans l2 ON l2.id = ce.loan_id
                WHERE ce.is_active = true AND ce.status = 'PAID' AND l2.person_id = :person_id
                GROUP BY ce.loan_id
            )
            SELECT
                l.id, l.loan_code, l.loan_date, l.loan_amount, l.repayment_target, l.status,
                COALESCE(e.recorded_collected, 0.00)::numeric(14,2) AS recorded_collected
            FROM public.loans l
            LEFT JOIN entry_totals e ON e.loan_id = l.id
            WHERE l.person_id = :person_id AND l.id <> :loan_id
            ORDER BY l.loan_date DESC, l.id DESC
            """
        ),
        {"person_id": int(row["person_id"]), "loan_id": loan_id},
    ).mappings().all()
    siblings = [
        SiblingLoanDTO(
            id=int(sr["id"]),
            loan_code=str(sr["loan_code"]),
            loan_date=sr["loan_date"].isoformat(),
            loan_amount=Decimal(sr["loan_amount"]),
            recorded_collected=Decimal(sr["recorded_collected"]),
            remaining=ZERO
            if sr["status"] == "COMPLETED"
            else max(ZERO, Decimal(sr["repayment_target"]) - Decimal(sr["recorded_collected"])),
            status=sr["status"],
        )
        for sr in sib_rows
    ]

    entries_page = get_loan_collections(
        db,
        loan_id=loan_id,
        include_superseded=include_superseded,
        page=1,
        page_size=200,
    )

    hist_rows = db.execute(
        text(
            """
            SELECT h.*, u.display_name AS changed_by_name
            FROM public.loan_status_history h
            JOIN public.users u ON u.id = h.changed_by
            WHERE h.loan_id = :loan_id
            ORDER BY h.changed_at DESC, h.id DESC
            """
        ),
        {"loan_id": loan_id},
    ).mappings().all()
    status_history = [
        LoanStatusHistoryDTO(
            id=int(hr["id"]),
            loan_id=int(hr["loan_id"]),
            from_status=hr["from_status"],
            to_status=str(hr["to_status"]),
            reason=hr["reason"],
            metadata=hr["metadata"] or {},
            changed_by=int(hr["changed_by"]),
            changed_by_name=str(hr["changed_by_name"]),
            changed_at=format_utc_iso(hr["changed_at"]) or "",
        )
        for hr in hist_rows
    ]

    return LoanDetailDTO(
        **base.model_dump(),
        notes=row["notes"],
        completed_by=int(row["completed_by"]) if row["completed_by"] is not None else None,
        completed_by_name=row["completed_by_name"],
        created_by=int(row["created_by"]),
        created_by_name=str(row["created_by_name"]),
        updated_by=int(row["updated_by"]),
        updated_at=format_utc_iso(row["updated_at"]) or "",
        business_date=today_ist().isoformat(),
        active_completion_adjustment=active_adj,
        completion_adjustments_history=adj_history,
        sibling_loans=siblings,
        collection_entries=entries_page.items,
        collection_entries_total=entries_page.total,
        status_history=status_history,
    )


def create_loan(
    db: Session,
    *,
    payload: CreateLoanRequest,
    actor: User,
    idempotency_key: str | None,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> tuple[dict[str, Any], int, bool]:
    """Create a loan (and optional inline borrower) atomically in one transaction."""
    claim = claim_idempotency_key(
        db,
        user_id=actor.id,
        raw_key=idempotency_key,
        method="POST",
        endpoint="/api/v1/loans",
        payload=payload.model_dump(mode="json"),
    )
    if claim.is_replay:
        return claim.response_body or {}, claim.response_status_code or 201, True

    today = today_ist()
    loan_date = payload.loan_date or today
    if loan_date > today:
        raise unprocessable(
            "INVALID_LOAN_DATE",
            f"Loan date cannot be in the future (today IST is {today.isoformat()}).",
            details={"loan_date": loan_date.isoformat(), "today_ist": today.isoformat()},
        )

    settings = get_business_settings(db)
    try:
        terms = compute_loan_terms(
            payload.loan_amount,
            default_deduction_pct=settings.default_deduction_pct,
            default_daily_pct=settings.default_daily_pct,
            deduction_pct=payload.deduction_pct,
            deduction_amount=payload.deduction_amount,
            default_daily_amount_override=payload.default_daily_amount,
            rounding_mode=settings.rounding_mode,
            installment_rounding_step=settings.installment_rounding_step,
        )
    except CalculationError as exc:
        raise unprocessable("VALIDATION_ERROR", exc.message, details={"code": exc.code}) from exc

    if payload.person_id is not None:
        exists = db.execute(
            text("SELECT id FROM public.persons WHERE id = :id FOR SHARE"),
            {"id": payload.person_id},
        ).scalar_one_or_none()
        if exists is None:
            raise not_found("Selected borrower was not found.")
        target_person_id = int(exists)
    else:
        assert payload.new_person is not None
        person = create_person_in_tx(
            db,
            data=payload.new_person,
            actor_user_id=actor.id,
            request_id=request_id,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        target_person_id = person.id

    loan = Loan(
        person_id=target_person_id,
        loan_date=loan_date,
        loan_amount=terms.loan_amount,
        deduction_pct=terms.deduction_pct,
        deduction_amount=terms.deduction_amount,
        disbursed_amount=terms.disbursed_amount,
        repayment_target=terms.repayment_target,
        default_daily_amount=terms.default_daily_amount,
        expected_duration_days=payload.expected_duration_days,
        status="ACTIVE",
        notes=payload.notes,
        version=1,
        created_by=actor.id,
        updated_by=actor.id,
    )
    db.add(loan)
    db.flush()
    db.refresh(loan)

    db.add(
        LoanStatusHistory(
            loan_id=loan.id,
            from_status=None,
            to_status="ACTIVE",
            reason="Loan created",
            metadata_={
                "loan_amount": f"{terms.loan_amount:.2f}",
                "deduction_amount": f"{terms.deduction_amount:.2f}",
                "disbursed_amount": f"{terms.disbursed_amount:.2f}",
            },
            changed_by=actor.id,
        )
    )
    record_event(
        db,
        entity_type="LOAN",
        entity_id=loan.id,
        action="LOAN_CREATED",
        actor_user_id=actor.id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
        new_values={
            "loan_code": loan.loan_code,
            "person_id": loan.person_id,
            "loan_date": loan.loan_date,
            "loan_amount": loan.loan_amount,
            "deduction_pct": loan.deduction_pct,
            "deduction_amount": loan.deduction_amount,
            "disbursed_amount": loan.disbursed_amount,
            "repayment_target": loan.repayment_target,
            "default_daily_amount": loan.default_daily_amount,
            "expected_duration_days": loan.expected_duration_days,
        },
    )

    detail = get_loan_detail(db, loan_id=loan.id, include_superseded=False)
    body = detail.model_dump(mode="json")
    complete_idempotency_key(
        db,
        record_id=claim.record_id,
        status_code=201,
        response_body=body,
        resource_type="LOAN",
        resource_id=loan.id,
    )
    db.commit()
    return body, 201, False


def update_loan_metadata(
    db: Session,
    *,
    loan_id: int,
    payload: UpdateLoanMetadataRequest,
    actor: User,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> LoanDetailDTO:
    loan = db.execute(select(Loan).where(Loan.id == loan_id).with_for_update()).scalar_one_or_none()
    if loan is None:
        raise not_found("Loan not found.")
    if loan.version != payload.expected_version:
        raise conflict(
            "VERSION_CONFLICT",
            "Loan was updated by someone else. Refresh and try again.",
            details={"expected_version": payload.expected_version, "current_version": loan.version},
        )

    old_values = {
        "notes": loan.notes,
        "expected_duration_days": loan.expected_duration_days,
        "version": loan.version,
    }
    fields = payload.model_fields_set
    if "notes" in fields:
        loan.notes = payload.notes
    if "expected_duration_days" in fields:
        loan.expected_duration_days = payload.expected_duration_days
    loan.version += 1
    loan.updated_by = actor.id
    loan.updated_at = now_utc()
    db.flush()

    record_event(
        db,
        entity_type="LOAN",
        entity_id=loan.id,
        action="LOAN_UPDATED",
        actor_user_id=actor.id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
        old_values=old_values,
        new_values={
            "notes": loan.notes,
            "expected_duration_days": loan.expected_duration_days,
            "version": loan.version,
        },
    )
    db.commit()
    return get_loan_detail(db, loan_id=loan.id, include_superseded=False)
