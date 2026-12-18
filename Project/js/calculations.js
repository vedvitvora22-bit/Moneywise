/**
 * MoneyWise Financial Calculation Engine
 * Pure functions implementing consistent accounting, goal metrics, budgets, and filtering.
 */
(function (global) {
  'use strict';

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function getTodayISO(nowDate) {
    var d = nowDate ? new Date(nowDate) : new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function parseISODateUTC(dateStr) {
    var parts = dateStr.split('-');
    return Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }

  function diffDaysUTC(fromISO, toISO) {
    var msPerDay = 86400000;
    return Math.round((parseISODateUTC(toISO) - parseISODateUTC(fromISO)) / msPerDay);
  }

  function computeSummary(state) {
    var totalIncome = 0;
    var totalExpenses = 0;

    (state.transactions || []).forEach(function (tx) {
      if (tx.type === 'in') totalIncome += Number(tx.amount) || 0;
      else if (tx.type === 'out') totalExpenses += Number(tx.amount) || 0;
    });

    var cashBalance = round2(totalIncome - totalExpenses);
    var validGoalIds = {};
    (state.savingsGoals || []).forEach(function (g) {
      if (g && g.id && !g.archived) validGoalIds[g.id] = true;
    });

    var allocatedSavings = 0;

    (state.savingsContributions || []).forEach(function (c) {
      if (c && validGoalIds[c.goalId]) {
        allocatedSavings += Number(c.amount) || 0;
      }
    });

    allocatedSavings = round2(allocatedSavings);
    var unallocatedBalance = round2(cashBalance - allocatedSavings);

    return {
      totalIncome: round2(totalIncome),
      totalExpenses: round2(totalExpenses),
      cashBalance: cashBalance,
      allocatedSavings: allocatedSavings,
      unallocatedBalance: unallocatedBalance
    };
  }

  function computeGoalMetrics(goal, contributions, todayISO) {
    var today = todayISO || getTodayISO();
    var accumulated = 0;
    (contributions || []).forEach(function (c) {
      if (c.goalId === goal.id) accumulated += Number(c.amount) || 0;
    });
    accumulated = round2(accumulated);

    var target = round2(goal.targetAmount);
    var remaining = round2(Math.max(0, target - accumulated));
    var percentage = target > 0 ? Math.min(100, Math.round((accumulated / target) * 1000) / 10) : 0;
    var daysRemaining = diffDaysUTC(today, goal.targetDate);

    var requiredDaily = 0;
    var requiredWeekly = 0;
    if (remaining > 0) {
      if (daysRemaining > 0) {
        requiredDaily = round2(remaining / daysRemaining);
        requiredWeekly = round2(remaining / Math.max(1, daysRemaining / 7));
      } else {
        requiredDaily = remaining;
        requiredWeekly = remaining;
      }
    }

    var status = 'on_track';
    var statusLabel = 'On track';
    if (remaining <= 0) {
      status = 'completed';
      statusLabel = 'Completed';
    } else if (daysRemaining < 0) {
      status = 'overdue';
      statusLabel = 'Past deadline';
    } else if (daysRemaining === 0) {
      status = 'at_risk';
      statusLabel = 'Due today';
    } else if (daysRemaining <= 7 && percentage < 80) {
      status = 'at_risk';
      statusLabel = 'At risk';
    } else if (daysRemaining <= 14 && percentage < 50) {
      status = 'at_risk';
      statusLabel = 'Needs boost';
    }

    var milestone = null;
    if (percentage >= 100) milestone = 'Goal reached! Amazing consistency.';
    else if (percentage >= 75) milestone = '75%+ complete — the finish line is in sight!';
    else if (percentage >= 50) milestone = 'Halfway there! Keep the momentum going.';
    else if (percentage >= 25) milestone = '25% milestone unlocked. Great start!';

    return {
      id: goal.id,
      accumulated: accumulated,
      targetAmount: target,
      remaining: remaining,
      percentage: percentage,
      daysRemaining: daysRemaining,
      requiredDaily: requiredDaily,
      requiredWeekly: requiredWeekly,
      status: status,
      statusLabel: statusLabel,
      milestone: milestone
    };
  }

  function computeCategorySpending(transactions, filterOptions) {
    var opts = filterOptions || {};
    var byCategory = {};
    var total = 0;

    (transactions || []).forEach(function (tx) {
      if (tx.type !== 'out') return;
      if (opts.month && tx.date.slice(0, 7) !== opts.month) return;
      if (opts.startDate && tx.date < opts.startDate) return;
      if (opts.endDate && tx.date > opts.endDate) return;
      var amt = Number(tx.amount) || 0;
      byCategory[tx.category] = round2((byCategory[tx.category] || 0) + amt);
      total += amt;
    });

    total = round2(total);
    var items = Object.keys(byCategory)
      .map(function (cat) {
        var amount = byCategory[cat];
        return {
          category: cat,
          amount: amount,
          percentage: total > 0 ? Math.round((amount / total) * 1000) / 10 : 0
        };
      })
      .sort(function (a, b) {
        return b.amount - a.amount;
      });

    return { total: total, items: items };
  }

  function computeMonthlyTrends(transactions, filterOptions) {
    var opts = filterOptions || {};
    var monthMap = {};

    (transactions || []).forEach(function (tx) {
      if (opts.startDate && tx.date < opts.startDate) return;
      if (opts.endDate && tx.date > opts.endDate) return;
      var month = tx.date.slice(0, 7);
      if (!monthMap[month]) {
        monthMap[month] = { month: month, income: 0, expenses: 0 };
      }
      if (tx.type === 'in') monthMap[month].income = round2(monthMap[month].income + Number(tx.amount));
      else if (tx.type === 'out') monthMap[month].expenses = round2(monthMap[month].expenses + Number(tx.amount));
    });

    return Object.keys(monthMap)
      .sort()
      .map(function (m) {
        return monthMap[m];
      });
  }

  function computeYearlyTrends(transactions) {
    var yearMap = {};
    (transactions || []).forEach(function (tx) {
      var yr = tx.date.slice(0, 4);
      if (!yearMap[yr]) {
        yearMap[yr] = { year: yr, income: 0, expenses: 0 };
      }
      if (tx.type === 'in') yearMap[yr].income = round2(yearMap[yr].income + Number(tx.amount));
      else if (tx.type === 'out') yearMap[yr].expenses = round2(yearMap[yr].expenses + Number(tx.amount));
    });
    return Object.keys(yearMap)
      .sort()
      .map(function (y) {
        return yearMap[y];
      });
  }

  var MILESTONE_DEFINITIONS = [
    { key: 'first', label: 'First contribution', test: function (m, count) { return count >= 1 && m.accumulated > 0; } },
    { key: 'pct_10', label: '10% of goal completed', test: function (m) { return m.percentage >= 10; } },
    { key: 'pct_25', label: '25% completed', test: function (m) { return m.percentage >= 25; } },
    { key: 'pct_50', label: '50% completed', test: function (m) { return m.percentage >= 50; } },
    { key: 'pct_75', label: '75% completed', test: function (m) { return m.percentage >= 75; } },
    { key: 'pct_100', label: 'Goal achieved', test: function (m) { return m.percentage >= 100; } }
  ];

  function reconcileMilestones(state, todayISO) {
    var today = todayISO || getTodayISO();
    var goals = state.savingsGoals || [];
    var contribs = state.savingsContributions || [];
    var existing = Array.isArray(state.milestones) ? state.milestones : [];

    var existingMap = {};
    existing.forEach(function (ms) {
      existingMap[ms.goalId + '::' + ms.key] = ms;
    });

    var nextMilestones = [];
    var newlyEarned = [];

    goals.forEach(function (goal) {
      var goalContribs = contribs.filter(function (c) { return c.goalId === goal.id; });
      var metrics = computeGoalMetrics(goal, contribs, today);
      var latestContribDate = goalContribs.length > 0
        ? goalContribs.map(function (c) { return c.date; }).sort().pop()
        : today;

      MILESTONE_DEFINITIONS.forEach(function (def) {
        if (!def.test(metrics, goalContribs.length)) return;
        var compositeKey = goal.id + '::' + def.key;
        var prev = existingMap[compositeKey];
        if (prev) {
          nextMilestones.push({
            id: prev.id,
            goalId: goal.id,
            key: def.key,
            label: def.label,
            achievedDate: prev.achievedDate,
            celebrated: Boolean(prev.celebrated)
          });
        } else {
          var created = {
            id: 'ms_' + goal.id + '_' + def.key,
            goalId: goal.id,
            key: def.key,
            label: def.label,
            achievedDate: latestContribDate,
            celebrated: false
          };
          nextMilestones.push(created);
          newlyEarned.push(created);
        }
      });
    });

    return {
      milestones: nextMilestones,
      newlyEarned: newlyEarned
    };
  }

  function filterTransactions(transactions, filters) {
    var f = filters || {};
    var search = (f.search || '').trim().toLowerCase();
    return (transactions || [])
      .filter(function (tx) {
        if (f.type && f.type !== 'all' && tx.type !== f.type) return false;
        if (f.category && f.category !== 'all' && tx.category !== f.category) return false;
        if (f.startDate && tx.date < f.startDate) return false;
        if (f.endDate && tx.date > f.endDate) return false;
        if (search) {
          var hay = (tx.category + ' ' + (tx.note || '') + ' ' + tx.date + ' ' + tx.amount).toLowerCase();
          if (hay.indexOf(search) === -1) return false;
        }
        return true;
      })
      .sort(function (a, b) {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return (a.createdAt || '') < (b.createdAt || '') ? 1 : -1;
      });
  }

  function buildActivityHistory(state) {
    var goals = state.savingsGoals || [];
    var goalNames = {};
    goals.forEach(function (g) {
      if (g && g.id) goalNames[g.id] = g.name;
    });

    var records = [];

    (state.transactions || []).forEach(function (tx) {
      if (!tx || typeof tx !== 'object') return;
      var isIncome = tx.type === 'in';
      records.push({
        recordType: isIncome ? 'income' : 'expense',
        source: 'transaction',
        sourceId: tx.id || null,
        recordId: tx.id || null,
        amount: Number(tx.amount) || 0,
        date: tx.date || '',
        description: (tx.note || '').trim() || tx.category || '',
        category: tx.category || null,
        activityType: isIncome ? 'Income' : 'Expense',
        goalName: null,
        goalId: null,
        createdAt: typeof tx.createdAt === 'string' ? tx.createdAt : ''
      });
    });

    (state.savingsContributions || []).forEach(function (c) {
      if (!c || typeof c !== 'object') return;
      var goalName = c.goalId && goalNames[c.goalId] ? goalNames[c.goalId] : null;
      records.push({
        recordType: 'savings_contribution',
        source: 'savingsContribution',
        sourceId: c.id || null,
        recordId: c.id || null,
        amount: Number(c.amount) || 0,
        date: c.date || '',
        description: (c.note || '').trim() || 'Contribution to ' + (goalName || 'Savings Goal'),
        category: null,
        activityType: 'Savings Contribution',
        goalName: goalName,
        goalId: c.goalId || null,
        createdAt: ''
      });
    });

    return records.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (a.createdAt || '') < (b.createdAt || '') ? 1 : -1;
    });
  }

  function computeBudgetsProgress(budgets, transactions, month) {
    var targetMonth = month || getTodayISO().slice(0, 7);
    var spending = computeCategorySpending(transactions, { month: targetMonth });
    var spentMap = {};
    spending.items.forEach(function (item) {
      spentMap[item.category] = item.amount;
    });

    return (budgets || [])
      .filter(function (b) {
        return b.month === targetMonth;
      })
      .map(function (b) {
        var spent = spentMap[b.category] || 0;
        var limit = round2(b.limit);
        var remaining = round2(limit - spent);
        var pct = limit > 0 ? Math.round((spent / limit) * 1000) / 10 : 0;
        var status = 'ok';
        if (pct >= 100) status = 'exceeded';
        else if (pct >= 80) status = 'warning';

        return {
          id: b.id,
          category: b.category,
          month: b.month,
          limit: limit,
          spent: spent,
          remaining: remaining,
          percentage: pct,
          status: status
        };
      })
      .sort(function (a, b) {
        return b.percentage - a.percentage;
      });
  }

  function formatCurrency(amount, currencyCode) {
    var code = currencyCode || 'INR';
    var num = Number(amount) || 0;
    var locale = code === 'INR' ? 'en-IN' : 'en-US';
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: code,
        maximumFractionDigits: num % 1 === 0 ? 0 : 2
      }).format(num);
    } catch (e) {
      return (code === 'INR' ? '₹' : code + ' ') + num.toFixed(2);
    }
  }

  var api = {
    round2: round2,
    getTodayISO: getTodayISO,
    diffDaysUTC: diffDaysUTC,
    computeSummary: computeSummary,
    computeGoalMetrics: computeGoalMetrics,
    computeCategorySpending: computeCategorySpending,
    computeMonthlyTrends: computeMonthlyTrends,
    computeYearlyTrends: computeYearlyTrends,
    MILESTONE_DEFINITIONS: MILESTONE_DEFINITIONS,
    reconcileMilestones: reconcileMilestones,
    filterTransactions: filterTransactions,
    buildActivityHistory: buildActivityHistory,
    computeBudgetsProgress: computeBudgetsProgress,
    formatCurrency: formatCurrency
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.MoneyWiseCalc = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
