'use strict';

var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var Storage = require('../js/storage.js');
var Calc = require('../js/calculations.js');
var Insights = require('../js/insights.js');
var Challenges = require('../js/challenges.js');
var AI = require('../js/ai.js');
var apiHandler = require('../api/ai.js');

var passed = 0;
var failed = 0;
var asyncTests = [];

function test(name, fn) {
  try {
    var res = fn();
    if (res && typeof res.then === 'function') {
      asyncTests.push({ name: name, promise: res });
    } else {
      passed++;
      console.log('PASS:', name);
    }
  } catch (err) {
    failed++;
    console.error('FAIL:', name, '->', err.message);
  }
}

function makeMockStorage(initial) {
  var store = initial || {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: function (k, v) { store[k] = String(v); },
    removeItem: function (k) { delete store[k]; }
  };
}

// 1. Transaction validation (basic + future income policy)
test('Rejects invalid transactions (zero, negative, bad date, bad type, bad category)', function () {
  var today = '2026-12-06';
  assert.notStrictEqual(Storage.validateTransaction({ date: '2026-02-30', type: 'out', amount: 100, category: 'Food' }, today), null);
  assert.notStrictEqual(Storage.validateTransaction({ date: '2026-12-06', type: 'out', amount: 0, category: 'Food' }, today), null);
  assert.notStrictEqual(Storage.validateTransaction({ date: '2026-12-06', type: 'out', amount: -50, category: 'Food' }, today), null);
  assert.notStrictEqual(Storage.validateTransaction({ date: '2026-12-06', type: 'transfer', amount: 50, category: 'Food' }, today), null);
  assert.notStrictEqual(Storage.validateTransaction({ date: '2026-12-06', type: 'in', amount: 50, category: 'Food' }, today), null);
  // Future-dated expense remains allowed
  assert.strictEqual(Storage.validateTransaction({ date: '2027-01-15', type: 'out', amount: 200, category: 'Food', note: 'Planned' }, today), null);
});

test('Future-dated income validation: today & yesterday accepted, tomorrow rejected, storage untouched', function () {
  var today = '2026-12-06';
  assert.strictEqual(Storage.validateTransaction({ date: '2026-12-06', type: 'in', amount: 500, category: 'Pocket Money' }, today), null);
  assert.strictEqual(Storage.validateTransaction({ date: '2026-12-05', type: 'in', amount: 500, category: 'Pocket Money' }, today), null);
  var err = Storage.validateTransaction({ date: '2026-12-07', type: 'in', amount: 500, category: 'Pocket Money' }, today);
  assert.strictEqual(err, 'Income transactions cannot be dated in the future.');

  // Editing an existing income to a future date is rejected and does not alter stored data
  var store = makeMockStorage();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-05', type: 'in', amount: 1000, category: 'Pocket Money', note: 'Orig' });
  Storage.saveState(initial, store);
  var edited = { id: 'tx_1', date: '2026-12-10', type: 'in', amount: 1000, category: 'Pocket Money', note: 'Edited' };
  assert.strictEqual(Storage.validateTransaction(edited, today), 'Income transactions cannot be dated in the future.');
  var reloaded = Storage.loadState(store);
  assert.strictEqual(reloaded.state.transactions[0].date, '2026-12-05');
});

// 2. Financial calculation rules & no double-counting
test('Computes cashBalance, allocatedSavings, and unallocatedBalance accurately', function () {
  var state = Storage.createEmptyState();
  state.transactions = [
    { id: 't1', date: '2026-12-01', type: 'in', amount: 5000, category: 'Pocket Money', note: '' },
    { id: 't2', date: '2026-12-02', type: 'out', amount: 1200, category: 'Food', note: '' }
  ];
  state.savingsGoals = [
    { id: 'g1', name: 'Books', targetAmount: 2000, targetDate: '2026-12-20', description: '' }
  ];
  state.savingsContributions = [
    { id: 'c1', goalId: 'g1', amount: 1500, date: '2026-12-03', note: '' }
  ];
  var s = Calc.computeSummary(state);
  assert.strictEqual(s.totalIncome, 5000);
  assert.strictEqual(s.totalExpenses, 1200);
  assert.strictEqual(s.cashBalance, 3800);
  assert.strictEqual(s.allocatedSavings, 1500);
  assert.strictEqual(s.unallocatedBalance, 2300);
});

// 3. Transaction filtering & newest-first sorting
test('Filters transactions by search, type, category, and date range (newest first)', function () {
  var txs = [
    { id: '1', date: '2026-12-01', type: 'in', amount: 2000, category: 'Pocket Money', note: 'Dec' },
    { id: '2', date: '2026-12-05', type: 'out', amount: 250, category: 'Food', note: 'Coffee' },
    { id: '3', date: '2026-12-03', type: 'out', amount: 400, category: 'Transport', note: 'Metro' }
  ];
  var all = Calc.filterTransactions(txs, {});
  assert.strictEqual(all[0].id, '2');
  assert.strictEqual(all[2].id, '1');

  var filtered = Calc.filterTransactions(txs, { type: 'out', category: 'Food', search: 'coffee', startDate: '2026-12-04', endDate: '2026-12-06' });
  assert.strictEqual(filtered.length, 1);
  assert.strictEqual(filtered[0].id, '2');
});

// 3b. Unified Activity History builder
test('Builds unified activity history from income, expenses, and savings contributions (newest first)', function () {
  var state = Storage.createEmptyState();
  state.transactions = [
    { id: 'tx_in', date: '2026-12-05', type: 'in', amount: 2000, category: 'Pocket Money', note: 'Allowance', createdAt: '2026-12-05T10:00:00Z' },
    { id: 'tx_out', date: '2026-12-03', type: 'out', amount: 400, category: 'Food', note: 'Lunch', createdAt: '2026-12-03T09:00:00Z' }
  ];
  var g1 = Storage.generateId('goal');
  state.savingsGoals = [{ id: g1, name: 'Headphones', targetAmount: 5000, targetDate: '2026-12-31', description: '' }];
  state.savingsContributions = [
    { id: 'c1', goalId: g1, amount: 500, date: '2026-12-04', note: 'Saved from allowance' }
  ];

  var activity = Calc.buildActivityHistory(state);
  assert.strictEqual(activity.length, 3, 'income + expense + contribution combined into one feed');

  // Newest first: 12-05 income, 12-04 contribution, 12-03 expense
  assert.strictEqual(activity[0].date, '2026-12-05');
  assert.strictEqual(activity[0].recordId, 'tx_in');
  assert.strictEqual(activity[0].recordType, 'income');
  assert.strictEqual(activity[0].activityType, 'Income');
  assert.strictEqual(activity[0].amount, 2000);
  assert.strictEqual(activity[0].description, 'Allowance');
  assert.strictEqual(activity[0].goalName, null);
  assert.strictEqual(activity[0].source, 'transaction');

  assert.strictEqual(activity[1].date, '2026-12-04');
  assert.strictEqual(activity[1].recordId, 'c1');
  assert.strictEqual(activity[1].recordType, 'savings_contribution');
  assert.strictEqual(activity[1].activityType, 'Savings Contribution');
  assert.strictEqual(activity[1].amount, 500);
  assert.strictEqual(activity[1].description, 'Saved from allowance');
  assert.strictEqual(activity[1].goalName, 'Headphones');
  assert.strictEqual(activity[1].goalId, g1);
  assert.strictEqual(activity[1].source, 'savingsContribution');
  assert.strictEqual(activity[1].sourceId, 'c1');

  assert.strictEqual(activity[2].date, '2026-12-03');
  assert.strictEqual(activity[2].recordId, 'tx_out');
  assert.strictEqual(activity[2].recordType, 'expense');
  assert.strictEqual(activity[2].activityType, 'Expense');
  assert.strictEqual(activity[2].description, 'Lunch');
});

test('Does not insert contributions into state.transactions and does not count them as expenses', function () {
  var state = Storage.createEmptyState();
  state.transactions = [
    { id: 't1', date: '2026-12-01', type: 'in', amount: 5000, category: 'Pocket Money', note: '' },
    { id: 't2', date: '2026-12-02', type: 'out', amount: 1200, category: 'Food', note: '' }
  ];
  var g1 = Storage.generateId('goal');
  state.savingsGoals = [{ id: g1, name: 'Books', targetAmount: 2000, targetDate: '2026-12-20', description: '' }];
  state.savingsContributions = [{ id: 'c1', goalId: g1, amount: 1500, date: '2026-12-03', note: '' }];

  var before = JSON.stringify(state);
  var activity = Calc.buildActivityHistory(state);
  var after = JSON.stringify(state);
  assert.strictEqual(before, after, 'activity builder must not mutate state');
  assert.strictEqual(state.transactions.length, 2, 'contributions must not be inserted into state.transactions');

  var summary = Calc.computeSummary(state);
  assert.strictEqual(summary.totalExpenses, 1200, 'contributions must not count as expenses');
  assert.strictEqual(summary.allocatedSavings, 1500);

  var contribRecords = activity.filter(function (r) { return r.recordType === 'savings_contribution'; });
  assert.strictEqual(contribRecords.length, 1);
});

test('Handles missing or deleted goal references gracefully', function () {
  var state = Storage.createEmptyState();
  state.savingsContributions = [
    { id: 'c_orphan', goalId: 'deleted_goal_123', amount: 300, date: '2026-12-01', note: '' }
  ];

  var activity = Calc.buildActivityHistory(state);
  assert.strictEqual(activity.length, 1);
  assert.strictEqual(activity[0].recordType, 'savings_contribution');
  assert.strictEqual(activity[0].recordId, 'c_orphan');
  assert.strictEqual(activity[0].goalId, 'deleted_goal_123');
  assert.strictEqual(activity[0].goalName, null, 'deleted goal reference must not crash; goalName is null');
  assert.strictEqual(activity[0].amount, 300);
  assert.ok(activity[0].description.indexOf('Savings Goal') !== -1, 'falls back to a generic description');
});

test('Activity history supports type filtering and search', function () {
  var state = Storage.createEmptyState();
  state.transactions = [
    { id: 't1', date: '2026-12-01', type: 'in', amount: 1000, category: 'Pocket Money', note: 'Monthly allowance' },
    { id: 't2', date: '2026-12-02', type: 'out', amount: 250, category: 'Food', note: 'Coffee' }
  ];
  var g1 = Storage.generateId('goal');
  state.savingsGoals = [{ id: g1, name: 'Trip', targetAmount: 1000, targetDate: '2026-12-31', description: '' }];
  state.savingsContributions = [{ id: 'c1', goalId: g1, amount: 100, date: '2026-12-03', note: 'Trip fund' }];

  var activity = Calc.buildActivityHistory(state);
  assert.strictEqual(activity.length, 3);

  var byType = function (type) { return activity.filter(function (r) { return r.recordType === type; }); };
  assert.strictEqual(byType('income').length, 1);
  assert.strictEqual(byType('income')[0].recordId, 't1');
  assert.strictEqual(byType('expense').length, 1);
  assert.strictEqual(byType('expense')[0].recordId, 't2');
  assert.strictEqual(byType('savings_contribution').length, 1);
  assert.strictEqual(byType('savings_contribution')[0].recordId, 'c1');

  var searched = activity.filter(function (r) {
    var hay = [(r.description || ''), (r.goalName || ''), r.date, String(r.amount), r.activityType].join(' ').toLowerCase();
    return hay.indexOf('trip') !== -1;
  });
  assert.strictEqual(searched.length, 1);
  assert.strictEqual(searched[0].recordId, 'c1');
});

// 4. Savings goal metrics & edge cases
test('Handles goal progress, daily/weekly pace, past deadlines, today, and completed goals', function () {
  var g1 = { id: 'g1', name: 'Headphones', targetAmount: 3000, targetDate: '2026-12-16' };
  var m1 = Calc.computeGoalMetrics(g1, [{ goalId: 'g1', amount: 1500 }], '2026-12-06');
  assert.strictEqual(m1.remaining, 1500);
  assert.strictEqual(m1.percentage, 50);
  assert.strictEqual(m1.daysRemaining, 10);
  assert.strictEqual(m1.requiredDaily, 150);

  var gPast = { id: 'g2', name: 'Trip', targetAmount: 1000, targetDate: '2026-12-01' };
  var mPast = Calc.computeGoalMetrics(gPast, [], '2026-12-06');
  assert.strictEqual(mPast.status, 'overdue');

  var gToday = { id: 'g3', name: 'Book', targetAmount: 500, targetDate: '2026-12-06' };
  var mToday = Calc.computeGoalMetrics(gToday, [], '2026-12-06');
  assert.strictEqual(mToday.status, 'at_risk');

  var gDone = { id: 'g4', name: 'Bag', targetAmount: 1000, targetDate: '2026-12-01' };
  var mDone = Calc.computeGoalMetrics(gDone, [{ goalId: 'g4', amount: 1200 }], '2026-12-06');
  assert.strictEqual(mDone.remaining, 0);
  assert.strictEqual(mDone.status, 'completed');
});

// 5. Monthly budgets
test('Calculates monthly budget spent, remaining, warning, and exceeded states', function () {
  var budgets = [
    { id: 'b1', category: 'Food', month: '2026-12', limit: 1000 },
    { id: 'b2', category: 'Transport', month: '2026-12', limit: 500 }
  ];
  var txs = [
    { id: 't1', date: '2026-12-02', type: 'out', amount: 850, category: 'Food' },
    { id: 't2', date: '2026-12-04', type: 'out', amount: 600, category: 'Transport' }
  ];
  var res = Calc.computeBudgetsProgress(budgets, txs, '2026-12');
  assert.strictEqual(res[0].category, 'Transport');
  assert.strictEqual(res[0].status, 'exceeded');
  assert.strictEqual(res[0].remaining, -100);
  assert.strictEqual(res[1].category, 'Food');
  assert.strictEqual(res[1].status, 'warning');
  assert.strictEqual(res[1].remaining, 150);
});

// 6. Upgraded Insights engine (all categories, insufficient data, reactivity)
test('Generates structured insights across categories and handles insufficient data & updates', function () {
  var empty = Storage.createEmptyState();
  assert.strictEqual(Insights.generateInsights(empty, Calc, '2026-12-06').length, 0);

  var sample = Storage.createSampleData('2026-12-06');
  var alerts = Insights.generateInsights(sample, Calc, '2026-12-06');
  assert.ok(alerts.length >= 4);
  assert.ok(alerts.some(function (a) { return a.group === 'Spending Behaviour'; }));
  assert.ok(alerts.some(function (a) { return a.group === 'Savings Behaviour' && a.category === 'Deadline'; }));
  assert.ok(alerts.some(function (a) { return a.group === 'Personalised Recommendations' && a.kind === 'recommendation'; }));

  // Insights update when transactions change (push Food over 1800 budget)
  sample.transactions.push({ id: 'extra_food', date: '2026-12-06', type: 'out', amount: 1900, category: 'Food', note: 'Dinner' });
  var updatedAlerts = Insights.generateInsights(sample, Calc, '2026-12-06');
  assert.ok(updatedAlerts.some(function (a) { return a.group === 'Budget Intelligence' && a.category === 'Budget Exceeded'; }));
});

// 7. Corrupted localStorage recovery & JSON backup validation
test('Safely recovers from corrupted localStorage and validates JSON backups', function () {
  var badStore = makeMockStorage({ moneywise_data_v1: '{broken-json' });
  var loaded = Storage.loadState(badStore);
  assert.strictEqual(loaded.state.version, 1);
  assert.ok(loaded.error);

  var badBackup = Storage.validateBackupPayload('{"version":99}');
  assert.strictEqual(badBackup.valid, false);

  var sample = Storage.createSampleData('2026-12-06');
  var goodBackup = Storage.validateBackupPayload(JSON.stringify(sample));
  assert.strictEqual(goodBackup.valid, true);
  assert.strictEqual(goodBackup.summary.transactions, sample.transactions.length);
});

