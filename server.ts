import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import 'dotenv/config';
import {
  checkAuthRateLimit,
  clearAuthFailures,
  clearSessionCookie,
  consumePasswordResetToken,
  createPasswordResetToken,
  createSession,
  recordAuthFailure,
  requireAuth,
  revokeAllUserSessions,
  revokeSession,
  setSessionCookie,
  type AuthedRequest,
} from './server/auth';
import {
  closeDatabase,
  db,
  ensureDemoAccount,
  hashPassword,
  initializeDatabase,
  seedUserDefaults,
  verifyPassword,
} from './server/db';
import {
  evaluateBudgetAlerts,
  getAnalyticsChartsData,
  getDashboardData,
  paiseToRupees,
  resolveDateRange,
  rupeesToPaise,
} from './server/finance';
import {
  extractReceiptDetails,
  generateFinancialInsights,
  generateFinancialInsightsFromSnapshot,
} from './server/ai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

initializeDatabase();
ensureDemoAccount();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '8mb' }));

function parsePositiveRupees(val: unknown): number | null {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0 || n > 100000000) return null;
  return n;
}

function parseNonNegativeRupees(val: unknown): number | null {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 100000000) return null;
  return n;
}

function isValidIsoDate(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function formatServerUser(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    username: typeof row.username === 'string' && row.username ? row.username : undefined,
    email: String(row.email || ''),
    openingBalance: paiseToRupees(Number(row.opening_balance_paise || 0)),
    currency: String(row.currency || 'INR'),
    date_format: String(row.date_format || 'DD/MM/YYYY'),
    theme: row.theme === 'dark' ? 'dark' : 'light',
    dailyLimit: paiseToRupees(Number(row.daily_limit_paise || 150000)),
    authProvider: 'password' as const,
    hasRecoveryPin: Boolean(row.has_recovery_pin ?? row.has_pin),
  };
}

// ---------------- AUTH ROUTES ----------------

app.post('/api/auth/register', (req, res) => {
  const { name, username, email, password, recoveryPin, openingBalance, monthlyBudget } =
    req.body ?? {};
  const cleanUsername = typeof username === 'string' ? username.trim().toLowerCase() : '';
  if (!/^[a-z0-9._-]{3,30}$/.test(cleanUsername)) {
    res.status(400).json({
      error: 'Username must be 3–30 characters using letters, numbers, ., _, or -.',
    });
    return;
  }
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters.' });
    return;
  }
  const cleanPin = typeof recoveryPin === 'string' ? recoveryPin.trim() : '';
  if (!/^\d{4,6}$/.test(cleanPin)) {
    res.status(400).json({ error: 'Recovery PIN must be 4 to 6 digits.' });
    return;
  }

  const cleanName =
    typeof name === 'string' && name.trim().length >= 2 ? name.trim().slice(0, 80) : cleanUsername;

  const opening = parseNonNegativeRupees(openingBalance ?? 0);
  if (opening === null) {
    res.status(400).json({ error: 'Opening balance must be zero or positive.' });
    return;
  }

  const initialBudget =
    monthlyBudget !== undefined && monthlyBudget !== null && monthlyBudget !== ''
      ? parsePositiveRupees(monthlyBudget)
      : 30000;
  if (initialBudget === null) {
    res.status(400).json({ error: 'Monthly budget must be greater than zero.' });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingEmail = db.prepare(`SELECT id FROM users WHERE email = ?`).get(normalizedEmail);
  if (existingEmail) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }
  const existingUsername = db
    .prepare(`SELECT id FROM users WHERE username = ?`)
    .get(cleanUsername);
  if (existingUsername) {
    res.status(409).json({ error: 'This username is already taken.' });
    return;
  }

  const userId = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO users (name, username, email, password_hash, recovery_pin_hash, opening_balance_paise)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        cleanName,
        cleanUsername,
        normalizedEmail,
        hashPassword(password),
        hashPassword(cleanPin),
        rupeesToPaise(opening)
      );
    const uid = Number(info.lastInsertRowid);
    seedUserDefaults(uid, rupeesToPaise(initialBudget));
    return uid;
  })();

  const user = db
    .prepare(
      `SELECT id, name, username, email, opening_balance_paise, currency, date_format, theme, daily_limit_paise,
              CASE WHEN recovery_pin_hash IS NOT NULL THEN 1 ELSE 0 END AS has_pin
       FROM users WHERE id = ?`
    )
    .get(userId) as Record<string, unknown>;

  const { token } = createSession(userId);
  setSessionCookie(res, token);
  res.status(201).json({
    token,
    user: formatServerUser(user),
  });
});

app.post('/api/auth/login', (req, res) => {
  const { identifier, email, password } = req.body ?? {};
  const rawLogin = typeof identifier === 'string' ? identifier : email;
  if (typeof rawLogin !== 'string' || !rawLogin.trim() || typeof password !== 'string') {
    res.status(400).json({ error: 'Email/username and password are required.' });
    return;
  }

  const cleanLogin = rawLogin.trim().toLowerCase();
  const rateKey = `login:${req.ip || 'unknown'}:${cleanLogin}`;
  if (!checkAuthRateLimit(rateKey, 10)) {
    res.status(429).json({ error: 'Too many sign-in attempts. Please wait 15 minutes.' });
    return;
  }

  const row = db
    .prepare(
      `SELECT id, name, username, email, password_hash, opening_balance_paise, currency, date_format, theme, daily_limit_paise,
              CASE WHEN recovery_pin_hash IS NOT NULL THEN 1 ELSE 0 END AS has_pin
       FROM users WHERE email = ? OR username = ?`
    )
    .get(cleanLogin, cleanLogin) as
    | (Record<string, unknown> & { id: number; password_hash: string })
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    recordAuthFailure(rateKey);
    res.status(401).json({ error: 'Invalid email/username or password.' });
    return;
  }

  clearAuthFailures(rateKey);
  const { token } = createSession(row.id);
  setSessionCookie(res, token);
  const { password_hash: _ph, ...safeUser } = row;
  res.json({
    token,
    user: formatServerUser(safeUser),
  });
});

