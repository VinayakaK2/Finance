import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardPage from "@/app/(app)/dashboard/page";
import LoginPage from "@/app/(auth)/login/page";

const replaceMock = vi.fn();
const setAuthenticatedSessionMock = vi.fn();
const openNewLoanModalMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn(), back: vi.fn() }),
  usePathname: () => "/dashboard",
}));

vi.mock("@/components/providers/AppProviders", () => ({
  useAppContext: () => ({
    user: null,
    businessDate: "2026-12-24",
    settings: null,
    isLoadingAuth: false,
    isSessionExpired: false,
    setAuthenticatedSession: setAuthenticatedSessionMock,
    openNewLoanModal: openNewLoanModalMock,
    notify: vi.fn(),
    announcePolite: vi.fn(),
    announceAssertive: vi.fn(),
  }),
}));

function wrap(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("Dashboard & Login compliance assertions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    replaceMock.mockReset();
    setAuthenticatedSessionMock.mockReset();
  });

  it("Dashboard shows plain-text summary and NEVER renders Today's Collection, progress bars, or charts", async () => {
    global.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/dashboard/summary")) {
        return new Response(
          JSON.stringify({
            business_date: "2026-12-24",
            total_loans: 12,
            active_loan_count: 9,
            completed_loan_count: 3,
            total_persons: 8,
            total_loan_amount: "500000.00",
            total_disbursed: "450000.00",
            total_repayment_target: "500000.00",
            total_recorded_collections: "210000.00",
            total_completion_adjustments: "15000.00",
            total_accounted_settled: "225000.00",
            active_outstanding: "275000.00",
            recorded_collection_pct: "42.00",
            overall_collection_pct: "45.00",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/v1/loans")) {
        return new Response(
          JSON.stringify({ items: [], page: 1, page_size: 10, total: 0, total_pages: 1 }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const { container } = wrap(<DashboardPage />);

    // Essential metrics & plain-text summary appear cleanly
    expect(await screen.findByText("₹5,00,000")).toBeInTheDocument();
    expect(screen.getByText(/Collected: ₹2,10,000/)).toBeInTheDocument();
    expect(screen.getByText(/Adjustments: ₹15,000/)).toBeInTheDocument();
    expect(screen.getByText(/Remaining: ₹2,75,000/)).toBeInTheDocument();
    expect(screen.getByText(/Collection: 45%/)).toBeInTheDocument();
    expect(screen.getByText("Active Outstanding")).toBeInTheDocument();
    expect(screen.getByText("₹2,75,000")).toBeInTheDocument();
    expect(screen.getByText("Active Loans")).toBeInTheDocument();
    expect(screen.getByText("9")).toBeInTheDocument();
    expect(screen.getByText("Completed Loans")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();

    // STRICT NEGATIVE ASSERTIONS (removed cards, sections, charts, progress bars)
    expect(screen.queryByText(/Today's Collection/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Actual Disbursed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Recorded Collections/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Completion Adjustments/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Accounted Settled/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Active Borrowers/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Quick jumps/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Recent Active Loans/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(container.querySelector("progress")).toBeNull();
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("Login toggles password visibility and displays friendly error on invalid credentials", async () => {
    const user = userEvent.setup();
    global.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Invalid username or password.",
            details: {},
            request_id: "r1",
          },
        }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      )
    ) as typeof fetch;

    wrap(<LoginPage />);

    const pwInput = screen.getByLabelText(/^Password/);
    expect(pwInput).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: /Show password/i }));
    expect(pwInput).toHaveAttribute("type", "text");

    await user.type(screen.getByLabelText(/Email \/ Username/), "owner");
    await user.type(pwInput, "wrongpassword");
    await user.click(screen.getByRole("button", { name: "Sign In" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid username or password."
    );
  });
});