// 8. MoneyWise AI is 100% local: provider is always 'local', no external calls
test('AI assistant always returns provider local and never calls a network function', async function () {
  var sample = Storage.createSampleData('2026-12-06');
  var fetchCalled = false;
  var mockFetch = async function () {
    fetchCalled = true;
    return { ok: true, json: async function () { return { reply: 'remote', provider: 'gemini' }; } };
  };

  // Empty question is rejected locally
  var emptyRes = await AI.askAssistant({ question: '   ', state: sample, calc: Calc, consentGranted: false });
  assert.strictEqual(emptyRes.ok, false);
  assert.strictEqual(emptyRes.error, 'Please enter a question before sending.');

  // Real question with useGemini true and a supplied fetchFn: fetchFn must not fire
  var res = await AI.askAssistant({
    question: 'Where am I spending the most?',
    state: sample,
    calc: Calc,
    consentGranted: true,
    useGemini: true,
    fetchFn: mockFetch
  });
  assert.strictEqual(fetchCalled, false);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.provider, 'local');
});

test('Financial context is never transmitted to a supplied fetchFn', async function () {
  var sample = Storage.createSampleData('2026-12-06');
  var transmitted = null;
  var mockFetch = async function (_url, opts) {
    transmitted = opts;
    return { ok: true, json: async function () { return { reply: 'remote', provider: 'gemini' }; } };
  };

  var res = await AI.askAssistant({
    question: 'Where am I spending the most?',
    state: sample,
    calc: Calc,
    consentGranted: true,
    useGemini: true,
    fetchFn: mockFetch
  });
  assert.strictEqual(transmitted, null);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.provider, 'local');
});

test('Assistant works when no network function is available', async function () {
  var sample = Storage.createSampleData('2026-12-06');
  var res = await AI.askAssistant({
    question: 'Compare my spending this month vs last month.',
    state: sample,
    calc: Calc,
    insights: Insights,
    consentGranted: true,
    useGemini: false
  });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.provider, 'local');
  assert.ok(typeof res.reply === 'string' && res.reply.length > 0);
});

test('Local responses use recorded financial data instead of invented figures', async function () {
  var today = new Date().toISOString().slice(0, 10);
  var month = today.slice(0, 7);
  var state = Storage.createEmptyState();
  state.transactions = [
    { id: 't1', date: today, type: 'in', amount: 5000, category: 'Pocket Money', note: '' },
    { id: 't2', date: today, type: 'out', amount: 1200, category: 'Food', note: 'Lunch' }
  ];
  var res = await AI.askAssistant({
    question: 'How much did I spend this month?',
    state: state,
    calc: Calc,
    consentGranted: true,
    useGemini: false
  });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.provider, 'local');
  assert.ok(res.reply.indexOf('1,200') !== -1);
  assert.ok(res.reply.indexOf('Food') !== -1);
  assert.ok(res.reply.indexOf(month) !== -1);
});

test('Missing or empty context is handled safely', async function () {
  var state = Storage.createSampleData('2026-12-06');

  var noConsent = await AI.askAssistant({
    question: 'Where am I spending the most?',
    state: state,
    calc: Calc,
    consentGranted: false
  });
  assert.strictEqual(noConsent.ok, true);
  assert.strictEqual(noConsent.provider, 'local');

  var emptyQuestion = await AI.askAssistant({
    question: '',
    state: state,
    calc: Calc,
    consentGranted: true
  });
  assert.strictEqual(emptyQuestion.ok, false);
  assert.strictEqual(emptyQuestion.error, 'Please enter a question before sending.');
});


test('Serverless api/ai.js returns 503 when GEMINI_API_KEY is missing and no secret exists in frontend', async function () {
  var origKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  var statusCode = null;
  var jsonBody = null;
  var mockRes = {
    setHeader: function () {},
    status: function (code) { statusCode = code; return this; },
    json: function (body) { jsonBody = body; return this; }
  };
  await apiHandler({ method: 'POST', headers: {}, body: { message: 'Hello' } }, mockRes);
  assert.strictEqual(statusCode, 503);
  assert.strictEqual(jsonBody.error, 'GEMINI_NOT_CONFIGURED');

  if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;

  // Verify frontend files do not reference GEMINI_API_KEY
  var jsDir = path.join(__dirname, '..', 'js');
  fs.readdirSync(jsDir).forEach(function (file) {
    var fullPath = path.join(jsDir, file);
    if (!fs.statSync(fullPath).isFile()) return; // skip directories such as js/lib/
    var content = fs.readFileSync(fullPath, 'utf8');
    assert.strictEqual(content.indexOf('GEMINI_API_KEY'), -1, file + ' must not reference GEMINI_API_KEY');
  });
});

// 10. AI relevant record retrieval, large-history bounding, historical comparisons & empty data
test('AI retrieves relevant transactions, monthly/yearly history, insights, and handles empty data', async function () {
  var empty = Storage.createEmptyState();
  var emptyRes = await AI.askAssistant({
    question: 'Compare my spending this month vs last month.',
    state: empty,
    calc: Calc,
    insights: Insights,
    consentGranted: true,
    useGemini: false
  });
  assert.strictEqual(emptyRes.ok, true);
  assert.ok(emptyRes.reply.indexOf('not available') !== -1);

  // Large history (> 40 transactions) is bounded to 25 relevant transactions
  var bigState = Storage.createSampleData('2026-12-06');
  for (var i = 0; i < 35; i++) {
    bigState.transactions.push({
      id: 'bulk_' + i,
      date: '2026-11-15',
      type: 'out',
      amount: 20,
      category: 'Other',
      note: 'Misc item ' + i
    });
  }
  bigState.transactions.push({
    id: 'match_coffee',
    date: '2026-10-05',
    type: 'out',
    amount: 180,
    category: 'Food',
    note: 'Specialty coffee beans'
  });

  var ctxObj = AI.buildMinimalContext(bigState, Calc, '2026-12-06', 'How much did I spend on coffee?', Insights);
  assert.strictEqual(ctxObj.relevantTransactions.length, 25);
  assert.ok(ctxObj.relevantTransactions.some(function (t) { return t.note === 'Specialty coffee beans'; }));
  assert.ok(ctxObj.monthlyHistory.length >= 2);
  assert.ok(ctxObj.yearlyHistory.length >= 1);
  assert.ok(ctxObj.recentContributions.length >= 1);
  assert.ok(ctxObj.insights.length >= 1);

  var cmpRes = await AI.askAssistant({
    question: 'Compare my spending this month vs last month.',
    state: bigState,
    calc: Calc,
    insights: Insights,
    consentGranted: true,
    useGemini: false
  });
  assert.strictEqual(cmpRes.ok, true);
  assert.ok(cmpRes.reply.indexOf('Recorded comparison') !== -1);
});

