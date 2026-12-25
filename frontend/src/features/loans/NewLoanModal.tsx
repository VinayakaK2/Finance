"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Search, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import {
  apiRequest,
  createIdempotencyKey,
  getUserFriendlyErrorMessage,
} from "@/lib/api-client";
import type {
  CreateLoanRequest,
  LoanDetailDTO,
  PersonSummaryDTO,
} from "@/lib/api-types";
import { getTodayIst, isValidIsoDate } from "@/lib/format-date";
import {
  computeLoanPreview,
  formatInr,
  paiseToPlainRupeeInput,
  paiseToWireString,
  parsePercentToBps,
  parsePositiveRupeeInput,
} from "@/lib/format-inr";
import { normalizeNfc } from "@/lib/kannada-transliterate";
import { useAppContext } from "@/components/providers/AppProviders";
import { PhoneticTransliterationInput } from "@/components/kannada/PhoneticTransliterationInput";
import { MoneyInput } from "@/components/money/MoneyInput";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner, WarningBanner } from "@/components/ui/FeedbackStates";
import { KannadaName } from "@/components/layout/KannadaName";

export interface NewLoanFormProps {
  preselectedPerson?: {
    id: number;
    name_kn: string;
    extra_name: string | null;
  } | null;
  onSuccess?: (loan: LoanDetailDTO) => void;
  onCancel?: () => void;
  inDialog?: boolean;
}

