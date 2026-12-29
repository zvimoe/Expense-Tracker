# Expense Tracker — Full Google Stitch Prompt Pack

Attach `STITCH_DESIGN.md` (or paste its contents) as design-system context before generating.
Platform for all screens: **desktop app UI, 1440×900 canvas, light theme**.

Workflow tip:
1. Generate Screen 1 (Year Selector)
2. Generate Screen 2 (Overview) — this is the hero redesign
3. Then Vendors + Transactions using the same system
4. Then modals
5. One change per follow-up prompt

---

## 0) System / project seed (paste first)

```text
You are designing a desktop Electron finance app called “Expense Tracker”.
Audience: personal tax / bookkeeping.
Attach and obey DESIGN.md strictly.
Visual tone: professional accounting tool — calm, precise, trustworthy.
NOT purple SaaS, NOT glassmorphism, NOT dark-mode-first, NOT mobile banking marketing UI.

App structure:
- Year-based offline data
- Sources: US Bank, US Credit, IL Bank, IL Credit
- Tabs: Overview, Vendors, All Transactions
- Header actions: Edit Files, Vendor Mappings, Transaction Overrides, back to Years

Preserve information density. Prefer tables over decorative cards.
Use the color tokens and component rules from DESIGN.md.
```

---

## 1) Year Selector (landing)

```text
Design the Year Selector landing screen for Expense Tracker (desktop, 1440×900).

Purpose: pick which tax year to open before entering the dashboard.

Layout:
- Centered composition on light gray background
- App mark + title “Expense Tracker”
- Short subtitle: “Offline yearly bank & credit analysis”
- Grid of year cards (e.g. 2025, 2024, 2023)
- Each year card shows presence indicators for: US Bank, US Credit, IL Bank, IL Credit, Mappings
- Primary CTA on empty state: “Add Year”
- Quiet footer note showing local data folder path style text

Follow DESIGN.md. No purple. Clean, professional.
```

---

## 2) Overview (main redesign screen)

```text
Design the Overview tab of Expense Tracker (desktop dashboard, 1440×900).

Chrome:
- Top header: app mark, “Expense Tracker”, year badge “2025”, transaction count, buttons: Edit Files, Vendor Mappings, Tx Overrides, ← Years
- Tab bar with Overview active, then Vendors, All Transactions

Content:
- Top bar: left = multi-select Source pills (All, Bank, Credit, IL Bank, IL Credit); right = emerald button “Export to P&L Report”
- Split 50/50 columns filling remaining viewport height:
  LEFT — “Expenses / by category”
    - Scrollable category table filling full column height
    - Columns: Category, Net, %, #
    - Sticky header + sticky totals footer
    - Color dots per category
    - Hint under table: “Click any row to drill down.”
  RIGHT — “Income / by vendor”
    - Income vendors table (max ~40% height, scrollable if needed)
    - Columns: Vendor, Received, %, #
    - Emerald totals
    - Below: large “Expenses breakdown” doughnut chart filling remaining height with legend on the right

Use realistic sample data (groceries, mortgage, salary, child allowance, credit card clearings). Some vendor names may be Hebrew.
Follow DESIGN.md exactly.
```

### Overview follow-ups (one at a time)

```text
Make the expenses table denser and improve sticky header contrast without changing layout.
```

```text
Enlarge the expenses doughnut so it clearly fills the remaining right column height under income.
```

```text
Refine source filter pills: clearer selected/unselected states, keep multi-select behavior.
```

```text
Improve hierarchy: Expenses and Income section titles should feel equal weight; chart subtitle quieter.
```

---

## 3) Vendors tab

```text
Design the Vendors tab of Expense Tracker (desktop, 1440×900), same header + tabs chrome as Overview, Vendors tab active.

Content:
- Toolbar: search vendors input (left), vendor count + “Export CSV” blue button (right)
- Full-width table:
  Columns: Vendor, Category (editable inline), Net, Paid, Received, # Transactions, Source
- Source badge chips using DESIGN.md source colors (Bank / Credit / Both / IL variants if present)
- Net: emerald when money-in / zero-or-negative net outflow style from product (show clear signed money semantics)
- Category cell shows current category + subtle edit icon on hover
- Dense professional table, sticky header, row hover

No fancy KPI cards above the table. Follow DESIGN.md.
```

