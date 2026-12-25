# Design System — Finance Ledger & Daily Collection Management System

> **Status:** Design Specification (Stage B) — No application code implemented yet.
> **Target Audience:** Non-technical finance business owner (reads Kannada) & operator (son recording daily collections at night on laptop or mobile).
> **Product Feel:** Calm, crisp, trustworthy, lightweight paper-ledger SaaS tool. Zero visual noise, zero gimmicks.

---

## 1. Design Philosophy & Hard Constraints

This design system prioritizes **speed of nightly entry, scannability of rupee figures, Kannada legibility, and financial honesty**.

### Strict Product & Visual Rules (Derived from User Feedback)

| Rule | Mandatory Standard | Explicitly Prohibited |
| :--- | :--- | :--- |
| **Layout Structure** | Strict semantic **table/row layout** on Daily Collection, All Loans, Ledger, and Reports. | **NO card grids** or stacked cards for loan/collection rows (including on mobile — use horizontal scroll + sticky Borrower column). |
| **Dashboard Visuals** | **Plain-text financial summary** (e.g., `Collected: ₹15,000  Remaining: ₹35,000  Collection: 30%`). | **NO progress bars**, **NO radial gauges**, **NO decorative charts/graphs**, **NO bloated hero KPI cards**, **NO "Today's Collection" section**. |
| **Navigation** | **EXACT 6 items:** `Dashboard`, `Daily Collection`, `All Loans`, `Ledger`, `Reports`, `Settings`. | **NO `People Management` page**, **NO separate `Completed Loans` top-level nav item** (use filter in All Loans & report in Reports). |
| **Loan Creation** | Single **`+ New Loan`** flow (inline new borrower or select existing) + **`+` quick icon** next to borrower name for repeat loans. | **NO separate `Add Person` button/page**. |
| **Daily Status Toggle** | **Default = `Paid`** with prefilled default daily amount. Operator only selects **`Not Paid`** (sets day amount to `₹0`). | **NO mandatory clicking "Paid" on every row**; **NO manual date entry per row**. |
| **Persistence Feedback** | Independent per-row save status (`Saved` / `Failed` / `Retry` / `Already Recorded`). | **NO all-or-nothing batch rollback messaging** — failed row must never hide or revert saved rows. |
| **Completion Honesty** | Separate **Completion Adjustment** record labeled `"Not a cash entry"`. | **NO fake daily collection entries**, **NO fake interest rows**, **NO duration-based balance math**. |
| **Language & Input** | English UI chrome + **Kannada Unicode** borrower names + built-in **offline English→Kannada phonetic transliteration**. | **NO Latin-only name validation**; **NO external network dependency** for basic Kannada typing. |

### Color Scheme Posture

- **Light-only v1** (`color-scheme: light`). Paper-ledger aesthetic delivers the highest legibility for Kannada script (complex vowel signs and subscript *ottaksharas*) and dense tabular rupee columns under typical indoor night lighting.
- Semantic tokens use CSS custom properties (`:root`) so future theme extensions remain possible without refactoring components.

---

## 2. Color Palette & Contrast Tokens

All foreground/background pairs meet **WCAG 2.1 AA** (`>= 4.5:1` for normal text, `>= 3:1` for large text and non-text UI borders/focus rings).

### 2.1 Neutrals & Surfaces

| Token | CSS Variable | Hex | Usage | Contrast Check |
| :--- | :--- | :--- | :--- | :--- |
| App Canvas | `--color-bg-canvas` | `#F8FAFC` | Outer page backdrop, sidebar rail | — |
| Surface | `--color-bg-surface` | `#FFFFFF` | Tables, inputs, modals, summary strips | Base |
| Surface Subtle | `--color-bg-subtle` | `#F1F5F9` | Table header (`<thead>`), read-only fields, active row tint | — |
| Row Hover | `--color-bg-hover` | `#F1F5F9` | Clickable row hover state | — |
| Selected / Sticky | `--color-bg-sticky` | `#FFFFFF` | Sticky columns & sticky footers (opaque required) | — |
| Border Subtle | `--color-border-subtle` | `#E2E8F0` | Horizontal table row dividers, section rules | Decorative |
| Border Control | `--color-border-control` | `#64748B` | Text inputs, selects, checkboxes, untoggled controls | `4.8:1` on `#FFFFFF` (passes `3:1` non-text AA) |
| Border Hover | `--color-border-strong` | `#334155` | Control hover/active border | `10.4:1` on `#FFFFFF` |
| Text Primary | `--color-text-primary` | `#0F172A` | Headings, Kannada names, rupee figures, table body | `17.9:1` on `#FFFFFF` |
| Text Secondary | `--color-text-secondary` | `#334155` | Labels, extra names, column headers, timestamps | `10.4:1` on `#FFFFFF` |
| Text Muted | `--color-text-muted` | `#475569` | Helper text, disabled-value readouts, default hints | `7.6:1` on `#FFFFFF` |
| Text Disabled | `--color-text-disabled` | `#64748B` | Superseded/read-only muted values (still readable!) | `4.8:1` on `#FFFFFF` |

> **Why `#64748B` for input borders?** Lighter slate borders (`#CBD5E1`/`#E2E8F0`) fail WCAG 1.4.11 non-text contrast (`3:1`) for form boundaries and make inputs hard to spot for non-technical users.

