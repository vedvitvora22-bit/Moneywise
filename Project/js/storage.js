/**
 * MoneyWise Storage & Persistence Layer
 * Handles versioned localStorage, validation, corruption recovery, and JSON backup/restore.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'moneywise_data_v1';
  var SCHEMA_VERSION = 1;

  var INCOME_CATEGORIES = ['Pocket Money', 'Gift', 'Allowance', 'Other Income'];
  var EXPENSE_CATEGORIES = ['Food', 'Transport', 'Shopping', 'Entertainment', 'Education', 'Personal Care', 'Other'];
  var VALID_THEMES = ['light', 'dark'];
  var VALID_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP'];

  var VALID_CHALLENGE_STATUSES = ['suggested', 'active', 'completed', 'dismissed'];

  function createEmptyState() {
    return {
      version: SCHEMA_VERSION,
      transactions: [],
      savingsGoals: [],
      savingsContributions: [],
      budgets: [],
      milestones: [],
      challenges: [],
      preferences: {
        theme: 'light',
        currency: 'INR',
        isSampleData: false
      }
    };
  }

  function getLocalTodayISO(nowDate) {
    var d = nowDate ? new Date(nowDate) : new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function isValidDateString(dateStr) {
    if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return false;
    }
    var parts = dateStr.split('-');
    var y = Number(parts[0]);
    var m = Number(parts[1]);
    var d = Number(parts[2]);
    var dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }

  function validateTransaction(tx, todayISO) {
    if (!tx || typeof tx !== 'object') return 'Invalid transaction object.';
    if (!isValidDateString(tx.date)) return 'Please enter a valid date (YYYY-MM-DD).';
    if (tx.type !== 'in' && tx.type !== 'out') return 'Transaction type must be Money In or Money Out.';
    var today = todayISO || getLocalTodayISO();
    if (tx.type === 'in' && tx.date > today) {
      return 'Income transactions cannot be dated in the future.';
    }
    var amount = Number(tx.amount);
    if (!Number.isFinite(amount) || amount <= 0) return 'Amount must be greater than zero.';
    var validCats = tx.type === 'in' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    if (validCats.indexOf(tx.category) === -1) return 'Please select a valid category for this transaction type.';
    if (tx.note !== undefined && typeof tx.note !== 'string') return 'Note must be text.';
    return null;
  }

  function validateGoal(goal) {
    if (!goal || typeof goal !== 'object') return 'Invalid goal object.';
    if (typeof goal.name !== 'string' || goal.name.trim().length === 0) return 'Goal name is required.';
    var target = Number(goal.targetAmount);
    if (!Number.isFinite(target) || target <= 0) return 'Target amount must be greater than zero.';
    if (!isValidDateString(goal.targetDate)) return 'Please enter a valid target date.';
    if (goal.description !== undefined && typeof goal.description !== 'string') return 'Description must be text.';
    return null;
  }

  function validateContribution(contrib) {
    if (!contrib || typeof contrib !== 'object') return 'Invalid contribution object.';
    if (typeof contrib.goalId !== 'string' || !contrib.goalId) return 'Goal ID is required.';
    var amount = Number(contrib.amount);
    if (!Number.isFinite(amount) || amount <= 0) return 'Contribution amount must be greater than zero.';
    if (!isValidDateString(contrib.date)) return 'Please enter a valid contribution date.';
    return null;
  }

  function validateBudget(budget) {
    if (!budget || typeof budget !== 'object') return 'Invalid budget object.';
    if (EXPENSE_CATEGORIES.indexOf(budget.category) === -1) return 'Please select a valid expense category.';
    var limit = Number(budget.limit);
    if (!Number.isFinite(limit) || limit <= 0) return 'Monthly budget limit must be greater than zero.';
    if (typeof budget.month !== 'string' || !/^\d{4}-\d{2}$/.test(budget.month)) {
      return 'Month must be in YYYY-MM format.';
    }
    return null;
  }

  function sanitizeState(raw) {
    var base = createEmptyState();
    if (!raw || typeof raw !== 'object' || Object.prototype.toString.call(raw) !== '[object Object]') {
      return { state: base, recovered: true };
    }

    var diagnostics = {
      transactions: { submitted: 0, accepted: 0, skipped: 0, reasons: [] },
      savingsGoals: { submitted: 0, accepted: 0, skipped: 0, reasons: [] },
      savingsContributions: { submitted: 0, accepted: 0, skipped: 0, reasons: [] },
      budgets: { submitted: 0, accepted: 0, skipped: 0, reasons: [] },
      milestones: { submitted: 0, accepted: 0, skipped: 0, reasons: [] },
      challenges: { submitted: 0, accepted: 0, skipped: 0, reasons: [] }
    };

    function recordSkip(collection, index, reason) {
      diagnostics[collection].skipped++;
      diagnostics[collection].reasons.push({ index: index, reason: reason });
    }

    var txIds = {};
    if (Array.isArray(raw.transactions)) {
      diagnostics.transactions.submitted = raw.transactions.length;
      raw.transactions.forEach(function (tx, i) {
        if (!tx || typeof tx !== 'object') {
          recordSkip('transactions', i, 'record is not an object');
          return;
        }
        if (typeof tx.id !== 'string' || !tx.id) {
          recordSkip('transactions', i, 'missing or invalid id');
          return;
        }
        if (txIds[tx.id]) {
          recordSkip('transactions', i, 'duplicate id');
          return;
        }
        var err = validateTransaction(tx);
        if (err !== null) {
          recordSkip('transactions', i, err);
          return;
        }
        txIds[tx.id] = true;
        base.transactions.push({
          id: tx.id,
          date: tx.date,
          type: tx.type,
          amount: Math.round(Number(tx.amount) * 100) / 100,
          category: tx.category,
          note: (tx.note || '').trim().slice(0, 200),
          createdAt: typeof tx.createdAt === 'string' ? tx.createdAt : new Date().toISOString()
        });
        diagnostics.transactions.accepted++;
      });
    }

    var goalIds = {};
    if (Array.isArray(raw.savingsGoals)) {
      diagnostics.savingsGoals.submitted = raw.savingsGoals.length;
      raw.savingsGoals.forEach(function (g, i) {
        if (!g || typeof g !== 'object') {
          recordSkip('savingsGoals', i, 'record is not an object');
          return;
        }
        if (typeof g.id !== 'string' || !g.id) {
          recordSkip('savingsGoals', i, 'missing or invalid id');
          return;
        }
        if (goalIds[g.id]) {
          recordSkip('savingsGoals', i, 'duplicate id');
          return;
        }
        var err = validateGoal(g);
        if (err !== null) {
          recordSkip('savingsGoals', i, err);
          return;
        }
        goalIds[g.id] = true;
        base.savingsGoals.push({
          id: g.id,
          name: g.name.trim().slice(0, 80),
          targetAmount: Math.round(Number(g.targetAmount) * 100) / 100,
          targetDate: g.targetDate,
          description: (g.description || '').trim().slice(0, 240),
          archived: Boolean(g.archived),
          createdAt: typeof g.createdAt === 'string' ? g.createdAt : new Date().toISOString()
        });
        diagnostics.savingsGoals.accepted++;
      });
    }

    if (Array.isArray(raw.savingsContributions)) {
      diagnostics.savingsContributions.submitted = raw.savingsContributions.length;
      raw.savingsContributions.forEach(function (c, i) {
        if (!c || typeof c !== 'object') {
          recordSkip('savingsContributions', i, 'record is not an object');
          return;
        }
        if (typeof c.id !== 'string' || !c.id) {
          recordSkip('savingsContributions', i, 'missing or invalid id');
          return;
        }
        if (typeof c.goalId !== 'string' || !c.goalId || !goalIds[c.goalId]) {
          recordSkip('savingsContributions', i, 'goal not found');
          return;
        }
        var err = validateContribution(c);
        if (err !== null) {
          recordSkip('savingsContributions', i, err);
          return;
        }
        base.savingsContributions.push({
          id: c.id,
          goalId: c.goalId,
          amount: Math.round(Number(c.amount) * 100) / 100,
          date: c.date,
          note: (c.note || '').trim().slice(0, 140)
        });
        diagnostics.savingsContributions.accepted++;
      });
    }

    if (Array.isArray(raw.budgets)) {
      diagnostics.budgets.submitted = raw.budgets.length;
      var seenBudget = {};
      raw.budgets.forEach(function (b, i) {
        if (!b || typeof b !== 'object') {
          recordSkip('budgets', i, 'record is not an object');
          return;
        }
        if (typeof b.id !== 'string' || !b.id) {
          recordSkip('budgets', i, 'missing or invalid id');
          return;
        }
        var key = b.month + '::' + b.category;
        if (seenBudget[key]) {
          recordSkip('budgets', i, 'duplicate month and category');
          return;
        }
        var err = validateBudget(b);
        if (err !== null) {
          recordSkip('budgets', i, err);
          return;
        }
        seenBudget[key] = true;
        base.budgets.push({
          id: b.id,
          category: b.category,
          month: b.month,
          limit: Math.round(Number(b.limit) * 100) / 100
        });
        diagnostics.budgets.accepted++;
      });
    }

    if (Array.isArray(raw.milestones)) {
      diagnostics.milestones.submitted = raw.milestones.length;
      var seenMilestone = {};
      raw.milestones.forEach(function (m, i) {
        if (!m || typeof m !== 'object') {
          recordSkip('milestones', i, 'record is not an object');
          return;
        }
        if (typeof m.id !== 'string' || !m.id) {
          recordSkip('milestones', i, 'missing or invalid id');
          return;
        }
        if (typeof m.goalId !== 'string' || !goalIds[m.goalId]) {
          recordSkip('milestones', i, 'goal not found');
          return;
        }
        if (typeof m.key !== 'string') {
          recordSkip('milestones', i, 'missing or invalid key');
          return;
        }
        var mKey = m.goalId + '::' + m.key;
        if (seenMilestone[mKey]) {
          recordSkip('milestones', i, 'duplicate milestone key for goal');
          return;
        }
        seenMilestone[mKey] = true;
        base.milestones.push({
          id: m.id,
          goalId: m.goalId,
          key: m.key,
          label: typeof m.label === 'string' ? m.label.slice(0, 100) : m.key,
          achievedDate: isValidDateString(m.achievedDate) ? m.achievedDate : getLocalTodayISO(),
          celebrated: Boolean(m.celebrated)
        });
        diagnostics.milestones.accepted++;
      });
    }

    if (Array.isArray(raw.challenges)) {
      diagnostics.challenges.submitted = raw.challenges.length;
      var seenChallenge = {};
      raw.challenges.forEach(function (ch, i) {
        if (!ch || typeof ch !== 'object') {
          recordSkip('challenges', i, 'record is not an object');
          return;
        }
        if (typeof ch.id !== 'string' || !ch.id || seenChallenge[ch.id]) {
          recordSkip('challenges', i, 'missing, invalid or duplicate id');
          return;
        }
        if (typeof ch.title !== 'string' || !ch.title.trim()) {
          recordSkip('challenges', i, 'title is required');
          return;
        }
        if (VALID_CHALLENGE_STATUSES.indexOf(ch.status) === -1) {
          recordSkip('challenges', i, 'invalid status');
          return;
        }
        seenChallenge[ch.id] = true;
        base.challenges.push({
          id: ch.id,
          templateKey: typeof ch.templateKey === 'string' ? ch.templateKey : ch.id,
          title: ch.title.trim().slice(0, 100),
          description: typeof ch.description === 'string' ? ch.description.trim().slice(0, 240) : '',
          type: typeof ch.type === 'string' ? ch.type : 'habit',
          targetAmount: Number.isFinite(Number(ch.targetAmount)) && Number(ch.targetAmount) > 0 ? Math.round(Number(ch.targetAmount) * 100) / 100 : 0,
          progressAmount: Number.isFinite(Number(ch.progressAmount)) && Number(ch.progressAmount) >= 0 ? Math.round(Number(ch.progressAmount) * 100) / 100 : 0,
          targetDays: Number.isFinite(Number(ch.targetDays)) && Number(ch.targetDays) > 0 ? Math.round(Number(ch.targetDays)) : 7,
          targetCategory: typeof ch.targetCategory === 'string' ? ch.targetCategory : '',
          goalId: typeof ch.goalId === 'string' && goalIds[ch.goalId] ? ch.goalId : '',
          status: ch.status,
          acceptedDate: isValidDateString(ch.acceptedDate) ? ch.acceptedDate : '',
          completedDate: isValidDateString(ch.completedDate) ? ch.completedDate : ''
        });
        diagnostics.challenges.accepted++;
      });
    }

    if (raw.preferences && typeof raw.preferences === 'object') {
      if (VALID_THEMES.indexOf(raw.preferences.theme) !== -1) {
        base.preferences.theme = raw.preferences.theme;
      }
      if (VALID_CURRENCIES.indexOf(raw.preferences.currency) !== -1) {
        base.preferences.currency = raw.preferences.currency;
      }
      base.preferences.isSampleData = Boolean(raw.preferences.isSampleData);
    }

    return { state: base, recovered: false, diagnostics: diagnostics };
  }

  function loadState(storageObj) {
    var store = storageObj || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return { state: createEmptyState(), error: null };
    try {
      var rawText = store.getItem(STORAGE_KEY);
      if (!rawText) {
        var fresh = createEmptyState();
        saveState(fresh, store);
        return { state: fresh, error: null };
      }
      var parsed = JSON.parse(rawText);
      var result = sanitizeState(parsed);
      if (result.recovered) {
        saveState(result.state, store);
        return { state: result.state, error: 'Corrupted local data was reset safely.', diagnostics: null };
      }
      return { state: result.state, error: null, diagnostics: result.diagnostics };
    } catch (e) {
      var fallback = createEmptyState();
      saveState(fallback, store);
      return { state: fallback, error: 'Corrupted local data was detected and safely reinitialized.' };
    }
  }

  function saveState(state, storageObj) {
    var store = storageObj || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return false;
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  function validateBackupPayload(jsonText) {
    var parsed;
    try {
      parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
    } catch (e) {
      return { valid: false, error: 'The selected file is not valid JSON.' };
    }
    if (!parsed || typeof parsed !== 'object' || Number(parsed.version) !== SCHEMA_VERSION) {
      return { valid: false, error: 'Unsupported or missing MoneyWise backup version.' };
    }
    if (!Array.isArray(parsed.transactions) || !Array.isArray(parsed.savingsGoals)) {
      return { valid: false, error: 'Backup file is missing required MoneyWise collections.' };
    }
    var sanitized = sanitizeState(parsed);
    return {
      valid: true,
      state: sanitized.state,
      diagnostics: sanitized.diagnostics,
      summary: {
        transactions: sanitized.state.transactions.length,
        goals: sanitized.state.savingsGoals.length,
        contributions: sanitized.state.savingsContributions.length,
        budgets: sanitized.state.budgets.length,
        milestones: sanitized.state.milestones.length,
        challenges: sanitized.state.challenges.length
      }
    };
  }

  function generateId(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function createSampleData(todayStr) {
    var baseDate = todayStr ? new Date(todayStr + 'T00:00:00') : new Date();
    function offsetDate(days) {
      var d = new Date(baseDate.getTime());
      d.setDate(d.getDate() + days);
      var y = d.getFullYear();
      var m = String(d.getMonth() + 1).padStart(2, '0');
      var day = String(d.getDate()).padStart(2, '0');
      return y + '-' + m + '-' + day;
    }
    var currentMonth = offsetDate(0).slice(0, 7);
    var prevMonthDate = new Date(baseDate.getFullYear(), baseDate.getMonth() - 1, 15);
    var prevMonth = prevMonthDate.getFullYear() + '-' + String(prevMonthDate.getMonth() + 1).padStart(2, '0');

    var state = createEmptyState();
    state.preferences.isSampleData = true;
    state.transactions = [
      { id: generateId('tx'), date: prevMonth + '-02', type: 'in', amount: 4500, category: 'Pocket Money', note: 'Last month allowance', createdAt: new Date().toISOString() },
      { id: generateId('tx'), date: prevMonth + '-10', type: 'out', amount: 1100, category: 'Food', note: 'College canteen & snacks', createdAt: new Date().toISOString() },
      { id: generateId('tx'), date: prevMonth + '-18', type: 'out', amount: 750, category: 'Transport', note: 'Metro card recharge', createdAt: new Date().toISOString() },
      { id: generateId('tx'), date: offsetDate(-12), type: 'in', amount: 5000, category: 'Pocket Money', note: 'Monthly pocket money', createdAt: new Date().toISOString() },
      { id: generateId('tx'), date: offsetDate(-9), type: 'in', amount: 1500, category: 'Gift', note: 'Birthday gift from aunt', createdAt: new Date().toISOString() },
      { id: generateId('tx'), date: offsetDate(-7), type: 'out', amount: 1450, category: 'Food', note: 'Group lunch & coffee', createdAt: new Date().toISOString() },
      { id: generateId('tx'), date: offsetDate(-5), type: 'out', amount: 850, category: 'Education', note: 'Reference textbook', createdAt: new Date().toISOString() },
      { id: generateId('tx'), date: offsetDate(-3), type: 'out', amount: 620, category: 'Transport', note: 'Bus pass & auto rides', createdAt: new Date().toISOString() },
      { id: generateId('tx'), date: offsetDate(-1), type: 'out', amount: 480, category: 'Entertainment', note: 'Weekend movie ticket', createdAt: new Date().toISOString() }
    ];

    var g1 = generateId('goal');
    var g2 = generateId('goal');
    state.savingsGoals = [
      { id: g1, name: 'Noise-Cancelling Headphones', targetAmount: 4500, targetDate: offsetDate(12), description: 'For library study sessions', createdAt: new Date().toISOString() },
      { id: g2, name: 'College Tech Fest Trip', targetAmount: 6000, targetDate: offsetDate(45), description: 'Travel and registration', createdAt: new Date().toISOString() }
    ];
    state.savingsContributions = [
      { id: generateId('contrib'), goalId: g1, amount: 2500, date: offsetDate(-6), note: 'Saved from pocket money' },
      { id: generateId('contrib'), goalId: g2, amount: 1500, date: offsetDate(-4), note: 'Initial trip fund' }
    ];
    state.budgets = [
      { id: generateId('bgt'), category: 'Food', month: currentMonth, limit: 1800 },
      { id: generateId('bgt'), category: 'Entertainment', month: currentMonth, limit: 1000 }
    ];
    return state;
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    SCHEMA_VERSION: SCHEMA_VERSION,
    INCOME_CATEGORIES: INCOME_CATEGORIES,
    EXPENSE_CATEGORIES: EXPENSE_CATEGORIES,
    VALID_CURRENCIES: VALID_CURRENCIES,
    createEmptyState: createEmptyState,
    getLocalTodayISO: getLocalTodayISO,
    isValidDateString: isValidDateString,
    validateTransaction: validateTransaction,
    validateGoal: validateGoal,
    validateContribution: validateContribution,
    validateBudget: validateBudget,
    loadState: loadState,
    saveState: saveState,
    validateBackupPayload: validateBackupPayload,
    generateId: generateId,
    createSampleData: createSampleData
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.MoneyWiseStorage = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
