import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db';

const SESSION_DAYS = 30;

export interface AuthUser {
  id: number;
  name: string;
  username: string | null;
  email: string;
  opening_balance_paise: number;
  currency: string;
  date_format: string;
  theme: 'light' | 'dark';
  daily_limit_paise: number;
  avatar_data_url: string | null;
  has_recovery_pin: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  authTokenHash?: string;
}

const attemptBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkAuthRateLimit(key: string, maxAttempts = 8, windowMs = 15 * 60 * 1000): boolean {
  const now = Date.now();
  const entry = attemptBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    return true;
  }
  return entry.count < maxAttempts;
}

export function recordAuthFailure(key: string, windowMs = 15 * 60 * 1000): void {
  const now = Date.now();
  const entry = attemptBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    attemptBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  entry.count += 1;
}

export function clearAuthFailures(key: string): void {
  attemptBuckets.delete(key);
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createSession(userId: number): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const expiresAt = expires.toISOString();

  db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`).run(
    tokenHash,
    userId,
    expiresAt
  );
  return { token, expiresAt };
}

export function revokeSession(tokenHash: string): void {
  db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
}

export function revokeAllUserSessions(userId: number): void {
  db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(userId);
}

export function createPasswordResetToken(userId: number): string {
  const rawToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO password_resets (user_id, token_hash, expires_at, used) VALUES (?, ?, ?, 0)`
  ).run(userId, tokenHash, expiresAt);
  return rawToken;
}

export function consumePasswordResetToken(rawToken: string): number | null {
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT id, user_id, expires_at, used FROM password_resets WHERE token_hash = ?`
    )
    .get(tokenHash) as { id: number; user_id: number; expires_at: string; used: number } | undefined;

  if (!row || row.used === 1) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;

  db.prepare(`UPDATE password_resets SET used = 1 WHERE id = ?`).run(row.id);
  return row.user_id;
}

function parseCookies(header?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

export function setSessionCookie(res: Response, token: string): void {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  res.setHeader(
    'Set-Cookie',
    `pw_session=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `pw_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let rawToken: string | undefined;
  let usedCookie = false;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.pw_session) {
      rawToken = cookies.pw_session;
      usedCookie = true;
    }
  }

  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  // CSRF check when cookie auth is used on state-changing requests
  if (usedCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const csrfHeader = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    let originOk = false;
    if (origin && host) {
      try {
        originOk = new URL(origin).host === host;
      } catch {
        originOk = false;
      }
    }
    if (csrfHeader !== 'PennyWise' && !originOk) {
      res.status(403).json({ error: 'CSRF validation failed' });
      return;
    }
  }

  const tokenHash = hashToken(rawToken);
  const session = db
    .prepare(
      `SELECT s.user_id, s.expires_at, u.id, u.name, u.username, u.email, u.opening_balance_paise, u.currency, u.date_format, u.theme, u.daily_limit_paise, u.avatar_data_url,
              CASE WHEN u.recovery_pin_hash IS NOT NULL THEN 1 ELSE 0 END AS has_pin
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | (Omit<AuthUser, 'has_recovery_pin'> & {
        user_id: number;
        expires_at: string;
        has_pin: number;
      })
    | undefined;

  if (!session || new Date(session.expires_at).getTime() < Date.now()) {
    if (session) {
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    }
    res.status(401).json({ error: 'Session expired or invalid' });
    return;
  }

  req.user = {
    id: session.id,
    name: session.name,
    username: session.username ?? null,
    email: session.email,
    opening_balance_paise: session.opening_balance_paise,
    currency: session.currency,
    date_format: session.date_format,
    theme: session.theme,
    daily_limit_paise: session.daily_limit_paise,
    avatar_data_url: session.avatar_data_url ?? null,
    has_recovery_pin: Boolean(session.has_pin),
  };
  req.authTokenHash = tokenHash;
  next();
}
