import { type NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_METHODS = new Set([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);

const MAX_REQUEST_BODY_BYTES = 1024 * 1024; // 1 MB cap for JSON API mutations
const UPSTREAM_TIMEOUT_MS = 30_000;

const REQUEST_FORWARD_HEADERS = [
  "accept",
  "accept-language",
  "content-type",
  "cookie",
  "idempotency-key",
  "origin",
  "referer",
  "user-agent",
  "x-csrf-token",
  "x-request-id",
  "x-requested-with",
];

const RESPONSE_FORWARD_HEADERS = [
  "content-type",
  "content-disposition",
  "cache-control",
  "x-request-id",
  "x-idempotent-replay",
  "x-export-truncated",
  "retry-after",
];

function getBackendBaseUrl(): URL {
  const raw = process.env.BACKEND_INTERNAL_URL?.trim();
  if (!raw) {
    throw new Error("BACKEND_INTERNAL_URL is not configured");
  }
  return new URL(raw.replace(/\/+$/, ""));
}

/**
 * Validate catch-all path segments strictly to prevent traversal above /api/v1/
 * (e.g. "..", ".", "%2e%2e", encoded slashes, backslashes, or null bytes).
 */
export function buildSafeTargetUrl(
  baseUrl: URL,
  searchParams: URLSearchParams,
  pathSegments: string[]
): string | null {
  if (!pathSegments || pathSegments.length === 0) return null;

  const safeSegments: string[] = [];
  for (const segment of pathSegments) {
    if (!segment || segment === "." || segment === "..") return null;
    if (segment.includes("/") || segment.includes("\\") || segment.includes("\0")) {
      return null;
    }
    // Check decoded representation too in case a caller passed %2e, %2f, or %5c
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return null;
    }
    if (
      !decoded ||
      decoded === "." ||
      decoded === ".." ||
      decoded.includes("/") ||
      decoded.includes("\\") ||
      decoded.includes("\0")
    ) {
      return null;
    }
    safeSegments.push(encodeURIComponent(decoded));
  }

  const target = new URL(`/api/v1/${safeSegments.join("/")}`, baseUrl);
  // Final containment assertion: origin and /api/v1/ prefix must never escape
  if (target.origin !== baseUrl.origin || !target.pathname.startsWith("/api/v1/")) {
    return null;
  }

  searchParams.forEach((value, key) => {
    target.searchParams.append(key, value);
  });
  return target.toString();
}

/**
 * Decide whether stripping `; Secure` from upstream Set-Cookie is permitted.
 * SECURITY (SEC-01): NEVER trust spoofable `X-Forwarded-Proto` headers!
 * Only strip `; Secure` in non-production local HTTP loopback development.
 */
export function shouldStripSecureCookie(reqUrl: URL): boolean {
  if (process.env.NODE_ENV === "production") {
    return false;
  }
  const host = reqUrl.hostname.toLowerCase();
  const isLoopback = host === "localhost" || host === "127.0.0.1" || host === "::1";
  return isLoopback && reqUrl.protocol === "http:";
}

export function rewriteSetCookieForHost(
  rawCookie: string,
  allowStripSecure: boolean
): string {
  // Strip Domain attribute so cookie stays strictly first-party to the app host
  let cookie = rawCookie.replace(/;\s*Domain=[^;]*/gi, "");
  // Never strip `; Secure` from `__Host-` cookies (browsers reject them without Secure)
  const isHostPrefixed = /^__Host-/i.test(cookie.trim());
  if (allowStripSecure && !isHostPrefixed) {
    cookie = cookie.replace(/;\s*Secure/gi, "");
  }
  return cookie;
}

async function handleProxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  const requestId = req.headers.get("x-request-id") ?? crypto.randomUUID();

  if (!ALLOWED_METHODS.has(req.method)) {
    return NextResponse.json(
      {
        error: {
          code: "METHOD_NOT_ALLOWED",
          message: `Method ${req.method} is not allowed.`,
          details: {},
          request_id: requestId,
        },
      },
      { status: 405 }
    );
  }

  let baseUrl: URL;
  try {
    baseUrl = getBackendBaseUrl();
  } catch (err) {
    console.error("[BFF proxy] Configuration error:", err);
    return NextResponse.json(
      {
        error: {
          code: "PROXY_MISCONFIGURED",
          message: "Server backend proxy is not configured properly.",
          details: {},
          request_id: requestId,
        },
      },
      { status: 500 }
    );
  }

  const { path } = await context.params;
  const targetUrl = buildSafeTargetUrl(baseUrl, req.nextUrl.searchParams, path);
  if (!targetUrl) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_PATH",
          message: "Invalid API path.",
          details: {},
          request_id: requestId,
        },
      },
      { status: 400 }
    );
  }

  const outboundHeaders = new Headers();
  for (const name of REQUEST_FORWARD_HEADERS) {
    const value = req.headers.get(name);
    if (value !== null) {
      outboundHeaders.set(name, value);
    }
  }
  // Do NOT forward untrusted client X-Forwarded-Host / X-Forwarded-Proto / X-Forwarded-For verbatim.
  if (!outboundHeaders.has("x-request-id")) {
    outboundHeaders.set("x-request-id", requestId);
  }

  const hasBody = req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS";
  let body: ArrayBuffer | undefined;

  if (hasBody) {
    const contentLengthHeader = req.headers.get("content-length");
    if (contentLengthHeader) {
      const declaredLength = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BODY_BYTES) {
        return NextResponse.json(
          {
            error: {
              code: "PAYLOAD_TOO_LARGE",
              message: "Request payload exceeds the maximum allowed size.",
              details: {},
              request_id: requestId,
            },
          },
          { status: 413 }
        );
      }
    }

    body = await req.arrayBuffer();
    if (body.byteLength > MAX_REQUEST_BODY_BYTES) {
      return NextResponse.json(
        {
          error: {
            code: "PAYLOAD_TOO_LARGE",
            message: "Request payload exceeds the maximum allowed size.",
            details: {},
            request_id: requestId,
          },
        },
        { status: 413 }
      );
    }
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(targetUrl, {
      method: req.method,
      headers: outboundHeaders,
      body: body && body.byteLength > 0 ? body : undefined,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    return NextResponse.json(
      {
        error: {
          code: isTimeout ? "BACKEND_TIMEOUT" : "BACKEND_UNAVAILABLE",
          message: isTimeout
            ? "The ledger server took too long to respond. Please retry."
            : "Unable to reach the ledger server right now. Please try again in a moment.",
          details: {},
          request_id: requestId,
        },
      },
      { status: isTimeout ? 504 : 502 }
    );
  }

  const responseHeaders = new Headers();
  for (const name of RESPONSE_FORWARD_HEADERS) {
    const value = upstreamRes.headers.get(name);
    if (value !== null) {
      responseHeaders.set(name, value);
    }
  }

  const stripSecure = shouldStripSecureCookie(req.nextUrl);
  const headersWithGetSetCookie = upstreamRes.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const setCookies =
    typeof headersWithGetSetCookie.getSetCookie === "function"
      ? headersWithGetSetCookie.getSetCookie()
      : (() => {
          const single = upstreamRes.headers.get("set-cookie");
          return single ? [single] : [];
        })();

  for (const cookie of setCookies) {
    responseHeaders.append("set-cookie", rewriteSetCookieForHost(cookie, stripSecure));
  }

  if (upstreamRes.status === 204 || upstreamRes.status === 304) {
    return new NextResponse(null, {
      status: upstreamRes.status,
      headers: responseHeaders,
    });
  }

  // Stream response body directly (supports large CSV exports cleanly without buffering)
  return new NextResponse(upstreamRes.body, {
    status: upstreamRes.status,
    headers: responseHeaders,
  });
}

export {
  handleProxy as GET,
  handleProxy as POST,
  handleProxy as PUT,
  handleProxy as PATCH,
  handleProxy as DELETE,
  handleProxy as OPTIONS,
};
