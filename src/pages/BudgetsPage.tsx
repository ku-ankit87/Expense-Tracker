import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Flame, Plus, Trash2 } from 'lucide-react';
import { BudgetSlider } from '../components/BudgetSlider';
import { apiFetch, formatMoney } from '../lib/api';
import type { BudgetItem, CategoryItem, UserProfile } from '../types';

interface BudgetsPageProps {
  user: UserProfile;
  categories: CategoryItem[];
  monthlySpent: number;
  monthlyBudget: number;
  refreshKey: number;
  onUpdateMonthlyBudget: (amount: number) => Promise<void>;
  budgetSaving: boolean;
  onDataChanged: () => void;
  onToast: (msg: string) => void;
}

export function BudgetsPage({
  user,
  categories,
  monthlySpent,
  monthlyBudget,
  refreshKey,
  onUpdateMonthlyBudget,
  budgetSaving,
  onDataChanged,
  onToast,
}: BudgetsPageProps) {
  const [budgets, setBudgets] = useState<BudgetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [periodType, setPeriodType] = useState<'weekly' | 'daily' | 'category'>('category');
  const [categoryId, setCategoryId] = useState<string>('');
  const [amount, setAmount] = useState('');
  const loadSeqRef = useRef(0);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories]
  );

  const loadBudgets = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const res = await apiFetch<{ budgets: BudgetItem[] }>('/api/budgets');
      if (seq !== loadSeqRef.current) return;
      setBudgets(res.budgets);
      setHasLoadedOnce(true);
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadBudgets();
  }, [loadBudgets, refreshKey]);

  useEffect(() => {
    if (!categoryId && expenseCategories.length > 0) {
      setCategoryId(String(expenseCategories[0].id));
    }
  }, [categoryId, expenseCategories]);

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/budgets', {
        method: 'POST',
        body: JSON.stringify({
          periodType,
          categoryId: periodType === 'category' ? categoryId : null,
          amount: Number(amount),
          alertThresholdPct: 80,
        }),
      });
      setAmount('');
      onToast('Budget saved.');
      loadBudgets();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save budget');
    }
  };

  const handleDeleteBudget = async (id: string) => {
    await apiFetch(`/api/budgets/${id}`, { method: 'DELETE' });
    onToast('Budget removed.');
    loadBudgets();
    onDataChanged();
  };

  const alerts = budgets.filter((b) => b.percentage >= b.alert_threshold_pct);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Budget Management
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Set overall monthly, weekly, daily, and category-specific limits with automated 80% &amp; overrun alerts
        </p>
      </div>

      {/* Interactive Uiverse.io Monthly Budget Slider */}
      <BudgetSlider
        budget={monthlyBudget}
        spent={monthlySpent}
        currency={user.currency}
        saving={budgetSaving}
        onCommit={onUpdateMonthlyBudget}
      />

      {/* Active Budget Alerts */}
      {alerts.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
          <div className="text-xs font-bold text-amber-800 dark:text-amber-300">
            Active Budget Warnings ({alerts.length})
          </div>
          <div className="mt-2 space-y-1.5">
            {alerts.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between text-xs text-amber-900 dark:text-amber-200"
              >
                <span>
                  {a.period_type === 'category'
                    ? `${a.category_name} Category`
                    : `${a.period_type.charAt(0).toUpperCase() + a.period_type.slice(1)} Budget`}{' '}
                  is at {a.percentage.toFixed(1)}%
                </span>
                <span className="font-mono-num font-semibold">
                  {formatMoney(a.spent, user.currency)} / {formatMoney(a.amount, user.currency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Create / Update Budget Form */}
        <form
          onSubmit={handleSaveBudget}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4"
        >
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-emerald-600" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Add / Update Budget
            </h2>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Budget Scope
            </label>
            <select
              value={periodType}
              onChange={(e) => setPeriodType(e.target.value as 'weekly' | 'daily' | 'category')}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="category">Category Budget (Monthly)</option>
              <option value="weekly">Weekly Overall Budget</option>
              <option value="daily">Daily Spending Limit</option>
            </select>
          </div>

          {periodType === 'category' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Expense Category
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {expenseCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Budget Limit (₹)
            </label>
            <input
              type="number"
              required
              min="1"
              step="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g., 5000"
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <button
            type="submit"
            className="w-full rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Save Budget Cap
          </button>
        </form>

        {/* Budget Progress Cards */}
        <div className="space-y-3 lg:col-span-8">
          {loading && !hasLoadedOnce ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-400 dark:border-slate-800 dark:bg-slate-900">
              Loading budgets...
            </div>
          ) : (
            budgets.map((b) => {
              const title =
                b.period_type === 'category'
                  ? `${b.category_name} Budget`
                  : `${b.period_type.charAt(0).toUpperCase() + b.period_type.slice(1)} Overall Budget`;
              const barColor =
                b.percentage >= 100
                  ? 'bg-red-600'
                  : b.percentage >= 75
                  ? 'bg-amber-500'
                  : 'bg-emerald-600';
              const statusColor =
                b.percentage >= 100
                  ? 'text-red-600 dark:text-red-400'
                  : b.percentage >= 75
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400';

              return (
                <div
                  key={b.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {title}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold ${statusColor}`}>
                        {b.percentage >= 100 ? (
                          <Flame className="h-3.5 w-3.5" />
                        ) : b.percentage >= 75 ? (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        {b.status}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="font-mono-num text-xs text-slate-600 dark:text-slate-300">
                        {formatMoney(b.spent, user.currency)} / {formatMoney(b.amount, user.currency)} (
                        {b.percentage}%)
                      </span>
                      {b.period_type !== 'monthly' && (
                        <button
                          type="button"
                          onClick={() => handleDeleteBudget(b.id)}
                          aria-label="Delete budget"
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${Math.min(100, b.percentage)}%` }}
                    />
                  </div>

                  <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {b.remaining >= 0
                      ? `${formatMoney(b.remaining, user.currency)} remaining`
                      : `Exceeded by ${formatMoney(Math.abs(b.remaining), user.currency)}`}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
