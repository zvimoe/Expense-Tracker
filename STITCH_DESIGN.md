# Expense Tracker — Stitch Design System (DESIGN.md)

Use this file as the design-system context for every Stitch generation.
Product: offline Electron desktop finance app for US + Israeli bank/credit CSVs, used for tax/P&L review.

---

## Product summary

- Platform: **desktop web app** (Electron), ~1280×860 minimum, wide landscape layout
- Audience: personal tax / bookkeeping — dense data, not consumer “fintech marketing”
- Core jobs: review yearly spending, categorize vendors, filter by account source, export P&L
- Data sources: US Bank, US Credit, IL Bank, IL Credit
- Tabs: Overview · Vendors · All Transactions
- Supporting flows: Year picker, Edit Files, Vendor Mappings, Transaction Overrides, category drilldown

---

## Visual direction

**Tone:** professional accounting / tax office tool — calm, precise, trustworthy.  
**Not:** purple SaaS, glassmorphism, neon gradients, emoji-heavy UI, dark-mode-first.

### Color

| Token | Hex | Usage |
|---|---|---|
| `--bg` | `#F3F4F6` | App background (gray-50) |
| `--surface` | `#FFFFFF` | Cards, tables, modals |
| `--border` | `#E5E7EB` | Hairline borders |
| `--text` | `#111827` | Primary text |
| `--text-muted` | `#6B7280` | Secondary labels |
| `--text-faint` | `#9CA3AF` | Hints, empty states |
| `--primary` | `#2563EB` | Active tabs, primary actions, selected filters |
| `--primary-soft` | `#DBEAFE` | Soft selection / hover wash |
| `--success` | `#059669` | Income, received, positive money-in |
| `--success-soft` | `#ECFDF5` | Income row hover |
| `--danger` | `#DC2626` | Errors, destructive |
| `--warning` | `#D97706` | IL Bank source badge |

**Source badges**

| Source | Background | Text |
|---|---|---|
| US Bank | `#DBEAFE` | `#1D4ED8` |
| US Credit | `#EDE9FE` | `#6D28D9` |
| IL Bank | `#FEF3C7` | `#B45309` |
| IL Credit | `#FFE4E6` | `#BE123C` |

**Money semantics**

- Spent / paid / expense net → dark gray `#111827`
- Received / income → emerald `#059669`
- Never use red for normal spending amounts (reserve red for errors)

### Typography

- UI sans: Inter / system UI stack (clean, tabular numbers)
- Table amounts: `font-variant-numeric: tabular-nums`
- Hierarchy:
  - App title: 16px semibold
  - Section titles (Expenses / Income): 14px bold
  - Table headers: 13px semibold, muted gray
  - Table body: 12–13px medium
  - Meta / hints: 11–12px regular, faint gray

### Spacing & radius

- Page padding: 24px
- Card radius: 12px (`rounded-xl`)
- Pill radius: full
- Button radius: 8–10px
- Table cell padding: 10–12px vertical, 16px horizontal
- Gap between columns: 24px

### Elevation

- Cards: 1px border + very soft shadow (`shadow-sm`)
- Modals: backdrop blur + strong shadow
- No multi-layer glow effects

---

## Layout chrome (all dashboard screens)

1. **Top header** (fixed height ~52px, white, bottom border)
   - Left: app mark + “Expense Tracker” + year badge (blue soft pill)
   - Right: transaction count chip · Edit Files · Vendor Mappings · Tx Overrides · ← Years
2. **Tab bar** (white, bottom border)
   - Tabs: Overview | Vendors | All Transactions
   - Active: blue underline + blue text
3. **Main content** (fills remaining viewport height, scroll managed per panel)

---

## Components

### Source filter pills
- Row of pills: All | Bank | Credit | IL Bank | IL Credit
- Multi-select (except All clears selection)
- Active: filled primary blue
- Inactive: white + gray border

### Data tables
- Sticky header, sticky footer totals when scrollable
- Hover row: light blue (expenses) or light emerald (income)
- Clickable rows only where drilldown exists
- Empty state: centered muted icon + one short sentence

### Primary buttons
- Blue fill for primary nav actions
- Emerald fill for “Export to P&L Report”
- Outline for secondary (Replace file, Cancel)

### Modals
- Centered, max-width constrained, rounded-2xl
- Header with title + short subtitle + close
- Escape / click-outside closes

### Charts
- Doughnut for expense category mix
- Legend on the right, compact point markers
- Chart lives under Income on Overview (not under Expenses)

---

## Screen inventory (what Stitch should generate)

1. Year Selector (landing)
2. Overview — Expenses / Income split
3. Vendors
4. All Transactions
5. Year Files Editor modal
6. Vendor Mapping Override modal
7. Category / Vendor drilldown modal

---

## Do

- Keep tables dense and scannable
- Preserve split Overview: Expenses left, Income right
- Keep source filter + export on Overview top bar
- Use Hebrew-capable UI text where needed in sample data (vendor names can be Hebrew)
- Prefer real financial sample numbers with 2 decimals, no `$` in export mockups (plain numbers)

## Don’t

- Don’t invent extra nav items beyond the 3 tabs + header actions
- Don’t put cards inside cards for metrics in the first viewport of Overview
- Don’t use purple/indigo gradient themes
- Don’t hide table totals
- Don’t make it look like a mobile banking app
