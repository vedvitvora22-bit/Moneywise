# MoneyWise

**Understand your spending. Manage your money. Build better financial habits.**

MoneyWise is a responsive, local-first personal finance web application that helps users record income and expenses, manage savings goals, monitor spending patterns, and develop more intentional money-management habits.

**Live Application:** https://moneywise-six-sand.vercel.app  
**GitHub Repository:** https://github.com/vedvitvora22-bit/Moneywise

---

## The Problem

Everyday spending can be difficult to track consistently. Small purchases add up, financial records become scattered, and it can be hard to understand how much money is available or how close a savings goal is.

MoneyWise brings essential personal finance tools together in one place. It helps users record financial activity, review spending, and track savings progress through a clear, easy-to-use interface.

## Features

### Dashboard
- Overview of income, expenses, and available balance.
- Visual summaries of financial activity.
- Quick access to recent transactions and savings progress.

### Transaction Management
- Record income and expenses.
- Edit and delete transaction records.
- Search and filter transactions.
- Keep financial entries organised and easy to review.

### Unified Activity History
- View income, expenses, and savings contributions in one chronological history.
- Review transaction details, dates, and amounts.
- Search and filter historical activity.
- Preserve contribution history when savings goals are archived.

### Savings Goals
- Create goals with target amounts and dates.
- Record contributions towards individual goals.
- Monitor progress and remaining amounts.
- Archive and restore goals while preserving historical records.

### Analytics and Insights
- Visualise income and expenditure.
- Review spending patterns and category-level summaries.
- Monitor savings goal progress.
- Use charts and data-driven insights to better understand financial activity.

### Challenges
- Explore financial challenges designed to encourage consistent money-management habits.

### Settings and Data Management
- Switch between light and dark themes.
- Configure supported display preferences.
- Export financial data as a backup.
- Import and restore previously exported data with validation.

## Technology Stack

| Technology | Purpose |
|---|---|
| HTML5 | Application structure |
| CSS3 | Styling and responsive layouts |
| Vanilla JavaScript | Application logic and interactivity |
| Browser LocalStorage | Local data persistence |
| Chart.js 4.4.3 | Data visualisation |
| Lucide Icons 0.460.0 | Interface icons |
| Vercel | Application hosting |
| Git and GitHub | Version control and source-code hosting |

## Privacy and Data Storage

MoneyWise uses a local-first data-storage approach.

- No account registration or login is required.
- Financial records and preferences are stored in the browser's LocalStorage.
- Financial data is not automatically synchronised between devices.
- Users can export and restore their records using the backup functionality.

**Important:** Data is associated with the browser and device where it was created. Clearing browser storage can permanently remove locally stored records. Export regular backups of important data.

## Getting Started

### Prerequisites
- Python 3
- A modern web browser
- Git (for cloning the repository)

### Run Locally

Clone the repository:

```bash
git clone https://github.com/vedvitvora22-bit/Moneywise.git
```

Start a local server from the repository root:

```bash
python3 -m http.server 4173 --directory Project
```

Open the application in your browser:

```text
http://localhost:4173
```

No frontend framework installation or build step is required to run the static application.

## Running Tests

The repository includes an automated test suite covering application logic and important data-integrity scenarios.

Run it from the repository root:

```bash
node Project/tests/run-tests.js
```

**Latest reported test result:** 100 passed, 0 failed.

## Development Tools and Acknowledgements

The following tools were used during the development of MoneyWise:

- **ChatGPT (OpenAI):** Used for overall project planning, feature conceptualization and planning, architecture discussions, and development guidance.
- **Google Antigravity:** Used for building and developing the application.
- **Kilo Code:** Used for code editing, modifications, and refinements. Used within Visual Studio Code (VS Code).

These tools supported the development workflow. MoneyWise is implemented using the web technologies and libraries listed in the Technology Stack section.

## Deployment

MoneyWise is hosted on Vercel, with its source code maintained on GitHub.

- **Live application:** https://moneywise-six-sand.vercel.app
- **Source repository:** https://github.com/vedvitvora22-bit/Moneywise
- **Hosting platform:** Vercel
- **Vercel Root Directory:** `Project`

## Project Status

- Core personal finance tracking functionality implemented.
- Transaction management and unified activity history implemented.
- Savings goal creation, contribution tracking, archiving, and restoration implemented.
- Dashboard, analytics, and insights implemented.
- Local data persistence and backup/restore functionality implemented.
- Responsive layouts implemented.
- Automated test suite: 100 passed, 0 failed (latest reported run).
- Production deployment completed.

## Limitations

- Financial records are stored locally in the browser.
- Data does not automatically synchronise between devices.
- Clearing browser storage can result in data loss if no backup exists.
- MoneyWise is a personal finance tracking application, not a banking service or a replacement for professional financial advice.

---

**MoneyWise — Understand your spending. Manage your money. Build better financial habits.**
