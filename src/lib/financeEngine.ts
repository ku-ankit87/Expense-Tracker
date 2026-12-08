import type {
  AnalyticsResponse,
  BudgetItem,
  CategoryItem,
  ChallengeItem,
  DashboardResponse,
  NetWorthData,
  NotificationItem,
  NotificationSettings,
  PaymentMethodItem,
  RecurringItem,
  SavingsGoalItem,
  SavingsHistoryItem,
  TransactionItem,
  UserProfile,
} from '../types';

export interface StoredTransaction {
  id: string;
  type: 'expense' | 'income';
  title: string;
  amount: number;
  tx_date: string;
  tx_time: string | null;
  category_id: string;
  payment_method_id: string;
  notes: string;
  photo_id?: string | null;
  has_photo?: boolean;
  is_refund: number;
  created_at?: string;
}

export interface StoredBudget {
  id: string;
  period_type: 'monthly' | 'weekly' | 'daily' | 'category';
  category_id: string | null;
  amount: number;
  alert_threshold_pct: number;
}

export interface StoredSavingsGoal {
  id: string;
  name: string;
  target: number;
  saved: number;
  target_date: string | null;
  description: string;
  created_at?: string;
}

export interface StoredSavingsHistory {
  id: string;
  goal_id: string;
  goal_name: string;
  type: 'deposit' | 'withdrawal';
  amount: number;
  tx_date: string;
  notes: string;
  created_at?: string;
}

export interface StoredRecurring {
  id: string;
  title: string;
  type: 'expense' | 'income';
  amount: number;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  due_date: string;
  next_run_date: string;
  last_generated_date: string | null;
  status: 'paid' | 'unpaid';
  category_id: string;
  payment_method_id: string;
  reminder_days: number;
}

export interface StoredChallenge {
  id: string;
  title: string;
  description: string;
  category_id: string | null;
  targetAmount: number;
  loggedSaved: number;
  success_days: number;
  start_date: string;
  end_date: string;
  status: 'ongoing' | 'completed' | 'failed';
}

export interface StoredAssetLiability {
  id: string;
  name: string;
  category: string;
  amount: number;
  notes: string;
}

export interface WorkspaceState {
  user: UserProfile;
  notificationSettings: NotificationSettings;
  categories: CategoryItem[];
  paymentMethods: PaymentMethodItem[];
  transactions: StoredTransaction[];
  budgets: StoredBudget[];
  savingsGoals: StoredSavingsGoal[];
  savingsHistory: StoredSavingsHistory[];
  recurringTransactions: StoredRecurring[];
  challenges: StoredChallenge[];
  assets: StoredAssetLiability[];
  liabilities: StoredAssetLiability[];
  notifications: NotificationItem[];
  transactionPhotos?: Record<string, { fileName: string; mimeType?: string; dataUrl: string }>;
}

export interface InsightsSnapshot {
  monthlyBudget: number;
  spent: number;
  spendingPercentage: number;
  remainingBudget: number;
  income: number;
  netSavings: number;
  savingsRate: number;
  todaySpent: number;
  predictedMonthlyExpense: number;
  expenseChangePct: number | null;
  topCategories: Array<{ name: string; spent: number; percentage: number }>;
  comparisonCategories: Array<{ name: string; current: number; previous: number; changePct: number | null }>;
}

export const DEFAULT_EXPENSE_CATEGORIES = [
  { id: 'cat_exp_food', name: 'Food', icon: 'utensils', color: '#EA580C' },
  { id: 'cat_exp_shopping', name: 'Shopping', icon: 'shopping-bag', color: '#D97706' },
  { id: 'cat_exp_transport', name: 'Transport', icon: 'car', color: '#0284C7' },
  { id: 'cat_exp_education', name: 'Education', icon: 'graduation-cap', color: '#4F46E5' },
  { id: 'cat_exp_bills', name: 'Bills', icon: 'zap', color: '#DC2626' },
  { id: 'cat_exp_entertainment', name: 'Entertainment', icon: 'film', color: '#9333EA' },
  { id: 'cat_exp_groceries', name: 'Groceries', icon: 'shopping-cart', color: '#059669' },
  { id: 'cat_exp_health', name: 'Health', icon: 'heart-pulse', color: '#E11D48' },
  { id: 'cat_exp_personal', name: 'Personal Care', icon: 'sparkles', color: '#0D9488' },
  { id: 'cat_exp_travel', name: 'Travel', icon: 'plane', color: '#2563EB' },
  { id: 'cat_exp_rent', name: 'Rent', icon: 'home', color: '#0F766E' },
  { id: 'cat_exp_subscriptions', name: 'Subscriptions', icon: 'repeat', color: '#7C3AED' },
  { id: 'cat_exp_other', name: 'Other', icon: 'layers', color: '#64748B' },
] as const;

export const DEFAULT_INCOME_CATEGORIES = [
  { id: 'cat_inc_salary', name: 'Salary', icon: 'briefcase', color: '#059669' },
  { id: 'cat_inc_pocket', name: 'Pocket money', icon: 'wallet', color: '#0D9488' },
  { id: 'cat_inc_freelance', name: 'Freelancing', icon: 'laptop', color: '#0284C7' },
  { id: 'cat_inc_business', name: 'Business', icon: 'building-2', color: '#10B981' },
  { id: 'cat_inc_scholarship', name: 'Scholarship', icon: 'award', color: '#4F46E5' },
  { id: 'cat_inc_gifts', name: 'Gifts', icon: 'gift', color: '#D97706' },
  { id: 'cat_inc_other', name: 'Other', icon: 'plus-circle', color: '#64748B' },
] as const;

export const DEFAULT_PAYMENT_METHODS = [
  { id: 'pm_cash', name: 'Cash', icon: 'banknote' },
  { id: 'pm_upi', name: 'UPI', icon: 'smartphone' },
  { id: 'pm_gpay', name: 'Google Pay', icon: 'smartphone' },
  { id: 'pm_phonepe', name: 'PhonePe', icon: 'smartphone' },
  { id: 'pm_paytm', name: 'Paytm', icon: 'smartphone' },
  { id: 'pm_debit', name: 'Debit Card', icon: 'credit-card' },
  { id: 'pm_credit', name: 'Credit Card', icon: 'credit-card' },
  { id: 'pm_netbanking', name: 'Net Banking', icon: 'landmark' },
  { id: 'pm_other', name: 'Other', icon: 'wallet' },
] as const;

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

function pctChange(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? 100 : null;
  return Number((((current - previous) / previous) * 100).toFixed(2));
}

