/**
 * Exact INR currency formatting and integer-paise math helpers.
 *
 * Financial rule: NEVER use binary floating-point (Number / parseFloat) for
 * money parsing, arithmetic, or formatting. All values on the wire are exact
 * decimal strings (e.g. "50000.00"), converted directly to BigInt paise
 * (1 rupee = 100n paise) when doing client-side display formatting or clearly
 * labeled non-authoritative previews.
 */

const DECIMAL_RE = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;
const RUPEE_INPUT_RE = /^(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parse a backend decimal money string (e.g. "50000.00", "500.5", "-4500.00")
 * into signed BigInt paise. Returns null if the input is empty or malformed.
 */
export function parseMoneyToPaise(raw: string | null | undefined): bigint | null {
  if (raw == null) return null;
  const cleaned = raw.trim().replaceAll(",", "").replace(/^₹\s*/, "");
  if (!cleaned) return null;

  const match = DECIMAL_RE.exec(cleaned);
  if (!match) return null;

  const sign = match[1] === "-" ? -1n : 1n;
  const whole = BigInt(match[2]);
  const fracRaw = match[3] ?? "";
  const frac = BigInt(fracRaw.padEnd(2, "0"));
  return sign * (whole * 100n + frac);
}

/**
 * Parse user-typed rupee text (non-negative, max 2 decimal places).
 * Strips commas and leading ₹ symbol.
 */
export function parsePositiveRupeeInput(raw: string): bigint | null {
  const cleaned = raw.trim().replaceAll(",", "").replace(/^₹\s*/, "");
  if (!cleaned) return null;
  const match = RUPEE_INPUT_RE.exec(cleaned);
  if (!match) return null;
  const whole = BigInt(match[1]);
  const frac = BigInt((match[2] ?? "").padEnd(2, "0"));
  return whole * 100n + frac;
}

/**
 * Parse a non-negative percentage string (e.g. "10", "10.5", "1.25")
 * into basis-points-scaled integer (1% = 100n, i.e. 2 decimal precision).
 */
export function parsePercentToBps(raw: string): bigint | null {
  const cleaned = raw.trim().replace(/%$/, "").trim();
  if (!cleaned) return null;
  const match = RUPEE_INPUT_RE.exec(cleaned);
  if (!match) return null;
  const whole = BigInt(match[1]);
  const frac = BigInt((match[2] ?? "").padEnd(2, "0"));
  return whole * 100n + frac;
}

/**
 * Convert signed BigInt paise back to a canonical 2-decimal wire string
 * (e.g. 5000000n -> "50000.00", -450050n -> "-4500.50").
 */
export function paiseToWireString(paise: bigint): string {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

/**
 * Group non-negative integer digits using the Indian numbering system:
 * last 3 digits, then pairs of 2 (e.g. "1250000" -> "12,50,000").
 */
export function groupIndianDigits(digits: string): string {
  const clean = digits.replace(/^0+(?=\d)/, "");
  if (clean.length <= 3) return clean;
  const lastThree = clean.slice(-3);
  const rest = clean.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${groupedRest},${lastThree}`;
}

/**
 * Format an exact decimal string (or BigInt paise) as Indian Rupees.
 * - Whole rupees omit ".00" (e.g. "50000.00" -> "₹50,000")
 * - Non-zero paise stay exact (e.g. "50000.50" -> "₹50,000.50")
 * - Zero displays "₹0"
 * - Null/undefined displays "—"
 */
export function formatInr(
  value: string | bigint | null | undefined,
  options?: { forceDecimals?: boolean; fallback?: string }
): string {
  const fallback = options?.fallback ?? "—";
  if (value === null || value === undefined || value === "") return fallback;

  const paise = typeof value === "bigint" ? value : parseMoneyToPaise(value);
  if (paise === null) return fallback;

  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const whole = abs / 100n;
  const frac = abs % 100n;
  const groupedWhole = groupIndianDigits(whole.toString());

  const showFrac = options?.forceDecimals || frac !== 0n;
  const fracStr = showFrac ? `.${frac.toString().padStart(2, "0")}` : "";
  return `${negative ? "−" : ""}₹${groupedWhole}${fracStr}`;
}

/**
 * Format a numeric value with Indian grouping WITHOUT the ₹ symbol
 * (for MoneyInput blur display).
 */
export function formatRupeeInputDisplay(value: string | bigint | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  const paise = typeof value === "bigint" ? value : parseMoneyToPaise(value);
  if (paise === null || paise < 0n) return typeof value === "string" ? value : "";
  const whole = paise / 100n;
  const frac = paise % 100n;
  const groupedWhole = groupIndianDigits(whole.toString());
  return frac !== 0n
    ? `${groupedWhole}.${frac.toString().padStart(2, "0")}`
    : groupedWhole;
}

/**
 * Convert non-negative BigInt paise to an exact editable rupee string without
 * truncating fractional paise (e.g. 75938n -> "759.38", 50000n -> "500").
 */
export function paiseToPlainRupeeInput(paise: bigint): string {
  const safe = paise < 0n ? 0n : paise;
  const whole = safe / 100n;
  const frac = safe % 100n;
  return frac === 0n
    ? whole.toString()
    : `${whole.toString()}.${frac.toString().padStart(2, "0")}`;
}

/**
 * Format a signed rupee delta for audit/correction logs (e.g. "+₹500", "−₹4,500", "₹0").
 */
export function formatSignedInr(value: string | bigint | null | undefined): string {
  const paise = typeof value === "bigint" ? value : parseMoneyToPaise(value);
  if (paise === null) return "—";
  if (paise > 0n) return `+${formatInr(paise)}`;
  return formatInr(paise);
}

/**
 * Format percentage string cleanly without floats:
 * - "30.00" -> "30%"
 * - "37.60" -> "37.6%"
 * - "37.65" -> "37.65%"
 * - null -> "—"
 */
export function formatPct(raw: string | null | undefined): string {
  if (raw == null || raw === "") return "—";
  const cleaned = raw.trim().replace(/%$/, "");
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) return "—";
  const sign = match[1] === "-" ? "−" : "";
  const whole = match[2].replace(/^0+(?=\d)/, "");
  const fracTrimmed = (match[3] ?? "").replace(/0+$/, "");
  return fracTrimmed ? `${sign}${whole}.${fracTrimmed}%` : `${sign}${whole}%`;
}

export function addMoney(a: string, b: string): string {
  const pa = parseMoneyToPaise(a) ?? 0n;
  const pb = parseMoneyToPaise(b) ?? 0n;
  return paiseToWireString(pa + pb);
}

export function subtractMoney(a: string, b: string): string {
  const pa = parseMoneyToPaise(a) ?? 0n;
  const pb = parseMoneyToPaise(b) ?? 0n;
  return paiseToWireString(pa - pb);
}

export function compareMoney(a: string | bigint, b: string | bigint): number {
  const pa = typeof a === "bigint" ? a : (parseMoneyToPaise(a) ?? 0n);
  const pb = typeof b === "bigint" ? b : (parseMoneyToPaise(b) ?? 0n);
  if (pa < pb) return -1;
  if (pa > pb) return 1;
  return 0;
}

/**
 * ROUND_HALF_UP integer division for non-negative BigInt numerator & denominator.
 */
function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  return remainder * 2n >= denominator ? quotient + 1n : quotient;
}

export interface LoanPreview {
  loanAmountPaise: bigint;
  deductionAmountPaise: bigint;
  deductionPctDisplay: string;
  disbursedAmountPaise: bigint;
  suggestedDailyPaise: bigint;
  isValid: boolean;
}

/**
 * Non-authoritative display preview for the New Loan form using exact BigInt paise
 * math (zero JS floats). Always labeled clearly in UI as an estimate verified by
 * the backend on save.
 */
export function computeLoanPreview(params: {
  loanAmountRaw: string;
  deductionMode: "PERCENT" | "AMOUNT";
  deductionValueRaw: string;
  dailyRulePctRaw?: string;
}): LoanPreview | null {
  const loanAmountPaise = parsePositiveRupeeInput(params.loanAmountRaw);
  if (loanAmountPaise === null || loanAmountPaise <= 0n) return null;

  let deductionAmountPaise = 0n;
  let deductionPctDisplay = "0%";

  if (params.deductionMode === "PERCENT") {
    const bps = parsePercentToBps(params.deductionValueRaw);
    if (bps === null) return null;
    // 100.00% = 10000n bps
    deductionAmountPaise = divRoundHalfUp(loanAmountPaise * bps, 10000n);
    deductionPctDisplay = formatPct(params.deductionValueRaw);
  } else {
    const flat = parsePositiveRupeeInput(params.deductionValueRaw);
    if (flat === null) return null;
    deductionAmountPaise = flat;
    const pctBps = divRoundHalfUp(flat * 10000n, loanAmountPaise);
    const whole = pctBps / 100n;
    const frac = (pctBps % 100n).toString().padStart(2, "0");
    deductionPctDisplay = formatPct(`${whole.toString()}.${frac}`);
  }

  const dailyBps = parsePercentToBps(params.dailyRulePctRaw ?? "1.00") ?? 100n;
  const rawDailyPaise = divRoundHalfUp(loanAmountPaise * dailyBps, 10000n);
  // Default suggested daily amount rounds to whole rupees cleanly if >= ₹1
  const suggestedDailyRupees = divRoundHalfUp(rawDailyPaise, 100n);
  const suggestedDailyPaise =
    suggestedDailyRupees > 0n ? suggestedDailyRupees * 100n : rawDailyPaise;

  const isValid =
    deductionAmountPaise >= 0n && deductionAmountPaise < loanAmountPaise;
  const disbursedAmountPaise = isValid ? loanAmountPaise - deductionAmountPaise : 0n;

  return {
    loanAmountPaise,
    deductionAmountPaise,
    deductionPctDisplay,
    disbursedAmountPaise,
    suggestedDailyPaise,
    isValid,
  };
}

/**
 * Strip formatting characters for clean raw editing inside MoneyInput on focus.
 */
export function stripMoneyFormatting(raw: string): string {
  return raw.replaceAll(",", "").replace(/^₹\s*/, "").trim();
}
