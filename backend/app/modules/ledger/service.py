from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.clock import format_utc_iso
from app.core.errors import unprocessable
from app.core.unicode_norm import normalize_search_query
from app.modules.ledger.schemas import LedgerRowDTO, LedgerSummaryDTO, PaginatedLedgerResponse
from app.modules.persons.schemas import PersonRefDTO

_VALID_EVENT_TYPES = frozenset(
    {
        "ALL",
        "PAID",
        "NOT_PAID",
        "BACKDATED",
        "CORRECTION",
        "COMPLETION_ADJUSTMENT",
        "LOAN_CREATED",
        "LOAN_COMPLETED",
        "LOAN_REOPENED",
    }
)


def get_unified_ledger(
    db: Session,
    *,
    date_from: date | None = None,
    date_to: date | None = None,
    event_type: str = "ALL",
    loan_id: int | None = None,
    person_id: int | None = None,
    q: str | None = None,
    include_superseded: bool = False,
    page: int = 1,
    page_size: int = 25,
) -> PaginatedLedgerResponse:
    if date_from is not None and date_to is not None and date_from > date_to:
        raise unprocessable("VALIDATION_ERROR", "date_from cannot be after date_to.")

    et = event_type.upper().strip()
    if et not in _VALID_EVENT_TYPES:
        raise unprocessable(
            "VALIDATION_ERROR",
            f"event_type must be one of {', '.join(sorted(_VALID_EVENT_TYPES))}.",
        )

    params: dict[str, Any] = {
        "limit": page_size,
        "offset": (page - 1) * page_size,
    }
    ce_clauses: list[str] = []
    ca_clauses: list[str] = []
    h_clauses: list[str] = []
    outer_clauses: list[str] = []

    if date_from is not None:
        ce_clauses.append("ce.collection_date >= :date_from")
        ca_clauses.append("ca.closure_date >= :date_from")
        h_clauses.append("(h.changed_at AT TIME ZONE 'Asia/Kolkata')::date >= :date_from")
        params["date_from"] = date_from
    if date_to is not None:
        ce_clauses.append("ce.collection_date <= :date_to")
        ca_clauses.append("ca.closure_date <= :date_to")
        h_clauses.append("(h.changed_at AT TIME ZONE 'Asia/Kolkata')::date <= :date_to")
        params["date_to"] = date_to
    if loan_id is not None:
        ce_clauses.append("ce.loan_id = :loan_id")
        ca_clauses.append("ca.loan_id = :loan_id")
        h_clauses.append("h.loan_id = :loan_id")
        params["loan_id"] = loan_id
    if person_id is not None:
        ce_clauses.append("l.person_id = :person_id")
        ca_clauses.append("l.person_id = :person_id")
        h_clauses.append("l.person_id = :person_id")
        params["person_id"] = person_id

    norm_q = normalize_search_query(q)
    if norm_q:
        outer_clauses.append("(strpos(u.search_text, :q) > 0 OR strpos(lower(u.loan_code), :q) > 0)")
        params["q"] = norm_q

    if not include_superseded:
        ce_clauses.append("ce.is_active = true")
        ca_clauses.append("ca.is_active = true")

    if et == "PAID":
        outer_clauses.append("u.kind = 'ENTRY' AND u.status = 'PAID'")
    elif et == "NOT_PAID":
        outer_clauses.append("u.kind = 'ENTRY' AND u.status = 'NOT_PAID'")
    elif et == "BACKDATED":
        outer_clauses.append("u.kind = 'ENTRY' AND u.is_backdated = true")
    elif et == "CORRECTION":
        outer_clauses.append("u.kind = 'ENTRY' AND u.entry_source = 'CORRECTION'")
    elif et == "COMPLETION_ADJUSTMENT":
        outer_clauses.append("u.kind = 'ADJUSTMENT'")
    elif et in ("LOAN_CREATED", "LOAN_COMPLETED", "LOAN_REOPENED"):
        outer_clauses.append("u.event_type = :et")
        params["et"] = et

    ce_where = f"WHERE {' AND '.join(ce_clauses)}" if ce_clauses else ""
    ca_where = f"WHERE {' AND '.join(ca_clauses)}" if ca_clauses else ""
    h_where = f"WHERE {' AND '.join(h_clauses)}" if h_clauses else ""
    where_sql = f"WHERE {' AND '.join(outer_clauses)}" if outer_clauses else ""

    base_cte = f"""
        WITH unified AS (
            SELECT
                'entry:' || ce.id::text AS row_key,
                'ENTRY'::text AS kind,
                CASE
                    WHEN ce.entry_source = 'CORRECTION' THEN 'CORRECTION'
                    WHEN ce.is_backdated THEN 'BACKDATED'
                    ELSE ce.status
                END AS event_type,
                ce.collection_date AS business_date,
                ce.created_at AS occurred_at,
                ce.loan_id,
                l.loan_code,
                l.person_id,
                p.name_kn,
                p.extra_name,
                p.search_alias,
                p.search_text,
                ce.amount::numeric(14,2) AS amount,
                ce.status AS status,
                ce.entry_source AS entry_source,
                ce.is_backdated AS is_backdated,
                ce.is_active AS is_active,
                (ce.superseded_by_id IS NOT NULL) AS is_superseded,
                ce.id AS entity_id,
                usr.display_name AS actor_name,
                ce.reason AS reason
            FROM public.collection_entries ce
            JOIN public.loans l ON l.id = ce.loan_id
            JOIN public.persons p ON p.id = l.person_id
            JOIN public.users usr ON usr.id = ce.created_by
            {ce_where}

            UNION ALL

            SELECT
                'adjustment:' || ca.id::text AS row_key,
                'ADJUSTMENT'::text AS kind,
                'COMPLETION_ADJUSTMENT'::text AS event_type,
                ca.closure_date AS business_date,
                ca.confirmed_at AS occurred_at,
                ca.loan_id,
                l.loan_code,
                l.person_id,
                p.name_kn,
                p.extra_name,
                p.search_alias,
                p.search_text,
                ca.adjustment_amount::numeric(14,2) AS amount,
                'COMPLETED'::text AS status,
                NULL::text AS entry_source,
                false AS is_backdated,
                ca.is_active AS is_active,
                (NOT ca.is_active) AS is_superseded,
                ca.id AS entity_id,
                usr.display_name AS actor_name,
                ca.reason AS reason
            FROM public.completion_adjustments ca
            JOIN public.loans l ON l.id = ca.loan_id
            JOIN public.persons p ON p.id = l.person_id
            JOIN public.users usr ON usr.id = ca.confirmed_by
            {ca_where}

            UNION ALL

            SELECT
                'status:' || h.id::text AS row_key,
                'STATUS'::text AS kind,
                CASE
                    WHEN h.from_status IS NULL AND h.to_status = 'ACTIVE' THEN 'LOAN_CREATED'
                    WHEN h.to_status = 'COMPLETED' THEN 'LOAN_COMPLETED'
                    ELSE 'LOAN_REOPENED'
                END AS event_type,
                (h.changed_at AT TIME ZONE 'Asia/Kolkata')::date AS business_date,
                h.changed_at AS occurred_at,
                h.loan_id,
                l.loan_code,
                l.person_id,
                p.name_kn,
                p.extra_name,
                p.search_alias,
                p.search_text,
                CASE
                    WHEN h.from_status IS NULL THEN l.loan_amount
                    ELSE 0.00
                END::numeric(14,2) AS amount,
                h.to_status AS status,
                NULL::text AS entry_source,
                false AS is_backdated,
                true AS is_active,
                false AS is_superseded,
                h.id AS entity_id,
                usr.display_name AS actor_name,
                h.reason AS reason
            FROM public.loan_status_history h
            JOIN public.loans l ON l.id = h.loan_id
            JOIN public.persons p ON p.id = l.person_id
            JOIN public.users usr ON usr.id = h.changed_by
            {h_where}
        )
    """

    summary_sql = text(
        f"""
        {base_cte}
        SELECT
            COUNT(*)::bigint AS total,
            COALESCE(SUM(u.amount) FILTER (WHERE u.kind = 'ENTRY' AND u.is_active = true AND u.status = 'PAID'), 0.00)::numeric(14,2) AS recorded_cash_total,
            COALESCE(SUM(u.amount) FILTER (WHERE u.kind = 'ADJUSTMENT' AND u.is_active = true), 0.00)::numeric(14,2) AS completion_adjustment_total,
            COUNT(*) FILTER (WHERE u.kind = 'ENTRY' AND u.is_active = true AND u.status = 'PAID')::bigint AS paid_count,
            COUNT(*) FILTER (WHERE u.kind = 'ENTRY' AND u.is_active = true AND u.status = 'NOT_PAID')::bigint AS not_paid_count,
            COUNT(*) FILTER (WHERE u.kind = 'ADJUSTMENT' AND u.is_active = true)::bigint AS adjustment_count
        FROM unified u
        {where_sql}
        """
    )
    sr = db.execute(summary_sql, params).mappings().one()
    total = int(sr["total"])

    data_sql = text(
        f"""
        {base_cte}
        SELECT u.*
        FROM unified u
        {where_sql}
        ORDER BY u.business_date DESC, u.occurred_at DESC, u.row_key DESC
        LIMIT :limit OFFSET :offset
        """
    )
    rows = db.execute(data_sql, params).mappings().all()

    items = [
        LedgerRowDTO(
            row_key=str(r["row_key"]),
            event_type=str(r["event_type"]),
            business_date=r["business_date"].isoformat(),
            occurred_at=format_utc_iso(r["occurred_at"]) or "",
            loan_id=int(r["loan_id"]),
            loan_code=str(r["loan_code"]),
            person=PersonRefDTO(
                id=int(r["person_id"]),
                name_kn=str(r["name_kn"]),
                extra_name=r["extra_name"],
                search_alias=r["search_alias"],
            ),
            amount=Decimal(r["amount"]),
            status=r["status"],
            entry_source=r["entry_source"],
            is_backdated=bool(r["is_backdated"]),
            is_active=bool(r["is_active"]),
            is_superseded=bool(r["is_superseded"]),
            entity_id=int(r["entity_id"]),
            actor_name=str(r["actor_name"]),
            reason=r["reason"],
        )
        for r in rows
    ]
    total_pages = max(1, (total + page_size - 1) // page_size) if total > 0 else 0
    return PaginatedLedgerResponse(
        summary=LedgerSummaryDTO(
            recorded_cash_total=Decimal(sr["recorded_cash_total"]),
            completion_adjustment_total=Decimal(sr["completion_adjustment_total"]),
            paid_count=int(sr["paid_count"]),
            not_paid_count=int(sr["not_paid_count"]),
            adjustment_count=int(sr["adjustment_count"]),
        ),
        items=items,
        page=page,
        page_size=page_size,
        total=total,
        total_pages=total_pages,
    )
