"""Enforce column-level immutability on collection_entries and completion_adjustments via BEFORE UPDATE triggers.

Revision ID: 0002_update_immutability_triggers
Revises: 0001_initial_schema
Create Date: 2026-12-25
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0002_immutability_triggers"
down_revision: str | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.guard_collection_entries_update()
        RETURNS trigger
        LANGUAGE plpgsql
        AS $$
        BEGIN
            IF (NEW.id, NEW.loan_id, NEW.collection_date, NEW.status, NEW.amount,
                NEW.default_amount_snapshot, NEW.entry_source, NEW.is_backdated,
                NEW.reason, NEW.client_submission_id, NEW.idempotency_key,
                NEW.supersedes_entry_id, NEW.created_by, NEW.created_at)
               IS DISTINCT FROM
               (OLD.id, OLD.loan_id, OLD.collection_date, OLD.status, OLD.amount,
                OLD.default_amount_snapshot, OLD.entry_source, OLD.is_backdated,
                OLD.reason, OLD.client_submission_id, OLD.idempotency_key,
                OLD.supersedes_entry_id, OLD.created_by, OLD.created_at)
            THEN
                RAISE EXCEPTION 'Financial columns of collection_entries are immutable.';
            END IF;

            -- Allow Step-2 supersede: active -> inactive while linking superseded_by_id once
            IF OLD.is_active = true
               AND NEW.is_active = false
               AND OLD.superseded_by_id IS NULL
               AND NEW.superseded_by_id IS NOT NULL
            THEN
                RETURN NEW;
            END IF;

            -- Allow Step-3 activation: newly inserted CORRECTION row inactive -> active once
            IF OLD.is_active = false
               AND NEW.is_active = true
               AND OLD.entry_source = 'CORRECTION'
               AND OLD.superseded_by_id IS NULL
               AND NEW.superseded_by_id IS NULL
            THEN
                RETURN NEW;
            END IF;

            RAISE EXCEPTION 'Disallowed state transition on collection_entries row id=%.', OLD.id;
        END;
        $$;

        CREATE TRIGGER trg_collection_entries_immutable_update
            BEFORE UPDATE ON public.collection_entries
            FOR EACH ROW EXECUTE FUNCTION public.guard_collection_entries_update();

        CREATE OR REPLACE FUNCTION public.guard_completion_adjustments_update()
        RETURNS trigger
        LANGUAGE plpgsql
        AS $$
        BEGIN
            IF (NEW.id, NEW.loan_id, NEW.closure_date, NEW.repayment_target_snapshot,
                NEW.recorded_collected_snapshot, NEW.adjustment_amount, NEW.reason,
                NEW.confirmed_by, NEW.confirmed_at)
               IS DISTINCT FROM
               (OLD.id, OLD.loan_id, OLD.closure_date, OLD.repayment_target_snapshot,
                OLD.recorded_collected_snapshot, OLD.adjustment_amount, OLD.reason,
                OLD.confirmed_by, OLD.confirmed_at)
            THEN
                RAISE EXCEPTION 'Snapshot columns of completion_adjustments are immutable.';
            END IF;

            -- Allow one-time reversal: active -> inactive with reversal fields populated
            IF OLD.is_active = true
               AND NEW.is_active = false
               AND OLD.reversed_at IS NULL
               AND NEW.reversed_at IS NOT NULL
               AND NEW.reversed_by IS NOT NULL
               AND NEW.reversal_reason IS NOT NULL
            THEN
                RETURN NEW;
            END IF;

            RAISE EXCEPTION 'Disallowed state transition on completion_adjustments row id=%.', OLD.id;
        END;
        $$;

        CREATE TRIGGER trg_completion_adjustments_immutable_update
            BEFORE UPDATE ON public.completion_adjustments
            FOR EACH ROW EXECUTE FUNCTION public.guard_completion_adjustments_update();

        DO $$
        BEGIN
            REVOKE ALL ON FUNCTION public.guard_collection_entries_update() FROM PUBLIC;
            REVOKE ALL ON FUNCTION public.guard_completion_adjustments_update() FROM PUBLIC;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE ALL ON FUNCTION public.guard_collection_entries_update() FROM anon;
                REVOKE ALL ON FUNCTION public.guard_completion_adjustments_update() FROM anon;
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                REVOKE ALL ON FUNCTION public.guard_collection_entries_update() FROM authenticated;
                REVOKE ALL ON FUNCTION public.guard_completion_adjustments_update() FROM authenticated;
            END IF;
        END $$;
        """
    )


def downgrade() -> None:
    op.execute(
        "DROP TRIGGER IF EXISTS trg_completion_adjustments_immutable_update ON public.completion_adjustments;"
    )
    op.execute("DROP FUNCTION IF EXISTS public.guard_completion_adjustments_update();")
    op.execute(
        "DROP TRIGGER IF EXISTS trg_collection_entries_immutable_update ON public.collection_entries;"
    )
    op.execute("DROP FUNCTION IF EXISTS public.guard_collection_entries_update();")
