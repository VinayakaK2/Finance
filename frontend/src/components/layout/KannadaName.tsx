import { cn } from "@/lib/cn";

export function KannadaName({
  nameKn,
  extraName,
  subtitle,
  className,
}: {
  nameKn: string;
  extraName?: string | null;
  subtitle?: string | null;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <div
        lang="kn"
        className="kn-text text-[15px] font-semibold leading-snug text-[var(--color-text-primary)]"
      >
        {nameKn}
      </div>
      {extraName || subtitle ? (
        <div className="truncate max-w-[200px] text-xs leading-normal text-[var(--color-text-secondary)]">
          {extraName ? (
            <span lang="kn" className="kn-text" title={extraName}>
              {extraName}
            </span>
          ) : null}
          {extraName && subtitle ? <span className="mx-1 text-[var(--color-text-disabled)]">·</span> : null}
          {subtitle ? <span className="text-[var(--color-text-muted)]">{subtitle}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
