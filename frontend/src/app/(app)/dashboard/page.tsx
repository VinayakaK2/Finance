"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  Banknote,
  CalendarCheck,
  CheckCircle2,
  Clock,
  FileCheck2,
  Plus,
  RefreshCw,
  Scale,
  Users,
  Wallet,
} from "lucide-react";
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
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  EmptyState,
  ErrorBanner,
  KpiCardSkeleton,
  TableSkeleton,
} from "@/components/ui/FeedbackStates";
import { formatInr, formatPct } from "@/lib/format-inr";

/**
 * Dashboard Overview:
 * - Read-only KPI & Portfolio Summary presented as polished fintech CARDS
 * - Actionable Recent Active Loans list stays in strict flat TABLE ROWS
 * - Keeps recorded cash and non-cash completion adjustments clearly separated
 * - NO "Today's Collection" section, NO progress bars, NO decorative charts
 */
export default function DashboardPage() {
  const { openNewLoanModal, user } = useAppContext();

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
    <div className="space-y-7">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#1d4ed8]">
            Portfolio Overview
          </p>
          <h1
            id="main-heading"
            tabIndex={-1}
            className="mt-1 text-[26px] font-semibold leading-tight tracking-tight text-[var(--color-text-primary)]"
          >
            {user?.display_name ? `Welcome, ${user.display_name}` : "Dashboard"}
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            All-time totals separating actual cash collections from non-cash completion adjustments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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
          <Link
            href="/daily-collection"
            className="inline-flex h-9 items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[#cbd5e1] bg-white px-3.5 text-sm font-semibold text-[var(--color-text-primary)] shadow-[0_1px_2px_rgb(15_23_42/0.04)] transition-all hover:border-[#94a3b8] hover:bg-[#f8fafc] active:scale-[0.985]"
          >
            <CalendarCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            Daily Collection
          </Link>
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

      {/* Business Summary Cards */}
      <section aria-labelledby="summary-heading" className="space-y-4">
        <h2 id="summary-heading" className="visually-hidden">
          Business Financial Summary (All Time)
        </h2>

        {summaryQuery.isError ? (
          <ErrorBanner
            message={getUserFriendlyErrorMessage(summaryQuery.error)}
            onRetry={() => void summaryQuery.refetch()}
            retrying={summaryQuery.isFetching}
          />
        ) : summaryQuery.isLoading || !summary ? (
          <div className="space-y-4">
            <div className="skeleton-bar h-36 w-full rounded-2xl" />
            <KpiCardSkeleton count={6} />
          </div>
        ) : (
          <div className="space-y-4">
            {/* Signature Hero Portfolio Card */}
            <div className="hero-ledger-card animate-fade-up p-6 sm:p-7">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr] lg:items-center">
                <div className="space-y-2 min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.09em] text-blue-200/90">
                    Total Loan Amount (All Time)
                  </p>
                  <p className="num text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                    <InrAmount value={summary.total_loan_amount} />
                  </p>
                  <p className="num flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-relaxed text-slate-300">
                    <span className="whitespace-nowrap">
                      Collected: {formatInr(summary.total_recorded_collections)}
                    </span>
                    <span className="text-slate-500" aria-hidden="true">·</span>
                    <span className="whitespace-nowrap">
                      Adjustments: {formatInr(summary.total_completion_adjustments)}
                    </span>
                    <span className="text-slate-500" aria-hidden="true">·</span>
                    <span className="whitespace-nowrap">
                      Remaining: {formatInr(summary.active_outstanding)}
                    </span>
                    <span className="text-slate-500" aria-hidden="true">·</span>
                    <span className="whitespace-nowrap">
                      Collection: {formatPct(summary.overall_collection_pct)}
                    </span>
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:border-l lg:border-white/10 lg:pl-7">
                  <div className="rounded-xl bg-white/[0.06] px-4 py-3.5 ring-1 ring-white/10">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-300">
                      Accounted Settled
                    </p>
                    <p className="num mt-1 text-xl font-semibold text-white">
                      <InrAmount value={summary.total_accounted_settled} />
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Recorded + Adjustments
                    </p>
                  </div>

                  <div className="rounded-xl bg-white/[0.06] px-4 py-3.5 ring-1 ring-white/10">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-300">
                      Active Borrowers
                    </p>
                    <p className="num mt-1 text-xl font-semibold text-white flex items-center gap-2">
                      <Users className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      {summary.total_persons}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {summary.total_loans} total loans
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* 6-Card KPI Grid */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <KpiCard
                className="animate-fade-up stagger-1"
                label="Actual Disbursed"
                value={<InrAmount value={summary.total_disbursed} />}
                hint="Cash handed out after deductions"
                icon={<Wallet className="h-5 w-5" aria-hidden="true" />}
                iconTone="bg-[#f0f9ff] text-[#0284c7] border-[#bae6fd]"
                valueTone="text-[var(--color-text-primary)]"
              />
              <KpiCard
                className="animate-fade-up stagger-2"
                label="Recorded Collections"
                value={<InrAmount value={summary.total_recorded_collections} />}
                hint={`Actual cash entered (${formatPct(summary.recorded_collection_pct)})`}
                icon={<Banknote className="h-5 w-5" aria-hidden="true" />}
                iconTone="bg-[#ecfdf5] text-[#059669] border-[#a7f3d0]"
                valueTone="text-[#047857]"
              />
              <KpiCard
                className="animate-fade-up stagger-3"
                label="Completion Adjustments"
                value={<InrAmount value={summary.total_completion_adjustments} />}
                hint="Non-cash closure reconciliation"
                icon={<Scale className="h-5 w-5" aria-hidden="true" />}
                iconTone="bg-[#eef2ff] text-[#4f46e5] border-[#c7d2fe]"
                valueTone="text-[#3730a3]"
              />
              <KpiCard
                className="animate-fade-up stagger-4"
                label="Active Outstanding"
                value={<InrAmount value={summary.active_outstanding} />}
                hint="Remaining on active loans"
                icon={<Clock className="h-5 w-5" aria-hidden="true" />}
                iconTone="bg-[#fffbeb] text-[#d97706] border-[#fde68a]"
                valueTone="text-[var(--color-text-primary)]"
              />
              <KpiCard
                className="animate-fade-up stagger-5"
                label="Active Loans"
                value={<span className="num">{summary.active_loan_count}</span>}
                hint="Open in Daily Collection"
                icon={<FileCheck2 className="h-5 w-5" aria-hidden="true" />}
                iconTone="bg-[#eff6ff] text-[#1d4ed8] border-[#bfdbfe]"
                valueTone="text-[var(--color-text-primary)]"
                href="/daily-collection"
                linkLabel="Open collections"
              />
              <KpiCard
                className="animate-fade-up stagger-6"
                label="Completed Loans"
                value={<span className="num">{summary.completed_loan_count}</span>}
                hint="Fully settled & archived"
                icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
                iconTone="bg-[#eef2ff] text-[#4338ca] border-[#c7d2fe]"
                valueTone="text-[var(--color-text-primary)]"
                href="/loans?status=COMPLETED"
                linkLabel="View completed"
              />
            </div>

            {/* Quick Navigation Card Bar */}
            <div className="surface-card flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm">
              <p className="text-[var(--color-text-muted)]">
                Quick jumps to daily operations and audit reports
              </p>
              <div className="flex flex-wrap items-center gap-4 font-semibold">
                <Link
                  href="/daily-collection"
                  className="inline-flex items-center gap-1 text-[#1d4ed8] transition-colors hover:text-[#1e40af]"
                >
                  Daily Collection
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <Link
                  href="/loans"
                  className="inline-flex items-center gap-1 text-[#1d4ed8] transition-colors hover:text-[#1e40af]"
                >
                  All Loans
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <Link
                  href="/reports"
                  className="inline-flex items-center gap-1 text-[#1d4ed8] transition-colors hover:text-[#1e40af]"
                >
                  Reports
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Recent Active Loans — STRICT flat table rows for actionable items */}
      <section aria-labelledby="recent-loans-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2
              id="recent-loans-heading"
              className="text-base font-semibold tracking-tight text-[var(--color-text-primary)]"
            >
              Recent Active Loans
            </h2>
            <p className="text-xs text-[var(--color-text-muted)]">
              Click any borrower to inspect details, or tap + to add another loan.
            </p>
          </div>
          <Link
            href="/loans"
            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border-subtle)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] shadow-sm transition-all hover:border-[#94a3b8] hover:text-[var(--color-text-primary)]"
          >
            View All Loans
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {recentLoansQuery.isError ? (
          <ErrorBanner
            message={getUserFriendlyErrorMessage(recentLoansQuery.error)}
            onRetry={() => void recentLoansQuery.refetch()}
          />
        ) : recentLoansQuery.isLoading ? (
          <TableSkeleton rows={5} columns={3} rowHeight={54} />
        ) : recentLoans.length === 0 ? (
          <EmptyState
            title="No loans recorded yet"
            description="Add your first borrower and loan to start tracking daily collections and balances automatically."
            action={
              <Button variant="primary" onClick={() => openNewLoanModal(null)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Loan
              </Button>
            }
          />
        ) : (
          <LedgerTableShell caption="Recent active loans summary" minWidth="620px">
            <thead>
              <tr>
                <th scope="col" className="sticky-col min-w-[200px]">
                  Borrower
                </th>
                <th scope="col" className="align-end w-[130px]">
                  Loan Amt
                </th>
                <th scope="col">Balance Summary</th>
                <th scope="col" className="w-[100px]">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {recentLoans.map((loan) => (
                <tr key={loan.id}>
                  <th scope="row" className="sticky-col">
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        href={`/loans/${loan.id}`}
                        className="min-w-0 font-medium text-[var(--color-text-primary)] hover:text-[#1d4ed8] hover:underline focus-visible:underline"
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
                  <td>
                    <Badge
                      tone="ok"
                      icon={
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-emerald-600"
                          aria-hidden="true"
                        />
                      }
                    >
                      Active
                    </Badge>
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

function KpiCard({
  label,
  value,
  hint,
  icon,
  iconTone,
  valueTone,
  href,
  linkLabel,
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint: string;
  icon: React.ReactNode;
  iconTone: string;
  valueTone: string;
  href?: string;
  linkLabel?: string;
  className?: string;
}) {
  return (
    <div className={`surface-card-interactive p-5 ${className ?? ""}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-[var(--color-text-muted)]">
            {label}
          </p>
          <p className={`num text-2xl font-semibold tracking-tight ${valueTone}`}>
            {value}
          </p>
          <p className="text-xs text-[var(--color-text-muted)]">{hint}</p>
        </div>
        <div
          className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${iconTone}`}
        >
          {icon}
        </div>
      </div>
      {href && linkLabel ? (
        <div className="mt-3.5 border-t border-[#f1f5f9] pt-2.5">
          <Link
            href={href}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#1d4ed8] transition-colors hover:text-[#1e40af]"
          >
            {linkLabel}
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </div>
      ) : null}
    </div>
  );
}
