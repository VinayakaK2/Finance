"use client";

import { useQuery } from "@tanstack/react-query";
import { Download, Search } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { apiRequest, getUserFriendlyErrorMessage } from "@/lib/api-client";
import type {
  LedgerEventType,
  LedgerItemDTO,
  LedgerResponseDTO,
} from "@/lib/api-types";
import { formatDateIst, formatDateTimeIst } from "@/lib/format-date";
import { formatInr } from "@/lib/format-inr";
import {
  LedgerTableShell,
  TablePagination,
} from "@/components/data-table/DataTable";
import { KannadaName } from "@/components/layout/KannadaName";
import { InrAmount } from "@/components/money/InrAmount";
import {
  BackdatedBadge,
  Badge,
  CompletionAdjustmentBadge,
  CorrectionBadge,
  PaymentStatusBadge,
  SupersededBadge,
} from "@/components/ui/Badge";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
} from "@/components/ui/FeedbackStates";

const EVENT_TYPES: Array<{ value: LedgerEventType; label: string }> = [
  { value: "ALL", label: "All Events" },
  { value: "PAID", label: "Paid" },
  { value: "NOT_PAID", label: "Not Paid" },
  { value: "BACKDATED", label: "Backdated" },
  { value: "CORRECTION", label: "Corrections" },
  { value: "COMPLETION_ADJUSTMENT", label: "Completion Adj." },
  { value: "LOAN_CREATED", label: "Loan Created" },
  { value: "LOAN_COMPLETED", label: "Loan Completed" },
  { value: "LOAN_REOPENED", label: "Loan Reopened" },
];

