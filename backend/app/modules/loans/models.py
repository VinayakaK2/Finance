from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Computed,
    Date,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Numeric,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class Loan(Base):
    __tablename__ = "loans"
    __table_args__ = (
        CheckConstraint(
            "loan_amount > 0 AND loan_amount = round(loan_amount, 2)",
            name="loan_amount_pos",
        ),
        CheckConstraint(
            "deduction_pct >= 0 AND deduction_pct < 100",
            name="deduction_pct_range",
        ),
        CheckConstraint(
            "deduction_amount >= 0 AND deduction_amount < loan_amount AND deduction_amount = round(deduction_amount, 2)",
            name="deduction_amount_range",
        ),
        CheckConstraint(
            "disbursed_amount = loan_amount - deduction_amount AND disbursed_amount > 0",
            name="disbursed_math",
        ),
        CheckConstraint(
            "repayment_target > 0 AND repayment_target = round(repayment_target, 2)",
            name="repayment_target_pos",
        ),
        CheckConstraint(
            "default_daily_amount > 0 AND default_daily_amount <= repayment_target AND default_daily_amount = round(default_daily_amount, 2)",
            name="daily_amount_range",
        ),
        CheckConstraint(
            "expected_duration_days IS NULL OR expected_duration_days > 0",
            name="expected_duration_pos",
        ),
        CheckConstraint("status IN ('ACTIVE', 'COMPLETED')", name="status_enum"),
        CheckConstraint(
            "(status = 'ACTIVE' AND completed_at IS NULL AND completed_by IS NULL) "
            "OR (status = 'COMPLETED' AND completed_at IS NOT NULL AND completed_by IS NOT NULL)",
            name="completion_state",
        ),
        CheckConstraint("version >= 1", name="version_pos"),
        Index("uq_loans_loan_code", "loan_code", unique=True),
        Index("ix_loans_person_status_id", "person_id", "status", text("id DESC")),
        Index("ix_loans_status_date_id", "status", text("loan_date DESC"), text("id DESC")),
        Index(
            "ix_loans_active_date_id",
            text("loan_date ASC"),
            text("id ASC"),
            postgresql_where=text("status = 'ACTIVE'"),
        ),
        Index("ix_loans_created_by", "created_by"),
        Index("ix_loans_updated_by", "updated_by"),
        Index(
            "ix_loans_completed_by",
            "completed_by",
            postgresql_where=text("completed_by IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    loan_code: Mapped[str] = mapped_column(
        Text,
        Computed("'LN-' || lpad(id::text, 6, '0')", persisted=True),
        nullable=False,
    )
    person_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("persons.id", ondelete="RESTRICT"), nullable=False
    )
    loan_date: Mapped[date] = mapped_column(Date, nullable=False)
    loan_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2, asdecimal=True), nullable=False)
    deduction_pct: Mapped[Decimal] = mapped_column(Numeric(5, 2, asdecimal=True), nullable=False)
    deduction_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2, asdecimal=True), nullable=False
    )
    disbursed_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2, asdecimal=True), nullable=False
    )
    repayment_target: Mapped[Decimal] = mapped_column(
        Numeric(14, 2, asdecimal=True), nullable=False
    )
    default_daily_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2, asdecimal=True), nullable=False
    )
    expected_duration_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("'ACTIVE'"))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_by: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    created_by: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    updated_by: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )


class LoanStatusHistory(Base):
    __tablename__ = "loan_status_history"
    __table_args__ = (
        CheckConstraint(
            "from_status IS NULL OR from_status IN ('ACTIVE', 'COMPLETED')",
            name="from_status_enum",
        ),
        CheckConstraint("to_status IN ('ACTIVE', 'COMPLETED')", name="to_status_enum"),
        CheckConstraint("from_status IS DISTINCT FROM to_status", name="transition"),
        Index(
            "ix_loan_status_history_loan_changed",
            "loan_id",
            text("changed_at DESC"),
            text("id DESC"),
        ),
        Index("ix_loan_status_history_changed_by", "changed_by"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    loan_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("loans.id", ondelete="RESTRICT"), nullable=False
    )
    from_status: Mapped[str | None] = mapped_column(Text, nullable=True)
    to_status: Mapped[str] = mapped_column(Text, nullable=False)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata", JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    changed_by: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
