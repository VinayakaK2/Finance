"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { NewLoanForm } from "@/features/loans/NewLoanModal";

export default function NewLoanPage() {
  const router = useRouter();

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--color-text-muted)]">
          <Link href="/loans" className="text-[var(--color-accent-blue)] transition-colors hover:text-[var(--color-accent-blue-hover)] hover:underline">
            ← All Loans
          </Link>
          <span className="mx-1.5 text-[var(--color-border-strong)]">/</span>
          <span>Create Loan</span>
        </p>
        <h1
          id="main-heading"
          tabIndex={-1}
          className="text-[26px] font-bold leading-tight tracking-[-0.025em] text-[var(--color-text-primary)]"
        >
          New Loan
        </h1>
        <p className="text-sm text-[var(--color-text-muted)]">
          Create a new borrower inline in Kannada or select an existing borrower.
        </p>
      </div>

      <div className="surface-card animate-fade-up p-5 sm:p-6">
        <NewLoanForm
          onCancel={() => router.back()}
          onSuccess={(loan) => router.push(`/loans/${loan.id}`)}
        />
      </div>
    </div>
  );
}
