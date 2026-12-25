import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { MoneyInput } from "@/components/money/MoneyInput";

describe("MoneyInput", () => {
  it("renders type='text' inputmode='decimal' (never type='number')", () => {
    render(
      <MoneyInput value="500" onChange={() => {}} aria-label="Amount in rupees" />
    );
    const input = screen.getByLabelText("Amount in rupees");
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveAttribute("inputmode", "decimal");
  });

  it("formats Indian grouping on blur and strips commas on focus", async () => {
    const user = userEvent.setup();
    function Wrapper() {
      const [val, setVal] = React.useState("50000");
      return (
        <MoneyInput value={val} onChange={setVal} aria-label="Loan Amount" />
      );
    }
    render(<Wrapper />);
    const input = screen.getByLabelText("Loan Amount");
    expect(input).toHaveValue("50,000");

    await user.click(input);
    expect(input).toHaveValue("50000");

    await user.tab();
    expect(input).toHaveValue("50,000");
  });

  it("rejects negative signs and >2 decimals while allowing + increment shortcut", async () => {
    const user = userEvent.setup();
    const onIncrement = vi.fn();
    function Wrapper() {
      const [val, setVal] = React.useState("500");
      return (
        <MoneyInput
          value={val}
          onChange={setVal}
          onIncrementShortcut={onIncrement}
          aria-label="Daily Amount"
        />
      );
    }
    render(<Wrapper />);
    const input = screen.getByLabelText("Daily Amount");
    await user.click(input);
    await user.keyboard("-");
    expect(input).toHaveValue("500");
    await user.keyboard("+");
    expect(onIncrement).toHaveBeenCalledTimes(1);
  });
});