export default function LedgerPage() {
  const [searchInput, setSearchInput] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [eventType, setEventType] = React.useState<LedgerEventType>("ALL");
  const [includeSuperseded, setIncludeSuperseded] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const ledgerQuery = useQuery({
    queryKey: [
      "ledger",
      debouncedSearch,
      dateFrom,
      dateTo,
      eventType,
      includeSuperseded,
      page,
      pageSize,
    ],
    queryFn: () =>
      apiRequest<LedgerResponseDTO>("/ledger", {
        query: {
          q: debouncedSearch || undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          event_type: eventType,
          include_superseded: includeSuperseded,
          page,
          page_size: pageSize,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const data = ledgerQuery.data;

  const renderTypeBadge = (item: LedgerItemDTO) => {
    if (item.event_type === "COMPLETION_ADJUSTMENT") {
      return (
        <div className="flex flex-col items-start gap-0.5">
          <CompletionAdjustmentBadge />
          <span className="text-[11px] text-[var(--color-text-muted)]">Non-cash</span>
        </div>
      );
    }
    if (item.event_type === "PAID" || item.event_type === "NOT_PAID") {
      return (
        <div className="flex flex-wrap gap-1">
          <PaymentStatusBadge status={item.event_type} />
          {item.is_backdated ? <BackdatedBadge /> : null}
          {item.entry_source === "CORRECTION" ? <CorrectionBadge /> : null}
          {item.is_superseded ? <SupersededBadge /> : null}
        </div>
      );
    }
    if (item.event_type === "BACKDATED") {
      return (
        <div className="flex flex-wrap gap-1">
          <BackdatedBadge />
          {item.status === "PAID" || item.status === "NOT_PAID" ? (
            <PaymentStatusBadge status={item.status} />
          ) : null}
          {item.is_superseded ? <SupersededBadge /> : null}
        </div>
      );
    }
    if (item.event_type === "CORRECTION") {
      return (
        <div className="flex flex-wrap gap-1">
          <CorrectionBadge />
          {item.status === "PAID" || item.status === "NOT_PAID" ? (
            <PaymentStatusBadge status={item.status} />
          ) : null}
          {item.is_backdated ? <BackdatedBadge /> : null}
          {item.is_superseded ? <SupersededBadge /> : null}
        </div>
      );
    }
    return <Badge tone="neutral">{item.event_type.replaceAll("_", " ")}</Badge>;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#4f46e5]">
            Audit Trail
          </p>
          <h1
            id="main-heading"
            tabIndex={-1}
            className="mt-1 text-[26px] font-semibold tracking-tight text-[var(--color-text-primary)]"
          >
            Ledger
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Unified chronological history separating recorded cash collections from non-cash completion adjustments.
          </p>
        </div>
        <Link
          href="/reports"
          className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-md)] border border-[#cbd5e1] bg-white px-3.5 text-sm font-semibold text-[var(--color-text-primary)] shadow-[0_1px_2px_rgb(15_23_42/0.04)] transition-all hover:border-[#94a3b8] hover:bg-[#f8fafc]"
        >
          <Download className="h-4 w-4 text-[#1d4ed8]" aria-hidden="true" />
          Export CSV via Reports
        </Link>
      </div>

      {/* Distinct Read-Only Summary Cards */}
      {data ? (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <div className="surface-card-interactive px-5 py-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#047857]">
              Recorded Cash Paid
            </p>
            <p className="num mt-1 text-2xl font-semibold text-[#047857]">
              {formatInr(data.summary.recorded_cash_total)}
            </p>
            <p className="num mt-0.5 text-xs text-[var(--color-text-muted)]">
              {data.summary.paid_count} paid entries
            </p>
          </div>
          <div className="surface-card-interactive px-5 py-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#92400e]">
              Not Paid Entries
            </p>
            <p className="num mt-1 text-2xl font-semibold text-[#92400e]">
              {data.summary.not_paid_count}
            </p>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Preserved as ₹0 records
            </p>
          </div>
          <div className="surface-card-interactive px-5 py-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#3730a3]">
              Completion Adj. (Non-Cash)
            </p>
            <p className="num mt-1 text-2xl font-semibold text-[#3730a3]">
              {formatInr(data.summary.completion_adjustment_total)}
            </p>
            <p className="num mt-0.5 text-xs text-[var(--color-text-muted)]">
              {data.summary.adjustment_count} reconciliation record(s)
            </p>
          </div>
        </div>
      ) : null}

      {/* Filters Toolbar */}
      <div className="surface-card flex flex-wrap items-end gap-3 px-4 py-3.5">
        <search className="w-full sm:max-w-xs">
          <label
            htmlFor="ledger-search"
            className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]"
          >
            Search
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]"
              aria-hidden="true"
            />
            <input
              id="ledger-search"
              type="search"
              data-page-search="true"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Kannada name, extra name, code…"
              className="touch-input h-9 w-full rounded-[var(--radius-md)] border border-[#cbd5e1] bg-[#fbfcfe] pl-9 pr-3 text-sm transition-all focus:border-[var(--color-accent-blue)] focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-500/12"
            />
          </div>
        </search>

        <div>
          <label
            htmlFor="ledger-from"
            className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]"
          >
            From
          </label>
          <input
            id="ledger-from"
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="num h-9 rounded-[var(--radius-md)] border border-[#cbd5e1] bg-[#fbfcfe] px-2.5 text-sm transition-all focus:border-[var(--color-accent-blue)] focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-500/12"
          />
        </div>

        <div>
          <label
            htmlFor="ledger-to"
            className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]"
          >
            To
          </label>
          <input
            id="ledger-to"
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="num h-9 rounded-[var(--radius-md)] border border-[#cbd5e1] bg-[#fbfcfe] px-2.5 text-sm transition-all focus:border-[var(--color-accent-blue)] focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-500/12"
          />
        </div>

        <div>
          <label
            htmlFor="ledger-type"
            className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]"
          >
            Type
          </label>
          <select
            id="ledger-type"
            value={eventType}
            onChange={(e) => {
              setEventType(e.target.value as LedgerEventType);
              setPage(1);
            }}
            className="h-9 rounded-[var(--radius-md)] border border-[#cbd5e1] bg-[#fbfcfe] px-2.5 text-sm transition-all focus:border-[var(--color-accent-blue)] focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-500/12"
          >
            {EVENT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border border-[#e2e8f0] bg-[#f8fafc] px-3 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[#f1f5f9]">
          <input
            type="checkbox"
            checked={includeSuperseded}
            onChange={(e) => {
              setIncludeSuperseded(e.target.checked);
              setPage(1);
            }}
            className="h-4 w-4 accent-[var(--color-action-primary)]"
          />
          Include superseded history
        </label>
      </div>

      {ledgerQuery.isError ? (
        <ErrorBanner
          message={getUserFriendlyErrorMessage(ledgerQuery.error)}
          onRetry={() => void ledgerQuery.refetch()}
        />
      ) : ledgerQuery.isLoading ? (
        <TableSkeleton rows={10} columns={7} rowHeight={48} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="No ledger entries found"
          description="No transactions match the selected date range or filters."
        />
      ) : (
        <LedgerTableShell
          caption="Unified chronological ledger"
          busy={ledgerQuery.isFetching}
          tableClassName="table-fixed-cols"
          colgroup={
            <colgroup>
              <col style={{ width: "10%" }} />
              <col style={{ width: "18%" }} />
              <col style={{ width: "14%" }} />
              <col style={{ width: "15%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "11%" }} />
              <col style={{ width: "13%" }} />
              <col style={{ width: "9%" }} />
            </colgroup>
          }
          footer={
            <TablePagination
              page={data.page}
              pageSize={data.page_size}
              total={data.total}
              totalPages={data.total_pages}
              onPageChange={setPage}
              onPageSizeChange={(next) => {
                setPageSize(next);
                setPage(1);
              }}
              busy={ledgerQuery.isFetching}
            />
          }
        >
          <thead>
            <tr>
              <th scope="col" className="align-center">Eff. Date</th>
              <th scope="col" className="align-center">Recorded At (IST)</th>
              <th scope="col">Borrower</th>
              <th scope="col" className="align-center">Type</th>
              <th scope="col" className="align-center">Amount</th>
              <th scope="col" className="align-center">Loan Ref</th>
              <th scope="col">Note / Reason</th>
              <th scope="col" className="align-center">By</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <tr
                key={item.row_key}
                className={item.is_superseded ? "row-superseded" : ""}
              >
                <td data-label="Eff:" className="num align-center whitespace-nowrap text-xs font-medium">
                  {formatDateIst(item.business_date)}
                </td>
                <td data-label="At:" className="num align-center whitespace-nowrap text-xs text-[var(--color-text-secondary)]">
                  {formatDateTimeIst(item.occurred_at, { omitZone: true })}
                </td>
                <th scope="row">
                  <Link
                    href={`/loans/${item.loan_id}`}
                    className="hover:underline focus-visible:underline"
                  >
                    <KannadaName
                      nameKn={item.person.name_kn}
                      extraName={item.person.extra_name}
                    />
                  </Link>
                </th>
                <td className="align-center">{renderTypeBadge(item)}</td>
                <td
                  className={`align-center whitespace-nowrap font-semibold ${
                    item.is_superseded
                      ? "line-through"
                      : item.event_type === "COMPLETION_ADJUSTMENT"
                        ? "text-[var(--color-done-text)]"
                        : item.event_type === "PAID"
                          ? "text-[var(--color-ok-text)]"
                          : ""
                  }`}
                >
                  <InrAmount value={item.amount} />
                </td>
                <td className="num align-center whitespace-nowrap text-xs text-[var(--color-text-secondary)]">
                  <Link
                    href={`/loans/${item.loan_id}`}
                    className="text-[var(--color-accent-blue)] hover:underline"
                  >
                    {item.loan_code}
                  </Link>
                </td>
                <td className="text-xs text-[var(--color-text-secondary)]">
                  {item.reason || "—"}
                </td>
                <td className="align-center whitespace-nowrap text-xs text-[var(--color-text-secondary)]">
                  {item.actor_name}
                </td>
              </tr>
            ))}
          </tbody>
        </LedgerTableShell>
      )}
    </div>
  );
}