export function resolveDateRange(
  period: string = 'month',
  customStart?: string,
  customEnd?: string
) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  const today = new Date(y, m, d);

  if (period === 'today') {
    const s = toIsoDate(today);
    const yest = new Date(y, m, d - 1);
    const ps = toIsoDate(yest);
    return { start: s, end: s, prevStart: ps, prevEnd: ps, label: 'Today' };
  }

  if (period === 'yesterday') {
    const yest = new Date(y, m, d - 1);
    const prev = new Date(y, m, d - 2);
    return {
      start: toIsoDate(yest),
      end: toIsoDate(yest),
      prevStart: toIsoDate(prev),
      prevEnd: toIsoDate(prev),
      label: 'Yesterday',
    };
  }

  if (period === 'last7') {
    const start = new Date(y, m, d - 6);
    const prevEnd = new Date(y, m, d - 7);
    const prevStart = new Date(y, m, d - 13);
    return {
      start: toIsoDate(start),
      end: toIsoDate(today),
      prevStart: toIsoDate(prevStart),
      prevEnd: toIsoDate(prevEnd),
      label: 'Last 7 Days',
    };
  }

  if (period === 'last30') {
    const start = new Date(y, m, d - 29);
    const prevEnd = new Date(y, m, d - 30);
    const prevStart = new Date(y, m, d - 59);
    return {
      start: toIsoDate(start),
      end: toIsoDate(today),
      prevStart: toIsoDate(prevStart),
      prevEnd: toIsoDate(prevEnd),
      label: 'Last 30 Days',
    };
  }

  if (period === 'week') {
    const dayOfWeek = (today.getDay() + 6) % 7;
    const start = new Date(y, m, d - dayOfWeek);
    const prevStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 7);
    const prevEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1);
    return {
      start: toIsoDate(start),
      end: toIsoDate(today),
      prevStart: toIsoDate(prevStart),
      prevEnd: toIsoDate(prevEnd),
      label: 'This Week',
    };
  }

  if (period === 'last_month') {
    const start = new Date(y, m - 1, 1);
    const end = new Date(y, m, 0);
    const prevStart = new Date(y, m - 2, 1);
    const prevEnd = new Date(y, m - 1, 0);
    return {
      start: toIsoDate(start),
      end: toIsoDate(end),
      prevStart: toIsoDate(prevStart),
      prevEnd: toIsoDate(prevEnd),
      label: 'Last Month',
    };
  }

  if (period === 'year') {
    const start = new Date(y, 0, 1);
    const end = new Date(y, 11, 31);
    const prevStart = new Date(y - 1, 0, 1);
    const prevEnd = new Date(y - 1, 11, 31);
    return {
      start: toIsoDate(start),
      end: toIsoDate(end),
      prevStart: toIsoDate(prevStart),
      prevEnd: toIsoDate(prevEnd),
      label: 'This Year',
    };
  }

  if (period === 'custom' && customStart && customEnd) {
    const sDate = new Date(customStart);
    const eDate = new Date(customEnd);
    const diffDays = Math.max(
      1,
      Math.round((eDate.getTime() - sDate.getTime()) / (1000 * 60 * 60 * 24)) + 1
    );
    const prevEnd = new Date(sDate.getTime() - 86400000);
    const prevStart = new Date(prevEnd.getTime() - (diffDays - 1) * 86400000);
    return {
      start: customStart,
      end: customEnd,
      prevStart: toIsoDate(prevStart),
      prevEnd: toIsoDate(prevEnd),
      label: `${customStart} to ${customEnd}`,
    };
  }

  const start = new Date(y, m, 1);
  const end = new Date(y, m + 1, 0);
  const prevStart = new Date(y, m - 1, 1);
  const prevEnd = new Date(y, m, 0);
  return {
    start: toIsoDate(start),
    end: toIsoDate(end),
    prevStart: toIsoDate(prevStart),
    prevEnd: toIsoDate(prevEnd),
    label: 'This Month',
  };
}

export function advanceRecurringDate(isoDate: string, freq: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (freq === 'daily') dt.setDate(dt.getDate() + 1);
  else if (freq === 'weekly') dt.setDate(dt.getDate() + 7);
  else if (freq === 'monthly') dt.setMonth(dt.getMonth() + 1);
  else if (freq === 'yearly') dt.setFullYear(dt.getFullYear() + 1);
  return toIsoDate(dt);
}

function getIsoWeekLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const startOfYear = new Date(y, 0, 1);
  const diffDays = Math.floor((dt.getTime() - startOfYear.getTime()) / 86400000);
  const mondayShift = (startOfYear.getDay() + 6) % 7;
  const weekNum = Math.floor((diffDays + mondayShift) / 7);
  return `${y}-W${String(weekNum).padStart(2, '0')}`;
}

export function joinTransactions(state: WorkspaceState): TransactionItem[] {
  const catMap = new Map(state.categories.map((c) => [c.id, c]));
  const pmMap = new Map(state.paymentMethods.map((p) => [p.id, p]));

  return state.transactions.map((t) => {
    const cat = catMap.get(t.category_id);
    const pm = pmMap.get(t.payment_method_id);
    return {
      id: t.id,
      type: t.type,
      title: t.title,
      amount: t.amount,
      tx_date: t.tx_date,
      tx_time: t.tx_time,
      category_id: t.category_id,
      payment_method_id: t.payment_method_id,
      category_name: cat?.name || 'Other',
      category_icon: cat?.icon || 'layers',
      category_color: cat?.color || '#64748B',
      payment_method_name: pm?.name || 'Cash',
      notes: t.notes || '',
      photo_id: t.photo_id ?? null,
      has_photo: Boolean(t.has_photo || t.photo_id),
      is_refund: t.is_refund ? 1 : 0,
    };
  });
}

function sortByDateDesc(a: TransactionItem, b: TransactionItem): number {
  if (a.tx_date !== b.tx_date) return b.tx_date.localeCompare(a.tx_date);
  const at = a.tx_time || '00:00';
  const bt = b.tx_time || '00:00';
  if (at !== bt) return bt.localeCompare(at);
  return b.id.localeCompare(a.id);
}

