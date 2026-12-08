import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  Check,
  Landmark,
  PiggyBank,
  Plus,
  Trash2,
} from 'lucide-react';
import { apiFetch, formatDisplayDate, formatMoney } from '../lib/api';
import type {
  CategoryItem,
  ChallengeItem,
  NetWorthData,
  SavingsGoalItem,
  SavingsHistoryItem,
  UserProfile,
} from '../types';

interface SavingsPageProps {
  user: UserProfile;
  categories: CategoryItem[];
  refreshKey: number;
  onDataChanged: () => void;
  onToast: (msg: string) => void;
}

export function SavingsPage({
  user,
  categories,
  refreshKey,
  onDataChanged,
  onToast,
}: SavingsPageProps) {
  const [tab, setTab] = useState<'goals' | 'challenges' | 'networth'>('goals');
  const [goals, setGoals] = useState<SavingsGoalItem[]>([]);
  const [history, setHistory] = useState<SavingsHistoryItem[]>([]);
  const [challenges, setChallenges] = useState<ChallengeItem[]>([]);
  const [netWorth, setNetWorth] = useState<NetWorthData>({
    assets: [],
    liabilities: [],
    totalAssets: 0,
    totalLiabilities: 0,
    netWorth: 0,
  });

  // Goal creation
  const [goalForm, setGoalForm] = useState({
    name: '',
    targetAmount: '',
    savedAmount: '',
    targetDate: '',
    description: '',
  });

  // Transfer amounts map
  const [transferMap, setTransferMap] = useState<Record<string, string>>({});

  // Challenge creation
  const [chalForm, setChalForm] = useState({
    title: '',
    description: '',
    categoryId: '',
    targetAmount: '2000',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
  });

  // Net worth forms
  const [assetForm, setAssetForm] = useState({ name: '', category: 'Savings', amount: '', notes: '' });
  const [liabForm, setLiabForm] = useState({ name: '', category: 'Loans', amount: '', notes: '' });
  const loadSeqRef = useRef(0);

  const loadAll = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const [sRes, cRes, nwRes] = await Promise.all([
        apiFetch<{ goals: SavingsGoalItem[]; history: SavingsHistoryItem[] }>('/api/savings'),
        apiFetch<{ challenges: ChallengeItem[] }>('/api/challenges'),
        apiFetch<NetWorthData>('/api/net-worth'),
      ]);
      if (seq !== loadSeqRef.current) return;
      setGoals(sRes.goals);
      setHistory(sRes.history);
      setChallenges(cRes.challenges);
      setNetWorth(nwRes);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshKey]);

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/savings', {
        method: 'POST',
        body: JSON.stringify({
          name: goalForm.name,
          targetAmount: Number(goalForm.targetAmount),
          savedAmount: Number(goalForm.savedAmount || 0),
          targetDate: goalForm.targetDate || null,
          description: goalForm.description,
        }),
      });
      setGoalForm({ name: '', targetAmount: '', savedAmount: '', targetDate: '', description: '' });
      onToast('Savings goal created.');
      loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create goal');
    }
  };

  const handleTransfer = async (goalId: string, type: 'deposit' | 'withdrawal') => {
    const val = Number(transferMap[goalId]);
    if (!Number.isFinite(val) || val <= 0) {
      onToast('Enter a valid amount.');
      return;
    }
    try {
      await apiFetch(`/api/savings/${goalId}/transfer`, {
        method: 'POST',
        body: JSON.stringify({ type, amount: val }),
      });
      setTransferMap((p) => ({ ...p, [goalId]: '' }));
      onToast(type === 'deposit' ? 'Money added to goal.' : 'Withdrawal recorded.');
      loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Transfer failed');
    }
  };

  const handleDeleteGoal = async (id: string) => {
    if (!window.confirm('Delete this savings goal and its history?')) return;
    await apiFetch(`/api/savings/${id}`, { method: 'DELETE' });
    onToast('Savings goal deleted.');
    loadAll();
    onDataChanged();
  };

  const handleCreateChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/challenges', {
        method: 'POST',
        body: JSON.stringify({
          ...chalForm,
          targetAmount: Number(chalForm.targetAmount || 0),
          categoryId: chalForm.categoryId || null,
        }),
      });
      setChalForm((p) => ({ ...p, title: '', description: '' }));
      onToast('No-spend challenge started.');
      loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create challenge');
    }
  };

  const handleCheckInChallenge = async (id: string) => {
    await apiFetch(`/api/challenges/${id}/log`, {
      method: 'POST',
      body: JSON.stringify({ savedAmount: 250, notes: 'Completed daily check-in' }),
    });
    onToast('Daily progress logged!');
    loadAll();
  };

  const handleCompleteChallenge = async (id: string) => {
    await apiFetch(`/api/challenges/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'completed' }),
    });
    onToast('Challenge marked completed.');
    loadAll();
  };

  const handleAddAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/net-worth/assets', {
      method: 'POST',
      body: JSON.stringify({ ...assetForm, amount: Number(assetForm.amount) }),
    });
    setAssetForm({ name: '', category: 'Savings', amount: '', notes: '' });
    onToast('Asset added.');
    loadAll();
  };

  const handleAddLiability = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/net-worth/liabilities', {
      method: 'POST',
      body: JSON.stringify({ ...liabForm, amount: Number(liabForm.amount) }),
    });
    setLiabForm({ name: '', category: 'Loans', amount: '', notes: '' });
    onToast('Liability added.');
    loadAll();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Savings Goals, Challenges &amp; Net Worth
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Goal transfers are tracked separately and never double-counted as expenses
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {(
            [
              { id: 'goals', label: 'Savings Goals' },
              { id: 'challenges', label: 'No-Spend Challenges' },
              { id: 'networth', label: 'Net Worth Calculator' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'goals' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Create Goal Form */}
            <form
              onSubmit={handleCreateGoal}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4"
            >
              <div className="flex items-center gap-2">
                <PiggyBank className="h-4 w-4 text-emerald-600" />
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  New Savings Goal
                </h2>
              </div>
              <input
                type="text"
                required
                placeholder="Goal name (e.g., Laptop, Emergency Fund)"
                value={goalForm.name}
                onChange={(e) => setGoalForm((p) => ({ ...p, name: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  required
                  min="1"
                  placeholder="Target (₹)"
                  value={goalForm.targetAmount}
                  onChange={(e) => setGoalForm((p) => ({ ...p, targetAmount: e.target.value }))}
                  className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="number"
                  min="0"
                  placeholder="Initial Saved (₹)"
                  value={goalForm.savedAmount}
                  onChange={(e) => setGoalForm((p) => ({ ...p, savedAmount: e.target.value }))}
                  className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <input
                type="date"
                value={goalForm.targetDate}
                onChange={(e) => setGoalForm((p) => ({ ...p, targetDate: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <textarea
                rows={2}
                placeholder="Description..."
                value={goalForm.description}
                onChange={(e) => setGoalForm((p) => ({ ...p, description: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Plus className="h-4 w-4" />
                Create Goal
              </button>
            </form>

            {/* Goals Grid */}
            <div className="space-y-4 lg:col-span-8">
              {goals.map((g) => (
                <div
                  key={g.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                        {g.name}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {g.description || 'Personal savings goal'}
                        {g.target_date ? ` · Target ${formatDisplayDate(g.target_date, user.date_format)}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono-num text-sm font-bold text-emerald-600 dark:text-emerald-400">
                        {g.progressPct}%
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteGoal(g.id)}
                        aria-label="Delete goal"
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                      style={{ width: `${g.progressPct}%` }}
                    />
                  </div>

                  <div className="mt-2 flex flex-wrap justify-between text-xs text-slate-600 dark:text-slate-400 font-mono-num">
                    <span>Saved: {formatMoney(g.saved, user.currency)}</span>
                    <span>Remaining: {formatMoney(g.remaining, user.currency)}</span>
                    <span>Target: {formatMoney(g.target, user.currency)}</span>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <input
                      type="number"
                      min="1"
                      placeholder="Amount (₹)"
                      value={transferMap[g.id] ?? ''}
                      onChange={(e) =>
                        setTransferMap((p) => ({ ...p, [g.id]: e.target.value }))
                      }
                      className="font-mono-num w-32 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => handleTransfer(g.id, 'deposit')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <ArrowUpRight className="h-3.5 w-3.5" />
                      Add Money
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTransfer(g.id, 'withdrawal')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <ArrowDownLeft className="h-3.5 w-3.5" />
                      Withdraw
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Savings History */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Savings Transfer History
            </h2>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {history.length === 0 ? (
                <p className="py-6 text-center text-slate-400">No savings transfers yet.</p>
              ) : (
                history.map((h) => (
                  <div key={h.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {h.goal_name}
                      </span>
                      <span className="ml-2 text-slate-500">
                        · {formatDisplayDate(h.tx_date, user.date_format)}
                      </span>
                    </div>
                    <span
                      className={`font-mono-num font-bold ${
                        h.type === 'deposit'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {h.type === 'deposit' ? '+' : '-'}
                      {formatMoney(h.amount, user.currency)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'challenges' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateChallenge}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4"
          >
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-emerald-600" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Start No-Spend Challenge
              </h2>
            </div>
            <input
              type="text"
              required
              placeholder="e.g., No unnecessary shopping for 7 days"
              value={chalForm.title}
              onChange={(e) => setChalForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <textarea
              rows={2}
              placeholder="Rules or notes..."
              value={chalForm.description}
              onChange={(e) => setChalForm((p) => ({ ...p, description: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="date"
                required
                value={chalForm.startDate}
                onChange={(e) => setChalForm((p) => ({ ...p, startDate: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="date"
                required
                value={chalForm.endDate}
                onChange={(e) => setChalForm((p) => ({ ...p, endDate: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <select
              value={chalForm.categoryId}
              onChange={(e) => setChalForm((p) => ({ ...p, categoryId: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">All Categories</option>
              {categories
                .filter((c) => c.type === 'expense')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
            <input
              type="number"
              min="0"
              placeholder="Target Savings (₹)"
              value={chalForm.targetAmount}
              onChange={(e) => setChalForm((p) => ({ ...p, targetAmount: e.target.value }))}
              className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Launch Challenge
            </button>
          </form>

          <div className="space-y-4 lg:col-span-8">
            {challenges.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">{c.title}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatDisplayDate(c.start_date, user.date_format)} to{' '}
                      {formatDisplayDate(c.end_date, user.date_format)} · {c.success_days} check-ins
                      · Saved {formatMoney(c.loggedSaved, user.currency)} /{' '}
                      {formatMoney(c.targetAmount, user.currency)}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold capitalize ${
                      c.status === 'completed'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {c.status}
                  </span>
                </div>
                {c.status === 'ongoing' && (
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCheckInChallenge(c.id)}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Log Successful Day
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCompleteChallenge(c.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Mark Completed
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'networth' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <span className="text-xs text-slate-500">Total Assets</span>
              <div className="font-mono-num mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                {formatMoney(netWorth.totalAssets, user.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <span className="text-xs text-slate-500">Total Liabilities</span>
              <div className="font-mono-num mt-1 text-2xl font-bold text-red-600 dark:text-red-400">
                {formatMoney(netWorth.totalLiabilities, user.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500">Net Worth (Assets - Liabilities)</span>
                <Landmark className="h-4 w-4 text-teal-600" />
              </div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                {formatMoney(netWorth.netWorth, user.currency)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Assets */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Assets
              </h2>
              <form onSubmit={handleAddAsset} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-4">
                <input
                  type="text"
                  required
                  placeholder="Asset name"
                  value={assetForm.name}
                  onChange={(e) => setAssetForm((p) => ({ ...p, name: e.target.value }))}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 sm:col-span-2"
                />
                <select
                  value={assetForm.category}
                  onChange={(e) => setAssetForm((p) => ({ ...p, category: e.target.value }))}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="Cash">Cash</option>
                  <option value="Savings">Savings</option>
                  <option value="Investments">Investments</option>
                  <option value="Other">Other</option>
                </select>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    required
                    min="0"
                    placeholder="₹"
                    value={assetForm.amount}
                    onChange={(e) => setAssetForm((p) => ({ ...p, amount: e.target.value }))}
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Add
                  </button>
                </div>
              </form>
              <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {netWorth.assets.map((a) => (
                  <div key={a.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-white">{a.name}</span>
                      <span className="ml-2 text-slate-400">· {a.category}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num font-bold text-emerald-600">
                        {formatMoney(a.amount, user.currency)}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/net-worth/assets/${a.id}`, { method: 'DELETE' });
                          loadAll();
                        }}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Liabilities */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Liabilities
              </h2>
              <form onSubmit={handleAddLiability} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-4">
                <input
                  type="text"
                  required
                  placeholder="Liability name"
                  value={liabForm.name}
                  onChange={(e) => setLiabForm((p) => ({ ...p, name: e.target.value }))}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 sm:col-span-2"
                />
                <select
                  value={liabForm.category}
                  onChange={(e) => setLiabForm((p) => ({ ...p, category: e.target.value }))}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="Loans">Loans</option>
                  <option value="Credit Card Dues">Credit Card Dues</option>
                  <option value="Other Debts">Other Debts</option>
                </select>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    required
                    min="0"
                    placeholder="₹"
                    value={liabForm.amount}
                    onChange={(e) => setLiabForm((p) => ({ ...p, amount: e.target.value }))}
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Add
                  </button>
                </div>
              </form>
              <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {netWorth.liabilities.map((l) => (
                  <div key={l.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-white">{l.name}</span>
                      <span className="ml-2 text-slate-400">· {l.category}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num font-bold text-red-600">
                        {formatMoney(l.amount, user.currency)}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/net-worth/liabilities/${l.id}`, { method: 'DELETE' });
                          loadAll();
                        }}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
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
