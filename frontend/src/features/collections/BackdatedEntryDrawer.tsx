"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import * as React from "react";
import {
  apiRequest,
  createIdempotencyKey,
  getUserFriendlyErrorMessage,
} from "@/lib/api-client";
import type {
  CollectionEntryDTO,
  CollectionStatus,
  CreateCollectionResponseDTO,
  DailyCollectionResponseDTO,
} from "@/lib/api-types";
import { formatDateIst, getTodayIst, shiftIsoDate } from "@/lib/format-date";
import {
  formatInr,
  paiseToPlainRupeeInput,
  paiseToWireString,
  parseMoneyToPaise,
  parsePositiveRupeeInput,
} from "@/lib/format-inr";
import { useAppContext } from "@/components/providers/AppProviders";
import { MoneyInput } from "@/components/money/MoneyInput";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner, WarningBanner } from "@/components/ui/FeedbackStates";

export function BackdatedEntryDrawer({
  open,
  preselectedLoanId,
  onClose,
  onOpenCorrection,
  onSuccess,
}: {
  open: boolean;
  preselectedLoanId?: number | null;
  onClose: () => void;
  onOpenCorrection?: (entry: CollectionEntryDTO, remaining: string) => void;
  onSuccess?: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      variant="drawer"
      title="Backdated Collection Entry"
      description="Entries are flagged Backdated; actual entry time today (IST) is preserved separately in the audit log."
    >
      <BackdatedEntryForm
        key={preselectedLoanId ?? "any"}
        preselectedLoanId={preselectedLoanId}
        onClose={onClose}
        onOpenCorrection={onOpenCorrection}
        onSuccess={onSuccess}
      />
    </Dialog>
  );
}

