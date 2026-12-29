/** NotificationsTab — agreement answers, stats request updates and platform notices for the manager. */
import { useMemo, useState } from 'preact/hooks';
import { cmApi } from '../api';
import EmptyState from '../components/EmptyState';
import SubTabs from '../components/SubTabs';
import { timeAgo } from '../lib/format';
import { useDashboard } from '../state/useContentManager';
import type { CmNotification } from '../types';

type Filter = 'all' | 'unread' | 'agreements' | 'stats';

const idOf = (n: CmNotification) => String(n._id || n.id || '');
const isAgreement = (n: CmNotification) => String(n.type || '').includes('contract');
const isStats = (n: CmNotification) => String(n.type || '').includes('stats');
const iconOf = (n: CmNotification) => (isAgreement(n) ? 'fa-file-signature' : isStats(n) ? 'fa-futbol' : String(n.type || '').includes('token') ? 'fa-coins' : 'fa-bell');
const matches = (n: CmNotification, filter: Filter) =>
  filter === 'all' || (filter === 'unread' && !n.read) || (filter === 'agreements' && isAgreement(n)) || (filter === 'stats' && isStats(n));

export default function NotificationsTab() {
  const { data, failed, reload, patch, toast, goTab } = useDashboard();
  const { notifications } = data;
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const unread = notifications.filter((n) => !n.read).length;
  const visible = useMemo(() => notifications.filter((n) => matches(n, filter)), [notifications, filter]);

  const markRead = async (id: string) => {
    patch((current) => ({ notifications: current.notifications.map((n) => (idOf(n) === id ? { ...n, read: true } : n)) }));
    try { await cmApi.markNotificationRead(id); } catch { void reload(['notifications']); }
  };
  const markAllRead = async () => {
    patch((current) => ({ notifications: current.notifications.map((n) => ({ ...n, read: true })) }));
    try { await cmApi.markAllNotificationsRead(); }
    catch { toast('Notifications could not be marked as read.', 'error'); void reload(['notifications']); }
  };

  return (
    <div class="card">
      <div class="card-title" style="justify-content:space-between;">
        <span><i class="fas fa-bell" aria-hidden="true"></i> Notifications {unread > 0 ? <span class="count-pill">{unread}</span> : null}</span>
        <span class="row">
          {unread > 0 ? <button type="button" class="btn btn-sm btn-outline" onClick={() => { void markAllRead(); }}>Mark all read</button> : null}
          <button type="button" class="btn btn-sm btn-outline" aria-label="Refresh notifications" title="Refresh" onClick={() => { void reload(['notifications']); }}><i class="fas fa-rotate-right" aria-hidden="true"></i></button>
        </span>
      </div>
      <SubTabs label="Filter notifications" className="notification-filter-tabs" active={filter} onChange={setFilter} items={[
        { id: 'all', label: 'All' }, { id: 'unread', label: 'Unread', badge: unread },
        { id: 'agreements', label: 'Agreements' }, { id: 'stats', label: 'Stats requests' },
      ]} />
      {failed.includes('notifications') && !notifications.length
        ? <EmptyState tone="error" title="Notifications could not be loaded" hint="Check your connection and try again." onRetry={() => { void reload(['notifications']); }} />
        : visible.length === 0
          ? <EmptyState icon="fa-bell-slash" title={notifications.length ? 'Nothing in this view' : 'No notifications yet'} hint={notifications.length ? undefined : 'Answers to your agreements and updates on your stats requests appear here.'} />
          : visible.map((n) => {
            const id = idOf(n);
            const open = expanded === id;
            const text = n.message || n.body || '—';
            return (
              <div key={id} class={`notif-item ${!n.read ? 'unread' : ''}`}>
                <div class="notif-item-row">
                  <button type="button" class="notif-item-main" aria-expanded={open} onClick={() => { setExpanded(open ? null : id); if (!n.read && id) void markRead(id); }}>
                    <span class="notif-icon"><i class={`fas ${iconOf(n)}`} aria-hidden="true"></i></span>
                    <span class="notif-body">
                      <span class="notif-type">{String(n.title || n.type || 'notification').replace(/_/g, ' ').toUpperCase()}{!n.read ? <span class="sr-only"> (unread)</span> : null}</span>
                      <span class="notif-msg">{text}</span>
                      <span class="notif-time">{timeAgo(n.created_at || n.timestamp)}</span>
                    </span>
                  </button>
                  <div class="notif-tick-wrap"><span class={`notif-tick ${!n.read ? 'unread' : 'read'}`} aria-hidden="true">{!n.read ? '✓' : '✓✓'}</span></div>
                </div>
                {open ? (
                  <div class="notif-expanded">{text}
                    {n.reference_id ? <div class="pd-muted" style="margin-top:.35rem;">Reference: <span class="cm-mono">{n.reference_id}</span></div> : null}
                    {isStats(n) ? <button type="button" class="btn btn-sm btn-primary" style="display:block;margin-top:.65rem;" onClick={() => goTab('matchcentre', 'history')}><i class="fas fa-clock-rotate-left" aria-hidden="true"></i> Open request history</button> : null}
                    {isAgreement(n) ? <button type="button" class="btn btn-sm btn-primary" style="display:block;margin-top:.65rem;" onClick={() => goTab('agreements')}><i class="fas fa-file-signature" aria-hidden="true"></i> Open agreements</button> : null}
                  </div>
                ) : null}
              </div>
            );
          })}
    </div>
  );
}