// 11. Savings milestones detection, duplicate prevention, and recalculation after edit/delete
test('Milestones detect thresholds, prevent duplicates, and recalculate after edits/deletions', function () {
  var state = Storage.createEmptyState();
  state.transactions.push({ id: 't1', date: '2026-12-01', type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  state.savingsGoals.push({ id: 'g1', name: 'Laptop', targetAmount: 1000, targetDate: '2026-12-30', description: '' });
  state.savingsContributions.push({ id: 'c1', goalId: 'g1', amount: 300, date: '2026-12-02', note: 'Start' });

  // First reconciliation: earns first, pct_10, pct_25
  var r1 = Calc.reconcileMilestones(state, '2026-12-06');
  state.milestones = r1.milestones;
  assert.strictEqual(r1.newlyEarned.length, 3);
  assert.ok(state.milestones.some(function (m) { return m.key === 'first'; }));
  assert.ok(state.milestones.some(function (m) { return m.key === 'pct_25'; }));

  // Mark celebrated & reconcile again: no duplicates or re-triggering
  state.milestones = state.milestones.map(function (m) { return Object.assign({}, m, { celebrated: true }); });
  var r2 = Calc.reconcileMilestones(state, '2026-12-06');
  assert.strictEqual(r2.newlyEarned.length, 0);
  assert.strictEqual(r2.milestones.length, 3);
  assert.strictEqual(r2.milestones[0].celebrated, true);

  // Edit contribution down to 50 (5%): pct_10 and pct_25 must be removed
  state.savingsContributions[0].amount = 50;
  var r3 = Calc.reconcileMilestones(state, '2026-12-06');
  state.milestones = r3.milestones;
  assert.strictEqual(state.milestones.length, 1);
  assert.strictEqual(state.milestones[0].key, 'first');

  // Delete contribution: all milestones removed
  state.savingsContributions = [];
  var r4 = Calc.reconcileMilestones(state, '2026-12-06');
  assert.strictEqual(r4.milestones.length, 0);
});

// 12. Smart savings challenges generation, completion, duplicate prevention, and localStorage persistence
test('Smart challenges generate realistic suggestions, prevent duplicates, and persist across reload', function () {
  var store = makeMockStorage();
  var state = Storage.createSampleData('2026-12-06');
  var rMs = Calc.reconcileMilestones(state, '2026-12-06');
  state.milestones = rMs.milestones;

  var suggestions = Challenges.buildSuggestedChallenges(state, Calc, '2026-12-06');
  assert.ok(suggestions.length >= 2);
  var goalCh = suggestions.find(function (c) { return c.type === 'goal_contribution'; });
  assert.ok(goalCh);

  // Accept challenge
  state.challenges.push(Object.assign({}, goalCh, {
    id: Storage.generateId('ch'),
    status: 'active',
    acceptedDate: '2026-12-06'
  }));

  // Accepted challenge should not be suggested again
  var nextSuggestions = Challenges.buildSuggestedChallenges(state, Calc, '2026-12-06');
  assert.strictEqual(nextSuggestions.some(function (c) { return c.templateKey === goalCh.templateKey; }), false);

  // Complete challenge & persist
  state.challenges[0].status = 'completed';
  state.challenges[0].completedDate = '2026-12-06';
  Storage.saveState(state, store);

  // Reload from localStorage and verify milestones + challenges persist
  var reloaded = Storage.loadState(store);
  assert.strictEqual(reloaded.state.challenges.length, 1);
  assert.strictEqual(reloaded.state.challenges[0].status, 'completed');
  assert.strictEqual(reloaded.state.milestones.length, rMs.milestones.length);
});

// 13. Import diagnostics and skipped-record handling (backup restore data integrity)
test('Completely valid backup is accepted with no skipped records', function () {
  var sample = Storage.createSampleData('2026-12-06');
  var res = Storage.validateBackupPayload(JSON.stringify(sample));
  assert.strictEqual(res.valid, true);
  assert.strictEqual(res.diagnostics.transactions.submitted, res.diagnostics.transactions.accepted);
  assert.strictEqual(res.diagnostics.transactions.skipped, 0);
  assert.strictEqual(res.diagnostics.savingsGoals.submitted, res.diagnostics.savingsGoals.accepted);
  assert.strictEqual(res.diagnostics.savingsGoals.skipped, 0);
  assert.strictEqual(res.diagnostics.savingsContributions.submitted, res.diagnostics.savingsContributions.accepted);
  assert.strictEqual(res.diagnostics.savingsContributions.skipped, 0);
  assert.strictEqual(res.diagnostics.budgets.submitted, res.diagnostics.budgets.accepted);
  assert.strictEqual(res.diagnostics.budgets.skipped, 0);
  assert.strictEqual(res.diagnostics.milestones.submitted, res.diagnostics.milestones.accepted);
  assert.strictEqual(res.diagnostics.milestones.skipped, 0);
  assert.strictEqual(res.diagnostics.challenges.submitted, res.diagnostics.challenges.accepted);
  assert.strictEqual(res.diagnostics.challenges.skipped, 0);
});

test('Invalid transactions are skipped with reasons', function () {
  var payload = {
    version: 1,
    transactions: [
      { id: 'tx_a', date: '2026-12-01', type: 'in', amount: 100, category: 'Pocket Money', note: 'ok' },
      { id: 'tx_bad', date: '2026-12-01', type: 'out', amount: 50, category: 'Nope', note: 'bad category' },
      { id: 'tx_a', date: '2026-12-02', type: 'out', amount: 10, category: 'Food', note: 'duplicate id' },
      { notx: true }
    ],
    savingsGoals: [],
    savingsContributions: [],
    budgets: [],
    milestones: [],
    challenges: [],
    preferences: { theme: 'light', currency: 'INR', isSampleData: false }
  };
  var res = Storage.validateBackupPayload(JSON.stringify(payload));
  assert.strictEqual(res.valid, true);
  assert.strictEqual(res.diagnostics.transactions.submitted, 4);
  assert.strictEqual(res.diagnostics.transactions.accepted, 1);
  assert.strictEqual(res.diagnostics.transactions.skipped, 3);
  assert.ok(res.diagnostics.transactions.reasons.length >= 3);
  assert.strictEqual(res.state.transactions.length, 1);
  assert.strictEqual(res.state.transactions[0].id, 'tx_a');
});

test('Orphan contributions are skipped (goal not found)', function () {
  var g1 = Storage.generateId('goal');
  var payload = {
    version: 1,
    transactions: [],
    savingsGoals: [{ id: g1, name: 'Goal', targetAmount: 100, targetDate: '2026-12-20', description: '' }],
    savingsContributions: [
      { id: 'c_ok', goalId: g1, amount: 10, date: '2026-12-01', note: '' },
      { id: 'c_orphan', goalId: 'nonexistent_goal', amount: 10, date: '2026-12-01', note: '' }
    ],
    budgets: [],
    milestones: [],
    challenges: [],
    preferences: { theme: 'light', currency: 'INR', isSampleData: false }
  };
  var res = Storage.validateBackupPayload(JSON.stringify(payload));
  assert.strictEqual(res.valid, true);
  assert.strictEqual(res.diagnostics.savingsContributions.submitted, 2);
  assert.strictEqual(res.diagnostics.savingsContributions.accepted, 1);
  assert.strictEqual(res.diagnostics.savingsContributions.skipped, 1);
  assert.ok(res.diagnostics.savingsContributions.reasons.some(function (r) { return r.reason === 'goal not found'; }));
  assert.strictEqual(res.state.savingsContributions.length, 1);
  assert.strictEqual(res.state.savingsContributions[0].id, 'c_ok');
});

test('Orphan milestones are skipped (goal not found)', function () {
  var g1 = Storage.generateId('goal');
  var payload = {
    version: 1,
    transactions: [],
    savingsGoals: [{ id: g1, name: 'Goal', targetAmount: 100, targetDate: '2026-12-20', description: '' }],
    savingsContributions: [],
    budgets: [],
    milestones: [
      { id: 'm_ok', goalId: g1, key: 'first', label: 'First', achievedDate: '2026-12-01', celebrated: false },
      { id: 'm_orphan', goalId: 'nonexistent_goal', key: 'first', label: 'Orphan', achievedDate: '2026-12-01', celebrated: false }
    ],
    challenges: [],
    preferences: { theme: 'light', currency: 'INR', isSampleData: false }
  };
  var res = Storage.validateBackupPayload(JSON.stringify(payload));
  assert.strictEqual(res.valid, true);
  assert.strictEqual(res.diagnostics.milestones.submitted, 2);
  assert.strictEqual(res.diagnostics.milestones.accepted, 1);
  assert.strictEqual(res.diagnostics.milestones.skipped, 1);
  assert.ok(res.diagnostics.milestones.reasons.some(function (r) { return r.reason === 'goal not found'; }));
  assert.strictEqual(res.state.milestones.length, 1);
  assert.strictEqual(res.state.milestones[0].id, 'm_ok');
});

test('Duplicate budgets are deduplicated (first kept)', function () {
  var payload = {
    version: 1,
    transactions: [],
    savingsGoals: [],
    savingsContributions: [],
    budgets: [
      { id: 'b_a', category: 'Food', month: '2026-12', limit: 100 },
      { id: 'b_b', category: 'Food', month: '2026-12', limit: 200 }
    ],
    milestones: [],
    challenges: [],
    preferences: { theme: 'light', currency: 'INR', isSampleData: false }
  };
  var res = Storage.validateBackupPayload(JSON.stringify(payload));
  assert.strictEqual(res.valid, true);
  assert.strictEqual(res.diagnostics.budgets.submitted, 2);
  assert.strictEqual(res.diagnostics.budgets.accepted, 1);
  assert.strictEqual(res.diagnostics.budgets.skipped, 1);
  assert.ok(res.diagnostics.budgets.reasons.some(function (r) { return r.reason === 'duplicate month and category'; }));
  assert.strictEqual(res.state.budgets.length, 1);
  assert.strictEqual(res.state.budgets[0].limit, 100);
});

test('Multiple types of skipped records together', function () {
  var g1 = Storage.generateId('goal');
  var payload = {
    version: 1,
    transactions: [
      { id: 'tx_ok', date: '2026-12-01', type: 'in', amount: 100, category: 'Pocket Money', note: 'ok' },
      { id: 'tx_bad', date: '2026-12-01', type: 'out', amount: 50, category: 'Nope', note: 'bad' }
    ],
    savingsGoals: [{ id: g1, name: 'Goal', targetAmount: 100, targetDate: '2026-12-20', description: '' }],
    savingsContributions: [
      { id: 'c_ok', goalId: g1, amount: 10, date: '2026-12-01', note: '' },
      { id: 'c_orphan', goalId: 'missing', amount: 10, date: '2026-12-01', note: '' }
    ],
    budgets: [
      { id: 'b_a', category: 'Food', month: '2026-12', limit: 100 },
      { id: 'b_b', category: 'Food', month: '2026-12', limit: 200 }
    ],
    milestones: [
      { id: 'm_ok', goalId: g1, key: 'first', label: 'First', achievedDate: '2026-12-01', celebrated: false },
      { id: 'm_orphan', goalId: 'missing', key: 'first', label: 'Orphan', achievedDate: '2026-12-01', celebrated: false }
    ],
    challenges: [],
    preferences: { theme: 'light', currency: 'INR', isSampleData: false }
  };
  var res = Storage.validateBackupPayload(JSON.stringify(payload));
  assert.strictEqual(res.valid, true);
  assert.strictEqual(res.diagnostics.transactions.skipped, 1);
  assert.strictEqual(res.diagnostics.savingsContributions.skipped, 1);
  assert.strictEqual(res.diagnostics.budgets.skipped, 1);
  assert.strictEqual(res.diagnostics.milestones.skipped, 1);
  assert.strictEqual(res.state.transactions.length, 1);
  assert.strictEqual(res.state.savingsContributions.length, 1);
  assert.strictEqual(res.state.budgets.length, 1);
  assert.strictEqual(res.state.milestones.length, 1);
});

test('Validation does not mutate the source or persist anything (cancellation leaves state unchanged)', function () {
  var store = makeMockStorage();
  var current = Storage.createEmptyState();
  current.transactions.push({ id: 'tx_keep', date: '2026-12-01', type: 'in', amount: 100, category: 'Pocket Money', note: 'keep' });
  Storage.saveState(current, store);

  var payload = {
    version: 1,
    transactions: [
      { id: 'tx_new', date: '2026-12-01', type: 'in', amount: 100, category: 'Pocket Money', note: 'ok' },
      { id: 'tx_bad', date: '2026-12-01', type: 'out', amount: 50, category: 'Nope', note: 'bad' }
    ],
    savingsGoals: [],
    savingsContributions: [],
    budgets: [],
    milestones: [],
    challenges: [],
    preferences: { theme: 'light', currency: 'INR', isSampleData: false }
  };
  var json = JSON.stringify(payload);
  var before = json;
  var res = Storage.validateBackupPayload(json);
  assert.strictEqual(json, before, 'source JSON not mutated by validation');
  assert.strictEqual(res.valid, true);
  // No store write happened during validation: current state untouched
  var after = Storage.loadState(store);
  assert.strictEqual(after.state.transactions.length, 1);
  assert.strictEqual(after.state.transactions[0].id, 'tx_keep');
});

test('Successful replacement persists the accepted state and reloads identically', function () {
  var sample = Storage.createSampleData('2026-12-06');
  var res = Storage.validateBackupPayload(JSON.stringify(sample));
  assert.strictEqual(res.valid, true);
  var store = makeMockStorage();
  Storage.saveState(res.state, store);
  var reloaded = Storage.loadState(store);
  assert.strictEqual(reloaded.state.version, 1);
  assert.strictEqual(reloaded.state.transactions.length, res.state.transactions.length);
  assert.strictEqual(reloaded.state.savingsGoals.length, res.state.savingsGoals.length);
  assert.strictEqual(reloaded.state.savingsContributions.length, res.state.savingsContributions.length);
  assert.strictEqual(reloaded.state.budgets.length, res.state.budgets.length);
  assert.strictEqual(reloaded.state.milestones.length, res.state.milestones.length);
  assert.strictEqual(reloaded.state.challenges.length, res.state.challenges.length);
});

// Helper to run Project/js/app.js in an isolated mock browser context
function runAppInMockEnv(opts) {
  var o = opts || {};
  var toasts = [];
  var openedModals = [];
  var themeClickHandler = null;
  var lastCtx = null;

  function makeMockNode(tag, attrs, children) {
    var listeners = {};
    var node = {
      tagName: String(tag || 'div').toUpperCase(),
      className: (attrs && attrs.className) || '',
      value: (attrs && attrs.value) || '',
      textContent: (attrs && attrs.text) || '',
      innerHTML: '',
      children: [],
      attributes: Object.assign({}, attrs || {}),
      classList: { toggle: function () {} },
      setAttribute: function (k, v) { this.attributes[k] = v; },
      removeAttribute: function (k) { delete this.attributes[k]; },
      appendChild: function (c) { if (c) this.children.push(c); return c; },
      removeChild: function (c) { var i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); return c; },
      addEventListener: function (ev, fn) {
        if (!listeners[ev]) listeners[ev] = [];
        listeners[ev].push(fn);
      },
      trigger: function (ev, eventObj) {
        (listeners[ev] || []).forEach(function (fn) { fn(eventObj || { preventDefault: function () {} }); });
        if (ev === 'click' && this.attributes && typeof this.attributes.onClick === 'function') {
          this.attributes.onClick(eventObj || { preventDefault: function () {} });
        }
      }
    };
    if (children) {
      (Array.isArray(children) ? children : [children]).forEach(function (c) {
        if (c) node.children.push(c);
      });
    }
    return node;
  }

  var elementsById = {
    'app-main': makeMockNode('main'),
    'sidebar-theme-label': makeMockNode('span'),
    'sidebar-theme-icon': makeMockNode('i'),
    'mobile-theme-icon': makeMockNode('i'),
    'sidebar-theme-btn': {
      addEventListener: function (ev, fn) { if (ev === 'click') themeClickHandler = fn; }
    },
    'mobile-theme-btn': makeMockNode('button'),
    'mobile-quick-add-btn': makeMockNode('button'),
    'modal-close-btn': makeMockNode('button'),
    'modal-backdrop': makeMockNode('div')
  };

  var mockUI = {
    el: makeMockNode,
    showToast: function (msg) { toasts.push(msg); },
    openModal: function (title, body) { openedModals.push({ title: title, body: body }); },
    closeModal: function () {},
    confirmDialog: function (_t, _m, _l, onConfirm) { if (onConfirm) onConfirm(); },
    renderDashboard: function (ctx) { lastCtx = ctx; return { node: makeMockNode('div') }; },
    renderTransactions: function (ctx) { lastCtx = ctx; return { node: makeMockNode('div') }; },
    renderActivityHistory: function (ctx) { lastCtx = ctx; return { node: makeMockNode('div') }; },
    renderGoals: function (ctx) { lastCtx = ctx; return { node: makeMockNode('div') }; },
    renderAnalytics: function (ctx) { lastCtx = ctx; return { node: makeMockNode('div') }; },
    renderInsights: function (ctx) { lastCtx = ctx; return { node: makeMockNode('div') }; },
    renderAI: function (ctx) { lastCtx = ctx; return { node: makeMockNode('div') }; },
    renderSettings: function (ctx) { lastCtx = ctx; return { node: makeMockNode('div') }; }
  };

  var mockStorage = Object.assign({}, Storage, o.storageOverrides || {});
  function MockFile(text, name) {
    this.text = typeof text === 'string' ? text : '';
    this.name = name || 'backup.json';
    this.size = this.text.length;
    this.type = 'application/json';
  }
  function MockFileReader() {
    this.result = null;
    this.onload = null;
    this.onerror = null;
  }
  MockFileReader.prototype.readAsText = function (file) {
    this.result = (file && file.text) || '';
    if (this.onload) this.onload({ target: { result: this.result } });
  };

  var sandbox = {
    window: null,
    document: {
      documentElement: { setAttribute: function () {} },
      body: makeMockNode('body'),
      getElementById: function (id) { return elementsById[id] || makeMockNode('div'); },
      querySelectorAll: function () { return []; },
      addEventListener: function () {}
    },
    MoneyWiseStorage: mockStorage,
    MoneyWiseCalc: Calc,
    MoneyWiseInsights: Insights,
    MoneyWiseChallenges: Challenges,
    MoneyWiseAI: AI,
    MoneyWiseCharts: {},
    MoneyWiseUI: mockUI,
    File: MockFile,
    FileReader: MockFileReader,
    scrollTo: function () {}
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  var appSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  vm.runInContext(appSource, sandbox);

  return {
    toasts: toasts,
    openedModals: openedModals,
    File: MockFile,
    FileReader: MockFileReader,
    triggerThemeToggle: function () { if (themeClickHandler) themeClickHandler(); },
    getCtx: function () { return lastCtx; },
    invokeAction: function (name, arg) {
      var context = vm.createContext({});
      context.actions = lastCtx.actions;
      context.__arg = arg;
      vm.runInContext('actions.' + name + '(__arg)', context);
    }
  };
}

// Regression Test A: Preserve load-time diagnostics and surface skipped records on startup
test('Fix A: loadState() returns diagnostics on skipped records and app startup surfaces them', function () {
  var store = makeMockStorage({
    moneywise_data_v1: JSON.stringify({
      version: 1,
      transactions: [
        { id: 'tx_ok', date: '2026-12-01', type: 'in', amount: 100, category: 'Pocket Money', note: 'ok' },
        { id: 'tx_bad', date: '2026-12-01', type: 'out', amount: -20, category: 'Food', note: 'bad' }
      ],
      savingsGoals: [],
      savingsContributions: [],
      budgets: []
    })
  });
  var loaded = Storage.loadState(store);
  assert.strictEqual(loaded.error, null);
  assert.ok(loaded.diagnostics);
  assert.strictEqual(loaded.diagnostics.transactions.accepted, 1);
  assert.strictEqual(loaded.diagnostics.transactions.skipped, 1);

  var env = runAppInMockEnv({
    storageOverrides: {
      loadState: function () { return loaded; }
    }
  });
  assert.strictEqual(env.toasts.length, 1);
  assert.ok(env.toasts[0].indexOf('1 invalid record(s) were skipped') !== -1);
});

// Regression Test B: Reject non-plain-object stored payloads (arrays)
test('Fix B: Array stored under localStorage key is treated as corrupt and safely reset', function () {
  var store = makeMockStorage({ moneywise_data_v1: JSON.stringify([1, 2, 3]) });
  var loaded = Storage.loadState(store);
  assert.ok(loaded.error);
  assert.strictEqual(loaded.state.transactions.length, 0);
  assert.strictEqual(loaded.state.version, 1);
});

// Regression Test C: Storage.saveState returns false on write failure and app.js persist() surfaces error
test('Fix C: Storage.saveState returns false on write error and app.js persist() surfaces failure toast', function () {
  var failingStore = {
    getItem: function () { return null; },
    setItem: function () { throw new Error('QuotaExceededError'); }
  };
  assert.strictEqual(Storage.saveState(Storage.createEmptyState(), failingStore), false);

  var env = runAppInMockEnv({
    storageOverrides: {
      loadState: function () { return { state: Storage.createEmptyState(), error: null, diagnostics: null }; },
      saveState: function () { return false; }
    }
  });
  env.triggerThemeToggle();
  assert.ok(env.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }));
  assert.strictEqual(env.toasts.some(function (t) { return t.indexOf('saved') !== -1 && t.indexOf('Failed') === -1; }), false);
});

// Regression Test D: Prevent duplicate budgets during editing in openBudgetModal()
test('Fix D: Editing a budget into an existing month/category updates the existing budget without duplicates', function () {
  var initialState = Storage.createEmptyState();
  initialState.budgets = [
    { id: 'b_food', category: 'Food', month: '2026-12', limit: 1000 },
    { id: 'b_trans', category: 'Transport', month: '2026-12', limit: 500 }
  ];
  var env = runAppInMockEnv({
    storageOverrides: {
      loadState: function () { return { state: initialState, error: null, diagnostics: null }; },
      saveState: function () { return true; }
    }
  });
  var ctx = env.getCtx();
  ctx.actions.openBudgetModal(initialState.budgets[1], '2026-12');
  assert.strictEqual(env.openedModals.length, 1);
  var form = env.openedModals[0].body;
  // Form children: [field(catSelect), field(monthInput), field(limitInput), errorBox, actions]
  var catSelect = form.children[0].children[1];
  var monthInput = form.children[1].children[1];
  var limitInput = form.children[2].children[1];
  catSelect.value = 'Food';
  monthInput.value = '2026-12';
  limitInput.value = '1800';
  form.trigger('submit');

  assert.strictEqual(ctx.state.budgets.length, 1);
  assert.strictEqual(ctx.state.budgets[0].id, 'b_food');
  assert.strictEqual(ctx.state.budgets[0].limit, 1800);
});

// Regression Test F (A13): transaction search keeps focus/cursor after typing.
// The handler updates filters.search, re-renders (which rebuilds #app-main), then
// re-focuses the recreated search input and restores the selection range so the
// user can type continuously without re-clicking. DOM focus itself is verified via
// browser testing; this unit test guards that search still updates filters, filters
// correctly, and re-renders without throwing.
test('Fix F/A13: search input updates filters, filters correctly, and re-renders without throwing', function () {
  var state = Storage.createEmptyState();
  state.transactions = [
    { id: '1', date: '2026-12-01', type: 'out', amount: 100, category: 'Food', note: 'Coffee', createdAt: new Date().toISOString() },
    { id: '2', date: '2026-12-02', type: 'out', amount: 50, category: 'Transport', note: 'Metro', createdAt: new Date().toISOString() },
    { id: '3', date: '2026-12-03', type: 'in', amount: 2000, category: 'Pocket Money', note: 'Allowance', createdAt: new Date().toISOString() }
  ];
  var env = runAppInMockEnv({
    storageOverrides: {
      loadState: function () { return { state: state, error: null, diagnostics: null }; },
      saveState: function () { return true; }
    }
  });
  var ctx = env.getCtx();
  ctx.actions.navigate('transactions');
  assert.strictEqual(ctx.txFilters.search, '');

  // Simulate user typing into the search input
  ctx.txFilters.search = 'Metro';
  var filtered = ctx.calc.filterTransactions(ctx.state.transactions, ctx.txFilters);
  assert.strictEqual(filtered.length, 1);
  assert.strictEqual(filtered[0].note, 'Metro');

  // Re-rendering with an active search must not throw and must preserve the filter
  var threw = false;
  try { ctx.actions.renderCurrentView(); } catch (err) { threw = true; }
  assert.strictEqual(threw, false);
  assert.strictEqual(ctx.txFilters.search, 'Metro');
});

