# MoneyWise — Product Blueprint

## Vision & Target Audience
**Tagline:** *Your money. Your goals. Your control.*

MoneyWise is a browser-based personal finance product designed for school and college students who want to understand their pocket money, spending habits, monthly category budgets, and savings progress without connecting a bank account or sharing sensitive personal data.

## Core Capabilities
1. **Dashboard Overview:** Real-time summary of money received, money spent, cash balance, allocated savings, recent transactions, category spending breakdown, goal progress, and financial alerts.
2. **Transaction Management:** Add, edit, and delete Money In / Money Out entries with strict validation, newest-first sorting, text search, and type/category/date-range filters.
3. **Savings Goals, Milestones & Challenges:** Create goals with target amounts and dates, allocate contributions from unallocated cash, track remaining amount, percentage completed, required daily/weekly savings, deadline status, automatic milestone achievements (First contribution through Goal achieved), and voluntary Smart Savings Challenges.
4. **Analytics & Monthly Budgets:** Interactive Chart.js visualisations (Spending by Category, Income vs Expenses, Monthly Trends, Savings Progress) with period filters, plus category-wise monthly budgets with 80%/100% warnings.
5. **MoneyWise Insights & MoneyWise AI:** Rules-based engine generating dynamic alerts from real data, paired with MoneyWise AI — Your Personal Money Companion, a local rules-based assistant that runs entirely in the browser with explicit user consent for sharing your local summary. No external AI service is called.
6. **Settings & Data Portability:** Light/dark theme persistence, currency display selector, JSON backup export, validated JSON import with preview & confirmation, sample data controls, and full local data reset.

## Known Limitations
- **Browser-local storage:** Data is stored in `localStorage` on the user's device and is not automatically synchronised across devices or browsers. Clearing browser site data removes stored records unless a JSON backup was exported.
- **No multi-currency conversion:** Changing the display currency updates formatting symbols without converting historical numeric amounts.
- **Static client-side architecture:** Deliberately has no backend server, user authentication, or bank integration.
