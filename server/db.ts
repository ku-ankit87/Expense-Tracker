import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'pennywise.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('synchronous = FULL');
db.pragma('wal_autocheckpoint = 100');
db.pragma('busy_timeout = 10000');
db.pragma('cache_size = -16000');
db.pragma('temp_store = MEMORY');
db.pragma('foreign_keys = ON');

export function checkpointDatabase(): void {
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } catch {
    // ignore if db already closed
  }
}

export function closeDatabase(): void {
  try {
    checkpointDatabase();
    db.close();
  } catch {
    // ignore if already closed
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      recovery_pin_hash TEXT,
      opening_balance_paise INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'INR',
      date_format TEXT NOT NULL DEFAULT 'DD/MM/YYYY',
      theme TEXT NOT NULL DEFAULT 'light',
      daily_limit_paise INTEGER NOT NULL DEFAULT 150000,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('expense', 'income')),
      icon TEXT NOT NULL DEFAULT 'tag',
      color TEXT NOT NULL DEFAULT '#059669',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, name, type),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payment_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT 'wallet',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, name),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      image_data_url TEXT NOT NULL,
      merchant TEXT,
      extracted_amount_paise INTEGER,
      extracted_date TEXT,
      raw_text TEXT,
      status TEXT NOT NULL DEFAULT 'reviewed' CHECK(status IN ('pending', 'reviewed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS recurring_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'expense' CHECK(type IN ('expense', 'income')),
      amount_paise INTEGER NOT NULL,
      frequency TEXT NOT NULL CHECK(frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
      due_date TEXT NOT NULL,
      next_run_date TEXT NOT NULL,
      last_generated_date TEXT,
      status TEXT NOT NULL DEFAULT 'unpaid' CHECK(status IN ('unpaid', 'paid')),
      category_id INTEGER NOT NULL,
      payment_method_id INTEGER NOT NULL,
      reminder_days INTEGER NOT NULL DEFAULT 3,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id),
      FOREIGN KEY (payment_method_id) REFERENCES payment_methods(id)
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('expense', 'income')),
      title TEXT NOT NULL,
      amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
      tx_date TEXT NOT NULL,
      tx_time TEXT,
      category_id INTEGER NOT NULL,
      payment_method_id INTEGER NOT NULL,
      notes TEXT DEFAULT '',
      receipt_id INTEGER,
      recurring_id INTEGER,
      is_refund INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id),
      FOREIGN KEY (payment_method_id) REFERENCES payment_methods(id),
      FOREIGN KEY (receipt_id) REFERENCES receipts(id) ON DELETE SET NULL,
      FOREIGN KEY (recurring_id) REFERENCES recurring_transactions(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions(user_id, tx_date);
    CREATE INDEX IF NOT EXISTS idx_tx_user_type ON transactions(user_id, type);
    CREATE INDEX IF NOT EXISTS idx_tx_user_receipt ON transactions(user_id, receipt_id);
    CREATE INDEX IF NOT EXISTS idx_receipts_user ON receipts(user_id);

    CREATE TABLE IF NOT EXISTS budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      period_type TEXT NOT NULL CHECK(period_type IN ('monthly', 'weekly', 'daily', 'category')),
      category_id INTEGER,
      amount_paise INTEGER NOT NULL CHECK(amount_paise >= 0),
      alert_threshold_pct INTEGER NOT NULL DEFAULT 80,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS savings_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      target_paise INTEGER NOT NULL CHECK(target_paise > 0),
      saved_paise INTEGER NOT NULL DEFAULT 0 CHECK(saved_paise >= 0),
      target_date TEXT,
      description TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS savings_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      goal_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('deposit', 'withdrawal')),
      amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
      tx_date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (goal_id) REFERENCES savings_goals(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info', 'success', 'warning', 'danger')),
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read);

    CREATE TABLE IF NOT EXISTS user_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      notify_budget_80 INTEGER NOT NULL DEFAULT 1,
      notify_budget_exceeded INTEGER NOT NULL DEFAULT 1,
      notify_upcoming_bills INTEGER NOT NULL DEFAULT 1,
      notify_daily_limit INTEGER NOT NULL DEFAULT 1,
      notify_unusual_spend INTEGER NOT NULL DEFAULT 1,
      notify_goal_progress INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS challenges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      category_id INTEGER,
      target_amount_paise INTEGER NOT NULL DEFAULT 0,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ongoing' CHECK(status IN ('ongoing', 'completed', 'failed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS challenge_progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      challenge_id INTEGER NOT NULL,
      log_date TEXT NOT NULL,
      success INTEGER NOT NULL DEFAULT 1,
      saved_paise INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (challenge_id) REFERENCES challenges(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('Cash', 'Savings', 'Investments', 'Other')),
      amount_paise INTEGER NOT NULL CHECK(amount_paise >= 0),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS liabilities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('Loans', 'Credit Card Dues', 'Other Debts')),
      amount_paise INTEGER NOT NULL CHECK(amount_paise >= 0),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  const userCols = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
  const colNames = new Set(userCols.map((c) => c.name));
  if (!colNames.has('username')) {
    db.exec(`ALTER TABLE users ADD COLUMN username TEXT`);
  }
  if (!colNames.has('recovery_pin_hash')) {
    db.exec(`ALTER TABLE users ADD COLUMN recovery_pin_hash TEXT`);
  }
  if (!colNames.has('vault_verifier_hash')) {
    db.exec(`ALTER TABLE users ADD COLUMN vault_verifier_hash TEXT`);
  }
  if (!colNames.has('pin_verifier_hash')) {
    db.exec(`ALTER TABLE users ADD COLUMN pin_verifier_hash TEXT`);
  }
  if (!colNames.has('needs_password_rebind')) {
    db.exec(`ALTER TABLE users ADD COLUMN needs_password_rebind INTEGER NOT NULL DEFAULT 0`);
  }
  if (!colNames.has('needs_pin_rebind')) {
    db.exec(`ALTER TABLE users ADD COLUMN needs_pin_rebind INTEGER NOT NULL DEFAULT 0`);
  }
  if (!colNames.has('workspace_version')) {
    db.exec(`ALTER TABLE users ADD COLUMN workspace_version INTEGER NOT NULL DEFAULT 1`);
  }
  if (!colNames.has('avatar_data_url')) {
    db.exec(`ALTER TABLE users ADD COLUMN avatar_data_url TEXT`);
  }
  db.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username COLLATE NOCASE) WHERE username IS NOT NULL`
  );

  const txCols = db.prepare(`PRAGMA table_info(transactions)`).all() as Array<{ name: string }>;
  const txColNames = new Set(txCols.map((c) => c.name));
  if (!txColNames.has('client_request_id')) {
    db.exec(`ALTER TABLE transactions ADD COLUMN client_request_id TEXT`);
  }
  db.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_user_client_req ON transactions(user_id, client_request_id) WHERE client_request_id IS NOT NULL`
  );
}

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: 'Food', icon: 'utensils', color: '#EA580C' },
  { name: 'Shopping', icon: 'shopping-bag', color: '#D97706' },
  { name: 'Transport', icon: 'car', color: '#0284C7' },
  { name: 'Education', icon: 'graduation-cap', color: '#4F46E5' },
  { name: 'Bills', icon: 'zap', color: '#DC2626' },
  { name: 'Entertainment', icon: 'film', color: '#9333EA' },
  { name: 'Groceries', icon: 'shopping-cart', color: '#059669' },
  { name: 'Health', icon: 'heart-pulse', color: '#E11D48' },
  { name: 'Personal Care', icon: 'sparkles', color: '#0D9488' },
  { name: 'Travel', icon: 'plane', color: '#2563EB' },
  { name: 'Rent', icon: 'home', color: '#0F766E' },
  { name: 'Subscriptions', icon: 'repeat', color: '#7C3AED' },
  { name: 'Other', icon: 'layers', color: '#64748B' },
];

