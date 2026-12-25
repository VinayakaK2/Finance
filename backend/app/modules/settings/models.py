from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    Text,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class BusinessSettings(Base):
    __tablename__ = "business_settings"
    __table_args__ = (
        CheckConstraint("id = 1", name="singleton"),
        CheckConstraint("length(btrim(business_name)) >= 1", name="business_name_nonempty"),
        CheckConstraint(
            "default_deduction_pct >= 0 AND default_deduction_pct < 100",
            name="deduction_pct_range",
        ),
        CheckConstraint(
            "default_daily_pct > 0 AND default_daily_pct <= 100",
            name="daily_pct_range",
        ),
        CheckConstraint("timezone = 'Asia/Kolkata'", name="timezone_ist"),
        CheckConstraint("currency_code = 'INR'", name="currency_inr"),
        CheckConstraint(
            "rounding_mode IN ('ROUND_HALF_UP', 'ROUND_DOWN', 'ROUND_HALF_EVEN')",
            name="rounding_mode_enum",
        ),
        CheckConstraint(
            "installment_rounding_step > 0 AND installment_rounding_step = round(installment_rounding_step, 2)",
            name="rounding_step_pos",
        ),
        CheckConstraint(
            "default_kannada_input_mode IN ('PHONETIC', 'NATIVE')",
            name="kannada_mode_enum",
        ),
        CheckConstraint(
            "max_backdate_days IS NULL OR max_backdate_days > 0",
            name="max_backdate_days_pos",
        ),
        CheckConstraint("version >= 1", name="version_pos"),
        Index(
            "ix_business_settings_updated_by",
            "updated_by",
            postgresql_where=text("updated_by IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, server_default=text("1"))
    business_name: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'Finance Ledger'")
    )
    default_deduction_pct: Mapped[Decimal] = mapped_column(
        Numeric(5, 2, asdecimal=True), nullable=False, server_default=text("10.00")
    )
    default_daily_pct: Mapped[Decimal] = mapped_column(
        Numeric(5, 2, asdecimal=True), nullable=False, server_default=text("1.00")
    )
    timezone: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'Asia/Kolkata'")
    )
    currency_code: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("'INR'"))
    rounding_mode: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'ROUND_HALF_UP'")
    )
    installment_rounding_step: Mapped[Decimal] = mapped_column(
        Numeric(14, 2, asdecimal=True), nullable=False, server_default=text("1.00")
    )
    allow_overpayment_override: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    allow_reopen_completed_loan: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    default_kannada_input_mode: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'PHONETIC'")
    )
    max_backdate_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    updated_by: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
