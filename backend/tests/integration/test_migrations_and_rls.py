from __future__ import annotations

from datetime import date

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, InternalError, ProgrammingError

from app.core.db import get_engine, get_session_factory

pytestmark = pytest.mark.integration

EXPECTED_TABLES = {
    "users",
    "sessions",
    "business_settings",
    "persons",
    "loans",
    "collection_entries",
    "completion_adjustments",
    "loan_status_history",
    "audit_logs",
    "idempotency_keys",
    "alembic_version",
}


def test_rls_enabled_on_all_public_tables_zero_policies(pg_migrated: str) -> None:
    engine = get_engine()
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                """
                SELECT c.relname, c.relrowsecurity
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relkind = 'r'
                """
            )
        ).all()
        table_rls = {name: bool(rls) for name, rls in rows}
        assert EXPECTED_TABLES.issubset(table_rls.keys())
        for tbl in EXPECTED_TABLES:
            assert table_rls[tbl] is True, f"RLS must be ENABLED on public.{tbl}"

        policy_count = int(
            conn.execute(
                text("SELECT COUNT(*)::bigint FROM pg_policies WHERE schemaname = 'public'")
            ).scalar_one()
        )
        assert policy_count == 0, "Expected zero permissive policies on public tables"


def test_append_only_triggers_and_restrict_fks_and_constraints(
    seeded_users: dict[str, dict[str, str | int]],
) -> None:
    owner_id = int(seeded_users["owner"]["id"])
    sf = get_session_factory()

    with sf() as db:
        # Insert two persons with identical Kannada name (allowed!)
        p1 = int(
            db.execute(
                text(
                    "INSERT INTO public.persons (name_kn, extra_name, created_by) "
                    "VALUES ('ರಮೇಶ್', 'ಅಂಗಡಿ', :uid) RETURNING id"
                ),
                {"uid": owner_id},
            ).scalar_one()
        )
        p2 = int(
            db.execute(
                text(
                    "INSERT INTO public.persons (name_kn, extra_name, created_by) "
                    "VALUES ('ರಮೇಶ್', 'ಹೋಟೆಲ್', :uid) RETURNING id"
                ),
                {"uid": owner_id},
            ).scalar_one()
        )
        assert p1 != p2

        # Generated loan_code works cleanly on identity PK
        l_row = db.execute(
            text(
                """
                INSERT INTO public.loans (
                    person_id, loan_date, loan_amount, deduction_pct, deduction_amount,
                    disbursed_amount, repayment_target, default_daily_amount,
                    status, created_by, updated_by
                ) VALUES (
                    :pid, :ldate, 50000.00, 10.00, 5000.00,
                    45000.00, 50000.00, 500.00,
                    'ACTIVE', :uid, :uid
                ) RETURNING id, loan_code
                """
            ),
            {"pid": p1, "ldate": date(2026, 12, 1), "uid": owner_id},
        ).one()
        loan_id, loan_code = int(l_row[0]), str(l_row[1])
        assert loan_code.startswith("LN-")

        # Insert audit log & status history & collection entry
        audit_id = int(
            db.execute(
                text(
                    "INSERT INTO public.audit_logs (entity_type, entity_id, action, actor_user_id) "
                    "VALUES ('LOAN', :lid, 'TEST', :uid) RETURNING id"
                ),
                {"lid": loan_id, "uid": owner_id},
            ).scalar_one()
        )
        hist_id = int(
            db.execute(
                text(
                    "INSERT INTO public.loan_status_history (loan_id, from_status, to_status, changed_by) "
                    "VALUES (:lid, NULL, 'ACTIVE', :uid) RETURNING id"
                ),
                {"lid": loan_id, "uid": owner_id},
            ).scalar_one()
        )
        ce_id = int(
            db.execute(
                text(
                    """
                    INSERT INTO public.collection_entries (
                        loan_id, collection_date, status, amount, default_amount_snapshot,
                        entry_source, is_backdated, idempotency_key, is_active, created_by
                    ) VALUES (
                        :lid, :cdate, 'PAID', 500.00, 500.00,
                        'DAILY', false, 'db-constraint-test-key-0001', true, :uid
                    ) RETURNING id
                    """
                ),
                {"lid": loan_id, "cdate": date(2026, 12, 2), "uid": owner_id},
            ).scalar_one()
        )
        db.commit()

    # ON DELETE RESTRICT prevents deleting person with loan
    with sf() as db:
        with pytest.raises(IntegrityError):
            db.execute(text("DELETE FROM public.persons WHERE id = :id"), {"id": p1})
            db.flush()
        db.rollback()

    # CHECK constraint prevents PAID with 0 amount
    with sf() as db:
        with pytest.raises(IntegrityError):
            db.execute(
                text(
                    """
                    INSERT INTO public.collection_entries (
                        loan_id, collection_date, status, amount, default_amount_snapshot,
                        entry_source, is_backdated, idempotency_key, is_active, created_by
                    ) VALUES (
                        :lid, :cdate, 'PAID', 0.00, 500.00,
                        'DAILY', false, 'db-constraint-test-key-0002', true, :uid
                    )
                    """
                ),
                {"lid": loan_id, "cdate": date(2026, 12, 3), "uid": owner_id},
            )
            db.flush()
        db.rollback()

    # Append-only trigger blocks UPDATE/DELETE on audit_logs and loan_status_history, DELETE on collection_entries
    for stmt, params in [
        ("UPDATE public.audit_logs SET action = 'HACK' WHERE id = :id", {"id": audit_id}),
        ("DELETE FROM public.audit_logs WHERE id = :id", {"id": audit_id}),
        ("UPDATE public.loan_status_history SET reason = 'HACK' WHERE id = :id", {"id": hist_id}),
        ("DELETE FROM public.loan_status_history WHERE id = :id", {"id": hist_id}),
        ("DELETE FROM public.collection_entries WHERE id = :id", {"id": ce_id}),
    ]:
        with sf() as db:
            with pytest.raises((InternalError, ProgrammingError, IntegrityError)):
                db.execute(text(stmt), params)
                db.flush()
            db.rollback()

    # Verify Kannada search_text generated column round-trips in en_US.UTF-8
    with sf() as db:
        found = db.execute(
            text("SELECT name_kn FROM public.persons WHERE strpos(search_text, 'ಅಂಗಡಿ') > 0")
        ).scalars().all()
        assert found == ["ರಮೇಶ್"]
