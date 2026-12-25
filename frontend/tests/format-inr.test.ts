import { describe, expect, it } from "vitest";
import {
  addMoney,
  computeLoanPreview,
  formatInr,
  formatPct,
  formatSignedInr,
  groupIndianDigits,
  paiseToWireString,
  parseMoneyToPaise,
  parsePositiveRupeeInput,
  subtractMoney,
} from "@/lib/format-inr";

describe("format-inr (zero-float BigInt paise)", () => {
  it("groups Indian numbering system accurately", () => {
    expect(groupIndianDigits("500")).toBe("500");
    expect(groupIndianDigits("1000")).toBe("1,000");
    expect(groupIndianDigits("50000")).toBe("50,000");
    expect(groupIndianDigits("100000")).toBe("1,00,000");
    expect(groupIndianDigits("1250000")).toBe("12,50,000");
    expect(groupIndianDigits("10000000")).toBe("1,00,00,000");
  });

  it("formats INR values cleanly without trailing .00 on whole rupees", () => {
    expect(formatInr("50000.00")).toBe("₹50,000");
    expect(formatInr("1250000.00")).toBe("₹12,50,000");
    expect(formatInr("50000.50")).toBe("₹50,000.50");
    expect(formatInr("50000.05")).toBe("₹50,000.05");
    expect(formatInr("0.00")).toBe("₹0");
    expect(formatInr("-4500.00")).toBe("−₹4,500");
    expect(formatInr(null)).toBe("—");
    expect(formatInr(undefined)).toBe("—");
    expect(formatInr("")).toBe("—");
  });

  it("formats signed diffs for audit logs", () => {
    expect(formatSignedInr("500.00")).toBe("+₹500");
    expect(formatSignedInr("-4500.00")).toBe("−₹4,500");
    expect(formatSignedInr("0.00")).toBe("₹0");
  });

  it("formats percentages cleanly without unnecessary trailing zeros", () => {
    expect(formatPct("30.00")).toBe("30%");
    expect(formatPct("37.60")).toBe("37.6%");
    expect(formatPct("37.65")).toBe("37.65%");
    expect(formatPct("100.00")).toBe("100%");
    expect(formatPct("0.00")).toBe("0%");
    expect(formatPct(null)).toBe("—");
  });

  it("avoids floating-point drift on decimal arithmetic", () => {
    expect(addMoney("0.10", "0.20")).toBe("0.30");
    expect(subtractMoney("50000.00", "40000.00")).toBe("10000.00");
    expect(parseMoneyToPaise("1,00,000.50")).toBe(10000050n);
    expect(paiseToWireString(10000050n)).toBe("100000.50");
    expect(parsePositiveRupeeInput("-500")).toBeNull();
    expect(parsePositiveRupeeInput("500.123")).toBeNull();
    expect(parsePositiveRupeeInput("₹1,500.5")).toBe(150050n);
  });

  it("computes loan previews using exact BigInt paise ROUND_HALF_UP", () => {
    const p1 = computeLoanPreview({
      loanAmountRaw: "50000",
      deductionMode: "PERCENT",
      deductionValueRaw: "10",
      dailyRulePctRaw: "1.00",
    });
    expect(p1).not.toBeNull();
    expect(p1!.isValid).toBe(true);
    expect(p1!.deductionAmountPaise).toBe(500000n);
    expect(p1!.disbursedAmountPaise).toBe(4500000n);
    expect(p1!.suggestedDailyPaise).toBe(50000n);

    // Flat deduction mode
    const p2 = computeLoanPreview({
      loanAmountRaw: "10000",
      deductionMode: "AMOUNT",
      deductionValueRaw: "750",
    });
    expect(p2!.deductionAmountPaise).toBe(75000n);
    expect(p2!.disbursedAmountPaise).toBe(925000n);
    expect(p2!.deductionPctDisplay).toBe("7.5%");

    // Non-multiple of ₹100 (₹555 * 10% = ₹55.50)
    const p3 = computeLoanPreview({
      loanAmountRaw: "555",
      deductionMode: "PERCENT",
      deductionValueRaw: "10",
    });
    expect(p3!.deductionAmountPaise).toBe(5550n);
    expect(p3!.disbursedAmountPaise).toBe(49950n);

    // Invalid deduction >= loan amount
    const p4 = computeLoanPreview({
      loanAmountRaw: "1000",
      deductionMode: "AMOUNT",
      deductionValueRaw: "1000",
    });
    expect(p4!.isValid).toBe(false);
  });
});
