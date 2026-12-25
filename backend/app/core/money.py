from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Annotated, Any

from pydantic import BeforeValidator, PlainSerializer
from pydantic_core import PydanticCustomError

TWO_PLACES = Decimal("0.01")
ZERO = Decimal("0.00")
MAX_MONEY = Decimal("999999999999.99")
MAX_PCT = Decimal("100.00")


def _parse_strict_decimal(value: Any, *, field_label: str = "amount") -> Decimal:
    """Parse strict base-10 Decimal from str/int/Decimal while rejecting floats and bools."""
    if isinstance(value, bool):
        raise PydanticCustomError(
            "invalid_decimal",
            f"Boolean value is not valid for {field_label}.",
        )
    if isinstance(value, float):
        raise PydanticCustomError(
            "invalid_decimal",
            f"Raw JSON floating-point number is forbidden for {field_label}; send a decimal string.",
        )
    if isinstance(value, Decimal):
        dec = value
    elif isinstance(value, int):
        dec = Decimal(value)
    elif isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            raise PydanticCustomError("value_error", f"{field_label} cannot be blank.")
        # Reject scientific notation or underscores that confuse financial input
        if any(ch in stripped for ch in ("e", "E", "_", ",")):
            raise PydanticCustomError(
                "value_error",
                f"{field_label} must be a plain decimal string without commas or exponents.",
            )
        try:
            dec = Decimal(stripped)
        except InvalidOperation as exc:
            raise PydanticCustomError(
                "value_error",
                f"{field_label} must be a valid decimal number.",
            ) from exc
    else:
        raise PydanticCustomError(
            "invalid_decimal",
            f"{field_label} must be a decimal string or integer.",
        )

    if not dec.is_finite():
        raise PydanticCustomError("value_error", f"{field_label} must be finite.")

    # Reject > 2 decimal places rather than silently rounding client input
    exp = dec.normalize().as_tuple().exponent
    if isinstance(exp, int) and exp < -2:
        raise PydanticCustomError(
            "value_error",
            f"{field_label} may have at most 2 decimal places.",
        )

    return dec.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def _validate_positive_money(value: Any) -> Decimal:
    dec = _parse_strict_decimal(value, field_label="amount")
    if dec <= ZERO:
        raise PydanticCustomError("value_error", "Amount must be greater than 0.00.")
    if dec > MAX_MONEY:
        raise PydanticCustomError("value_error", "Amount exceeds maximum allowed value.")
    return dec


def _validate_non_negative_money(value: Any) -> Decimal:
    dec = _parse_strict_decimal(value, field_label="amount")
    if dec < ZERO:
        raise PydanticCustomError("value_error", "Amount cannot be negative.")
    if dec > MAX_MONEY:
        raise PydanticCustomError("value_error", "Amount exceeds maximum allowed value.")
    return dec


def _validate_deduction_pct(value: Any) -> Decimal:
    dec = _parse_strict_decimal(value, field_label="percentage")
    if dec < ZERO or dec >= MAX_PCT:
        raise PydanticCustomError(
            "value_error",
            "Deduction percentage must be >= 0.00 and < 100.00.",
        )
    return dec


def _validate_daily_pct(value: Any) -> Decimal:
    dec = _parse_strict_decimal(value, field_label="percentage")
    if dec <= ZERO or dec > MAX_PCT:
        raise PydanticCustomError(
            "value_error",
            "Daily percentage must be > 0.00 and <= 100.00.",
        )
    return dec


def format_decimal(value: Decimal | None) -> str:
    """Serialize Decimal as fixed 2-decimal string (never float)."""
    if value is None:
        return "0.00"
    return str(value.quantize(TWO_PLACES, rounding=ROUND_HALF_UP))


PositiveMoney = Annotated[
    Decimal,
    BeforeValidator(_validate_positive_money),
    PlainSerializer(format_decimal, return_type=str),
]
NonNegativeMoney = Annotated[
    Decimal,
    BeforeValidator(_validate_non_negative_money),
    PlainSerializer(format_decimal, return_type=str),
]
DeductionPct = Annotated[
    Decimal,
    BeforeValidator(_validate_deduction_pct),
    PlainSerializer(format_decimal, return_type=str),
]
DailyPct = Annotated[
    Decimal,
    BeforeValidator(_validate_daily_pct),
    PlainSerializer(format_decimal, return_type=str),
]
DecimalStr = Annotated[
    Decimal,
    PlainSerializer(format_decimal, return_type=str),
]
