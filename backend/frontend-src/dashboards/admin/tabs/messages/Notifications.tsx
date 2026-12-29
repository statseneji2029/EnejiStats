/** The administrator's own alerts: tickets, payout requests, assignments and approvals. */
import { useState } from 'preact/hooks';
import { notificationsApi } from '../../api';
import EmptyState from '../../components/EmptyState';
import EnejiLoader from '../../components/EnejiLoader';
import { fmtDateTime } from '../../lib/format';
import { useAdmin } from '../../state/useAdmin';
import { useNotifications } from '../../state/useNotifications';
import type { TabId } from '../../types';

const destination = (type: string): [TabId, string?] | null =>
  /payout/.test(type) ? ['finance', 'payouts'] : /support|ticket/.test(type) ? ['messages', 'support'] : null;

export default function Notifications() {
  const { toast, goTab } = useAdmin();
  const { items, error, loaded, refresh } = useNotifications(true);
  const [busy, setBusy] = useState(false);
  const unread = items.filter((n) => !n.read).length;

  const run = async (job: () => Promise<unknown>) => {
    setBusy(true);
    try { await job(); } catch (e) { toast(e instanceof Error ? e.message : 'The notification could not be updated.', 'error'); } finally { setBusy(false); refresh(); }
  };

  if (!loaded) return error ? <div class="card"><EmptyState tone="error" title="Notifications could not be loaded" hint={error} onRetry={refresh} /></div> : <EnejiLoader label="Loading notifications…" />;
  return (
    <div class="card">
      <div class="ad-notice-head">
        <strong>{unread ? `${unread} unread` : 'All read'}</strong>
        <button type="button" class="btn btn-outline btn-sm" disabled={busy || !unread} onClick={() => { void run(notificationsApi.readAll); }}>Mark all read</button>
      </div>
      {items.length === 0 ? <EmptyState icon="fa-bell-slash" title="No notifications yet" /> : items.map((n) => {
        const id = String(n._id || n.id);
        const to = destination(String(n.type || ''));
        return (
          <div class={`ad-notice ${n.read ? '' : 'ad-notice--new'}`} key={id}>
            <div><strong>{n.title || 'Notification'}</strong><p>{n.message}</p><small>{fmtDateTime(n.created_at)}</small></div>
            <span>
              {to ? <button type="button" class="btn btn-outline btn-sm" onClick={() => { if (!n.read) void run(() => notificationsApi.read(id)); goTab(to[0], to[1]); }}>Open</button> : null}
              {!n.read ? <button type="button" class="btn btn-ghost btn-sm" disabled={busy} onClick={() => { void run(() => notificationsApi.read(id)); }}>Mark read</button> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}
