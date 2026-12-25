"use client";

import { useIsFetching } from "@tanstack/react-query";
import {
  BookOpen,
  CalendarCheck,
  FileBarChart2,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Plus,
  Settings,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";
import { useAppContext } from "@/components/providers/AppProviders";
import { MustChangePasswordGate } from "@/components/layout/MustChangePasswordGate";
import { BrandLoader } from "@/components/ui/FeedbackStates";
import { GlobalNewLoanDialog } from "@/features/loans/NewLoanModal";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { formatDateIst, getTodayIst } from "@/lib/format-date";

/**
 * EXACT 6 PRIMARY NAVIGATION ITEMS — strict product rule:
 * NO People Management page, NO Completed Loans top-level nav item.
 */
export const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/daily-collection", label: "Daily Collection", icon: CalendarCheck },
  { href: "/loans", label: "All Loans", icon: ListChecks },
  { href: "/ledger", label: "Ledger", icon: BookOpen },
  { href: "/reports", label: "Reports", icon: FileBarChart2 },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isFetchingAny = useIsFetching();
  const {
    user,
    businessDate,
    settings,
    isLoadingAuth,
    logout,
    openNewLoanModal,
  } = useAppContext();

  const drawerRef = React.useRef<HTMLDialogElement>(null);
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  const sheetRef = React.useRef<HTMLElement>(null);
  const openBtnRef = React.useRef<HTMLButtonElement>(null);
  const [drawerExpanded, setDrawerExpanded] = React.useState(false);

  React.useEffect(() => {
    if (!isLoadingAuth && !user) {
      router.replace("/login");
    }
  }, [isLoadingAuth, user, router]);

  // Global safe non-hijacking shortcuts
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "/" && !inEditable && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const searchEl = document.querySelector<HTMLInputElement>(
          'input[type="search"], [data-page-search="true"]'
        );
        if (searchEl) {
          e.preventDefault();
          searchEl.focus();
        }
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const key = e.key.toLowerCase();
        if (key === "d") {
          e.preventDefault();
          router.push("/dashboard");
        } else if (key === "c") {
          e.preventDefault();
          router.push("/daily-collection");
        } else if (key === "l") {
          e.preventDefault();
          router.push("/loans");
        } else if (key === "n" && !inEditable) {
          e.preventDefault();
          openNewLoanModal(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router, openNewLoanModal]);

  const closeDrawer = React.useCallback(() => {
    const drawer = drawerRef.current;
    const scroller = scrollerRef.current;
    if (!drawer || !scroller) return;
    if (scroller.offsetWidth > 0) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: "auto" });
    } else {
      drawer.close();
      setDrawerExpanded(false);
    }
  }, []);

  React.useEffect(() => {
    const drawer = drawerRef.current;
    const scroller = scrollerRef.current;
    const sheet = sheetRef.current;
    if (!drawer || !scroller || !sheet) return;

    const visibleThreshold = 1 / Math.max(window.innerWidth, 1);
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (!entry) return;
        if (entry.intersectionRatio < visibleThreshold && drawer.open) {
          drawer.close();
          setDrawerExpanded(false);
        } else if (entry.intersectionRatio >= 0.99) {
          setDrawerExpanded(true);
        }
      },
      { root: drawer, threshold: [0, visibleThreshold, 0.99] }
    );
    observer.observe(sheet);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && drawer.open) {
        event.preventDefault();
        closeDrawer();
      }
    };
    const onClose = () => {
      setDrawerExpanded(false);
      openBtnRef.current?.focus();
    };
    drawer.addEventListener("keydown", onKeyDown);
    drawer.addEventListener("close", onClose);
    return () => {
      observer.disconnect();
      drawer.removeEventListener("keydown", onKeyDown);
      drawer.removeEventListener("close", onClose);
    };
  }, [closeDrawer]);

  const openDrawer = async () => {
    const drawer = drawerRef.current;
    const scroller = scrollerRef.current;
    if (!drawer || !scroller) return;
    drawer.showModal();
    const supportsInitialTarget =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("scroll-initial-target", "nearest");
    if (!supportsInitialTarget) {
      scroller.scrollTo({
        left: scroller.offsetWidth,
        behavior: "instant" as ScrollBehavior,
      });
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      );
    }
    scroller.scrollTo({ left: 0, behavior: "auto" });
  };

  const handleSignOut = async () => {
    await logout();
    router.replace("/login");
  };

  const todayDisplay = formatDateIst(businessDate ?? getTodayIst(), {
    includeWeekday: true,
  });
  const todayShort = formatDateIst(businessDate ?? getTodayIst(), { short: true });
  const businessName = settings?.business_name || "Finance Ledger";

  if (isLoadingAuth) {
    return <BrandLoader label="Checking your session…" />;
  }

  if (!user) {
    return null;
  }

  if (user.must_change_password) {
    return <MustChangePasswordGate onSignedOut={handleSignOut} />;
  }

  const initials = (user.display_name || user.username || "U")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  const isNavActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  const brandHeader = (
    <div className="flex items-center gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563eb] to-[#059669] text-white shadow-[0_6px_18px_-6px_rgb(37_99_235/0.65)]">
        <span className="text-base font-bold leading-none">₹</span>
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold tracking-tight text-white">
          {businessName}
        </p>
        <p className="text-[11px] font-medium text-slate-400">
          Daily Collection Ledger
        </p>
      </div>
    </div>
  );

  const navLinksElement = (onNavigate?: () => void) => (
    <ul className="space-y-1 px-3 py-4">
      <li className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
        Workspace
      </li>
      {NAV_ITEMS.map((item) => {
        const active = isNavActive(item.href);
        const Icon = item.icon;
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              onClick={onNavigate}
              className={cn(
                "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 max-sm:min-h-[46px]",
                active
                  ? "bg-white/[0.09] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]"
                  : "text-slate-300 hover:bg-white/[0.05] hover:text-white"
              )}
            >
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-gradient-to-b from-blue-400 to-emerald-400"
                />
              ) : null}
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0 transition-colors",
                  active ? "text-blue-400" : "text-slate-400 group-hover:text-slate-200"
                )}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="min-h-dvh bg-[var(--color-bg-canvas)] lg:flex">
      {isFetchingAny > 0 ? <div className="top-loading-bar" aria-hidden="true" /> : null}

      <a href="#main-heading" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop Fixed Dark-Navy Sidebar (248px) */}
      <aside className="hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:border-r lg:border-[var(--color-sidebar-border)] lg:bg-[var(--color-sidebar-bg)] lg:sticky lg:top-0 lg:h-dvh">
        <div className="border-b border-white/[0.07] px-5 py-4">{brandHeader}</div>

        <nav aria-label="Primary" className="flex-1 overflow-y-auto">
          {navLinksElement()}
        </nav>

        <div className="space-y-3 border-t border-white/[0.07] p-4">
          <Button
            variant="accent"
            size="lg"
            className="w-full"
            onClick={() => openNewLoanModal(null)}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Loan
          </Button>

          <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-2.5 py-2 border border-white/[0.06]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-600 to-slate-800 text-xs font-semibold text-white ring-1 ring-white/15">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-white">
                  {user.display_name}
                </p>
                <p className="text-[11px] text-slate-400">
                  {user.role === "OWNER" ? "Owner" : "Operator"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Log Out"
              title="Log Out"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-white cursor-pointer"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Slide-Out Navigation Drawer (native <dialog> + scroll snap) */}
      <dialog
        ref={drawerRef}
        id="mobile-nav-drawer"
        aria-label="Navigation drawer"
        className="nav-drawer lg:hidden"
        onClick={(e) => {
          if (sheetRef.current && !sheetRef.current.contains(e.target as Node)) {
            closeDrawer();
          }
        }}
        onCancel={(e) => {
          if (e.cancelable) {
            e.preventDefault();
            closeDrawer();
          }
        }}
      >
        <div ref={scrollerRef} className="nav-drawer-scroller">
          <nav ref={sheetRef} aria-label="Primary" className="nav-drawer-sheet">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3.5">
              {brandHeader}
              <button
                type="button"
                aria-label="Close menu"
                autoFocus
                onClick={closeDrawer}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-300 hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div
              className="flex-1 overflow-y-auto"
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("a")) {
                  closeDrawer();
                }
              }}
            >
              {navLinksElement()}
            </div>
            <div className="space-y-2.5 border-t border-white/[0.07] p-4">
              <Button
                variant="accent"
                size="lg"
                className="w-full"
                onClick={() => {
                  closeDrawer();
                  openNewLoanModal(null);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Loan
              </Button>
              <button
                type="button"
                onClick={() => {
                  closeDrawer();
                  void handleSignOut();
                }}
                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-slate-300 hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Log Out
              </button>
            </div>
          </nav>
        </div>
      </dialog>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[60px] items-center justify-between gap-3 border-b border-[var(--color-border-subtle)]/80 bg-white/85 px-4 backdrop-blur-md sm:px-7">
          <div className="flex items-center gap-3 min-w-0">
            <button
              ref={openBtnRef}
              type="button"
              aria-label="Menu"
              aria-expanded={drawerExpanded}
              aria-controls="mobile-nav-drawer"
              onClick={openDrawer}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--color-border-subtle)] bg-white text-[var(--color-text-primary)] shadow-sm lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 lg:hidden min-w-0">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#2563eb] to-[#059669] text-xs font-bold text-white">
                ₹
              </span>
              <span className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
                {businessName}
              </span>
            </div>
            <div className="hidden items-center gap-2 sm:inline-flex">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e2e8f0] bg-[#f8fafc] px-3 py-1 text-xs font-medium text-[var(--color-text-secondary)]">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                <span className="num text-[var(--color-text-primary)] font-semibold">
                  {todayDisplay}
                </span>
                <span className="text-[var(--color-text-muted)]">IST</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="num rounded-full border border-[var(--color-border-subtle)] bg-[#f8fafc] px-2.5 py-1 text-xs font-semibold text-[var(--color-text-secondary)] sm:hidden">
              {todayShort}
            </span>
            <span className="hidden items-center gap-2 rounded-full border border-[#e2e8f0] bg-[#f8fafc] py-1 pl-3 pr-1.5 text-xs sm:inline-flex">
              <span className="font-semibold text-[var(--color-text-primary)]">
                {user.display_name}
              </span>
              <span className="rounded-full bg-[#e0e7ff] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#3730a3]">
                {user.role === "OWNER" ? "Owner" : "Operator"}
              </span>
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-7 sm:py-7">
          <div key={pathname} className="animate-fade-in">
            {children}
          </div>
        </main>
      </div>

      {/* Reusable global + New Loan modal */}
      <GlobalNewLoanDialog />
    </div>
  );
}
