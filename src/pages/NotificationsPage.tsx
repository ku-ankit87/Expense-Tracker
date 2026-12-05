import { AlertTriangle, Bell, Check, CheckCheck, Info, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { NavSection, NotificationItem } from '../types';

interface NotificationsPageProps {
  notifications: NotificationItem[];
  onRefresh: () => void;
  onNavigate: (section: NavSection) => void;
  onToast: (msg: string) => void;
}

export function NotificationsPage({
  notifications,
  onRefresh,
  onNavigate,
  onToast,
}: NotificationsPageProps) {
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const markRead = async (id: number) => {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    onRefresh();
  };

  const markAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    onToast('All notifications marked as read.');
    onRefresh();
  };

  const deleteNotif = async (id: number) => {
    await apiFetch(`/api/notifications/${id}`, { method: 'DELETE' });
    onToast('Notification deleted.');
    onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Notifications &amp; Alerts
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {unreadCount} unread alerts · Budget warnings, bill reminders, and goal milestones
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            Alert Preferences
          </button>
          <button
            type="button"
            onClick={markAllRead}
            disabled={unreadCount === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            <CheckCheck className="h-4 w-4" />
            Mark All Read
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {notifications.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
            <Bell className="mx-auto h-7 w-7 text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
              You&apos;re all caught up
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Alerts for 80% budget thresholds, daily limits, and upcoming bills appear here.
            </p>
          </div>
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              className={`flex flex-wrap items-start justify-between gap-4 rounded-xl border p-4 transition-colors ${
                n.is_read
                  ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  : 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5 shrink-0">
                  {n.severity === 'danger' || n.severity === 'warning' ? (
                    <AlertTriangle
                      className={`h-4 w-4 ${
                        n.severity === 'danger' ? 'text-red-600' : 'text-amber-600'
                      }`}
                    />
                  ) : (
                    <Info className="h-4 w-4 text-emerald-600" />
                  )}
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">{n.title}</div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                  <span className="mt-1 block text-[11px] text-slate-400">
                    {new Date(n.created_at).toLocaleString()}
                    {!n.is_read ? ' · Unread' : ''}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {!n.is_read && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => deleteNotif(n.id)}
                  aria-label="Delete notification"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
