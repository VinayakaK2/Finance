import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPage from "@/app/(app)/settings/page";
import {
  ApiClientError,
  getUserFriendlyErrorMessage,
  sanitizeDownloadFilename,
} from "@/lib/api-client";
import { paiseToPlainRupeeInput } from "@/lib/format-inr";

const setAuthenticatedSessionMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), back: vi.fn() }),
  usePathname: () => "/settings",
}));

vi.mock("@/components/providers/AppProviders", () => ({
  useAppContext: () => ({
    user: {
      id: 1,
      username: "owner",
      email: "owner@example.com",
      display_name: "Papa",
      role: "OWNER",
      preferred_language: "kn",
      is_active: true,
      must_change_password: false,
      last_login_at: null,
      created_at: "2026-12-01T10:00:00Z",
      updated_at: "2026-12-01T10:00:00Z",
    },
    businessDate: "2026-12-25",
    settings: null,
    isLoadingAuth: false,
    isSessionExpired: false,
    setAuthenticatedSession: setAuthenticatedSessionMock,
    logout: vi.fn(),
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

describe("Settings contract alignment, paise precision, and api-client helpers", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setAuthenticatedSessionMock.mockReset();
  });

  it("preserves exact fractional paise without BigInt / 100n truncation (P2-13)", () => {
    expect(paiseToPlainRupeeInput(75938n)).toBe("759.38");
    expect(paiseToPlainRupeeInput(50000n)).toBe("500");
    expect(paiseToPlainRupeeInput(50005n)).toBe("500.05");
    expect(paiseToPlainRupeeInput(0n)).toBe("0");
  });

  it("sanitizes Content-Disposition filenames and formats overpayment error in en-IN (SEC-25, P3-7)", () => {
    expect(sanitizeDownloadFilename("../../etc/passwd.csv", "fallback.csv")).toBe(
      "._._etc_passwd.csv"
    );
    expect(sanitizeDownloadFilename('report"bad\r\n.csv', "fallback.csv")).toBe(
      "reportbad.csv"
    );
    expect(sanitizeDownloadFilename("", "fallback.csv")).toBe("fallback.csv");

    const err = new ApiClientError({
      status: 422,
      code: "OVERPAYMENT_NOT_ALLOWED",
      message: "Exceeds",
      details: { remaining: "145000.50" },
    });
    expect(getUserFriendlyErrorMessage(err)).toBe(
      "Amount exceeds remaining balance (₹1,45,000.50)."
    );
  });

  it("exposes strictly PHONETIC | NATIVE in Settings (no invalid ENGLISH enum, P1-3) and preserves businessDate on password change (P1-4)", async () => {
    const user = userEvent.setup();
    global.fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/v1/settings") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            business_name: "Sri Vinayaka Finance",
            default_deduction_pct: "10.00",
            default_daily_pct: "1.00",
            timezone: "Asia/Kolkata",
            currency_code: "INR",
            rounding_mode: "ROUND_HALF_UP",
            installment_rounding_step: "1.00",
            allow_overpayment_override: false,
            allow_reopen_completed_loan: false,
            default_kannada_input_mode: "PHONETIC",
            max_backdate_days: null,
            version: 1,
            updated_by: null,
            updated_at: "2026-12-24T10:00:00Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/v1/auth/users")) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/v1/auth/change-password") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            status: "password_changed",
            user: {
              id: 1,
              username: "owner",
              email: "owner@example.com",
              display_name: "Papa",
              role: "OWNER",
              preferred_language: "kn",
              is_active: true,
              must_change_password: false,
              last_login_at: null,
              created_at: "2026-12-01T10:00:00Z",
              updated_at: "2026-12-25T05:00:00Z",
            },
            csrf_token: "new-csrf-token",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    wrap(<SettingsPage />);

    // Strictly 2 valid enum radio buttons (no "ENGLISH")
    expect(await screen.findByLabelText("Phonetic Assist On (KN)")).toBeInTheDocument();
    expect(screen.getByLabelText("OS Native Keyboard / English")).toBeInTheDocument();
    expect(screen.queryByLabelText("English (EN)")).not.toBeInTheDocument();

    // Change password preserves businessDate instead of passing ""
    await user.click(screen.getByRole("button", { name: "Change Password" }));
    await user.type(screen.getByLabelText("Current Password"), "oldpassword123");
    await user.type(screen.getByLabelText(/New Password/), "newpassword123");
    await user.click(screen.getByRole("button", { name: "Update Password" }));

    await waitFor(() => {
      expect(setAuthenticatedSessionMock).toHaveBeenCalledTimes(1);
    });
    expect(setAuthenticatedSessionMock.mock.calls[0][0].business_date).toBe("2026-12-25");
  });
});
