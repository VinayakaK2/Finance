"use client";

import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { apiRequest, getUserFriendlyErrorMessage } from "@/lib/api-client";
import type { AuthSessionResponse } from "@/lib/api-types";
import { useAppContext } from "@/components/providers/AppProviders";
import { Button } from "@/components/ui/Button";
import { ErrorBanner } from "@/components/ui/FeedbackStates";

export default function LoginPage() {
  const router = useRouter();
  const { user, isLoadingAuth, setAuthenticatedSession } = useAppContext();

  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const usernameRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!isLoadingAuth && user) {
      router.replace("/dashboard");
    }
  }, [isLoadingAuth, user, router]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!username.trim()) {
      setError("Enter your email or username.");
      usernameRef.current?.focus();
      return;
    }
    if (!password) {
      setError("Enter your password.");
      passwordRef.current?.focus();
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
      setAuthenticatedSession(session);
      router.replace("/dashboard");
    } catch (err) {
      setError(getUserFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoadingAuth) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[var(--color-bg-canvas)] p-4">
        <div className="w-full max-w-sm rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-8">
          <div className="skeleton-bar mx-auto h-6 w-36" />
          <div className="skeleton-bar mx-auto mt-2 h-4 w-48" />
          <div className="skeleton-bar mt-6 h-10 w-full" />
          <div className="skeleton-bar mt-4 h-10 w-full" />
          <div className="skeleton-bar mt-6 h-10 w-full" />
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--color-bg-canvas)] px-4 py-8">
      <section className="w-full max-w-sm rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-6 sm:p-8">
        <div className="mb-6 text-center">
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--color-text-primary)]">
            Finance Ledger
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Sign in to manage daily records
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {error ? <ErrorBanner message={error} /> : null}

          <div>
            <label
              htmlFor="login-username"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Email / Username
              <span className="ml-0.5 text-[var(--color-err-text)]" aria-hidden="true">
                *
              </span>
            </label>
            <input
              ref={usernameRef}
              id="login-username"
              name="username"
              type="text"
              autoComplete="username"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              autoFocus
              aria-invalid={error && !username.trim() ? "true" : "false"}
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (error) setError(null);
              }}
              placeholder="owner@example.com"
              className="touch-input h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-disabled)]"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Password
              <span className="ml-0.5 text-[var(--color-err-text)]" aria-hidden="true">
                *
              </span>
            </label>
            <div className="flex items-stretch overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] focus-within:border-[var(--color-accent-blue)] focus-within:ring-2 focus-within:ring-[var(--color-accent-blue)]/20">
              <input
                ref={passwordRef}
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                aria-invalid={error && !password ? "true" : "false"}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                className="touch-input h-10 min-w-0 flex-1 bg-transparent px-3 text-sm text-[var(--color-text-primary)] focus:outline-none"
              />
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="flex items-center gap-1 border-l border-[var(--color-border-subtle)] px-3 text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
              >
                {showPassword ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Hide</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Show</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            loading={submitting}
            loadingText="Signing in…"
          >
            Sign In
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-[var(--color-text-muted)]">
          Business date timezone: IST (UTC+5:30)
        </p>
      </section>
    </main>
  );
}
