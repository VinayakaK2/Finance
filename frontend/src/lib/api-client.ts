import type { ApiErrorEnvelope } from "@/lib/api-types";
import { formatInr } from "@/lib/format-inr";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;
  readonly requestId: string;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    details?: Record<string, unknown>;
    requestId?: string;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.status = params.status;
    this.code = params.code;
    this.details = params.details ?? {};
    this.requestId = params.requestId ?? "";
  }
}

let inMemoryCsrfToken: string | null = null;
let sessionExpiredListener: (() => void) | null = null;

export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
}

export function getCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

export function registerSessionExpiredListener(listener: (() => void) | null): void {
  sessionExpiredListener = listener;
}

export function createIdempotencyKey(prefix = "fl"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}-${hex}`;
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  idempotencyKey?: string;
  suppressSessionExpiredEvent?: boolean;
  query?: Record<string, string | number | boolean | null | undefined>;
}

export function buildApiPath(
  path: string,
  query?: Record<string, string | number | boolean | null | undefined>
): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const fullPath = normalized.startsWith("/api/v1")
    ? normalized
    : `/api/v1${normalized}`;

  if (!query) return fullPath;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${fullPath}?${qs}` : fullPath;
}

export interface ApiFetchResult<T> {
  data: T;
  replayed: boolean;
  requestId: string;
}

export async function apiRequestWithMeta<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<ApiFetchResult<T>> {
  const method = (options.method ?? "GET").toUpperCase();
  const isMutating = !["GET", "HEAD", "OPTIONS"].includes(method);
  const url = buildApiPath(path, options.query);

  const headers = new Headers(options.headers);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  if (isMutating) {
    headers.set("X-Requested-With", "FinanceLedger");
    if (inMemoryCsrfToken) {
      headers.set("X-CSRF-Token", inMemoryCsrfToken);
    }
    if (options.idempotencyKey) {
      headers.set("Idempotency-Key", options.idempotencyKey);
    }
  }

  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    if (typeof options.body === "string") {
      body = options.body;
    } else {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(options.body);
    }
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      method,
      headers,
      body,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new ApiClientError({
      status: 0,
      code: "NETWORK_ERROR",
      message: "Connection lost. Please check your internet and retry.",
    });
  }

  const requestId = response.headers.get("x-request-id") ?? "";
  const replayed = response.headers.get("x-idempotent-replay") === "true";

  if (!response.ok) {
    let parsed: ApiErrorEnvelope | null = null;
    try {
      parsed = (await response.json()) as ApiErrorEnvelope;
    } catch {
      parsed = null;
    }

    const code = parsed?.error?.code ?? `HTTP_${response.status}`;
    const message =
      parsed?.error?.message ??
      (response.status >= 500
        ? "The server ran into a problem. Please retry."
        : "The request could not be completed.");
    const details = parsed?.error?.details ?? {};
    const errReqId = parsed?.error?.request_id ?? requestId;

    if (
      response.status === 401 &&
      !options.suppressSessionExpiredEvent &&
      (code === "SESSION_EXPIRED" || code === "UNAUTHENTICATED")
    ) {
      sessionExpiredListener?.();
    }

    throw new ApiClientError({
      status: response.status,
      code,
      message,
      details,
      requestId: errReqId,
    });
  }

  if (response.status === 204) {
    return { data: undefined as T, replayed, requestId };
  }

  let data: T;
  try {
    data = (await response.json()) as T;
  } catch {
    throw new ApiClientError({
      status: response.status,
      code: "INVALID_RESPONSE",
      message: "Received an unexpected response format from the server.",
      requestId,
    });
  }
  return { data, replayed, requestId };
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const result = await apiRequestWithMeta<T>(path, options);
  return result.data;
}

/**
 * Strip directory traversal, slashes, quotes, and control chars from download filenames.
 */
export function sanitizeDownloadFilename(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f"<>:|?*]/g, "")
    .replace(/[\\/]+/g, "_")
    .replace(/\.\.+/g, ".")
    .trim();
  return cleaned && cleaned !== "." ? cleaned : fallback;
}

/**
 * Download a CSV export file preserving exact backend UTF-8 BOM bytes & filename.
 */
export async function downloadCsvExport(
  path: string,
  query: Record<string, string | number | boolean | null | undefined>,
  fallbackFilename: string
): Promise<string> {
  const url = buildApiPath(path, query);
  const response = await fetch(url, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: { Accept: "text/csv, application/json" },
  });

  if (!response.ok) {
    let parsed: ApiErrorEnvelope | null = null;
    try {
      parsed = (await response.json()) as ApiErrorEnvelope;
    } catch {
      parsed = null;
    }
    const code = parsed?.error?.code ?? `HTTP_${response.status}`;
    if (
      response.status === 401 &&
      (code === "SESSION_EXPIRED" || code === "UNAUTHENTICATED")
    ) {
      sessionExpiredListener?.();
    }
    throw new ApiClientError({
      status: response.status,
      code,
      message: parsed?.error?.message ?? "Failed to export CSV file.",
      details: parsed?.error?.details,
      requestId: parsed?.error?.request_id ?? response.headers.get("x-request-id") ?? "",
    });
  }

  const disposition = response.headers.get("content-disposition") ?? "";
  const fileMatch = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = sanitizeDownloadFilename(fileMatch?.[1], fallbackFilename);

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  return filename;
}

/**
 * Map API error codes to calm, plain-language UI copy.
 */
export function getUserFriendlyErrorMessage(err: unknown): string {
  if (err instanceof ApiClientError) {
    if (err.code === "OVERPAYMENT_NOT_ALLOWED") {
      const rem = err.details.remaining;
      if (typeof rem === "string") {
        return `Amount exceeds remaining balance (${formatInr(rem)}).`;
      }
    }
    if (err.code === "ALREADY_RECORDED_FOR_DATE") {
      return "Already recorded for this date. Use Correct in Loan Detail to change it.";
    }
    if (err.code === "LOAN_ALREADY_COMPLETED") {
      return "This loan was already completed. Reload the list to continue.";
    }
    if (err.code === "VERSION_CONFLICT") {
      return "This record was updated on another screen. Refresh and try again.";
    }
    if (err.code === "STALE_RECONCILIATION_SNAPSHOT") {
      return "Collections changed while this modal was open. Review the refreshed total before confirming.";
    }
    return err.message;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return "Something went wrong. Please try again.";
}
