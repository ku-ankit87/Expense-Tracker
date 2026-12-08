export type NavSection =
  | 'dashboard'
  | 'transactions'
  | 'analytics'
  | 'budgets'
  | 'savings'
  | 'calendar'
  | 'reports'
  | 'insights'
  | 'notifications'
  | 'settings';

export type DatePeriod =
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'last30'
  | 'week'
  | 'month'
  | 'last_month'
  | 'year'
  | 'custom';

export interface UserProfile {
  id: string;
  name: string;
  username?: string;
  email: string;
  openingBalance: number;
  currency: 'INR' | 'USD' | 'EUR' | 'GBP';
  date_format: string;
  theme: 'light' | 'dark';
  dailyLimit: number;
  avatarUrl?: string | null;
  authProvider?: 'password' | 'google' | 'demo';
  hasRecoveryPin?: boolean;
}

export interface NotificationSettings {
  notify_budget_80: number;
  notify_budget_exceeded: number;
  notify_upcoming_bills: number;
  notify_daily_limit: number;
  notify_unusual_spend: number;
  notify_goal_progress: number;
}

export interface CategoryItem {
  id: string;
  name: string;
  type: 'expense' | 'income';
  icon: string;
  color: string;
  is_default: number;
}

export interface PaymentMethodItem {
  id: string;
  name: string;
  icon: string;
  is_default: number;
}

export interface TransactionItem {
  id: string;
  type: 'expense' | 'income';
  title: string;
  amount: number;
  tx_date: string;
  tx_time: string | null;
  category_id: string;
  payment_method_id: string;
  category_name: string;
  category_icon: string;
  category_color: string;
  payment_method_name: string;
  notes: string;
  receipt_id?: string | null;
  photo_id?: string | null;
  has_photo?: boolean;
  is_refund: number;
}

export interface DashboardResponse {
  range: {
    start: string;
    end: string;
    prevStart: string;
    prevEnd: string;
    label: string;
  };
  summary: {
    budget: number;
    monthlyBudget: number;
    spent: number;
    remainingBudget: number;
    spendingPercentage: number;
    income: number;
    expenses: number;
    remainingBalance: number;
    netSavings: number;
    savingsGoalsTotal: number;
    savingsRate: number;
    txCount: number;
    incomeChangePct: number | null;
    expenseChangePct: number | null;
    savingsChangePct: number | null;
    dailyLimit: number;
    todaySpent: number;
  };
  categoryBreakdown: Array<{
    id: string;
    name: string;
    icon: string;
    color: string;
    spent: number;
    percentage: number;
  }>;
  recentTransactions: TransactionItem[];
}

export interface AnalyticsResponse {
  range: { start: string; end: string; label: string };
  daily: Array<{ date: string; amount: number }>;
  weekly: Array<{ week: string; expense: number; income: number }>;
  monthly: Array<{ month: string; income: number; expense: number }>;
  categories: Array<{ name: string; color: string; amount: number }>;
  savingsGrowth: Array<{ month: string; net: number; cumulative: number }>;
  yearly: Array<{ label: string; amount: number }>;
  paymentMethods: Array<{ name: string; amount: number }>;
  comparison: {
    currentMonth: { income: number; expense: number; savings: number };
    previousMonth: { income: number; expense: number; savings: number };
    incomeChangePct: number | null;
    expenseChangePct: number | null;
    savingsChangePct: number | null;
    categories: Array<{ name: string; current: number; previous: number; changePct: number | null }>;
  };
  prediction: {
    predictedMonthlyExpense: number;
    currentSpending: number;
    monthlyBudget: number;
    remainingBudget: number;
    projectedDelta: number;
    basis: string;
    isEstimate: boolean;
  };
  healthScore: {
    score: number;
    breakdown: Record<string, { score: number; max: number; label: string }>;
  };
}

export interface BudgetItem {
  id: string;
  period_type: 'monthly' | 'weekly' | 'daily' | 'category';
  category_id: string | null;
  category_name?: string;
  category_color?: string;
  amount: number;
  spent: number;
  remaining: number;
  percentage: number;
  status: 'On Track' | 'Approaching Limit' | 'Budget Exceeded';
  alert_threshold_pct: number;
}

export interface SavingsGoalItem {
  id: string;
  name: string;
  target: number;
  saved: number;
  remaining: number;
  progressPct: number;
  target_date: string | null;
  description: string;
}

export interface SavingsHistoryItem {
  id: string;
  goal_id: string;
  goal_name: string;
  type: 'deposit' | 'withdrawal';
  amount: number;
  tx_date: string;
  notes: string;
}

export interface RecurringItem {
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
  category_name: string;
  payment_method_name: string;
  reminder_days: number;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  severity: 'info' | 'success' | 'warning' | 'danger';
  is_read: number;
  created_at: string;
}

export interface ChallengeItem {
  id: string;
  title: string;
  description: string;
  category_id: string | null;
  category_name?: string;
  targetAmount: number;
  loggedSaved: number;
  success_days: number;
  start_date: string;
  end_date: string;
  status: 'ongoing' | 'completed' | 'failed';
}

export interface NetWorthData {
  assets: Array<{ id: string; name: string; category: string; amount: number; notes: string }>;
  liabilities: Array<{ id: string; name: string; category: string; amount: number; notes: string }>;
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
}
