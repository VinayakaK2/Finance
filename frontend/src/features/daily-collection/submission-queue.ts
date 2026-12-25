import { ApiClientError, getUserFriendlyErrorMessage } from "@/lib/api-client";
import type { CreateCollectionResponseDTO } from "@/lib/api-types";

export interface QueueRowTask {
  loanId: number;
  idempotencyKey: string;
}

export type QueueRowOutcome =
  | {
      loanId: number;
      status: "saved";
      response: CreateCollectionResponseDTO;
    }
  | {
      loanId: number;
      status: "recorded";
      message: string;
      existingEntryId?: number;
    }
  | {
      loanId: number;
      status: "failed";
      code: string;
      message: string;
      canRetrySameKey: boolean;
    };

export interface QueueRunSummary {
  savedCount: number;
  alreadyRecordedCount: number;
  failedCount: number;
  outcomes: QueueRowOutcome[];
}

/**
 * Independent bounded-concurrency submission queue for Daily Collection rows.
 *
 * CRITICAL PRODUCT INVARIANT:
 * - Each row executes its own independent POST /api/v1/collections transaction.
 * - One failing row MUST NEVER abort, hide, or roll back any sibling row.
 * - Network / 5xx timeouts retain the SAME Idempotency-Key so retries cannot
 *   double-record cash.
 * - Business validation errors (e.g. OVERPAYMENT_NOT_ALLOWED) surface cleanly
 *   and allow the operator to adjust the amount with a fresh key on retry.
 */
export async function runRowSubmissionQueue(params: {
  tasks: QueueRowTask[];
  concurrency?: number;
  submitRow: (task: QueueRowTask) => Promise<CreateCollectionResponseDTO>;
  onRowStart?: (loanId: number) => void;
  onRowOutcome?: (outcome: QueueRowOutcome) => void;
}): Promise<QueueRunSummary> {
  const { tasks, submitRow, onRowStart, onRowOutcome } = params;
  const concurrency = Math.max(1, Math.min(params.concurrency ?? 3, tasks.length || 1));

  const outcomes: QueueRowOutcome[] = [];
  let cursor = 0;
  let savedCount = 0;
  let alreadyRecordedCount = 0;
  let failedCount = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= tasks.length) break;

      const task = tasks[index];
      onRowStart?.(task.loanId);

      try {
        const response = await submitRow(task);
        const outcome: QueueRowOutcome = {
          loanId: task.loanId,
          status: "saved",
          response,
        };
        savedCount += 1;
        outcomes.push(outcome);
        onRowOutcome?.(outcome);
      } catch (err) {
        if (err instanceof ApiClientError && err.code === "ALREADY_RECORDED_FOR_DATE") {
          const existingId =
            typeof err.details.existing_entry_id === "number"
              ? err.details.existing_entry_id
              : undefined;
          const outcome: QueueRowOutcome = {
            loanId: task.loanId,
            status: "recorded",
            message: "Already recorded for this date.",
            existingEntryId: existingId,
          };
          alreadyRecordedCount += 1;
          outcomes.push(outcome);
          onRowOutcome?.(outcome);
        } else {
          const code = err instanceof ApiClientError ? err.code : "UNKNOWN_ERROR";
          const isTransient =
            !(err instanceof ApiClientError) ||
            err.status === 0 ||
            err.status >= 500 ||
            err.status === 429 ||
            code === "IDEMPOTENCY_IN_PROGRESS";

          const outcome: QueueRowOutcome = {
            loanId: task.loanId,
            status: "failed",
            code,
            message: getUserFriendlyErrorMessage(err),
            canRetrySameKey: isTransient,
          };
          failedCount += 1;
          outcomes.push(outcome);
          onRowOutcome?.(outcome);
        }
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  return { savedCount, alreadyRecordedCount, failedCount, outcomes };
}
