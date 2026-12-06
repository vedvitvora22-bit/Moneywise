/**
 * MoneyWise AI — Your Personal Money Companion
 * Supports explicit-consent context sharing, optional Gemini serverless endpoint,
 * and a transparent rules-based local assistant fallback.
 */
(function (global) {
  'use strict';

  var SUGGESTED_QUESTIONS = [
    'Where am I spending the most?',
    'How much did I spend this month?',
    'Am I on track to reach my savings goal?',
    'Why is my available balance different from my total balance?',
    'How can I manage my monthly budget better?',
    'What does allocated savings mean?',
    'How do I edit a transaction?',
    'Explain my spending chart.'
  ];

  function buildMinimalContext(state, calc, todayISO) {
    var today = todayISO || calc.getTodayISO();
    var currentMonth = today.slice(0, 7);
    var summary = calc.computeSummary(state);
    var monthSpend = calc.computeCategorySpending(state.transactions, { month: currentMonth });
    var allSpend = calc.computeCategorySpending(state.transactions, {});
    var goals = (state.savingsGoals || []).map(function (g) {
      var m = calc.computeGoalMetrics(g, state.savingsContributions, today);
      return {
        name: g.name,
        targetAmount: m.targetAmount,
        accumulated: m.accumulated,
        remaining: m.remaining,
        percentage: m.percentage,
        daysRemaining: m.daysRemaining,
        requiredDaily: m.requiredDaily,
        requiredWeekly: m.requiredWeekly,
        status: m.statusLabel
      };
    });
    var budgets = calc.computeBudgetsProgress(state.budgets, state.transactions, currentMonth).map(function (b) {
      return {
        category: b.category,
        limit: b.limit,
        spent: b.spent,
        remaining: b.remaining,
        percentage: b.percentage,
        status: b.status
      };
    });

    return {
      currency: (state.preferences && state.preferences.currency) || 'INR',
      asOfDate: today,
      currentMonth: currentMonth,
      totals: summary,
      currentMonthSpending: monthSpend,
      allTimeSpendingTotal: allSpend.total,
      allTimeTopCategories: allSpend.items.slice(0, 5),
      goals: goals,
      currentMonthBudgets: budgets
    };
  }

  function answerLocally(question, context, calc) {
    var q = (question || '').trim().toLowerCase();
    if (!q) {
      return {
        reply: 'Please enter a question about your spending, savings goals, budgets, or how to use MoneyWise.',
        provider: 'local'
      };
    }

    var fmt = function (amt) {
      return calc.formatCurrency(amt, (context && context.currency) || 'INR');
    };

    // App guidance & conceptual questions (do not require personal context)
    if (q.indexOf('edit') !== -1 && q.indexOf('transaction') !== -1) {
      return {
        reply: 'App guide: Open the Transactions tab, find the entry you want to update, and click the pencil (Edit) button on that row or mobile card. Update the date, type, category, amount, or note, then click "Save Changes". Note: MoneyWise AI cannot edit or delete records for you.',
        provider: 'local'
      };
    }

    if (q.indexOf('allocated savings') !== -1 || (q.indexOf('available') !== -1 && q.indexOf('total') !== -1) || q.indexOf('unallocated') !== -1) {
      var baseExplain = 'Concept: Cash Balance = Total Money Received − Total Money Spent. Allocated Savings is the sum of your contributions earmarked for savings goals (it is not counted as an expense). Unallocated Available Balance = Cash Balance − Allocated Savings, which is the cash you can still spend or allocate.';
      if (context && context.totals) {
        var t = context.totals;
        baseExplain += '\n\nYour figures: Cash Balance is ' + fmt(t.cashBalance) + ' (' + fmt(t.totalIncome) + ' in − ' + fmt(t.totalExpenses) + ' out), Allocated Savings is ' + fmt(t.allocatedSavings) + ', leaving ' + fmt(t.unallocatedBalance) + ' unallocated.';
      }
      return { reply: baseExplain, provider: 'local' };
    }

    if (q.indexOf('explain') !== -1 && q.indexOf('chart') !== -1) {
      var chartMsg = 'Chart guide: The Spending by Category doughnut chart groups your Money Out transactions by category and shows each category’s share (%) of total expenses for the selected period. In Analytics, you can also compare Money In vs Money Out, view monthly trends, and track goal completion percentages.';
      if (context && context.allTimeTopCategories && context.allTimeTopCategories.length > 0) {
        var topC = context.allTimeTopCategories[0];
        chartMsg += '\n\nBased on your shared summary, ' + topC.category + ' is currently the largest slice at ' + fmt(topC.amount) + ' (' + topC.percentage + '%).';
      }
      return { reply: chartMsg, provider: 'local' };
    }

    if (q.indexOf('manage') !== -1 && q.indexOf('budget') !== -1) {
      var tip = 'General budgeting guide: Start by setting monthly limits on variable categories like Food or Entertainment in Analytics → Monthly Category Budgets. MoneyWise warns you at 80% used and flags 100%+. Reviewing your remaining budget mid-month helps avoid surprises.';
      if (context && context.currentMonthBudgets && context.currentMonthBudgets.length > 0) {
        var list = context.currentMonthBudgets.map(function (b) {
          return b.category + ': ' + fmt(b.spent) + ' / ' + fmt(b.limit) + ' (' + b.percentage + '%)';
        }).join('; ');
        tip += '\n\nYour ' + context.currentMonth + ' budgets: ' + list + '.';
      }
      return { reply: tip, provider: 'local' };
    }

    // Personalised data questions — require explicit consent context
    if (!context) {
      return {
        reply: 'To answer with your personal figures, enable "Share my MoneyWise summary" above so I can read your recorded totals, categories, and goals. Otherwise, I can still help with general budgeting tips or how to use MoneyWise features.',
        provider: 'local'
      };
    }

    if (q.indexOf('spending the most') !== -1 || q.indexOf('most') !== -1 || q.indexOf('highest') !== -1 || q.indexOf('top category') !== -1) {
      var spendSet = context.currentMonthSpending && context.currentMonthSpending.total > 0
        ? { label: 'this month (' + context.currentMonth + ')', data: context.currentMonthSpending }
        : { label: 'overall', data: { total: context.allTimeSpendingTotal, items: context.allTimeTopCategories } };

      if (!spendSet.data || !spendSet.data.items || spendSet.data.items.length === 0) {
        return { reply: 'You have not recorded any Money Out transactions yet, so there is no top spending category.', provider: 'local' };
      }
      var top = spendSet.data.items[0];
      return {
        reply: 'Personal observation (' + spendSet.label + '): Your highest-spending category is ' + top.category + ' at ' + fmt(top.amount) + ', which is ' + top.percentage + '% of your ' + fmt(spendSet.data.total) + ' total expenses.',
        provider: 'local'
      };
    }

    if (q.indexOf('this month') !== -1 || q.indexOf('how much did i spend') !== -1) {
      var ms = context.currentMonthSpending;
      if (!ms || ms.total === 0) {
        return { reply: 'You have ' + fmt(0) + ' in Money Out transactions recorded for ' + context.currentMonth + ' so far.', provider: 'local' };
      }
      var breakdown = ms.items.slice(0, 3).map(function (i) { return i.category + ' (' + fmt(i.amount) + ')'; }).join(', ');
      return {
        reply: 'Personal observation: In ' + context.currentMonth + ', you spent ' + fmt(ms.total) + ' (sum of all Money Out entries dated in ' + context.currentMonth + '). Top categories: ' + breakdown + '.',
        provider: 'local'
      };
    }

    if (q.indexOf('goal') !== -1 || q.indexOf('on track') !== -1 || q.indexOf('save') !== -1) {
      if (!context.goals || context.goals.length === 0) {
        return { reply: 'You do not have any savings goals yet. Go to Savings Goals → New Savings Goal to set a target amount and date.', provider: 'local' };
      }
      var lines = context.goals.map(function (g) {
        return '• ' + g.name + ': ' + fmt(g.accumulated) + ' / ' + fmt(g.targetAmount) + ' (' + g.percentage + '%, status: ' + g.status + ', needs ' + fmt(g.requiredDaily) + '/day)';
      });
      return {
        reply: 'Personal observation on your savings goals:\n' + lines.join('\n') + '\n\nUnallocated cash currently available to allocate: ' + fmt(context.totals.unallocatedBalance) + '.',
        provider: 'local'
      };
    }

    // Generic summary fallback when consented
    return {
      reply: 'Personal summary (' + context.asOfDate + '): Total Money Received is ' + fmt(context.totals.totalIncome) + ', Total Money Spent is ' + fmt(context.totals.totalExpenses) + ', Cash Balance is ' + fmt(context.totals.cashBalance) + ', and Unallocated Available Balance is ' + fmt(context.totals.unallocatedBalance) + '. Try asking about your top spending category, this month’s expenses, budgets, or savings goals.',
      provider: 'local'
    };
  }

  async function askAssistant(options) {
    var question = (options && options.question) || '';
    var state = options && options.state;
    var calc = options && options.calc;
    var consentGranted = Boolean(options && options.consentGranted);
    var useGemini = Boolean(options && options.useGemini);
    var history = (options && options.history) || [];
    var fetchFn = (options && options.fetchFn) || (typeof fetch === 'function' ? fetch : null);

    if (!question.trim()) {
      return { ok: false, error: 'Please enter a question before sending.' };
    }

    var context = consentGranted ? buildMinimalContext(state, calc) : null;

    if (useGemini && fetchFn) {
      try {
        var res = await fetchFn('/api/ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: question.trim(),
            context: context,
            history: history
          })
        });
        var data = await res.json().catch(function () { return {}; });
        if (res.ok && data && data.reply) {
          return { ok: true, reply: data.reply, provider: 'gemini' };
        }
        // Graceful fallback when Gemini is not configured or unavailable
        var localRes = answerLocally(question, context, calc);
        return {
          ok: true,
          reply: localRes.reply,
          provider: 'local',
          notice: (data && data.message) || 'Gemini is unavailable; answered using the local rules-based assistant.'
        };
      } catch (err) {
        var fallback = answerLocally(question, context, calc);
        return {
          ok: true,
          reply: fallback.reply,
          provider: 'local',
          notice: 'Could not reach the AI server; answered using the local rules-based assistant.'
        };
      }
    }

    var localOnly = answerLocally(question, context, calc);
    return { ok: true, reply: localOnly.reply, provider: 'local' };
  }

  var api = {
    SUGGESTED_QUESTIONS: SUGGESTED_QUESTIONS,
    buildMinimalContext: buildMinimalContext,
    answerLocally: answerLocally,
    askAssistant: askAssistant
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.MoneyWiseAI = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
