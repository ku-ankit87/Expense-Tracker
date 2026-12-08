import { auth } from './firebase';
import {
  getActiveInsightsSnapshot,
  handleWorkspaceApiRequest,
  isDemoModeActive,
} from './firestoreStore';
import {
  findVaultAccount,
  getPersistedActiveEmail,
  getPersistedAuthMode,
  getPersistedToken,
  getVaultKnownReceiptIds,
  saveWorkspaceToVault,
  setPersistedActiveEmail,
  setPersistedAuthMode,
  setPersistedToken,
  type SavedAccountVault,
  type ServerWorkspaceSnapshot,
} from './localVault';
import type { NotificationSettings, UserProfile } from '../types';

export type AuthMode = 'server' | 'firebase' | 'demo' | null;

let inMemoryToken: string | null = getPersistedToken();
let currentAuthMode: AuthMode = getPersistedAuthMode();

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
  setPersistedToken(token);
}

export function setAuthMode(mode: AuthMode): void {
  currentAuthMode = mode;
  setPersistedAuthMode(mode);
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

const TAB_CLIENT_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;

let snapshotSyncInFlight: Promise<void> | null = null;
let snapshotSyncQueued = false;

async function serverFetch<T = unknown>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'PennyWise');
  headers.set('X-Client-Id', TAB_CLIENT_ID);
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

export async function syncServerWorkspaceSnapshot(credentials?: {
  password?: string;
  recoveryPin?: string;
}): Promise<void> {
  if (currentAuthMode !== 'server') return;
  if (snapshotSyncInFlight && !credentials) {
    snapshotSyncQueued = true;
    return snapshotSyncInFlight;
  }

  const runOnce = async () => {
    try {
      const activeEmail = getPersistedActiveEmail();
      const excludeReceiptIds = activeEmail ? await getVaultKnownReceiptIds(activeEmail) : [];
      const res = await serverFetch<{ snapshot: ServerWorkspaceSnapshot }>('/api/workspace/snapshot', {
        method: 'POST',
        body: JSON.stringify({ excludeReceiptIds }),
      });
      if (res?.snapshot?.user?.email) {
        await saveWorkspaceToVault(res.snapshot, credentials);
      }
    } catch {
      // Ignore transient sync failures; next successful mutation retries
    }
  };

  if (credentials) {
    return runOnce();
  }

  snapshotSyncInFlight = (async () => {
    do {
      snapshotSyncQueued = false;
      await runOnce();
    } while (snapshotSyncQueued && currentAuthMode === 'server');
  })().finally(() => {
    snapshotSyncInFlight = null;
  });

  return snapshotSyncInFlight;
}

export function subscribeServerSyncEvents(onRemoteSync: () => void): () => void {
  let disposed = false;
  let controller: AbortController | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let lastKnownVersion: number | null = null;
  let retryDelayMs = 2000;

  const notifyIfChanged = (version: number, originClientId?: string | null) => {
    if (!Number.isFinite(version)) return;
    if (lastKnownVersion === null) {
      lastKnownVersion = version;
      return;
    }
    if (version !== lastKnownVersion) {
      lastKnownVersion = version;
      if (originClientId && originClientId === TAB_CLIENT_ID) {
        return;
      }
      onRemoteSync();
    }
  };

  const connect = async () => {
    if (disposed || currentAuthMode !== 'server') return;
    controller = new AbortController();
    const headers = new Headers({
      Accept: 'text/event-stream',
      'X-Requested-With': 'PennyWise',
    });
    if (inMemoryToken) {
      headers.set('Authorization', `Bearer ${inMemoryToken}`);
    }

    try {
      const response = await fetch('/api/sync/events', {
        method: 'GET',
        credentials: 'include',
        headers,
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        throw new Error(`Sync stream unavailable (${response.status})`);
      }

      retryDelayMs = 2000;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!disposed) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          for (const line of frame.split('\n')) {
            if (line.startsWith('data:')) {
              try {
                const payload = JSON.parse(line.slice(5).trim()) as {
                  version?: number;
                  originClientId?: string | null;
                };
                if (typeof payload.version === 'number') {
                  notifyIfChanged(payload.version, payload.originClientId);
                }
              } catch {
                // ignore malformed frame
              }
            }
          }
        }
      }
    } catch {
      // Fall back to lightweight reconnect
    }

    if (!disposed && currentAuthMode === 'server') {
      reconnectTimer = setTimeout(() => {
        retryDelayMs = Math.min(20000, Math.round(retryDelayMs * 1.5));
        void connect();
      }, retryDelayMs);
    }
  };

  let checkingVersion = false;
  const checkVersionNow = async () => {
    if (disposed || currentAuthMode !== 'server' || checkingVersion) return;
    checkingVersion = true;
    try {
      const res = await serverFetch<{ version: number; originClientId?: string | null }>(
        '/api/sync/version'
      );
      notifyIfChanged(res.version, res.originClientId);
    } catch {
      // ignore offline check
    } finally {
      checkingVersion = false;
    }
  };

  const onVisibleOrFocus = () => {
    if (document.visibilityState === 'visible') {
      void checkVersionNow();
    }
  };

  const pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      void checkVersionNow();
    }
  }, 7000);

  window.addEventListener('focus', onVisibleOrFocus);
  window.addEventListener('online', onVisibleOrFocus);
  document.addEventListener('visibilitychange', onVisibleOrFocus);
  void checkVersionNow();
  void connect();

  return () => {
    disposed = true;
    clearInterval(pollTimer);
    window.removeEventListener('focus', onVisibleOrFocus);
    window.removeEventListener('online', onVisibleOrFocus);
    document.removeEventListener('visibilitychange', onVisibleOrFocus);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (controller) controller.abort();
  };
}