export function computeDashboardData(
  state: WorkspaceState,
  period: string = 'month',
  customStart?: string,
  customEnd?: string
): DashboardResponse {
  const range = resolveDateRange(period, customStart, customEnd);
  const joined = joinTransactions(state);

  let curIncome = 0;
  let curExpense = 0;
  let curCount = 0;
  let prevIncome = 0;
  let prevExpense = 0;
  let allIncome = 0;
  let allExpense = 0;
  const todayIso = toIsoDate(new Date());
  let todaySpent = 0;

  const catSpendMap = new Map<string, number>();
  const periodTxs: TransactionItem[] = [];

  for (const t of joined) {
    if (t.type === 'income') allIncome += t.amount;
    else allExpense += t.amount;

    if (t.type === 'expense' && t.tx_date === todayIso) {
      todaySpent += t.amount;
    }

    if (t.tx_date >= range.start && t.tx_date <= range.end) {
      curCount += 1;
      periodTxs.push(t);
      if (t.type === 'income') {
        curIncome += t.amount;
      } else {
        curExpense += t.amount;
        catSpendMap.set(t.category_id, (catSpendMap.get(t.category_id) ?? 0) + t.amount);
      }
    } else if (t.tx_date >= range.prevStart && t.tx_date <= range.prevEnd) {
      if (t.type === 'income') prevIncome += t.amount;
      else prevExpense += t.amount;
    }
  }

  const monthlyBudget =
    state.budgets.find((b) => b.period_type === 'monthly')?.amount ?? 30000;
  const weeklyBudget = state.budgets.find((b) => b.period_type === 'weekly')?.amount;
  const dailyBudget = state.budgets.find((b) => b.period_type === 'daily')?.amount;

  let activeBudget = monthlyBudget;
  if (period === 'today' || period === 'yesterday') {
    activeBudget = dailyBudget ?? state.user.dailyLimit ?? Math.round(monthlyBudget / 30);
  } else if (period === 'week' || period === 'last7') {
    activeBudget = weeklyBudget ?? Math.round(monthlyBudget / 4);
  } else if (period === 'year') {
    activeBudget = monthlyBudget * 12;
  }

  curIncome = roundMoney(curIncome);
  curExpense = roundMoney(curExpense);
  const remainingBudget = roundMoney(activeBudget - curExpense);
  const spendingPercentage =
    activeBudget > 0 ? Number(((curExpense / activeBudget) * 100).toFixed(2)) : 0;
  const netSavings = roundMoney(curIncome - curExpense);
  const savingsRate =
    curIncome > 0 ? Number(((netSavings / curIncome) * 100).toFixed(2)) : 0;
  const savingsGoalsTotal = roundMoney(
    state.savingsGoals.reduce((acc, g) => acc + g.saved, 0)
  );
  const remainingBalance = roundMoney(
    (state.user.openingBalance || 0) + allIncome - allExpense
  );

  const expenseCats = state.categories.filter((c) => c.type === 'expense');
  const categoryBreakdown = expenseCats
    .map((c) => {
      const spent = roundMoney(catSpendMap.get(c.id) ?? 0);
      return {
        id: c.id,
        name: c.name,
        icon: c.icon,
        color: c.color,
        spent,
        percentage: curExpense > 0 ? Number(((spent / curExpense) * 100).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => (b.spent !== a.spent ? b.spent - a.spent : a.name.localeCompare(b.name)));

  const recentTransactions = [...periodTxs].sort(sortByDateDesc).slice(0, 8);

  return {
    range,
    summary: {
      budget: roundMoney(activeBudget),
      monthlyBudget: roundMoney(monthlyBudget),
      spent: curExpense,
      remainingBudget,
      spendingPercentage,
      income: curIncome,
      expenses: curExpense,
      remainingBalance,
      netSavings,
      savingsGoalsTotal,
      savingsRate,
      txCount: curCount,
      incomeChangePct: pctChange(curIncome, prevIncome),
      expenseChangePct: pctChange(curExpense, prevExpense),
      savingsChangePct: pctChange(
        Math.max(0, netSavings),
        Math.max(0, prevIncome - prevExpense)
      ),
      dailyLimit: roundMoney(state.user.dailyLimit || 0),
      todaySpent: roundMoney(todaySpent),
    },
    categoryBreakdown,
    recentTransactions,
  };
}

export function computeAnalyticsData(
  state: WorkspaceState,
  period: string = 'month',
  customStart?: string,
  customEnd?: string
): AnalyticsResponse {
  const range = resolveDateRange(period, customStart, customEnd);
  const now = new Date();
  const joined = joinTransactions(state);

  const dailyMap = new Map<string, number>();
  const weeklyMap = new Map<string, { expense: number; income: number }>();
  const monthlyMap = new Map<string, { income: number; expense: number }>();
  const catMap = new Map<string, { name: string; color: string; amount: number }>();
  const pmMap = new Map<string, number>();
  const yearlyMonthMap = new Map<string, number>();

  const cutoff56 = toIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 56));
  const cutoff6m = toIsoDate(new Date(now.getFullYear(), now.getMonth() - 6, 1));
  const yearPrefix = String(now.getFullYear());

  const curMonthRange = resolveDateRange('month');
  const prevMonthRange = resolveDateRange('last_month');

  let curMIncome = 0;
  let curMExpense = 0;
  let prevMIncome = 0;
  let prevMExpense = 0;
  const catCompareMap = new Map<string, { name: string; cur: number; prev: number }>();

  for (const t of joined) {
    if (t.tx_date >= range.start && t.tx_date <= range.end && t.type === 'expense') {
      dailyMap.set(t.tx_date, (dailyMap.get(t.tx_date) ?? 0) + t.amount);

      const cEntry = catMap.get(t.category_id) ?? {
        name: t.category_name,
        color: t.category_color,
        amount: 0,
      };
      cEntry.amount += t.amount;
      catMap.set(t.category_id, cEntry);

      pmMap.set(t.payment_method_name, (pmMap.get(t.payment_method_name) ?? 0) + t.amount);
    }

    if (t.tx_date >= cutoff56) {
      const wk = getIsoWeekLabel(t.tx_date);
      const wEntry = weeklyMap.get(wk) ?? { expense: 0, income: 0 };
      if (t.type === 'expense') wEntry.expense += t.amount;
      else wEntry.income += t.amount;
      weeklyMap.set(wk, wEntry);
    }

    if (t.tx_date >= cutoff6m) {
      const mKey = t.tx_date.slice(0, 7);
      const mEntry = monthlyMap.get(mKey) ?? { income: 0, expense: 0 };
      if (t.type === 'income') mEntry.income += t.amount;
      else mEntry.expense += t.amount;
      monthlyMap.set(mKey, mEntry);
    }

    if (t.type === 'expense' && t.tx_date.startsWith(yearPrefix)) {
      const mNum = t.tx_date.slice(5, 7);
      yearlyMonthMap.set(mNum, (yearlyMonthMap.get(mNum) ?? 0) + t.amount);
    }

    if (t.tx_date >= curMonthRange.start && t.tx_date <= curMonthRange.end) {
      if (t.type === 'income') curMIncome += t.amount;
      else {
        curMExpense += t.amount;
        const cc = catCompareMap.get(t.category_id) ?? { name: t.category_name, cur: 0, prev: 0 };
        cc.cur += t.amount;
        catCompareMap.set(t.category_id, cc);
      }
    } else if (t.tx_date >= prevMonthRange.start && t.tx_date <= prevMonthRange.end) {
      if (t.type === 'income') prevMIncome += t.amount;
      else {
        prevMExpense += t.amount;
        const cc = catCompareMap.get(t.category_id) ?? { name: t.category_name, cur: 0, prev: 0 };
        cc.prev += t.amount;
        catCompareMap.set(t.category_id, cc);
      }
    }
  }

  const daily = Array.from(dailyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, amount]) => ({ date, amount: roundMoney(amount) }));

  const weekly = Array.from(weeklyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([week, v]) => ({
      week,
      expense: roundMoney(v.expense),
      income: roundMoney(v.income),
    }));

  const monthly = Array.from(monthlyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, v]) => ({
      month,
      income: roundMoney(v.income),
      expense: roundMoney(v.expense),
    }));

  const categories = Array.from(catMap.values())
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((c) => ({ ...c, amount: roundMoney(c.amount) }));

  const savingsMonthlyMap = new Map<string, number>();
  for (const sh of state.savingsHistory) {
    const mk = sh.tx_date.slice(0, 7);
    const delta = sh.type === 'deposit' ? sh.amount : -sh.amount;
    savingsMonthlyMap.set(mk, (savingsMonthlyMap.get(mk) ?? 0) + delta);
  }
  let runningSavings = 0;
  const savingsGrowth = Array.from(savingsMonthlyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, net]) => {
      runningSavings += net;
      return {
        month,
        net: roundMoney(net),
        cumulative: roundMoney(Math.max(0, runningSavings)),
      };
    });

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const yearly = monthNames.map((label, idx) => ({
    label,
    amount: roundMoney(yearlyMonthMap.get(String(idx + 1).padStart(2, '0')) ?? 0),
  }));

  const paymentMethods = Array.from(pmMap.entries())
    .filter(([, amt]) => amt > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([name, amount]) => ({ name, amount: roundMoney(amount) }));

  const curMonthKey = curMonthRange.start.slice(0, 7);
  const pastMonths = monthly.filter((r) => r.month !== curMonthKey);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const dayOfMonth = Math.max(1, now.getDate());
  const currentMonthSpent = roundMoney(curMExpense);
  const runRateEstimate = Math.round((currentMonthSpent / dayOfMonth) * daysInMonth);
  let predictedMonthlyExpense = runRateEstimate;
  let predictionBasis = 'Current month pace estimate';
  if (pastMonths.length > 0) {
    const avgPast = pastMonths.reduce((acc, r) => acc + r.expense, 0) / pastMonths.length;
    predictedMonthlyExpense = Math.round(avgPast * 0.65 + runRateEstimate * 0.35);
    predictionBasis = `Estimated from ${pastMonths.length}-month history & current pace`;
  }

  const monthlyBudget =
    state.budgets.find((b) => b.period_type === 'monthly')?.amount ?? 30000;

  const curInc = roundMoney(curMIncome);
  const savingsRateScore =
    curInc > 0
      ? Math.min(35, Math.round(Math.max(0, ((curInc - currentMonthSpent) / curInc) * 100) * 1.15))
      : 10;
  const budgetRatio = monthlyBudget > 0 ? currentMonthSpent / monthlyBudget : 1;
  const budgetScore =
    budgetRatio <= 0.75
      ? 30
      : budgetRatio <= 1
        ? Math.round(30 - (budgetRatio - 0.75) * 60)
        : Math.max(0, 15 - Math.round((budgetRatio - 1) * 30));

  const goals = state.savingsGoals;
  const avgGoalPct =
    goals.length > 0
      ? goals.reduce((acc, g) => acc + Math.min(1, g.saved / Math.max(1, g.target)), 0) /
        goals.length
      : 0.4;
  const goalScore = Math.round(avgGoalPct * 20);
  const consistencyScore = pastMonths.length >= 2 ? 15 : 10;
  const totalHealthScore = Math.min(
    100,
    Math.max(0, savingsRateScore + budgetScore + goalScore + consistencyScore)
  );

  const compCategories = Array.from(catCompareMap.values())
    .filter((c) => c.cur > 0 || c.prev > 0)
    .sort((a, b) => b.cur - a.cur)
    .map((c) => ({
      name: c.name,
      current: roundMoney(c.cur),
      previous: roundMoney(c.prev),
      changePct: pctChange(c.cur, c.prev),
    }));

  return {
    range: { start: range.start, end: range.end, label: range.label },
    daily,
    weekly,
    monthly,
    categories,
    savingsGrowth,
    yearly,
    paymentMethods,
    comparison: {
      currentMonth: {
        income: curInc,
        expense: currentMonthSpent,
        savings: roundMoney(curInc - currentMonthSpent),
      },
      previousMonth: {
        income: roundMoney(prevMIncome),
        expense: roundMoney(prevMExpense),
        savings: roundMoney(prevMIncome - prevMExpense),
      },
      incomeChangePct: pctChange(curMIncome, prevMIncome),
      expenseChangePct: pctChange(curMExpense, prevMExpense),
      savingsChangePct: pctChange(curMIncome - curMExpense, prevMIncome - prevMExpense),
      categories: compCategories,
    },
    prediction: {
      predictedMonthlyExpense,
      currentSpending: currentMonthSpent,
      monthlyBudget: roundMoney(monthlyBudget),
      remainingBudget: roundMoney(monthlyBudget - currentMonthSpent),
      projectedDelta: roundMoney(monthlyBudget - predictedMonthlyExpense),
      basis: predictionBasis,
      isEstimate: true,
    },
    healthScore: {
      score: totalHealthScore,
      breakdown: {
        savingsRate: { score: savingsRateScore, max: 35, label: 'Monthly Savings Rate' },
        budgetAdherence: { score: budgetScore, max: 30, label: 'Budget Management' },
        goalProgress: { score: goalScore, max: 20, label: 'Savings Goal Progress' },
        consistency: { score: consistencyScore, max: 15, label: 'Tracking Consistency' },
      },
    },
  };
}

