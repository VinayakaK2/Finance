"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Clock, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import * as React from "react";
import {
  apiRequest,
  createIdempotencyKey,
  getUserFriendlyErrorMessage,
} from "@/lib/api-client";
import type {
  CollectionEntryDTO,
  CompletionPreviewDTO,
  LoanDetailDTO,
} from "@/lib/api-types";
import { formatDateIst, formatDateTimeIst } from "@/lib/format-date";
import { formatInr, formatPct, parseMoneyToPaise } from "@/lib/format-inr";
import { useAppContext } from "@/components/providers/AppProviders";
import { LedgerTableShell } from "@/components/data-table/DataTable";
import { InrAmount } from "@/components/money/InrAmount";
import {
  BackdatedBadge,
  CompletionAdjustmentBadge,
  CorrectionBadge,
  CustomAmountBadge,
  LoanStatusBadge,
  PaymentStatusBadge,
  SupersededBadge,
} from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
  WarningBanner,
} from "@/components/ui/FeedbackStates";
import { AuditedCorrectionDrawer } from "@/features/collections/AuditedCorrectionDrawer";
import { BackdatedEntryDrawer } from "@/features/collections/BackdatedEntryDrawer";

export default function LoanDetailPage() {
  const params = useParams<{ loanId: string }>();
  const loanId = Number(params.loanId);
  const queryClient = useQueryClient();
  const { user, settings, openNewLoanModal, notify } = useAppContext();

  const [includeSuperseded, setIncludeSuperseded] = React.useState(false);
  const [backdatedOpen, setBackdatedOpen] = React.useState(false);
  const [correctionEntry, setCorrectionEntry] =
    React.useState<CollectionEntryDTO | null>(null);
  const [completeOpen, setCompleteOpen] = React.useState(false);
  const [reopenOpen, setReopenOpen] = React.useState(false);

  const loanQuery = useQuery({
    queryKey: ["loan-detail", loanId, includeSuperseded],
    queryFn: () =>
      apiRequest<LoanDetailDTO>(`/loans/${loanId}`, {
        query: { include_superseded: includeSuperseded },
      }),
    enabled: Number.isInteger(loanId) && loanId > 0,
  });

  const loan = loanQuery.data;

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["loan-detail", loanId] }),
      queryClient.invalidateQueries({ queryKey: ["loans"] }),
      queryClient.invalidateQueries({ queryKey: ["daily-collection"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["ledger"] }),
      queryClient.invalidateQueries({ queryKey: ["reports"] }),
    ]);
  };

  if (!Number.isInteger(loanId) || loanId <= 0) {
    return (
      <EmptyState
        title="Loan not found"
        description="Invalid loan ID in address."
        action={
          <Link href="/loans" className="text-sm font-medium text-[var(--color-accent-blue)] hover:underline">
            ← Back to All Loans
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="text-xs font-medium text-[var(--color-text-muted)]">
        <Link href="/loans" className="text-[var(--color-accent-blue)] hover:underline">
          ← All Loans
        </Link>
        {loan ? (
          <>
            <span className="mx-1.5">/</span>
            <span lang="kn" className="kn-text">
              {loan.person.name_kn}
            </span>
          </>
        ) : null}
      </div>

      {loanQuery.isError ? (
        <ErrorBanner
          message={getUserFriendlyErrorMessage(loanQuery.error)}
          onRetry={() => void loanQuery.refetch()}
        />
      ) : loanQuery.isLoading || !loan ? (
        <div className="space-y-4">
          <div className="skeleton-bar h-7 w-64" />
          <TableSkeleton rows={6} columns={5} rowHeight={44} />
        </div>
      ) : (
        <>
          {/* Header */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1
                  id="main-heading"
                  tabIndex={-1}
                  lang="kn"
                  className="kn-text text-[26px] font-semibold leading-snug tracking-tight text-[var(--color-text-primary)]"
                >
                  {loan.person.name_kn}
                </h1>
                {loan.person.extra_name ? (
                  <span lang="kn" className="kn-text text-sm font-medium text-[var(--color-text-secondary)]">
                    ({loan.person.extra_name})
                  </span>
                ) : null}
                <LoanStatusBadge status={loan.status} />
              </div>
              <p className="num mt-1 text-xs text-[var(--color-text-muted)]">
                {loan.loan_code} · Created {formatDateIst(loan.loan_date)} by{" "}
                {loan.created_by_name}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                variant="secondary"
                onClick={() =>
                  openNewLoanModal({
                    id: loan.person.id,
                    name_kn: loan.person.name_kn,
                    extra_name: loan.person.extra_name,
                  })
                }
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Loan for Borrower
              </Button>
              {loan.status === "ACTIVE" ? (
                <Button variant="primary" onClick={() => setCompleteOpen(true)}>
                  Mark Completed &amp; Reconcile
                </Button>
              ) : null}
            </div>
          </div>

          {/* 4-up Summary KPI Cards */}
          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <div className="surface-card-interactive p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">
                Repayment Target
              </p>
              <p className="num mt-1.5 text-2xl font-semibold text-[var(--color-text-primary)]">
                <InrAmount value={loan.loan_amount} />
              </p>
              <p className="num mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                Disbursed: {formatInr(loan.disbursed_amount)}
              </p>
            </div>
            <div className="surface-card-interactive p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#047857]">
                Recorded Cash
              </p>
              <p className="num mt-1.5 text-2xl font-semibold text-[#047857]">
                <InrAmount value={loan.recorded_collected} />
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                Actual entries collected
              </p>
            </div>
            <div className="surface-card-interactive p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#3730a3]">
                Completion Adj.
              </p>
              <p className="num mt-1.5 text-2xl font-semibold text-[#3730a3]">
                <InrAmount
                  value={
                    (parseMoneyToPaise(loan.completion_adjustment) ?? 0n) > 0n
                      ? loan.completion_adjustment
                      : "0.00"
                  }
                />
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                Non-cash reconciliation
              </p>
            </div>
            <div className="surface-card-interactive p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#1d4ed8]">
                Remaining
              </p>
              <p className="num mt-1.5 text-2xl font-semibold text-[var(--color-text-primary)]">
                <InrAmount value={loan.remaining} />
              </p>
              <p className="num mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                Collection: {formatPct(loan.collection_pct)}
              </p>
            </div>
          </div>

          {/* Authoritative Breakdown Card */}
          <section
            aria-labelledby="breakdown-heading"
            className="surface-card p-5 sm:p-6"
          >
            <h2
              id="breakdown-heading"
              className="mb-3 text-base font-semibold tracking-tight text-[var(--color-text-primary)]"
            >
              Financial Breakdown (Authoritative)
            </h2>
            <dl className="grid grid-cols-1 gap-x-12 gap-y-0 md:grid-cols-2 text-sm">
              <DetailRow label="Loan Amount (Target)" value={<InrAmount value={loan.loan_amount} />} />
              <DetailRow
                label="Recorded Collections (Cash)"
                value={
                  <InrAmount
                    value={loan.recorded_collected}
                    className="text-[var(--color-ok-text)]"
                  />
                }
              />
              <DetailRow
                label={`Deduction (${formatPct(loan.deduction_pct)})`}
                value={<InrAmount value={loan.deduction_amount} />}
              />
              <DetailRow
                label="Completion Adjustment"
                value={
                  <InrAmount
                    value={
                      (parseMoneyToPaise(loan.completion_adjustment) ?? 0n) > 0n
                        ? loan.completion_adjustment
                        : null
                    }
                    className="text-[var(--color-done-text)]"
                  />
                }
              />
              <DetailRow label="Actual Disbursed" value={<InrAmount value={loan.disbursed_amount} />} />
              <DetailRow
                label="Accounted Repaid"
                value={<InrAmount value={loan.accounted_settled} />}
              />
              <DetailRow
                label="Loan Date"
                value={<span className="num">{formatDateIst(loan.loan_date)}</span>}
              />
              <DetailRow label="Remaining" value={<InrAmount value={loan.remaining} />} />
              <DetailRow
                label="Default Daily Amount"
                value={<InrAmount value={loan.default_daily_amount} />}
                last
              />
              <DetailRow
                label="Collection %"
                value={<span className="num">{formatPct(loan.collection_pct)}</span>}
                last
              />
            </dl>
            <p className="num mt-4 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-4 py-2.5 text-sm font-medium text-[var(--color-text-primary)]">
              Collected: {formatInr(loan.recorded_collected)}
              {(parseMoneyToPaise(loan.completion_adjustment) ?? 0n) > 0n ? (
                <>
                  <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
                  Adjustment: {formatInr(loan.completion_adjustment)}
                </>
              ) : null}
              <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
              Remaining: {formatInr(loan.remaining)}
              <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
              Collection: {formatPct(loan.collection_pct)}
            </p>
            {loan.notes ? (
              <p className="mt-2.5 text-xs text-[var(--color-text-muted)]">
                Note: {loan.notes}
              </p>
            ) : null}
          </section>

          {/* Sibling Loans */}
          {loan.sibling_loans.length > 0 ? (
            <section
              aria-labelledby="siblings-heading"
              className="surface-card p-5"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 id="siblings-heading" className="text-sm font-semibold text-[var(--color-text-primary)]">
                  Other Loans for{" "}
                  <span lang="kn" className="kn-text">
                    {loan.person.name_kn}
                  </span>{" "}
                  ({loan.sibling_loans.length})
                </h2>
                <Button
                  variant="icon"
                  aria-label={`Add another loan for ${loan.person.name_kn}`}
                  onClick={() =>
                    openNewLoanModal({
                      id: loan.person.id,
                      name_kn: loan.person.name_kn,
                      extra_name: loan.person.extra_name,
                    })
                  }
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
              <ul className="divide-y divide-[var(--color-border-subtle)] text-sm">
                {loan.sibling_loans.map((sib) => (
                  <li
                    key={sib.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <div className="flex flex-wrap items-center gap-2 num">
                      <span className="font-semibold">{formatInr(sib.loan_amount)}</span>
                      <span className="text-xs text-[var(--color-text-muted)]">
                        {formatDateIst(sib.loan_date)}
                      </span>
                      <span className="text-xs text-[var(--color-text-secondary)]">
                        Remaining: {formatInr(sib.remaining)}
                      </span>
                      <LoanStatusBadge status={sib.status} />
                    </div>
                    <Link
                      href={`/loans/${sib.id}`}
                      className="text-xs font-medium text-[var(--color-accent-blue)] hover:underline"
                    >
                      View →
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* Collection History */}
          <section aria-labelledby="history-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                id="history-heading"
                className="text-base font-semibold text-[var(--color-text-primary)]"
              >
                Collection History
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--color-text-secondary)]">
                  <input
                    type="checkbox"
                    checked={includeSuperseded}
                    onChange={(e) => setIncludeSuperseded(e.target.checked)}
                    className="h-4 w-4 accent-[var(--color-action-primary)]"
                  />
                  Show superseded
                </label>
                {loan.status === "ACTIVE" ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setBackdatedOpen(true)}
                  >
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    Add Backdated
                  </Button>
                ) : null}
              </div>
            </div>

            {loan.collection_entries.length === 0 ? (
              <EmptyState
                title="No collection entries yet"
                description="Entries will appear here after Daily Collection submission or backdated entry."
                action={
                  loan.status === "ACTIVE" ? (
                    <Button
                      variant="secondary"
                      onClick={() => setBackdatedOpen(true)}
                    >
                      <Clock className="h-4 w-4" aria-hidden="true" />
                      Add Backdated Entry
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <LedgerTableShell
                caption="Loan collection history"
                tableClassName="table-fixed-cols"
                colgroup={
                  <colgroup>
                    <col style={{ width: "13%" }} />
                    <col style={{ width: "17%" }} />
                    <col style={{ width: "11%" }} />
                    <col style={{ width: "10%" }} />
                    <col style={{ width: "11%" }} />
                    <col style={{ width: "15%" }} />
                    <col style={{ width: "14%" }} />
                    <col style={{ width: "9%" }} />
                  </colgroup>
                }
              >
                <thead>
                  <tr>
                    <th scope="col" className="align-center">Payment Date</th>
                    <th scope="col" className="align-center">Recorded At (IST)</th>
                    <th scope="col" className="align-center">
                      Amount
                    </th>
                    <th scope="col" className="align-center">
                      Default
                    </th>
                    <th scope="col" className="align-center">Status</th>
                    <th scope="col" className="align-center">Flags</th>
                    <th scope="col">By</th>
                    <th scope="col" className="align-center">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loan.collection_entries.map((entry) => {
                    const superseded = !entry.is_active;
                    return (
                      <tr
                        key={entry.id}
                        className={superseded ? "row-superseded" : ""}
                      >
                        <td
                          className={`num align-center whitespace-nowrap text-sm ${
                            superseded ? "line-through" : "font-medium"
                          }`}
                        >
                          {formatDateIst(entry.collection_date)}
                        </td>
                        <td className="num align-center whitespace-nowrap text-xs text-[var(--color-text-secondary)]">
                          {formatDateTimeIst(entry.created_at, { omitZone: true })}
                        </td>
                        <td
                          className={`align-center whitespace-nowrap font-semibold ${
                            superseded ? "line-through" : ""
                          }`}
                        >
                          <InrAmount value={entry.amount} />
                        </td>
                        <td className="align-center whitespace-nowrap text-xs text-[var(--color-text-muted)]">
                          <InrAmount value={entry.default_amount_snapshot} />
                        </td>
                        <td className="align-center">
                          <PaymentStatusBadge status={entry.status} />
                        </td>
                        <td className="align-center">
                          <div className="flex flex-wrap justify-center gap-1 max-sm:justify-start">
                            {entry.is_backdated ? <BackdatedBadge /> : null}
                            {entry.is_custom_amount ? <CustomAmountBadge /> : null}
                            {entry.entry_source === "CORRECTION" ? (
                              <CorrectionBadge />
                            ) : null}
                            {superseded ? <SupersededBadge /> : null}
                          </div>
                        </td>
                        <td className="text-xs text-[var(--color-text-secondary)]">
                          {entry.created_by_name}
                          {entry.reason ? (
                            <p className="mt-0.5 text-[11px] leading-snug text-[var(--color-text-muted)]" title={entry.reason}>
                              {entry.reason}
                            </p>
                          ) : null}
                        </td>
                        <td className="align-center">
                          {!superseded && loan.status === "ACTIVE" ? (
                            <button
                              type="button"
                              aria-label={`Edit entry for ${formatDateIst(entry.collection_date)}`}
                              title="Edit / correct entry"
                              onClick={() => setCorrectionEntry(entry)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#cbd5e1] bg-white text-[var(--color-accent-blue)] transition-colors hover:border-[#3b82f6] hover:bg-[#eff6ff] cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          ) : (
                            <span className="text-xs text-[var(--color-text-disabled)]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </LedgerTableShell>
            )}
          </section>

          {/* Reconciliation & Adjustment Record */}
          {loan.active_completion_adjustment ||
          loan.completion_adjustments_history.length > 0 ? (
            <section
              aria-labelledby="reconciliation-heading"
              className="rounded-[var(--radius-md)] border border-[var(--color-done-border)] bg-[var(--color-done-bg)]/50 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2
                    id="reconciliation-heading"
                    className="text-sm font-semibold text-[var(--color-done-text)]"
                  >
                    Reconciliation &amp; Completion Adjustment
                  </h2>
                  <CompletionAdjustmentBadge />
                </div>
                {loan.status === "COMPLETED" &&
                user?.role === "OWNER" &&
                settings?.allow_reopen_completed_loan ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setReopenOpen(true)}
                  >
                    Reopen Loan
                  </Button>
                ) : null}
              </div>

              {loan.active_completion_adjustment ? (
                <div className="text-sm space-y-1 text-[var(--color-text-primary)]">
                  <p className="num">
                    Target: <strong>{formatInr(loan.active_completion_adjustment.repayment_target_snapshot)}</strong>
                    <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
                    Recorded Cash:{" "}
                    <strong>{formatInr(loan.active_completion_adjustment.recorded_collected_snapshot)}</strong>
                    <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
                    Adjustment:{" "}
                    <strong className="text-[var(--color-done-text)]">
                      {formatInr(loan.active_completion_adjustment.adjustment_amount)}
                    </strong>{" "}
                    (Not a cash entry)
                  </p>
                  <p className="text-xs text-[var(--color-text-secondary)]">
                    Reason: &ldquo;{loan.active_completion_adjustment.reason}&rdquo;
                  </p>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Confirmed by {loan.active_completion_adjustment.confirmed_by_name} ·{" "}
                    {formatDateTimeIst(loan.active_completion_adjustment.confirmed_at)}
                  </p>
                </div>
              ) : null}
            </section>
          ) : null}

          {/* Drawers & Modals */}
          <BackdatedEntryDrawer
            open={backdatedOpen}
            preselectedLoanId={loan.id}
            onClose={() => setBackdatedOpen(false)}
            onOpenCorrection={(entry) => setCorrectionEntry(entry)}
          />

          <AuditedCorrectionDrawer
            open={Boolean(correctionEntry)}
            entry={correctionEntry}
            loanRemaining={loan.remaining}
            onClose={() => setCorrectionEntry(null)}
          />

          <CompleteReconcileModal
            open={completeOpen}
            loan={loan}
            onClose={() => setCompleteOpen(false)}
            onCompleted={async () => {
              setCompleteOpen(false);
              await invalidateAll();
              notify(`Loan ${loan.loan_code} marked completed and reconciled.`);
            }}
          />

          <ReopenLoanModal
            open={reopenOpen}
            loan={loan}
            onClose={() => setReopenOpen(false)}
            onReopened={async () => {
              setReopenOpen(false);
              await invalidateAll();
              notify(`Loan ${loan.loan_code} reopened.`);
            }}
          />
        </>
      )}
    </div>
  );
}

function DetailRow({
  label,
  value,
  last = false,
}: {
  label: string;
  value: React.ReactNode;
  last?: boolean;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 border-b border-[var(--color-border-subtle)] py-2 ${
        last ? "md:border-b-0" : ""
      }`}
    >
      <dt className="text-[var(--color-text-secondary)]">{label}</dt>
      <dd className="font-semibold text-[var(--color-text-primary)]">{value}</dd>
    </div>
  );
}

function CompleteReconcileModal({
  open,
  loan,
  onClose,
  onCompleted,
}: {
  open: boolean;
  loan: LoanDetailDTO;
  onClose: () => void;
  onCompleted: () => Promise<void>;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Mark Completed & Reconcile"
      description={`${loan.person.name_kn}${loan.person.extra_name ? ` (${loan.person.extra_name})` : ""} · ${formatInr(loan.loan_amount)} Loan`}
      size="md"
    >
      <CompleteReconcileForm
        key={`${loan.id}-${loan.version}`}
        loan={loan}
        onClose={onClose}
        onCompleted={onCompleted}
      />
    </Dialog>
  );
}

function CompleteReconcileForm({
  loan,
  onClose,
  onCompleted,
}: {
  loan: LoanDetailDTO;
  onClose: () => void;
  onCompleted: () => Promise<void>;
}) {
  const [reason, setReason] = React.useState("");
  const [confirmed, setConfirmed] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const idempotencyKeyRef = React.useRef<string>(createIdempotencyKey("comp"));

  const previewQuery = useQuery({
    queryKey: ["completion-preview", loan.id],
    queryFn: () =>
      apiRequest<CompletionPreviewDTO>(`/loans/${loan.id}/completion-preview`),
    staleTime: 0,
  });

  const preview = previewQuery.data;
  const adjPaise = preview
    ? (parseMoneyToPaise(preview.proposed_adjustment) ?? 0n)
    : 0n;
  const canConfirm =
    Boolean(preview) &&
    !preview?.overpayment_anomaly &&
    confirmed &&
    reason.trim().length >= 3 &&
    !submitting;

  const handleConfirm = async () => {
    if (!preview || !canConfirm) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/loans/${loan.id}/complete`, {
        method: "POST",
        idempotencyKey: idempotencyKeyRef.current,
        body: {
          expected_version: preview.loan_version,
          expected_recorded_collected: preview.recorded_collected,
          closure_date: preview.business_date,
          reason: reason.trim(),
          confirmed_full_repayment: true,
        },
      });
      await onCompleted();
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 409 || status === 422) {
        idempotencyKeyRef.current = createIdempotencyKey("comp");
      }
      setError(getUserFriendlyErrorMessage(err));
      void previewQuery.refetch();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 text-sm">
      {error ? <ErrorBanner message={error} /> : null}
      {previewQuery.isError ? (
        <ErrorBanner
          message={getUserFriendlyErrorMessage(previewQuery.error)}
          onRetry={() => void previewQuery.refetch()}
        />
      ) : previewQuery.isLoading || !preview ? (
        <div className="space-y-2">
          <div className="skeleton-bar h-5 w-full" />
          <div className="skeleton-bar h-5 w-3/4" />
          <div className="skeleton-bar h-5 w-2/3" />
        </div>
      ) : (
        <>
          <dl className="space-y-1.5 rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)] p-3.5">
            <div className="flex justify-between">
              <dt className="text-[var(--color-text-secondary)]">Repayment Target</dt>
              <dd className="num font-semibold">{formatInr(preview.repayment_target)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--color-text-secondary)]">
                Recorded Cash Collections (actual entries)
              </dt>
              <dd className="num font-semibold text-[var(--color-ok-text)]">
                {formatInr(preview.recorded_collected)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--color-text-secondary)]">
                Proposed Completion Adjustment
              </dt>
              <dd className="num font-semibold text-[var(--color-done-text)]">
                {formatInr(preview.proposed_adjustment)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-[var(--color-border-subtle)] pt-1.5">
              <dt className="font-semibold">Final Accounted Repaid</dt>
              <dd className="num font-semibold">
                {formatInr(preview.accounted_settled_after)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="font-semibold">Resulting Remaining</dt>
              <dd className="num font-semibold">{formatInr(preview.remaining_after)}</dd>
            </div>
          </dl>

          {preview.overpayment_anomaly ? (
            <ErrorBanner
              title="Overpayment detected — cannot complete automatically"
              message="Recorded cash collections currently exceed the repayment target. Review and correct the collection history before completing this loan."
            />
          ) : null}

          {preview.zero_recorded_warning ? (
            <WarningBanner>
              <div className="flex items-start gap-2 font-medium">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Warning: No cash collections (₹0) have been recorded for this loan.
                  Completing now will record a{" "}
                  <strong className="num">{formatInr(preview.proposed_adjustment)}</strong>{" "}
                  Completion Adjustment.
                </span>
              </div>
            </WarningBanner>
          ) : null}

          <p className="rounded-[var(--radius-md)] border border-[var(--color-done-border)] bg-[var(--color-done-bg)] p-3 text-xs leading-relaxed text-[var(--color-done-text)]">
            No fake daily collection entries or fake interest will be created. Recorded
            daily collections remain {formatInr(preview.recorded_collected)}. Any
            remaining shortfall is stored as a separate{" "}
            <strong>Completion Adjustment (not a cash entry)</strong>. This loan will be
            removed from Daily Collection immediately.
          </p>

          <div>
            <label
              htmlFor="comp-reason"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Reason / Reconciliation Note{" "}
              <span className="text-[var(--color-err-text)]">*</span>
            </label>
            <textarea
              id="comp-reason"
              rows={3}
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Full repayment received offline; missed final entries reconciled."
              className="w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] p-2.5 text-sm"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-[var(--color-text-primary)]">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-action-primary)]"
            />
            <span>
              {adjPaise === 0n
                ? `I confirm full repayment of ${formatInr(preview.repayment_target)} has been received and close this loan.`
                : `I confirm full repayment of ${formatInr(preview.repayment_target)} has actually been received and understand ${formatInr(preview.proposed_adjustment)} will be recorded as a Completion Adjustment (not a cash entry).`}
            </span>
          </label>
          {!canConfirm && !preview.overpayment_anomaly ? (
            <p className="text-xs text-[var(--color-text-muted)]">
              Enter a reason (at least 3 characters) and check the confirmation box to enable completion.
            </p>
          ) : null}
        </>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--color-border-subtle)] pt-3">
        <Button variant="secondary" autoFocus onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button
          variant="primary"
          disabled={!canConfirm}
          loading={submitting}
          loadingText="Completing…"
          onClick={() => void handleConfirm()}
        >
          Confirm Completion
        </Button>
      </div>
    </div>
  );
}

function ReopenLoanModal({
  open,
  loan,
  onClose,
  onReopened,
}: {
  open: boolean;
  loan: LoanDetailDTO;
  onClose: () => void;
  onReopened: () => Promise<void>;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Reopen Completed Loan (Owner Only)"
      size="sm"
    >
      <ReopenLoanForm
        key={`${loan.id}-${loan.version}`}
        loan={loan}
        onClose={onClose}
        onReopened={onReopened}
      />
    </Dialog>
  );
}

function ReopenLoanForm({
  loan,
  onClose,
  onReopened,
}: {
  loan: LoanDetailDTO;
  onClose: () => void;
  onReopened: () => Promise<void>;
}) {
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const idempotencyKeyRef = React.useRef<string>(createIdempotencyKey("reopen"));

  const handleSubmit = async () => {
    if (reason.trim().length < 3) {
      setError("Provide a clear reason for reopening this loan.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/loans/${loan.id}/reopen`, {
        method: "POST",
        idempotencyKey: idempotencyKeyRef.current,
        body: { expected_version: loan.version, reason: reason.trim() },
      });
      await onReopened();
    } catch (err) {
      setError(getUserFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3 text-sm">
      {error ? <ErrorBanner message={error} /> : null}
      <p className="text-xs leading-relaxed text-[var(--color-text-secondary)]">
        This reverses the active Completion Adjustment (kept inactive in history), restores
        the remaining balance, and puts the loan back in Daily Collection.
      </p>
      <div>
        <label htmlFor="reopen-reason" className="mb-1 block text-sm font-medium">
          Reason <span className="text-[var(--color-err-text)]">*</span>
        </label>
        <textarea
          id="reopen-reason"
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Closed wrong borrower loan by mistake"
          className="w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] p-2.5 text-sm"
        />
      </div>
      <div className="flex items-center justify-end gap-2.5 border-t border-[var(--color-border-subtle)] pt-3">
        <Button variant="secondary" autoFocus onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={reason.trim().length < 3}
          loading={submitting}
          loadingText="Reopening…"
          onClick={() => void handleSubmit()}
        >
          Confirm Reopen
        </Button>
      </div>
    </div>
  );
}
