import { describe, expect, it, vi } from "vitest";
import { ApiClientError } from "@/lib/api-client";
import type { CreateCollectionResponseDTO } from "@/lib/api-types";
import { runRowSubmissionQueue } from "@/features/daily-collection/submission-queue";

function mockSuccess(loanId: number): CreateCollectionResponseDTO {
  return {
    entry: {
      id: loanId * 10,
      loan_id: loanId,
      collection_date: "2026-12-24",
      status: "PAID",
      amount: "500.00",
      default_amount_snapshot: "500.00",
      is_custom_amount: false,
      entry_source: "DAILY",
      is_backdated: false,
      reason: null,
      client_submission_id: "batch-1",
      supersedes_entry_id: null,
      superseded_by_id: null,
      is_active: true,
      created_by: 1,
      created_by_name: "Son",
      created_at: "2026-12-24T16:00:00Z",
    },
    loan_summary: {
      loan_id: loanId,
      loan_code: `LN-00000${loanId}`,
      status: "ACTIVE",
      repayment_target: "50000.00",
      recorded_collected: "500.00",
      completion_adjustment: "0.00",
      accounted_settled: "500.00",
      remaining: "49500.00",
      collection_pct: "1.00",
      version: 2,
    },
  };
}

describe("runRowSubmissionQueue (independent per-row persistence)", () => {
  it("keeps sibling rows saved when one row fails (NO batch rollback)", async () => {
    const tasks = [1, 2, 3, 4].map((loanId) => ({
      loanId,
      idempotencyKey: `key-${loanId}`,
    }));

    const summary = await runRowSubmissionQueue({
      tasks,
      concurrency: 2,
      submitRow: async (task) => {
        if (task.loanId === 2) {
          throw new ApiClientError({
            status: 500,
            code: "INTERNAL_ERROR",
            message: "Simulated failure",
          });
        }
        if (task.loanId === 3) {
          throw new ApiClientError({
            status: 409,
            code: "ALREADY_RECORDED_FOR_DATE",
            message: "Duplicate",
            details: { existing_entry_id: 99 },
          });
        }
        return mockSuccess(task.loanId);
      },
    });

    expect(summary.savedCount).toBe(2);
    expect(summary.alreadyRecordedCount).toBe(1);
    expect(summary.failedCount).toBe(1);

    const row2 = summary.outcomes.find((o) => o.loanId === 2);
    expect(row2?.status).toBe("failed");
    if (row2?.status === "failed") {
      expect(row2.canRetrySameKey).toBe(true);
    }
  });

  it("caps in-flight concurrency cleanly", async () => {
    let active = 0;
    let peak = 0;
    const tasks = [1, 2, 3, 4, 5, 6, 7].map((loanId) => ({
      loanId,
      idempotencyKey: `k-${loanId}`,
    }));

    const submitRow = vi.fn(async (task: { loanId: number }) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 15));
      active -= 1;
      return mockSuccess(task.loanId);
    });

    await runRowSubmissionQueue({ tasks, concurrency: 3, submitRow });
    expect(peak).toBeLessThanOrEqual(3);
    expect(submitRow).toHaveBeenCalledTimes(7);
  });

  it("flags business validation failures to rotate idempotency key on edit", async () => {
    const summary = await runRowSubmissionQueue({
      tasks: [{ loanId: 10, idempotencyKey: "k-10" }],
      submitRow: async () => {
        throw new ApiClientError({
          status: 422,
          code: "OVERPAYMENT_NOT_ALLOWED",
          message: "Exceeds remaining",
          details: { remaining: "300.00" },
        });
      },
    });

    const outcome = summary.outcomes[0];
    expect(outcome.status).toBe("failed");
    if (outcome.status === "failed") {
      expect(outcome.canRetrySameKey).toBe(false);
    }
  });
});
