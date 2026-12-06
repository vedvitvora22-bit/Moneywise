/**
 * MoneyWise Chart.js Wrapper
 * Theme-aware, responsive charts with clean instance lifecycle management.
 */
(function (global) {
  'use strict';

  var instances = {};

  var PALETTE_LIGHT = ['#2D5A3D', '#4A7C59', '#739E82', '#C58B32', '#3B6E8C', '#8C5E58', '#7A7D7A'];
  var PALETTE_DARK = ['#5FA378', '#7BB891', '#9BC9AC', '#E0A74E', '#6AA9CC', '#C98A82', '#9FA49F'];

  function getThemeColors() {
    var isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    return {
      isDark: isDark,
      text: isDark ? '#B6BBB6' : '#525752',
      grid: isDark ? '#2B302B' : '#E3E0D6',
      income: isDark ? '#5FA378' : '#2D5A3D',
      expense: isDark ? '#E27474' : '#B43C3C',
      palette: isDark ? PALETTE_DARK : PALETTE_LIGHT
    };
  }

  function destroyChart(id) {
    if (instances[id]) {
      instances[id].destroy();
      delete instances[id];
    }
  }

  function renderCategoryDoughnut(canvasId, items, currencyCode, formatCurrency) {
    destroyChart(canvasId);
    var canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined' || !items || items.length === 0) return;

    var colors = getThemeColors();
    instances[canvasId] = new Chart(canvas.getContext('2d'), {
      type: 'doughnut',
      data: {
        labels: items.map(function (i) { return i.category; }),
        datasets: [{
          data: items.map(function (i) { return i.amount; }),
          backgroundColor: items.map(function (_, idx) { return colors.palette[idx % colors.palette.length]; }),
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: colors.text,
              boxWidth: 11,
              padding: 12,
              font: { size: 12 }
            }
          },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                var item = items[ctx.dataIndex];
                return ' ' + item.category + ': ' + formatCurrency(item.amount, currencyCode) + ' (' + item.percentage + '%)';
              }
            }
          }
        }
      }
    });
  }

  function renderIncomeVsExpenseBar(canvasId, totalIncome, totalExpenses, currencyCode, formatCurrency) {
    destroyChart(canvasId);
    var canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined' || (totalIncome === 0 && totalExpenses === 0)) return;

    var colors = getThemeColors();
    instances[canvasId] = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: ['Money In', 'Money Out'],
        datasets: [{
          label: 'Amount',
          data: [totalIncome, totalExpenses],
          backgroundColor: [colors.income, colors.expense],
          borderRadius: 8,
          maxBarThickness: 64
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                return ' ' + formatCurrency(ctx.raw, currencyCode);
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: colors.text }
          },
          y: {
            beginAtZero: true,
            grid: { color: colors.grid },
            ticks: {
              color: colors.text,
              callback: function (v) { return formatCurrency(v, currencyCode); }
            }
          }
        }
      }
    });
  }

  function renderMonthlyTrendLine(canvasId, trends, currencyCode, formatCurrency) {
    destroyChart(canvasId);
    var canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined' || !trends || trends.length === 0) return;

    var colors = getThemeColors();
    instances[canvasId] = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: trends.map(function (t) { return t.month; }),
        datasets: [
          {
            label: 'Money In',
            data: trends.map(function (t) { return t.income; }),
            borderColor: colors.income,
            backgroundColor: colors.income,
            tension: 0.28,
            borderWidth: 2.5,
            pointRadius: 4
          },
          {
            label: 'Money Out',
            data: trends.map(function (t) { return t.expenses; }),
            borderColor: colors.expense,
            backgroundColor: colors.expense,
            tension: 0.28,
            borderWidth: 2.5,
            pointRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: colors.text, boxWidth: 12 }
          },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                return ' ' + ctx.dataset.label + ': ' + formatCurrency(ctx.raw, currencyCode);
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: colors.text }
          },
          y: {
            beginAtZero: true,
            grid: { color: colors.grid },
            ticks: {
              color: colors.text,
              callback: function (v) { return formatCurrency(v, currencyCode); }
            }
          }
        }
      }
    });
  }

  function renderSavingsProgressBar(canvasId, goalRows) {
    destroyChart(canvasId);
    var canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined' || !goalRows || goalRows.length === 0) return;

    var colors = getThemeColors();
    instances[canvasId] = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: goalRows.map(function (g) { return g.name; }),
        datasets: [{
          label: 'Completion %',
          data: goalRows.map(function (g) { return g.percentage; }),
          backgroundColor: colors.income,
          borderRadius: 6,
          maxBarThickness: 28
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function (ctx) { return ' ' + ctx.raw + '% funded'; }
            }
          }
        },
        scales: {
          x: {
            min: 0,
            max: 100,
            grid: { color: colors.grid },
            ticks: {
              color: colors.text,
              callback: function (v) { return v + '%'; }
            }
          },
          y: {
            grid: { display: false },
            ticks: { color: colors.text }
          }
        }
      }
    });
  }

  global.MoneyWiseCharts = {
    destroyChart: destroyChart,
    renderCategoryDoughnut: renderCategoryDoughnut,
    renderIncomeVsExpenseBar: renderIncomeVsExpenseBar,
    renderMonthlyTrendLine: renderMonthlyTrendLine,
    renderSavingsProgressBar: renderSavingsProgressBar
  };
})(window);
