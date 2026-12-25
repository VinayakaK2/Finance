import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DailyCollectionView } from "@/features/daily-collection/DailyCollectionView";
import type { DailyCollectionResponseDTO } from "@/lib/api-types";

vi.mock("@/components/providers/AppProviders", () => ({
  useAppContext: () => ({
    user: { id: 1, username: "son", display_name: "Son", role: "OPERATOR" },
    businessDate: "2026-12-24",
    settings: null,
    isLoadingAuth: false,
    isSessionExpired: false,
    openNewLoanModal: vi.fn(),
    notify: vi.fn(),
    announcePolite: vi.fn(),
    announceAssertive: vi.fn(),
  }),
}));

const DAILY_FIXTURE: DailyCollectionResponseDTO = {
  business_date: "2026-12-24",
  server_today_ist: "2026-12-24",
  is_past_date: false,
  summary: {
    active_loan_count: 2,
    recorded_count: 0,
    pending_count: 2,
    recorded_paid_count: 0,
    recorded_not_paid_count: 0,
    recorded_paid_total: "0.00",
  },
  items: [
    {
      loan_id: 1,
      loan_code: "LN-000001",
      person: {
        id: 10,
        name_kn: "ರಮೇಶ್",
        extra_name: "ಅಂಗಡಿ ರಮೇಶ್",
        search_alias: "ramesh angadi",
      },
      loan_date: "2026-12-01",
      loan_amount: "50000.00",
      repayment_target: "50000.00",
      default_daily_amount: "500.00",
      suggested_amount: "500.00",
      recorded_collected: "10000.00",
      remaining: "40000.00",
      collection_pct: "20.00",
      previous_day_status: "PAID",
      last_paid_date: "2026-12-23",
      loan_version: 1,
      existing_entry: null,
    },
    {
      loan_id: 2,
      loan_code: "LN-000002",
      person: {
        id: 11,
        name_kn: "ಮಹೇಶ್",
        extra_name: "ಹೋಟೆಲ್",
        search_alias: "mahesh hotel",
      },
      loan_date: "2026-12-05",
      loan_amount: "30000.00",
      repayment_target: "30000.00",
      default_daily_amount: "300.00",
      suggested_amount: "300.00",
      recorded_collected: "9000.00",
      remaining: "21000.00",
      collection_pct: "30.00",
      previous_day_status: "PAID",
      last_paid_date: null,
      loan_version: 1,
      existing_entry: null,
    },
  ],
};

function renderWithQuery(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>
  );
}

