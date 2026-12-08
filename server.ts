import crypto from 'crypto';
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
  checkpointDatabase,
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
app.use(express.json({ limit: '50mb' }));

const syncSubscribers = new Map<number, Set<express.Response>>();
const lastSyncOriginByUser = new Map<number, string | null>();

function bumpUserWorkspaceVersion(userId: number, originClientId?: string | null): number {
  let nextVersion = 1;
  try {
    db.prepare(
      `UPDATE users SET workspace_version = COALESCE(workspace_version, 1) + 1, updated_at = datetime('now') WHERE id = ?`
    ).run(userId);
    const row = db
      .prepare(`SELECT COALESCE(workspace_version, 1) AS version FROM users WHERE id = ?`)
      .get(userId) as { version: number } | undefined;
    nextVersion = Number(row?.version ?? 1);
  } catch {
    // ignore if user was just deleted
  }
  const cleanOrigin =
    typeof originClientId === 'string' && originClientId.trim()
      ? originClientId.trim().slice(0, 80)
      : null;
  lastSyncOriginByUser.set(userId, cleanOrigin);
  checkpointDatabase();

  const subs = syncSubscribers.get(userId);
  if (subs && subs.size > 0) {
    const payload = `event: sync\ndata: ${JSON.stringify({
      version: nextVersion,
      originClientId: cleanOrigin,
    })}\n\n`;
    for (const clientRes of subs) {
      try {
        clientRes.write(payload);
      } catch {
        subs.delete(clientRes);
      }
    }
  }
  return nextVersion;
}

const SKIP_VERSION_BUMP_PATHS = new Set([
  '/api/auth/logout',
  '/api/insights',
  '/api/receipts/scan',
  '/api/account/delete',
]);

app.use('/api', (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    next();
    return;
  }
  const originHeader = req.get('X-Client-Id') || null;
  res.on('finish', () => {
    const uid = (req as AuthedRequest).user?.id;
    if (!uid || res.statusCode >= 400 || SKIP_VERSION_BUMP_PATHS.has(req.path)) {
      return;
    }
    bumpUserWorkspaceVersion(uid, originHeader);
  });
  next();
});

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

function parseValidPhotoUpload(
  photoDataUrl: unknown,
  photoFileName: unknown
): { dataUrl: string; mimeType: string; fileName: string } | null {
  if (typeof photoDataUrl !== 'string' || !photoDataUrl.trim()) return null;
  const trimmed = photoDataUrl.trim();
  const match = trimmed.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    throw new Error('Transaction photo must be a valid JPG, PNG, WEBP, or GIF image.');
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const approxBytes = Math.ceil((match[2].length * 3) / 4);
  if (approxBytes > 600 * 1024) {
    throw new Error('Transaction photo is too large. Please choose a smaller image.');
  }
  const cleanName =
    typeof photoFileName === 'string' && photoFileName.trim()
      ? path.basename(photoFileName.trim()).slice(0, 160)
      : 'transaction-photo.jpg';
  return {
    dataUrl: `data:${mimeType};base64,${match[2]}`,
    mimeType,
    fileName: cleanName,
  };
}

function parseValidAvatarUpload(avatarDataUrl: unknown): string | null {
  if (avatarDataUrl === null || avatarDataUrl === '') return null;
  if (typeof avatarDataUrl !== 'string') {
    throw new Error('Profile photo must be a valid JPG, PNG, WEBP, or GIF image.');
  }
  const trimmed = avatarDataUrl.trim();
  const match = trimmed.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    throw new Error('Profile photo must be a valid JPG, PNG, WEBP, or GIF image.');
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const normalized = `data:${mimeType};base64,${match[2]}`;
  if (normalized.length > 180000) {
    throw new Error('Profile photo is too large. Please choose a smaller image.');
  }
  return normalized;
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
    avatarUrl:
      typeof row.avatar_data_url === 'string' && row.avatar_data_url ? row.avatar_data_url : null,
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
      `SELECT id, name, username, email, opening_balance_paise, currency, date_format, theme, daily_limit_paise, avatar_data_url,
              CASE WHEN recovery_pin_hash IS NOT NULL THEN 1 ELSE 0 END AS has_pin
       FROM users WHERE id = ?`
    )
    .get(userId) as Record<string, unknown>;

  checkpointDatabase();

  const { token } = createSession(userId);
  setSessionCookie(res, token);
  res.status(201).json({
    token,
    user: formatServerUser(user),
  });
});

app.post('/api/auth/login', (req, res) => {
  const { identifier, email, password, vaultVerifierSecret } = req.body ?? {};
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
      `SELECT id, name, username, email, password_hash, needs_password_rebind, vault_verifier_hash,
              opening_balance_paise, currency, date_format, theme, daily_limit_paise, avatar_data_url,
              CASE WHEN recovery_pin_hash IS NOT NULL OR needs_pin_rebind = 1 THEN 1 ELSE 0 END AS has_pin
       FROM users WHERE email = ? OR username = ?`
    )
    .get(cleanLogin, cleanLogin) as
    | (Record<string, unknown> & {
        id: number;
        password_hash: string;
        needs_password_rebind: number;
        vault_verifier_hash: string | null;
      })
    | undefined;

  let passwordValid = Boolean(row && verifyPassword(password, row.password_hash));

  if (
    !passwordValid &&
    row &&
    row.needs_password_rebind === 1 &&
    row.vault_verifier_hash &&
    typeof vaultVerifierSecret === 'string' &&
    vaultVerifierSecret.length >= 16
  ) {
    const incomingHash = crypto.createHash('sha256').update(vaultVerifierSecret).digest('hex');
    const a = Buffer.from(incomingHash, 'hex');
    const b = Buffer.from(row.vault_verifier_hash, 'hex');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      db.prepare(
        `UPDATE users SET password_hash = ?, needs_password_rebind = 0, updated_at = datetime('now') WHERE id = ?`
      ).run(hashPassword(password), row.id);
      passwordValid = true;
    }
  }

  if (!row || !passwordValid) {
    recordAuthFailure(rateKey);
    res.status(401).json({ error: 'Invalid email/username or password.' });
    return;
  }

  clearAuthFailures(rateKey);
  const { token } = createSession(row.id);
  setSessionCookie(res, token);
  const {
    password_hash: _ph,
    needs_password_rebind: _npr,
    vault_verifier_hash: _vvh,
    ...safeUser
  } = row;
  res.json({
    token,
    user: formatServerUser(safeUser),
  });
});

