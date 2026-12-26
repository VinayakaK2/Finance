"use client";

import { useQuery } from "@tanstack/react-query";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { Plus, Search } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { apiRequest, getUserFriendlyErrorMessage } from "@/lib/api-client";
import type {
  LoanListItemDTO,
  PaginatedResponse,
} from "@/lib/api-types";
import { formatDateIst } from "@/lib/format-date";
import { formatInr, parseMoneyToPaise } from "@/lib/format-inr";
import { useAppContext } from "@/components/providers/AppProviders";
import {
  LedgerTableShell,
  SortableHeader,
  TablePagination,
} from "@/components/data-table/DataTable";
import { KannadaName } from "@/components/layout/KannadaName";
import { InrAmount, PctText } from "@/components/money/InrAmount";
import { LoanStatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
} from "@/components/ui/FeedbackStates";

const columnHelper = createColumnHelper<LoanListItemDTO>();

export default function AllLoansPage() {
  const { openNewLoanModal, announcePolite } = useAppContext();

  const [statusFilter, setStatusFilter] = React.useState<"ACTIVE" | "COMPLETED" | "ALL">(
    "ACTIVE"
  );
  const [searchInput, setSearchInput] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [sortBy, setSortBy] = React.useState<string>("loan_date");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("desc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loansQuery = useQuery({
    queryKey: [
      "loans",
      "list",
      statusFilter,
      debouncedSearch,
      sortBy,
      sortDir,
      page,
      pageSize,
    ],
    queryFn: () =>
      apiRequest<PaginatedResponse<LoanListItemDTO>>("/loans", {
        query: {
          status: statusFilter,
          q: debouncedSearch || undefined,
          sort_by: sortBy,
          sort_dir: sortDir,
          page,
          page_size: pageSize,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const handleSort = React.useCallback(
    (key: string) => {
      let nextDir: "asc" | "desc" = "asc";
      if (sortBy === key) {
        nextDir = sortDir === "asc" ? "desc" : "asc";
      }
      setSortBy(key);
      setSortDir(nextDir);
      setPage(1);
      announcePolite(`Sorted by ${key.replaceAll("_", " ")}, ${nextDir === "asc" ? "ascending" : "descending"}.`);
    },
    [sortBy, sortDir, announcePolite]
  );

  const items = React.useMemo(() => loansQuery.data?.items ?? [], [loansQuery.data?.items]);

  // Count how many loans per person appear on the current page (subtitle hint)
  const personLoanCount = React.useMemo(() => {
    const counts = new Map<number, number>();
    for (const loan of items) {
      counts.set(loan.person.id, (counts.get(loan.person.id) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  const pageTotals = React.useMemo(() => {
    let target = 0n;
    let recorded = 0n;
    let adjustment = 0n;
    let remaining = 0n;
    for (const loan of items) {
      target += parseMoneyToPaise(loan.repayment_target) ?? 0n;
      recorded += parseMoneyToPaise(loan.recorded_collected) ?? 0n;
      adjustment += parseMoneyToPaise(loan.completion_adjustment) ?? 0n;
      remaining += parseMoneyToPaise(loan.remaining) ?? 0n;
    }
    return { target, recorded, adjustment, remaining };
  }, [items]);

  const columns = React.useMemo(
    () => [
      columnHelper.accessor((row) => row.person.name_kn, {
        id: "borrower_name",
        header: () => (
          <SortableHeader
            label="Borrower"
            sortKey="borrower_name"
            activeSortBy={sortBy}
            activeSortDir={sortDir}
            onSort={handleSort}
          />
        ),
        cell: (info) => {
          const loan = info.row.original;
          const dupCount = personLoanCount.get(loan.person.id) ?? 1;
          return (
            <th scope="row" className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <Link
                  href={`/loans/${loan.id}`}
                  className="min-w-0 hover:underline focus-visible:underline"
                >
                  <KannadaName
                    nameKn={loan.person.name_kn}
                    extraName={loan.person.extra_name}
                    subtitle={
                      dupCount > 1
                        ? `${loan.loan_code} · ${dupCount} on page`
                        : loan.loan_code
                    }
                  />
                </Link>
                <Button
                  variant="icon"
                  aria-label={`Add another loan for ${loan.person.name_kn}${loan.person.extra_name ? ` (${loan.person.extra_name})` : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    openNewLoanModal({
                      id: loan.person.id,
                      name_kn: loan.person.name_kn,
                      extra_name: loan.person.extra_name,
                    });
                  }}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </th>
          );
        },
      }),
      columnHelper.accessor("loan_amount", {
        id: "loan_amount",
        header: () => (
          <SortableHeader
            label="Loan Amt"
            sortKey="loan_amount"
            activeSortBy={sortBy}
            activeSortDir={sortDir}
            onSort={handleSort}
            align="center"
          />
        ),
        cell: (info) => (
          <td className="align-center font-semibold whitespace-nowrap text-[var(--color-text-primary)]">
            <InrAmount value={info.getValue()} />
          </td>
        ),
      }),
      columnHelper.accessor("loan_date", {
        id: "loan_date",
        header: () => (
          <SortableHeader
            label="Loan Date"
            sortKey="loan_date"
            activeSortBy={sortBy}
            activeSortDir={sortDir}
            onSort={handleSort}
            align="center"
          />
        ),
        cell: (info) => (
          <td className="num align-center whitespace-nowrap text-xs text-[var(--color-text-secondary)]">
            {formatDateIst(info.getValue())}
          </td>
        ),
      }),
      columnHelper.accessor("default_daily_amount", {
        id: "default_daily_amount",
        header: () => (
          <th scope="col" className="align-center">
            Default
          </th>
        ),
        cell: (info) => (
          <td className="align-center whitespace-nowrap text-xs text-[var(--color-text-muted)]">
            <InrAmount value={info.getValue()} />
          </td>
        ),
      }),
      columnHelper.accessor("recorded_collected", {
        id: "recorded_collected",
        header: () => (
          <SortableHeader
            label="Recorded"
            sortKey="recorded_collected"
            activeSortBy={sortBy}
            activeSortDir={sortDir}
            onSort={handleSort}
            align="center"
          />
        ),
        cell: (info) => (
          <td className="align-center whitespace-nowrap font-medium text-[var(--color-ok-text)]">
            <InrAmount value={info.getValue()} />
          </td>
        ),
      }),
      columnHelper.accessor("completion_adjustment", {
        id: "completion_adjustment",
        header: () => (
          <th scope="col" className="align-center">
            Adj.
          </th>
        ),
        cell: (info) => {
          const val = info.getValue();
          const paise = parseMoneyToPaise(val) ?? 0n;
          return (
            <td className="align-center whitespace-nowrap text-[var(--color-done-text)]">
              <InrAmount value={paise > 0n ? val : null} />
            </td>
          );
        },
      }),
      columnHelper.accessor("remaining", {
        id: "remaining",
        header: () => (
          <SortableHeader
            label="Remaining"
            sortKey="remaining"
            activeSortBy={sortBy}
            activeSortDir={sortDir}
            onSort={handleSort}
            align="center"
          />
        ),
        cell: (info) => (
          <td className="align-center whitespace-nowrap font-semibold text-[var(--color-text-primary)]">
            <InrAmount value={info.getValue()} />
          </td>
        ),
      }),
      columnHelper.accessor("collection_pct", {
        id: "collection_pct",
        header: () => (
          <th scope="col" className="align-center">
            Coll. %
          </th>
        ),
        cell: (info) => (
          <td className="align-center whitespace-nowrap text-sm text-[var(--color-text-secondary)]">
            <PctText value={info.getValue()} />
          </td>
        ),
      }),
      columnHelper.accessor("status", {
        id: "status",
        header: () => (
          <th scope="col" className="align-center">
            Status
          </th>
        ),
        cell: (info) => (
          <td className="align-center">
            <LoanStatusBadge status={info.getValue()} />
          </td>
        ),
      }),
    ],
    [sortBy, sortDir, handleSort, openNewLoanModal, personLoanCount]
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: items,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualPagination: true,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#1d4ed8]">
            Loan Register
          </p>
          <h1
            id="main-heading"
            tabIndex={-1}
            className="mt-1 text-[26px] font-semibold tracking-tight text-[var(--color-text-primary)]"
          >
            All Loans
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Active and completed loans in crisp table rows. Tap <strong>+</strong> beside any borrower to add a repeat loan.
          </p>
        </div>
        <Button variant="primary" size="md" onClick={() => openNewLoanModal(null)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Loan
        </Button>
      </div>

      {/* Read-only Page Totals Cards */}
      {items.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="surface-card px-4 py-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">
              Loans Shown
            </p>
            <p className="num mt-1 text-xl font-semibold text-[var(--color-text-primary)]">
              {items.length}{" "}
              <span className="text-sm font-normal text-[var(--color-text-muted)]">
                / {loansQuery.data?.total ?? items.length}
              </span>
            </p>
          </div>
          <div className="surface-card px-4 py-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">
              Target (Page)
            </p>
            <p className="num mt-1 text-xl font-semibold text-[var(--color-text-primary)]">
              {formatInr(pageTotals.target)}
            </p>
          </div>
          <div className="surface-card px-4 py-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#047857]">
              Recorded Cash (Page)
            </p>
            <p className="num mt-1 text-xl font-semibold text-[#047857]">
              {formatInr(pageTotals.recorded)}
            </p>
          </div>
          <div className="surface-card px-4 py-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#1d4ed8]">
              Remaining (Page)
            </p>
            <p className="num mt-1 text-xl font-semibold text-[var(--color-text-primary)]">
              {formatInr(pageTotals.remaining)}
            </p>
            {pageTotals.adjustment > 0n ? (
              <p className="num text-[11px] text-[#3730a3]">
                Adj: {formatInr(pageTotals.adjustment)}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Filters Toolbar */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <search className="w-full sm:max-w-sm">
          <form onSubmit={(e) => e.preventDefault()} className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              data-page-search="true"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search Kannada name, extra name, or loan code…"
              aria-label="Search loans"
              className="touch-input h-10 w-full rounded-[var(--radius-md)] border border-[#cbd5e1] bg-[#fbfcfe] pl-9 pr-3 text-sm text-[var(--color-text-primary)] transition-all hover:border-[#94a3b8] focus:border-[var(--color-accent-blue)] focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-500/12"
            />
          </form>
        </search>

        <div
          className="inline-flex rounded-xl border border-[#e2e8f0] bg-[#f1f5f9] p-1 text-xs font-semibold"
          role="group"
          aria-label="Filter loan status"
        >
          {(["ACTIVE", "COMPLETED", "ALL"] as const).map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={statusFilter === status}
              onClick={() => {
                setStatusFilter(status);
                setPage(1);
              }}
              className={`rounded-lg px-3.5 py-1.5 transition-all cursor-pointer ${
                statusFilter === status
                  ? "bg-white text-[var(--color-text-primary)] shadow-[0_1px_3px_rgb(15_23_42/0.12)]"
                  : "text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              {status === "ACTIVE"
                ? "Active"
                : status === "COMPLETED"
                  ? "Completed"
                  : "All"}
            </button>
          ))}
        </div>
      </div>

      {loansQuery.isError ? (
        <ErrorBanner
          message={getUserFriendlyErrorMessage(loansQuery.error)}
          onRetry={() => void loansQuery.refetch()}
        />
      ) : loansQuery.isLoading ? (
        <TableSkeleton rows={10} columns={8} rowHeight={48} />
      ) : items.length === 0 ? (
        <EmptyState
          title={
            debouncedSearch
              ? "No matching loans"
              : statusFilter === "COMPLETED"
                ? "No completed loans yet"
                : "No active loans yet"
          }
          description={
            debouncedSearch
              ? `No loans match "${debouncedSearch}".`
              : "Add a borrower and loan to start tracking daily collections."
          }
          action={
            debouncedSearch ? (
              <Button variant="secondary" onClick={() => setSearchInput("")}>
                Clear Search
              </Button>
            ) : (
              <Button variant="primary" onClick={() => openNewLoanModal(null)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Loan
              </Button>
            )
          }
        />
      ) : (
        <LedgerTableShell
          caption="All Loans register"
          busy={loansQuery.isFetching}
          tableClassName="table-fixed-cols"
          colgroup={
            <colgroup>
              <col style={{ width: "20%" }} />
              <col style={{ width: "11%" }} />
              <col style={{ width: "11%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "11%" }} />
              <col style={{ width: "8%" }} />
              <col style={{ width: "11%" }} />
              <col style={{ width: "8%" }} />
              <col style={{ width: "11%" }} />
            </colgroup>
          }
          footer={
            <TablePagination
              page={loansQuery.data?.page ?? page}
              pageSize={loansQuery.data?.page_size ?? pageSize}
              total={loansQuery.data?.total ?? 0}
              totalPages={loansQuery.data?.total_pages ?? 1}
              onPageChange={setPage}
              onPageSizeChange={(next) => {
                setPageSize(next);
                setPage(1);
              }}
              busy={loansQuery.isFetching}
            />
          }
        >
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <React.Fragment key={header.id}>
                    {flexRender(
                      header.column.columnDef.header,
                      header.getContext()
                    )}
                  </React.Fragment>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id}>
                {row.getVisibleCells().map((cell) => (
                  <React.Fragment key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </React.Fragment>
                ))}
              </tr>
            ))}
          </tbody>
        </LedgerTableShell>
      )}
    </div>
  );
}
