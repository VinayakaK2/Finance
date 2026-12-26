"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Clock, Minus, Pencil, Plus, RotateCw, Search } from "lucide-react";
import Link from "next/link";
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
  DailyCollectionRowDTO,
} from "@/lib/api-types";
import { formatDateIst } from "@/lib/format-date";
import {
  formatInr,
  formatSignedInr,
  paiseToPlainRupeeInput,
  paiseToWireString,
  parseMoneyToPaise,
  parsePositiveRupeeInput,
} from "@/lib/format-inr";
import { useAppContext } from "@/components/providers/AppProviders";
import { LedgerTableShell } from "@/components/data-table/DataTable";
import { KannadaName } from "@/components/layout/KannadaName";
import { InrAmount } from "@/components/money/InrAmount";
import { MoneyInput } from "@/components/money/MoneyInput";
import { PaymentStatusBadge, SaveStateBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
} from "@/components/ui/FeedbackStates";
import { AuditedCorrectionDrawer } from "@/features/collections/AuditedCorrectionDrawer";
import { BackdatedEntryDrawer } from "@/features/collections/BackdatedEntryDrawer";
import {
  runRowSubmissionQueue,
  type QueueRowTask,
} from "@/features/daily-collection/submission-queue";

export interface RowDraft {
  status: CollectionStatus;
  amountRaw: string;
  previousPaidRaw: string;
  saveState: "pending" | "saving" | "saved" | "recorded" | "failed";
  errorMessage: string | null;
  errorCode: string | null;
  idempotencyKey: string;
  dirty: boolean;
  savedEntry: CollectionEntryDTO | null;
}

function initDraftFromRow(row: DailyCollectionRowDTO): RowDraft {
  if (row.existing_entry) {
    const existingPaise = parseMoneyToPaise(row.existing_entry.amount) ?? 0n;
    return {
      status: row.existing_entry.status,
      amountRaw: paiseToPlainRupeeInput(existingPaise),
      previousPaidRaw: paiseToPlainRupeeInput(existingPaise),
      saveState: "recorded",
      errorMessage: null,
      errorCode: null,
      idempotencyKey: createIdempotencyKey(`dc-${row.loan_id}`),
      dirty: false,
      savedEntry: row.existing_entry,
    };
  }
  const suggestedPaise = parseMoneyToPaise(row.suggested_amount) ?? 0n;
  const raw = paiseToPlainRupeeInput(suggestedPaise);
  return {
    status: "PAID",
    amountRaw: raw,
    previousPaidRaw: raw,
    saveState: "pending",
    errorMessage: null,
    errorCode: null,
    idempotencyKey: createIdempotencyKey(`dc-${row.loan_id}`),
    dirty: false,
    savedEntry: null,
  };
}

interface DailyRowProps {
  index: number;
  row: DailyCollectionRowDTO;
  draft: RowDraft;
  multiLoanBadge: string | null;
  isOverpayment: boolean;
  isInvalidAmount: boolean;
  isQueueBusy: boolean;
  onAmountChange: (loanId: number, value: string) => void;
  onIncrement: (loanId: number) => void;
  onDecrement: (loanId: number) => void;
  onToggleNotPaid: (loanId: number) => void;
  onSetToRemaining: (loanId: number) => void;
  onRetrySingle: (loanId: number) => void;
  onOpenCorrection: (entry: CollectionEntryDTO, remaining: string) => void;
  onArrowNavigate: (rowIndex: number, direction: "up" | "down") => void;
  registerInputRef: (rowIndex: number, el: HTMLInputElement | null) => void;
}