app.post('/api/auth/demo', (_req, res) => {
  const userId = ensureDemoAccount();
  const user = db
    .prepare(
      `SELECT id, name, username, email, opening_balance_paise, currency, date_format, theme, daily_limit_paise, avatar_data_url,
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
  const { identifier, email, recoveryPin, pinVerifierSecret } = req.body ?? {};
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
    .prepare(
      `SELECT id, recovery_pin_hash, needs_pin_rebind, pin_verifier_hash FROM users WHERE email = ? OR username = ?`
    )
    .get(cleanLogin, cleanLogin) as
    | {
        id: number;
        recovery_pin_hash: string | null;
        needs_pin_rebind: number;
        pin_verifier_hash: string | null;
      }
    | undefined;

  let pinValid = Boolean(user && user.recovery_pin_hash && verifyPassword(cleanPin, user.recovery_pin_hash));

  if (
    !pinValid &&
    user &&
    user.needs_pin_rebind === 1 &&
    user.pin_verifier_hash &&
    typeof pinVerifierSecret === 'string' &&
    pinVerifierSecret.length >= 16
  ) {
    const incomingHash = crypto.createHash('sha256').update(pinVerifierSecret).digest('hex');
    const a = Buffer.from(incomingHash, 'hex');
    const b = Buffer.from(user.pin_verifier_hash, 'hex');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      db.prepare(
        `UPDATE users SET recovery_pin_hash = ?, needs_pin_rebind = 0, updated_at = datetime('now') WHERE id = ?`
      ).run(hashPassword(cleanPin), user.id);
      pinValid = true;
    }
  }

  if (!user || !pinValid) {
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
  db.prepare(
    `UPDATE users SET password_hash = ?, needs_password_rebind = 0, vault_verifier_hash = NULL, updated_at = datetime('now') WHERE id = ?`
  ).run(hashPassword(newPassword), userId);
  revokeAllUserSessions(userId);
  checkpointDatabase();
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

app.get('/api/sync/version', requireAuth, (req: AuthedRequest, res) => {
  const row = db
    .prepare(`SELECT COALESCE(workspace_version, 1) AS version FROM users WHERE id = ?`)
    .get(req.user!.id) as { version: number } | undefined;
  res.json({
    version: Number(row?.version ?? 1),
    originClientId: lastSyncOriginByUser.get(req.user!.id) ?? null,
  });
});

app.get('/api/sync/events', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const row = db
    .prepare(`SELECT COALESCE(workspace_version, 1) AS version FROM users WHERE id = ?`)
    .get(userId) as { version: number } | undefined;
  res.write(`event: sync\ndata: ${JSON.stringify({ version: Number(row?.version ?? 1) })}\n\n`);

  let set = syncSubscribers.get(userId);
  if (!set) {
    set = new Set<express.Response>();
    syncSubscribers.set(userId, set);
  }
  set.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(heartbeat);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    const currentSet = syncSubscribers.get(userId);
    if (currentSet) {
      currentSet.delete(res);
      if (currentSet.size === 0) {
        syncSubscribers.delete(userId);
      }
    }
  });
});

// ---------------- PROFILE & SETTINGS ----------------

app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { name, username, openingBalance, currency, dateFormat, theme, dailyLimit, avatarUrl } =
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
  if (avatarUrl !== undefined) {
    try {
      const cleanAvatar = parseValidAvatarUpload(avatarUrl);
      updates.push('avatar_data_url = ?');
      params.push(cleanAvatar);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid profile photo.' });
      return;
    }
  }

  if (updates.length > 0) {
    updates.push(`updated_at = datetime('now')`);
    params.push(userId);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  }

  const updated = db
    .prepare(
      `SELECT id, name, username, email, opening_balance_paise, currency, date_format, theme, daily_limit_paise, avatar_data_url,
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
  const { currentPassword, newPassword, vaultVerifierSecret } = req.body ?? {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    res.status(400).json({ error: 'Both current and new password are required.' });
    return;
  }
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }
  const row = db
    .prepare(`SELECT password_hash, needs_password_rebind, vault_verifier_hash FROM users WHERE id = ?`)
    .get(userId) as {
      password_hash: string;
      needs_password_rebind: number;
      vault_verifier_hash: string | null;
    };
  let valid = verifyPassword(currentPassword, row.password_hash);
  if (
    !valid &&
    row.needs_password_rebind === 1 &&
    row.vault_verifier_hash &&
    typeof vaultVerifierSecret === 'string' &&
    vaultVerifierSecret.length >= 16
  ) {
    const incomingHash = crypto.createHash('sha256').update(vaultVerifierSecret).digest('hex');
    const a = Buffer.from(incomingHash, 'hex');
    const b = Buffer.from(row.vault_verifier_hash, 'hex');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      valid = true;
    }
  }
  if (!valid) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  db.prepare(
    `UPDATE users SET password_hash = ?, needs_password_rebind = 0, vault_verifier_hash = NULL, updated_at = datetime('now') WHERE id = ?`
  ).run(hashPassword(newPassword), userId);
  res.json({ message: 'Password updated successfully.' });
});

app.post('/api/profile/recovery-pin', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { currentPassword, recoveryPin, vaultVerifierSecret } = req.body ?? {};
  if (typeof currentPassword !== 'string' || !currentPassword) {
    res.status(400).json({ error: 'Current password is required.' });
    return;
  }
  const cleanPin = typeof recoveryPin === 'string' ? recoveryPin.trim() : '';
  if (!/^\d{4,6}$/.test(cleanPin)) {
    res.status(400).json({ error: 'Recovery PIN must be 4 to 6 digits.' });
    return;
  }
  const row = db
    .prepare(`SELECT password_hash, needs_password_rebind, vault_verifier_hash FROM users WHERE id = ?`)
    .get(userId) as {
      password_hash: string;
      needs_password_rebind: number;
      vault_verifier_hash: string | null;
    };
  let valid = verifyPassword(currentPassword, row.password_hash);
  if (
    !valid &&
    row.needs_password_rebind === 1 &&
    row.vault_verifier_hash &&
    typeof vaultVerifierSecret === 'string' &&
    vaultVerifierSecret.length >= 16
  ) {
    const incomingHash = crypto.createHash('sha256').update(vaultVerifierSecret).digest('hex');
    const a = Buffer.from(incomingHash, 'hex');
    const b = Buffer.from(row.vault_verifier_hash, 'hex');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      valid = true;
    }
  }
  if (!valid) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  db.prepare(
    `UPDATE users SET recovery_pin_hash = ?, needs_pin_rebind = 0, pin_verifier_hash = NULL, updated_at = datetime('now') WHERE id = ?`
  ).run(hashPassword(cleanPin), userId);
  res.json({ message: 'Recovery PIN updated.' });
});

app.post('/api/account/delete', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { password, vaultVerifierSecret } = req.body ?? {};

  const row = db
    .prepare(
      `SELECT email, password_hash, needs_password_rebind, vault_verifier_hash FROM users WHERE id = ?`
    )
    .get(userId) as
    | {
        email: string;
        password_hash: string;
        needs_password_rebind: number;
        vault_verifier_hash: string | null;
      }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  if (row.email === 'arjun.mehta@pennywise.app') {
    res.status(400).json({ error: 'Built-in server demo user cannot be deleted.' });
    return;
  }

  let valid = typeof password === 'string' && Boolean(password) && verifyPassword(password, row.password_hash);
  if (
    !valid &&
    row.needs_password_rebind === 1 &&
    row.vault_verifier_hash &&
    typeof vaultVerifierSecret === 'string' &&
    vaultVerifierSecret.length >= 16
  ) {
    const incomingHash = crypto.createHash('sha256').update(vaultVerifierSecret).digest('hex');
    const a = Buffer.from(incomingHash, 'hex');
    const b = Buffer.from(row.vault_verifier_hash, 'hex');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      valid = true;
    }
  }

  if (!valid) {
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

  checkpointDatabase();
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
      has_photo: Boolean(r.receipt_id),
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

app.get('/api/transactions/:id/photo', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const txId = Number(req.params.id);
  const row = db
    .prepare(
      `SELECT t.id, r.image_data_url, r.file_name, r.mime_type
       FROM transactions t
       LEFT JOIN receipts r ON r.id = t.receipt_id AND r.user_id = t.user_id
       WHERE t.id = ? AND t.user_id = ?`
    )
    .get(txId, userId) as
    | { id: number; image_data_url?: string; file_name?: string; mime_type?: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Transaction not found.' });
    return;
  }
  res.json({
    photoUrl: row.image_data_url ?? null,
    fileName: row.file_name ?? null,
    mimeType: row.mime_type ?? null,
  });
});