app.post('/api/auth/demo', (_req, res) => {
  const userId = ensureDemoAccount();
  const user = db
    .prepare(
      `SELECT id, name, username, email, opening_balance_paise, currency, date_format, theme, daily_limit_paise,
              CASE WHEN recovery_pin_hash IS NOT NULL THEN 1 ELSE 0 END AS has_pin
       FROM users WHERE id = ?`
    )
    .get(userId) as Record<string, unknown>;

  const { token } = createSession(userId);
  setSessionCookie(res, token);
  res.json({
    token,
    user: formatServerUser(user),
  });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.authTokenHash) {
    revokeSession(req.authTokenHash);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.post('/api/auth/forgot-password', (req, res) => {
  const { identifier, email, recoveryPin } = req.body ?? {};
  const rawLogin = typeof identifier === 'string' ? identifier : email;
  if (typeof rawLogin !== 'string' || !rawLogin.trim()) {
    res.status(400).json({ error: 'Email or username is required.' });
    return;
  }
  const cleanPin = typeof recoveryPin === 'string' ? recoveryPin.trim() : '';
  if (!/^\d{4,6}$/.test(cleanPin)) {
    res.status(400).json({ error: 'Enter your 4 to 6 digit Recovery PIN.' });
    return;
  }

  const cleanLogin = rawLogin.trim().toLowerCase();
  const rateKey = `forgot:${req.ip || 'unknown'}:${cleanLogin}`;
  if (!checkAuthRateLimit(rateKey, 5)) {
    res.status(429).json({ error: 'Too many recovery attempts. Please wait 15 minutes.' });
    return;
  }

  const user = db
    .prepare(`SELECT id, recovery_pin_hash FROM users WHERE email = ? OR username = ?`)
    .get(cleanLogin, cleanLogin) as { id: number; recovery_pin_hash: string | null } | undefined;

  if (!user || !user.recovery_pin_hash || !verifyPassword(cleanPin, user.recovery_pin_hash)) {
    recordAuthFailure(rateKey);
    res.status(401).json({ error: 'Account or Recovery PIN does not match.' });
    return;
  }

  clearAuthFailures(rateKey);
  const resetToken = createPasswordResetToken(user.id);
  res.json({
    verified: true,
    resetToken,
    message: 'Recovery PIN verified. Set your new password.',
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const { token, newPassword } = req.body ?? {};
  if (typeof token !== 'string' || !token.trim()) {
    res.status(400).json({ error: 'Reset token is required.' });
    return;
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }
  const userId = consumePasswordResetToken(token.trim());
  if (!userId) {
    res.status(400).json({ error: 'Reset session expired or invalid. Verify your PIN again.' });
    return;
  }
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    hashPassword(newPassword),
    userId
  );
  revokeAllUserSessions(userId);
  clearSessionCookie(res);
  res.json({ message: 'Password updated! Sign in with your new password.' });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const settings = db
    .prepare(`SELECT * FROM user_settings WHERE user_id = ?`)
    .get(user.id) as Record<string, unknown> | undefined;

  res.json({
    user: formatServerUser(user as unknown as Record<string, unknown>),
    notificationSettings: settings ?? {
      notify_budget_80: 1,
      notify_budget_exceeded: 1,
      notify_upcoming_bills: 1,
      notify_daily_limit: 1,
      notify_unusual_spend: 1,
      notify_goal_progress: 1,
    },
  });
});

// ---------------- PROFILE & SETTINGS ----------------

app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { name, username, openingBalance, currency, dateFormat, theme, dailyLimit } =
    req.body ?? {};

  const updates: string[] = [];
  const params: unknown[] = [];

  if (typeof name === 'string' && name.trim().length >= 2) {
    updates.push('name = ?');
    params.push(name.trim().slice(0, 80));
  }
  if (typeof username === 'string' && username.trim()) {
    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(cleanUsername)) {
      res.status(400).json({
        error: 'Username must be 3–30 characters using letters, numbers, ., _, or -.',
      });
      return;
    }
    const conflict = db
      .prepare(`SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ?`)
      .get(cleanUsername, userId);
    if (conflict) {
      res.status(409).json({ error: 'This username is already taken.' });
      return;
    }
    updates.push('username = ?');
    params.push(cleanUsername);
  }
  if (openingBalance !== undefined) {
    const ob = parseNonNegativeRupees(openingBalance);
    if (ob === null) {
      res.status(400).json({ error: 'Invalid opening balance.' });
      return;
    }
    updates.push('opening_balance_paise = ?');
    params.push(rupeesToPaise(ob));
  }
  if (typeof currency === 'string' && ['INR', 'USD', 'EUR', 'GBP'].includes(currency)) {
    updates.push('currency = ?');
    params.push(currency);
  }
  if (typeof dateFormat === 'string' && ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].includes(dateFormat)) {
    updates.push('date_format = ?');
    params.push(dateFormat);
  }
  if (typeof theme === 'string' && ['light', 'dark'].includes(theme)) {
    updates.push('theme = ?');
    params.push(theme);
  }
  if (dailyLimit !== undefined) {
    const dl = parseNonNegativeRupees(dailyLimit);
    if (dl === null) {
      res.status(400).json({ error: 'Invalid daily limit.' });
      return;
    }
    updates.push('daily_limit_paise = ?');
    params.push(rupeesToPaise(dl));
    db.prepare(`UPDATE budgets SET amount_paise = ?, updated_at = datetime('now') WHERE user_id = ? AND period_type = 'daily'`).run(
      rupeesToPaise(dl),
      userId
    );
  }

  if (updates.length > 0) {
    updates.push(`updated_at = datetime('now')`);
    params.push(userId);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  }

  const updated = db
    .prepare(
      `SELECT id, name, username, email, opening_balance_paise, currency, date_format, theme, daily_limit_paise,
              CASE WHEN recovery_pin_hash IS NOT NULL THEN 1 ELSE 0 END AS has_pin
       FROM users WHERE id = ?`
    )
    .get(userId) as Record<string, unknown>;

  res.json({
    user: formatServerUser(updated),
  });
});

app.post('/api/profile/change-password', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    res.status(400).json({ error: 'Both current and new password are required.' });
    return;
  }
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }
  const row = db.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(userId) as {
    password_hash: string;
  };
  if (!verifyPassword(currentPassword, row.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    hashPassword(newPassword),
    userId
  );
  res.json({ message: 'Password updated successfully.' });
});

