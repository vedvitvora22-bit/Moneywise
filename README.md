# MoneyWise

**Your money. Your goals. Your control.**

MoneyWise is a responsive, browser-only personal finance web application built for school and college students to record pocket money and expenses, manage savings goals, track monthly category budgets, and view rules-based financial insights—with zero backend, no login, and full privacy in `localStorage`.

---

## Problem Being Solved
Students often struggle to see where their pocket money goes, how much they can safely spend without dipping into savings, and how much they need to save daily or weekly to reach a target by a deadline. MoneyWise solves this with clear cash-vs-allocated-savings accounting, interactive analytics, and automatic deadline and spending alerts.

## Key Features
- **Dashboard:** Live overview of total money received, total money spent, current cash balance, allocated savings, unallocated available balance, recent transactions, category chart, goal progress, and alerts.
- **Transaction Management:** Add, edit, and delete Money In / Money Out transactions with strict input validation, confirmation dialogs, newest-first sorting, search, and type/category/date-range filters.
- **Savings Goals:** Create goals with target amounts and dates, track progress bars, remaining amounts, required daily/weekly savings, milestones, and over-allocation protection.
- **Analytics & Monthly Budgets:** Four dynamic Chart.js visualisations (Spending by Category, Income vs Expenses, Monthly Trends, Savings Goal Progress) with period filters, plus category-wise monthly budgets with 80%/100% warnings.
- **MoneyWise Insights:** Rules-based engine generating dynamic alerts from real user data, including date-based deadline alerts, category concentration, month-over-month spikes, and budget warnings.
- **Settings & Backup:** Light/dark mode, currency display selector (`₹` INR default), JSON export/import with validation & confirmation, sample data controls, and full data reset.

## Screenshots

### Dashboard — Light Theme
![MoneyWise Dashboard (Light Theme)](Documentation/screenshots/dashboard-light.png)

### Dashboard — Dark Theme
![MoneyWise Dashboard (Dark Theme)](Documentation/screenshots/dashboard-dark.png)

### Savings Goals
![MoneyWise Savings Goals](Documentation/screenshots/savings-goals.png)

### Analytics & Budgets
![MoneyWise Analytics](Documentation/screenshots/analytics.png)

### Mobile Dashboard (360px viewport)
![MoneyWise Mobile Dashboard](Documentation/screenshots/mobile-dashboard.png)

## Technology Stack
- **Frontend:** HTML5, CSS3, Vanilla JavaScript (`Project/`)
- **Charts:** [Chart.js](https://www.chartjs.org/) (`4.4.3`)
- **Icons:** [Lucide Icons](https://lucide.dev/) (`0.460.0`)
- **Persistence:** Browser `localStorage` (versioned schema `moneywise_data_v1`)

## How to Run Locally
1. Clone or open this repository.
2. Serve the `Project/` directory with any static HTTP server:
   ```bash
   python3 -m http.server 4173 --directory Project
   ```
3. Open `http://localhost:4173` in your browser.
4. To run the automated unit & integration tests:
   ```bash
   node Project/tests/run-tests.js
   ```

## Data Privacy & `localStorage`
MoneyWise runs 100% locally in your browser. Your transactions, goals, budgets, and preferences are stored in `localStorage` on your device and are **not** sent to any server or automatically synchronised across devices. MoneyWise is not a bank and never asks for bank credentials or payment details.

## Offline Limitations
- **Core application behaviour:** MoneyWise is a static client-side app. After the page loads, all logic, charts, icons, and `localStorage` persistence run locally, so core features (dashboard, transactions, goals, budgets, insights, assistant) work without a network connection.
- **Locally bundled libraries:** Chart.js (`4.4.3`) and Lucide Icons (`0.460.0`) are bundled in `Project/js/lib/` and verified present in the repository, so they do not require a network.
- **System fonts:** `Inter`/`Newsreader` Google Fonts dependency removed; typography uses system font stacks (`system-ui`/`Georgia`), so no network is required on first load.

## How to Export & Restore Data
- **Export:** Go to **Settings → Export JSON Backup** to download `moneywise-backup-YYYY-MM-DD.json`.
- **Restore:** Go to **Settings → Import JSON Backup**, select your `.json` file, review the validated summary, and confirm before replacing your current data.

## AI Tools & External Libraries Used
- **AI Assistant:** Local rules-based assistant running entirely in the browser (`Project/js/ai.js`). It answers using deterministic rules over your `localStorage` data and never contacts any external AI service. MoneyWise was developed with Google Antigravity (Gemini) as a coding assistant for architecture, implementation, QA testing, and documentation; Antigravity is not part of the shipped application.
- **Libraries:** Chart.js (`4.4.3`) and Lucide Icons (`0.460.0`) are bundled locally in `Project/js/lib/`. Typography uses system font stacks; no external font dependency.
- **Optional serverless endpoint:** `Project/api/ai.js` is a separate Vercel serverless function for Google Gemini (`gemini-2.5-flash`). It is **not** connected to the frontend and is not used by the in-app assistant. It only runs if you deploy it to Vercel and configure `GEMINI_API_KEY`.

## Deployment Instructions (Vercel)
1. Push this repository to GitHub.
2. In Vercel, import the repository and set the **Root Directory** to `Project` (or **Output Directory** to `Project` with no build command, since it is a static HTML/CSS/JS app).
3. Deploy. No environment variables or backend services are required.
