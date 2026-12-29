/** Notifications — new assignments, approvals, rejections and payment updates for this officer. */
import { useMemo, useState } from 'preact/hooks';
import { notificationApi } from '../api';
import EmptyState from '../components/EmptyState';
import { errorText, text, timeAgo } from '../lib/format';
import { useDco } from '../state/useDco';
import type { DcoNotification, TabId } from '../types';

const FILTERS = ['all', 'unread', 'read'] as const;
const idOf = (n: DcoNotification): string => String(n._id || n.id || '');
const iconOf = (type: string): string => {
  if (/assign/.test(type)) return 'fa-clipboard-list';
  if (/approved|completed/.test(type)) return 'fa-circle-check';
  if (/reject|declin/.test(type)) return 'fa-circle-xmark';
  if (/token|payment|payout/.test(type)) return 'fa-coins';
  if (/support|ticket/.test(type)) return 'fa-headset';
  return 'fa-bell';
};
/** Where a notification leads, when it is about something in this dashboard. */
const destinationOf = (n: DcoNotification): { tab: TabId; label: string } | null => {
  const type = text(n.type).toLowerCase();
  const title = text(n.title).toLowerCase();
  if (/assign/.test(type) || /assignment/.test(title)) return { tab: 'assignments', label: 'Open Assignments' };
  if (/submission|approved|reject/.test(`${type} ${title}`)) return { tab: 'finance', label: 'Open Submission History' };
  if (/token|payment|payout/.test(type)) return { tab: 'finance', label: 'Open Finance' };
  if (/support|ticket/.test(type)) return { tab: 'support', label: 'Open Support' };
  return null;
};

export default function NotificationsTab(_props: { active: boolean }) {
  const { data, failed, reload, toast, goTab } = useDco();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const notifications = data.notifications;
  const unread = notifications.filter((n) => !n.read).length;
  const visible = useMemo(() => notifications.filter((n) => (filter === 'all' ? true : filter === 'unread' ? !n.read : !!n.read)), [notifications, filter]);

  const act = async (work: () => Promise<unknown>, failure: string) => {
    try { await work(); await reload(['notifications']); } catch (error) { toast(errorText(error, failure), 'error'); }
  };

  return (
    <div class="card">
      <div class="card-title" style="justify-content:space-between;">
        <span><i class="fas fa-bell" aria-hidden="true"></i> Notifications {unread > 0 ? <span class="unread-pill">{unread}</span> : null}</span>
        {unread > 0 ? <button type="button" class="btn btn-sm btn-outline" onClick={() => { void act(() => notificationApi.readAll(), 'Notifications could not be marked as read.'); }}>Mark All Read</button> : null}
      </div>
      <div class="filter-bar" role="group" aria-label="Filter notifications">
        {FILTERS.map((id) => <button type="button" key={id} class={`filter-btn${filter === id ? ' active' : ''}`} aria-pressed={filter === id} onClick={() => setFilter(id)}>{id.charAt(0).toUpperCase() + id.slice(1)}</button>)}
      </div>
      {failed.includes('notifications') && !notifications.length ? <EmptyState tone="error" title="Notifications could not be loaded" onRetry={() => { void reload(['notifications']); }} />
        : visible.length === 0 ? <EmptyState icon="fa-bell-slash" title="No notifications" hint="Assignments, approvals and payment updates will appear here." />
        : visible.map((n) => {
          const id = idOf(n);
          const open = expanded === id;
          const body = text(n.message || n.body) || '—';
          const destination = destinationOf(n);
          return (
            <div key={id} class={`notif-item ${!n.read ? 'unread' : ''}`}>
              <div class="notif-item-row">
                <button type="button" class="notif-item-main" aria-expanded={open} onClick={() => { setExpanded(open ? null : id); if (!n.read && id) void act(() => notificationApi.read(id), 'The notification could not be marked as read.'); }}>
                  <span class="notif-icon"><i class={`fas ${iconOf(text(n.type).toLowerCase())}`} aria-hidden="true"></i></span>
                  <span class="notif-body">
                    <span class="notif-type">{(text(n.type) || 'notification').replace(/_/g, ' ').toUpperCase()}{!n.read ? <span class="sr-only"> (unread)</span> : null}</span>
                    {n.title ? <span class="notif-title">{n.title}</span> : null}
                    <span class="notif-msg">{body}</span>
                    <span class="notif-time">{timeAgo(n.created_at)}</span>
                  </span>
                </button>
                <div class="notif-tick-wrap">
                  <span class={`notif-tick ${!n.read ? 'unread' : 'read'}`} aria-hidden="true">{!n.read ? '✓' : '✓✓'}</span>
                  <button type="button" class="notif-del" title="Delete" aria-label="Delete notification" onClick={() => { void act(() => notificationApi.remove(id), 'The notification could not be deleted.'); }}><i class="fas fa-trash" aria-hidden="true"></i></button>
                </div>
              </div>
              {open ? (
                <div class="notif-expanded">{body}
                  {destination ? <button type="button" class="btn btn-sm btn-primary" style="display:flex;margin-top:.65rem;" onClick={() => goTab(destination.tab)}><i class="fas fa-arrow-right" aria-hidden="true"></i> {destination.label}</button> : null}
                </div>
              ) : null}
            </div>
          );
        })}
    </div>
  );
}