app.post('/api/profile/recovery-pin', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { currentPassword, recoveryPin } = req.body ?? {};
  if (typeof currentPassword !== 'string' || !currentPassword) {
    res.status(400).json({ error: 'Current password is required.' });
    return;
  }
  const cleanPin = typeof recoveryPin === 'string' ? recoveryPin.trim() : '';
  if (!/^\d{4,6}$/.test(cleanPin)) {
    res.status(400).json({ error: 'Recovery PIN must be 4 to 6 digits.' });
    return;
  }
  const row = db.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(userId) as {
    password_hash: string;
  };
  if (!verifyPassword(currentPassword, row.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  db.prepare(`UPDATE users SET recovery_pin_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    hashPassword(cleanPin),
    userId
  );
  res.json({ message: 'Recovery PIN updated.' });
});

app.post('/api/account/delete', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { password } = req.body ?? {};

  const row = db
    .prepare(`SELECT email, password_hash FROM users WHERE id = ?`)
    .get(userId) as { email: string; password_hash: string } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  if (row.email === 'arjun.mehta@pennywise.app') {
    res.status(400).json({ error: 'Built-in server demo user cannot be deleted.' });
    return;
  }

  if (typeof password !== 'string' || !password || !verifyPassword(password, row.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }

  db.transaction(() => {
    db.prepare(`DELETE FROM challenge_progress WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM challenges WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM savings_history WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM savings_goals WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM transactions WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM recurring_transactions WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM receipts WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM budgets WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM notifications WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM assets WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM liabilities WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM categories WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM payment_methods WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM user_settings WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM password_resets WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM users WHERE id = ?`).run(userId);
  })();

  clearSessionCookie(res);
  res.json({ ok: true, message: 'Account and all data permanently deleted.' });
});

app.patch('/api/settings/notifications', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const b = req.body ?? {};
  db.prepare(
    `UPDATE user_settings SET
      notify_budget_80 = ?,
      notify_budget_exceeded = ?,
      notify_upcoming_bills = ?,
      notify_daily_limit = ?,
      notify_unusual_spend = ?,
      notify_goal_progress = ?,
      updated_at = datetime('now')
     WHERE user_id = ?`
  ).run(
    b.notify_budget_80 ? 1 : 0,
    b.notify_budget_exceeded ? 1 : 0,
    b.notify_upcoming_bills ? 1 : 0,
    b.notify_daily_limit ? 1 : 0,
    b.notify_unusual_spend ? 1 : 0,
    b.notify_goal_progress ? 1 : 0,
    userId
  );
  const updated = db.prepare(`SELECT * FROM user_settings WHERE user_id = ?`).get(userId);
  res.json({ notificationSettings: updated });
});

// ---------------- DASHBOARD & ANALYTICS ----------------

app.get('/api/dashboard', requireAuth, (req: AuthedRequest, res) => {
  const period = String(req.query.period || 'month');
  const start = typeof req.query.start === 'string' ? req.query.start : undefined;
  const end = typeof req.query.end === 'string' ? req.query.end : undefined;
  res.json(getDashboardData(req.user!.id, period, start, end));
});

app.get('/api/analytics', requireAuth, (req: AuthedRequest, res) => {
  const period = String(req.query.period || 'month');
  const start = typeof req.query.start === 'string' ? req.query.start : undefined;
  const end = typeof req.query.end === 'string' ? req.query.end : undefined;
  res.json(getAnalyticsChartsData(req.user!.id, period, start, end));
});

app.get('/api/insights', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const insights = await generateFinancialInsights(req.user!.id);
    res.json(insights);
  } catch (err) {
    console.error('Insights error:', err);
    res.status(500).json({ error: 'Unable to generate insights right now.' });
  }
});

app.post('/api/insights', async (req, res) => {
  const b = req.body ?? {};
  const toFinite = (val: unknown, fallback = 0) => {
    const n = Number(val);
    return Number.isFinite(n) && Math.abs(n) <= 1000000000 ? n : fallback;
  };
  const topCategories = Array.isArray(b.topCategories)
    ? b.topCategories.slice(0, 8).map((c: Record<string, unknown>) => ({
        name: typeof c?.name === 'string' ? c.name.slice(0, 60) : 'Other',
        spent: toFinite(c?.spent, 0),
        percentage: toFinite(c?.percentage, 0),
      }))
    : [];
  const comparisonCategories = Array.isArray(b.comparisonCategories)
    ? b.comparisonCategories.slice(0, 10).map((c: Record<string, unknown>) => ({
        name: typeof c?.name === 'string' ? c.name.slice(0, 60) : 'Other',
        current: toFinite(c?.current, 0),
        previous: toFinite(c?.previous, 0),
        changePct:
          c?.changePct === null || c?.changePct === undefined ? null : toFinite(c.changePct, 0),
      }))
    : [];

  try {
    const insights = await generateFinancialInsightsFromSnapshot({
      monthlyBudget: toFinite(b.monthlyBudget, 30000),
      spent: toFinite(b.spent, 0),
      spendingPercentage: toFinite(b.spendingPercentage, 0),
      remainingBudget: toFinite(b.remainingBudget, 0),
      income: toFinite(b.income, 0),
      netSavings: toFinite(b.netSavings, 0),
      savingsRate: toFinite(b.savingsRate, 0),
      todaySpent: toFinite(b.todaySpent, 0),
      predictedMonthlyExpense: toFinite(b.predictedMonthlyExpense, 0),
      expenseChangePct:
        b.expenseChangePct === null || b.expenseChangePct === undefined
          ? null
          : toFinite(b.expenseChangePct, 0),
      topCategories,
      comparisonCategories,
    });
    res.json(insights);
  } catch (err) {
    console.error('Stateless insights error:', err);
    res.status(500).json({ error: 'Unable to generate insights right now.' });
  }
});

// ---------------- CATEGORIES & PAYMENT METHODS ----------------

app.get('/api/categories', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM categories WHERE user_id = ? ORDER BY type ASC, is_default DESC, name ASC`)
    .all(req.user!.id);
  res.json({ categories: rows });
});

app.post('/api/categories', requireAuth, (req: AuthedRequest, res) => {
  const { name, type, icon, color } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Category name is required.' });
    return;
  }
  if (type !== 'expense' && type !== 'income') {
    res.status(400).json({ error: 'Invalid category type.' });
    return;
  }
  try {
    const info = db
      .prepare(
        `INSERT INTO categories (user_id, name, type, icon, color, is_default) VALUES (?, ?, ?, ?, ?, 0)`
      )
      .run(
        req.user!.id,
        name.trim(),
        type,
        typeof icon === 'string' && icon ? icon : 'tag',
        typeof color === 'string' && color ? color : '#059669'
      );
    const created = db.prepare(`SELECT * FROM categories WHERE id = ?`).get(info.lastInsertRowid);
    res.status(201).json({ category: created });
  } catch {
    res.status(409).json({ error: 'Category already exists.' });
  }
});

app.put('/api/categories/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { name, icon, color } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Category name is required.' });
    return;
  }
  const existing = db
    .prepare(`SELECT id FROM categories WHERE id = ? AND user_id = ?`)
    .get(id, req.user!.id);
  if (!existing) {
    res.status(404).json({ error: 'Category not found.' });
    return;
  }
  db.prepare(`UPDATE categories SET name = ?, icon = ?, color = ? WHERE id = ? AND user_id = ?`).run(
    name.trim(),
    typeof icon === 'string' && icon ? icon : 'tag',
    typeof color === 'string' && color ? color : '#059669',
    id,
    req.user!.id
  );
  const updated = db.prepare(`SELECT * FROM categories WHERE id = ?`).get(id);
  res.json({ category: updated });
});

app.delete('/api/categories/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const cat = db
    .prepare(`SELECT id, is_default FROM categories WHERE id = ? AND user_id = ?`)
    .get(id, req.user!.id) as { id: number; is_default: number } | undefined;
  if (!cat) {
    res.status(404).json({ error: 'Category not found.' });
    return;
  }
  const used = db
    .prepare(`SELECT COUNT(*) AS cnt FROM transactions WHERE category_id = ? AND user_id = ?`)
    .get(id, req.user!.id) as { cnt: number };
  if (used.cnt > 0) {
    res.status(400).json({ error: 'Cannot delete a category that has transactions.' });
    return;
  }
  db.prepare(`DELETE FROM categories WHERE id = ? AND user_id = ?`).run(id, req.user!.id);
  res.json({ ok: true });
});

