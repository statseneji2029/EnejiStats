/** Messages — notifications, conversations with the team's officers, and EnejiStats support. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { chatApi, notificationApi, supportApi } from '../api';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import { PresenceLabel, SectionHead, Stale, Tag } from '../components/Shared';
import SubTabs from '../components/SubTabs';
import { errorText, first, formatDateTime, text, timeAgo, titleCase } from '../lib/format';
import { useLoad } from '../state/useLoad';
import { useSupervisor } from '../state/useSupervisor';
import type { Notice, TabId } from '../types';

type View = 'notifications' | 'chat' | 'support';
const noticeId = (n: Notice) => String(n._id || n.id || '');

/** Where a notification leads, from its recorded type and match. */
const destination = (n: Notice): { tab: TabId; view?: string; label: string } | null => {
  const type = text(n.type).toLowerCase();
  const matchId = first(n.data?.match_id, n.match_id);
  if (/submission|approval|stats_request_status|not_tracked/.test(type)) return { tab: 'review', view: 'pending', label: 'Open review' };
  if (/payout|earning|payment/.test(type)) return { tab: 'earnings', label: 'Open earnings' };
  if (/support|ticket/.test(type)) return { tab: 'messages', view: 'support', label: 'Open support' };
  if (/chat|message/.test(type)) return { tab: 'messages', view: 'chat', label: 'Open messages' };
  if (/track/.test(type)) return { tab: 'live', label: 'Open live monitoring' };
  if (matchId) return { tab: 'matches', view: `match:${matchId}`, label: 'Open match' };
  if (/assignment|dco|request/.test(type)) return { tab: 'matches', view: 'all', label: 'Open assignments' };
  return null;
};

