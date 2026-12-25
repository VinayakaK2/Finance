"use client";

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

  // Redirect unauthenticated users to /login once session check resolves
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

  // Mobile scroll-snap drawer IntersectionObserver & fallback backdrop sync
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
      { root: drawer, threshold: [visibleThreshold, 0.99] }
    );
    observer.observe(sheet);

    const supportsScrollTimeline =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("animation-timeline: scroll()");

    const handleScroll = () => {
      if (!supportsScrollTimeline && sheet.offsetWidth > 0) {
        const ratio = Math.max(0, Math.min(1, 1 - scroller.scrollLeft / sheet.offsetWidth));
        drawer.style.setProperty("--drawer-backdrop", String(ratio));
      }
    };

    scroller.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", handleScroll);
    };
  }, [user]);

  const openDrawer = async () => {
    const drawer = drawerRef.current;
    const scroller = scrollerRef.current;
    if (!drawer || !scroller) return;
    drawer.showModal();
    setDrawerExpanded(true);
    const supportsInitialTarget =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("scroll-initial-target", "nearest");
    if (!supportsInitialTarget) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: "instant" as ScrollBehavior });
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      );
    }
    scroller.scrollTo({ left: 0, behavior: "auto" });
  };

  const closeDrawer = () => {
    const drawer = drawerRef.current;
    const scroller = scrollerRef.current;
    if (!drawer || !scroller) return;
    if (scroller.offsetWidth > 0) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: "auto" });
    } else {
      drawer.close();
      setDrawerExpanded(false);
    }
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
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--color-bg-canvas)] p-6">
        <div className="space-y-3 text-center">
          <div className="skeleton-bar mx-auto h-5 w-40" />
          <div className="skeleton-bar mx-auto h-3.5 w-56" />
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  if (user.must_change_password) {
    return <MustChangePasswordGate onSignedOut={handleSignOut} />;
  }

  const isNavActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  const navLinksElement = (onNavigate?: () => void) => (
    <ul className="space-y-1 px-2.5 py-3">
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
                "flex items-center gap-2.5 rounded-[var(--radius-md)] border-l-[3px] px-3 py-2 text-sm font-medium transition-colors max-sm:min-h-[44px]",
                active
                  ? "border-[var(--color-action-primary)] bg-[var(--color-nav-active-bg)] text-[var(--color-action-primary)] font-semibold"
                  : "border-transparent text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="min-h-dvh bg-[var(--color-bg-canvas)] lg:flex">
      <a href="#main-heading" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop Fixed Sidebar (220px) */}
      <aside className="hidden lg:flex lg:w-[220px] lg:shrink-0 lg:flex-col lg:border-r lg:border-[var(--color-border-subtle)] lg:bg-[var(--color-bg-surface)] lg:sticky lg:top-0 lg:h-dvh">
        <div className="border-b border-[var(--color-border-subtle)] px-4 py-3.5">
          <p className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
            {businessName}
          </p>
          <p className="text-xs text-[var(--color-text-muted)]">Finance Ledger</p>
        </div>

        <nav aria-label="Primary" className="flex-1 overflow-y-auto">
          {navLinksElement()}
        </nav>

        <div className="space-y-2 border-t border-[var(--color-border-subtle)] p-3">
          <Button
            variant="primary"
            className="w-full"
            onClick={() => openNewLoanModal(null)}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Loan
          </Button>
          <button
            type="button"
            onClick={handleSignOut}
            className="flex w-full items-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-sm font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] cursor-pointer"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Log Out
          </button>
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
            <div className="flex items-center justify-between border-b border-[var(--color-border-subtle)] px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
                  {businessName}
                </p>
                <p className="text-xs text-[var(--color-text-muted)]">Finance Ledger</p>
              </div>
              <button
                type="button"
                aria-label="Close menu"
                autoFocus
                onClick={closeDrawer}
                className="inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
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
            <div className="space-y-2 border-t border-[var(--color-border-subtle)] p-3">
              <Button
                variant="primary"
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
                className="flex min-h-[44px] w-full items-center gap-2 rounded-[var(--radius-md)] px-3 text-sm font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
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
        <header className="sticky top-0 z-20 flex h-[52px] items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] px-3 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              ref={openBtnRef}
              type="button"
              aria-label="Menu"
              aria-expanded={drawerExpanded}
              aria-controls="mobile-nav-drawer"
              onClick={openDrawer}
              className="inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <span className="truncate text-sm font-semibold text-[var(--color-text-primary)] lg:hidden">
              {businessName}
            </span>
            <span className="hidden text-xs font-medium text-[var(--color-text-muted)] sm:inline lg:text-sm">
              Today: <span className="num text-[var(--color-text-primary)]">{todayDisplay}</span> (IST)
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="num rounded-full border border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-text-secondary)] sm:hidden">
              {todayShort}
            </span>
            <span className="hidden text-xs text-[var(--color-text-secondary)] sm:inline">
              <strong className="font-semibold text-[var(--color-text-primary)]">
                {user.display_name}
              </strong>{" "}
              · {user.role === "OWNER" ? "Owner" : "Operator"}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-4 sm:px-6 sm:py-6">
          {children}
        </main>
      </div>

      {/* Reusable global + New Loan modal */}
      <GlobalNewLoanDialog />
    </div>
  );
}
