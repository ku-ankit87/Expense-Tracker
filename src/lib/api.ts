import { auth } from './firebase';
import {
  getActiveInsightsSnapshot,
  handleWorkspaceApiRequest,
  isDemoModeActive,
} from './firestoreStore';

export type AuthMode = 'server' | 'firebase' | 'demo' | null;

let inMemoryToken: string | null = null;
let currentAuthMode: AuthMode = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function setAuthMode(mode: AuthMode): void {
  currentAuthMode = mode;
}

export function getAuthMode(): AuthMode {
  return currentAuthMode;
}

const ID_KEYS = new Set([
  'id',
  'category_id',
  'payment_method_id',
  'goal_id',
  'user_id',
  'receipt_id',
  'recurring_id',
]);

function normalizeServerIds<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeServerIds(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (ID_KEYS.has(k) && typeof v === 'number') {
        out[k] = String(v);
      } else {
        out[k] = normalizeServerIds(v);
      }
    }
    return out as T;
  }
  return value;
}

async function serverFetch<T = unknown>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'PennyWise');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return normalizeServerIds(data as T);
}

const SERVER_ONLY_AUTH_PATHS = new Set([
  '/api/auth/register',
  '/api/auth/login',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/logout',
  '/api/profile/change-password',
  '/api/profile/recovery-pin',
]);

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const parsedUrl = new URL(url, 'http://localhost');
  const pathname = parsedUrl.pathname;

  if (pathname === '/api/receipts/scan' || SERVER_ONLY_AUTH_PATHS.has(pathname)) {
    return serverFetch<T>(url, options);
  }

  const useServerWorkspace =
    currentAuthMode === 'server' ||
    (currentAuthMode === null && !auth.currentUser && !isDemoModeActive());

  if (pathname === '/api/insights') {
    if (useServerWorkspace) {
      return serverFetch<T>('/api/insights', { method: 'GET' });
    }
    const snapshot = await getActiveInsightsSnapshot();
    return serverFetch<T>('/api/insights', {
      method: 'POST',
      body: JSON.stringify(snapshot),
    });
  }

  if (useServerWorkspace) {
    return serverFetch<T>(url, options);
  }

  return handleWorkspaceApiRequest<T>(url, options);
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

export function formatMoney(amount: number, currency: string = 'INR'): string {
  const sym = CURRENCY_SYMBOLS[currency] || '₹';
  const abs = Math.abs(amount);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const hasDecimals = Math.round(abs * 100) % 100 !== 0;
  const formatted = abs.toLocaleString(locale, {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-${sym}${formatted}` : `${sym}${formatted}`;
}

export function formatDisplayDate(isoDate: string, format: string = 'DD/MM/YYYY'): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  if (format === 'MM/DD/YYYY') return `${m}/${d}/${y}`;
  if (format === 'YYYY-MM-DD') return `${y}-${m}-${d}`;
  return `${d}/${m}/${y}`;
}
