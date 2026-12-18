/**
 * MoneyWise Application Controller
 * Coordinates state, navigation, modals, validation, theme, and persistence.
 */
(function () {
  'use strict';

  var Storage = window.MoneyWiseStorage;
  var Calc = window.MoneyWiseCalc;
  var Insights = window.MoneyWiseInsights;
  var Challenges = window.MoneyWiseChallenges;
  var AI = window.MoneyWiseAI;
  var Charts = window.MoneyWiseCharts;
  var UI = window.MoneyWiseUI;

  var loaded = Storage.loadState();
  var state = loaded.state;

  function createWelcomeMessages() {
    return [{
      role: 'assistant',
      provider: 'local',
      text: 'Hi! I am MoneyWise AI — Your Personal Money Companion. Ask me about budgeting, how MoneyWise calculates your balances, or enable the consent toggle above if you want me to answer using your recorded MoneyWise summary.'
    }];
  }

  var ctx = {
    state: state,
    storage: Storage,
    calc: Calc,
    insights: Insights,
    challenges: Challenges,
    ai: AI,
    charts: Charts,
    currentView: 'dashboard',
    txFilters: { search: '', type: 'all', category: 'all', startDate: '', endDate: '' },
    activityFilters: { search: '', type: 'all' },
    analyticsFilters: { preset: 'all', startDate: '', endDate: '', budgetMonth: Calc.getTodayISO().slice(0, 7) },
    aiState: {
      messages: createWelcomeMessages(),
      consentGranted: false,
      isLoading: false,
      draft: '',
      error: null,
      notice: null
    },
    actions: {}
  };

  function persist() {
    var ok = Storage.saveState(ctx.state);
    if (!ok) {
      UI.showToast('Failed to save data. Your changes may not persist after refresh. Check available browser storage.');
    }
    return ok;
  }

  function snapshotState() {
    return JSON.parse(JSON.stringify(ctx.state));
  }

function restoreState(snapshot) {
  ctx.state = JSON.parse(JSON.stringify(snapshot));
  applyTheme(ctx.state.preferences.theme);
  renderCurrentView();
}

  function syncMilestones() {
    if (typeof Calc.reconcileMilestones !== 'function') return [];
    var res = Calc.reconcileMilestones(ctx.state, Calc.getTodayISO());
    ctx.state.milestones = res.milestones;
    return res.newlyEarned;
  }

  syncMilestones();

  // Perform a state mutation and persist it. When persist() fails, roll the
  // in-memory state back to the pre-operation snapshot, re-render from the
  // restored state (which re-syncs milestones), and show only a failure toast
  // (never a success toast). The onSuccess callback runs only on a successful
  // persist and is responsible for closing the modal, re-rendering, and the
  // success toast.
  function withPersist(mutation, onSuccess) {
    var snapshot = snapshotState();
    mutation();
    var ok = persist();
    if (!ok) {
      UI.closeModal();
      restoreState(snapshot);
      UI.showToast('Failed to save data. Your changes may not persist after refresh.');
      return false;
    }
    if (typeof onSuccess === 'function') onSuccess();
    return true;
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    var isDark = theme === 'dark';
    var sidebarLabel = document.getElementById('sidebar-theme-label');
    var sidebarIcon = document.getElementById('sidebar-theme-icon');
    var mobileIcon = document.getElementById('mobile-theme-icon');
    if (sidebarLabel) sidebarLabel.textContent = isDark ? 'Light mode' : 'Dark mode';
    if (sidebarIcon) sidebarIcon.setAttribute('data-lucide', isDark ? 'sun' : 'moon');
    if (mobileIcon) mobileIcon.setAttribute('data-lucide', isDark ? 'sun' : 'moon');
    if (window.lucide) window.lucide.createIcons();
  }

  function setTheme(theme) {
    withPersist(function () {
      ctx.state.preferences.theme = theme === 'dark' ? 'dark' : 'light';
    }, function () {
      applyTheme(ctx.state.preferences.theme);
      renderCurrentView();
    });
  }

  function setCurrency(currency) {
    if (Storage.VALID_CURRENCIES.indexOf(currency) !== -1) {
      withPersist(function () {
        ctx.state.preferences.currency = currency;
      }, function () {
        renderCurrentView();
        UI.showToast('Currency updated to ' + currency);
      });
    }
  }

  function navigate(view) {
    ctx.currentView = view;
    document.querySelectorAll('[data-view]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-view') === view);
    });
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderCurrentView() {
    var main = document.getElementById('app-main');
    if (!main) return;

    var result;
    if (ctx.currentView === 'transactions') result = UI.renderTransactions(ctx);
    else if (ctx.currentView === 'activity') result = UI.renderActivityHistory(ctx);
    else if (ctx.currentView === 'goals') result = UI.renderGoals(ctx);
    else if (ctx.currentView === 'analytics') result = UI.renderAnalytics(ctx);
    else if (ctx.currentView === 'insights') result = UI.renderInsights(ctx);
    else if (ctx.currentView === 'ai') result = UI.renderAI(ctx);
    else if (ctx.currentView === 'settings') result = UI.renderSettings(ctx);
    else result = UI.renderDashboard(ctx);

    while (main.children[0]) main.removeChild(main.children[0]);
    main.appendChild(result.node);
    if (window.lucide) window.lucide.createIcons();
    if (typeof result.afterMount === 'function') {
      result.afterMount();
    }
  }

  // --- Transaction Modal & Actions ---
  function openTxModal(existingTx) {
    var isEdit = Boolean(existingTx);
    var el = UI.el;
    var txType = isEdit ? existingTx.type : 'out';
    var dateVal = isEdit ? existingTx.date : Calc.getTodayISO();
    var amountVal = isEdit ? String(existingTx.amount) : '';
    var catVal = isEdit ? existingTx.category : Storage.EXPENSE_CATEGORIES[0];
    var noteVal = isEdit ? existingTx.note : '';

    var dateInput = el('input', { type: 'date', className: 'input', value: dateVal, required: true });
    var typeSelect = el('select', { className: 'select' }, [
      el('option', { value: 'out', text: 'Money Out (Expense)', selected: txType === 'out' }),
      el('option', { value: 'in', text: 'Money In (Income)', selected: txType === 'in' })
    ]);
    var catSelect = el('select', { className: 'select' });
    var amountInput = el('input', { type: 'number', className: 'input', step: '0.01', min: '0.01', placeholder: '0.00', value: amountVal, required: true });
    var noteInput = el('input', { type: 'text', className: 'input', maxlength: '200', placeholder: 'Optional note (e.g. Canteen lunch)', value: noteVal });
    var errorBox = el('div', { className: 'field-error' });

    function syncDatePolicy(type) {
      if (type === 'in') {
        dateInput.setAttribute('max', Calc.getTodayISO());
      } else {
        dateInput.removeAttribute('max');
      }
    }

    function populateCats(type, selected) {
      var list = type === 'in' ? Storage.INCOME_CATEGORIES : Storage.EXPENSE_CATEGORIES;
      while (catSelect.children[0]) catSelect.removeChild(catSelect.children[0]);
      list.forEach(function (c) {
        catSelect.appendChild(el('option', { value: c, text: c, selected: c === selected }));
      });
    }
    populateCats(txType, catVal);
    syncDatePolicy(txType);

    typeSelect.addEventListener('change', function () {
      populateCats(typeSelect.value, null);
      syncDatePolicy(typeSelect.value);
      errorBox.textContent = '';
    });

    var form = el('form', { className: 'form-stack', noValidate: true }, [
      el('div', { className: 'field' }, [el('label', { text: 'Date' }), dateInput]),
      el('div', { className: 'field' }, [el('label', { text: 'Transaction Type' }), typeSelect]),
      el('div', { className: 'field' }, [el('label', { text: 'Category' }), catSelect]),
      el('div', { className: 'field' }, [el('label', { text: 'Amount' }), amountInput]),
      el('div', { className: 'field' }, [el('label', { text: 'Note (Optional)' }), noteInput]),
      errorBox,
      el('div', { className: 'modal-actions' }, [
        el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: UI.closeModal }),
        el('button', { type: 'submit', className: 'btn btn-primary', text: isEdit ? 'Save Changes' : 'Add Transaction' })
      ])
    ]);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var payload = {
        id: isEdit ? existingTx.id : Storage.generateId('tx'),
        date: dateInput.value,
        type: typeSelect.value,
        amount: Number(amountInput.value),
        category: catSelect.value,
        note: noteInput.value.trim(),
        createdAt: isEdit ? existingTx.createdAt : new Date().toISOString()
      };
      var err = Storage.validateTransaction(payload, Calc.getTodayISO());
      if (err) {
        errorBox.textContent = err;
        return;
      }
      withPersist(function () {
        if (isEdit) {
          ctx.state.transactions = ctx.state.transactions.map(function (t) { return t.id === payload.id ? payload : t; });
        } else {
          ctx.state.transactions.push(payload);
        }
      }, function () {
        UI.closeModal();
        renderCurrentView();
        UI.showToast(isEdit ? 'Transaction updated.' : 'Transaction added.');
      });
    });

    UI.openModal(isEdit ? 'Edit Transaction' : 'Add Transaction', form);
  }

  function deleteTransaction(tx) {
    UI.confirmDialog(
      'Delete Transaction',
      'Are you sure you want to delete this ' + tx.category + ' entry from ' + tx.date + '?',
      'Delete',
      function () {
        withPersist(function () {
          ctx.state.transactions = ctx.state.transactions.filter(function (t) { return t.id !== tx.id; });
        }, function () {
          renderCurrentView();
          UI.showToast('Transaction deleted.');
        });
      },
      true
    );
  }

  // --- Savings Goal Modal & Actions ---
  function openGoalModal(existingGoal) {
    var isEdit = Boolean(existingGoal);
    var el = UI.el;
    var nameInput = el('input', { type: 'text', className: 'input', maxlength: '80', placeholder: 'e.g. New Laptop', value: isEdit ? existingGoal.name : '', required: true });
    var targetInput = el('input', { type: 'number', className: 'input', step: '0.01', min: '0.01', placeholder: '5000', value: isEdit ? String(existingGoal.targetAmount) : '', required: true });
    var dateInput = el('input', { type: 'date', className: 'input', value: isEdit ? existingGoal.targetDate : Calc.getTodayISO(), required: true });
    var descInput = el('textarea', { className: 'textarea', rows: '2', maxlength: '240', placeholder: 'Optional description' }, isEdit ? existingGoal.description : '');
    var errorBox = el('div', { className: 'field-error' });

    var form = el('form', { className: 'form-stack', noValidate: true }, [
      el('div', { className: 'field' }, [el('label', { text: 'Goal Name' }), nameInput]),
      el('div', { className: 'field' }, [el('label', { text: 'Target Amount' }), targetInput]),
      el('div', { className: 'field' }, [el('label', { text: 'Target Date' }), dateInput]),
      el('div', { className: 'field' }, [el('label', { text: 'Description (Optional)' }), descInput]),
      errorBox,
      el('div', { className: 'modal-actions' }, [
        el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: UI.closeModal }),
        el('button', { type: 'submit', className: 'btn btn-primary', text: isEdit ? 'Save Goal' : 'Create Goal' })
      ])
    ]);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var payload = {
        id: isEdit ? existingGoal.id : Storage.generateId('goal'),
        name: nameInput.value.trim(),
        targetAmount: Number(targetInput.value),
        targetDate: dateInput.value,
        description: descInput.value.trim(),
        createdAt: isEdit ? existingGoal.createdAt : new Date().toISOString()
      };
      var err = Storage.validateGoal(payload);
      if (err) {
        errorBox.textContent = err;
        return;
      }
      withPersist(function () {
        if (isEdit) {
          ctx.state.savingsGoals = ctx.state.savingsGoals.map(function (g) { return g.id === payload.id ? payload : g; });
        } else {
          ctx.state.savingsGoals.push(payload);
        }
        syncMilestones();
      }, function () {
        UI.closeModal();
        renderCurrentView();
        UI.showToast(isEdit ? 'Savings goal updated.' : 'Savings goal created.');
      });
    });

    UI.openModal(isEdit ? 'Edit Savings Goal' : 'New Savings Goal', form);
  }

  function deleteGoal(goal) {
    UI.confirmDialog(
      'Archive Savings Goal',
      'Archiving "' + goal.name + '" will keep its contribution history accessible under Archived Goals. Contributions will no longer count toward your allocated savings. Continue?',
      'Archive Goal',
      function () {
        withPersist(function () {
          var updated = Object.assign({}, goal, { archived: true });
          ctx.state.savingsGoals = ctx.state.savingsGoals.map(function (g) { return g.id === goal.id ? updated : g; });
          syncMilestones();
        }, function () {
          renderCurrentView();
          UI.showToast('Savings goal archived.');
        });
      },
      true
    );
  }

  function restoreGoal(goal) {
    withPersist(function () {
      var updated = Object.assign({}, goal, { archived: false });
      ctx.state.savingsGoals = ctx.state.savingsGoals.map(function (g) { return g.id === goal.id ? updated : g; });
      syncMilestones();
    }, function () {
      renderCurrentView();
      UI.showToast('Savings goal restored.');
    });
  }

  function openContributionModal(goal) {
    if (goal && goal.archived) {
      return;
    }
    var el = UI.el;
    var summary = Calc.computeSummary(ctx.state);
    var metrics = Calc.computeGoalMetrics(goal, ctx.state.savingsContributions);
    var currency = ctx.state.preferences.currency;

    var amountInput = el('input', { type: 'number', className: 'input', step: '0.01', min: '0.01', placeholder: '500', required: true });
    var dateInput = el('input', { type: 'date', className: 'input', value: Calc.getTodayISO(), required: true });
    var noteInput = el('input', { type: 'text', className: 'input', maxlength: '140', placeholder: 'Optional note' });
    var errorBox = el('div', { className: 'field-error' });

    var form = el('form', { className: 'form-stack', noValidate: true }, [
      el('p', {
        style: 'margin:0;font-size:0.86rem;color:var(--text-secondary);',
        text: 'Available unallocated balance: ' + Calc.formatCurrency(summary.unallocatedBalance, currency) + ' · Remaining for goal: ' + Calc.formatCurrency(metrics.remaining, currency)
      }),
      el('div', { className: 'field' }, [el('label', { text: 'Contribution Amount' }), amountInput]),
      el('div', { className: 'field' }, [el('label', { text: 'Date' }), dateInput]),
      el('div', { className: 'field' }, [el('label', { text: 'Note (Optional)' }), noteInput]),
      errorBox,
      el('div', { className: 'modal-actions' }, [
        el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: UI.closeModal }),
        el('button', { type: 'submit', className: 'btn btn-primary', text: 'Allocate Savings' })
      ])
    ]);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var amt = Number(amountInput.value);
      var payload = {
        id: Storage.generateId('contrib'),
        goalId: goal.id,
        amount: amt,
        date: dateInput.value,
        note: noteInput.value.trim()
      };
      var err = Storage.validateContribution(payload);
      if (err) {
        errorBox.textContent = err;
        return;
      }
      if (dateInput.value > Calc.getTodayISO()) {
        errorBox.textContent = 'Contribution date cannot be in the future.';
        return;
      }
      if (amt > summary.unallocatedBalance) {
        errorBox.textContent = 'Cannot allocate more than your unallocated available balance (' + Calc.formatCurrency(summary.unallocatedBalance, currency) + ').';
        return;
      }
      var unlocked = [];
      withPersist(function () {
        ctx.state.savingsContributions.push(payload);
        unlocked = syncMilestones();
      }, function () {
        UI.closeModal();
        renderCurrentView();
        if (unlocked.length > 0) {
          UI.showToast('Milestone unlocked: ' + unlocked[unlocked.length - 1].label + '!');
        } else {
          UI.showToast('Contribution added to ' + goal.name + '!');
        }
      });
    });

    UI.openModal('Contribute to ' + goal.name, form);
  }

  function openContributionsHistoryModal(goal, existingContrib) {
    var el = UI.el;
    var currency = ctx.state.preferences.currency;
    var list = ctx.state.savingsContributions
      .filter(function (c) { return c.goalId === goal.id; })
      .slice()
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; });

    if (existingContrib) {
      var summary = Calc.computeSummary(ctx.state);
      var maxAllowed = Calc.round2(summary.unallocatedBalance + existingContrib.amount);
      var amtInput = el('input', { type: 'number', className: 'input', step: '0.01', min: '0.01', value: String(existingContrib.amount), required: true });
      var dateInput = el('input', { type: 'date', className: 'input', value: existingContrib.date, required: true });
      var noteInput = el('input', { type: 'text', className: 'input', maxlength: '140', value: existingContrib.note || '' });
      var errorBox = el('div', { className: 'field-error' });

      var editForm = el('form', { className: 'form-stack', noValidate: true }, [
        el('p', { style: 'margin:0;font-size:0.84rem;color:var(--text-secondary);', text: 'Max allowed with current cash balance: ' + Calc.formatCurrency(maxAllowed, currency) }),
        el('div', { className: 'field' }, [el('label', { text: 'Amount' }), amtInput]),
        el('div', { className: 'field' }, [el('label', { text: 'Date' }), dateInput]),
        el('div', { className: 'field' }, [el('label', { text: 'Note' }), noteInput]),
        errorBox,
        el('div', { className: 'modal-actions' }, [
          el('button', { type: 'button', className: 'btn btn-secondary', text: 'Back', onClick: function () { openContributionsHistoryModal(goal, null); } }),
          el('button', { type: 'submit', className: 'btn btn-primary', text: 'Save Contribution' })
        ])
      ]);

      editForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var updated = {
          id: existingContrib.id,
          goalId: goal.id,
          amount: Number(amtInput.value),
          date: dateInput.value,
          note: noteInput.value.trim()
        };
        var err = Storage.validateContribution(updated);
        if (err) { errorBox.textContent = err; return; }
        if (dateInput.value > Calc.getTodayISO()) {
          errorBox.textContent = 'Contribution date cannot be in the future.';
          return;
        }
        if (updated.amount > maxAllowed) {
          errorBox.textContent = 'Cannot exceed available unallocated balance (' + Calc.formatCurrency(maxAllowed, currency) + ').';
          return;
        }
        withPersist(function () {
          ctx.state.savingsContributions = ctx.state.savingsContributions.map(function (c) { return c.id === updated.id ? updated : c; });
          syncMilestones();
        }, function () {
          UI.closeModal();
          renderCurrentView();
          UI.showToast('Contribution updated.');
        });
      });

      UI.openModal('Edit Contribution — ' + goal.name, editForm);
      return;
    }

    var body = el('div', { className: 'form-stack' });
    if (list.length === 0) {
      body.appendChild(el('p', { style: 'margin:0;color:var(--text-secondary);', text: 'No contributions recorded for this goal yet.' }));
    } else {
      list.forEach(function (c) {
        body.appendChild(el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius-md);' }, [
          el('div', null, [
            el('strong', { text: Calc.formatCurrency(c.amount, currency) }),
            el('div', { style: 'font-size:0.78rem;color:var(--text-muted);', text: c.date + (c.note ? ' · ' + c.note : '') })
          ]),
          el('div', { style: 'display:flex;gap:4px;' }, [
            el('button', { type: 'button', className: 'btn btn-ghost btn-sm', text: 'Edit', onClick: function () { openContributionsHistoryModal(goal, c); } }),
            el('button', {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              text: 'Delete',
              onClick: function () {
                withPersist(function () {
                  ctx.state.savingsContributions = ctx.state.savingsContributions.filter(function (item) { return item.id !== c.id; });
                  syncMilestones();
                }, function () {
                  renderCurrentView();
                  openContributionsHistoryModal(goal, null);
                  UI.showToast('Contribution deleted.');
                });
              }
            })
          ])
        ]));
      });
    }
    body.appendChild(el('div', { className: 'modal-actions' }, [
      el('button', { type: 'button', className: 'btn btn-secondary', text: 'Close', onClick: UI.closeModal })
    ]));
    UI.openModal('Contributions — ' + goal.name, body);
  }

  function acknowledgeMilestones() {
    withPersist(function () {
      ctx.state.milestones = (ctx.state.milestones || []).map(function (ms) {
        return Object.assign({}, ms, { celebrated: true });
      });
    }, function () {
      renderCurrentView();
    });
  }

  // --- Smart Savings Challenges Actions ---
  function acceptChallenge(ch) {
    if (!ctx.state.challenges) ctx.state.challenges = [];
    if (ctx.state.challenges.some(function (item) { return item.templateKey === ch.templateKey; })) {
      return;
    }
    withPersist(function () {
      ctx.state.challenges.push(Object.assign({}, ch, {
        id: Storage.generateId('ch'),
        status: 'active',
        acceptedDate: Calc.getTodayISO()
      }));
    }, function () {
      renderCurrentView();
      UI.showToast('Challenge accepted!');
    });
  }

  function completeChallenge(challengeId) {
    withPersist(function () {
      ctx.state.challenges = (ctx.state.challenges || []).map(function (ch) {
        if (ch.id !== challengeId) return ch;
        return Object.assign({}, ch, { status: 'completed', completedDate: Calc.getTodayISO() });
      });
    }, function () {
      renderCurrentView();
      UI.showToast('Challenge marked complete!');
    });
  }

  function dismissChallenge(ch) {
    var existing = (ctx.state.challenges || []).find(function (item) { return item.id === ch.id || item.templateKey === ch.templateKey; });
    withPersist(function () {
      if (existing) {
        ctx.state.challenges = ctx.state.challenges.map(function (item) {
          return item.id === existing.id ? Object.assign({}, item, { status: 'dismissed' }) : item;
        });
      } else {
        ctx.state.challenges.push(Object.assign({}, ch, { id: Storage.generateId('ch'), status: 'dismissed' }));
      }
    }, function () {
      renderCurrentView();
      UI.showToast('Challenge dismissed.');
    });
  }

  function openChallengeTargetModal(ch) {
    var el = UI.el;
    var targetInput = el('input', { type: 'number', className: 'input', step: '1', min: '1', value: String(ch.targetAmount || 1), required: true });
    var errorBox = el('div', { className: 'field-error' });
    var form = el('form', { className: 'form-stack', noValidate: true }, [
      el('div', { className: 'field' }, [el('label', { text: 'Adjusted Target' }), targetInput]),
      errorBox,
      el('div', { className: 'modal-actions' }, [
        el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: UI.closeModal }),
        el('button', { type: 'submit', className: 'btn btn-primary', text: 'Save Target' })
      ])
    ]);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var val = Number(targetInput.value);
      if (!Number.isFinite(val) || val <= 0) {
        errorBox.textContent = 'Target must be greater than zero.';
        return;
      }
      withPersist(function () {
        ctx.state.challenges = (ctx.state.challenges || []).map(function (item) {
          return item.id === ch.id ? Object.assign({}, item, { targetAmount: Math.round(val * 100) / 100 }) : item;
        });
      }, function () {
        UI.closeModal();
        renderCurrentView();
        UI.showToast('Challenge target updated.');
      });
    });
    UI.openModal('Adjust Challenge Target', form);
  }

  // --- Monthly Budget Modal & Actions ---
  function openBudgetModal(existingBudget, defaultMonth) {
    var isEdit = Boolean(existingBudget);
    var el = UI.el;
    var catSelect = el('select', { className: 'select', disabled: isEdit },
      Storage.EXPENSE_CATEGORIES.map(function (c) {
        return el('option', { value: c, text: c, selected: isEdit ? existingBudget.category === c : false });
      })
    );
    var monthInput = el('input', { type: 'month', className: 'input', value: isEdit ? existingBudget.month : defaultMonth, disabled: isEdit, required: true });
    var limitInput = el('input', { type: 'number', className: 'input', step: '0.01', min: '0.01', placeholder: '1500', value: isEdit ? String(existingBudget.limit) : '', required: true });
    var errorBox = el('div', { className: 'field-error' });

    var form = el('form', { className: 'form-stack', noValidate: true }, [
      el('div', { className: 'field' }, [el('label', { text: 'Category' }), catSelect]),
      el('div', { className: 'field' }, [el('label', { text: 'Month' }), monthInput]),
      el('div', { className: 'field' }, [el('label', { text: 'Monthly Limit' }), limitInput]),
      errorBox,
      el('div', { className: 'modal-actions' }, [
        el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: UI.closeModal }),
        el('button', { type: 'submit', className: 'btn btn-primary', text: isEdit ? 'Update Budget' : 'Save Budget' })
      ])
    ]);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var payload = {
        id: isEdit ? existingBudget.id : Storage.generateId('bgt'),
        category: catSelect.value,
        month: monthInput.value,
        limit: Number(limitInput.value)
      };
      var err = Storage.validateBudget(payload);
      if (err) {
        errorBox.textContent = err;
        return;
      }
      withPersist(function () {
        if (isEdit) {
          var collisionIdx = ctx.state.budgets.findIndex(function (b) {
            return b.id !== payload.id && b.month === payload.month && b.category === payload.category;
          });
          if (collisionIdx !== -1) {
            ctx.state.budgets[collisionIdx] = Object.assign({}, ctx.state.budgets[collisionIdx], { limit: payload.limit });
            ctx.state.budgets = ctx.state.budgets.filter(function (b) { return b.id !== payload.id; });
          } else {
            ctx.state.budgets = ctx.state.budgets.map(function (b) { return b.id === payload.id ? payload : b; });
          }
        } else {
          var existingIdx = ctx.state.budgets.findIndex(function (b) {
            return b.month === payload.month && b.category === payload.category;
          });
          if (existingIdx !== -1) {
            ctx.state.budgets[existingIdx].limit = payload.limit;
          } else {
            ctx.state.budgets.push(payload);
          }
        }
      }, function () {
        UI.closeModal();
        renderCurrentView();
        UI.showToast('Monthly budget saved.');
      });
    });

    UI.openModal(isEdit ? 'Edit Monthly Budget' : 'Set Monthly Budget', form);
  }

  function deleteBudget(budget) {
    UI.confirmDialog(
      'Delete Budget',
      'Remove the ' + budget.category + ' budget for ' + budget.month + '?',
      'Delete',
      function () {
        withPersist(function () {
          ctx.state.budgets = ctx.state.budgets.filter(function (b) { return b.id !== budget.id; });
        }, function () {
          renderCurrentView();
          UI.showToast('Budget deleted.');
        });
      },
      true
    );
  }

  // --- Backup, Sample Data & Reset ---
  function exportBackup() {
    var blob = new Blob([JSON.stringify(ctx.state, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'moneywise-backup-' + Calc.getTodayISO() + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    UI.showToast('JSON backup downloaded.');
  }

  function applyImport(state) {
    var snapshot = snapshotState();
    ctx.state = state;
    syncMilestones();
    var ok = persist();
    if (!ok) {
      restoreState(snapshot);
      return;
    }
    applyTheme(ctx.state.preferences.theme);
    renderCurrentView();
    UI.showToast('Backup restored successfully.');
  }

  function handleImportFile(file) {
    var reader = new FileReader();
    var el = UI.el;
    reader.onload = function () {
      var check = Storage.validateBackupPayload(reader.result);
      if (!check.valid) {
        UI.showToast(check.error);
        return;
      }
      var s = check.summary;
      var d = check.diagnostics || {};
      var skippedTotal = (d.transactions ? d.transactions.skipped : 0) +
                         (d.savingsGoals ? d.savingsGoals.skipped : 0) +
                         (d.savingsContributions ? d.savingsContributions.skipped : 0) +
                         (d.budgets ? d.budgets.skipped : 0) +
                         (d.milestones ? d.milestones.skipped : 0) +
                         (d.challenges ? d.challenges.skipped : 0);

      var reasons = [];
      if (d.transactions && d.transactions.reasons.length) {
        d.transactions.reasons.forEach(function (r) { reasons.push('Transaction #' + (r.index + 1) + ': ' + r.reason); });
      }
      if (d.savingsGoals && d.savingsGoals.reasons.length) {
        d.savingsGoals.reasons.forEach(function (r) { reasons.push('Goal #' + (r.index + 1) + ': ' + r.reason); });
      }
      if (d.savingsContributions && d.savingsContributions.reasons.length) {
        d.savingsContributions.reasons.forEach(function (r) { reasons.push('Contribution #' + (r.index + 1) + ': ' + r.reason); });
      }
      if (d.budgets && d.budgets.reasons.length) {
        d.budgets.reasons.forEach(function (r) { reasons.push('Budget #' + (r.index + 1) + ': ' + r.reason); });
      }
      if (d.milestones && d.milestones.reasons.length) {
        d.milestones.reasons.forEach(function (r) { reasons.push('Milestone #' + (r.index + 1) + ': ' + r.reason); });
      }
      if (d.challenges && d.challenges.reasons.length) {
        d.challenges.reasons.forEach(function (r) { reasons.push('Challenge #' + (r.index + 1) + ': ' + r.reason); });
      }

      var body = el('div', { className: 'form-stack' }, [
        el('p', { text: 'Valid backup found: ' + s.transactions + ' transactions, ' + s.goals + ' goals, ' + s.contributions + ' contributions, ' + s.budgets + ' budgets, ' + s.milestones + ' milestones, ' + s.challenges + ' challenges.' }),
        el('p', { text: 'Restoring will replace ALL of your current MoneyWise data (transactions, goals, contributions, budgets, milestones, and preferences). This cannot be undone.' }),
        skippedTotal > 0 ? el('p', { text: 'Warning: ' + skippedTotal + ' record(s) are invalid or incomplete and will be skipped during restore.' }) : null,
        reasons.length ? el('p', { text: 'Skipped records: ' + reasons.join('; ') }) : null,
        el('p', { text: 'Replace your current data with this backup?' }),
        el('div', { className: 'modal-actions' }, [
          el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: UI.closeModal }),
          el('button', { type: 'button', className: 'btn btn-primary', text: 'Replace & Restore', onClick: function () { UI.closeModal(); applyImport(check.state); } })
        ])
      ]);
      UI.openModal('Restore Backup', body);
    };
    reader.readAsText(file);
  }

  function loadSampleData() {
    var snapshot = snapshotState();
    var sample = Storage.createSampleData(Calc.getTodayISO());
    sample.preferences.theme = ctx.state.preferences.theme;
    sample.preferences.currency = ctx.state.preferences.currency;
    ctx.state = sample;
    syncMilestones();
    var ok = persist();
    if (!ok) {
      restoreState(snapshot);
      return;
    }
    renderCurrentView();
    UI.showToast('Sample data loaded.');
  }

  function removeSampleData() {
    UI.confirmDialog(
      'Remove Sample Data',
      'This will clear all sample entries so you can start with a clean slate.',
      'Remove Sample Data',
      function () {
        var snapshot = snapshotState();
        var fresh = Storage.createEmptyState();
        fresh.preferences.theme = ctx.state.preferences.theme;
        fresh.preferences.currency = ctx.state.preferences.currency;
        ctx.state = fresh;
        var ok = persist();
        if (!ok) {
          restoreState(snapshot);
          return;
        }
        renderCurrentView();
        UI.showToast('Sample data removed.');
      },
      true
    );
  }

  function clearAllData() {
    UI.confirmDialog(
      'Clear All Application Data',
      'This permanently deletes all transactions, savings goals, contributions, and budgets from this browser. Consider exporting a JSON backup first.',
      'Clear Everything',
      function () {
        var snapshot = snapshotState();
        var fresh = Storage.createEmptyState();
        fresh.preferences.theme = ctx.state.preferences.theme;
        fresh.preferences.currency = ctx.state.preferences.currency;
        ctx.state = fresh;
        var ok = persist();
        if (!ok) {
          restoreState(snapshot);
          return;
        }
        renderCurrentView();
        UI.showToast('All local data cleared.');
      },
      true
    );
  }

  async function sendAiMessage(rawText) {
    var text = (rawText || '').trim();
    if (!text) {
      ctx.aiState.error = 'Please type a question before sending.';
      renderCurrentView();
      return;
    }
    ctx.aiState.error = null;
    ctx.aiState.notice = null;
    ctx.aiState.draft = '';
    ctx.aiState.messages.push({ role: 'user', text: text });
    ctx.aiState.isLoading = true;
    renderCurrentView();

    var history = ctx.aiState.consentGranted
      ? ctx.aiState.messages
        .slice(1, -1)
        .slice(-6)
        .map(function (m) { return { role: m.role === 'user' ? 'user' : 'model', text: m.text }; })
      : [];

    var res = await AI.askAssistant({
      question: text,
      state: ctx.state,
      calc: Calc,
      insights: Insights,
      consentGranted: ctx.aiState.consentGranted,
      history: history
    });

    ctx.aiState.isLoading = false;
    if (!res.ok) {
      ctx.aiState.error = res.error || 'Could not generate a response.';
    } else {
      ctx.aiState.messages.push({ role: 'assistant', provider: res.provider, text: res.reply });
      if (res.notice) ctx.aiState.notice = res.notice;
    }
    renderCurrentView();
  }

  function resetAiChat() {
    ctx.aiState.messages = createWelcomeMessages();
    ctx.aiState.error = null;
    ctx.aiState.notice = null;
    ctx.aiState.draft = '';
    renderCurrentView();
  }

  ctx.actions = {
    navigate: navigate,
    renderCurrentView: renderCurrentView,
    setTheme: setTheme,
    setCurrency: setCurrency,
    openTxModal: openTxModal,
    deleteTransaction: deleteTransaction,
    openGoalModal: openGoalModal,
    deleteGoal: deleteGoal,
    restoreGoal: restoreGoal,
    openContributionModal: openContributionModal,
    openContributionsHistoryModal: openContributionsHistoryModal,
    acknowledgeMilestones: acknowledgeMilestones,
    acceptChallenge: acceptChallenge,
    completeChallenge: completeChallenge,
    dismissChallenge: dismissChallenge,
    openChallengeTargetModal: openChallengeTargetModal,
    openBudgetModal: openBudgetModal,
    deleteBudget: deleteBudget,
    exportBackup: exportBackup,
    handleImportFile: handleImportFile,
    applyImport: applyImport,
    loadSampleData: loadSampleData,
    removeSampleData: removeSampleData,
    clearAllData: clearAllData,
    sendAiMessage: sendAiMessage,
    resetAiChat: resetAiChat
  };

  // --- Wire Global Events ---
  document.querySelectorAll('[data-view]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      navigate(btn.getAttribute('data-view'));
    });
  });

  document.getElementById('sidebar-theme-btn').addEventListener('click', function () {
    setTheme(ctx.state.preferences.theme === 'dark' ? 'light' : 'dark');
  });

  document.getElementById('mobile-theme-btn').addEventListener('click', function () {
    setTheme(ctx.state.preferences.theme === 'dark' ? 'light' : 'dark');
  });

  document.getElementById('mobile-quick-add-btn').addEventListener('click', function () {
    openTxModal(null);
  });

  document.getElementById('modal-close-btn').addEventListener('click', UI.closeModal);
  document.getElementById('modal-backdrop').addEventListener('click', function (e) {
    if (e.target.id === 'modal-backdrop') UI.closeModal();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') UI.closeModal();
  });

  applyTheme(ctx.state.preferences.theme);
  renderCurrentView();
  if (loaded.error) {
    UI.showToast(loaded.error);
  } else if (loaded.diagnostics) {
    var totalSkipped = Object.keys(loaded.diagnostics).reduce(function (sum, key) {
      return sum + (loaded.diagnostics[key].skipped || 0);
    }, 0);
    if (totalSkipped > 0) {
      UI.showToast('Loaded local data: ' + totalSkipped + ' invalid record(s) were skipped.');
    }
  }
})();
