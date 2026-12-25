"use client";

import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import {
  apiRequest,
  createIdempotencyKey,
  getUserFriendlyErrorMessage,
} from "@/lib/api-client";
import type {
  CollectionEntryDTO,
  CollectionStatus,
  CorrectCollectionResponseDTO,
} from "@/lib/api-types";
import { formatDateIst, formatDateTimeIst } from "@/lib/format-date";
import {
  formatInr,
  formatSignedInr,
  paiseToPlainRupeeInput,
  paiseToWireString,
  parseMoneyToPaise,
  parsePositiveRupeeInput,
} from "@/lib/format-inr";
import { useAppContext } from "@/components/providers/AppProviders";
import { MoneyInput } from "@/components/money/MoneyInput";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/FeedbackStates";

export function AuditedCorrectionDrawer({
  open,
  entry,
  loanRemaining,
  onClose,
  onSuccess,
}: {
  open: boolean;
  entry: CollectionEntryDTO | null;
  loanRemaining?: string;
  onClose: () => void;
  onSuccess?: (result: CorrectCollectionResponseDTO) => void;
}) {
  return (
    <Dialog
      open={open && Boolean(entry)}
      onClose={onClose}
      variant="drawer"
      title="Correct Payment Entry"
      description={
        entry ? `Payment Date: ${formatDateIst(entry.collection_date)} (IST)` : undefined
      }
    >
      {entry ? (
        <CorrectionForm
          key={`${entry.id}-${entry.amount}`}
          entry={entry}
          loanRemaining={loanRemaining}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      ) : null}
    </Dialog>
  );
}

function CorrectionForm({
  entry,
  loanRemaining,
  onClose,
  onSuccess,
}: {
  entry: CollectionEntryDTO;
  loanRemaining?: string;
  onClose: () => void;
  onSuccess?: (result: CorrectCollectionResponseDTO) => void;
}) {
  const queryClient = useQueryClient();
  const { notify } = useAppContext();

  const initialAmount = React.useMemo(() => {
    if (entry.status === "NOT_PAID") return "0";
    return paiseToPlainRupeeInput(parseMoneyToPaise(entry.amount) ?? 0n);
  }, [entry]);

  const [status, setStatus] = React.useState<CollectionStatus>(entry.status);
  const [amountRaw, setAmountRaw] = React.useState(initialAmount);
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const idempotencyKeyRef = React.useRef<string>(createIdempotencyKey("corr"));

  const oldPaise = parseMoneyToPaise(entry.amount) ?? 0n;
  const newPaise =
    status === "NOT_PAID" ? 0n : (parsePositiveRupeeInput(amountRaw) ?? 0n);
  const deltaPaise = newPaise - oldPaise;
  const remPaise = loanRemaining ? parseMoneyToPaise(loanRemaining) : null;
  const projectedRemainingPaise =
    remPaise !== null ? remPaise - deltaPaise : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (status === "PAID" && newPaise <= 0n) {
      setError("Paid amount must be greater than ₹0.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("Enter a clear reason for this correction (at least 3 characters).");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await apiRequest<CorrectCollectionResponseDTO>(
        `/collections/${entry.id}/correct`,
        {
          method: "POST",
          idempotencyKey: idempotencyKeyRef.current,
          body: {
            status,
            amount: paiseToWireString(newPaise),
            reason: reason.trim(),
          },
        }
      );
      idempotencyKeyRef.current = createIdempotencyKey("corr");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["loans"] }),
        queryClient.invalidateQueries({ queryKey: ["loan-detail", entry.loan_id] }),
        queryClient.invalidateQueries({ queryKey: ["daily-collection"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["ledger"] }),
        queryClient.invalidateQueries({ queryKey: ["reports"] }),
      ]);
      notify(`Entry for ${formatDateIst(entry.collection_date)} corrected and audited.`);
      onSuccess?.(result);
      onClose();
    } catch (err) {
      setError(getUserFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? <ErrorBanner message={error} /> : null}

          <div className="rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)] p-3 text-xs text-[var(--color-text-secondary)]">
            <p className="font-semibold text-[var(--color-text-primary)]">
              Current Record (kept permanently as Superseded)
            </p>
            <p className="mt-1 num">
              {entry.status === "PAID" ? "Paid" : "Not Paid"} ·{" "}
              {formatInr(entry.amount)} · Entered{" "}
              {formatDateTimeIst(entry.created_at)}
            </p>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-[var(--color-text-primary)]">
              Corrected Status <span className="text-[var(--color-err-text)]">*</span>
            </legend>
            <div className="flex gap-4">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="corr_status"
                  checked={status === "PAID"}
                  onChange={() => {
                    setStatus("PAID");
                    if (amountRaw === "0" || amountRaw === "") {
                      const defPaise = parseMoneyToPaise(entry.default_amount_snapshot) ?? 0n;
                      setAmountRaw(paiseToPlainRupeeInput(defPaise));
                    }
                  }}
                  className="h-4 w-4 accent-[var(--color-action-primary)]"
                />
                Paid
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="corr_status"
                  checked={status === "NOT_PAID"}
                  onChange={() => {
                    setStatus("NOT_PAID");
                    setAmountRaw("0");
                  }}
                  className="h-4 w-4 accent-[var(--color-action-primary)]"
                />
                Not Paid (₹0)
              </label>
            </div>
          </fieldset>

          <div>
            <label
              htmlFor="corr-amount"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Corrected Amount (₹)
            </label>
            <MoneyInput
              id="corr-amount"
              value={status === "NOT_PAID" ? "0" : amountRaw}
              onChange={(v) => {
                setAmountRaw(v);
                if (error) setError(null);
              }}
              disabled={status === "NOT_PAID"}
              aria-label="Corrected amount in rupees"
            />
          </div>

          <div>
            <label
              htmlFor="corr-reason"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Reason for Correction{" "}
              <span className="text-[var(--color-err-text)]">*</span>
            </label>
            <textarea
              id="corr-reason"
              rows={3}
              required
              minLength={3}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Typed extra zero by mistake (₹5,000 instead of ₹500)"
              className="w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] p-2.5 text-sm text-[var(--color-text-primary)]"
            />
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] p-3 text-sm">
            <p className="text-xs font-semibold text-[var(--color-text-secondary)]">
              Estimated Balance Impact (verified by server on save)
            </p>
            <dl className="mt-1.5 space-y-1">
              <div className="flex justify-between">
                <dt className="text-[var(--color-text-muted)]">Change</dt>
                <dd className="num font-semibold">{formatSignedInr(deltaPaise)}</dd>
              </div>
              {projectedRemainingPaise !== null ? (
                <div className="flex justify-between">
                  <dt className="text-[var(--color-text-muted)]">New Remaining</dt>
                  <dd
                    className={`num font-semibold ${
                      projectedRemainingPaise < 0n
                        ? "text-[var(--color-err-text)]"
                        : "text-[var(--color-text-primary)]"
                    }`}
                  >
                    {formatInr(projectedRemainingPaise)}
                    {projectedRemainingPaise < 0n ? " (Exceeds target)" : ""}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>

          <p className="text-xs text-[var(--color-text-muted)]">
            Original {formatInr(entry.amount)} entry stays visible in the audit trail as
            Superseded. History is never deleted.
          </p>

      <div className="flex items-center justify-end gap-2.5 border-t border-[var(--color-border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          loading={submitting}
          loadingText="Saving…"
        >
          Save Correction
        </Button>
      </div>
    </form>
  );
}