// Regression Test E: Exclude orphan contributions from computeSummary()
test('Fix E: computeSummary() excludes orphan contributions belonging to nonexistent goals', function () {
  var state = Storage.createEmptyState();
  state.transactions = [
    { id: 't1', date: '2026-12-01', type: 'in', amount: 3000, category: 'Pocket Money', note: '' }
  ];
  state.savingsGoals = [
    { id: 'g_valid', name: 'Books', targetAmount: 2000, targetDate: '2026-12-20', description: '' }
  ];
  state.savingsContributions = [
    { id: 'c_valid', goalId: 'g_valid', amount: 500, date: '2026-12-02', note: '' },
    { id: 'c_orphan', goalId: 'g_deleted', amount: 1200, date: '2026-12-02', note: '' }
  ];
  var summary = Calc.computeSummary(state);
  assert.strictEqual(summary.cashBalance, 3000);
  assert.strictEqual(summary.allocatedSavings, 500);
  assert.strictEqual(summary.unallocatedBalance, 2500);
});

// Regression Test G: archiving a goal preserves its contribution history and excludes it from allocated savings
test('Fix G: archiving a goal preserves contribution history and excludes it from allocated savings', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-01', type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: 'g_1', name: 'Vintage Camera', targetAmount: 3000, targetDate: '2026-12-31', description: '', createdAt: '2026-12-01T00:00:00Z' });
  initial.savingsContributions.push({ id: 'c_1', goalId: 'g_1', amount: 1200, date: '2026-12-02', note: 'Saved' });

  var env = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = env.getCtx();
  env.invokeAction('deleteGoal', ctx.state.savingsGoals[0]);

  var after = ctx.state;
  // Goal retained and marked archived, never removed
  assert.strictEqual(after.savingsGoals.length, 1);
  assert.strictEqual(after.savingsGoals[0].id, 'g_1');
  assert.strictEqual(after.savingsGoals[0].archived, true);
  // Contributions preserved: not discarded, not orphaned
  assert.strictEqual(after.savingsContributions.length, 1);
  assert.strictEqual(after.savingsContributions[0].id, 'c_1');
  assert.strictEqual(after.savingsContributions[0].goalId, 'g_1');
  // Cash balance unchanged; archived goal's contributions excluded from allocated savings
  var summary = Calc.computeSummary(after);
  assert.strictEqual(summary.cashBalance, 5000);
  assert.strictEqual(summary.allocatedSavings, 0);
  assert.strictEqual(summary.unallocatedBalance, 5000);
  assert.ok(env.toasts.some(function (t) { return t.indexOf('Savings goal archived.') !== -1; }));
});

// Regression Test H: restoring an archived goal returns its contributions to allocated savings
test('Fix H: restoring an archived goal returns its contributions to allocated savings', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-01', type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: 'g_1', name: 'Vintage Camera', targetAmount: 3000, targetDate: '2026-12-31', description: '', archived: true, createdAt: '2026-12-01T00:00:00Z' });
  initial.savingsContributions.push({ id: 'c_1', goalId: 'g_1', amount: 1200, date: '2026-12-02', note: 'Saved' });

  var env = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = env.getCtx();
  env.invokeAction('restoreGoal', ctx.state.savingsGoals[0]);

  assert.strictEqual(ctx.state.savingsGoals[0].archived, false);
  var summary = Calc.computeSummary(ctx.state);
  assert.strictEqual(summary.cashBalance, 5000);
  assert.strictEqual(summary.allocatedSavings, 1200);
  assert.strictEqual(summary.unallocatedBalance, 3800);
  assert.ok(env.toasts.some(function (t) { return t.indexOf('Savings goal restored.') !== -1; }));
});

// Regression Test I: backup export/import preserves archived goals and their contributions
test('Fix I: backup export/import preserves archived goals and their contributions', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-01', type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: 'g_1', name: 'Vintage Camera', targetAmount: 3000, targetDate: '2026-12-31', description: '', archived: true, createdAt: '2026-12-01T00:00:00Z' });
  initial.savingsContributions.push({ id: 'c_1', goalId: 'g_1', amount: 1200, date: '2026-12-02', note: 'Saved' });

  // Simulate export (JSON round-trip) then import via validateBackupPayload
  var exported = JSON.stringify(initial);
  var res = Storage.validateBackupPayload(exported);
  assert.strictEqual(res.valid, true);
  assert.strictEqual(res.summary.goals, 1);
  assert.strictEqual(res.summary.contributions, 1);
  assert.strictEqual(res.state.savingsGoals[0].archived, true);
  assert.strictEqual(res.state.savingsContributions[0].goalId, 'g_1');

  // Restored state excludes archived goal's contributions from allocated savings
  var summary = Calc.computeSummary(res.state);
  assert.strictEqual(summary.cashBalance, 5000);
  assert.strictEqual(summary.allocatedSavings, 0);
  assert.strictEqual(summary.unallocatedBalance, 5000);
});

// Regression Test J: backups without archived field load goals as active (backward compatible)
test('Fix J: backups without archived field load goals as active (backward compatible)', function () {
  var payload = {
    version: 1,
    transactions: [{ id: 'tx_1', date: '2026-12-01', type: 'in', amount: 5000, category: 'Pocket Money', note: '' }],
    savingsGoals: [{ id: 'g_1', name: 'Books', targetAmount: 2000, targetDate: '2026-12-20', description: '' }],
    savingsContributions: [{ id: 'c_1', goalId: 'g_1', amount: 500, date: '2026-12-02', note: '' }],
    budgets: [],
    milestones: [],
    challenges: [],
    preferences: { theme: 'light', currency: 'INR', isSampleData: false }
  };
  var res = Storage.validateBackupPayload(JSON.stringify(payload));
  assert.strictEqual(res.valid, true);
  assert.strictEqual(res.state.savingsGoals[0].archived, false, 'Missing archived defaults to false');
  assert.strictEqual(res.state.savingsContributions.length, 1);
  var summary = Calc.computeSummary(res.state);
  assert.strictEqual(summary.cashBalance, 5000);
  assert.strictEqual(summary.allocatedSavings, 500);
  assert.strictEqual(summary.unallocatedBalance, 4500);
});

// Regression Test K: Analytics savings progress chart excludes archived goals
test('Fix K: Analytics chart excludes archived goals from savings progress data', function () {
  var chartCalls = [];
  var sandbox = {
    window: null,
    document: {
      documentElement: { setAttribute: function () {} },
      createElement: function (tag) { return { tagName: tag, children: [], style: {}, appendChild: function () {}, setAttribute: function () {}, addEventListener: function () {}, classList: { add: function () {} } }; },
      getElementById: function () { return {}; },
      createTextNode: function (s) { return { textContent: s }; },
      querySelectorAll: function () { return []; },
      addEventListener: function () {}
    },
    lucide: { createIcons: function () {} },
    MoneyWiseStorage: Storage,
    MoneyWiseCalc: Calc,
    MoneyWiseInsights: Insights,
    MoneyWiseChallenges: Challenges,
    MoneyWiseAI: AI,
    MoneyWiseCharts: {
      renderSavingsProgressBar: function (_id, rows) { chartCalls.push(rows); }
    },
    scrollTo: function () {}
  };
  sandbox.window = sandbox;
  var uiSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'ui.js'), 'utf8');
  vm.runInNewContext(uiSource, sandbox);

  var state = Storage.createEmptyState();
  state.savingsGoals = [
    { id: 'g_active', name: 'Active Goal', targetAmount: 1000, targetDate: '2026-12-31', description: '', archived: false },
    { id: 'g_archived', name: 'Archived Goal', targetAmount: 2000, targetDate: '2026-12-31', description: '', archived: true }
  ];
  state.savingsContributions = [
    { id: 'c1', goalId: 'g_active', amount: 300, date: '2026-12-02', note: '' }
  ];
  state.preferences = { theme: 'light', currency: 'INR', isSampleData: false };

  var ctx = {
    state: state,
    calc: Calc,
    analyticsFilters: { preset: 'all', startDate: '', endDate: '', budgetMonth: '2026-12' },
    charts: sandbox.MoneyWiseCharts
  };
  var result = sandbox.MoneyWiseUI.renderAnalytics(ctx);
  if (typeof result.afterMount === 'function') result.afterMount();

  assert.strictEqual(chartCalls.length, 1);
  assert.strictEqual(chartCalls[0].length, 1);
  assert.strictEqual(chartCalls[0][0].name, 'Active Goal');
  assert.ok(!chartCalls[0].some(function (r) { return r.name === 'Archived Goal'; }));
});

// Regression Test L: Analytics savings progress chart is empty when only archived goals exist
test('Fix L: Analytics chart handles empty active-goals list safely when only archived goals exist', function () {
  var chartCalls = [];
  var sandbox = {
    window: null,
    document: {
      documentElement: { setAttribute: function () {} },
      createElement: function (tag) { return { tagName: tag, children: [], style: {}, appendChild: function () {}, setAttribute: function () {}, addEventListener: function () {}, classList: { add: function () {} } }; },
      getElementById: function () { return {}; },
      createTextNode: function (s) { return { textContent: s }; },
      querySelectorAll: function () { return []; },
      addEventListener: function () {}
    },
    lucide: { createIcons: function () {} },
    MoneyWiseStorage: Storage,
    MoneyWiseCalc: Calc,
    MoneyWiseInsights: Insights,
    MoneyWiseChallenges: Challenges,
    MoneyWiseAI: AI,
    MoneyWiseCharts: {
      renderSavingsProgressBar: function (_id, rows) { chartCalls.push(rows); }
    },
    scrollTo: function () {}
  };
  sandbox.window = sandbox;
  var uiSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'ui.js'), 'utf8');
  vm.runInNewContext(uiSource, sandbox);

  var state = Storage.createEmptyState();
  state.savingsGoals = [
    { id: 'g_archived', name: 'Archived Goal', targetAmount: 2000, targetDate: '2026-12-31', description: '', archived: true }
  ];
  state.savingsContributions = [];
  state.preferences = { theme: 'light', currency: 'INR', isSampleData: false };

  var ctx = {
    state: state,
    calc: Calc,
    analyticsFilters: { preset: 'all', startDate: '', endDate: '', budgetMonth: '2026-12' },
    charts: sandbox.MoneyWiseCharts
  };
  var result = sandbox.MoneyWiseUI.renderAnalytics(ctx);
  if (typeof result.afterMount === 'function') result.afterMount();

  assert.strictEqual(chartCalls.length, 0);
});

// Regression Test M: Archived goal cannot open the contribution modal
test('Fix M: openContributionModal rejects archived goals without opening a modal', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-01', type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: 'g_1', name: 'Archived Goal', targetAmount: 1000, targetDate: '2026-12-31', description: '', archived: true, createdAt: '2026-12-01T00:00:00Z' });

  var env = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = env.getCtx();
  var modalsBefore = env.openedModals.length;
  var contribsBefore = ctx.state.savingsContributions.length;

  env.invokeAction('openContributionModal', ctx.state.savingsGoals[0]);

  assert.strictEqual(env.openedModals.length, modalsBefore, 'No modal opened for archived goal');
  assert.strictEqual(ctx.state.savingsContributions.length, contribsBefore, 'No contribution created for archived goal');
});

// Regression Test N: Normal active-goal contribution flow still works
test('Fix N: openContributionModal opens normally for active goals', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-01', type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: 'g_1', name: 'Active Goal', targetAmount: 1000, targetDate: '2026-12-31', description: '', archived: false, createdAt: '2026-12-01T00:00:00Z' });

  var env = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = env.getCtx();
  var modalsBefore = env.openedModals.length;

  env.invokeAction('openContributionModal', ctx.state.savingsGoals[0]);

  assert.strictEqual(env.openedModals.length, modalsBefore + 1, 'Modal opened for active goal');
});

// Regression Test O: Contribution can be created for an active goal
test('Fix O: Contribution is created successfully for an active goal', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-01', type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: 'g_1', name: 'Active Goal', targetAmount: 1000, targetDate: '2026-12-31', description: '', archived: false, createdAt: '2026-12-01T00:00:00Z' });

  var env = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = env.getCtx();
  env.invokeAction('openContributionModal', ctx.state.savingsGoals[0]);

  var form = env.openedModals[env.openedModals.length - 1].body;
  var amountInput = form.children[1].children[1];
  var dateInput = form.children[2].children[1];
  amountInput.value = '300';
  dateInput.value = '2026-12-02';
  form.trigger('submit');

  assert.strictEqual(ctx.state.savingsContributions.length, 1);
  assert.strictEqual(ctx.state.savingsContributions[0].amount, 300);
  assert.strictEqual(ctx.state.savingsContributions[0].goalId, 'g_1');
  var summary = Calc.computeSummary(ctx.state);
  assert.strictEqual(summary.allocatedSavings, 300);
});

// --- Persistence failure handling tests ---

function makeFailingEnv(initialState) {
  return runAppInMockEnv({
    storageOverrides: {
      loadState: function () { return { state: initialState || Storage.createEmptyState(), error: null, diagnostics: null }; },
      saveState: function () { return false; }
    }
  });
}

function makePassingEnv(initialState) {
  return runAppInMockEnv({
    storageOverrides: {
      loadState: function () { return { state: initialState || Storage.createEmptyState(), error: null, diagnostics: null }; },
      saveState: function () { return true; }
    }
  });
}

function submitGoalForm(env, name, targetAmount, targetDate) {
  var form = env.openedModals[env.openedModals.length - 1].body;
  var nameInput = form.children[0].children[1];
  var targetInput = form.children[1].children[1];
  var dateInput = form.children[2].children[1];
  if (name !== undefined) nameInput.value = name;
  if (targetAmount !== undefined) targetInput.value = String(targetAmount);
  if (targetDate !== undefined) dateInput.value = targetDate;
  form.trigger('submit');
}

test('Persistence: success toast appears when saveState succeeds', function () {
  var env = makePassingEnv();
  env.getCtx().actions.setCurrency('USD');
  assert.ok(env.toasts.some(function (t) { return t.indexOf('Currency updated to USD') !== -1; }));
  assert.strictEqual(env.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), false);
});

test('Persistence: success toast suppressed and failure toast shown when saveState fails', function () {
  var env = makeFailingEnv();
  env.getCtx().actions.setCurrency('USD');
  assert.ok(env.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }));
  assert.strictEqual(env.toasts.some(function (t) { return t.indexOf('Currency updated') !== -1; }), false);
});

test('Persistence: deleteTransaction toast gated on persistence', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-01', type: 'out', amount: 100, category: 'Food', note: '' });

  // Each env receives its own copy: deleteTransaction mutates ctx.state (which aliases initial).
  var passEnv = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = passEnv.getCtx();
  passEnv.invokeAction('deleteTransaction', ctx.state.transactions[0]);
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Transaction deleted.') !== -1; }));

  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx2 = failEnv.getCtx();
  failEnv.invokeAction('deleteTransaction', ctx2.state.transactions[0]);
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }));
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Transaction deleted.') !== -1; }), false);
});

test('Persistence: deleteBudget toast gated on persistence', function () {
  var initial = Storage.createEmptyState();
  initial.budgets.push({ id: 'b_1', category: 'Food', month: '2026-12', limit: 1000 });

  var passEnv = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = passEnv.getCtx();
  passEnv.invokeAction('deleteBudget', ctx.state.budgets[0]);
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Budget deleted.') !== -1; }));

  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx2 = failEnv.getCtx();
  failEnv.invokeAction('deleteBudget', ctx2.state.budgets[0]);
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }));
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Budget deleted.') !== -1; }), false);
});

test('Persistence: goal create toast only after successful persistence', function () {
  var passEnv = makePassingEnv();
  passEnv.getCtx().actions.openGoalModal(null);
  submitGoalForm(passEnv, 'New Goal', 1000, '2026-12-31');
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Savings goal created.') !== -1; }));

  var failEnv = makeFailingEnv();
  failEnv.getCtx().actions.openGoalModal(null);
  submitGoalForm(failEnv, 'New Goal', 1000, '2026-12-31');
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }));
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Savings goal created.') !== -1; }), false);
});

