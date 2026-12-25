from __future__ import annotations

import argparse
import getpass
import json
import os
import sys
from decimal import Decimal

from sqlalchemy import select, text

from app.core.db import get_session_factory
from app.core.security import hash_password
from app.modules.audit.service import record_event
from app.modules.auth.models import User


def cmd_create_owner(args: argparse.Namespace) -> int:
    username = args.username.strip().lower()
    display_name = args.display_name.strip()
    email = args.email.strip().lower() if args.email else None

    if len(username) < 3 or any(c.isspace() for c in username):
        print("ERROR: username must be at least 3 characters without spaces.", file=sys.stderr)
        return 1
    if not display_name:
        print("ERROR: display_name cannot be empty.", file=sys.stderr)
        return 1

    password = os.getenv("BOOTSTRAP_OWNER_PASSWORD") or ""
    if not password:
        if not sys.stdin.isatty():
            print(
                "ERROR: Set BOOTSTRAP_OWNER_PASSWORD env var or run interactively to enter password.",
                file=sys.stderr,
            )
            return 1
        password = getpass.getpass("Enter Owner password (min 10 chars): ")
        confirm = getpass.getpass("Confirm Owner password: ")
        if password != confirm:
            print("ERROR: Passwords do not match.", file=sys.stderr)
            return 1

    if len(password) < 10:
        print("ERROR: Password must be at least 10 characters.", file=sys.stderr)
        return 1

    session_factory = get_session_factory()
    with session_factory() as db:
        existing = db.execute(select(User).where(User.username == username)).scalar_one_or_none()
        if existing is not None:
            print(f"ERROR: User '{username}' already exists (id={existing.id}).", file=sys.stderr)
            return 1

        user = User(
            username=username,
            email=email,
            password_hash=hash_password(password),
            display_name=display_name,
            role="OWNER",
            preferred_language=args.lang,
            is_active=True,
            must_change_password=False,
        )
        db.add(user)
        db.flush()
        record_event(
            db,
            entity_type="USER",
            entity_id=user.id,
            action="OWNER_BOOTSTRAPPED",
            actor_user_id=user.id,
            new_values={"username": user.username, "role": user.role},
        )
        db.commit()
        print(f"Created OWNER account '{user.username}' (id={user.id}).")
    return 0


