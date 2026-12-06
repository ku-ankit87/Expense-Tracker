import { reauthenticateWithPopup, signOut, type User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import {
  advanceRecurringDate,
  computeAnalyticsData,
  computeBudgetsWithUsage,
  computeCalendarDays,
  computeChallengesData,
  computeDashboardData,
  computeFilteredTransactions,
  computeInsightsSnapshot,
  computeNetWorthData,
  computeRecurringData,
  computeSavingsData,
  createDemoSeedState,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_PAYMENT_METHODS,
  resolveDateRange,
  toIsoDate,
  type InsightsSnapshot,
  type WorkspaceState,
} from './financeEngine';
import type { UserProfile } from '../types';

const DEMO_ACTIVE_KEY = 'pennywise_demo_active';
const DEMO_STORAGE_KEY = 'pennywise_demo_workspace_v1';

let cachedUid: string | null = null;
let cachedWorkspace: WorkspaceState | null = null;
let loadPromise: Promise<WorkspaceState> | null = null;

export function clearStoreCache(): void {
  cachedUid = null;
  cachedWorkspace = null;
  loadPromise = null;
}

export function isDemoModeActive(): boolean {
  try {
    return window.localStorage.getItem(DEMO_ACTIVE_KEY) === '1';
  } catch {
    return false;
  }
}

export function activateDemoMode(): UserProfile {
  window.localStorage.setItem(DEMO_ACTIVE_KEY, '1');
  const state = loadDemoState();
  return state.user;
}

export function deactivateDemoMode(): void {
  try {
    window.localStorage.removeItem(DEMO_ACTIVE_KEY);
  } catch {
    // ignore
  }
}

function loadDemoState(): WorkspaceState {
  try {
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as WorkspaceState;
      if (parsed && parsed.user && Array.isArray(parsed.transactions)) {
        return parsed;
      }
    }
  } catch {
    // fallback to fresh seed
  }
  const seeded = createDemoSeedState();
  saveDemoState(seeded);
  return seeded;
}