### 2.2 Brand & Action Accents

| Token | CSS Variable | Hex | Usage | Contrast Check |
| :--- | :--- | :--- | :--- | :--- |
| Primary Action | `--color-action-primary` | `#1E3A5F` | Primary buttons (`Submit Daily Collection`, `Save Loan`), active nav border/text | `11.5:1` (`#FFFFFF` text) |
| Primary Hover | `--color-action-primary-hover` | `#152A45` | Hover state for primary buttons | `14.5:1` (`#FFFFFF` text) |
| Interactive Link / Focus | `--color-accent-blue` | `#1D4ED8` | Focus rings, clickable links, active sort indicator, `+` icon hover | `6.7:1` on `#FFFFFF` |
| Active Nav Bg | `--color-nav-active-bg` | `#EFF6FF` | Subtle highlight behind active sidebar link | `#1E3A5F` text = `10.6:1` |

### 2.3 Semantic Status Colors (Paired with Text + Icon — Never Color Alone)

| Semantic State | Text Hex | Bg Hex | Border Hex | Contrast (Text on Bg) | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Paid / Active / Saved** | `#047857` | `#ECFDF5` | `#6EE7B7` | `5.2:1` | `Paid`, `Active`, `Saved` row state |
| **Not Paid / Warning / Custom** | `#92400E` | `#FFFBEB` | `#F59E0B` | `6.8:1` | `Not Paid`, `Backdated Mode` banner, duplicate-name warning, `Custom` amount note |
| **Failed / Error / Destructive** | `#B91C1C` | `#FEF2F2` | `#EF4444` | `5.9:1` | `Failed`, validation errors, `Overpayment`, destructive actions |
| **Completed / Adjustment** | `#3730A3` | `#EEF2FF` | `#A5B4FC` | `8.9:1` | `Completed`, `Completion Adjustment`, reconciliation callout |
| **Neutral / Recorded / Superseded** | `#334155` | `#F1F5F9` | `#94A3B8` | `9.5:1` | `Already Recorded`, `Backdated` badge, `Correction`, `Superseded` |

### 2.4 Focus Ring & Forced Colors Mode

```css
:where(a:any-link, button, input, select, textarea, [tabindex="0"]):focus-visible {
  outline: 2px solid var(--color-accent-blue);
  outline-offset: 2px;
}

@media (forced-colors: active) {
  :where(a:any-link, button, input, select, textarea, [tabindex="0"]):focus-visible {
    outline: 2px solid Highlight;
  }
}
```

- Always use `:focus-visible` (never `:focus` without `:focus-visible` unless matching native behavior).
- Never use `outline: none` without a `3:1+` replacement outline.

---

## 3. Typography & Indian Numbering System

### 3.1 Font Stack

Loaded via `next/font/google` with `display: "swap"`, `latin` and `kannada` subsets (and self-hosted fallback during build if needed):

```css
--font-sans: var(--font-inter), "Noto Sans Kannada", "Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
--font-kannada: var(--font-noto-sans-kannada), "Noto Sans Kannada", "Tunga", "Nirmala UI", sans-serif;
--font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; /* internal IDs only */
```

- **Language Tagging (`lang`):** Root `<html lang="en">`. Wrap all Kannada borrower names, Kannada extra names, and Kannada transliteration candidates in `lang="kn"` with `font-family: var(--font-kannada)` so screen readers switch pronunciation cleanly and glyph shaping stays crisp.
- **Kannada Vertical Metrics:** Kannada script has tall top vowel signs (*talakattu*, *dirgha*) and bottom subscript consonants (*ottaksharas*). Always give Kannada text elements a minimum `line-height: 1.5` (table cells) to `1.6` (headings/inputs) and avoid tight `overflow: hidden` heights that clip conjuncts!

### 3.2 Type Scale

| Role | Size (`rem` / `px`) | Weight | Line Height | Tracking | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Page Title (`<h1>`) | `1.375rem` (`22px`) | `600` | `1.35` | `-0.015em` | One `<h1>` per page; `1.5` if contains Kannada |
| Section Heading (`<h2>`) | `1rem` (`16px`) | `600` | `1.4` | `-0.01em` | Sentence case |
| Subheading / Group (`<h3>`) | `0.875rem` (`14px`) | `600` | `1.45` | `0` | Form sections, modal subsections |
| Body / Table Cell | `0.875rem` (`14px`) | `400` | `1.5` | `0` | `14px` base table readability |
| Borrower Name (Kannada) | `0.9375rem` (`15px`) | `600` | `1.55` | `0` | Slightly larger than Latin cells for clear reading |
| Extra Name (Kannada/Latin) | `0.75rem` (`12px`) | `400` | `1.5` | `0` | Secondary line below borrower name (`#334155`) |
| Summary Numeric Value | `1.25rem` (`20px`) | `600` | `1.3` | `-0.01em` | Plain-text Dashboard figures (`tabular-nums`) |
| Form Input Text | `1rem` (`16px` mobile) / `0.875rem` (`14px` desktop) | `500` | `1.5` | `0` | `max(1rem, 1em)` on coarse pointers prevents iOS auto-zoom |
| Table Header (`<th>`) | `0.75rem` (`12px`) | `600` | `1.35` | `0.02em` | Subtle uppercase optional or crisp sentence case (`#334155`) |
| Badge / Status Pill | `0.75rem` (`12px`) | `600` | `1.2` | `0.01em` | Always short 1–2 words |
| Helper / Audit Meta | `0.75rem` (`12px`) | `400` | `1.45` | `0` | Timestamps, reasons, IST markers |

