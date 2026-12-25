"use client";

import * as React from "react";
import { apiRequest, getUserFriendlyErrorMessage } from "@/lib/api-client";
import type { AuthSessionResponse } from "@/lib/api-types";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/FeedbackStates";

/**
 * In-place re-authentication dialog shown when a 401 SESSION_EXPIRED arrives.
 * Keeps underlying page component (including unsaved Daily Collection row edits)
 * mounted in React memory until the operator signs back in or explicitly logs out.
 */
export function SessionExpiredDialog({
  open,
  defaultUsername,
  onReauthenticated,
  onSignOut,
}: {
  open: boolean;
  defaultUsername: string;
  onReauthenticated: (session: AuthSessionResponse) => void;
  onSignOut: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={() => {}}
      preventDismiss
      onAttemptClose={() => {}}
      size="sm"
      title="Session expired"
      description="Sign in again to continue. Unsaved edits on this screen are preserved safely in memory."
    >
      <SessionExpiredForm
        key={defaultUsername}
        defaultUsername={defaultUsername}
        onReauthenticated={onReauthenticated}
        onSignOut={onSignOut}
      />
    </Dialog>
  );
}

function SessionExpiredForm({
  defaultUsername,
  onReauthenticated,
  onSignOut,
}: {
  defaultUsername: string;
  onReauthenticated: (session: AuthSessionResponse) => void;
  onSignOut: () => void;
}) {
  const [username, setUsername] = React.useState(defaultUsername);
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("Enter your username/email and password.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const session = await apiRequest<AuthSessionResponse>("/auth/login", {
        method: "POST",
        body: { username: username.trim(), password },
        suppressSessionExpiredEvent: true,
      });
      setPassword("");
      onReauthenticated(session);
    } catch (err) {
      setError(getUserFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? <ErrorBanner message={error} /> : null}
      <div>
        <label
          htmlFor="reauth-username"
          className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
        >
          Email / Username
        </label>
        <input
          id="reauth-username"
          type="text"
          autoComplete="username"
          autoCorrect="off"
          autoCapitalize="none"
          required
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            if (error) setError(null);
          }}
          className="touch-input h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 text-sm text-[var(--color-text-primary)]"
        />
      </div>
      <div>
        <label
          htmlFor="reauth-password"
          className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
        >
          Password
        </label>
        <input
          id="reauth-password"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (error) setError(null);
          }}
          className="touch-input h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 text-sm text-[var(--color-text-primary)]"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <Button variant="ghost" size="sm" onClick={onSignOut}>
          Log Out (Discard Drafts)
        </Button>
        <Button type="submit" variant="primary" loading={submitting} loadingText="Signing in…">
          Sign In &amp; Continue
        </Button>
      </div>
    </form>
  );
}