export function computeBudgetsWithUsage(state: WorkspaceState): BudgetItem[] {
  const catMap = new Map(state.categories.map((c) => [c.id, c]));
  const monthRange = resolveDateRange('month');
  const weekRange = resolveDateRange('week');
  const todayRange = resolveDateRange('today');

  const orderWeight: Record<string, number> = { monthly: 1, weekly: 2, daily: 3, category: 4 };

  return [...state.budgets]
    .sort((a, b) => {
      const wa = orderWeight[a.period_type] ?? 5;
      const wb = orderWeight[b.period_type] ?? 5;
      if (wa !== wb) return wa - wb;
      const na = a.category_id ? catMap.get(a.category_id)?.name ?? '' : '';
      const nb = b.category_id ? catMap.get(b.category_id)?.name ?? '' : '';
      return na.localeCompare(nb);
    })
    .map((b) => {
      const range =
        b.period_type === 'weekly'
          ? weekRange
          : b.period_type === 'daily'
            ? todayRange
            : monthRange;

      const spent = roundMoney(
        state.transactions
          .filter(
            (t) =>
              t.type === 'expense' &&
              t.tx_date >= range.start &&
              t.tx_date <= range.end &&
              (!b.category_id || t.category_id === b.category_id)
          )
          .reduce((acc, t) => acc + t.amount, 0)
      );

      const pct = b.amount > 0 ? Number(((spent / b.amount) * 100).toFixed(2)) : 0;
      const status: BudgetItem['status'] =
        pct >= 100 ? 'Budget Exceeded' : pct >= 75 ? 'Approaching Limit' : 'On Track';
      const cat = b.category_id ? catMap.get(b.category_id) : undefined;

      return {
        id: b.id,
        period_type: b.period_type,
        category_id: b.category_id,
        category_name: cat?.name,
        category_color: cat?.color,
        amount: roundMoney(b.amount),
        spent,
        remaining: roundMoney(b.amount - spent),
        percentage: pct,
        status,
        alert_threshold_pct: b.alert_threshold_pct,
      };
    });
}