test('Persistence: goal edit toast only after successful persistence', function () {
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.savingsGoals.push({ id: 'g_1', name: 'Old Goal', targetAmount: 500, targetDate: '2026-12-20', description: '', createdAt: today });

  var passEnv = makePassingEnv(initial);
  var ctx = passEnv.getCtx();
  ctx.actions.openGoalModal(ctx.state.savingsGoals[0]);
  submitGoalForm(passEnv, 'Edited Goal', 2000, '2027-01-10');
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Savings goal updated.') !== -1; }));
  assert.strictEqual(ctx.state.savingsGoals[0].name, 'Edited Goal');

  var failEnv = makeFailingEnv(initial);
  var ctx2 = failEnv.getCtx();
  ctx2.actions.openGoalModal(ctx2.state.savingsGoals[0]);
  submitGoalForm(failEnv, 'Edited Goal', 2000, '2027-01-10');
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }));
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Savings goal updated.') !== -1; }), false);
});

// Simulate the user clicking "Replace & Restore" in the import confirmation modal,
// exercising the real public handleImportFile -> applyImport workflow.
function clickReplaceRestore(env) {
  var body = env.openedModals[env.openedModals.length - 1].body;
  var target = null;
  (function walk(node) {
    if (target) return;
    if (node.tagName === 'BUTTON' && node.textContent === 'Replace & Restore') {
      target = node;
      return;
    }
    (node.children || []).forEach(walk);
  })(body);
  assert.ok(target, 'Replace & Restore button present in import modal');
  // Buttons in app.js wire their handler via the `onClick` attribute (not
  // addEventListener('click', ...)), so invoke it directly; fall back to
  // trigger() for listeners registered via addEventListener.
  if (target.attributes && typeof target.attributes.onClick === 'function') {
    target.attributes.onClick();
  } else {
    target.trigger('click');
  }
}

test('Persistence: applyImport restores previous state when persistence fails', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_keep', date: '2026-12-01', type: 'in', amount: 100, category: 'Pocket Money', note: 'keep' });
  initial.preferences.theme = 'dark';
  initial.preferences.currency = 'EUR';

  var replacement = Storage.createSampleData('2026-12-06');

  var env = makeFailingEnv(initial);
  var ctx = env.getCtx();
  ctx.actions.handleImportFile(new env.File(JSON.stringify(replacement), 'moneywise-backup.json'));
  clickReplaceRestore(env);

  assert.ok(env.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }));
  assert.strictEqual(env.toasts.some(function (t) { return t.indexOf('Backup restored successfully.') !== -1; }), false);

  assert.strictEqual(ctx.state.transactions.length, 1);
  assert.strictEqual(ctx.state.transactions[0].id, 'tx_keep');
  assert.strictEqual(ctx.state.preferences.theme, 'dark');
  assert.strictEqual(ctx.state.preferences.currency, 'EUR');
});

test('Persistence: applyImport restored state remains correct after re-render', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_keep', date: '2026-12-01', type: 'in', amount: 100, category: 'Pocket Money', note: 'keep' });
  initial.preferences.theme = 'dark';

  var replacement = Storage.createSampleData('2026-12-06');

  var env = makeFailingEnv(initial);
  env.getCtx().actions.handleImportFile(new env.File(JSON.stringify(replacement), 'moneywise-backup.json'));
  clickReplaceRestore(env);

  var restored = env.getCtx();
  assert.strictEqual(restored.state.transactions.length, 1);
  assert.strictEqual(restored.state.transactions[0].id, 'tx_keep');
  assert.strictEqual(restored.state.preferences.theme, 'dark');
});

test('Persistence: applyImport succeeds normally when persistence passes', function () {
  var initial = Storage.createEmptyState();
  initial.preferences.theme = 'dark';
  initial.preferences.currency = 'EUR';

  var replacement = Storage.createSampleData('2026-12-06');

  var env = makePassingEnv(initial);
  var ctx = env.getCtx();
  ctx.actions.handleImportFile(new env.File(JSON.stringify(replacement), 'moneywise-backup.json'));
  clickReplaceRestore(env);

  assert.ok(env.toasts.some(function (t) { return t.indexOf('Backup restored successfully.') !== -1; }));
  assert.strictEqual(env.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), false);
  assert.strictEqual(ctx.state.transactions.length, replacement.transactions.length);
  assert.strictEqual(ctx.state.preferences.theme, replacement.preferences.theme);
});

test('Persistence: loadSampleData restores previous state when persistence fails', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_keep', date: '2026-12-01', type: 'in', amount: 100, category: 'Pocket Money', note: 'keep' });
  initial.preferences.theme = 'dark';
  initial.preferences.currency = 'EUR';

  var env = makeFailingEnv(initial);
  var ctx = env.getCtx();
  ctx.actions.loadSampleData();

  assert.ok(env.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }));
  assert.strictEqual(env.toasts.some(function (t) { return t.indexOf('Sample data loaded.') !== -1; }), false);
  assert.strictEqual(ctx.state.transactions.length, 1);
  assert.strictEqual(ctx.state.transactions[0].id, 'tx_keep');
  assert.strictEqual(ctx.state.preferences.theme, 'dark');
  assert.strictEqual(ctx.state.preferences.currency, 'EUR');
});

test('Persistence: loadSampleData succeeds normally when persistence passes', function () {
  var initial = Storage.createEmptyState();
  initial.preferences.theme = 'dark';
  initial.preferences.currency = 'EUR';

  var env = makePassingEnv(initial);
  var ctx = env.getCtx();
  ctx.actions.loadSampleData();

  assert.ok(env.toasts.some(function (t) { return t.indexOf('Sample data loaded.') !== -1; }));
  assert.strictEqual(env.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), false);
  assert.ok(ctx.state.transactions.length > 0);
  assert.strictEqual(ctx.state.preferences.theme, 'dark');
  assert.strictEqual(ctx.state.preferences.currency, 'EUR');
});

test('Persistence: removeSampleData restores previous state when persistence fails', function () {
  var initial = Storage.createSampleData('2026-12-06');
  initial.preferences.theme = 'dark';
  initial.preferences.currency = 'EUR';

  var env = makeFailingEnv(initial);
  var ctx = env.getCtx();
  ctx.actions.removeSampleData();

  assert.ok(env.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }));
  assert.strictEqual(env.toasts.some(function (t) { return t.indexOf('Sample data removed.') !== -1; }), false);
  assert.ok(ctx.state.transactions.length > 0);
  assert.strictEqual(ctx.state.preferences.theme, 'dark');
  assert.strictEqual(ctx.state.preferences.currency, 'EUR');
});

test('Persistence: clearAllData restores previous state when persistence fails', function () {
  var initial = Storage.createSampleData('2026-12-06');
  initial.preferences.theme = 'dark';
  initial.preferences.currency = 'EUR';

  var env = makeFailingEnv(initial);
  var ctx = env.getCtx();
  ctx.actions.clearAllData();

  assert.ok(env.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }));
  assert.strictEqual(env.toasts.some(function (t) { return t.indexOf('All local data cleared.') !== -1; }), false);
  assert.ok(ctx.state.transactions.length > 0);
  assert.strictEqual(ctx.state.preferences.theme, 'dark');
});

test('Persistence: removeSampleData and clearAllData succeed normally when persistence passes', function () {
  var removeInitial = Storage.createSampleData('2026-12-06');
  removeInitial.preferences.theme = 'dark';
  var removeEnv = makePassingEnv(removeInitial);
  removeEnv.getCtx().actions.removeSampleData();
  assert.ok(removeEnv.toasts.some(function (t) { return t.indexOf('Sample data removed.') !== -1; }));
  assert.strictEqual(removeEnv.getCtx().state.transactions.length, 0);
  assert.strictEqual(removeEnv.getCtx().state.preferences.theme, 'dark');

  var clearInitial = Storage.createSampleData('2026-12-06');
  clearInitial.preferences.theme = 'dark';
  var clearEnv = makePassingEnv(clearInitial);
  clearEnv.getCtx().actions.clearAllData();
  assert.ok(clearEnv.toasts.some(function (t) { return t.indexOf('All local data cleared.') !== -1; }));
  assert.strictEqual(clearEnv.getCtx().state.transactions.length, 0);
});

// ============================================================================
// Regression tests: financial mutation persistence rollback (add/edit/delete
// income, expense, transactions, contributions, and savings goals).
// Each scenario verifies that on persistence failure:
//   * the pre-operation in-memory state is restored (snapshot/restore),
//   * no success toast is shown,
//   * a clear failure notification is shown,
//   * the UI is re-rendered from the restored state, and
//   * milestone calculations stay consistent with the restored state.
// ============================================================================

function submitTxForm(env, overrides) {
  var form = env.openedModals[env.openedModals.length - 1].body;
  // children: [dateField, typeField, catField, amountField, noteField, errorBox, actions]
  var dateInput = form.children[0].children[1];
  var typeSelect = form.children[1].children[1];
  var catSelect = form.children[2].children[1];
  var amountInput = form.children[3].children[1];
  var noteInput = form.children[4].children[1];
  var o = overrides || {};
  if (o.type !== undefined) typeSelect.value = o.type;
  if (o.category !== undefined) catSelect.value = o.category;
  if (o.amount !== undefined) amountInput.value = String(o.amount);
  if (o.note !== undefined) noteInput.value = o.note;
  if (o.date !== undefined) dateInput.value = o.date;
  form.trigger('submit');
}

function submitContribForm(env, overrides) {
  var form = env.openedModals[env.openedModals.length - 1].body;
  // children: [infoP, amountField, dateField, noteField, errorBox, actions]
  var amountInput = form.children[1].children[1];
  var dateInput = form.children[2].children[1];
  var noteInput = form.children[3].children[1];
  var o = overrides || {};
  if (o.amount !== undefined) amountInput.value = String(o.amount);
  if (o.date !== undefined) dateInput.value = o.date;
  if (o.note !== undefined) noteInput.value = o.note;
  form.trigger('submit');
}

function findButtonByText(node, text) {
  var found = null;
  (function walk(n) {
    if (found) return;
    if (n.tagName === 'BUTTON' && n.textContent === text) { found = n; return; }
    (n.children || []).forEach(walk);
  })(node);
  return found;
}

function assertRollback(failEnv, label, expectedState, expectedMilestones) {
  assert.ok(failEnv.toasts.some(function (x) { return x.indexOf('Failed to save data') !== -1; }), label + ': failure toast shown');
  assert.strictEqual(failEnv.toasts.some(function (x) { return x.indexOf('Failed') === -1 && (x.indexOf('added') !== -1 || x.indexOf('updated') !== -1 || x.indexOf('deleted') !== -1 || x.indexOf('archived') !== -1); }), false, label + ': no success toast on failure');
  var restored = failEnv.getCtx().state;
  var expectedWithMilestones = JSON.parse(JSON.stringify(expectedState));
  expectedWithMilestones.milestones = expectedMilestones;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(restored)), expectedWithMilestones, label + ': in-memory state restored to pre-operation snapshot');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(restored.milestones)), JSON.parse(JSON.stringify(expectedMilestones)), label + ': milestones consistent with restored state');
}

// --- Add income ---
test('Persistence: add income restores state and shows no success toast on failure', function () {
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: today, type: 'out', amount: 100, category: 'Food', note: '' });
  var initialMilestones = (function () { var e = makePassingEnv(JSON.parse(JSON.stringify(initial))); return e.getCtx().state.milestones; })();

  var passEnv = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  passEnv.getCtx().actions.openTxModal(null);
  submitTxForm(passEnv, { type: 'in', category: 'Pocket Money', amount: 500 });
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Transaction added.') !== -1; }), 'pass: success toast');
  assert.strictEqual(passEnv.getCtx().state.transactions.length, 2, 'pass: income added');

  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  failEnv.getCtx().actions.openTxModal(null);
  submitTxForm(failEnv, { type: 'in', category: 'Pocket Money', amount: 500 });
  assertRollback(failEnv, 'add income', initial, initialMilestones);
});

// --- Add expense ---
test('Persistence: add expense restores state and shows no success toast on failure', function () {
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: today, type: 'in', amount: 1000, category: 'Pocket Money', note: '' });
  var initialMilestones = (function () { var e = makePassingEnv(JSON.parse(JSON.stringify(initial))); return e.getCtx().state.milestones; })();

  var passEnv = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  passEnv.getCtx().actions.openTxModal(null);
  submitTxForm(passEnv, { type: 'out', category: 'Food', amount: 250 });
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Transaction added.') !== -1; }), 'pass: success toast');
  assert.strictEqual(passEnv.getCtx().state.transactions.length, 2, 'pass: expense added');

  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  failEnv.getCtx().actions.openTxModal(null);
  submitTxForm(failEnv, { type: 'out', category: 'Food', amount: 250 });
  assertRollback(failEnv, 'add expense', initial, initialMilestones);
});

// --- Edit transaction ---
test('Persistence: edit transaction restores state and shows no success toast on failure', function () {
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_edit', date: today, type: 'out', amount: 100, category: 'Food', note: 'Original' });
  var initialMilestones = (function () { var e = makePassingEnv(JSON.parse(JSON.stringify(initial))); return e.getCtx().state.milestones; })();

  var passEnv = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = passEnv.getCtx();
  ctx.actions.openTxModal(ctx.state.transactions[0]);
  submitTxForm(passEnv, { type: 'out', category: 'Food', amount: 250, note: 'Edited' });
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Transaction updated.') !== -1; }), 'pass: success toast');
  assert.strictEqual(ctx.state.transactions[0].amount, 250, 'pass: amount updated');
  assert.strictEqual(ctx.state.transactions[0].note, 'Edited', 'pass: note updated');

  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx2 = failEnv.getCtx();
  ctx2.actions.openTxModal(ctx2.state.transactions[0]);
  submitTxForm(failEnv, { type: 'out', category: 'Food', amount: 250, note: 'Edited' });
  assertRollback(failEnv, 'edit transaction', initial, initialMilestones);
});

// --- Delete transaction ---
test('Persistence: delete transaction restores state on failure', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-01', type: 'out', amount: 100, category: 'Food', note: '' });
  var initialMilestones = (function () { var e = makePassingEnv(JSON.parse(JSON.stringify(initial))); return e.getCtx().state.milestones; })();

  var passEnv = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  passEnv.invokeAction('deleteTransaction', passEnv.getCtx().state.transactions[0]);
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Transaction deleted.') !== -1; }), 'pass: success toast');
  assert.strictEqual(passEnv.getCtx().state.transactions.length, 0, 'pass: transaction deleted');

  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  failEnv.invokeAction('deleteTransaction', failEnv.getCtx().state.transactions[0]);
  assertRollback(failEnv, 'delete transaction', initial, initialMilestones);
});

// --- Add contribution ---
test('Persistence: add contribution restores state and milestones on failure', function () {
  var g1 = Storage.generateId('goal');
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: today, type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: g1, name: 'Goal', targetAmount: 3000, targetDate: '2026-12-31', description: '', createdAt: today });
  var initialMilestones = (function () { var e = makePassingEnv(JSON.parse(JSON.stringify(initial))); return e.getCtx().state.milestones; })();

  var passEnv = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = passEnv.getCtx();
  ctx.actions.openContributionModal(ctx.state.savingsGoals[0]);
  submitContribForm(passEnv, { amount: 500 });
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Contribution added to Goal') !== -1 || t.indexOf('Milestone unlocked') !== -1; }), 'pass: success toast');
  assert.strictEqual(ctx.state.savingsContributions.length, 1, 'pass: contribution added');

  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx2 = failEnv.getCtx();
  ctx2.actions.openContributionModal(ctx2.state.savingsGoals[0]);
  submitContribForm(failEnv, { amount: 500 });
  assertRollback(failEnv, 'add contribution', initial, initialMilestones);
});

