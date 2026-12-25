"""Live full-stack Playwright E2E test suite for Finance Ledger & Daily Collection.

Runs against an isolated local FastAPI + Next.js production server backed by a
throwaway PostgreSQL 17 database (`finance_ledger_e2e_test`). Never touches
production Supabase and never embeds credentials in source code.

Required environment variables:
  E2E_OWNER_USERNAME
  E2E_OWNER_PASSWORD
  E2E_OPERATOR_USERNAME
  E2E_OPERATOR_PASSWORD
Optional:
  E2E_FRONTEND_URL (default: http://127.0.0.1:3000)
  E2E_BACKEND_URL  (default: http://127.0.0.1:8000)
  E2E_CHROME_PATH  (default: /usr/bin/google-chrome)
  E2E_EVIDENCE_DIR (default: <repo>/docs/testing/evidence)
"""

from __future__ import annotations

import concurrent.futures
import http.cookiejar
import json
import os
import re
import sys
import urllib.error
import urllib.request
import uuid
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from playwright.sync_api import Browser, ConsoleMessage, Page, expect, sync_playwright

FRONTEND_URL = os.getenv("E2E_FRONTEND_URL", "http://127.0.0.1:3000").rstrip("/")
BACKEND_URL = os.getenv("E2E_BACKEND_URL", "http://127.0.0.1:8000").rstrip("/")
CHROME_PATH = os.getenv("E2E_CHROME_PATH", "/usr/bin/google-chrome")
REPO_ROOT = Path(__file__).resolve().parents[2]
EVIDENCE_DIR = Path(os.getenv("E2E_EVIDENCE_DIR", str(REPO_ROOT / "docs" / "testing" / "evidence")))

OWNER_USER = os.environ["E2E_OWNER_USERNAME"]
OWNER_PASS = os.environ["E2E_OWNER_PASSWORD"]
OPERATOR_USER = os.environ["E2E_OPERATOR_USERNAME"]
OPERATOR_PASS = os.environ["E2E_OPERATOR_PASSWORD"]

EXPECTED_NAV = [
    "Dashboard",
    "Daily Collection",
    "All Loans",
    "Ledger",
    "Reports",
    "Settings",
]


class ApiClient:
    """Minimal stdlib HTTP client preserving cookies & CSRF header."""

    def __init__(self, base_url: str, origin: str = FRONTEND_URL) -> None:
        self.base_url = base_url.rstrip("/")
        self.origin = origin
        self.cj = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.cj))
        self.csrf_token: str | None = None

    def request(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | None = None,
        *,
        idempotency_key: str | None = None,
        include_csrf: bool = True,
    ) -> tuple[int, dict[str, str], Any]:
        url = f"{self.base_url}{path}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {
            "Accept": "application/json",
            "Origin": self.origin,
            "X-Requested-With": "XMLHttpRequest",
        }
        if data is not None:
            headers["Content-Type"] = "application/json"
        if include_csrf and self.csrf_token and method not in {"GET", "HEAD", "OPTIONS"}:
            headers["X-CSRF-Token"] = self.csrf_token
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key

        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with self.opener.open(req, timeout=20) as resp:
                raw = resp.read()
                resp_headers = {k.lower(): v for k, v in resp.headers.items()}
                parsed = json.loads(raw.decode("utf-8")) if raw else None
                return resp.status, resp_headers, parsed
        except urllib.error.HTTPError as exc:
            raw = exc.read()
            resp_headers = {k.lower(): v for k, v in exc.headers.items()}
            try:
                parsed = json.loads(raw.decode("utf-8")) if raw else None
            except json.JSONDecodeError:
                parsed = {"raw": raw.decode("utf-8", errors="replace")}
            return exc.code, resp_headers, parsed

    def login(self, username: str, password: str) -> dict[str, Any]:
        status, _hdrs, data = self.request(
            "POST",
            "/api/v1/auth/login",
            {"username": username, "password": password},
            include_csrf=False,
        )
        assert status == 200, f"API login failed for {username}: {status} {data}"
        self.csrf_token = data["csrf_token"]
        return data


def format_date_ist_short(iso_date: str) -> str:
    d = date.fromisoformat(iso_date)
    return f"{d.day:02d} {d.strftime('%b')} {d.year}"


def log_step(name: str, detail: str = "") -> None:
    suffix = f" — {detail}" if detail else ""
    print(f"[PASS] {name}{suffix}", flush=True)


def assert_no_dashboard_anti_patterns(page: Page) -> None:
    body_text = page.locator("main").inner_text()
    assert "today's collection" not in body_text.lower(), "Forbidden 'Today's Collection' found on Dashboard!"
    assert page.locator("main [role='progressbar']").count() == 0, "Forbidden progressbar found on Dashboard!"
    assert page.locator("main progress").count() == 0, "Forbidden <progress> found on Dashboard!"
    assert page.locator("main canvas").count() == 0, "Forbidden <canvas> chart found on Dashboard!"
    large_svgs = page.evaluate(
        """() => {
            const svgs = [...document.querySelectorAll('main svg')];
            return svgs
              .map(s => {
                const r = s.getBoundingClientRect();
                return { w: r.width, h: r.height, cls: s.getAttribute('class') || '' };
              })
              .filter(m => m.w > 36 || m.h > 36);
        }"""
    )
    assert len(large_svgs) == 0, f"Forbidden large SVG/chart detected on Dashboard: {large_svgs}"


def wait_for_kannada_option_and_pick(page: Page, input_id: str, ascii_text: str, kannada_word: str) -> None:
    inp = page.locator(f"#{input_id}")
    inp.click()
    inp.fill("")
    inp.press_sequentially(ascii_text, delay=25)
    listbox = page.locator(f"#{input_id}-kn-listbox")
    expect(listbox).to_be_visible(timeout=5000)
    option = listbox.get_by_role("option").filter(has_text=kannada_word).first
    expect(option).to_be_visible(timeout=5000)
    option.dispatch_event("mousedown")
    expect(inp).to_have_value(kannada_word, timeout=5000)


