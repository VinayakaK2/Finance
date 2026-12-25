"use client";

import * as React from "react";
import { cn } from "@/lib/cn";
import {
  containsKannada,
  findFirstAsciiToken,
  getActiveAsciiWord,
  getKannadaSuggestions,
  type TransliterationCandidate,
} from "@/lib/kannada-transliterate";

export type PhoneticMode = "KN" | "EN";

export interface PhoneticTransliterationInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (nextValue: string) => void;
  onAliasCapture?: (asciiWord: string) => void;
  defaultMode?: PhoneticMode;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  helperText?: string;
  error?: string;
  autoFocus?: boolean;
  name?: string;
  onBlur?: () => void;
  className?: string;
}

/**
 * Offline English -> Kannada phonetic transliteration input (ARIA combobox).
 * - Coexists seamlessly with native OS Kannada keyboards (skips when
 *   isComposing === true, keyCode === 229, or user types Kannada Unicode).
 * - Alt+K toggles KN | EN mode.
 * - Space / Enter commits highlighted candidate (Enter does NOT submit parent form).
 * - ArrowUp / ArrowDown moves highlight; Esc dismisses keeping literal ASCII.
 * - Never silently mutates text on blur — offers a non-destructive suggestion chip.
 */
export function PhoneticTransliterationInput({
  id,
  label,
  value,
  onChange,
  onAliasCapture,
  defaultMode = "KN",
  required = false,
  disabled = false,
  placeholder,
  helperText,
  error,
  autoFocus = false,
  name,
  onBlur,
  className,
}: PhoneticTransliterationInputProps) {
  const [manualMode, setManualMode] = React.useState<PhoneticMode | null>(null);
  const mode: PhoneticMode = manualMode ?? defaultMode;
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [candidates, setCandidates] = React.useState<TransliterationCandidate[]>([]);
  const [activeRange, setActiveRange] = React.useState<{
    word: string;
    start: number;
    end: number;
  } | null>(null);
  const [flipAbove, setFlipAbove] = React.useState(false);
  const [blurChip, setBlurChip] = React.useState<{
    word: string;
    start: number;
    end: number;
    suggestion: string;
  } | null>(null);

  const inputRef = React.useRef<HTMLInputElement>(null);
  const isComposingRef = React.useRef(false);
  const blurTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const listboxId = `${id}-kn-listbox`;
  const errorId = `${id}-error`;
  const helperId = `${id}-helper`;

  React.useEffect(() => {
    return () => {
      if (blurTimerRef.current) {
        clearTimeout(blurTimerRef.current);
      }
    };
  }, []);

  const updatePopoverPosition = React.useCallback(() => {
    const el = inputRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    setFlipAbove(spaceBelow < 220 && rect.top > 180);
  }, []);

  const refreshSuggestions = React.useCallback(
    (nextText: string, caret: number, currentMode: PhoneticMode) => {
      if (currentMode !== "KN" || isComposingRef.current) {
        setOpen(false);
        setCandidates([]);
        setActiveRange(null);
        return;
      }

      const token = getActiveAsciiWord(nextText, caret);
      if (!token) {
        setOpen(false);
        setCandidates([]);
        setActiveRange(null);
        return;
      }

      const list = getKannadaSuggestions(token.word);
      if (list.length === 0) {
        setOpen(false);
        setCandidates([]);
        setActiveRange(null);
        return;
      }

      setActiveRange(token);
      setCandidates(list);
      setActiveIndex(0);
      updatePopoverPosition();
      setOpen(true);
    },
    [updatePopoverPosition]
  );

  const commitCandidate = React.useCallback(
    (candidate: TransliterationCandidate, appendSpace: boolean) => {
      if (!activeRange) return;
      const before = value.slice(0, activeRange.start);
      const after = value.slice(activeRange.end);
      const inserted = appendSpace && !after.startsWith(" ") ? `${candidate.value} ` : candidate.value;
      const nextValue = `${before}${inserted}${after}`;
      const nextCaret = before.length + inserted.length;

      if (candidate.source !== "literal" && onAliasCapture) {
        onAliasCapture(activeRange.word);
      }

      onChange(nextValue);
      setOpen(false);
      setCandidates([]);
      setActiveRange(null);
      setBlurChip(null);

      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(nextCaret, nextCaret);
        }
      });
    },
    [activeRange, value, onChange, onAliasCapture]
  );

  const handleToggleMode = () => {
    const next: PhoneticMode = mode === "KN" ? "EN" : "KN";
    setManualMode(next);
    setBlurChip(null);
    if (next === "EN") {
      setOpen(false);
      setCandidates([]);
      setActiveRange(null);
    } else if (inputRef.current) {
      const caret = inputRef.current.selectionStart ?? value.length;
      refreshSuggestions(value, caret, next);
    }
    inputRef.current?.focus();
  };

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = event.target.value;
    const caret = event.target.selectionStart ?? nextVal.length;
    onChange(nextVal);
    setBlurChip(null);
    if (!isComposingRef.current) {
      refreshSuggestions(nextVal, caret, mode);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // CRITICAL Safari/IME safety guard (WebKit bug 165004): never hijack IME composition
    if (
      isComposingRef.current ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    ) {
      return;
    }

    if (event.altKey && (event.key === "k" || event.key === "K")) {
      event.preventDefault();
      handleToggleMode();
      return;
    }

    if (!open || candidates.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % candidates.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + candidates.length) % candidates.length);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      commitCandidate(candidates[activeIndex], false);
      return;
    }
    if (event.key === " ") {
      // Only auto-commit on Space when user has highlighted a Kannada suggestion
      const current = candidates[activeIndex];
      if (current && current.source !== "literal") {
        event.preventDefault();
        commitCandidate(current, true);
      } else {
        setOpen(false);
      }
    }
  };

  const handleBlur = () => {
    // Delay close slightly so option clicks complete cleanly
    if (blurTimerRef.current) {
      clearTimeout(blurTimerRef.current);
    }
    blurTimerRef.current = setTimeout(() => {
      setOpen(false);
      if (mode === "KN") {
        const token = findFirstAsciiToken(value);
        if (token) {
          const suggestions = getKannadaSuggestions(token.word);
          const firstKn = suggestions.find((s) => s.source !== "literal");
          if (firstKn) {
            setBlurChip({
              word: token.word,
              start: token.start,
              end: token.end,
              suggestion: firstKn.value,
            });
          }
        } else {
          setBlurChip(null);
        }
      }
      onBlur?.();
    }, 150);
  };

  const applyBlurChip = () => {
    if (!blurChip) return;
    const before = value.slice(0, blurChip.start);
    const after = value.slice(blurChip.end);
    onAliasCapture?.(blurChip.word);
    onChange(`${before}${blurChip.suggestion}${after}`);
    setBlurChip(null);
  };

  const describedByIds = [
    helperText ? helperId : null,
    error ? errorId : null,
  ]
    .filter(Boolean)
    .join(" ");

  const activeOptionId =
    open && candidates[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <div className={cn("relative", className)}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="text-sm font-medium text-[var(--color-text-primary)]"
        >
          {label}
          {required ? (
            <span className="ml-0.5 text-[var(--color-err-text)]" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
        <div
          className="inline-flex items-center rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-subtle)] p-0.5 text-xs font-semibold"
          role="group"
          aria-label={`Input mode for ${label}`}
        >
          <button
            type="button"
            onClick={() => {
              if (mode !== "KN") handleToggleMode();
            }}
            aria-pressed={mode === "KN"}
            className={cn(
              "rounded px-2 py-0.5 transition-colors cursor-pointer",
              mode === "KN"
                ? "bg-[var(--color-action-primary)] text-white"
                : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
            )}
          >
            KN
          </button>
          <button
            type="button"
            onClick={() => {
              if (mode !== "EN") handleToggleMode();
            }}
            aria-pressed={mode === "EN"}
            className={cn(
              "rounded px-2 py-0.5 transition-colors cursor-pointer",
              mode === "EN"
                ? "bg-[var(--color-action-primary)] text-white"
                : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
            )}
          >
            EN
          </button>
        </div>
      </div>

      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-activedescendant={activeOptionId}
          aria-invalid={error ? "true" : "false"}
          aria-describedby={describedByIds || undefined}
          required={required}
          disabled={disabled}
          autoFocus={autoFocus}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          lang={containsKannada(value) || mode === "KN" ? "kn" : "en"}
          value={value}
          placeholder={placeholder}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          onCompositionStart={() => {
            isComposingRef.current = true;
            setOpen(false);
          }}
          onCompositionEnd={(e) => {
            isComposingRef.current = false;
            const target = e.currentTarget;
            refreshSuggestions(
              target.value,
              target.selectionStart ?? target.value.length,
              mode
            );
          }}
          onClick={(e) => {
            if (mode === "KN") {
              refreshSuggestions(
                e.currentTarget.value,
                e.currentTarget.selectionStart ?? e.currentTarget.value.length,
                mode
              );
            }
          }}
          className={cn(
            "touch-input kn-text h-10 w-full rounded-[var(--radius-md)] border bg-[var(--color-bg-surface)] px-3 text-sm font-medium text-[var(--color-text-primary)] placeholder:text-[var(--color-text-disabled)]",
            error
              ? "border-[var(--color-err-border)]"
              : "border-[var(--color-border-control)] hover:border-[var(--color-border-strong)]",
            "disabled:bg-[var(--color-bg-subtle)] disabled:text-[var(--color-text-muted)] disabled:cursor-not-allowed"
          )}
        />

        {open && candidates.length > 0 ? (
          <ul
            id={listboxId}
            role="listbox"
            aria-label="Kannada name suggestions"
            className={cn(
              "absolute left-0 right-0 z-50 rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] py-1 shadow-[var(--shadow-popover)]",
              flipAbove ? "bottom-full mb-1" : "top-full mt-1"
            )}
          >
            {candidates.map((cand, index) => {
              const selected = index === activeIndex;
              return (
                <li
                  key={`${cand.source}-${cand.value}-${index}`}
                  id={`${listboxId}-opt-${index}`}
                  role="option"
                  aria-selected={selected}
                  onMouseDown={(e) => {
                    // Prevent input blur before click registers
                    e.preventDefault();
                    commitCandidate(cand, false);
                  }}
                  onMouseEnter={() => setActiveIndex(index)}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm max-sm:min-h-[44px]",
                    selected
                      ? "bg-[var(--color-nav-active-bg)] text-[var(--color-action-primary)] font-semibold"
                      : "text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
                  )}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="num text-xs text-[var(--color-text-muted)]">
                      {index + 1}.
                    </span>
                    <span
                      lang={cand.source === "literal" ? "en" : "kn"}
                      className={cand.source === "literal" ? "text-xs text-[var(--color-text-secondary)]" : "kn-text text-[15px]"}
                    >
                      {cand.label}
                    </span>
                  </span>
                  {selected && index === 0 && cand.source !== "literal" ? (
                    <span className="text-[11px] text-[var(--color-text-muted)] shrink-0">
                      Space / Enter
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      {blurChip ? (
        <div className="mt-1.5 flex items-center gap-2">
          <button
            type="button"
            onClick={applyBlurChip}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-done-border)] bg-[var(--color-done-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-done-text)] hover:opacity-90 cursor-pointer"
          >
            <span>Convert &lsquo;{blurChip.word}&rsquo; →</span>
            <span lang="kn" className="kn-text font-semibold">
              {blurChip.suggestion}
            </span>
            <span>?</span>
          </button>
          <button
            type="button"
            onClick={() => setBlurChip(null)}
            className="text-xs text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
          >
            Keep English
          </button>
        </div>
      ) : null}

      {helperText ? (
        <p id={helperId} className="mt-1 text-xs text-[var(--color-text-muted)]">
          {helperText}
        </p>
      ) : (
        <p className="mt-1 text-xs text-[var(--color-text-muted)]">
          {mode === "KN"
            ? "Type in English (e.g. ramesh → ರಮೇಶ್) · Native Kannada keyboard works too."
            : "English mode active (Alt+K switches to Kannada phonetic assist)."}
        </p>
      )}

      {error ? (
        <p
          id={errorId}
          className="mt-1 text-xs font-medium text-[var(--color-err-text)]"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