describe("DailyCollectionView (confirmation dialog + partial failure retry)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("defaults Paid, toggles Not Paid to ₹0, steps with +/- without Custom badge, shows Today's Collection card, submits cleanly, and retries only failed row with same Idempotency-Key", async () => {
    const user = userEvent.setup();
    const postCalls: Array<{ loanId: number; key: string | null }> = [];
    let failLoan2Once = true;

    global.fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/v1/collections/daily")) {
        return new Response(JSON.stringify(DAILY_FIXTURE), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/collections") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { loan_id: number; status: string; amount: string };
        const headers = new Headers(init.headers);
        postCalls.push({
          loanId: body.loan_id,
          key: headers.get("Idempotency-Key"),
        });

        if (body.loan_id === 2 && failLoan2Once) {
          failLoan2Once = false;
          return new Response(
            JSON.stringify({
              error: {
                code: "INTERNAL_ERROR",
                message: "Temporary timeout",
                details: {},
                request_id: "req-fail-2",
              },
            }),
            { status: 500, headers: { "Content-Type": "application/json" } }
          );
        }

        return new Response(
          JSON.stringify({
            entry: {
              id: body.loan_id * 100,
              loan_id: body.loan_id,
              collection_date: "2026-12-24",
              status: body.status,
              amount: body.amount,
              default_amount_snapshot: body.loan_id === 1 ? "500.00" : "300.00",
              is_custom_amount: body.loan_id === 1,
              entry_source: "DAILY",
              is_backdated: false,
              reason: null,
              client_submission_id: "b1",
              supersedes_entry_id: null,
              superseded_by_id: null,
              is_active: true,
              created_by: 1,
              created_by_name: "Son",
              created_at: "2026-12-24T16:10:00Z",
            },
            loan_summary: {
              loan_id: body.loan_id,
              loan_code: `LN-00000${body.loan_id}`,
              status: "ACTIVE",
              repayment_target: "50000.00",
              recorded_collected: "11000.00",
              completion_adjustment: "0.00",
              accounted_settled: "11000.00",
              remaining: "39000.00",
              collection_pct: "22.00",
              version: 2,
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    renderWithQuery(<DailyCollectionView />);

    // Renders semantic 9-column table and ONLY Active Loans + Today's Collection cards
    const table = await screen.findByRole("table");
    expect(table).toBeInTheDocument();
    expect(screen.getByText("Active Loans")).toBeInTheDocument();
    expect(screen.getByText("Today's Collection")).toBeInTheDocument();
    expect(screen.queryByText(/Pending Total Cash/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Paid \(Pending\)/i)).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Last Paid Date" })).toBeInTheDocument();
    expect(screen.getByText("23 Dec 2026")).toBeInTheDocument();

    // Increment loan 1 via + button (₹500 -> ₹1,000 -> ₹1,500), then decrement with - back to ₹1,000
    // Inline "Custom" badge must NOT appear under the input!
    const addBtn = screen.getByRole("button", { name: /Add ₹500 for ರಮೇಶ್/ });
    const subBtn = screen.getByRole("button", { name: /Subtract ₹500 for ರಮೇಶ್/ });
    expect(subBtn).toBeDisabled();
    await user.click(addBtn);
    await user.click(addBtn);
    expect(subBtn).toBeEnabled();
    await user.click(subBtn);
    expect(screen.queryByText("Custom")).not.toBeInTheDocument();

    // Toggle loan 2 to Not Paid (₹0)
    const notPaidBtn = screen.getByRole("button", {
      name: /Mark ಮಹೇಶ್.*as Not Paid/,
    });
    await user.click(notPaidBtn);
    expect(screen.getByRole("button", { name: /Restore ಮಹೇಶ್/ })).toBeInTheDocument();

    // Open Confirmation Modal via plain "Submit" button (no count)
    expect(screen.queryByText(/to submit/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Submit" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("2 active loans")).toBeInTheDocument();
    expect(within(dialog).getAllByText("1 loan")).toHaveLength(2);
    expect(within(dialog).getAllByText("₹1,000").length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).getByText(/Not Paid list \(1\)/)).toBeInTheDocument();

    // Confirm & Save -> loan 1 saves, loan 2 fails (500)
    await user.click(within(dialog).getByRole("button", { name: /Confirm & Save \(2\)/ }));

    await waitFor(() => {
      expect(screen.getByText(/1 saved · 1 failed/)).toBeInTheDocument();
    });
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    // Today's Collection card updates immediately with saved PAID amount (₹1,000)
    expect(screen.getAllByText("₹1,000").length).toBeGreaterThanOrEqual(2);

    const firstLoan2Key = postCalls.find((c) => c.loanId === 2)?.key;
    expect(firstLoan2Key).toBeTruthy();

    // Retry Failed (1) -> ONLY loan 2 re-sent, retaining the EXACT SAME Idempotency-Key!
    const retryButtons = screen.getAllByRole("button", { name: /Retry Failed \(1\)/ });
    await user.click(retryButtons[0]);

    await waitFor(() => {
      expect(screen.queryByText("Failed")).not.toBeInTheDocument();
    });

    const loan1Calls = postCalls.filter((c) => c.loanId === 1);
    const loan2Calls = postCalls.filter((c) => c.loanId === 2);
    expect(loan1Calls).toHaveLength(1);
    expect(loan2Calls).toHaveLength(2);
    expect(loan2Calls[1].key).toBe(firstLoan2Key);
  });

  it("blocks Confirmation Modal when a Paid row is blank instead of coercing to ₹0 (P2-14)", async () => {
    const user = userEvent.setup();
    global.fetch = vi.fn(async (input) => {
      if (String(input).includes("/api/v1/collections/daily")) {
        return new Response(JSON.stringify(DAILY_FIXTURE), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    renderWithQuery(<DailyCollectionView />);
    await screen.findByRole("table");

    const amountInput = screen.getByLabelText(/Collection amount in rupees for ರಮೇಶ್/);
    await user.clear(amountInput);
    expect(screen.getByText(/Enter > ₹0 or mark Not Paid/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Submit" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