// --- Edit contribution ---
test('Persistence: edit contribution restores state and milestones on failure', function () {
  var g1 = Storage.generateId('goal');
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: today, type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: g1, name: 'Goal', targetAmount: 3000, targetDate: '2026-12-31', description: '', createdAt: today });
  initial.savingsContributions.push({ id: 'c_1', goalId: g1, amount: 500, date: today, note: 'Original' });
  var initialMilestones = (function () { var e = makePassingEnv(JSON.parse(JSON.stringify(initial))); return e.getCtx().state.milestones; })();

  var passEnv = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = passEnv.getCtx();
  ctx.actions.openContributionsHistoryModal(ctx.state.savingsGoals[0], ctx.state.savingsContributions[0]);
  // Locate the edit contribution form (last opened modal) and submit an amount change.
  var editForm = passEnv.openedModals[passEnv.openedModals.length - 1].body;
  var amtInput = editForm.children[1].children[1];
  amtInput.value = '800';
  editForm.trigger('submit');
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Contribution updated.') !== -1; }), 'pass: success toast');
  assert.strictEqual(ctx.state.savingsContributions[0].amount, 800, 'pass: contribution amount updated');

  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx2 = failEnv.getCtx();
  ctx2.actions.openContributionsHistoryModal(ctx2.state.savingsGoals[0], ctx2.state.savingsContributions[0]);
  var failForm = failEnv.openedModals[failEnv.openedModals.length - 1].body;
  var failAmt = failForm.children[1].children[1];
  failAmt.value = '800';
  failForm.trigger('submit');
  assertRollback(failEnv, 'edit contribution', initial, initialMilestones);
});

// --- Delete contribution ---
test('Persistence: delete contribution restores state and milestones on failure', function () {
  var g1 = Storage.generateId('goal');
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: today, type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: g1, name: 'Goal', targetAmount: 3000, targetDate: '2026-12-31', description: '', createdAt: today });
  initial.savingsContributions.push({ id: 'c_1', goalId: g1, amount: 500, date: today, note: 'Original' });
  var initialMilestones = (function () { var e = makePassingEnv(JSON.parse(JSON.stringify(initial))); return e.getCtx().state.milestones; })();

  var passEnv = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = passEnv.getCtx();
  ctx.actions.openContributionsHistoryModal(ctx.state.savingsGoals[0], null);
  var body = passEnv.openedModals[passEnv.openedModals.length - 1].body;
  var delBtn = findButtonByText(body, 'Delete');
  assert.ok(delBtn, 'pass: delete button present');
  delBtn.attributes.onClick();
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Contribution deleted.') !== -1; }), 'pass: success toast');
  assert.strictEqual(ctx.state.savingsContributions.length, 0, 'pass: contribution deleted');

  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx2 = failEnv.getCtx();
  ctx2.actions.openContributionsHistoryModal(ctx2.state.savingsGoals[0], null);
  var failBody = failEnv.openedModals[failEnv.openedModals.length - 1].body;
  var failDel = findButtonByText(failBody, 'Delete');
  assert.ok(failDel, 'fail: delete button present');
  failDel.attributes.onClick();
  assertRollback(failEnv, 'delete contribution', initial, initialMilestones);
});

// --- Delete savings goal (archive per documented behavior) ---
test('Persistence: delete savings goal restores state and keeps contributions on failure', function () {
  var g1 = Storage.generateId('goal');
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: today, type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: g1, name: 'Goal', targetAmount: 3000, targetDate: '2026-12-31', description: '', createdAt: today, archived: false });
  initial.savingsContributions.push({ id: 'c_1', goalId: g1, amount: 1200, date: today, note: 'Saved' });
  var initialMilestones = (function () { var e = makePassingEnv(JSON.parse(JSON.stringify(initial))); return e.getCtx().state.milestones; })();

  var passEnv = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  passEnv.invokeAction('deleteGoal', passEnv.getCtx().state.savingsGoals[0]);
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Savings goal archived.') !== -1; }), 'pass: success toast');
  var after = passEnv.getCtx().state;
  assert.strictEqual(after.savingsGoals.length, 1, 'pass: goal retained (archived)');
  assert.strictEqual(after.savingsGoals[0].archived, true, 'pass: goal archived');
  assert.strictEqual(after.savingsContributions.length, 1, 'pass: contributions preserved');
  assert.strictEqual(Calc.computeSummary(after).allocatedSavings, 0, 'pass: contributions released from allocated savings');

  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  failEnv.invokeAction('deleteGoal', failEnv.getCtx().state.savingsGoals[0]);
  assertRollback(failEnv, 'delete savings goal', initial, initialMilestones);
  var restored = failEnv.getCtx().state;
  assert.strictEqual(restored.savingsGoals[0].archived, false, 'fail: goal not archived after rollback');
  assert.strictEqual(Calc.computeSummary(restored).allocatedSavings, 1200, 'fail: contributions still allocated after rollback');
});

// ============================================================================
// H1 Rollback: preferences, milestones, challenges, budgets
// ============================================================================

// --- setTheme ---
test('Persistence: setTheme restores previous theme on failure', function () {
  var initial = Storage.createEmptyState();
  initial.preferences.theme = 'light';
  var failEnv = makeFailingEnv(initial);
  var ctx = failEnv.getCtx();
  ctx.actions.setTheme('dark');
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), 'failure toast shown');
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Theme') !== -1; }), false, 'no success toast on failure');
  assert.strictEqual(ctx.state.preferences.theme, 'light', 'theme restored to previous value');
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('dark') !== -1 && t.indexOf('Failed') === -1; }), false, 'no dark theme success indicator');
});

test('Persistence: setTheme succeeds normally when persistence passes', function () {
  var initial = Storage.createEmptyState();
  initial.preferences.theme = 'light';
  var passEnv = makePassingEnv(initial);
  var ctx = passEnv.getCtx();
  ctx.actions.setTheme('dark');
  assert.strictEqual(ctx.state.preferences.theme, 'dark', 'theme changed');
});

// --- setCurrency ---
test('Persistence: setCurrency restores previous currency on failure', function () {
  var initial = Storage.createEmptyState();
  initial.preferences.currency = 'INR';
  var failEnv = makeFailingEnv(initial);
  var ctx = failEnv.getCtx();
  ctx.actions.setCurrency('USD');
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), 'failure toast shown');
  assert.strictEqual(ctx.state.preferences.currency, 'INR', 'currency restored to previous value');
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Currency updated') !== -1; }), false, 'no success toast on failure');
});

test('Persistence: setCurrency succeeds normally when persistence passes', function () {
  var initial = Storage.createEmptyState();
  initial.preferences.currency = 'INR';
  var passEnv = makePassingEnv(initial);
  var ctx = passEnv.getCtx();
  ctx.actions.setCurrency('USD');
  assert.strictEqual(ctx.state.preferences.currency, 'USD', 'currency changed');
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Currency updated to USD') !== -1; }), 'success toast shown');
});

// --- acknowledgeMilestones ---
test('Persistence: acknowledgeMilestones restores state on failure', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-01', type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: 'g_1', name: 'Goal', targetAmount: 3000, targetDate: '2026-12-31', description: '', createdAt: '2026-12-01T00:00:00Z' });
  initial.savingsContributions.push({ id: 'c_1', goalId: 'g_1', amount: 500, date: '2026-12-02', note: 'Saved' });
  var passForMilestones = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var initialMilestones = passForMilestones.getCtx().state.milestones;

  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = failEnv.getCtx();
  ctx.actions.acknowledgeMilestones();
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), 'failure toast shown');
  var expected = JSON.parse(JSON.stringify(initial));
  expected.milestones = initialMilestones;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(failEnv.getCtx().state)), expected, 'in-memory state restored');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(failEnv.getCtx().state.milestones)), JSON.parse(JSON.stringify(initialMilestones)), 'milestones consistent with restored state');
});

test('Persistence: acknowledgeMilestones succeeds normally when persistence passes', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-01', type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: 'g_1', name: 'Goal', targetAmount: 3000, targetDate: '2026-12-31', description: '', createdAt: '2026-12-01T00:00:00Z' });
  initial.savingsContributions.push({ id: 'c_1', goalId: 'g_1', amount: 500, date: '2026-12-02', note: 'Saved' });
  var passEnv = makePassingEnv(initial);
  var ctx = passEnv.getCtx();
  ctx.actions.acknowledgeMilestones();
  var ms = ctx.state.milestones;
  assert.ok(ms.every(function (m) { return m.celebrated === true; }), 'all milestones celebrated');
});

// --- acceptChallenge ---
test('Persistence: acceptChallenge restores state on failure', function () {
  var initial = Storage.createEmptyState();
  initial.challenges = [];
  var sample = Storage.createSampleData('2026-12-06');
  var suggestions = Challenges.buildSuggestedChallenges(sample, Calc, '2026-12-06');
  var goalCh = suggestions.find(function (c) { return c.type === 'goal_contribution'; });
  assert.ok(goalCh, 'goal contribution challenge found');
  initial.challenges = sample.challenges;

  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = failEnv.getCtx();
  ctx.actions.acceptChallenge(goalCh);
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), 'failure toast shown');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(failEnv.getCtx().state)), JSON.parse(JSON.stringify(initial)), 'in-memory state restored');
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Challenge accepted') !== -1; }), false, 'no success toast on failure');
});

test('Persistence: acceptChallenge succeeds normally when persistence passes', function () {
  var initial = Storage.createEmptyState();
  initial.challenges = [];
  var sample = Storage.createSampleData('2026-12-06');
  var suggestions = Challenges.buildSuggestedChallenges(sample, Calc, '2026-12-06');
  var goalCh = suggestions.find(function (c) { return c.type === 'goal_contribution'; });
  assert.ok(goalCh, 'goal contribution challenge found');
  var passEnv = makePassingEnv(initial);
  var ctx = passEnv.getCtx();
  ctx.actions.acceptChallenge(goalCh);
  assert.strictEqual(ctx.state.challenges.length, 1, 'challenge accepted');
  assert.strictEqual(ctx.state.challenges[0].status, 'active', 'challenge status active');
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Challenge accepted!') !== -1; }), 'success toast shown');
});

// --- completeChallenge ---
test('Persistence: completeChallenge restores state on failure', function () {
  var initial = Storage.createEmptyState();
  initial.challenges = [{ id: 'ch_1', templateKey: 'test', title: 'Test', status: 'active', acceptedDate: '2026-12-01' }];
  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = failEnv.getCtx();
  ctx.actions.completeChallenge('ch_1');
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), 'failure toast shown');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(failEnv.getCtx().state)), JSON.parse(JSON.stringify(initial)), 'in-memory state restored');
  assert.strictEqual(failEnv.getCtx().state.challenges[0].status, 'active', 'challenge still active after rollback');
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Challenge marked complete') !== -1; }), false, 'no success toast on failure');
});

test('Persistence: completeChallenge succeeds normally when persistence passes', function () {
  var initial = Storage.createEmptyState();
  initial.challenges = [{ id: 'ch_1', templateKey: 'test', title: 'Test', status: 'active', acceptedDate: '2026-12-01' }];
  var passEnv = makePassingEnv(initial);
  var ctx = passEnv.getCtx();
  ctx.actions.completeChallenge('ch_1');
  assert.strictEqual(ctx.state.challenges[0].status, 'completed', 'challenge completed');
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Challenge marked complete!') !== -1; }), 'success toast shown');
});

// --- dismissChallenge ---
test('Persistence: dismissChallenge restores state on failure', function () {
  var initial = Storage.createEmptyState();
  initial.challenges = [{ id: 'ch_1', templateKey: 'test', title: 'Test', status: 'suggested' }];
  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = failEnv.getCtx();
  ctx.actions.dismissChallenge(initial.challenges[0]);
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), 'failure toast shown');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(failEnv.getCtx().state)), JSON.parse(JSON.stringify(initial)), 'in-memory state restored');
  assert.strictEqual(failEnv.getCtx().state.challenges[0].status, 'suggested', 'challenge still suggested after rollback');
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Challenge dismissed') !== -1; }), false, 'no success toast on failure');
});

test('Persistence: dismissChallenge succeeds normally when persistence passes', function () {
  var initial = Storage.createEmptyState();
  initial.challenges = [{ id: 'ch_1', templateKey: 'test', title: 'Test', status: 'suggested' }];
  var passEnv = makePassingEnv(initial);
  var ctx = passEnv.getCtx();
  ctx.actions.dismissChallenge(initial.challenges[0]);
  assert.strictEqual(ctx.state.challenges[0].status, 'dismissed', 'challenge dismissed');
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Challenge dismissed.') !== -1; }), 'success toast shown');
});

// --- Challenge target editing ---
test('Persistence: challenge target edit restores state on failure', function () {
  var initial = Storage.createEmptyState();
  initial.challenges = [{ id: 'ch_1', templateKey: 'test', title: 'Test', targetAmount: 100, status: 'active', acceptedDate: '2026-12-01' }];
  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = failEnv.getCtx();
  ctx.actions.openChallengeTargetModal(initial.challenges[0]);
  var form = failEnv.openedModals[failEnv.openedModals.length - 1].body;
  var targetInput = form.children[0].children[1];
  targetInput.value = '500';
  form.trigger('submit');
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), 'failure toast shown');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(failEnv.getCtx().state)), JSON.parse(JSON.stringify(initial)), 'in-memory state restored');
  assert.strictEqual(failEnv.getCtx().state.challenges[0].targetAmount, 100, 'target amount restored');
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Challenge target updated') !== -1; }), false, 'no success toast on failure');
});

test('Persistence: challenge target edit succeeds normally when persistence passes', function () {
  var initial = Storage.createEmptyState();
  initial.challenges = [{ id: 'ch_1', templateKey: 'test', title: 'Test', targetAmount: 100, status: 'active', acceptedDate: '2026-12-01' }];
  var passEnv = makePassingEnv(initial);
  var ctx = passEnv.getCtx();
  ctx.actions.openChallengeTargetModal(initial.challenges[0]);
  var form = passEnv.openedModals[passEnv.openedModals.length - 1].body;
  var targetInput = form.children[0].children[1];
  targetInput.value = '500';
  form.trigger('submit');
  assert.strictEqual(ctx.state.challenges[0].targetAmount, 500, 'target amount updated');
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Challenge target updated.') !== -1; }), 'success toast shown');
});

// --- Budget creation ---
test('Persistence: budget creation restores state on failure', function () {
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-01', type: 'out', amount: 100, category: 'Food', note: '' });
  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = failEnv.getCtx();
  ctx.actions.openBudgetModal(null, '2026-12');
  var form = failEnv.openedModals[failEnv.openedModals.length - 1].body;
  var catSelect = form.children[0].children[1];
  var monthInput = form.children[1].children[1];
  var limitInput = form.children[2].children[1];
  catSelect.value = 'Food';
  monthInput.value = '2026-12';
  limitInput.value = '1800';
  form.trigger('submit');
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), 'failure toast shown');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(failEnv.getCtx().state)), JSON.parse(JSON.stringify(initial)), 'in-memory state restored');
  assert.strictEqual(failEnv.getCtx().state.budgets.length, 0, 'no budget created after rollback');
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Monthly budget saved') !== -1; }), false, 'no success toast on failure');
});

test('Persistence: budget creation succeeds normally when persistence passes', function () {
  var initial = Storage.createEmptyState();
  var passEnv = makePassingEnv(initial);
  var ctx = passEnv.getCtx();
  ctx.actions.openBudgetModal(null, '2026-12');
  var form = passEnv.openedModals[passEnv.openedModals.length - 1].body;
  var catSelect = form.children[0].children[1];
  var monthInput = form.children[1].children[1];
  var limitInput = form.children[2].children[1];
  catSelect.value = 'Food';
  monthInput.value = '2026-12';
  limitInput.value = '1800';
  form.trigger('submit');
  assert.strictEqual(ctx.state.budgets.length, 1, 'budget created');
  assert.strictEqual(ctx.state.budgets[0].limit, 1800, 'budget limit set');
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Monthly budget saved.') !== -1; }), 'success toast shown');
});