function BackdatedEntryForm({
  preselectedLoanId,
  onClose,
  onOpenCorrection,
  onSuccess,
}: {
  preselectedLoanId?: number | null;
  onClose: () => void;
  onOpenCorrection?: (entry: CollectionEntryDTO, remaining: string) => void;
  onSuccess?: () => void;
}) {
  const { businessDate, notify } = useAppContext();
  const queryClient = useQueryClient();

  const todayIst = businessDate ?? getTodayIst();
  const maxPastDate = shiftIsoDate(todayIst, -1);

  const [paymentDate, setPaymentDate] = React.useState(maxPastDate);
  const [selectedLoanId, setSelectedLoanId] = React.useState<number | "">(
    preselectedLoanId ?? ""
  );
  const [status, setStatus] = React.useState<CollectionStatus>("PAID");
  const [amountRaw, setAmountRaw] = React.useState<string | null>(null);
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const idempotencyKeyRef = React.useRef<string>(createIdempotencyKey("back"));

  // Query active loans + existing entry status for the selected past date
  const dateStatusQuery = useQuery({
    queryKey: ["daily-collection-check", paymentDate],
    queryFn: () =>
      apiRequest<DailyCollectionResponseDTO>("/collections/daily", {
        query: { date: paymentDate },
      }),
    enabled: Boolean(paymentDate) && paymentDate < todayIst,
  });

  const rows = React.useMemo(
    () => dateStatusQuery.data?.items ?? [],
    [dateStatusQuery.data?.items]
  );
  const selectedRow = React.useMemo(
    () => rows.find((r) => r.loan_id === selectedLoanId) ?? null,
    [rows, selectedLoanId]
  );

  const effectiveAmountRaw =
    status === "NOT_PAID"
      ? "0"
      : amountRaw !== null
        ? amountRaw
        : selectedRow && !selectedRow.existing_entry
          ? paiseToPlainRupeeInput(parseMoneyToPaise(selectedRow.suggested_amount) ?? 0n)
          : "";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRow) {
      setError("Select an active loan.");
      return;
    }
    if (!paymentDate || paymentDate >= todayIst) {
      setError("Backdated entry date must be before today (IST).");
      return;
    }
    if (paymentDate < selectedRow.loan_date) {
      setError(
        `Payment date cannot be earlier than the loan date (${formatDateIst(selectedRow.loan_date)}).`
      );
      return;
    }
    if (selectedRow.existing_entry) {
      setError("An entry already exists for this date. Use Open Audited Correction instead.");
      return;
    }

    const amountPaise =
      status === "NOT_PAID"
        ? 0n
        : (parsePositiveRupeeInput(effectiveAmountRaw) ?? 0n);
    if (status === "PAID" && amountPaise <= 0n) {
      setError("Paid amount must be greater than ₹0.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await apiRequest<CreateCollectionResponseDTO>("/collections", {
        method: "POST",
        idempotencyKey: idempotencyKeyRef.current,
        body: {
          loan_id: selectedRow.loan_id,
          collection_date: paymentDate,
          status,
          amount: paiseToWireString(amountPaise),
          entry_source: "BACKDATED",
          reason: reason.trim() || null,
        },
      });
      idempotencyKeyRef.current = createIdempotencyKey("back");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["daily-collection"] }),
        queryClient.invalidateQueries({ queryKey: ["daily-collection-check"] }),
        queryClient.invalidateQueries({ queryKey: ["loan-detail", selectedRow.loan_id] }),
        queryClient.invalidateQueries({ queryKey: ["loans"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["ledger"] }),
        queryClient.invalidateQueries({ queryKey: ["reports"] }),
      ]);
      notify(`Backdated entry saved for ${formatDateIst(paymentDate)}.`);
      onSuccess?.();
      onClose();
    } catch (err) {
      setError(getUserFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleIncrement = () => {
    if (!selectedRow) return;
    const step = parseMoneyToPaise(selectedRow.default_daily_amount) ?? 0n;
    const current = parsePositiveRupeeInput(effectiveAmountRaw) ?? 0n;
    const next = current + step;
    setAmountRaw(paiseToPlainRupeeInput(next));
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
        <WarningBanner>
          Actual write timestamp (<strong>{formatDateIst(todayIst)} IST</strong>) stays
          separate from the selected payment date.
        </WarningBanner>

        {error ? <ErrorBanner message={error} /> : null}

        <div>
          <label
            htmlFor="bd-date"
            className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
          >
            Payment Date (IST) <span className="text-[var(--color-err-text)]">*</span>
          </label>
          <input
            id="bd-date"
            type="date"
            max={maxPastDate}
            required
            value={paymentDate}
            onChange={(e) => {
              setPaymentDate(e.target.value);
              setError(null);
            }}
            className="num touch-input h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 text-sm text-[var(--color-text-primary)]"
          />
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            Must be before today and on/after the loan date.
          </p>
        </div>

        <div>
          <label
            htmlFor="bd-loan"
            className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
          >
            Active Loan <span className="text-[var(--color-err-text)]">*</span>
          </label>
          <select
            id="bd-loan"
            required
            value={selectedLoanId}
            disabled={dateStatusQuery.isLoading}
            onChange={(e) => {
              const id = e.target.value ? Number(e.target.value) : "";
              setSelectedLoanId(id);
              const found = rows.find((r) => r.loan_id === id);
              if (found) {
                const def = parseMoneyToPaise(found.suggested_amount) ?? 0n;
                setAmountRaw(paiseToPlainRupeeInput(def));
              }
              setError(null);
            }}
            className="touch-input h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 text-sm text-[var(--color-text-primary)]"
          >
            <option value="">
              {dateStatusQuery.isLoading ? "Loading loans…" : "Select an active loan…"}
            </option>
            {rows.map((r) => (
              <option key={r.loan_id} value={r.loan_id}>
                {r.person.name_kn}
                {r.person.extra_name ? ` (${r.person.extra_name})` : ""} —{" "}
                {formatInr(r.loan_amount)} ({formatDateIst(r.loan_date)})
                {r.existing_entry ? " [Already Recorded]" : ""}
              </option>
            ))}
          </select>
        </div>

        {selectedRow ? (
          selectedRow.existing_entry ? (
            <div className="rounded-[var(--radius-md)] border border-[var(--color-warn-border)] bg-[var(--color-warn-bg)] p-3 text-sm text-[var(--color-warn-text)] space-y-2">
              <p className="font-medium">
                Already recorded on {formatDateIst(paymentDate)}:{" "}
                {selectedRow.existing_entry.status === "PAID"
                  ? `Paid ${formatInr(selectedRow.existing_entry.amount)}`
                  : "Not Paid (₹0)"}
              </p>
              <p className="text-xs text-[var(--color-text-primary)]">
                Duplicate rows are not allowed. Use Audited Correction to update this record.
              </p>
              {onOpenCorrection ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const existing = selectedRow.existing_entry!;
                    onClose();
                    onOpenCorrection(existing, selectedRow.remaining);
                  }}
                >
                  Open Audited Correction →
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="rounded-[var(--radius-md)] border border-[var(--color-ok-border)] bg-[var(--color-ok-bg)] px-3 py-2 text-xs font-medium text-[var(--color-ok-text)]">
              No record exists on {formatDateIst(paymentDate)} — ready to add. Remaining:{" "}
              <span className="num">{formatInr(selectedRow.remaining)}</span>.
            </div>
          )
        ) : null}

        {selectedRow && !selectedRow.existing_entry ? (
          <>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-[var(--color-text-primary)]">
                Status
              </legend>
              <div className="flex gap-4">
                <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="bd_status"
                    checked={status === "PAID"}
                    onChange={() => {
                      setStatus("PAID");
                      const def = parseMoneyToPaise(selectedRow.suggested_amount) ?? 0n;
                      setAmountRaw(paiseToPlainRupeeInput(def));
                    }}
                    className="h-4 w-4 accent-[var(--color-action-primary)]"
                  />
                  Paid
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="bd_status"
                    checked={status === "NOT_PAID"}
                    onChange={() => setStatus("NOT_PAID")}
                    className="h-4 w-4 accent-[var(--color-action-primary)]"
                  />
                  Not Paid (₹0)
                </label>
              </div>
            </fieldset>

            <div>
              <label
                htmlFor="bd-amount"
                className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Amount (₹)
              </label>
              <div className="flex items-center gap-2">
                <MoneyInput
                  id="bd-amount"
                  value={effectiveAmountRaw}
                  onChange={setAmountRaw}
                  disabled={status === "NOT_PAID"}
                  aria-label="Backdated collection amount in rupees"
                  className="flex-1"
                />
                <Button
                  variant="icon"
                  disabled={status === "NOT_PAID"}
                  aria-label={`Add ${formatInr(selectedRow.default_daily_amount)}`}
                  onClick={handleIncrement}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>

            <div>
              <label
                htmlFor="bd-reason"
                className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Reason / Note (Optional)
              </label>
              <input
                id="bd-reason"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Missed entering Saturday notebook page"
                className="touch-input h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 text-sm text-[var(--color-text-primary)]"
              />
            </div>
          </>
        ) : null}

      <div className="flex items-center justify-end gap-2.5 border-t border-[var(--color-border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        {!selectedRow?.existing_entry ? (
          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            loadingText="Saving…"
            disabled={!selectedRow}
          >
            Save Entry
          </Button>
        ) : null}
      </div>
    </form>
  );
}
