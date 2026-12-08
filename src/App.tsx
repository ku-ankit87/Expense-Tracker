/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  CalendarDays,
  Camera,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu,
  Moon,
  PiggyBank,
  Plus,
  Search,
  Settings,
  Sliders,
  Sparkles,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { AuthScreen } from './components/AuthScreen';
import { InteractiveBackground } from './components/InteractiveBackground';
import { TransactionModal } from './components/TransactionModal';
import { compressAvatarForStorage } from './lib/imageUtils';
import {
  apiFetch,
  getAuthMode,
  restoreServerSessionFromVault,
  setAuthMode,
  setAuthToken,
  subscribeServerSyncEvents,
  syncServerWorkspaceSnapshot,
} from './lib/api';
import { auth } from './lib/firebase';
import {
  clearStoreCache,
  deactivateDemoMode,
  ensureFirebaseUserWorkspace,
  getWorkspaceSignatureSnapshot,
  isDemoModeActive,
  subscribeFirebaseWorkspace,
} from './lib/firestoreStore';
import { requestPersistentBrowserStorage, setPersistedActiveEmail } from './lib/localVault';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { BudgetsPage } from './pages/BudgetsPage';
import { CalendarPage } from './pages/CalendarPage';
import { DashboardPage } from './pages/DashboardPage';
import { InsightsPage } from './pages/InsightsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SavingsPage } from './pages/SavingsPage';
import { SettingsPage } from './pages/SettingsPage';
import { TransactionsPage } from './pages/TransactionsPage';
import type {
  AnalyticsResponse,
  CategoryItem,
  DashboardResponse,
  DatePeriod,
  NavSection,
  NotificationItem,
  NotificationSettings,
  PaymentMethodItem,
  TransactionItem,
  UserProfile,
} from './types';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'transactions', label: 'Transactions', icon: ListOrdered },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'budgets', label: 'Budgets', icon: Sliders },
  { id: 'savings', label: 'Savings Goals', icon: PiggyBank },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
  { id: 'insights', label: 'AI Insights', icon: Sparkles },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function isSameUserProfile(a: UserProfile | null, b: UserProfile | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.name === b.name &&
    (a.username ?? null) === (b.username ?? null) &&
    a.email === b.email &&
    (a.avatarUrl ?? null) === (b.avatarUrl ?? null) &&
    a.currency === b.currency &&
    a.date_format === b.date_format &&
    a.theme === b.theme &&
    a.openingBalance === b.openingBalance &&
    a.dailyLimit === b.dailyLimit
  );
}

