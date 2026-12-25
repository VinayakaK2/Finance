"use client";

import * as React from "react";
import { cn } from "@/lib/cn";
import {
  formatRupeeInputDisplay,
  paiseToPlainRupeeInput,
  parsePositiveRupeeInput,
  stripMoneyFormatting,
} from "@/lib/format-inr";

export interface MoneyInputProps {
  id?: string;
  name?: string;
  value: string;
  onChange: (nextRaw: string) => void;
  onBlur?: () => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onIncrementShortcut?: () => void;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  placeholder?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  autoFocus?: boolean;
  compact?: boolean;
  className?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}

/**
 * Accessible INR currency input:
 * - Strictly type="text" with inputMode="decimal" (NEVER type="number", which lets
 *   accidental scroll-wheel events silently alter rupee amounts).
 * - Strips commas on focus; displays Indian grouping on blur (e.g. 50000 -> 50,000).
 * - Rejects negative signs and >2 decimal places during typing.
 * - Optional `+`/`=` shortcut for fast Daily Collection incrementing.
 */
export function MoneyInput({
  id,
  name,
  value,
  onChange,
  onBlur,
  onKeyDown,
  onIncrementShortcut,
  disabled = false,
  readOnly = false,
  required = false,
  placeholder = "0",
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
  autoFocus = false,
  compact = false,
  className,
  inputRef,
}: MoneyInputProps) {
  const [focused, setFocused] = React.useState(false);

  const displayedValue = focused ? value : formatRupeeInputDisplay(value);

  const handleFocus = () => {
    setFocused(true);
    const stripped = stripMoneyFormatting(value);
    if (stripped !== value) {
      onChange(stripped);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    const cleaned = stripMoneyFormatting(value);
    const paise = parsePositiveRupeeInput(cleaned);
    if (paise !== null) {
      onChange(paiseToPlainRupeeInput(paise));
    }
    onBlur?.();
  };

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    // Allow empty string or valid non-negative digits with up to 2 decimal places
    const cleaned = raw.replaceAll(",", "").replace(/^₹\s*/, "");
    if (cleaned === "" || /^\d*(?:\.\d{0,2})?$/.test(cleaned)) {
      onChange(cleaned);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (onIncrementShortcut && (event.key === "+" || event.key === "=") && !disabled && !readOnly) {
      event.preventDefault();
      onIncrementShortcut();
      return;
    }
    onKeyDown?.(event);
  };

  return (
    <div
      className={cn(
        "relative flex items-center rounded-[var(--radius-md)] border bg-[var(--color-bg-surface)] transition-colors",
        ariaInvalid
          ? "border-[var(--color-err-border)] ring-1 ring-[var(--color-err-border)]"
          : "border-[var(--color-border-control)] hover:border-[var(--color-border-strong)] focus-within:border-[var(--color-accent-blue)] focus-within:ring-2 focus-within:ring-[var(--color-accent-blue)]/20",
        (disabled || readOnly) && "bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)]",
        compact ? "h-9" : "h-10",
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "select-none pl-2.5 pr-1 text-sm font-medium text-[var(--color-text-muted)]",
          compact && "pl-2 text-xs"
        )}
      >
        ₹
      </span>
      <input
        ref={inputRef}
        id={id}
        name={name}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        autoFocus={autoFocus}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        value={displayedValue}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid ? "true" : "false"}
        aria-describedby={ariaDescribedBy}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        className={cn(
          "num touch-input w-full min-w-0 bg-transparent pr-2.5 text-end font-semibold text-[var(--color-text-primary)] placeholder:text-[var(--color-text-disabled)] focus:outline-none disabled:cursor-not-allowed disabled:text-[var(--color-text-muted)]",
          compact ? "text-sm pr-2" : "text-sm"
        )}
      />
    </div>
  );
}
