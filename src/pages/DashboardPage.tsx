import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  CreditCard,
  Image as ImageIcon,
  PiggyBank,
  Plus,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { ChartConfiguration } from 'chart.js';
import { BudgetSlider } from '../components/BudgetSlider';
import { ChartJsCanvas } from '../components/ChartJsCanvas';
import { SpendingRing } from '../components/SpendingRing';
import { formatDisplayDate, formatMoney } from '../lib/api';
import { DynamicIcon, PaymentMethodIcon } from '../lib/icons';
import type {
  AnalyticsResponse,
  DashboardResponse,
  DatePeriod,
  NavSection,
  TransactionItem,
  UserProfile,
} from '../types';

interface DashboardPageProps {
  user: UserProfile;
  dashboard: DashboardResponse | null;
  analytics: AnalyticsResponse | null;
  loading: boolean;
  period: DatePeriod;
  customStart: string;
  customEnd: string;
  onChangePeriod: (p: DatePeriod) => void;
  onChangeCustomRange: (start: string, end: string) => void;
  onUpdateMonthlyBudget: (amount: number) => Promise<void>;
  budgetSaving: boolean;
  onAddTransaction: (type: 'expense' | 'income') => void;
  onEditTransaction: (tx: TransactionItem) => void;
  onNavigate: (section: NavSection) => void;
}

