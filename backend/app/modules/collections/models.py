from __future__ import annotations

import uuid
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
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class CollectionEntry(Base):
    __tablename__ = "collection_entries"
    __table_args__ = (
        CheckConstraint("status IN ('PAID', 'NOT_PAID')", name="status_enum"),
        CheckConstraint(
            "((status = 'NOT_PAID' AND amount = 0) OR (status = 'PAID' AND amount > 0)) "
            "AND amount = round(amount, 2)",
            name="amount_status",
        ),
        CheckConstraint(
            "default_amount_snapshot > 0 AND default_amount_snapshot = round(default_amount_snapshot, 2)",
            name="default_snapshot_pos",
        ),
        CheckConstraint("entry_source IN ('DAILY', 'BACKDATED', 'CORRECTION')", name="source_enum"),
        CheckConstraint(
            "(entry_source <> 'CORRECTION') OR "
            "(supersedes_entry_id IS NOT NULL AND reason IS NOT NULL AND length(btrim(reason)) >= 3)",
            name="correction_fields",
        ),
        CheckConstraint(
            "(entry_source <> 'BACKDATED') OR (is_backdated = true)",
            name="backdated_source",
        ),
        CheckConstraint(
            "supersedes_entry_id IS DISTINCT FROM id AND superseded_by_id IS DISTINCT FROM id",
            name="no_self_supersede",
        ),
        CheckConstraint(
            "is_active = false OR superseded_by_id IS NULL",
            name="active_not_superseded",
        ),
        Index(
            "uq_collection_entries_active_loan_date",
            "loan_id",
            text("collection_date DESC"),
            unique=True,
            postgresql_where=text("is_active = true"),
        ),
        Index("uq_collection_entries_idempotency_key", "idempotency_key", unique=True),
        Index(
            "uq_collection_entries_supersedes",
            "supersedes_entry_id",
            unique=True,
            postgresql_where=text("supersedes_entry_id IS NOT NULL"),
        ),
        Index(
            "uq_collection_entries_superseded_by",
            "superseded_by_id",
            unique=True,
            postgresql_where=text("superseded_by_id IS NOT NULL"),
        ),
        Index(
            "ix_collection_entries_loan_date_all",
            "loan_id",
            text("collection_date DESC"),
            text("id DESC"),
        ),
        Index(
            "ix_collection_entries_active_paid_cov",
            "loan_id",
            postgresql_include=["amount"],
            postgresql_where=text("is_active = true AND status = 'PAID'"),
        ),
        Index(
            "ix_collection_entries_active_date_id",
            text("collection_date DESC"),
            text("id DESC"),
            postgresql_where=text("is_active = true"),
        ),
        Index(
            "ix_collection_entries_not_paid_date",
            text("collection_date DESC"),
            "loan_id",
            postgresql_where=text("is_active = true AND status = 'NOT_PAID'"),
        ),
        Index(
            "ix_collection_entries_created_at_id",
            text("created_at DESC"),
            text("id DESC"),
        ),
        Index("ix_collection_entries_created_by", "created_by"),
        Index(
            "ix_collection_entries_submission_id",
            "client_submission_id",
            postgresql_where=text("client_submission_id IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    loan_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("loans.id", ondelete="RESTRICT"), nullable=False
    )
    collection_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2, asdecimal=True), nullable=False)
    default_amount_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(14, 2, asdecimal=True), nullable=False
    )
    entry_source: Mapped[str] = mapped_column(Text, nullable=False)
    is_backdated: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    client_submission_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    idempotency_key: Mapped[str] = mapped_column(Text, nullable=False)
    supersedes_entry_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("collection_entries.id", ondelete="RESTRICT"), nullable=True
    )
    superseded_by_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("collection_entries.id", ondelete="RESTRICT"), nullable=True
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_by: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
