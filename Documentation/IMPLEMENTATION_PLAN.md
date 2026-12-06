# MoneyWise — Implementation Plan

## 1. Workspace Inspection Findings

- **Active Workspace**: `/Users/vedvitvora/Downloads/Bridgenotify-main`
- **Git Status**: Clean working tree on branch `main`, remote `origin` -> `https://github.com/vedvitvora22-bit/Bridgenotify.git`.
- **Existing Files**: Contains existing BridgeNotify files (`app/`, `web/`, `api/`, `macos-bridgenotify/`, `README.md`, `.gitignore`, `vercel.json`, etc.).
- **Decision**: Preserve all existing files and Git remote configuration intact. Build MoneyWise cleanly inside `Project/` and document everything inside `Documentation/`, while updating root `README.md` for MoneyWise as requested.

## 2. Target Architecture (`Project/`)

- `Project/index.html` — Semantic HTML5 single-page application shell with responsive sidebar/bottom navigation, 6 views (Dashboard, Transactions, Savings Goals, Analytics, Insights, Settings), and accessible modals/drawers.
- `Project/styles/tokens.css` — Editorial design tokens (warm ivory/off-white light mode, deep charcoal dark mode, muted forest-green accent `#2D5A3D`, restrained secondary tones, typography scale, spacing, subtle borders/shadows).
- `Project/styles/main.css` — Layout, responsive grid/cards/tables, mobile-first adaptations for 360px, 390px, 768px, 1024px, 1440px.
- `Project/js/storage.js` — Versioned `localStorage` persistence (`moneywise_v1`), safe initialization, schema validation, corruption recovery, JSON export/import validation, and sample data management.
- `Project/js/calculations.js` — Pure financial accounting engine:
  - `cashBalance = totalIncome - totalExpenses`
  - `allocatedSavings = sum(contributions)`
  - `unallocatedBalance = cashBalance - allocatedSavings`
  - Goal progress, remaining amount, required daily/weekly savings, status (`on_track`, `at_risk`, `completed`, `overdue`), milestone detection.
  - Category-wise monthly budget tracking.
- `Project/js/insights.js` — Rules-based financial insights engine generating dynamic data-driven alerts (including date-based deadline alerts, category concentration, month-over-month spending spikes, budget warnings, and savings milestones).
- `Project/js/charts.js` — Chart.js wrapper for responsive, theme-aware charts (Spending by Category, Income vs Expenses, Monthly Spending Trends, Savings Progress) with empty states.
- `Project/js/ui.js` — Safe DOM rendering (no `innerHTML` with unescaped user input; `textContent` / safe element builders), modals, toast notifications, confirmation dialogs, and view controllers.
- `Project/js/app.js` — Application bootstrap, routing/navigation, event wiring, and state synchronization.

## 3. Verification Plan

1. **Automated Unit & Logic Tests**: Run a Node.js verification script against `calculations.js`, `insights.js`, and `storage.js` validation/accounting rules (transactions, validation, savings allocation limits, date edge cases, budgets, JSON export/import, corrupted storage recovery).
2. **Live Browser E2E & Responsive Testing**: Serve `Project/` locally and verify in a real headless/browser session across `360px`, `390px`, `768px`, `1024px`, and `1440px` viewports, checking all 6 views, CRUD flows, charts, light/dark themes, persistence across reload, and zero console errors.