### 3.3 Numeric Precision & INR Formatting Rules

**MANDATORY CSS for EVERY number, currency, date, percentage, row index, and count:**

```css
.num {
  font-variant-numeric: tabular-nums lining-nums;
  font-feature-settings: "tnum" 1, "lnum" 1;
}
```

| Formatting Rule | Correct Example | Incorrect Example |
| :--- | :--- | :--- |
| Indian numbering grouping (`en-IN`) | `₹1,00,000`, `₹12,50,000`, `₹50,000` | `₹100,000`, `$50,000`, `Rs 50000` |
| Currency symbol placement | `₹500` (no space) | `₹ 500`, `500 INR` |
| Whole-rupee display (paise = `00`) | `₹50,000` | `₹50,000.00` (clutters daily entry!) |
| Non-zero paise (if policy allows) | `₹50,000.50` | `₹50,001` (never silently round display away from DB!) |
| Zero / Not Paid amount | `₹0` | `—`, `null`, empty |
| No data / Not applicable (e.g., Adjustment on active loan) | `—` (`aria-label="None"`) | `₹0` (keep `₹0` for actual zero payment, `—` for N/A) |
| Signed diff in audit/correction logs | `+₹500`, `-₹500` | `₹500` without sign |
| Percentages (plain text only) | `30%`, `37.6%`, `100%` | Show 1 decimal only when non-integer; never show `30.0%` |
| Dates (UI display, IST) | `24 Dec 2026` | `12/24/2026` (ambiguous US format!) |
| Timestamps (Audit `created_at` in IST) | `24 Dec 2026, 9:42 PM IST` | `2026-12-24T16:12:00Z` |
| CSV Export format | Raw numeric (`50000.00`), ISO date (`2026-12-24`), formula-sanitized strings | `₹50,000` (breaks Excel math) |

> **Rule:** Frontend **never** calculates authoritative financial balances, remaining amounts, percentages, or completion adjustments using JavaScript floating-point math (`number`). Display values come directly from backend API responses (exact `Decimal`/paise math). Client-side live previews in New Loan / Correction drawers are clearly marked *"Preview — verified on save"* and use exact integer-paise math or call the backend preview endpoint.

---

## 4. Spacing, Density & Layout Grid

### 4.1 Spacing Scale (4px Base)

| Token | Value | Primary Usage |
| :--- | :--- | :--- |
| `--space-1` | `4px` | Icon-to-text gap, label-to-input tight gap (Gestalt proximity) |
| `--space-2` | `8px` | Inline button gap, compact cell padding Y, badge gaps |
| `--space-3` | `12px` | Default table cell padding X, toolbar element spacing |
| `--space-4` | `16px` | Page gutter (mobile), section internal padding, form field stack gap |
| `--space-5` | `20px` | Modal inner padding, drawer padding |
| `--space-6` | `24px` | Page gutter (desktop), vertical rhythm between page sections |
| `--space-8` | `32px` | Major layout separation (e.g., Login card padding) |

### 4.2 Radius & Elevation

- **Border radius:** Restrained crisp ledger geometry:
  - Inputs / buttons / small cards: `6px` (`--radius-md`)
  - Modals / drawers / popovers: `8px` (`--radius-lg`)
  - Status badges / pills: `9999px` (`--radius-full`) or `4px` subtle tag
  - Table outer frame: `6px` (`1px solid #E2E8F0`)
- **Shadows:** Flat-first! Borders define hierarchy on the page canvas. Use shadows ONLY for floating layers (`popover`, `dialog`, sticky column edge scroll hint):
  - Popover / dropdown: `0 4px 12px rgb(15 23 42 / 0.08)`
  - Modal dialog: `0 16px 40px rgb(15 23 42 / 0.16)`
  - Sticky column scroll divider: `4px 0 6px -4px rgb(15 23 42 / 0.12)`

### 4.3 Compact Density Guidelines

| Context | Desktop (`>= 1024px`) | Mobile / Coarse Pointer (`< 640px` / `pointer: coarse`) |
| :--- | :--- | :--- |
| Standard Read-only Table Row (`All Loans`, `Ledger`, `Reports`) | `44px` min-height (`8px 12px` padding) | `48px` min-height (`10px 10px` padding) |
| Fast-Entry Table Row (`Daily Collection`) | `52px` min-height (fits input + extra name cleanly) | `56px` min-height (prevents mis-taps at night) |
| Text / Money Input Height | `36px` (inline table) / `40px` (forms) | `48px`–`52px` |
| Standard Button Height | `36px` (toolbar/row) / `40px` (primary CTA) | `44px`–`48px` |
| Icon Action Button (`+` Repeat Loan) | `32px × 32px` (target `>= 24px` WCAG 2.5.8) | `44px × 44px` |

### 4.4 Application Frame & Breakpoints

