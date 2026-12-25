from __future__ import annotations

from decimal import Decimal

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.clock import format_utc_iso, now_utc
from app.core.errors import conflict, not_found
from app.core.unicode_norm import normalize_search_query
from app.modules.audit.service import record_event
from app.modules.auth.models import User
from app.modules.persons.models import Person
from app.modules.persons.schemas import NewPersonInput, PersonSummaryDTO, UpdatePersonRequest


def create_person_in_tx(
    db: Session,
    *,
    data: NewPersonInput,
    actor_user_id: int,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> Person:
    """Create a person inside caller's active transaction (for atomic inline person+loan creation)."""
    person = Person(
        name_kn=data.name_kn,
        extra_name=data.extra_name,
        search_alias=data.search_alias,
        notes=data.notes,
        created_by=actor_user_id,
    )
    db.add(person)
    db.flush()
    record_event(
        db,
        entity_type="PERSON",
        entity_id=person.id,
        action="PERSON_CREATED",
        actor_user_id=actor_user_id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
        new_values={
            "name_kn": person.name_kn,
            "extra_name": person.extra_name,
            "search_alias": person.search_alias,
            "notes": person.notes,
        },
    )
    return person


def search_persons(db: Session, *, q: str | None = None, limit: int = 15) -> list[PersonSummaryDTO]:
    """Search persons using NFC-normalized strpos substring match (locale-independent Kannada safe)."""
    norm_q = normalize_search_query(q)
    params: dict[str, object] = {"limit": limit}
    where_clause = ""
    if norm_q:
        where_clause = "WHERE strpos(p.search_text, :q) > 0"
        params["q"] = norm_q

    sql = text(
        f"""
        WITH entry_totals AS (
            SELECT loan_id, SUM(amount) AS recorded_collected
            FROM public.collection_entries
            WHERE is_active = true AND status = 'PAID'
            GROUP BY loan_id
        ),
        loan_stats AS (
            SELECT
                l.person_id,
                COUNT(*)::bigint AS total_loans,
                COUNT(*) FILTER (WHERE l.status = 'ACTIVE')::bigint AS active_loan_count,
                COUNT(*) FILTER (WHERE l.status = 'COMPLETED')::bigint AS completed_loan_count,
                COALESCE(
                    SUM(
                        CASE WHEN l.status = 'ACTIVE'
                             THEN GREATEST(0.00, l.repayment_target - COALESCE(e.recorded_collected, 0.00))
                             ELSE 0.00
                        END
                    ),
                    0.00
                )::numeric(14,2) AS active_outstanding
            FROM public.loans l
            LEFT JOIN entry_totals e ON e.loan_id = l.id
            GROUP BY l.person_id
        )
        SELECT
            p.id,
            p.name_kn,
            p.extra_name,
            p.search_alias,
            p.notes,
            p.version,
            p.created_at,
            p.updated_at,
            COALESCE(ls.total_loans, 0)::bigint AS total_loans,
            COALESCE(ls.active_loan_count, 0)::bigint AS active_loan_count,
            COALESCE(ls.completed_loan_count, 0)::bigint AS completed_loan_count,
            COALESCE(ls.active_outstanding, 0.00)::numeric(14,2) AS active_outstanding
        FROM public.persons p
        LEFT JOIN loan_stats ls ON ls.person_id = p.id
        {where_clause}
        ORDER BY p.created_at DESC, p.id DESC
        LIMIT :limit
        """
    )
    rows = db.execute(sql, params).mappings().all()
    return [
        PersonSummaryDTO(
            id=int(r["id"]),
            name_kn=r["name_kn"],
            extra_name=r["extra_name"],
            search_alias=r["search_alias"],
            notes=r["notes"],
            version=int(r["version"]),
            active_loan_count=int(r["active_loan_count"]),
            completed_loan_count=int(r["completed_loan_count"]),
            total_loans=int(r["total_loans"]),
            active_outstanding=Decimal(r["active_outstanding"]),
            created_at=format_utc_iso(r["created_at"]) or "",
            updated_at=format_utc_iso(r["updated_at"]) or "",
        )
        for r in rows
    ]


def get_person_summary(db: Session, person_id: int) -> PersonSummaryDTO:
    sql = text(
        """
        WITH entry_totals AS (
            SELECT ce.loan_id, SUM(ce.amount) AS recorded_collected
            FROM public.collection_entries ce
            JOIN public.loans l2 ON l2.id = ce.loan_id
            WHERE ce.is_active = true AND ce.status = 'PAID' AND l2.person_id = :person_id
            GROUP BY ce.loan_id
        ),
        loan_stats AS (
            SELECT
                l.person_id,
                COUNT(*)::bigint AS total_loans,
                COUNT(*) FILTER (WHERE l.status = 'ACTIVE')::bigint AS active_loan_count,
                COUNT(*) FILTER (WHERE l.status = 'COMPLETED')::bigint AS completed_loan_count,
                COALESCE(
                    SUM(
                        CASE WHEN l.status = 'ACTIVE'
                             THEN GREATEST(0.00, l.repayment_target - COALESCE(e.recorded_collected, 0.00))
                             ELSE 0.00
                        END
                    ),
                    0.00
                )::numeric(14,2) AS active_outstanding
            FROM public.loans l
            LEFT JOIN entry_totals e ON e.loan_id = l.id
            WHERE l.person_id = :person_id
            GROUP BY l.person_id
        )
        SELECT
            p.id,
            p.name_kn,
            p.extra_name,
            p.search_alias,
            p.notes,
            p.version,
            p.created_at,
            p.updated_at,
            COALESCE(ls.total_loans, 0)::bigint AS total_loans,
            COALESCE(ls.active_loan_count, 0)::bigint AS active_loan_count,
            COALESCE(ls.completed_loan_count, 0)::bigint AS completed_loan_count,
            COALESCE(ls.active_outstanding, 0.00)::numeric(14,2) AS active_outstanding
        FROM public.persons p
        LEFT JOIN loan_stats ls ON ls.person_id = p.id
        WHERE p.id = :person_id
        """
    )
    row = db.execute(sql, {"person_id": person_id}).mappings().one_or_none()
    if row is None:
        raise not_found("Person not found.")
    return PersonSummaryDTO(
        id=int(row["id"]),
        name_kn=row["name_kn"],
        extra_name=row["extra_name"],
        search_alias=row["search_alias"],
        notes=row["notes"],
        version=int(row["version"]),
        active_loan_count=int(row["active_loan_count"]),
        completed_loan_count=int(row["completed_loan_count"]),
        total_loans=int(row["total_loans"]),
        active_outstanding=Decimal(row["active_outstanding"]),
        created_at=format_utc_iso(row["created_at"]) or "",
        updated_at=format_utc_iso(row["updated_at"]) or "",
    )


def update_person_metadata(
    db: Session,
    *,
    person_id: int,
    payload: UpdatePersonRequest,
    actor: User,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> PersonSummaryDTO:
    person = db.execute(
        text("SELECT id FROM public.persons WHERE id = :id FOR UPDATE"),
        {"id": person_id},
    ).scalar_one_or_none()
    if person is None:
        raise not_found("Person not found.")

    entity = db.get(Person, person_id)
    assert entity is not None
    if entity.version != payload.expected_version:
        raise conflict(
            "VERSION_CONFLICT",
            "Borrower details were updated by someone else. Refresh and try again.",
            details={"expected_version": payload.expected_version, "current_version": entity.version},
        )

    old_values = {
        "name_kn": entity.name_kn,
        "extra_name": entity.extra_name,
        "search_alias": entity.search_alias,
        "notes": entity.notes,
        "version": entity.version,
    }
    fields = payload.model_fields_set
    if "name_kn" in fields and payload.name_kn is not None:
        entity.name_kn = payload.name_kn
    if "extra_name" in fields:
        entity.extra_name = payload.extra_name
    if "search_alias" in fields:
        entity.search_alias = payload.search_alias
    if "notes" in fields:
        entity.notes = payload.notes

    entity.version += 1
    entity.updated_at = now_utc()
    db.flush()
    new_values = {
        "name_kn": entity.name_kn,
        "extra_name": entity.extra_name,
        "search_alias": entity.search_alias,
        "notes": entity.notes,
        "version": entity.version,
    }
    record_event(
        db,
        entity_type="PERSON",
        entity_id=entity.id,
        action="PERSON_UPDATED",
        actor_user_id=actor.id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
        old_values=old_values,
        new_values=new_values,
    )
    db.commit()
    return get_person_summary(db, person_id)
