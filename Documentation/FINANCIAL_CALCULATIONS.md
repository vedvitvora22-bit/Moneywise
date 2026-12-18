# MoneyWise — Financial Calculation Rules

## Core Accounting Model
MoneyWise separates cash flow from savings allocations so money is never double-counted:

1. **Cash Balance**
   $$\text{Cash Balance} = \sum \text{Money In} - \sum \text{Money Out}$$

2. **Allocated Savings**
   $$\text{Allocated Savings} = \sum \text{Active Savings Contributions}$$
   Savings contributions are allocations of existing cash—they are neither new income nor expenses.

3. **Unallocated Available Balance**
   $$\text{Unallocated Available Balance} = \text{Cash Balance} - \text{Allocated Savings}$$
   Users cannot allocate a new savings contribution greater than their current `Unallocated Available Balance`.

## Savings Goal Metrics
For each goal with `targetAmount` and `targetDate`:
- **Accumulated:** Sum of contributions linked to `goal.id`.
- **Remaining:** $\max(0, \text{targetAmount} - \text{accumulated})$.
- **Percentage:** $\min(100, (\text{accumulated} / \text{targetAmount}) \times 100)$.
- **Days Remaining:** UTC day difference between `today` and `targetDate`.
- **Required Daily / Weekly Savings:**
  - If `remaining > 0` and `daysRemaining > 0`: `remaining / daysRemaining` (daily) and `remaining / max(1, daysRemaining / 7)` (weekly).
  - If `remaining > 0` and `daysRemaining <= 0`: `remaining`.
- **Goal Deletion (Archive):** Archiving a goal preserves its linked contribution history. The goal moves to Archived Goals (read-only, restorable) and its contributions no longer count toward `Allocated Savings`—that amount is released back into `Unallocated Available Balance`. Archived goals can be restored, which returns their contributions to allocated savings. Contributions are never discarded.

## Monthly Budgets
For a selected `YYYY-MM` month and expense category:
- **Spent:** Sum of `Money Out` transactions in that category during that month.
- **Remaining:** `limit - spent`.
- **Alert Thresholds:** `warning` at $\ge 80\%$ used; `exceeded` at $\ge 100\%$ used.

## Savings Milestones
Milestones (`First contribution`, `10%`, `25%`, `50%`, `75%`, `Goal achieved`) are reconciled deterministically from actual `savingsContributions` via `reconcileMilestones()`:
- Newly reached thresholds are persisted with the contribution date and shown once.
- Editing or deleting contributions recalculates earned milestones and removes any threshold no longer met.
- Contributions remain allocations of existing cash, never income or expenses.