export function computeSavingsData(state: WorkspaceState): {
  goals: SavingsGoalItem[];
  history: SavingsHistoryItem[];
} {
  const goalMap = new Map(state.savingsGoals.map((g) => [g.id, g]));
  const goals = [...state.savingsGoals]
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
    .map((g) => {
      const progressPct =
        g.target > 0 ? Number(Math.min(100, (g.saved / g.target) * 100).toFixed(1)) : 0;
      return {
        id: g.id,
        name: g.name,
        target: roundMoney(g.target),
        saved: roundMoney(g.saved),
        remaining: roundMoney(Math.max(0, g.target - g.saved)),
        progressPct,
        target_date: g.target_date,
        description: g.description,
      };
    });

  const history = [...state.savingsHistory]
    .sort((a, b) =>
      a.tx_date !== b.tx_date ? b.tx_date.localeCompare(a.tx_date) : b.id.localeCompare(a.id)
    )
    .slice(0, 50)
    .map((h) => ({
      id: h.id,
      goal_id: h.goal_id,
      goal_name: h.goal_name || goalMap.get(h.goal_id)?.name || 'Savings Goal',
      type: h.type,
      amount: roundMoney(h.amount),
      tx_date: h.tx_date,
      notes: h.notes,
    }));

  return { goals, history };
}

export function computeRecurringData(state: WorkspaceState): RecurringItem[] {
  const catMap = new Map(state.categories.map((c) => [c.id, c]));
  const pmMap = new Map(state.paymentMethods.map((p) => [p.id, p]));
  return [...state.recurringTransactions]
    .sort((a, b) =>
      a.status !== b.status
        ? a.status.localeCompare(b.status)
        : a.due_date.localeCompare(b.due_date)
    )
    .map((r) => ({
      ...r,
      amount: roundMoney(r.amount),
      category_name: catMap.get(r.category_id)?.name || 'Other',
      payment_method_name: pmMap.get(r.payment_method_id)?.name || 'UPI',
    }));
}

export function computeChallengesData(state: WorkspaceState): ChallengeItem[] {
  const catMap = new Map(state.categories.map((c) => [c.id, c]));
  return [...state.challenges]
    .sort((a, b) =>
      a.status !== b.status
        ? a.status.localeCompare(b.status)
        : a.end_date.localeCompare(b.end_date)
    )
    .map((c) => ({
      ...c,
      category_name: c.category_id ? catMap.get(c.category_id)?.name : undefined,
      targetAmount: roundMoney(c.targetAmount),
      loggedSaved: roundMoney(c.loggedSaved),
    }));
}

export function computeNetWorthData(state: WorkspaceState): NetWorthData {
  const assets = [...state.assets].sort((a, b) => b.amount - a.amount);
  const liabilities = [...state.liabilities].sort((a, b) => b.amount - a.amount);
  const totalAssets = roundMoney(assets.reduce((acc, a) => acc + a.amount, 0));
  const totalLiabilities = roundMoney(liabilities.reduce((acc, l) => acc + l.amount, 0));
  return {
    assets,
    liabilities,
    totalAssets,
    totalLiabilities,
    netWorth: roundMoney(totalAssets - totalLiabilities),
  };
}

export function computeCalendarDays(state: WorkspaceState, year: number, month: number) {
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  const joined = joinTransactions(state)
    .filter((t) => t.tx_date.startsWith(prefix))
    .sort((a, b) => {
      if (a.tx_date !== b.tx_date) return a.tx_date.localeCompare(b.tx_date);
      return (a.tx_time || '00:00').localeCompare(b.tx_time || '00:00');
    });

  const days: Record<string, { spent: number; income: number; transactions: TransactionItem[] }> = {};
  for (const t of joined) {
    if (!days[t.tx_date]) {
      days[t.tx_date] = { spent: 0, income: 0, transactions: [] };
    }
    if (t.type === 'expense') days[t.tx_date].spent = roundMoney(days[t.tx_date].spent + t.amount);
    else days[t.tx_date].income = roundMoney(days[t.tx_date].income + t.amount);
    days[t.tx_date].transactions.push(t);
  }
  return { year, month, days };
}

