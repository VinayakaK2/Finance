import { cn } from "@/lib/cn";
import { formatInr, formatPct, formatSignedInr } from "@/lib/format-inr";

export function InrAmount({
  value,
  signed = false,
  forceDecimals = false,
  className,
}: {
  value: string | bigint | null | undefined;
  signed?: boolean;
  forceDecimals?: boolean;
  className?: string;
}) {
  const formatted = signed
    ? formatSignedInr(value)
    : formatInr(value, { forceDecimals });
  const isNA = formatted === "—";

  return (
    <span
      className={cn("num whitespace-nowrap", className)}
      aria-label={isNA ? "None" : undefined}
    >
      {formatted}
    </span>
  );
}

export function PctText({
  value,
  className,
}: {
  value: string | null | undefined;
  className?: string;
}) {
  return <span className={cn("num whitespace-nowrap", className)}>{formatPct(value)}</span>;
}
