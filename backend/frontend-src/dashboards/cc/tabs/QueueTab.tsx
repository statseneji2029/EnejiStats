/** Queue — tickets waiting for an agent, longest wait first. Taking one makes it yours. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import { Avatar, SectionHead, Stale, Tag } from '../components/ui';
import { formatDateTime, text, timeAgo, titleCase } from '../lib/format';
import { LONG_WAIT_MINUTES, waitedMinutes, waitText } from '../lib/wait';
import { useDash } from '../state/useDash';
import { useDesk } from '../state/useDesk';

export default function QueueTab() {
  const { goTab } = useDash();
  const { queue, profile, error, reload, accept, accepting, syncedAt } = useDesk();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(timer); }, []);

  const roles = useMemo(() => Array.from(new Set((queue ?? []).map((ticket) => ticket.user_type).filter(Boolean))).sort(), [queue]);
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (queue ?? []).filter((ticket) => (!role || ticket.user_type === role)
      && (!term || [ticket.ticket_id, ticket.user_name, ticket.topic, ticket.reason].some((value) => text(value).toLowerCase().includes(term))));
  }, [queue, search, role]);

  if (!queue) return error ? <div class="card"><EmptyState tone="error" title="The queue could not be loaded" hint={error} onRetry={reload} /></div> : <EnejiLoader label="Loading the queue…" />;
  return (
    <>
      {error ? <Stale error={error} onRetry={reload} /> : null}
      <div class="card">
        <SectionHead title="Waiting tickets" icon="fa-inbox" note={`${queue.length} waiting${syncedAt ? ` · updated ${timeAgo(new Date(syncedAt).toISOString(), now)}` : ''}`}>
          <button type="button" class="btn btn-outline btn-sm" onClick={reload}><i class="fas fa-rotate" aria-hidden="true"></i> Refresh</button>
        </SectionHead>
        {profile && profile.status !== 'online' ? <p class="info-note" style="margin-bottom:.75rem;">You are {profile.status}. You can still take a ticket, but the team sees you as unavailable.</p> : null}
        <div class="cc-search">
          <input type="search" value={search} placeholder="Search by customer, ticket or topic" aria-label="Search the queue" onInput={(event) => setSearch(event.currentTarget.value)} />
          <select value={role} aria-label="Filter by account type" onChange={(event) => setRole(event.currentTarget.value)}>
            <option value="">All account types</option>{roles.map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
          </select>
        </div>
      </div>
      {!queue.length ? (
        <div class="card"><EmptyState icon="fa-mug-hot" title="No one is waiting" hint="This list refreshes by itself every few seconds." /></div>
      ) : !rows.length ? (
        <div class="card"><EmptyState icon="fa-filter" title="No waiting ticket matches this search" /></div>
      ) : (
        <div class="cc-grid">
          {rows.map((ticket) => {
            const minutes = waitedMinutes(ticket.opened_at, now);
            const long = minutes !== null && minutes >= LONG_WAIT_MINUTES;
            return (
              <article key={ticket.ticket_id} class={`card cc-ticket ${long ? 'cc-ticket--long' : ''}`}>
                <div class="cc-pcard__head">
                  <Avatar name={ticket.user_name || 'Customer'} photo={ticket.customer?.photo} size={44} />
                  <div class="cc-pcard__id">
                    <span class="cc-pcard__name">{ticket.user_name || 'Customer'}</span>
                    <span class="cc-pcard__sub">{titleCase(ticket.user_type) || 'Account'}{ticket.customer?.state ? ` · ${ticket.customer.state}` : ''}</span>
                    <span class="cc-pcard__sub cc-mono">{ticket.ticket_id}</span>
                  </div>
                  <span class="cc-wait" title={`Opened ${formatDateTime(ticket.opened_at)}`}><i class="fas fa-clock" aria-hidden="true"></i> {waitText(minutes)}</span>
                </div>
                <div class="cc-chips"><Tag tone="blue">{ticket.topic}</Tag>{long ? <Tag tone="red" icon="fa-triangle-exclamation">Long wait</Tag> : null}</div>
                {ticket.reason && ticket.reason !== ticket.topic ? <p class="cc-ticket__reason">{ticket.reason}</p> : null}
                {ticket.last_message ? <p class="cc-ticket__reason cc-muted">“{ticket.last_message}”</p> : null}
                <div class="cc-pcard__foot">
                  <button type="button" class="btn btn-primary btn-sm" disabled={!!accepting} onClick={() => { void accept(ticket).then((taken) => { if (taken) goTab('chats', taken.ticket_id); }); }}>
                    <i class={`fas ${accepting === ticket.ticket_id ? 'fa-spinner fa-spin' : 'fa-hand'}`} aria-hidden="true"></i> {accepting === ticket.ticket_id ? 'Taking…' : 'Take this ticket'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
