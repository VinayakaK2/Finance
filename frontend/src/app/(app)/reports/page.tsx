"use client";

import { useQuery } from "@tanstack/react-query";
import { Download, Search } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import {
  apiRequest,
  downloadCsvExport,
  getUserFriendlyErrorMessage,
} from "@/lib/api-client";
import type { ReportResponseDTO, ReportType } from "@/lib/api-types";
import {
  formatDateIst,
  formatDateTimeIst,
  formatMonthLabel,
  getTodayIst,
  previousMonthRangeIst,
  shiftIsoDate,
  startOfMonthIst,
} from "@/lib/format-date";
import { formatInr, formatPct } from "@/lib/format-inr";
import { useAppContext } from "@/components/providers/AppProviders";
import {
  LedgerTableShell,
  TablePagination,
} from "@/components/data-table/DataTable";
import { KannadaName } from "@/components/layout/KannadaName";
import { InrAmount, PctText } from "@/components/money/InrAmount";
import {
  BackdatedBadge,
  LoanStatusBadge,
} from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
} from "@/components/ui/FeedbackStates";

const REPORT_TABS: Array<{ id: ReportType; label: string; supportsDateRange: boolean }> = [
  { id: "daily-collection", label: "Date-wise Collection", supportsDateRange: true },
  { id: "monthly-collection", label: "Monthly Collection", supportsDateRange: true },
  { id: "active-outstanding", label: "Active Outstanding", supportsDateRange: true },
  { id: "completed-loans", label: "Completed Loans", supportsDateRange: true },
  { id: "not-paid-history", label: "Not Paid History", supportsDateRange: true },
  { id: "loan-wise", label: "Loan-wise Collection", supportsDateRange: true },
  { id: "reconciliation", label: "Completion Adjustments", supportsDateRange: true },
];

type AnyRow = Record<string, string | number | boolean | null | undefined>;

