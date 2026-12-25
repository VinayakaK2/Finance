import { Loader2 } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "accent" | "secondary" | "ghost" | "danger" | "icon";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  loadingText?: string;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-gradient-to-b from-[#17233b] to-[#0f172a] text-white border border-[#0f172a] shadow-[var(--shadow-btn-primary)] hover:from-[#1e2d4a] hover:to-[#17233b] active:scale-[0.985] disabled:opacity-60 disabled:shadow-none",
  accent:
    "bg-gradient-to-b from-[#2563eb] to-[#1d4ed8] text-white border border-[#1d4ed8] shadow-[0_1px_2px_rgb(29_78_216/0.25),0_4px_12px_-4px_rgb(29_78_216/0.4)] hover:from-[#3b82f6] hover:to-[#1d4ed8] active:scale-[0.985] disabled:opacity-60 disabled:shadow-none",
  secondary:
    "bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] border border-[#cbd5e1] shadow-[0_1px_2px_rgb(15_23_42/0.04)] hover:bg-[#f8fafc] hover:border-[#94a3b8] active:scale-[0.985] disabled:opacity-60",
  ghost:
    "bg-transparent text-[var(--color-text-secondary)] border border-transparent hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] active:scale-[0.985] disabled:opacity-55",
  danger:
    "bg-gradient-to-b from-[#dc2626] to-[#b91c1c] text-white border border-[#b91c1c] shadow-[0_1px_2px_rgb(185_28_28/0.25)] hover:from-[#ef4444] hover:to-[#b91c1c] active:scale-[0.985] disabled:opacity-60",
  icon:
    "bg-[var(--color-bg-surface)] text-[#1d4ed8] border border-[#cbd5e1] shadow-[0_1px_2px_rgb(15_23_42/0.04)] hover:border-[#3b82f6] hover:bg-[#eff6ff] hover:text-[#1e40af] active:scale-95 disabled:opacity-55",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-8 px-2.5 text-xs gap-1.5",
  md: "h-9 px-3.5 text-sm gap-2",
  lg: "h-11 px-5 text-sm gap-2",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = "secondary",
    size = "md",
    type = "button",
    loading = false,
    loadingText,
    disabled,
    children,
    ...props
  },
  ref
) {
  const isDisabled = disabled || loading;

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[var(--radius-md)] font-semibold whitespace-nowrap transition-all duration-150 cursor-pointer disabled:cursor-not-allowed touch-btn",
        variantClasses[variant],
        variant === "icon" ? "h-8 w-8 rounded-full p-0 max-sm:h-10 max-sm:w-10" : sizeClasses[size],
        className
      )}
      {...props}
    >
      {loading ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
          <span>{loadingText ?? children}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
});
