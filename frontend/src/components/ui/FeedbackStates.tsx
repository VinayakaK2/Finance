import {
  AlertCircle,
  Ban,
  Check,
  Clock,
  Diff,
  Inbox,
  Loader2,
  RotateCcw,
  Scale,
} from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

export function ErrorBanner({
  title,
  message,
  requestId,
  onRetry,
  retrying,
  actions,
  className,
}: {
  title?: string;
  message: string;
  requestId?: string;
  onRetry?: () => void;
  retrying?: boolean;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "animate-fade-up flex flex-wrap items-start justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-err-border)] bg-[var(--color-err-bg)] px-4 py-3 text-sm text-[var(--color-err-text)] shadow-[0_2px_8px_-4px_rgb(220_38_38/0.2)]",
        className
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#fee2e2]">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          {title ? <p className="font-semibold">{title}</p> : null}
          <p className={title ? "mt-0.5 text-[var(--color-text-primary)]" : ""}>{message}</p>
          {requestId ? (
            <p className="mt-1 font-mono text-xs text-[var(--color-text-muted)]">
              Ref: {requestId}
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {actions}
        {onRetry ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={onRetry}
            loading={retrying}
            loadingText="Retrying…"
          >
            Retry
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function WarningBanner({
  children,
  actions,
  className,
}: {
  children: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "animate-fade-up flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-warn-border)] bg-[var(--color-warn-bg)] px-4 py-3 text-sm text-[var(--color-warn-text)] shadow-[0_2px_8px_-4px_rgb(217_119_6/0.16)]",
        className
      )}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  className,
}: {
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "surface-card animate-fade-up flex flex-col items-center justify-center px-6 py-12 text-center",
        className
      )}
    >
      <div className="mb-3.5 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[#dbeafe] bg-[#eff6ff] text-[#1d4ed8]">
        {icon ?? <Inbox className="h-5 w-5" aria-hidden="true" />}
      </div>
      <h2 className="text-base font-semibold text-[var(--color-text-primary)]">{title}</h2>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[var(--color-text-muted)]">
        {description}
      </p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function TableSkeleton({
  rows = 7,
  columns = 6,
  rowHeight = 48,
}: {
  rows?: number;
  columns?: number;
  rowHeight?: number;
}) {
  return (
    <div
      className="ledger-table-wrapper"
      role="status"
      aria-label="Loading records"
      aria-busy="true"
    >
      <div className="border-b border-[var(--color-border-subtle)] bg-[#f8fafc] px-4 py-3">
        <div className="flex gap-4">
          {Array.from({ length: columns }).map((_, idx) => (
            <div key={idx} className="skeleton-bar h-3 flex-1 max-w-[120px]" />
          ))}
        </div>
      </div>
      <div>
        {Array.from({ length: rows }).map((_, r) => (
          <div
            key={r}
            className="flex items-center gap-4 border-b border-[#eef2f6] px-4 last:border-b-0"
            style={{ height: rowHeight }}
          >
            {Array.from({ length: columns }).map((_, c) => (
              <div
                key={c}
                className={cn(
                  "skeleton-bar h-4 flex-1",
                  c === 0
                    ? "max-w-[180px]"
                    : c === columns - 1
                      ? "max-w-[90px]"
                      : "max-w-[115px]"
                )}
              />
            ))}
          </div>
        ))}
      </div>
      <span className="visually-hidden">Loading…</span>
    </div>
  );
}

export function KpiCardSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-label="Loading financial summary"
      aria-busy="true"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="surface-card p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2.5 flex-1">
              <div className="skeleton-bar h-3 w-28" />
              <div className="skeleton-bar h-7 w-32" />
              <div className="skeleton-bar h-3 w-24" />
            </div>
            <div className="skeleton-bar h-10 w-10 rounded-xl shrink-0" />
          </div>
        </div>
      ))}
      <span className="visually-hidden">Loading…</span>
    </div>
  );
}

export function BrandLoader({ label = "Loading workspace…" }: { label?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--color-bg-canvas)] px-4">
      <div className="surface-card animate-pop-in flex flex-col items-center gap-4 px-8 py-7 text-center">
        <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0f172a] text-white shadow-[var(--shadow-btn-primary)]">
          <span className="text-lg font-bold tracking-tight">₹</span>
          <span className="absolute -inset-1 rounded-[18px] border-2 border-[#2563eb]/25 border-t-[#2563eb] animate-spin" />
        </div>
        <div>
          <p className="text-sm font-semibold text-[var(--color-text-primary)]">
            Finance Ledger
          </p>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{label}</p>
        </div>
      </div>
    </div>
  );
}

export {
  AlertCircle,
  Ban,
  Check,
  Clock,
  Diff,
  Loader2,
  RotateCcw,
  Scale,
};
