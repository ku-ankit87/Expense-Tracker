import { db } from './db';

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

export interface DateRange {
  start: string;
  end: string;
  prevStart: string;
  prevEnd: string;
  label: string;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function resolveDateRange(
  period: string = 'month',
  customStart?: string,
  customEnd?: string
): DateRange {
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
    const dayOfWeek = (today.getDay() + 6) % 7; // Monday = 0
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

  // Default: This Month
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

export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

function pctChange(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? 100 : null;
  return Number((((current - previous) / previous) * 100).toFixed(2));
}

export function getDashboardData(
  userId: number,
  period: string = 'month',
  customStart?: string,
  customEnd?: string
) {
  const range = resolveDateRange(period, customStart, customEnd);
  const user = db
    .prepare(`SELECT opening_balance_paise, daily_limit_paise FROM users WHERE id = ?`)
    .get(userId) as { opening_balance_paise: number; daily_limit_paise: number };

  const sumPeriod = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN type = 'income' THEN amount_paise ELSE 0 END), 0) AS income_paise,
      COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_paise ELSE 0 END), 0) AS expense_paise,
      COUNT(*) AS tx_count
    FROM transactions
    WHERE user_id = ? AND tx_date BETWEEN ? AND ?
  `);

  const cur = sumPeriod.get(userId, range.start, range.end) as {
    income_paise: number;
    expense_paise: number;
    tx_count: number;
  };
  const prev = sumPeriod.get(userId, range.prevStart, range.prevEnd) as {
    income_paise: number;
    expense_paise: number;
    tx_count: number;
  };

  const allTime = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN type = 'income' THEN amount_paise ELSE 0 END), 0) AS income_paise,
        COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_paise ELSE 0 END), 0) AS expense_paise
       FROM transactions WHERE user_id = ?`
    )
    .get(userId) as { income_paise: number; expense_paise: number };

  const monthlyBudgetRow = db
    .prepare(
      `SELECT amount_paise, alert_threshold_pct FROM budgets WHERE user_id = ? AND period_type = 'monthly' LIMIT 1`
    )
    .get(userId) as { amount_paise: number; alert_threshold_pct: number } | undefined;

  const weeklyBudgetRow = db
    .prepare(
      `SELECT amount_paise FROM budgets WHERE user_id = ? AND period_type = 'weekly' LIMIT 1`
    )
    .get(userId) as { amount_paise: number } | undefined;

  const dailyBudgetRow = db
    .prepare(
      `SELECT amount_paise FROM budgets WHERE user_id = ? AND period_type = 'daily' LIMIT 1`
    )
    .get(userId) as { amount_paise: number } | undefined;

  const monthlyBudgetPaise = monthlyBudgetRow?.amount_paise ?? 3000000;
  let activeBudgetPaise = monthlyBudgetPaise;
  if (period === 'today' || period === 'yesterday') {
    activeBudgetPaise = dailyBudgetRow?.amount_paise ?? user.daily_limit_paise ?? Math.round(monthlyBudgetPaise / 30);
  } else if (period === 'week' || period === 'last7') {
    activeBudgetPaise = weeklyBudgetRow?.amount_paise ?? Math.round(monthlyBudgetPaise / 4);
  } else if (period === 'year') {
    activeBudgetPaise = monthlyBudgetPaise * 12;
  }

  const totalSpentPaise = cur.expense_paise;
  const totalIncomePaise = cur.income_paise;
  const remainingBudgetPaise = activeBudgetPaise - totalSpentPaise;
  const spendingPct =
    activeBudgetPaise > 0
      ? Number(((totalSpentPaise / activeBudgetPaise) * 100).toFixed(2))
      : 0;

  const netSavingsPaise = totalIncomePaise - totalSpentPaise;
  const savingsRate =
    totalIncomePaise > 0
      ? Number(((netSavingsPaise / totalIncomePaise) * 100).toFixed(2))
      : 0;

  const totalGoalSaved = db
    .prepare(`SELECT COALESCE(SUM(saved_paise), 0) AS total FROM savings_goals WHERE user_id = ?`)
    .get(userId) as { total: number };

  const availableBalancePaise =
    (user?.opening_balance_paise ?? 0) + allTime.income_paise - allTime.expense_paise;

  // Today's spending vs daily limit
  const todayIso = toIsoDate(new Date());
  const todaySpendRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) AS spent FROM transactions WHERE user_id = ? AND type = 'expense' AND tx_date = ?`
    )
    .get(userId, todayIso) as { spent: number };

  // Category breakdown for selected period
  const categoryBreakdown = db
    .prepare(
      `SELECT
        c.id,
        c.name,
        c.icon,
        c.color,
        COALESCE(SUM(t.amount_paise), 0) AS spent_paise
       FROM categories c
       LEFT JOIN transactions t
         ON t.category_id = c.id
         AND t.user_id = c.user_id
         AND t.type = 'expense'
         AND t.tx_date BETWEEN ? AND ?
       WHERE c.user_id = ? AND c.type = 'expense'
       GROUP BY c.id
       ORDER BY spent_paise DESC, c.name ASC`
    )
    .all(range.start, range.end, userId) as Array<{
    id: number;
    name: string;
    icon: string;
    color: string;
    spent_paise: number;
  }>;

  const categoriesFormatted = categoryBreakdown.map((c) => ({
    id: c.id,
    name: c.name,
    icon: c.icon,
    color: c.color,
    spent: paiseToRupees(c.spent_paise),
    percentage:
      totalSpentPaise > 0
        ? Number(((c.spent_paise / totalSpentPaise) * 100).toFixed(1))
        : 0,
  }));

  // Recent transactions for selected period
  const recentTx = db
    .prepare(
      `SELECT
        t.id, t.type, t.title, t.amount_paise, t.tx_date, t.tx_time, t.notes, t.receipt_id, t.is_refund,
        c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
        pm.name AS payment_method_name
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       JOIN payment_methods pm ON pm.id = t.payment_method_id
       WHERE t.user_id = ? AND t.tx_date BETWEEN ? AND ?
       ORDER BY t.tx_date DESC, COALESCE(t.tx_time, '00:00') DESC, t.id DESC
       LIMIT 8`
    )
    .all(userId, range.start, range.end) as Array<Record<string, unknown>>;

  return {
    range,
    summary: {
      budget: paiseToRupees(activeBudgetPaise),
      monthlyBudget: paiseToRupees(monthlyBudgetPaise),
      spent: paiseToRupees(totalSpentPaise),
      remainingBudget: paiseToRupees(remainingBudgetPaise),
      spendingPercentage: spendingPct,
      income: paiseToRupees(totalIncomePaise),
      expenses: paiseToRupees(totalSpentPaise),
      remainingBalance: paiseToRupees(availableBalancePaise),
      netSavings: paiseToRupees(netSavingsPaise),
      savingsGoalsTotal: paiseToRupees(totalGoalSaved.total),
      savingsRate,
      txCount: cur.tx_count,
      incomeChangePct: pctChange(totalIncomePaise, prev.income_paise),
      expenseChangePct: pctChange(totalSpentPaise, prev.expense_paise),
      savingsChangePct: pctChange(
        Math.max(0, netSavingsPaise),
        Math.max(0, prev.income_paise - prev.expense_paise)
      ),
      dailyLimit: paiseToRupees(user.daily_limit_paise),
      todaySpent: paiseToRupees(todaySpendRow.spent),
    },
    categoryBreakdown: categoriesFormatted,
    recentTransactions: recentTx.map((t) => ({
      ...t,
      amount: paiseToRupees(Number(t.amount_paise)),
      has_photo: Boolean(t.receipt_id),
    })),
  };
}

export function getAnalyticsChartsData(
  userId: number,
  period: string = 'month',
  customStart?: string,
  customEnd?: string
) {
  const range = resolveDateRange(period, customStart, customEnd);
  const now = new Date();

  // 1. Daily spending bar chart (within range, capped or last 14 days if wide)
  const dailyRows = db
    .prepare(
      `SELECT tx_date, COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE user_id = ? AND type = 'expense' AND tx_date BETWEEN ? AND ?
       GROUP BY tx_date
       ORDER BY tx_date ASC`
    )
    .all(userId, range.start, range.end) as Array<{ tx_date: string; total: number }>;

  // 2. Weekly spending chart (last 6 weeks or within year)
  const weeklyRows = db
    .prepare(
      `SELECT strftime('%Y-W%W', tx_date) AS week_label,
              COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_paise ELSE 0 END), 0) AS expense_paise,
              COALESCE(SUM(CASE WHEN type = 'income' THEN amount_paise ELSE 0 END), 0) AS income_paise
       FROM transactions
       WHERE user_id = ? AND tx_date >= date('now', '-56 days')
       GROUP BY week_label
       ORDER BY week_label ASC`
    )
    .all(userId) as Array<{ week_label: string; expense_paise: number; income_paise: number }>;

  // 3. Monthly income vs expense line chart (last 6 months)
  const monthlyRows = db
    .prepare(
      `SELECT strftime('%Y-%m', tx_date) AS month_key,
              COALESCE(SUM(CASE WHEN type = 'income' THEN amount_paise ELSE 0 END), 0) AS income_paise,
              COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_paise ELSE 0 END), 0) AS expense_paise
       FROM transactions
       WHERE user_id = ? AND tx_date >= date('now', '-6 months', 'start of month')
       GROUP BY month_key
       ORDER BY month_key ASC`
    )
    .all(userId) as Array<{ month_key: string; income_paise: number; expense_paise: number }>;

  // 4. Category-wise spending doughnut
  const catRows = db
    .prepare(
      `SELECT c.name, c.color, COALESCE(SUM(t.amount_paise), 0) AS total
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       WHERE t.user_id = ? AND t.type = 'expense' AND t.tx_date BETWEEN ? AND ?
       GROUP BY c.id
       HAVING total > 0
       ORDER BY total DESC`
    )
    .all(userId, range.start, range.end) as Array<{ name: string; color: string; total: number }>;

  // 5. Savings growth chart (cumulative deposits minus withdrawals over time)
  const savingsRows = db
    .prepare(
      `SELECT strftime('%Y-%m', tx_date) AS month_key,
              COALESCE(SUM(CASE WHEN type = 'deposit' THEN amount_paise ELSE -amount_paise END), 0) AS net_paise
       FROM savings_history
       WHERE user_id = ?
       GROUP BY month_key
       ORDER BY month_key ASC`
    )
    .all(userId) as Array<{ month_key: string; net_paise: number }>;

  let runningSavings = 0;
  const savingsGrowth = savingsRows.map((r) => {
    runningSavings += r.net_paise;
    return {
      month: r.month_key,
      net: paiseToRupees(r.net_paise),
      cumulative: paiseToRupees(Math.max(0, runningSavings)),
    };
  });

  // 6. Yearly spending chart (grouped by year or 12 months of selected year)
  const yearStr = String(now.getFullYear());
  const yearlyMonthlyRows = db
    .prepare(
      `SELECT strftime('%m', tx_date) AS m_num,
              COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_paise ELSE 0 END), 0) AS expense_paise
       FROM transactions
       WHERE user_id = ? AND strftime('%Y', tx_date) = ?
       GROUP BY m_num
       ORDER BY m_num ASC`
    )
    .all(userId, yearStr) as Array<{ m_num: string; expense_paise: number }>;

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const yearlyMap = new Map(yearlyMonthlyRows.map((r) => [r.m_num, paiseToRupees(r.expense_paise)]));
  const yearlySeries = monthNames.map((label, idx) => ({
    label,
    amount: yearlyMap.get(String(idx + 1).padStart(2, '0')) ?? 0,
  }));

  // 7. Payment-method breakdown chart
  const pmRows = db
    .prepare(
      `SELECT pm.name, COALESCE(SUM(t.amount_paise), 0) AS total
       FROM transactions t
       JOIN payment_methods pm ON pm.id = t.payment_method_id
       WHERE t.user_id = ? AND t.type = 'expense' AND t.tx_date BETWEEN ? AND ?
       GROUP BY pm.id
       HAVING total > 0
       ORDER BY total DESC`
    )
    .all(userId, range.start, range.end) as Array<{ name: string; total: number }>;

  // Month-to-Month comparison (current month vs previous month)
  const curMonthRange = resolveDateRange('month');
  const prevMonthRange = resolveDateRange('last_month');

  const curM = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN type='income' THEN amount_paise ELSE 0 END),0) AS inc,
         COALESCE(SUM(CASE WHEN type='expense' THEN amount_paise ELSE 0 END),0) AS exp
       FROM transactions WHERE user_id = ? AND tx_date BETWEEN ? AND ?`
    )
    .get(userId, curMonthRange.start, curMonthRange.end) as { inc: number; exp: number };

  const prevM = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN type='income' THEN amount_paise ELSE 0 END),0) AS inc,
         COALESCE(SUM(CASE WHEN type='expense' THEN amount_paise ELSE 0 END),0) AS exp
       FROM transactions WHERE user_id = ? AND tx_date BETWEEN ? AND ?`
    )
    .get(userId, prevMonthRange.start, prevMonthRange.end) as { inc: number; exp: number };

  const catCompareRows = db
    .prepare(
      `SELECT c.name,
         COALESCE(SUM(CASE WHEN t.tx_date BETWEEN ? AND ? THEN t.amount_paise ELSE 0 END), 0) AS cur_paise,
         COALESCE(SUM(CASE WHEN t.tx_date BETWEEN ? AND ? THEN t.amount_paise ELSE 0 END), 0) AS prev_paise
       FROM categories c
       LEFT JOIN transactions t ON t.category_id = c.id AND t.user_id = c.user_id AND t.type = 'expense'
       WHERE c.user_id = ? AND c.type = 'expense'
       GROUP BY c.id
       HAVING cur_paise > 0 OR prev_paise > 0
       ORDER BY cur_paise DESC`
    )
    .all(
      curMonthRange.start,
      curMonthRange.end,
      prevMonthRange.start,
      prevMonthRange.end,
      userId
    ) as Array<{ name: string; cur_paise: number; prev_paise: number }>;

  // Expense Prediction (weighted average of past 3 completed months + current run-rate)
  const past3Months = monthlyRows.filter(
    (r) => r.month_key !== curMonthRange.start.slice(0, 7)
  );
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const dayOfMonth = Math.max(1, now.getDate());
  const currentMonthSpent = paiseToRupees(curM.exp);
  const runRateEstimate = Math.round((currentMonthSpent / dayOfMonth) * daysInMonth);
  let predictedMonthlyExpense = runRateEstimate;
  let predictionBasis = 'Current month pace estimate';
  if (past3Months.length > 0) {
    const avgPast =
      past3Months.reduce((acc, r) => acc + paiseToRupees(r.expense_paise), 0) /
      past3Months.length;
    predictedMonthlyExpense = Math.round(avgPast * 0.65 + runRateEstimate * 0.35);
    predictionBasis = `Estimated from ${past3Months.length}-month history & current pace`;
  }

  const monthlyBudgetRow = db
    .prepare(`SELECT amount_paise FROM budgets WHERE user_id = ? AND period_type = 'monthly' LIMIT 1`)
    .get(userId) as { amount_paise: number } | undefined;
  const monthlyBudgetRupees = paiseToRupees(monthlyBudgetRow?.amount_paise ?? 3000000);

  // Financial Health Score (0–100, transparent breakdown, NOT a credit score)
  const curInc = paiseToRupees(curM.inc);
  const savingsRateScore =
    curInc > 0
      ? Math.min(35, Math.round(Math.max(0, ((curInc - currentMonthSpent) / curInc) * 100) * 1.15))
      : 10;
  const budgetRatio = monthlyBudgetRupees > 0 ? currentMonthSpent / monthlyBudgetRupees : 1;
  const budgetScore =
    budgetRatio <= 0.75 ? 30 : budgetRatio <= 1 ? Math.round(30 - (budgetRatio - 0.75) * 60) : Math.max(0, 15 - Math.round((budgetRatio - 1) * 30));

  const goals = db
    .prepare(`SELECT target_paise, saved_paise FROM savings_goals WHERE user_id = ?`)
    .all(userId) as Array<{ target_paise: number; saved_paise: number }>;
  const avgGoalPct =
    goals.length > 0
      ? goals.reduce((acc, g) => acc + Math.min(1, g.saved_paise / g.target_paise), 0) / goals.length
      : 0.4;
  const goalScore = Math.round(avgGoalPct * 20);

  const consistencyScore = past3Months.length >= 2 ? 15 : 10;
  const totalHealthScore = Math.min(100, Math.max(0, savingsRateScore + budgetScore + goalScore + consistencyScore));

  return {
    range,
    daily: dailyRows.map((r) => ({ date: r.tx_date, amount: paiseToRupees(r.total) })),
    weekly: weeklyRows.map((r) => ({
      week: r.week_label,
      expense: paiseToRupees(r.expense_paise),
      income: paiseToRupees(r.income_paise),
    })),
    monthly: monthlyRows.map((r) => ({
      month: r.month_key,
      income: paiseToRupees(r.income_paise),
      expense: paiseToRupees(r.expense_paise),
    })),
    categories: catRows.map((r) => ({
      name: r.name,
      color: r.color,
      amount: paiseToRupees(r.total),
    })),
    savingsGrowth,
    yearly: yearlySeries,
    paymentMethods: pmRows.map((r) => ({ name: r.name, amount: paiseToRupees(r.total) })),
    comparison: {
      currentMonth: {
        income: paiseToRupees(curM.inc),
        expense: paiseToRupees(curM.exp),
        savings: paiseToRupees(curM.inc - curM.exp),
      },
      previousMonth: {
        income: paiseToRupees(prevM.inc),
        expense: paiseToRupees(prevM.exp),
        savings: paiseToRupees(prevM.inc - prevM.exp),
      },
      incomeChangePct: pctChange(curM.inc, prevM.inc),
      expenseChangePct: pctChange(curM.exp, prevM.exp),
      savingsChangePct: pctChange(curM.inc - curM.exp, prevM.inc - prevM.exp),
      categories: catCompareRows.map((c) => ({
        name: c.name,
        current: paiseToRupees(c.cur_paise),
        previous: paiseToRupees(c.prev_paise),
        changePct: pctChange(c.cur_paise, c.prev_paise),
      })),
    },
    prediction: {
      predictedMonthlyExpense,
      currentSpending: currentMonthSpent,
      monthlyBudget: monthlyBudgetRupees,
      remainingBudget: monthlyBudgetRupees - currentMonthSpent,
      projectedDelta: monthlyBudgetRupees - predictedMonthlyExpense,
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

export function evaluateBudgetAlerts(userId: number): void {
  const settings = db
    .prepare(`SELECT * FROM user_settings WHERE user_id = ?`)
    .get(userId) as
    | {
        notify_budget_80: number;
        notify_budget_exceeded: number;
        notify_daily_limit: number;
      }
    | undefined;

  const monthRange = resolveDateRange('month');
  const monthSpentRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) AS spent FROM transactions WHERE user_id = ? AND type = 'expense' AND tx_date BETWEEN ? AND ?`
    )
    .get(userId, monthRange.start, monthRange.end) as { spent: number };

  const monthlyBudget = db
    .prepare(`SELECT amount_paise FROM budgets WHERE user_id = ? AND period_type = 'monthly' LIMIT 1`)
    .get(userId) as { amount_paise: number } | undefined;

  if (monthlyBudget && monthlyBudget.amount_paise > 0) {
    const pct = (monthSpentRow.spent / monthlyBudget.amount_paise) * 100;
    if (pct >= 100 && (settings?.notify_budget_exceeded ?? 1)) {
      const exists = db
        .prepare(
          `SELECT id FROM notifications WHERE user_id = ? AND type = 'budget_exceeded' AND date(created_at) = date('now')`
        )
        .get(userId);
      if (!exists) {
        db.prepare(
          `INSERT INTO notifications (user_id, type, title, message, severity) VALUES (?, 'budget_exceeded', 'Monthly Budget Exceeded', ?, 'danger')`
        ).run(
          userId,
          `Monthly spending reached ${pct.toFixed(1)}% (₹${paiseToRupees(monthSpentRow.spent).toLocaleString('en-IN')} of ₹${paiseToRupees(monthlyBudget.amount_paise).toLocaleString('en-IN')}).`
        );
      }
    } else if (pct >= 80 && (settings?.notify_budget_80 ?? 1)) {
      const exists = db
        .prepare(
          `SELECT id FROM notifications WHERE user_id = ? AND type = 'budget_80' AND date(created_at) = date('now')`
        )
        .get(userId);
      if (!exists) {
        db.prepare(
          `INSERT INTO notifications (user_id, type, title, message, severity) VALUES (?, 'budget_80', 'Monthly Budget Reached 80%', ?, 'warning')`
        ).run(
          userId,
          `You have used ${pct.toFixed(1)}% of your monthly budget.`
        );
      }
    }
  }

  // Daily spending limit alert
  const user = db.prepare(`SELECT daily_limit_paise FROM users WHERE id = ?`).get(userId) as {
    daily_limit_paise: number;
  };
  const todayIso = toIsoDate(new Date());
  const todayRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) AS spent FROM transactions WHERE user_id = ? AND type = 'expense' AND tx_date = ?`
    )
    .get(userId, todayIso) as { spent: number };

  if (user.daily_limit_paise > 0 && (settings?.notify_daily_limit ?? 1)) {
    const dailyPct = (todayRow.spent / user.daily_limit_paise) * 100;
    if (dailyPct >= 100) {
      const exists = db
        .prepare(
          `SELECT id FROM notifications WHERE user_id = ? AND type = 'daily_limit_exceeded' AND date(created_at) = date('now')`
        )
        .get(userId);
      if (!exists) {
        db.prepare(
          `INSERT INTO notifications (user_id, type, title, message, severity) VALUES (?, 'daily_limit_exceeded', 'Daily Spending Limit Exceeded', ?, 'danger')`
        ).run(
          userId,
          `Today's spending (₹${paiseToRupees(todayRow.spent).toLocaleString('en-IN')}) exceeded your ₹${paiseToRupees(user.daily_limit_paise).toLocaleString('en-IN')} daily limit.`
        );
      }
    }
  }
}
