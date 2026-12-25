"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

export interface SortableHeaderProps {
  label: string;
  sortKey: string;
  activeSortBy?: string;
  activeSortDir?: "asc" | "desc";
  onSort: (key: string) => void;
  align?: "start" | "end";
  sticky?: boolean;
  className?: string;
}

export function SortableHeader({
  label,
  sortKey,
  activeSortBy,
  activeSortDir,
  onSort,
  align = "start",
  sticky = false,
  className,
}: SortableHeaderProps) {
  const isActive = activeSortBy === sortKey;
  const ariaSort = isActive
    ? activeSortDir === "asc"
      ? "ascending"
      : "descending"
    : undefined;

  return (
    <th
      scope="col"
      aria-sort={ariaSort}
      className={cn(
        "has-sort-btn",
        align === "end" && "align-end",
        sticky && "sticky-col",
        className
      )}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn(
          "flex h-full min-h-[42px] w-full items-center gap-1.5 px-3.5 py-2.5 text-[0.7rem] font-bold uppercase tracking-[0.05em] text-[#475569] transition-colors hover:bg-[#e2e8f0]/55 hover:text-[#0f172a] cursor-pointer whitespace-nowrap",
          align === "end" ? "justify-end" : "justify-start"
        )}
      >
        <span>{label}</span>
        <span className="visually-hidden"> (click to sort)</span>
        <span className="sort-indicator flex-col leading-none" aria-hidden="true">
          <ChevronUp className="sort-chevron-up -mb-1 h-3 w-3" />
          <ChevronDown className="sort-chevron-down -mt-1 h-3 w-3" />
        </span>
      </button>
    </th>
  );
}

export function LedgerTableShell({
  caption,
  mobileHint = "Scroll table sideways to see all columns →",
  minWidth = "720px",
  busy = false,
  children,
  footer,
}: {
  caption: string;
  mobileHint?: string;
  minWidth?: string;
  busy?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const captionId = React.useId();

  return (
    <div>
      {mobileHint ? (
        <p className="mb-1.5 text-xs text-[var(--color-text-muted)] sm:hidden">
          {mobileHint}
        </p>
      ) : null}
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        aria-busy={busy || undefined}
        className={cn("ledger-table-wrapper", busy && "opacity-70 transition-opacity")}
      >
        <table className="ledger-table" style={{ minWidth }}>
          <caption id={captionId} className="visually-hidden">
            {caption}
          </caption>
          {children}
        </table>
      </div>
      {footer ? <div className="mt-3">{footer}</div> : null}
    </div>
  );
}

export function TablePagination({
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100],
  busy = false,
}: {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
  pageSizeOptions?: number[];
  busy?: boolean;
}) {
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--color-text-secondary)]">
      <div className="flex flex-wrap items-center gap-3">
        <span className="num">
          Showing {start}–{end} of {total}
        </span>
        {onPageSizeChange ? (
          <label className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
            <span>Rows:</span>
            <select
              value={pageSize}
              disabled={busy}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="num h-8 rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2 text-xs text-[var(--color-text-primary)]"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={busy || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          ← Prev
        </Button>
        <span className="num px-2 text-xs font-medium text-[var(--color-text-primary)]">
          {page} / {Math.max(1, totalPages)}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next →
        </Button>
      </div>
    </div>
  );
}
