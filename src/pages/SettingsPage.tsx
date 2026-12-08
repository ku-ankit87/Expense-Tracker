import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  Camera,
  CloudCheck,
  Database,
  Download,
  HardDrive,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, getAuthMode } from '../lib/api';
import { auth } from '../lib/firebase';
import { compressAvatarForStorage } from '../lib/imageUtils';
import {
  findVaultAccount,
  removeVaultAccount,
  setPersistedActiveEmail,
  updateVaultCredentials,
  verifySaltedVerifier,
} from '../lib/localVault';
import type {
  CategoryItem,
  NotificationSettings,
  PaymentMethodItem,
  UserProfile,
} from '../types';

interface SettingsPageProps {
  user: UserProfile;
  notifSettings: NotificationSettings;
  categories: CategoryItem[];
  paymentMethods: PaymentMethodItem[];
  onProfileUpdated: (user: UserProfile) => void;
  onNotifSettingsUpdated: (s: NotificationSettings) => void;
  onDataChanged: () => void;
  onAccountDeleted: () => void;
  onToast: (msg: string) => void;
}

export function SettingsPage({
  user,
  notifSettings,
  categories,
  paymentMethods,
  onProfileUpdated,
  onNotifSettingsUpdated,
  onDataChanged,
  onAccountDeleted,
  onToast,
}: SettingsPageProps) {
  const [profileForm, setProfileForm] = useState({
    name: user.name,
    username: user.username || '',
    openingBalance: String(user.openingBalance),
    dailyLimit: String(user.dailyLimit),
    currency: user.currency,
    dateFormat: user.date_format,
    theme: user.theme,
  });

  const [newCat, setNewCat] = useState({ name: '', type: 'expense' as 'expense' | 'income', color: '#059669' });
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [newPm, setNewPm] = useState('');
  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '' });
  const [pinForm, setPinForm] = useState({ currentPassword: '', recoveryPin: '' });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [avatarSaving, setAvatarSaving] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setProfileForm({
      name: user.name,
      username: user.username || '',
      openingBalance: String(user.openingBalance),
      dailyLimit: String(user.dailyLimit),
      currency: user.currency,
      dateFormat: user.date_format,
      theme: user.theme,
    });
  }, [
    user.name,
    user.username,
    user.openingBalance,
    user.dailyLimit,
    user.currency,
    user.date_format,
    user.theme,
  ]);

  const authMode = getAuthMode();
  const isCloudAccount = authMode === 'firebase' || Boolean(auth.currentUser);
  const isServerAccount = authMode === 'server' || user.authProvider === 'password';

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarSaving(true);
    try {
      const avatarUrl = await compressAvatarForStorage(file);
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl }),
      });
      onProfileUpdated(res.user);
      onToast('Profile photo updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to upload profile photo.');
    } finally {
      setAvatarSaving(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setAvatarSaving(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: null }),
      });
      onProfileUpdated(res.user);
      onToast('Profile photo removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to remove profile photo.');
    } finally {
      setAvatarSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const vaultAcc = await findVaultAccount(user.email);
      const matchesVault =
        vaultAcc?.passwordVerifier &&
        (await verifySaltedVerifier(pwdForm.currentPassword, vaultAcc.passwordVerifier));
      const res = await apiFetch<{ message: string }>('/api/profile/change-password', {
        method: 'POST',
        body: JSON.stringify({
          ...pwdForm,
          ...(matchesVault && vaultAcc?.passwordVerifier
            ? { vaultVerifierSecret: vaultAcc.passwordVerifier.hash }
            : {}),
        }),
      });
      await updateVaultCredentials(user.email, { password: pwdForm.newPassword });
      setPwdForm({ currentPassword: '', newPassword: '' });
      onToast(res.message || 'Password updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to change password.');
    }
  };

  const handleUpdatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const vaultAcc = await findVaultAccount(user.email);
      const matchesVault =
        vaultAcc?.passwordVerifier &&
        (await verifySaltedVerifier(pinForm.currentPassword, vaultAcc.passwordVerifier));
      const res = await apiFetch<{ message: string }>('/api/profile/recovery-pin', {
        method: 'POST',
        body: JSON.stringify({
          ...pinForm,
          ...(matchesVault && vaultAcc?.passwordVerifier
            ? { vaultVerifierSecret: vaultAcc.passwordVerifier.hash }
            : {}),
        }),
      });
      await updateVaultCredentials(user.email, { recoveryPin: pinForm.recoveryPin.trim() });
      setPinForm({ currentPassword: '', recoveryPin: '' });
      onToast(res.message || 'Recovery PIN updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update Recovery PIN.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = profileForm.username.trim().toLowerCase();
    if (cleanUsername && !/^[a-z0-9._-]{3,30}$/.test(cleanUsername)) {
      onToast('Username must be 3–30 chars using letters, numbers, ., _, or -.');
      return;
    }
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: profileForm.name,
          ...(cleanUsername ? { username: cleanUsername } : {}),
          openingBalance: Number(profileForm.openingBalance),
          dailyLimit: Number(profileForm.dailyLimit),
          currency: profileForm.currency,
          dateFormat: profileForm.dateFormat,
          theme: profileForm.theme,
        }),
      });
      onProfileUpdated(res.user);
      setProfileForm((p) => ({ ...p, username: res.user.username || p.username }));
      onDataChanged();
      onToast('Profile and preferences saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save profile');
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await apiFetch<{ importedCount: number }>('/api/import/full', {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      onDataChanged();
      onToast(`Restored ${res.importedCount} items from backup.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid backup file.');
    }
  };

  const handleDeleteWholeAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      onToast('Type DELETE to confirm permanent account deletion.');
      return;
    }
    if (isServerAccount && !deletePassword) {
      onToast('Enter your current password to delete your account.');
      return;
    }
    setDeletingAccount(true);
    try {
      const vaultAcc = await findVaultAccount(user.email);
      const matchesVault =
        isServerAccount &&
        vaultAcc?.passwordVerifier &&
        (await verifySaltedVerifier(deletePassword, vaultAcc.passwordVerifier));
      await apiFetch('/api/account/delete', {
        method: 'POST',
        body: JSON.stringify({
          password: deletePassword,
          ...(matchesVault && vaultAcc?.passwordVerifier
            ? { vaultVerifierSecret: vaultAcc.passwordVerifier.hash }
            : {}),
        }),
      });
      await removeVaultAccount(user.email);
      setPersistedActiveEmail(null);
      onAccountDeleted();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete account.');
      setDeletingAccount(false);
    }
  };

  const toggleNotifPref = async (key: keyof NotificationSettings) => {
    const next = {
      ...notifSettings,
      [key]: notifSettings[key] ? 0 : 1,
    };
    const res = await apiFetch<{ notificationSettings: NotificationSettings }>(
      '/api/settings/notifications',
      {
        method: 'PATCH',
        body: JSON.stringify(next),
      }
    );
    onNotifSettingsUpdated(res.notificationSettings);
    onToast('Notification preferences updated.');
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/categories', {
        method: 'POST',
        body: JSON.stringify(newCat),
      });
      setNewCat({ name: '', type: 'expense', color: '#059669' });
      onToast('Category created.');
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create category');
    }
  };

  const handleSaveCategoryEdit = async (cat: CategoryItem) => {
    await apiFetch(`/api/categories/${cat.id}`, {
      method: 'PUT',
      body: JSON.stringify({ name: editingCatName, icon: cat.icon, color: cat.color }),
    });
    setEditingCatId(null);
    onToast('Category renamed.');
    onDataChanged();
  };

  const handleDeleteCategory = async (id: string) => {
    try {
      await apiFetch(`/api/categories/${id}`, { method: 'DELETE' });
      onToast('Category deleted.');
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cannot delete category');
    }
  };

  const handleAddPaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/payment-methods', {
        method: 'POST',
        body: JSON.stringify({ name: newPm }),
      });
      setNewPm('');
      onToast('Payment method added.');
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to add payment method');
    }
  };

  const handleExportFullJson = async () => {
    const data = await apiFetch('/api/export/full');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pennywise-backup-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Account backup downloaded.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Account &amp; Application Settings
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Manage your profile, currency, theme, security, categories, payment methods, and backups
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Profile & Preferences */}
        <form
          onSubmit={handleSaveProfile}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6"
        >
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Profile &amp; Preferences
          </h2>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex items-center gap-3">
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 rounded-xl border border-slate-200 object-cover dark:border-slate-700"
                />
              ) : (
                <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-emerald-600 text-lg font-bold text-white">
                  {user.name.charAt(0).toUpperCase()}
                </span>
              )}
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Profile Photo
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Saved permanently &amp; synced across phone and laptop
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                onChange={handleAvatarUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={avatarSaving}
                onClick={() => avatarInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <Camera className="h-3.5 w-3.5 text-emerald-600" />
                {avatarSaving ? 'Saving...' : user.avatarUrl ? 'Change Photo' : 'Upload Photo'}
              </button>
              {user.avatarUrl && (
                <button
                  type="button"
                  disabled={avatarSaving}
                  onClick={handleRemoveAvatar}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/30"
                >
                  <X className="h-3.5 w-3.5" />
                  Remove
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Full Name
              </label>
              <input
                type="text"
                required
                value={profileForm.name}
                onChange={(e) => setProfileForm((p) => ({ ...p, name: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Username
              </label>
              <div className="relative mt-1">
                <AtSign className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="set_username"
                  value={profileForm.username}
                  onChange={(e) => setProfileForm((p) => ({ ...p, username: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Email (Read-only)
            </label>
            <input
              type="email"
              disabled
              value={user.email}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/50"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Opening Balance (₹)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={profileForm.openingBalance}
                onChange={(e) => setProfileForm((p) => ({ ...p, openingBalance: e.target.value }))}
                className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Daily Spending Limit (₹)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={profileForm.dailyLimit}
                onChange={(e) => setProfileForm((p) => ({ ...p, dailyLimit: e.target.value }))}
                className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Currency
              </label>
              <select
                value={profileForm.currency}
                onChange={(e) =>
                  setProfileForm((p) => ({
                    ...p,
                    currency: e.target.value as UserProfile['currency'],
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Date Format
              </label>
              <select
                value={profileForm.dateFormat}
                onChange={(e) => setProfileForm((p) => ({ ...p, dateFormat: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Theme
              </label>
              <select
                value={profileForm.theme}
                onChange={(e) =>
                  setProfileForm((p) => ({ ...p, theme: e.target.value as 'light' | 'dark' }))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="light">Light Mode</option>
                <option value="dark">Dark Mode</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Save Profile Settings
          </button>
        </form>

        {/* Sync & Notification Preferences */}
        <div className="space-y-6 lg:col-span-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Sync &amp; Account Security
              </h2>
            </div>
            <div className="mt-3 flex items-start gap-3 rounded-xl border border-emerald-200/70 bg-emerald-50/50 p-3.5 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/20">
              {isCloudAccount ? (
                <>
                  <CloudCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      Google Cloud Live Sync Active
                    </div>
                    <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                      Signed in as {user.email}. Changes made on your phone or laptop sync live in real time across every device with permanent cloud storage.
                    </p>
                  </div>
                </>
              ) : isServerAccount ? (
                <>
                  <Database className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      Live Multi-Device Sync Active
                    </div>
                    <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                      Signed in as {user.username ? `@${user.username} (${user.email})` : user.email}. Changes update automatically across open devices without duplicating data.
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      Local Demo Persistence Active
                    </div>
                    <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                      Changes in the Demo Account are saved in this browser. Sign up or connect Google for live cross-device sync.
                    </p>
                  </div>
                </>
              )}
            </div>

            {isServerAccount && (
              <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2 dark:border-slate-800">
                <form onSubmit={handleChangePassword} className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <Lock className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Change Password</span>
                  </div>
                  <input
                    type="password"
                    required
                    placeholder="Current password"
                    value={pwdForm.currentPassword}
                    onChange={(e) => setPwdForm((p) => ({ ...p, currentPassword: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    placeholder="New password (8+ chars)"
                    value={pwdForm.newPassword}
                    onChange={(e) => setPwdForm((p) => ({ ...p, newPassword: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700"
                  >
                    Update Password
                  </button>
                </form>

                <form onSubmit={handleUpdatePin} className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Recovery PIN (4-6 digits)</span>
                  </div>
                  <input
                    type="password"
                    required
                    placeholder="Current password"
                    value={pinForm.currentPassword}
                    onChange={(e) => setPinForm((p) => ({ ...p, currentPassword: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    type="password"
                    required
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="New PIN (4-6 digits)"
                    value={pinForm.recoveryPin}
                    onChange={(e) =>
                      setPinForm((p) => ({
                        ...p,
                        recoveryPin: e.target.value.replace(/\D/g, '').slice(0, 6),
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    Save Recovery PIN
                  </button>
                </form>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Notification Preferences
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
              {(
                [
                  { key: 'notify_budget_80', label: 'Budget reaches 80%' },
                  { key: 'notify_budget_exceeded', label: 'Budget exceeded' },
                  { key: 'notify_upcoming_bills', label: 'Upcoming bill reminders' },
                  { key: 'notify_daily_limit', label: 'Daily spending limit warnings' },
                  { key: 'notify_unusual_spend', label: 'Unusual spending alerts' },
                  { key: 'notify_goal_progress', label: 'Savings goal milestones' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-100 p-2.5 dark:border-slate-800"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(notifSettings[item.key])}
                    onChange={() => toggleNotifPref(item.key)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Custom Categories & Payment Methods + Data Export */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Manage Categories
          </h2>
          <form onSubmit={handleAddCategory} className="mt-3 flex flex-wrap gap-2">
            <input
              type="text"
              required
              placeholder="New category name"
              value={newCat.name}
              onChange={(e) => setNewCat((p) => ({ ...p, name: e.target.value }))}
              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <select
              value={newCat.type}
              onChange={(e) =>
                setNewCat((p) => ({ ...p, type: e.target.value as 'expense' | 'income' }))
              }
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
            <input
              type="color"
              value={newCat.color}
              onChange={(e) => setNewCat((p) => ({ ...p, color: e.target.value }))}
              className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </form>

          <div className="mt-4 max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {categories.map((cat) => (
              <div key={cat.id} className="flex items-center justify-between py-2">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-xs"
                    style={{ backgroundColor: cat.color }}
                  />
                  {editingCatId === cat.id ? (
                    <input
                      type="text"
                      value={editingCatName}
                      onChange={(e) => setEditingCatName(e.target.value)}
                      className="rounded border border-slate-300 px-2 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  ) : (
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {cat.name}
                    </span>
                  )}
                  <span className="text-[11px] text-slate-400">· {cat.type}</span>
                </div>
                <div className="flex items-center gap-1">
                  {editingCatId === cat.id ? (
                    <button
                      type="button"
                      onClick={() => handleSaveCategoryEdit(cat)}
                      className="rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white"
                    >
                      Save
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCatId(cat.id);
                        setEditingCatName(cat.name);
                      }}
                      className="rounded p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(cat.id)}
                    className="rounded p-1 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Payment Methods
            </h2>
            <form onSubmit={handleAddPaymentMethod} className="mt-3 flex gap-2">
              <input
                type="text"
                required
                placeholder="Add payment method"
                value={newPm}
                onChange={(e) => setNewPm(e.target.value)}
                className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Add
              </button>
            </form>
            <div className="mt-3 max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {paymentMethods.map((pm) => (
                <div key={pm.id} className="flex items-center justify-between py-2">
                  <span>{pm.name}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/payment-methods/${pm.id}`, { method: 'DELETE' });
                        onToast('Payment method deleted.');
                        onDataChanged();
                      } catch (err) {
                        onToast(err instanceof Error ? err.message : 'Cannot delete method');
                      }
                    }}
                    className="text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Account Data Backup &amp; Restore
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Export or restore your transaction history, budgets, and savings goals in JSON format.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportFullJson}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <Download className="h-4 w-4 text-emerald-600" />
                Download Backup
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <Upload className="h-4 w-4 text-teal-600" />
                Restore Backup
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportJson}
                className="hidden"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-red-200/80 bg-red-50/40 p-6 dark:border-red-900/50 dark:bg-red-950/20">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400" />
                <h2 className="font-display text-base font-bold text-red-700 dark:text-red-300">
                  Delete Whole Account
                </h2>
              </div>
              {!deleteOpen && (
                <button
                  type="button"
                  onClick={() => setDeleteOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-800 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Account
                </button>
              )}
            </div>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
              Permanently erase your account, profile, transactions, budgets, goals, and settings. This cannot be undone.
            </p>

            {deleteOpen && (
              <form onSubmit={handleDeleteWholeAccount} className="mt-4 space-y-2.5 border-t border-red-200/70 pt-3 dark:border-red-900/40">
                {isServerAccount && (
                  <input
                    type="password"
                    required
                    placeholder="Enter current password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    className="w-full rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs dark:border-red-800 dark:bg-slate-900"
                  />
                )}
                <input
                  type="text"
                  required
                  placeholder='Type "DELETE" to confirm'
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  className="w-full rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs dark:border-red-800 dark:bg-slate-900"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={deletingAccount}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{deletingAccount ? 'Deleting...' : 'Permanently Delete'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteOpen(false);
                      setDeletePassword('');
                      setDeleteConfirmText('');
                    }}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
