import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { apiFetch, formatDisplayDate, formatMoney } from '../lib/api';
import { exportReportCsv, exportReportExcel, exportReportPdf } from '../lib/export';
import type {
  AnalyticsResponse,
  DashboardResponse,
  DatePeriod,
  TransactionItem,
  UserProfile,
} from '../types';

interface ReportsPageProps {
  user: UserProfile;
  refreshKey: number;
}

export function ReportsPage({ user, refreshKey }: ReportsPageProps) {
  const [period, setPeriod] = useState<DatePeriod>('month');
  const [customStart, setCustomStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [dash, setDash] = useState<DashboardResponse | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const loadSeqRef = useRef(0);

  const loadReport = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    const qs = new URLSearchParams({ period });
    if (period === 'custom') {
      qs.set('start', customStart);
      qs.set('end', customEnd);
    }
    try {
      const [dRes, aRes, tRes] = await Promise.all([
        apiFetch<DashboardResponse>(`/api/dashboard?${qs.toString()}`),
        apiFetch<AnalyticsResponse>(`/api/analytics?${qs.toString()}`),
        apiFetch<{ transactions: TransactionItem[] }>(`/api/transactions?${qs.toString()}&pageSize=100`),
      ]);
      if (seq !== loadSeqRef.current) return;
      setDash(dRes);
      setAnalytics(aRes);
      setTransactions(tRes.transactions);
    } catch {
      // ignore transient error
    }
  }, [period, customStart, customEnd]);

  useEffect(() => {
    void loadReport();
  }, [loadReport, refreshKey]);

  const payload = dash && analytics
    ? {
        title: 'PennyWise Financial Report',
        periodLabel: `${dash.range.label} (${dash.range.start} to ${dash.range.end})`,
        currency: user.currency,
        totals: {
          income: dash.summary.income,
          expenses: dash.summary.expenses,
          netSavings: dash.summary.netSavings,
        },
        categories: dash.categoryBreakdown.filter((c) => c.spent > 0),
        paymentMethods: analytics.paymentMethods,
        transactions,
      }
    : null;

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Financial Reports &amp; Exports
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Generate daily, weekly, monthly, yearly, or custom statements and export to PDF, Excel, or CSV
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!payload}
            onClick={() => payload && exportReportPdf(payload)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700"
          >
            <FileText className="h-4 w-4" />
            Export PDF
          </button>
          <button
            type="button"
            disabled={!payload}
            onClick={() => payload && exportReportExcel(payload)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            Export Excel
          </button>
          <button
            type="button"
            disabled={!payload}
            onClick={() => payload && exportReportCsv(payload)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <Download className="h-4 w-4 text-teal-600" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <Printer className="h-4 w-4" />
            Print
          </button>
        </div>
      </div>

      {/* Period Filter */}
      <div className="no-print flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        {(
          [
            { id: 'today', label: 'Daily' },
            { id: 'week', label: 'Weekly' },
            { id: 'month', label: 'Monthly' },
            { id: 'year', label: 'Yearly' },
            { id: 'custom', label: 'Custom Range' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setPeriod(t.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              period === t.id
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
        {period === 'custom' && (
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        )}
      </div>

      {dash && analytics && (
        <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Statement Summary · {dash.range.label}
            </h2>
            <p className="text-xs text-slate-500">
              {formatDisplayDate(dash.range.start, user.date_format)} to{' '}
              {formatDisplayDate(dash.range.end, user.date_format)} · Account: {user.name}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-100 p-4 dark:border-slate-800">
              <span className="text-xs text-slate-500">Total Income</span>
              <div className="font-mono-num mt-1 text-xl font-bold text-emerald-600">
                {formatMoney(dash.summary.income, user.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-100 p-4 dark:border-slate-800">
              <span className="text-xs text-slate-500">Total Expenses</span>
              <div className="font-mono-num mt-1 text-xl font-bold text-red-600">
                {formatMoney(dash.summary.expenses, user.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-100 p-4 dark:border-slate-800">
              <span className="text-xs text-slate-500">Net Savings</span>
              <div className="font-mono-num mt-1 text-xl font-bold text-slate-900 dark:text-white">
                {formatMoney(dash.summary.netSavings, user.currency)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Category Breakdown
              </h3>
              <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {dash.categoryBreakdown
                  .filter((c) => c.spent > 0)
                  .map((c) => (
                    <div key={c.id} className="flex justify-between py-2">
                      <span>{c.name}</span>
                      <span className="font-mono-num font-semibold">
                        {formatMoney(c.spent, user.currency)} ({c.percentage}%)
                      </span>
                    </div>
                  ))}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Payment Method Breakdown
              </h3>
              <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {analytics.paymentMethods.map((p) => (
                  <div key={p.name} className="flex justify-between py-2">
                    <span>{p.name}</span>
                    <span className="font-mono-num font-semibold">
                      {formatMoney(p.amount, user.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