def check_mobile_table_sticky(page: Page, url_path: str) -> dict[str, Any]:
    page.goto(f"{FRONTEND_URL}{url_path}", wait_until="networkidle")
    page.wait_for_selector("main table tbody tr", timeout=10000)
    metrics = page.evaluate(
        """() => {
            const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
            const wrapper = document.querySelector('.ledger-table-wrapper');
            if (!wrapper) return { error: 'no wrapper' };
            const tableOverflow = wrapper.scrollWidth - wrapper.clientWidth;
            const stickyCell = wrapper.querySelector('tbody th.sticky-col');
            if (!stickyCell) return { error: 'no sticky cell' };
            const pos = getComputedStyle(stickyCell).position;
            const beforeRect = stickyCell.getBoundingClientRect();
            const wrapRect = wrapper.getBoundingClientRect();
            wrapper.scrollLeft = 220;
            const afterRect = stickyCell.getBoundingClientRect();
            const scrolled = wrapper.scrollLeft;
            wrapper.scrollLeft = 0;
            return {
                docOverflow,
                tableOverflow,
                position: pos,
                scrolled,
                beforeLeft: Math.round(beforeRect.left - wrapRect.left),
                afterLeft: Math.round(afterRect.left - wrapRect.left),
            };
        }"""
    )
    assert "error" not in metrics, f"Mobile table check failed on {url_path}: {metrics}"
    assert metrics["docOverflow"] <= 1, f"Body horizontal overflow on {url_path}: {metrics}"
    assert metrics["tableOverflow"] > 50, f"Table should scroll horizontally on mobile {url_path}: {metrics}"
    assert metrics["position"] == "sticky", f"Expected sticky borrower column on {url_path}: {metrics}"
    assert metrics["scrolled"] > 0 and metrics["afterLeft"] <= 2, (
        f"Sticky borrower column did not remain pinned on {url_path}: {metrics}"
    )
    return metrics