app.get('/api/payment-methods', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM payment_methods WHERE user_id = ? ORDER BY is_default DESC, name ASC`)
    .all(req.user!.id);
  res.json({ paymentMethods: rows });
});

app.post('/api/payment-methods', requireAuth, (req: AuthedRequest, res) => {
  const { name, icon } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Payment method name is required.' });
    return;
  }
  try {
    const info = db
      .prepare(`INSERT INTO payment_methods (user_id, name, icon, is_default) VALUES (?, ?, ?, 0)`)
      .run(req.user!.id, name.trim(), typeof icon === 'string' && icon ? icon : 'wallet');
    const created = db.prepare(`SELECT * FROM payment_methods WHERE id = ?`).get(info.lastInsertRowid);
    res.status(201).json({ paymentMethod: created });
  } catch {
    res.status(409).json({ error: 'Payment method already exists.' });
  }
});

app.delete('/api/payment-methods/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const used = db
    .prepare(`SELECT COUNT(*) AS cnt FROM transactions WHERE payment_method_id = ? AND user_id = ?`)
    .get(id, req.user!.id) as { cnt: number };
  if (used.cnt > 0) {
    res.status(400).json({ error: 'Cannot delete a payment method in use by existing transactions.' });
    return;
  }
  const result = db
    .prepare(`DELETE FROM payment_methods WHERE id = ? AND user_id = ?`)
    .run(id, req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Payment method not found.' });
    return;
  }
  res.json({ ok: true });
});

// ---------------- TRANSACTIONS ----------------

app.get('/api/transactions', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const period = typeof req.query.period === 'string' ? req.query.period : 'month';
  const startQ = typeof req.query.start === 'string' ? req.query.start : undefined;
  const endQ = typeof req.query.end === 'string' ? req.query.end : undefined;
  const type = typeof req.query.type === 'string' ? req.query.type : 'all';
  const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
  const paymentMethodId = req.query.paymentMethodId ? Number(req.query.paymentMethodId) : null;
  const minAmount = req.query.minAmount ? Number(req.query.minAmount) : null;
  const maxAmount = req.query.maxAmount ? Number(req.query.maxAmount) : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const sortBy = req.query.sortBy === 'amount' ? 't.amount_paise' : 't.tx_date';
  const sortDir = req.query.sortDir === 'asc' ? 'ASC' : 'DESC';
  const page = Math.max(1, Number(req.query.page || 1));
  const pageSize = Math.min(100, Math.max(5, Number(req.query.pageSize || 15)));

  const where: string[] = ['t.user_id = ?'];
  const params: unknown[] = [userId];

  if (period !== 'all') {
    const range = resolveDateRange(period, startQ, endQ);
    where.push('t.tx_date BETWEEN ? AND ?');
    params.push(range.start, range.end);
  }
  if (type === 'expense' || type === 'income') {
    where.push('t.type = ?');
    params.push(type);
  }
  if (categoryId) {
    where.push('t.category_id = ?');
    params.push(categoryId);
  }
  if (paymentMethodId) {
    where.push('t.payment_method_id = ?');
    params.push(paymentMethodId);
  }
  if (minAmount !== null && Number.isFinite(minAmount)) {
    where.push('t.amount_paise >= ?');
    params.push(rupeesToPaise(minAmount));
  }
  if (maxAmount !== null && Number.isFinite(maxAmount)) {
    where.push('t.amount_paise <= ?');
    params.push(rupeesToPaise(maxAmount));
  }
  if (search) {
    where.push('(t.title LIKE ? OR t.notes LIKE ? OR c.name LIKE ? OR pm.name LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q);
  }

  const whereSql = where.join(' AND ');

  const summary = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_paise ELSE 0 END), 0) AS income_paise,
        COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_paise ELSE 0 END), 0) AS expense_paise,
        COUNT(*) AS total_count
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       JOIN payment_methods pm ON pm.id = t.payment_method_id
       WHERE ${whereSql}`
    )
    .get(...params) as { income_paise: number; expense_paise: number; total_count: number };

  const offset = (page - 1) * pageSize;
  const rows = db
    .prepare(
      `SELECT
        t.id, t.type, t.title, t.amount_paise, t.tx_date, t.tx_time, t.category_id, t.payment_method_id,
        t.notes, t.receipt_id, t.is_refund, t.created_at,
        c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
        pm.name AS payment_method_name
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       JOIN payment_methods pm ON pm.id = t.payment_method_id
       WHERE ${whereSql}
       ORDER BY ${sortBy} ${sortDir}, COALESCE(t.tx_time, '00:00') DESC, t.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset) as Array<Record<string, unknown>>;

  res.json({
    transactions: rows.map((r) => ({
      ...r,
      amount: paiseToRupees(Number(r.amount_paise)),
    })),
    totals: {
      income: paiseToRupees(summary.income_paise),
      expenses: paiseToRupees(summary.expense_paise),
      netBalance: paiseToRupees(summary.income_paise - summary.expense_paise),
      count: summary.total_count,
    },
    pagination: {
      page,
      pageSize,
      totalCount: summary.total_count,
      totalPages: Math.max(1, Math.ceil(summary.total_count / pageSize)),
    },
  });
});

app.post('/api/transactions', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { type, title, amount, txDate, txTime, categoryId, paymentMethodId, notes, receiptId, isRefund } =
    req.body ?? {};

  if (type !== 'expense' && type !== 'income') {
    res.status(400).json({ error: 'Transaction type must be expense or income.' });
    return;
  }
  if (typeof title !== 'string' || !title.trim()) {
    res.status(400).json({ error: 'Title is required.' });
    return;
  }
  const parsedAmount = parsePositiveRupees(amount);
  if (parsedAmount === null) {
    res.status(400).json({ error: 'Amount must be greater than zero.' });
    return;
  }
  if (!isValidIsoDate(txDate)) {
    res.status(400).json({ error: 'Valid date (YYYY-MM-DD) is required.' });
    return;
  }

  const cat = db
    .prepare(`SELECT id FROM categories WHERE id = ? AND user_id = ? AND type = ?`)
    .get(Number(categoryId), userId, type);
  if (!cat) {
    res.status(400).json({ error: 'Invalid category selected.' });
    return;
  }
  const pm = db
    .prepare(`SELECT id FROM payment_methods WHERE id = ? AND user_id = ?`)
    .get(Number(paymentMethodId), userId);
  if (!pm) {
    res.status(400).json({ error: 'Invalid payment method selected.' });
    return;
  }

  let verifiedReceiptId: number | null = null;
  if (receiptId) {
    const rec = db
      .prepare(`SELECT id FROM receipts WHERE id = ? AND user_id = ?`)
      .get(Number(receiptId), userId);
    if (rec) {
      verifiedReceiptId = Number(receiptId);
      db.prepare(`UPDATE receipts SET status = 'reviewed' WHERE id = ? AND user_id = ?`).run(
        verifiedReceiptId,
        userId
      );
    }
  }

  const info = db
    .prepare(
      `INSERT INTO transactions (user_id, type, title, amount_paise, tx_date, tx_time, category_id, payment_method_id, notes, receipt_id, is_refund)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      userId,
      type,
      title.trim(),
      rupeesToPaise(parsedAmount),
      txDate,
      typeof txTime === 'string' && txTime ? txTime : null,
      Number(categoryId),
      Number(paymentMethodId),
      typeof notes === 'string' ? notes.trim() : '',
      verifiedReceiptId,
      isRefund ? 1 : 0
    );

  if (type === 'expense') {
    evaluateBudgetAlerts(userId);
  }

  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.put('/api/transactions/:id', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const id = Number(req.params.id);
  const existing = db
    .prepare(`SELECT id FROM transactions WHERE id = ? AND user_id = ?`)
    .get(id, userId);
  if (!existing) {
    res.status(404).json({ error: 'Transaction not found.' });
    return;
  }

  const { type, title, amount, txDate, txTime, categoryId, paymentMethodId, notes, isRefund } =
    req.body ?? {};
  if (type !== 'expense' && type !== 'income') {
    res.status(400).json({ error: 'Invalid type.' });
    return;
  }
  if (typeof title !== 'string' || !title.trim()) {
    res.status(400).json({ error: 'Title is required.' });
    return;
  }
  const parsedAmount = parsePositiveRupees(amount);
  if (parsedAmount === null) {
    res.status(400).json({ error: 'Amount must be greater than zero.' });
    return;
  }
  if (!isValidIsoDate(txDate)) {
    res.status(400).json({ error: 'Valid date is required.' });
    return;
  }

  const cat = db
    .prepare(`SELECT id FROM categories WHERE id = ? AND user_id = ? AND type = ?`)
    .get(Number(categoryId), userId, type);
  const pm = db
    .prepare(`SELECT id FROM payment_methods WHERE id = ? AND user_id = ?`)
    .get(Number(paymentMethodId), userId);
  if (!cat || !pm) {
    res.status(400).json({ error: 'Invalid category or payment method.' });
    return;
  }

  db.prepare(
    `UPDATE transactions
     SET type = ?, title = ?, amount_paise = ?, tx_date = ?, tx_time = ?, category_id = ?, payment_method_id = ?, notes = ?, is_refund = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  ).run(
    type,
    title.trim(),
    rupeesToPaise(parsedAmount),
    txDate,
    typeof txTime === 'string' && txTime ? txTime : null,
    Number(categoryId),
    Number(paymentMethodId),
    typeof notes === 'string' ? notes.trim() : '',
    isRefund ? 1 : 0,
    id,
    userId
  );

  if (type === 'expense') evaluateBudgetAlerts(userId);
  res.json({ ok: true });
});

app.delete('/api/transactions/:id', requireAuth, (req: AuthedRequest, res) => {
  const result = db
    .prepare(`DELETE FROM transactions WHERE id = ? AND user_id = ?`)
    .run(Number(req.params.id), req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Transaction not found.' });
    return;
  }
  res.json({ ok: true });
});

// ---------------- BUDGETS ----------------

app.get('/api/budgets', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT b.*, c.name AS category_name, c.icon AS category_icon, c.color AS category_color
       FROM budgets b
       LEFT JOIN categories c ON c.id = b.category_id
       WHERE b.user_id = ?
       ORDER BY CASE b.period_type WHEN 'monthly' THEN 1 WHEN 'weekly' THEN 2 WHEN 'daily' THEN 3 ELSE 4 END, c.name ASC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  const monthRange = resolveDateRange('month');
  const weekRange = resolveDateRange('week');
  const todayRange = resolveDateRange('today');

  const spentForPeriod = (start: string, end: string, categoryId: number | null) => {
    if (categoryId) {
      const r = db
        .prepare(
          `SELECT COALESCE(SUM(amount_paise), 0) AS s FROM transactions WHERE user_id = ? AND type = 'expense' AND category_id = ? AND tx_date BETWEEN ? AND ?`
        )
        .get(userId, categoryId, start, end) as { s: number };
      return r.s;
    }
    const r = db
      .prepare(
        `SELECT COALESCE(SUM(amount_paise), 0) AS s FROM transactions WHERE user_id = ? AND type = 'expense' AND tx_date BETWEEN ? AND ?`
      )
      .get(userId, start, end) as { s: number };
    return r.s;
  };

  const formatted = rows.map((b) => {
    let range = monthRange;
    if (b.period_type === 'weekly') range = weekRange;
    if (b.period_type === 'daily') range = todayRange;

    const spentPaise = spentForPeriod(
      range.start,
      range.end,
      b.category_id ? Number(b.category_id) : null
    );
    const limitPaise = Number(b.amount_paise);
    const pct = limitPaise > 0 ? Number(((spentPaise / limitPaise) * 100).toFixed(2)) : 0;
    const status = pct >= 100 ? 'Budget Exceeded' : pct >= 75 ? 'Approaching Limit' : 'On Track';

    return {
      ...b,
      amount: paiseToRupees(limitPaise),
      spent: paiseToRupees(spentPaise),
      remaining: paiseToRupees(limitPaise - spentPaise),
      percentage: pct,
      status,
    };
  });

  res.json({ budgets: formatted });
});

app.put('/api/budgets/monthly', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const amount = parseNonNegativeRupees(req.body?.amount);
  if (amount === null) {
    res.status(400).json({ error: 'Invalid monthly budget amount.' });
    return;
  }
  const paise = rupeesToPaise(amount);
  const existing = db
    .prepare(`SELECT id FROM budgets WHERE user_id = ? AND period_type = 'monthly' LIMIT 1`)
    .get(userId) as { id: number } | undefined;

  if (existing) {
    db.prepare(`UPDATE budgets SET amount_paise = ?, updated_at = datetime('now') WHERE id = ?`).run(
      paise,
      existing.id
    );
  } else {
    db.prepare(
      `INSERT INTO budgets (user_id, period_type, category_id, amount_paise, alert_threshold_pct) VALUES (?, 'monthly', NULL, ?, 80)`
    ).run(userId, paise);
  }
  evaluateBudgetAlerts(userId);
  res.json({ amount });
});

app.post('/api/budgets', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { periodType, categoryId, amount, alertThresholdPct } = req.body ?? {};
  if (!['monthly', 'weekly', 'daily', 'category'].includes(periodType)) {
    res.status(400).json({ error: 'Invalid budget period type.' });
    return;
  }
  const parsedAmount = parsePositiveRupees(amount);
  if (parsedAmount === null) {
    res.status(400).json({ error: 'Budget amount must be greater than zero.' });
    return;
  }
  const catId = periodType === 'category' ? Number(categoryId) : null;
  if (periodType === 'category') {
    const cat = db
      .prepare(`SELECT id FROM categories WHERE id = ? AND user_id = ? AND type = 'expense'`)
      .get(catId, userId);
    if (!cat) {
      res.status(400).json({ error: 'Valid expense category is required.' });
      return;
    }
  }

  // Upsert if same periodType + categoryId exists
  const existing = db
    .prepare(
      `SELECT id FROM budgets WHERE user_id = ? AND period_type = ? AND COALESCE(category_id, 0) = COALESCE(?, 0)`
    )
    .get(userId, periodType, catId) as { id: number } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE budgets SET amount_paise = ?, alert_threshold_pct = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(rupeesToPaise(parsedAmount), Number(alertThresholdPct || 80), existing.id);
    if (periodType === 'daily') {
      db.prepare(`UPDATE users SET daily_limit_paise = ? WHERE id = ?`).run(rupeesToPaise(parsedAmount), userId);
    }
    res.json({ id: existing.id });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO budgets (user_id, period_type, category_id, amount_paise, alert_threshold_pct) VALUES (?, ?, ?, ?, ?)`
    )
    .run(userId, periodType, catId, rupeesToPaise(parsedAmount), Number(alertThresholdPct || 80));
  if (periodType === 'daily') {
    db.prepare(`UPDATE users SET daily_limit_paise = ? WHERE id = ?`).run(rupeesToPaise(parsedAmount), userId);
  }
  evaluateBudgetAlerts(userId);
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.put('/api/budgets/:id', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const id = Number(req.params.id);
  const amount = parsePositiveRupees(req.body?.amount);
  if (amount === null) {
    res.status(400).json({ error: 'Budget amount must be greater than zero.' });
    return;
  }
  const b = db
    .prepare(`SELECT id, period_type FROM budgets WHERE id = ? AND user_id = ?`)
    .get(id, userId) as { id: number; period_type: string } | undefined;
  if (!b) {
    res.status(404).json({ error: 'Budget not found.' });
    return;
  }
  db.prepare(
    `UPDATE budgets SET amount_paise = ?, alert_threshold_pct = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`
  ).run(rupeesToPaise(amount), Number(req.body?.alertThresholdPct || 80), id, userId);

  if (b.period_type === 'daily') {
    db.prepare(`UPDATE users SET daily_limit_paise = ? WHERE id = ?`).run(rupeesToPaise(amount), userId);
  }
  evaluateBudgetAlerts(userId);
  res.json({ ok: true });
});

