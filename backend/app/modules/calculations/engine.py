from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_DOWN, ROUND_HALF_EVEN, ROUND_HALF_UP, Decimal

TWO_PLACES = Decimal("0.01")
ZERO = Decimal("0.00")
HUNDRED = Decimal("100.00")

_ROUNDING_MODES = {
    "ROUND_HALF_UP": ROUND_HALF_UP,
    "ROUND_DOWN": ROUND_DOWN,
    "ROUND_HALF_EVEN": ROUND_HALF_EVEN,
}


class CalculationError(ValueError):
    """Pure domain error raised on invalid financial calculation inputs."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _get_rounding(mode: str) -> str:
    rounding = _ROUNDING_MODES.get(mode)
    if rounding is None:
        raise CalculationError("INVALID_ROUNDING_MODE", f"Unsupported rounding mode: {mode}")
    return rounding


def quantize_money(value: Decimal, rounding_mode: str = "ROUND_HALF_UP") -> Decimal:
    """Quantize a Decimal value strictly to 2 decimal places (INR paise)."""
    return value.quantize(TWO_PLACES, rounding=_get_rounding(rounding_mode))


def round_to_step(
    value: Decimal,
    step: Decimal,
    rounding_mode: str = "ROUND_HALF_UP",
) -> Decimal:
    """Round value to the nearest multiple of `step` (e.g. ₹1.00 or ₹10.00)."""
    if step <= ZERO:
        raise CalculationError("INVALID_STEP", "Rounding step must be greater than 0.00.")
    rounding = _get_rounding(rounding_mode)
    units = (value / step).quantize(Decimal("1"), rounding=rounding)
    rounded = quantize_money(units * step, rounding_mode)
    if value > ZERO and rounded <= ZERO:
        return quantize_money(step, rounding_mode)
    return rounded


@dataclass(frozen=True)
class LoanTerms:
    loan_amount: Decimal
    deduction_pct: Decimal
    deduction_amount: Decimal
    disbursed_amount: Decimal
    repayment_target: Decimal
    default_daily_amount: Decimal


@dataclass(frozen=True)
class LoanBalance:
    repayment_target: Decimal
    recorded_collected: Decimal
    completion_adjustment: Decimal
    accounted_settled: Decimal
    remaining: Decimal
    collection_pct: Decimal


@dataclass(frozen=True)
class CompletionPreview:
    repayment_target: Decimal
    recorded_collected: Decimal
    proposed_adjustment: Decimal
    accounted_settled_after: Decimal
    remaining_after: Decimal
    zero_recorded_warning: bool
    overpayment_anomaly: bool


def compute_loan_terms(
    loan_amount: Decimal,
    *,
    default_deduction_pct: Decimal,
    default_daily_pct: Decimal,
    deduction_pct: Decimal | None = None,
    deduction_amount: Decimal | None = None,
    default_daily_amount_override: Decimal | None = None,
    rounding_mode: str = "ROUND_HALF_UP",
    installment_rounding_step: Decimal = Decimal("1.00"),
) -> LoanTerms:
    """Compute authoritative loan terms using upfront-deduction lending formulas.

    NEVER incorporates loan duration or elapsed days.
    """
    amt = quantize_money(loan_amount, rounding_mode)
    if amt <= ZERO:
        raise CalculationError("INVALID_LOAN_AMOUNT", "Loan amount must be greater than 0.00.")

    if deduction_pct is not None and deduction_amount is not None:
        raise CalculationError(
            "CONFLICTING_DEDUCTION_INPUTS",
            "Specify either deduction_pct or deduction_amount, not both.",
        )

    if deduction_amount is not None:
        ded_amt = quantize_money(deduction_amount, rounding_mode)
        if ded_amt < ZERO or ded_amt >= amt:
            raise CalculationError(
                "INVALID_DEDUCTION",
                "Deduction amount must be >= 0.00 and strictly less than loan amount.",
            )
        eff_pct = quantize_money((ded_amt * HUNDRED) / amt, rounding_mode)
        if eff_pct >= HUNDRED:
            # Guard extreme case where e.g. 99.999% rounds to 100.00%
            eff_pct = Decimal("99.99")
    else:
        eff_pct = quantize_money(
            default_deduction_pct if deduction_pct is None else deduction_pct,
            rounding_mode,
        )
        if eff_pct < ZERO or eff_pct >= HUNDRED:
            raise CalculationError(
                "INVALID_DEDUCTION",
                "Deduction percentage must be >= 0.00 and < 100.00.",
            )
        ded_amt = quantize_money((amt * eff_pct) / HUNDRED, rounding_mode)
        if ded_amt >= amt:
            raise CalculationError(
                "INVALID_DEDUCTION",
                "Deduction amount must be strictly less than loan amount.",
            )

    disbursed = quantize_money(amt - ded_amt, rounding_mode)
    if disbursed <= ZERO:
        raise CalculationError(
            "INVALID_DISBURSED_AMOUNT",
            "Actual disbursed amount must be greater than 0.00.",
        )

    repayment_target = amt

    if default_daily_amount_override is not None:
        daily = quantize_money(default_daily_amount_override, rounding_mode)
    else:
        raw_daily = (amt * default_daily_pct) / HUNDRED
        daily = round_to_step(raw_daily, installment_rounding_step, rounding_mode)
        if daily > repayment_target:
            daily = repayment_target

    if daily <= ZERO or daily > repayment_target:
        raise CalculationError(
            "INVALID_DAILY_AMOUNT",
            "Default daily amount must be > 0.00 and <= repayment target.",
        )

    return LoanTerms(
        loan_amount=amt,
        deduction_pct=eff_pct,
        deduction_amount=ded_amt,
        disbursed_amount=disbursed,
        repayment_target=repayment_target,
        default_daily_amount=daily,
    )


def compute_percentage(numerator: Decimal, denominator: Decimal) -> Decimal:
    """Compute exact percentage quantized to 2 decimals; returns 0.00 when denominator <= 0."""
    if denominator <= ZERO:
        return ZERO
    return quantize_money((numerator * HUNDRED) / denominator, "ROUND_HALF_UP")


def compute_loan_balance(
    repayment_target: Decimal,
    recorded_collected: Decimal,
    completion_adjustment: Decimal = ZERO,
    status: str = "ACTIVE",
) -> LoanBalance:
    """Compute authoritative loan balance strictly from entered collections and adjustments."""
    target = quantize_money(repayment_target)
    recorded = quantize_money(recorded_collected)
    adjustment = quantize_money(completion_adjustment) if status == "COMPLETED" else ZERO
    accounted = quantize_money(recorded + adjustment)

    if status == "COMPLETED":
        remaining = ZERO
        pct = Decimal("100.00")
    else:
        diff = quantize_money(target - accounted)
        remaining = diff if diff > ZERO else ZERO
        pct = compute_percentage(accounted, target)

    return LoanBalance(
        repayment_target=target,
        recorded_collected=recorded,
        completion_adjustment=adjustment,
        accounted_settled=accounted,
        remaining=remaining,
        collection_pct=pct,
    )


def compute_suggested_daily_amount(default_daily_amount: Decimal, remaining: Decimal) -> Decimal:
    """Return min(default_daily_amount, remaining) when remaining > 0 else 0.00."""
    default_amt = quantize_money(default_daily_amount)
    rem = quantize_money(remaining)
    if rem <= ZERO:
        return ZERO
    return rem if rem < default_amt else default_amt


def compute_completion_preview(
    repayment_target: Decimal,
    recorded_collected: Decimal,
) -> CompletionPreview:
    """Compute non-cash completion adjustment preview without creating fake entries."""
    target = quantize_money(repayment_target)
    recorded = quantize_money(recorded_collected)
    diff = quantize_money(target - recorded)
    overpayment = diff < ZERO
    proposed = ZERO if overpayment else diff
    return CompletionPreview(
        repayment_target=target,
        recorded_collected=recorded,
        proposed_adjustment=proposed,
        accounted_settled_after=quantize_money(recorded + proposed),
        remaining_after=ZERO,
        zero_recorded_warning=(recorded == ZERO),
        overpayment_anomaly=overpayment,
    )