function Notifications() {
  const { uid, notices, noticesError, setNotices, refresh, toast, goTab } = useSupervisor();
  const [busy, setBusy] = useState('');
  const unread = notices.filter((n) => !n.read).length;

  const run = async (label: string, job: () => Promise<unknown>) => {
    setBusy(label);
    try { await job(); } catch (error) { toast(errorText(error), 'error'); refresh(['notification']); } finally { setBusy(''); }
  };
  const markRead = (n: Notice) => {
    if (n.read) return;
    setNotices((list) => list.map((x) => noticeId(x) === noticeId(n) ? { ...x, read: true } : x));
    void run(noticeId(n), () => notificationApi.read(uid, noticeId(n)));
  };

  return (
    <div class="card">
      <SectionHead icon="fa-bell" title="Notifications" note={unread ? `${unread} unread` : 'All read'}>
        <button type="button" class="btn btn-outline btn-sm" disabled={!unread || !!busy} onClick={() => {
          setNotices((list) => list.map((x) => ({ ...x, read: true })));
          void run('all', () => notificationApi.readAll(uid));
        }}><i class="fas fa-check-double" aria-hidden="true"></i> Mark all read</button>
      </SectionHead>
      {noticesError ? <Stale error={noticesError} onRetry={() => refresh(['notification'])} /> : null}
      {notices.length === 0 ? <EmptyState icon="fa-bell-slash" title="No notifications yet" /> : (
        <ul class="sv-notices">
          {notices.map((n) => {
            const to = destination(n);
            return (
              <li key={noticeId(n)} class={`sv-notice ${n.read ? '' : 'sv-notice--new'}`}>
                <button type="button" class="sv-notice__main" onClick={() => markRead(n)}>
                  <span class="sv-notice__title">{n.title || titleCase(n.type) || 'Notification'}{n.read ? null : <Tag tone="blue">New</Tag>}</span>
                  <span>{n.message}</span>
                  <span class="sv-muted">{formatDateTime(n.created_at)}</span>
                </button>
                <span class="sv-notice__actions">
                  {to ? <button type="button" class="btn btn-outline btn-sm" onClick={() => { markRead(n); goTab(to.tab, to.view); }}>{to.label}</button> : null}
                  <button type="button" class="sv-icon-btn" aria-label="Delete notification" onClick={() => {
                    setNotices((list) => list.filter((x) => noticeId(x) !== noticeId(n)));
                    void run(noticeId(n), () => notificationApi.remove(uid, noticeId(n)));
                  }}><i class="fas fa-trash" aria-hidden="true"></i></button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Bubbles({ items }: { items: { id: string; mine: boolean; text: string; at: unknown; name?: string }[] }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [items.length]);
  return (
    <div class="chat-window" ref={box} aria-live="polite">
      {items.length === 0 ? <div class="chat-system">No messages yet.</div> : items.map((m) => (
        <div key={m.id} class={`chat-msg ${m.mine ? 'sent' : 'received'}`}>
          <div class="chat-msg-bubble">{m.text}</div>
          <div class="chat-msg-meta">{m.name ? `${m.name} · ` : ''}{formatDateTime(m.at)}</div>
        </div>
      ))}
    </div>
  );
}

function Composer({ onSend, label }: { onSend: (value: string) => Promise<void>; label: string }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form class="chat-input-row" onSubmit={async (event) => {
      event.preventDefault();
      if (!value.trim()) return;
      setBusy(true);
      try { await onSend(value.trim()); setValue(''); } catch { /* the caller reports it; the text is kept */ } finally { setBusy(false); }
    }}>
      <input class="chat-input" aria-label={label} placeholder="Type a message…" maxLength={2000} value={value} onInput={(e) => setValue((e.target as HTMLInputElement).value)} />
      <button type="submit" class="chat-send-btn" aria-label="Send" disabled={busy || !value.trim()}><i class="fas fa-paper-plane" aria-hidden="true"></i></button>
    </form>
  );
}

function Chat({ active, officerId }: { active: boolean; officerId: string }) {
  const { uid, versions, toast } = useSupervisor();
  const threads = useLoad((signal) => chatApi.threads(uid, signal), [uid, versions.messages, versions.team], active);
  const [selected, setSelected] = useState('');
  const thread = threads.data?.find((t) => t.thread_id === selected) ?? null;
  const messages = useLoad((signal) => chatApi.messages(uid, selected, signal), [uid, selected, versions.messages], active && !!selected);

  useEffect(() => {
    if (!officerId) return;
    const match = threads.data?.find((t) => t.dco_id === officerId);
    if (match) setSelected(match.thread_id);
  }, [officerId, threads.data]);

  if (!threads.data) {
    if (threads.error) return <div class="card"><EmptyState tone="error" title="Conversations could not be loaded" hint={threads.error} onRetry={threads.reload} /></div>;
    return <EnejiLoader label="Loading conversations…" />;
  }
  if (!threads.data.length) return <div class="card"><EmptyState icon="fa-comments" title="No conversations yet" hint="Add officers to your team to message them." /></div>;

  return (
    <div class="sv-chat">
      <div class="card sv-chat__list">
        {threads.data.map((t) => (
          <button type="button" key={t.thread_id} class={`sv-thread ${t.thread_id === selected ? 'on' : ''}`} aria-pressed={t.thread_id === selected} onClick={() => setSelected(t.thread_id)}>
            <span class="sv-thread__main">
              <strong>{t.name}</strong>
              <PresenceLabel presence={t.presence} />
              <span class="sv-muted">{t.last_message ? `${t.last_message.slice(0, 60)} · ${timeAgo(t.last_at)}` : 'No messages yet'}</span>
            </span>
            {t.unread && t.thread_id !== selected ? <span class="unread-pill">{t.unread}</span> : null}
          </button>
        ))}
      </div>
      <div class="card sv-chat__body">
        {!thread ? <EmptyState icon="fa-comment-dots" title="Choose an officer to read or send messages" /> : (
          <>
            <SectionHead icon="fa-comments" title={thread.name} />
            {messages.error ? <Stale error={messages.error} onRetry={messages.reload} /> : null}
            {!messages.data ? <EnejiLoader variant="inline" /> : <Bubbles key={thread.thread_id} items={messages.data.map((m) => ({ id: m.id, mine: m.sender === 'supervisor', text: m.message, at: m.created_at }))} />}
            <Composer label={`Message ${thread.name}`} onSend={async (value) => {
              try { await chatApi.send(uid, thread.thread_id, value); messages.reload(); threads.reload(); }
              catch (error) { toast(errorText(error), 'error'); throw error; }
            }} />
          </>
        )}
      </div>
    </div>
  );
}

function Support({ active }: { active: boolean }) {
  const { uid, versions, toast } = useSupervisor();
  const tickets = useLoad((signal) => supportApi.tickets(signal), [uid, versions.notification], active);
  const [open, setOpen] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const messages = useLoad((signal) => supportApi.messages(open, signal), [open, versions.notification], active && !!open);

  const create = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await supportApi.open(reason.trim());
      setReason('');
      setOpen(result.ticket_id);
      tickets.reload();
    } catch (error) {
      toast(errorText(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="sv-columns">
      <div class="card">
        <SectionHead icon="fa-headset" title="EnejiStats support" />
        <form onSubmit={create}>
          <div class="form-group">
            <label for="sv-ticket">What do you need help with?</label>
            <textarea id="sv-ticket" class="sv-textarea" rows={3} required minLength={5} maxLength={500} value={reason} onInput={(e) => setReason((e.target as HTMLTextAreaElement).value)} />
          </div>
          <button type="submit" class="btn btn-primary btn-sm" disabled={busy || reason.trim().length < 5}>{busy ? 'Opening…' : 'Open ticket'}</button>
        </form>
        <h3 class="sv-sub">Your tickets</h3>
        {tickets.error ? <Stale error={tickets.error} onRetry={tickets.reload} /> : null}
        {!tickets.data ? <EnejiLoader variant="inline" /> : tickets.data.tickets.length === 0 ? <p class="sv-muted">No tickets yet.</p> : tickets.data.tickets.map((t) => (
          <button type="button" key={t.ticket_id} class={`sv-thread ${open === t.ticket_id ? 'on' : ''}`} aria-pressed={open === t.ticket_id} onClick={() => setOpen(t.ticket_id)}>
            <span class="sv-thread__main"><strong>{t.reason || t.ticket_id}</strong><span class="sv-muted">{t.ticket_id} · {formatDateTime(t.updated_at || t.created_at)}</span></span>
            <Tag tone={t.status === 'open' ? 'blue' : 'grey'}>{titleCase(t.status || 'open')}</Tag>
          </button>
        ))}
      </div>
      <div class="card sv-chat__body">
        {!open ? <EmptyState icon="fa-comment-dots" title="Open a ticket or choose one to see the conversation" /> : (
          <>
            {messages.error ? <Stale error={messages.error} onRetry={messages.reload} /> : null}
            {!messages.data ? <EnejiLoader variant="inline" /> : <Bubbles key={open} items={messages.data.messages.map((m, i) => ({ id: String(m.id || i), mine: m.sender === 'me', text: String(m.text ?? ''), at: m.created_at, name: m.sender === 'me' ? '' : String(m.sender_name || 'EnejiStats support') }))} />}
            <Composer label="Message support" onSend={async (value) => {
              try { await supportApi.send(open, value); messages.reload(); }
              catch (error) { toast(errorText(error), 'error'); throw error; }
            }} />
          </>
        )}
      </div>
    </div>
  );
}

export default function MessagesTab({ active }: { active: boolean }) {
  const { requested, notices } = useSupervisor();
  const [view, setView] = useState<View>('notifications');
  const [officerId, setOfficerId] = useState('');

  useEffect(() => {
    if (requested?.tab !== 'messages') return;
    const [kind, arg] = requested.view.split(':');
    if (kind === 'notifications' || kind === 'chat' || kind === 'support') setView(kind);
    setOfficerId(kind === 'chat' ? arg ?? '' : '');
  }, [requested?.nonce]);

  return (
    <>
      <SubTabs<View> label="Messages" active={view} onChange={setView} items={[
        { id: 'notifications', label: 'Notifications', icon: 'fa-bell', badge: notices.filter((n) => !n.read).length },
        { id: 'chat', label: 'Officer messages', icon: 'fa-comments' },
        { id: 'support', label: 'Support', icon: 'fa-headset' },
      ]} />
      {view === 'notifications' ? <Notifications /> : view === 'chat' ? <Chat active={active} officerId={officerId} /> : <Support active={active} />}
    </>
  );
}
