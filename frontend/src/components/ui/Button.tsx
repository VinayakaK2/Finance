import { Loader2 } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "icon";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  loadingText?: string;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--color-action-primary)] text-white border border-transparent hover:bg-[var(--color-action-primary-hover)] disabled:opacity-65",
  secondary:
    "bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] border border-[var(--color-border-control)] hover:bg-[var(--color-bg-subtle)] disabled:opacity-60",
  ghost:
    "bg-transparent text-[var(--color-action-primary)] border border-transparent hover:bg-[var(--color-nav-active-bg)] disabled:opacity-55",
  danger:
    "bg-[var(--color-err-text)] text-white border border-transparent hover:bg-[#991b1b] disabled:opacity-65",
  icon:
    "bg-[var(--color-bg-surface)] text-[var(--color-action-primary)] border border-[#cbd5e1] hover:border-[var(--color-accent-blue)] hover:bg-[var(--color-nav-active-bg)] disabled:opacity-55",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-8 px-2.5 text-xs gap-1.5",
  md: "h-9 px-3.5 text-sm gap-2",
  lg: "h-10 px-4 text-sm gap-2",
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
        "inline-flex shrink-0 items-center justify-center rounded-[var(--radius-md)] font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:cursor-not-allowed touch-btn",
        variantClasses[variant],
        variant === "icon" ? "h-8 w-8 p-0 max-sm:h-11 max-sm:w-11" : sizeClasses[size],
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