app.post('/api/transactions', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const {
    type,
    title,
    amount,
    txDate,
    txTime,
    categoryId,
    paymentMethodId,
    notes,
    receiptId,
    photoDataUrl,
    photoFileName,
    isRefund,
    clientRequestId,
  } = req.body ?? {};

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

  let parsedPhoto: { dataUrl: string; mimeType: string; fileName: string } | null = null;
  try {
    parsedPhoto = parseValidPhotoUpload(photoDataUrl, photoFileName);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid transaction photo.' });
    return;
  }

  const cleanClientRequestId =
    typeof clientRequestId === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(clientRequestId.trim())
      ? clientRequestId.trim()
      : null;

  if (cleanClientRequestId) {
    const existingReq = db
      .prepare(`SELECT id FROM transactions WHERE user_id = ? AND client_request_id = ?`)
      .get(userId, cleanClientRequestId) as { id: number } | undefined;
    if (existingReq) {
      res.status(200).json({ id: Number(existingReq.id), deduplicated: true });
      return;
    }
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

  let insertedId: number;
  try {
    insertedId = db.transaction(() => {
      let receiptRefId = verifiedReceiptId;
      if (parsedPhoto && !receiptRefId) {
        const recInfo = db
          .prepare(
            `INSERT INTO receipts (user_id, file_name, mime_type, image_data_url, merchant, extracted_amount_paise, extracted_date, raw_text, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, '', 'reviewed')`
          )
          .run(
            userId,
            parsedPhoto.fileName,
            parsedPhoto.mimeType,
            parsedPhoto.dataUrl,
            title.trim().slice(0, 120),
            rupeesToPaise(parsedAmount),
            txDate
          );
        receiptRefId = Number(recInfo.lastInsertRowid);
      }
      const info = db
        .prepare(
          `INSERT INTO transactions (user_id, type, title, amount_paise, tx_date, tx_time, category_id, payment_method_id, notes, receipt_id, is_refund, client_request_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
          receiptRefId,
          isRefund ? 1 : 0,
          cleanClientRequestId
        );
      return Number(info.lastInsertRowid);
    })();
  } catch (err) {
    if (cleanClientRequestId) {
      const existingReq = db
        .prepare(`SELECT id FROM transactions WHERE user_id = ? AND client_request_id = ?`)
        .get(userId, cleanClientRequestId) as { id: number } | undefined;
      if (existingReq) {
        res.status(200).json({ id: Number(existingReq.id), deduplicated: true });
        return;
      }
    }
    throw err;
  }

  if (type === 'expense') {
    evaluateBudgetAlerts(userId);
  }

  res.status(201).json({ id: insertedId });
});

app.put('/api/transactions/:id', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const id = Number(req.params.id);
  const existing = db
    .prepare(`SELECT id, receipt_id FROM transactions WHERE id = ? AND user_id = ?`)
    .get(id, userId) as { id: number; receipt_id: number | null } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Transaction not found.' });
    return;
  }

  const {
    type,
    title,
    amount,
    txDate,
    txTime,
    categoryId,
    paymentMethodId,
    notes,
    photoDataUrl,
    photoFileName,
    removePhoto,
    isRefund,
  } = req.body ?? {};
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

  let parsedPhoto: { dataUrl: string; mimeType: string; fileName: string } | null = null;
  try {
    parsedPhoto = parseValidPhotoUpload(photoDataUrl, photoFileName);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid transaction photo.' });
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

  db.transaction(() => {
    const oldReceiptId = existing.receipt_id ? Number(existing.receipt_id) : null;
    let nextReceiptId: number | null = oldReceiptId;

    if (parsedPhoto) {
      const recInfo = db
        .prepare(
          `INSERT INTO receipts (user_id, file_name, mime_type, image_data_url, merchant, extracted_amount_paise, extracted_date, raw_text, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, '', 'reviewed')`
        )
        .run(
          userId,
          parsedPhoto.fileName,
          parsedPhoto.mimeType,
          parsedPhoto.dataUrl,
          title.trim().slice(0, 120),
          rupeesToPaise(parsedAmount),
          txDate
        );
      nextReceiptId = Number(recInfo.lastInsertRowid);
    } else if (removePhoto === true) {
      nextReceiptId = null;
    }

    db.prepare(
      `UPDATE transactions
       SET type = ?, title = ?, amount_paise = ?, tx_date = ?, tx_time = ?, category_id = ?, payment_method_id = ?, notes = ?, receipt_id = ?, is_refund = ?, updated_at = datetime('now')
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
      nextReceiptId,
      isRefund ? 1 : 0,
      id,
      userId
    );

    if (oldReceiptId && oldReceiptId !== nextReceiptId) {
      const stillUsed = db
        .prepare(`SELECT COUNT(*) AS cnt FROM transactions WHERE receipt_id = ? AND user_id = ?`)
        .get(oldReceiptId, userId) as { cnt: number };
      if (stillUsed.cnt === 0) {
        db.prepare(`DELETE FROM receipts WHERE id = ? AND user_id = ?`).run(oldReceiptId, userId);
      }
    }
  })();

  if (type === 'expense') evaluateBudgetAlerts(userId);
  res.json({ ok: true });
});

app.delete('/api/transactions/:id', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const id = Number(req.params.id);
  const existing = db
    .prepare(`SELECT id, receipt_id FROM transactions WHERE id = ? AND user_id = ?`)
    .get(id, userId) as { id: number; receipt_id: number | null } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Transaction not found.' });
    return;
  }
  db.transaction(() => {
    db.prepare(`DELETE FROM transactions WHERE id = ? AND user_id = ?`).run(id, userId);
    if (existing.receipt_id) {
      const stillUsed = db
        .prepare(`SELECT COUNT(*) AS cnt FROM transactions WHERE receipt_id = ? AND user_id = ?`)
        .get(existing.receipt_id, userId) as { cnt: number };
      if (stillUsed.cnt === 0) {
        db.prepare(`DELETE FROM receipts WHERE id = ? AND user_id = ?`).run(existing.receipt_id, userId);
      }
    }
  })();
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
      `SELECT t.id, t.type, t.title, t.amount_paise, t.tx_date, t.tx_time, t.category_id, t.payment_method_id, t.notes, t.receipt_id, t.is_refund,
              c.name AS category_name, c.icon AS category_icon, c.color AS category_color, pm.name AS payment_method_name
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
    days[dateKey].transactions.push({ ...r, amount: amt, has_photo: Boolean(r.receipt_id) });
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
      const existingRows = db
        .prepare(`SELECT type, title, amount_paise, tx_date, COALESCE(tx_time, '') AS tx_time, COALESCE(notes, '') AS notes FROM transactions WHERE user_id = ?`)
        .all(userId) as Array<{
        type: string;
        title: string;
        amount_paise: number;
        tx_date: string;
        tx_time: string;
        notes: string;
      }>;
      const existingTxCounts = new Map<string, number>();
      for (const r of existingRows) {
        const sig = `${r.type}|${r.title.trim().toLowerCase()}|${r.amount_paise}|${r.tx_date}|${r.tx_time.trim()}|${r.notes.trim().toLowerCase()}`;
        existingTxCounts.set(sig, (existingTxCounts.get(sig) ?? 0) + 1);
      }
      const seenImportTx = new Map<string, number>();

      const insertTx = db.prepare(
        `INSERT INTO transactions (user_id, type, title, amount_paise, tx_date, tx_time, category_id, payment_method_id, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const item of transactions.slice(0, 50000)) {
        if (!item || typeof item !== 'object') continue;
        const txType = item.type === 'income' ? 'income' : 'expense';
        const title = typeof item.title === 'string' ? item.title.trim().slice(0, 160) : '';
        const amount = parsePositiveRupees(item.amount);
        if (!title || amount === null || !isValidIsoDate(item.tx_date)) continue;
        const amountPaise = rupeesToPaise(amount);
        const cleanTime = typeof item.tx_time === 'string' && item.tx_time ? item.tx_time.slice(0, 10) : null;
        const cleanNotes = typeof item.notes === 'string' ? item.notes.trim().slice(0, 500) : '';
        const sig = `${txType}|${title.toLowerCase()}|${amountPaise}|${item.tx_date}|${(cleanTime ?? '').trim()}|${cleanNotes.toLowerCase()}`;
        const seenCount = seenImportTx.get(sig) ?? 0;
        const existingCount = existingTxCounts.get(sig) ?? 0;
        seenImportTx.set(sig, seenCount + 1);
        if (seenCount < existingCount) {
          continue;
        }

        const catId = ensureCat(typeof item.category === 'string' ? item.category : 'Other', txType);
        const pmId = ensurePm(typeof item.payment_method === 'string' ? item.payment_method : 'Cash');
        insertTx.run(
          userId,
          txType,
          title,
          amountPaise,
          item.tx_date,
          cleanTime,
          catId,
          pmId,
          cleanNotes
        );
        importedCount += 1;
      }
    }

    if (Array.isArray(budgets)) {
      for (const b of budgets.slice(0, 500)) {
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
      const existingGoals = db
        .prepare(`SELECT name, target_paise FROM savings_goals WHERE user_id = ?`)
        .all(userId) as Array<{ name: string; target_paise: number }>;
      const existingGoalSet = new Set(
        existingGoals.map((g) => `${g.name.trim().toLowerCase()}|${g.target_paise}`)
      );

      const insertGoal = db.prepare(
        `INSERT INTO savings_goals (user_id, name, target_paise, saved_paise, target_date, description)
         VALUES (?, ?, ?, ?, ?, '')`
      );
      for (const g of goals.slice(0, 500)) {
        if (!g || typeof g !== 'object') continue;
        const gName = typeof g.name === 'string' ? g.name.trim().slice(0, 120) : '';
        const target = parsePositiveRupees(g.target);
        const saved = parseNonNegativeRupees(g.saved ?? 0);
        if (!gName || target === null || saved === null) continue;
        const targetPaise = rupeesToPaise(target);
        const gKey = `${gName.toLowerCase()}|${targetPaise}`;
        if (existingGoalSet.has(gKey)) continue;
        existingGoalSet.add(gKey);
        insertGoal.run(
          userId,
          gName,
          targetPaise,
          rupeesToPaise(saved),
          isValidIsoDate(g.target_date) ? g.target_date : null
        );
        importedCount += 1;
      }
    }
  })();

  res.json({ ok: true, importedCount });
});

