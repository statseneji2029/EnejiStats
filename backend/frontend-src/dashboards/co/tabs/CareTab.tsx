/** Customer Care — a read-only view of support tickets and their conversations. */
import { useMemo, useState } from 'preact/hooks';
import { careApi } from '../api';
import DataTable from '../components/DataTable';
import EmptyState from '../components/EmptyState';
import ModalDrawer from '../components/ModalDrawer';
import { Loadable, Metric, SectionHead, Tag, type Tone } from '../components/ui';
import { text, titleCase } from '../lib/format';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';
import type { Ticket } from '../types';

const tone = (status: string): Tone => {
  const value = status.toLowerCase();
  if (/(resolved|closed)/.test(value)) return 'green';
  if (/(progress|assigned|active)/.test(value)) return 'blue';
  if (/escalat/.test(value)) return 'red';
  return 'amber';
};

function Transcript({ ticket, onClose }: { ticket: Ticket; onClose: () => void }) {
  const messages = useLoad((signal) => careApi.messages(ticket.ticketId, signal), [ticket.ticketId]);
  return (
    <ModalDrawer title={<>Ticket <span class="co-mono">{ticket.ticketId}</span></>} onClose={onClose} width={620} labelId="co-ticket">
      <dl class="co-facts">
        <div><dt>Customer</dt><dd>{ticket.userName}</dd></div><div><dt>Account type</dt><dd>{titleCase(ticket.userType)}</dd></div>
        <div><dt>Handled by</dt><dd>{ticket.agent}</dd></div><div><dt>Opened</dt><dd>{ticket.startTime || '—'}</dd></div>
        <div><dt>Status</dt><dd>{ticket.status}</dd></div><div><dt>Topic</dt><dd>{ticket.category}</dd></div>
      </dl>
      {ticket.notes ? <p class="info-note" style="margin-bottom:.75rem;"><strong>Resolution notes:</strong> {ticket.notes}</p> : null}
      <h3 class="co-sub">Conversation</h3>
      <Loadable state={messages} label="Conversation">
        {(data) => (data.messages.length ? (
          <div class="co-transcript" tabIndex={0} role="log" aria-label="Ticket conversation">
            {data.messages.map((message) => {
              const staff = /(agent|admin|support|care|staff)/i.test(message.sender);
              return <div key={message.id} class={`co-bubble ${staff ? 'co-bubble--agent' : ''}`}>{message.text}<small>{staff ? 'Support' : 'Customer'} · {message.time}</small></div>;
            })}
          </div>
        ) : <EmptyState compact icon="fa-comment-slash" title="No messages on this ticket yet" />)}
      </Loadable>
      <p class="co-muted" style="margin-top:.75rem;"><i class="fas fa-eye" aria-hidden="true"></i> Read-only. Replies are sent by the customer care team.</p>
    </ModalDrawer>
  );
}

export default function CareTab({ active }: { active: boolean }) {
  const { version } = useDash();
  const tickets = useLoad((signal) => careApi.tickets(signal), [version], active);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<Ticket | null>(null);
  const all = tickets.data?.tickets ?? [];
  const statuses = useMemo(() => Array.from(new Set(all.map((ticket) => ticket.status))).sort(), [all]);
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return all.filter((ticket) => (!status || ticket.status === status) && (!term || [ticket.ticketId, ticket.userName, ticket.category, ticket.agent].some((value) => text(value).toLowerCase().includes(term))));
  }, [all, search, status]);
  const closed = all.filter((ticket) => /(resolved|closed)/i.test(ticket.status)).length;

  return (
    <>
      <div class="metrics-grid co-metrics">
        <Metric label="All tickets" value={tickets.data ? all.length : '—'} icon="fa-ticket" />
        <Metric label="Waiting or in progress" value={tickets.data ? all.length - closed : '—'} icon="fa-hourglass-half" tone={all.length - closed ? 'alert' : undefined} />
        <Metric label="Resolved" value={tickets.data ? closed : '—'} icon="fa-circle-check" tone="good" />
      </div>
      <div class="card">
        <SectionHead title="Support tickets" icon="fa-headset" note="Follow what customers are asking so announcements and pages answer it." />
        <div class="co-search" style="margin-bottom:.75rem;">
          <input type="search" value={search} placeholder="Search by ticket, customer or topic" aria-label="Search tickets" onInput={(event) => setSearch(event.currentTarget.value)} />
          <select value={status} aria-label="Filter by status" onChange={(event) => setStatus(event.currentTarget.value)}>
            <option value="">All statuses</option>{statuses.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </div>
        <Loadable state={tickets} label="Tickets">
          {() => (
            <DataTable<Ticket> caption="Support tickets" rows={rows} rowKey={(row) => row.ticketId} pageSize={12} tableClass="co-table" resetKey={`${search}|${status}`}
              emptyIcon="fa-ticket" emptyTitle={all.length ? 'No ticket matches this search' : 'No support tickets yet'}
              columns={[
                { key: 'id', header: 'Ticket', render: (row) => <span class="co-mono">{row.ticketId}</span> },
                { key: 'customer', header: 'Customer', render: (row) => <><strong>{row.userName}</strong><div class="co-muted">{titleCase(row.userType)}</div></> },
                { key: 'topic', header: 'Topic', render: (row) => row.category },
                { key: 'agent', header: 'Handled by', render: (row) => row.agent },
                { key: 'opened', header: 'Opened', render: (row) => row.startTime || '—' },
                { key: 'status', header: 'Status', render: (row) => <Tag tone={tone(row.status)}>{row.status}</Tag> },
                { key: 'open', header: '', render: (row) => <button type="button" class="btn btn-outline btn-sm" onClick={() => setOpen(row)}>View</button> },
              ]} />
          )}
        </Loadable>
      </div>
      {open ? <Transcript ticket={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