const DailyCollectionRow = React.memo(function DailyCollectionRow({
  index,
  row,
  draft,
  multiLoanBadge,
  isOverpayment,
  isInvalidAmount,
  isQueueBusy,
  onAmountChange,
  onIncrement,
  onDecrement,
  onToggleNotPaid,
  onSetToRemaining,
  onRetrySingle,
  onOpenCorrection,
  onArrowNavigate,
  registerInputRef,
}: DailyRowProps) {
  const defaultPaise = parseMoneyToPaise(row.default_daily_amount) ?? 0n;
  const parsedCurrent =
    draft.status === "NOT_PAID" ? 0n : parsePositiveRupeeInput(draft.amountRaw);
  const currentPaise = parsedCurrent ?? 0n;
  const canDecrement =
    draft.status === "PAID" && currentPaise > defaultPaise && defaultPaise > 0n;

  const isLocked =
    draft.saveState === "saving" ||
    draft.saveState === "saved" ||
    draft.saveState === "recorded" ||
    (isQueueBusy && draft.saveState === "pending");

  const trClass =
    draft.saveState === "saved"
      ? "row-status-saved"
      : draft.saveState === "failed" || isOverpayment || isInvalidAmount
        ? "row-status-failed"
        : draft.status === "NOT_PAID" && draft.saveState === "pending"
          ? "row-status-not-paid"
          : "";

  const displayName = `${row.person.name_kn}${row.person.extra_name ? ` (${row.person.extra_name})` : ""}`;

  return (
    <tr className={trClass}>
      <td className="num align-center text-xs text-[var(--color-text-muted)]">
        {index + 1}
      </td>
      <th scope="row" className="min-w-0">
        <Link
          href={`/loans/${row.loan_id}`}
          className="hover:underline focus-visible:underline"
        >
          <KannadaName
            nameKn={row.person.name_kn}
            extraName={row.person.extra_name}
            subtitle={multiLoanBadge}
          />
        </Link>
      </th>
      <td data-label="Loan:" className="align-center font-medium whitespace-nowrap">
        <InrAmount value={row.loan_amount} />
      </td>
      <td data-label="Date:" className="num align-center whitespace-nowrap text-xs text-[var(--color-text-secondary)]">
        {formatDateIst(row.loan_date)}
      </td>
      <td data-label="Def:" className="align-center text-xs text-[var(--color-text-muted)] whitespace-nowrap">
        <InrAmount value={row.default_daily_amount} />
      </td>
      <td data-label="Today:" className="align-center whitespace-nowrap">
        {draft.saveState === "recorded" || draft.saveState === "saved" ? (
          <span className="num font-semibold text-[var(--color-text-primary)]">
            <InrAmount value={paiseToWireString(currentPaise)} />
          </span>
        ) : (
          <div className="flex flex-col items-center gap-1 max-sm:items-start">
            <div className="flex items-center justify-center gap-1">
              <Button
                variant="icon"
                className="h-7 w-7 max-sm:h-8 max-sm:w-8"
                disabled={isLocked || !canDecrement}
                aria-label={`Subtract ${formatInr(row.default_daily_amount)} for ${displayName}`}
                onClick={() => onDecrement(row.loan_id)}
              >
                <Minus className="h-3 w-3" aria-hidden="true" />
              </Button>
              <MoneyInput
                compact
                inputRef={(el) => registerInputRef(index, el)}
                value={draft.status === "NOT_PAID" ? "0" : draft.amountRaw}
                onChange={(val) => onAmountChange(row.loan_id, val)}
                onIncrementShortcut={() => onIncrement(row.loan_id)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    onArrowNavigate(index, "down");
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    onArrowNavigate(index, "up");
                  }
                }}
                disabled={isLocked || draft.status === "NOT_PAID"}
                aria-label={`Collection amount in rupees for ${displayName}`}
                aria-invalid={isOverpayment || isInvalidAmount}
                className="w-[64px] max-sm:w-[68px]"
              />
              <Button
                variant="icon"
                className="h-7 w-7 max-sm:h-8 max-sm:w-8"
                disabled={isLocked || draft.status === "NOT_PAID"}
                aria-label={`Add ${formatInr(row.default_daily_amount)} for ${displayName}`}
                onClick={() => onIncrement(row.loan_id)}
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
              </Button>
            </div>
            {isInvalidAmount ? (
              <p className="text-[11px] font-medium text-[var(--color-err-text)]">
                Enter &gt; ₹0 or mark Not Paid
              </p>
            ) : isOverpayment ? (
              <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--color-err-text)]">
                <span>Exceeds {formatInr(row.remaining)}</span>
                <button
                  type="button"
                  onClick={() => onSetToRemaining(row.loan_id)}
                  className="underline cursor-pointer"
                >
                  Set
                </button>
              </div>
            ) : null}
          </div>
        )}
      </td>
      <td data-label="Last Paid:" className="num align-center whitespace-nowrap text-xs text-[var(--color-text-secondary)]">
        {row.last_paid_date ? formatDateIst(row.last_paid_date) : "—"}
      </td>
      <td className="align-center whitespace-nowrap">
        <div className="flex flex-wrap items-center justify-center gap-1 max-sm:justify-start">
          <PaymentStatusBadge status={draft.status} />
          {draft.saveState === "pending" || draft.saveState === "failed" ? (
            <Button
              variant={draft.status === "NOT_PAID" ? "secondary" : "ghost"}
              size="sm"
              disabled={isLocked}
              aria-pressed={draft.status === "NOT_PAID"}
              aria-label={
                draft.status === "NOT_PAID"
                  ? `Restore ${displayName} as Paid`
                  : `Mark ${displayName} as Not Paid`
              }
              onClick={() => onToggleNotPaid(row.loan_id)}
              className={
                draft.status === "NOT_PAID"
                  ? "h-7 px-2 border-[var(--color-warn-border)] text-[var(--color-warn-text)]"
                  : "h-7 px-2 border border-[#cbd5e1] text-[var(--color-text-secondary)]"
              }
            >
              {draft.status === "NOT_PAID" ? "Undo" : "Not Paid"}
            </Button>
          ) : null}
        </div>
      </td>
      <td className="align-center whitespace-nowrap">
        <div className="flex flex-col items-center gap-1 max-sm:items-start">
          <div className="flex items-center justify-center gap-1.5">
            <SaveStateBadge state={draft.saveState} />
            {(draft.saveState === "recorded" || draft.saveState === "saved") &&
            draft.savedEntry ? (
              <button
                type="button"
                aria-label={`Edit entry for ${displayName}`}
                title="Edit / correct entry"
                onClick={() => onOpenCorrection(draft.savedEntry!, row.remaining)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#cbd5e1] bg-white text-[var(--color-accent-blue)] transition-colors hover:border-[#3b82f6] hover:bg-[#eff6ff] cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
            {draft.saveState === "failed" ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={isQueueBusy}
                onClick={() => onRetrySingle(row.loan_id)}
              >
                Retry
              </Button>
            ) : null}
          </div>
          {draft.saveState === "failed" && draft.errorMessage ? (
            <span className="text-[11px] leading-tight text-[var(--color-err-text)]">
              {draft.errorMessage}
            </span>
          ) : null}
        </div>
      </td>
    </tr>
  );
});

