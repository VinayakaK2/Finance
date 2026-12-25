import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { PhoneticTransliterationInput } from "@/components/kannada/PhoneticTransliterationInput";

describe("PhoneticTransliterationInput", () => {
  it("opens Kannada suggestions, commits on Enter without submitting parent form, and captures alias", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    const onAlias = vi.fn();

    function Wrapper() {
      const [val, setVal] = React.useState("");
      return (
        <form onSubmit={onSubmit}>
          <PhoneticTransliterationInput
            id="kn-name"
            label="Borrower Name"
            value={val}
            onChange={setVal}
            onAliasCapture={onAlias}
          />
          <button type="submit">Save</button>
        </form>
      );
    }

    render(<Wrapper />);
    const input = screen.getByRole("combobox", { name: /Borrower Name/ });
    await user.type(input, "ramesh");

    const listbox = screen.getByRole("listbox");
    expect(listbox).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /ರಮೇಶ್/ })).toBeInTheDocument();

    // Enter commits Kannada candidate and does NOT submit parent form
    await user.keyboard("{Enter}");
    expect(input).toHaveValue("ರಮೇಶ್");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onAlias).toHaveBeenCalledWith("ramesh");
  });

  it("respects EN mode toggle and IME keyCode 229 pass-through", async () => {
    const user = userEvent.setup();
    function Wrapper() {
      const [val, setVal] = React.useState("");
      return (
        <PhoneticTransliterationInput
          id="kn-ime"
          label="Extra Name"
          value={val}
          onChange={setVal}
        />
      );
    }
    render(<Wrapper />);

    // Toggle to EN mode
    await user.click(screen.getByRole("button", { name: "EN" }));
    const input = screen.getByRole("combobox", { name: /Extra Name/ });
    await user.type(input, "hotel");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    // Switch back to KN and verify keyCode 229 IME event is ignored
    await user.click(screen.getByRole("button", { name: "KN" }));
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(input).toHaveValue("hotel");
  });
});