export function DashboardPage({
  user,
  dashboard,
  analytics,
  loading,
  period,
  customStart,
  customEnd,
  onChangePeriod,
  onChangeCustomRange,
  onUpdateMonthlyBudget,
  budgetSaving,
  onAddTransaction,
  onEditTransaction,
  onNavigate,
}: DashboardPageProps) {
  const [chartTab, setChartTab] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('daily');
  const isDark = user.theme === 'dark';
  const gridColor = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.06)';
  const tickColor = isDark ? '#94a3b8' : '#64748b';

  const primaryChartConfig = useMemo<ChartConfiguration>(() => {
    if (!analytics) {
      return { type: 'bar', data: { labels: [], datasets: [] } };
    }

    if (chartTab === 'daily') {
      return {
        type: 'bar',
        data: {
          labels: analytics.daily.map((d) => d.date.slice(5)),
          datasets: [
            {
              label: 'Daily Spending',
              data: analytics.daily.map((d) => d.amount),
              backgroundColor: 'rgba(234, 88, 12, 0.85)',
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
      };
    }

    if (chartTab === 'weekly') {
      return {
        type: 'bar',
        data: {
          labels: analytics.weekly.map((w) => w.week),
          datasets: [
            {
              label: 'Income',
              data: analytics.weekly.map((w) => w.income),
              backgroundColor: 'rgba(5, 150, 105, 0.85)',
              borderRadius: 6,
            },
            {
              label: 'Expenses',
              data: analytics.weekly.map((w) => w.expense),
              backgroundColor: 'rgba(220, 38, 38, 0.82)',
              borderRadius: 6,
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
      };
    }

    if (chartTab === 'monthly') {
      return {
        type: 'line',
        data: {
          labels: analytics.monthly.map((m) => m.month),
          datasets: [
            {
              label: 'Income',
              data: analytics.monthly.map((m) => m.income),
              borderColor: '#059669',
              backgroundColor: 'rgba(5, 150, 105, 0.14)',
              fill: true,
              tension: 0.32,
            },
            {
              label: 'Expenses',
              data: analytics.monthly.map((m) => m.expense),
              borderColor: '#dc2626',
              backgroundColor: 'rgba(220, 38, 38, 0.1)',
              fill: true,
              tension: 0.32,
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
      };
    }

    return {
      type: 'bar',
      data: {
        labels: analytics.yearly.map((y) => y.label),
        datasets: [
          {
            label: 'Yearly Monthly Spending',
            data: analytics.yearly.map((y) => y.amount),
            backgroundColor: 'rgba(13, 148, 136, 0.85)',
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
    };
  }, [analytics, chartTab, gridColor, tickColor]);

  const doughnutConfig = useMemo<ChartConfiguration>(() => {
    const cats = analytics?.categories ?? [];
    return {
      type: 'doughnut',
      data: {
        labels: cats.map((c) => c.name),
        datasets: [
          {
            data: cats.map((c) => c.amount),
            backgroundColor: cats.map((c) => c.color),
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '66%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: tickColor, boxWidth: 10, padding: 12 },
          },
        },
      },
    };
  }, [analytics, tickColor]);

  if (loading && !dashboard) {
    return (
      <div className="space-y-6">
        <div className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
      </div>
    );
  }

  if (!dashboard) return null;

  const { summary, categoryBreakdown, recentTransactions, range } = dashboard;
  const dailyPct =
    summary.dailyLimit > 0 ? Math.min(100, (summary.todaySpent / summary.dailyLimit) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* MAIN HERO SECTION – SPENDING OVERVIEW */}
      <section className="rounded-2xl border border-slate-200/90 bg-white/90 p-5 shadow-xs backdrop-blur-md transition-colors dark:border-slate-800/90 dark:bg-slate-900/90 sm:p-7">
        {/* Top Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white sm:text-xl">
              Spending Overview
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {range.label} · {formatDisplayDate(range.start, user.date_format)} to{' '}
              {formatDisplayDate(range.end, user.date_format)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: 'week', label: 'This Week' },
                  { id: 'month', label: 'This Month' },
                  { id: 'year', label: 'This Year' },
                  { id: 'custom', label: 'Custom' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangePeriod(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    period === tab.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {period === 'custom' && (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => onChangeCustomRange(e.target.value, customEnd)}
                  aria-label="Custom start date"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <span className="text-xs text-slate-400">to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => onChangeCustomRange(customStart, e.target.value)}
                  aria-label="Custom end date"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            )}
          </div>
        </div>

        {/* Centerpiece Visualization + Key Budget Breakdown */}
        <div className="mt-6 grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
          <div className="flex justify-center lg:col-span-5">
            <SpendingRing
              spent={summary.spent}
              budget={summary.budget}
              percentage={summary.spendingPercentage}
              remaining={summary.remainingBudget}
              periodLabel={range.label}
              currency={user.currency}
            />
          </div>

          <div className="space-y-5 lg:col-span-7">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {period === 'month' ? 'Monthly Budget' : `${range.label} Budget`}
                </span>
                <div className="font-mono-num mt-1.5 text-xl font-bold text-slate-900 dark:text-white">
                  {formatMoney(summary.budget, user.currency)}
                </div>
                <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                  Allocated cap
                </span>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Total Spent
                </span>
                <div className="font-mono-num mt-1.5 text-xl font-bold text-red-600 dark:text-red-400">
                  {formatMoney(summary.spent, user.currency)}
                </div>
                <span className="font-mono-num mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                  {summary.spendingPercentage.toFixed(2)}% used
                </span>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Remaining Budget
                </span>
                <div
                  className={`font-mono-num mt-1.5 text-xl font-bold ${
                    summary.remainingBudget >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {formatMoney(summary.remainingBudget, user.currency)}
                </div>
                <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                  {summary.remainingBudget >= 0 ? 'Available to spend' : 'Over allocated cap'}
                </span>
              </div>
            </div>

            {/* Daily spending limit bar */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-800/30">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Today&apos;s Spending Limit
                </span>
                <span className="font-mono-num text-slate-600 dark:text-slate-300">
                  {formatMoney(summary.todaySpent, user.currency)} /{' '}
                  {formatMoney(summary.dailyLimit, user.currency)} ({dailyPct.toFixed(1)}%)
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    summary.todaySpent > summary.dailyLimit
                      ? 'bg-red-600'
                      : dailyPct >= 80
                      ? 'bg-amber-500'
                      : 'bg-emerald-600'
                  }`}
                  style={{ width: `${Math.min(100, dailyPct)}%` }}
                />
              </div>
            </div>

            {/* Quick actions */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onAddTransaction('expense')}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                Add Expense
              </button>
              <button
                type="button"
                onClick={() => onAddTransaction('income')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4 text-emerald-600" />
                Record Income
              </button>
              <button
                type="button"
                onClick={() => onNavigate('budgets')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400 whitespace-nowrap shrink-0"
              >
                Manage Budgets <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4 SECONDARY FINANCIAL CARDS */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-xl border border-slate-200/90 bg-white/90 p-5 backdrop-blur-md transition-colors dark:border-slate-800/90 dark:bg-slate-900/90"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Income
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">
              <ArrowUpRight className="h-4 w-4" />
            </div>
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            {formatMoney(summary.income, user.currency)}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs">
            <span className="text-slate-500 dark:text-slate-400">{range.label}</span>
            {summary.incomeChangePct !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-mono-num font-semibold ${
                    summary.incomeChangePct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {summary.incomeChangePct >= 0 ? '+' : ''}
                  {summary.incomeChangePct}% vs prev
                </span>
              </>
            )}
          </div>
        </motion.div>

        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-xl border border-slate-200/90 bg-white/90 p-5 backdrop-blur-md transition-colors dark:border-slate-800/90 dark:bg-slate-900/90"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Expenses
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400">
              <ArrowDownRight className="h-4 w-4" />
            </div>
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            {formatMoney(summary.expenses, user.currency)}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs">
            <span className="text-slate-500 dark:text-slate-400">{summary.txCount} records</span>
            {summary.expenseChangePct !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-mono-num font-semibold ${
                    summary.expenseChangePct <= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {summary.expenseChangePct >= 0 ? '+' : ''}
                  {summary.expenseChangePct}% vs prev
                </span>
              </>
            )}
          </div>
        </motion.div>

        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-xl border border-slate-200/90 bg-white/90 p-5 backdrop-blur-md transition-colors dark:border-slate-800/90 dark:bg-slate-900/90"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Remaining Balance
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-50 text-teal-600 dark:bg-teal-950/50 dark:text-teal-400">
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            {formatMoney(summary.remainingBalance, user.currency)}
          </div>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Opening balance + net cashflow
          </p>
        </motion.div>

        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-xl border border-slate-200/90 bg-white/90 p-5 backdrop-blur-md transition-colors dark:border-slate-800/90 dark:bg-slate-900/90"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Savings
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">
              <PiggyBank className="h-4 w-4" />
            </div>
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-400">
            {formatMoney(summary.netSavings, user.currency)}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono-num font-medium">{summary.savingsRate}% rate</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">
              Goals: {formatMoney(summary.savingsGoalsTotal, user.currency)}
            </span>
          </div>
        </motion.div>
      </section>

      {/* INTERACTIVE UIVERSE MONTHLY BUDGET SLIDER */}
      <BudgetSlider
        compact
        budget={summary.monthlyBudget}
        spent={summary.spent}
        currency={user.currency}
        saving={budgetSaving}
        onCommit={onUpdateMonthlyBudget}
      />

      {/* CHARTS ANALYTICS SECTION */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Cashflow &amp; Spending Trends
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real-time database records across views
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setChartTab(t)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition-colors ${
                    chartTab === t
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {analytics &&
          ((chartTab === 'daily' && analytics.daily.length === 0) ||
            (chartTab === 'weekly' && analytics.weekly.length === 0) ||
            (chartTab === 'monthly' && analytics.monthly.length === 0)) ? (
            <div className="flex h-60 flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
              <TrendingDown className="mb-2 h-6 w-6 text-slate-400" />
              No transactions recorded for this timeframe yet.
            </div>
          ) : (
            <ChartJsCanvas config={primaryChartConfig} height={260} />
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 xl:col-span-4">
          <div className="flex items-center justify-between pb-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Category Split
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{range.label}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              All 7 Charts
            </button>
          </div>
          {analytics && analytics.categories.length > 0 ? (
            <ChartJsCanvas config={doughnutConfig} height={260} />
          ) : (
            <div className="flex h-60 flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
              <TrendingUp className="mb-2 h-6 w-6 text-slate-400" />
              No category expenses in {range.label}.
            </div>
          )}
        </div>
      </section>

      {/* CATEGORY BREAKDOWN + RECENT TRANSACTIONS */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Category-wise spending breakdown */}
        <div className="rounded-2xl border border-slate-200/90 bg-white/90 p-5 backdrop-blur-md dark:border-slate-800/90 dark:bg-slate-900/90 xl:col-span-5">
          <div className="flex items-center justify-between pb-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Category Breakdown
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Expense share for {range.label}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              Manage Categories
            </button>
          </div>

          <div className="space-y-3">
            {categoryBreakdown.slice(0, 8).map((cat) => (
              <div key={cat.id} className="group space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2.5 font-medium text-slate-800 dark:text-slate-200">
                    <span
                      className="flex h-6 w-6 items-center justify-center rounded-md shrink-0 transition-transform duration-150 group-hover:scale-105"
                      style={{
                        backgroundColor: `${cat.color}1a`,
                        color: cat.color,
                      }}
                    >
                      <DynamicIcon name={cat.icon} className="h-3.5 w-3.5" />
                    </span>
                    <span>{cat.name}</span>
                  </div>
                  <div className="font-mono-num flex items-center gap-2 text-slate-700 dark:text-slate-300">
                    <span>{formatMoney(cat.spent, user.currency)}</span>
                    <span className="w-12 text-right text-slate-400">{cat.percentage}%</span>
                  </div>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                    className="h-full origin-left rounded-full"
                    style={{
                      width: `${Math.min(100, cat.percentage)}%`,
                      backgroundColor: cat.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Recent transactions */}
        <div className="rounded-2xl border border-slate-200/90 bg-white/90 p-5 backdrop-blur-md dark:border-slate-800/90 dark:bg-slate-900/90 xl:col-span-7">
          <div className="flex items-center justify-between pb-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Recent Transactions
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Latest activity in {range.label}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              View All <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recentTransactions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <CreditCard className="mb-2 h-7 w-7 text-slate-400" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No transactions in {range.label}
              </p>
              <button
                type="button"
                onClick={() => onAddTransaction('expense')}
                className="mt-3 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Log First Entry
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentTransactions.map((tx, idx) => (
                <motion.button
                  key={tx.id}
                  type="button"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, delay: Math.min(idx * 0.03, 0.18) }}
                  whileHover={{ x: 3 }}
                  onClick={() => onEditTransaction(tx)}
                  className="flex w-full items-center justify-between gap-4 py-3 text-left transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40 px-2 rounded-lg"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                      style={{
                        backgroundColor: `${tx.category_color || '#059669'}18`,
                        color: tx.category_color || '#059669',
                      }}
                    >
                      <DynamicIcon name={tx.category_icon} className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 truncate text-sm font-semibold text-slate-900 dark:text-white">
                        <span className="truncate">{tx.title}</span>
                        {Boolean(tx.has_photo || tx.photo_id || tx.receipt_id) && (
                          <ImageIcon
                            className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                            aria-label="Has saved photo"
                          />
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <span>{tx.category_name}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDisplayDate(tx.tx_date, user.date_format)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <PaymentMethodIcon name={tx.payment_method_name} className="h-3 w-3" />
                          {tx.payment_method_name}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono-num text-sm font-bold ${
                        tx.type === 'income'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : '-'}
                      {formatMoney(tx.amount, user.currency)}
                    </div>
                    <span className="text-[11px] capitalize text-slate-400">{tx.type}</span>
                  </div>
                </motion.button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