app.delete('/api/budgets/:id', requireAuth, (req: AuthedRequest, res) => {
  const result = db
    .prepare(`DELETE FROM budgets WHERE id = ? AND user_id = ? AND period_type != 'monthly'`)
    .run(Number(req.params.id), req.user!.id);
  if (result.changes === 0) {
    res.status(400).json({ error: 'Budget not found or overall monthly budget cannot be removed.' });
    return;
  }
  res.json({ ok: true });
});

// ---------------- SAVINGS GOALS ----------------

app.get('/api/savings', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const goals = db
    .prepare(`SELECT * FROM savings_goals WHERE user_id = ? ORDER BY created_at DESC`)
    .all(userId) as Array<Record<string, unknown>>;

  const history = db
    .prepare(
      `SELECT sh.*, sg.name AS goal_name
       FROM savings_history sh
       JOIN savings_goals sg ON sg.id = sh.goal_id
       WHERE sh.user_id = ?
       ORDER BY sh.tx_date DESC, sh.id DESC
       LIMIT 50`
    )
    .all(userId) as Array<Record<string, unknown>>;

  res.json({
    goals: goals.map((g) => {
      const target = paiseToRupees(Number(g.target_paise));
      const saved = paiseToRupees(Number(g.saved_paise));
      const progressPct = target > 0 ? Number(Math.min(100, (saved / target) * 100).toFixed(1)) : 0;
      return {
        ...g,
        target,
        saved,
        remaining: Math.max(0, target - saved),
        progressPct,
      };
    }),
    history: history.map((h) => ({
      ...h,
      amount: paiseToRupees(Number(h.amount_paise)),
    })),
  });
});

app.post('/api/savings', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { name, targetAmount, savedAmount, targetDate, description } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Goal name is required.' });
    return;
  }
  const target = parsePositiveRupees(targetAmount);
  const saved = parseNonNegativeRupees(savedAmount ?? 0);
  if (target === null || saved === null) {
    res.status(400).json({ error: 'Invalid target or initial saved amount.' });
    return;
  }

  const id = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO savings_goals (user_id, name, target_paise, saved_paise, target_date, description)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        name.trim(),
        rupeesToPaise(target),
        rupeesToPaise(saved),
        isValidIsoDate(targetDate) ? targetDate : null,
        typeof description === 'string' ? description.trim() : ''
      );
    const gid = Number(info.lastInsertRowid);
    if (saved > 0) {
      db.prepare(
        `INSERT INTO savings_history (user_id, goal_id, type, amount_paise, tx_date, notes) VALUES (?, ?, 'deposit', ?, ?, ?)`
      ).run(userId, gid, rupeesToPaise(saved), new Date().toISOString().slice(0, 10), 'Initial goal contribution');
    }
    return gid;
  })();

  res.status(201).json({ id });
});