// --- Budget editing ---
test('Persistence: budget editing restores state on failure', function () {
  var initial = Storage.createEmptyState();
  initial.budgets.push({ id: 'b_1', category: 'Food', month: '2026-12', limit: 1000 });
  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = failEnv.getCtx();
  ctx.actions.openBudgetModal(ctx.state.budgets[0], '2026-12');
  var form = failEnv.openedModals[failEnv.openedModals.length - 1].body;
  var catSelect = form.children[0].children[1];
  var limitInput = form.children[2].children[1];
  catSelect.value = 'Food';
  limitInput.value = '1800';
  form.trigger('submit');
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), 'failure toast shown');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(failEnv.getCtx().state)), JSON.parse(JSON.stringify(initial)), 'in-memory state restored');
  assert.strictEqual(failEnv.getCtx().state.budgets[0].limit, 1000, 'budget limit restored');
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Monthly budget saved') !== -1; }), false, 'no success toast on failure');
});

test('Persistence: budget editing succeeds normally when persistence passes', function () {
  var initial = Storage.createEmptyState();
  initial.budgets.push({ id: 'b_1', category: 'Food', month: '2026-12', limit: 1000 });
  var passEnv = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = passEnv.getCtx();
  ctx.actions.openBudgetModal(ctx.state.budgets[0], '2026-12');
  var form = passEnv.openedModals[passEnv.openedModals.length - 1].body;
  var catSelect = form.children[0].children[1];
  var limitInput = form.children[2].children[1];
  catSelect.value = 'Food';
  limitInput.value = '1800';
  form.trigger('submit');
  assert.strictEqual(ctx.state.budgets[0].limit, 1800, 'budget limit updated');
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Monthly budget saved.') !== -1; }), 'success toast shown');
});

// --- Budget deletion ---
test('Persistence: budget deletion restores state on failure', function () {
  var initial = Storage.createEmptyState();
  initial.budgets.push({ id: 'b_1', category: 'Food', month: '2026-12', limit: 1000 });
  var failEnv = makeFailingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = failEnv.getCtx();
  failEnv.invokeAction('deleteBudget', ctx.state.budgets[0]);
  assert.ok(failEnv.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), 'failure toast shown');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(failEnv.getCtx().state)), JSON.parse(JSON.stringify(initial)), 'in-memory state restored');
  assert.strictEqual(failEnv.getCtx().state.budgets.length, 1, 'budget restored after rollback');
  assert.strictEqual(failEnv.toasts.some(function (t) { return t.indexOf('Budget deleted') !== -1; }), false, 'no success toast on failure');
});

test('Persistence: budget deletion succeeds normally when persistence passes', function () {
  var initial = Storage.createEmptyState();
  initial.budgets.push({ id: 'b_1', category: 'Food', month: '2026-12', limit: 1000 });
  var passEnv = makePassingEnv(JSON.parse(JSON.stringify(initial)));
  var ctx = passEnv.getCtx();
  passEnv.invokeAction('deleteBudget', ctx.state.budgets[0]);
  assert.strictEqual(ctx.state.budgets.length, 0, 'budget deleted');
  assert.ok(passEnv.toasts.some(function (t) { return t.indexOf('Budget deleted.') !== -1; }), 'success toast shown');
});

// ============================================================================
// P1 — Stored XSS rendering regression tests
// ============================================================================

// Helper: tracking mock DOM that loads ui.js in isolation and records every
// textContent / innerHTML / createTextNode / setAttribute call. This verifies
// that user-controlled strings are only ever placed into text nodes / textContent
// and never into innerHTML or as live HTML elements. It does not, by itself,
// prove browser-level XSS safety; real-browser testing is still required.
function makeTrackingDOM() {
  var textContentWrites = [];
  var innerHTMLWrites = [];
  var createTextNodeCalls = [];
  var setAttributeCalls = [];

  function makeNode(tagName) {
    var tag = String(tagName || 'div').toUpperCase();
    var node = {
      tagName: tag,
      className: '',
      style: {},
      children: [],
      attributes: {},
      classList: {
        _classes: {},
        add: function (c) { this._classes[String(c)] = true; },
        remove: function (c) { delete this._classes[String(c)]; },
        toggle: function () {},
        contains: function (c) { return !!this._classes[String(c)]; }
      },
      setAttribute: function (k, v) {
        setAttributeCalls.push({ node: tag, attr: k, value: String(v) });
        this.attributes[k] = String(v);
      },
      removeAttribute: function (k) { delete this.attributes[k]; },
      appendChild: function (c) { if (c) this.children.push(c); return c; },
      addEventListener: function () {}
    };
    Object.defineProperty(node, 'textContent', {
      configurable: true,
      get: function () { return node._textContent || ''; },
      set: function (v) { node._textContent = String(v); textContentWrites.push({ node: tag, value: String(v) }); }
    });
    Object.defineProperty(node, 'innerHTML', {
      configurable: true,
      get: function () { return node._innerHTML || ''; },
      set: function (v) { node._innerHTML = String(v); innerHTMLWrites.push({ node: tag, value: String(v) }); }
    });
    return node;
  }

  var document = {
    createElement: function (tag) { return makeNode(tag); },
    createTextNode: function (text) {
      var t = String(text);
      createTextNodeCalls.push({ value: t });
      return { tagName: '#text', textContent: t, nodeType: 3 };
    },
    getElementById: function (id) { return makeNode('div'); },
    querySelectorAll: function () { return []; },
    addEventListener: function () {},
    documentElement: { setAttribute: function () {} },
    body: { appendChild: function () {} }
  };

  var sandbox = {
    window: null,
    document: document,
    lucide: { createIcons: function () {} },
    MoneyWiseStorage: Storage,
    MoneyWiseCalc: Calc,
    MoneyWiseInsights: Insights,
    MoneyWiseChallenges: Challenges,
    MoneyWiseAI: AI,
    MoneyWiseCharts: {},
    scrollTo: function () {}
  };
  sandbox.window = sandbox;

  var uiSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'ui.js'), 'utf8');
  vm.runInNewContext(uiSource, sandbox);

  return {
    UI: sandbox.MoneyWiseUI,
    textContentWrites: textContentWrites,
    innerHTMLWrites: innerHTMLWrites,
    createTextNodeCalls: createTextNodeCalls,
    setAttributeCalls: setAttributeCalls
  };
}

var XSS_SCRIPT = '<script>alert(1)</script>';
var XSS_IMG = '<img src=x onerror=alert(1)>';
var XSS_SVG = '<svg onload=alert(1)>';

test('P1: Transaction notes with HTML/script payloads render as literal text (textContent only)', function () {
  var env = makeTrackingDOM();
  var UI = env.UI;

  var ctx = {
    state: {
      transactions: [
        { id: 'tx_xss_img', date: '2026-12-01', type: 'out', amount: 100, category: 'Food', note: XSS_IMG },
        { id: 'tx_xss_script', date: '2026-12-02', type: 'in', amount: 50, category: 'Pocket Money', note: XSS_SCRIPT },
        { id: 'tx_xss_svg', date: '2026-12-03', type: 'out', amount: 25, category: 'Transport', note: XSS_SVG }
      ],
      savingsGoals: [],
      preferences: { currency: 'INR' }
    },
    calc: Calc,
    storage: Storage,
    txFilters: { search: '', type: 'all', category: 'all', startDate: '', endDate: '' }
  };

  var result = UI.renderTransactions(ctx);

  // No innerHTML writes may contain script/img/svg payloads
  var dangerousInner = env.innerHTMLWrites.filter(function (w) {
    return w.value.indexOf('<script>') !== -1 || w.value.indexOf('<img') !== -1 || w.value.indexOf('<svg') !== -1 || w.value.indexOf('onerror=') !== -1 || w.value.indexOf('onload=') !== -1;
  });
  assert.strictEqual(dangerousInner.length, 0, 'innerHTML must never receive HTML/script payloads');

  // The malicious note text must appear verbatim as textContent somewhere
  var noteText = env.textContentWrites.filter(function (w) {
    return w.value.indexOf(XSS_IMG) !== -1 || w.value.indexOf(XSS_SCRIPT) !== -1 || w.value.indexOf(XSS_SVG) !== -1;
  });
  assert.ok(noteText.length > 0, 'Malicious transaction note text must appear as textContent');

  // No setAttribute call may carry an event-handler attribute with payload
  var dangerousAttr = env.setAttributeCalls.filter(function (a) {
    return /^on\w+$/i.test(a.attr) && (a.value.indexOf('<script>') !== -1 || a.value.indexOf('alert') !== -1);
  });
  assert.strictEqual(dangerousAttr.length, 0, 'No event-handler attribute may receive script payload');
});

test('P1: Savings goal names and descriptions with HTML/script payloads render as literal text', function () {
  var env = makeTrackingDOM();
  var UI = env.UI;

  var ctx = {
    state: {
      savingsGoals: [
        { id: 'g_xss', name: XSS_SCRIPT, targetAmount: 1000, targetDate: '2026-12-31', description: XSS_IMG }
      ],
      savingsContributions: [],
      milestones: [],
      challenges: [],
      preferences: { currency: 'INR' }
    },
    calc: Calc,
    storage: Storage
  };

  var result = UI.renderGoals(ctx);

  var dangerousInner = env.innerHTMLWrites.filter(function (w) {
    return w.value.indexOf('<script>') !== -1 || w.value.indexOf('<img') !== -1 || w.value.indexOf('<svg') !== -1 || w.value.indexOf('onerror=') !== -1 || w.value.indexOf('onload=') !== -1;
  });
  assert.strictEqual(dangerousInner.length, 0, 'innerHTML must never receive goal HTML/script payloads');

  var goalText = env.textContentWrites.filter(function (w) {
    return w.value.indexOf(XSS_SCRIPT) !== -1 || w.value.indexOf(XSS_IMG) !== -1;
  });
  assert.ok(goalText.length > 0, 'Malicious goal name/description text must appear as textContent');

  var dangerousAttr = env.setAttributeCalls.filter(function (a) {
    return /^on\w+$/i.test(a.attr) && (a.value.indexOf('alert') !== -1);
  });
  assert.strictEqual(dangerousAttr.length, 0, 'No event-handler attribute may receive goal script payload');
});

test('P1: Activity history records with HTML/script payloads render as literal text (textContent only)', function () {
  var env = makeTrackingDOM();
  var UI = env.UI;

  var ctx = {
    state: {
      transactions: [
        { id: 'tx_xss', date: '2026-12-01', type: 'out', amount: 100, category: 'Food', note: XSS_IMG, createdAt: new Date().toISOString() }
      ],
      savingsGoals: [],
      savingsContributions: [
        { id: 'c_xss', goalId: 'missing_goal', amount: 50, date: '2026-12-02', note: XSS_SCRIPT }
      ],
      preferences: { currency: 'INR' }
    },
    calc: Calc,
    storage: Storage,
    activityFilters: { search: '', type: 'all' },
    actions: { renderCurrentView: function () {} }
  };

  var result = UI.renderActivityHistory(ctx);

  var dangerousInner = env.innerHTMLWrites.filter(function (w) {
    return w.value.indexOf('<script>') !== -1 || w.value.indexOf('<img') !== -1 || w.value.indexOf('<svg') !== -1 || w.value.indexOf('onerror=') !== -1 || w.value.indexOf('onload=') !== -1;
  });
  assert.strictEqual(dangerousInner.length, 0, 'innerHTML must never receive activity HTML/script payloads');

  var activityText = env.textContentWrites.filter(function (w) {
    return w.value.indexOf(XSS_IMG) !== -1 || w.value.indexOf(XSS_SCRIPT) !== -1;
  });
  assert.ok(activityText.length > 0, 'Malicious activity record text must appear as textContent');

  var dangerousAttr = env.setAttributeCalls.filter(function (a) {
    return /^on\w+$/i.test(a.attr) && (a.value.indexOf('alert') !== -1);
  });
  assert.strictEqual(dangerousAttr.length, 0, 'No event-handler attribute may receive activity script payload');
});

test('P1: AI chat messages with HTML/script payloads render as literal text', function () {
  var env = makeTrackingDOM();
  var UI = env.UI;

  var ctx = {
    aiState: {
      messages: [
        { role: 'user', text: XSS_SCRIPT },
        { role: 'assistant', provider: 'local', text: XSS_IMG },
        { role: 'assistant', provider: 'local', text: XSS_SVG }
      ],
      consentGranted: false,
      isLoading: false,
      draft: '',
      error: null,
      notice: null
    },
    ai: AI,
    actions: { resetAiChat: function () {} }
  };

  var result = UI.renderAI(ctx);

  var dangerousInner = env.innerHTMLWrites.filter(function (w) {
    return w.value.indexOf('<script>') !== -1 || w.value.indexOf('<img') !== -1 || w.value.indexOf('<svg') !== -1 || w.value.indexOf('onerror=') !== -1 || w.value.indexOf('onload=') !== -1;
  });
  assert.strictEqual(dangerousInner.length, 0, 'innerHTML must never receive AI chat HTML/script payloads');

  var chatText = env.textContentWrites.filter(function (w) {
    return w.value.indexOf(XSS_SCRIPT) !== -1 || w.value.indexOf(XSS_IMG) !== -1 || w.value.indexOf(XSS_SVG) !== -1;
  });
  assert.ok(chatText.length > 0, 'Malicious AI chat message text must appear as textContent');

  var dangerousAttr = env.setAttributeCalls.filter(function (a) {
    return /^on\w+$/i.test(a.attr) && (a.value.indexOf('alert') !== -1);
  });
  assert.strictEqual(dangerousAttr.length, 0, 'No event-handler attribute may receive AI chat script payload');
});

test('P1: ui.js el() sets textContent not innerHTML for user text', function () {
  var env = makeTrackingDOM();
  var UI = env.UI;

  // text attribute -> textContent
  var node1 = UI.el('div', { text: XSS_SCRIPT });
  assert.strictEqual(node1.textContent, XSS_SCRIPT);
  assert.strictEqual(node1.innerHTML, '');
  var dangerousInner = env.innerHTMLWrites.filter(function (w) {
    return w.value.indexOf('<script>') !== -1;
  });
  assert.strictEqual(dangerousInner.length, 0, 'el() text attr must not write HTML to innerHTML');

  // string children -> createTextNode
  var node2 = UI.el('div', null, XSS_IMG);
  assert.ok(node2.children.length > 0, 'String children must create child nodes');
  var textNode = env.createTextNodeCalls.filter(function (c) {
    return c.value.indexOf('<img') !== -1;
  });
  assert.ok(textNode.length > 0, 'el() string children must use createTextNode');
});

// ============================================================================
// P2 — Static security hygiene regression tests
// ============================================================================

