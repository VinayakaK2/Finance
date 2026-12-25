"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAppContext } from "@/components/providers/AppProviders";
import { Button } from "@/components/ui/Button";
import { ErrorBanner } from "@/components/ui/FeedbackStates";
import { apiRequest, getUserFriendlyErrorMessage } from "@/lib/api-client";
import type { UserDTO } from "@/lib/api-types";
import { getTodayIst } from "@/lib/format-date";

/**
 * Blocks app screens while `user.must_change_password === true` so users with
 * temporary credentials immediately set their own password instead of seeing
 * 403 PASSWORD_CHANGE_REQUIRED banners.
 */
export function MustChangePasswordGate({
  onSignedOut,
}: {
  onSignedOut: () => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const { user, businessDate, setAuthenticatedSession, notify } = useAppContext();

  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPasswords, setShowPasswords] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 10) {
      setError("New password must be at least 10 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("Choose a different password from your temporary password.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{
        status: string;
        user: UserDTO;
        csrf_token: string;
      }>("/auth/change-password", {
        method: "POST",
        body: {
          current_password: currentPassword,
          new_password: newPassword,
        },
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setAuthenticatedSession({
        user: res.user,
        csrf_token: res.csrf_token,
        business_date: businessDate ?? getTodayIst(),
      });
      await queryClient.invalidateQueries();
      notify("Password updated. Welcome to Finance Ledger.");
    } catch (err) {
      setError(getUserFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--color-bg-canvas)] px-4 py-10">
      <div className="w-full max-w-[420px] rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-6 shadow-sm">
        <div className="mb-5 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--color-action-primary)]">
            First-Time Security Step
          </p>
          <h1 className="text-xl font-semibold text-[var(--color-text-primary)]">
            Set Your New Password
          </h1>
          <p className="text-sm text-[var(--color-text-secondary)]">
            Signed in as{" "}
            <span className="font-medium text-[var(--color-text-primary)]">
              {user?.display_name ?? user?.username}
            </span>
            . Replace your temporary password before opening the ledger.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? <ErrorBanner message={error} /> : null}

          <div>
            <label
              htmlFor="mcp-curr"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Temporary / Current Password
            </label>
            <input
              id="mcp-curr"
              type={showPasswords ? "text" : "password"}
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="h-11 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-white px-3 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="mcp-new"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              New Password (min 10 characters)
            </label>
            <input
              id="mcp-new"
              type={showPasswords ? "text" : "password"}
              autoComplete="new-password"
              minLength={10}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="h-11 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-white px-3 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="mcp-confirm"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Confirm New Password
            </label>
            <input
              id="mcp-confirm"
              type={showPasswords ? "text" : "password"}
              autoComplete="new-password"
              minLength={10}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="h-11 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-white px-3 text-sm"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-[var(--color-text-secondary)]">
            <input
              type="checkbox"
              checked={showPasswords}
              onChange={(e) => setShowPasswords(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--color-border-control)]"
            />
            Show passwords
          </label>

          <Button
            type="submit"
            variant="primary"
            className="h-11 w-full justify-center"
            disabled={submitting}
          >
            {submitting ? "Updating Password..." : "Save Password & Open Ledger"}
          </Button>

          <Button
            type="button"
            variant="secondary"
            className="w-full justify-center"
            onClick={() => void onSignedOut()}
            disabled={submitting}
          >
            Log Out
          </Button>
        </form>
      </div>
    </div>
  );
}
