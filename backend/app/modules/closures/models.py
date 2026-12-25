from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Numeric,
    Text,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class CompletionAdjustment(Base):
    __tablename__ = "completion_adjustments"
    __table_args__ = (
        CheckConstraint(
            "repayment_target_snapshot > 0 AND repayment_target_snapshot = round(repayment_target_snapshot, 2)",
            name="target_pos",
        ),
        CheckConstraint(
            "recorded_collected_snapshot >= 0 AND recorded_collected_snapshot = round(recorded_collected_snapshot, 2)",
            name="recorded_nonneg",
        ),
        CheckConstraint(
            "adjustment_amount >= 0 AND adjustment_amount = round(adjustment_amount, 2)",
            name="adjustment_nonneg",
        ),
        CheckConstraint(
            "recorded_collected_snapshot + adjustment_amount = repayment_target_snapshot",
            name="balance",
        ),
        CheckConstraint("length(btrim(reason)) >= 3", name="reason_min_len"),
        CheckConstraint(
            "(is_active = true AND reversed_at IS NULL AND reversed_by IS NULL AND reversal_reason IS NULL) "
            "OR (is_active = false AND reversed_at IS NOT NULL AND reversed_by IS NOT NULL "
            "AND reversal_reason IS NOT NULL AND length(btrim(reversal_reason)) >= 3)",
            name="reversal_state",
        ),
        Index(
            "uq_completion_adjustments_active_loan",
            "loan_id",
            unique=True,
            postgresql_where=text("is_active = true"),
        ),
        Index("ix_completion_adjustments_loan_id", "loan_id", text("confirmed_at DESC")),
        Index(
            "ix_completion_adjustments_active_date",
            text("closure_date DESC"),
            text("id DESC"),
            postgresql_where=text("is_active = true"),
        ),
        Index("ix_completion_adjustments_confirmed_by", "confirmed_by"),
        Index(
            "ix_completion_adjustments_reversed_by",
            "reversed_by",
            postgresql_where=text("reversed_by IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    loan_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("loans.id", ondelete="RESTRICT"), nullable=False
    )
    closure_date: Mapped[date] = mapped_column(Date, nullable=False)
    repayment_target_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(14, 2, asdecimal=True), nullable=False
    )
    recorded_collected_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(14, 2, asdecimal=True), nullable=False
    )
    adjustment_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2, asdecimal=True), nullable=False
    )
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    confirmed_by: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    confirmed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    reversed_by: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    reversed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reversal_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