app.put('/api/savings/:id', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const id = Number(req.params.id);
  const { name, targetAmount, targetDate, description } = req.body ?? {};
  const target = parsePositiveRupees(targetAmount);
  if (typeof name !== 'string' || !name.trim() || target === null) {
    res.status(400).json({ error: 'Valid name and target amount are required.' });
    return;
  }
  const result = db
    .prepare(
      `UPDATE savings_goals SET name = ?, target_paise = ?, target_date = ?, description = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    )
    .run(
      name.trim(),
      rupeesToPaise(target),
      isValidIsoDate(targetDate) ? targetDate : null,
      typeof description === 'string' ? description.trim() : '',
      id,
      userId
    );
  if (result.changes === 0) {
    res.status(404).json({ error: 'Savings goal not found.' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/savings/:id/transfer', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const goalId = Number(req.params.id);
  const { type, amount, txDate, notes } = req.body ?? {};
  if (type !== 'deposit' && type !== 'withdrawal') {
    res.status(400).json({ error: 'Transfer type must be deposit or withdrawal.' });
    return;
  }
  const parsedAmount = parsePositiveRupees(amount);
  if (parsedAmount === null) {
    res.status(400).json({ error: 'Amount must be greater than zero.' });
    return;
  }
  const goal = db
    .prepare(`SELECT id, name, saved_paise, target_paise FROM savings_goals WHERE id = ? AND user_id = ?`)
    .get(goalId, userId) as
    | { id: number; name: string; saved_paise: number; target_paise: number }
    | undefined;
  if (!goal) {
    res.status(404).json({ error: 'Savings goal not found.' });
    return;
  }

  const deltaPaise = rupeesToPaise(parsedAmount);
  if (type === 'withdrawal' && deltaPaise > goal.saved_paise) {
    res.status(400).json({ error: 'Withdrawal amount exceeds current saved balance.' });
    return;
  }

  const newSaved = type === 'deposit' ? goal.saved_paise + deltaPaise : goal.saved_paise - deltaPaise;
  db.transaction(() => {
    db.prepare(`UPDATE savings_goals SET saved_paise = ?, updated_at = datetime('now') WHERE id = ?`).run(
      newSaved,
      goalId
    );
    db.prepare(
      `INSERT INTO savings_history (user_id, goal_id, type, amount_paise, tx_date, notes) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      goalId,
      type,
      deltaPaise,
      isValidIsoDate(txDate) ? txDate : new Date().toISOString().slice(0, 10),
      typeof notes === 'string' ? notes.trim() : ''
    );
    if (type === 'deposit' && newSaved >= goal.target_paise) {
      db.prepare(
        `INSERT INTO notifications (user_id, type, title, message, severity) VALUES (?, 'goal_progress', ?, ?, 'success')`
      ).run(
        userId,
        `Goal Reached: ${goal.name}`,
        `Congratulations! You reached your ₹${paiseToRupees(goal.target_paise).toLocaleString('en-IN')} savings goal.`
      );
    }
  })();

  res.json({ ok: true });
});

app.delete('/api/savings/:id', requireAuth, (req: AuthedRequest, res) => {
  const result = db
    .prepare(`DELETE FROM savings_goals WHERE id = ? AND user_id = ?`)
    .run(Number(req.params.id), req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Savings goal not found.' });
    return;
  }
  res.json({ ok: true });
});

// ---------------- RECURRING BILLS ----------------

function advanceDate(isoDate: string, freq: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (freq === 'daily') dt.setDate(dt.getDate() + 1);
  else if (freq === 'weekly') dt.setDate(dt.getDate() + 7);
  else if (freq === 'monthly') dt.setMonth(dt.getMonth() + 1);
  else if (freq === 'yearly') dt.setFullYear(dt.getFullYear() + 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

app.get('/api/recurring', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT r.*, c.name AS category_name, pm.name AS payment_method_name
       FROM recurring_transactions r
       JOIN categories c ON c.id = r.category_id
       JOIN payment_methods pm ON pm.id = r.payment_method_id
       WHERE r.user_id = ?
       ORDER BY r.status ASC, r.due_date ASC`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;
  res.json({
    recurring: rows.map((r) => ({ ...r, amount: paiseToRupees(Number(r.amount_paise)) })),
  });
});

app.post('/api/recurring', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { title, type, amount, frequency, dueDate, categoryId, paymentMethodId, reminderDays } =
    req.body ?? {};
  if (typeof title !== 'string' || !title.trim()) {
    res.status(400).json({ error: 'Bill name is required.' });
    return;
  }
  const parsedAmount = parsePositiveRupees(amount);
  if (parsedAmount === null || !isValidIsoDate(dueDate)) {
    res.status(400).json({ error: 'Valid amount and due date are required.' });
    return;
  }
  if (!['daily', 'weekly', 'monthly', 'yearly'].includes(frequency)) {
    res.status(400).json({ error: 'Invalid frequency.' });
    return;
  }
  const txType = type === 'income' ? 'income' : 'expense';
  const cat = db
    .prepare(`SELECT id FROM categories WHERE id = ? AND user_id = ? AND type = ?`)
    .get(Number(categoryId), userId, txType);
  const pm = db
    .prepare(`SELECT id FROM payment_methods WHERE id = ? AND user_id = ?`)
    .get(Number(paymentMethodId), userId);
  if (!cat || !pm) {
    res.status(400).json({ error: 'Invalid category or payment method.' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO recurring_transactions (user_id, title, type, amount_paise, frequency, due_date, next_run_date, status, category_id, payment_method_id, reminder_days)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'unpaid', ?, ?, ?)`
    )
    .run(
      userId,
      title.trim(),
      txType,
      rupeesToPaise(parsedAmount),
      frequency,
      dueDate,
      dueDate,
      Number(categoryId),
      Number(paymentMethodId),
      Number(reminderDays ?? 3)
    );
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.post('/api/recurring/:id/pay', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const id = Number(req.params.id);
  const rec = db
    .prepare(`SELECT * FROM recurring_transactions WHERE id = ? AND user_id = ?`)
    .get(id, userId) as Record<string, unknown> | undefined;
  if (!rec) {
    res.status(404).json({ error: 'Recurring item not found.' });
    return;
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  // Prevent duplicate generation on the same billing cycle
  if (rec.last_generated_date === rec.due_date || rec.last_generated_date === todayIso) {
    res.status(409).json({ error: 'This billing cycle has already been recorded.' });
    return;
  }

  db.transaction(() => {
    db.prepare(
      `INSERT INTO transactions (user_id, type, title, amount_paise, tx_date, category_id, payment_method_id, notes, recurring_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      rec.type,
      rec.title,
      rec.amount_paise,
      todayIso,
      rec.category_id,
      rec.payment_method_id,
      `Recurring (${rec.frequency})`,
      id
    );

    const nextDate = advanceDate(String(rec.due_date), String(rec.frequency));
    db.prepare(
      `UPDATE recurring_transactions SET status = 'paid', last_generated_date = ?, next_run_date = ?, due_date = ? WHERE id = ?`
    ).run(todayIso, nextDate, nextDate, id);
  })();

  if (rec.type === 'expense') evaluateBudgetAlerts(userId);
  res.json({ ok: true });
});

app.delete('/api/recurring/:id', requireAuth, (req: AuthedRequest, res) => {
  const result = db
    .prepare(`DELETE FROM recurring_transactions WHERE id = ? AND user_id = ?`)
    .run(Number(req.params.id), req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Recurring bill not found.' });
    return;
  }
  res.json({ ok: true });
});

// ---------------- CALENDAR ----------------

app.get('/api/calendar', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const now = new Date();
  const year = Number(req.query.year || now.getFullYear());
  const month = Number(req.query.month || now.getMonth() + 1);
  const prefix = `${year}-${String(month).padStart(2, '0')}`;

  const rows = db
    .prepare(
      `SELECT t.id, t.type, t.title, t.amount_paise, t.tx_date, t.tx_time, t.notes,
              c.name AS category_name, c.color AS category_color, pm.name AS payment_method_name
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       JOIN payment_methods pm ON pm.id = t.payment_method_id
       WHERE t.user_id = ? AND strftime('%Y-%m', t.tx_date) = ?
       ORDER BY t.tx_date ASC, COALESCE(t.tx_time, '00:00') ASC`
    )
    .all(userId, prefix) as Array<Record<string, unknown>>;

  const days: Record<string, { spent: number; income: number; transactions: unknown[] }> = {};
  for (const r of rows) {
    const dateKey = String(r.tx_date);
    if (!days[dateKey]) {
      days[dateKey] = { spent: 0, income: 0, transactions: [] };
    }
    const amt = paiseToRupees(Number(r.amount_paise));
    if (r.type === 'expense') days[dateKey].spent += amt;
    else days[dateKey].income += amt;
    days[dateKey].transactions.push({ ...r, amount: amt });
  }

  res.json({ year, month, days });
});

// ---------------- NOTIFICATIONS ----------------

app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 60`)
    .all(req.user!.id);
  res.json({ notifications: rows });
});

app.patch('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`).run(
    Number(req.params.id),
    req.user!.id
  );
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(req.user!.id);
  res.json({ ok: true });
});

app.delete('/api/notifications/:id', requireAuth, (req: AuthedRequest, res) => {
  db.prepare(`DELETE FROM notifications WHERE id = ? AND user_id = ?`).run(
    Number(req.params.id),
    req.user!.id
  );
  res.json({ ok: true });
});

// ---------------- RECEIPT SCANNER (OCR) ----------------

app.post('/api/receipts/scan', async (req, res) => {
  const { fileName, imageDataUrl } = req.body ?? {};
  if (typeof fileName !== 'string' || typeof imageDataUrl !== 'string') {
    res.status(400).json({ error: 'Receipt image file is required.' });
    return;
  }

  const match = imageDataUrl.match(/^data:(image\/(?:jpeg|jpg|png));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    res.status(400).json({ error: 'Only JPG, JPEG, and PNG receipt images are supported.' });
    return;
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64Data = match[2];
  const approxBytes = Math.ceil((base64Data.length * 3) / 4);
  if (approxBytes > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'Receipt image must be smaller than 5 MB.' });
    return;
  }

  try {
    const safeName = path.basename(fileName).slice(0, 120);
    const extracted = await extractReceiptDetails(base64Data, mimeType, safeName);
    res.json({
      receiptId: String(Date.now()),
      extracted,
    });
  } catch (err) {
    console.error('Receipt scan failed:', err);
    res.status(500).json({ error: 'Failed to scan receipt.' });
  }
});

// ---------------- CHALLENGES & NET WORTH ----------------

app.get('/api/challenges', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT ch.*, c.name AS category_name,
        (SELECT COUNT(*) FROM challenge_progress cp WHERE cp.challenge_id = ch.id AND cp.success = 1) AS success_days,
        (SELECT COALESCE(SUM(cp.saved_paise), 0) FROM challenge_progress cp WHERE cp.challenge_id = ch.id) AS logged_saved_paise
       FROM challenges ch
       LEFT JOIN categories c ON c.id = ch.category_id
       WHERE ch.user_id = ?
       ORDER BY ch.status ASC, ch.end_date ASC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  res.json({
    challenges: rows.map((r) => ({
      ...r,
      targetAmount: paiseToRupees(Number(r.target_amount_paise)),
      loggedSaved: paiseToRupees(Number(r.logged_saved_paise)),
    })),
  });
});