export default function ReportsPage() {
  const { businessDate, notify } = useAppContext();
  const todayIst = businessDate ?? getTodayIst();

  const [activeTab, setActiveTab] = React.useState<ReportType>("daily-collection");
  const [dateFrom, setDateFrom] = React.useState(() => startOfMonthIst(todayIst));
  const [dateTo, setDateTo] = React.useState(todayIst);
  const [searchInput, setSearchInput] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"ALL" | "ACTIVE" | "COMPLETED">(
    "ALL"
  );
  const [gapsOnly, setGapsOnly] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [exporting, setExporting] = React.useState(false);
  const [exportError, setExportError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const queryParams = React.useMemo(
    () => ({
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
      q: debouncedSearch || undefined,
      status: activeTab === "loan-wise" ? statusFilter : undefined,
      gaps_only: activeTab === "reconciliation" ? gapsOnly : undefined,
      page,
      page_size: 25,
    }),
    [activeTab, dateFrom, dateTo, debouncedSearch, statusFilter, gapsOnly, page]
  );

  const reportQuery = useQuery({
    queryKey: ["reports", activeTab, queryParams],
    queryFn: () =>
      apiRequest<ReportResponseDTO<AnyRow, AnyRow>>(`/reports/${activeTab}`, {
        query: queryParams,
      }),
    placeholderData: (prev) => prev,
  });

  const handleExportCsv = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const filename = await downloadCsvExport(
        `/reports/${activeTab}/export`,
        {
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          q: debouncedSearch || undefined,
          status: activeTab === "loan-wise" ? statusFilter : undefined,
          gaps_only: activeTab === "reconciliation" ? gapsOnly : undefined,
        },
        `${activeTab}-${todayIst}.csv`
      );
      notify(`Exported ${filename}`);
    } catch (err) {
      setExportError(getUserFriendlyErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const applyPreset = (preset: "7d" | "month" | "prevMonth" | "all") => {
    setPage(1);
    if (preset === "7d") {
      setDateFrom(shiftIsoDate(todayIst, -6));
      setDateTo(todayIst);
    } else if (preset === "month") {
      setDateFrom(startOfMonthIst(todayIst));
      setDateTo(todayIst);
    } else if (preset === "prevMonth") {
      const range = previousMonthRangeIst(todayIst);
      setDateFrom(range.from);
      setDateTo(range.to);
    } else {
      setDateFrom("");
      setDateTo("");
    }
  };

  const data = reportQuery.data;
  const rows = data?.items ?? [];
  const totals = data?.totals ?? {};

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#059669]">
            Analytics &amp; Exports
          </p>
          <h1
            id="main-heading"
            tabIndex={-1}
            className="mt-1 text-[26px] font-semibold tracking-tight text-[var(--color-text-primary)]"
          >
            Reports
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Structured financial tables with filter-matched UTF-8 CSV exports for Excel &amp; Sheets.
          </p>
        </div>
        <Button
          variant="primary"
          loading={exporting}
          loadingText="Exporting…"
          onClick={() => void handleExportCsv()}
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Export CSV {data ? `(${data.total})` : ""}
        </Button>
      </div>

      {exportError ? <ErrorBanner message={exportError} /> : null}

      {/* 7 Report Tabs (Sleek pill switcher fitting all 7 tabs cleanly) */}
      <div
        role="tablist"
        aria-label="Report types"
        className="flex flex-wrap gap-1 rounded-2xl border border-[var(--color-border-card)] bg-[#eef2f7] p-1.5"
      >
        {REPORT_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveTab(tab.id);
                setPage(1);
                setExportError(null);
                if (tab.id === "active-outstanding" || tab.id === "loan-wise") {
                  setDateFrom("");
                  setDateTo("");
                } else if (!dateFrom && !dateTo) {
                  setDateFrom(startOfMonthIst(todayIst));
                  setDateTo(todayIst);
                }
              }}
              className={`shrink-0 rounded-xl px-3 py-2 text-[13px] font-medium whitespace-nowrap cursor-pointer transition-all ${
                active
                  ? "bg-white text-[var(--color-text-primary)] font-semibold shadow-[0_2px_6px_rgb(15_23_42/0.1)]"
                  : "text-[var(--color-text-secondary)] hover:bg-white/60 hover:text-[var(--color-text-primary)]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="surface-card flex flex-wrap items-end gap-3 px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
          <Button variant="secondary" size="sm" onClick={() => applyPreset("7d")}>
            Last 7d
          </Button>
          <Button variant="secondary" size="sm" onClick={() => applyPreset("month")}>
            This Month
          </Button>
          <Button variant="secondary" size="sm" onClick={() => applyPreset("prevMonth")}>
            Last Month
          </Button>
          <Button variant="secondary" size="sm" onClick={() => applyPreset("all")}>
            All Time
          </Button>
        </div>

        <div>
          <label htmlFor="rep-from" className="mb-1 block text-xs font-medium text-[var(--color-text-secondary)]">
            From
          </label>
          <input
            id="rep-from"
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="num h-9 rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 text-sm"
          />
        </div>
        <div>
          <label htmlFor="rep-to" className="mb-1 block text-xs font-medium text-[var(--color-text-secondary)]">
            To
          </label>
          <input
            id="rep-to"
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="num h-9 rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 text-sm"
          />
        </div>

        <search className="w-full sm:max-w-xs">
          <label htmlFor="rep-search" className="mb-1 block text-xs font-medium text-[var(--color-text-secondary)]">
            Borrower / Code
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]"
              aria-hidden="true"
            />
            <input
              id="rep-search"
              type="search"
              data-page-search="true"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search Kannada name…"
              className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] pl-9 pr-3 text-sm"
            />
          </div>
        </search>

        {activeTab === "loan-wise" ? (
          <div>
            <label htmlFor="rep-status" className="mb-1 block text-xs font-medium text-[var(--color-text-secondary)]">
              Status
            </label>
            <select
              id="rep-status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "COMPLETED");
                setPage(1);
              }}
              className="h-9 rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 text-sm"
            >
              <option value="ALL">All</option>
              <option value="ACTIVE">Active</option>
              <option value="COMPLETED">Completed</option>
            </select>
          </div>
        ) : null}

        {activeTab === "reconciliation" ? (
          <label className="inline-flex h-9 cursor-pointer items-center gap-2 text-xs font-medium text-[var(--color-text-secondary)]">
            <input
              type="checkbox"
              checked={gapsOnly}
              onChange={(e) => {
                setGapsOnly(e.target.checked);
                setPage(1);
              }}
              className="h-4 w-4 accent-[var(--color-action-primary)]"
            />
            Gaps only (Adj. &gt; ₹0)
          </label>
        ) : null}
      </div>

      {/* Totals strip */}
      {data ? <ReportTotalsStrip type={activeTab} totals={totals} /> : null}

      {/* Report Table */}
      {reportQuery.isError ? (
        <ErrorBanner
          message={getUserFriendlyErrorMessage(reportQuery.error)}
          onRetry={() => void reportQuery.refetch()}
        />
      ) : reportQuery.isLoading ? (
        <TableSkeleton rows={8} columns={6} rowHeight={44} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No records for selected filters"
          description="Try widening the date range or clearing the search filter."
          action={
            <Button variant="secondary" onClick={() => applyPreset("all")}>
              Show All Time
            </Button>
          }
        />
      ) : (
        <LedgerTableShell
          caption={REPORT_TABS.find((t) => t.id === activeTab)?.label ?? "Report"}
          busy={reportQuery.isFetching}
          tableClassName="table-fixed-cols"
          colgroup={getReportColgroup(activeTab)}
          footer={
            data ? (
              <TablePagination
                page={data.page}
                pageSize={data.page_size}
                total={data.total}
                totalPages={data.total_pages}
                onPageChange={setPage}
                busy={reportQuery.isFetching}
              />
            ) : null
          }
        >
          <ReportTableContent type={activeTab} rows={rows} />
        </LedgerTableShell>
      )}
    </div>
  );
}

function ReportTotalsStrip({ type, totals }: { type: ReportType; totals: AnyRow }) {
  const s = (k: string) => (typeof totals[k] === "string" ? totals[k] : undefined);
  const n = (k: string) => (totals[k] !== undefined ? String(totals[k]) : "0");

  if (type === "daily-collection") {
    return (
      <p className="num text-xs sm:text-sm text-[var(--color-text-secondary)]">
        Total Cash Recorded:{" "}
        <strong className="text-[var(--color-ok-text)]">
          {formatInr(s("recorded_cash_total"))}
        </strong>
        <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
        Paid: <strong>{n("paid_count")}</strong>
        <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
        Not Paid: <strong>{n("not_paid_count")}</strong>
      </p>
    );
  }
  if (type === "monthly-collection") {
    return (
      <p className="num text-xs sm:text-sm text-[var(--color-text-secondary)]">
        Cash Recorded:{" "}
        <strong className="text-[var(--color-ok-text)]">
          {formatInr(s("recorded_cash_total"))}
        </strong>
        <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
        Completion Adj. (non-cash):{" "}
        <strong className="text-[var(--color-done-text)]">
          {formatInr(s("completion_adjustment_total"))}
        </strong>
        <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
        Accounted Total: <strong>{formatInr(s("accounted_total"))}</strong>
      </p>
    );
  }
  if (type === "active-outstanding") {
    return (
      <p className="num text-xs sm:text-sm text-[var(--color-text-secondary)]">
        Active Loans: <strong>{n("loan_count")}</strong>
        <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
        Target: <strong>{formatInr(s("total_repayment_target"))}</strong>
        <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
        Recorded: <strong className="text-[var(--color-ok-text)]">{formatInr(s("total_recorded_collected"))}</strong>
        <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
        Remaining: <strong>{formatInr(s("total_remaining"))}</strong>
      </p>
    );
  }
  if (type === "completed-loans" || type === "reconciliation") {
    return (
      <p className="num text-xs sm:text-sm text-[var(--color-text-secondary)]">
        Loans: <strong>{n(type === "reconciliation" ? "closure_count" : "loan_count")}</strong>
        <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
        Recorded Cash:{" "}
        <strong className="text-[var(--color-ok-text)]">
          {formatInr(s("total_recorded_collected"))}
        </strong>
        <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
        Completion Adj. (non-cash):{" "}
        <strong className="text-[var(--color-done-text)]">
          {formatInr(s("total_completion_adjustments"))}
        </strong>
      </p>
    );
  }
  if (type === "not-paid-history") {
    return (
      <p className="num text-xs sm:text-sm text-[var(--color-text-secondary)]">
        Total Not Paid Entries: <strong>{n("not_paid_count")}</strong>
      </p>
    );
  }
  return (
    <p className="num text-xs sm:text-sm text-[var(--color-text-secondary)]">
      Loans: <strong>{n("loan_count")}</strong>
      <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
      Recorded Cash:{" "}
      <strong className="text-[var(--color-ok-text)]">
        {formatInr(s("total_recorded_collected"))}
      </strong>
      <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
      Completion Adj.:{" "}
      <strong className="text-[var(--color-done-text)]">
        {formatInr(s("total_completion_adjustments"))}
      </strong>
      <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
      Remaining: <strong>{formatInr(s("total_remaining"))}</strong>
    </p>
  );
}

function getReportColgroup(type: ReportType): React.ReactNode {
  if (type === "daily-collection") {
    return (
      <colgroup>
        <col style={{ width: "20%" }} />
        <col style={{ width: "14%" }} />
        <col style={{ width: "14%" }} />
        <col style={{ width: "14%" }} />
        <col style={{ width: "14%" }} />
        <col style={{ width: "24%" }} />
      </colgroup>
    );
  }
  if (type === "monthly-collection") {
    return (
      <colgroup>
        <col style={{ width: "18%" }} />
        <col style={{ width: "10%" }} />
        <col style={{ width: "11%" }} />
        <col style={{ width: "20%" }} />
        <col style={{ width: "21%" }} />
        <col style={{ width: "20%" }} />
      </colgroup>
    );
  }
  if (type === "active-outstanding") {
    return (
      <colgroup>
        <col style={{ width: "24%" }} />
        <col style={{ width: "13%" }} />
        <col style={{ width: "13%" }} />
        <col style={{ width: "11%" }} />
        <col style={{ width: "13%" }} />
        <col style={{ width: "14%" }} />
        <col style={{ width: "12%" }} />
      </colgroup>
    );
  }
  if (type === "completed-loans" || type === "reconciliation") {
    return (
      <colgroup>
        <col style={{ width: "12%" }} />
        <col style={{ width: "19%" }} />
        <col style={{ width: "12%" }} />
        <col style={{ width: "13%" }} />
        <col style={{ width: "13%" }} />
        <col style={{ width: "16%" }} />
        <col style={{ width: "15%" }} />
      </colgroup>
    );
  }
  if (type === "not-paid-history") {
    return (
      <colgroup>
        <col style={{ width: "14%" }} />
        <col style={{ width: "22%" }} />
        <col style={{ width: "15%" }} />
        <col style={{ width: "14%" }} />
        <col style={{ width: "20%" }} />
        <col style={{ width: "15%" }} />
      </colgroup>
    );
  }
  // loan-wise
  return (
    <colgroup>
      <col style={{ width: "22%" }} />
      <col style={{ width: "11%" }} />
      <col style={{ width: "12%" }} />
      <col style={{ width: "12%" }} />
      <col style={{ width: "13%" }} />
      <col style={{ width: "10%" }} />
      <col style={{ width: "12%" }} />
      <col style={{ width: "8%" }} />
    </colgroup>
  );
}

function ReportTableContent({ type, rows }: { type: ReportType; rows: AnyRow[] }) {
  if (type === "daily-collection") {
    return (
      <>
        <thead>
          <tr>
            <th scope="col" className="align-center">Date (IST)</th>
            <th scope="col" className="align-center">Paid Count</th>
            <th scope="col" className="align-center">Not Paid</th>
            <th scope="col" className="align-center">Custom</th>
            <th scope="col" className="align-center">Backdated</th>
            <th scope="col" className="align-center">Total Cash Collected</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${String(r.collection_date)}-${i}`}>
              <td className="num align-center whitespace-nowrap font-medium">{formatDateIst(String(r.collection_date ?? ""))}</td>
              <td className="align-center num">{String(r.paid_count ?? 0)}</td>
              <td className="align-center num">{String(r.not_paid_count ?? 0)}</td>
              <td className="align-center num">{String(r.custom_count ?? 0)}</td>
              <td className="align-center num">{String(r.backdated_count ?? 0)}</td>
              <td className="align-center whitespace-nowrap font-semibold text-[var(--color-ok-text)]">
                <InrAmount value={String(r.recorded_cash_total ?? "0")} />
              </td>
            </tr>
          ))}
        </tbody>
      </>
    );
  }

  if (type === "monthly-collection") {
    return (
      <>
        <thead>
          <tr>
            <th scope="col" className="align-center">Month</th>
            <th scope="col" className="align-center">Paid</th>
            <th scope="col" className="align-center">Not Paid</th>
            <th scope="col" className="align-center">Cash Recorded</th>
            <th scope="col" className="align-center">Completion Adj. (Non-cash)</th>
            <th scope="col" className="align-center">Accounted Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${String(r.month)}-${i}`}>
              <td className="num align-center whitespace-nowrap font-medium">{formatMonthLabel(String(r.month ?? ""))}</td>
              <td className="align-center num">{String(r.paid_count ?? 0)}</td>
              <td className="align-center num">{String(r.not_paid_count ?? 0)}</td>
              <td className="align-center whitespace-nowrap font-semibold text-[var(--color-ok-text)]">
                <InrAmount value={String(r.recorded_cash_total ?? "0")} />
              </td>
              <td className="align-center whitespace-nowrap text-[var(--color-done-text)]">
                <InrAmount value={String(r.completion_adjustment_total ?? "0")} />
              </td>
              <td className="align-center whitespace-nowrap font-semibold">
                <InrAmount value={String(r.accounted_total ?? "0")} />
              </td>
            </tr>
          ))}
        </tbody>
      </>
    );
  }

  if (type === "active-outstanding") {
    return (
      <>
        <thead>
          <tr>
            <th scope="col">Borrower</th>
            <th scope="col" className="align-center">Loan Amt</th>
            <th scope="col" className="align-center">Loan Date</th>
            <th scope="col" className="align-center">Default</th>
            <th scope="col" className="align-center">Recorded</th>
            <th scope="col" className="align-center">Remaining</th>
            <th scope="col" className="align-center">Coll. %</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${String(r.loan_id)}-${i}`}>
              <th scope="row" className="min-w-0">
                <Link href={`/loans/${r.loan_id}`} className="hover:underline">
                  <KannadaName
                    nameKn={String(r.name_kn ?? "")}
                    extraName={r.extra_name ? String(r.extra_name) : null}
                    subtitle={String(r.loan_code ?? "")}
                  />
                </Link>
              </th>
              <td className="align-center whitespace-nowrap"><InrAmount value={String(r.loan_amount ?? "0")} /></td>
              <td className="num align-center whitespace-nowrap text-xs">{formatDateIst(String(r.loan_date ?? ""))}</td>
              <td className="align-center whitespace-nowrap text-xs"><InrAmount value={String(r.default_daily_amount ?? "0")} /></td>
              <td className="align-center whitespace-nowrap text-[var(--color-ok-text)]"><InrAmount value={String(r.recorded_collected ?? "0")} /></td>
              <td className="align-center whitespace-nowrap font-semibold"><InrAmount value={String(r.remaining ?? "0")} /></td>
              <td className="align-center whitespace-nowrap"><PctText value={String(r.collection_pct ?? "0")} /></td>
            </tr>
          ))}
        </tbody>
      </>
    );
  }

  if (type === "completed-loans" || type === "reconciliation") {
    return (
      <>
        <thead>
          <tr>
            <th scope="col" className="align-center">Closure Date</th>
            <th scope="col">Borrower</th>
            <th scope="col" className="align-center">Target</th>
            <th scope="col" className="align-center">Recorded Cash</th>
            <th scope="col" className="align-center">Adj. (Non-cash)</th>
            <th scope="col">Reason</th>
            <th scope="col" className="align-center">Confirmed By</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${String(r.loan_id)}-${String(r.adjustment_id ?? i)}`}>
              <td className="num align-center whitespace-nowrap text-xs">{formatDateIst(String(r.closure_date ?? ""))}</td>
              <th scope="row" className="min-w-0">
                <Link href={`/loans/${r.loan_id}`} className="hover:underline">
                  <KannadaName
                    nameKn={String(r.name_kn ?? "")}
                    extraName={r.extra_name ? String(r.extra_name) : null}
                    subtitle={String(r.loan_code ?? "")}
                  />
                </Link>
              </th>
              <td className="align-center whitespace-nowrap"><InrAmount value={String(r.repayment_target ?? "0")} /></td>
              <td className="align-center whitespace-nowrap text-[var(--color-ok-text)]">
                <InrAmount value={String(r.recorded_collected ?? "0")} />
              </td>
              <td className="align-center whitespace-nowrap font-semibold text-[var(--color-done-text)]">
                <InrAmount
                  value={String(r.completion_adjustment ?? r.adjustment_amount ?? "0")}
                />
              </td>
              <td className="text-xs text-[var(--color-text-secondary)]">
                {String(r.reason ?? "—")}
              </td>
              <td className="align-center text-xs text-[var(--color-text-secondary)]">
                <div>{String(r.confirmed_by_name ?? "")}</div>
                <div className="num text-[11px] text-[var(--color-text-muted)]">
                  {formatDateTimeIst(r.confirmed_at ? String(r.confirmed_at) : null, { omitZone: true })}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </>
    );
  }

  if (type === "not-paid-history") {
    return (
      <>
        <thead>
          <tr>
            <th scope="col" className="align-center">Date (IST)</th>
            <th scope="col">Borrower</th>
            <th scope="col" className="align-center">Default Missed</th>
            <th scope="col" className="align-center">Source</th>
            <th scope="col">Reason</th>
            <th scope="col" className="align-center">Entered By</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${String(r.entry_id)}-${i}`}>
              <td className="num align-center whitespace-nowrap text-xs font-medium">
                {formatDateIst(String(r.collection_date ?? ""))}
              </td>
              <th scope="row" className="min-w-0">
                <Link href={`/loans/${r.loan_id}`} className="hover:underline">
                  <KannadaName
                    nameKn={String(r.name_kn ?? "")}
                    extraName={r.extra_name ? String(r.extra_name) : null}
                    subtitle={String(r.loan_code ?? "")}
                  />
                </Link>
              </th>
              <td className="align-center whitespace-nowrap text-[var(--color-warn-text)] font-medium">
                <InrAmount value={String(r.default_amount_snapshot ?? "0")} />
              </td>
              <td className="align-center">
                {r.is_backdated ? (
                  <BackdatedBadge />
                ) : (
                  <span className="text-xs text-[var(--color-text-muted)]">
                    {String(r.entry_source ?? "DAILY")}
                  </span>
                )}
              </td>
              <td className="text-xs text-[var(--color-text-secondary)]">
                {r.reason ? String(r.reason) : "—"}
              </td>
              <td className="align-center text-xs text-[var(--color-text-secondary)]">
                {String(r.created_by_name ?? "")}
              </td>
            </tr>
          ))}
        </tbody>
      </>
    );
  }

  // loan-wise
  return (
    <>
      <thead>
        <tr>
          <th scope="col">Borrower</th>
          <th scope="col" className="align-center">Status</th>
          <th scope="col" className="align-center">Target</th>
          <th scope="col" className="align-center">Disbursed</th>
          <th scope="col" className="align-center">Recorded Cash</th>
          <th scope="col" className="align-center">Adj.</th>
          <th scope="col" className="align-center">Remaining</th>
          <th scope="col" className="align-center">Coll. %</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={`${String(r.loan_id)}-${i}`}>
            <th scope="row" className="min-w-0">
              <Link href={`/loans/${r.loan_id}`} className="hover:underline">
                <KannadaName
                  nameKn={String(r.name_kn ?? "")}
                  extraName={r.extra_name ? String(r.extra_name) : null}
                  subtitle={String(r.loan_code ?? "")}
                />
              </Link>
            </th>
            <td className="align-center">
              <LoanStatusBadge
                status={r.status === "COMPLETED" ? "COMPLETED" : "ACTIVE"}
              />
            </td>
            <td className="align-center whitespace-nowrap"><InrAmount value={String(r.repayment_target ?? "0")} /></td>
            <td className="align-center whitespace-nowrap text-xs"><InrAmount value={String(r.disbursed_amount ?? "0")} /></td>
            <td className="align-center whitespace-nowrap text-[var(--color-ok-text)]">
              <InrAmount value={String(r.recorded_collected ?? "0")} />
            </td>
            <td className="align-center whitespace-nowrap text-[var(--color-done-text)]">
              <InrAmount value={String(r.completion_adjustment ?? "0")} />
            </td>
            <td className="align-center whitespace-nowrap font-semibold">
              <InrAmount value={String(r.remaining ?? "0")} />
            </td>
            <td className="align-center whitespace-nowrap">
              <span className="num">{formatPct(String(r.collection_pct ?? "0"))}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </>
  );
}
