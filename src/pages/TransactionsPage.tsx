import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Image as ImageIcon,
  Pencil,
  Plus,
  Repeat,
  Search,
  Trash2,
} from 'lucide-react';
import { apiFetch, formatDisplayDate, formatMoney } from '../lib/api';
import { DynamicIcon, PaymentMethodIcon } from '../lib/icons';
import type {
  CategoryItem,
  DatePeriod,
  PaymentMethodItem,
  RecurringItem,
  TransactionItem,
  UserProfile,
} from '../types';

interface TransactionsPageProps {
  user: UserProfile;
  categories: CategoryItem[];
  paymentMethods: PaymentMethodItem[];
  refreshKey: number;
  externalSearch?: string;
  onAddTransaction: (type: 'expense' | 'income') => void;
  onEditTransaction: (tx: TransactionItem) => void;
  onDataChanged: () => void;
  onToast: (msg: string) => void;
}

export function TransactionsPage({
  user,
  categories,
  paymentMethods,
  refreshKey,
  externalSearch = '',
  onAddTransaction,
  onEditTransaction,
  onDataChanged,
  onToast,
}: TransactionsPageProps) {
  const [activeTab, setActiveTab] = useState<'ledger' | 'recurring'>('ledger');

  // Filters
  const [period, setPeriod] = useState<DatePeriod | 'all'>('month');
  const [customStart, setCustomStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [type, setType] = useState<'all' | 'expense' | 'income'>('all');
  const [categoryId, setCategoryId] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [search, setSearch] = useState(externalSearch);
  const [debouncedQuery, setDebouncedQuery] = useState({
    search: externalSearch,
    minAmount: '',
    maxAmount: '',
  });
  const [sortBy, setSortBy] = useState<'date' | 'amount'>('date');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (externalSearch !== undefined) {
      setSearch(externalSearch);
      setPage(1);
    }
  }, [externalSearch]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery({ search, minAmount, maxAmount });
    }, 150);
    return () => clearTimeout(timer);
  }, [search, minAmount, maxAmount]);

  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [totals, setTotals] = useState({ income: 0, expenses: 0, netBalance: 0, count: 0 });
  const [totalPages, setTotalPages] = useState(1);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loading, setLoading] = useState(true);
  const txSeqRef = useRef(0);

  // Recurring bills state
  const [recurring, setRecurring] = useState<RecurringItem[]>([]);
  const [recForm, setRecForm] = useState({
    title: '',
    amount: '',
    frequency: 'monthly',
    dueDate: new Date().toISOString().slice(0, 10),
    categoryId: String(categories.find((c) => c.type === 'expense')?.id ?? ''),
    paymentMethodId: String(paymentMethods[0]?.id ?? ''),
  });

  const loadTransactions = useCallback(async () => {
    const seq = ++txSeqRef.current;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        period,
        type,
        sortBy,
        sortDir,
        page: String(page),
        pageSize: '12',
      });
      if (period === 'custom') {
        qs.set('start', customStart);
        qs.set('end', customEnd);
      }
      if (categoryId) qs.set('categoryId', categoryId);
      if (paymentMethodId) qs.set('paymentMethodId', paymentMethodId);
      if (debouncedQuery.minAmount) qs.set('minAmount', debouncedQuery.minAmount);
      if (debouncedQuery.maxAmount) qs.set('maxAmount', debouncedQuery.maxAmount);
      if (debouncedQuery.search.trim()) qs.set('search', debouncedQuery.search.trim());

      const res = await apiFetch<{
        transactions: TransactionItem[];
        totals: { income: number; expenses: number; netBalance: number; count: number };
        pagination: { totalPages: number };
      }>(`/api/transactions?${qs.toString()}`);

      if (seq !== txSeqRef.current) return;
      setTransactions(res.transactions);
      setTotals(res.totals);
      setTotalPages(res.pagination.totalPages);
      setHasLoadedOnce(true);
    } finally {
      if (seq === txSeqRef.current) {
        setLoading(false);
      }
    }
  }, [
    period,
    customStart,
    customEnd,
    type,
    categoryId,
    paymentMethodId,
    debouncedQuery,
    sortBy,
    sortDir,
    page,
  ]);

  const loadRecurring = useCallback(async () => {
    try {
      const res = await apiFetch<{ recurring: RecurringItem[] }>('/api/recurring');
      setRecurring(res.recurring);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions, refreshKey]);

  useEffect(() => {
    void loadRecurring();
  }, [loadRecurring, refreshKey]);

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this transaction permanently?')) return;
    await apiFetch(`/api/transactions/${id}`, { method: 'DELETE' });
    onToast('Transaction deleted.');
    onDataChanged();
  };

  const handleAddRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/recurring', {
        method: 'POST',
        body: JSON.stringify({
          ...recForm,
          amount: Number(recForm.amount),
          categoryId: recForm.categoryId || categories.find((c) => c.type === 'expense')?.id || '',
          paymentMethodId: recForm.paymentMethodId || paymentMethods[0]?.id || '',
        }),
      });
      setRecForm((p) => ({ ...p, title: '', amount: '' }));
      onToast('Recurring bill created.');
      loadRecurring();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create recurring bill');
    }
  };

  const handlePayRecurring = async (id: string) => {
    try {
      await apiFetch(`/api/recurring/${id}/pay`, { method: 'POST' });
      onToast('Recurring bill paid and recorded.');
      loadRecurring();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not pay bill');
    }
  };

  const handleDeleteRecurring = async (id: string) => {
    await apiFetch(`/api/recurring/${id}`, { method: 'DELETE' });
    onToast('Recurring bill removed.');
    loadRecurring();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Transactions &amp; Recurring Bills
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Search, filter, sort, and manage all income, expenses, and recurring obligations
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('ledger')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'ledger'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Complete History
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('recurring')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'recurring'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Recurring Bills ({recurring.length})
            </button>
          </div>
          <button
            type="button"
            onClick={() => onAddTransaction('expense')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Add Expense
          </button>
          <button
            type="button"
            onClick={() => onAddTransaction('income')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <Plus className="h-4 w-4 text-emerald-600" />
            Add Income
          </button>
        </div>
      </div>

      {activeTab === 'ledger' ? (
        <>
          {/* Summary strip */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <span className="text-xs text-slate-500 dark:text-slate-400">Total Income</span>
              <div className="font-mono-num mt-1 text-lg font-bold text-emerald-600 dark:text-emerald-400">
                {formatMoney(totals.income, user.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <span className="text-xs text-slate-500 dark:text-slate-400">Total Expenses</span>
              <div className="font-mono-num mt-1 text-lg font-bold text-red-600 dark:text-red-400">
                {formatMoney(totals.expenses, user.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <span className="text-xs text-slate-500 dark:text-slate-400">Net Balance</span>
              <div className="font-mono-num mt-1 text-lg font-bold text-slate-900 dark:text-white">
                {formatMoney(totals.netBalance, user.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <span className="text-xs text-slate-500 dark:text-slate-400">Transactions</span>
              <div className="font-mono-num mt-1 text-lg font-bold text-slate-900 dark:text-white">
                {totals.count}
              </div>
            </div>
          </div>

          {/* Comprehensive Filters */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
              <div className="relative xl:col-span-2">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search title, notes, category..."
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <select
                value={period}
                onChange={(e) => {
                  setPeriod(e.target.value as DatePeriod | 'all');
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="all">All Time</option>
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="last7">Last 7 Days</option>
                <option value="last30">Last 30 Days</option>
                <option value="week">This Week</option>
                <option value="month">This Month</option>
                <option value="last_month">Last Month</option>
                <option value="year">This Year</option>
                <option value="custom">Custom Range</option>
              </select>

              <select
                value={type}
                onChange={(e) => {
                  setType(e.target.value as 'all' | 'expense' | 'income');
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="all">All Types</option>
                <option value="expense">Expenses Only</option>
                <option value="income">Income Only</option>
              </select>

              <select
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.type})
                  </option>
                ))}
              </select>

              <select
                value={paymentMethodId}
                onChange={(e) => {
                  setPaymentMethodId(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="">All Methods</option>
                {paymentMethods.map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {pm.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3">
              {period === 'custom' && (
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <span className="text-xs text-slate-400">to</span>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              )}

              <input
                type="number"
                placeholder="Min ₹"
                value={minAmount}
                onChange={(e) => {
                  setMinAmount(e.target.value);
                  setPage(1);
                }}
                className="font-mono-num w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="number"
                placeholder="Max ₹"
                value={maxAmount}
                onChange={(e) => {
                  setMaxAmount(e.target.value);
                  setPage(1);
                }}
                className="font-mono-num w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <select
                value={`${sortBy}:${sortDir}`}
                onChange={(e) => {
                  const [b, d] = e.target.value.split(':');
                  setSortBy(b as 'date' | 'amount');
                  setSortDir(d as 'desc' | 'asc');
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="date:desc">Newest First</option>
                <option value="date:asc">Oldest First</option>
                <option value="amount:desc">Highest Amount</option>
                <option value="amount:asc">Lowest Amount</option>
              </select>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Title</th>
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold">Method</th>
                    <th className="px-4 py-3 text-right font-semibold">Amount</th>
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {loading && !hasLoadedOnce ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                        Loading transactions...
                      </td>
                    </tr>
                  ) : transactions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                        No transactions match your filters.
                      </td>
                    </tr>
                  ) : (
                    transactions.map((tx) => (
                      <tr
                        key={tx.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                              style={{
                                backgroundColor: `${tx.category_color || '#059669'}18`,
                                color: tx.category_color || '#059669',
                              }}
                            >
                              <DynamicIcon name={tx.category_icon} className="h-3.5 w-3.5" />
                            </span>
                            <div>
                              <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                                <span>{tx.title}</span>
                                {Boolean(tx.has_photo || tx.photo_id || tx.receipt_id) && (
                                  <button
                                    type="button"
                                    onClick={() => onEditTransaction(tx)}
                                    title="Has saved photo — click to view"
                                    aria-label="View transaction photo"
                                    className="inline-flex items-center text-emerald-600 hover:text-emerald-700 dark:text-emerald-400"
                                  >
                                    <ImageIcon className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                              {tx.notes && (
                                <div className="max-w-xs truncate text-[11px] text-slate-400">
                                  {tx.notes}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                          {tx.category_name}
                        </td>
                        <td className="font-mono-num px-4 py-3 text-slate-600 dark:text-slate-400">
                          {formatDisplayDate(tx.tx_date, user.date_format)}
                          {tx.tx_time ? ` · ${tx.tx_time}` : ''}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1.5">
                            <PaymentMethodIcon name={tx.payment_method_name} className="h-3.5 w-3.5" />
                            {tx.payment_method_name}
                          </span>
                        </td>
                        <td
                          className={`font-mono-num px-4 py-3 text-right font-bold ${
                            tx.type === 'income'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {tx.type === 'income' ? '+' : '-'}
                          {formatMoney(tx.amount, user.currency)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditTransaction(tx)}
                              aria-label="Edit transaction"
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(tx.id)}
                              aria-label="Delete transaction"
                              className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-slate-800">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="rounded-md border border-slate-200 px-3 py-1 disabled:opacity-40 dark:border-slate-700"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-md border border-slate-200 px-3 py-1 disabled:opacity-40 dark:border-slate-700"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        /* Recurring Bills Section */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleAddRecurring}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4"
          >
            <div className="flex items-center gap-2">
              <Repeat className="h-4 w-4 text-emerald-600" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Add Recurring Bill
              </h2>
            </div>

            <input
              type="text"
              required
              placeholder="Bill name (e.g., Internet, Rent)"
              value={recForm.title}
              onChange={(e) => setRecForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                required
                min="1"
                step="0.01"
                placeholder="Amount (₹)"
                value={recForm.amount}
                onChange={(e) => setRecForm((p) => ({ ...p, amount: e.target.value }))}
                className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <select
                value={recForm.frequency}
                onChange={(e) => setRecForm((p) => ({ ...p, frequency: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            <input
              type="date"
              required
              value={recForm.dueDate}
              onChange={(e) => setRecForm((p) => ({ ...p, dueDate: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={recForm.categoryId}
                onChange={(e) => setRecForm((p) => ({ ...p, categoryId: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {categories
                  .filter((c) => c.type === 'expense')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
              <select
                value={recForm.paymentMethodId}
                onChange={(e) => setRecForm((p) => ({ ...p, paymentMethodId: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {paymentMethods.map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {pm.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Save Recurring Bill
            </button>
          </form>

          <div className="space-y-3 lg:col-span-8">
            {recurring.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                No recurring bills configured yet.
              </div>
            ) : (
              recurring.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">
                      {r.title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="capitalize">{r.frequency}</span>
                      <span aria-hidden="true">·</span>
                      <span>Due {formatDisplayDate(r.due_date, user.date_format)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{r.payment_method_name}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          r.status === 'paid'
                            ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                            : 'font-semibold text-amber-600 dark:text-amber-400'
                        }
                      >
                        {r.status === 'paid' ? 'Paid for current cycle' : 'Unpaid'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono-num text-sm font-bold text-slate-900 dark:text-white">
                      {formatMoney(r.amount, user.currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePayRecurring(r.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Paid
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRecurring(r.id)}
                      aria-label="Delete recurring bill"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