app.post('/api/challenges', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { title, description, categoryId, targetAmount, startDate, endDate } = req.body ?? {};
  if (typeof title !== 'string' || !title.trim() || !isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    res.status(400).json({ error: 'Title, start date, and end date are required.' });
    return;
  }
  const target = parseNonNegativeRupees(targetAmount ?? 0);
  if (target === null) {
    res.status(400).json({ error: 'Invalid target amount.' });
    return;
  }
  const info = db
    .prepare(
      `INSERT INTO challenges (user_id, title, description, category_id, target_amount_paise, start_date, end_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ongoing')`
    )
    .run(
      userId,
      title.trim(),
      typeof description === 'string' ? description.trim() : '',
      categoryId ? Number(categoryId) : null,
      rupeesToPaise(target),
      startDate,
      endDate
    );
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.post('/api/challenges/:id/log', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const id = Number(req.params.id);
  const chal = db
    .prepare(`SELECT id FROM challenges WHERE id = ? AND user_id = ?`)
    .get(id, userId);
  if (!chal) {
    res.status(404).json({ error: 'Challenge not found.' });
    return;
  }
  const saved = parseNonNegativeRupees(req.body?.savedAmount ?? 0) ?? 0;
  db.prepare(
    `INSERT INTO challenge_progress (user_id, challenge_id, log_date, success, saved_paise, notes) VALUES (?, ?, ?, 1, ?, ?)`
  ).run(
    userId,
    id,
    new Date().toISOString().slice(0, 10),
    rupeesToPaise(saved),
    typeof req.body?.notes === 'string' ? req.body.notes.trim() : 'Daily check-in'
  );
  res.json({ ok: true });
});

app.patch('/api/challenges/:id/status', requireAuth, (req: AuthedRequest, res) => {
  const status = req.body?.status;
  if (!['ongoing', 'completed', 'failed'].includes(status)) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  db.prepare(`UPDATE challenges SET status = ? WHERE id = ? AND user_id = ?`).run(
    status,
    Number(req.params.id),
    req.user!.id
  );
  res.json({ ok: true });
});

app.delete('/api/challenges/:id', requireAuth, (req: AuthedRequest, res) => {
  db.prepare(`DELETE FROM challenges WHERE id = ? AND user_id = ?`).run(
    Number(req.params.id),
    req.user!.id
  );
  res.json({ ok: true });
});

app.get('/api/net-worth', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const assets = db
    .prepare(`SELECT * FROM assets WHERE user_id = ? ORDER BY amount_paise DESC`)
    .all(userId) as Array<Record<string, unknown>>;
  const liabilities = db
    .prepare(`SELECT * FROM liabilities WHERE user_id = ? ORDER BY amount_paise DESC`)
    .all(userId) as Array<Record<string, unknown>>;

  const totalAssetsPaise = assets.reduce((s, a) => s + Number(a.amount_paise), 0);
  const totalLiabilitiesPaise = liabilities.reduce((s, l) => s + Number(l.amount_paise), 0);

  res.json({
    assets: assets.map((a) => ({ ...a, amount: paiseToRupees(Number(a.amount_paise)) })),
    liabilities: liabilities.map((l) => ({ ...l, amount: paiseToRupees(Number(l.amount_paise)) })),
    totalAssets: paiseToRupees(totalAssetsPaise),
    totalLiabilities: paiseToRupees(totalLiabilitiesPaise),
    netWorth: paiseToRupees(totalAssetsPaise - totalLiabilitiesPaise),
  });
});

