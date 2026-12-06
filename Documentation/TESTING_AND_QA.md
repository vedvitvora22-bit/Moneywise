# MoneyWise — Testing & QA Record

## Automated Unit & Integration Tests (`Project/tests/run-tests.js`)
Executed via `node Project/tests/run-tests.js` after the final edit: **14 passed, 0 failed**.
- Transaction validation (rejects zero, negative, invalid dates like `2026-02-30`, invalid types, mismatched categories; allows future-dated expenses).
- Future-dated income validation (today and yesterday accepted; tomorrow rejected with `"Income transactions cannot be dated in the future."`; editing an existing income to a future date rejected; invalid transactions do not alter stored data).
- Core accounting (`cashBalance`, `allocatedSavings`, `unallocatedBalance`, no double-counting).
- Transaction filtering & newest-first sorting (search, type, category, date range).
- Savings goal metrics & edge cases (daily/weekly pace, past deadline, due today, completed goal).
- Monthly budget calculations (spent, remaining, warning at 80%+, exceeded at 100%+).
- Rules-based insights generation (grouped across Spending Behaviour, Savings Behaviour, Budget Intelligence, Personalised Recommendations; insufficient-data guard; updates after transaction changes).
- Corrupted `localStorage` recovery and JSON backup validation.
- Savings milestones (threshold detection, duplicate prevention, recalculation after contribution edits and deletions).
- Smart savings challenges (activity-based generation, acceptance, completion, duplicate prevention, and `localStorage` persistence across reload).
- MoneyWise AI (question-relevant record retrieval, large-history bounding to 25 transactions, monthly/yearly history, empty-data handling, consent enforcement and revocation clearing history, HTTP 503 + local fallback when `GEMINI_API_KEY` is missing, and verification that `GEMINI_API_KEY` never appears in frontend JS).

## Live Browser End-to-End & Responsive QA
Executed against `http://localhost:4173` serving `Project/`: **0 console errors** across all steps.
- **Empty State & Sample Data:** Verified welcome empty state, loading sample data, and KPI accuracy (`₹11,000` received, `₹5,250` spent, `₹5,750` cash balance, `₹4,000` allocated, `₹1,750` unallocated).
- **Transactions CRUD & Validation:** Verified 0-amount rejection, adding `"QA Lunch"`, editing, and deletion with confirmation modal.
- **Savings Goals & Over-Allocation Guard:** Verified creating `"QA Backpack"`, blocking `₹2,000` contribution when unallocated balance was `₹1,750`, and adding valid `₹500` contribution.
- **Analytics & Monthly Budgets:** Verified all 4 Chart.js charts rendered and created a `Food` monthly budget.
- **Insights:** Verified dynamic alerts including date-based `Deadline` alert (`Noise-Cancelling Headphones deadline in 12 days`).
- **Settings & Persistence:** Switched to Dark Mode, reloaded the page, and confirmed theme and data persisted in `localStorage`.
- **Responsive Viewports:** Verified `1440x900`, `768x1024`, and `360x800`. Caught and fixed two `360px` layout issues (`.kpi-grid-3` stacking and `min-width: 0` on `.card`), then re-verified at `360x800` with zero overflow or clipping.

## Items Requiring Manual Testing Before Submission
- Manual file download & re-upload of a `.json` backup file in your target browser (`Settings -> Export JSON Backup` / `Import JSON Backup`), since file-picker dialogs were not automated in the headless browser run.
- Final visual check at `390px` and `1024px` if desired (breakpoints cover `<=1024px`, `<=768px`, and `<=560px`).
