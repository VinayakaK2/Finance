import {
  AlertCircle,
  Ban,
  Check,
  Clock,
  Diff,
  Loader2,
  RotateCcw,
  Scale,
} from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/cn";

export type BadgeTone = "ok" | "warn" | "err" | "done" | "neutral";

const toneClasses: Record<BadgeTone, string> = {
  ok: "text-[var(--color-ok-text)] bg-[var(--color-ok-bg)] border-[var(--color-ok-border)]",
  warn: "text-[var(--color-warn-text)] bg-[var(--color-warn-bg)] border-[var(--color-warn-border)]",
  err: "text-[var(--color-err-text)] bg-[var(--color-err-bg)] border-[var(--color-err-border)]",
  done: "text-[var(--color-done-text)] bg-[var(--color-done-bg)] border-[var(--color-done-border)]",
  neutral:
    "text-[var(--color-neutral-text)] bg-[var(--color-neutral-bg)] border-[var(--color-neutral-border)]",
};

export interface BadgeProps {
  tone: BadgeTone;
  children: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}

export function Badge({ tone, children, icon, className }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold leading-tight whitespace-nowrap",
        toneClasses[tone],
        className
      )}
    >
      {icon}
      <span>{children}</span>
    </span>
  );
}

export function LoanStatusBadge({ status }: { status: "ACTIVE" | "COMPLETED" }) {
  if (status === "COMPLETED") {
    return (
      <Badge tone="done" icon={<Check className="h-3 w-3" aria-hidden="true" />}>
        Completed
      </Badge>
    );
  }
  return (
    <Badge
      tone="ok"
      icon={
        <span
          className="h-2 w-2 rounded-full bg-[var(--color-ok-text)]"
          aria-hidden="true"
        />
      }
    >
      Active
    </Badge>
  );
}

export function PaymentStatusBadge({ status }: { status: "PAID" | "NOT_PAID" }) {
  if (status === "NOT_PAID") {
    return (
      <Badge tone="warn" icon={<Ban className="h-3 w-3" aria-hidden="true" />}>
        Not Paid
      </Badge>
    );
  }
  return (
    <Badge tone="ok" icon={<Check className="h-3 w-3" aria-hidden="true" />}>
      Paid
    </Badge>
  );
}

export function CustomAmountBadge() {
  return (
    <Badge tone="warn" icon={<Diff className="h-3 w-3" aria-hidden="true" />}>
      Custom
    </Badge>
  );
}

export function BackdatedBadge() {
  return (
    <Badge tone="neutral" icon={<Clock className="h-3 w-3" aria-hidden="true" />}>
      Backdated
    </Badge>
  );
}

export function CorrectionBadge() {
  return (
    <Badge tone="neutral" icon={<RotateCcw className="h-3 w-3" aria-hidden="true" />}>
      Correction
    </Badge>
  );
}

export function SupersededBadge() {
  return (
    <Badge tone="neutral" className="line-through decoration-[var(--color-text-muted)]">
      Superseded
    </Badge>
  );
}

export function CompletionAdjustmentBadge() {
  return (
    <Badge tone="done" icon={<Scale className="h-3 w-3" aria-hidden="true" />}>
      Completion Adj.
    </Badge>
  );
}

export function SaveStateBadge({
  state,
}: {
  state: "pending" | "saving" | "saved" | "recorded" | "failed";
}) {
  switch (state) {
    case "saving":
      return (
        <Badge
          tone="neutral"
          icon={<Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
        >
          Saving…
        </Badge>
      );
    case "saved":
      return (
        <Badge tone="ok" icon={<Check className="h-3 w-3" aria-hidden="true" />}>
          Saved
        </Badge>
      );
    case "recorded":
      return (
        <Badge tone="neutral" icon={<Check className="h-3 w-3" aria-hidden="true" />}>
          Already Recorded
        </Badge>
      );
    case "failed":
      return (
        <Badge tone="err" icon={<AlertCircle className="h-3 w-3" aria-hidden="true" />}>
          Failed
        </Badge>
      );
    default:
      return <span className="text-xs text-[var(--color-text-muted)]">Pending</span>;
  }
}
