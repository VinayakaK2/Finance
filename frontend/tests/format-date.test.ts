import { describe, expect, it } from "vitest";
import {
  formatDateIst,
  formatDateTimeIst,
  formatMonthLabel,
  getTodayIst,
  isValidIsoDate,
  previousMonthRangeIst,
  shiftIsoDate,
  startOfMonthIst,
} from "@/lib/format-date";

describe("format-date (zero UTC shift IST helpers)", () => {
  it("resolves IST date across midnight rollover accurately", () => {
    // 2026-12-24 18:29:59 UTC == 2026-12-24 23:59:59 IST
    expect(getTodayIst(new Date("2026-12-24T18:29:59Z"))).toBe("2026-12-24");
    // 2026-12-24 18:30:00 UTC == 2026-12-25 00:00:00 IST
    expect(getTodayIst(new Date("2026-12-24T18:30:00Z"))).toBe("2026-12-25");
  });

  it("formats pure YYYY-MM-DD dates with zero timezone drift", () => {
    expect(formatDateIst("2026-12-24")).toBe("24 Dec 2026");
    expect(formatDateIst("2026-12-24", { includeWeekday: true })).toBe(
      "Thu, 24 Dec 2026"
    );
    expect(formatDateIst("2026-01-01", { short: true })).toBe("01 Jan");
    expect(formatDateIst(null)).toBe("—");
  });

  it("formats UTC audit timestamps in Asia/Kolkata IST", () => {
    // 16:12 UTC == 9:42 PM IST
    expect(formatDateTimeIst("2026-12-24T16:12:00Z")).toBe(
      "24 Dec 2026, 9:42 PM IST"
    );
    expect(formatDateTimeIst("2026-12-24T16:12:00Z", { omitZone: true })).toBe(
      "24 Dec 2026, 9:42 PM"
    );
  });

  it("validates calendar dates including leap years", () => {
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("24-12-2026")).toBe(false);
  });

  it("handles month labels and pure calendar arithmetic", () => {
    expect(formatMonthLabel("2026-12")).toBe("Dec 2026");
    expect(shiftIsoDate("2026-12-24", -1)).toBe("2026-12-23");
    expect(shiftIsoDate("2026-01-01", -1)).toBe("2025-12-31");
    expect(startOfMonthIst("2026-12-24")).toBe("2026-12-01");
    expect(previousMonthRangeIst("2026-01-15")).toEqual({
      from: "2025-12-01",
      to: "2025-12-31",
    });
  });
});
