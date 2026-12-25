"use client";

import { useQuery } from "@tanstack/react-query";
import { Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { apiRequest, getUserFriendlyErrorMessage } from "@/lib/api-client";
import type {
  DashboardSummaryDTO,
  LoanListItemDTO,
  PaginatedResponse,
} from "@/lib/api-types";
import { useAppContext } from "@/components/providers/AppProviders";
import { LedgerTableShell } from "@/components/data-table/DataTable";
import { KannadaName } from "@/components/layout/KannadaName";
import { InrAmount } from "@/components/money/InrAmount";
import { Button } from "@/components/ui/Button";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
} from "@/components/ui/FeedbackStates";
import { formatInr, formatPct } from "@/lib/format-inr";

/**
 * Dashboard Overview — strict plain-text paper-ledger summary:
 * - NO "Today's Collection" section
 * - NO progress bars or radial gauges
 * - NO decorative charts or graphs
 * - NO bloated KPI card grids
 */
export default function DashboardPage() {
  const { openNewLoanModal } = useAppContext();

  const summaryQuery = useQuery({
    queryKey: ["dashboard", "summary"],
    queryFn: () => apiRequest<DashboardSummaryDTO>("/dashboard/summary"),
  });

  const recentLoansQuery = useQuery({
    queryKey: ["loans", "dashboard-recent"],
    queryFn: () =>
      apiRequest<PaginatedResponse<LoanListItemDTO>>("/loans", {
        query: {
          status: "ACTIVE",
          sort_by: "loan_date",
          sort_dir: "desc",
          page: 1,
          page_size: 10,
        },
      }),
  });

  const summary = summaryQuery.data;
  const recentLoans = recentLoansQuery.data?.items ?? [];

  const handleRefresh = () => {
    void summaryQuery.refetch();
    void recentLoansQuery.refetch();
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-4">
        <div>
          <h1
            id="main-heading"
            tabIndex={-1}
            className="text-[22px] font-semibold leading-tight tracking-tight text-[var(--color-text-primary)]"
          >
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Business-wide plain-text financial overview — recorded cash and completion adjustments shown separately.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="md"
            onClick={handleRefresh}
            loading={summaryQuery.isFetching || recentLoansQuery.isFetching}
            loadingText="Refreshing…"
            aria-label="Refresh dashboard totals"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={() => openNewLoanModal(null)}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Loan
          </Button>
        </div>
      </div>

      {/* Plain-text Business Financial Summary */}
      <section aria-labelledby="summary-heading" className="space-y-4">
        <h2
          id="summary-heading"
          className="text-base font-semibold text-[var(--color-text-primary)]"
        >
          Business Financial Summary (All Time)
        </h2>

        {summaryQuery.isError ? (
          <ErrorBanner
            message={getUserFriendlyErrorMessage(summaryQuery.error)}
            onRetry={() => void summaryQuery.refetch()}
            retrying={summaryQuery.isFetching}
          />
        ) : summaryQuery.isLoading || !summary ? (
          <div className="rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-x-12">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center justify-between gap-4 py-1">
                  <div className="skeleton-bar h-4 w-40" />
                  <div className="skeleton-bar h-5 w-24" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] px-5 py-4">
            <dl className="grid grid-cols-1 gap-x-12 gap-y-0 md:grid-cols-2">
              <SummaryRow
                label="Total Loan Amount"
                value={<InrAmount value={summary.total_loan_amount} />}
              />
              <SummaryRow
                label="Active Loans"
                value={<span className="num">{summary.active_loan_count}</span>}
              />
              <SummaryRow
                label="Actual Disbursed"
                value={<InrAmount value={summary.total_disbursed} />}
              />
              <SummaryRow
                label="Completed Loans"
                value={<span className="num">{summary.completed_loan_count}</span>}
              />
              <SummaryRow
                label="Recorded Collections"
                hint="Actual cash entered"
                value={
                  <InrAmount
                    value={summary.total_recorded_collections}
                    className="text-[var(--color-ok-text)]"
                  />
                }
              />
              <SummaryRow
                label="Completion Adjustments"
                hint="Non-cash reconciliation"
                value={
                  <InrAmount
                    value={summary.total_completion_adjustments}
                    className="text-[var(--color-done-text)]"
                  />
                }
              />
              <SummaryRow
                label="Active Outstanding"
                value={<InrAmount value={summary.active_outstanding} />}
                lastOnDesktop
              />
              <SummaryRow
                label="Accounted Settled"
                hint="Recorded + Adjustments"
                value={<InrAmount value={summary.total_accounted_settled} />}
                lastOnDesktop
              />
            </dl>

            {/* Exact plain-text summary line requested by the owner */}
            <div className="mt-4 border-t border-[var(--color-border-subtle)] pt-3.5">
              <p className="num text-sm font-medium text-[var(--color-text-primary)] leading-relaxed">
                Collected: {formatInr(summary.total_recorded_collections)}
                <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
                Adjustments: {formatInr(summary.total_completion_adjustments)}
                <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
                Remaining: {formatInr(summary.active_outstanding)}
                <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
                Collection: {formatPct(summary.overall_collection_pct)}
              </p>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-4 text-sm font-medium">
              <Link
                href="/daily-collection"
                className="text-[var(--color-accent-blue)] hover:underline"
              >
                Go to Daily Collection →
              </Link>
              <Link
                href="/loans"
                className="text-[var(--color-accent-blue)] hover:underline"
              >
                View All Loans →
              </Link>
              <Link
                href="/reports"
                className="text-[var(--color-accent-blue)] hover:underline"
              >
                View Reports →
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* Recent Active Loans (Flat semantic table — NO cards, NO progress bars) */}
      <section aria-labelledby="recent-loans-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="recent-loans-heading"
            className="text-base font-semibold text-[var(--color-text-primary)]"
          >
            Recent Active Loans
          </h2>
          <Link
            href="/loans"
            className="text-sm font-medium text-[var(--color-accent-blue)] hover:underline"
          >
            View All Loans →
          </Link>
        </div>

        {recentLoansQuery.isError ? (
          <ErrorBanner
            message={getUserFriendlyErrorMessage(recentLoansQuery.error)}
            onRetry={() => void recentLoansQuery.refetch()}
          />
        ) : recentLoansQuery.isLoading ? (
          <TableSkeleton rows={5} columns={3} rowHeight={48} />
        ) : recentLoans.length === 0 ? (
          <EmptyState
            title="No loans recorded yet"
            description="Add your first borrower and loan to start tracking daily collections."
            action={
              <Button variant="primary" onClick={() => openNewLoanModal(null)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Loan
              </Button>
            }
          />
        ) : (
          <LedgerTableShell caption="Recent active loans summary" minWidth="580px">
            <thead>
              <tr>
                <th scope="col" className="sticky-col min-w-[180px]">
                  Borrower
                </th>
                <th scope="col" className="align-end w-[120px]">
                  Loan Amt
                </th>
                <th scope="col">Summary</th>
              </tr>
            </thead>
            <tbody>
              {recentLoans.map((loan) => (
                <tr key={loan.id}>
                  <th scope="row" className="sticky-col">
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        href={`/loans/${loan.id}`}
                        className="min-w-0 hover:underline focus-visible:underline"
                      >
                        <KannadaName
                          nameKn={loan.person.name_kn}
                          extraName={loan.person.extra_name}
                        />
                      </Link>
                      <Button
                        variant="icon"
                        aria-label={`Add another loan for ${loan.person.name_kn}${loan.person.extra_name ? ` (${loan.person.extra_name})` : ""}`}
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
                  </th>
                  <td className="align-end font-semibold text-[var(--color-text-primary)]">
                    <InrAmount value={loan.loan_amount} />
                  </td>
                  <td className="num text-sm text-[var(--color-text-secondary)]">
                    Collected: {formatInr(loan.recorded_collected)}
                    <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
                    Remaining: {formatInr(loan.remaining)}
                    <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
                    Collection: {formatPct(loan.collection_pct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </LedgerTableShell>
        )}
      </section>
    </div>
  );
}

function SummaryRow({
  label,
  hint,
  value,
  lastOnDesktop = false,
}: {
  label: string;
  hint?: string;
  value: React.ReactNode;
  lastOnDesktop?: boolean;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 border-b border-[var(--color-border-subtle)] py-2.5 ${
        lastOnDesktop ? "md:border-b-0" : ""
      }`}
    >
      <dt className="min-w-0 text-sm text-[var(--color-text-secondary)]">
        <span>{label}</span>
        {hint ? (
          <span className="ml-1.5 text-xs text-[var(--color-text-muted)]">
            ({hint})
          </span>
        ) : null}
      </dt>
      <dd className="shrink-0 text-lg font-semibold text-[var(--color-text-primary)]">
        {value}
      </dd>
    </div>
  );
}
