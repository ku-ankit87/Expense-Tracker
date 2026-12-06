import { getActiveInsightsSnapshot, handleWorkspaceApiRequest } from './firestoreStore';

export function setAuthToken(_token: string | null): void {
  // Auth state is managed by Firebase Auth and persistent Demo workspace storage.
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const parsedUrl = new URL(url, 'http://localhost');

  if (parsedUrl.pathname === '/api/receipts/scan') {
    const headers = new Headers(options.headers);
    headers.set('X-Requested-With', 'PennyWise');
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data as T;
  }

  if (parsedUrl.pathname === '/api/insights') {
    const snapshot = await getActiveInsightsSnapshot();
    const res = await fetch('/api/insights', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'PennyWise',
      },
      body: JSON.stringify(snapshot),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data as T;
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
