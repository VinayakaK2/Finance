from __future__ import annotations

from collections.abc import Iterable
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.clock import format_utc_iso, now_utc, today_ist
from app.core.csv_sanitize import iter_csv_chunks
from app.core.errors import not_found, unprocessable
from app.core.money import format_decimal
from app.core.unicode_norm import normalize_search_query
from app.modules.calculations.engine import (
    ZERO,
    compute_loan_balance,
    compute_percentage,
)
from app.modules.reports.schemas import DashboardSummaryDTO, ReportResponseDTO

CSV_EXPORT_LIMIT = 100_000

VALID_REPORT_TYPES = frozenset(
    {
        "daily-collection",
        "monthly-collection",
        "active-outstanding",
        "completed-loans",
        "not-paid-history",
        "loan-wise",
        "reconciliation",
    }
)


def get_dashboard_summary(db: Session) -> DashboardSummaryDTO:
    """Single CTE PostgreSQL query avoiding join fan-out and N+1.

    Explicitly excludes Today's Collection per confirmed business rules.
    """
    sql = text(
        """
        WITH entry_totals AS (
            SELECT
                loan_id,
                SUM(amount) AS recorded_collected
            FROM public.collection_entries
            WHERE is_active = true AND status = 'PAID'
            GROUP BY loan_id
        ),
        adj_totals AS (
            SELECT
                loan_id,
                adjustment_amount
            FROM public.completion_adjustments
            WHERE is_active = true
        )
        SELECT
            COUNT(*)::bigint AS total_loans,
            COUNT(*) FILTER (WHERE l.status = 'ACTIVE')::bigint AS active_loan_count,
            COUNT(*) FILTER (WHERE l.status = 'COMPLETED')::bigint AS completed_loan_count,
            (SELECT COUNT(*)::bigint FROM public.persons) AS total_persons,
            COALESCE(SUM(l.loan_amount), 0.00)::numeric(14,2) AS total_loan_amount,
            COALESCE(SUM(l.disbursed_amount), 0.00)::numeric(14,2) AS total_disbursed,
            COALESCE(SUM(l.repayment_target), 0.00)::numeric(14,2) AS total_repayment_target,
            COALESCE(SUM(COALESCE(e.recorded_collected, 0.00)), 0.00)::numeric(14,2) AS total_recorded_collections,
            COALESCE(SUM(CASE WHEN l.status = 'COMPLETED' THEN COALESCE(a.adjustment_amount, 0.00) ELSE 0.00 END), 0.00)::numeric(14,2) AS total_completion_adjustments,
            COALESCE(SUM(CASE WHEN l.status = 'ACTIVE' THEN GREATEST(0.00, l.repayment_target - COALESCE(e.recorded_collected, 0.00)) ELSE 0.00 END), 0.00)::numeric(14,2) AS active_outstanding
        FROM public.loans l
        LEFT JOIN entry_totals e ON e.loan_id = l.id
        LEFT JOIN adj_totals a ON a.loan_id = l.id
        """
    )
    r = db.execute(sql).mappings().one()
    target = Decimal(r["total_repayment_target"])
    recorded = Decimal(r["total_recorded_collections"])
    adjustments = Decimal(r["total_completion_adjustments"])
    accounted = recorded + adjustments
    outstanding = Decimal(r["active_outstanding"])

    return DashboardSummaryDTO(
        business_date=today_ist().isoformat(),
        total_loans=int(r["total_loans"]),
        active_loan_count=int(r["active_loan_count"]),
        completed_loan_count=int(r["completed_loan_count"]),
        total_persons=int(r["total_persons"]),
        total_loan_amount=Decimal(r["total_loan_amount"]),
        total_disbursed=Decimal(r["total_disbursed"]),
        total_repayment_target=target,
        total_recorded_collections=recorded,
        total_completion_adjustments=adjustments,
        total_accounted_settled=accounted,
        active_outstanding=outstanding,
        recorded_collection_pct=compute_percentage(recorded, target),
        overall_collection_pct=compute_percentage(accounted, target),
    )


