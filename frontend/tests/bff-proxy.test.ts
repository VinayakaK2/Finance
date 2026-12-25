import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  GET,
  POST,
  buildSafeTargetUrl,
  rewriteSetCookieForHost,
  shouldStripSecureCookie,
} from "@/app/api/v1/[...path]/route";

describe("BFF proxy security hardening (SEC-01, SEC-05, SEC-24)", () => {
  const originalEnv = process.env.BACKEND_INTERNAL_URL;
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalEnv === undefined) delete process.env.BACKEND_INTERNAL_URL;
    else process.env.BACKEND_INTERNAL_URL = originalEnv;
    vi.stubEnv("NODE_ENV", originalNodeEnv ?? "test");
  });

  it("blocks dot-segment traversal, encoded slashes, backslashes, and null bytes", () => {
    const base = new URL("https://backend.example.com");
    const params = new URLSearchParams();
    expect(buildSafeTargetUrl(base, params, ["..", "docs"])).toBeNull();
    expect(buildSafeTargetUrl(base, params, [".", "health"])).toBeNull();
    expect(buildSafeTargetUrl(base, params, ["%2e%2e", "openapi.json"])).toBeNull();
    expect(buildSafeTargetUrl(base, params, ["loans%2f1"])).toBeNull();
    expect(buildSafeTargetUrl(base, params, ["loans\\1"])).toBeNull();
    expect(buildSafeTargetUrl(base, params, ["loans\0"])).toBeNull();

    expect(buildSafeTargetUrl(base, params, ["loans", "42"])).toBe(
      "https://backend.example.com/api/v1/loans/42"
    );
  });

  it("never strips ; Secure in production even with spoofed X-Forwarded-Proto: http", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(shouldStripSecureCookie(new URL("http://localhost:3000/api/v1/auth/login"))).toBe(false);
    expect(shouldStripSecureCookie(new URL("https://ledger.example.com/api/v1/auth/login"))).toBe(false);

    const cookie = "__Host-fl_session=abc123; Path=/; HttpOnly; Secure; SameSite=Lax; Domain=bad.example.com";
    const rewritten = rewriteSetCookieForHost(cookie, false);
    expect(rewritten).toContain("; Secure");
    expect(rewritten).not.toMatch(/Domain=/i);

    // Even if allowStripSecure were true, __Host- cookies must keep ; Secure
    expect(rewriteSetCookieForHost(cookie, true)).toContain("; Secure");
  });

  it("strips ; Secure only for non-prod loopback HTTP and non-__Host- cookies", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(shouldStripSecureCookie(new URL("http://127.0.0.1:3000/api/v1/auth/login"))).toBe(true);
    expect(shouldStripSecureCookie(new URL("http://evil.example.com/api/v1/auth/login"))).toBe(false);

    const devCookie = "fl_session_dev=xyz; Path=/; HttpOnly; Secure; SameSite=Lax";
    expect(rewriteSetCookieForHost(devCookie, true)).not.toContain("; Secure");
  });

  it("rejects traversal with 400 and oversized bodies with 413 without leaking config details", async () => {
    process.env.BACKEND_INTERNAL_URL = "http://127.0.0.1:8000";

    const traversalReq = new NextRequest("http://localhost:3000/api/v1/../docs");
    const traversalRes = await GET(traversalReq, {
      params: Promise.resolve({ path: ["..", "docs"] }),
    });
    expect(traversalRes.status).toBe(400);

    const hugeBody = "x".repeat(1024 * 1024 + 10);
    const bigReq = new NextRequest("http://localhost:3000/api/v1/loans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: hugeBody,
    });
    const bigRes = await POST(bigReq, {
      params: Promise.resolve({ path: ["loans"] }),
    });
    expect(bigRes.status).toBe(413);

    delete process.env.BACKEND_INTERNAL_URL;
    const misconfigRes = await GET(new NextRequest("http://localhost:3000/api/v1/health/live"), {
      params: Promise.resolve({ path: ["health", "live"] }),
    });
    expect(misconfigRes.status).toBe(500);
    const misconfigJson = (await misconfigRes.json()) as { error: { details: Record<string, unknown> } };
    expect(misconfigJson.error.details).toEqual({});
  });

  it("forwards User-Agent and strips spoofable X-Forwarded-For / X-Forwarded-Host", async () => {
    process.env.BACKEND_INTERNAL_URL = "http://127.0.0.1:8000";
    const captured: { headers: Headers | null } = { headers: null };
    global.fetch = vi.fn(async (_url, init) => {
      captured.headers = new Headers(init?.headers);
      return new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const req = new NextRequest("http://localhost:3000/api/v1/health/live", {
      headers: {
        "user-agent": "FinanceLedgerTest/1.0",
        "x-forwarded-for": "1.2.3.4",
        "x-forwarded-host": "attacker.example.com",
      },
    });
    const res = await GET(req, { params: Promise.resolve({ path: ["health", "live"] }) });
    expect(res.status).toBe(200);
    expect(captured.headers?.get("user-agent")).toBe("FinanceLedgerTest/1.0");
    expect(captured.headers?.get("x-forwarded-for")).toBeNull();
    expect(captured.headers?.get("x-forwarded-host")).toBeNull();
  });
});