def run() -> None:
    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Verify backend & BFF readiness
    probe = ApiClient(BACKEND_URL)
    st, _, data = probe.request("GET", "/api/v1/health/ready", include_csrf=False)
    assert st == 200 and data == {"status": "ready"}, f"Backend not ready: {st} {data}"
    bff_probe = ApiClient(FRONTEND_URL)
    st_bff, _, data_bff = bff_probe.request("GET", "/api/v1/health/ready", include_csrf=False)
    assert st_bff == 200 and data_bff == {"status": "ready"}, f"BFF proxy not ready: {st_bff} {data_bff}"
    log_step("READINESS", "FastAPI & Next.js BFF /api/v1/health/ready -> 200")

    # Authenticate API helper for non-UI test steps (TC-M07 setup, TC-M08, TC-M10, TC-M11)
    owner_api = ApiClient(BACKEND_URL)
    owner_session = owner_api.login(OWNER_USER, OWNER_PASS)
    today_ist = owner_session["business_date"]
    yesterday_ist = (date.fromisoformat(today_ist) - timedelta(days=1)).isoformat()
    two_days_ago_ist = (date.fromisoformat(today_ist) - timedelta(days=2)).isoformat()
    three_days_ago_ist = (date.fromisoformat(today_ist) - timedelta(days=3)).isoformat()
    log_step("IST_DATE", f"business_date={today_ist}")

    console_errors: list[tuple[str, str]] = []
    page_errors: list[str] = []
    hydration_warnings: list[str] = []
    supabase_requests: list[str] = []
    unexpected_http_errors: list[tuple[int, str]] = []
    allow_expected_http_error = {"active": False, "codes": set()}

    def attach_monitors(page: Page) -> None:
        def on_console(msg: ConsoleMessage) -> None:
            txt = msg.text
            loc_url = (msg.location or {}).get("url", "") if isinstance(msg.location, dict) else ""
            if re.search(r"hydration|did not match|text content does not match", txt, re.I):
                hydration_warnings.append(txt)
            if msg.type == "error":
                if allow_expected_http_error["active"] and any(
                    c in txt for c in allow_expected_http_error["codes"]
                ):
                    return
                console_errors.append((txt, loc_url))

        def on_response(resp: Any) -> None:
            if resp.status >= 400:
                if allow_expected_http_error["active"] and str(resp.status) in allow_expected_http_error["codes"]:
                    return
                unexpected_http_errors.append((resp.status, resp.url))

        def on_pageerror(err: Exception) -> None:
            page_errors.append(str(err))

        def on_request(req: Any) -> None:
            if "supabase.co" in req.url.lower():
                supabase_requests.append(req.url)

        page.on("console", on_console)
        page.on("response", on_response)
        page.on("pageerror", on_pageerror)
        page.on("request", on_request)

    results: dict[str, Any] = {}

    with sync_playwright() as p:
        browser: Browser = p.chromium.launch(
            executable_path=CHROME_PATH,
            headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )

        # Desktop context (1440x900)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        page = ctx.new_page()
        attach_monitors(page)

        # --- Auth Redirect & Invalid Login ---
        allow_expected_http_error["active"] = True
        allow_expected_http_error["codes"] = {"401"}
        page.goto(f"{FRONTEND_URL}/dashboard", wait_until="networkidle")
        page.wait_for_url("**/login", timeout=10000)
        log_step("AUTH_REDIRECT", "Unauthenticated /dashboard redirected to /login")

        page.fill("#login-username", OWNER_USER)
        page.fill("#login-password", "WrongPassword#999")
        with page.expect_response(lambda r: "/api/v1/auth/login" in r.url) as bad_resp_info:
            page.get_by_role("button", name="Sign In").click()
        assert bad_resp_info.value.status == 401, f"Expected 401 for wrong password, got {bad_resp_info.value.status}"
        expect(page.locator("main [role='alert']").filter(has_text="Invalid username or password.")).to_be_visible(timeout=5000)
        assert "/login" in page.url
        log_step("AUTH_INVALID_PW", "Wrong password rejected with HTTP 401 and friendly alert")
        allow_expected_http_error["active"] = False
        allow_expected_http_error["codes"] = set()

        # Login with valid Owner credentials
        page.fill("#login-password", OWNER_PASS)
        with page.expect_response(lambda r: "/api/v1/auth/login" in r.url and r.status == 200):
            page.get_by_role("button", name="Sign In").click()
        page.wait_for_url("**/dashboard", timeout=10000)
        page.wait_for_load_state("networkidle")

        # --- Exact 6 Nav Items & Negative Dashboard Checks ---
        nav_labels = page.locator("aside nav[aria-label='Primary'] a").all_inner_texts()
        nav_labels = [t.strip() for t in nav_labels]
        assert nav_labels == EXPECTED_NAV, f"Expected exact 6 nav items {EXPECTED_NAV}, got {nav_labels}"
        assert not any("people" in n.lower() for n in nav_labels), "Forbidden People Management nav item found!"
        assert not any("completed" in n.lower() for n in nav_labels), "Forbidden Completed Loans nav item found!"
        assert_no_dashboard_anti_patterns(page)
        log_step("NAV_AND_DASH_GUARDS", f"Exact 6 nav items verified: {nav_labels}")

        # --- TC-M01: + New Loan with Offline Kannada Phonetic Input ---
        page.locator("aside").get_by_role("button", name="New Loan").click()
        dlg = page.locator("dialog[open]")
        expect(dlg).to_be_visible(timeout=5000)
        assert dlg.locator("input[name*='duration']").count() == 0, "Unexpected fixed duration input!"
        assert "expected duration" not in dlg.inner_text().lower(), "Unexpected fixed duration label!"

        wait_for_kannada_option_and_pick(page, "nl-name-kn", "ramesh", "ರಮೇಶ್")
        wait_for_kannada_option_and_pick(page, "nl-extra-name", "angadi", "ಅಂಗಡಿ")
        page.fill("#nl-loan-date", three_days_ago_ist)
        page.fill("#nl-loan-amount", "50000")

        expect(dlg.locator("#nl-deduction")).to_have_value("10")
        dlg_text = dlg.inner_text()
        assert "₹45,000" in dlg_text, f"Preview disbursed ₹45,000 missing: {dlg_text}"
        assert "₹50,000" in dlg_text, f"Preview target ₹50,000 missing: {dlg_text}"
        assert "₹500" in dlg_text, f"Preview daily ₹500 missing: {dlg_text}"

        with page.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/api/v1/loans")) as create_r:
            dlg.get_by_role("button", name="Create Loan").click()
        assert create_r.value.status == 201, f"Loan 1 create failed: {create_r.value.status}"
        loan1_data = create_r.value.json()
        loan1_id = loan1_data["id"]
        assert loan1_data["person"]["name_kn"] == "ರಮೇಶ್"
        assert loan1_data["person"]["extra_name"] == "ಅಂಗಡಿ"
        assert loan1_data["disbursed_amount"] == "45000.00"
        assert loan1_data["repayment_target"] == "50000.00"
        assert loan1_data["expected_duration_days"] is None
        expect(dlg).to_be_hidden(timeout=5000)
        page.goto(f"{FRONTEND_URL}/loans/{loan1_id}", wait_until="networkidle")
        expect(page.locator("main")).to_contain_text("ರಮೇಶ್")
        expect(page.locator("main")).to_contain_text("ಅಂಗಡಿ")

        page.goto(f"{FRONTEND_URL}/loans", wait_until="networkidle")
        expect(page.locator("main table tbody tr")).to_have_count(1)
        expect(page.locator("main table tbody")).to_contain_text("ರಮೇಶ್")
        expect(page.locator("main table tbody")).to_contain_text("₹50,000")
        log_step("TC-M01", f"Created Loan 1 id={loan1_id} (ರಮೇಶ್ / ಅಂಗಡಿ, ₹50k, disbursed ₹45k, no fixed duration)")

        # --- TC-M02: Daily Collection flat table, auto IST date, prefilled 500, confirm dialog ---
        page.goto(f"{FRONTEND_URL}/daily-collection", wait_until="networkidle")
        expect(page.locator("main table")).to_be_visible()
        expect(page.locator("main")).to_contain_text(format_date_ist_short(today_ist))
        expect(page.locator("main")).to_contain_text("(Auto · IST)")
        amt_inp = page.locator("main table tbody tr").first.locator("input[type='text']")
        expect(amt_inp).to_have_value("500")

        page.get_by_role("button", name="Submit Daily Collection (1)").click()
        confirm_dlg = page.locator("dialog[open]")
        expect(confirm_dlg).to_be_visible()
        expect(confirm_dlg).to_contain_text("Confirm Daily Collection")
        expect(confirm_dlg).to_contain_text("1 active loan")
        expect(confirm_dlg).to_contain_text("₹500")
        confirm_dlg.get_by_role("button", name="Confirm & Save (1)").click()
        expect(page.locator("main table tbody tr").first).to_contain_text("Saved", timeout=10000)

        page.goto(f"{FRONTEND_URL}/loans/{loan1_id}", wait_until="networkidle")
        expect(page.locator("main")).to_contain_text("₹49,500")
        expect(page.locator("main")).to_contain_text("₹500")
        log_step("TC-M02", "Daily Collection flat table submitted ₹500 -> Remaining ₹49,500")

        # --- TC-M03, TC-M04, TC-M05: Repeat loans via inline +, custom ₹700, Not Paid ₹0 ---
        page.goto(f"{FRONTEND_URL}/loans", wait_until="networkidle")
        page.locator("main table tbody tr").first.get_by_role(
            "button", name=re.compile(r"Add another loan for ರಮೇಶ್")
        ).click()
        dlg = page.locator("dialog[open]")
        expect(dlg).to_contain_text("Adding repeat loan for:")
        expect(dlg).to_contain_text("ರಮೇಶ್")
        dlg.locator("#nl-loan-amount").fill("20000")
        expect(dlg).to_contain_text("₹18,000")
        with page.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/api/v1/loans")) as create_r2:
            dlg.get_by_role("button", name="Create Loan").click()
        assert create_r2.value.status == 201
        loan2_id = create_r2.value.json()["id"]
        expect(dlg).to_be_hidden(timeout=5000)

        # Wait for list refresh so both loans appear cleanly
        expect(page.locator("main table tbody tr")).to_have_count(2, timeout=5000)
        page.locator("main table tbody tr").first.get_by_role(
            "button", name=re.compile(r"Add another loan for ರಮೇಶ್")
        ).click()
        dlg = page.locator("dialog[open]")
        expect(dlg).to_contain_text("Adding repeat loan for:")
        dlg.locator("#nl-loan-amount").fill("10000")
        expect(dlg).to_contain_text("₹9,000")
        with page.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/api/v1/loans")) as create_r3:
            dlg.get_by_role("button", name="Create Loan").click()
        assert create_r3.value.status == 201
        loan3_id = create_r3.value.json()["id"]
        expect(dlg).to_be_hidden(timeout=5000)

        # Open /daily-collection -> verify 3 independent rows
        page.goto(f"{FRONTEND_URL}/daily-collection", wait_until="networkidle")
        dc_rows = page.locator("main table tbody tr")
        expect(dc_rows).to_have_count(3)
        expect(page.locator("main table tbody")).to_contain_text("Loan #1")
        expect(page.locator("main table tbody")).to_contain_text("Loan #2")
        expect(page.locator("main table tbody")).to_contain_text("Loan #3")

        loan2_row = dc_rows.filter(has_text="₹20,000")
        loan3_row = dc_rows.filter(has_text="₹10,000")
        loan1_row = dc_rows.filter(has_text="₹50,000")
        expect(loan1_row).to_contain_text("Already Recorded")

        # Test + increment button (200 -> 400) then custom amount 700 on Loan 2
        loan2_row.get_by_role("button", name=re.compile(r"Add ₹200")).click()
        loan2_inp = loan2_row.locator("input[type='text']")
        expect(loan2_inp).to_have_value("400")
        loan2_inp.fill("700")
        expect(loan2_row).to_contain_text("Custom")

        # Toggle Not Paid (₹0) on Loan 3
        loan3_row.get_by_role("button", name=re.compile(r"Mark .* as Not Paid")).click()
        expect(loan3_row).to_contain_text("Not Paid")
        expect(loan3_row.locator("input[type='text']")).to_have_value("0")
        expect(loan3_row.locator("input[type='text']")).to_be_disabled()
        expect(loan3_row.get_by_role("button", name=re.compile(r"Restore .* as Paid"))).to_be_visible()

        page.get_by_role("button", name="Submit Daily Collection (2)").click()
        confirm_dlg = page.locator("dialog[open]")
        expect(confirm_dlg).to_contain_text("1 loan")
        expect(confirm_dlg).to_contain_text("₹700")
        expect(confirm_dlg).to_contain_text("Not Paid list (1)")
        expect(confirm_dlg).to_contain_text("Custom amounts changed from default (1)")
        confirm_dlg.get_by_role("button", name="Confirm & Save (2)").click()
        expect(loan2_row).to_contain_text("Saved", timeout=10000)
        expect(loan3_row).to_contain_text("Saved", timeout=10000)

        page.goto(f"{FRONTEND_URL}/loans", wait_until="networkidle")
        expect(page.locator("main table tbody tr").filter(has_text="₹50,000")).to_contain_text("₹49,500")
        expect(page.locator("main table tbody tr").filter(has_text="₹20,000")).to_contain_text("₹19,300")
        expect(page.locator("main table tbody tr").filter(has_text="₹10,000")).to_contain_text("₹10,000")
        log_step("TC-M03/M04/M05", f"Repeat loans ({loan2_id}, {loan3_id}), + increment, custom ₹700 & Not Paid ₹0 verified independently")

        # --- TC-M06: Backdated collection drawer on Loan 1 ---
        page.goto(f"{FRONTEND_URL}/loans/{loan1_id}", wait_until="networkidle")
        page.get_by_role("button", name="Add Backdated").click()
        bd_dlg = page.locator("dialog[open]")
        expect(bd_dlg).to_be_visible()
        bd_dlg.locator("#bd-date").fill(two_days_ago_ist)
        expect(bd_dlg.locator("#bd-loan")).to_have_value(str(loan1_id))
        expect(bd_dlg.locator("#bd-amount")).to_have_value("500", timeout=5000)
        bd_dlg.locator("#bd-reason").fill("Missed notebook entry 2 days ago")
        with page.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/api/v1/collections")) as bd_resp:
            bd_dlg.get_by_role("button", name="Save Entry").click()
        assert bd_resp.value.status == 201
        expect(bd_dlg).to_be_hidden(timeout=5000)

        expect(page.locator("main table tbody")).to_contain_text("Backdated", timeout=5000)
        expect(page.locator("main table tbody")).to_contain_text(format_date_ist_short(two_days_ago_ist))
        expect(page.locator("main table tbody")).to_contain_text(format_date_ist_short(today_ist))
        expect(page.locator("main")).to_contain_text("₹1,000")
        expect(page.locator("main")).to_contain_text("₹49,000")
        log_step("TC-M06", f"Backdated ₹500 on {two_days_ago_ist} recorded separately from {today_ist} IST; Remaining ₹49,000")

        # --- TC-M07: Completion Reconciliation (ಮಹೇಶ್) ---
        page.locator("aside").get_by_role("button", name="New Loan").click()
        dlg = page.locator("dialog[open]")
        wait_for_kannada_option_and_pick(page, "nl-name-kn", "mahesh", "ಮಹೇಶ್")
        dlg.locator("#nl-loan-date").fill(three_days_ago_ist)
        dlg.locator("#nl-loan-amount").fill("50000")
        with page.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/api/v1/loans")) as mh_resp:
            dlg.get_by_role("button", name="Create Loan").click()
        assert mh_resp.value.status == 201
        mahesh_loan_id = mh_resp.value.json()["id"]
        expect(dlg).to_be_hidden(timeout=5000)
        page.goto(f"{FRONTEND_URL}/loans/{mahesh_loan_id}", wait_until="networkidle")

        # Record ₹40,000 across 1 backdated (₹20,000) + 1 today (₹20,000)
        st1, _, _ = owner_api.request(
            "POST",
            "/api/v1/collections",
            {
                "loan_id": mahesh_loan_id,
                "collection_date": yesterday_ist,
                "status": "PAID",
                "amount": "20000.00",
                "entry_source": "BACKDATED",
                "reason": "Offline cash repayment (day 1)",
            },
            idempotency_key=f"mh-back-{uuid.uuid4().hex}",
        )
        assert st1 == 201, f"Mahesh backdated collection failed: {st1}"
        st2, _, _ = owner_api.request(
            "POST",
            "/api/v1/collections",
            {
                "loan_id": mahesh_loan_id,
                "collection_date": today_ist,
                "status": "PAID",
                "amount": "20000.00",
                "entry_source": "DAILY",
                "reason": "Offline cash repayment (today)",
            },
            idempotency_key=f"mh-today-{uuid.uuid4().hex}",
        )
        assert st2 == 201, f"Mahesh today collection failed: {st2}"

        page.reload(wait_until="networkidle")
        expect(page.locator("main")).to_contain_text("₹40,000")
        expect(page.locator("main")).to_contain_text("₹10,000")

        page.get_by_role("button", name="Mark Completed & Reconcile").click()
        comp_dlg = page.locator("dialog[open]")
        expect(comp_dlg).to_be_visible()
        expect(comp_dlg).to_contain_text("₹50,000", timeout=5000)
        expect(comp_dlg).to_contain_text("₹40,000")
        expect(comp_dlg).to_contain_text("₹10,000")
        expect(comp_dlg).to_contain_text("No fake daily collection entries")
        expect(comp_dlg).to_contain_text("not a cash entry")

        confirm_btn = comp_dlg.get_by_role("button", name="Confirm Completion")
        expect(confirm_btn).to_be_disabled()
        comp_dlg.locator("#comp-reason").fill("Full repayment received offline; reconciled.")
        expect(confirm_btn).to_be_disabled()
        comp_dlg.locator("input[type='checkbox']").check()
        expect(confirm_btn).to_be_enabled()
        with page.expect_response(lambda r: f"/api/v1/loans/{mahesh_loan_id}/complete" in r.url) as cmp_r:
            confirm_btn.click()
        assert cmp_r.value.status == 200
        expect(comp_dlg).to_be_hidden(timeout=5000)

        expect(page.locator("main")).to_contain_text("Completed")
        expect(page.locator("main")).to_contain_text("Reconciliation & Completion Adjustment")
        expect(page.locator("main")).to_contain_text("₹40,000")
        expect(page.locator("main")).to_contain_text("₹10,000")
        expect(page.locator("main")).to_contain_text("₹50,000")
        expect(page.locator("main")).to_contain_text("₹0")

        # Screenshot #5: loan-detail-reconciled.png
        page.wait_for_load_state("networkidle")
        page.screenshot(path=str(EVIDENCE_DIR / "loan-detail-reconciled.png"), full_page=True)

        # Verify removed from Daily Collection
        page.goto(f"{FRONTEND_URL}/daily-collection", wait_until="networkidle")
        expect(page.locator("main table tbody")).not_to_contain_text("ಮಹೇಶ್")

        # Verify visible in All Loans (Completed)
        page.goto(f"{FRONTEND_URL}/loans", wait_until="networkidle")
        page.get_by_role("button", name="Completed").click()
        expect(page.locator("main table tbody")).to_contain_text("ಮಹೇಶ್", timeout=5000)
        expect(page.locator("main table tbody")).to_contain_text("₹10,000")

        # Verify Dashboard separation
        page.goto(f"{FRONTEND_URL}/dashboard", wait_until="networkidle")
        assert_no_dashboard_anti_patterns(page)
        dash_text = page.locator("main").inner_text()
        assert "₹41,700" in dash_text, f"Expected ₹41,700 Recorded Collections on Dashboard: {dash_text}"
        assert "₹10,000" in dash_text, f"Expected ₹10,000 Completion Adjustments on Dashboard: {dash_text}"
        log_step("TC-M07", f"Mahesh loan {mahesh_loan_id} reconciled: ₹40k recorded + ₹10k adj = ₹50k accounted, ₹0 remaining")

        # --- Seed 2 pending borrowers for rich screenshots & TC-M09 partial-fail test ---
        st_s, _, suresh_loan = owner_api.request(
            "POST",
            "/api/v1/loans",
            {
                "new_person": {"name_kn": "ಸುರೇಶ್", "extra_name": "ಬಟ್ಟೆ ಅಂಗಡಿ", "search_alias": "suresh batte"},
                "loan_date": yesterday_ist,
                "loan_amount": "15000.00",
                "deduction_pct": "10.00",
                "default_daily_amount": "150.00",
            },
            idempotency_key=f"suresh-{uuid.uuid4().hex}",
        )
        assert st_s == 201
        suresh_loan_id = suresh_loan["id"]

        st_g, _, ganesh_loan = owner_api.request(
            "POST",
            "/api/v1/loans",
            {
                "new_person": {"name_kn": "ಗಣೇಶ್", "extra_name": "ಮಾರುಕಟ್ಟೆ", "search_alias": "ganesh market"},
                "loan_date": yesterday_ist,
                "loan_amount": "12000.00",
                "deduction_pct": "10.00",
                "default_daily_amount": "120.00",
            },
            idempotency_key=f"ganesh-{uuid.uuid4().hex}",
        )
        assert st_g == 201
        ganesh_loan_id = ganesh_loan["id"]

        # --- Capture clean Desktop Screenshots (1440x900) ---
        page.goto(f"{FRONTEND_URL}/dashboard", wait_until="networkidle")
        expect(page.locator("main")).to_contain_text("₹1,57,000")
        page.screenshot(path=str(EVIDENCE_DIR / "dashboard-desktop.png"), full_page=True)

        page.goto(f"{FRONTEND_URL}/daily-collection", wait_until="networkidle")
        expect(page.locator("main table tbody tr")).to_have_count(5)
        page.screenshot(path=str(EVIDENCE_DIR / "daily-collection-desktop.png"), full_page=True)

        page.goto(f"{FRONTEND_URL}/loans", wait_until="networkidle")
        page.get_by_role("button", name="All", exact=True).click()
        expect(page.locator("main table tbody tr")).to_have_count(6, timeout=5000)
        page.screenshot(path=str(EVIDENCE_DIR / "all-loans-desktop.png"), full_page=True)

        page.goto(f"{FRONTEND_URL}/ledger", wait_until="networkidle")
        expect(page.locator("main")).to_contain_text("Completion Adj.")
        expect(page.locator("main")).to_contain_text("₹41,700")
        expect(page.locator("main")).to_contain_text("₹10,000")
        page.screenshot(path=str(EVIDENCE_DIR / "ledger-desktop.png"), full_page=True)

        page.goto(f"{FRONTEND_URL}/reports", wait_until="networkidle")
        page.get_by_role("tab", name="Loan-wise Collection").click()
        expect(page.locator("main table tbody tr")).to_have_count(6, timeout=5000)
        page.screenshot(path=str(EVIDENCE_DIR / "reports-desktop.png"), full_page=True)
        log_step("SCREENSHOTS_DESKTOP", "Captured 6 desktop evidence PNGs (1440x900)")

        # --- Mobile 390x844 Check + daily-collection-mobile.png ---
        page.set_viewport_size({"width": 390, "height": 844})
        mobile_dc = check_mobile_table_sticky(page, "/daily-collection")
        page.screenshot(path=str(EVIDENCE_DIR / "daily-collection-mobile.png"), full_page=False)
        mobile_loans = check_mobile_table_sticky(page, "/loans")
        log_step("MOBILE_390x844", f"DC={mobile_dc} Loans={mobile_loans}")
        page.set_viewport_size({"width": 1440, "height": 900})

        # --- TC-M09: Partial failure simulation (500 on Ganesh, Suresh succeeds, Retry Failed (1)) ---
        page.goto(f"{FRONTEND_URL}/daily-collection", wait_until="networkidle")
        expect(page.get_by_role("button", name="Submit Daily Collection (2)")).to_be_visible()

        def fail_ganesh(route: Any) -> None:
            if route.request.method == "POST":
                try:
                    payload = json.loads(route.request.post_data or "{}")
                except json.JSONDecodeError:
                    payload = {}
                if payload.get("loan_id") == ganesh_loan_id:
                    route.fulfill(
                        status=500,
                        content_type="application/json",
                        body=json.dumps(
                            {
                                "error": {
                                    "code": "INTERNAL_ERROR",
                                    "message": "Simulated transient 500 error",
                                    "details": {},
                                    "request_id": "e2e-sim-500",
                                }
                            }
                        ),
                    )
                    return
            route.continue_()

        page.route("**/api/v1/collections", fail_ganesh)
        allow_expected_http_error["active"] = True
        allow_expected_http_error["codes"] = {"500"}

        page.get_by_role("button", name="Submit Daily Collection (2)").click()
        page.locator("dialog[open]").get_by_role("button", name="Confirm & Save (2)").click()

        suresh_row = page.locator("main table tbody tr").filter(has_text="ಸುರೇಶ್")
        ganesh_row = page.locator("main table tbody tr").filter(has_text="ಗಣೇಶ್")
        expect(suresh_row).to_contain_text("Saved", timeout=10000)
        expect(ganesh_row).to_contain_text("Failed", timeout=10000)
        expect(page.locator("main")).to_contain_text("1 saved · 1 failed")

        retry_btn = page.get_by_role("button", name="Retry Failed (1)").first
        expect(retry_btn).to_be_visible()

        # Lift route intercept & record strictly which loan_ids are POSTed on retry
        page.unroute("**/api/v1/collections", fail_ganesh)
        allow_expected_http_error["active"] = False
        allow_expected_http_error["codes"] = set()

        retried_loan_ids: list[int] = []

        def track_retry(req: Any) -> None:
            if req.method == "POST" and req.url.endswith("/api/v1/collections"):
                body = json.loads(req.post_data or "{}")
                retried_loan_ids.append(body.get("loan_id"))

        page.on("request", track_retry)
        with page.expect_response(
            lambda r: r.request.method == "POST" and r.url.endswith("/api/v1/collections") and r.status == 201
        ):
            retry_btn.click()
        page.remove_listener("request", track_retry)
        expect(ganesh_row).to_contain_text("Saved", timeout=10000)
        assert retried_loan_ids == [ganesh_loan_id], f"Expected retry ONLY for ganesh ({ganesh_loan_id}), got {retried_loan_ids}"

        # Confirm zero duplicates in DB via API
        for lid in (suresh_loan_id, ganesh_loan_id):
            st_d, _, detail = owner_api.request("GET", f"/api/v1/loans/{lid}")
            assert st_d == 200 and len(detail["collection_entries"]) == 1, (
                f"Duplicate or missing entry for loan {lid}: {detail}"
            )
        log_step("TC-M09", "Partial 500 kept Suresh Saved, marked Ganesh Failed, Retry Failed (1) sent ONLY Ganesh with 0 duplicates")

        # --- CSV Export & Formula Injection Neutralization ---
        st_csv_l, _, csv_loan = owner_api.request(
            "POST",
            "/api/v1/loans",
            {
                "new_person": {"name_kn": "ರವಿ", "extra_name": "=1+1", "search_alias": "ravi formula"},
                "loan_date": today_ist,
                "loan_amount": "5000.00",
                "deduction_pct": "10.00",
                "default_daily_amount": "50.00",
                "notes": "+SUM(A1:A2)",
            },
            idempotency_key=f"csv-inj-{uuid.uuid4().hex}",
        )
        assert st_csv_l == 201
        page.goto(f"{FRONTEND_URL}/reports", wait_until="networkidle")
        page.get_by_role("tab", name="Loan-wise Collection").click()
        expect(page.locator("main table tbody")).to_contain_text("ರವಿ", timeout=5000)
        with page.expect_download() as dl_info:
            page.get_by_role("button", name=re.compile(r"Export CSV")).click()
        download = dl_info.value
        dl_bytes = Path(download.path()).read_bytes()
        assert dl_bytes.startswith(b"\xef\xbb\xbf"), "CSV missing UTF-8 BOM!"
        csv_text = dl_bytes.decode("utf-8-sig")
        assert "ರವಿ" in csv_text, "Kannada name missing from CSV export!"
        assert "'=1+1" in csv_text, f"Formula injection =1+1 NOT neutralized in CSV! Sample:\n{csv_text[:1000]}"
        assert re.search(r"(?:^|,)=1\+1(?:,|\r|\n|$)", csv_text) is None, "Raw unneutralized =1+1 cell found in CSV!"
        log_step("CSV_EXPORT", f"Downloaded {download.suggested_filename} ({len(dl_bytes)} bytes), UTF-8 BOM + Kannada + '=1+1 neutralized")

        browser.close()

    # --- TC-M08: Duplicate Submission & Idempotency Replay ---
    st_dup_l, _, dup_loan = owner_api.request(
        "POST",
        "/api/v1/loans",
        {
            "new_person": {"name_kn": "ಕಿರಣ್", "extra_name": "ದುಪ್ ಟೆಸ್ಟ್", "search_alias": "kiran dup"},
            "loan_date": yesterday_ist,
            "loan_amount": "10000.00",
            "deduction_pct": "10.00",
            "default_daily_amount": "100.00",
        },
        idempotency_key=f"dup-loan-{uuid.uuid4().hex}",
    )
    assert st_dup_l == 201
    dup_id = dup_loan["id"]
    idem_k = f"idem-dup-{uuid.uuid4().hex}"
    dup_body = {
        "loan_id": dup_id,
        "collection_date": today_ist,
        "status": "PAID",
        "amount": "100.00",
        "entry_source": "DAILY",
    }
    s_first, _, d_first = owner_api.request("POST", "/api/v1/collections", dup_body, idempotency_key=idem_k)
    s_replay, h_replay, d_replay = owner_api.request("POST", "/api/v1/collections", dup_body, idempotency_key=idem_k)
    s_conflict, _, _ = owner_api.request("POST", "/api/v1/collections", dup_body, idempotency_key=f"other-{uuid.uuid4().hex}")
    assert s_first == 201
    assert s_replay in (200, 201) and h_replay.get("x-idempotent-replay") == "true", f"Replay header missing: {s_replay} {h_replay}"
    assert d_replay["entry"]["id"] == d_first["entry"]["id"]
    assert s_conflict == 409, f"Expected 409 for duplicate (loan_id, date), got {s_conflict}"
    log_step("TC-M08", "Idempotency replay returned same entry with X-Idempotent-Replay: true; duplicate date returned 409")

    # --- TC-M10: Concurrent Updates (ThreadPoolExecutor) ---
    # Race A: two simultaneous collections for same (loan_id, date) with different Idempotency-Keys
    st_ra, _, race_a = owner_api.request(
        "POST",
        "/api/v1/loans",
        {
            "new_person": {"name_kn": "ವಿಜಯ್", "extra_name": "ರೇಸ್ ಎ", "search_alias": "vijay race"},
            "loan_date": yesterday_ist,
            "loan_amount": "10000.00",
            "deduction_pct": "10.00",
            "default_daily_amount": "100.00",
        },
        idempotency_key=f"race-a-{uuid.uuid4().hex}",
    )
    assert st_ra == 201
    race_a_id = race_a["id"]

    def post_coll(loan_id: int, amount: str, key: str) -> int:
        c = ApiClient(BACKEND_URL)
        c.login(OWNER_USER, OWNER_PASS)
        st_c, _, _ = c.request(
            "POST",
            "/api/v1/collections",
            {
                "loan_id": loan_id,
                "collection_date": today_ist,
                "status": "PAID",
                "amount": amount,
                "entry_source": "DAILY",
            },
            idempotency_key=key,
        )
        return st_c

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(post_coll, race_a_id, "100.00", f"ra1-{uuid.uuid4().hex}")
        f2 = pool.submit(post_coll, race_a_id, "100.00", f"ra2-{uuid.uuid4().hex}")
        race_a_statuses = sorted([f1.result(), f2.result()])
    assert race_a_statuses == [201, 409], f"Race A expected [201, 409], got {race_a_statuses}"

    # Race B: completion vs collection simultaneously
    st_rb, _, race_b = owner_api.request(
        "POST",
        "/api/v1/loans",
        {
            "new_person": {"name_kn": "ಅಶೋಕ್", "extra_name": "ರೇಸ್ ಬಿ", "search_alias": "ashok race"},
            "loan_date": yesterday_ist,
            "loan_amount": "10000.00",
            "deduction_pct": "10.00",
            "default_daily_amount": "100.00",
        },
        idempotency_key=f"race-b-{uuid.uuid4().hex}",
    )
    assert st_rb == 201
    race_b_id = race_b["id"]
    race_b_ver = race_b["version"]

    def post_complete() -> int:
        c = ApiClient(BACKEND_URL)
        c.login(OWNER_USER, OWNER_PASS)
        st_cm, _, _ = c.request(
            "POST",
            f"/api/v1/loans/{race_b_id}/complete",
            {
                "expected_version": race_b_ver,
                "expected_recorded_collected": "0.00",
                "closure_date": today_ist,
                "reason": "Concurrent completion race test",
                "confirmed_full_repayment": True,
            },
            idempotency_key=f"rb-cmp-{uuid.uuid4().hex}",
        )
        return st_cm

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        fc1 = pool.submit(post_complete)
        fc2 = pool.submit(post_coll, race_b_id, "500.00", f"rb-col-{uuid.uuid4().hex}")
        rb_cmp_st, rb_col_st = fc1.result(), fc2.result()
    assert rb_cmp_st in (200, 409) and rb_col_st in (201, 409), f"Race B unexpected statuses: complete={rb_cmp_st}, collect={rb_col_st}"
    st_rb_check, _, rb_after = owner_api.request("GET", f"/api/v1/loans/{race_b_id}")
    assert st_rb_check == 200
    from decimal import Decimal
    rec = Decimal(rb_after["recorded_collected"])
    adj = Decimal(rb_after["completion_adjustment"])
    rem = Decimal(rb_after["remaining"])
    assert rec + adj + rem == Decimal("10000.00"), f"Race B invariant violated: {rec}+{adj}+{rem}"
    log_step("TC-M10", f"Race A={race_a_statuses}, Race B=(complete={rb_cmp_st}, collect={rb_col_st}, invariant={rec}+{adj}+{rem}=10000.00)")

    # --- TC-M11: Unauth 401, OPERATOR RBAC 403, strict money validation, zero supabase/console errors ---
    anon = ApiClient(BACKEND_URL)
    st_anon, _, _ = anon.request("GET", "/api/v1/loans", include_csrf=False)
    assert st_anon == 401, f"Expected 401 unauthenticated, got {st_anon}"

    st_op_create, _, op_created = owner_api.request(
        "POST",
        "/api/v1/auth/users",
        {
            "username": OPERATOR_USER,
            "display_name": "Son (E2E Operator)",
            "email": "e2e-op@example.com",
            "password": OPERATOR_PASS,
            "role": "OPERATOR",
            "preferred_language": "kn",
            "must_change_password": False,
        },
    )
    assert st_op_create == 201, f"Operator create failed: {st_op_create} {op_created}"
    op_api = ApiClient(BACKEND_URL)
    op_api.login(OPERATOR_USER, OPERATOR_PASS)
    st_op_loans, _, _ = op_api.request("GET", "/api/v1/loans")
    assert st_op_loans == 200
    st_op_users, _, _ = op_api.request("GET", "/api/v1/auth/users")
    st_op_settings, _, _ = op_api.request("PATCH", "/api/v1/settings", {"expected_version": 1, "business_name": "Hacked"})
    st_op_audit, _, _ = op_api.request("GET", "/api/v1/audit")
    assert st_op_users == 403, f"OPERATOR must be blocked from /auth/users: {st_op_users}"
    assert st_op_settings == 403, f"OPERATOR must be blocked from PATCH /settings: {st_op_settings}"
    assert st_op_audit == 403, f"OPERATOR must be blocked from /audit: {st_op_audit}"

    st_float, _, d_float = owner_api.request(
        "POST",
        "/api/v1/loans",
        {
            "new_person": {"name_kn": "ಟೆಸ್ಟ್"},
            "loan_date": today_ist,
            "loan_amount": 10000.5,
            "deduction_pct": "10.00",
            "default_daily_amount": "100.00",
        },
        idempotency_key=f"flt-{uuid.uuid4().hex}",
    )
    st_neg, _, _ = owner_api.request(
        "POST",
        "/api/v1/loans",
        {
            "new_person": {"name_kn": "ಟೆಸ್ಟ್"},
            "loan_date": today_ist,
            "loan_amount": "-500.00",
            "deduction_pct": "10.00",
            "default_daily_amount": "100.00",
        },
        idempotency_key=f"neg-{uuid.uuid4().hex}",
    )
    st_neg_c, _, _ = owner_api.request(
        "POST",
        "/api/v1/collections",
        {
            "loan_id": loan1_id,
            "collection_date": (date.fromisoformat(today_ist) - timedelta(days=3)).isoformat(),
            "status": "PAID",
            "amount": "-100.00",
            "entry_source": "BACKDATED",
        },
        idempotency_key=f"negc-{uuid.uuid4().hex}",
    )
    assert st_float == 400 and (d_float or {}).get("error", {}).get("code") == "INVALID_DECIMAL", (
        f"Raw float should be rejected 400 INVALID_DECIMAL, got {st_float} {d_float}"
    )
    assert st_neg in (400, 422), f"Negative loan_amount should be rejected 400/422, got {st_neg}"
    assert st_neg_c in (400, 422), f"Negative collection amount should be rejected 400/422, got {st_neg_c}"

    assert supabase_requests == [], f"Unexpected supabase.co browser requests: {supabase_requests}"
    assert page_errors == [], f"Uncaught page errors: {page_errors}"
    assert hydration_warnings == [], f"Hydration warnings detected: {hydration_warnings}"
    non_favicon_http_errs = [
        (code, url) for code, url in unexpected_http_errors if not url.endswith("/favicon.ico")
    ]
    assert non_favicon_http_errs == [], f"Unexpected HTTP >=400 errors: {non_favicon_http_errs}"
    favicon_console_errs = [
        (txt, url) for txt, url in console_errors if url.endswith("/favicon.ico") and "404" in txt
    ]
    other_console_errs = [
        (txt, url) for txt, url in console_errors if not (url.endswith("/favicon.ico") and "404" in txt)
    ]
    if favicon_console_errs:
        print(
            f"[WARN-P3] Missing /favicon.ico emitted {len(favicon_console_errs)} console 404 log(s)",
            flush=True,
        )
    assert other_console_errs == [], f"Unexpected browser console errors: {other_console_errs}"
    log_step(
        "TC-M11",
        f"Unauth=401, OPERATOR RBAC=403 (/auth/users, PATCH /settings, /audit), raw float=400 INVALID_DECIMAL, "
        f"negative loan={st_neg}/coll={st_neg_c}, 0 supabase.co requests, 0 app console errors, "
        f"0 hydration warnings, 0 pageerrors, favicon_404s={len(favicon_console_errs)}",
    )

    results["ok"] = True
    print(json.dumps({"status": "ALL_E2E_PASSED", "evidence_dir": str(EVIDENCE_DIR)}), flush=True)


if __name__ == "__main__":
    run()