### Vendors follow-ups

```text
Add an inline category editor state for one row: datalist-style input, save and cancel icons.
```

```text
Improve empty search state: “No vendors match your search.”
```

---

## 4) All Transactions tab

```text
Design the All Transactions tab of Expense Tracker (desktop, 1440×900), same chrome, All Transactions active.

Content:
- Filter bar card with controls:
  Vendor search, Date From, Date To, Category select, Source segmented control (All / US Bank / US Credit / IL Bank / IL Credit), Min $, Max $, Reset
- Meta row: filtered count, net sum, page indicator
- Table columns: Date, Vendor, Description, Category, Amount, Source
  - Description = original vendor name before mapping override (muted text; dash if unchanged)
  - Amount: emerald for money received (negative amount convention), gray for spent; optional small ILS original in parentheses
- Pagination controls at bottom

Dense data UI, follow DESIGN.md.
```

### Transactions follow-ups

```text
Make Description column clearly secondary to Vendor, muted and truncated with tooltip affordance.
```

```text
Strengthen filter bar grouping so Source control doesn’t overwhelm the row.
```

---

## 5) Edit Year Files modal

```text
Design a modal: “Edit 2025 Files” for Expense Tracker.

Purpose: upload/replace CSV or XLSX source files for the selected year.

Body:
- Vertical list of file slots:
  1) US Bank Transactions
  2) US Credit Card Transactions
  3) Israeli Bank Transactions (CSV or XLSX)
  4) Israeli Credit Card Transactions
  5) Vendor Mapping Override (optional)
- Each slot: status (loaded / missing), short description, Upload or Replace button
- Loaded slots use soft emerald success styling
- Footer: full-width “Done” button

Centered modal, backdrop blur, follow DESIGN.md. Not a full page.
```

---

## 6) Vendor Mapping Override modal

```text
Design a large modal: “Vendor Mapping Override”.

Purpose: group messy vendor names, rename them, override categories.

Layout:
- Header with title, subtitle, Load CSV, Save CSV, close
- Optional “New Group” form area
- Toolbar: search groups + count + New Group button
- List of groups with columns: Group Name, Vendors Included (chips), Category Override, edit/delete actions
- Bottom hint box explaining Group Name / Category Override / Save CSV

Clean desktop modal (~900px wide), follow DESIGN.md.
```

---

## 7) Category drilldown modal

```text
Design the category drilldown modal opened from Overview expenses.

Header: selected category name + close
Body:
- Summary strip: net, paid, received, txn count
- Horizontal/vertical bar chart of top vendors in this category
- Table of vendors/transactions with ability to edit category on a vendor row

Keep consistent with DESIGN.md tables and emerald/blue semantics.
```

---

## 8) Direction exploration (optional, before locking)

Run these as **three separate variants of Overview only**, same structure, different aesthetic within DESIGN.md constraints:

### Direction A — Tax office professional
```text
Regenerate Overview in a restrained tax-office aesthetic: cooler grays, stronger table borders, less rounding, highly readable numbers. Keep layout structure identical.
```

### Direction B — Soft modern ledger
```text
Regenerate Overview with slightly airier spacing, softer shadows, friendlier but still professional. Keep layout structure identical. No purple.
```

### Direction C — Dense analyst workstation
```text
Regenerate Overview maximized for data density: compact rows, tighter chrome, larger chart. Keep layout structure identical.
```

Pick one direction, then continue screens 3–7 in that direction only.

---

## 9) Prototype stitching order

After screens exist, connect flows:

1. Year card → Overview
2. Overview tab ↔ Vendors ↔ All Transactions
3. Header “Edit Files” → Files modal
4. Header “Vendor Mappings” → Mapping modal
5. Expense row → Drilldown modal
6. Export button can be non-functional visual CTA

Prompt:

```text
Stitch these screens into an interactive prototype with the navigation flows listed. Keep visual system consistent.
```

---

## 10) Handoff prompt (after you choose a design)

```text
Summarize the chosen design as:
1) color tokens
2) typography scale
3) component inventory
4) spacing rules
5) screen-by-screen layout notes
Export-ready for implementation in React + Tailwind.
```

Paste that summary back into Cursor when you’re ready to implement.
