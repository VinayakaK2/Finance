import { AlertCircle } from "lucide-react";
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
        "flex flex-wrap items-start justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-err-border)] bg-[var(--color-err-bg)] px-4 py-3 text-sm text-[var(--color-err-text)]",
        className
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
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
          <Button variant="secondary" size="sm" onClick={onRetry} loading={retrying} loadingText="Retrying…">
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
        "flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-warn-border)] bg-[var(--color-warn-bg)] px-4 py-3 text-sm text-[var(--color-warn-text)]",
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
  action,
  className,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] px-6 py-10 text-center",
        className
      )}
    >
      <h2 className="text-base font-semibold text-[var(--color-text-primary)]">{title}</h2>
      <p className="mt-1 max-w-md text-sm text-[var(--color-text-muted)]">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function TableSkeleton({
  rows = 8,
  columns = 6,
  rowHeight = 44,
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
      <div className="border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)] px-3 py-2.5">
        <div className="flex gap-4">
          {Array.from({ length: columns }).map((_, idx) => (
            <div key={idx} className="skeleton-bar h-3.5 flex-1 max-w-[140px]" />
          ))}
        </div>
      </div>
      <div>
        {Array.from({ length: rows }).map((_, r) => (
          <div
            key={r}
            className="flex items-center gap-4 border-b border-[var(--color-border-subtle)] px-3 last:border-b-0"
            style={{ height: rowHeight }}
          >
            {Array.from({ length: columns }).map((_, c) => (
              <div
                key={c}
                className={cn(
                  "skeleton-bar h-4 flex-1",
                  c === 0 ? "max-w-[160px]" : "max-w-[100px]"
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