- **Desktop (`>= 1024px`):** Fixed slim left sidebar (`220px` wide) + fluid main content area (`max-width: 1440px`, `padding: 24px`) + top header bar (`52px`).
- **Tablet (`640px–1023px`):** Collapsible sidebar drawer (or slim `64px` icon rail with tooltips? Prefer collapsible drawer so full 6 English labels stay visible and unambiguous for non-technical users!).
- **Mobile (`< 640px`):** Single top header bar (`52px`) with `[≡ Menu]` drawer containing all **6 exact navigation items**, plus page title and date badge. Forms use single-column stack (`max-width: 100%`). Tables remain true tables inside scrollable regions with sticky Borrower column.

---

## 5. Component Specifications

### 5.1 Data Table Anatomy

Built with **TanStack Table** rendering **semantic HTML `<table>`** — never `div` grids!

```html
<div tabindex="0" role="region" aria-labelledby="table-caption-id" class="table-wrapper">
  <table>
    <caption id="table-caption-id" class="visually-hidden">All Loans ledger</caption>
    <thead>
      <tr>
        <th scope="col" class="sticky-col">Borrower</th>
        <th scope="col" aria-sort="descending" data-type="number">
          <button type="button">Loan Amt</button>
        </th>
        ...
      </tr>
    </thead>
    <tbody>
      <tr>
        <th scope="row" class="sticky-col">
          <span lang="kn">ರಮೇಶ್</span>
          ...
        </th>
        <td class="num align-end">₹50,000</td>
        ...
      </tr>
    </tbody>
  </table>
</div>
```

- **Sticky behavior:** `<thead>` sticky at `inset-block-start: 0` (`z-index: 2`); first column (`Borrower`) sticky at `inset-inline-start: 0` (`z-index: 1`, opaque `#FFFFFF` background, corner cell `thead th.sticky-col` has `z-index: 3`).
- **Alignment:**
  - Text / Names / Status / Notes: Left-aligned (`text-align: start`).
  - Currency / Counts / Percentages / Row index: Right-aligned (`text-align: end`, `.num`).
  - Row action buttons: Right-aligned or fixed compact column.
- **Sorting (`sortable-table` pattern):**
  - Sortable `<th scope="col">` contains a native `<button type="button">` filling the cell (`min-height: 24px`), with `aria-description="Sortable"`.
  - Apply `aria-sort="ascending"` or `aria-sort="descending"` on the **active `<th>` only** (remove from all others; never `"none"`).
  - Decorative chevron icon uses `aria-hidden="true"`, driven by `th[aria-sort]`.
  - Single visually hidden `role="status"` element announces `"Sorted by Loan Amt, descending, 24 rows"` — never put `aria-live` on the `<table>` itself!
  - Compare numbers/currency/dates by raw numeric/ISO value, text by `Intl.Collator('kn-IN', { numeric: true, sensitivity: 'base' })`.
- **Dividers:** Crisp `1px solid #E2E8F0` bottom border only (no heavy grid boxes). Subtle zebra tint disabled by default so status/error row highlights stand out unmistakably.
- **Long text overflow:** Extra names truncate cleanly with ellipsis (`max-width: 200px`) on single line; full text visible on Loan Detail and hover title/tooltip fallback. Never clip Kannada conjuncts vertically.
- **Mobile rule:** Wrap in `overflow-x: auto` with `container-type: inline-size`. **Do NOT transform `<tr>` into stacked cards on `< 600px`!** Show a subtle horizontal scroll fade on the right edge and compact caption hint (`"Scroll table sideways to see all columns →"`).

### 5.2 Buttons

| Variant | Visual Style | Height (Desktop / Touch) | Usage |
| :--- | :--- | :--- | :--- |
| **Primary** | Fill `#1E3A5F`, text `#FFFFFF`, border transparent | `40px` / `48px` | `Submit Daily Collection`, `Create Loan`, `Confirm & Save`, `Sign In` |
| **Secondary** | Fill `#FFFFFF`, text `#0F172A`, border `1px solid #64748B` | `36px` / `44px` | `Backdated Entry`, `Export CSV`, `Cancel`, `Retry` |
| **Ghost / Subtle** | Fill transparent, text `#1E3A5F`, hover bg `#EFF6FF` | `32px` / `44px` | Table toolbar actions, `Undo`, `View History` |
| **Repeat-Loan `+` Icon** | Square `32px` (`44px` touch), border `1px solid #CBD5E1`, hover border `#1D4ED8`, text `#1E3A5F` | `32px` / `44px` | Inline next to borrower name in All Loans / Loan Detail (`aria-label="Add another loan for {name}"`) |
| **Danger** | Fill `#B91C1C`, text `#FFFFFF` | `40px` / `48px` | Deactivate user, irreversible confirmation actions |
| **In-Flight Disabled** | Opacity `0.65`, `aria-disabled="true"` / `disabled`, inline spinner (`14px`) + verb change (`"Saving…"`) | Same | Prevents double-click submissions |

- **Form submit button rule:** Do NOT disable primary submit solely because fields are empty/invalid on standard forms (let user click Submit → focus moves to first error). **Exception:** Reconciliation checkbox modal may keep `Confirm Completion` visibly disabled until the explicit repayment checkbox is checked + reason entered, with helper text directly below explaining why. ALWAYS disable during an in-flight API call!