// ---------------- PERSISTENT WORKSPACE SNAPSHOT & RESTORE ----------------

function handleWorkspaceSnapshotRequest(req: AuthedRequest, res: express.Response) {
  const userId = req.user!.id;
  const userRow = db
    .prepare(
      `SELECT id, name, username, email, opening_balance_paise, currency, date_format, theme, daily_limit_paise, avatar_data_url,
              CASE WHEN recovery_pin_hash IS NOT NULL OR needs_pin_rebind = 1 THEN 1 ELSE 0 END AS has_pin
       FROM users WHERE id = ?`
    )
    .get(userId) as Record<string, unknown> | undefined;

  if (!userRow) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const excludeReceiptIdSet = new Set<string>();
  const bodyIds = req.body?.excludeReceiptIds;
  if (Array.isArray(bodyIds)) {
    for (const id of bodyIds) {
      if (id !== null && id !== undefined) excludeReceiptIdSet.add(String(id));
    }
  } else if (typeof req.query.excludeReceiptIds === 'string' && req.query.excludeReceiptIds.trim()) {
    for (const id of req.query.excludeReceiptIds.split(',')) {
      if (id.trim()) excludeReceiptIdSet.add(id.trim());
    }
  }

  const settings = db
    .prepare(`SELECT * FROM user_settings WHERE user_id = ?`)
    .get(userId) as Record<string, unknown> | undefined;

  const categories = db
    .prepare(`SELECT id, name, type, icon, color, is_default FROM categories WHERE user_id = ? ORDER BY id ASC`)
    .all(userId) as Array<Record<string, unknown>>;

  const paymentMethods = db
    .prepare(`SELECT id, name, icon, is_default FROM payment_methods WHERE user_id = ? ORDER BY id ASC`)
    .all(userId) as Array<Record<string, unknown>>;

  const transactions = db
    .prepare(
      `SELECT id, type, title, amount_paise, tx_date, tx_time, category_id, payment_method_id, notes, receipt_id, is_refund, created_at
       FROM transactions WHERE user_id = ? ORDER BY id ASC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  const allReceiptRows = db
    .prepare(
      `SELECT id, file_name, mime_type, image_data_url
       FROM receipts
       WHERE user_id = ?
         AND id IN (SELECT DISTINCT receipt_id FROM transactions WHERE user_id = ? AND receipt_id IS NOT NULL)
       ORDER BY id ASC`
    )
    .all(userId, userId) as Array<Record<string, unknown>>;

  const activeReceiptIds = allReceiptRows.map((r) => String(r.id));
  const receipts = allReceiptRows.filter((r) => !excludeReceiptIdSet.has(String(r.id)));

  const budgets = db
    .prepare(
      `SELECT id, period_type, category_id, amount_paise, alert_threshold_pct FROM budgets WHERE user_id = ? ORDER BY id ASC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  const savingsGoals = db
    .prepare(
      `SELECT id, name, target_paise, saved_paise, target_date, description, created_at FROM savings_goals WHERE user_id = ? ORDER BY id ASC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  const savingsHistory = db
    .prepare(
      `SELECT sh.id, sh.goal_id, sg.name AS goal_name, sh.type, sh.amount_paise, sh.tx_date, sh.notes, sh.created_at
       FROM savings_history sh
       JOIN savings_goals sg ON sg.id = sh.goal_id
       WHERE sh.user_id = ? ORDER BY sh.id ASC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  const recurringTransactions = db
    .prepare(
      `SELECT id, title, type, amount_paise, frequency, due_date, next_run_date, last_generated_date, status, category_id, payment_method_id, reminder_days
       FROM recurring_transactions WHERE user_id = ? ORDER BY id ASC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  const challengeRows = db
    .prepare(
      `SELECT id, title, description, category_id, target_amount_paise, start_date, end_date, status
       FROM challenges WHERE user_id = ? ORDER BY id ASC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  const challengeProgressRows = db
    .prepare(
      `SELECT challenge_id, log_date, success, saved_paise, notes FROM challenge_progress WHERE user_id = ? ORDER BY id ASC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  const progressByChal = new Map<number, Array<Record<string, unknown>>>();
  for (const p of challengeProgressRows) {
    const cid = Number(p.challenge_id);
    if (!progressByChal.has(cid)) progressByChal.set(cid, []);
    progressByChal.get(cid)!.push({
      log_date: String(p.log_date),
      success: Number(p.success ?? 1),
      savedAmount: paiseToRupees(Number(p.saved_paise || 0)),
      notes: String(p.notes || ''),
    });
  }

  const assets = db
    .prepare(`SELECT id, name, category, amount_paise, notes FROM assets WHERE user_id = ? ORDER BY id ASC`)
    .all(userId) as Array<Record<string, unknown>>;

  const liabilities = db
    .prepare(`SELECT id, name, category, amount_paise, notes FROM liabilities WHERE user_id = ? ORDER BY id ASC`)
    .all(userId) as Array<Record<string, unknown>>;

  const notifications = db
    .prepare(
      `SELECT id, type, title, message, severity, is_read, created_at
       FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 60`
    )
    .all(userId) as Array<Record<string, unknown>>;

  res.json({
    snapshot: {
      user: formatServerUser(userRow),
      notificationSettings: {
        notify_budget_80: Number(settings?.notify_budget_80 ?? 1),
        notify_budget_exceeded: Number(settings?.notify_budget_exceeded ?? 1),
        notify_upcoming_bills: Number(settings?.notify_upcoming_bills ?? 1),
        notify_daily_limit: Number(settings?.notify_daily_limit ?? 1),
        notify_unusual_spend: Number(settings?.notify_unusual_spend ?? 1),
        notify_goal_progress: Number(settings?.notify_goal_progress ?? 1),
      },
      categories: categories.map((c) => ({
        id: String(c.id),
        name: String(c.name),
        type: c.type === 'income' ? 'income' : 'expense',
        icon: String(c.icon || 'tag'),
        color: String(c.color || '#059669'),
        is_default: Number(c.is_default || 0),
      })),
      paymentMethods: paymentMethods.map((p) => ({
        id: String(p.id),
        name: String(p.name),
        icon: String(p.icon || 'wallet'),
        is_default: Number(p.is_default || 0),
      })),
      transactions: transactions.map((t) => ({
        id: String(t.id),
        type: t.type === 'income' ? 'income' : 'expense',
        title: String(t.title),
        amount: paiseToRupees(Number(t.amount_paise)),
        tx_date: String(t.tx_date),
        tx_time: t.tx_time ? String(t.tx_time) : null,
        category_id: String(t.category_id),
        payment_method_id: String(t.payment_method_id),
        notes: String(t.notes || ''),
        receipt_id: t.receipt_id !== null && t.receipt_id !== undefined ? String(t.receipt_id) : null,
        is_refund: Number(t.is_refund || 0),
        created_at: String(t.created_at || ''),
      })),
      budgets: budgets.map((b) => ({
        id: String(b.id),
        period_type: String(b.period_type),
        category_id: b.category_id !== null && b.category_id !== undefined ? String(b.category_id) : null,
        amount: paiseToRupees(Number(b.amount_paise)),
        alert_threshold_pct: Number(b.alert_threshold_pct ?? 80),
      })),
      savingsGoals: savingsGoals.map((g) => ({
        id: String(g.id),
        name: String(g.name),
        target: paiseToRupees(Number(g.target_paise)),
        saved: paiseToRupees(Number(g.saved_paise)),
        target_date: g.target_date ? String(g.target_date) : null,
        description: String(g.description || ''),
        created_at: String(g.created_at || ''),
      })),
      savingsHistory: savingsHistory.map((h) => ({
        id: String(h.id),
        goal_id: String(h.goal_id),
        goal_name: String(h.goal_name || ''),
        type: h.type === 'withdrawal' ? 'withdrawal' : 'deposit',
        amount: paiseToRupees(Number(h.amount_paise)),
        tx_date: String(h.tx_date),
        notes: String(h.notes || ''),
        created_at: String(h.created_at || ''),
      })),
      recurringTransactions: recurringTransactions.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        type: r.type === 'income' ? 'income' : 'expense',
        amount: paiseToRupees(Number(r.amount_paise)),
        frequency: String(r.frequency),
        due_date: String(r.due_date),
        next_run_date: String(r.next_run_date),
        last_generated_date: r.last_generated_date ? String(r.last_generated_date) : null,
        status: r.status === 'paid' ? 'paid' : 'unpaid',
        category_id: String(r.category_id),
        payment_method_id: String(r.payment_method_id),
        reminder_days: Number(r.reminder_days ?? 3),
      })),
      challenges: challengeRows.map((ch) => ({
        id: String(ch.id),
        title: String(ch.title),
        description: String(ch.description || ''),
        category_id: ch.category_id !== null && ch.category_id !== undefined ? String(ch.category_id) : null,
        targetAmount: paiseToRupees(Number(ch.target_amount_paise)),
        start_date: String(ch.start_date),
        end_date: String(ch.end_date),
        status: String(ch.status || 'ongoing'),
        progress: progressByChal.get(Number(ch.id)) ?? [],
      })),
      assets: assets.map((a) => ({
        id: String(a.id),
        name: String(a.name),
        category: String(a.category),
        amount: paiseToRupees(Number(a.amount_paise)),
        notes: String(a.notes || ''),
      })),
      liabilities: liabilities.map((l) => ({
        id: String(l.id),
        name: String(l.name),
        category: String(l.category),
        amount: paiseToRupees(Number(l.amount_paise)),
        notes: String(l.notes || ''),
      })),
      notifications: notifications.map((n) => ({
        id: String(n.id),
        type: String(n.type),
        title: String(n.title),
        message: String(n.message),
        severity: String(n.severity || 'info'),
        is_read: Number(n.is_read || 0),
        created_at: String(n.created_at || ''),
      })),
      receipts: receipts.map((r) => ({
        id: String(r.id),
        file_name: String(r.file_name || 'transaction-photo.jpg'),
        mime_type: String(r.mime_type || 'image/jpeg'),
        image_data_url: String(r.image_data_url || ''),
      })),
      activeReceiptIds,
    },
  });
}

app.get('/api/workspace/snapshot', requireAuth, handleWorkspaceSnapshotRequest);
app.post('/api/workspace/snapshot', requireAuth, handleWorkspaceSnapshotRequest);

app.post('/api/workspace/restore', (req, res) => {
  const { snapshot, password, recoveryPin, vaultVerifierSecret, pinVerifierSecret } = req.body ?? {};
  if (!snapshot || typeof snapshot !== 'object' || !snapshot.user || typeof snapshot.user !== 'object') {
    res.status(400).json({ error: 'Invalid workspace snapshot.' });
    return;
  }

  const rawEmail = typeof snapshot.user.email === 'string' ? snapshot.user.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail === 'arjun.mehta@pennywise.app') {
    res.status(400).json({ error: 'Invalid account email for restore.' });
    return;
  }

  const rawUsername =
    typeof snapshot.user.username === 'string' && /^[a-z0-9._-]{3,30}$/.test(snapshot.user.username.trim().toLowerCase())
      ? snapshot.user.username.trim().toLowerCase()
      : null;

  // Never overwrite an account that already exists on the server
  const existingByEmail = db
    .prepare(
      `SELECT id, name, username, email, password_hash, opening_balance_paise, currency, date_format, theme, daily_limit_paise, avatar_data_url,
              CASE WHEN recovery_pin_hash IS NOT NULL THEN 1 ELSE 0 END AS has_pin
       FROM users WHERE email = ?`
    )
    .get(rawEmail) as (Record<string, unknown> & { id: number; password_hash: string }) | undefined;

  if (existingByEmail) {
    if (typeof password === 'string' && password && verifyPassword(password, existingByEmail.password_hash)) {
      const { token } = createSession(existingByEmail.id);
      setSessionCookie(res, token);
      const settings = db
        .prepare(`SELECT * FROM user_settings WHERE user_id = ?`)
        .get(existingByEmail.id) as Record<string, unknown> | undefined;
      const { password_hash: _ph, ...safeUser } = existingByEmail;
      res.json({
        token,
        user: formatServerUser(safeUser),
        notificationSettings: settings ?? {
          notify_budget_80: 1,
          notify_budget_exceeded: 1,
          notify_upcoming_bills: 1,
          notify_daily_limit: 1,
          notify_unusual_spend: 1,
          notify_goal_progress: 1,
        },
      });
      return;
    }
    res.status(409).json({ error: 'Account already exists on server. Please sign in.' });
    return;
  }

  const cleanUsername =
    rawUsername && !db.prepare(`SELECT id FROM users WHERE LOWER(username) = LOWER(?)`).get(rawUsername)
      ? rawUsername
      : null;

  const cleanName =
    typeof snapshot.user.name === 'string' && snapshot.user.name.trim().length >= 1
      ? snapshot.user.name.trim().slice(0, 80)
      : cleanUsername || rawEmail.split('@')[0];

  const hasDirectPassword = typeof password === 'string' && password.length >= 8;
  const passwordHash = hasDirectPassword
    ? hashPassword(password)
    : hashPassword(crypto.randomBytes(24).toString('hex'));
  const needsPasswordRebind = hasDirectPassword ? 0 : 1;
  const vaultVerifierHash =
    !hasDirectPassword && typeof vaultVerifierSecret === 'string' && vaultVerifierSecret.length >= 16
      ? crypto.createHash('sha256').update(vaultVerifierSecret).digest('hex')
      : null;

  const cleanPin = typeof recoveryPin === 'string' ? recoveryPin.trim() : '';
  const hasDirectPin = /^\d{4,6}$/.test(cleanPin);
  const recoveryPinHash = hasDirectPin ? hashPassword(cleanPin) : null;
  const needsPinRebind = hasDirectPin ? 0 : pinVerifierSecret ? 1 : 0;
  const pinVerifierHash =
    !hasDirectPin && typeof pinVerifierSecret === 'string' && pinVerifierSecret.length >= 16
      ? crypto.createHash('sha256').update(pinVerifierSecret).digest('hex')
      : null;

  const openingBalance = parseNonNegativeRupees(snapshot.user.openingBalance ?? 0) ?? 0;
  const dailyLimit = parseNonNegativeRupees(snapshot.user.dailyLimit ?? 1500) ?? 1500;
  const currency = ['INR', 'USD', 'EUR', 'GBP'].includes(String(snapshot.user.currency))
    ? String(snapshot.user.currency)
    : 'INR';
  const dateFormat = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].includes(String(snapshot.user.date_format))
    ? String(snapshot.user.date_format)
    : 'DD/MM/YYYY';
  const theme = snapshot.user.theme === 'dark' ? 'dark' : 'light';
  let restoredAvatarUrl: string | null = null;
  try {
    restoredAvatarUrl = parseValidAvatarUpload(snapshot.user.avatarUrl ?? null);
  } catch {
    restoredAvatarUrl = null;
  }

  const txIdMap: Record<string, number> = {};
  const newUserId = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO users (
          name, username, email, password_hash, recovery_pin_hash,
          vault_verifier_hash, pin_verifier_hash, needs_password_rebind, needs_pin_rebind,
          opening_balance_paise, currency, date_format, theme, daily_limit_paise, avatar_data_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        cleanName,
        cleanUsername,
        rawEmail,
        passwordHash,
        recoveryPinHash,
        vaultVerifierHash,
        pinVerifierHash,
        needsPasswordRebind,
        needsPinRebind,
        rupeesToPaise(openingBalance),
        currency,
        dateFormat,
        theme,
        rupeesToPaise(dailyLimit),
        restoredAvatarUrl
      );
    const uid = Number(info.lastInsertRowid);

    const ns = snapshot.notificationSettings ?? {};
    db.prepare(
      `INSERT INTO user_settings (
        user_id, notify_budget_80, notify_budget_exceeded, notify_upcoming_bills,
        notify_daily_limit, notify_unusual_spend, notify_goal_progress
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uid,
      ns.notify_budget_80 === 0 ? 0 : 1,
      ns.notify_budget_exceeded === 0 ? 0 : 1,
      ns.notify_upcoming_bills === 0 ? 0 : 1,
      ns.notify_daily_limit === 0 ? 0 : 1,
      ns.notify_unusual_spend === 0 ? 0 : 1,
      ns.notify_goal_progress === 0 ? 0 : 1
    );

    const catMap = new Map<string, number>();
    const snapCats = Array.isArray(snapshot.categories) ? snapshot.categories : [];
    const insertCat = db.prepare(
      `INSERT OR IGNORE INTO categories (user_id, name, type, icon, color, is_default) VALUES (?, ?, ?, ?, ?, ?)`
    );
    if (snapCats.length > 0) {
      for (const c of snapCats) {
        if (!c || typeof c !== 'object') continue;
        const cType = c.type === 'income' ? 'income' : 'expense';
        const cName = typeof c.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 60) : 'Other';
        const resInsert = insertCat.run(
          uid,
          cName,
          cType,
          typeof c.icon === 'string' && c.icon ? c.icon : 'tag',
          typeof c.color === 'string' && c.color ? c.color : '#059669',
          c.is_default ? 1 : 0
        );
        let mappedId = Number(resInsert.lastInsertRowid);
        if (!mappedId) {
          const existingCat = db
            .prepare(`SELECT id FROM categories WHERE user_id = ? AND name = ? AND type = ?`)
            .get(uid, cName, cType) as { id: number } | undefined;
          mappedId = existingCat?.id ?? 0;
        }
        if (mappedId && c.id !== undefined) {
          catMap.set(String(c.id), mappedId);
        }
      }
    }

    const pmMap = new Map<string, number>();
    const snapPms = Array.isArray(snapshot.paymentMethods) ? snapshot.paymentMethods : [];
    const insertPm = db.prepare(
      `INSERT OR IGNORE INTO payment_methods (user_id, name, icon, is_default) VALUES (?, ?, ?, ?)`
    );
    if (snapPms.length > 0) {
      for (const p of snapPms) {
        if (!p || typeof p !== 'object') continue;
        const pName = typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 60) : 'Cash';
        const resInsert = insertPm.run(
          uid,
          pName,
          typeof p.icon === 'string' && p.icon ? p.icon : 'wallet',
          p.is_default ? 1 : 0
        );
        let mappedId = Number(resInsert.lastInsertRowid);
        if (!mappedId) {
          const existingPm = db
            .prepare(`SELECT id FROM payment_methods WHERE user_id = ? AND name = ?`)
            .get(uid, pName) as { id: number } | undefined;
          mappedId = existingPm?.id ?? 0;
        }
        if (mappedId && p.id !== undefined) {
          pmMap.set(String(p.id), mappedId);
        }
      }
    }

    // Ensure defaults exist if categories or payment methods were missing
    if (catMap.size === 0 || pmMap.size === 0) {
      seedUserDefaults(uid);
    }

    const fallbackExpenseCat = (
      db.prepare(`SELECT id FROM categories WHERE user_id = ? AND type = 'expense' LIMIT 1`).get(uid) as
        | { id: number }
        | undefined
    )?.id;
    const fallbackIncomeCat = (
      db.prepare(`SELECT id FROM categories WHERE user_id = ? AND type = 'income' LIMIT 1`).get(uid) as
        | { id: number }
        | undefined
    )?.id;
    const fallbackPm = (
      db.prepare(`SELECT id FROM payment_methods WHERE user_id = ? LIMIT 1`).get(uid) as
        | { id: number }
        | undefined
    )?.id;

    const resolveCat = (oldId: unknown, txType: 'expense' | 'income'): number => {
      const mapped = oldId !== null && oldId !== undefined ? catMap.get(String(oldId)) : undefined;
      if (mapped) return mapped;
      return (txType === 'income' ? fallbackIncomeCat : fallbackExpenseCat) ?? fallbackExpenseCat ?? 1;
    };
    const resolvePm = (oldId: unknown): number => {
      const mapped = oldId !== null && oldId !== undefined ? pmMap.get(String(oldId)) : undefined;
      if (mapped) return mapped;
      return fallbackPm ?? 1;
    };

    const snapBudgets = Array.isArray(snapshot.budgets) ? snapshot.budgets : [];
    const insertBudget = db.prepare(
      `INSERT INTO budgets (user_id, period_type, category_id, amount_paise, alert_threshold_pct) VALUES (?, ?, ?, ?, ?)`
    );
    for (const b of snapBudgets) {
      if (!b || typeof b !== 'object') continue;
      if (!['monthly', 'weekly', 'daily', 'category'].includes(String(b.period_type))) continue;
      const amt = parseNonNegativeRupees(b.amount);
      if (amt === null) continue;
      const mappedCat = b.period_type === 'category' ? resolveCat(b.category_id, 'expense') : null;
      insertBudget.run(
        uid,
        b.period_type,
        mappedCat,
        rupeesToPaise(amt),
        Number(b.alert_threshold_pct ?? 80)
      );
    }
    const hasMonthly = db
      .prepare(`SELECT id FROM budgets WHERE user_id = ? AND period_type = 'monthly'`)
      .get(uid);
    if (!hasMonthly) {
      insertBudget.run(uid, 'monthly', null, rupeesToPaise(30000), 80);
    }

    const receiptMap = new Map<string, number>();
    const snapReceipts = Array.isArray(snapshot.receipts) ? snapshot.receipts : [];
    const insertReceipt = db.prepare(
      `INSERT INTO receipts (user_id, file_name, mime_type, image_data_url, status)
       VALUES (?, ?, ?, ?, 'reviewed')`
    );
    for (const r of snapReceipts) {
      if (!r || typeof r !== 'object' || typeof r.image_data_url !== 'string' || !r.image_data_url) continue;
      try {
        const valid = parseValidPhotoUpload(r.image_data_url, r.file_name);
        if (!valid) continue;
        const rInfo = insertReceipt.run(uid, valid.fileName, valid.mimeType, valid.dataUrl);
        if (r.id !== undefined) {
          receiptMap.set(String(r.id), Number(rInfo.lastInsertRowid));
        }
      } catch {
        // skip invalid snapshot receipt
      }
    }

    const snapTxs = Array.isArray(snapshot.transactions) ? snapshot.transactions : [];
    const insertTx = db.prepare(
      `INSERT INTO transactions (user_id, type, title, amount_paise, tx_date, tx_time, category_id, payment_method_id, notes, receipt_id, is_refund)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const t of snapTxs) {
      if (!t || typeof t !== 'object') continue;
      const txType = t.type === 'income' ? 'income' : 'expense';
      const title = typeof t.title === 'string' && t.title.trim() ? t.title.trim().slice(0, 160) : 'Transaction';
      const amt = parsePositiveRupees(t.amount);
      if (amt === null || !isValidIsoDate(t.tx_date)) continue;
      const mappedReceiptId =
        t.receipt_id !== null && t.receipt_id !== undefined ? (receiptMap.get(String(t.receipt_id)) ?? null) : null;
      const txInfo = insertTx.run(
        uid,
        txType,
        title,
        rupeesToPaise(amt),
        t.tx_date,
        typeof t.tx_time === 'string' && t.tx_time ? t.tx_time : null,
        resolveCat(t.category_id, txType),
        resolvePm(t.payment_method_id),
        typeof t.notes === 'string' ? t.notes : '',
        mappedReceiptId,
        t.is_refund ? 1 : 0
      );
      if (t.id !== undefined && t.id !== null) {
        txIdMap[String(t.id)] = Number(txInfo.lastInsertRowid);
      }
    }

    const goalMap = new Map<string, number>();
    const snapGoals = Array.isArray(snapshot.savingsGoals) ? snapshot.savingsGoals : [];
    const insertGoal = db.prepare(
      `INSERT INTO savings_goals (user_id, name, target_paise, saved_paise, target_date, description)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const g of snapGoals) {
      if (!g || typeof g !== 'object') continue;
      const gName = typeof g.name === 'string' && g.name.trim() ? g.name.trim().slice(0, 120) : 'Goal';
      const target = parsePositiveRupees(g.target);
      const saved = parseNonNegativeRupees(g.saved ?? 0);
      if (target === null || saved === null) continue;
      const infoGoal = insertGoal.run(
        uid,
        gName,
        rupeesToPaise(target),
        rupeesToPaise(saved),
        isValidIsoDate(g.target_date) ? g.target_date : null,
        typeof g.description === 'string' ? g.description : ''
      );
      if (g.id !== undefined) {
        goalMap.set(String(g.id), Number(infoGoal.lastInsertRowid));
      }
    }

    const snapHistory = Array.isArray(snapshot.savingsHistory) ? snapshot.savingsHistory : [];
    const insertSh = db.prepare(
      `INSERT INTO savings_history (user_id, goal_id, type, amount_paise, tx_date, notes) VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const h of snapHistory) {
      if (!h || typeof h !== 'object') continue;
      const mappedGoalId = h.goal_id !== undefined ? goalMap.get(String(h.goal_id)) : undefined;
      if (!mappedGoalId) continue;
      const amt = parsePositiveRupees(h.amount);
      if (amt === null || !isValidIsoDate(h.tx_date)) continue;
      insertSh.run(
        uid,
        mappedGoalId,
        h.type === 'withdrawal' ? 'withdrawal' : 'deposit',
        rupeesToPaise(amt),
        h.tx_date,
        typeof h.notes === 'string' ? h.notes : ''
      );
    }

    const snapRec = Array.isArray(snapshot.recurringTransactions) ? snapshot.recurringTransactions : [];
    const insertRec = db.prepare(
      `INSERT INTO recurring_transactions (user_id, title, type, amount_paise, frequency, due_date, next_run_date, last_generated_date, status, category_id, payment_method_id, reminder_days)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const r of snapRec) {
      if (!r || typeof r !== 'object') continue;
      const txType = r.type === 'income' ? 'income' : 'expense';
      const amt = parsePositiveRupees(r.amount);
      if (amt === null || !isValidIsoDate(r.due_date)) continue;
      if (!['daily', 'weekly', 'monthly', 'yearly'].includes(String(r.frequency))) continue;
      insertRec.run(
        uid,
        typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 160) : 'Bill',
        txType,
        rupeesToPaise(amt),
        r.frequency,
        r.due_date,
        isValidIsoDate(r.next_run_date) ? r.next_run_date : r.due_date,
        isValidIsoDate(r.last_generated_date) ? r.last_generated_date : null,
        r.status === 'paid' ? 'paid' : 'unpaid',
        resolveCat(r.category_id, txType),
        resolvePm(r.payment_method_id),
        Number(r.reminder_days ?? 3)
      );
    }

    const snapChals = Array.isArray(snapshot.challenges) ? snapshot.challenges : [];
    const insertChal = db.prepare(
      `INSERT INTO challenges (user_id, title, description, category_id, target_amount_paise, start_date, end_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertCp = db.prepare(
      `INSERT INTO challenge_progress (user_id, challenge_id, log_date, success, saved_paise, notes) VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const ch of snapChals) {
      if (!ch || typeof ch !== 'object') continue;
      if (!isValidIsoDate(ch.start_date) || !isValidIsoDate(ch.end_date)) continue;
      const target = parseNonNegativeRupees(ch.targetAmount ?? 0) ?? 0;
      const mappedCat = ch.category_id ? resolveCat(ch.category_id, 'expense') : null;
      const status = ['ongoing', 'completed', 'failed'].includes(String(ch.status)) ? String(ch.status) : 'ongoing';
      const cInfo = insertChal.run(
        uid,
        typeof ch.title === 'string' && ch.title.trim() ? ch.title.trim().slice(0, 120) : 'Challenge',
        typeof ch.description === 'string' ? ch.description : '',
        mappedCat,
        rupeesToPaise(target),
        ch.start_date,
        ch.end_date,
        status
      );
      const newCid = Number(cInfo.lastInsertRowid);
      if (Array.isArray(ch.progress)) {
        for (const p of ch.progress) {
          if (!p || typeof p !== 'object' || !isValidIsoDate(p.log_date)) continue;
          const saved = parseNonNegativeRupees(p.savedAmount ?? 0) ?? 0;
          insertCp.run(
            uid,
            newCid,
            p.log_date,
            p.success === 0 ? 0 : 1,
            rupeesToPaise(saved),
            typeof p.notes === 'string' ? p.notes : ''
          );
        }
      }
    }

    const snapAssets = Array.isArray(snapshot.assets) ? snapshot.assets : [];
    const insertAsset = db.prepare(
      `INSERT INTO assets (user_id, name, category, amount_paise, notes) VALUES (?, ?, ?, ?, ?)`
    );
    for (const a of snapAssets) {
      if (!a || typeof a !== 'object') continue;
      const val = parseNonNegativeRupees(a.amount);
      if (val === null) continue;
      const cat = ['Cash', 'Savings', 'Investments', 'Other'].includes(String(a.category))
        ? String(a.category)
        : 'Other';
      insertAsset.run(
        uid,
        typeof a.name === 'string' && a.name.trim() ? a.name.trim().slice(0, 120) : 'Asset',
        cat,
        rupeesToPaise(val),
        typeof a.notes === 'string' ? a.notes : ''
      );
    }

    const snapLiabs = Array.isArray(snapshot.liabilities) ? snapshot.liabilities : [];
    const insertLiab = db.prepare(
      `INSERT INTO liabilities (user_id, name, category, amount_paise, notes) VALUES (?, ?, ?, ?, ?)`
    );
    for (const l of snapLiabs) {
      if (!l || typeof l !== 'object') continue;
      const val = parseNonNegativeRupees(l.amount);
      if (val === null) continue;
      const cat = ['Loans', 'Credit Card Dues', 'Other Debts'].includes(String(l.category))
        ? String(l.category)
        : 'Other Debts';
      insertLiab.run(
        uid,
        typeof l.name === 'string' && l.name.trim() ? l.name.trim().slice(0, 120) : 'Liability',
        cat,
        rupeesToPaise(val),
        typeof l.notes === 'string' ? l.notes : ''
      );
    }

    const snapNotifs = Array.isArray(snapshot.notifications) ? snapshot.notifications : [];
    const insertNotif = db.prepare(
      `INSERT INTO notifications (user_id, type, title, message, severity, is_read) VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const n of snapNotifs.slice(0, 60)) {
      if (!n || typeof n !== 'object') continue;
      const sev = ['info', 'success', 'warning', 'danger'].includes(String(n.severity))
        ? String(n.severity)
        : 'info';
      insertNotif.run(
        uid,
        typeof n.type === 'string' ? n.type : 'info',
        typeof n.title === 'string' ? n.title : 'Notification',
        typeof n.message === 'string' ? n.message : '',
        sev,
        n.is_read ? 1 : 0
      );
    }

    return uid;
  })();

  const restoredUser = db
    .prepare(
      `SELECT id, name, username, email, opening_balance_paise, currency, date_format, theme, daily_limit_paise, avatar_data_url,
              CASE WHEN recovery_pin_hash IS NOT NULL OR needs_pin_rebind = 1 THEN 1 ELSE 0 END AS has_pin
       FROM users WHERE id = ?`
    )
    .get(newUserId) as Record<string, unknown>;
  const restoredSettings = db
    .prepare(`SELECT * FROM user_settings WHERE user_id = ?`)
    .get(newUserId) as Record<string, unknown>;

  checkpointDatabase();

  const { token } = createSession(newUserId);
  setSessionCookie(res, token);

  res.status(201).json({
    token,
    user: formatServerUser(restoredUser),
    notificationSettings: restoredSettings,
    txIdMap,
  });
});

app.post('/api/workspace/restore-receipts', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length === 0) {
    res.json({ restoredCount: 0 });
    return;
  }

  let restoredCount = 0;
  db.transaction(() => {
    const insertReceipt = db.prepare(
      `INSERT INTO receipts (user_id, file_name, mime_type, image_data_url, status)
       VALUES (?, ?, ?, ?, 'reviewed')`
    );
    const bindTx = db.prepare(
      `UPDATE transactions SET receipt_id = ? WHERE id = ? AND user_id = ?`
    );

    for (const item of items) {
      if (!item || typeof item !== 'object' || typeof item.image_data_url !== 'string') continue;
      try {
        const valid = parseValidPhotoUpload(item.image_data_url, item.file_name);
        if (!valid) continue;
        const rInfo = insertReceipt.run(userId, valid.fileName, valid.mimeType, valid.dataUrl);
        const newReceiptId = Number(rInfo.lastInsertRowid);
        const txIds = Array.isArray(item.txIds) ? item.txIds : [];
        for (const txId of txIds) {
          const numId = Number(txId);
          if (Number.isFinite(numId) && numId > 0) {
            bindTx.run(newReceiptId, numId, userId);
          }
        }
        restoredCount += 1;
      } catch {
        // skip malformed item
      }
    }
  })();

  checkpointDatabase();
  res.json({ restoredCount });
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
