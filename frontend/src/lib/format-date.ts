/**
 * IST (Asia/Kolkata, UTC+5:30) date and timestamp display helpers.
 *
 * CRITICAL: Never parse "YYYY-MM-DD" with `new Date("2026-12-24")` and format
 * via local/UTC methods, because that shifts dates across timezones.
 * Pure calendar dates stay pure string tuples until displayed.
 */

export const IST_TIMEZONE = "Asia/Kolkata";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_MONTH_RE = /^(\d{4})-(\d{2})$/;

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const istDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: IST_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const istDateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: IST_TIMEZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/**
 * Current IST business date in "YYYY-MM-DD" format.
 */
export function getTodayIst(now: Date = new Date()): string {
  // en-CA yields exact YYYY-MM-DD format cleanly across Node & browsers
  return istDateFormatter.format(now);
}

/**
 * Validate strict "YYYY-MM-DD" calendar date (including leap-year check).
 */
export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Format a pure IST business date "YYYY-MM-DD" to "24 Dec 2026"
 * (or "Thu, 24 Dec 2026" when includeWeekday is true) with ZERO timezone shift.
 */
export function formatDateIst(
  isoDate: string | null | undefined,
  options?: { includeWeekday?: boolean; short?: boolean }
): string {
  if (!isoDate) return "—";
  const match = ISO_DATE_RE.exec(isoDate.trim());
  if (!match) return isoDate;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return isoDate;

  const dayStr = String(day).padStart(2, "0");
  const monthStr = SHORT_MONTHS[month - 1];

  if (options?.short) {
    return `${dayStr} ${monthStr}`;
  }

  if (options?.includeWeekday) {
    // Use UTC weekday solely for the pure (Y, M, D) calendar tuple
    const weekday = SHORT_WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
    return `${weekday}, ${dayStr} ${monthStr} ${year}`;
  }

  return `${dayStr} ${monthStr} ${year}`;
}

/**
 * Format a month key "YYYY-MM" to "Dec 2026".
 */
export function formatMonthLabel(isoMonth: string | null | undefined): string {
  if (!isoMonth) return "—";
  const match = ISO_MONTH_RE.exec(isoMonth.trim());
  if (!match) return isoMonth;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return isoMonth;
  return `${SHORT_MONTHS[month - 1]} ${year}`;
}

/**
 * Format an audit UTC ISO timestamp (e.g. "2026-12-24T16:12:00Z")
 * in Asia/Kolkata as "24 Dec 2026, 9:42 PM IST".
 */
export function formatDateTimeIst(
  isoTimestamp: string | null | undefined,
  options?: { omitZone?: boolean }
): string {
  if (!isoTimestamp) return "—";
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;

  const parts = istDateTimeFormatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";

  const day = get("day");
  const month = get("month");
  const year = get("year");
  const hour = get("hour");
  const minute = get("minute");
  const dayPeriod = get("dayPeriod").toUpperCase();

  const formatted = `${day} ${month} ${year}, ${hour}:${minute} ${dayPeriod}`;
  return options?.omitZone ? formatted : `${formatted} IST`;
}

/**
 * Return an ISO date string N calendar days before a given "YYYY-MM-DD" date
 * using pure UTC calendar arithmetic on the date tuple.
 */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const match = ISO_DATE_RE.exec(isoDate);
  if (!match) return isoDate;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  d.setUTCDate(d.getUTCDate() + deltaDays);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function startOfMonthIst(isoDate: string): string {
  const match = ISO_DATE_RE.exec(isoDate);
  if (!match) return isoDate;
  return `${match[1]}-${match[2]}-01`;
}

export function previousMonthRangeIst(todayIst: string): { from: string; to: string } {
  const match = ISO_DATE_RE.exec(todayIst);
  if (!match) return { from: todayIst, to: todayIst };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDayPrev = new Date(Date.UTC(year, month - 1, 0));
  const y = lastDayPrev.getUTCFullYear();
  const m = String(lastDayPrev.getUTCMonth() + 1).padStart(2, "0");
  const d = String(lastDayPrev.getUTCDate()).padStart(2, "0");
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` };
}
