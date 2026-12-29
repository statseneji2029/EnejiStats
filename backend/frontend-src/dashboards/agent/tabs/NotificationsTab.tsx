/** Notifications — everything sent to this agent, with read state kept on the server. */
import { useState } from 'preact/hooks';
import { notificationApi } from '../api';
import EmptyState from '../components/EmptyState';
import PendingPayments from '../components/PendingPayments';
import { Loadable, SectionHead, Tag } from '../components/ui';
import { errorText, timeAgo, titleCase } from '../lib/format';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';

const ICONS: Record<string, string> = {
  proposal_accepted: 'fa-handshake', proposal_declined: 'fa-ban', proposal_received: 'fa-paper-plane', payment: 'fa-credit-card',
  subscription: 'fa-crown', tokens_credited: 'fa-coins', support_reply: 'fa-headset', announcement: 'fa-bullhorn',
};

export default function NotificationsTab({ active }: { active: boolean }) {
  const { uid, toast, version, refresh, setUnread, openWizard } = useDash();
  const notices = useLoad((signal) => notificationApi.list(uid, signal), [uid, version], active);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Set<string>>(new Set());

  const markAll = async () => {
    setBusy(true);
    try {
      await notificationApi.readAll(uid);
      setUnread(0);
      refresh();
      toast('All notifications marked as read.', 'success');
    } catch (failure) {
      toast(errorText(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  const markOne = async (id: string) => {
    setDone((current) => new Set(current).add(id));
    try { await notificationApi.read(uid, id); refresh(); } catch (failure) {
      setDone((current) => { const next = new Set(current); next.delete(id); return next; });
      toast(errorText(failure), 'error');
    }
  };

  return (
    <>
      {/* An unfinished payment is actionable straight from the inbox. */}
      <PendingPayments active={active} refreshKey={version} onResume={openWizard} toast={toast} onChanged={refresh} />
      <div class="card">
        <SectionHead title="Notifications" icon="fa-bell">
          <label class="ag-check"><input type="checkbox" checked={onlyUnread} onChange={(event) => setOnlyUnread(event.currentTarget.checked)} /> Unread only</label>
          <button type="button" class="btn btn-outline btn-sm" disabled={busy || !notices.data?.unreadCount} onClick={markAll}><i class="fas fa-check-double" aria-hidden="true"></i> Mark all read</button>
        </SectionHead>
        <Loadable state={notices} label="Notifications">
          {(data) => {
            const rows = data.notifications.filter((notice) => !onlyUnread || (!notice.isRead && !done.has(notice.id)));
            if (!data.notifications.length) return <EmptyState icon="fa-bell-slash" title="No notifications yet" hint="Replies to your proposals, payments and announcements appear here." />;
            if (!rows.length) return <EmptyState icon="fa-circle-check" title="You are all caught up" />;
            return (
              <ul class="ag-notices">
                {rows.map((notice) => {
                  const read = notice.isRead || done.has(notice.id);
                  return (
                    <li key={notice.id} class={`ag-notice ${read ? '' : 'ag-notice--new'}`}>
                      <div class="ag-notice__main">
                        <span class="ag-notice__title"><i class={`fas ${ICONS[notice.type] ?? 'fa-circle-info'}`} aria-hidden="true"></i> {notice.title || titleCase(notice.type) || 'Notification'} {read ? null : <Tag tone="blue">New</Tag>}</span>
                        <span>{notice.message}</span>
                        <span class="ag-muted">{timeAgo(notice.createdAt)}</span>
                      </div>
                      {read ? null : <div class="ag-notice__actions"><button type="button" class="btn btn-ghost btn-sm" onClick={() => markOne(notice.id)}>Mark read</button></div>}
                    </li>
                  );
                })}
              </ul>
            );
          }}
        </Loadable>
      </div>
    </>
  );
}