export async function restoreWorkspaceViaVault(options: {
  vaultAcc: SavedAccountVault;
  password?: string;
  recoveryPin?: string;
  vaultVerifierSecret?: string;
  pinVerifierSecret?: string;
}): Promise<{
  token: string;
  user: UserProfile;
  notificationSettings: NotificationSettings;
}> {
  const { vaultAcc, password, recoveryPin, vaultVerifierSecret, pinVerifierSecret } = options;
  const receipts = Array.isArray(vaultAcc.workspace.receipts) ? vaultAcc.workspace.receipts : [];
  const { receipts: _omitReceipts, ...baseSnapshot } = vaultAcc.workspace;

  const res = await serverFetch<{
    token: string;
    user: UserProfile;
    notificationSettings: NotificationSettings;
    txIdMap?: Record<string, string | number>;
  }>('/api/workspace/restore', {
    method: 'POST',
    body: JSON.stringify({
      snapshot: baseSnapshot,
      password,
      recoveryPin,
      vaultVerifierSecret,
      pinVerifierSecret,
    }),
  });

  setAuthToken(res.token || null);
  setAuthMode('server');
  setPersistedActiveEmail(res.user.email);

  if (receipts.length > 0 && res.token) {
    const txMap = res.txIdMap ?? {};
    const txByReceiptId = new Map<string, Array<string | number>>();
    for (const tx of vaultAcc.workspace.transactions || []) {
      if (tx.receipt_id !== null && tx.receipt_id !== undefined) {
        const mappedTxId = txMap[String(tx.id)];
        if (mappedTxId !== undefined) {
          const rKey = String(tx.receipt_id);
          if (!txByReceiptId.has(rKey)) txByReceiptId.set(rKey, []);
          txByReceiptId.get(rKey)!.push(mappedTxId);
        }
      }
    }

    const items = receipts
      .filter((r) => Boolean(r?.image_data_url))
      .map((r) => ({
        file_name: r.file_name,
        mime_type: r.mime_type,
        image_data_url: r.image_data_url,
        txIds: txByReceiptId.get(String(r.id)) ?? [],
      }));

    // Upload photos in small bounded chunks so large photo libraries never exceed body size limits
    const MAX_CHUNK_ITEMS = 6;
    const MAX_CHUNK_CHARS = 1_600_000;
    let chunk: typeof items = [];
    let chunkChars = 0;

    const flushChunk = async () => {
      if (chunk.length === 0) return;
      await serverFetch('/api/workspace/restore-receipts', {
        method: 'POST',
        body: JSON.stringify({ items: chunk }),
      }).catch(() => {});
      chunk = [];
      chunkChars = 0;
    };

    for (const item of items) {
      const len = item.image_data_url.length;
      if (chunk.length >= MAX_CHUNK_ITEMS || (chunk.length > 0 && chunkChars + len > MAX_CHUNK_CHARS)) {
        await flushChunk();
      }
      chunk.push(item);
      chunkChars += len;
    }
    await flushChunk();
  }

  await syncServerWorkspaceSnapshot(
    password || recoveryPin ? { password, recoveryPin } : undefined
  );

  return {
    token: res.token,
    user: res.user,
    notificationSettings: res.notificationSettings,
  };
}

export async function restoreServerSessionFromVault(): Promise<{
  user: UserProfile;
  notificationSettings: NotificationSettings;
} | null> {
  const email = getPersistedActiveEmail();
  if (!email) return null;

  const vaultAcc = await findVaultAccount(email);
  if (!vaultAcc?.workspace?.user?.email) return null;

  try {
    const res = await restoreWorkspaceViaVault({
      vaultAcc,
      vaultVerifierSecret: vaultAcc.passwordVerifier?.hash,
      pinVerifierSecret: vaultAcc.recoveryPinVerifier?.hash,
    });
    return {
      user: res.user,
      notificationSettings: res.notificationSettings,
    };
  } catch {
    return null;
  }
}

const SERVER_ONLY_AUTH_PATHS = new Set([
  '/api/auth/register',
  '/api/auth/login',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/logout',
  '/api/profile/change-password',
  '/api/profile/recovery-pin',
  '/api/workspace/restore',
  '/api/workspace/restore-receipts',
]);

const SKIP_SYNC_PATHS = new Set([
  '/api/receipts/scan',
  '/api/insights',
  '/api/account/delete',
  '/api/export/full',
  ...SERVER_ONLY_AUTH_PATHS,
]);

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const parsedUrl = new URL(url, 'http://localhost');
  const pathname = parsedUrl.pathname;
  const method = (options.method || 'GET').toUpperCase();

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
    const result = await serverFetch<T>(url, options);
    if (
      currentAuthMode === 'server' &&
      method !== 'GET' &&
      method !== 'HEAD' &&
      !SKIP_SYNC_PATHS.has(pathname)
    ) {
      void syncServerWorkspaceSnapshot();
    }
    return result;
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
