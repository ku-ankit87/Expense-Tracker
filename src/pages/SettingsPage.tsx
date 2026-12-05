import { useState } from 'react';
import { Download, KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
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
  onToast,
}: SettingsPageProps) {
  const [profileForm, setProfileForm] = useState({
    name: user.name,
    openingBalance: String(user.openingBalance),
    dailyLimit: String(user.dailyLimit),
    currency: user.currency,
    dateFormat: user.date_format,
    theme: user.theme,
  });

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
  });

  const [newCat, setNewCat] = useState({ name: '', type: 'expense' as 'expense' | 'income', color: '#059669' });
  const [editingCatId, setEditingCatId] = useState<number | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [newPm, setNewPm] = useState('');

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: profileForm.name,
          openingBalance: Number(profileForm.openingBalance),
          dailyLimit: Number(profileForm.dailyLimit),
          currency: profileForm.currency,
          dateFormat: profileForm.dateFormat,
          theme: profileForm.theme,
        }),
      });
      onProfileUpdated(res.user);
      onDataChanged();
      onToast('Profile and preferences saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save profile');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/profile/change-password', {
        method: 'POST',
        body: JSON.stringify(passwordForm),
      });
      setPasswordForm({ currentPassword: '', newPassword: '' });
      onToast('Password changed successfully.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not change password');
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

  const handleDeleteCategory = async (id: number) => {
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
                Email (Read-only)
              </label>
              <input
                type="email"
                disabled
                value={user.email}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/50"
              />
            </div>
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

        {/* Password & Notification Preferences */}
        <div className="space-y-6 lg:col-span-6">
          <form
            onSubmit={handleChangePassword}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-emerald-600" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Change Password
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="password"
                required
                placeholder="Current password"
                value={passwordForm.currentPassword}
                onChange={(e) =>
                  setPasswordForm((p) => ({ ...p, currentPassword: e.target.value }))
                }
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="New password (min 8 chars)"
                value={passwordForm.newPassword}
                onChange={(e) => setPasswordForm((p) => ({ ...p, newPassword: e.target.value }))}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-emerald-600"
            >
              Update Password
            </button>
          </form>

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
              Account Data Export
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Download your full transaction history, budgets, and savings goals in JSON format.
            </p>
            <button
              type="button"
              onClick={handleExportFullJson}
              className="mt-3 inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <Download className="h-4 w-4 text-emerald-600" />
              Download Full JSON Backup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
