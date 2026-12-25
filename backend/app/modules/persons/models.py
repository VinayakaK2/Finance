from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Text,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class Person(Base):
    __tablename__ = "persons"
    __table_args__ = (
        CheckConstraint("length(btrim(name_kn)) >= 1", name="name_kn_nonempty"),
        CheckConstraint(
            "extra_name IS NULL OR length(btrim(extra_name)) >= 1",
            name="extra_name_nonempty",
        ),
        CheckConstraint("version >= 1", name="version_pos"),
        Index("ix_persons_created_by", "created_by"),
        Index(
            "ix_persons_created_at_id",
            text("created_at DESC"),
            text("id DESC"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    name_kn: Mapped[str] = mapped_column(Text, nullable=False)
    extra_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    search_alias: Mapped[str | None] = mapped_column(Text, nullable=True)
    search_text: Mapped[str] = mapped_column(
        Text,
        Computed(
            "lower(name_kn || ' ' || coalesce(extra_name, '') || ' ' || coalesce(search_alias, ''))",
            persisted=True,
        ),
        nullable=False,
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    created_by: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
