/** Notifications — everything sent to this scout; read state is kept on the server. */
import { useState } from 'preact/hooks';
import { notificationApi } from '../api';
import EmptyState from '../components/EmptyState';
import PendingPayments from '../components/PendingPayments';
import { Loadable, SectionHead, Tag } from '../components/ui';
import { errorText, timeAgo } from '../lib/format';
import { toNotice } from '../lib/normalize';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';

export default function NotificationsTab({ active }: { active: boolean }) {
  const { uid, toast, version, refresh, setUnread, openWizard } = useDash();
  const notices = useLoad((signal) => notificationApi.list(uid, signal).then((data) => (data.notifications || []).map(toNotice)), [uid, version], active);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Set<string>>(new Set());
  const unreadCount = (notices.data ?? []).filter((notice) => !notice.read && !done.has(notice.id)).length;

  const markAll = async () => {
    setBusy(true);
    try { await notificationApi.readAll(uid); setUnread(0); refresh(); toast('All notifications marked as read.', 'success'); }
    catch (failure) { toast(errorText(failure), 'error'); }
    finally { setBusy(false); }
  };
  const markOne = async (id: string) => {
    setDone((current) => new Set(current).add(id));
    try { await notificationApi.read(uid, id); refresh(); }
    catch (failure) { setDone((current) => { const next = new Set(current); next.delete(id); return next; }); toast(errorText(failure), 'error'); }
  };

  return (
    <>
      {/* An unfinished payment is actionable straight from the inbox. */}
      <PendingPayments active={active} refreshKey={version} onResume={openWizard} toast={toast} onChanged={refresh} />
      <div class="card">
        <SectionHead title="Notifications" icon="fa-bell">
          <label class="sc-check"><input type="checkbox" checked={onlyUnread} onChange={(event) => setOnlyUnread(event.currentTarget.checked)} /> Unread only</label>
          <button type="button" class="btn btn-outline btn-sm" disabled={busy || !unreadCount} onClick={markAll}><i class="fas fa-check-double" aria-hidden="true"></i> Mark all read</button>
        </SectionHead>
        <Loadable state={notices} label="Notifications">
          {(rows) => {
            const visible = rows.filter((notice) => !onlyUnread || (!notice.read && !done.has(notice.id)));
            if (!rows.length) return <EmptyState icon="fa-bell-slash" title="No notifications yet" hint="Background-check results, payments and announcements appear here." />;
            if (!visible.length) return <EmptyState icon="fa-circle-check" title="You are all caught up" />;
            return (
              <ul class="sc-notices">
                {visible.map((notice) => {
                  const read = notice.read || done.has(notice.id);
                  return (
                    <li key={notice.id} class={`sc-notice ${read ? '' : 'sc-notice--new'}`}>
                      <div class="sc-notice__main">
                        <span class="sc-notice__title">{notice.title} {read ? null : <Tag tone="blue">New</Tag>}</span>
                        <span>{notice.message}</span>
                        <span class="sc-muted">{timeAgo(notice.createdAt)}</span>
                      </div>
                      {read ? null : <div class="sc-notice__actions"><button type="button" class="btn btn-ghost btn-sm" onClick={() => markOne(notice.id)}>Mark read</button></div>}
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