export function DailyCollectionView() {
  const { openNewLoanModal, notify, announcePolite, announceAssertive } = useAppContext();
  const queryClient = useQueryClient();

  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"ALL" | "PAID" | "NOT_PAID">("ALL");
  const [draftOverrides, setDraftOverrides] = React.useState<Record<number, RowDraft>>({});
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [isQueueBusy, setIsQueueBusy] = React.useState(false);
  const [lastBatchNotice, setLastBatchNotice] = React.useState<{
    saved: number;
    alreadyRecorded: number;
    failed: number;
  } | null>(null);
  const [backdatedOpen, setBackdatedOpen] = React.useState(false);
  const [correctionState, setCorrectionState] = React.useState<{
    entry: CollectionEntryDTO | null;
    remaining: string;
  }>({ entry: null, remaining: "0.00" });

  const inputRefs = React.useRef<Map<number, HTMLInputElement>>(new Map());
  const submissionBatchIdRef = React.useRef<string>("");

  const dailyQuery = useQuery({
    queryKey: ["daily-collection"],
    queryFn: () => apiRequest<DailyCollectionResponseDTO>("/collections/daily"),
  });

  const rows = React.useMemo(
    () => dailyQuery.data?.items ?? [],
    [dailyQuery.data?.items]
  );
  const businessDate = dailyQuery.data?.business_date ?? "";

  // Derive effective per-row draft cleanly during render (zero effect-sync cascades!)
  const drafts = React.useMemo(() => {
    const merged: Record<number, RowDraft> = {};
    for (const row of rows) {
      const override = draftOverrides[row.loan_id];
      if (!override) {
        merged[row.loan_id] = initDraftFromRow(row);
      } else if (
        row.existing_entry &&
        !override.dirty &&
        override.saveState !== "saved"
      ) {
        merged[row.loan_id] = initDraftFromRow(row);
      } else {
        merged[row.loan_id] = override;
      }
    }
    return merged;
  }, [rows, draftOverrides]);

  const updateDraft = React.useCallback(
    (loanId: number, updater: (curr: RowDraft) => RowDraft) => {
      const baseRow = rows.find((r) => r.loan_id === loanId);
      setDraftOverrides((prev) => {
        const current =
          prev[loanId] ?? (baseRow ? initDraftFromRow(baseRow) : undefined);
        if (!current) return prev;
        return { ...prev, [loanId]: updater(current) };
      });
    },
    [rows]
  );

  // Warn before accidentally closing tab with unsaved modifications
  const hasDirtyUnsaved = React.useMemo(
    () =>
      Object.values(drafts).some(
        (d) => d.dirty && (d.saveState === "pending" || d.saveState === "failed")
      ),
    [drafts]
  );

  React.useEffect(() => {
    if (!hasDirtyUnsaved) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [hasDirtyUnsaved]);

  // Identify borrowers who have multiple active loans to display "Loan #1", "Loan #2"
  const loanOrdinalMap = React.useMemo(() => {
    const counts = new Map<number, number[]>();
    for (const r of rows) {
      const arr = counts.get(r.person.id) ?? [];
      arr.push(r.loan_id);
      counts.set(r.person.id, arr);
    }
    const labels = new Map<number, string>();
    for (const [, ids] of counts.entries()) {
      if (ids.length > 1) {
        ids.forEach((id, idx) => labels.set(id, `Loan #${idx + 1}`));
      }
    }
    return labels;
  }, [rows]);

  // Compute live summary metrics strictly via BigInt paise
  const metrics = React.useMemo(() => {
    let paidPendingCount = 0;
    let notPaidPendingCount = 0;
    let recordedOrSavedCount = 0;
    let todayPaidCount = 0;
    let todayNotPaidCount = 0;
    let todayCollectedPaise = 0n;
    let failedCount = 0;
    let pendingCashPaise = 0n;
    const overpaymentLoanIds = new Set<number>();
    const invalidAmountLoanIds = new Set<number>();

    for (const row of rows) {
      const draft = drafts[row.loan_id];
      if (!draft) continue;
      if (draft.saveState === "saved" || draft.saveState === "recorded") {
        recordedOrSavedCount += 1;
        const confirmed = draft.savedEntry ?? row.existing_entry;
        if (confirmed?.status === "PAID") {
          todayPaidCount += 1;
          todayCollectedPaise += parseMoneyToPaise(confirmed.amount) ?? 0n;
        } else if (confirmed?.status === "NOT_PAID") {
          todayNotPaidCount += 1;
        }
        continue;
      }
      if (draft.saveState === "failed") {
        failedCount += 1;
      }
      if (draft.status === "NOT_PAID") {
        notPaidPendingCount += 1;
      } else {
        paidPendingCount += 1;
        const paise = parsePositiveRupeeInput(draft.amountRaw);
        if (paise === null || paise <= 0n) {
          invalidAmountLoanIds.add(row.loan_id);
        } else {
          pendingCashPaise += paise;
          const remPaise = parseMoneyToPaise(row.remaining) ?? 0n;
          if (paise > remPaise) {
            overpaymentLoanIds.add(row.loan_id);
          }
        }
      }
    }

    return {
      paidPendingCount,
      notPaidPendingCount,
      submittableCount: paidPendingCount + notPaidPendingCount,
      recordedOrSavedCount,
      todayPaidCount,
      todayNotPaidCount,
      todayCollectedPaise,
      failedCount,
      pendingCashPaise,
      overpaymentLoanIds,
      invalidAmountLoanIds,
    };
  }, [rows, drafts]);

  const filteredRows = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      const draft = drafts[row.loan_id];
      if (statusFilter === "PAID" && draft?.status !== "PAID") return false;
      if (statusFilter === "NOT_PAID" && draft?.status !== "NOT_PAID") return false;
      if (!q) return true;
      const haystack = [
        row.person.name_kn,
        row.person.extra_name ?? "",
        row.person.search_alias ?? "",
        row.loan_code,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [rows, drafts, search, statusFilter]);

  const registerInputRef = React.useCallback(
    (rowIndex: number, el: HTMLInputElement | null) => {
      if (el) inputRefs.current.set(rowIndex, el);
      else inputRefs.current.delete(rowIndex);
    },
    []
  );

  const handleArrowNavigate = React.useCallback(
    (rowIndex: number, direction: "up" | "down") => {
      const step = direction === "down" ? 1 : -1;
      for (let i = rowIndex + step; i >= 0 && i < filteredRows.length; i += step) {
        const nextEl = inputRefs.current.get(i);
        if (nextEl && !nextEl.disabled) {
          nextEl.focus();
          nextEl.select();
          return;
        }
      }
    },
    [filteredRows.length]
  );

  const handleAmountChange = React.useCallback(
    (loanId: number, value: string) => {
      updateDraft(loanId, (curr) => {
        const nextKey =
          curr.saveState === "failed"
            ? createIdempotencyKey(`dc-${loanId}`)
            : curr.idempotencyKey;
        return {
          ...curr,
          amountRaw: value,
          previousPaidRaw: value,
          dirty: true,
          idempotencyKey: nextKey,
          errorMessage: curr.saveState === "failed" ? null : curr.errorMessage,
        };
      });
    },
    [updateDraft]
  );

  const rowMap = React.useMemo(() => {
    const map = new Map<number, DailyCollectionRowDTO>();
    for (const r of rows) map.set(r.loan_id, r);
    return map;
  }, [rows]);

  const handleIncrement = React.useCallback(
    (loanId: number) => {
      const row = rowMap.get(loanId);
      if (!row) return;
      const stepPaise = parseMoneyToPaise(row.default_daily_amount) ?? 0n;
      updateDraft(loanId, (curr) => {
        if (curr.status === "NOT_PAID") return curr;
        const currentPaise = parsePositiveRupeeInput(curr.amountRaw) ?? 0n;
        const nextRaw = paiseToPlainRupeeInput(currentPaise + stepPaise);
        return {
          ...curr,
          amountRaw: nextRaw,
          previousPaidRaw: nextRaw,
          dirty: true,
          idempotencyKey:
            curr.saveState === "failed"
              ? createIdempotencyKey(`dc-${loanId}`)
              : curr.idempotencyKey,
        };
      });
    },
    [rowMap, updateDraft]
  );

  const handleDecrement = React.useCallback(
    (loanId: number) => {
      const row = rowMap.get(loanId);
      if (!row) return;
      const stepPaise = parseMoneyToPaise(row.default_daily_amount) ?? 0n;
      updateDraft(loanId, (curr) => {
        if (curr.status === "NOT_PAID") return curr;
        const currentPaise = parsePositiveRupeeInput(curr.amountRaw) ?? 0n;
        const nextPaise = currentPaise - stepPaise;
        if (nextPaise <= 0n) return curr;
        const nextRaw = paiseToPlainRupeeInput(nextPaise);
        return {
          ...curr,
          amountRaw: nextRaw,
          previousPaidRaw: nextRaw,
          dirty: true,
          idempotencyKey:
            curr.saveState === "failed"
              ? createIdempotencyKey(`dc-${loanId}`)
              : curr.idempotencyKey,
        };
      });
    },
    [rowMap, updateDraft]
  );

  const handleToggleNotPaid = React.useCallback(
    (loanId: number) => {
      updateDraft(loanId, (curr) => {
        const nextStatus: CollectionStatus =
          curr.status === "PAID" ? "NOT_PAID" : "PAID";
        return {
          ...curr,
          status: nextStatus,
          amountRaw: nextStatus === "NOT_PAID" ? "0" : curr.previousPaidRaw || "0",
          dirty: true,
          idempotencyKey:
            curr.saveState === "failed"
              ? createIdempotencyKey(`dc-${loanId}`)
              : curr.idempotencyKey,
        };
      });
    },
    [updateDraft]
  );

  const handleSetToRemaining = React.useCallback(
    (loanId: number) => {
      const row = rowMap.get(loanId);
      if (!row) return;
      const remPaise = parseMoneyToPaise(row.remaining) ?? 0n;
      const nextRaw = paiseToPlainRupeeInput(remPaise);
      handleAmountChange(loanId, nextRaw);
    },
    [rowMap, handleAmountChange]
  );

  const openConfirmModal = React.useCallback(() => {
    if (metrics.submittableCount === 0 || isQueueBusy) return;
    if (metrics.invalidAmountLoanIds.size > 0) {
      announceAssertive(
        `${metrics.invalidAmountLoanIds.size} row(s) have blank or zero Paid amount. Enter an amount greater than ₹0 or mark Not Paid.`
      );
      const firstInvIdx = filteredRows.findIndex((r) =>
        metrics.invalidAmountLoanIds.has(r.loan_id)
      );
      if (firstInvIdx >= 0) {
        inputRefs.current.get(firstInvIdx)?.focus();
      }
      return;
    }
    if (metrics.overpaymentLoanIds.size > 0) {
      announceAssertive(
        `${metrics.overpaymentLoanIds.size} row(s) exceed remaining loan balance. Fix highlighted amounts before submitting.`
      );
      const firstOverIdx = filteredRows.findIndex((r) =>
        metrics.overpaymentLoanIds.has(r.loan_id)
      );
      if (firstOverIdx >= 0) {
        inputRefs.current.get(firstOverIdx)?.focus();
      }
      return;
    }
    setConfirmOpen(true);
  }, [
    metrics.submittableCount,
    metrics.invalidAmountLoanIds,
    metrics.overpaymentLoanIds,
    isQueueBusy,
    filteredRows,
    announceAssertive,
  ]);

  // Ctrl+Enter / Cmd+Enter opens Submit Confirmation Modal safely
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !confirmOpen) {
        e.preventDefault();
        openConfirmModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmOpen, openConfirmModal]);

  const executeSubmission = React.useCallback(
    async (targetLoanIds: number[], options?: { isRetry?: boolean }) => {
      if (targetLoanIds.length === 0 || isQueueBusy) return;
      const validIds = targetLoanIds.filter((loanId) => {
        const d = drafts[loanId];
        if (!d) return false;
        if (d.status === "NOT_PAID") return true;
        const p = parsePositiveRupeeInput(d.amountRaw);
        return p !== null && p > 0n;
      });
      if (validIds.length !== targetLoanIds.length) {
        announceAssertive("Fix blank or zero Paid rows before saving.");
        return;
      }

      setConfirmOpen(false);
      setIsQueueBusy(true);

      const batchId =
        options?.isRetry && submissionBatchIdRef.current
          ? submissionBatchIdRef.current
          : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `batch-${Date.now()}`;
      submissionBatchIdRef.current = batchId;

      const tasks: QueueRowTask[] = validIds
        .map((loanId) => {
          const d = drafts[loanId];
          if (!d) return null;
          return { loanId, idempotencyKey: d.idempotencyKey };
        })
        .filter((t): t is QueueRowTask => t !== null);

      const summary = await runRowSubmissionQueue({
        tasks,
        concurrency: 3,
        submitRow: async (task) => {
          const draft = drafts[task.loanId];
          const paise =
            draft.status === "NOT_PAID"
              ? 0n
              : (parsePositiveRupeeInput(draft.amountRaw) ?? -1n);
          if (draft.status === "PAID" && paise <= 0n) {
            throw new Error("Paid amount must be greater than ₹0.");
          }

          return apiRequest<CreateCollectionResponseDTO>("/collections", {
            method: "POST",
            idempotencyKey: task.idempotencyKey,
            body: {
              loan_id: task.loanId,
              collection_date: businessDate || undefined,
              status: draft.status,
              amount: paiseToWireString(paise),
              entry_source: "DAILY",
              reason: null,
              client_submission_id: batchId,
            },
          });
        },
        onRowStart: (loanId) => {
          updateDraft(loanId, (curr) => ({
            ...curr,
            saveState: "saving",
            errorMessage: null,
            errorCode: null,
          }));
        },
        onRowOutcome: (outcome) => {
          updateDraft(outcome.loanId, (curr) => {
            if (outcome.status === "saved") {
              return {
                ...curr,
                saveState: "saved",
                dirty: false,
                errorMessage: null,
                errorCode: null,
                savedEntry: outcome.response.entry,
              };
            }
            if (outcome.status === "recorded") {
              return {
                ...curr,
                saveState: "recorded",
                dirty: false,
                errorMessage: null,
                errorCode: null,
              };
            }
            return {
              ...curr,
              saveState: "failed",
              errorMessage: outcome.message,
              errorCode: outcome.code,
              // Retain SAME idempotencyKey for transient retries; rotate for validation failures
              idempotencyKey: outcome.canRetrySameKey
                ? curr.idempotencyKey
                : createIdempotencyKey(`dc-${outcome.loanId}`),
            };
          });
        },
      });

      setIsQueueBusy(false);
      setLastBatchNotice({
        saved: summary.savedCount,
        alreadyRecorded: summary.alreadyRecordedCount,
        failed: summary.failedCount,
      });

      if (summary.failedCount === 0) {
        submissionBatchIdRef.current = "";
      }

      const invalidations: Array<Promise<unknown>> = [
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["loans"] }),
        queryClient.invalidateQueries({ queryKey: ["ledger"] }),
        queryClient.invalidateQueries({ queryKey: ["reports"] }),
      ];
      if (summary.alreadyRecordedCount > 0 || summary.savedCount > 0) {
        // Pull authoritative existing_entry records and updated last_paid_date
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: ["daily-collection"] })
        );
      }
      void Promise.all(invalidations);

      if (summary.failedCount === 0) {
        notify(
          `${summary.savedCount} saved${
            summary.alreadyRecordedCount > 0
              ? ` · ${summary.alreadyRecordedCount} already saved`
              : ""
          }.`
        );
      } else {
        announceAssertive(
          `${summary.savedCount} saved, ${summary.failedCount} failed. Saved rows are safe. Use Retry Failed to send only failed rows.`
        );
      }
    },
    [drafts, businessDate, isQueueBusy, queryClient, notify, announceAssertive, updateDraft]
  );

  const submittableLoanIds = React.useMemo(
    () =>
      rows
        .filter((r) => {
          const d = drafts[r.loan_id];
          return d && (d.saveState === "pending" || d.saveState === "failed");
        })
        .map((r) => r.loan_id),
    [rows, drafts]
  );

  const failedLoanIds = React.useMemo(
    () =>
      rows
        .filter((r) => drafts[r.loan_id]?.saveState === "failed")
        .map((r) => r.loan_id),
    [rows, drafts]
  );

  // Confirm dialog detail lists
  const confirmDetails = React.useMemo(() => {
    const notPaidList: DailyCollectionRowDTO[] = [];
    const customList: Array<{
      row: DailyCollectionRowDTO;
      oldPaise: bigint;
      newPaise: bigint;
    }> = [];
    let paidCount = 0;
    let totalCashPaise = 0n;

    for (const loanId of submittableLoanIds) {
      const row = rowMap.get(loanId);
      const draft = drafts[loanId];
      if (!row || !draft) continue;
      if (draft.status === "NOT_PAID") {
        notPaidList.push(row);
      } else {
        paidCount += 1;
        const amtPaise = parsePositiveRupeeInput(draft.amountRaw) ?? 0n;
        const defPaise = parseMoneyToPaise(row.default_daily_amount) ?? 0n;
        totalCashPaise += amtPaise;
        if (amtPaise !== defPaise) {
          customList.push({ row, oldPaise: defPaise, newPaise: amtPaise });
        }
      }
    }

    return {
      totalRows: submittableLoanIds.length,
      paidCount,
      notPaidList,
      customList,
      totalCashPaise,
    };
  }, [submittableLoanIds, rowMap, drafts]);

  return (
    <div className="space-y-4 pb-24">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#059669]">
            Nightly Operations
          </p>
          <h1
            id="main-heading"
            tabIndex={-1}
            className="mt-1 text-[26px] font-semibold leading-tight tracking-tight text-[var(--color-text-primary)]"
          >
            Daily Collection
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {businessDate ? (
              <>
                Business Date:{" "}
                <strong className="num text-[var(--color-text-primary)]">
                  {formatDateIst(businessDate, { includeWeekday: true })}
                </strong>{" "}
                (Auto · IST) · Default Paid; toggle only Not Paid.
              </>
            ) : (
              "Loading business date (IST)…"
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="secondary" onClick={() => setBackdatedOpen(true)}>
            <Clock className="h-4 w-4 text-slate-600" aria-hidden="true" />
            Backdated Entry
          </Button>
          <Button variant="primary" onClick={() => openNewLoanModal(null)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Loan
          </Button>
        </div>
      </div>

      {/* Persistent Partial Failure / Outcome Banner (never auto-dismisses on failures!) */}
      {lastBatchNotice && lastBatchNotice.failed > 0 ? (
        <ErrorBanner
          title={`${lastBatchNotice.saved} saved · ${lastBatchNotice.failed} failed`}
          message="Saved rows are safe and will NOT be re-sent. Fix or retry only the failed rows."
          actions={
            failedLoanIds.length > 0 ? (
              <Button
                variant="secondary"
                size="sm"
                loading={isQueueBusy}
                loadingText="Retrying…"
                onClick={() => void executeSubmission(failedLoanIds, { isRetry: true })}
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry Failed ({failedLoanIds.length})
              </Button>
            ) : null
          }
        />
      ) : null}

      {metrics.overpaymentLoanIds.size > 0 ? (
        <div
          role="alert"
          className="animate-fade-up flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-err-border)] bg-[var(--color-err-bg)] px-4 py-2.5 text-sm font-medium text-[var(--color-err-text)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {metrics.overpaymentLoanIds.size} row(s) exceed remaining loan balance.
            Adjust highlighted rows before submitting.
          </span>
        </div>
      ) : null}

      {/* Read-Only Summary Cards (Active Loans + Today's Collection) */}
      {rows.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="surface-card px-5 py-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">
              Active Loans
            </p>
            <p className="num mt-1 text-2xl font-semibold text-[var(--color-text-primary)]">
              {rows.length}
            </p>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              {metrics.recordedOrSavedCount} saved
            </p>
          </div>
          <div className="surface-card px-5 py-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#047857]">
              Today&apos;s Collection
            </p>
            <p className="num mt-1 text-2xl font-semibold text-[#047857]">
              {formatInr(metrics.todayCollectedPaise)}
            </p>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              {metrics.todayPaidCount} paid
              {metrics.todayNotPaidCount > 0
                ? ` · ${metrics.todayNotPaidCount} not paid`
                : ""}
            </p>
          </div>
        </div>
      ) : null}

      {/* Search & Filter Toolbar */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <search className="w-full sm:max-w-sm">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              announcePolite(`${filteredRows.length} rows shown.`);
            }}
            className="relative"
          >
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              data-page-search="true"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Kannada name or extra name…"
              aria-label="Search daily collection borrowers"
              className="touch-input h-10 w-full rounded-[var(--radius-md)] border border-[#cbd5e1] bg-[#fbfcfe] pl-9 pr-3 text-sm text-[var(--color-text-primary)] transition-all hover:border-[#94a3b8] focus:border-[var(--color-accent-blue)] focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-500/12"
            />
          </form>
        </search>

        <div
          className="inline-flex rounded-xl border border-[#e2e8f0] bg-[#f1f5f9] p-1 text-xs font-semibold"
          role="group"
          aria-label="Filter collection status"
        >
          {(["ALL", "PAID", "NOT_PAID"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              aria-pressed={statusFilter === tab}
              onClick={() => setStatusFilter(tab)}
              className={`rounded-lg px-3.5 py-1.5 transition-all cursor-pointer ${
                statusFilter === tab
                  ? "bg-white text-[var(--color-text-primary)] shadow-[0_1px_3px_rgb(15_23_42/0.12)]"
                  : "text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              {tab === "ALL" ? "All" : tab === "PAID" ? "Paid" : "Not Paid"}
            </button>
          ))}
        </div>
      </div>

      {/* Table States */}
      {dailyQuery.isError ? (
        <ErrorBanner
          message={getUserFriendlyErrorMessage(dailyQuery.error)}
          onRetry={() => void dailyQuery.refetch()}
          retrying={dailyQuery.isFetching}
        />
      ) : dailyQuery.isLoading ? (
        <TableSkeleton rows={10} columns={9} rowHeight={52} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No active loans due for collection"
          description="Create a loan to start nightly daily collection entries."
          action={
            <Button variant="primary" onClick={() => openNewLoanModal(null)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Loan
            </Button>
          }
        />
      ) : filteredRows.length === 0 ? (
        <EmptyState
          title="No matching rows"
          description="No active loans match your current search or filter."
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setSearch("");
                setStatusFilter("ALL");
              }}
            >
              Clear Filters
            </Button>
          }
        />
      ) : (
        <LedgerTableShell
          caption="Daily Collection fast-entry ledger"
          busy={dailyQuery.isFetching && !isQueueBusy}
          tableClassName="table-fixed-cols"
          colgroup={
            <colgroup>
              <col style={{ width: "4%" }} />
              <col style={{ width: "14%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "8%" }} />
              <col style={{ width: "17%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "14%" }} />
              <col style={{ width: "13%" }} />
            </colgroup>
          }
        >
          <thead>
            <tr>
              <th scope="col" className="align-center">
                #
              </th>
              <th scope="col">Borrower</th>
              <th scope="col" className="align-center">
                Loan Amount
              </th>
              <th scope="col" className="align-center">
                Loan Date
              </th>
              <th scope="col" className="align-center">
                Default
              </th>
              <th scope="col" className="align-center">
                Today
              </th>
              <th scope="col" className="align-center">
                Last Paid Date
              </th>
              <th scope="col" className="align-center">
                Status
              </th>
              <th scope="col" className="align-center">
                Save State
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row, idx) => {
              const draft = drafts[row.loan_id] ?? initDraftFromRow(row);
              return (
                <DailyCollectionRow
                  key={row.loan_id}
                  index={idx}
                  row={row}
                  draft={draft}
                  multiLoanBadge={loanOrdinalMap.get(row.loan_id) ?? null}
                  isOverpayment={metrics.overpaymentLoanIds.has(row.loan_id)}
                  isInvalidAmount={metrics.invalidAmountLoanIds.has(row.loan_id)}
                  isQueueBusy={isQueueBusy}
                  onAmountChange={handleAmountChange}
                  onIncrement={handleIncrement}
                  onDecrement={handleDecrement}
                  onToggleNotPaid={handleToggleNotPaid}
                  onSetToRemaining={handleSetToRemaining}
                  onRetrySingle={(loanId) => void executeSubmission([loanId], { isRetry: true })}
                  onOpenCorrection={(entry, rem) =>
                    setCorrectionState({ entry, remaining: rem })
                  }
                  onArrowNavigate={handleArrowNavigate}
                  registerInputRef={registerInputRef}
                />
              );
            })}
          </tbody>
        </LedgerTableShell>
      )}

      {/* Bottom Submit Footer Bar (sticky so it never covers short lists on landscape phones) */}
      {rows.length > 0 ? (
        <div
          className="sticky bottom-0 z-20 -mx-3 rounded-t-xl border border-[var(--color-border-card)] bg-white/95 px-4 py-3 shadow-[var(--shadow-dock)] backdrop-blur-md sm:-mx-5 lg:-mx-6 lg:rounded-none lg:border-x-0 lg:border-b-0"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-end gap-3">
            <div className="flex items-center gap-2 max-sm:w-full">
              {failedLoanIds.length > 0 ? (
                <Button
                  variant="secondary"
                  loading={isQueueBusy}
                  loadingText="Retrying…"
                  onClick={() => void executeSubmission(failedLoanIds, { isRetry: true })}
                >
                  Retry Failed ({failedLoanIds.length})
                </Button>
              ) : null}
              <Button
                variant="primary"
                size="lg"
                className="max-sm:flex-1"
                disabled={metrics.submittableCount === 0 || isQueueBusy}
                loading={isQueueBusy}
                loadingText="Saving…"
                onClick={openConfirmModal}
              >
                Submit
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Confirmation Modal (<dialog closedby="closerequest">) */}
      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Confirm Daily Collection"
        description={
          businessDate
            ? `Business Date: ${formatDateIst(businessDate, { includeWeekday: true })} (IST)`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => void executeSubmission(submittableLoanIds)}
            >
              Confirm &amp; Save ({confirmDetails.totalRows})
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-sm">
          <dl className="space-y-1.5 rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)] p-3.5">
            <div className="flex justify-between gap-2">
              <dt className="text-[var(--color-text-secondary)]">Rows to save now</dt>
              <dd className="num font-semibold text-[var(--color-text-primary)]">
                {confirmDetails.totalRows} active{" "}
                {confirmDetails.totalRows === 1 ? "loan" : "loans"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[var(--color-text-secondary)]">Paid</dt>
              <dd className="num font-semibold text-[var(--color-ok-text)]">
                {confirmDetails.paidCount}{" "}
                {confirmDetails.paidCount === 1 ? "loan" : "loans"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[var(--color-text-secondary)]">Not Paid (₹0)</dt>
              <dd className="num font-semibold text-[var(--color-warn-text)]">
                {confirmDetails.notPaidList.length}{" "}
                {confirmDetails.notPaidList.length === 1 ? "loan" : "loans"}
              </dd>
            </div>
            <div className="flex justify-between gap-2 border-t border-[var(--color-border-subtle)] pt-1.5">
              <dt className="font-semibold text-[var(--color-text-primary)]">
                Total cash collection
              </dt>
              <dd className="num text-base font-semibold text-[var(--color-text-primary)]">
                {formatInr(confirmDetails.totalCashPaise)}
              </dd>
            </div>
          </dl>

          {confirmDetails.notPaidList.length > 0 ? (
            <div>
              <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--color-warn-text)]">
                Not Paid list ({confirmDetails.notPaidList.length})
              </h2>
              <ul className="max-h-36 space-y-1 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--color-warn-border)] bg-[var(--color-warn-bg)] px-3 py-2 text-xs">
                {confirmDetails.notPaidList.map((r) => (
                  <li key={r.loan_id}>
                    <span lang="kn" className="kn-text font-semibold">
                      {r.person.name_kn}
                    </span>
                    {r.person.extra_name ? ` (${r.person.extra_name})` : ""} —{" "}
                    <span className="num">{formatInr(r.loan_amount)} loan</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {confirmDetails.customList.length > 0 ? (
            <div>
              <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">
                Custom amounts changed from default ({confirmDetails.customList.length})
              </h2>
              <ul className="max-h-36 space-y-1 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] px-3 py-2 text-xs">
                {confirmDetails.customList.map(({ row, oldPaise, newPaise }) => (
                  <li key={row.loan_id} className="num">
                    <span lang="kn" className="kn-text font-semibold">
                      {row.person.name_kn}
                    </span>
                    {row.person.extra_name ? ` (${row.person.extra_name})` : ""} —{" "}
                    {formatInr(oldPaise)} → <strong>{formatInr(newPaise)}</strong> (
                    {formatSignedInr(newPaise - oldPaise)})
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="text-xs leading-relaxed text-[var(--color-text-muted)]">
            Note: Each row is saved independently. If one row fails, the other saved rows
            remain safely recorded and will not be rolled back.
          </p>
        </div>
      </Dialog>

      {/* Backdated Entry Drawer */}
      <BackdatedEntryDrawer
        open={backdatedOpen}
        onClose={() => setBackdatedOpen(false)}
        onOpenCorrection={(entry, rem) =>
          setCorrectionState({ entry, remaining: rem })
        }
      />

      {/* Audited Correction Drawer */}
      <AuditedCorrectionDrawer
        open={Boolean(correctionState.entry)}
        entry={correctionState.entry}
        loanRemaining={correctionState.remaining}
        onClose={() => setCorrectionState({ entry: null, remaining: "0.00" })}
        onSuccess={(res) => {
          const paise = parseMoneyToPaise(res.entry.amount) ?? 0n;
          updateDraft(res.entry.loan_id, (curr) => ({
            ...curr,
            status: res.entry.status,
            amountRaw: paiseToPlainRupeeInput(paise),
            savedEntry: res.entry,
            saveState: "recorded",
            dirty: false,
          }));
        }}
      />
    </div>
  );
}