def _paginate_list(
    rows: list[dict[str, Any]], page: int, page_size: int
) -> tuple[list[dict[str, Any]], int, int]:
    total = len(rows)
    total_pages = max(1, (total + page_size - 1) // page_size) if total > 0 else 0
    start = (page - 1) * page_size
    return rows[start : start + page_size], total, total_pages


def _run_daily_collection_report(
    db: Session,
    *,
    date_from: date | None,
    date_to: date | None,
    q: str | None,
) -> tuple[list[dict[str, Any]], dict[str, Any], list[str], set[int]]:
    clauses = ["ce.is_active = true"]
    params: dict[str, Any] = {}
    if date_from is not None:
        clauses.append("ce.collection_date >= :date_from")
        params["date_from"] = date_from
    if date_to is not None:
        clauses.append("ce.collection_date <= :date_to")
        params["date_to"] = date_to
    norm_q = normalize_search_query(q)
    if norm_q:
        clauses.append("(strpos(p.search_text, :q) > 0 OR strpos(lower(l.loan_code), :q) > 0)")
        params["q"] = norm_q

    sql = text(
        f"""
        SELECT
            ce.collection_date,
            COUNT(*) FILTER (WHERE ce.status = 'PAID')::bigint AS paid_count,
            COUNT(*) FILTER (WHERE ce.status = 'NOT_PAID')::bigint AS not_paid_count,
            COUNT(*) FILTER (WHERE ce.status = 'PAID' AND ce.amount <> ce.default_amount_snapshot)::bigint AS custom_count,
            COUNT(*) FILTER (WHERE ce.is_backdated = true)::bigint AS backdated_count,
            COALESCE(SUM(ce.amount) FILTER (WHERE ce.status = 'PAID'), 0.00)::numeric(14,2) AS recorded_cash_total
        FROM public.collection_entries ce
        JOIN public.loans l ON l.id = ce.loan_id
        JOIN public.persons p ON p.id = l.person_id
        WHERE {' AND '.join(clauses)}
        GROUP BY ce.collection_date
        ORDER BY ce.collection_date DESC
        """
    )
    raw = db.execute(sql, params).mappings().all()
    items: list[dict[str, Any]] = []
    tot_paid = 0
    tot_not_paid = 0
    tot_cash = ZERO
    for r in raw:
        paid_c = int(r["paid_count"])
        not_paid_c = int(r["not_paid_count"])
        cash = Decimal(r["recorded_cash_total"])
        tot_paid += paid_c
        tot_not_paid += not_paid_c
        tot_cash += cash
        items.append(
            {
                "collection_date": r["collection_date"].isoformat(),
                "paid_count": paid_c,
                "not_paid_count": not_paid_c,
                "custom_count": int(r["custom_count"]),
                "backdated_count": int(r["backdated_count"]),
                "recorded_cash_total": format_decimal(cash),
            }
        )
    totals = {
        "paid_count": tot_paid,
        "not_paid_count": tot_not_paid,
        "recorded_cash_total": format_decimal(tot_cash),
    }
    headers = [
        "collection_date",
        "paid_count",
        "not_paid_count",
        "custom_count",
        "backdated_count",
        "recorded_cash_total",
    ]
    return items, totals, headers, {1, 2, 3, 4, 5}


def _run_monthly_collection_report(
    db: Session,
    *,
    date_from: date | None,
    date_to: date | None,
    q: str | None,
) -> tuple[list[dict[str, Any]], dict[str, Any], list[str], set[int]]:
    ce_clauses = ["ce.is_active = true"]
    ca_clauses = ["ca.is_active = true"]
    params: dict[str, Any] = {}
    if date_from is not None:
        ce_clauses.append("ce.collection_date >= :date_from")
        ca_clauses.append("ca.closure_date >= :date_from")
        params["date_from"] = date_from
    if date_to is not None:
        ce_clauses.append("ce.collection_date <= :date_to")
        ca_clauses.append("ca.closure_date <= :date_to")
        params["date_to"] = date_to
    norm_q = normalize_search_query(q)
    if norm_q:
        ce_clauses.append("(strpos(p.search_text, :q) > 0 OR strpos(lower(l.loan_code), :q) > 0)")
        ca_clauses.append("(strpos(p.search_text, :q) > 0 OR strpos(lower(l.loan_code), :q) > 0)")
        params["q"] = norm_q

    sql = text(
        f"""
        WITH monthly_cash AS (
            SELECT
                to_char(ce.collection_date, 'YYYY-MM') AS month,
                COUNT(*) FILTER (WHERE ce.status = 'PAID')::bigint AS paid_count,
                COUNT(*) FILTER (WHERE ce.status = 'NOT_PAID')::bigint AS not_paid_count,
                COALESCE(SUM(ce.amount) FILTER (WHERE ce.status = 'PAID'), 0.00)::numeric(14,2) AS recorded_cash_total
            FROM public.collection_entries ce
            JOIN public.loans l ON l.id = ce.loan_id
            JOIN public.persons p ON p.id = l.person_id
            WHERE {' AND '.join(ce_clauses)}
            GROUP BY to_char(ce.collection_date, 'YYYY-MM')
        ),
        monthly_adj AS (
            SELECT
                to_char(ca.closure_date, 'YYYY-MM') AS month,
                COALESCE(SUM(ca.adjustment_amount), 0.00)::numeric(14,2) AS completion_adjustment_total
            FROM public.completion_adjustments ca
            JOIN public.loans l ON l.id = ca.loan_id
            JOIN public.persons p ON p.id = l.person_id
            WHERE {' AND '.join(ca_clauses)}
            GROUP BY to_char(ca.closure_date, 'YYYY-MM')
        )
        SELECT
            COALESCE(mc.month, ma.month) AS month,
            COALESCE(mc.paid_count, 0)::bigint AS paid_count,
            COALESCE(mc.not_paid_count, 0)::bigint AS not_paid_count,
            COALESCE(mc.recorded_cash_total, 0.00)::numeric(14,2) AS recorded_cash_total,
            COALESCE(ma.completion_adjustment_total, 0.00)::numeric(14,2) AS completion_adjustment_total
        FROM monthly_cash mc
        FULL OUTER JOIN monthly_adj ma ON ma.month = mc.month
        ORDER BY month DESC
        """
    )
    raw = db.execute(sql, params).mappings().all()
    items: list[dict[str, Any]] = []
    tot_cash = ZERO
    tot_adj = ZERO
    for r in raw:
        cash = Decimal(r["recorded_cash_total"])
        adj = Decimal(r["completion_adjustment_total"])
        acc = cash + adj
        tot_cash += cash
        tot_adj += adj
        items.append(
            {
                "month": str(r["month"]),
                "paid_count": int(r["paid_count"]),
                "not_paid_count": int(r["not_paid_count"]),
                "recorded_cash_total": format_decimal(cash),
                "completion_adjustment_total": format_decimal(adj),
                "accounted_total": format_decimal(acc),
            }
        )
    totals = {
        "recorded_cash_total": format_decimal(tot_cash),
        "completion_adjustment_total": format_decimal(tot_adj),
        "accounted_total": format_decimal(tot_cash + tot_adj),
    }
    headers = [
        "month",
        "paid_count",
        "not_paid_count",
        "recorded_cash_total",
        "completion_adjustment_total",
        "accounted_total",
    ]
    return items, totals, headers, {1, 2, 3, 4, 5}


def _run_active_outstanding_report(
    db: Session,
    *,
    date_from: date | None,
    date_to: date | None,
    q: str | None,
) -> tuple[list[dict[str, Any]], dict[str, Any], list[str], set[int]]:
    clauses = ["l.status = 'ACTIVE'"]
    params: dict[str, Any] = {}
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

    sql = text(
        f"""
        WITH entry_totals AS (
            SELECT
                loan_id,
                COALESCE(SUM(amount) FILTER (WHERE status = 'PAID'), 0.00)::numeric(14,2) AS recorded_collected,
                MAX(collection_date) AS last_collection_date
            FROM public.collection_entries
            WHERE is_active = true
            GROUP BY loan_id
        )
        SELECT
            l.id AS loan_id, l.loan_code, l.person_id, p.name_kn, p.extra_name,
            l.loan_date, l.loan_amount, l.disbursed_amount, l.repayment_target,
            l.default_daily_amount,
            COALESCE(e.recorded_collected, 0.00)::numeric(14,2) AS recorded_collected,
            e.last_collection_date
        FROM public.loans l
        JOIN public.persons p ON p.id = l.person_id
        LEFT JOIN entry_totals e ON e.loan_id = l.id
        WHERE {' AND '.join(clauses)}
        ORDER BY (l.repayment_target - COALESCE(e.recorded_collected, 0.00)) DESC, l.loan_date ASC, l.id ASC
        """
    )
    raw = db.execute(sql, params).mappings().all()
    items: list[dict[str, Any]] = []
    tot_target = ZERO
    tot_rec = ZERO
    tot_rem = ZERO
    for r in raw:
        bal = compute_loan_balance(
            Decimal(r["repayment_target"]),
            Decimal(r["recorded_collected"]),
            ZERO,
            "ACTIVE",
        )
        tot_target += bal.repayment_target
        tot_rec += bal.recorded_collected
        tot_rem += bal.remaining
        items.append(
            {
                "loan_id": int(r["loan_id"]),
                "loan_code": str(r["loan_code"]),
                "person_id": int(r["person_id"]),
                "name_kn": str(r["name_kn"]),
                "extra_name": r["extra_name"] or "",
                "loan_date": r["loan_date"].isoformat(),
                "loan_amount": format_decimal(Decimal(r["loan_amount"])),
                "disbursed_amount": format_decimal(Decimal(r["disbursed_amount"])),
                "repayment_target": format_decimal(bal.repayment_target),
                "default_daily_amount": format_decimal(Decimal(r["default_daily_amount"])),
                "recorded_collected": format_decimal(bal.recorded_collected),
                "remaining": format_decimal(bal.remaining),
                "collection_pct": format_decimal(bal.collection_pct),
                "last_collection_date": r["last_collection_date"].isoformat()
                if r["last_collection_date"]
                else "",
            }
        )
    totals = {
        "loan_count": len(items),
        "total_repayment_target": format_decimal(tot_target),
        "total_recorded_collected": format_decimal(tot_rec),
        "total_remaining": format_decimal(tot_rem),
    }
    headers = [
        "loan_id",
        "loan_code",
        "person_id",
        "name_kn",
        "extra_name",
        "loan_date",
        "loan_amount",
        "disbursed_amount",
        "repayment_target",
        "default_daily_amount",
        "recorded_collected",
        "remaining",
        "collection_pct",
        "last_collection_date",
    ]
    return items, totals, headers, {0, 2, 6, 7, 8, 9, 10, 11, 12}


def _run_completed_loans_report(
    db: Session,
    *,
    date_from: date | None,
    date_to: date | None,
    q: str | None,
) -> tuple[list[dict[str, Any]], dict[str, Any], list[str], set[int]]:
    clauses = ["l.status = 'COMPLETED'"]
    params: dict[str, Any] = {}
    if date_from is not None:
        clauses.append("COALESCE(ca.closure_date, (l.completed_at AT TIME ZONE 'Asia/Kolkata')::date) >= :date_from")
        params["date_from"] = date_from
    if date_to is not None:
        clauses.append("COALESCE(ca.closure_date, (l.completed_at AT TIME ZONE 'Asia/Kolkata')::date) <= :date_to")
        params["date_to"] = date_to
    norm_q = normalize_search_query(q)
    if norm_q:
        clauses.append("(strpos(p.search_text, :q) > 0 OR strpos(lower(l.loan_code), :q) > 0)")
        params["q"] = norm_q

    sql = text(
        f"""
        SELECT
            l.id AS loan_id, l.loan_code, l.person_id, p.name_kn, p.extra_name,
            l.loan_date,
            COALESCE(ca.closure_date, (l.completed_at AT TIME ZONE 'Asia/Kolkata')::date) AS closure_date,
            l.loan_amount, l.disbursed_amount,
            COALESCE(ca.repayment_target_snapshot, l.repayment_target) AS repayment_target,
            COALESCE(ca.recorded_collected_snapshot, 0.00) AS recorded_collected,
            COALESCE(ca.adjustment_amount, 0.00) AS completion_adjustment,
            COALESCE(ca.reason, '') AS reason,
            COALESCE(u.display_name, '') AS confirmed_by_name,
            COALESCE(ca.confirmed_at, l.completed_at) AS confirmed_at
        FROM public.loans l
        JOIN public.persons p ON p.id = l.person_id
        LEFT JOIN public.completion_adjustments ca ON ca.loan_id = l.id AND ca.is_active = true
        LEFT JOIN public.users u ON u.id = ca.confirmed_by
        WHERE {' AND '.join(clauses)}
        ORDER BY closure_date DESC, l.id DESC
        """
    )
    raw = db.execute(sql, params).mappings().all()
    items: list[dict[str, Any]] = []
    tot_target = ZERO
    tot_rec = ZERO
    tot_adj = ZERO
    for r in raw:
        t = Decimal(r["repayment_target"])
        rec = Decimal(r["recorded_collected"])
        adj = Decimal(r["completion_adjustment"])
        tot_target += t
        tot_rec += rec
        tot_adj += adj
        items.append(
            {
                "loan_id": int(r["loan_id"]),
                "loan_code": str(r["loan_code"]),
                "person_id": int(r["person_id"]),
                "name_kn": str(r["name_kn"]),
                "extra_name": r["extra_name"] or "",
                "loan_date": r["loan_date"].isoformat(),
                "closure_date": r["closure_date"].isoformat(),
                "loan_amount": format_decimal(Decimal(r["loan_amount"])),
                "disbursed_amount": format_decimal(Decimal(r["disbursed_amount"])),
                "repayment_target": format_decimal(t),
                "recorded_collected": format_decimal(rec),
                "completion_adjustment": format_decimal(adj),
                "accounted_settled": format_decimal(rec + adj),
                "reason": str(r["reason"]),
                "confirmed_by_name": str(r["confirmed_by_name"]),
                "confirmed_at": format_utc_iso(r["confirmed_at"]) or "",
            }
        )
    totals = {
        "loan_count": len(items),
        "total_repayment_target": format_decimal(tot_target),
        "total_recorded_collected": format_decimal(tot_rec),
        "total_completion_adjustments": format_decimal(tot_adj),
    }
    headers = [
        "loan_id",
        "loan_code",
        "person_id",
        "name_kn",
        "extra_name",
        "loan_date",
        "closure_date",
        "loan_amount",
        "disbursed_amount",
        "repayment_target",
        "recorded_collected",
        "completion_adjustment",
        "accounted_settled",
        "reason",
        "confirmed_by_name",
        "confirmed_at",
    ]
    return items, totals, headers, {0, 2, 7, 8, 9, 10, 11, 12}


def _run_not_paid_history_report(
    db: Session,
    *,
    date_from: date | None,
    date_to: date | None,
    loan_id: int | None,
    q: str | None,
) -> tuple[list[dict[str, Any]], dict[str, Any], list[str], set[int]]:
    clauses = ["ce.is_active = true", "ce.status = 'NOT_PAID'"]
    params: dict[str, Any] = {}
    if date_from is not None:
        clauses.append("ce.collection_date >= :date_from")
        params["date_from"] = date_from
    if date_to is not None:
        clauses.append("ce.collection_date <= :date_to")
        params["date_to"] = date_to
    if loan_id is not None:
        clauses.append("ce.loan_id = :loan_id")
        params["loan_id"] = loan_id
    norm_q = normalize_search_query(q)
    if norm_q:
        clauses.append("(strpos(p.search_text, :q) > 0 OR strpos(lower(l.loan_code), :q) > 0)")
        params["q"] = norm_q

    sql = text(
        f"""
        SELECT
            ce.id AS entry_id, ce.collection_date, ce.loan_id, l.loan_code,
            l.person_id, p.name_kn, p.extra_name, ce.default_amount_snapshot,
            ce.entry_source, ce.is_backdated, ce.reason,
            u.display_name AS created_by_name, ce.created_at
        FROM public.collection_entries ce
        JOIN public.loans l ON l.id = ce.loan_id
        JOIN public.persons p ON p.id = l.person_id
        JOIN public.users u ON u.id = ce.created_by
        WHERE {' AND '.join(clauses)}
        ORDER BY ce.collection_date DESC, ce.id DESC
        """
    )
    raw = db.execute(sql, params).mappings().all()
    items = [
        {
            "entry_id": int(r["entry_id"]),
            "collection_date": r["collection_date"].isoformat(),
            "loan_id": int(r["loan_id"]),
            "loan_code": str(r["loan_code"]),
            "person_id": int(r["person_id"]),
            "name_kn": str(r["name_kn"]),
            "extra_name": r["extra_name"] or "",
            "default_amount_snapshot": format_decimal(Decimal(r["default_amount_snapshot"])),
            "entry_source": str(r["entry_source"]),
            "is_backdated": bool(r["is_backdated"]),
            "reason": r["reason"] or "",
            "created_by_name": str(r["created_by_name"]),
            "created_at": format_utc_iso(r["created_at"]) or "",
        }
        for r in raw
    ]
    totals = {"not_paid_count": len(items)}
    headers = [
        "entry_id",
        "collection_date",
        "loan_id",
        "loan_code",
        "person_id",
        "name_kn",
        "extra_name",
        "default_amount_snapshot",
        "entry_source",
        "is_backdated",
        "reason",
        "created_by_name",
        "created_at",
    ]
    return items, totals, headers, {0, 2, 4, 7}


def _run_loan_wise_report(
    db: Session,
    *,
    status_filter: str,
    date_from: date | None,
    date_to: date | None,
    q: str | None,
) -> tuple[list[dict[str, Any]], dict[str, Any], list[str], set[int]]:
    clauses: list[str] = []
    params: dict[str, Any] = {}
    st = status_filter.upper().strip()
    if st in ("ACTIVE", "COMPLETED"):
        clauses.append("l.status = :status")
        params["status"] = st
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

    sql = text(
        f"""
        WITH entry_totals AS (
            SELECT
                loan_id,
                COALESCE(SUM(amount) FILTER (WHERE status = 'PAID'), 0.00)::numeric(14,2) AS recorded_collected,
                COUNT(*) FILTER (WHERE status = 'PAID')::bigint AS paid_entries_count,
                COUNT(*) FILTER (WHERE status = 'NOT_PAID')::bigint AS not_paid_entries_count
            FROM public.collection_entries
            WHERE is_active = true
            GROUP BY loan_id
        ),
        adj_totals AS (
            SELECT loan_id, adjustment_amount
            FROM public.completion_adjustments
            WHERE is_active = true
        )
        SELECT
            l.id AS loan_id, l.loan_code, l.person_id, p.name_kn, p.extra_name,
            l.loan_date, l.status, l.loan_amount, l.deduction_amount,
            l.disbursed_amount, l.repayment_target,
            COALESCE(e.recorded_collected, 0.00)::numeric(14,2) AS recorded_collected,
            CASE WHEN l.status = 'COMPLETED' THEN COALESCE(a.adjustment_amount, 0.00) ELSE 0.00 END::numeric(14,2) AS completion_adjustment,
            COALESCE(e.paid_entries_count, 0)::bigint AS paid_entries_count,
            COALESCE(e.not_paid_entries_count, 0)::bigint AS not_paid_entries_count
        FROM public.loans l
        JOIN public.persons p ON p.id = l.person_id
        LEFT JOIN entry_totals e ON e.loan_id = l.id
        LEFT JOIN adj_totals a ON a.loan_id = l.id
        {where_sql}
        ORDER BY l.loan_date DESC, l.id DESC
        """
    )
    raw = db.execute(sql, params).mappings().all()
    items: list[dict[str, Any]] = []
    tot_loan = ZERO
    tot_disb = ZERO
    tot_rec = ZERO
    tot_adj = ZERO
    tot_rem = ZERO
    for r in raw:
        bal = compute_loan_balance(
            Decimal(r["repayment_target"]),
            Decimal(r["recorded_collected"]),
            Decimal(r["completion_adjustment"]),
            str(r["status"]),
        )
        la = Decimal(r["loan_amount"])
        da = Decimal(r["disbursed_amount"])
        tot_loan += la
        tot_disb += da
        tot_rec += bal.recorded_collected
        tot_adj += bal.completion_adjustment
        tot_rem += bal.remaining
        items.append(
            {
                "loan_id": int(r["loan_id"]),
                "loan_code": str(r["loan_code"]),
                "person_id": int(r["person_id"]),
                "name_kn": str(r["name_kn"]),
                "extra_name": r["extra_name"] or "",
                "loan_date": r["loan_date"].isoformat(),
                "status": str(r["status"]),
                "loan_amount": format_decimal(la),
                "deduction_amount": format_decimal(Decimal(r["deduction_amount"])),
                "disbursed_amount": format_decimal(da),
                "repayment_target": format_decimal(bal.repayment_target),
                "recorded_collected": format_decimal(bal.recorded_collected),
                "completion_adjustment": format_decimal(bal.completion_adjustment),
                "accounted_settled": format_decimal(bal.accounted_settled),
                "remaining": format_decimal(bal.remaining),
                "collection_pct": format_decimal(bal.collection_pct),
                "paid_entries_count": int(r["paid_entries_count"]),
                "not_paid_entries_count": int(r["not_paid_entries_count"]),
            }
        )
    totals = {
        "loan_count": len(items),
        "total_loan_amount": format_decimal(tot_loan),
        "total_disbursed": format_decimal(tot_disb),
        "total_recorded_collected": format_decimal(tot_rec),
        "total_completion_adjustments": format_decimal(tot_adj),
        "total_remaining": format_decimal(tot_rem),
    }
    headers = [
        "loan_id",
        "loan_code",
        "person_id",
        "name_kn",
        "extra_name",
        "loan_date",
        "status",
        "loan_amount",
        "deduction_amount",
        "disbursed_amount",
        "repayment_target",
        "recorded_collected",
        "completion_adjustment",
        "accounted_settled",
        "remaining",
        "collection_pct",
        "paid_entries_count",
        "not_paid_entries_count",
    ]
    return items, totals, headers, {0, 2, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17}


def _run_reconciliation_report(
    db: Session,
    *,
    date_from: date | None,
    date_to: date | None,
    gaps_only: bool,
    q: str | None,
) -> tuple[list[dict[str, Any]], dict[str, Any], list[str], set[int]]:
    clauses = ["ca.is_active = true"]
    params: dict[str, Any] = {}
    if gaps_only:
        clauses.append("ca.adjustment_amount > 0")
    if date_from is not None:
        clauses.append("ca.closure_date >= :date_from")
        params["date_from"] = date_from
    if date_to is not None:
        clauses.append("ca.closure_date <= :date_to")
        params["date_to"] = date_to
    norm_q = normalize_search_query(q)
    if norm_q:
        clauses.append("(strpos(p.search_text, :q) > 0 OR strpos(lower(l.loan_code), :q) > 0)")
        params["q"] = norm_q

    sql = text(
        f"""
        SELECT
            ca.id AS adjustment_id, ca.closure_date, ca.loan_id, l.loan_code,
            l.person_id, p.name_kn, p.extra_name, l.loan_date,
            ca.repayment_target_snapshot AS repayment_target,
            ca.recorded_collected_snapshot AS recorded_collected,
            ca.adjustment_amount, ca.reason,
            u.display_name AS confirmed_by_name, ca.confirmed_at
        FROM public.completion_adjustments ca
        JOIN public.loans l ON l.id = ca.loan_id
        JOIN public.persons p ON p.id = l.person_id
        JOIN public.users u ON u.id = ca.confirmed_by
        WHERE {' AND '.join(clauses)}
        ORDER BY ca.closure_date DESC, ca.id DESC
        """
    )
    raw = db.execute(sql, params).mappings().all()
    items: list[dict[str, Any]] = []
    tot_target = ZERO
    tot_rec = ZERO
    tot_adj = ZERO
    gap_count = 0
    for r in raw:
        t = Decimal(r["repayment_target"])
        rec = Decimal(r["recorded_collected"])
        adj = Decimal(r["adjustment_amount"])
        has_gap = adj > ZERO
        if has_gap:
            gap_count += 1
        tot_target += t
        tot_rec += rec
        tot_adj += adj
        items.append(
            {
                "adjustment_id": int(r["adjustment_id"]),
                "closure_date": r["closure_date"].isoformat(),
                "loan_id": int(r["loan_id"]),
                "loan_code": str(r["loan_code"]),
                "person_id": int(r["person_id"]),
                "name_kn": str(r["name_kn"]),
                "extra_name": r["extra_name"] or "",
                "loan_date": r["loan_date"].isoformat(),
                "repayment_target": format_decimal(t),
                "recorded_collected": format_decimal(rec),
                "adjustment_amount": format_decimal(adj),
                "accounted_settled": format_decimal(rec + adj),
                "has_gap": has_gap,
                "reason": str(r["reason"]),
                "confirmed_by_name": str(r["confirmed_by_name"]),
                "confirmed_at": format_utc_iso(r["confirmed_at"]) or "",
            }
        )
    totals = {
        "closure_count": len(items),
        "gap_count": gap_count,
        "total_repayment_target": format_decimal(tot_target),
        "total_recorded_collected": format_decimal(tot_rec),
        "total_completion_adjustments": format_decimal(tot_adj),
    }
    headers = [
        "adjustment_id",
        "closure_date",
        "loan_id",
        "loan_code",
        "person_id",
        "name_kn",
        "extra_name",
        "loan_date",
        "repayment_target",
        "recorded_collected",
        "adjustment_amount",
        "accounted_settled",
        "has_gap",
        "reason",
        "confirmed_by_name",
        "confirmed_at",
    ]
    return items, totals, headers, {0, 2, 4, 8, 9, 10, 11}


def _execute_report(
    db: Session,
    report_type: str,
    *,
    date_from: date | None,
    date_to: date | None,
    q: str | None,
    status_filter: str,
    loan_id: int | None,
    gaps_only: bool,
) -> tuple[list[dict[str, Any]], dict[str, Any], list[str], set[int], dict[str, Any]]:
    if report_type not in VALID_REPORT_TYPES:
        raise not_found(f"Unknown report type: {report_type}")
    if date_from is not None and date_to is not None and date_from > date_to:
        raise unprocessable("VALIDATION_ERROR", "date_from cannot be after date_to.")
    if report_type == "loan-wise" and status_filter.upper().strip() not in (
        "ALL",
        "ACTIVE",
        "COMPLETED",
    ):
        raise unprocessable(
            "VALIDATION_ERROR",
            "status must be one of ALL, ACTIVE, COMPLETED.",
        )

    applied_filters: dict[str, Any] = {
        "date_from": date_from.isoformat() if date_from else None,
        "date_to": date_to.isoformat() if date_to else None,
        "q": q or None,
    }
    if report_type == "daily-collection":
        items, totals, headers, num_idx = _run_daily_collection_report(
            db, date_from=date_from, date_to=date_to, q=q
        )
    elif report_type == "monthly-collection":
        items, totals, headers, num_idx = _run_monthly_collection_report(
            db, date_from=date_from, date_to=date_to, q=q
        )
    elif report_type == "active-outstanding":
        items, totals, headers, num_idx = _run_active_outstanding_report(
            db, date_from=date_from, date_to=date_to, q=q
        )
    elif report_type == "completed-loans":
        items, totals, headers, num_idx = _run_completed_loans_report(
            db, date_from=date_from, date_to=date_to, q=q
        )
    elif report_type == "not-paid-history":
        applied_filters["loan_id"] = loan_id
        items, totals, headers, num_idx = _run_not_paid_history_report(
            db, date_from=date_from, date_to=date_to, loan_id=loan_id, q=q
        )
    elif report_type == "loan-wise":
        applied_filters["status"] = status_filter.upper()
        items, totals, headers, num_idx = _run_loan_wise_report(
            db, status_filter=status_filter, date_from=date_from, date_to=date_to, q=q
        )
    else:  # reconciliation
        applied_filters["gaps_only"] = gaps_only
        items, totals, headers, num_idx = _run_reconciliation_report(
            db, date_from=date_from, date_to=date_to, gaps_only=gaps_only, q=q
        )

    return items, totals, headers, num_idx, applied_filters


def get_report(
    db: Session,
    report_type: str,
    *,
    date_from: date | None = None,
    date_to: date | None = None,
    q: str | None = None,
    status_filter: str = "ALL",
    loan_id: int | None = None,
    gaps_only: bool = False,
    page: int = 1,
    page_size: int = 50,
) -> ReportResponseDTO:
    all_items, totals, _headers, _num_idx, applied_filters = _execute_report(
        db,
        report_type,
        date_from=date_from,
        date_to=date_to,
        q=q,
        status_filter=status_filter,
        loan_id=loan_id,
        gaps_only=gaps_only,
    )
    paged, total, total_pages = _paginate_list(all_items, page, page_size)
    return ReportResponseDTO(
        report_type=report_type,
        generated_at=format_utc_iso(now_utc()) or "",
        filters=applied_filters,
        totals=totals,
        items=paged,
        page=page,
        page_size=page_size,
        total=total,
        total_pages=total_pages,
    )


def stream_report_csv(
    db: Session,
    report_type: str,
    *,
    date_from: date | None = None,
    date_to: date | None = None,
    q: str | None = None,
    status_filter: str = "ALL",
    loan_id: int | None = None,
    gaps_only: bool = False,
) -> tuple[Iterable[bytes], str, bool]:
    items, _totals, headers, num_idx, _filters = _execute_report(
        db,
        report_type,
        date_from=date_from,
        date_to=date_to,
        q=q,
        status_filter=status_filter,
        loan_id=loan_id,
        gaps_only=gaps_only,
    )
    truncated = len(items) > CSV_EXPORT_LIMIT
    sliced = items[:CSV_EXPORT_LIMIT]
    rows = ([item.get(col, "") for col in headers] for item in sliced)
    chunks = iter_csv_chunks(headers, rows, numeric_indices=num_idx, chunk_size=500)
    filename = f"{report_type}-{today_ist().isoformat()}.csv"
    return chunks, filename, truncated
