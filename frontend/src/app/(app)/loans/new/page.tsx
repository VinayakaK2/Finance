"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { NewLoanForm } from "@/features/loans/NewLoanModal";

export default function NewLoanPage() {
  const router = useRouter();

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="border-b border-[var(--color-border-subtle)] pb-4">
        <p className="text-xs font-medium text-[var(--color-text-muted)]">
          <Link href="/loans" className="text-[var(--color-accent-blue)] hover:underline">
            ← All Loans
          </Link>
        </p>
        <h1
          id="main-heading"
          tabIndex={-1}
          className="mt-1 text-[22px] font-semibold tracking-tight text-[var(--color-text-primary)]"
        >
          New Loan
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Create a new borrower inline in Kannada or select an existing borrower.
        </p>
      </div>

      <div className="rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-5">
        <NewLoanForm
          onCancel={() => router.back()}
          onSuccess={(loan) => router.push(`/loans/${loan.id}`)}
        />
      </div>
    </div>
  );
}