test('P2: No dangerous HTML sinks (innerHTML/outerHTML/insertAdjacentHTML/eval) in frontend app code', function () {
  var jsDir = path.join(__dirname, '..', 'js');
  var files = fs.readdirSync(jsDir).filter(function (f) { return f.endsWith('.js'); });
  // Excludes js/lib/ vendor bundles (not application code)
  var dangerousPatterns = [
    { name: 'innerHTML', re: /\binnerHTML\b/ },
    { name: 'outerHTML', re: /\bouterHTML\b/ },
    { name: 'insertAdjacentHTML', re: /insertAdjacentHTML/ },
    { name: 'eval', re: /\beval\s*\(/ }
  ];
  var violations = [];
  files.forEach(function (f) {
    var content = fs.readFileSync(path.join(jsDir, f), 'utf8');
    var lines = content.split('\n');
    dangerousPatterns.forEach(function (p) {
      lines.forEach(function (line, i) {
        if (p.re.test(line)) {
          // innerHTML = '' is a safe container-clearing operation (not injection)
          if (p.name === 'innerHTML' && /\binnerHTML\s*=\s*['"]['"]\s*;?\s*$/.test(line.trim())) {
            return;
          }
          // outerHTML, insertAdjacentHTML, eval are never safe in app code
          violations.push({ file: f, line: i + 1, pattern: p.name, content: line.trim() });
        }
      });
    });
  });
  assert.strictEqual(violations.length, 0, 'Dangerous HTML sinks found in app code: ' + JSON.stringify(violations));
});

test('P2: Frontend app code makes no external network requests', function () {
  var jsDir = path.join(__dirname, '..', 'js');
  var files = fs.readdirSync(jsDir).filter(function (f) { return f.endsWith('.js'); });
  // Excludes js/lib/ vendor bundles (not application code)
  var networkPatterns = [
    { name: 'fetch', re: /\bfetch\s*\(/ },
    { name: 'XMLHttpRequest', re: /XMLHttpRequest/ },
    { name: 'sendBeacon', re: /sendBeacon/ },
    { name: 'WebSocket', re: /WebSocket/ },
    { name: 'EventSource', re: /EventSource/ }
  ];
  var violations = [];
  files.forEach(function (f) {
    var content = fs.readFileSync(path.join(jsDir, f), 'utf8');
    var lines = content.split('\n');
    networkPatterns.forEach(function (p) {
      lines.forEach(function (line, i) {
        if (p.re.test(line)) {
          var trimmed = line.trim();
          // Skip comment lines
          if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) return;
          violations.push({ file: f, line: i + 1, pattern: p.name, content: trimmed });
        }
      });
    });
  });
  assert.strictEqual(violations.length, 0, 'Executable network call patterns found in app code: ' + JSON.stringify(violations));
});

test('P2: .env files and secrets are not tracked or exposed', function () {
  var gitignorePath = path.join(__dirname, '..', '..', '.gitignore');
  var gitignore = fs.readFileSync(gitignorePath, 'utf8');
  assert.ok(gitignore.indexOf('.env') !== -1, '.gitignore must exclude .env files');

  var jsDir = path.join(__dirname, '..', 'js');
  var files = fs.readdirSync(jsDir).filter(function (f) { return f.endsWith('.js'); });
  var secretPatterns = [
    { name: 'GEMINI_API_KEY', re: /GEMINI_API_KEY/ },
    { name: 'API_KEY generic', re: /\bAPI_KEY\b/ },
    { name: 'secret', re: /\bsecret\b/i }
  ];
  var violations = [];
  files.forEach(function (f) {
    var content = fs.readFileSync(path.join(jsDir, f), 'utf8');
    secretPatterns.forEach(function (p) {
      if (p.re.test(content)) {
        violations.push({ file: f, pattern: p.name });
      }
    });
  });
  assert.strictEqual(violations.length, 0, 'Secret references in frontend code: ' + JSON.stringify(violations));
});

// ============================================================================
// P3 — Extended validation regression tests
// ============================================================================

test('P3: loadState handles wrong schema version safely', function () {
  var store = {
    getItem: function () { return JSON.stringify({ version: 99, transactions: [], savingsGoals: [] }); },
    setItem: function () {}
  };
  var loaded = Storage.loadState(store);
  assert.strictEqual(loaded.state.version, 1, 'Version must be reset to current schema');
  assert.deepStrictEqual(loaded.state.transactions, []);
  assert.deepStrictEqual(loaded.state.savingsGoals, []);
});

test('P3: loadState handles missing collections gracefully', function () {
  var store = {
    getItem: function () { return JSON.stringify({ version: 1 }); },
    setItem: function () {}
  };
  var loaded = Storage.loadState(store);
  assert.strictEqual(loaded.state.version, 1);
  assert.deepStrictEqual(loaded.state.transactions, []);
  assert.deepStrictEqual(loaded.state.savingsGoals, []);
  assert.deepStrictEqual(loaded.state.savingsContributions, []);
  assert.deepStrictEqual(loaded.state.budgets, []);
  assert.deepStrictEqual(loaded.state.milestones, []);
  assert.deepStrictEqual(loaded.state.challenges, []);
});

test('P3: loadState handles unexpected nested structures safely', function () {
  var store = {
    getItem: function () { return JSON.stringify({ version: 1, transactions: { not: 'an array' }, savingsGoals: null, savingsContributions: 'string', budgets: 42 }); },
    setItem: function () {}
  };
  var loaded = Storage.loadState(store);
  assert.strictEqual(loaded.state.version, 1);
  assert.deepStrictEqual(loaded.state.transactions, []);
  assert.deepStrictEqual(loaded.state.savingsGoals, []);
  assert.deepStrictEqual(loaded.state.savingsContributions, []);
  assert.deepStrictEqual(loaded.state.budgets, []);
});

test('P3: validateBackupPayload handles non-string fields without crashing', function () {
  var payload = {
    version: 1,
    transactions: [
      { id: 'tx_1', date: '2026-12-01', type: 'out', amount: 100, category: 'Food', note: 12345 }
    ],
    savingsGoals: [
      { id: 'g_1', name: 999, targetAmount: 100, targetDate: '2026-12-31', description: true }
    ],
    savingsContributions: [],
    budgets: [],
    milestones: [],
    challenges: [],
    preferences: { theme: 'light', currency: 'INR', isSampleData: false }
  };
  var res = Storage.validateBackupPayload(JSON.stringify(payload));
  assert.strictEqual(res.valid, true, 'Backup with non-string fields must still validate (invalid records skipped)');
  // Non-string note/name fields cause records to be skipped, not crash
  assert.strictEqual(res.state.transactions.length, 0, 'Transaction with non-string note must be skipped');
  assert.strictEqual(res.state.savingsGoals.length, 0, 'Goal with non-string name must be skipped');
});

test('P3: validateBackupPayload truncates oversized fields', function () {
  var longNote = 'x'.repeat(10000);
  var payload = {
    version: 1,
    transactions: [
      { id: 'tx_1', date: '2026-12-01', type: 'out', amount: 100, category: 'Food', note: longNote }
    ],
    savingsGoals: [
      { id: 'g_1', name: 'y'.repeat(10000), targetAmount: 100, targetDate: '2026-12-31', description: 'z'.repeat(10000) }
    ],
    savingsContributions: [],
    budgets: [],
    milestones: [],
    challenges: [],
    preferences: { theme: 'light', currency: 'INR', isSampleData: false }
  };
  var res = Storage.validateBackupPayload(JSON.stringify(payload));
  assert.strictEqual(res.valid, true, 'Oversized fields must be truncated, not rejected');
  if (res.state.transactions.length > 0) {
    assert.ok(res.state.transactions[0].note.length <= 200, 'Transaction note must be truncated to 200 chars');
  }
  if (res.state.savingsGoals.length > 0) {
    assert.ok(res.state.savingsGoals[0].name.length <= 80, 'Goal name must be truncated to 80 chars');
    assert.ok(res.state.savingsGoals[0].description.length <= 240, 'Goal description must be truncated to 240 chars');
  }
});

test('P3: validateBackupPayload rejects unsupported payload structures', function () {
  var res1 = Storage.validateBackupPayload(JSON.stringify({ transactions: [], savingsGoals: [] }));
  assert.strictEqual(res1.valid, false, 'Missing version must be rejected');

  var res2 = Storage.validateBackupPayload(JSON.stringify({ version: 1 }));
  assert.strictEqual(res2.valid, false, 'Missing collections must be rejected');

  var res3 = Storage.validateBackupPayload('"just a string"');
  assert.strictEqual(res3.valid, false, 'Non-object payload must be rejected');

  var res4 = Storage.validateBackupPayload('{broken');
  assert.strictEqual(res4.valid, false, 'Invalid JSON must be rejected');
});

test('P3: Invalid backup import does not overwrite valid existing state', function () {
  var store = {
    _data: {},
    getItem: function (k) { return this._data[k]; },
    setItem: function (k, v) { this._data[k] = String(v); }
  };
  var current = Storage.createEmptyState();
  current.transactions.push({ id: 'tx_keep', date: '2026-12-01', type: 'in', amount: 100, category: 'Pocket Money', note: 'keep' });
  current.preferences.theme = 'dark';
  Storage.saveState(current, store);

  var badBackup = '{broken json';
  var res = Storage.validateBackupPayload(badBackup);
  assert.strictEqual(res.valid, false, 'Invalid backup must be rejected');

  // Existing state must be unchanged after rejected import
  var reloaded = Storage.loadState(store);
  assert.strictEqual(reloaded.state.transactions.length, 1, 'Existing transaction must survive rejected import');
  assert.strictEqual(reloaded.state.transactions[0].id, 'tx_keep', 'Existing transaction id must be preserved');
  assert.strictEqual(reloaded.state.preferences.theme, 'dark', 'Existing preferences must be preserved');
});

// ============================================================================
// Task: Persistence rollback, contribution validation, and round-trip regression tests
// (Uses the existing submitTxForm / submitContribForm / findButtonByText /
// assertRollback helpers defined earlier in this file.)
// ============================================================================

test('Transaction edit preserves createdAt and persists', function () {
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 'tx_1', date: '2026-12-01', type: 'out', amount: 100, category: 'Food', note: 'Lunch', createdAt: '2026-12-01T10:00:00Z' });
  var env = makePassingEnv(initial);
  var ctx = env.getCtx();
  var origCreatedAt = ctx.state.transactions[0].createdAt;
  ctx.actions.openTxModal(ctx.state.transactions[0]);
  submitTxForm(env, { type: 'out', amount: 200, category: 'Transport', date: today, note: 'Metro' });
  assert.ok(env.toasts.some(function (t) { return t.indexOf('Transaction updated.') !== -1; }));
  assert.strictEqual(ctx.state.transactions[0].amount, 200);
  assert.strictEqual(ctx.state.transactions[0].category, 'Transport');
  assert.strictEqual(ctx.state.transactions[0].createdAt, origCreatedAt, 'createdAt preserved on edit');
});

test('Contribution over unallocated balance is rejected without persisting', function () {
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 't1', date: today, type: 'in', amount: 1000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: 'g1', name: 'Books', targetAmount: 2000, targetDate: '2026-12-31', description: '', createdAt: today });
  var env = makePassingEnv(initial);
  var ctx = env.getCtx();
  var goal = ctx.state.savingsGoals[0];
  ctx.actions.openContributionModal(goal);
  submitContribForm(env, { amount: 1500, date: today, note: 'Big' }); // unallocatedBalance is 1000
  assert.strictEqual(ctx.state.savingsContributions.length, 0, 'over-allocated contribution not added');
  assert.strictEqual(env.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), false);
  var form = env.openedModals[env.openedModals.length - 1].body;
  var errorBox = form.children[4];
  assert.ok(errorBox.textContent.indexOf('Cannot allocate more') !== -1, 'over-allocation error shown: ' + errorBox.textContent);
});

test('Goal archive retains contributions and does not change totalExpenses', function () {
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 't1', date: today, type: 'out', amount: 400, category: 'Food', note: 'Lunch' });
  initial.savingsGoals.push({ id: 'g1', name: 'Books', targetAmount: 2000, targetDate: '2026-12-31', description: '', createdAt: today });
  initial.savingsContributions.push({ id: 'c1', goalId: 'g1', amount: 300, date: today, note: 'Saved' });
  var env = makePassingEnv(initial);
  var ctx = env.getCtx();
  var goal = ctx.state.savingsGoals[0];
  var expensesBefore = Calc.computeSummary(ctx.state).totalExpenses;
  ctx.actions.deleteGoal(goal);
  assert.ok(env.toasts.some(function (t) { return t.indexOf('Savings goal archived.') !== -1; }));
  assert.strictEqual(ctx.state.savingsGoals[0].archived, true);
  assert.strictEqual(ctx.state.savingsContributions.length, 1, 'contributions retained after archive');
  assert.strictEqual(Calc.computeSummary(ctx.state).totalExpenses, expensesBefore, 'totalExpenses unchanged by goal archive');
  assert.strictEqual(Calc.computeSummary(ctx.state).allocatedSavings, 0, 'allocatedSavings releases archived contribution');
});

test('Future-dated contribution is rejected with a clear error', function () {
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 't1', date: today, type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: 'g1', name: 'Books', targetAmount: 2000, targetDate: '2026-12-31', description: '', createdAt: today });
  var env = makePassingEnv(initial);
  var ctx = env.getCtx();
  var goal = ctx.state.savingsGoals[0];
  ctx.actions.openContributionModal(goal);
  submitContribForm(env, { amount: 500, date: '2099-12-31', note: 'Future' });
  assert.strictEqual(ctx.state.savingsContributions.length, 0, 'future contribution not added');
  assert.strictEqual(env.toasts.some(function (t) { return t.indexOf('Failed to save data') !== -1; }), false, 'no persistence toast on validation rejection');
  var form = env.openedModals[env.openedModals.length - 1].body;
  var errorBox = form.children[4];
  assert.strictEqual(errorBox.textContent, 'Contribution date cannot be in the future.');
});

test('Future-dated contribution edit is rejected with a clear error', function () {
  var today = Calc.getTodayISO();
  var initial = Storage.createEmptyState();
  initial.transactions.push({ id: 't1', date: today, type: 'in', amount: 5000, category: 'Pocket Money', note: '' });
  initial.savingsGoals.push({ id: 'g1', name: 'Books', targetAmount: 2000, targetDate: '2026-12-31', description: '', createdAt: today });
  initial.savingsContributions.push({ id: 'c1', goalId: 'g1', amount: 300, date: '2026-12-05', note: 'Orig' });
  var env = makePassingEnv(initial);
  var ctx = env.getCtx();
  var goal = ctx.state.savingsGoals[0];
  var contrib = ctx.state.savingsContributions[0];
  ctx.actions.openContributionsHistoryModal(goal, contrib);
  submitContribForm(env, { date: '2099-12-31' });
  assert.strictEqual(ctx.state.savingsContributions[0].date, '2026-12-05', 'date not changed on rejected edit');
  var form = env.openedModals[env.openedModals.length - 1].body;
  var errorBox = form.children[4];
  assert.strictEqual(errorBox.textContent, 'Contribution date cannot be in the future.');
});

test('Successful financial state survives saveState/loadState round-trip', function () {
  var today = Calc.getTodayISO();
  var env = makePassingEnv();
  var ctx = env.getCtx();
  ctx.actions.openTxModal(null);
  submitTxForm(env, { type: 'in', category: 'Pocket Money', amount: 5000, date: today, note: 'Allowance' });
  ctx.actions.openGoalModal(null);
  submitGoalForm(env, 'Books', 2000, '2026-12-31');
  var goal = ctx.state.savingsGoals[0];
  ctx.actions.openContributionModal(goal);
  submitContribForm(env, { amount: 500, date: today, note: 'Saved' });
  var mockStore = makeMockStorage({});
  Storage.saveState(ctx.state, mockStore);
  var reloaded = Storage.loadState(mockStore);
  assert.strictEqual(reloaded.state.transactions.length, 1);
  assert.strictEqual(reloaded.state.transactions[0].amount, 5000);
  assert.strictEqual(reloaded.state.transactions[0].type, 'in');
  assert.strictEqual(reloaded.state.savingsGoals.length, 1);
  assert.strictEqual(reloaded.state.savingsGoals[0].name, 'Books');
  assert.strictEqual(reloaded.state.savingsContributions.length, 1);
  assert.strictEqual(reloaded.state.savingsContributions[0].amount, 500);
  assert.strictEqual(reloaded.state.savingsContributions[0].date, today);
});

Promise.all(asyncTests.map(function (t) {
  return t.promise.then(function () {
    passed++;
    console.log('PASS:', t.name);
  }).catch(function (err) {
    failed++;
    console.error('FAIL:', t.name, '->', err.message);
  });
})).then(function () {
  console.log('\nTotal: ' + passed + ' passed, ' + failed + ' failed.');
  if (failed > 0) process.exit(1);
});
