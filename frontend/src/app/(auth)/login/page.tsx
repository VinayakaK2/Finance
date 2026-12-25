"use client";

import {
  CheckCircle2,
  Eye,
  EyeOff,
  Languages,
  Lock,
  ShieldCheck,
  Sparkles,
  User,
} from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { apiRequest, getUserFriendlyErrorMessage } from "@/lib/api-client";
import type { AuthSessionResponse } from "@/lib/api-types";
import { useAppContext } from "@/components/providers/AppProviders";
import { Button } from "@/components/ui/Button";
import { BrandLoader, ErrorBanner } from "@/components/ui/FeedbackStates";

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
    return <BrandLoader label="Preparing sign-in…" />;
  }

  return (
    <main className="grid min-h-dvh grid-cols-1 overflow-x-clip bg-[var(--color-bg-canvas)] lg:grid-cols-[1.08fr_1fr]">
      {/* Left Brand Editorial Panel (Desktop) */}
      <section className="auth-brand-panel relative hidden flex-col justify-between overflow-hidden p-12 text-white lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-blue-500/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-emerald-500/20 blur-3xl"
        />

        <div className="relative z-10 flex items-center gap-3.5 animate-fade-up">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 to-emerald-500 text-white shadow-[0_10px_28px_-8px_rgb(37_99_235/0.75)]">
            <span className="text-xl font-bold leading-none">₹</span>
          </div>
          <div>
            <p className="text-lg font-semibold tracking-tight text-white">
              Finance Ledger
            </p>
            <p className="text-xs font-medium text-slate-300">
              Daily Collection & Loan Management
            </p>
          </div>
        </div>

        <div className="relative z-10 max-w-lg space-y-6 animate-fade-up stagger-1">
          <h2 className="text-4xl font-semibold leading-[1.15] tracking-tight text-white">
            Every rupee tracked with complete clarity.
          </h2>
          <p className="text-base leading-relaxed text-slate-300">
            Replace nightly paper entries with fast row-based collections, exact
            decimal balances, offline Kannada name typing, and transparent loan
            reconciliation.
          </p>

          <ul className="space-y-3 pt-2 text-sm text-slate-200">
            <li className="flex items-center gap-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-emerald-400">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>
                Independent daily saves — one failure never wipes your other entries
              </span>
            </li>
            <li className="flex items-center gap-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-blue-400">
                <Languages className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>
                Type English letters for instant Kannada names ({" "}
                <span className="kn-text font-medium text-white" lang="kn">
                  ರಮೇಶ್ ಅಂಗಡಿ
                </span>{" "}
                )
              </span>
            </li>
            <li className="flex items-center gap-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-indigo-300">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>
                Tamper-proof audit trail & zero fake completion entries
              </span>
            </li>
          </ul>
        </div>

        <div className="relative z-10 flex items-center gap-6 border-t border-white/10 pt-5 text-xs text-slate-400 animate-fade-up stagger-2">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            IST Business Clock (UTC+5:30)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
            Encrypted Session Auth
          </span>
        </div>
      </section>

      {/* Right Elevated Form Panel */}
      <section className="flex min-w-0 flex-col items-center justify-center px-4 py-10 sm:px-10">
        <div className="w-full max-w-[400px] animate-pop-in">
          {/* Mobile Brand Header */}
          <div className="mb-7 flex items-center justify-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563eb] to-[#059669] text-white shadow-md">
              <span className="text-lg font-bold leading-none">₹</span>
            </div>
            <div>
              <p className="text-base font-semibold tracking-tight text-[var(--color-text-primary)]">
                Finance Ledger
              </p>
              <p className="text-xs text-[var(--color-text-muted)]">
                Daily Collection & Loan Management
              </p>
            </div>
          </div>

          <div className="surface-card rounded-2xl p-7 sm:p-8">
            <div className="mb-6">
              <h1 className="text-2xl font-semibold tracking-tight text-[var(--color-text-primary)]">
                Welcome back
              </h1>
              <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
                Sign in to manage daily records and active loans.
              </p>
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {error ? <ErrorBanner message={error} /> : null}

              <div>
                <label
                  htmlFor="login-username"
                  className="mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]"
                >
                  Email / Username
                  <span className="ml-0.5 text-[var(--color-err-text)]" aria-hidden="true">
                    *
                  </span>
                </label>
                <div className="relative">
                  <User
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-disabled)]"
                    aria-hidden="true"
                  />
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
                    placeholder="owner"
                    className="touch-input h-11 w-full rounded-[var(--radius-md)] border border-[#cbd5e1] bg-[#fbfcfe] pl-10 pr-3 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-disabled)] transition-all hover:border-[#94a3b8] focus:border-[var(--color-accent-blue)] focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-500/12"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]"
                >
                  Password
                  <span className="ml-0.5 text-[var(--color-err-text)]" aria-hidden="true">
                    *
                  </span>
                </label>
                <div className="relative flex items-stretch overflow-hidden rounded-[var(--radius-md)] border border-[#cbd5e1] bg-[#fbfcfe] transition-all hover:border-[#94a3b8] focus-within:border-[var(--color-accent-blue)] focus-within:bg-white focus-within:ring-4 focus-within:ring-blue-500/12">
                  <Lock
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-disabled)]"
                    aria-hidden="true"
                  />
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
                    placeholder="Enter your password"
                    className="touch-input h-11 w-0 min-w-0 flex-1 bg-transparent pl-10 pr-2 text-sm text-[var(--color-text-primary)] focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="flex shrink-0 items-center gap-1.5 border-l border-[var(--color-border-subtle)] px-3 text-xs font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] cursor-pointer"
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
                className="mt-2 w-full"
                loading={submitting}
                loadingText="Signing in…"
              >
                Sign In
              </Button>
            </form>

            <div className="mt-6 flex items-center justify-center gap-1.5 border-t border-[var(--color-border-subtle)] pt-4 text-xs text-[var(--color-text-muted)]">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span>Private business workspace · IST (UTC+5:30)</span>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
