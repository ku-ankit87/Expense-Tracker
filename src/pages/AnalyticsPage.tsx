import { useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import { Calculator, ShieldCheck, TrendingDown, TrendingUp } from 'lucide-react';
import { ChartJsCanvas } from '../components/ChartJsCanvas';
import { formatMoney } from '../lib/api';
import type { AnalyticsResponse, CategoryItem, UserProfile } from '../types';

interface AnalyticsPageProps {
  user: UserProfile;
  analytics: AnalyticsResponse | null;
  categories: CategoryItem[];
}

export function AnalyticsPage({ user, analytics, categories }: AnalyticsPageProps) {
  const isDark = user.theme === 'dark';
  const gridColor = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.06)';
  const tickColor = isDark ? '#94a3b8' : '#64748b';

  // What-If Savings Calculator state
  const expenseCats = categories.filter((c) => c.type === 'expense');
  const [simCategory, setSimCategory] = useState<string>(expenseCats[0]?.name || 'Food');
  const [reductionPct, setReductionPct] = useState(25);

  const simBaseMonthly = useMemo(() => {
    const match = analytics?.categories.find(
      (c) => c.name.toLowerCase() === simCategory.toLowerCase()
    );
    return match ? match.amount : 3000;
  }, [analytics, simCategory]);

  const simMonthlySaved = Math.round((simBaseMonthly * reductionPct) / 100);
  const simReducedSpend = Math.max(0, simBaseMonthly - simMonthlySaved);

  // 1. Daily Spending Bar Chart
  const dailyConfig = useMemo<ChartConfiguration>(
    () => ({
      type: 'bar',
      data: {
        labels: (analytics?.daily ?? []).map((d) => d.date.slice(5)),
        datasets: [
          {
            label: 'Daily Spent',
            data: (analytics?.daily ?? []).map((d) => d.amount),
            backgroundColor: '#ea580c',
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: tickColor } },
          y: { grid: { color: gridColor }, ticks: { color: tickColor } },
        },
      },
    }),
    [analytics, gridColor, tickColor]
  );

  // 2. Weekly Spending Chart
  const weeklyConfig = useMemo<ChartConfiguration>(
    () => ({
      type: 'bar',
      data: {
        labels: (analytics?.weekly ?? []).map((w) => w.week),
        datasets: [
          {
            label: 'Income',
            data: (analytics?.weekly ?? []).map((w) => w.income),
            backgroundColor: '#059669',
            borderRadius: 5,
          },
          {
            label: 'Expense',
            data: (analytics?.weekly ?? []).map((w) => w.expense),
            backgroundColor: '#dc2626',
            borderRadius: 5,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: tickColor } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: tickColor } },
          y: { grid: { color: gridColor }, ticks: { color: tickColor } },
        },
      },
    }),
    [analytics, gridColor, tickColor]
  );

  // 3. Monthly Income vs Expense Line Chart
  const monthlyConfig = useMemo<ChartConfiguration>(
    () => ({
      type: 'line',
      data: {
        labels: (analytics?.monthly ?? []).map((m) => m.month),
        datasets: [
          {
            label: 'Income',
            data: (analytics?.monthly ?? []).map((m) => m.income),
            borderColor: '#059669',
            backgroundColor: 'rgba(5, 150, 105, 0.14)',
            fill: true,
            tension: 0.3,
          },
          {
            label: 'Expense',
            data: (analytics?.monthly ?? []).map((m) => m.expense),
            borderColor: '#dc2626',
            backgroundColor: 'rgba(220, 38, 38, 0.1)',
            fill: true,
            tension: 0.3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: tickColor } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: tickColor } },
          y: { grid: { color: gridColor }, ticks: { color: tickColor } },
        },
      },
    }),
    [analytics, gridColor, tickColor]
  );

  // 4. Category Doughnut Chart
  const catConfig = useMemo<ChartConfiguration>(
    () => ({
      type: 'doughnut',
      data: {
        labels: (analytics?.categories ?? []).map((c) => c.name),
        datasets: [
          {
            data: (analytics?.categories ?? []).map((c) => c.amount),
            backgroundColor: (analytics?.categories ?? []).map((c) => c.color),
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: { position: 'bottom', labels: { color: tickColor, boxWidth: 10 } },
        },
      },
    }),
    [analytics, tickColor]
  );

  // 5. Savings Growth Chart
  const savingsConfig = useMemo<ChartConfiguration>(
    () => ({
      type: 'line',
      data: {
        labels: (analytics?.savingsGrowth ?? []).map((s) => s.month),
        datasets: [
          {
            label: 'Cumulative Savings Goals',
            data: (analytics?.savingsGrowth ?? []).map((s) => s.cumulative),
            borderColor: '#0d9488',
            backgroundColor: 'rgba(13, 148, 136, 0.18)',
            fill: true,
            tension: 0.35,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: tickColor } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: tickColor } },
          y: { grid: { color: gridColor }, ticks: { color: tickColor } },
        },
      },
    }),
    [analytics, gridColor, tickColor]
  );

  // 6. Yearly Spending Chart
  const yearlyConfig = useMemo<ChartConfiguration>(
    () => ({
      type: 'bar',
      data: {
        labels: (analytics?.yearly ?? []).map((y) => y.label),
        datasets: [
          {
            label: 'Yearly Monthly Spend',
            data: (analytics?.yearly ?? []).map((y) => y.amount),
            backgroundColor: '#0d9488',
            borderRadius: 5,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: tickColor } },
          y: { grid: { color: gridColor }, ticks: { color: tickColor } },
        },
      },
    }),
    [analytics, gridColor, tickColor]
  );

  // 7. Payment-Method Breakdown Chart
  const pmConfig = useMemo<ChartConfiguration>(
    () => ({
      type: 'bar',
      data: {
        labels: (analytics?.paymentMethods ?? []).map((p) => p.name),
        datasets: [
          {
            label: 'Spent via Method',
            data: (analytics?.paymentMethods ?? []).map((p) => p.amount),
            backgroundColor: ['#059669', '#0d9488', '#0284c7', '#4f46e5', '#d97706', '#e11d48'],
            borderRadius: 6,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { color: gridColor }, ticks: { color: tickColor } },
          y: { grid: { display: false }, ticks: { color: tickColor } },
        },
      },
    }),
    [analytics, gridColor, tickColor]
  );

  if (!analytics) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-400 dark:border-slate-800 dark:bg-slate-900">
        Loading financial analytics...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Financial Analytics &amp; Forecasting
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          7 interactive Chart.js views, month-to-month comparisons, spending predictions, and what-if simulations
        </p>
      </div>

      {/* Health Score + Expense Prediction + Month-to-Month Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Financial Health Score */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Financial Health Score
            </h2>
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono-num text-3xl font-bold text-emerald-600 dark:text-emerald-400">
              {analytics.healthScore.score}
            </span>
            <span className="font-mono-num text-xs text-slate-500">/ 100</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Personal habit indicator based on savings rate, budget control, goal progress, and tracking consistency (not a formal credit score).
          </p>
          <div className="mt-4 space-y-2">
            {Object.values(analytics.healthScore.breakdown).map((item) => (
              <div key={item.label} className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600 dark:text-slate-300">{item.label}</span>
                  <span className="font-mono-num font-semibold text-slate-900 dark:text-white">
                    {item.score}/{item.max}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-emerald-600"
                    style={{ width: `${(item.score / item.max) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Expense Prediction */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Monthly Expense Prediction
            </h2>
            <TrendingUp className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-3">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Estimated Month-End Spend (Estimate)
            </span>
            <div className="font-mono-num mt-1 text-3xl font-bold text-slate-900 dark:text-white">
              {formatMoney(analytics.prediction.predictedMonthlyExpense, user.currency)}
            </div>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {analytics.prediction.basis}
          </p>
          <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-slate-500">Current Spending</span>
              <span className="font-mono-num font-semibold">
                {formatMoney(analytics.prediction.currentSpending, user.currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Monthly Budget</span>
              <span className="font-mono-num font-semibold">
                {formatMoney(analytics.prediction.monthlyBudget, user.currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Projected Budget Delta</span>
              <span
                className={`font-mono-num font-bold ${
                  analytics.prediction.projectedDelta >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {analytics.prediction.projectedDelta >= 0 ? '+' : ''}
                {formatMoney(analytics.prediction.projectedDelta, user.currency)}
              </span>
            </div>
          </div>
        </div>

        {/* What-If Savings Calculator */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              What-If Savings Simulator
            </h2>
            <Calculator className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-3 space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-500">
                Select Category
              </label>
              <select
                value={simCategory}
                onChange={(e) => setSimCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {expenseCats.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-500">Simulate Reduction</span>
                <span className="font-mono-num font-bold text-emerald-600">{reductionPct}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={80}
                step={5}
                value={reductionPct}
                onChange={(e) => setReductionPct(Number(e.target.value))}
                className="mt-1 w-full accent-emerald-600"
              />
            </div>
            <div className="space-y-1.5 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
              <div className="flex justify-between">
                <span className="text-slate-500">Original Monthly</span>
                <span className="font-mono-num">{formatMoney(simBaseMonthly, user.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Reduced Monthly</span>
                <span className="font-mono-num">{formatMoney(simReducedSpend, user.currency)}</span>
              </div>
              <div className="flex justify-between font-semibold text-emerald-600 dark:text-emerald-400">
                <span>6-Month Savings</span>
                <span className="font-mono-num">{formatMoney(simMonthlySaved * 6, user.currency)}</span>
              </div>
              <div className="flex justify-between font-bold text-emerald-700 dark:text-emerald-300">
                <span>12-Month Savings</span>
                <span className="font-mono-num">{formatMoney(simMonthlySaved * 12, user.currency)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 7 Chart.js Interactive Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            1. Daily Spending Bar Chart
          </h3>
          <div className="mt-3">
            {analytics.daily.length > 0 ? (
              <ChartJsCanvas config={dailyConfig} height={240} />
            ) : (
              <div className="flex h-60 items-center justify-center text-xs text-slate-400">
                No daily expenses in selected range.
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            2. Weekly Income vs Expense
          </h3>
          <div className="mt-3">
            <ChartJsCanvas config={weeklyConfig} height={240} />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            3. Monthly Income vs Expense Line Chart
          </h3>
          <div className="mt-3">
            <ChartJsCanvas config={monthlyConfig} height={240} />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            4. Category-Wise Spending Doughnut
          </h3>
          <div className="mt-3">
            {analytics.categories.length > 0 ? (
              <ChartJsCanvas config={catConfig} height={240} />
            ) : (
              <div className="flex h-60 items-center justify-center text-xs text-slate-400">
                No category data in selected range.
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            5. Savings Growth Chart
          </h3>
          <div className="mt-3">
            {analytics.savingsGrowth.length > 0 ? (
              <ChartJsCanvas config={savingsConfig} height={240} />
            ) : (
              <div className="flex h-60 items-center justify-center text-xs text-slate-400">
                Record savings goal contributions to view growth.
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            6. Yearly Spending Overview
          </h3>
          <div className="mt-3">
            <ChartJsCanvas config={yearlyConfig} height={240} />
          </div>
        </div>
      </div>

      {/* 7. Payment-Method Breakdown + Month-to-Month Comparison */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            7. Payment-Method Breakdown
          </h3>
          <div className="mt-3">
            {analytics.paymentMethods.length > 0 ? (
              <ChartJsCanvas config={pmConfig} height={250} />
            ) : (
              <div className="flex h-60 items-center justify-center text-xs text-slate-400">
                No payment method data in range.
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Month-to-Month Comparison
            </h3>
            <TrendingDown className="h-4 w-4 text-slate-400" />
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3">
            {[
              {
                label: 'Income',
                cur: analytics.comparison.currentMonth.income,
                prev: analytics.comparison.previousMonth.income,
                pct: analytics.comparison.incomeChangePct,
              },
              {
                label: 'Expenses',
                cur: analytics.comparison.currentMonth.expense,
                prev: analytics.comparison.previousMonth.expense,
                pct: analytics.comparison.expenseChangePct,
              },
              {
                label: 'Net Savings',
                cur: analytics.comparison.currentMonth.savings,
                prev: analytics.comparison.previousMonth.savings,
                pct: analytics.comparison.savingsChangePct,
              },
            ].map((m) => (
              <div
                key={m.label}
                className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <span className="text-[11px] text-slate-500">{m.label}</span>
                <div className="font-mono-num mt-1 text-sm font-bold text-slate-900 dark:text-white">
                  {formatMoney(m.cur, user.currency)}
                </div>
                <div className="font-mono-num mt-0.5 text-[11px] text-slate-500">
                  Prev: {formatMoney(m.prev, user.currency)}
                  {m.pct !== null ? ` (${m.pct >= 0 ? '+' : ''}${m.pct}%)` : ''}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {analytics.comparison.categories.map((c) => (
              <div key={c.name} className="flex items-center justify-between py-2">
                <span className="font-medium text-slate-800 dark:text-slate-200">{c.name}</span>
                <div className="font-mono-num flex items-center gap-4">
                  <span className="text-slate-500">
                    Prev {formatMoney(c.previous, user.currency)}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Now {formatMoney(c.current, user.currency)}
                  </span>
                  <span
                    className={`w-16 text-right font-semibold ${
                      (c.changePct ?? 0) <= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {c.changePct !== null ? `${c.changePct >= 0 ? '+' : ''}${c.changePct}%` : '—'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
