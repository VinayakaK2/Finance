"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { apiRequest, getUserFriendlyErrorMessage } from "@/lib/api-client";
import { getTodayIst } from "@/lib/format-date";
import type {
  AuthSessionResponse,
  BusinessSettingsDTO,
  KannadaInputMode,
  UserDTO,
  UserRole,
} from "@/lib/api-types";
import { useAppContext } from "@/components/providers/AppProviders";
import { PhoneticTransliterationInput } from "@/components/kannada/PhoneticTransliterationInput";
import { LedgerTableShell } from "@/components/data-table/DataTable";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/FeedbackStates";

export default function SettingsPage() {
  const { user, businessDate, logout, notify, setAuthenticatedSession } = useAppContext();
  const queryClient = useQueryClient();
  const router = useRouter();
  const isOwner = user?.role === "OWNER";

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiRequest<BusinessSettingsDTO>("/settings"),
  });

  const usersQuery = useQuery({
    queryKey: ["auth-users"],
    queryFn: () => apiRequest<{ items: UserDTO[] }>("/auth/users"),
    enabled: isOwner,
  });

  const [pwOpen, setPwOpen] = React.useState(false);
  const [addUserOpen, setAddUserOpen] = React.useState(false);
  const [userError, setUserError] = React.useState<string | null>(null);

  const toggleUserActive = async (target: UserDTO) => {
    setUserError(null);
    try {
      await apiRequest<UserDTO>(`/auth/users/${target.id}`, {
        method: "PATCH",
        body: { is_active: !target.is_active },
      });
      await queryClient.invalidateQueries({ queryKey: ["auth-users"] });
      notify(
        `${target.display_name} ${target.is_active ? "deactivated" : "reactivated"}.`
      );
    } catch (err) {
      setUserError(getUserFriendlyErrorMessage(err));
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#1d4ed8]">
          Configuration
        </p>
        <h1
          id="main-heading"
          tabIndex={-1}
          className="text-[26px] font-semibold tracking-tight text-[var(--color-text-primary)]"
        >
          Settings
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Business defaults, Kannada input preference, account security, and backup exports.
        </p>
      </div>

      {settingsQuery.isError ? (
        <ErrorBanner
          message={getUserFriendlyErrorMessage(settingsQuery.error)}
          onRetry={() => void settingsQuery.refetch()}
        />
      ) : settingsQuery.data ? (
        <BusinessSettingsForm
          key={`${settingsQuery.data.version}-${settingsQuery.data.updated_at}`}
          settings={settingsQuery.data}
          isOwner={isOwner}
          onSaved={async () => {
            await queryClient.invalidateQueries({ queryKey: ["settings"] });
            notify("Business settings saved. Changes apply to new loans only.");
          }}
        />
      ) : (
        <div className="surface-card p-6 space-y-3">
          <div className="skeleton-bar h-5 w-40" />
          <div className="skeleton-bar h-10 w-full" />
          <div className="skeleton-bar h-10 w-2/3" />
        </div>
      )}

      {/* User Profile & Session */}
      <section className="surface-card p-6 space-y-3.5">
        <h2 className="text-base font-semibold text-[var(--color-text-primary)]">
          User Profile &amp; Session
        </h2>
        <p className="text-sm text-[var(--color-text-secondary)]">
          Signed in as{" "}
          <strong className="text-[var(--color-text-primary)]">
            {user?.display_name}
          </strong>{" "}
          ({user?.username}
          {user?.email ? ` · ${user.email}` : ""}) · Role:{" "}
          <strong>{user?.role === "OWNER" ? "Owner" : "Operator"}</strong>
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="secondary" onClick={() => setPwOpen(true)}>
            Change Password
          </Button>
          <Button
            variant="ghost"
            onClick={async () => {
              await logout();
              router.replace("/login");
            }}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Log Out
          </Button>
        </div>
      </section>

      {/* Owner-Only User Management */}
      {isOwner ? (
        <section className="surface-card p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[var(--color-text-primary)]">
                User Management (Owner Only)
              </h2>
              <p className="text-xs text-[var(--color-text-muted)]">
                Provision Operator accounts so every collection and correction records who entered it.
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setAddUserOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Operator
            </Button>
          </div>

          {userError ? <ErrorBanner message={userError} /> : null}
          {usersQuery.isError ? (
            <ErrorBanner message={getUserFriendlyErrorMessage(usersQuery.error)} />
          ) : usersQuery.data ? (
            <LedgerTableShell
              caption="User accounts"
              tableClassName="table-fixed-cols"
              colgroup={
                <colgroup>
                  <col style={{ width: "22%" }} />
                  <col style={{ width: "32%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "15%" }} />
                  <col style={{ width: "15%" }} />
                </colgroup>
              }
            >
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Username / Email</th>
                  <th scope="col" className="align-center">Role</th>
                  <th scope="col" className="align-center">Status</th>
                  <th scope="col" className="align-center">Action</th>
                </tr>
              </thead>
              <tbody>
                {usersQuery.data.items.map((u) => (
                  <tr key={u.id}>
                    <td className="font-medium">{u.display_name}</td>
                    <td className="text-xs text-[var(--color-text-secondary)]">
                      {u.username}
                      {u.email ? ` · ${u.email}` : ""}
                    </td>
                    <td className="align-center">
                      <Badge tone={u.role === "OWNER" ? "done" : "neutral"}>
                        {u.role === "OWNER" ? "Owner" : "Operator"}
                      </Badge>
                    </td>
                    <td className="align-center">
                      <Badge tone={u.is_active ? "ok" : "err"}>
                        {u.is_active ? "Active" : "Inactive"}
                      </Badge>
                    </td>
                    <td className="align-center">
                      {u.id !== user?.id ? (
                        <button
                          type="button"
                          onClick={() => void toggleUserActive(u)}
                          className="text-xs font-medium text-[var(--color-accent-blue)] hover:underline cursor-pointer"
                        >
                          {u.is_active ? "Deactivate" : "Reactivate"}
                        </button>
                      ) : (
                        <span className="text-xs text-[var(--color-text-disabled)]">You</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </LedgerTableShell>
          ) : null}
        </section>
      ) : null}

      {/* Backup & Export Info */}
      <section className="surface-card p-6 space-y-2.5">
        <h2 className="text-base font-semibold text-[var(--color-text-primary)]">
          Backup &amp; Export Information
        </h2>
        <p className="text-sm text-[var(--color-text-secondary)]">
          Server-side PostgreSQL backups protect ledger integrity. You can also download
          UTF-8 Excel-safe CSV snapshots anytime from Reports.
        </p>
        <div className="pt-1">
          <Link
            href="/reports"
            className="text-sm font-medium text-[var(--color-accent-blue)] hover:underline"
          >
            Go to Reports for CSV exports →
          </Link>
        </div>
      </section>

      <ChangePasswordDialog
        open={pwOpen}
        existingBusinessDate={businessDate ?? getTodayIst()}
        onClose={() => setPwOpen(false)}
        onSuccess={(session) => {
          setAuthenticatedSession(session);
          setPwOpen(false);
          notify("Password changed successfully.");
        }}
      />

      <AddUserDialog
        open={addUserOpen}
        onClose={() => setAddUserOpen(false)}
        onCreated={async () => {
          setAddUserOpen(false);
          await queryClient.invalidateQueries({ queryKey: ["auth-users"] });
          notify("New user account created.");
        }}
      />
    </div>
  );
}

function ChangePasswordDialog({
  open,
  existingBusinessDate,
  onClose,
  onSuccess,
}: {
  open: boolean;
  existingBusinessDate: string;
  onClose: () => void;
  onSuccess: (session: AuthSessionResponse) => void;
}) {
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 10) {
      setError("New password must be at least 10 characters.");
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
        body: { current_password: currentPassword, new_password: newPassword },
      });
      setCurrentPassword("");
      setNewPassword("");
      onSuccess({
        user: res.user,
        csrf_token: res.csrf_token,
        business_date: existingBusinessDate,
      });
    } catch (err) {
      setError(getUserFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Change Password" size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? <ErrorBanner message={error} /> : null}
        <div>
          <label htmlFor="cp-curr" className="mb-1 block text-sm font-medium">
            Current Password
          </label>
          <input
            id="cp-curr"
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="cp-new" className="mb-1 block text-sm font-medium">
            New Password (min 10 chars)
          </label>
          <input
            id="cp-new"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] px-3 text-sm"
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={submitting}>
            Update Password
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function AddUserDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [username, setUsername] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [role, setRole] = React.useState<UserRole>("OPERATOR");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest<UserDTO>("/auth/users", {
        method: "POST",
        body: {
          username: username.trim(),
          display_name: displayName.trim(),
          email: email.trim() || null,
          password,
          role,
          preferred_language: "kn",
          must_change_password: true,
        },
      });
      setUsername("");
      setDisplayName("");
      setEmail("");
      setPassword("");
      await onCreated();
    } catch (err) {
      setError(getUserFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Add Operator / User" size="sm">
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error ? <ErrorBanner message={error} /> : null}
        <div>
          <label htmlFor="au-name" className="mb-1 block text-sm font-medium">
            Display Name *
          </label>
          <input
            id="au-name"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="e.g. Son"
            className="h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="au-user" className="mb-1 block text-sm font-medium">
            Username *
          </label>
          <input
            id="au-user"
            type="text"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="e.g. operator1"
            className="h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="au-email" className="mb-1 block text-sm font-medium">
            Email (Optional)
          </label>
          <input
            id="au-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="au-role" className="mb-1 block text-sm font-medium">
            Role
          </label>
          <select
            id="au-role"
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] px-3 text-sm"
          >
            <option value="OPERATOR">Operator</option>
            <option value="OWNER">Owner</option>
          </select>
        </div>
        <div>
          <label htmlFor="au-pass" className="mb-1 block text-sm font-medium">
            Temporary Password (min 10 chars) *
          </label>
          <input
            id="au-pass"
            type="password"
            required
            minLength={10}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] px-3 text-sm"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={submitting}>
            Create User
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function BusinessSettingsForm({
  settings,
  isOwner,
  onSaved,
}: {
  settings: BusinessSettingsDTO;
  isOwner: boolean;
  onSaved: () => Promise<void>;
}) {
  const [businessName, setBusinessName] = React.useState(settings.business_name);
  const [deductionPct, setDeductionPct] = React.useState(
    settings.default_deduction_pct.replace(/\.00$/, "")
  );
  const [dailyPct, setDailyPct] = React.useState(
    settings.default_daily_pct.replace(/\.00$/, "")
  );
  const [kannadaMode, setKannadaMode] = React.useState<KannadaInputMode>(
    settings.default_kannada_input_mode
  );
  const [allowReopen, setAllowReopen] = React.useState(
    settings.allow_reopen_completed_loan
  );
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setSaving(true);
    setSaveError(null);
    try {
      await apiRequest<BusinessSettingsDTO>("/settings", {
        method: "PATCH",
        body: {
          expected_version: settings.version,
          business_name: businessName.trim(),
          default_deduction_pct: deductionPct.trim(),
          default_daily_pct: dailyPct.trim(),
          default_kannada_input_mode: kannadaMode,
          allow_reopen_completed_loan: allowReopen,
        },
      });
      await onSaved();
    } catch (err) {
      setSaveError(getUserFriendlyErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSaveSettings}
      className="surface-card space-y-5 p-6"
    >
      {saveError ? <ErrorBanner message={saveError} /> : null}

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[var(--color-text-primary)]">
          Business Profile
        </h2>
        <PhoneticTransliterationInput
          id="set-biz-name"
          label="Business Name"
          value={businessName}
          onChange={setBusinessName}
          disabled={!isOwner}
          defaultMode={kannadaMode === "NATIVE" ? "EN" : "KN"}
        />
        <div>
          <p className="text-xs font-medium text-[var(--color-text-secondary)]">
            Timezone (fixed)
          </p>
          <p className="num mt-0.5 text-sm text-[var(--color-text-primary)]">
            Asia/Kolkata (IST, UTC+5:30)
          </p>
        </div>
      </section>

      <section className="space-y-3 border-t border-[var(--color-border-subtle)] pt-4">
        <div>
          <h2 className="text-base font-semibold text-[var(--color-text-primary)]">
            Default Loan Rules
          </h2>
          <p className="text-xs text-[var(--color-text-muted)]">
            Applies to NEW loans only — never alters existing loans.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="set-ded-pct"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Default Upfront Deduction (%)
            </label>
            <input
              id="set-ded-pct"
              type="text"
              inputMode="decimal"
              disabled={!isOwner}
              value={deductionPct}
              onChange={(e) => setDeductionPct(e.target.value)}
              className="num h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 text-sm disabled:bg-[var(--color-bg-subtle)]"
            />
          </div>
          <div>
            <label
              htmlFor="set-daily-pct"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Default Daily Collection Rule (%)
            </label>
            <input
              id="set-daily-pct"
              type="text"
              inputMode="decimal"
              disabled={!isOwner}
              value={dailyPct}
              onChange={(e) => setDailyPct(e.target.value)}
              className="num h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 text-sm disabled:bg-[var(--color-bg-subtle)]"
            />
          </div>
        </div>
      </section>

      <section className="space-y-3 border-t border-[var(--color-border-subtle)] pt-4">
        <h2 className="text-base font-semibold text-[var(--color-text-primary)]">
          Input &amp; Policy Preferences
        </h2>
        <div
          className="flex flex-wrap gap-4"
          role="radiogroup"
          aria-label="Default Kannada input mode"
        >
          {(["PHONETIC", "NATIVE"] as const).map((m) => (
            <label key={m} className="inline-flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="radio"
                name="kn_mode"
                disabled={!isOwner}
                checked={kannadaMode === m}
                onChange={() => setKannadaMode(m)}
                className="h-4 w-4 accent-[var(--color-action-primary)]"
              />
              {m === "PHONETIC"
                ? "Phonetic Assist On (KN)"
                : "OS Native Keyboard / English"}
            </label>
          ))}
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-[var(--color-text-primary)]">
          <input
            type="checkbox"
            disabled={!isOwner}
            checked={allowReopen}
            onChange={(e) => setAllowReopen(e.target.checked)}
            className="h-4 w-4 accent-[var(--color-action-primary)]"
          />
          Allow Owner to reopen completed loans (audited reversal)
        </label>
      </section>

      {isOwner ? (
        <div className="flex justify-end border-t border-[var(--color-border-subtle)] pt-3">
          <Button
            type="submit"
            variant="primary"
            loading={saving}
            loadingText="Saving…"
          >
            Save Settings
          </Button>
        </div>
      ) : (
        <p className="text-xs text-[var(--color-text-muted)]">
          Only the Owner account can update business defaults and user accounts.
        </p>
      )}
    </form>
  );
}