function isSameNotifSettings(a: NotificationSettings, b: NotificationSettings): boolean {
  return (
    a.notify_budget_80 === b.notify_budget_80 &&
    a.notify_budget_exceeded === b.notify_budget_exceeded &&
    a.notify_upcoming_bills === b.notify_upcoming_bills &&
    a.notify_daily_limit === b.notify_daily_limit &&
    a.notify_unusual_spend === b.notify_unusual_spend &&
    a.notify_goal_progress === b.notify_goal_progress
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [notifSettings, setNotifSettings] = useState<NotificationSettings>({
    notify_budget_80: 1,
    notify_budget_exceeded: 1,
    notify_upcoming_bills: 1,
    notify_daily_limit: 1,
    notify_unusual_spend: 1,
    notify_goal_progress: 1,
  });

  const setUserIfChanged = useCallback((next: UserProfile | null) => {
    setUser((prev) => (isSameUserProfile(prev, next) ? prev : next));
  }, []);

  const setNotifSettingsIfChanged = useCallback((next: NotificationSettings) => {
    setNotifSettings((prev) => (isSameNotifSettings(prev, next) ? prev : next));
  }, []);

  const [section, setSection] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  // Dashboard / Analytics shared state
  const [period, setPeriod] = useState<DatePeriod>('month');
  const [customStart, setCustomStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [dashLoading, setDashLoading] = useState(false);
  const [budgetSaving, setBudgetSaving] = useState(false);

  // Shared metadata
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);

  // Quick search
  const [globalSearch, setGlobalSearch] = useState('');

  // Transaction Modal
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txModalType, setTxModalType] = useState<'expense' | 'income'>('expense');
  const [editingTx, setEditingTx] = useState<TransactionItem | null>(null);

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);

  const bootDoneRef = useRef(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const headerAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const lastForegroundSyncRef = useRef(0);

  // Sync dark mode class on <html>
  useEffect(() => {
    const isDark = user?.theme === 'dark';
    document.documentElement.classList.toggle('dark', Boolean(isDark));
  }, [user?.theme]);

  useEffect(() => {
    void requestPersistentBrowserStorage();
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      try {
        if (fbUser) {
          setAuthMode('firebase');
          deactivateDemoMode();
          setPersistedActiveEmail(fbUser.email || null);
          const ws = await ensureFirebaseUserWorkspace(fbUser);
          setUserIfChanged(ws.user);
          setNotifSettingsIfChanged(ws.notificationSettings);
          return;
        }

        if (bootDoneRef.current && (getAuthMode() === 'server' || getAuthMode() === 'demo')) {
          return;
        }

        if (!isDemoModeActive()) {
          // Check persistent server session via stored Bearer token / cookie
          try {
            setAuthMode('server');
            const res = await apiFetch<{
              user: UserProfile;
              notificationSettings: NotificationSettings;
            }>('/api/auth/me');
            setUserIfChanged(res.user);
            setNotifSettingsIfChanged(res.notificationSettings);
            setPersistedActiveEmail(res.user.email);
            void syncServerWorkspaceSnapshot();
            return;
          } catch {
            // If server DB restarted or session expired, restore workspace from client vault
            const restored = await restoreServerSessionFromVault();
            if (restored) {
              setUserIfChanged(restored.user);
              setNotifSettingsIfChanged(restored.notificationSettings);
              return;
            }
          }
        }

        if (isDemoModeActive()) {
          setAuthMode('demo');
          const res = await apiFetch<{
            user: UserProfile;
            notificationSettings: NotificationSettings;
          }>('/api/auth/me');
          setUserIfChanged(res.user);
          setNotifSettingsIfChanged(res.notificationSettings);
        } else {
          setAuthToken(null);
          setAuthMode(null);
          setPersistedActiveEmail(null);
          clearStoreCache();
          setUser(null);
        }
      } catch (err) {
        console.error('Auth restore error:', err);
        setAuthToken(null);
        setAuthMode(null);
        setPersistedActiveEmail(null);
        setUser(null);
      } finally {
        bootDoneRef.current = true;
        setBooting(false);
      }
    });
    return () => unsubscribe();
  }, [setUserIfChanged, setNotifSettingsIfChanged]);

  const userId = user?.id ?? null;

  const loadMetadata = useCallback(async () => {
    if (!userId) return;
    const [catRes, pmRes, notifRes] = await Promise.all([
      apiFetch<{ categories: CategoryItem[] }>('/api/categories'),
      apiFetch<{ paymentMethods: PaymentMethodItem[] }>('/api/payment-methods'),
      apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
    ]);
    setCategories(catRes.categories);
    setPaymentMethods(pmRes.paymentMethods);
    setNotifications(notifRes.notifications);
  }, [userId]);

  const loadDashboardAndAnalytics = useCallback(async () => {
    if (!userId) return;
    setDashLoading(true);
    try {
      const qs = new URLSearchParams({ period });
      if (period === 'custom') {
        qs.set('start', customStart);
        qs.set('end', customEnd);
      }
      const [dRes, aRes] = await Promise.all([
        apiFetch<DashboardResponse>(`/api/dashboard?${qs.toString()}`),
        apiFetch<AnalyticsResponse>(`/api/analytics?${qs.toString()}`),
      ]);
      setDashboard(dRes);
      setAnalytics(aRes);
    } finally {
      setDashLoading(false);
    }
  }, [userId, period, customStart, customEnd]);

  useEffect(() => {
    if (userId) {
      void loadMetadata();
      void loadDashboardAndAnalytics();
    }
  }, [userId, refreshKey, loadMetadata, loadDashboardAndAnalytics]);

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  // Real-time cross-device sync (Cloud Firestore onSnapshot OR Server SSE stream)
  useEffect(() => {
    if (!userId) return;
    const mode = getAuthMode();

    if (mode === 'firebase' && auth.currentUser?.uid) {
      const uid = auth.currentUser.uid;
      const unsubFirebase = subscribeFirebaseWorkspace(uid, (snapshot) => {
        setUserIfChanged(snapshot.user);
        setNotifSettingsIfChanged(snapshot.notificationSettings);
        triggerRefresh();
      });
      let activeRefresh = true;
      let hiddenAt = 0;
      const syncIfNeeded = (forceNow: boolean) => {
        if (document.visibilityState !== 'visible' || auth.currentUser?.uid !== uid) return;
        const now = Date.now();
        if (!forceNow && now - lastForegroundSyncRef.current < 60000) return;
        lastForegroundSyncRef.current = now;
        const prevSig = getWorkspaceSignatureSnapshot();
        void ensureFirebaseUserWorkspace(auth.currentUser, true)
          .then((ws) => {
            if (!activeRefresh) return;
            setUserIfChanged(ws.user);
            setNotifSettingsIfChanged(ws.notificationSettings);
            const nextSig = getWorkspaceSignatureSnapshot();
            if (prevSig !== nextSig) {
              triggerRefresh();
            }
          })
          .catch(() => {});
      };
      const onVisibilityChange = () => {
        if (document.visibilityState === 'hidden') {
          hiddenAt = Date.now();
          return;
        }
        const awayMs = hiddenAt > 0 ? Date.now() - hiddenAt : 0;
        if (awayMs > 60000) {
          syncIfNeeded(true);
        }
      };
      const onOnline = () => syncIfNeeded(true);
      window.addEventListener('online', onOnline);
      document.addEventListener('visibilitychange', onVisibilityChange);
      return () => {
        activeRefresh = false;
        unsubFirebase();
        window.removeEventListener('online', onOnline);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      };
    }

    if (mode === 'server') {
      return subscribeServerSyncEvents(() => {
        apiFetch<{ user: UserProfile; notificationSettings: NotificationSettings }>('/api/auth/me')
          .then((res) => {
            setUserIfChanged(res.user);
            setNotifSettingsIfChanged(res.notificationSettings);
            void syncServerWorkspaceSnapshot();
            triggerRefresh();
          })
          .catch(() => {});
      });
    }

    return undefined;
  }, [userId, triggerRefresh, setUserIfChanged, setNotifSettingsIfChanged]);

  // Close profile menu when clicking anywhere outside or pressing Escape
  useEffect(() => {
    if (!profileMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (profileMenuRef.current && target && !profileMenuRef.current.contains(target)) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen]);

  const handleHeaderAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarUploading(true);
    try {
      const avatarUrl = await compressAvatarForStorage(file);
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl }),
      });
      setUser(res.user);
      setProfileMenuOpen(false);
      showToast('Profile photo updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to upload profile photo.');
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleUpdateMonthlyBudget = async (newAmount: number) => {
    setBudgetSaving(true);
    try {
      await apiFetch('/api/budgets/monthly', {
        method: 'PUT',
        body: JSON.stringify({ amount: newAmount }),
      });
      await Promise.all([loadDashboardAndAnalytics(), loadMetadata()]);
      showToast(`Monthly budget updated to ₹${newAmount.toLocaleString('en-IN')}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update budget');
    } finally {
      setBudgetSaving(false);
    }
  };

  const handleToggleTheme = async () => {
    if (!user) return;
    const nextTheme = user.theme === 'dark' ? 'light' : 'dark';
    const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({ theme: nextTheme }),
    });
    setUser(res.user);
  };

  const handleLogout = async () => {
    if (getAuthMode() === 'server') {
      await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    }
    setAuthToken(null);
    setAuthMode(null);
    setPersistedActiveEmail(null);
    deactivateDemoMode();
    clearStoreCache();
    if (auth.currentUser) {
      await signOut(auth).catch(() => {});
    }
    setProfileMenuOpen(false);
    setAccountModalOpen(false);
    setUser(null);
    setDashboard(null);
    setAnalytics(null);
    setCategories([]);
    setPaymentMethods([]);
    setNotifications([]);
    setSection('dashboard');
  };

  if (booting) {
    return (
      <div className="relative flex min-h-screen items-center justify-center text-xs font-medium text-slate-600 dark:text-slate-300">
        <InteractiveBackground />
        <span className="relative z-10">Loading PennyWise...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="relative min-h-screen text-slate-900 dark:text-slate-100">
        <InteractiveBackground />
        <AuthScreen
          onSuccess={(loggedInUser) => {
            setUserIfChanged(loggedInUser);
            setSection('dashboard');
            apiFetch<{ user: UserProfile; notificationSettings: NotificationSettings }>(
              '/api/auth/me'
            )
              .then((res) => {
                setUserIfChanged(res.user);
                setNotifSettingsIfChanged(res.notificationSettings);
              })
              .catch(() => {});
            showToast(`Welcome, ${loggedInUser.name}!`);
          }}
        />
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            role="status"
            className="fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg dark:bg-emerald-600"
          >
            {toast}
          </motion.div>
        )}
      </div>
    );
  }

  const unreadNotifications = notifications.filter((n) => !n.is_read).length;

  const renderSidebarLinks = (mobile = false) => (
    <nav className="flex-1 space-y-1 px-3 py-4">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = section === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setSection(item.id);
              if (mobile) setMobileDrawerOpen(false);
            }}
            title={sidebarCollapsed && !mobile ? item.label : undefined}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              active
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {(!sidebarCollapsed || mobile) && (
              <span className="flex-1 text-left">{item.label}</span>
            )}
            {(!sidebarCollapsed || mobile) &&
              item.id === 'notifications' &&
              unreadNotifications > 0 && (
                <span className="font-mono-num text-[11px] font-bold">
                  {unreadNotifications}
                </span>
              )}
          </button>
        );
      })}
    </nav>
  );

  return (
      <div className="relative min-h-screen text-slate-900 dark:text-slate-100 flex">
        <InteractiveBackground />
        {/* Desktop Sidebar */}
        <aside
          className={`no-print relative z-20 hidden lg:flex flex-col border-r border-slate-200/90 bg-white/95 transition-[width] duration-150 dark:border-slate-800/90 dark:bg-slate-900/95 ${
            sidebarCollapsed ? 'w-18' : 'w-60'
          } shrink-0`}
        >
          <div className="flex h-16 items-center justify-between border-b border-slate-100 px-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSection('dashboard')}
              className="flex items-center gap-2.5 overflow-hidden"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white shrink-0">
                <Wallet className="h-4 w-4" />
              </div>
              {!sidebarCollapsed && (
                <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                  PennyWise
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              {sidebarCollapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          </div>

          {renderSidebarLinks(false)}

          <div className="border-t border-slate-100 p-3 dark:border-slate-800">
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span>Sign Out</span>}
            </button>
          </div>
        </aside>

      {/* Mobile Navigation Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-white dark:bg-slate-900 h-full border-r border-slate-200 dark:border-slate-800">
            <div className="flex h-16 items-center justify-between border-b border-slate-100 px-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
                  <Wallet className="h-4 w-4" />
                </div>
                <span className="font-display text-base font-bold">PennyWise</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close navigation drawer"
                className="rounded-lg p-1.5 text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSidebarLinks(true)}
            <div className="border-t border-slate-100 p-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  handleLogout();
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        {/* Top Navigation Bar */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200/90 bg-white/95 px-4 dark:border-slate-800/90 dark:bg-slate-900/95 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open menu"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSection('transactions');
              }}
              className="relative hidden sm:block w-64 md:w-80"
            >
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search transactions..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-xs text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </form>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditingTx(null);
                setTxModalType('expense');
                setTxModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-transform hover:bg-emerald-700 active:scale-[0.98] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Add Expense</span>
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="Toggle light or dark theme"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {user.theme === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setSection('notifications')}
              aria-label="Notifications"
              className="relative rounded-lg border border-slate-200 p-2 text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 && (
                <span className="font-mono-num absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                  {unreadNotifications}
                </span>
              )}
            </button>

            <div ref={profileMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                aria-label="Account menu"
                onClick={() => setProfileMenuOpen((o) => !o)}
                className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.name}
                    referrerPolicy="no-referrer"
                    className="h-6 w-6 rounded-md object-cover"
                  />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-600 text-[11px] font-bold text-white">
                    {user.name.charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="hidden md:inline max-w-28 truncate">{user.name}</span>
              </button>

              <input
                ref={headerAvatarInputRef}
                type="file"
                accept="image/*"
                onChange={handleHeaderAvatarSelected}
                className="hidden"
              />

              {profileMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                >
                  <div className="flex items-center gap-2.5 border-b border-slate-100 px-3 py-2 text-xs dark:border-slate-800">
                    {user.avatarUrl ? (
                      <img
                        src={user.avatarUrl}
                        alt={user.name}
                        referrerPolicy="no-referrer"
                        className="h-9 w-9 shrink-0 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                      />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-xs font-bold text-white">
                        {user.name.charAt(0).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        {user.username ? `@${user.username}` : user.name}
                      </div>
                      <div className="truncate text-[11px] text-slate-400">{user.email}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={avatarUploading}
                    onClick={() => headerAvatarInputRef.current?.click()}
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Camera className="h-3.5 w-3.5 text-emerald-600" />
                    {avatarUploading
                      ? 'Uploading Photo...'
                      : user.avatarUrl
                        ? 'Change Profile Photo'
                        : 'Upload Profile Photo'}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setSection('settings');
                      setProfileMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    Profile &amp; Settings
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountModalOpen(true);
                      setProfileMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    Switch / Register Account
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Active View Content */}
        <main className="mx-auto w-full max-w-[1360px] flex-1 p-4 sm:p-6">
          <div key={section}>
          {section === 'dashboard' && (
            <DashboardPage
              user={user}
              dashboard={dashboard}
              analytics={analytics}
              loading={dashLoading}
              period={period}
              customStart={customStart}
              customEnd={customEnd}
              onChangePeriod={setPeriod}
              onChangeCustomRange={(s, e) => {
                setCustomStart(s);
                setCustomEnd(e);
              }}
              onUpdateMonthlyBudget={handleUpdateMonthlyBudget}
              budgetSaving={budgetSaving}
              onAddTransaction={(t) => {
                setEditingTx(null);
                setTxModalType(t);
                setTxModalOpen(true);
              }}
              onEditTransaction={(tx) => {
                setEditingTx(tx);
                setTxModalOpen(true);
              }}
              onNavigate={setSection}
            />
          )}

          {section === 'transactions' && (
            <TransactionsPage
              user={user}
              categories={categories}
              paymentMethods={paymentMethods}
              refreshKey={refreshKey}
              externalSearch={globalSearch}
              onAddTransaction={(t) => {
                setEditingTx(null);
                setTxModalType(t);
                setTxModalOpen(true);
              }}
              onEditTransaction={(tx) => {
                setEditingTx(tx);
                setTxModalOpen(true);
              }}
              onDataChanged={triggerRefresh}
              onToast={showToast}
            />
          )}

          {section === 'analytics' && (
            <AnalyticsPage user={user} analytics={analytics} categories={categories} />
          )}

          {section === 'budgets' && (
            <BudgetsPage
              user={user}
              categories={categories}
              monthlySpent={dashboard?.summary.spent ?? 0}
              monthlyBudget={dashboard?.summary.monthlyBudget ?? 30000}
              refreshKey={refreshKey}
              onUpdateMonthlyBudget={handleUpdateMonthlyBudget}
              budgetSaving={budgetSaving}
              onDataChanged={triggerRefresh}
              onToast={showToast}
            />
          )}

          {section === 'savings' && (
            <SavingsPage
              user={user}
              categories={categories}
              refreshKey={refreshKey}
              onDataChanged={triggerRefresh}
              onToast={showToast}
            />
          )}

          {section === 'calendar' && <CalendarPage user={user} refreshKey={refreshKey} />}

          {section === 'reports' && <ReportsPage user={user} refreshKey={refreshKey} />}

          {section === 'insights' && (
            <InsightsPage
              categories={categories}
              paymentMethods={paymentMethods}
              refreshKey={refreshKey}
              onDataChanged={triggerRefresh}
              onToast={showToast}
            />
          )}

          {section === 'notifications' && (
            <NotificationsPage
              notifications={notifications}
              onRefresh={loadMetadata}
              onNavigate={setSection}
              onToast={showToast}
            />
          )}

          {section === 'settings' && (
            <SettingsPage
              user={user}
              notifSettings={notifSettings}
              categories={categories}
              paymentMethods={paymentMethods}
              onProfileUpdated={setUser}
              onNotifSettingsUpdated={setNotifSettings}
              onDataChanged={triggerRefresh}
              onAccountDeleted={() => {
                setAuthToken(null);
                setAuthMode(null);
                setPersistedActiveEmail(null);
                deactivateDemoMode();
                clearStoreCache();
                setProfileMenuOpen(false);
                setAccountModalOpen(false);
                setUser(null);
                setDashboard(null);
                setAnalytics(null);
                setCategories([]);
                setPaymentMethods([]);
                setNotifications([]);
                setSection('dashboard');
                showToast('Account and all data permanently deleted.');
              }}
              onToast={showToast}
            />
          )}
          </div>
        </main>
      </div>

      {/* Add / Edit Transaction Modal */}
      <TransactionModal
        open={txModalOpen}
        initialType={txModalType}
        editing={editingTx}
        categories={categories}
        paymentMethods={paymentMethods}
        onClose={() => setTxModalOpen(false)}
        onSaved={(msg) => {
          showToast(msg);
          triggerRefresh();
        }}
      />

      {/* Optional Account Switcher Modal */}
      {accountModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="relative max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl">
            <button
              type="button"
              onClick={() => setAccountModalOpen(false)}
              aria-label="Close account switcher"
              className="absolute right-4 top-4 z-10 rounded-lg bg-white/95 p-1.5 text-slate-600 shadow-xs hover:text-slate-900 dark:bg-slate-800/95 dark:text-slate-300"
            >
              <X className="h-5 w-5" />
            </button>
            <AuthScreen
              embedded
              onSuccess={(loggedInUser) => {
                setUserIfChanged(loggedInUser);
                setAccountModalOpen(false);
                setSection('dashboard');
                triggerRefresh();
                showToast(`Switched to ${loggedInUser.name}`);
              }}
            />
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg dark:bg-emerald-600"
        >
          {toast}
        </motion.div>
      )}
    </div>
  );
}
