import type { NotificationSettings, UserProfile } from '../types';
import type { WorkspaceState } from './financeEngine';

export type PersistedAuthMode = 'server' | 'firebase' | 'demo' | null;

export interface SaltedVerifier {
  salt: string;
  hash: string;
}

export interface VaultReceiptItem {
  id: string;
  file_name: string;
  mime_type: string;
  image_data_url: string;
}

export interface ServerWorkspaceSnapshot {
  user: UserProfile;
  notificationSettings: NotificationSettings;
  categories: Array<{
    id: string;
    name: string;
    type: 'expense' | 'income';
    icon: string;
    color: string;
    is_default: number;
  }>;
  paymentMethods: Array<{
    id: string;
    name: string;
    icon: string;
    is_default: number;
  }>;
  transactions: Array<{
    id: string;
    type: 'expense' | 'income';
    title: string;
    amount: number;
    tx_date: string;
    tx_time: string | null;
    category_id: string;
    payment_method_id: string;
    notes: string;
    receipt_id?: string | null;
    is_refund: number;
    created_at?: string;
  }>;
  budgets: Array<{
    id: string;
    period_type: 'monthly' | 'weekly' | 'daily' | 'category';
    category_id: string | null;
    amount: number;
    alert_threshold_pct: number;
  }>;
  savingsGoals: Array<{
    id: string;
    name: string;
    target: number;
    saved: number;
    target_date: string | null;
    description: string;
    created_at?: string;
  }>;
  savingsHistory: Array<{
    id: string;
    goal_id: string;
    goal_name: string;
    type: 'deposit' | 'withdrawal';
    amount: number;
    tx_date: string;
    notes: string;
    created_at?: string;
  }>;
  recurringTransactions: Array<{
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
  }>;
  challenges: Array<{
    id: string;
    title: string;
    description: string;
    category_id: string | null;
    targetAmount: number;
    start_date: string;
    end_date: string;
    status: 'ongoing' | 'completed' | 'failed';
    progress: Array<{
      log_date: string;
      success: number;
      savedAmount: number;
      notes: string;
    }>;
  }>;
  assets: Array<{
    id: string;
    name: string;
    category: string;
    amount: number;
    notes: string;
  }>;
  liabilities: Array<{
    id: string;
    name: string;
    category: string;
    amount: number;
    notes: string;
  }>;
  notifications: Array<{
    id: string;
    type: string;
    title: string;
    message: string;
    severity: 'info' | 'success' | 'warning' | 'danger';
    is_read: number;
    created_at: string;
  }>;
  receipts?: VaultReceiptItem[];
  activeReceiptIds?: string[];
}

export interface SavedAccountVault {
  email: string;
  username?: string;
  passwordVerifier?: SaltedVerifier;
  recoveryPinVerifier?: SaltedVerifier;
  workspace: ServerWorkspaceSnapshot;
  updatedAt: string;
}

interface VaultDatabase {
  activeEmail: string | null;
  accounts: Record<string, SavedAccountVault>;
}

const TOKEN_KEY = 'pw_auth_token_v1';
const MODE_KEY = 'pw_auth_mode_v1';
const ACTIVE_EMAIL_KEY = 'pw_active_email_v1';
const VAULT_KEY = 'pw_account_vault_v1';
const LEGACY_DEMO_STORAGE_KEY = 'pennywise_demo_workspace_v1';

const IDB_NAME = 'pennywise_persistent_vault';
const IDB_VERSION = 2;
const IDB_STORE = 'kv';
const IDB_RECEIPTS_STORE = 'receipts';
const IDB_VAULT_KEY = 'account_vault_v1';
const IDB_DEMO_KEY = 'demo_workspace_v1';

let persistentStorageRequested = false;

export async function requestPersistentBrowserStorage(): Promise<void> {
  if (persistentStorageRequested) return;
  persistentStorageRequested = true;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
      const already = await navigator.storage.persisted?.().catch(() => false);
      if (!already) {
        await navigator.storage.persist().catch(() => false);
      }
    }
  } catch {
    // Non-fatal in environments without StorageManager.persist
  }
}

function readLocalStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocalStorage(key: string, value: string | null): boolean {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
    return true;
  } catch {
    return false;
  }
}

function openVaultIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
        if (!db.objectStoreNames.contains(IDB_RECEIPTS_STORE)) {
          db.createObjectStore(IDB_RECEIPTS_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const idb = await openVaultIdb();
  if (!idb) return null;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(storeName: string, key: string, value: unknown): Promise<boolean> {
  const idb = await openVaultIdb();
  if (!idb) return false;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbPutManyReceipts(entries: Array<{ key: string; value: unknown }>): Promise<void> {
  if (entries.length === 0) return;
  const idb = await openVaultIdb();
  if (!idb) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(IDB_RECEIPTS_STORE, 'readwrite');
      const store = tx.objectStore(IDB_RECEIPTS_STORE);
      for (const entry of entries) {
        store.put(entry.value, entry.key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbGetAllWithPrefix<T>(prefix: string): Promise<Array<{ key: string; value: T }>> {
  const idb = await openVaultIdb();
  if (!idb) return [];
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_RECEIPTS_STORE, 'readonly');
      const store = tx.objectStore(IDB_RECEIPTS_STORE);
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
      const results: Array<{ key: string; value: T }> = [];
      const req = store.openCursor(range);
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          results.push({ key: String(cursor.key), value: cursor.value as T });
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      req.onerror = () => resolve(results);
    } catch {
      resolve([]);
    }
  });
}

async function idbDeleteKeys(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const idb = await openVaultIdb();
  if (!idb) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(IDB_RECEIPTS_STORE, 'readwrite');
      const store = tx.objectStore(IDB_RECEIPTS_STORE);
      for (const key of keys) {
        store.delete(key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function getPersistedToken(): string | null {
  return readLocalStorage(TOKEN_KEY);
}

export function setPersistedToken(token: string | null): void {
  writeLocalStorage(TOKEN_KEY, token);
}

export function getPersistedAuthMode(): PersistedAuthMode {
  const raw = readLocalStorage(MODE_KEY);
  if (raw === 'server' || raw === 'firebase' || raw === 'demo') return raw;
  return null;
}

export function setPersistedAuthMode(mode: PersistedAuthMode): void {
  writeLocalStorage(MODE_KEY, mode);
}

export function getPersistedActiveEmail(): string | null {
  const raw = readLocalStorage(ACTIVE_EMAIL_KEY);
  return raw ? raw.trim().toLowerCase() : null;
}

export function setPersistedActiveEmail(email: string | null): void {
  writeLocalStorage(ACTIVE_EMAIL_KEY, email ? email.trim().toLowerCase() : null);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateSaltHex(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return toHex(bytes);
}

async function deriveVerifierHash(secret: string, saltHex: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(secret),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: enc.encode(saltHex),
        iterations: 50000,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );
    return toHex(new Uint8Array(bits));
  }

  let acc = 2166136261;
  const input = `${saltHex}:${secret}`;
  for (let i = 0; i < input.length; i += 1) {
    acc ^= input.charCodeAt(i);
    acc = Math.imul(acc, 16777619);
  }
  return (acc >>> 0).toString(16).padStart(8, '0');
}

export async function createSaltedVerifier(secret: string): Promise<SaltedVerifier> {
  const salt = generateSaltHex();
  const hash = await deriveVerifierHash(secret, salt);
  return { salt, hash };
}

export async function verifySaltedVerifier(
  secret: string,
  verifier?: SaltedVerifier
): Promise<boolean> {
  if (!verifier || !verifier.salt || !verifier.hash) return false;
  const derived = await deriveVerifierHash(secret, verifier.salt);
  if (derived.length !== verifier.hash.length) return false;
  let diff = 0;
  for (let i = 0; i < derived.length; i += 1) {
    diff |= derived.charCodeAt(i) ^ verifier.hash.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    return toHex(new Uint8Array(digest));
  }
  return deriveVerifierHash(input, 'pw_sha256_fallback');
}

function readVaultSync(): VaultDatabase {
  try {
    const raw = readLocalStorage(VAULT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as VaultDatabase;
      if (parsed && typeof parsed.accounts === 'object' && parsed.accounts !== null) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupt JSON
  }
  return { activeEmail: getPersistedActiveEmail(), accounts: {} };
}

function pickFresherAccount(a: SavedAccountVault | undefined, b: SavedAccountVault | undefined): SavedAccountVault | undefined {
  if (!a) return b;
  if (!b) return a;
  const timeA = Date.parse(a.updatedAt || '') || 0;
  const timeB = Date.parse(b.updatedAt || '') || 0;
  if (timeB > timeA) return b;
  if (timeA > timeB) return a;
  const txA = a.workspace?.transactions?.length ?? 0;
  const txB = b.workspace?.transactions?.length ?? 0;
  return txB > txA ? b : a;
}

async function readVault(): Promise<VaultDatabase> {
  const lsVault = readVaultSync();
  const idbVault = await idbGet<VaultDatabase>(IDB_STORE, IDB_VAULT_KEY);

  const mergedAccounts: Record<string, SavedAccountVault> = {};
  const allEmails = new Set([
    ...Object.keys(lsVault.accounts || {}),
    ...Object.keys(idbVault?.accounts || {}),
  ]);

  for (const email of allEmails) {
    const chosen = pickFresherAccount(lsVault.accounts?.[email], idbVault?.accounts?.[email]);
    if (chosen) {
      mergedAccounts[email] = chosen;
    }
  }

  return {
    activeEmail: idbVault?.activeEmail ?? lsVault.activeEmail ?? getPersistedActiveEmail(),
    accounts: mergedAccounts,
  };
}

function stripLargeBlobsForLocalMirror(vault: VaultDatabase): VaultDatabase {
  const slimAccounts: Record<string, SavedAccountVault> = {};
  for (const [email, acc] of Object.entries(vault.accounts)) {
    const { receipts: _dropped, ...restWs } = acc.workspace;
    slimAccounts[email] = {
      ...acc,
      workspace: restWs,
    };
  }
  return {
    activeEmail: vault.activeEmail,
    accounts: slimAccounts,
  };
}

async function writeVault(vault: VaultDatabase): Promise<void> {
  const slim = stripLargeBlobsForLocalMirror(vault);
  // Write IndexedDB first (primary unlimited storage), and keep slim mirror in localStorage
  await idbSet(IDB_STORE, IDB_VAULT_KEY, slim);
  writeLocalStorage(VAULT_KEY, JSON.stringify(slim));
}

function serverReceiptKey(email: string, receiptId: string): string {
  return `srv::${email.trim().toLowerCase()}::${receiptId}`;
}

export async function getVaultKnownReceiptIds(email: string): Promise<string[]> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return [];
  const prefix = `srv::${cleanEmail}::`;
  const rows = await idbGetAllWithPrefix<VaultReceiptItem>(prefix);
  const ids = new Set<string>();
  for (const r of rows) {
    if (r.value?.id) ids.add(String(r.value.id));
  }
  // Also include any legacy embedded receipt IDs if present
  const vault = await readVault();
  const legacyReceipts = vault.accounts[cleanEmail]?.workspace?.receipts;
  if (Array.isArray(legacyReceipts)) {
    for (const r of legacyReceipts) {
      if (r?.id && r?.image_data_url) ids.add(String(r.id));
    }
  }
  return Array.from(ids);
}

export async function hydrateVaultAccountWithReceipts(
  account: SavedAccountVault
): Promise<SavedAccountVault> {
  const cleanEmail = account.email.trim().toLowerCase();
  const prefix = `srv::${cleanEmail}::`;
  const rows = await idbGetAllWithPrefix<VaultReceiptItem>(prefix);

  const receiptMap = new Map<string, VaultReceiptItem>();
  if (Array.isArray(account.workspace.receipts)) {
    for (const r of account.workspace.receipts) {
      if (r?.id && r?.image_data_url) {
        receiptMap.set(String(r.id), r);
      }
    }
  }
  for (const row of rows) {
    if (row.value?.id && row.value?.image_data_url) {
      receiptMap.set(String(row.value.id), row.value);
    }
  }

  return {
    ...account,
    workspace: {
      ...account.workspace,
      receipts: Array.from(receiptMap.values()),
    },
  };
}

export async function saveWorkspaceToVault(
  snapshot: ServerWorkspaceSnapshot,
  credentials?: {
    password?: string;
    recoveryPin?: string;
  }
): Promise<void> {
  const email = snapshot.user.email.trim().toLowerCase();
  if (!email) return;

  const vault = await readVault();
  const existing = vault.accounts[email];

  let passwordVerifier = existing?.passwordVerifier;
  if (credentials?.password) {
    passwordVerifier = await createSaltedVerifier(credentials.password);
  }

  let recoveryPinVerifier = existing?.recoveryPinVerifier;
  if (credentials?.recoveryPin) {
    recoveryPinVerifier = await createSaltedVerifier(credentials.recoveryPin);
  }

  // Persist any newly fetched/embedded receipts directly in IndexedDB receipts store
  const incomingReceipts = Array.isArray(snapshot.receipts) ? snapshot.receipts : [];
  if (incomingReceipts.length > 0) {
    await idbPutManyReceipts(
      incomingReceipts
        .filter((r) => r?.id && r?.image_data_url)
        .map((r) => ({
          key: serverReceiptKey(email, String(r.id)),
          value: {
            id: String(r.id),
            file_name: r.file_name || 'transaction-photo.jpg',
            mime_type: r.mime_type || 'image/jpeg',
            image_data_url: r.image_data_url,
          },
        }))
    );
  }

  // Migrate any legacy embedded receipts from an earlier version into IDB store too
  if (Array.isArray(existing?.workspace?.receipts) && existing.workspace.receipts.length > 0) {
    await idbPutManyReceipts(
      existing.workspace.receipts
        .filter((r) => r?.id && r?.image_data_url)
        .map((r) => ({
          key: serverReceiptKey(email, String(r.id)),
          value: r,
        }))
    );
  }

  // Prune receipts that are no longer referenced by any transaction if server sent activeReceiptIds
  if (Array.isArray(snapshot.activeReceiptIds)) {
    const activeSet = new Set(snapshot.activeReceiptIds.map((id) => String(id)));
    const prefix = `srv::${email}::`;
    const stored = await idbGetAllWithPrefix<VaultReceiptItem>(prefix);
    const toDelete = stored
      .filter((entry) => !activeSet.has(String(entry.value?.id)))
      .map((entry) => entry.key);
    if (toDelete.length > 0) {
      await idbDeleteKeys(toDelete);
    }
  }

  const username = snapshot.user.username?.trim().toLowerCase() || existing?.username;
  const { receipts: _omitReceipts, ...slimSnapshot } = snapshot;

  vault.activeEmail = email;
  vault.accounts[email] = {
    email,
    username,
    passwordVerifier,
    recoveryPinVerifier,
    workspace: slimSnapshot,
    updatedAt: new Date().toISOString(),
  };

  setPersistedActiveEmail(email);
  await writeVault(vault);
}

export async function updateVaultCredentials(
  identifier: string,
  updates: { password?: string; recoveryPin?: string }
): Promise<void> {
  const record = await findVaultAccount(identifier);
  if (!record) return;
  const vault = await readVault();
  const entry = vault.accounts[record.email];
  if (!entry) return;

  if (updates.password) {
    entry.passwordVerifier = await createSaltedVerifier(updates.password);
  }
  if (updates.recoveryPin) {
    entry.recoveryPinVerifier = await createSaltedVerifier(updates.recoveryPin);
  }
  entry.updatedAt = new Date().toISOString();
  await writeVault(vault);
}

export async function findVaultAccount(identifier: string): Promise<SavedAccountVault | null> {
  const clean = identifier.trim().toLowerCase();
  if (!clean) return null;
  const vault = await readVault();
  let match: SavedAccountVault | null = null;
  if (vault.accounts[clean]) {
    match = vault.accounts[clean];
  } else {
    for (const acc of Object.values(vault.accounts)) {
      if (acc.email === clean || (acc.username && acc.username.toLowerCase() === clean)) {
        match = acc;
        break;
      }
    }
  }
  if (!match) return null;
  return hydrateVaultAccountWithReceipts(match);
}

export async function removeVaultAccount(emailOrIdentifier: string): Promise<void> {
  const clean = emailOrIdentifier.trim().toLowerCase();
  const vault = await readVault();
  const emailsToClean = new Set<string>();
  for (const [key, acc] of Object.entries(vault.accounts)) {
    if (
      key === clean ||
      acc.email === clean ||
      (acc.username && acc.username.toLowerCase() === clean)
    ) {
      emailsToClean.add(acc.email.trim().toLowerCase());
      delete vault.accounts[key];
    }
  }
  if (vault.activeEmail === clean) {
    vault.activeEmail = null;
  }
  await writeVault(vault);

  for (const email of emailsToClean) {
    const rows = await idbGetAllWithPrefix<VaultReceiptItem>(`srv::${email}::`);
    await idbDeleteKeys(rows.map((r) => r.key));
  }
}

// ---------------- DEMO WORKSPACE DURABLE IDB STORAGE ----------------

interface DemoPhotoEntry {
  id: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
}

function demoPhotoKey(photoId: string): string {
  return `demo::${photoId}`;
}

export async function loadDemoWorkspaceFromIdb(): Promise<WorkspaceState | null> {
  const idbState = await idbGet<WorkspaceState>(IDB_STORE, IDB_DEMO_KEY);
  let lsState: WorkspaceState | null = null;
  try {
    const raw = readLocalStorage(LEGACY_DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as WorkspaceState;
      if (parsed && parsed.user && Array.isArray(parsed.transactions)) {
        lsState = parsed;
      }
    }
  } catch {
    lsState = null;
  }

  let base: WorkspaceState | null = null;
  if (idbState && lsState) {
    base = (lsState.transactions?.length ?? 0) > (idbState.transactions?.length ?? 0)
      ? lsState
      : idbState;
  } else {
    base = idbState ?? lsState;
  }

  if (!base) return null;

  const photoMap: NonNullable<WorkspaceState['transactionPhotos']> = {
    ...(lsState?.transactionPhotos ?? {}),
    ...(idbState?.transactionPhotos ?? {}),
    ...(base.transactionPhotos ?? {}),
  };

  const idbPhotos = await idbGetAllWithPrefix<DemoPhotoEntry>('demo::');
  for (const row of idbPhotos) {
    if (row.value?.id && row.value?.dataUrl) {
      photoMap[row.value.id] = {
        fileName: row.value.fileName,
        mimeType: row.value.mimeType,
        dataUrl: row.value.dataUrl,
      };
    }
  }

  return {
    ...base,
    transactionPhotos: photoMap,
  };
}

export async function saveDemoWorkspaceToIdb(state: WorkspaceState): Promise<void> {
  const photos = state.transactionPhotos ?? {};
  const entries = Object.entries(photos)
    .filter(([, p]) => Boolean(p?.dataUrl))
    .map(([id, p]) => ({
      key: demoPhotoKey(id),
      value: {
        id,
        fileName: p.fileName || 'transaction-photo.jpg',
        mimeType: p.mimeType || 'image/jpeg',
        dataUrl: p.dataUrl,
      } satisfies DemoPhotoEntry,
    }));

  if (entries.length > 0) {
    await idbPutManyReceipts(entries);
  }

  // Prune removed demo photos
  const activePhotoIds = new Set(Object.keys(photos));
  const stored = await idbGetAllWithPrefix<DemoPhotoEntry>('demo::');
  const staleKeys = stored
    .filter((row) => !activePhotoIds.has(String(row.value?.id)))
    .map((row) => row.key);
  if (staleKeys.length > 0) {
    await idbDeleteKeys(staleKeys);
  }

  const { transactionPhotos: _omitPhotos, ...slimState } = state;
  await idbSet(IDB_STORE, IDB_DEMO_KEY, slimState);
  // Keep lightweight non-photo mirror in localStorage so synchronous fallbacks always see latest metadata
  writeLocalStorage(LEGACY_DEMO_STORAGE_KEY, JSON.stringify(slimState));
}

export async function deleteDemoWorkspaceFromIdb(): Promise<void> {
  const idb = await openVaultIdb();
  if (idb) {
    await new Promise<void>((resolve) => {
      try {
        const tx = idb.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(IDB_DEMO_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  const stored = await idbGetAllWithPrefix<DemoPhotoEntry>('demo::');
  await idbDeleteKeys(stored.map((r) => r.key));
  writeLocalStorage(LEGACY_DEMO_STORAGE_KEY, null);
}