export function NewLoanForm({
  preselectedPerson = null,
  onSuccess,
  onCancel,
  inDialog = false,
}: NewLoanFormProps) {
  const { settings, businessDate, notify } = useAppContext();
  const queryClient = useQueryClient();
  const router = useRouter();

  const todayIst = businessDate ?? getTodayIst();
  const defaultDeductionPct = settings?.default_deduction_pct
    ? settings.default_deduction_pct.replace(/\.00$/, "")
    : "10";
  const defaultDailyPct = settings?.default_daily_pct ?? "1.00";
  const defaultKnMode =
    settings?.default_kannada_input_mode === "NATIVE" ? "EN" : "KN";

  const [borrowerMode, setBorrowerMode] = React.useState<"NEW" | "EXISTING">(
    preselectedPerson ? "EXISTING" : "NEW"
  );
  const [selectedPerson, setSelectedPerson] = React.useState<{
    id: number;
    name_kn: string;
    extra_name: string | null;
  } | null>(preselectedPerson);

  const [newNameKn, setNewNameKn] = React.useState("");
  const [newExtraName, setNewExtraName] = React.useState("");
  const [aliasTokens, setAliasTokens] = React.useState<string[]>([]);
  const [ackDuplicate, setAckDuplicate] = React.useState(false);

  const [personSearch, setPersonSearch] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");

  const [loanDateOverride, setLoanDateOverride] = React.useState<string | null>(null);
  const loanDate = loanDateOverride ?? todayIst;
  const [loanAmountRaw, setLoanAmountRaw] = React.useState("");
  const [deductionMode, setDeductionMode] = React.useState<"PERCENT" | "AMOUNT">(
    "PERCENT"
  );
  const [deductionValueOverride, setDeductionValueOverride] = React.useState<string | null>(null);
  const deductionValueRaw =
    deductionValueOverride ?? (deductionMode === "PERCENT" ? defaultDeductionPct : "0");
  const [dailyAmountOverride, setDailyAmountOverride] = React.useState<string | null>(null);
  const [notes, setNotes] = React.useState("");

  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const idempotencyKeyRef = React.useRef<string>(createIdempotencyKey("loan"));

  React.useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(personSearch.trim()), 200);
    return () => clearTimeout(timer);
  }, [personSearch]);

  // Existing borrower lookup query
  const personSearchQuery = useQuery({
    queryKey: ["persons-search", debouncedSearch],
    queryFn: () =>
      apiRequest<{ items: PersonSummaryDTO[] }>("/persons/search", {
        query: { q: debouncedSearch, limit: 15 },
      }),
    enabled: borrowerMode === "EXISTING" && !selectedPerson,
  });

  // Soft duplicate warning check while adding a new borrower
  const normalizedNewName = normalizeNfc(newNameKn);
  const [debouncedDupName, setDebouncedDupName] = React.useState("");
  React.useEffect(() => {
    const timer = setTimeout(() => setDebouncedDupName(normalizedNewName), 300);
    return () => clearTimeout(timer);
  }, [normalizedNewName]);

  const duplicateCheckQuery = useQuery({
    queryKey: ["persons-dup-check", debouncedDupName],
    queryFn: () =>
      apiRequest<{ items: PersonSummaryDTO[] }>("/persons/search", {
        query: { q: debouncedDupName, limit: 5 },
      }),
    enabled: borrowerMode === "NEW" && debouncedDupName.length >= 2,
  });

  const exactDuplicates = React.useMemo(() => {
    if (!duplicateCheckQuery.data?.items || !debouncedDupName) return [];
    const target = debouncedDupName.toLowerCase();
    return duplicateCheckQuery.data.items.filter(
      (p) => normalizeNfc(p.name_kn).toLowerCase() === target
    );
  }, [duplicateCheckQuery.data, debouncedDupName]);

  // Live non-authoritative preview (exact BigInt paise arithmetic — zero JS floats!)
  const preview = React.useMemo(
    () =>
      computeLoanPreview({
        loanAmountRaw,
        deductionMode,
        deductionValueRaw,
        dailyRulePctRaw: defaultDailyPct,
      }),
    [loanAmountRaw, deductionMode, deductionValueRaw, defaultDailyPct]
  );

  // Derive suggested daily amount during render unless user manually edited it
  const suggestedDailyRaw = React.useMemo(() => {
    if (!preview || preview.suggestedDailyPaise <= 0n) return "";
    return paiseToPlainRupeeInput(preview.suggestedDailyPaise);
  }, [preview]);

  const dailyAmountRaw = dailyAmountOverride ?? suggestedDailyRaw;

  const captureAlias = React.useCallback((word: string) => {
    const clean = word.trim().toLowerCase();
    if (!clean) return;
    setAliasTokens((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
  }, []);

  const clearFieldError = (field: string) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};

    if (borrowerMode === "NEW") {
      if (!normalizeNfc(newNameKn)) {
        errs.newNameKn = "Enter the borrower name in Kannada.";
      } else if (exactDuplicates.length > 0 && !ackDuplicate) {
        errs.newNameKn =
          "This borrower name already exists. Select the existing borrower or check 'Create as a different person'.";
      }
    } else if (!selectedPerson) {
      errs.selectedPerson = "Select an existing borrower or switch to New Borrower.";
    }

    if (!isValidIsoDate(loanDate)) {
      errs.loanDate = "Enter a valid loan date.";
    } else if (loanDate > todayIst) {
      errs.loanDate = "Loan date cannot be in the future.";
    }

    const loanPaise = parsePositiveRupeeInput(loanAmountRaw);
    if (loanPaise === null || loanPaise <= 0n) {
      errs.loanAmount = "Loan amount must be greater than ₹0.";
    }

    if (deductionMode === "PERCENT") {
      const bps = parsePercentToBps(deductionValueRaw);
      if (bps === null || bps < 0n || bps >= 10000n) {
        errs.deduction = "Deduction % must be between 0% and 99.99%.";
      }
    } else {
      const dedPaise = parsePositiveRupeeInput(deductionValueRaw);
      if (dedPaise === null || dedPaise < 0n) {
        errs.deduction = "Deduction amount cannot be negative.";
      } else if (loanPaise !== null && dedPaise >= loanPaise) {
        errs.deduction = "Deduction amount must be less than the loan amount.";
      }
    }

    const dailyPaise = parsePositiveRupeeInput(dailyAmountRaw);
    if (dailyPaise === null || dailyPaise <= 0n) {
      errs.dailyAmount = "Default daily amount must be greater than ₹0.";
    } else if (loanPaise !== null && dailyPaise > loanPaise) {
      errs.dailyAmount = "Default daily amount cannot exceed the loan amount.";
    }

    setFieldErrors(errs);
    setFormError(null);
    if (Object.keys(errs).length > 0) {
      const firstIdMap: Record<string, string> = {
        newNameKn: "nl-name-kn",
        selectedPerson: "nl-person-search",
        loanDate: "nl-loan-date",
        loanAmount: "nl-loan-amount",
        deduction: "nl-deduction",
        dailyAmount: "nl-daily-amount",
      };
      const firstKey = Object.keys(errs)[0];
      const target = document.getElementById(firstIdMap[firstKey] ?? "");
      target?.focus();
      return;
    }

    const payload: CreateLoanRequest = {
      loan_date: loanDate,
      loan_amount: paiseToWireString(loanPaise!),
      default_daily_amount: paiseToWireString(dailyPaise!),
      expected_duration_days: null,
      notes: notes.trim() ? notes.trim() : null,
    };

    if (borrowerMode === "EXISTING" && selectedPerson) {
      payload.person_id = selectedPerson.id;
    } else {
      payload.new_person = {
        name_kn: normalizeNfc(newNameKn),
        extra_name: normalizeNfc(newExtraName) || null,
        search_alias: aliasTokens.length > 0 ? aliasTokens.join(" ") : null,
        notes: null,
      };
    }

    if (deductionMode === "PERCENT") {
      const bps = parsePercentToBps(deductionValueRaw) ?? 0n;
      payload.deduction_pct = paiseToWireString(bps);
    } else {
      const dedPaise = parsePositiveRupeeInput(deductionValueRaw) ?? 0n;
      payload.deduction_amount = paiseToWireString(dedPaise);
    }

    setSubmitting(true);
    try {
      const created = await apiRequest<LoanDetailDTO>("/loans", {
        method: "POST",
        body: payload,
        idempotencyKey: idempotencyKeyRef.current,
      });
      // Rotate idempotency key for next distinct creation
      idempotencyKeyRef.current = createIdempotencyKey("loan");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["loans"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["daily-collection"] }),
        queryClient.invalidateQueries({ queryKey: ["persons-search"] }),
        queryClient.invalidateQueries({ queryKey: ["ledger"] }),
      ]);
      notify(`Loan ${created.loan_code} created for ${created.person.name_kn}.`);
      if (onSuccess) {
        onSuccess(created);
      } else {
        router.push(`/loans/${created.id}`);
      }
    } catch (err) {
      setFormError(getUserFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      {formError ? <ErrorBanner message={formError} /> : null}

      {/* Borrower Selection */}
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-[var(--color-text-primary)]">
          Borrower
        </legend>

        {selectedPerson && preselectedPerson ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-done-border)] bg-[var(--color-done-bg)] px-3.5 py-2.5">
            <div className="text-sm">
              <span className="text-[var(--color-done-text)] font-medium">
                Adding repeat loan for:{" "}
              </span>
              <span lang="kn" className="kn-text font-semibold text-[var(--color-text-primary)]">
                {selectedPerson.name_kn}
              </span>
              {selectedPerson.extra_name ? (
                <span className="ml-1 text-xs text-[var(--color-text-secondary)]">
                  (<span lang="kn">{selectedPerson.extra_name}</span>)
                </span>
              ) : null}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSelectedPerson(null);
                setBorrowerMode("EXISTING");
              }}
            >
              Change
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-4" role="radiogroup" aria-label="Borrower type">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--color-text-primary)]">
              <input
                type="radio"
                name="borrower_mode"
                checked={borrowerMode === "NEW"}
                onChange={() => {
                  setBorrowerMode("NEW");
                  setSelectedPerson(null);
                  clearFieldError("selectedPerson");
                }}
                className="h-4 w-4 accent-[var(--color-action-primary)]"
              />
              New Borrower
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--color-text-primary)]">
              <input
                type="radio"
                name="borrower_mode"
                checked={borrowerMode === "EXISTING"}
                onChange={() => {
                  setBorrowerMode("EXISTING");
                  clearFieldError("newNameKn");
                }}
                className="h-4 w-4 accent-[var(--color-action-primary)]"
              />
              Existing Borrower
            </label>
          </div>
        )}

        {borrowerMode === "NEW" ? (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] p-3.5">
            <PhoneticTransliterationInput
              id="nl-name-kn"
              label="Borrower Name (Kannada)"
              value={newNameKn}
              onChange={(val) => {
                setNewNameKn(val);
                setAckDuplicate(false);
                clearFieldError("newNameKn");
              }}
              onAliasCapture={captureAlias}
              defaultMode={defaultKnMode}
              required
              autoFocus={inDialog && !preselectedPerson}
              placeholder="e.g. ramesh → ರಮೇಶ್"
              error={fieldErrors.newNameKn}
            />
            <PhoneticTransliterationInput
              id="nl-extra-name"
              label="Extra Name / Shop / Identification (Optional)"
              value={newExtraName}
              onChange={setNewExtraName}
              onAliasCapture={captureAlias}
              defaultMode={defaultKnMode}
              placeholder="e.g. angadi ramesh → ಅಂಗಡಿ ರಮೇಶ್"
              helperText="Helps tell apart two borrowers who share the same name."
            />

            {exactDuplicates.length > 0 ? (
              <WarningBanner>
                <div className="space-y-2">
                  <div className="flex items-start gap-2 font-medium">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      A borrower named{" "}
                      <span lang="kn" className="kn-text font-semibold">
                        {exactDuplicates[0].name_kn}
                      </span>{" "}
                      already exists ({exactDuplicates[0].active_loan_count} active loan
                      {exactDuplicates[0].active_loan_count === 1 ? "" : "s"}).
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pl-6">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        const existing = exactDuplicates[0];
                        setBorrowerMode("EXISTING");
                        setSelectedPerson({
                          id: existing.id,
                          name_kn: existing.name_kn,
                          extra_name: existing.extra_name,
                        });
                      }}
                    >
                      Use Existing{" "}
                      <span lang="kn" className="kn-text">
                        {exactDuplicates[0].name_kn}
                      </span>
                    </Button>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--color-text-primary)]">
                      <input
                        type="checkbox"
                        checked={ackDuplicate}
                        onChange={(e) => setAckDuplicate(e.target.checked)}
                        className="h-4 w-4 accent-[var(--color-action-primary)]"
                      />
                      Create as a different person
                    </label>
                  </div>
                </div>
              </WarningBanner>
            ) : null}
          </div>
        ) : !selectedPerson ? (
          <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] p-3.5">
            <label
              htmlFor="nl-person-search"
              className="block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Search Existing Borrower
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]"
                aria-hidden="true"
              />
              <input
                id="nl-person-search"
                type="search"
                value={personSearch}
                onChange={(e) => {
                  setPersonSearch(e.target.value);
                  clearFieldError("selectedPerson");
                }}
                placeholder="Search Kannada name, extra name, or English spelling…"
                className="touch-input h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] pl-9 pr-3 text-sm text-[var(--color-text-primary)]"
              />
            </div>
            {fieldErrors.selectedPerson ? (
              <p className="text-xs font-medium text-[var(--color-err-text)]">
                {fieldErrors.selectedPerson}
              </p>
            ) : null}
            <div className="max-h-48 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              {personSearchQuery.isLoading ? (
                <div className="p-3 text-xs text-[var(--color-text-muted)]">
                  Searching borrowers…
                </div>
              ) : personSearchQuery.data && personSearchQuery.data.items.length > 0 ? (
                <ul className="divide-y divide-[var(--color-border-subtle)]">
                  {personSearchQuery.data.items.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPerson({
                            id: p.id,
                            name_kn: p.name_kn,
                            extra_name: p.extra_name,
                          });
                          clearFieldError("selectedPerson");
                        }}
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-start hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                      >
                        <KannadaName
                          nameKn={p.name_kn}
                          extraName={p.extra_name}
                          subtitle={`${p.active_loan_count} active · ${p.total_loans} total`}
                        />
                        <span className="num text-xs text-[var(--color-text-muted)]">
                          Rem. {formatInr(p.active_outstanding)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs text-[var(--color-text-muted)]">
                  <span>No matching borrower found.</span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setBorrowerMode("NEW");
                      setNewNameKn(personSearch);
                      if (/^[A-Za-z\s]+$/.test(personSearch.trim())) {
                        captureAlias(personSearch.trim());
                      }
                    }}
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    Create as New Borrower
                  </Button>
                </div>
              )}
            </div>
          </div>
        ) : !preselectedPerson ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)] px-3.5 py-2.5">
            <KannadaName
              nameKn={selectedPerson.name_kn}
              extraName={selectedPerson.extra_name}
            />
            <Button variant="ghost" size="sm" onClick={() => setSelectedPerson(null)}>
              Change
            </Button>
          </div>
        ) : null}
      </fieldset>

      {/* Loan Terms */}
      <fieldset className="space-y-4 border-t border-[var(--color-border-subtle)] pt-4">
        <legend className="text-sm font-semibold text-[var(--color-text-primary)]">
          Loan Terms
        </legend>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="nl-loan-date"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Loan Date (IST)
              <span className="ml-0.5 text-[var(--color-err-text)]">*</span>
            </label>
            <input
              id="nl-loan-date"
              type="date"
              max={todayIst}
              value={loanDate}
              aria-invalid={fieldErrors.loanDate ? "true" : "false"}
              onChange={(e) => {
                setLoanDateOverride(e.target.value);
                clearFieldError("loanDate");
              }}
              className="num touch-input h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 text-sm text-[var(--color-text-primary)]"
            />
            {fieldErrors.loanDate ? (
              <p className="mt-1 text-xs font-medium text-[var(--color-err-text)]">
                {fieldErrors.loanDate}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="nl-loan-amount"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Loan Amount (Repayment Target)
              <span className="ml-0.5 text-[var(--color-err-text)]">*</span>
            </label>
            <MoneyInput
              id="nl-loan-amount"
              value={loanAmountRaw}
              onChange={(v) => {
                setLoanAmountRaw(v);
                clearFieldError("loanAmount");
              }}
              placeholder="50000"
              aria-label="Loan Amount in rupees"
              aria-invalid={Boolean(fieldErrors.loanAmount)}
              required
            />
            {fieldErrors.loanAmount ? (
              <p className="mt-1 text-xs font-medium text-[var(--color-err-text)]">
                {fieldErrors.loanAmount}
              </p>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label
                htmlFor="nl-deduction"
                className="text-sm font-medium text-[var(--color-text-primary)]"
              >
                Upfront Deduction
              </label>
              <div
                className="inline-flex rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-subtle)] p-0.5 text-xs font-semibold"
                role="group"
                aria-label="Deduction mode"
              >
                <button
                  type="button"
                  aria-pressed={deductionMode === "PERCENT"}
                  onClick={() => {
                    setDeductionMode("PERCENT");
                    setDeductionValueOverride(null);
                    clearFieldError("deduction");
                  }}
                  className={`rounded px-2 py-0.5 cursor-pointer ${
                    deductionMode === "PERCENT"
                      ? "bg-[var(--color-action-primary)] text-white"
                      : "text-[var(--color-text-secondary)]"
                  }`}
                >
                  % Rate
                </button>
                <button
                  type="button"
                  aria-pressed={deductionMode === "AMOUNT"}
                  onClick={() => {
                    setDeductionMode("AMOUNT");
                    setDeductionValueOverride(
                      preview ? paiseToPlainRupeeInput(preview.deductionAmountPaise) : "0"
                    );
                    clearFieldError("deduction");
                  }}
                  className={`rounded px-2 py-0.5 cursor-pointer ${
                    deductionMode === "AMOUNT"
                      ? "bg-[var(--color-action-primary)] text-white"
                      : "text-[var(--color-text-secondary)]"
                  }`}
                >
                  ₹ Flat
                </button>
              </div>
            </div>

            {deductionMode === "PERCENT" ? (
              <div className="relative flex h-10 items-center rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] focus-within:border-[var(--color-accent-blue)] focus-within:ring-2 focus-within:ring-[var(--color-accent-blue)]/20">
                <input
                  id="nl-deduction"
                  type="text"
                  inputMode="decimal"
                  value={deductionValueRaw}
                  onChange={(e) => {
                    const cleaned = e.target.value;
                    if (cleaned === "" || /^\d*(?:\.\d{0,2})?$/.test(cleaned)) {
                      setDeductionValueOverride(cleaned);
                      clearFieldError("deduction");
                    }
                  }}
                  aria-invalid={fieldErrors.deduction ? "true" : "false"}
                  className="num touch-input w-full bg-transparent px-3 text-end text-sm font-semibold text-[var(--color-text-primary)] focus:outline-none"
                />
                <span className="pr-3 text-sm font-medium text-[var(--color-text-muted)]">
                  %
                </span>
              </div>
            ) : (
              <MoneyInput
                id="nl-deduction"
                value={deductionValueRaw}
                onChange={(v) => {
                  setDeductionValueOverride(v);
                  clearFieldError("deduction");
                }}
                aria-label="Flat deduction amount in rupees"
                aria-invalid={Boolean(fieldErrors.deduction)}
              />
            )}
            {fieldErrors.deduction ? (
              <p className="mt-1 text-xs font-medium text-[var(--color-err-text)]">
                {fieldErrors.deduction}
              </p>
            ) : (
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                Default business rate: {defaultDeductionPct}%
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="nl-daily-amount"
              className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
            >
              Default Daily Amount
              <span className="ml-0.5 text-[var(--color-err-text)]">*</span>
            </label>
            <MoneyInput
              id="nl-daily-amount"
              value={dailyAmountRaw}
              onChange={(v) => {
                setDailyAmountOverride(v);
                clearFieldError("dailyAmount");
              }}
              placeholder="500"
              aria-label="Default daily collection amount in rupees"
              aria-invalid={Boolean(fieldErrors.dailyAmount)}
              required
            />
            {fieldErrors.dailyAmount ? (
              <p className="mt-1 text-xs font-medium text-[var(--color-err-text)]">
                {fieldErrors.dailyAmount}
              </p>
            ) : (
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                Auto-suggested ({defaultDailyPct.replace(/\.00$/, "")}% of target) — editable per loan.
              </p>
            )}
          </div>
        </div>

        <div>
          <label
            htmlFor="nl-notes"
            className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]"
          >
            Optional Note / Memo
          </label>
          <input
            id="nl-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional note (duration is flexible — never used for balance math)"
            className="touch-input h-10 w-full rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 text-sm text-[var(--color-text-primary)]"
          />
        </div>
      </fieldset>

      {/* Non-authoritative live preview */}
      <div className="rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)] p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">
            Estimated preview — backend values authoritative
          </h2>
        </div>
        {preview && preview.isValid ? (
          <dl className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2 sm:gap-x-6">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--color-text-secondary)]">Loan Amount (Target)</dt>
              <dd className="num font-semibold text-[var(--color-text-primary)]">
                {formatInr(preview.loanAmountPaise)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--color-text-secondary)]">
                Deduction ({preview.deductionPctDisplay})
              </dt>
              <dd className="num font-semibold text-[var(--color-warn-text)]">
                −{formatInr(preview.deductionAmountPaise)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--color-text-secondary)]">Actual Disbursed</dt>
              <dd className="num font-semibold text-[var(--color-ok-text)]">
                {formatInr(preview.disbursedAmountPaise)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--color-text-secondary)]">Suggested Daily</dt>
              <dd className="num font-semibold text-[var(--color-text-primary)]">
                {formatInr(preview.suggestedDailyPaise)}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-xs text-[var(--color-text-muted)]">
            Enter a valid loan amount and deduction to preview disbursement figures.
          </p>
        )}
        <p className="mt-2.5 text-xs text-[var(--color-text-muted)]">
          Duration is flexible — balance updates only from actual recorded entries and manual completion.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
        {onCancel ? (
          <Button variant="secondary" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" variant="primary" loading={submitting} loadingText="Creating loan…">
          Create Loan
        </Button>
      </div>
    </form>
  );
}

export function GlobalNewLoanDialog() {
  const { newLoanModalState, closeNewLoanModal } = useAppContext();

  return (
    <Dialog
      open={newLoanModalState.open}
      onClose={closeNewLoanModal}
      title="New Loan"
      description="Create a new borrower inline in Kannada or add another loan to an existing borrower."
      size="md"
    >
      <NewLoanForm
        key={newLoanModalState.preselectedPerson?.id ?? "new"}
        inDialog
        preselectedPerson={newLoanModalState.preselectedPerson}
        onCancel={closeNewLoanModal}
        onSuccess={() => closeNewLoanModal()}
      />
    </Dialog>
  );
}