export const DEFAULT_INCOME_CATEGORIES = [
  { name: 'Salary', icon: 'briefcase', color: '#059669' },
  { name: 'Pocket money', icon: 'wallet', color: '#0D9488' },
  { name: 'Freelancing', icon: 'laptop', color: '#0284C7' },
  { name: 'Business', icon: 'building-2', color: '#10B981' },
  { name: 'Scholarship', icon: 'award', color: '#4F46E5' },
  { name: 'Gifts', icon: 'gift', color: '#D97706' },
  { name: 'Other', icon: 'plus-circle', color: '#64748B' },
];

export const DEFAULT_PAYMENT_METHODS = [
  { name: 'Cash', icon: 'banknote' },
  { name: 'UPI', icon: 'smartphone' },
  { name: 'Google Pay', icon: 'smartphone' },
  { name: 'PhonePe', icon: 'smartphone' },
  { name: 'Paytm', icon: 'smartphone' },
  { name: 'Debit Card', icon: 'credit-card' },
  { name: 'Credit Card', icon: 'credit-card' },
  { name: 'Net Banking', icon: 'landmark' },
  { name: 'Other', icon: 'wallet' },
];

export function seedUserDefaults(userId: number, initialMonthlyBudgetPaise = 3000000): void {
  const insertCat = db.prepare(
    `INSERT OR IGNORE INTO categories (user_id, name, type, icon, color, is_default) VALUES (?, ?, ?, ?, ?, 1)`
  );
  for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
    insertCat.run(userId, cat.name, 'expense', cat.icon, cat.color);
  }
  for (const cat of DEFAULT_INCOME_CATEGORIES) {
    insertCat.run(userId, cat.name, 'income', cat.icon, cat.color);
  }

  const insertPm = db.prepare(
    `INSERT OR IGNORE INTO payment_methods (user_id, name, icon, is_default) VALUES (?, ?, ?, 1)`
  );
  for (const pm of DEFAULT_PAYMENT_METHODS) {
    insertPm.run(userId, pm.name, pm.icon);
  }

  db.prepare(`INSERT OR IGNORE INTO user_settings (user_id) VALUES (?)`).run(userId);

  const existingMonthly = db
    .prepare(`SELECT id FROM budgets WHERE user_id = ? AND period_type = 'monthly'`)
    .get(userId);
  if (!existingMonthly) {
    db.prepare(
      `INSERT INTO budgets (user_id, period_type, category_id, amount_paise, alert_threshold_pct) VALUES (?, 'monthly', NULL, ?, 80)`
    ).run(userId, initialMonthlyBudgetPaise);
  }
}

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function ensureDemoAccount(): number {
  const demoEmail = 'arjun.mehta@pennywise.app';
  const existing = db
    .prepare(`SELECT id, username FROM users WHERE email = ?`)
    .get(demoEmail) as { id: number; username: string | null } | undefined;

  if (existing) {
    if (!existing.username) {
      db.prepare(`UPDATE users SET username = ? WHERE id = ?`).run('arjun', existing.id);
    }
    return existing.id;
  }

  const txResult = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO users (name, username, email, password_hash, opening_balance_paise, currency, date_format, theme, daily_limit_paise)
         VALUES (?, ?, ?, ?, ?, 'INR', 'DD/MM/YYYY', 'light', 150000)`
      )
      .run('Arjun Mehta', 'arjun', demoEmail, hashPassword('PennyWiseDemo2026!'), 2500000);

    const userId = Number(info.lastInsertRowid);
    seedUserDefaults(userId, 3000000);

    const catRows = db
      .prepare(`SELECT id, name, type FROM categories WHERE user_id = ?`)
      .all(userId) as Array<{ id: number; name: string; type: string }>;
    const catMap = new Map<string, number>();
    for (const row of catRows) {
      catMap.set(`${row.type}:${row.name}`, row.id);
    }

    const pmRows = db
      .prepare(`SELECT id, name FROM payment_methods WHERE user_id = ?`)
      .all(userId) as Array<{ id: number; name: string }>;
    const pmMap = new Map<string, number>();
    for (const row of pmRows) {
      pmMap.set(row.name, row.id);
    }

    const now = new Date();
    const todayStr = formatDate(now);
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const curDay = now.getDate();

    const firstOfMonth = formatDate(new Date(curYear, curMonth, 1));
    const midDay = formatDate(new Date(curYear, curMonth, Math.max(1, curDay - 1)));

    const insertTx = db.prepare(`
      INSERT INTO transactions (user_id, type, title, amount_paise, tx_date, tx_time, category_id, payment_method_id, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // Current month income: ₹52,000
    insertTx.run(userId, 'income', 'Monthly Tech Salary', 4500000, firstOfMonth, '09:30', catMap.get('income:Salary')!, pmMap.get('Net Banking')!, 'Primary monthly salary credit');
    insertTx.run(userId, 'income', 'UI Consulting Sprint', 700000, midDay, '16:15', catMap.get('income:Freelancing')!, pmMap.get('Net Banking')!, 'Design system milestone payment');

    // Current month expenses: EXACT ₹18,500 (1,850,000 paise)
    insertTx.run(userId, 'expense', 'Apartment Rent Share', 650000, firstOfMonth, '10:00', catMap.get('expense:Rent')!, pmMap.get('Net Banking')!, 'Monthly apartment rent');
    insertTx.run(userId, 'expense', 'Electricity & Fiber Bill', 185000, firstOfMonth, '11:20', catMap.get('expense:Bills')!, pmMap.get('UPI')!, 'BESCOM & ACT Fibernet');
    insertTx.run(userId, 'expense', 'Supermarket Groceries', 240000, midDay, '18:40', catMap.get('expense:Groceries')!, pmMap.get('Google Pay')!, 'Weekly fresh produce & pantry');
    insertTx.run(userId, 'expense', 'Metro Pass & Cab Rides', 165000, midDay, '09:10', catMap.get('expense:Transport')!, pmMap.get('Paytm')!, 'Commute pass and airport cab');
    insertTx.run(userId, 'expense', 'Family Dinner & Snacks', 265000, midDay, '20:30', catMap.get('expense:Food')!, pmMap.get('PhonePe')!, 'Dinner at Olive Bistro');
    insertTx.run(userId, 'expense', 'Cinema & OTT Bundle', 95000, midDay, '19:00', catMap.get('expense:Entertainment')!, pmMap.get('Credit Card')!, 'Weekend IMAX & streaming');
    insertTx.run(userId, 'expense', 'Desk Lamp & Books', 85000, midDay, '14:25', catMap.get('expense:Shopping')!, pmMap.get('UPI')!, 'Ergonomic study lamp');
    insertTx.run(userId, 'expense', 'Pharmacy & Vitamins', 50000, midDay, '17:05', catMap.get('expense:Health')!, pmMap.get('Debit Card')!, 'Monthly wellness refill');
    insertTx.run(userId, 'expense', 'Bistro Lunch & Espresso', 115000, todayStr, '13:15', catMap.get('expense:Food')!, pmMap.get('Google Pay')!, 'Working lunch with team');

    // Historical months (1 to 5 months back) for trend charts, comparisons & predictions
    const prevMonths = [
      { monthsAgo: 1, salary: 4500000, freelance: 500000, rent: 650000, food: 340000, groceries: 260000, bills: 195000, transport: 140000, shopping: 210000 },
      { monthsAgo: 2, salary: 4500000, freelance: 400000, rent: 650000, food: 310000, groceries: 220000, bills: 180000, transport: 135000, shopping: 160000 },
      { monthsAgo: 3, salary: 4200000, freelance: 650000, rent: 650000, food: 290000, groceries: 235000, bills: 175000, transport: 150000, shopping: 180000 },
      { monthsAgo: 4, salary: 4200000, freelance: 350000, rent: 650000, food: 330000, groceries: 245000, bills: 190000, transport: 125000, shopping: 120000 },
      { monthsAgo: 5, salary: 4200000, freelance: 300000, rent: 650000, food: 280000, groceries: 215000, bills: 170000, transport: 130000, shopping: 145000 },
    ];

    for (const pm of prevMonths) {
      const d1 = formatDate(new Date(curYear, curMonth - pm.monthsAgo, 2));
      const d2 = formatDate(new Date(curYear, curMonth - pm.monthsAgo, 10));
      const d3 = formatDate(new Date(curYear, curMonth - pm.monthsAgo, 18));
      const d4 = formatDate(new Date(curYear, curMonth - pm.monthsAgo, 24));

      insertTx.run(userId, 'income', 'Monthly Tech Salary', pm.salary, d1, '09:30', catMap.get('income:Salary')!, pmMap.get('Net Banking')!, 'Monthly salary');
      insertTx.run(userId, 'income', 'Freelance Retainer', pm.freelance, d3, '15:00', catMap.get('income:Freelancing')!, pmMap.get('Net Banking')!, 'Side project');
      insertTx.run(userId, 'expense', 'Apartment Rent Share', pm.rent, d1, '10:00', catMap.get('expense:Rent')!, pmMap.get('Net Banking')!, 'Rent');
      insertTx.run(userId, 'expense', 'Dining & Coffee', pm.food, d2, '20:00', catMap.get('expense:Food')!, pmMap.get('Google Pay')!, 'Dining');
      insertTx.run(userId, 'expense', 'Monthly Groceries', pm.groceries, d2, '17:30', catMap.get('expense:Groceries')!, pmMap.get('PhonePe')!, 'Groceries');
      insertTx.run(userId, 'expense', 'Utilities & Mobile', pm.bills, d3, '11:00', catMap.get('expense:Bills')!, pmMap.get('UPI')!, 'Bills');
      insertTx.run(userId, 'expense', 'Transit & Fuel', pm.transport, d4, '09:00', catMap.get('expense:Transport')!, pmMap.get('Paytm')!, 'Commute');
      insertTx.run(userId, 'expense', 'Apparel & Gear', pm.shopping, d4, '16:45', catMap.get('expense:Shopping')!, pmMap.get('Credit Card')!, 'Shopping');
    }

    // Category budgets & weekly/daily budgets
    const insertBudget = db.prepare(`
      INSERT INTO budgets (user_id, period_type, category_id, amount_paise, alert_threshold_pct) VALUES (?, ?, ?, ?, 80)
    `);
    insertBudget.run(userId, 'weekly', null, 800000);
    insertBudget.run(userId, 'daily', null, 150000);
    insertBudget.run(userId, 'category', catMap.get('expense:Food')!, 500000);
    insertBudget.run(userId, 'category', catMap.get('expense:Groceries')!, 400000);
    insertBudget.run(userId, 'category', catMap.get('expense:Transport')!, 250000);
    insertBudget.run(userId, 'category', catMap.get('expense:Shopping')!, 300000);

    // Savings Goals
    const insertGoal = db.prepare(`
      INSERT INTO savings_goals (user_id, name, target_paise, saved_paise, target_date, description)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const g1 = Number(insertGoal.run(userId, 'Emergency Fund', 15000000, 9500000, formatDate(new Date(curYear + 1, 5, 30)), '6-month liquid safety reserve').lastInsertRowid);
    const g2 = Number(insertGoal.run(userId, 'MacBook Pro Workstation', 18000000, 7200000, formatDate(new Date(curYear + 1, 2, 15)), 'Upgrade primary development laptop').lastInsertRowid);
    const g3 = Number(insertGoal.run(userId, 'Kerala Backwaters Trip', 4500000, 3100000, formatDate(new Date(curYear + 1, 0, 20)), 'Annual winter travel fund').lastInsertRowid);

    const insertSh = db.prepare(`
      INSERT INTO savings_history (user_id, goal_id, type, amount_paise, tx_date, notes) VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertSh.run(userId, g1, 'deposit', 5000000, formatDate(new Date(curYear, curMonth - 3, 5)), 'Initial reserve transfer');
    insertSh.run(userId, g1, 'deposit', 4500000, formatDate(new Date(curYear, curMonth - 1, 5)), 'Monthly salary allocation');
    insertSh.run(userId, g2, 'deposit', 7200000, formatDate(new Date(curYear, curMonth - 2, 12)), 'Freelance bonus transfer');
    insertSh.run(userId, g3, 'deposit', 3100000, formatDate(new Date(curYear, curMonth - 1, 20)), 'Travel fund top-up');

    // Recurring Bills
    const insertRec = db.prepare(`
      INSERT INTO recurring_transactions (user_id, title, type, amount_paise, frequency, due_date, next_run_date, last_generated_date, status, category_id, payment_method_id, reminder_days)
      VALUES (?, ?, 'expense', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const nextMonth5 = formatDate(new Date(curYear, curMonth + 1, 5));
    const thisMonth10 = formatDate(new Date(curYear, curMonth, Math.max(curDay + 3, 10)));
    const thisMonth15 = formatDate(new Date(curYear, curMonth, Math.max(curDay + 5, 15)));
    insertRec.run(userId, 'Apartment Rent', 650000, 'monthly', firstOfMonth, nextMonth5, firstOfMonth, 'paid', catMap.get('expense:Rent')!, pmMap.get('Net Banking')!, 3);
    insertRec.run(userId, 'Cloud & Music Subscriptions', 69900, 'monthly', thisMonth10, thisMonth10, null, 'unpaid', catMap.get('expense:Subscriptions')!, pmMap.get('Credit Card')!, 3);
    insertRec.run(userId, 'Mobile Postpaid Plan', 59900, 'monthly', thisMonth15, thisMonth15, null, 'unpaid', catMap.get('expense:Bills')!, pmMap.get('UPI')!, 3);

    // No-Spend Challenges
    const insertChal = db.prepare(`
      INSERT INTO challenges (user_id, title, description, category_id, target_amount_paise, start_date, end_date, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const c1 = Number(insertChal.run(userId, 'Zero Impulse Shopping (14 Days)', 'Avoid non-essential online shopping for 14 days', catMap.get('expense:Shopping')!, 300000, formatDate(new Date(curYear, curMonth, 1)), formatDate(new Date(curYear, curMonth, 14)), 'ongoing').lastInsertRowid);
    insertChal.run(userId, 'Home-Cooked Weekdays', 'Pack lunch on all office days for 30 days', catMap.get('expense:Food')!, 250000, formatDate(new Date(curYear, curMonth - 1, 1)), formatDate(new Date(curYear, curMonth - 1, 30)), 'completed');

    db.prepare(`INSERT INTO challenge_progress (user_id, challenge_id, log_date, success, saved_paise, notes) VALUES (?, ?, ?, 1, 45000, 'Skipped online sale')`).run(userId, c1, midDay);

    // Assets & Liabilities (Net Worth)
    const insertAsset = db.prepare(`INSERT INTO assets (user_id, name, category, amount_paise, notes) VALUES (?, ?, ?, ?, ?)`);
    insertAsset.run(userId, 'Primary Bank Balance', 'Cash', 7850000, 'HDFC Savings Account');
    insertAsset.run(userId, 'Emergency Reserve FD', 'Savings', 9500000, 'Liquid fixed deposit');
    insertAsset.run(userId, 'Nifty 50 Index Fund', 'Investments', 24000000, 'Monthly SIP portfolio');

    const insertLiab = db.prepare(`INSERT INTO liabilities (user_id, name, category, amount_paise, notes) VALUES (?, ?, ?, ?, ?)`);
    insertLiab.run(userId, 'Credit Card Statement', 'Credit Card Dues', 950000, 'Auto-pay scheduled');
    insertLiab.run(userId, 'Education Loan Balance', 'Loans', 4200000, 'Remaining principal');

    // Notifications
    const insertNotif = db.prepare(`INSERT INTO notifications (user_id, type, title, message, severity, is_read) VALUES (?, ?, ?, ?, ?, 0)`);
    insertNotif.run(userId, 'upcoming_bill', 'Upcoming Bill: Cloud & Music Subscriptions', '₹699 is due soon via Credit Card.', 'info');
    insertNotif.run(userId, 'goal_progress', 'Emergency Fund Reached 63%', 'You have saved ₹95,000 toward your ₹1,50,000 target.', 'success');
    insertNotif.run(userId, 'daily_limit', 'Daily Spending at 76.7%', 'You have spent ₹1,150 out of your ₹1,500 daily limit today.', 'warning');

    return userId;
  });

  return txResult();
}