### 5.3 Inputs & Form Controls

- Always pair `<label for="id">` above text/money/date/select inputs (`gap: 4px` between label and input; `gap: 16px` between fields — Gestalt proximity rule). Never rely on `placeholder` as the only label.
- **Rupee Money Input (`MoneyInput`):**
  - Use `<input type="text" inputmode="decimal" autocomplete="off" autocorrect="off" spellcheck="false">` — **DO NOT use `type="number"`** (prevents accidental mouse-wheel scrolling from changing ₹500 to ₹499 and hides spinner clutter!).
  - Fixed leading `₹` prefix (`aria-hidden="true"` inside visual box, `"in rupees"` in label/description).
  - Right-aligned `.num` text.
  - Inline sanitization: strips commas on focus/input while allowing Indian grouping display on blur (`50000` ↔ `50,000`). Rejects negative values unless explicitly flagged.
  - **Daily Collection Amount Cell Variant:** Prefilled with default daily installment (e.g., `500`), paired immediately on its right with a compact **`+`** increment button (`aria-label="Add ₹500 for ರಮೇಶ್"` — adds exactly 1× that loan's `default_daily_amount`, e.g. `500 → 1,000 → 1,500`)!
- **Validation Timing Matrix:**
  - `input`: **Clear** existing error only as user fixes it (never scold mid-typing).
  - `blur`: **Validate** touched field and show inline error below with `aria-invalid="true"` + `aria-describedby`.
  - `submit`: **Block** invalid submit and move focus to first invalid field (or error summary banner with jump links).
- **Search bars:** Wrap in semantic `<search><form>` with `<input type="search" autocorrect="off" autocapitalize="none" spellcheck="false">` + clear `×` button.

### 5.4 Paid / Not Paid Fast-Entry Row Control

Designed specifically for the owner's nightly workflow (*"only 4–5 people didn't pay; clicking Paid on 20 rows wastes time"*):

| State | Visual Display | Amount Input Behavior | Interactive Control | Keyboard |
| :--- | :--- | :--- | :--- | :--- |
| **Default (`Paid`)** | Subtle green badge `● Paid` (or `● Paid · Custom` amber-tinted text if amount ≠ default) | Enabled, prefilled with `default_daily_amount` (e.g. `₹500`) | Compact outlined button **`Not Paid`** (`aria-pressed="false"`, `aria-label="Mark ರಮೇಶ್ as Not Paid"`) | `Tab` + `Space`/`Enter` |
| **Toggled (`Not Paid`)** | Amber badge `⊘ Not Paid` | Locked read-only displaying `₹0` (previous entered amount preserved in draft memory!) | Filled-amber/outlined button **`Restore Paid`** (`aria-pressed="true"`) — or click same toggle button to undo | `Tab` + `Space`/`Enter` |
| **Already Recorded (Today)** | Neutral badge `✓ Recorded` (shows recorded `Paid ₹500` or `Not Paid ₹0`) | Read-only disabled | Link **`Correct`** (opens Audited Correction drawer) | Click/Enter |
| **Saved (After Submit)** | Green badge `✓ Saved` | Read-only disabled | None (link to `View` Loan Detail optional) | — |
| **Failed (After Submit)** | Crimson badge `! Failed` + short error message directly underneath | Re-enabled for editing (e.g., if overpayment error) | Outlined button **`Retry`** (retains idempotency key if network timeout!) | `Tab` + `Enter` |

### 5.5 Status Badges & Pills

Every pill uses crisp text + minimal icon (SVG `aria-hidden="true"`, 12px) + WCAG AA color pair:

| Label | Icon | Token Set | Meaning |
| :--- | :--- | :--- | :--- |
| `Active` | Dot `●` | Emerald (`#047857` / `#ECFDF5`) | Loan accepting collections |
| `Completed` | Check `✓` | Indigo (`#3730A3` / `#EEF2FF`) | Loan closed & reconciled; excluded from Daily Collection |
| `Paid` | Check `✓` | Emerald | Cash payment received (`amount > 0`) |
| `Not Paid` | Slash `⊘` | Amber (`#92400E` / `#FFFBEB`) | Zero payment recorded (`amount = ₹0`) |
| `Custom` | Pen/Delta `≠` | Amber outline | Amount differs from default daily installment |
| `Backdated` | Clock `◷` | Slate (`#334155` / `#F1F5F9`) | `collection_date < created_at` (IST) |
| `Correction` | Swap `↺` | Slate (`#334155` / `#F1F5F9`) | Replacement entry created via Audited Correction |
| `Superseded` | Strikethrough text + tag | Slate muted (`#475569` / `#F1F5F9`) | Historical entry replaced by a newer Correction (kept forever) |
| `Completion Adj.` | Balance `≈` | Indigo (`#3730A3` / `#EEF2FF`) | Non-cash closure reconciliation adjustment |
| `Saving…` | Spinner | Slate | Per-row request in flight |
| `Saved` | Double check `✓` | Emerald | Row persisted cleanly |
| `Already Recorded` | Lock/Check `✓` | Slate | Active entry already exists for this `(loan_id, date)` |
| `Failed` | Alert `!` | Crimson (`#B91C1C` / `#FEF2F2`) | Row save failed; eligible for Retry |

### 5.6 Modals & Drawers (`<dialog>`)

Use native HTML **`<dialog>`** opened via `.showModal()`:
- **Do NOT add** redundant `role="dialog"`, `aria-modal`, or custom focus traps (`showModal()` handles top layer, inert background, focus containment, `Esc` dismissal, and focus return natively).
- Name every dialog with `aria-labelledby` pointing to its `<h1>` heading (level 1 is valid inside a native modal dialog).
- Prevent background scroll chaining via modern CSS:
  ```css
  dialog:modal { overscroll-behavior: contain; }
  dialog::backdrop {
    background: rgb(15 23 42 / 0.45);
    overflow: hidden;
    overscroll-behavior: contain;
  }
  ```
- **Dismissal policy (`closedby`):**
  - Informational / Confirm Submit Daily Collection: `closedby="closerequest"` (`Esc` closes; accidental backdrop tap won't dismiss mid-review).
  - Forms with unsaved changes (`New Loan`, `Audited Correction`, `Backdated Entry`): `closedby="none"` + `cancel` event guard displaying an inline confirmation prompt without shifting button positions under the pointer!
  - Include a Safari fallback checking pointerdown/pointerup outside only on `closedby="any"` dialogs, and keep `cancel` handler logic active even if `closedby` is unsupported.
- **Initial focus (`autofocus`):**
  - Data-entry modals (`New Loan`, `Correction`): first input field.
  - High-stakes confirmation modals (`Mark Completed & Reconcile`, `Reopen Loan`): `Cancel` button (safe action).
- **Drawers:** Slide in from the inline-end edge (right on desktop, `max-width: 480px`, `100vw` bottom sheet/full height on mobile) for `Audited Correction` and `Backdated Entry`.

### 5.7 Toasts & Live Region Announcements

- Centralize **one `role="status" aria-live="polite"`** announcer and **one `role="alert" aria-live="assertive"`** announcer at the app shell root (outside modal `inert` trees when triggered from background).
- **Success toasts** (`"Loan created"`, `"CSV exported"`): auto-dismiss after `4s`, manual close `×`.
- **Error / Partial-failure banners:** **NEVER auto-dismiss!** Stay pinned visibly with `Retry` / `Dismiss` buttons until resolved.
- Avoid noisy live-region spam while typing or sorting — announce once per sort/save summary.

---

## 6. Built-in English-to-Kannada Phonetic Input (`KannadaPhoneticInput`)

Directly addresses the user's question: *"but laptop is of engilish keyboard how we can write it in kannada"*.

### 6.1 Goals & Architecture

- **100% Offline & Instant:** Zero external network calls (works reliably at night on flaky rural/mobile connections and never leaks customer names to third-party transliteration APIs!).
- **Dual-Mode Seamless Compatibility:**
  1. **Built-in Phonetic Engine** (for English laptop/desktop keyboards).
  2. **Native OS Kannada Keyboard Pass-Through** (Windows Kannada Phonetic/InScript, macOS Kannada Phonetic, Android Gboard Kannada, iOS Kannada) — detects direct Kannada Unicode (`U+0C80–U+0CFF`) and IME composition events and steps aside automatically!
- **Engine Strategy:**
  - **Layer 1 (Priority):** Curated offline dictionary (~500+ common Karnataka personal names, surnames, honorifics, and shop/business identifiers for `Extra Name`), e.g.:
    - `ramesh` → `ರಮೇಶ್`, `ರಮೇಶ`
    - `mahesh` → `ಮಹೇಶ್`, `ಮಹೇಶ`
    - `suresh` → `ಸುರೇಶ್`
    - `manju` / `manjunath` → `ಮಂಜು` / `ಮಂಜುನಾಥ್`
    - `angadi` → `ಅಂಗಡಿ`
    - `hotel` → `ಹೋಟೆಲ್`
    - `gowda` → `ಗೌಡ`, `shetty` → `ಶೆಟ್ಟಿ`, `reddy` → `ರೆಡ್ಡಿ`, `naik` → `ನಾಯಕ್`, `rao` → `ರಾವ್`
    - `kumar` → `ಕುಮಾರ್`, `ravi` → `ರವಿ`, `prakash` → `ಪ್ರಕಾಶ್`, `nagaraj` → `ನಾಗರಾಜ್`, `lakshmi` → `ಲಕ್ಷ್ಮೀ`
  - **Layer 2 (Fallback):** Deterministic syllable-by-syllable Baraha/ITRANS-inspired phonetic rule converter (handles conjuncts, halant/virama `್`, long vowels `aa/ee/oo`, aspirated consonants `kh/gh/ch/jh/th/dh/ph/bh`, retroflex `T/D/N/L`, anusvara `m/n`, producing up to 3 plausible orthographic variants, e.g., with/without trailing halant `್`!).
  - **Layer 3 (Literal):** Always include the raw English token as the last suggestion option so mixed names (like `Ward 4`, `ABC`) stay effortless.
  - **Normalization:** Server always stores Unicode **NFC-normalized** strings (`unicodedata.normalize("NFC", val.strip())`).

### 6.2 Component Wireframe & Interaction States

```text
Borrower Name (Kannada) *                              [ KN ● | EN ]
┌───────────────────────────────────────────────────────────────────┐
│ ಅಂಗಡಿ ramesh                                                      │
└───────────────────────────────────────────────────────────────────┘
  ┌───────────────────────────────────────────────────────────────┐
  │ ▸ 1. ರಮೇಶ್        (press Space or Enter)                      │
  │   2. ರಮೇಶ                                                     │
  │   3. ರಮೇಷ                                                     │
  │   4. ramesh (Keep English)                                    │
  └───────────────────────────────────────────────────────────────┘
  Hint: Type in English (e.g. ramesh → ರಮೇಶ್) · Native Kannada IME works too.
```

### 6.3 Exact Behavior & Keyboard Controls

| Action | Trigger | Result |
| :--- | :--- | :--- |
| Toggle Language Mode | Click `[KN \| EN]` pill or `Alt+K` inside input | Switches between Kannada phonetic assist (`KN`, default from Settings) and plain English (`EN`). |
| Trigger Suggestions | Type 1+ ASCII letters (`[A-Za-z]`) in `KN` mode | Popover opens beneath active word with up to 4–5 candidates (dictionary + algorithmic + literal). |
| Commit Highlighted | `Space` or `Enter` (when popover open) | Replaces **only the active word** with selected Kannada candidate; `Space` also appends a space; `Enter` closes popover and **does NOT submit the parent form!** |
| Select Candidate | `ArrowDown` / `ArrowUp`, keys `1`–`5` (while popover open with `Alt` or click? Better: `ArrowDown`/`ArrowUp` + click so digits in `Ward 4` never hijack typing!) | Highlights candidate; click commits immediately and restores caret after word. |
| Dismiss / Keep English | `Esc` | Closes popover, keeps raw ASCII word intact. |
| Backspace | `Backspace` | Standard deletion; never unexpectedly re-converts already committed Kannada text. |
| Multi-word editing | Place caret in middle word and type | Only active token around caret is transliterated. |
| Native OS IME Typing | `event.isComposing === true`, `event.keyCode === 229`, or input contains `U+0C80–U+0CFF` | Built-in transliterator **completely skips** conversion and `Enter` keydown handler returns early without submitting! |
| Blur while unconverted | User clicks outside with `ramesh` still unconverted | **Do NOT silently mutate text on blur** — keep what user saw, or offer subtle clickable chip `"Convert 'ramesh' → ರಮೇಶ್?"` next to field. (Silent auto-mutation causes wrong names!) |

### 6.4 Accessibility (`ARIA` Combobox)

- Input attributes: `role="combobox"`, `aria-autocomplete="list"`, `aria-expanded="true|false"`, `aria-controls="{listbox-id}"`, `aria-activedescendant="{active-option-id}"`, `lang="kn"` (or `und` / dynamic `kn` when committed).
- Popover list: `role="listbox"`, `aria-label="Kannada name suggestions"`; each item `role="option"`, `aria-selected="true|false"`, `<span lang="kn">ರಮೇಶ್</span>`.
- Position flip: Use CSS/JS viewport bounds check (or Anchor Positioning progressive enhancement) to flip popover **above** the input on mobile when the on-screen keyboard compresses lower viewport space!
- **IME Safari Safety Check:** Every custom `Enter` handler MUST guard with `if (event.isComposing || event.keyCode === 229) return;` (handles Safari WebKit bug 165004 out-of-order `compositionend`).

---

## 7. Universal Page States (Required on Every Screen)

Every screen MUST design and implement all 5 states cleanly — no blank white screens or silent failures!

| State | Visual Pattern | Rules |
| :--- | :--- | :--- |
| **1. Loading Skeleton** | Neutral `#E2E8F0` / `#F1F5F9` shimmer bars (`prefers-reduced-motion` turns off pulse!) matching **exact table row heights** (`44px`/`52px`) and summary lines. | Zero layout shift (CLS = `0`). Reserve exact header and footer space. |
| **2. Empty State** | Clean bordered box inside main area (no cartoons/bloat icons), 1 short heading, 1 helper sentence, 1 clear primary action button (e.g., `"No active loans yet"` → `[+ New Loan]`). | Distinguish `"no data yet"` from `"no search matches"` (`[Clear Filters]`). |
| **3. Error + Retry** | Crisp Crimson `#FEF2F2` inline banner with plain-language message (`"Could not load Daily Collection. Check your connection and try again."`), optional short reference code, **`Retry`** button. | Never display raw JSON, Python tracebacks, or HTTP 500 dumps. Never wipe unsaved operator edits! |
| **4. Session Expired** | Blocking native `<dialog>` overlay (`"Your session expired — please sign in again to continue."`) with compact email/password form right in place (or redirect preserving safe draft warning). | On **Daily Collection**, keep unsaved row edits in React memory during in-place re-auth so operator never loses 20 minutes of typing! Clear everything completely on explicit `Log Out`. |
| **5. Disabled / In-Flight** | Trigger button shows `14px` spinner + active verb (`"Submitting…"`, `"Exporting…"`), `disabled` / `aria-disabled="true"`. Affected rows lock individually during save. | Never freeze the entire app during single-row Retry; keep navigation disabled only when data loss would occur (prompt `beforeunload` if unsaved Daily Collection edits exist). |

---

## 8. Keyboard Shortcut Map

Shortcuts NEVER hijack typing inside `<input>`, `<textarea>`, or `<select>` unless scoped explicitly to that control!

### 8.1 Global (Safe Non-Hijacking)

| Shortcut | Action | Scope |
| :--- | :--- | :--- |
| `Alt + D` | Go to `Dashboard` | App shell |
| `Alt + C` | Go to `Daily Collection` | App shell |
| `Alt + L` | Go to `All Loans` | App shell |
| `Alt + N` | Open `+ New Loan` modal | App shell |
| `/` | Focus page search input (when not already in an input) | All Loans, Ledger, Daily Collection, Reports |
| `Esc` | Close open modal/popover/drawer (honors unsaved-changes guard) | Modals & popovers |

### 8.2 Daily Collection Fast-Entry Table

| Shortcut | Action |
| :--- | :--- |
| `Tab` / `Shift + Tab` | Move logically across row: `Amount Input` → `[+]` button → `Not Paid` toggle → Next row `Amount Input` |
| `ArrowDown` / `ArrowUp` | When focused on an `Amount Input`, jump focus vertically to next / previous row's `Amount Input` (never accidentally alters numeric amount!) |
| `+` or `=` (inside `Amount Input`) | Adds `1 × default_daily_amount` (e.g., `500 → 1,000 → 1,500`) without leaving input |
| `Space` / `Enter` (on `Not Paid` toggle) | Toggles `Paid` ↔ `Not Paid (₹0)` |
| `Ctrl + Enter` (or `Cmd + Enter`) | Open `Submit Daily Collection` Confirmation Modal (safe — does not collide with IME!) |

### 8.3 `KannadaPhoneticInput`

| Shortcut | Action |
| :--- | :--- |
| `Alt + K` | Toggle `KN` ↔ `EN` mode |
| `ArrowDown` / `ArrowUp` (popover open) | Move active suggestion highlight |
| `Space` / `Enter` (popover open, non-IME) | Commit highlighted Kannada suggestion (`Enter` suppresses form submit) |
| `Esc` (popover open) | Dismiss suggestion list, keep literal ASCII |

---

## 9. Accessibility Checklist (WCAG 2.1 / 2.2 AA)

- [ ] **Landmarks:** Single `<main>`, `<header>`, `<nav aria-label="Primary">`, `<search>` around filters, skip link (`Skip to main content` pointing to `<h1 tabindex="-1">`).
- [ ] **Semantic HTML:** Native `<table>`, `<caption>`, `<th scope="col|row">`, `<button>`, `<a href>`, `<dialog>`, `<label for>`. Zero clickable `<div>` rows (use button/link inside cell for navigation + accessible name!).
- [ ] **Contrast:** All text `>= 4.5:1`; large text (`>= 18px` bold / `>= 24px`) and UI control borders/focus rings `>= 3:1`. Verify `#64748B` input borders and status pills in automated + manual checks.
- [ ] **Non-color cues:** Every status pill and validation error combines **color + text label + icon**.
- [ ] **Target size:** Minimum `24×24px` desktop (`32×32px` standard for `+` icon), `44×44px`–`52×52px` on `@media (pointer: coarse)`.
- [ ] **Kannada support:** `lang="kn"` on Kannada spans/inputs, `line-height >= 1.5`, zero vertical clipping on *ottaksharas*, `Intl.Collator('kn-IN')` sorting, IME-safe `isComposing || keyCode === 229` guards.
- [ ] **No scroll/zoom traps:** `100%` usable at `200%` browser zoom and `320px` viewport width with horizontal table scroll regions (`tabindex="0"`, `role="region"`, `aria-labelledby`).
- [ ] **Disambiguated names:** Repeated table action buttons include borrower/loan context in accessible name (e.g., `"Add another loan for ರಮೇಶ್ (ಅಂಗಡಿ ರಮೇಶ್)"`, `"Mark ರಮೇಶ್ ₹50,000 loan as Not Paid"`).
- [ ] **Motion:** Respect `@media (prefers-reduced-motion: reduce)` for skeleton pulses, drawer slides, and sort transitions.
- [ ] **Live regions:** Single centralized `polite` & `assertive` regions; never `aria-live` on whole tables.

---

## 10. Copywriting & Microcopy Standards

- **Calm, honest, plain language.** Avoid banking/engineering jargon.

| Avoid | Use Instead |
| :--- | :--- |
| "Atomic batch committed" | "22 saved · 1 failed" |
| "Amortization / Principal / Yield" | "Loan Amount (Repayment Target)", "Deduction", "Actual Disbursed" |
| "Write-off / Forgiveness / Interest Adj." | "Completion Adjustment (Unrecorded — not a cash entry)" |
| "Total Settled Cash" (ambiguous!) | "Recorded Collections" vs "Completion Adjustments" (always separate!) |
| "Duration (Mandatory: 90 days)" | "Flexible — balance updates only from actual entries" |
| "Err 409 CONFLICT_ACTIVE_DATE" | "Already recorded for 24 Dec 2026. Use Correct in Loan Detail to change it." |
| "Submit" (generic) | "Submit Daily Collection", "Confirm & Save", "Create Loan", "Mark Completed & Reconcile" |
