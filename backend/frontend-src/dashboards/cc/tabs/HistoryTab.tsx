/** History — tickets this agent closed, with the conversation and the resolution notes. */
import { useState } from 'preact/hooks';
import { careApi } from '../api';
import Conversation from '../components/Conversation';
import EmptyState from '../components/EmptyState';
import ModalDrawer from '../components/ModalDrawer';
import { KV, Loadable, SectionHead, Tag } from '../components/ui';
import { formatDateTime, titleCase } from '../lib/format';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';
import type { Ticket } from '../types';

export default function HistoryTab({ active }: { active: boolean }) {
  const { uid, version } = useDash();
  const [page, setPage] = useState(1);
  const [outcome, setOutcome] = useState('');
  const [open, setOpen] = useState<Ticket | null>(null);
  const history = useLoad((signal) => careApi.history(uid, page, outcome, signal), [uid, page, outcome, version], active);

  return (
    <>
      <div class="card">
        <SectionHead title="Closed tickets" icon="fa-clock-rotate-left" note="Tickets you resolved or escalated.">
          <select class="cc-select" value={outcome} aria-label="Filter by outcome" onChange={(event) => { setOutcome(event.currentTarget.value); setPage(1); }}>
            <option value="">All outcomes</option><option value="resolved">Resolved</option><option value="escalated">Escalated</option>
          </select>
        </SectionHead>
        <Loadable state={history} label="History">
          {(data) => (data.tickets.length ? (
            <>
              <div class="table-scroll" tabIndex={0} role="region" aria-label="Closed tickets">
                <table class="cc-table">
                  <thead><tr><th scope="col">Ticket</th><th scope="col">Customer</th><th scope="col">Topic</th><th scope="col">Closed</th><th scope="col">Handling time</th><th scope="col">Outcome</th><th scope="col"><span class="sr-only">Open</span></th></tr></thead>
                  <tbody>
                    {data.tickets.map((ticket) => (
                      <tr key={ticket.ticket_id}>
                        <td class="cc-mono">{ticket.ticket_id}</td>
                        <td><strong>{ticket.user_name || 'Customer'}</strong><div class="cc-muted">{titleCase(ticket.user_type)}</div></td>
                        <td>{ticket.topic}</td>
                        <td>{formatDateTime(ticket.closed_at) || '—'}</td>
                        <td>{ticket.duration || '—'}</td>
                        <td><Tag tone={ticket.state === 'escalated' ? 'red' : 'green'}>{titleCase(ticket.state)}</Tag></td>
                        <td><button type="button" class="btn btn-outline btn-sm" onClick={() => setOpen(ticket)}>View</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.pages > 1 ? (
                <nav class="cc-pager" aria-label="History pages">
                  <button type="button" class="btn btn-outline btn-sm" disabled={page <= 1 || history.loading} onClick={() => setPage((p) => p - 1)}>Previous</button>
                  <span>Page {data.page} of {data.pages} · {data.total} tickets</span>
                  <button type="button" class="btn btn-outline btn-sm" disabled={page >= data.pages || history.loading} onClick={() => setPage((p) => p + 1)}>Next</button>
                </nav>
              ) : null}
            </>
          ) : <EmptyState icon="fa-folder-open" title={outcome ? 'No ticket with this outcome' : 'You have not closed a ticket yet'} hint="Closed tickets are kept here with their conversation." />)}
        </Loadable>
      </div>
      {open ? (
        <ModalDrawer title={<>Ticket <span class="cc-mono">{open.ticket_id}</span></>} onClose={() => setOpen(null)} width={640} labelId="cc-history">
          <KV rows={[
            ['Customer', open.user_name], ['Account', titleCase(open.user_type)], ['Topic', open.topic], ['Opened', formatDateTime(open.opened_at)],
            ['Closed', formatDateTime(open.closed_at)], ['Handling time', open.duration], ['Outcome', titleCase(open.state)],
          ]} />
          {open.resolution_notes ? <p class="info-note" style="margin:.75rem 0;"><strong>Resolution notes:</strong> {open.resolution_notes}</p> : null}
          {open.internal_notes.length ? <ul class="cc-notes">{open.internal_notes.map((item, index) => <li key={index}>{item.note}<small>{item.by} · {formatDateTime(item.at)}</small></li>)}</ul> : null}
          <h3 class="cc-sub">Conversation</h3>
          <Conversation ticket={open} readOnly />
        </ModalDrawer>
      ) : null}
    </>
  );
}
