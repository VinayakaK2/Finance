"""Initial schema with strict constraints, partial unique indexes, append-only audit triggers, and RLS lockdown.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-24
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial_schema"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_ALL_TABLES = (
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
)


def upgrade() -> None:
    # ------------------------------------------------------------------
    # 1. Defense-in-depth privilege lockdown for Supabase PostgREST roles
    # ------------------------------------------------------------------
    op.execute(
        """
        DO $$
        BEGIN
            REVOKE ALL ON SCHEMA public FROM PUBLIC;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE ALL ON SCHEMA public FROM anon;
                ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
                ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
                ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon;
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                REVOKE ALL ON SCHEMA public FROM authenticated;
                ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated;
                ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM authenticated;
                ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM authenticated;
            END IF;
            ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
            ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC;
            ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC;
        END $$;
        """
    )

    # ------------------------------------------------------------------
    # 2. users
    # ------------------------------------------------------------------
    op.create_table(
        "users",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("username", sa.Text(), nullable=False),
        sa.Column("email", sa.Text(), nullable=True),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("display_name", sa.Text(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("preferred_language", sa.Text(), server_default=sa.text("'kn'"), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column(
            "must_change_password", sa.Boolean(), server_default=sa.text("false"), nullable=False
        ),
        sa.Column(
            "failed_login_attempts", sa.Integer(), server_default=sa.text("0"), nullable=False
        ),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.CheckConstraint(
            "length(btrim(username)) >= 3 AND username = lower(btrim(username))",
            name="ck_users_username_format",
        ),
        sa.CheckConstraint(
            "length(btrim(display_name)) >= 1",
            name="ck_users_display_name_nonempty",
        ),
        sa.CheckConstraint("role IN ('OWNER', 'OPERATOR')", name="ck_users_role_enum"),
        sa.CheckConstraint(
            "preferred_language IN ('kn', 'en')",
            name="ck_users_preferred_lang_enum",
        ),
        sa.CheckConstraint(
            "failed_login_attempts >= 0",
            name="ck_users_failed_attempts_nonneg",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_users"),
    )
    op.create_index("uq_users_username", "users", ["username"], unique=True)
    op.create_index(
        "uq_users_email",
        "users",
        ["email"],
        unique=True,
        postgresql_where=sa.text("email IS NOT NULL"),
    )

    # ------------------------------------------------------------------
    # 3. sessions
    # ------------------------------------------------------------------
    op.create_table(
        "sessions",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("token_hash", sa.Text(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column(
            "last_seen_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column("idle_expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ip_address", postgresql.INET(), nullable=True),
        sa.Column("user_agent", sa.Text(), nullable=True),
        sa.CheckConstraint("length(token_hash) = 64", name="ck_sessions_token_hash_sha256_len"),
        sa.CheckConstraint("expires_at > created_at", name="ck_sessions_expires_after_created"),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_sessions_user_id_users", ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_sessions"),
    )
    op.create_index("uq_sessions_token_hash", "sessions", ["token_hash"], unique=True)
    op.create_index(
        "ix_sessions_user_active",
        "sessions",
        ["user_id"],
        postgresql_where=sa.text("revoked_at IS NULL"),
    )
    op.create_index("ix_sessions_expires_at", "sessions", ["expires_at"])

    # ------------------------------------------------------------------
    # 4. business_settings (singleton id = 1)
    # ------------------------------------------------------------------
    op.create_table(
        "business_settings",
        sa.Column("id", sa.SmallInteger(), server_default=sa.text("1"), nullable=False),
        sa.Column(
            "business_name", sa.Text(), server_default=sa.text("'Finance Ledger'"), nullable=False
        ),
        sa.Column(
            "default_deduction_pct",
            sa.Numeric(5, 2),
            server_default=sa.text("10.00"),
            nullable=False,
        ),
        sa.Column(
            "default_daily_pct", sa.Numeric(5, 2), server_default=sa.text("1.00"), nullable=False
        ),
        sa.Column(
            "timezone", sa.Text(), server_default=sa.text("'Asia/Kolkata'"), nullable=False
        ),
        sa.Column("currency_code", sa.Text(), server_default=sa.text("'INR'"), nullable=False),
        sa.Column(
            "rounding_mode", sa.Text(), server_default=sa.text("'ROUND_HALF_UP'"), nullable=False
        ),
        sa.Column(
            "installment_rounding_step",
            sa.Numeric(14, 2),
            server_default=sa.text("1.00"),
            nullable=False,
        ),
        sa.Column(
            "allow_overpayment_override",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
        sa.Column(
            "allow_reopen_completed_loan",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
        sa.Column(
            "default_kannada_input_mode",
            sa.Text(),
            server_default=sa.text("'PHONETIC'"),
            nullable=False,
        ),
        sa.Column("max_backdate_days", sa.Integer(), nullable=True),
        sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column("updated_by", sa.BigInteger(), nullable=True),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.CheckConstraint("id = 1", name="ck_business_settings_singleton"),
        sa.CheckConstraint(
            "length(btrim(business_name)) >= 1", name="ck_business_settings_business_name_nonempty"
        ),
        sa.CheckConstraint(
            "default_deduction_pct >= 0 AND default_deduction_pct < 100",
            name="ck_business_settings_deduction_pct_range",
        ),
        sa.CheckConstraint(
            "default_daily_pct > 0 AND default_daily_pct <= 100",
            name="ck_business_settings_daily_pct_range",
        ),
        sa.CheckConstraint("timezone = 'Asia/Kolkata'", name="ck_business_settings_timezone_ist"),
        sa.CheckConstraint("currency_code = 'INR'", name="ck_business_settings_currency_inr"),
        sa.CheckConstraint(
            "rounding_mode IN ('ROUND_HALF_UP', 'ROUND_DOWN', 'ROUND_HALF_EVEN')",
            name="ck_business_settings_rounding_mode_enum",
        ),
        sa.CheckConstraint(
            "installment_rounding_step > 0 AND installment_rounding_step = round(installment_rounding_step, 2)",
            name="ck_business_settings_rounding_step_pos",
        ),
        sa.CheckConstraint(
            "default_kannada_input_mode IN ('PHONETIC', 'NATIVE')",
            name="ck_business_settings_kannada_mode_enum",
        ),
        sa.CheckConstraint(
            "max_backdate_days IS NULL OR max_backdate_days > 0",
            name="ck_business_settings_max_backdate_days_pos",
        ),
        sa.CheckConstraint("version >= 1", name="ck_business_settings_version_pos"),
        sa.ForeignKeyConstraint(
            ["updated_by"],
            ["users.id"],
            name="fk_business_settings_updated_by_users",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_business_settings"),
    )
    op.create_index(
        "ix_business_settings_updated_by",
        "business_settings",
        ["updated_by"],
        postgresql_where=sa.text("updated_by IS NOT NULL"),
    )
    op.execute(
        """
        INSERT INTO public.business_settings (
            id, business_name, default_deduction_pct, default_daily_pct,
            timezone, currency_code, rounding_mode, installment_rounding_step,
            allow_overpayment_override, allow_reopen_completed_loan,
            default_kannada_input_mode, max_backdate_days, version
        ) VALUES (
            1, 'Finance Ledger', 10.00, 1.00,
            'Asia/Kolkata', 'INR', 'ROUND_HALF_UP', 1.00,
            false, false, 'PHONETIC', NULL, 1
        ) ON CONFLICT (id) DO NOTHING;
        """
    )

    # ------------------------------------------------------------------
    # 5. persons (NO UNIQUE on name_kn — duplicate Kannada names allowed;
    #    no pg_trgm dependency so migration works identically on Docker PG17
    #    and Supabase PG17)
    # ------------------------------------------------------------------
    op.create_table(
        "persons",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("name_kn", sa.Text(), nullable=False),
        sa.Column("extra_name", sa.Text(), nullable=True),
        sa.Column("search_alias", sa.Text(), nullable=True),
        sa.Column(
            "search_text",
            sa.Text(),
            sa.Computed(
                "lower(name_kn || ' ' || coalesce(extra_name, '') || ' ' || coalesce(search_alias, ''))",
                persisted=True,
            ),
            nullable=False,
        ),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column("created_by", sa.BigInteger(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.CheckConstraint("length(btrim(name_kn)) >= 1", name="ck_persons_name_kn_nonempty"),
        sa.CheckConstraint(
            "extra_name IS NULL OR length(btrim(extra_name)) >= 1",
            name="ck_persons_extra_name_nonempty",
        ),
        sa.CheckConstraint("version >= 1", name="ck_persons_version_pos"),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_persons_created_by_users", ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_persons"),
    )
    op.create_index("ix_persons_created_by", "persons", ["created_by"])
    op.create_index(
        "ix_persons_created_at_id",
        "persons",
        [sa.text("created_at DESC"), sa.text("id DESC")],
    )

    # ------------------------------------------------------------------
    # 6. loans
    # ------------------------------------------------------------------
    op.create_table(
        "loans",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column(
            "loan_code",
            sa.Text(),
            sa.Computed("'LN-' || lpad(id::text, 6, '0')", persisted=True),
            nullable=False,
        ),
        sa.Column("person_id", sa.BigInteger(), nullable=False),
        sa.Column("loan_date", sa.Date(), nullable=False),
        sa.Column("loan_amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("deduction_pct", sa.Numeric(5, 2), nullable=False),
        sa.Column("deduction_amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("disbursed_amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("repayment_target", sa.Numeric(14, 2), nullable=False),
        sa.Column("default_daily_amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("expected_duration_days", sa.Integer(), nullable=True),
        sa.Column("status", sa.Text(), server_default=sa.text("'ACTIVE'"), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_by", sa.BigInteger(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column("created_by", sa.BigInteger(), nullable=False),
        sa.Column("updated_by", sa.BigInteger(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.CheckConstraint(
            "loan_amount > 0 AND loan_amount = round(loan_amount, 2)",
            name="ck_loans_loan_amount_pos",
        ),
        sa.CheckConstraint(
            "deduction_pct >= 0 AND deduction_pct < 100",
            name="ck_loans_deduction_pct_range",
        ),
        sa.CheckConstraint(
            "deduction_amount >= 0 AND deduction_amount < loan_amount AND deduction_amount = round(deduction_amount, 2)",
            name="ck_loans_deduction_amount_range",
        ),
        sa.CheckConstraint(
            "disbursed_amount = loan_amount - deduction_amount AND disbursed_amount > 0",
            name="ck_loans_disbursed_math",
        ),
        sa.CheckConstraint(
            "repayment_target > 0 AND repayment_target = round(repayment_target, 2)",
            name="ck_loans_repayment_target_pos",
        ),
        sa.CheckConstraint(
            "default_daily_amount > 0 AND default_daily_amount <= repayment_target AND default_daily_amount = round(default_daily_amount, 2)",
            name="ck_loans_daily_amount_range",
        ),
        sa.CheckConstraint(
            "expected_duration_days IS NULL OR expected_duration_days > 0",
            name="ck_loans_expected_duration_pos",
        ),
        sa.CheckConstraint("status IN ('ACTIVE', 'COMPLETED')", name="ck_loans_status_enum"),
        sa.CheckConstraint(
            "(status = 'ACTIVE' AND completed_at IS NULL AND completed_by IS NULL) "
            "OR (status = 'COMPLETED' AND completed_at IS NOT NULL AND completed_by IS NOT NULL)",
            name="ck_loans_completion_state",
        ),
        sa.CheckConstraint("version >= 1", name="ck_loans_version_pos"),
        sa.ForeignKeyConstraint(
            ["person_id"], ["persons.id"], name="fk_loans_person_id_persons", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["completed_by"], ["users.id"], name="fk_loans_completed_by_users", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_loans_created_by_users", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["updated_by"], ["users.id"], name="fk_loans_updated_by_users", ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_loans"),
    )
    op.create_index("uq_loans_loan_code", "loans", ["loan_code"], unique=True)
    op.create_index(
        "ix_loans_person_status_id", "loans", ["person_id", "status", sa.text("id DESC")]
    )
    op.create_index(
        "ix_loans_status_date_id", "loans", ["status", sa.text("loan_date DESC"), sa.text("id DESC")]
    )
    op.create_index(
        "ix_loans_active_date_id",
        "loans",
        [sa.text("loan_date ASC"), sa.text("id ASC")],
        postgresql_where=sa.text("status = 'ACTIVE'"),
    )
    op.create_index("ix_loans_created_by", "loans", ["created_by"])
    op.create_index("ix_loans_updated_by", "loans", ["updated_by"])
    op.create_index(
        "ix_loans_completed_by",
        "loans",
        ["completed_by"],
        postgresql_where=sa.text("completed_by IS NOT NULL"),
    )

    # ------------------------------------------------------------------
    # 7. collection_entries (immutable append-and-supersede ledger)
    # ------------------------------------------------------------------
    op.create_table(
        "collection_entries",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("loan_id", sa.BigInteger(), nullable=False),
        sa.Column("collection_date", sa.Date(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("default_amount_snapshot", sa.Numeric(14, 2), nullable=False),
        sa.Column("entry_source", sa.Text(), nullable=False),
        sa.Column("is_backdated", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("client_submission_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("idempotency_key", sa.Text(), nullable=False),
        sa.Column("supersedes_entry_id", sa.BigInteger(), nullable=True),
        sa.Column("superseded_by_id", sa.BigInteger(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_by", sa.BigInteger(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.CheckConstraint(
            "status IN ('PAID', 'NOT_PAID')", name="ck_collection_entries_status_enum"
        ),
        sa.CheckConstraint(
            "((status = 'NOT_PAID' AND amount = 0) OR (status = 'PAID' AND amount > 0)) "
            "AND amount = round(amount, 2)",
            name="ck_collection_entries_amount_status",
        ),
        sa.CheckConstraint(
            "default_amount_snapshot > 0 AND default_amount_snapshot = round(default_amount_snapshot, 2)",
            name="ck_collection_entries_default_snapshot_pos",
        ),
        sa.CheckConstraint(
            "entry_source IN ('DAILY', 'BACKDATED', 'CORRECTION')",
            name="ck_collection_entries_source_enum",
        ),
        sa.CheckConstraint(
            "(entry_source <> 'CORRECTION') OR "
            "(supersedes_entry_id IS NOT NULL AND reason IS NOT NULL AND length(btrim(reason)) >= 3)",
            name="ck_collection_entries_correction_fields",
        ),
        sa.CheckConstraint(
            "(entry_source <> 'BACKDATED') OR (is_backdated = true)",
            name="ck_collection_entries_backdated_source",
        ),
        sa.CheckConstraint(
            "supersedes_entry_id IS DISTINCT FROM id AND superseded_by_id IS DISTINCT FROM id",
            name="ck_collection_entries_no_self_supersede",
        ),
        sa.CheckConstraint(
            "is_active = false OR superseded_by_id IS NULL",
            name="ck_collection_entries_active_not_superseded",
        ),
        sa.ForeignKeyConstraint(
            ["loan_id"],
            ["loans.id"],
            name="fk_collection_entries_loan_id_loans",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["supersedes_entry_id"],
            ["collection_entries.id"],
            name="fk_collection_entries_supersedes_entry_id_collection_entries",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["superseded_by_id"],
            ["collection_entries.id"],
            name="fk_collection_entries_superseded_by_id_collection_entries",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_collection_entries_created_by_users",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_collection_entries"),
    )
    op.create_index(
        "uq_collection_entries_active_loan_date",
        "collection_entries",
        ["loan_id", sa.text("collection_date DESC")],
        unique=True,
        postgresql_where=sa.text("is_active = true"),
    )
    op.create_index(
        "uq_collection_entries_idempotency_key",
        "collection_entries",
        ["idempotency_key"],
        unique=True,
    )
    op.create_index(
        "uq_collection_entries_supersedes",
        "collection_entries",
        ["supersedes_entry_id"],
        unique=True,
        postgresql_where=sa.text("supersedes_entry_id IS NOT NULL"),
    )
    op.create_index(
        "uq_collection_entries_superseded_by",
        "collection_entries",
        ["superseded_by_id"],
        unique=True,
        postgresql_where=sa.text("superseded_by_id IS NOT NULL"),
    )
    op.create_index(
        "ix_collection_entries_loan_date_all",
        "collection_entries",
        ["loan_id", sa.text("collection_date DESC"), sa.text("id DESC")],
    )
    op.create_index(
        "ix_collection_entries_active_paid_cov",
        "collection_entries",
        ["loan_id"],
        postgresql_include=["amount"],
        postgresql_where=sa.text("is_active = true AND status = 'PAID'"),
    )
    op.create_index(
        "ix_collection_entries_active_date_id",
        "collection_entries",
        [sa.text("collection_date DESC"), sa.text("id DESC")],
        postgresql_where=sa.text("is_active = true"),
    )
    op.create_index(
        "ix_collection_entries_not_paid_date",
        "collection_entries",
        [sa.text("collection_date DESC"), "loan_id"],
        postgresql_where=sa.text("is_active = true AND status = 'NOT_PAID'"),
    )
    op.create_index(
        "ix_collection_entries_created_at_id",
        "collection_entries",
        [sa.text("created_at DESC"), sa.text("id DESC")],
    )
    op.create_index("ix_collection_entries_created_by", "collection_entries", ["created_by"])
    op.create_index(
        "ix_collection_entries_submission_id",
        "collection_entries",
        ["client_submission_id"],
        postgresql_where=sa.text("client_submission_id IS NOT NULL"),
    )

    # ------------------------------------------------------------------
    # 8. completion_adjustments
    # ------------------------------------------------------------------
    op.create_table(
        "completion_adjustments",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("loan_id", sa.BigInteger(), nullable=False),
        sa.Column("closure_date", sa.Date(), nullable=False),
        sa.Column("repayment_target_snapshot", sa.Numeric(14, 2), nullable=False),
        sa.Column("recorded_collected_snapshot", sa.Numeric(14, 2), nullable=False),
        sa.Column("adjustment_amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("confirmed_by", sa.BigInteger(), nullable=False),
        sa.Column(
            "confirmed_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("reversed_by", sa.BigInteger(), nullable=True),
        sa.Column("reversed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reversal_reason", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "repayment_target_snapshot > 0 AND repayment_target_snapshot = round(repayment_target_snapshot, 2)",
            name="ck_completion_adjustments_target_pos",
        ),
        sa.CheckConstraint(
            "recorded_collected_snapshot >= 0 AND recorded_collected_snapshot = round(recorded_collected_snapshot, 2)",
            name="ck_completion_adjustments_recorded_nonneg",
        ),
        sa.CheckConstraint(
            "adjustment_amount >= 0 AND adjustment_amount = round(adjustment_amount, 2)",
            name="ck_completion_adjustments_adjustment_nonneg",
        ),
        sa.CheckConstraint(
            "recorded_collected_snapshot + adjustment_amount = repayment_target_snapshot",
            name="ck_completion_adjustments_balance",
        ),
        sa.CheckConstraint(
            "length(btrim(reason)) >= 3",
            name="ck_completion_adjustments_reason_min_len",
        ),
        sa.CheckConstraint(
            "(is_active = true AND reversed_at IS NULL AND reversed_by IS NULL AND reversal_reason IS NULL) "
            "OR (is_active = false AND reversed_at IS NOT NULL AND reversed_by IS NOT NULL "
            "AND reversal_reason IS NOT NULL AND length(btrim(reversal_reason)) >= 3)",
            name="ck_completion_adjustments_reversal_state",
        ),
        sa.ForeignKeyConstraint(
            ["loan_id"],
            ["loans.id"],
            name="fk_completion_adjustments_loan_id_loans",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["confirmed_by"],
            ["users.id"],
            name="fk_completion_adjustments_confirmed_by_users",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["reversed_by"],
            ["users.id"],
            name="fk_completion_adjustments_reversed_by_users",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_completion_adjustments"),
    )
    op.create_index(
        "uq_completion_adjustments_active_loan",
        "completion_adjustments",
        ["loan_id"],
        unique=True,
        postgresql_where=sa.text("is_active = true"),
    )
    op.create_index(
        "ix_completion_adjustments_loan_id",
        "completion_adjustments",
        ["loan_id", sa.text("confirmed_at DESC")],
    )
    op.create_index(
        "ix_completion_adjustments_active_date",
        "completion_adjustments",
        [sa.text("closure_date DESC"), sa.text("id DESC")],
        postgresql_where=sa.text("is_active = true"),
    )
    op.create_index(
        "ix_completion_adjustments_confirmed_by", "completion_adjustments", ["confirmed_by"]
    )
    op.create_index(
        "ix_completion_adjustments_reversed_by",
        "completion_adjustments",
        ["reversed_by"],
        postgresql_where=sa.text("reversed_by IS NOT NULL"),
    )

    # ------------------------------------------------------------------
    # 9. loan_status_history (append-only)
    # ------------------------------------------------------------------
    op.create_table(
        "loan_status_history",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("loan_id", sa.BigInteger(), nullable=False),
        sa.Column("from_status", sa.Text(), nullable=True),
        sa.Column("to_status", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column(
            "metadata",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("changed_by", sa.BigInteger(), nullable=False),
        sa.Column(
            "changed_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "from_status IS NULL OR from_status IN ('ACTIVE', 'COMPLETED')",
            name="ck_loan_status_history_from_status_enum",
        ),
        sa.CheckConstraint(
            "to_status IN ('ACTIVE', 'COMPLETED')",
            name="ck_loan_status_history_to_status_enum",
        ),
        sa.CheckConstraint(
            "from_status IS DISTINCT FROM to_status",
            name="ck_loan_status_history_transition",
        ),
        sa.ForeignKeyConstraint(
            ["loan_id"],
            ["loans.id"],
            name="fk_loan_status_history_loan_id_loans",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["changed_by"],
            ["users.id"],
            name="fk_loan_status_history_changed_by_users",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_loan_status_history"),
    )
    op.create_index(
        "ix_loan_status_history_loan_changed",
        "loan_status_history",
        ["loan_id", sa.text("changed_at DESC"), sa.text("id DESC")],
    )
    op.create_index("ix_loan_status_history_changed_by", "loan_status_history", ["changed_by"])

    # ------------------------------------------------------------------
    # 10. audit_logs (append-only)
    # ------------------------------------------------------------------
    op.create_table(
        "audit_logs",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("entity_type", sa.Text(), nullable=False),
        sa.Column("entity_id", sa.BigInteger(), nullable=True),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("actor_user_id", sa.BigInteger(), nullable=True),
        sa.Column("request_id", sa.Text(), nullable=True),
        sa.Column("ip_address", postgresql.INET(), nullable=True),
        sa.Column("user_agent", sa.Text(), nullable=True),
        sa.Column("old_values", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("new_values", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["actor_user_id"],
            ["users.id"],
            name="fk_audit_logs_actor_user_id_users",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_audit_logs"),
    )
    op.create_index(
        "ix_audit_logs_entity_created",
        "audit_logs",
        ["entity_type", "entity_id", sa.text("created_at DESC")],
    )
    op.create_index(
        "ix_audit_logs_created_id",
        "audit_logs",
        [sa.text("created_at DESC"), sa.text("id DESC")],
    )
    op.create_index(
        "ix_audit_logs_actor_created",
        "audit_logs",
        ["actor_user_id", sa.text("created_at DESC")],
        postgresql_where=sa.text("actor_user_id IS NOT NULL"),
    )

    # ------------------------------------------------------------------
    # 11. idempotency_keys
    # ------------------------------------------------------------------
    op.create_table(
        "idempotency_keys",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("idempotency_key", sa.Text(), nullable=False),
        sa.Column("method", sa.Text(), nullable=False),
        sa.Column("endpoint", sa.Text(), nullable=False),
        sa.Column("request_hash", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default=sa.text("'IN_PROGRESS'"), nullable=False),
        sa.Column("response_status_code", sa.Integer(), nullable=True),
        sa.Column("response_body", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("resource_type", sa.Text(), nullable=True),
        sa.Column("resource_id", sa.BigInteger(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "length(btrim(idempotency_key)) BETWEEN 16 AND 128",
            name="ck_idempotency_keys_key_len",
        ),
        sa.CheckConstraint("length(request_hash) = 64", name="ck_idempotency_keys_request_hash_len"),
        sa.CheckConstraint(
            "status IN ('IN_PROGRESS', 'COMPLETED', 'FAILED')",
            name="ck_idempotency_keys_status_enum",
        ),
        sa.CheckConstraint(
            "expires_at > created_at",
            name="ck_idempotency_keys_expires_after_created",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_idempotency_keys_user_id_users",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_idempotency_keys"),
    )
    op.create_index(
        "uq_idempotency_keys_user_key",
        "idempotency_keys",
        ["user_id", "idempotency_key"],
        unique=True,
    )
    op.create_index("ix_idempotency_keys_expires_at", "idempotency_keys", ["expires_at"])

    # ------------------------------------------------------------------
    # 12. Append-only immutability triggers (financial history safety)
    # ------------------------------------------------------------------
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.prevent_mutation()
        RETURNS trigger
        LANGUAGE plpgsql
        AS $$
        BEGIN
            RAISE EXCEPTION 'Table % is append-only; % is prohibited.', TG_TABLE_NAME, TG_OP;
        END;
        $$;

        CREATE TRIGGER trg_audit_logs_append_only
            BEFORE UPDATE OR DELETE ON public.audit_logs
            FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

        CREATE TRIGGER trg_loan_status_history_append_only
            BEFORE UPDATE OR DELETE ON public.loan_status_history
            FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

        CREATE TRIGGER trg_collection_entries_no_delete
            BEFORE DELETE ON public.collection_entries
            FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

        CREATE TRIGGER trg_completion_adjustments_no_delete
            BEFORE DELETE ON public.completion_adjustments
            FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();
        """
    )

    # ------------------------------------------------------------------
    # 13. Mandatory Row-Level Security lockdown (zero anon/authenticated policies)
    # ------------------------------------------------------------------
    for table in _ALL_TABLES:
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;")

    # Also lock down alembic_version if already created by Alembic.
    op.execute(
        """
        DO $$
        BEGIN
            IF to_regclass('public.alembic_version') IS NOT NULL THEN
                ALTER TABLE public.alembic_version ENABLE ROW LEVEL SECURITY;
            END IF;
        END $$;
        """
    )

    # Explicit revoke on all created objects (including sequences/functions) for Supabase roles.
    op.execute(
        """
        DO $$
        BEGIN
            REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
            REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
            REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
                REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
                REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
                REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
                REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM authenticated;
            END IF;
        END $$;
        """
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS trg_completion_adjustments_no_delete ON public.completion_adjustments;")
    op.execute("DROP TRIGGER IF EXISTS trg_collection_entries_no_delete ON public.collection_entries;")
    op.execute("DROP TRIGGER IF EXISTS trg_loan_status_history_append_only ON public.loan_status_history;")
    op.execute("DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON public.audit_logs;")
    op.execute("DROP FUNCTION IF EXISTS public.prevent_mutation();")

    for table in reversed(_ALL_TABLES):
        op.drop_table(table)
