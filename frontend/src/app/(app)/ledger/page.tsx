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
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-4">
        <div>
          <h1
            id="main-heading"
            tabIndex={-1}
            className="text-[22px] font-semibold tracking-tight text-[var(--color-text-primary)]"
          >
            Ledger
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Unified chronological history separating recorded cash collections from non-cash completion adjustments.
          </p>
        </div>
        <Link
          href="/reports"
          className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3.5 text-sm font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Export CSV via Reports
        </Link>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3">
        <search className="w-full sm:max-w-xs">
          <label
            htmlFor="ledger-search"
            className="mb-1 block text-xs font-medium text-[var(--color-text-secondary)]"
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
              className="touch-input h-9 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] pl-9 pr-3 text-sm"
            />
          </div>
        </search>

        <div>
          <label
            htmlFor="ledger-from"
            className="mb-1 block text-xs font-medium text-[var(--color-text-secondary)]"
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
            className="num h-9 rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="ledger-to"
            className="mb-1 block text-xs font-medium text-[var(--color-text-secondary)]"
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
            className="num h-9 rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="ledger-type"
            className="mb-1 block text-xs font-medium text-[var(--color-text-secondary)]"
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
            className="h-9 rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 text-sm"
          >
            {EVENT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex h-9 cursor-pointer items-center gap-2 text-xs font-medium text-[var(--color-text-secondary)]">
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

      {/* Distinct totals strip */}
      {data ? (
        <p className="num text-xs sm:text-sm text-[var(--color-text-secondary)]">
          Recorded Cash Paid:{" "}
          <strong className="text-[var(--color-ok-text)]">
            {formatInr(data.summary.recorded_cash_total)}
          </strong>{" "}
          ({data.summary.paid_count} paid)
          <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
          Not Paid: <strong>{data.summary.not_paid_count}</strong>
          <span className="mx-2 text-[var(--color-text-disabled)]">·</span>
          Completion Adj. (non-cash):{" "}
          <strong className="text-[var(--color-done-text)]">
            {formatInr(data.summary.completion_adjustment_total)}
          </strong>{" "}
          ({data.summary.adjustment_count})
        </p>
      ) : null}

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
          minWidth="920px"
          busy={ledgerQuery.isFetching}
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
              <th scope="col">Eff. Date</th>
              <th scope="col">Recorded At (IST)</th>
              <th scope="col" className="sticky-col min-w-[160px]">
                Borrower
              </th>
              <th scope="col">Type</th>
              <th scope="col" className="align-end">
                Amount
              </th>
              <th scope="col">Loan Ref</th>
              <th scope="col">Note / Reason</th>
              <th scope="col">By</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <tr
                key={item.row_key}
                className={item.is_superseded ? "row-superseded" : ""}
              >
                <td className="num whitespace-nowrap text-xs font-medium">
                  {formatDateIst(item.business_date)}
                </td>
                <td className="num whitespace-nowrap text-xs text-[var(--color-text-secondary)]">
                  {formatDateTimeIst(item.occurred_at, { omitZone: true })}
                </td>
                <th scope="row" className="sticky-col">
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
                <td>{renderTypeBadge(item)}</td>
                <td
                  className={`align-end font-semibold ${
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
                <td className="num text-xs text-[var(--color-text-secondary)]">
                  <Link
                    href={`/loans/${item.loan_id}`}
                    className="text-[var(--color-accent-blue)] hover:underline"
                  >
                    {item.loan_code}
                  </Link>
                </td>
                <td className="max-w-[200px] text-xs text-[var(--color-text-secondary)]">
                  {item.reason || "—"}
                </td>
                <td className="whitespace-nowrap text-xs text-[var(--color-text-secondary)]">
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
