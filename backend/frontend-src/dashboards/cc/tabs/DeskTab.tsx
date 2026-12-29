/** Desk — the agent's day at a glance: availability, queue pressure and open conversations. */
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import { Avatar, Metric, SectionHead, Stale, Tag } from '../components/ui';
import { timeAgo, titleCase } from '../lib/format';
import { LONG_WAIT_MINUTES, waitedMinutes, waitText } from '../lib/wait';
import { useDash } from '../state/useDash';
import { useDesk } from '../state/useDesk';

export default function DeskTab() {
  const { goTab } = useDash();
  const { profile, queue, chats, error, reload, setAvailability, availabilityBusy, accept, accepting } = useDesk();
  if (!profile || !queue || !chats) {
    return error ? <div class="card"><EmptyState tone="error" title="The support desk could not be loaded" hint={error} onRetry={reload} /></div> : <EnejiLoader label="Loading the support desk…" />;
  }
  const oldest = queue[0];
  const oldestWait = oldest ? waitedMinutes(oldest.opened_at) : null;
  return (
    <>
      {error ? <Stale error={error} onRetry={reload} /> : null}
      <div class="cc-banner">
        <Avatar name={profile.name} photo={profile.photo} size={64} />
        <div class="cc-banner__main">
          <h1>Hello, {profile.name.split(' ')[0]}</h1>
          <p>{profile.status === 'online' ? 'You are online. New tickets in the queue are announced here.' : profile.status === 'away' ? 'You are away. Go online when you are ready to take tickets.' : 'You are offline. Go online to start taking tickets.'}</p>
        </div>
        {profile.status !== 'online'
          ? <button type="button" class="btn btn-white" disabled={availabilityBusy} onClick={() => { void setAvailability('online'); }}><i class="fas fa-circle-play" aria-hidden="true"></i> Go online</button>
          : <Tag tone="green" icon="fa-circle">Online</Tag>}
      </div>
      <div class="metrics-grid cc-metrics">
        <Metric label="Waiting in queue" value={queue.length} icon="fa-inbox" tone={queue.length ? 'alert' : undefined} hint={oldestWait !== null ? `Longest wait ${waitText(oldestWait)}` : undefined} onClick={() => goTab('queue')} />
        <Metric label="My open conversations" value={chats.length} icon="fa-comments" tone={chats.length ? 'live' : undefined} onClick={() => goTab('chats')} />
        <Metric label="Closed today" value={profile.stats.closed_today} icon="fa-circle-check" tone="good" onClick={() => goTab('history')} />
        <Metric label="Average handling time" value={<span style="font-size:1.1rem;">{profile.stats.average_handling || '—'}</span>} icon="fa-stopwatch" hint="Last 30 days" />
        <Metric label="Closed in total" value={profile.stats.closed_total} icon="fa-folder-closed" />
        <Metric label="Escalated" value={profile.stats.escalated} icon="fa-arrow-up-right-dots" />
      </div>
      <div class="cc-columns">
        <div class="card">
          <SectionHead title="Next in the queue" icon="fa-inbox"><button type="button" class="btn btn-ghost btn-sm" onClick={() => goTab('queue')}>Open queue</button></SectionHead>
          {queue.length ? (
            <ul class="cc-list">
              {queue.slice(0, 5).map((ticket) => {
                const minutes = waitedMinutes(ticket.opened_at);
                return (
                  <li key={ticket.ticket_id}>
                    <span class="cc-list__main"><strong>{ticket.user_name || 'Customer'} <span class="cc-muted">· {titleCase(ticket.user_type) || 'Account'}</span></strong><span>{ticket.topic}</span></span>
                    <span class={minutes !== null && minutes >= LONG_WAIT_MINUTES ? 'cc-reason' : 'cc-muted'}>{waitText(minutes)}</span>
                    <button type="button" class="btn btn-primary btn-sm" disabled={!!accepting} onClick={() => { void accept(ticket).then((taken) => { if (taken) goTab('chats', taken.ticket_id); }); }}>{accepting === ticket.ticket_id ? 'Taking…' : 'Take'}</button>
                  </li>
                );
              })}
            </ul>
          ) : <EmptyState compact icon="fa-mug-hot" title="The queue is empty" hint="New tickets appear here as soon as a customer opens one." />}
        </div>
        <div class="card">
          <SectionHead title="My open conversations" icon="fa-comments"><button type="button" class="btn btn-ghost btn-sm" onClick={() => goTab('chats')}>Open all</button></SectionHead>
          {chats.length ? (
            <ul class="cc-list">
              {chats.slice(0, 5).map((ticket) => (
                <li key={ticket.ticket_id}>
                  <span class="cc-list__main"><strong>{ticket.user_name || 'Customer'}</strong><span>{ticket.last_message || ticket.topic}</span></span>
                  <span class="cc-muted">{timeAgo(ticket.updated_at)}</span>
                  <button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('chats', ticket.ticket_id)}>Open</button>
                </li>
              ))}
            </ul>
          ) : <EmptyState compact icon="fa-comments" title="No open conversations" hint="Take a ticket from the queue to start one." />}
        </div>
      </div>
    </>
  );
}