def cmd_verify_invariants(_args: argparse.Namespace) -> int:
    session_factory = get_session_factory()
    with session_factory() as db:
        row = db.execute(
            text(
                """
                WITH entry_totals AS (
                    SELECT loan_id, SUM(amount) AS recorded_collected
                    FROM public.collection_entries
                    WHERE is_active = true AND status = 'PAID'
                    GROUP BY loan_id
                ),
                adj_totals AS (
                    SELECT loan_id, adjustment_amount
                    FROM public.completion_adjustments
                    WHERE is_active = true
                )
                SELECT
                    COUNT(*)::bigint AS total_loans,
                    COALESCE(SUM(l.loan_amount), 0.00)::numeric(14,2) AS total_loan_amount,
                    COALESCE(SUM(l.disbursed_amount), 0.00)::numeric(14,2) AS total_disbursed,
                    COALESCE(SUM(l.repayment_target), 0.00)::numeric(14,2) AS total_repayment_target,
                    COALESCE(SUM(COALESCE(e.recorded_collected, 0.00)), 0.00)::numeric(14,2) AS total_recorded_collections,
                    COALESCE(SUM(CASE WHEN l.status = 'COMPLETED' THEN COALESCE(a.adjustment_amount, 0.00) ELSE 0.00 END), 0.00)::numeric(14,2) AS total_completion_adjustments,
                    COALESCE(SUM(CASE WHEN l.status = 'ACTIVE' THEN (l.repayment_target - COALESCE(e.recorded_collected, 0.00)) ELSE 0.00 END), 0.00)::numeric(14,2) AS active_outstanding
                FROM public.loans l
                LEFT JOIN entry_totals e ON e.loan_id = l.id
                LEFT JOIN adj_totals a ON a.loan_id = l.id
                """
            )
        ).mappings().one()

        dangling_superseded = int(
            db.execute(
                text(
                    "SELECT COUNT(*)::bigint FROM public.collection_entries "
                    "WHERE is_active = false AND superseded_by_id IS NULL"
                )
            ).scalar_one()
        )
        completed_without_adj = int(
            db.execute(
                text(
                    """
                    SELECT COUNT(*)::bigint
                    FROM public.loans l
                    LEFT JOIN public.completion_adjustments ca
                      ON ca.loan_id = l.id AND ca.is_active = true
                    WHERE l.status = 'COMPLETED' AND ca.id IS NULL
                    """
                )
            ).scalar_one()
        )
        active_with_adj = int(
            db.execute(
                text(
                    """
                    SELECT COUNT(*)::bigint
                    FROM public.loans l
                    JOIN public.completion_adjustments ca
                      ON ca.loan_id = l.id AND ca.is_active = true
                    WHERE l.status = 'ACTIVE'
                    """
                )
            ).scalar_one()
        )
        loan_terms_mismatch = int(
            db.execute(
                text(
                    """
                    SELECT COUNT(*)::bigint
                    FROM public.loans
                    WHERE deduction_amount + disbursed_amount <> loan_amount
                       OR repayment_target <> loan_amount
                    """
                )
            ).scalar_one()
        )
        overpaid_loans = int(
            db.execute(
                text(
                    """
                    WITH entry_totals AS (
                        SELECT loan_id, SUM(amount) AS recorded_collected
                        FROM public.collection_entries
                        WHERE is_active = true AND status = 'PAID'
                        GROUP BY loan_id
                    )
                    SELECT COUNT(*)::bigint
                    FROM public.loans l
                    JOIN entry_totals e ON e.loan_id = l.id
                    WHERE e.recorded_collected > l.repayment_target
                    """
                )
            ).scalar_one()
        )

    target = Decimal(row["total_repayment_target"])
    recorded = Decimal(row["total_recorded_collections"])
    adjustments = Decimal(row["total_completion_adjustments"])
    outstanding = Decimal(row["active_outstanding"])
    diff = target - (recorded + adjustments + outstanding)

    report = {
        "total_loans": int(row["total_loans"]),
        "total_loan_amount": f"{Decimal(row['total_loan_amount']):.2f}",
        "total_disbursed": f"{Decimal(row['total_disbursed']):.2f}",
        "total_repayment_target": f"{target:.2f}",
        "total_recorded_collections": f"{recorded:.2f}",
        "total_completion_adjustments": f"{adjustments:.2f}",
        "active_outstanding": f"{outstanding:.2f}",
        "invariant_diff": f"{diff:.2f}",
        "dangling_superseded_entries": dangling_superseded,
        "completed_loans_without_active_adjustment": completed_without_adj,
        "active_loans_with_active_adjustment": active_with_adj,
        "loan_terms_mismatch": loan_terms_mismatch,
        "overpaid_loans": overpaid_loans,
    }
    print(json.dumps(report, indent=2))

    ok = (
        diff == Decimal("0.00")
        and dangling_superseded == 0
        and completed_without_adj == 0
        and active_with_adj == 0
        and loan_terms_mismatch == 0
        and overpaid_loans == 0
    )
    return 0 if ok else 1


def cmd_prune_expired(_args: argparse.Namespace) -> int:
    """Delete expired idempotency_keys and old expired/revoked sessions (retention hygiene)."""
    session_factory = get_session_factory()
    with session_factory() as db:
        keys_deleted = db.execute(
            text("DELETE FROM public.idempotency_keys WHERE expires_at < now()")
        ).rowcount
        sessions_deleted = db.execute(
            text(
                "DELETE FROM public.sessions "
                "WHERE expires_at < now() "
                "   OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days')"
            )
        ).rowcount
        db.commit()
    print(
        json.dumps(
            {
                "idempotency_keys_deleted": int(keys_deleted or 0),
                "sessions_deleted": int(sessions_deleted or 0),
            },
            indent=2,
        )
    )
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Finance Ledger backend CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    co = sub.add_parser("create-owner", help="Bootstrap initial OWNER user account")
    co.add_argument("--username", required=True, help="Lowercase login username (>= 3 chars)")
    co.add_argument("--display-name", required=True, help="Display name (e.g. Papa)")
    co.add_argument("--email", default=None, help="Optional email address")
    co.add_argument("--lang", choices=["kn", "en"], default="kn", help="Preferred language")
    co.set_defaults(func=cmd_create_owner)

    vi = sub.add_parser("verify-invariants", help="Verify global financial ledger invariants")
    vi.set_defaults(func=cmd_verify_invariants)

    pe = sub.add_parser("prune-expired", help="Prune expired sessions and idempotency keys")
    pe.set_defaults(func=cmd_prune_expired)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
