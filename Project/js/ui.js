/**
 * MoneyWise UI Renderer
 * Uses safe DOM construction (textContent) for all user-provided strings to prevent XSS.
 */
(function (global) {
  'use strict';

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var val = attrs[k];
        if (k === 'className') node.className = val;
        else if (k === 'text') node.textContent = val;
        else if (k === 'style' && val !== undefined && val !== null && val !== false) {
          node.style.cssText = String(val);
        }
        else if (k.indexOf('on') === 0 && typeof val === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), val);
        } else if (val !== undefined && val !== null && val !== false) {
          node.setAttribute(k, val === true ? '' : String(val));
        }
      });
    }
    if (children !== undefined && children !== null) {
      var list = Array.isArray(children) ? children : [children];
      list.forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        if (typeof c === 'string' || typeof c === 'number') {
          var s = String(c);
          node.appendChild(document.createTextNode(s));
          if (node.children.length === 1) node.textContent = s;
        } else {
          node.appendChild(c);
        }
      });
    }
    return node;
  }

  function icon(name) {
    return el('i', { 'data-lucide': name, 'aria-hidden': 'true' });
  }

  function badge(text, variant) {
    return el('span', { className: 'badge badge-' + (variant || 'neutral'), text: text });
  }

  function emptyState(iconName, title, message, actionBtn) {
    return el('div', { className: 'empty-state' }, [
      el('div', { className: 'empty-state-icon' }, icon(iconName)),
      el('h3', { text: title }),
      el('p', { text: message }),
      actionBtn || null
    ]);
  }

  function showToast(message) {
    var container = document.getElementById('toast-container');
    if (!container) return;
    var toast = el('div', { className: 'toast', text: message });
    container.appendChild(toast);
    setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 3200);
  }

  function openModal(title, bodyNode) {
    var backdrop = document.getElementById('modal-backdrop');
    var titleEl = document.getElementById('modal-title');
    var bodyEl = document.getElementById('modal-body');
    titleEl.textContent = title;
    while (bodyEl.children[0]) bodyEl.removeChild(bodyEl.children[0]);
    bodyEl.appendChild(bodyNode);
    backdrop.classList.add('open');
    if (global.lucide) global.lucide.createIcons();
  }

  function closeModal() {
    var backdrop = document.getElementById('modal-backdrop');
    backdrop.classList.remove('open');
  }

  function confirmDialog(title, message, confirmLabel, onConfirm, isDanger) {
    var box = el('div', { className: 'form-stack' }, [
      el('p', { text: message, style: 'margin:0;color:var(--text-secondary);' }),
      el('div', { className: 'modal-actions' }, [
        el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: closeModal }),
        el('button', {
          type: 'button',
          className: 'btn ' + (isDanger ? 'btn-danger' : 'btn-primary'),
          text: confirmLabel || 'Confirm',
          onClick: function () {
            closeModal();
            onConfirm();
          }
        })
      ])
    ]);
    openModal(title, box);
  }

  function renderSampleBanner(ctx) {
    if (!ctx.state.preferences.isSampleData) return null;
    return el('div', { className: 'sample-banner' }, [
      el('span', { text: 'Sample student data is currently loaded so you can explore MoneyWise.' }),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        text: 'Remove sample data',
        onClick: ctx.actions.removeSampleData
      })
    ]);
  }

  function renderAlertItem(alert) {
    var iconName = alert.type === 'danger' ? 'alert-circle'
      : alert.type === 'warning' ? 'alert-triangle'
      : alert.type === 'success' ? 'check-circle-2'
      : 'info';
    var kindLabel = alert.kind === 'recommendation' ? 'Recommendation' : 'Observation';
    return el('div', { className: 'alert-item ' + alert.type }, [
      el('span', { className: 'alert-icon' }, icon(iconName)),
      el('div', { className: 'alert-body' }, [
        el('div', { style: 'display:flex;align-items:center;gap:6px;margin-bottom:3px;flex-wrap:wrap;' }, [
          badge(alert.category, alert.type === 'danger' ? 'danger' : alert.type === 'warning' ? 'warning' : alert.type === 'success' ? 'success' : 'info'),
          alert.kind ? badge(kindLabel, 'neutral') : null
        ]),
        el('h4', { text: alert.title }),
        el('p', { text: alert.message })
      ])
    ]);
  }

  function renderDashboard(ctx) {
    var calc = ctx.calc;
    var state = ctx.state;
    var currency = state.preferences.currency;
    var summary = calc.computeSummary(state);
    var insights = ctx.insights.generateInsights(state, calc);
    var currentMonth = calc.getTodayISO().slice(0, 7);
    var catSpend = calc.computeCategorySpending(state.transactions, { month: currentMonth });
    var catScope = 'This month';
    if (catSpend.total === 0) {
      catSpend = calc.computeCategorySpending(state.transactions, {});
      catScope = catSpend.total > 0 ? 'All time' : 'This month';
    }

    var container = el('div');

    container.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'Dashboard' }),
        el('p', { className: 'page-subtitle', text: 'Your money. Your goals. Your control.' })
      ]),
      el('div', { className: 'header-actions' }, [
        el('button', { type: 'button', className: 'btn btn-secondary', onClick: function () { ctx.actions.openGoalModal(null); } }, [icon('target'), 'New Goal']),
        el('button', { type: 'button', className: 'btn btn-primary', onClick: function () { ctx.actions.openTxModal(null); } }, [icon('plus'), 'Add Transaction'])
      ])
    ]));

    var banner = renderSampleBanner(ctx);
    if (banner) container.appendChild(banner);

    // First-time empty experience
    if (state.transactions.length === 0 && (state.savingsGoals || []).filter(function (g) { return !g.archived; }).length === 0) {
      container.appendChild(el('div', { className: 'card' }, [
        emptyState(
          'sparkles',
          'Welcome to MoneyWise',
          'Start by recording your pocket money or first expense, or load clearly labelled sample data to explore charts and insights.',
          el('div', { style: 'display:flex;gap:10px;justify-content:center;flex-wrap:wrap;' }, [
            el('button', { type: 'button', className: 'btn btn-primary', onClick: function () { ctx.actions.openTxModal(null); } }, [icon('plus'), 'Add First Transaction']),
            el('button', { type: 'button', className: 'btn btn-secondary', onClick: ctx.actions.loadSampleData }, [icon('database'), 'Load Sample Data'])
          ])
        )
      ]));
      return { node: container, afterMount: null };
    }

    // KPI Grid
    var kpiGrid = el('div', { className: 'kpi-grid' }, [
      el('div', { className: 'kpi-card' }, [
        el('div', { className: 'kpi-label' }, ['Total Money Received · All time', icon('arrow-down-left')]),
        el('div', { className: 'kpi-value kpi-positive', text: calc.formatCurrency(summary.totalIncome, currency) }),
        el('div', { className: 'kpi-meta', text: state.transactions.filter(function (t) { return t.type === 'in'; }).length + ' income entries' })
      ]),
      el('div', { className: 'kpi-card' }, [
        el('div', { className: 'kpi-label' }, ['Total Money Spent · All time', icon('arrow-up-right')]),
        el('div', { className: 'kpi-value kpi-negative', text: calc.formatCurrency(summary.totalExpenses, currency) }),
        el('div', { className: 'kpi-meta', text: state.transactions.filter(function (t) { return t.type === 'out'; }).length + ' expense entries' })
      ]),
      el('div', { className: 'kpi-card' }, [
        el('div', { className: 'kpi-label' }, ['Current Cash Balance · All time', icon('wallet')]),
        el('div', { className: 'kpi-value', text: calc.formatCurrency(summary.cashBalance, currency) }),
        el('div', { className: 'kpi-meta', text: 'Unallocated: ' + calc.formatCurrency(summary.unallocatedBalance, currency) })
      ]),
      el('div', { className: 'kpi-card' }, [
        el('div', { className: 'kpi-label' }, ['Allocated to Savings · All time', icon('piggy-bank')]),
        el('div', { className: 'kpi-value', text: calc.formatCurrency(summary.allocatedSavings, currency) }),
        el('div', { className: 'kpi-meta', text: (function () { var n = (state.savingsGoals || []).filter(function (g) { return !g.archived; }).length; return n + ' active goal' + (n === 1 ? '' : 's'); })() })
      ])
    ]);
    container.appendChild(kpiGrid);

    // Main Dashboard Grid: Recent Transactions + Category Spending Chart
    var recentTxs = calc.filterTransactions(state.transactions, {}).slice(0, 5);
    var recentCard = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [
        el('div', null, [
          el('h2', { className: 'card-title', text: 'Recent Transactions' }),
          el('p', { className: 'card-subtitle', text: 'Newest entries across Money In and Money Out' })
        ]),
        el('button', { type: 'button', className: 'btn btn-ghost btn-sm', text: 'View all', onClick: function () { ctx.actions.navigate('transactions'); } })
      ])
    ]);

    if (recentTxs.length === 0) {
      recentCard.appendChild(emptyState('receipt', 'No transactions yet', 'Record your first income or expense to see your history here.'));
    } else {
      var list = el('div', { style: 'display:flex;flex-direction:column;gap:10px;' });
      recentTxs.forEach(function (tx) {
        list.appendChild(el('div', {
          style: 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius-md);'
        }, [
          el('div', { style: 'min-width:0;' }, [
            el('div', { style: 'font-weight:600;font-size:0.9rem;', text: tx.category }),
            el('div', { style: 'font-size:0.78rem;color:var(--text-muted);', text: tx.date + (tx.note ? ' · ' + tx.note : '') })
          ]),
          el('span', {
            className: 'amount-cell ' + (tx.type === 'in' ? 'amount-in' : 'amount-out'),
            text: (tx.type === 'in' ? '+' : '-') + calc.formatCurrency(tx.amount, currency)
          })
        ]));
      });
      recentCard.appendChild(list);
    }

    var spendCard = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [
        el('div', null, [
          el('h2', { className: 'card-title', text: 'Spending by Category — ' + catScope }),
          el('p', { className: 'card-subtitle', text: catSpend.total > 0 ? 'Total: ' + calc.formatCurrency(catSpend.total, currency) : 'No expenses recorded' })
        ])
      ]),
      catSpend.items.length > 0
        ? el('div', { className: 'chart-box-sm' }, el('canvas', { id: 'dash-category-chart' }))
        : emptyState('pie-chart', 'No expense data', 'Add an expense to see your spending breakdown.')
    ]);

    container.appendChild(el('div', { className: 'dashboard-grid' }, [recentCard, spendCard]));

    // Second Row: Savings Goals + Financial Alerts
    var goalsCard = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [
        el('div', null, [
          el('h2', { className: 'card-title', text: 'Savings Goal Progress' }),
          el('p', { className: 'card-subtitle', text: 'Progress from your actual contributions' })
        ]),
        el('button', { type: 'button', className: 'btn btn-ghost btn-sm', text: 'Manage', onClick: function () { ctx.actions.navigate('goals'); } })
      ])
    ]);

    var activeDashGoals = (state.savingsGoals || []).filter(function (g) { return !g.archived; });

    if (activeDashGoals.length === 0) {
      goalsCard.appendChild(emptyState('target', 'No savings goals yet', 'Set a target for something you want to save towards.'));
    } else {
      var gList = el('div', { style: 'display:flex;flex-direction:column;gap:14px;' });
      activeDashGoals.slice(0, 4).forEach(function (goal) {
        var m = calc.computeGoalMetrics(goal, state.savingsContributions);
        gList.appendChild(el('div', { style: 'display:flex;flex-direction:column;gap:6px;' }, [
          el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;' }, [
            el('strong', { style: 'font-size:0.9rem;', text: goal.name }),
            el('span', { style: 'font-size:0.82rem;color:var(--text-secondary);', text: calc.formatCurrency(m.accumulated, currency) + ' / ' + calc.formatCurrency(m.targetAmount, currency) + ' (' + m.percentage + '%)' })
          ]),
          el('div', { className: 'progress-track' }, el('div', {
            className: 'progress-fill ' + (m.status === 'overdue' ? 'danger' : m.status === 'at_risk' ? 'warning' : ''),
            style: 'width:' + m.percentage + '%'
          }))
        ]));
      });
      goalsCard.appendChild(gList);
    }

    var alertsCard = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [
        el('div', null, [
          el('h2', { className: 'card-title', text: 'Financial Alerts' }),
          el('p', { className: 'card-subtitle', text: 'Rules-based insights from your data' })
        ]),
        el('button', { type: 'button', className: 'btn btn-ghost btn-sm', text: 'All insights', onClick: function () { ctx.actions.navigate('insights'); } })
      ])
    ]);

    if (insights.length === 0) {
      alertsCard.appendChild(emptyState('sparkles', 'No alerts yet', 'Add more transactions or a savings goal to unlock personalised alerts.'));
    } else {
      var aList = el('div', { className: 'alert-list' });
      insights.slice(0, 3).forEach(function (a) { aList.appendChild(renderAlertItem(a)); });
      alertsCard.appendChild(aList);
    }

    container.appendChild(el('div', { className: 'two-col-grid' }, [goalsCard, alertsCard]));

    return {
      node: container,
      afterMount: function () {
        if (catSpend.items.length > 0) {
          ctx.charts.renderCategoryDoughnut('dash-category-chart', catSpend.items, currency, calc.formatCurrency);
        }
      }
    };
  }

  function renderTransactions(ctx) {
    var calc = ctx.calc;
    var state = ctx.state;
    var currency = state.preferences.currency;
    var filters = ctx.txFilters;
    var filtered = calc.filterTransactions(state.transactions, filters);
    var allCats = ctx.storage.INCOME_CATEGORIES.concat(ctx.storage.EXPENSE_CATEGORIES);

    var container = el('div');
    container.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'Transactions' }),
        el('p', { className: 'page-subtitle', text: 'Track every rupee coming in and going out' })
      ]),
      el('div', { className: 'header-actions' }, [
        el('button', { type: 'button', className: 'btn btn-primary', onClick: function () { ctx.actions.openTxModal(null); } }, [icon('plus'), 'Add Transaction'])
      ])
    ]));

    // Filter Bar
    var filterCard = el('div', { className: 'card', style: 'margin-bottom:20px;' });
    var searchInput = el('input', {
      type: 'search',
      className: 'input',
      placeholder: 'Search note, category, amount...',
      value: filters.search || '',
      onInput: function (e) {
        filters.search = e.target.value;
        var selectionStart = e.target.selectionStart;
        var selectionEnd = e.target.selectionEnd;
        ctx.actions.renderCurrentView();
        var nextInput = document.querySelector('#app-main input[type="search"]');
        if (nextInput) {
          nextInput.focus();
          try {
            nextInput.setSelectionRange(selectionStart, selectionEnd);
          } catch (err) {
            // setSelectionRange may not be supported in all contexts; focus is restored regardless.
          }
        }
      }
    });

    var typeSelect = el('select', {
      className: 'select',
      onChange: function (e) {
        filters.type = e.target.value;
        ctx.actions.renderCurrentView();
      }
    }, [
      el('option', { value: 'all', text: 'All Types', selected: filters.type === 'all' }),
      el('option', { value: 'in', text: 'Money In', selected: filters.type === 'in' }),
      el('option', { value: 'out', text: 'Money Out', selected: filters.type === 'out' })
    ]);

    var catSelect = el('select', {
      className: 'select',
      onChange: function (e) {
        filters.category = e.target.value;
        ctx.actions.renderCurrentView();
      }
    }, [el('option', { value: 'all', text: 'All Categories', selected: filters.category === 'all' })].concat(
      allCats.map(function (c) {
        return el('option', { value: c, text: c, selected: filters.category === c });
      })
    ));

    var startInput = el('input', {
      type: 'date',
      className: 'input',
      value: filters.startDate || '',
      onChange: function (e) {
        filters.startDate = e.target.value;
        ctx.actions.renderCurrentView();
      }
    });

    var endInput = el('input', {
      type: 'date',
      className: 'input',
      value: filters.endDate || '',
      onChange: function (e) {
        filters.endDate = e.target.value;
        ctx.actions.renderCurrentView();
      }
    });

    filterCard.appendChild(el('div', { className: 'filter-bar' }, [
      el('div', { className: 'field' }, [el('label', { text: 'Search' }), searchInput]),
      el('div', { className: 'field' }, [el('label', { text: 'Type' }), typeSelect]),
      el('div', { className: 'field' }, [el('label', { text: 'Category' }), catSelect]),
      el('div', { className: 'field' }, [el('label', { text: 'From' }), startInput]),
      el('div', { className: 'field' }, [el('label', { text: 'To' }), endInput]),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary',
        text: 'Reset',
        onClick: function () {
          ctx.txFilters = { search: '', type: 'all', category: 'all', startDate: '', endDate: '' };
          ctx.actions.renderCurrentView();
        }
      })
    ]));
    container.appendChild(filterCard);

    var listCard = el('div', { className: 'card' });
    listCard.appendChild(el('div', { className: 'card-header' }, [
      el('div', null, [
        el('h2', { className: 'card-title', text: 'Transaction History' }),
        el('p', { className: 'card-subtitle', text: filtered.length + ' matching transaction' + (filtered.length === 1 ? '' : 's') + ' (newest first)' })
      ])
    ]));

    if (filtered.length === 0) {
      listCard.appendChild(emptyState(
        'arrow-left-right',
        state.transactions.length === 0 ? 'No transactions recorded yet' : 'No matching transactions',
        state.transactions.length === 0 ? 'Add your first pocket money or expense entry.' : 'Try clearing or adjusting your search and date filters.'
      ));
    } else {
      // Desktop Table
      var tbody = el('tbody');
      filtered.forEach(function (tx) {
        tbody.appendChild(el('tr', null, [
          el('td', { text: tx.date }),
          el('td', null, badge(tx.type === 'in' ? 'Money In' : 'Money Out', tx.type === 'in' ? 'success' : 'danger')),
          el('td', { text: tx.category }),
          el('td', { text: tx.note || '—', style: 'color:var(--text-secondary);max-width:260px;' }),
          el('td', {
            className: 'amount-cell ' + (tx.type === 'in' ? 'amount-in' : 'amount-out'),
            text: (tx.type === 'in' ? '+' : '-') + calc.formatCurrency(tx.amount, currency)
          }),
          el('td', { style: 'text-align:right;white-space:nowrap;' }, [
            el('button', { type: 'button', className: 'btn btn-ghost btn-sm', 'aria-label': 'Edit transaction', onClick: function () { ctx.actions.openTxModal(tx); } }, [icon('pencil')]),
            el('button', { type: 'button', className: 'btn btn-ghost btn-sm', 'aria-label': 'Delete transaction', onClick: function () { ctx.actions.deleteTransaction(tx); } }, [icon('trash-2')])
          ])
        ]));
      });

      listCard.appendChild(el('div', { className: 'table-wrap desktop-tx-table' }, [
        el('table', { className: 'data-table' }, [
          el('thead', null, el('tr', null, [
            el('th', { text: 'Date' }),
            el('th', { text: 'Type' }),
            el('th', { text: 'Category' }),
            el('th', { text: 'Note' }),
            el('th', { text: 'Amount' }),
            el('th', { text: 'Actions', style: 'text-align:right;' })
          ])),
          tbody
        ])
      ]));

      // Mobile Card List
      var mobileList = el('div', { className: 'mobile-tx-list' });
      filtered.forEach(function (tx) {
        mobileList.appendChild(el('div', { className: 'mobile-tx-card' }, [
          el('div', { className: 'mobile-tx-top' }, [
            el('div', null, [
              el('strong', { text: tx.category }),
              el('div', { style: 'font-size:0.8rem;color:var(--text-muted);margin-top:2px;', text: tx.note || 'No note' })
            ]),
            el('span', {
              className: 'amount-cell ' + (tx.type === 'in' ? 'amount-in' : 'amount-out'),
              text: (tx.type === 'in' ? '+' : '-') + calc.formatCurrency(tx.amount, currency)
            })
          ]),
          el('div', { className: 'mobile-tx-bottom' }, [
            el('span', { text: tx.date + ' · ' + (tx.type === 'in' ? 'Money In' : 'Money Out') }),
            el('div', { style: 'display:flex;gap:4px;' }, [
              el('button', { type: 'button', className: 'btn btn-ghost btn-sm', text: 'Edit', onClick: function () { ctx.actions.openTxModal(tx); } }),
              el('button', { type: 'button', className: 'btn btn-ghost btn-sm', text: 'Delete', onClick: function () { ctx.actions.deleteTransaction(tx); } })
            ])
          ])
        ]));
      });
      listCard.appendChild(mobileList);
    }

    container.appendChild(listCard);
    return { node: container, afterMount: null };
  }

  function renderActivityHistory(ctx) {
    var calc = ctx.calc;
    var state = ctx.state;
    var currency = state.preferences.currency;
    var filters = ctx.activityFilters || { search: '', type: 'all' };
    var records = calc.buildActivityHistory(state);

    var filtered = records
      .slice()
      .filter(function (r) {
        if (filters.type && filters.type !== 'all' && r.recordType !== filters.type) return false;
        if (filters.search) {
          var search = filters.search.trim().toLowerCase();
          var hay = [
            r.description || '',
            r.goalName || '',
            r.date || '',
            String(r.amount || 0),
            r.activityType || '',
            r.recordType || ''
          ].join(' ').toLowerCase();
          if (hay.indexOf(search) === -1) return false;
        }
        return true;
      });

    var container = el('div');
    container.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'Activity History' }),
        el('p', { className: 'page-subtitle', text: 'Income, expenses, and savings contributions in one unified feed' })
      ]),
      el('div', { className: 'header-actions' }, [])
    ]));

    // Filter bar
    var filterCard = el('div', { className: 'card', style: 'margin-bottom:20px;' });
    var searchInput = el('input', {
      type: 'search',
      className: 'input',
      placeholder: 'Search description, amount, date, goal...',
      value: filters.search || '',
      onInput: function (e) {
        filters.search = e.target.value;
        var selectionStart = e.target.selectionStart;
        var selectionEnd = e.target.selectionEnd;
        ctx.actions.renderCurrentView();
        var nextInput = document.querySelector('#app-main input[type="search"]');
        if (nextInput) {
          nextInput.focus();
          try {
            nextInput.setSelectionRange(selectionStart, selectionEnd);
          } catch (err) {
            // setSelectionRange may not be supported in all contexts; focus is restored regardless.
          }
        }
      }
    });

    var typeSelect = el('select', {
      className: 'select',
      onChange: function (e) {
        filters.type = e.target.value;
        ctx.actions.renderCurrentView();
      }
    }, [
      el('option', { value: 'all', text: 'All Activity', selected: filters.type === 'all' }),
      el('option', { value: 'income', text: 'Income', selected: filters.type === 'income' }),
      el('option', { value: 'expense', text: 'Expense', selected: filters.type === 'expense' }),
      el('option', { value: 'savings_contribution', text: 'Savings Contribution', selected: filters.type === 'savings_contribution' })
    ]);

    filterCard.appendChild(el('div', { className: 'filter-bar' }, [
      el('div', { className: 'field' }, [el('label', { text: 'Search' }), searchInput]),
      el('div', { className: 'field' }, [el('label', { text: 'Type' }), typeSelect]),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary',
        text: 'Reset',
        onClick: function () {
          ctx.activityFilters = { search: '', type: 'all' };
          ctx.actions.renderCurrentView();
        }
      })
    ]));
    container.appendChild(filterCard);

    var listCard = el('div', { className: 'card' });
    listCard.appendChild(el('div', { className: 'card-header' }, [
      el('div', null, [
        el('h2', { className: 'card-title', text: 'Unified Activity Feed' }),
        el('p', { className: 'card-subtitle', text: filtered.length + ' matching activity' + (filtered.length === 1 ? '' : 's') + ' (newest first)' })
      ])
    ]));

    var typeVariant = { income: 'success', expense: 'danger', savings_contribution: 'info' };

    if (filtered.length === 0) {
      listCard.appendChild(emptyState(
        'activity',
        state.transactions.length === 0 && state.savingsContributions.length === 0 ? 'No activity recorded yet' : 'No matching activity',
        state.transactions.length === 0 && state.savingsContributions.length === 0 ? 'Record your first income, expense, or savings contribution.' : 'Try clearing or adjusting your search and type filters.'
      ));
    } else {
      // Desktop Table
      var tbody = el('tbody');
      filtered.forEach(function (r) {
        var goalCell = r.goalName ? el('td', { text: r.goalName }) : el('td', { text: '—', style: 'color:var(--text-secondary);' });
        tbody.appendChild(el('tr', null, [
          el('td', { text: r.date }),
          el('td', null, badge(r.activityType, typeVariant[r.recordType] || 'neutral')),
          el('td', { text: r.description || '—', style: 'color:var(--text-secondary);max-width:300px;' }),
          el('td', {
            className: 'amount-cell ' + (r.recordType === 'expense' ? 'amount-out' : 'amount-in'),
            text: (r.recordType === 'expense' ? '-' : '+') + calc.formatCurrency(r.amount, currency)
          }),
          goalCell,
          el('td', { style: 'text-align:right;white-space:nowrap;' }, [
            el('span', { className: 'badge badge-neutral', text: r.recordType === 'savings_contribution' ? 'Savings' : (r.recordType === 'income' ? 'Money In' : 'Money Out') })
          ])
        ]));
      });

      listCard.appendChild(el('div', { className: 'table-wrap desktop-activity-table' }, [
        el('table', { className: 'data-table' }, [
          el('thead', null, el('tr', null, [
            el('th', { text: 'Date' }),
            el('th', { text: 'Activity Type' }),
            el('th', { text: 'Description' }),
            el('th', { text: 'Amount' }),
            el('th', { text: 'Savings Goal' }),
            el('th', { text: 'Source', style: 'text-align:right;' })
          ])),
          tbody
        ])
      ]));

      // Mobile Card List
      var mobileList = el('div', { className: 'mobile-activity-list' });
      filtered.forEach(function (r) {
        mobileList.appendChild(el('div', { className: 'mobile-activity-card' }, [
          el('div', { className: 'mobile-activity-top' }, [
            el('div', null, [
              el('strong', { text: r.activityType }),
              el('div', { style: 'font-size:0.78rem;color:var(--text-muted);margin-top:2px;', text: r.description || '—' })
            ]),
            el('span', {
              className: 'amount-cell ' + (r.recordType === 'expense' ? 'amount-out' : 'amount-in'),
              text: (r.recordType === 'expense' ? '-' : '+') + calc.formatCurrency(r.amount, currency)
            })
          ]),
          el('div', { className: 'mobile-activity-bottom' }, [
            el('span', { text: r.date + ' · ' + (r.goalName ? 'Goal: ' + r.goalName : r.recordType === 'savings_contribution' ? 'Savings Contribution' : (r.recordType === 'income' ? 'Money In' : 'Money Out')) }),
            el('span', { className: 'badge badge-neutral', text: r.source })
          ])
        ]));
      });
      listCard.appendChild(mobileList);
    }

    container.appendChild(listCard);
    return { node: container, afterMount: null };
  }

  function renderGoals(ctx) {
    var calc = ctx.calc;
    var state = ctx.state;
    var currency = state.preferences.currency;
    var summary = calc.computeSummary(state);

    var container = el('div');
    container.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'Savings Goals' }),
        el('p', { className: 'page-subtitle', text: 'Allocate cash towards meaningful targets without double-counting' })
      ]),
      el('div', { className: 'header-actions' }, [
        el('button', { type: 'button', className: 'btn btn-primary', onClick: function () { ctx.actions.openGoalModal(null); } }, [icon('plus'), 'New Savings Goal'])
      ])
    ]));

    // Accounting Balance Strip
    container.appendChild(el('div', { className: 'kpi-grid kpi-grid-3' }, [
      el('div', { className: 'kpi-card' }, [
        el('div', { className: 'kpi-label', text: 'Cash Balance' }),
        el('div', { className: 'kpi-value', text: calc.formatCurrency(summary.cashBalance, currency) }),
        el('div', { className: 'kpi-meta', text: 'Money In − Money Out' })
      ]),
      el('div', { className: 'kpi-card' }, [
        el('div', { className: 'kpi-label', text: 'Allocated to Goals' }),
        el('div', { className: 'kpi-value kpi-positive', text: calc.formatCurrency(summary.allocatedSavings, currency) }),
        el('div', { className: 'kpi-meta', text: 'Reserved across all goals' })
      ]),
      el('div', { className: 'kpi-card' }, [
        el('div', { className: 'kpi-label', text: 'Unallocated Available' }),
        el('div', { className: 'kpi-value ' + (summary.unallocatedBalance < 0 ? 'kpi-negative' : ''), text: calc.formatCurrency(summary.unallocatedBalance, currency) }),
        el('div', { className: 'kpi-meta', text: 'Max you can allocate now' })
      ])
    ]));

    // New Milestone Celebration Banner (shown once per newly earned milestone)
    var uncelebrated = (state.milestones || []).filter(function (ms) { return !ms.celebrated; });
    if (uncelebrated.length > 0) {
      var goalLookup = {};
      state.savingsGoals.forEach(function (g) { goalLookup[g.id] = g.name; });
      var latestMs = uncelebrated[uncelebrated.length - 1];
      container.appendChild(el('div', { className: 'milestone-banner' }, [
        el('div', { style: 'display:flex;align-items:center;gap:10px;' }, [
          icon('award'),
          el('div', null, [
            el('strong', { text: 'Milestone unlocked: ' + latestMs.label }),
            el('div', { style: 'font-size:0.82rem;color:var(--text-secondary);', text: (goalLookup[latestMs.goalId] || 'Savings Goal') + ' · Achieved on ' + latestMs.achievedDate + (uncelebrated.length > 1 ? ' (+' + (uncelebrated.length - 1) + ' more)' : '') })
          ])
        ]),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          text: 'Dismiss',
          onClick: ctx.actions.acknowledgeMilestones
        })
      ]));
    }

    var activeGoals = (state.savingsGoals || []).filter(function (g) { return !g.archived; });
    var archivedGoals = (state.savingsGoals || []).filter(function (g) { return g.archived; });

    if (activeGoals.length === 0 && archivedGoals.length === 0) {
      container.appendChild(el('div', { className: 'card', style: 'margin-bottom:20px;' }, [
        emptyState(
          'target',
          'No savings goals yet',
          'Create a goal with a target amount and date to track daily and weekly savings pace.',
          el('button', { type: 'button', className: 'btn btn-primary', onClick: function () { ctx.actions.openGoalModal(null); } }, [icon('plus'), 'Create First Goal'])
        )
      ]));
    } else {
      if (activeGoals.length > 0) {
        var grid = el('div', { className: 'goals-grid', style: 'margin-bottom:20px;' });
        activeGoals.forEach(function (goal) {
          var m = calc.computeGoalMetrics(goal, state.savingsContributions);
          var goalMilestones = (state.milestones || []).filter(function (ms) { return ms.goalId === goal.id; });
          var statusVariant = m.status === 'completed' ? 'success'
            : m.status === 'overdue' ? 'danger'
            : m.status === 'at_risk' ? 'warning'
            : 'info';

          var deadlineText = m.remaining <= 0
            ? 'Completed'
            : m.daysRemaining < 0
            ? Math.abs(m.daysRemaining) + 'd overdue'
            : m.daysRemaining === 0
            ? 'Due today'
            : m.daysRemaining + ' days left';

          var msChips = goalMilestones.length > 0
            ? el('div', { className: 'milestone-chips' }, goalMilestones.map(function (ms) {
              return badge(ms.label + ' (' + ms.achievedDate + ')', 'success');
            }))
            : null;

          var card = el('div', { className: 'card goal-card' }, [
            el('div', { style: 'display:flex;justify-content:space-between;align-items:flex-start;gap:10px;' }, [
              el('div', null, [
                el('h3', { className: 'card-title', text: goal.name }),
                goal.description ? el('p', { className: 'card-subtitle', text: goal.description }) : null
              ]),
              badge(m.statusLabel, statusVariant)
            ]),
            el('div', null, [
              el('div', { style: 'display:flex;justify-content:space-between;font-size:0.86rem;margin-bottom:6px;' }, [
                el('strong', { text: calc.formatCurrency(m.accumulated, currency) + ' saved' }),
                el('span', { style: 'color:var(--text-secondary);', text: m.percentage + '% of ' + calc.formatCurrency(m.targetAmount, currency) })
              ]),
              el('div', { className: 'progress-track' }, el('div', {
                className: 'progress-fill ' + (m.status === 'overdue' ? 'danger' : m.status === 'at_risk' ? 'warning' : ''),
                style: 'width:' + m.percentage + '%'
              }))
            ]),
            el('div', { className: 'goal-metrics' }, [
              el('div', null, [el('span', { text: 'Remaining' }), el('strong', { text: calc.formatCurrency(m.remaining, currency) })]),
              el('div', null, [el('span', { text: 'Daily / Weekly' }), el('strong', { text: calc.formatCurrency(m.requiredDaily, currency) + ' / ' + calc.formatCurrency(m.requiredWeekly, currency) })]),
              el('div', null, [el('span', { text: 'Target (' + goal.targetDate + ')' }), el('strong', { text: deadlineText })])
            ]),
            msChips,
            el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;' }, [
              el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;' }, [
                el('button', {
                  type: 'button',
                  className: 'btn btn-primary btn-sm',
                  disabled: m.remaining <= 0,
                  onClick: function () { ctx.actions.openContributionModal(goal); }
                }, [icon('plus-circle'), m.remaining <= 0 ? 'Goal Funded' : 'Add Contribution']),
                el('button', {
                  type: 'button',
                  className: 'btn btn-secondary btn-sm',
                  text: 'History',
                  onClick: function () { ctx.actions.openContributionsHistoryModal(goal); }
                })
              ]),
              el('div', { style: 'display:flex;gap:6px;' }, [
                el('button', { type: 'button', className: 'btn btn-secondary btn-sm', text: 'Edit', onClick: function () { ctx.actions.openGoalModal(goal); } }),
                el('button', { type: 'button', className: 'btn btn-danger btn-sm', text: 'Archive', onClick: function () { ctx.actions.deleteGoal(goal); } })
              ])
            ])
          ]);
          grid.appendChild(card);
        });

        container.appendChild(grid);
      }

      if (archivedGoals.length > 0) {
        var archiveCard = el('div', { className: 'card', style: 'margin-bottom:20px;' }, [
          el('div', { className: 'card-header' }, [
            el('div', null, [
              el('h2', { className: 'card-title', text: 'Archived Goals' }),
              el('p', { className: 'card-subtitle', text: 'Historical goals and their preserved contribution records' })
            ])
          ]),
          el('div', { style: 'display:flex;flex-direction:column;gap:14px;' }, archivedGoals.map(function (goal) {
            var m = calc.computeGoalMetrics(goal, state.savingsContributions);
            var goalContribs = (state.savingsContributions || []).filter(function (c) { return c.goalId === goal.id; }).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
            var statusVariant = m.status === 'completed' ? 'success'
              : m.status === 'overdue' ? 'danger'
              : m.status === 'at_risk' ? 'warning'
              : 'info';

            var contribList;
            if (goalContribs.length === 0) {
              contribList = el('p', { style: 'font-size:0.82rem;color:var(--text-muted);', text: 'No contributions recorded.' });
            } else {
              contribList = el('div', { style: 'display:flex;flex-direction:column;gap:6px;' }, goalContribs.map(function (c) {
                return el('div', { style: 'display:flex;justify-content:space-between;align-items:center;padding:6px 10px;border:1px solid var(--border);border-radius:6px;font-size:0.86rem;' }, [
                  el('div', null, [
                    el('div', { text: calc.formatCurrency(c.amount, currency) + ' · ' + c.date }),
                    c.note ? el('div', { style: 'font-size:0.78rem;color:var(--text-muted);', text: c.note }) : null
                  ]),
                  el('span', { className: 'amount-cell amount-in', text: '+' + calc.formatCurrency(c.amount, currency) })
                ]);
              }));
            }

            return el('div', { className: 'card goal-card', style: 'opacity:0.85;' }, [
              el('div', { style: 'display:flex;justify-content:space-between;align-items:flex-start;gap:10px;' }, [
                el('div', null, [
                  el('h3', { className: 'card-title', text: goal.name }),
                  el('span', { className: 'badge badge-neutral', style: 'font-size:0.78rem;', text: 'Archived' }),
                  goal.description ? el('p', { className: 'card-subtitle', text: goal.description }) : null
                ]),
                badge(m.statusLabel, statusVariant)
              ]),
              el('div', null, [
                el('div', { style: 'display:flex;justify-content:space-between;font-size:0.86rem;margin-bottom:6px;' }, [
                  el('strong', { text: calc.formatCurrency(m.accumulated, currency) + ' saved' }),
                  el('span', { style: 'color:var(--text-secondary);', text: m.percentage + '% of ' + calc.formatCurrency(m.targetAmount, currency) })
                ]),
                el('div', { className: 'progress-track' }, el('div', {
                  className: 'progress-fill ' + (m.status === 'overdue' ? 'danger' : m.status === 'at_risk' ? 'warning' : ''),
                  style: 'width:' + m.percentage + '%'
                }))
              ]),
              el('div', { className: 'goal-metrics' }, [
                el('div', null, [el('span', { text: 'Remaining' }), el('strong', { text: calc.formatCurrency(m.remaining, currency) })]),
                el('div', null, [el('span', { text: 'Contributions' }), el('strong', { text: goalContribs.length })]),
                el('div', null, [el('span', { text: 'Target (' + goal.targetDate + ')' }), el('strong', { text: m.remaining <= 0 ? 'Completed' : m.daysRemaining < 0 ? Math.abs(m.daysRemaining) + 'd overdue' : m.daysRemaining === 0 ? 'Due today' : m.daysRemaining + ' days left' })])
              ]),
              el('div', { style: 'margin-top:10px;' }, [
                el('strong', { style: 'font-size:0.8rem;color:var(--text-secondary);', text: 'Contribution history' }),
                contribList
              ]),
              el('div', { style: 'display:flex;justify-content:flex-end;gap:6px;margin-top:8px;' }, [
                el('button', { type: 'button', className: 'btn btn-secondary btn-sm', text: 'Restore', onClick: function () { ctx.actions.restoreGoal(goal); } })
              ])
            ]);
          }))
        ]);
        container.appendChild(archiveCard);
      }
    }

    // Milestone Achievements Section
    var allMilestones = state.milestones || [];
    if (allMilestones.length > 0) {
      var goalNames = {};
      state.savingsGoals.forEach(function (g) { goalNames[g.id] = g.name; });
      var msCard = el('div', { className: 'card', style: 'margin-bottom:20px;' }, [
        el('div', { className: 'card-header' }, [
          el('div', null, [
            el('h2', { className: 'card-title', text: 'Milestone Achievements' }),
            el('p', { className: 'card-subtitle', text: 'Automatically tracked from your savings contributions' })
          ]),
          badge(allMilestones.length + ' earned', 'success')
        ]),
        el('div', { className: 'milestone-list' }, allMilestones.slice().reverse().map(function (ms) {
          return el('div', { className: 'milestone-item' }, [
            el('span', { style: 'color:var(--success);margin-top:2px;' }, icon('award')),
            el('div', null, [
              el('strong', { style: 'font-size:0.9rem;', text: ms.label }),
              el('div', { style: 'font-size:0.8rem;color:var(--text-secondary);', text: (goalNames[ms.goalId] || 'Goal') + ' · ' + ms.achievedDate })
            ])
          ]);
        }))
      ]);
      container.appendChild(msCard);
    }

    // Smart Savings Challenges Section
    var challenges = state.challenges || [];
    var activeChallenges = challenges.filter(function (c) { return c.status === 'active'; });
    var completedChallenges = challenges.filter(function (c) { return c.status === 'completed'; });
    var suggestedChallenges = ctx.challenges ? ctx.challenges.buildSuggestedChallenges(state, calc) : [];

    var chCard = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [
        el('div', null, [
          el('h2', { className: 'card-title', text: 'Smart Savings Challenges' }),
          el('p', { className: 'card-subtitle', text: 'Voluntary, realistic weekly habits tailored to your activity' })
        ]),
        badge(activeChallenges.length + ' active · ' + completedChallenges.length + ' done', 'info')
      ])
    ]);

    if (activeChallenges.length === 0 && suggestedChallenges.length === 0 && completedChallenges.length === 0) {
      chCard.appendChild(emptyState('sparkles', 'No challenges right now', 'Add a transaction or savings goal to see tailored voluntary challenges.'));
    } else {
      var chGrid = el('div', { className: 'challenge-grid' });

      activeChallenges.forEach(function (ch) {
        var prog = ctx.challenges.computeChallengeProgress(ch, state, calc);
        chGrid.appendChild(el('div', { className: 'challenge-card' }, [
          el('div', { style: 'display:flex;justify-content:space-between;align-items:flex-start;gap:8px;' }, [
            el('strong', { style: 'font-size:0.92rem;', text: ch.title }),
            badge('Active', 'info')
          ]),
          el('p', { style: 'margin:0;font-size:0.82rem;color:var(--text-secondary);', text: ch.description }),
          el('div', null, [
            el('div', { style: 'display:flex;justify-content:space-between;font-size:0.78rem;color:var(--text-muted);margin-bottom:4px;' }, [
              el('span', { text: ch.type === 'goal_contribution' ? calc.formatCurrency(prog.current, currency) + ' / ' + calc.formatCurrency(prog.target, currency) : prog.current + ' / ' + prog.target }),
              el('span', { text: prog.percentage + '%' })
            ]),
            el('div', { className: 'progress-track' }, el('div', { className: 'progress-fill', style: 'width:' + prog.percentage + '%' }))
          ]),
          el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;' }, [
            el('button', { type: 'button', className: 'btn btn-primary btn-sm', text: 'Mark Complete', onClick: function () { ctx.actions.completeChallenge(ch.id); } }),
            ch.targetAmount > 0 ? el('button', { type: 'button', className: 'btn btn-secondary btn-sm', text: 'Adjust Target', onClick: function () { ctx.actions.openChallengeTargetModal(ch); } }) : null,
            el('button', { type: 'button', className: 'btn btn-ghost btn-sm', text: 'Dismiss', onClick: function () { ctx.actions.dismissChallenge(ch); } })
          ])
        ]));
      });

      suggestedChallenges.forEach(function (ch) {
        chGrid.appendChild(el('div', { className: 'challenge-card' }, [
          el('div', { style: 'display:flex;justify-content:space-between;align-items:flex-start;gap:8px;' }, [
            el('strong', { style: 'font-size:0.92rem;', text: ch.title }),
            badge('Suggested', 'neutral')
          ]),
          el('p', { style: 'margin:0;font-size:0.82rem;color:var(--text-secondary);', text: ch.description }),
          el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;' }, [
            el('button', { type: 'button', className: 'btn btn-primary btn-sm', text: 'Accept Challenge', onClick: function () { ctx.actions.acceptChallenge(ch); } }),
            el('button', { type: 'button', className: 'btn btn-ghost btn-sm', text: 'Dismiss', onClick: function () { ctx.actions.dismissChallenge(ch); } })
          ])
        ]));
      });

      completedChallenges.slice(-2).forEach(function (ch) {
        chGrid.appendChild(el('div', { className: 'challenge-card' }, [
          el('div', { style: 'display:flex;justify-content:space-between;align-items:flex-start;gap:8px;' }, [
            el('strong', { style: 'font-size:0.92rem;', text: ch.title }),
            badge('Completed', 'success')
          ]),
          el('p', { style: 'margin:0;font-size:0.8rem;color:var(--text-muted);', text: 'Completed on ' + (ch.completedDate || calc.getTodayISO()) })
        ]));
      });

      chCard.appendChild(chGrid);
    }

    container.appendChild(chCard);
    return { node: container, afterMount: null };
  }

  function renderAnalytics(ctx) {
    var calc = ctx.calc;
    var state = ctx.state;
    var currency = state.preferences.currency;
    var af = ctx.analyticsFilters;

    var today = calc.getTodayISO();
    var currentMonth = today.slice(0, 7);
    var prevDate = new Date(Number(currentMonth.slice(0, 4)), Number(currentMonth.slice(5, 7)) - 2, 1);
    var prevMonth = prevDate.getFullYear() + '-' + String(prevDate.getMonth() + 1).padStart(2, '0');

    var rangeOpts = {};
    if (af.preset === 'this_month') rangeOpts.month = currentMonth;
    else if (af.preset === 'last_month') rangeOpts.month = prevMonth;
    else if (af.preset === 'custom') {
      if (af.startDate) rangeOpts.startDate = af.startDate;
      if (af.endDate) rangeOpts.endDate = af.endDate;
    }

    var filteredTxs = state.transactions.filter(function (tx) {
      if (rangeOpts.month && tx.date.slice(0, 7) !== rangeOpts.month) return false;
      if (rangeOpts.startDate && tx.date < rangeOpts.startDate) return false;
      if (rangeOpts.endDate && tx.date > rangeOpts.endDate) return false;
      return true;
    });

    var periodIncome = 0;
    var periodExpense = 0;
    filteredTxs.forEach(function (tx) {
      if (tx.type === 'in') periodIncome += tx.amount;
      else periodExpense += tx.amount;
    });

    var catSpend = calc.computeCategorySpending(filteredTxs, {});
    var trends = calc.computeMonthlyTrends(state.transactions, af.preset === 'custom' ? rangeOpts : {});
    var goalRows = state.savingsGoals
      .filter(function (g) { return !g.archived; })
      .map(function (g) {
        var m = calc.computeGoalMetrics(g, state.savingsContributions);
        return { name: g.name, percentage: m.percentage };
      });

    var budgetMonth = af.budgetMonth || currentMonth;
    var budgetsProgress = calc.computeBudgetsProgress(state.budgets, state.transactions, budgetMonth);

    var container = el('div');
    container.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'Analytics & Budgets' }),
        el('p', { className: 'page-subtitle', text: 'Visualise spending patterns, trends, and monthly category budgets' })
      ])
    ]));

    // Date filter bar
    var presetSelect = el('select', {
      className: 'select',
      onChange: function (e) {
        af.preset = e.target.value;
        ctx.actions.renderCurrentView();
      }
    }, [
      el('option', { value: 'all', text: 'All Time', selected: af.preset === 'all' }),
      el('option', { value: 'this_month', text: 'This Month (' + currentMonth + ')', selected: af.preset === 'this_month' }),
      el('option', { value: 'last_month', text: 'Last Month (' + prevMonth + ')', selected: af.preset === 'last_month' }),
      el('option', { value: 'custom', text: 'Custom Range', selected: af.preset === 'custom' })
    ]);

    var filterControls = [el('div', { className: 'field' }, [el('label', { text: 'Period' }), presetSelect])];
    if (af.preset === 'custom') {
      filterControls.push(el('div', { className: 'field' }, [
        el('label', { text: 'Start Date' }),
        el('input', { type: 'date', className: 'input', value: af.startDate || '', onChange: function (e) { af.startDate = e.target.value; ctx.actions.renderCurrentView(); } })
      ]));
      filterControls.push(el('div', { className: 'field' }, [
        el('label', { text: 'End Date' }),
        el('input', { type: 'date', className: 'input', value: af.endDate || '', onChange: function (e) { af.endDate = e.target.value; ctx.actions.renderCurrentView(); } })
      ]));
    }
    container.appendChild(el('div', { className: 'card', style: 'margin-bottom:20px;' }, [
      el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;' }, filterControls)
    ]));

    // Charts Grid
    var chartsGrid = el('div', { className: 'two-col-grid', style: 'margin-bottom:20px;' }, [
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h2', { className: 'card-title', text: 'Spending by Category' })]),
        catSpend.items.length > 0
          ? el('div', { className: 'chart-box' }, el('canvas', { id: 'an-cat-chart' }))
          : emptyState('pie-chart', 'No expenses in this period', 'Adjust the date filter or add an expense.')
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h2', { className: 'card-title', text: 'Income vs Expenses' })]),
        (periodIncome > 0 || periodExpense > 0)
          ? el('div', { className: 'chart-box' }, el('canvas', { id: 'an-ive-chart' }))
          : emptyState('bar-chart-2', 'No transactions in this period', 'Record Money In or Money Out to compare.')
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h2', { className: 'card-title', text: 'Monthly Trends' })]),
        trends.length > 0
          ? el('div', { className: 'chart-box' }, el('canvas', { id: 'an-trend-chart' }))
          : emptyState('trending-up', 'No monthly trend data', 'Transactions across dates will appear here.')
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h2', { className: 'card-title', text: 'Savings Goal Progress' })]),
        goalRows.length > 0
          ? el('div', { className: 'chart-box' }, el('canvas', { id: 'an-goals-chart' }))
          : emptyState('target', 'No savings goals yet', 'Create a goal to visualise your progress.')
      ])
    ]);
    container.appendChild(chartsGrid);

    // Category Percentage Table
    var pctCard = el('div', { className: 'card', style: 'margin-bottom:20px;' }, [
      el('div', { className: 'card-header' }, [
        el('div', null, [
          el('h2', { className: 'card-title', text: 'Category-Wise Spending Breakdown' }),
          el('p', { className: 'card-subtitle', text: 'Total spent: ' + calc.formatCurrency(catSpend.total, currency) })
        ])
      ])
    ]);
    if (catSpend.items.length === 0) {
      pctCard.appendChild(emptyState('list', 'No category breakdown', 'Expenses in the selected period will appear here.'));
    } else {
      var tbody = el('tbody');
      catSpend.items.forEach(function (item) {
        tbody.appendChild(el('tr', null, [
          el('td', { text: item.category }),
          el('td', { className: 'amount-cell', text: calc.formatCurrency(item.amount, currency) }),
          el('td', { text: item.percentage + '%' }),
          el('td', { style: 'width:36%;' }, el('div', { className: 'progress-track' }, el('div', { className: 'progress-fill', style: 'width:' + item.percentage + '%' })))
        ]));
      });
      pctCard.appendChild(el('div', { className: 'table-wrap' }, el('table', { className: 'data-table' }, [
        el('thead', null, el('tr', null, [
          el('th', { text: 'Category' }),
          el('th', { text: 'Amount' }),
          el('th', { text: 'Share' }),
          el('th', { text: 'Distribution' })
        ])),
        tbody
      ])));
    }
    container.appendChild(pctCard);

    // Monthly Budgets Section
    var budgetCard = el('div', { className: 'card' }, [
      el('div', { className: 'card-header', style: 'flex-wrap:wrap;' }, [
        el('div', null, [
          el('h2', { className: 'card-title', text: 'Monthly Category Budgets' }),
          el('p', { className: 'card-subtitle', text: 'Set spending limits per category for ' + budgetMonth })
        ]),
        el('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;' }, [
          el('input', {
            type: 'month',
            className: 'input',
            style: 'width:auto;',
            value: budgetMonth,
            onChange: function (e) {
              af.budgetMonth = e.target.value || currentMonth;
              ctx.actions.renderCurrentView();
            }
          }),
          el('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: function () { ctx.actions.openBudgetModal(null, budgetMonth); } }, [icon('plus'), 'Set Budget'])
        ])
      ])
    ]);

    if (budgetsProgress.length === 0) {
      budgetCard.appendChild(emptyState('sliders', 'No budgets set for ' + budgetMonth, 'Set a monthly limit on categories like Food or Entertainment to get early warnings.'));
    } else {
      var bList = el('div', { style: 'display:flex;flex-direction:column;gap:14px;' });
      budgetsProgress.forEach(function (b) {
        var fillClass = b.status === 'exceeded' ? 'danger' : b.status === 'warning' ? 'warning' : '';
        bList.appendChild(el('div', { style: 'padding:12px 14px;border:1px solid var(--border);border-radius:var(--radius-md);' }, [
          el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;' }, [
            el('div', { style: 'display:flex;align-items:center;gap:8px;' }, [
              el('strong', { text: b.category }),
              b.status === 'exceeded' ? badge('Exceeded (' + b.percentage + '%)', 'danger')
                : b.status === 'warning' ? badge('Near limit (' + b.percentage + '%)', 'warning')
                : badge(b.percentage + '% used', 'success')
            ]),
            el('div', { style: 'display:flex;align-items:center;gap:6px;' }, [
              el('span', { style: 'font-size:0.84rem;color:var(--text-secondary);', text: calc.formatCurrency(b.spent, currency) + ' / ' + calc.formatCurrency(b.limit, currency) }),
              el('button', { type: 'button', className: 'btn btn-ghost btn-sm', 'aria-label': 'Edit budget', onClick: function () { ctx.actions.openBudgetModal(b, budgetMonth); } }, [icon('pencil')]),
              el('button', { type: 'button', className: 'btn btn-ghost btn-sm', 'aria-label': 'Delete budget', onClick: function () { ctx.actions.deleteBudget(b); } }, [icon('trash-2')])
            ])
          ]),
          el('div', { className: 'progress-track' }, el('div', { className: 'progress-fill ' + fillClass, style: 'width:' + Math.min(100, b.percentage) + '%' })),
          el('div', { style: 'font-size:0.78rem;color:var(--text-muted);margin-top:6px;', text: b.remaining >= 0 ? calc.formatCurrency(b.remaining, currency) + ' remaining' : 'Over budget by ' + calc.formatCurrency(Math.abs(b.remaining), currency) })
        ]));
      });
      budgetCard.appendChild(bList);
    }
    container.appendChild(budgetCard);

    return {
      node: container,
      afterMount: function () {
        if (catSpend.items.length > 0) ctx.charts.renderCategoryDoughnut('an-cat-chart', catSpend.items, currency, calc.formatCurrency);
        if (periodIncome > 0 || periodExpense > 0) ctx.charts.renderIncomeVsExpenseBar('an-ive-chart', periodIncome, periodExpense, currency, calc.formatCurrency);
        if (trends.length > 0) ctx.charts.renderMonthlyTrendLine('an-trend-chart', trends, currency, calc.formatCurrency);
        if (goalRows.length > 0) ctx.charts.renderSavingsProgressBar('an-goals-chart', goalRows);
      }
    };
  }

  function renderInsights(ctx) {
    var alerts = ctx.insights.generateInsights(ctx.state, ctx.calc);
    var container = el('div');
    container.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'MoneyWise Insights' }),
        el('p', { className: 'page-subtitle', text: 'Rules-based observations and personalised recommendations from your actual data' })
      ])
    ]));

    if (alerts.length === 0) {
      container.appendChild(el('div', { className: 'card' }, [
        emptyState(
          'sparkles',
          'Not enough data for insights yet',
          'Add transactions, savings goals, or monthly budgets so MoneyWise can analyse your spending behaviour, deadlines, and budget health.'
        )
      ]));
      return { node: container, afterMount: null };
    }

    var groupOrder = ['Spending Behaviour', 'Savings Behaviour', 'Budget Intelligence', 'Personalised Recommendations'];
    groupOrder.forEach(function (groupName) {
      var items = alerts.filter(function (a) { return (a.group || 'Spending Behaviour') === groupName; });
      if (items.length === 0) return;
      var list = el('div', { className: 'alert-list' });
      items.forEach(function (a) { list.appendChild(renderAlertItem(a)); });
      container.appendChild(el('div', { className: 'card insights-group' }, [
        el('h2', { className: 'insights-group-title', text: groupName }),
        list
      ]));
    });

    return { node: container, afterMount: null };
  }

  function renderAI(ctx) {
    var aiState = ctx.aiState;
    var AI = ctx.ai;
    var container = el('div');

    container.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'MoneyWise AI' }),
        el('p', { className: 'page-subtitle', text: 'Your Personal Money Companion — ask about your spending, goals, budgets, or MoneyWise' })
      ]),
      el('div', { className: 'header-actions' }, [
        el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: ctx.actions.resetAiChat }, [icon('rotate-ccw'), 'New Conversation'])
      ])
    ]));

    // Local-Only Privacy & Non-Advice Notice
    var consentCheckbox = el('input', {
      type: 'checkbox',
      id: 'ai-consent-toggle',
      checked: aiState.consentGranted,
      onChange: function (e) {
        aiState.consentGranted = e.target.checked;
        if (!aiState.consentGranted) {
          ctx.actions.resetAiChat();
        } else {
          ctx.actions.renderCurrentView();
        }
      }
    });

    var chatCard = el('div', { className: 'card chat-shell' }, [
      el('div', { className: 'consent-card' }, [
        el('div', { className: 'consent-row' }, [
          el('label', { className: 'consent-toggle', for: 'ai-consent-toggle' }, [
            consentCheckbox,
            'Include my local MoneyWise summary'
          ]),
          badge('100% Local · No External AI', 'success')
        ]),
        el('p', {
          style: 'margin:0;font-size:0.78rem;color:var(--text-muted);',
          text: 'This assistant operates 100% locally in your browser and never sends questions, conversation history, or financial records to any external AI service or server. Responses provide general educational concepts and arithmetic summaries of your recorded entries—not financial advice.'
        })
      ])
    ]);

    // Suggested Questions
    var chips = el('div', { className: 'chat-chips' });
    AI.SUGGESTED_QUESTIONS.forEach(function (q) {
      chips.appendChild(el('button', {
        type: 'button',
        className: 'chat-chip',
        text: q,
        disabled: aiState.isLoading,
        onClick: function () { ctx.actions.sendAiMessage(q); }
      }));
    });
    chatCard.appendChild(chips);

    // Messages
    var msgList = el('div', { className: 'chat-messages', id: 'ai-chat-messages' });
    aiState.messages.forEach(function (m) {
      var isUser = m.role === 'user';
      var bubbleChildren = [];
      if (!isUser) {
        bubbleChildren.push(el('div', { className: 'chat-meta' }, [
          el('strong', { text: 'MoneyWise AI' }),
          badge('Local Assistant', 'neutral')
        ]));
      }
      bubbleChildren.push(el('div', { text: m.text }));
      msgList.appendChild(el('div', { className: 'chat-bubble ' + (isUser ? 'user' : 'assistant') }, bubbleChildren));
    });

    if (aiState.isLoading) {
      msgList.appendChild(el('div', { className: 'chat-bubble assistant', text: 'Thinking…' }));
    }
    chatCard.appendChild(msgList);

    if (aiState.notice) {
      chatCard.appendChild(el('div', { style: 'font-size:0.8rem;color:var(--text-muted);', text: aiState.notice }));
    }
    if (aiState.error) {
      chatCard.appendChild(el('div', { className: 'field-error', text: aiState.error }));
    }

    // Composer
    var input = el('input', {
      type: 'text',
      id: 'ai-chat-input',
      className: 'input',
      maxlength: '800',
      placeholder: 'Ask MoneyWise AI about your spending, goals, or budgets…',
      value: aiState.draft || '',
      disabled: aiState.isLoading,
      onInput: function (e) { aiState.draft = e.target.value; },
      onKeydown: function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          ctx.actions.sendAiMessage(input.value);
        }
      }
    });

    var sendBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary',
      disabled: aiState.isLoading,
      onClick: function () { ctx.actions.sendAiMessage(input.value); }
    }, [icon('send'), aiState.isLoading ? 'Sending…' : 'Send']);

    chatCard.appendChild(el('div', { className: 'chat-composer' }, [input, sendBtn]));
    container.appendChild(chatCard);

    return {
      node: container,
      afterMount: function () {
        var box = document.getElementById('ai-chat-messages');
        if (box) box.scrollTop = box.scrollHeight;
      }
    };
  }

  function renderSettings(ctx) {
    var prefs = ctx.state.preferences;
    var container = el('div');
    container.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'Settings & Data' }),
        el('p', { className: 'page-subtitle', text: 'Appearance, currency, JSON backup/restore, and local privacy' })
      ])
    ]));

    var grid = el('div', { className: 'two-col-grid' });

    // Preferences Card
    var prefCard = el('div', { className: 'card form-stack' }, [
      el('h2', { className: 'card-title', text: 'Preferences' }),
      el('div', { className: 'field' }, [
        el('label', { for: 'set-theme', text: 'Theme' }),
        el('select', {
          id: 'set-theme',
          className: 'select',
          onChange: function (e) { ctx.actions.setTheme(e.target.value); }
        }, [
          el('option', { value: 'light', text: 'Light Mode (Warm Ivory)', selected: prefs.theme === 'light' }),
          el('option', { value: 'dark', text: 'Dark Mode (Deep Charcoal)', selected: prefs.theme === 'dark' })
        ])
      ]),
      el('div', { className: 'field' }, [
        el('label', { for: 'set-currency', text: 'Display Currency' }),
        el('select', {
          id: 'set-currency',
          className: 'select',
          onChange: function (e) { ctx.actions.setCurrency(e.target.value); }
        }, [
          el('option', { value: 'INR', text: 'Indian Rupee (₹)', selected: prefs.currency === 'INR' }),
          el('option', { value: 'USD', text: 'US Dollar ($)', selected: prefs.currency === 'USD' }),
          el('option', { value: 'EUR', text: 'Euro (€)', selected: prefs.currency === 'EUR' }),
          el('option', { value: 'GBP', text: 'British Pound (£)', selected: prefs.currency === 'GBP' })
        ])
      ])
    ]);

    // Backup & Restore Card
    var fileInput = el('input', {
      type: 'file',
      accept: 'application/json,.json',
      style: 'display:none;',
      onChange: function (e) {
        var file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (file) ctx.actions.handleImportFile(file);
      }
    });

    var dataCard = el('div', { className: 'card form-stack' }, [
      el('h2', { className: 'card-title', text: 'Backup & Restore' }),
      el('p', { style: 'margin:0;font-size:0.86rem;color:var(--text-secondary);', text: 'Export a JSON backup of your transactions, goals, contributions, budgets, and preferences, or restore from a previous backup.' }),
      el('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;' }, [
        el('button', { type: 'button', className: 'btn btn-primary', onClick: ctx.actions.exportBackup }, [icon('download'), 'Export JSON Backup']),
        el('button', { type: 'button', className: 'btn btn-secondary', onClick: function () { fileInput.click(); } }, [icon('upload'), 'Import JSON Backup']),
        fileInput
      ]),
      el('hr', { style: 'border:0;border-top:1px solid var(--border);margin:6px 0;' }),
      el('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;' }, [
        prefs.isSampleData
          ? el('button', { type: 'button', className: 'btn btn-secondary', onClick: ctx.actions.removeSampleData }, [icon('eraser'), 'Remove Sample Data'])
          : el('button', { type: 'button', className: 'btn btn-secondary', onClick: ctx.actions.loadSampleData }, [icon('database'), 'Load Sample Data']),
        el('button', { type: 'button', className: 'btn btn-danger', onClick: ctx.actions.clearAllData }, [icon('trash-2'), 'Clear All Data'])
      ])
    ]);

    grid.appendChild(prefCard);
    grid.appendChild(dataCard);
    container.appendChild(grid);

    // Privacy Card
    container.appendChild(el('div', { className: 'card', style: 'margin-top:20px;' }, [
      el('h2', { className: 'card-title', text: 'Privacy & Local Storage' }),
      el('p', {
        style: 'margin:8px 0 0;color:var(--text-secondary);font-size:0.9rem;',
        text: 'MoneyWise runs 100% in your browser using localStorage. Your data belongs to this browser on this device and is not automatically synchronised across devices or sent to any server. MoneyWise is a personal finance tracker, not a bank, and never asks for bank credentials or payment details.'
      })
    ]));

    return { node: container, afterMount: null };
  }

  global.MoneyWiseUI = {
    el: el,
    icon: icon,
    showToast: showToast,
    openModal: openModal,
    closeModal: closeModal,
    confirmDialog: confirmDialog,
    renderDashboard: renderDashboard,
    renderTransactions: renderTransactions,
    renderActivityHistory: renderActivityHistory,
    renderGoals: renderGoals,
    renderAnalytics: renderAnalytics,
    renderInsights: renderInsights,
    renderAI: renderAI,
    renderSettings: renderSettings
  };
})(window);
