/**
 * MoneyWise Smart Savings Challenges Engine
 * Generates realistic, voluntary, non-duplicate financial challenges based on actual user activity.
 */
(function (global) {
  'use strict';

  function buildSuggestedChallenges(state, calc, todayISO) {
    var today = todayISO || calc.getTodayISO();
    var currency = (state.preferences && state.preferences.currency) || 'INR';
    var summary = calc.computeSummary(state);
    var txs = state.transactions || [];
    var goals = state.savingsGoals || [];
    var contribs = state.savingsContributions || [];
    var existing = state.challenges || [];
    var currentMonth = today.slice(0, 7);

    var usedKeys = {};
    existing.forEach(function (ch) {
      usedKeys[ch.templateKey] = true;
    });

    var suggestions = [];

    // 1. Weekly small voluntary goal contribution (only if incomplete goal & positive unallocated cash)
    var incompleteGoal = goals.find(function (g) {
      return calc.computeGoalMetrics(g, contribs, today).remaining > 0;
    });
    if (incompleteGoal && summary.unallocatedBalance >= 50) {
      var gm = calc.computeGoalMetrics(incompleteGoal, contribs, today);
      var realisticAmt = Math.min(
        gm.remaining,
        summary.unallocatedBalance,
        Math.max(50, Math.round((summary.unallocatedBalance * 0.15) / 10) * 10)
      );
      var key1 = 'weekly_goal_' + incompleteGoal.id;
      if (realisticAmt >= 50 && !usedKeys[key1]) {
        suggestions.push({
          id: 'ch_' + key1,
          templateKey: key1,
          title: 'Save ' + calc.formatCurrency(realisticAmt, currency) + ' towards "' + incompleteGoal.name + '"',
          description: 'Make a voluntary contribution this week from your unallocated cash balance (' + calc.formatCurrency(summary.unallocatedBalance, currency) + ' available).',
          type: 'goal_contribution',
          targetAmount: realisticAmt,
          progressAmount: 0,
          targetDays: 7,
          targetCategory: '',
          goalId: incompleteGoal.id,
          status: 'suggested',
          acceptedDate: '',
          completedDate: ''
        });
      }
    }

    // 2. Review a category's spending against its budget (or highest discretionary category)
    var budgetsProgress = calc.computeBudgetsProgress(state.budgets, txs, currentMonth);
    var reviewTarget = budgetsProgress.find(function (b) { return b.percentage >= 60; }) || budgetsProgress[0];
    if (reviewTarget) {
      var key2 = 'review_budget_' + reviewTarget.category + '_' + currentMonth;
      if (!usedKeys[key2]) {
        suggestions.push({
          id: 'ch_' + key2,
          templateKey: key2,
          title: 'Review ' + reviewTarget.category + ' spending vs budget',
          description: 'Check your ' + reviewTarget.category + ' expenses (' + calc.formatCurrency(reviewTarget.spent, currency) + ' of ' + calc.formatCurrency(reviewTarget.limit, currency) + ' used in ' + currentMonth + ') and decide if your limit still fits.',
          type: 'budget_review',
          targetAmount: 0,
          progressAmount: 0,
          targetDays: 7,
          targetCategory: reviewTarget.category,
          goalId: '',
          status: 'suggested',
          acceptedDate: '',
          completedDate: ''
        });
      }
    }

    // 3. Review & annotate unlabelled transactions (empty note)
    var unlabelledCount = txs.filter(function (t) { return !t.note || !t.note.trim(); }).length;
    if (unlabelledCount > 0 && !usedKeys.annotate_unlabelled) {
      suggestions.push({
        id: 'ch_annotate_unlabelled',
        templateKey: 'annotate_unlabelled',
        title: 'Add notes to ' + Math.min(5, unlabelledCount) + ' unlabelled transaction(s)',
        description: 'You have ' + unlabelledCount + ' transaction(s) without a note. Adding short notes makes search and insights more helpful.',
        type: 'categorise',
        targetAmount: Math.min(5, unlabelledCount),
        progressAmount: 0,
        targetDays: 7,
        targetCategory: '',
        goalId: '',
        status: 'suggested',
        acceptedDate: '',
        completedDate: ''
      });
    }

    // 4. Track spending for 7 days (always realistic & voluntary)
    if (!usedKeys.track_7_days) {
      suggestions.push({
        id: 'ch_track_7_days',
        templateKey: 'track_7_days',
        title: 'Track your spending for 7 days',
        description: 'Record your daily Money Out entries for one week to build a clear picture of your habits—no spending cuts required.',
        type: 'habit',
        targetAmount: 7,
        progressAmount: 0,
        targetDays: 7,
        targetCategory: '',
        goalId: '',
        status: 'suggested',
        acceptedDate: '',
        completedDate: ''
      });
    }

    // 5. Weekly savings consistency target (if goals exist)
    if (goals.length > 0 && !usedKeys.weekly_consistency) {
      suggestions.push({
        id: 'ch_weekly_consistency',
        templateKey: 'weekly_consistency',
        title: 'Complete a weekly savings check-in',
        description: 'Review your active savings goals and make any comfortable contribution that fits your current unallocated balance.',
        type: 'consistency',
        targetAmount: 1,
        progressAmount: 0,
        targetDays: 7,
        targetCategory: '',
        goalId: goals[0].id,
        status: 'suggested',
        acceptedDate: '',
        completedDate: ''
      });
    }

    return suggestions;
  }

  function computeChallengeProgress(challenge, state, calc, todayISO) {
    var today = todayISO || calc.getTodayISO();
    if (challenge.status === 'completed') {
      return { current: challenge.targetAmount || 1, target: challenge.targetAmount || 1, percentage: 100 };
    }
    if (challenge.type === 'goal_contribution' && challenge.goalId && challenge.acceptedDate) {
      var sum = 0;
      (state.savingsContributions || []).forEach(function (c) {
        if (c.goalId === challenge.goalId && c.date >= challenge.acceptedDate) {
          sum += Number(c.amount) || 0;
        }
      });
      var target = Math.max(1, Number(challenge.targetAmount) || 1);
      var pct = Math.min(100, Math.round((sum / target) * 100));
      return { current: calc.round2(sum), target: target, percentage: pct };
    }
    if (challenge.type === 'habit' && challenge.acceptedDate) {
      var distinctDays = {};
      (state.transactions || []).forEach(function (t) {
        if (t.date >= challenge.acceptedDate && t.date <= today) {
          distinctDays[t.date] = true;
        }
      });
      var dayCount = Object.keys(distinctDays).length;
      var dayTarget = Math.max(1, Number(challenge.targetAmount) || 7);
      return { current: dayCount, target: dayTarget, percentage: Math.min(100, Math.round((dayCount / dayTarget) * 100)) };
    }
    var prog = Number(challenge.progressAmount) || 0;
    var tgt = Math.max(1, Number(challenge.targetAmount) || 1);
    return { current: prog, target: tgt, percentage: Math.min(100, Math.round((prog / tgt) * 100)) };
  }

  var api = {
    buildSuggestedChallenges: buildSuggestedChallenges,
    computeChallengeProgress: computeChallengeProgress
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.MoneyWiseChallenges = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
