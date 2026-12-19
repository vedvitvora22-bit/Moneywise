/**
 * MoneyWise Rules-Based Insights Engine
 * Generates structured, non-repetitive, data-backed observations and recommendations
 * across Spending Behaviour, Savings Behaviour, Budget Intelligence, and Personalised Recommendations.
 */
(function (global) {
  'use strict';

  function addUnique(alerts, seen, item) {
    if (!item || !item.id || seen[item.id]) return;
    seen[item.id] = true;
    alerts.push(item);
  }

  function generateInsights(state, calc, todayISO) {
    var today = todayISO || calc.getTodayISO();
    var currency = (state.preferences && state.preferences.currency) || 'INR';
    var txs = state.transactions || [];
    var goals = state.savingsGoals || [];
    var contribs = state.savingsContributions || [];
    var budgets = state.budgets || [];

    // Insufficient data guard
    if (txs.length === 0 && goals.length === 0) {
      return [];
    }

    var summary = calc.computeSummary(state);
    var alerts = [];
    var seen = {};

    var currentMonth = today.slice(0, 7);
    var parts = currentMonth.split('-');
    var prevDate = new Date(Number(parts[0]), Number(parts[1]) - 2, 1);
    var prevMonth = prevDate.getFullYear() + '-' + String(prevDate.getMonth() + 1).padStart(2, '0');

    var monthSpend = calc.computeCategorySpending(txs, { month: currentMonth });
    var allSpend = calc.computeCategorySpending(txs, {});
    var activeSpend = monthSpend.total > 0 ? monthSpend : allSpend;
    var activePeriodLabel = monthSpend.total > 0 ? 'this month' : 'overall';
    var prevSpend = calc.computeCategorySpending(txs, { month: prevMonth });

    // =========================================================
    // A. SPENDING BEHAVIOUR
    // =========================================================
    if (activeSpend.total > 0 && activeSpend.items.length > 0) {
      var top = activeSpend.items[0];
      addUnique(alerts, seen, {
        id: 'spend_top_cat',
        group: 'Spending Behaviour',
        kind: 'observation',
        type: top.percentage >= 45 ? 'warning' : 'info',
        category: 'Top Category',
        title: top.category + ' is your highest-spending category (' + top.percentage + '%)',
        message: 'You spent ' + calc.formatCurrency(top.amount, currency) + ' on ' + top.category + ' out of ' + calc.formatCurrency(activeSpend.total, currency) + ' total ' + activePeriodLabel + '.'
      });

      // Average daily & weekly spending for current month (only when current month has expenses)
      if (monthSpend.total > 0) {
        var dayOfMonth = Math.max(1, Number(today.slice(8, 10)) || 1);
        var avgDaily = calc.round2(monthSpend.total / dayOfMonth);
        var avgWeekly = calc.round2(avgDaily * 7);
        addUnique(alerts, seen, {
          id: 'spend_pace',
          group: 'Spending Behaviour',
          kind: 'observation',
          type: 'info',
          category: 'Spending Pace',
          title: 'Average spending pace: ' + calc.formatCurrency(avgDaily, currency) + '/day',
          message: 'Across ' + dayOfMonth + ' day(s) this month, your spending averages ' + calc.formatCurrency(avgDaily, currency) + ' per day (' + calc.formatCurrency(avgWeekly, currency) + '/week).'
        });
      }
    }

    // Month-over-month overall & category comparison (only if both months have expenses)
    if (prevSpend.total > 0 && monthSpend.total > 0) {
      var totalDiffPct = Math.round(((monthSpend.total - prevSpend.total) / prevSpend.total) * 100);
      if (Math.abs(totalDiffPct) >= 10) {
        addUnique(alerts, seen, {
          id: 'spend_mom_total',
          group: 'Spending Behaviour',
          kind: 'observation',
          type: totalDiffPct > 20 ? 'warning' : totalDiffPct < 0 ? 'success' : 'info',
          category: 'Monthly Trend',
          title: 'Overall spending is ' + (totalDiffPct >= 0 ? 'up ' + totalDiffPct + '%' : 'down ' + Math.abs(totalDiffPct) + '%') + ' vs last month',
          message: 'This month (' + currentMonth + '): ' + calc.formatCurrency(monthSpend.total, currency) + ' compared to ' + calc.formatCurrency(prevSpend.total, currency) + ' in ' + prevMonth + '.'
        });
      }

      var prevMap = {};
      prevSpend.items.forEach(function (i) { prevMap[i.category] = i.amount; });
      monthSpend.items.forEach(function (curr) {
        var prevAmt = prevMap[curr.category] || 0;
        if (prevAmt > 0 && curr.amount > prevAmt * 1.2) {
          var rise = Math.round(((curr.amount - prevAmt) / prevAmt) * 100);
          addUnique(alerts, seen, {
            id: 'spend_mom_cat_' + curr.category,
            group: 'Spending Behaviour',
            kind: 'observation',
            type: 'warning',
            category: 'Category Spike',
            title: curr.category + ' spending rose ' + rise + '% vs ' + prevMonth,
            message: 'Recorded ' + calc.formatCurrency(curr.amount, currency) + ' this month compared to ' + calc.formatCurrency(prevAmt, currency) + ' last month.'
          });
        }
      });
    }

    // =========================================================
    // B. SAVINGS BEHAVIOUR
    // =========================================================
    var attentionGoal = null;
    goals.forEach(function (goal) {
      if (goal.archived) return;
      var m = calc.computeGoalMetrics(goal, contribs, today);
      if (m.remaining <= 0) {
        addUnique(alerts, seen, {
          id: 'goal_done_' + goal.id,
          group: 'Savings Behaviour',
          kind: 'observation',
          type: 'success',
          category: 'Milestone',
          title: 'Goal completed: ' + goal.name,
          message: 'You reached 100% of your ' + calc.formatCurrency(m.targetAmount, currency) + ' target.'
        });
        return;
      }

      if (m.daysRemaining < 0) {
        if (!attentionGoal) attentionGoal = { goal: goal, metrics: m };
        addUnique(alerts, seen, {
          id: 'goal_overdue_' + goal.id,
          group: 'Savings Behaviour',
          kind: 'observation',
          type: 'danger',
          category: 'Deadline',
          title: goal.name + ' is past its target date (' + goal.targetDate + ')',
          message: Math.abs(m.daysRemaining) + ' day(s) past deadline with ' + calc.formatCurrency(m.remaining, currency) + ' remaining (' + m.percentage + '% funded).'
        });
      } else if (m.daysRemaining === 0) {
        if (!attentionGoal) attentionGoal = { goal: goal, metrics: m };
        addUnique(alerts, seen, {
          id: 'goal_today_' + goal.id,
          group: 'Savings Behaviour',
          kind: 'observation',
          type: 'warning',
          category: 'Deadline',
          title: goal.name + ' is due today (' + today + ')',
          message: calc.formatCurrency(m.remaining, currency) + ' remaining to complete your ' + calc.formatCurrency(m.targetAmount, currency) + ' goal.'
        });
      } else if (m.daysRemaining <= 14) {
        if (!attentionGoal) attentionGoal = { goal: goal, metrics: m };
        addUnique(alerts, seen, {
          id: 'goal_soon_' + goal.id,
          group: 'Savings Behaviour',
          kind: 'observation',
          type: 'warning',
          category: 'Deadline',
          title: goal.name + ' deadline in ' + m.daysRemaining + ' day' + (m.daysRemaining === 1 ? '' : 's'),
          message: 'Currently ' + m.percentage + '% funded. Needs ' + calc.formatCurrency(m.requiredDaily, currency) + '/day (' + calc.formatCurrency(m.requiredWeekly, currency) + '/week) to finish on time.'
        });
      } else {
        var paceNote = m.status === 'at_risk' ? 'Needs a boost to stay on pace.' : 'Pace is manageable at ' + calc.formatCurrency(m.requiredWeekly, currency) + '/week.';
        addUnique(alerts, seen, {
          id: 'goal_progress_' + goal.id,
          group: 'Savings Behaviour',
          kind: 'observation',
          type: m.percentage >= 50 ? 'success' : 'info',
          category: 'Goal Progress',
          title: goal.name + ' is ' + m.percentage + '% funded',
          message: calc.formatCurrency(m.accumulated, currency) + ' saved of ' + calc.formatCurrency(m.targetAmount, currency) + ' (' + m.daysRemaining + ' days left). ' + paceNote
        });
      }
    });

    if (summary.cashBalance < 0) {
      addUnique(alerts, seen, {
        id: 'cash_negative',
        group: 'Savings Behaviour',
        kind: 'observation',
        type: 'danger',
        category: 'Cashflow',
        title: 'Expenses exceed money received by ' + calc.formatCurrency(Math.abs(summary.cashBalance), currency),
        message: 'Total Money In (' + calc.formatCurrency(summary.totalIncome, currency) + ') is lower than Total Money Out (' + calc.formatCurrency(summary.totalExpenses, currency) + ').'
      });
    } else if (summary.unallocatedBalance < 0) {
      addUnique(alerts, seen, {
        id: 'savings_over_alloc',
        group: 'Savings Behaviour',
        kind: 'observation',
        type: 'warning',
        category: 'Savings',
        title: 'Allocated savings exceed cash balance by ' + calc.formatCurrency(Math.abs(summary.unallocatedBalance), currency),
        message: 'Recent expenses reduced your cash balance (' + calc.formatCurrency(summary.cashBalance, currency) + ') below your allocated savings (' + calc.formatCurrency(summary.allocatedSavings, currency) + ').'
      });
    } else if (summary.unallocatedBalance > 0 && txs.length > 0) {
      addUnique(alerts, seen, {
        id: 'unallocated_avail',
        group: 'Savings Behaviour',
        kind: 'observation',
        type: 'info',
        category: 'Available Cash',
        title: calc.formatCurrency(summary.unallocatedBalance, currency) + ' unallocated cash available',
        message: 'Cash Balance (' + calc.formatCurrency(summary.cashBalance, currency) + ') minus Allocated Savings (' + calc.formatCurrency(summary.allocatedSavings, currency) + ').'
      });
    }

    // =========================================================
    // C. BUDGET INTELLIGENCE
    // =========================================================
    var budgetsProgress = calc.computeBudgetsProgress(budgets, txs, currentMonth);
    var exceededBudget = null;
    var tightBudget = null;

    budgetsProgress.forEach(function (b) {
      if (b.status === 'exceeded') {
        if (!exceededBudget) exceededBudget = b;
        addUnique(alerts, seen, {
          id: 'bgt_over_' + b.id,
          group: 'Budget Intelligence',
          kind: 'observation',
          type: 'danger',
          category: 'Budget Exceeded',
          title: b.category + ' budget exceeded (' + b.percentage + '%)',
          message: 'Spent ' + calc.formatCurrency(b.spent, currency) + ' against a ' + calc.formatCurrency(b.limit, currency) + ' limit in ' + currentMonth + ' (over by ' + calc.formatCurrency(Math.abs(b.remaining), currency) + ').'
        });
      } else if (b.status === 'warning') {
        if (!tightBudget) tightBudget = b;
        addUnique(alerts, seen, {
          id: 'bgt_warn_' + b.id,
          group: 'Budget Intelligence',
          kind: 'observation',
          type: 'warning',
          category: 'Near Limit',
          title: b.category + ' is at ' + b.percentage + '% of its monthly budget',
          message: calc.formatCurrency(b.remaining, currency) + ' remaining out of ' + calc.formatCurrency(b.limit, currency) + ' for ' + currentMonth + '.'
        });
      }
    });

    // =========================================================
    // D. PERSONALISED RECOMMENDATIONS
    // =========================================================
    if (exceededBudget) {
      addUnique(alerts, seen, {
        id: 'rec_budget_adjust_' + exceededBudget.category,
        group: 'Personalised Recommendations',
        kind: 'recommendation',
        type: 'info',
        category: 'Budget Math',
        title: exceededBudget.category + ' spending is over the ' + currentMonth + ' limit by ' + calc.formatCurrency(Math.abs(exceededBudget.remaining), currency),
        message: 'Recorded ' + exceededBudget.category + ' spending (' + calc.formatCurrency(exceededBudget.spent, currency) + ') is above your ' + calc.formatCurrency(exceededBudget.limit, currency) + ' limit. You can review or adjust this limit in Analytics & Budget.'
      });
    } else if (tightBudget) {
      var daysLeftInMonth = Math.max(1, new Date(Number(parts[0]), Number(parts[1]), 0).getDate() - (Number(today.slice(8, 10)) || 1) + 1);
      var safeDaily = calc.round2(tightBudget.remaining / daysLeftInMonth);
      addUnique(alerts, seen, {
        id: 'rec_budget_pace_' + tightBudget.category,
        group: 'Personalised Recommendations',
        kind: 'recommendation',
        type: 'info',
        category: 'Budget Math',
        title: 'Remaining ' + tightBudget.category + ' pace: ' + calc.formatCurrency(safeDaily, currency) + '/day',
        message: 'Dividing your remaining ' + calc.formatCurrency(tightBudget.remaining, currency) + ' across ' + daysLeftInMonth + ' day(s) left in ' + currentMonth + ' equals ' + calc.formatCurrency(safeDaily, currency) + ' per day.'
      });
    }

    if (activeSpend.items.length > 0 && activeSpend.items[0].percentage >= 35) {
      var cutTarget = activeSpend.items[0];
      var tenPctSave = calc.round2(cutTarget.amount * 0.1);
      if (tenPctSave > 0) {
        addUnique(alerts, seen, {
          id: 'rec_trim_top_cat',
          group: 'Personalised Recommendations',
          kind: 'recommendation',
          type: 'info',
          category: 'Category Math',
          title: '10% of ' + cutTarget.category + ' spending equals ' + calc.formatCurrency(tenPctSave, currency),
          message: cutTarget.category + ' accounts for ' + cutTarget.percentage + '% of your recorded spending (' + calc.formatCurrency(cutTarget.amount, currency) + ').'
        });
      }
    }

    if (attentionGoal) {
      addUnique(alerts, seen, {
        id: 'rec_goal_focus',
        group: 'Personalised Recommendations',
        kind: 'recommendation',
        type: 'info',
        category: 'Goal Math',
        title: 'Goal pace summary for "' + attentionGoal.goal.name + '"',
        message: attentionGoal.metrics.daysRemaining < 0
          ? 'The target date (' + attentionGoal.goal.targetDate + ') has passed with ' + calc.formatCurrency(attentionGoal.metrics.remaining, currency) + ' remaining. Unallocated cash balance: ' + calc.formatCurrency(Math.max(0, summary.unallocatedBalance), currency) + '.'
          : 'At ' + attentionGoal.metrics.daysRemaining + ' day(s) remaining, the required weekly pace is ' + calc.formatCurrency(attentionGoal.metrics.requiredWeekly, currency) + '/week.'
      });
    } else if (summary.unallocatedBalance >= 100 && goals.some(function (g) { return !g.archived && calc.computeGoalMetrics(g, contribs, today).remaining > 0; })) {
      var suggestedAlloc = calc.round2(Math.min(summary.unallocatedBalance * 0.5, summary.unallocatedBalance));
      addUnique(alerts, seen, {
        id: 'rec_alloc_surplus',
        group: 'Personalised Recommendations',
        kind: 'recommendation',
        type: 'success',
        category: 'Savings Math',
        title: 'Half of your unallocated balance equals ' + calc.formatCurrency(suggestedAlloc, currency),
        message: 'With ' + calc.formatCurrency(summary.unallocatedBalance, currency) + ' unallocated, setting aside ' + calc.formatCurrency(suggestedAlloc, currency) + ' would leave ' + calc.formatCurrency(calc.round2(summary.unallocatedBalance - suggestedAlloc), currency) + ' unallocated.'
      });
    }

    return alerts;
  }

  var api = {
    generateInsights: generateInsights
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.MoneyWiseInsights = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