function saveDemoState(state: WorkspaceState): void {
  try {
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

function makeDocId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function toIsoTimestamp(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

function parsePositiveNum(val: unknown): number | null {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0 || n > 100000000) return null;
  return Math.round(n * 100) / 100;
}

function parseNonNegNum(val: unknown): number | null {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 100000000) return null;
  return Math.round(n * 100) / 100;
}

function isIsoDateStr(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

async function fetchSubcollection(uid: string, subName: string) {
  const path = `users/${uid}/${subName}`;
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, subName), limit(500)));
    return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  } catch (err) {
    return handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function ensureFirebaseUserWorkspace(
  firebaseUser: FirebaseUser,
  forceReload = false
): Promise<WorkspaceState> {
  const uid = firebaseUser.uid;
  if (!forceReload && cachedUid === uid && cachedWorkspace) {
    return cachedWorkspace;
  }
  if (!forceReload && loadPromise && cachedUid === uid) {
    return loadPromise;
  }

  cachedUid = uid;
  loadPromise = (async () => {
    const userPath = `users/${uid}`;
    const userRef = doc(db, 'users', uid);

    let userSnap;
    try {
      userSnap = await getDoc(userRef);
    } catch (err) {
      return handleFirestoreError(err, OperationType.GET, userPath);
    }

    let userData: Record<string, unknown>;
    if (!userSnap.exists()) {
      const displayName = (
        firebaseUser.displayName ||
        firebaseUser.email?.split('@')[0] ||
        'PennyWise User'
      )
        .trim()
        .slice(0, 100);
      const email = (firebaseUser.email || `${uid}@pennywise.app`).trim().slice(0, 160);

      const newProfile = {
        uid,
        name: displayName.length >= 1 ? displayName : 'PennyWise User',
        email: email.length >= 3 ? email : `${uid}@pennywise.app`,
        openingBalance: 0,
        currency: 'INR',
        dateFormat: 'DD/MM/YYYY',
        theme: 'light',
        dailyLimit: 1500,
        notifyBudget80: true,
        notifyBudgetExceeded: true,
        notifyUpcomingBills: true,
        notifyDailyLimit: true,
        notifyUnusualSpend: true,
        notifyGoalProgress: true,
        seededDefaults: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(userRef, newProfile);
      } catch (err) {
        return handleFirestoreError(err, OperationType.CREATE, userPath);
      }
      userData = { ...newProfile };
    } else {
      userData = userSnap.data();
    }

    if (!userData.seededDefaults) {
      try {
        const batch = writeBatch(db);
        for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
          batch.set(doc(db, 'users', uid, 'categories', cat.id), {
            userId: uid,
            name: cat.name,
            type: 'expense',
            icon: cat.icon,
            color: cat.color,
            isDefault: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        for (const cat of DEFAULT_INCOME_CATEGORIES) {
          batch.set(doc(db, 'users', uid, 'categories', cat.id), {
            userId: uid,
            name: cat.name,
            type: 'income',
            icon: cat.icon,
            color: cat.color,
            isDefault: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        for (const pm of DEFAULT_PAYMENT_METHODS) {
          batch.set(doc(db, 'users', uid, 'paymentMethods', pm.id), {
            userId: uid,
            name: pm.name,
            icon: pm.icon,
            isDefault: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        batch.set(doc(db, 'users', uid, 'budgets', 'budget_monthly'), {
          userId: uid,
          periodType: 'monthly',
          categoryId: null,
          amount: 30000,
          alertThresholdPct: 80,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();

        await updateDoc(userRef, {
          seededDefaults: true,
          updatedAt: serverTimestamp(),
        });
        userData.seededDefaults = true;
      } catch (err) {
        return handleFirestoreError(err, OperationType.WRITE, `users/${uid}/seed`);
      }
    }

    const [
      catDocs,
      pmDocs,
      txDocs,
      budgetDocs,
      goalDocs,
      historyDocs,
      recDocs,
      chalDocs,
      assetDocs,
      liabDocs,
      notifDocs,
    ] = await Promise.all([
      fetchSubcollection(uid, 'categories'),
      fetchSubcollection(uid, 'paymentMethods'),
      fetchSubcollection(uid, 'transactions'),
      fetchSubcollection(uid, 'budgets'),
      fetchSubcollection(uid, 'savingsGoals'),
      fetchSubcollection(uid, 'savingsHistory'),
      fetchSubcollection(uid, 'recurringTransactions'),
      fetchSubcollection(uid, 'challenges'),
      fetchSubcollection(uid, 'assets'),
      fetchSubcollection(uid, 'liabilities'),
      fetchSubcollection(uid, 'notifications'),
    ]);

    const state: WorkspaceState = {
      user: {
        id: uid,
        name: String(userData.name || 'PennyWise User'),
        username: typeof userData.username === 'string' && userData.username ? userData.username : undefined,
        email: String(userData.email || firebaseUser.email || ''),
        openingBalance: Number(userData.openingBalance || 0),
        currency: (['INR', 'USD', 'EUR', 'GBP'].includes(String(userData.currency))
          ? String(userData.currency)
          : 'INR') as UserProfile['currency'],
        date_format: String(userData.dateFormat || 'DD/MM/YYYY'),
        theme: userData.theme === 'dark' ? 'dark' : 'light',
        dailyLimit: Number(userData.dailyLimit ?? 1500),
      },
      notificationSettings: {
        notify_budget_80: userData.notifyBudget80 === false ? 0 : 1,
        notify_budget_exceeded: userData.notifyBudgetExceeded === false ? 0 : 1,
        notify_upcoming_bills: userData.notifyUpcomingBills === false ? 0 : 1,
        notify_daily_limit: userData.notifyDailyLimit === false ? 0 : 1,
        notify_unusual_spend: userData.notifyUnusualSpend === false ? 0 : 1,
        notify_goal_progress: userData.notifyGoalProgress === false ? 0 : 1,
      },
      categories: catDocs.map((d) => ({
        id: d.id,
        name: String(d.data.name || ''),
        type: d.data.type === 'income' ? 'income' : 'expense',
        icon: String(d.data.icon || 'tag'),
        color: String(d.data.color || '#059669'),
        is_default: d.data.isDefault ? 1 : 0,
      })),
      paymentMethods: pmDocs.map((d) => ({
        id: d.id,
        name: String(d.data.name || ''),
        icon: String(d.data.icon || 'wallet'),
        is_default: d.data.isDefault ? 1 : 0,
      })),
      transactions: txDocs.map((d) => ({
        id: d.id,
        type: d.data.type === 'income' ? 'income' : 'expense',
        title: String(d.data.title || ''),
        amount: Number(d.data.amount || 0),
        tx_date: String(d.data.txDate || toIsoDate(new Date())),
        tx_time: d.data.txTime ? String(d.data.txTime) : null,
        category_id: String(d.data.categoryId || ''),
        payment_method_id: String(d.data.paymentMethodId || ''),
        notes: String(d.data.notes || ''),
        is_refund: d.data.isRefund ? 1 : 0,
        created_at: toIsoTimestamp(d.data.createdAt),
      })),
      budgets: budgetDocs.map((d) => ({
        id: d.id,
        period_type: (['monthly', 'weekly', 'daily', 'category'].includes(String(d.data.periodType))
          ? String(d.data.periodType)
          : 'category') as WorkspaceState['budgets'][number]['period_type'],
        category_id: d.data.categoryId ? String(d.data.categoryId) : null,
        amount: Number(d.data.amount || 0),
        alert_threshold_pct: Number(d.data.alertThresholdPct ?? 80),
      })),
      savingsGoals: goalDocs.map((d) => ({
        id: d.id,
        name: String(d.data.name || ''),
        target: Number(d.data.target || 0),
        saved: Number(d.data.saved || 0),
        target_date: d.data.targetDate ? String(d.data.targetDate) : null,
        description: String(d.data.description || ''),
        created_at: toIsoTimestamp(d.data.createdAt),
      })),
      savingsHistory: historyDocs.map((d) => ({
        id: d.id,
        goal_id: String(d.data.goalId || ''),
        goal_name: String(d.data.goalName || ''),
        type: d.data.type === 'withdrawal' ? 'withdrawal' : 'deposit',
        amount: Number(d.data.amount || 0),
        tx_date: String(d.data.txDate || toIsoDate(new Date())),
        notes: String(d.data.notes || ''),
        created_at: toIsoTimestamp(d.data.createdAt),
      })),
      recurringTransactions: recDocs.map((d) => ({
        id: d.id,
        title: String(d.data.title || ''),
        type: d.data.type === 'income' ? 'income' : 'expense',
        amount: Number(d.data.amount || 0),
        frequency: (['daily', 'weekly', 'monthly', 'yearly'].includes(String(d.data.frequency))
          ? String(d.data.frequency)
          : 'monthly') as WorkspaceState['recurringTransactions'][number]['frequency'],
        due_date: String(d.data.dueDate || toIsoDate(new Date())),
        next_run_date: String(d.data.nextRunDate || toIsoDate(new Date())),
        last_generated_date: d.data.lastGeneratedDate ? String(d.data.lastGeneratedDate) : null,
        status: d.data.status === 'paid' ? 'paid' : 'unpaid',
        category_id: String(d.data.categoryId || ''),
        payment_method_id: String(d.data.paymentMethodId || ''),
        reminder_days: Number(d.data.reminderDays ?? 3),
      })),
      challenges: chalDocs.map((d) => ({
        id: d.id,
        title: String(d.data.title || ''),
        description: String(d.data.description || ''),
        category_id: d.data.categoryId ? String(d.data.categoryId) : null,
        targetAmount: Number(d.data.targetAmount || 0),
        loggedSaved: Number(d.data.loggedSaved || 0),
        success_days: Number(d.data.successDays || 0),
        start_date: String(d.data.startDate || toIsoDate(new Date())),
        end_date: String(d.data.endDate || toIsoDate(new Date())),
        status: (['ongoing', 'completed', 'failed'].includes(String(d.data.status))
          ? String(d.data.status)
          : 'ongoing') as WorkspaceState['challenges'][number]['status'],
      })),
      assets: assetDocs.map((d) => ({
        id: d.id,
        name: String(d.data.name || ''),
        category: String(d.data.category || 'Other'),
        amount: Number(d.data.amount || 0),
        notes: String(d.data.notes || ''),
      })),
      liabilities: liabDocs.map((d) => ({
        id: d.id,
        name: String(d.data.name || ''),
        category: String(d.data.category || 'Other Debts'),
        amount: Number(d.data.amount || 0),
        notes: String(d.data.notes || ''),
      })),
      notifications: notifDocs
        .map((d) => ({
          id: d.id,
          type: String(d.data.type || 'info'),
          title: String(d.data.title || ''),
          message: String(d.data.message || ''),
          severity: (['info', 'success', 'warning', 'danger'].includes(String(d.data.severity))
            ? String(d.data.severity)
            : 'info') as WorkspaceState['notifications'][number]['severity'],
          is_read: d.data.isRead ? 1 : 0,
          created_at: toIsoTimestamp(d.data.createdAt),
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 60),
    };

    cachedWorkspace = state;
    return state;
  })();

  try {
    return await loadPromise;
  } finally {
    loadPromise = null;
  }
}

async function createAlertNotification(
  state: WorkspaceState,
  uid: string | null,
  notif: { type: string; title: string; message: string; severity: 'info' | 'success' | 'warning' | 'danger' }
) {
  const todayIso = toIsoDate(new Date());
  const alreadyToday = state.notifications.some(
    (n) => n.type === notif.type && n.created_at.slice(0, 10) === todayIso
  );
  if (alreadyToday) return;

  const id = makeDocId('notif');
  const createdAtIso = new Date().toISOString();
  if (uid) {
    const path = `users/${uid}/notifications/${id}`;
    try {
      await setDoc(doc(db, 'users', uid, 'notifications', id), {
        userId: uid,
        type: notif.type,
        title: notif.title.slice(0, 160),
        message: notif.message.slice(0, 400),
        severity: notif.severity,
        isRead: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  }

  state.notifications.unshift({
    id,
    type: notif.type,
    title: notif.title,
    message: notif.message,
    severity: notif.severity,
    is_read: 0,
    created_at: createdAtIso,
  });
  state.notifications = state.notifications.slice(0, 60);
}

async function evaluateAlertsForWorkspace(state: WorkspaceState, uid: string | null) {
  const monthRange = resolveDateRange('month');
  const monthSpent = state.transactions
    .filter(
      (t) =>
        t.type === 'expense' &&
        t.tx_date >= monthRange.start &&
        t.tx_date <= monthRange.end
    )
    .reduce((acc, t) => acc + t.amount, 0);

  const monthlyBudget =
    state.budgets.find((b) => b.period_type === 'monthly')?.amount ?? 30000;

  if (monthlyBudget > 0) {
    const pct = (monthSpent / monthlyBudget) * 100;
    if (pct >= 100 && state.notificationSettings.notify_budget_exceeded) {
      await createAlertNotification(state, uid, {
        type: 'budget_exceeded',
        title: 'Monthly Budget Exceeded',
        message: `Monthly spending reached ${pct.toFixed(1)}% (₹${monthSpent.toLocaleString('en-IN')} of ₹${monthlyBudget.toLocaleString('en-IN')}).`,
        severity: 'danger',
      });
    } else if (pct >= 80 && state.notificationSettings.notify_budget_80) {
      await createAlertNotification(state, uid, {
        type: 'budget_80',
        title: 'Monthly Budget Reached 80%',
        message: `You have used ${pct.toFixed(1)}% of your monthly budget.`,
        severity: 'warning',
      });
    }
  }

  const todayIso = toIsoDate(new Date());
  const todaySpent = state.transactions
    .filter((t) => t.type === 'expense' && t.tx_date === todayIso)
    .reduce((acc, t) => acc + t.amount, 0);

  if (state.user.dailyLimit > 0 && state.notificationSettings.notify_daily_limit) {
    if (todaySpent >= state.user.dailyLimit) {
      await createAlertNotification(state, uid, {
        type: 'daily_limit_exceeded',
        title: 'Daily Spending Limit Exceeded',
        message: `Today's spending (₹${todaySpent.toLocaleString('en-IN')}) exceeded your ₹${state.user.dailyLimit.toLocaleString('en-IN')} daily limit.`,
        severity: 'danger',
      });
    }
  }
}

export async function getActiveInsightsSnapshot(): Promise<InsightsSnapshot> {
  if (auth.currentUser) {
    const state = await ensureFirebaseUserWorkspace(auth.currentUser);
    return computeInsightsSnapshot(state);
  }
  if (isDemoModeActive()) {
    return computeInsightsSnapshot(loadDemoState());
  }
  throw new Error('Authentication required');
}

function parseBody(options: RequestInit): Record<string, unknown> {
  if (!options.body || typeof options.body !== 'string') return {};
  try {
    return JSON.parse(options.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function handleWorkspaceApiRequest<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const fbUser = auth.currentUser;
  const demo = !fbUser && isDemoModeActive();

  if (!fbUser && !demo) {
    throw new Error('Authentication required');
  }

  const uid = fbUser ? fbUser.uid : null;
  const state = fbUser ? await ensureFirebaseUserWorkspace(fbUser) : loadDemoState();
  const persistDemo = () => {
    if (!uid) saveDemoState(state);
  };

  const parsedUrl = new URL(url, 'http://localhost');
  const pathname = parsedUrl.pathname;
  const method = (options.method || 'GET').toUpperCase();
  const body = parseBody(options);

  // ---------------- AUTH / PROFILE ----------------
  if (pathname === '/api/auth/me' && method === 'GET') {
    return {
      user: state.user,
      notificationSettings: state.notificationSettings,
    } as T;
  }

  if (pathname === '/api/profile' && method === 'PATCH') {
    const { name, username, openingBalance, currency, dateFormat, theme, dailyLimit } = body;
    const updates: Record<string, unknown> = {};

    if (typeof name === 'string' && name.trim().length >= 2) {
      const cleanName = name.trim().slice(0, 100);
      state.user.name = cleanName;
      updates.name = cleanName;
    }
    if (typeof username === 'string' && username.trim()) {
      const cleanUsername = username.trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,30}$/.test(cleanUsername)) {
        throw new Error('Username must be 3–30 characters using letters, numbers, ., _, or -.');
      }
      state.user.username = cleanUsername;
      updates.username = cleanUsername;
    }
    if (openingBalance !== undefined) {
      const ob = parseNonNegNum(openingBalance);
      if (ob === null) throw new Error('Invalid opening balance.');
      state.user.openingBalance = ob;
      updates.openingBalance = ob;
    }
    if (typeof currency === 'string' && ['INR', 'USD', 'EUR', 'GBP'].includes(currency)) {
      state.user.currency = currency as UserProfile['currency'];
      updates.currency = currency;
    }
    if (typeof dateFormat === 'string' && ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].includes(dateFormat)) {
      state.user.date_format = dateFormat;
      updates.dateFormat = dateFormat;
    }
    if (typeof theme === 'string' && ['light', 'dark'].includes(theme)) {
      state.user.theme = theme as 'light' | 'dark';
      updates.theme = theme;
    }
    if (dailyLimit !== undefined) {
      const dl = parseNonNegNum(dailyLimit);
      if (dl === null) throw new Error('Invalid daily limit.');
      state.user.dailyLimit = dl;
      updates.dailyLimit = dl;

      const existingDaily = state.budgets.find((b) => b.period_type === 'daily');
      if (existingDaily) {
        existingDaily.amount = dl;
        if (uid) {
          try {
            await updateDoc(doc(db, 'users', uid, 'budgets', existingDaily.id), {
              amount: dl,
              alertThresholdPct: existingDaily.alert_threshold_pct,
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/budgets/${existingDaily.id}`);
          }
        }
      }
    }

    if (uid && Object.keys(updates).length > 0) {
      try {
        await updateDoc(doc(db, 'users', uid), {
          ...updates,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
      }
    }
    persistDemo();
    return { user: state.user } as T;
  }

  if (pathname === '/api/settings/notifications' && method === 'PATCH') {
    state.notificationSettings = {
      notify_budget_80: body.notify_budget_80 ? 1 : 0,
      notify_budget_exceeded: body.notify_budget_exceeded ? 1 : 0,
      notify_upcoming_bills: body.notify_upcoming_bills ? 1 : 0,
      notify_daily_limit: body.notify_daily_limit ? 1 : 0,
      notify_unusual_spend: body.notify_unusual_spend ? 1 : 0,
      notify_goal_progress: body.notify_goal_progress ? 1 : 0,
    };

    if (uid) {
      try {
        await updateDoc(doc(db, 'users', uid), {
          notifyBudget80: Boolean(state.notificationSettings.notify_budget_80),
          notifyBudgetExceeded: Boolean(state.notificationSettings.notify_budget_exceeded),
          notifyUpcomingBills: Boolean(state.notificationSettings.notify_upcoming_bills),
          notifyDailyLimit: Boolean(state.notificationSettings.notify_daily_limit),
          notifyUnusualSpend: Boolean(state.notificationSettings.notify_unusual_spend),
          notifyGoalProgress: Boolean(state.notificationSettings.notify_goal_progress),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
      }
    }
    persistDemo();
    return { notificationSettings: state.notificationSettings } as T;
  }

  // ---------------- DASHBOARD & ANALYTICS ----------------
  if (pathname === '/api/dashboard' && method === 'GET') {
    const period = parsedUrl.searchParams.get('period') || 'month';
    const start = parsedUrl.searchParams.get('start') || undefined;
    const end = parsedUrl.searchParams.get('end') || undefined;
    return computeDashboardData(state, period, start, end) as T;
  }

  if (pathname === '/api/analytics' && method === 'GET') {
    const period = parsedUrl.searchParams.get('period') || 'month';
    const start = parsedUrl.searchParams.get('start') || undefined;
    const end = parsedUrl.searchParams.get('end') || undefined;
    return computeAnalyticsData(state, period, start, end) as T;
  }

  // ---------------- CATEGORIES & PAYMENT METHODS ----------------
  if (pathname === '/api/categories' && method === 'GET') {
    const sorted = [...state.categories].sort((a, b) => {
      if (a.type !== b.type) return a.type.localeCompare(b.type);
      if (a.is_default !== b.is_default) return b.is_default - a.is_default;
      return a.name.localeCompare(b.name);
    });
    return { categories: sorted } as T;
  }

  if (pathname === '/api/categories' && method === 'POST') {
    const { name, type, icon, color } = body;
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error('Category name is required.');
    }
    if (type !== 'expense' && type !== 'income') {
      throw new Error('Invalid category type.');
    }
    const catType: 'expense' | 'income' = type;
    const cleanName = name.trim().slice(0, 60);
    if (state.categories.some((c) => c.type === catType && c.name.toLowerCase() === cleanName.toLowerCase())) {
      throw new Error('Category already exists.');
    }
    const cleanIcon = typeof icon === 'string' && icon ? icon.slice(0, 40) : 'tag';
    const cleanColor =
      typeof color === 'string' && /^#[0-9A-Fa-f]{3,8}$/.test(color) ? color : '#059669';

    const id = makeDocId('cat');
    if (uid) {
      try {
        await setDoc(doc(db, 'users', uid, 'categories', id), {
          userId: uid,
          name: cleanName,
          type: catType,
          icon: cleanIcon,
          color: cleanColor,
          isDefault: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}/categories/${id}`);
      }
    }
    const created = {
      id,
      name: cleanName,
      type: catType,
      icon: cleanIcon,
      color: cleanColor,
      is_default: 0,
    };
    state.categories.push(created);
    persistDemo();
    return { category: created } as T;
  }

  const catMatch = pathname.match(/^\/api\/categories\/([^/]+)$/);
  if (catMatch) {
    const id = decodeURIComponent(catMatch[1]);
    if (method === 'PUT') {
      const { name, icon, color } = body;
      if (typeof name !== 'string' || !name.trim()) {
        throw new Error('Category name is required.');
      }
      const existing = state.categories.find((c) => c.id === id);
      if (!existing) throw new Error('Category not found.');
      const cleanName = name.trim().slice(0, 60);
      const cleanIcon = typeof icon === 'string' && icon ? icon.slice(0, 40) : existing.icon;
      const cleanColor =
        typeof color === 'string' && /^#[0-9A-Fa-f]{3,8}$/.test(color) ? color : existing.color;

      if (uid) {
        try {
          await updateDoc(doc(db, 'users', uid, 'categories', id), {
            name: cleanName,
            icon: cleanIcon,
            color: cleanColor,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/categories/${id}`);
        }
      }
      existing.name = cleanName;
      existing.icon = cleanIcon;
      existing.color = cleanColor;
      persistDemo();
      return { category: existing } as T;
    }

    if (method === 'DELETE') {
      const idx = state.categories.findIndex((c) => c.id === id);
      if (idx === -1) throw new Error('Category not found.');
      if (state.transactions.some((t) => t.category_id === id)) {
        throw new Error('Cannot delete a category that has transactions.');
      }
      if (uid) {
        try {
          await deleteDoc(doc(db, 'users', uid, 'categories', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${uid}/categories/${id}`);
        }
      }
      state.categories.splice(idx, 1);
      persistDemo();
      return { ok: true } as T;
    }
  }

  if (pathname === '/api/payment-methods' && method === 'GET') {
    const sorted = [...state.paymentMethods].sort((a, b) =>
      a.is_default !== b.is_default ? b.is_default - a.is_default : a.name.localeCompare(b.name)
    );
    return { paymentMethods: sorted } as T;
  }

  if (pathname === '/api/payment-methods' && method === 'POST') {
    const { name, icon } = body;
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error('Payment method name is required.');
    }
    const cleanName = name.trim().slice(0, 60);
    if (state.paymentMethods.some((p) => p.name.toLowerCase() === cleanName.toLowerCase())) {
      throw new Error('Payment method already exists.');
    }
    const cleanIcon = typeof icon === 'string' && icon ? icon.slice(0, 40) : 'wallet';
    const id = makeDocId('pm');
    if (uid) {
      try {
        await setDoc(doc(db, 'users', uid, 'paymentMethods', id), {
          userId: uid,
          name: cleanName,
          icon: cleanIcon,
          isDefault: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}/paymentMethods/${id}`);
      }
    }
    const created = { id, name: cleanName, icon: cleanIcon, is_default: 0 };
    state.paymentMethods.push(created);
    persistDemo();
    return { paymentMethod: created } as T;
  }

  const pmMatch = pathname.match(/^\/api\/payment-methods\/([^/]+)$/);
  if (pmMatch && method === 'DELETE') {
    const id = decodeURIComponent(pmMatch[1]);
    if (state.transactions.some((t) => t.payment_method_id === id)) {
      throw new Error('Cannot delete a payment method in use by existing transactions.');
    }
    const idx = state.paymentMethods.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Payment method not found.');
    if (uid) {
      try {
        await deleteDoc(doc(db, 'users', uid, 'paymentMethods', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${uid}/paymentMethods/${id}`);
      }
    }
    state.paymentMethods.splice(idx, 1);
    persistDemo();
    return { ok: true } as T;
  }

  // ---------------- TRANSACTIONS ----------------
  if (pathname === '/api/transactions' && method === 'GET') {
    return computeFilteredTransactions(state, parsedUrl.searchParams) as T;
  }

  if (pathname === '/api/transactions' && method === 'POST') {
    const { type, title, amount, txDate, txTime, categoryId, paymentMethodId, notes, isRefund } = body;
    if (type !== 'expense' && type !== 'income') {
      throw new Error('Transaction type must be expense or income.');
    }
    if (typeof title !== 'string' || !title.trim()) {
      throw new Error('Title is required.');
    }
    const parsedAmount = parsePositiveNum(amount);
    if (parsedAmount === null) {
      throw new Error('Amount must be greater than zero.');
    }
    if (!isIsoDateStr(txDate)) {
      throw new Error('Valid date (YYYY-MM-DD) is required.');
    }
    const catId = String(categoryId || '');
    const pmId = String(paymentMethodId || '');
    const cat = state.categories.find((c) => c.id === catId && c.type === type);
    if (!cat) throw new Error('Invalid category selected.');
    const pm = state.paymentMethods.find((p) => p.id === pmId);
    if (!pm) throw new Error('Invalid payment method selected.');

    const cleanTitle = title.trim().slice(0, 160);
    const cleanTime = typeof txTime === 'string' && txTime.trim() ? txTime.trim().slice(0, 10) : null;
    const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 500) : '';
    const refundBool = Boolean(isRefund);

    const id = makeDocId('tx');
    if (uid) {
      try {
        await setDoc(doc(db, 'users', uid, 'transactions', id), {
          userId: uid,
          type,
          title: cleanTitle,
          amount: parsedAmount,
          txDate,
          txTime: cleanTime,
          categoryId: catId,
          paymentMethodId: pmId,
          notes: cleanNotes,
          isRefund: refundBool,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}/transactions/${id}`);
      }
    }

    state.transactions.push({
      id,
      type,
      title: cleanTitle,
      amount: parsedAmount,
      tx_date: txDate,
      tx_time: cleanTime,
      category_id: catId,
      payment_method_id: pmId,
      notes: cleanNotes,
      is_refund: refundBool ? 1 : 0,
      created_at: new Date().toISOString(),
    });

    if (type === 'expense') {
      await evaluateAlertsForWorkspace(state, uid);
    }
    persistDemo();
    return { id } as T;
  }

  const txMatch = pathname.match(/^\/api\/transactions\/([^/]+)$/);
  if (txMatch) {
    const id = decodeURIComponent(txMatch[1]);
    if (method === 'PUT') {
      const existing = state.transactions.find((t) => t.id === id);
      if (!existing) throw new Error('Transaction not found.');

      const { type, title, amount, txDate, txTime, categoryId, paymentMethodId, notes, isRefund } = body;
      if (type !== 'expense' && type !== 'income') throw new Error('Invalid type.');
      if (typeof title !== 'string' || !title.trim()) throw new Error('Title is required.');
      const parsedAmount = parsePositiveNum(amount);
      if (parsedAmount === null) throw new Error('Amount must be greater than zero.');
      if (!isIsoDateStr(txDate)) throw new Error('Valid date is required.');

      const catId = String(categoryId || '');
      const pmId = String(paymentMethodId || '');
      if (
        !state.categories.some((c) => c.id === catId && c.type === type) ||
        !state.paymentMethods.some((p) => p.id === pmId)
      ) {
        throw new Error('Invalid category or payment method.');
      }

      const cleanTitle = title.trim().slice(0, 160);
      const cleanTime = typeof txTime === 'string' && txTime.trim() ? txTime.trim().slice(0, 10) : null;
      const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 500) : '';
      const refundBool = Boolean(isRefund);

      if (uid) {
        try {
          await updateDoc(doc(db, 'users', uid, 'transactions', id), {
            type,
            title: cleanTitle,
            amount: parsedAmount,
            txDate,
            txTime: cleanTime,
            categoryId: catId,
            paymentMethodId: pmId,
            notes: cleanNotes,
            isRefund: refundBool,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/transactions/${id}`);
        }
      }

      existing.type = type;
      existing.title = cleanTitle;
      existing.amount = parsedAmount;
      existing.tx_date = txDate;
      existing.tx_time = cleanTime;
      existing.category_id = catId;
      existing.payment_method_id = pmId;
      existing.notes = cleanNotes;
      existing.is_refund = refundBool ? 1 : 0;

      if (type === 'expense') {
        await evaluateAlertsForWorkspace(state, uid);
      }
      persistDemo();
      return { ok: true } as T;
    }

    if (method === 'DELETE') {
      const idx = state.transactions.findIndex((t) => t.id === id);
      if (idx === -1) throw new Error('Transaction not found.');
      if (uid) {
        try {
          await deleteDoc(doc(db, 'users', uid, 'transactions', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${uid}/transactions/${id}`);
        }
      }
      state.transactions.splice(idx, 1);
      persistDemo();
      return { ok: true } as T;
    }
  }

  // ---------------- BUDGETS ----------------
  if (pathname === '/api/budgets' && method === 'GET') {
    return { budgets: computeBudgetsWithUsage(state) } as T;
  }

  if (pathname === '/api/budgets/monthly' && method === 'PUT') {
    const amount = parseNonNegNum(body.amount);
    if (amount === null) throw new Error('Invalid monthly budget amount.');
    const existing = state.budgets.find((b) => b.period_type === 'monthly');
    if (existing) {
      if (uid) {
        try {
          await updateDoc(doc(db, 'users', uid, 'budgets', existing.id), {
            amount,
            alertThresholdPct: existing.alert_threshold_pct,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/budgets/${existing.id}`);
        }
      }
      existing.amount = amount;
    } else {
      const id = 'budget_monthly';
      if (uid) {
        try {
          await setDoc(doc(db, 'users', uid, 'budgets', id), {
            userId: uid,
            periodType: 'monthly',
            categoryId: null,
            amount,
            alertThresholdPct: 80,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${uid}/budgets/${id}`);
        }
      }
      state.budgets.push({
        id,
        period_type: 'monthly',
        category_id: null,
        amount,
        alert_threshold_pct: 80,
      });
    }
    await evaluateAlertsForWorkspace(state, uid);
    persistDemo();
    return { amount } as T;
  }

  if (pathname === '/api/budgets' && method === 'POST') {
    const { periodType, categoryId, amount, alertThresholdPct } = body;
    if (!['monthly', 'weekly', 'daily', 'category'].includes(String(periodType))) {
      throw new Error('Invalid budget period type.');
    }
    const typedPeriod = periodType as WorkspaceState['budgets'][number]['period_type'];
    const parsedAmount = parsePositiveNum(amount);
    if (parsedAmount === null) throw new Error('Budget amount must be greater than zero.');
    const threshold = Math.min(100, Math.max(10, Number(alertThresholdPct || 80)));

    const catId = typedPeriod === 'category' ? String(categoryId || '') : null;
    if (typedPeriod === 'category') {
      const validCat = state.categories.some((c) => c.id === catId && c.type === 'expense');
      if (!validCat) throw new Error('Valid expense category is required.');
    }

    const existing = state.budgets.find(
      (b) => b.period_type === typedPeriod && (b.category_id || null) === (catId || null)
    );

    if (existing) {
      if (uid) {
        try {
          await updateDoc(doc(db, 'users', uid, 'budgets', existing.id), {
            amount: parsedAmount,
            alertThresholdPct: threshold,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/budgets/${existing.id}`);
        }
      }
      existing.amount = parsedAmount;
      existing.alert_threshold_pct = threshold;

      if (typedPeriod === 'daily') {
        state.user.dailyLimit = parsedAmount;
        if (uid) {
          try {
            await updateDoc(doc(db, 'users', uid), {
              dailyLimit: parsedAmount,
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
          }
        }
      }
      await evaluateAlertsForWorkspace(state, uid);
      persistDemo();
      return { id: existing.id } as T;
    }

    const id = makeDocId('budget');
    if (uid) {
      try {
        await setDoc(doc(db, 'users', uid, 'budgets', id), {
          userId: uid,
          periodType: typedPeriod,
          categoryId: catId,
          amount: parsedAmount,
          alertThresholdPct: threshold,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}/budgets/${id}`);
      }
    }
    state.budgets.push({
      id,
      period_type: typedPeriod,
      category_id: catId,
      amount: parsedAmount,
      alert_threshold_pct: threshold,
    });

    if (typedPeriod === 'daily') {
      state.user.dailyLimit = parsedAmount;
      if (uid) {
        try {
          await updateDoc(doc(db, 'users', uid), {
            dailyLimit: parsedAmount,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
        }
      }
    }

    await evaluateAlertsForWorkspace(state, uid);
    persistDemo();
    return { id } as T;
  }

  const budgetMatch = pathname.match(/^\/api\/budgets\/([^/]+)$/);
  if (budgetMatch) {
    const id = decodeURIComponent(budgetMatch[1]);
    if (method === 'PUT') {
      const parsedAmount = parsePositiveNum(body.amount);
      if (parsedAmount === null) throw new Error('Budget amount must be greater than zero.');
      const b = state.budgets.find((item) => item.id === id);
      if (!b) throw new Error('Budget not found.');
      const threshold = Math.min(100, Math.max(10, Number(body.alertThresholdPct || b.alert_threshold_pct || 80)));

      if (uid) {
        try {
          await updateDoc(doc(db, 'users', uid, 'budgets', id), {
            amount: parsedAmount,
            alertThresholdPct: threshold,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/budgets/${id}`);
        }
      }
      b.amount = parsedAmount;
      b.alert_threshold_pct = threshold;

      if (b.period_type === 'daily') {
        state.user.dailyLimit = parsedAmount;
        if (uid) {
          try {
            await updateDoc(doc(db, 'users', uid), {
              dailyLimit: parsedAmount,
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
          }
        }
      }
      await evaluateAlertsForWorkspace(state, uid);
      persistDemo();
      return { ok: true } as T;
    }

    if (method === 'DELETE') {
      const idx = state.budgets.findIndex((b) => b.id === id && b.period_type !== 'monthly');
      if (idx === -1) {
        throw new Error('Budget not found or overall monthly budget cannot be removed.');
      }
      if (uid) {
        try {
          await deleteDoc(doc(db, 'users', uid, 'budgets', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${uid}/budgets/${id}`);
        }
      }
      state.budgets.splice(idx, 1);
      persistDemo();
      return { ok: true } as T;
    }
  }

  // ---------------- SAVINGS GOALS ----------------
  if (pathname === '/api/savings' && method === 'GET') {
    return computeSavingsData(state) as T;
  }

  if (pathname === '/api/savings' && method === 'POST') {
    const { name, targetAmount, savedAmount, targetDate, description } = body;
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error('Goal name is required.');
    }
    const target = parsePositiveNum(targetAmount);
    const saved = parseNonNegNum(savedAmount ?? 0);
    if (target === null || saved === null) {
      throw new Error('Invalid target or initial saved amount.');
    }
    const cleanName = name.trim().slice(0, 120);
    const cleanDate = isIsoDateStr(targetDate) ? targetDate : null;
    const cleanDesc = typeof description === 'string' ? description.trim().slice(0, 300) : '';
    const goalId = makeDocId('goal');

    if (uid) {
      try {
        // Must create goal doc first because savingsHistory rule checks exists(goal)
        await setDoc(doc(db, 'users', uid, 'savingsGoals', goalId), {
          userId: uid,
          name: cleanName,
          target,
          saved,
          targetDate: cleanDate,
          description: cleanDesc,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}/savingsGoals/${goalId}`);
      }
    }

    state.savingsGoals.push({
      id: goalId,
      name: cleanName,
      target,
      saved,
      target_date: cleanDate,
      description: cleanDesc,
      created_at: new Date().toISOString(),
    });

    if (saved > 0) {
      const entryId = makeDocId('sh');
      const todayIso = toIsoDate(new Date());
      if (uid) {
        try {
          await setDoc(doc(db, 'users', uid, 'savingsHistory', entryId), {
            userId: uid,
            goalId,
            goalName: cleanName,
            type: 'deposit',
            amount: saved,
            txDate: todayIso,
            notes: 'Initial goal contribution',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${uid}/savingsHistory/${entryId}`);
        }
      }
      state.savingsHistory.push({
        id: entryId,
        goal_id: goalId,
        goal_name: cleanName,
        type: 'deposit',
        amount: saved,
        tx_date: todayIso,
        notes: 'Initial goal contribution',
        created_at: new Date().toISOString(),
      });
    }

    persistDemo();
    return { id: goalId } as T;
  }

  const savingsTransferMatch = pathname.match(/^\/api\/savings\/([^/]+)\/transfer$/);
  if (savingsTransferMatch && method === 'POST') {
    const goalId = decodeURIComponent(savingsTransferMatch[1]);
    const { type, amount, txDate, notes } = body;
    if (type !== 'deposit' && type !== 'withdrawal') {
      throw new Error('Transfer type must be deposit or withdrawal.');
    }
    const parsedAmount = parsePositiveNum(amount);
    if (parsedAmount === null) {
      throw new Error('Amount must be greater than zero.');
    }
    const goal = state.savingsGoals.find((g) => g.id === goalId);
    if (!goal) throw new Error('Savings goal not found.');

    if (type === 'withdrawal' && parsedAmount > goal.saved) {
      throw new Error('Withdrawal amount exceeds current saved balance.');
    }

    const newSaved =
      type === 'deposit'
        ? Math.round((goal.saved + parsedAmount) * 100) / 100
        : Math.round((goal.saved - parsedAmount) * 100) / 100;

    const entryId = makeDocId('sh');
    const cleanDate = isIsoDateStr(txDate) ? txDate : toIsoDate(new Date());
    const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 300) : '';

    if (uid) {
      try {
        await updateDoc(doc(db, 'users', uid, 'savingsGoals', goalId), {
          saved: newSaved,
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'users', uid, 'savingsHistory', entryId), {
          userId: uid,
          goalId,
          goalName: goal.name.slice(0, 120),
          type,
          amount: parsedAmount,
          txDate: cleanDate,
          notes: cleanNotes,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}/savingsGoals/${goalId}`);
      }
    }

    goal.saved = newSaved;
    state.savingsHistory.push({
      id: entryId,
      goal_id: goalId,
      goal_name: goal.name,
      type,
      amount: parsedAmount,
      tx_date: cleanDate,
      notes: cleanNotes,
      created_at: new Date().toISOString(),
    });

    if (type === 'deposit' && newSaved >= goal.target && state.notificationSettings.notify_goal_progress) {
      await createAlertNotification(state, uid, {
        type: `goal_reached_${goalId}`,
        title: `Goal Reached: ${goal.name}`,
        message: `Congratulations! You reached your ₹${goal.target.toLocaleString('en-IN')} savings goal.`,
        severity: 'success',
      });
    }

    persistDemo();
    return { ok: true } as T;
  }

  const savingsMatch = pathname.match(/^\/api\/savings\/([^/]+)$/);
  if (savingsMatch) {
    const id = decodeURIComponent(savingsMatch[1]);
    if (method === 'PUT') {
      const { name, targetAmount, targetDate, description } = body;
      const target = parsePositiveNum(targetAmount);
      if (typeof name !== 'string' || !name.trim() || target === null) {
        throw new Error('Valid name and target amount are required.');
      }
      const goal = state.savingsGoals.find((g) => g.id === id);
      if (!goal) throw new Error('Savings goal not found.');

      const cleanName = name.trim().slice(0, 120);
      const cleanDate = isIsoDateStr(targetDate) ? targetDate : null;
      const cleanDesc = typeof description === 'string' ? description.trim().slice(0, 300) : '';

      if (uid) {
        try {
          await updateDoc(doc(db, 'users', uid, 'savingsGoals', id), {
            name: cleanName,
            target,
            targetDate: cleanDate,
            description: cleanDesc,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/savingsGoals/${id}`);
        }
      }
      goal.name = cleanName;
      goal.target = target;
      goal.target_date = cleanDate;
      goal.description = cleanDesc;
      persistDemo();
      return { ok: true } as T;
    }

    if (method === 'DELETE') {
      const idx = state.savingsGoals.findIndex((g) => g.id === id);
      if (idx === -1) throw new Error('Savings goal not found.');

      const linkedHistory = state.savingsHistory.filter((h) => h.goal_id === id);
      if (uid) {
        try {
          const batch = writeBatch(db);
          for (const h of linkedHistory) {
            batch.delete(doc(db, 'users', uid, 'savingsHistory', h.id));
          }
          batch.delete(doc(db, 'users', uid, 'savingsGoals', id));
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${uid}/savingsGoals/${id}`);
        }
      }
      state.savingsGoals.splice(idx, 1);
      state.savingsHistory = state.savingsHistory.filter((h) => h.goal_id !== id);
      persistDemo();
      return { ok: true } as T;
    }
  }

  // ---------------- RECURRING BILLS ----------------
  if (pathname === '/api/recurring' && method === 'GET') {
    return { recurring: computeRecurringData(state) } as T;
  }

  if (pathname === '/api/recurring' && method === 'POST') {
    const { title, type, amount, frequency, dueDate, categoryId, paymentMethodId, reminderDays } = body;
    if (typeof title !== 'string' || !title.trim()) throw new Error('Bill name is required.');
    const parsedAmount = parsePositiveNum(amount);
    if (parsedAmount === null || !isIsoDateStr(dueDate)) {
      throw new Error('Valid amount and due date are required.');
    }
    if (!['daily', 'weekly', 'monthly', 'yearly'].includes(String(frequency))) {
      throw new Error('Invalid frequency.');
    }
    const txType = type === 'income' ? 'income' : 'expense';
    const catId = String(categoryId || '');
    const pmId = String(paymentMethodId || '');
    if (
      !state.categories.some((c) => c.id === catId && c.type === txType) ||
      !state.paymentMethods.some((p) => p.id === pmId)
    ) {
      throw new Error('Invalid category or payment method.');
    }

    const cleanTitle = title.trim().slice(0, 160);
    const remDays = Math.min(90, Math.max(0, Number(reminderDays ?? 3)));
    const freq = frequency as WorkspaceState['recurringTransactions'][number]['frequency'];
    const id = makeDocId('rec');

    if (uid) {
      try {
        await setDoc(doc(db, 'users', uid, 'recurringTransactions', id), {
          userId: uid,
          title: cleanTitle,
          type: txType,
          amount: parsedAmount,
          frequency: freq,
          dueDate,
          nextRunDate: dueDate,
          lastGeneratedDate: null,
          status: 'unpaid',
          categoryId: catId,
          paymentMethodId: pmId,
          reminderDays: remDays,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}/recurringTransactions/${id}`);
      }
    }

    state.recurringTransactions.push({
      id,
      title: cleanTitle,
      type: txType,
      amount: parsedAmount,
      frequency: freq,
      due_date: dueDate,
      next_run_date: dueDate,
      last_generated_date: null,
      status: 'unpaid',
      category_id: catId,
      payment_method_id: pmId,
      reminder_days: remDays,
    });
    persistDemo();
    return { id } as T;
  }

  const recPayMatch = pathname.match(/^\/api\/recurring\/([^/]+)\/pay$/);
  if (recPayMatch && method === 'POST') {
    const id = decodeURIComponent(recPayMatch[1]);
    const rec = state.recurringTransactions.find((r) => r.id === id);
    if (!rec) throw new Error('Recurring item not found.');

    const todayIso = toIsoDate(new Date());
    if (rec.last_generated_date === rec.due_date || rec.last_generated_date === todayIso) {
      throw new Error('This billing cycle has already been recorded.');
    }

    const txId = makeDocId('tx');
    const nextDate = advanceRecurringDate(rec.due_date, rec.frequency);

    if (uid) {
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'users', uid, 'transactions', txId), {
          userId: uid,
          type: rec.type,
          title: rec.title,
          amount: rec.amount,
          txDate: todayIso,
          txTime: null,
          categoryId: rec.category_id,
          paymentMethodId: rec.payment_method_id,
          notes: `Recurring (${rec.frequency})`,
          isRefund: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'users', uid, 'recurringTransactions', id), {
          status: 'paid',
          lastGeneratedDate: todayIso,
          nextRunDate: nextDate,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}/recurringTransactions/${id}`);
      }
    }

    state.transactions.push({
      id: txId,
      type: rec.type,
      title: rec.title,
      amount: rec.amount,
      tx_date: todayIso,
      tx_time: null,
      category_id: rec.category_id,
      payment_method_id: rec.payment_method_id,
      notes: `Recurring (${rec.frequency})`,
      is_refund: 0,
      created_at: new Date().toISOString(),
    });
    rec.status = 'paid';
    rec.last_generated_date = todayIso;
    rec.next_run_date = nextDate;
    rec.due_date = nextDate;

    if (rec.type === 'expense') {
      await evaluateAlertsForWorkspace(state, uid);
    }
    persistDemo();
    return { ok: true } as T;
  }

  const recMatch = pathname.match(/^\/api\/recurring\/([^/]+)$/);
  if (recMatch && method === 'DELETE') {
    const id = decodeURIComponent(recMatch[1]);
    const idx = state.recurringTransactions.findIndex((r) => r.id === id);
    if (idx === -1) throw new Error('Recurring bill not found.');
    if (uid) {
      try {
        await deleteDoc(doc(db, 'users', uid, 'recurringTransactions', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${uid}/recurringTransactions/${id}`);
      }
    }
    state.recurringTransactions.splice(idx, 1);
    persistDemo();
    return { ok: true } as T;
  }

  // ---------------- CALENDAR ----------------
  if (pathname === '/api/calendar' && method === 'GET') {
    const now = new Date();
    const year = Number(parsedUrl.searchParams.get('year') || now.getFullYear());
    const month = Number(parsedUrl.searchParams.get('month') || now.getMonth() + 1);
    return computeCalendarDays(state, year, month) as T;
  }

  // ---------------- NOTIFICATIONS ----------------
  if (pathname === '/api/notifications' && method === 'GET') {
    return { notifications: state.notifications } as T;
  }

  const notifReadMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (notifReadMatch && method === 'PATCH') {
    const id = decodeURIComponent(notifReadMatch[1]);
    const n = state.notifications.find((item) => item.id === id);
    if (n) {
      if (uid) {
        try {
          await updateDoc(doc(db, 'users', uid, 'notifications', id), {
            isRead: true,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/notifications/${id}`);
        }
      }
      n.is_read = 1;
      persistDemo();
    }
    return { ok: true } as T;
  }

  if (pathname === '/api/notifications/read-all' && method === 'POST') {
    const unread = state.notifications.filter((n) => !n.is_read);
    if (uid && unread.length > 0) {
      try {
        const batch = writeBatch(db);
        for (const n of unread) {
          batch.update(doc(db, 'users', uid, 'notifications', n.id), {
            isRead: true,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/notifications`);
      }
    }
    for (const n of state.notifications) n.is_read = 1;
    persistDemo();
    return { ok: true } as T;
  }

  const notifDeleteMatch = pathname.match(/^\/api\/notifications\/([^/]+)$/);
  if (notifDeleteMatch && method === 'DELETE') {
    const id = decodeURIComponent(notifDeleteMatch[1]);
    const idx = state.notifications.findIndex((item) => item.id === id);
    if (idx !== -1) {
      if (uid) {
        try {
          await deleteDoc(doc(db, 'users', uid, 'notifications', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${uid}/notifications/${id}`);
        }
      }
      state.notifications.splice(idx, 1);
      persistDemo();
    }
    return { ok: true } as T;
  }

  // ---------------- CHALLENGES & NET WORTH ----------------
  if (pathname === '/api/challenges' && method === 'GET') {
    return { challenges: computeChallengesData(state) } as T;
  }

  if (pathname === '/api/challenges' && method === 'POST') {
    const { title, description, categoryId, targetAmount, startDate, endDate } = body;
    if (typeof title !== 'string' || !title.trim() || !isIsoDateStr(startDate) || !isIsoDateStr(endDate)) {
      throw new Error('Title, start date, and end date are required.');
    }
    const target = parseNonNegNum(targetAmount ?? 0);
    if (target === null) throw new Error('Invalid target amount.');

    const cleanTitle = title.trim().slice(0, 120);
    const cleanDesc = typeof description === 'string' ? description.trim().slice(0, 300) : '';
    const catId = categoryId ? String(categoryId) : null;
    const id = makeDocId('chal');

    if (uid) {
      try {
        await setDoc(doc(db, 'users', uid, 'challenges', id), {
          userId: uid,
          title: cleanTitle,
          description: cleanDesc,
          categoryId: catId,
          targetAmount: target,
          loggedSaved: 0,
          successDays: 0,
          startDate,
          endDate,
          status: 'ongoing',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}/challenges/${id}`);
      }
    }

    state.challenges.push({
      id,
      title: cleanTitle,
      description: cleanDesc,
      category_id: catId,
      targetAmount: target,
      loggedSaved: 0,
      success_days: 0,
      start_date: startDate,
      end_date: endDate,
      status: 'ongoing',
    });
    persistDemo();
    return { id } as T;
  }

  const chalLogMatch = pathname.match(/^\/api\/challenges\/([^/]+)\/log$/);
  if (chalLogMatch && method === 'POST') {
    const id = decodeURIComponent(chalLogMatch[1]);
    const chal = state.challenges.find((c) => c.id === id);
    if (!chal) throw new Error('Challenge not found.');
    if (chal.status !== 'ongoing') throw new Error('Only ongoing challenges can be updated.');

    const saved = parseNonNegNum(body.savedAmount ?? 0) ?? 0;
    const nextLoggedSaved = Math.round((chal.loggedSaved + saved) * 100) / 100;
    const nextSuccessDays = chal.success_days + 1;

    if (uid) {
      try {
        await updateDoc(doc(db, 'users', uid, 'challenges', id), {
          loggedSaved: nextLoggedSaved,
          successDays: nextSuccessDays,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/challenges/${id}`);
      }
    }

    chal.loggedSaved = nextLoggedSaved;
    chal.success_days = nextSuccessDays;
    persistDemo();
    return { ok: true } as T;
  }

  const chalStatusMatch = pathname.match(/^\/api\/challenges\/([^/]+)\/status$/);
  if (chalStatusMatch && method === 'PATCH') {
    const id = decodeURIComponent(chalStatusMatch[1]);
    const status = body.status;
    if (!['ongoing', 'completed', 'failed'].includes(String(status))) {
      throw new Error('Invalid status.');
    }
    const chal = state.challenges.find((c) => c.id === id);
    if (!chal) throw new Error('Challenge not found.');
    if (chal.status !== 'ongoing') {
      throw new Error('Completed or failed challenges cannot be modified.');
    }
    const nextStatus = status as WorkspaceState['challenges'][number]['status'];
    if (uid) {
      try {
        await updateDoc(doc(db, 'users', uid, 'challenges', id), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/challenges/${id}`);
      }
    }
    chal.status = nextStatus;
    persistDemo();
    return { ok: true } as T;
  }

  const chalDeleteMatch = pathname.match(/^\/api\/challenges\/([^/]+)$/);
  if (chalDeleteMatch && method === 'DELETE') {
    const id = decodeURIComponent(chalDeleteMatch[1]);
    const idx = state.challenges.findIndex((c) => c.id === id);
    if (idx !== -1) {
      if (uid) {
        try {
          await deleteDoc(doc(db, 'users', uid, 'challenges', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${uid}/challenges/${id}`);
        }
      }
      state.challenges.splice(idx, 1);
      persistDemo();
    }
    return { ok: true } as T;
  }

  if (pathname === '/api/net-worth' && method === 'GET') {
    return computeNetWorthData(state) as T;
  }

  if (pathname === '/api/net-worth/assets' && method === 'POST') {
    const { name, category, amount, notes } = body;
    const val = parseNonNegNum(amount);
    if (typeof name !== 'string' || !name.trim() || val === null) {
      throw new Error('Valid asset name and amount are required.');
    }
    const cat = ['Cash', 'Savings', 'Investments', 'Other'].includes(String(category))
      ? String(category)
      : 'Other';
    const cleanName = name.trim().slice(0, 120);
    const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 300) : '';
    const id = makeDocId('asset');

    if (uid) {
      try {
        await setDoc(doc(db, 'users', uid, 'assets', id), {
          userId: uid,
          name: cleanName,
          category: cat,
          amount: val,
          notes: cleanNotes,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}/assets/${id}`);
      }
    }
    state.assets.push({ id, name: cleanName, category: cat, amount: val, notes: cleanNotes });
    persistDemo();
    return { id } as T;
  }

  const assetDeleteMatch = pathname.match(/^\/api\/net-worth\/assets\/([^/]+)$/);
  if (assetDeleteMatch && method === 'DELETE') {
    const id = decodeURIComponent(assetDeleteMatch[1]);
    const idx = state.assets.findIndex((a) => a.id === id);
    if (idx !== -1) {
      if (uid) {
        try {
          await deleteDoc(doc(db, 'users', uid, 'assets', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${uid}/assets/${id}`);
        }
      }
      state.assets.splice(idx, 1);
      persistDemo();
    }
    return { ok: true } as T;
  }

  if (pathname === '/api/net-worth/liabilities' && method === 'POST') {
    const { name, category, amount, notes } = body;
    const val = parseNonNegNum(amount);
    if (typeof name !== 'string' || !name.trim() || val === null) {
      throw new Error('Valid liability name and amount are required.');
    }
    const cat = ['Loans', 'Credit Card Dues', 'Other Debts'].includes(String(category))
      ? String(category)
      : 'Other Debts';
    const cleanName = name.trim().slice(0, 120);
    const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 300) : '';
    const id = makeDocId('liab');

    if (uid) {
      try {
        await setDoc(doc(db, 'users', uid, 'liabilities', id), {
          userId: uid,
          name: cleanName,
          category: cat,
          amount: val,
          notes: cleanNotes,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}/liabilities/${id}`);
      }
    }
    state.liabilities.push({ id, name: cleanName, category: cat, amount: val, notes: cleanNotes });
    persistDemo();
    return { id } as T;
  }

  const liabDeleteMatch = pathname.match(/^\/api\/net-worth\/liabilities\/([^/]+)$/);
  if (liabDeleteMatch && method === 'DELETE') {
    const id = decodeURIComponent(liabDeleteMatch[1]);
    const idx = state.liabilities.findIndex((l) => l.id === id);
    if (idx !== -1) {
      if (uid) {
        try {
          await deleteDoc(doc(db, 'users', uid, 'liabilities', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${uid}/liabilities/${id}`);
        }
      }
      state.liabilities.splice(idx, 1);
      persistDemo();
    }
    return { ok: true } as T;
  }

  // ---------------- FULL EXPORT ----------------
  if (pathname === '/api/export/full' && method === 'GET') {
    const catMap = new Map(state.categories.map((c) => [c.id, c.name]));
    const pmMap = new Map(state.paymentMethods.map((p) => [p.id, p.name]));
    return {
      exportedAt: new Date().toISOString(),
      transactions: [...state.transactions]
        .sort((a, b) => b.tx_date.localeCompare(a.tx_date))
        .map((t) => ({
          type: t.type,
          title: t.title,
          amount: t.amount,
          tx_date: t.tx_date,
          tx_time: t.tx_time,
          category: catMap.get(t.category_id) || 'Other',
          payment_method: pmMap.get(t.payment_method_id) || 'Cash',
          notes: t.notes,
        })),
      budgets: state.budgets.map((b) => ({
        period_type: b.period_type,
        amount: b.amount,
      })),
      goals: state.savingsGoals.map((g) => ({
        name: g.name,
        target: g.target,
        saved: g.saved,
        target_date: g.target_date,
      })),
    } as T;
  }

  if (pathname === '/api/import/full' && method === 'POST') {
    const { transactions, budgets, goals } = body;
    if (!Array.isArray(transactions) && !Array.isArray(budgets) && !Array.isArray(goals)) {
      throw new Error('Invalid backup file.');
    }

    let importedCount = 0;
    const ensureCat = async (catName: string, type: 'expense' | 'income'): Promise<string> => {
      const clean = catName.trim().slice(0, 60) || 'Other';
      const existing = state.categories.find(
        (c) => c.type === type && c.name.toLowerCase() === clean.toLowerCase()
      );
      if (existing) return existing.id;
      const id = makeDocId('cat');
      if (uid) {
        await setDoc(doc(db, 'users', uid, 'categories', id), {
          userId: uid,
          name: clean,
          type,
          icon: 'tag',
          color: '#059669',
          isDefault: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      state.categories.push({
        id,
        name: clean,
        type,
        icon: 'tag',
        color: '#059669',
        is_default: 0,
      });
      return id;
    };

    const ensurePm = async (pmName: string): Promise<string> => {
      const clean = pmName.trim().slice(0, 60) || 'Cash';
      const existing = state.paymentMethods.find((p) => p.name.toLowerCase() === clean.toLowerCase());
      if (existing) return existing.id;
      const id = makeDocId('pm');
      if (uid) {
        await setDoc(doc(db, 'users', uid, 'paymentMethods', id), {
          userId: uid,
          name: clean,
          icon: 'wallet',
          isDefault: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      state.paymentMethods.push({ id, name: clean, icon: 'wallet', is_default: 0 });
      return id;
    };

    if (Array.isArray(transactions)) {
      for (const raw of transactions.slice(0, 300)) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as Record<string, unknown>;
        const txType = item.type === 'income' ? 'income' : 'expense';
        const title = typeof item.title === 'string' ? item.title.trim().slice(0, 160) : '';
        const amount = parsePositiveNum(item.amount);
        if (!title || amount === null || !isIsoDateStr(item.tx_date)) continue;
        const catId = await ensureCat(typeof item.category === 'string' ? item.category : 'Other', txType);
        const pmId = await ensurePm(typeof item.payment_method === 'string' ? item.payment_method : 'Cash');
        const id = makeDocId('tx');
        const txTime = typeof item.tx_time === 'string' && item.tx_time ? item.tx_time.slice(0, 10) : null;
        const notes = typeof item.notes === 'string' ? item.notes.trim().slice(0, 500) : '';
        if (uid) {
          await setDoc(doc(db, 'users', uid, 'transactions', id), {
            userId: uid,
            type: txType,
            title,
            amount,
            txDate: item.tx_date,
            txTime,
            categoryId: catId,
            paymentMethodId: pmId,
            notes,
            isRefund: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        state.transactions.push({
          id,
          type: txType,
          title,
          amount,
          tx_date: item.tx_date,
          tx_time: txTime,
          category_id: catId,
          payment_method_id: pmId,
          notes,
          is_refund: 0,
          created_at: new Date().toISOString(),
        });
        importedCount += 1;
      }
    }

    if (Array.isArray(budgets)) {
      for (const raw of budgets.slice(0, 30)) {
        if (!raw || typeof raw !== 'object') continue;
        const b = raw as Record<string, unknown>;
        if (!['monthly', 'weekly', 'daily'].includes(String(b.period_type))) continue;
        const amount = parseNonNegNum(b.amount);
        if (amount === null) continue;
        const periodType = b.period_type as 'monthly' | 'weekly' | 'daily';
        const existing = state.budgets.find((item) => item.period_type === periodType && !item.category_id);
        if (existing) {
          if (uid) {
            await updateDoc(doc(db, 'users', uid, 'budgets', existing.id), {
              amount,
              alertThresholdPct: existing.alert_threshold_pct,
              updatedAt: serverTimestamp(),
            });
          }
          existing.amount = amount;
        } else {
          const id = periodType === 'monthly' ? 'budget_monthly' : makeDocId('budget');
          if (uid) {
            await setDoc(doc(db, 'users', uid, 'budgets', id), {
              userId: uid,
              periodType,
              categoryId: null,
              amount,
              alertThresholdPct: 80,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          state.budgets.push({
            id,
            period_type: periodType,
            category_id: null,
            amount,
            alert_threshold_pct: 80,
          });
        }
      }
    }

    if (Array.isArray(goals)) {
      for (const raw of goals.slice(0, 50)) {
        if (!raw || typeof raw !== 'object') continue;
        const g = raw as Record<string, unknown>;
        const gName = typeof g.name === 'string' ? g.name.trim().slice(0, 120) : '';
        const target = parsePositiveNum(g.target);
        const saved = parseNonNegNum(g.saved ?? 0);
        if (!gName || target === null || saved === null) continue;
        const id = makeDocId('goal');
        const targetDate = isIsoDateStr(g.target_date) ? g.target_date : null;
        if (uid) {
          await setDoc(doc(db, 'users', uid, 'savingsGoals', id), {
            userId: uid,
            name: gName,
            target,
            saved,
            targetDate,
            description: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        state.savingsGoals.push({
          id,
          name: gName,
          target,
          saved,
          target_date: targetDate,
          description: '',
          created_at: new Date().toISOString(),
        });
        importedCount += 1;
      }
    }

    persistDemo();
    return { ok: true, importedCount } as T;
  }

  if (pathname === '/api/account/delete' && method === 'POST') {
    if (fbUser && uid) {
      const subcollections = [
        'transactions',
        'recurringTransactions',
        'savingsHistory',
        'savingsGoals',
        'budgets',
        'challenges',
        'assets',
        'liabilities',
        'notifications',
        'categories',
        'paymentMethods',
      ];

      for (const sub of subcollections) {
        const snap = await getDocs(collection(db, 'users', uid, sub));
        const docs = snap.docs;
        for (let i = 0; i < docs.length; i += 400) {
          const chunk = docs.slice(i, i + 400);
          const batch = writeBatch(db);
          for (const d of chunk) {
            batch.delete(d.ref);
          }
          try {
            await batch.commit();
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `users/${uid}/${sub}`);
          }
        }
      }

      try {
        await deleteDoc(doc(db, 'users', uid));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
      }

      try {
        await fbUser.delete();
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/requires-recent-login') {
          try {
            await reauthenticateWithPopup(fbUser, googleProvider);
            await fbUser.delete();
          } catch {
            await signOut(auth).catch(() => {});
          }
        } else {
          await signOut(auth).catch(() => {});
        }
      }

      clearStoreCache();
      return { ok: true, message: 'Google account workspace permanently deleted.' } as T;
    }

    try {
      window.localStorage.removeItem(DEMO_STORAGE_KEY);
    } catch {
      // ignore
    }
    deactivateDemoMode();
    clearStoreCache();
    return { ok: true, message: 'Demo workspace permanently deleted.' } as T;
  }

  throw new Error(`Unsupported workspace operation: ${method} ${pathname}`);
}