export function computeFilteredTransactions(
  state: WorkspaceState,
  params: URLSearchParams
) {
  const period = params.get('period') || 'month';
  const startQ = params.get('start') || undefined;
  const endQ = params.get('end') || undefined;
  const type = params.get('type') || 'all';
  const categoryId = params.get('categoryId') || '';
  const paymentMethodId = params.get('paymentMethodId') || '';
  const minAmountStr = params.get('minAmount');
  const maxAmountStr = params.get('maxAmount');
  const minAmount = minAmountStr ? Number(minAmountStr) : null;
  const maxAmount = maxAmountStr ? Number(maxAmountStr) : null;
  const search = (params.get('search') || '').trim().toLowerCase();
  const sortBy = params.get('sortBy') === 'amount' ? 'amount' : 'date';
  const sortDir = params.get('sortDir') === 'asc' ? 'asc' : 'desc';
  const page = Math.max(1, Number(params.get('page') || 1));
  const pageSize = Math.min(100, Math.max(5, Number(params.get('pageSize') || 15)));

  let list = joinTransactions(state);
  if (period !== 'all') {
    const range = resolveDateRange(period, startQ, endQ);
    list = list.filter((t) => t.tx_date >= range.start && t.tx_date <= range.end);
  }
  if (type === 'expense' || type === 'income') {
    list = list.filter((t) => t.type === type);
  }
  if (categoryId) {
    list = list.filter((t) => t.category_id === categoryId);
  }
  if (paymentMethodId) {
    list = list.filter((t) => t.payment_method_id === paymentMethodId);
  }
  if (minAmount !== null && Number.isFinite(minAmount)) {
    list = list.filter((t) => t.amount >= minAmount);
  }
  if (maxAmount !== null && Number.isFinite(maxAmount)) {
    list = list.filter((t) => t.amount <= maxAmount);
  }
  if (search) {
    list = list.filter(
      (t) =>
        t.title.toLowerCase().includes(search) ||
        t.notes.toLowerCase().includes(search) ||
        t.category_name.toLowerCase().includes(search) ||
        t.payment_method_name.toLowerCase().includes(search)
    );
  }

  let income = 0;
  let expenses = 0;
  for (const t of list) {
    if (t.type === 'income') income += t.amount;
    else expenses += t.amount;
  }

  list.sort((a, b) => {
    if (sortBy === 'amount') {
      const diff = sortDir === 'asc' ? a.amount - b.amount : b.amount - a.amount;
      if (diff !== 0) return diff;
    } else {
      const dateCmp =
        sortDir === 'asc'
          ? a.tx_date.localeCompare(b.tx_date)
          : b.tx_date.localeCompare(a.tx_date);
      if (dateCmp !== 0) return dateCmp;
      const at = a.tx_time || '00:00';
      const bt = b.tx_time || '00:00';
      const timeCmp = sortDir === 'asc' ? at.localeCompare(bt) : bt.localeCompare(at);
      if (timeCmp !== 0) return timeCmp;
    }
    return b.id.localeCompare(a.id);
  });

  const totalCount = list.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;

  return {
    transactions: list.slice(offset, offset + pageSize),
    totals: {
      income: roundMoney(income),
      expenses: roundMoney(expenses),
      netBalance: roundMoney(income - expenses),
      count: totalCount,
    },
    pagination: {
      page: safePage,
      pageSize,
      totalCount,
      totalPages,
    },
  };
}

export function computeInsightsSnapshot(state: WorkspaceState): InsightsSnapshot {
  const dash = computeDashboardData(state, 'month');
  const analytics = computeAnalyticsData(state, 'month');
  return {
    monthlyBudget: dash.summary.monthlyBudget,
    spent: dash.summary.spent,
    spendingPercentage: dash.summary.spendingPercentage,
    remainingBudget: dash.summary.remainingBudget,
    income: dash.summary.income,
    netSavings: dash.summary.netSavings,
    savingsRate: dash.summary.savingsRate,
    todaySpent: dash.summary.todaySpent,
    predictedMonthlyExpense: analytics.prediction.predictedMonthlyExpense,
    expenseChangePct: analytics.comparison.expenseChangePct,
    topCategories: dash.categoryBreakdown
      .filter((c) => c.spent > 0)
      .slice(0, 5)
      .map((c) => ({ name: c.name, spent: c.spent, percentage: c.percentage })),
    comparisonCategories: analytics.comparison.categories.slice(0, 8),
  };
}

