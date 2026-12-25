"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Clock,
  FileCheck2,
  Plus,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { apiRequest, getUserFriendlyErrorMessage } from "@/lib/api-client";
import type { DashboardSummaryDTO } from "@/lib/api-types";
import { useAppContext } from "@/components/providers/AppProviders";
import { InrAmount } from "@/components/money/InrAmount";
import { Button } from "@/components/ui/Button";
import { ErrorBanner, KpiCardSkeleton } from "@/components/ui/FeedbackStates";
import { formatInr, formatPct } from "@/lib/format-inr";

/**
 * Dashboard Overview (streamlined per owner feedback):
 * - Total Loan Amount (All Time) hero card
 * - 3 essential KPI cards: Active Outstanding, Active Loans, Completed Loans
 * - No extra metric cards, no quick-jumps bar, no Recent Active Loans table
 * - NO "Today's Collection" section, NO progress bars, NO decorative charts
 */
export default function DashboardPage() {
  const { openNewLoanModal, user } = useAppContext();

  const summaryQuery = useQuery({
    queryKey: ["dashboard", "summary"],
    queryFn: () => apiRequest<DashboardSummaryDTO>("/dashboard/summary"),
  });

  const summary = summaryQuery.data;

  const handleRefresh = () => {
    void summaryQuery.refetch();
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
            Key portfolio totals at a glance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            size="md"
            onClick={handleRefresh}
            loading={summaryQuery.isFetching}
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
            <div className="skeleton-bar h-32 w-full rounded-2xl" />
            <KpiCardSkeleton count={3} />
          </div>
        ) : (
          <div className="space-y-4">
            {/* Signature Hero Portfolio Card — Total Loan Amount (All Time) */}
            <div className="hero-ledger-card animate-fade-up p-6 sm:p-7">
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
            </div>

            {/* 3 Essential KPI Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <KpiCard
                className="animate-fade-up stagger-1"
                label="Active Outstanding"
                value={<InrAmount value={summary.active_outstanding} />}
                hint="Remaining on active loans"
                icon={<Clock className="h-5 w-5" aria-hidden="true" />}
                iconTone="bg-[#fffbeb] text-[#d97706] border-[#fde68a]"
                valueTone="text-[var(--color-text-primary)]"
              />
              <KpiCard
                className="animate-fade-up stagger-2"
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
                className="animate-fade-up stagger-3"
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
          </div>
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
