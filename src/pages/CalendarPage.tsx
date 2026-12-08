import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { apiFetch, formatDisplayDate, formatMoney } from '../lib/api';
import type { TransactionItem, UserProfile } from '../types';

interface CalendarPageProps {
  user: UserProfile;
  refreshKey: number;
}

interface DaySummary {
  spent: number;
  income: number;
  transactions: TransactionItem[];
}

export function CalendarPage({ user, refreshKey }: CalendarPageProps) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [daysData, setDaysData] = useState<Record<string, DaySummary>>({});
  const [selectedDate, setSelectedDate] = useState<string>(now.toISOString().slice(0, 10));
  const loadSeqRef = useRef(0);

  const loadCalendar = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const res = await apiFetch<{ days: Record<string, DaySummary> }>(
        `/api/calendar?year=${year}&month=${month}`
      );
      if (seq !== loadSeqRef.current) return;
      setDaysData(res.days);
    } catch {
      // ignore transient error
    }
  }, [year, month]);

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar, refreshKey]);

  const prevMonth = () => {
    if (month === 1) {
      setMonth(12);
      setYear((y) => y - 1);
    } else {
      setMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (month === 12) {
      setMonth(1);
      setYear((y) => y + 1);
    } else {
      setMonth((m) => m + 1);
    }
  };

  const firstDayWeekday = (new Date(year, month - 1, 1).getDay() + 6) % 7; // Mon=0
  const daysInMonth = new Date(year, month, 0).getDate();
  const monthLabel = new Date(year, month - 1, 1).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const cells: Array<{ day: number | null; iso?: string }> = [];
  for (let i = 0; i < firstDayWeekday; i++) cells.push({ day: null });
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({ day: d, iso });
  }

  const selectedSummary = daysData[selectedDate];
  const dailyThreshold = user.dailyLimit || 1500;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Expense Calendar
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Click any date to inspect daily transactions · Indicators: Low, Medium, High spending
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={prevMonth}
            aria-label="Previous month"
            className="rounded-lg border border-slate-200 bg-white p-2 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="font-display min-w-36 text-center text-sm font-bold text-slate-900 dark:text-white">
            {monthLabel}
          </span>
          <button
            type="button"
            onClick={nextMonth}
            aria-label="Next month"
            className="rounded-lg border border-slate-200 bg-white p-2 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 xl:col-span-8">
          <div className="grid grid-cols-7 gap-2 pb-2 text-center text-xs font-semibold text-slate-500">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-2">
            {cells.map((cell, idx) => {
              if (!cell.day || !cell.iso) {
                return <div key={idx} className="h-20 rounded-xl bg-slate-50/40 dark:bg-slate-800/20" />;
              }
              const info = daysData[cell.iso];
              const spent = info?.spent ?? 0;
              const isSelected = selectedDate === cell.iso;

              let levelLabel = '';
              let levelTone = 'border-slate-200 dark:border-slate-800';
              if (spent > 0) {
                if (spent >= dailyThreshold) {
                  levelLabel = 'High';
                  levelTone =
                    'border-red-300 bg-red-50/70 dark:border-red-900/60 dark:bg-red-950/30';
                } else if (spent >= dailyThreshold * 0.5) {
                  levelLabel = 'Medium';
                  levelTone =
                    'border-amber-300 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/25';
                } else {
                  levelLabel = 'Low';
                  levelTone =
                    'border-emerald-300 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/25';
                }
              }

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setSelectedDate(cell.iso!)}
                  className={`flex h-20 flex-col justify-between rounded-xl border p-2 text-left transition-all ${levelTone} ${
                    isSelected ? 'ring-2 ring-emerald-600' : 'hover:border-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <span>{cell.day}</span>
                    {levelLabel && (
                      <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        {levelLabel}
                      </span>
                    )}
                  </div>
                  {spent > 0 ? (
                    <div className="font-mono-num truncate text-[11px] font-bold text-slate-900 dark:text-white">
                      {formatMoney(spent, user.currency)}
                    </div>
                  ) : (
                    <div className="text-[10px] text-slate-400">—</div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Date Details */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 xl:col-span-4">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {formatDisplayDate(selectedDate, user.date_format)}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Spent: {formatMoney(selectedSummary?.spent ?? 0, user.currency)} · Income:{' '}
            {formatMoney(selectedSummary?.income ?? 0, user.currency)}
          </p>

          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {!selectedSummary || selectedSummary.transactions.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                No transactions recorded on this date.
              </p>
            ) : (
              selectedSummary.transactions.map((t) => (
                <div key={t.id} className="flex items-center justify-between py-3 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{t.title}</div>
                    <div className="text-slate-500">
                      {t.category_name} · {t.payment_method_name}
                    </div>
                  </div>
                  <span
                    className={`font-mono-num font-bold ${
                      t.type === 'income'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {t.type === 'income' ? '+' : '-'}
                    {formatMoney(t.amount, user.currency)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