app.post('/api/net-worth/assets', requireAuth, (req: AuthedRequest, res) => {
  const { name, category, amount, notes } = req.body ?? {};
  const val = parseNonNegativeRupees(amount);
  if (typeof name !== 'string' || !name.trim() || val === null) {
    res.status(400).json({ error: 'Valid asset name and amount are required.' });
    return;
  }
  const cat = ['Cash', 'Savings', 'Investments', 'Other'].includes(category) ? category : 'Other';
  const info = db
    .prepare(`INSERT INTO assets (user_id, name, category, amount_paise, notes) VALUES (?, ?, ?, ?, ?)`)
    .run(req.user!.id, name.trim(), cat, rupeesToPaise(val), typeof notes === 'string' ? notes.trim() : '');
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.delete('/api/net-worth/assets/:id', requireAuth, (req: AuthedRequest, res) => {
  db.prepare(`DELETE FROM assets WHERE id = ? AND user_id = ?`).run(
    Number(req.params.id),
    req.user!.id
  );
  res.json({ ok: true });
});

app.post('/api/net-worth/liabilities', requireAuth, (req: AuthedRequest, res) => {
  const { name, category, amount, notes } = req.body ?? {};
  const val = parseNonNegativeRupees(amount);
  if (typeof name !== 'string' || !name.trim() || val === null) {
    res.status(400).json({ error: 'Valid liability name and amount are required.' });
    return;
  }
  const cat = ['Loans', 'Credit Card Dues', 'Other Debts'].includes(category)
    ? category
    : 'Other Debts';
  const info = db
    .prepare(
      `INSERT INTO liabilities (user_id, name, category, amount_paise, notes) VALUES (?, ?, ?, ?, ?)`
    )
    .run(req.user!.id, name.trim(), cat, rupeesToPaise(val), typeof notes === 'string' ? notes.trim() : '');
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.delete('/api/net-worth/liabilities/:id', requireAuth, (req: AuthedRequest, res) => {
  db.prepare(`DELETE FROM liabilities WHERE id = ? AND user_id = ?`).run(
    Number(req.params.id),
    req.user!.id
  );
  res.json({ ok: true });
});

app.get('/api/export/full', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const transactions = db
    .prepare(
      `SELECT t.type, t.title, (t.amount_paise / 100.0) AS amount, t.tx_date, t.tx_time,
              c.name AS category, pm.name AS payment_method, t.notes
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       JOIN payment_methods pm ON pm.id = t.payment_method_id
       WHERE t.user_id = ?
       ORDER BY t.tx_date DESC`
    )
    .all(userId);
  const budgets = db
    .prepare(`SELECT period_type, (amount_paise / 100.0) AS amount FROM budgets WHERE user_id = ?`)
    .all(userId);
  const goals = db
    .prepare(
      `SELECT name, (target_paise / 100.0) AS target, (saved_paise / 100.0) AS saved, target_date FROM savings_goals WHERE user_id = ?`
    )
    .all(userId);
  res.json({ exportedAt: new Date().toISOString(), transactions, budgets, goals });
});

app.post('/api/import/full', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { transactions, budgets, goals } = req.body ?? {};
  if (!Array.isArray(transactions) && !Array.isArray(budgets) && !Array.isArray(goals)) {
    res.status(400).json({ error: 'Invalid backup file.' });
    return;
  }

  let importedCount = 0;
  db.transaction(() => {
    const cats = db
      .prepare(`SELECT id, name, type FROM categories WHERE user_id = ?`)
      .all(userId) as Array<{ id: number; name: string; type: string }>;
    const catMap = new Map<string, number>(
      cats.map((c) => [`${c.type}:${c.name.toLowerCase()}`, c.id])
    );

    const pms = db
      .prepare(`SELECT id, name FROM payment_methods WHERE user_id = ?`)
      .all(userId) as Array<{ id: number; name: string }>;
    const pmMap = new Map<string, number>(pms.map((p) => [p.name.toLowerCase(), p.id]));

    const ensureCat = (name: string, type: 'expense' | 'income'): number => {
      const clean = name.trim().slice(0, 60) || 'Other';
      const key = `${type}:${clean.toLowerCase()}`;
      const existing = catMap.get(key);
      if (existing) return existing;
      const info = db
        .prepare(
          `INSERT INTO categories (user_id, name, type, icon, color, is_default) VALUES (?, ?, ?, 'tag', '#059669', 0)`
        )
        .run(userId, clean, type);
      const id = Number(info.lastInsertRowid);
      catMap.set(key, id);
      return id;
    };

    const ensurePm = (name: string): number => {
      const clean = name.trim().slice(0, 60) || 'Cash';
      const key = clean.toLowerCase();
      const existing = pmMap.get(key);
      if (existing) return existing;
      const info = db
        .prepare(
          `INSERT INTO payment_methods (user_id, name, icon, is_default) VALUES (?, ?, 'wallet', 0)`
        )
        .run(userId, clean);
      const id = Number(info.lastInsertRowid);
      pmMap.set(key, id);
      return id;
    };

    if (Array.isArray(transactions)) {
      const insertTx = db.prepare(
        `INSERT INTO transactions (user_id, type, title, amount_paise, tx_date, tx_time, category_id, payment_method_id, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const item of transactions.slice(0, 500)) {
        if (!item || typeof item !== 'object') continue;
        const txType = item.type === 'income' ? 'income' : 'expense';
        const title = typeof item.title === 'string' ? item.title.trim().slice(0, 160) : '';
        const amount = parsePositiveRupees(item.amount);
        if (!title || amount === null || !isValidIsoDate(item.tx_date)) continue;
        const catId = ensureCat(typeof item.category === 'string' ? item.category : 'Other', txType);
        const pmId = ensurePm(typeof item.payment_method === 'string' ? item.payment_method : 'Cash');
        insertTx.run(
          userId,
          txType,
          title,
          rupeesToPaise(amount),
          item.tx_date,
          typeof item.tx_time === 'string' && item.tx_time ? item.tx_time.slice(0, 10) : null,
          catId,
          pmId,
          typeof item.notes === 'string' ? item.notes.trim().slice(0, 500) : ''
        );
        importedCount += 1;
      }
    }

    if (Array.isArray(budgets)) {
      for (const b of budgets.slice(0, 30)) {
        if (!b || typeof b !== 'object') continue;
        if (!['monthly', 'weekly', 'daily'].includes(String(b.period_type))) continue;
        const amount = parseNonNegativeRupees(b.amount);
        if (amount === null) continue;
        const existing = db
          .prepare(`SELECT id FROM budgets WHERE user_id = ? AND period_type = ? AND category_id IS NULL`)
          .get(userId, b.period_type) as { id: number } | undefined;
        if (existing) {
          db.prepare(`UPDATE budgets SET amount_paise = ?, updated_at = datetime('now') WHERE id = ?`).run(
            rupeesToPaise(amount),
            existing.id
          );
        } else {
          db.prepare(
            `INSERT INTO budgets (user_id, period_type, category_id, amount_paise, alert_threshold_pct) VALUES (?, ?, NULL, ?, 80)`
          ).run(userId, b.period_type, rupeesToPaise(amount));
        }
      }
    }

    if (Array.isArray(goals)) {
      const insertGoal = db.prepare(
        `INSERT INTO savings_goals (user_id, name, target_paise, saved_paise, target_date, description)
         VALUES (?, ?, ?, ?, ?, '')`
      );
      for (const g of goals.slice(0, 50)) {
        if (!g || typeof g !== 'object') continue;
        const gName = typeof g.name === 'string' ? g.name.trim().slice(0, 120) : '';
        const target = parsePositiveRupees(g.target);
        const saved = parseNonNegativeRupees(g.saved ?? 0);
        if (!gName || target === null || saved === null) continue;
        insertGoal.run(
          userId,
          gName,
          rupeesToPaise(target),
          rupeesToPaise(saved),
          isValidIsoDate(g.target_date) ? g.target_date : null
        );
        importedCount += 1;
      }
    }
  })();

  res.json({ ok: true, importedCount });
});

// ---------------- VITE / STATIC SERVING ----------------

async function startServer() {
  const PORT = 3000;
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`PennyWise server running at http://0.0.0.0:${PORT}`);
  });

  const handleShutdown = () => {
    closeDatabase();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', handleShutdown);
  process.on('SIGTERM', handleShutdown);
}

startServer();
