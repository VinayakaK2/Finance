from __future__ import annotations

import subprocess
import sys
from decimal import Decimal

import pytest

from app.modules.calculations.engine import (
    CalculationError,
    compute_completion_preview,
    compute_loan_balance,
    compute_loan_terms,
    compute_percentage,
    compute_suggested_daily_amount,
    round_to_step,
)


def test_calculations_module_has_zero_db_or_http_imports() -> None:
    """Enforce architectural rule: calculations engine is a pure leaf module."""
    code = (
        "import sys; "
        "import app.modules.calculations.engine; "
        "forbidden = {'sqlalchemy', 'fastapi', 'psycopg', 'app.core.db', 'starlette'}; "
        "found = sorted(m for m in forbidden if any(k == m or k.startswith(m + '.') for k in sys.modules)); "
        "assert not found, f'Forbidden imports loaded: {found}'"
    )
    proc = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=False)
    assert proc.returncode == 0, proc.stderr


@pytest.mark.parametrize(
    ("loan_amt", "expected_ded", "expected_disb", "expected_daily"),
    [
        ("50000.00", "5000.00", "45000.00", "500.00"),
        ("10000.00", "1000.00", "9000.00", "100.00"),
        ("100000.00", "10000.00", "90000.00", "1000.00"),
    ],
)
def test_compute_loan_terms_confirmed_examples(
    loan_amt: str, expected_ded: str, expected_disb: str, expected_daily: str
) -> None:
    terms = compute_loan_terms(
        Decimal(loan_amt),
        default_deduction_pct=Decimal("10.00"),
        default_daily_pct=Decimal("1.00"),
    )
    assert terms.deduction_amount == Decimal(expected_ded)
    assert terms.disbursed_amount == Decimal(expected_disb)
    assert terms.repayment_target == Decimal(loan_amt)
    assert terms.default_daily_amount == Decimal(expected_daily)
    assert terms.deduction_amount + terms.disbursed_amount == terms.loan_amount


def test_compute_loan_terms_fractional_and_rounding_ec06_ec35() -> None:
    terms = compute_loan_terms(
        Decimal("10125.00"),
        default_deduction_pct=Decimal("10.00"),
        default_daily_pct=Decimal("1.00"),
        deduction_pct=Decimal("7.50"),
    )
    # 10125 * 7.5% = 759.375 -> ROUND_HALF_UP -> 759.38
    assert terms.deduction_amount == Decimal("759.38")
    assert terms.disbursed_amount == Decimal("9365.62")
    assert terms.deduction_amount + terms.disbursed_amount == Decimal("10125.00")
    assert terms.default_daily_amount == Decimal("101.00")

    terms_step10 = compute_loan_terms(
        Decimal("33333.33"),
        default_deduction_pct=Decimal("10.00"),
        default_daily_pct=Decimal("1.00"),
        installment_rounding_step=Decimal("10.00"),
    )
    assert terms_step10.deduction_amount == Decimal("3333.33")
    assert terms_step10.disbursed_amount == Decimal("30000.00")
    assert terms_step10.default_daily_amount == Decimal("330.00")


def test_compute_loan_terms_fixed_deduction_amount_and_errors() -> None:
    terms = compute_loan_terms(
        Decimal("50000.00"),
        default_deduction_pct=Decimal("10.00"),
        default_daily_pct=Decimal("1.00"),
        deduction_amount=Decimal("4000.00"),
        default_daily_amount_override=Decimal("600.00"),
    )
    assert terms.deduction_pct == Decimal("8.00")
    assert terms.disbursed_amount == Decimal("46000.00")
    assert terms.default_daily_amount == Decimal("600.00")

    with pytest.raises(CalculationError) as exc1:
        compute_loan_terms(
            Decimal("50000.00"),
            default_deduction_pct=Decimal("10.00"),
            default_daily_pct=Decimal("1.00"),
            deduction_pct=Decimal("10.00"),
            deduction_amount=Decimal("5000.00"),
        )
    assert exc1.value.code == "CONFLICTING_DEDUCTION_INPUTS"

    with pytest.raises(CalculationError):
        compute_loan_terms(
            Decimal("50000.00"),
            default_deduction_pct=Decimal("10.00"),
            default_daily_pct=Decimal("1.00"),
            deduction_amount=Decimal("50000.00"),
        )

    with pytest.raises(CalculationError):
        compute_loan_terms(
            Decimal("0.00"),
            default_deduction_pct=Decimal("10.00"),
            default_daily_pct=Decimal("1.00"),
        )


def test_round_to_step_positive_floor_and_modes() -> None:
    assert round_to_step(Decimal("0.20"), Decimal("1.00"), "ROUND_HALF_UP") == Decimal("1.00")
    assert round_to_step(Decimal("12.50"), Decimal("1.00"), "ROUND_HALF_EVEN") == Decimal("12.00")
    assert round_to_step(Decimal("12.50"), Decimal("1.00"), "ROUND_HALF_UP") == Decimal("13.00")
    assert round_to_step(Decimal("12.90"), Decimal("1.00"), "ROUND_DOWN") == Decimal("12.00")


def test_balance_completion_and_portfolio_invariant_examples() -> None:
    # Active: 500 + 500 + 0 + 700 = 1700 on 50,000 -> 3.40%
    b_active = compute_loan_balance(Decimal("50000.00"), Decimal("1700.00"), status="ACTIVE")
    assert b_active.accounted_settled == Decimal("1700.00")
    assert b_active.remaining == Decimal("48300.00")
    assert b_active.collection_pct == Decimal("3.40")

    # Completed: 40,000 recorded + 10,000 adjustment = 50,000 settled, 0 remaining, 100%
    b_done = compute_loan_balance(
        Decimal("50000.00"),
        Decimal("40000.00"),
        Decimal("10000.00"),
        status="COMPLETED",
    )
    assert b_done.recorded_collected == Decimal("40000.00")
    assert b_done.completion_adjustment == Decimal("10000.00")
    assert b_done.accounted_settled == Decimal("50000.00")
    assert b_done.remaining == Decimal("0.00")
    assert b_done.collection_pct == Decimal("100.00")

    # Division by zero guard
    assert compute_percentage(Decimal("100.00"), Decimal("0.00")) == Decimal("0.00")

    # Final installment smaller than default (EC-08)
    assert compute_suggested_daily_amount(Decimal("500.00"), Decimal("300.00")) == Decimal("300.00")
    assert compute_suggested_daily_amount(Decimal("500.00"), Decimal("0.00")) == Decimal("0.00")

    # Completion previews
    p_zero = compute_completion_preview(Decimal("50000.00"), Decimal("0.00"))
    assert p_zero.zero_recorded_warning is True
    assert p_zero.overpayment_anomaly is False
    assert p_zero.proposed_adjustment == Decimal("50000.00")

    p_over = compute_completion_preview(Decimal("50000.00"), Decimal("51000.00"))
    assert p_over.overpayment_anomaly is True
    assert p_over.proposed_adjustment == Decimal("0.00")

    # Repeat 100x 33.33 exact sum (EC-35)
    assert sum((Decimal("33.33") for _ in range(100)), Decimal("0.00")) == Decimal("3333.00")
