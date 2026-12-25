# User Guide — Finance Ledger & Daily Collection

A plain-language guide for recording loans, typing Kannada names on an English keyboard, collecting daily payments, closing completed loans, and exporting reports.

---

## 1. Signing In
- Open the app URL and enter your **Username** and **Password**.
- If you are signing in with a temporary password, the app prompts you to change it before accessing financial screens.
- Use **Log Out** in the sidebar when finished on shared devices.

---

## 2. Adding a New Loan (and Typing Kannada Names)
There is **no separate People page**. You create the borrower while adding their first loan:
1. Click **`+ New Loan`** (from the sidebar, Dashboard, Daily Collection, or All Loans).
2. Under **Borrower**, choose **New Borrower** (for a first-time person) or **Existing Borrower** (to add another loan to someone already listed).
   - **Shortcut:** In **All Loans** or **Dashboard → Recent Active Loans**, click the **`+`** icon next to a borrower's name to start a new loan pre-linked to that exact person.
3. **How to type Kannada on an English laptop keyboard:**
   - Leave the toggle on **`KN`** (Phonetic mode).
   - Type English letters — e.g., type `ramesh` and suggestions appear (`ರಮೇಶ್`, etc.); press **Space**, **Enter**, or click the right Kannada word.
   - Type `angadi` → `ಅಂಗಡಿ` in **Extra Name** to tell apart two borrowers with the same first name.
   - Press **`Alt+K`** or click **`KN | EN`** if you want to switch to native OS typing or keep English text.
   - You only need to type the borrower's name once — it appears automatically everywhere after that.
4. Enter **Loan Date** (defaults to today in IST), **Loan Amount** (e.g., `50000`), and **Deduction %** (defaults to `10%`, editable per loan) or a fixed deduction amount.
5. Check the live **Estimated Preview** (`Repayment Target`, `Deduction`, `Actual Disbursed`, `Default Daily Amount`). There is no fixed 3-month duration — remaining balance always follows actual entries.
6. Click **Create Loan**.

---

## 3. Recording Daily Collections (Nightly Routine)
1. Click **Daily Collection** in the left menu.
   - Today's IST date is selected automatically — you do not type dates row by row.
   - Every **Active** loan gets its own row. Multiple loans for the same person appear as separate rows.
   - Every row defaults to **Paid** with its default daily amount prefilled (e.g., `₹500`).
2. Adjust only what differs today:
   - Paid more (e.g., double payment): click **`+`** next to the amount (`₹500` → `₹1,000`), or type any custom amount (e.g., `700`).
   - Did not pay today: click **`Not Paid`** (`₹0`). Their remaining balance stays unchanged.
3. Click **`Submit Daily Collection`**, review **Paid count**, **Not Paid count**, and **Total Cash**, then click **Confirm & Save**.
4. **Each row saves independently:**
   - If one row fails (for example, internet drops briefly), every other row stays **Saved**.
   - Click **`Retry Failed (N)`** to retry only the failed row(s) — already-saved rows will **never** be duplicated.

---

## 4. Missed Past Days (Backdated Entry)
1. On **Daily Collection**, click **`Backdated Entry`**.
2. Pick the loan and the actual past **Payment Date**, enter the amount (or mark `Not Paid`), add a short reason, and save.
3. The system keeps the **Payment Date** separate from the **Recorded At** timestamp and marks the row **`Backdated`**.
4. If an entry already exists for that loan and date (for example, it was marked `Not Paid` earlier), use **Correct** instead of creating a duplicate.

---

## 5. Correcting a Mistake
Entries are **never silently deleted**.
1. Open the loan in **All Loans** (or click **`Correct`** next to a saved row in Daily Collection).
2. Click **Correct** on the entry row, enter the right status/amount and a reason (e.g., `"Entered 500 instead of 700"`), and submit.
3. The old entry is kept in history as **Superseded** (toggle **Show superseded** on Loan Detail to view), and the balance updates automatically.

---

## 6. Completing a Loan (Even If Some Daily Entries Were Missed)
1. Open the loan from **All Loans**.
2. Click **Mark Completed & Reconcile**.
3. Review the numbers:
   - Example: Target **`₹50,000`**, Recorded Cash **`₹40,000`**, Proposed **Completion Adjustment** **`₹10,000`**.
   - **No fake daily entries or fake interest are created.** The `₹10,000` difference is stored separately as a non-cash reconciliation adjustment.
4. Enter a reason (e.g., `"Full repayment received offline"`), tick the confirmation checkbox, and confirm.
5. The loan moves to **Completed** (`₹0` remaining, `100%`), disappears from **Daily Collection**, and stays permanently visible in **All Loans**, **Ledger**, and **Reports**.

---

## 7. Dashboard, Ledger, Reports & CSV Export
- **Dashboard:** Business-wide plain-text totals (`Total Loan Amount`, `Actual Disbursed`, `Recorded Collections`, `Completion Adjustments`, `Active Outstanding`, `Accounted Settled`, loan counts). Recorded cash and non-cash adjustments are always shown separately.
- **Ledger:** Chronological history of all cash collections, Not Paid rows, backdated entries, corrections, and completion adjustments.
- **Reports:** 7 reports (`Daily Collection`, `Monthly Collection`, `Active Outstanding`, `Completed Loans`, `Not Paid History`, `Loan-wise Collection`, `Reconciliation`) with **Export CSV** matching your active filters.

---

## 8. Owner Settings & Backups
- **Settings (Owner only):** Update business name, default deduction %, default daily %, default Kannada input mode (`PHONETIC` / `NATIVE`), reopen policy toggle, and manage user accounts (add Operator, reset/deactivate).
- **Backups:** Follow [infrastructure-requirements.md](deployment/infrastructure-requirements.md) to run encrypted nightly `pg_dump` backups via `scripts/backup_db.sh` and monthly restore checks via `scripts/restore_verify.sh`.
