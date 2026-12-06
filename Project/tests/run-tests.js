'use strict';

var assert = require('assert');
var fs = require('fs');
var path = require('path');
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

// 8. MoneyWise AI consent, fallback, error handling, and API key security
test('AI assistant enforces consent before sharing financial context and handles missing Gemini key', async function () {
  var sample = Storage.createSampleData('2026-12-06');

  // Empty question error
  var emptyRes = await AI.askAssistant({ question: '   ', state: sample, calc: Calc, consentGranted: false, useGemini: false });
  assert.strictEqual(emptyRes.ok, false);

  // Without consent, personal context is NOT sent to fetchFn
  var capturedBody = null;
  var mockFetch = async function (_url, opts) {
    capturedBody = JSON.parse(opts.body);
    return { ok: false, status: 503, json: async function () { return { error: 'GEMINI_NOT_CONFIGURED', message: 'No key' }; } };
  };

  var noConsentRes = await AI.askAssistant({
    question: 'Where am I spending the most?',
    state: sample,
    calc: Calc,
    consentGranted: false,
    useGemini: true,
    fetchFn: mockFetch
  });
  assert.strictEqual(capturedBody.context, null);
  assert.strictEqual(noConsentRes.ok, true);
  assert.strictEqual(noConsentRes.provider, 'local');
  assert.ok(noConsentRes.reply.indexOf('Share my MoneyWise summary') !== -1);

  // With consent, minimal context IS sent and local fallback answers with real numbers
  var withConsentRes = await AI.askAssistant({
    question: 'Where am I spending the most?',
    state: sample,
    calc: Calc,
    consentGranted: true,
    useGemini: true,
    fetchFn: mockFetch
  });
  assert.ok(capturedBody.context && capturedBody.context.totals);
  assert.strictEqual(withConsentRes.ok, true);
  assert.strictEqual(withConsentRes.provider, 'local');
  assert.ok(withConsentRes.reply.indexOf('Education') !== -1);
});

// 9. AI consent revocation clears conversation history; next request sends context: null and no prior turns
test('Revoking AI consent clears history; next Gemini request sends context: null and no previous turns', async function () {
  var sample = Storage.createSampleData('2026-12-06');

  var capturedBodies = [];
  var mockFetch = async function (_url, opts) {
    capturedBodies.push(JSON.parse(opts.body));
    return { ok: false, status: 503, json: async function () { return { error: 'GEMINI_NOT_CONFIGURED', message: 'No key' }; } };
  };

  // Consent granted: context is sent and history is preserved
  var withConsent = await AI.askAssistant({
    question: 'Where am I spending the most?',
    state: sample,
    calc: Calc,
    consentGranted: true,
    useGemini: true,
    fetchFn: mockFetch,
    history: [{ role: 'user', text: 'Previous turn about spending' }]
  });
  assert.strictEqual(withConsent.ok, true);
  assert.ok(capturedBodies[0].context && capturedBodies[0].context.totals);
  assert.strictEqual(capturedBodies[0].history.length, 1);

  // Consent revoked: history cleared (simulates resetAiChat), context is null, no prior turns
  var afterRevoke = await AI.askAssistant({
    question: 'What is a budget?',
    state: sample,
    calc: Calc,
    consentGranted: false,
    useGemini: true,
    fetchFn: mockFetch,
    history: []
  });
  assert.strictEqual(afterRevoke.ok, true);
  assert.strictEqual(afterRevoke.provider, 'local');
  assert.strictEqual(capturedBodies[1].context, null);
  assert.strictEqual(capturedBodies[1].history.length, 0);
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
    var content = fs.readFileSync(path.join(jsDir, file), 'utf8');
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
