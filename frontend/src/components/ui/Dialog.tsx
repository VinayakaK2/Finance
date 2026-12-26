"use client";

import { X } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/cn";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: "sm" | "md" | "lg";
  variant?: "modal" | "drawer";
  /**
   * When true, Esc / platform close requests call onAttemptClose instead of closing silently
   * (useful for forms with unsaved edits).
   */
  preventDismiss?: boolean;
  onAttemptClose?: () => void;
  closeLabel?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

/**
 * Native HTML <dialog> opened via showModal() following Modern Web Guidance:
 * - No redundant role="dialog" / aria-modal / custom focus trap.
 * - Background scroll containment handled via CSS overscroll-behavior: contain.
 * - closedby="closerequest" for confirmations, closedby="none" when preventDismiss=true.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  size = "md",
  variant = "modal",
  preventDismiss = false,
  onAttemptClose,
  closeLabel = "Close dialog",
  children,
  footer,
  className,
}: DialogProps) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const titleId = React.useId();
  const descId = React.useId();

  React.useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open) {
      if (!el.open) {
        el.showModal();
      }
    } else if (el.open) {
      el.close();
    }
    return () => {
      if (el.open) {
        el.close();
      }
    };
  }, [open]);

  const handleCancel = (event: React.SyntheticEvent<HTMLDialogElement, Event>) => {
    event.preventDefault();
    if (preventDismiss) {
      onAttemptClose?.();
      return;
    }
    onClose();
  };

  const sizeClass =
    variant === "drawer"
      ? "ledger-drawer"
      : size === "sm"
        ? "ledger-dialog-sm"
        : size === "lg"
          ? "ledger-dialog-lg"
          : "ledger-dialog-md";

  const closedByProp = preventDismiss ? "none" : "closerequest";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={handleCancel}
      onClose={() => {
        if (open) onClose();
      }}
      className={cn(sizeClass, className)}
      {...({ closedby: closedByProp } as Record<string, string>)}
    >
      {open ? (
        <div className="flex max-h-[inherit] h-full flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-[var(--color-border-subtle)] bg-[#fbfcfe] px-6 py-4 shrink-0">
            <div className="min-w-0">
              <h1
                id={titleId}
                className="text-base font-semibold leading-snug tracking-tight text-[var(--color-text-primary)]"
              >
                {title}
              </h1>
              {description ? (
                <p
                  id={descId}
                  className="mt-1 text-xs leading-relaxed text-[var(--color-text-muted)]"
                >
                  {description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={preventDismiss ? (onAttemptClose ?? onClose) : onClose}
              aria-label={closeLabel}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-transparent text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-border-subtle)] hover:bg-white hover:text-[var(--color-text-primary)] cursor-pointer max-sm:h-10 max-sm:w-10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          {footer ? (
            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--color-border-subtle)] bg-[#f8fafc] px-6 py-3.5 shrink-0">
              {footer}
            </div>
          ) : null}
        </div>
      ) : null}
    </dialog>
  );
}