export function createDemoSeedState(): WorkspaceState {
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth();
  const curDay = now.getDate();

  const todayStr = toIsoDate(now);
  const firstOfMonth = toIsoDate(new Date(curYear, curMonth, 1));
  const midDay = toIsoDate(new Date(curYear, curMonth, Math.max(1, curDay - 1)));

  const categories: CategoryItem[] = [
    ...DEFAULT_EXPENSE_CATEGORIES.map((c) => ({
      id: c.id,
      name: c.name,
      type: 'expense' as const,
      icon: c.icon,
      color: c.color,
      is_default: 1,
    })),
    ...DEFAULT_INCOME_CATEGORIES.map((c) => ({
      id: c.id,
      name: c.name,
      type: 'income' as const,
      icon: c.icon,
      color: c.color,
      is_default: 1,
    })),
  ];

  const paymentMethods: PaymentMethodItem[] = DEFAULT_PAYMENT_METHODS.map((pm) => ({
    id: pm.id,
    name: pm.name,
    icon: pm.icon,
    is_default: 1,
  }));

  let seq = 1;
  const nextId = (prefix: string) => `${prefix}_${seq++}`;

  const transactions: StoredTransaction[] = [
    // Current month income: ₹52,000
    {
      id: nextId('tx'),
      type: 'income',
      title: 'Monthly Tech Salary',
      amount: 45000,
      tx_date: firstOfMonth,
      tx_time: '09:30',
      category_id: 'cat_inc_salary',
      payment_method_id: 'pm_netbanking',
      notes: 'Primary monthly salary credit',
      is_refund: 0,
    },
    {
      id: nextId('tx'),
      type: 'income',
      title: 'UI Consulting Sprint',
      amount: 7000,
      tx_date: midDay,
      tx_time: '16:15',
      category_id: 'cat_inc_freelance',
      payment_method_id: 'pm_netbanking',
      notes: 'Design system milestone payment',
      is_refund: 0,
    },
    // Current month expenses: EXACT ₹18,500
    {
      id: nextId('tx'),
      type: 'expense',
      title: 'Apartment Rent Share',
      amount: 6500,
      tx_date: firstOfMonth,
      tx_time: '10:00',
      category_id: 'cat_exp_rent',
      payment_method_id: 'pm_netbanking',
      notes: 'Monthly apartment rent',
      is_refund: 0,
    },
    {
      id: nextId('tx'),
      type: 'expense',
      title: 'Electricity & Fiber Bill',
      amount: 1850,
      tx_date: firstOfMonth,
      tx_time: '11:20',
      category_id: 'cat_exp_bills',
      payment_method_id: 'pm_upi',
      notes: 'BESCOM & ACT Fibernet',
      is_refund: 0,
    },
    {
      id: nextId('tx'),
      type: 'expense',
      title: 'Supermarket Groceries',
      amount: 2400,
      tx_date: midDay,
      tx_time: '18:40',
      category_id: 'cat_exp_groceries',
      payment_method_id: 'pm_gpay',
      notes: 'Weekly fresh produce & pantry',
      is_refund: 0,
    },
    {
      id: nextId('tx'),
      type: 'expense',
      title: 'Metro Pass & Cab Rides',
      amount: 1650,
      tx_date: midDay,
      tx_time: '09:10',
      category_id: 'cat_exp_transport',
      payment_method_id: 'pm_paytm',
      notes: 'Commute pass and airport cab',
      is_refund: 0,
    },
    {
      id: nextId('tx'),
      type: 'expense',
      title: 'Family Dinner & Snacks',
      amount: 2650,
      tx_date: midDay,
      tx_time: '20:30',
      category_id: 'cat_exp_food',
      payment_method_id: 'pm_phonepe',
      notes: 'Dinner at Olive Bistro',
      is_refund: 0,
    },
    {
      id: nextId('tx'),
      type: 'expense',
      title: 'Cinema & OTT Bundle',
      amount: 950,
      tx_date: midDay,
      tx_time: '19:00',
      category_id: 'cat_exp_entertainment',
      payment_method_id: 'pm_credit',
      notes: 'Weekend IMAX & streaming',
      is_refund: 0,
    },
    {
      id: nextId('tx'),
      type: 'expense',
      title: 'Desk Lamp & Books',
      amount: 850,
      tx_date: midDay,
      tx_time: '14:25',
      category_id: 'cat_exp_shopping',
      payment_method_id: 'pm_upi',
      notes: 'Ergonomic study lamp',
      is_refund: 0,
    },
    {
      id: nextId('tx'),
      type: 'expense',
      title: 'Pharmacy & Vitamins',
      amount: 500,
      tx_date: midDay,
      tx_time: '17:05',
      category_id: 'cat_exp_health',
      payment_method_id: 'pm_debit',
      notes: 'Monthly wellness refill',
      is_refund: 0,
    },
    {
      id: nextId('tx'),
      type: 'expense',
      title: 'Bistro Lunch & Espresso',
      amount: 1150,
      tx_date: todayStr,
      tx_time: '13:15',
      category_id: 'cat_exp_food',
      payment_method_id: 'pm_gpay',
      notes: 'Working lunch with team',
      is_refund: 0,
    },
  ];

  const prevMonths = [
    { monthsAgo: 1, salary: 45000, freelance: 5000, rent: 6500, food: 3400, groceries: 2600, bills: 1950, transport: 1400, shopping: 2100 },
    { monthsAgo: 2, salary: 45000, freelance: 4000, rent: 6500, food: 3100, groceries: 2200, bills: 1800, transport: 1350, shopping: 1600 },
    { monthsAgo: 3, salary: 42000, freelance: 6500, rent: 6500, food: 2900, groceries: 2350, bills: 1750, transport: 1500, shopping: 1800 },
    { monthsAgo: 4, salary: 42000, freelance: 3500, rent: 6500, food: 3300, groceries: 2450, bills: 1900, transport: 1250, shopping: 1200 },
    { monthsAgo: 5, salary: 42000, freelance: 3000, rent: 6500, food: 2800, groceries: 2150, bills: 1700, transport: 1300, shopping: 1450 },
  ];

  for (const pm of prevMonths) {
    const d1 = toIsoDate(new Date(curYear, curMonth - pm.monthsAgo, 2));
    const d2 = toIsoDate(new Date(curYear, curMonth - pm.monthsAgo, 10));
    const d3 = toIsoDate(new Date(curYear, curMonth - pm.monthsAgo, 18));
    const d4 = toIsoDate(new Date(curYear, curMonth - pm.monthsAgo, 24));
    transactions.push(
      { id: nextId('tx'), type: 'income', title: 'Monthly Tech Salary', amount: pm.salary, tx_date: d1, tx_time: '09:30', category_id: 'cat_inc_salary', payment_method_id: 'pm_netbanking', notes: 'Monthly salary', is_refund: 0 },
      { id: nextId('tx'), type: 'income', title: 'Freelance Retainer', amount: pm.freelance, tx_date: d3, tx_time: '15:00', category_id: 'cat_inc_freelance', payment_method_id: 'pm_netbanking', notes: 'Side project', is_refund: 0 },
      { id: nextId('tx'), type: 'expense', title: 'Apartment Rent Share', amount: pm.rent, tx_date: d1, tx_time: '10:00', category_id: 'cat_exp_rent', payment_method_id: 'pm_netbanking', notes: 'Rent', is_refund: 0 },
      { id: nextId('tx'), type: 'expense', title: 'Dining & Coffee', amount: pm.food, tx_date: d2, tx_time: '20:00', category_id: 'cat_exp_food', payment_method_id: 'pm_gpay', notes: 'Dining', is_refund: 0 },
      { id: nextId('tx'), type: 'expense', title: 'Monthly Groceries', amount: pm.groceries, tx_date: d2, tx_time: '17:30', category_id: 'cat_exp_groceries', payment_method_id: 'pm_phonepe', notes: 'Groceries', is_refund: 0 },
      { id: nextId('tx'), type: 'expense', title: 'Utilities & Mobile', amount: pm.bills, tx_date: d3, tx_time: '11:00', category_id: 'cat_exp_bills', payment_method_id: 'pm_upi', notes: 'Bills', is_refund: 0 },
      { id: nextId('tx'), type: 'expense', title: 'Transit & Fuel', amount: pm.transport, tx_date: d4, tx_time: '09:00', category_id: 'cat_exp_transport', payment_method_id: 'pm_paytm', notes: 'Commute', is_refund: 0 },
      { id: nextId('tx'), type: 'expense', title: 'Apparel & Gear', amount: pm.shopping, tx_date: d4, tx_time: '16:45', category_id: 'cat_exp_shopping', payment_method_id: 'pm_credit', notes: 'Shopping', is_refund: 0 }
    );
  }

  const nextMonth5 = toIsoDate(new Date(curYear, curMonth + 1, 5));
  const thisMonth10 = toIsoDate(new Date(curYear, curMonth, Math.max(curDay + 3, 10)));
  const thisMonth15 = toIsoDate(new Date(curYear, curMonth, Math.max(curDay + 5, 15)));

  return {
    user: {
      id: 'demo_user',
      name: 'Arjun Mehta',
      email: 'arjun.mehta@pennywise.app',
      openingBalance: 25000,
      currency: 'INR',
      date_format: 'DD/MM/YYYY',
      theme: 'light',
      dailyLimit: 1500,
    },
    notificationSettings: {
      notify_budget_80: 1,
      notify_budget_exceeded: 1,
      notify_upcoming_bills: 1,
      notify_daily_limit: 1,
      notify_unusual_spend: 1,
      notify_goal_progress: 1,
    },
    categories,
    paymentMethods,
    transactions,
    budgets: [
      { id: 'budget_monthly', period_type: 'monthly', category_id: null, amount: 30000, alert_threshold_pct: 80 },
      { id: 'budget_weekly', period_type: 'weekly', category_id: null, amount: 8000, alert_threshold_pct: 80 },
      { id: 'budget_daily', period_type: 'daily', category_id: null, amount: 1500, alert_threshold_pct: 80 },
      { id: 'budget_cat_food', period_type: 'category', category_id: 'cat_exp_food', amount: 5000, alert_threshold_pct: 80 },
      { id: 'budget_cat_groceries', period_type: 'category', category_id: 'cat_exp_groceries', amount: 4000, alert_threshold_pct: 80 },
      { id: 'budget_cat_transport', period_type: 'category', category_id: 'cat_exp_transport', amount: 2500, alert_threshold_pct: 80 },
      { id: 'budget_cat_shopping', period_type: 'category', category_id: 'cat_exp_shopping', amount: 3000, alert_threshold_pct: 80 },
    ],
    savingsGoals: [
      { id: 'goal_1', name: 'Emergency Fund', target: 150000, saved: 95000, target_date: toIsoDate(new Date(curYear + 1, 5, 30)), description: '6-month liquid safety reserve', created_at: '2026-01-01' },
      { id: 'goal_2', name: 'MacBook Pro Workstation', target: 180000, saved: 72000, target_date: toIsoDate(new Date(curYear + 1, 2, 15)), description: 'Upgrade primary development laptop', created_at: '2026-01-02' },
      { id: 'goal_3', name: 'Kerala Backwaters Trip', target: 45000, saved: 31000, target_date: toIsoDate(new Date(curYear + 1, 0, 20)), description: 'Annual winter travel fund', created_at: '2026-01-03' },
    ],
    savingsHistory: [
      { id: 'sh_1', goal_id: 'goal_1', goal_name: 'Emergency Fund', type: 'deposit', amount: 50000, tx_date: toIsoDate(new Date(curYear, curMonth - 3, 5)), notes: 'Initial reserve transfer' },
      { id: 'sh_2', goal_id: 'goal_1', goal_name: 'Emergency Fund', type: 'deposit', amount: 45000, tx_date: toIsoDate(new Date(curYear, curMonth - 1, 5)), notes: 'Monthly salary allocation' },
      { id: 'sh_3', goal_id: 'goal_2', goal_name: 'MacBook Pro Workstation', type: 'deposit', amount: 72000, tx_date: toIsoDate(new Date(curYear, curMonth - 2, 12)), notes: 'Freelance bonus transfer' },
      { id: 'sh_4', goal_id: 'goal_3', goal_name: 'Kerala Backwaters Trip', type: 'deposit', amount: 31000, tx_date: toIsoDate(new Date(curYear, curMonth - 1, 20)), notes: 'Travel fund top-up' },
    ],
    recurringTransactions: [
      { id: 'rec_1', title: 'Apartment Rent', type: 'expense', amount: 6500, frequency: 'monthly', due_date: firstOfMonth, next_run_date: nextMonth5, last_generated_date: firstOfMonth, status: 'paid', category_id: 'cat_exp_rent', payment_method_id: 'pm_netbanking', reminder_days: 3 },
      { id: 'rec_2', title: 'Cloud & Music Subscriptions', type: 'expense', amount: 699, frequency: 'monthly', due_date: thisMonth10, next_run_date: thisMonth10, last_generated_date: null, status: 'unpaid', category_id: 'cat_exp_subscriptions', payment_method_id: 'pm_credit', reminder_days: 3 },
      { id: 'rec_3', title: 'Mobile Postpaid Plan', type: 'expense', amount: 599, frequency: 'monthly', due_date: thisMonth15, next_run_date: thisMonth15, last_generated_date: null, status: 'unpaid', category_id: 'cat_exp_bills', payment_method_id: 'pm_upi', reminder_days: 3 },
    ],
    challenges: [
      {
        id: 'chal_1',
        title: 'Zero Impulse Shopping (14 Days)',
        description: 'Avoid non-essential online shopping for 14 days',
        category_id: 'cat_exp_shopping',
        targetAmount: 3000,
        loggedSaved: 450,
        success_days: 1,
        start_date: toIsoDate(new Date(curYear, curMonth, 1)),
        end_date: toIsoDate(new Date(curYear, curMonth, 14)),
        status: 'ongoing',
      },
      {
        id: 'chal_2',
        title: 'Home-Cooked Weekdays',
        description: 'Pack lunch on all office days for 30 days',
        category_id: 'cat_exp_food',
        targetAmount: 2500,
        loggedSaved: 2500,
        success_days: 20,
        start_date: toIsoDate(new Date(curYear, curMonth - 1, 1)),
        end_date: toIsoDate(new Date(curYear, curMonth - 1, 30)),
        status: 'completed',
      },
    ],
    assets: [
      { id: 'asset_1', name: 'Primary Bank Balance', category: 'Cash', amount: 78500, notes: 'HDFC Savings Account' },
      { id: 'asset_2', name: 'Emergency Reserve FD', category: 'Savings', amount: 95000, notes: 'Liquid fixed deposit' },
      { id: 'asset_3', name: 'Nifty 50 Index Fund', category: 'Investments', amount: 240000, notes: 'Monthly SIP portfolio' },
    ],
    liabilities: [
      { id: 'liab_1', name: 'Credit Card Statement', category: 'Credit Card Dues', amount: 9500, notes: 'Auto-pay scheduled' },
      { id: 'liab_2', name: 'Education Loan Balance', category: 'Loans', amount: 42000, notes: 'Remaining principal' },
    ],
    notifications: [
      { id: 'notif_1', type: 'upcoming_bill', title: 'Upcoming Bill: Cloud & Music Subscriptions', message: '₹699 is due soon via Credit Card.', severity: 'info', is_read: 0, created_at: new Date().toISOString() },
      { id: 'notif_2', type: 'goal_progress', title: 'Emergency Fund Reached 63%', message: 'You have saved ₹95,000 toward your ₹1,50,000 target.', severity: 'success', is_read: 0, created_at: new Date().toISOString() },
      { id: 'notif_3', type: 'daily_limit', title: 'Daily Spending at 76.7%', message: 'You have spent ₹1,150 out of your ₹1,500 daily limit today.', severity: 'warning', is_read: 0, created_at: new Date().toISOString() },
    ],
  };
}
