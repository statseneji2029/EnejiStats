/** Support inbox — tickets by status; opening one shows the conversation, a reply box and the status control. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { messagesApi } from '../../api';
import EmptyState from '../../components/EmptyState';
import ModalDrawer from '../../components/ModalDrawer';
import { Busy, Chips, KeyValues, Live, Pager, RefreshButton, RoleBadge, Section, StatusBadge } from '../../components/ui';
import { fmtDateTime, human, listOf, pick, text, timeAgo, toNumber } from '../../lib/format';
import { useAction, useAdmin, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

type Filter = 'open' | 'in_progress' | 'resolved' | 'closed' | '';
const PAGE_SIZE = 15;
const ticketId = (row: Dict) => String(pick(row, ['ticket_id', '_id']));
const STATUSES = ['open', 'in_progress', 'resolved', 'closed'];

function TicketDialog({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { toast } = useAdmin();
  const [reply, setReply] = useState('');
  const { busy, run } = useAction(toast);
  const { data, loading, error, reload } = useLoad(async (signal) => {
    const response = await messagesApi.ticket(id, signal);
    return { ticket: (response.ticket || response) as Dict, messages: listOf<Dict>(response, ['messages']) };
  }, [id]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [data?.messages.length]);

  const ticket = data?.ticket;
  const send = async (event: Event) => {
    event.preventDefault();
    if (!reply.trim()) return;
    if (await run('reply', () => messagesApi.reply(id, reply.trim()), 'Reply sent. The user has been notified.')) { setReply(''); reload(); onChanged(); }
  };
  const setStatus = async (status: string) => {
    if (await run(`status:${status}`, () => messagesApi.setTicketStatus(id, status), `Ticket marked ${human(status).toLowerCase()}.`)) { reload(); onChanged(); }
  };
  const opening = String(pick(ticket, ['message', 'description', 'body'], ''));

  return (
    <ModalDrawer title={<><i class="fas fa-headset" aria-hidden="true"></i> {ticket ? text(ticket, ['subject', 'reason'], 'Support ticket') : 'Support ticket'}</>} onClose={onClose} width={720}>
      <Live loading={loading} error={error} onRetry={reload} label="Loading conversation…" hasData={!!data}>
        {ticket ? (
          <div class="stack">
            <KeyValues columns={3} items={[
              ['From', text(ticket, ['user_name', 'name'], 'Unknown')], ['Role', human(pick(ticket, ['user_role', 'role', 'user_type']))], ['Email', ticket.email],
              ['Ticket', <span class="ad-mono">{id}</span>], ['Opened', fmtDateTime(ticket.created_at)], ['Status', <StatusBadge value={ticket.status} />],
              ['Category', human(pick(ticket, ['category', 'reason']))], ['Priority', human(ticket.priority)],
            ]} />
            <div class="chat-window" role="log" aria-label="Conversation">
              {opening ? <div class="chat-msg received"><div class="chat-msg-bubble">{opening}</div><div class="chat-msg-meta">{text(ticket, ['user_name', 'name'], 'User')} · {fmtDateTime(ticket.created_at)}</div></div> : null}
              {data?.messages.map((item, index) => {
                const staff = ['admin', 'support', 'customer_care', 'sub_admin'].includes(String(item.sender_role || item.sender || '').toLowerCase());
                return (
                  <div key={String(item._id || index)} class={`chat-msg ${staff ? 'sent' : 'received'}`}>
                    <div class="chat-msg-bubble">{String(pick(item, ['content', 'message', 'text'], ''))}</div>
                    <div class="chat-msg-meta">{String(item.sender_name || (staff ? 'Support' : 'User'))} · {fmtDateTime(item.created_at)}</div>
                  </div>
                );
              })}
              {!opening && !data?.messages.length ? <div class="chat-system">No messages on this ticket yet.</div> : null}
              <div ref={end}></div>
            </div>
            <form onSubmit={send}>
              <div class="form-group"><label for="tk-reply">Reply</label><textarea id="tk-reply" rows={3} value={reply} maxLength={4000} placeholder="Write a reply to the user…" onInput={(event) => setReply(event.currentTarget.value)}></textarea></div>
              <div class="btn-row btn-row--between">
                <div class="seg" role="group" aria-label="Ticket status">
                  {STATUSES.map((status) => <button key={status} type="button" class={`seg__btn seg__btn--text${ticket.status === status ? ' seg__btn--on' : ''}`} aria-pressed={ticket.status === status} disabled={!!busy || ticket.status === status} onClick={() => setStatus(status)}>{human(status)}</button>)}
                </div>
                <button type="submit" class="btn btn-primary" disabled={!!busy || !reply.trim()}><Busy busy={busy === 'reply'} idle={<><i class="fas fa-paper-plane" aria-hidden="true"></i> Send reply</>}>Sending…</Busy></button>
              </div>
            </form>
          </div>
        ) : null}
      </Live>
    </ModalDrawer>
  );
}

export default function Support({ active }: { active: boolean }) {
  const { refreshQueue } = useAdmin();
  const [status, setStatus] = useState<Filter>('open');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => { setPage(1); }, [status]);
  const { data, loading, error, reload } = useLoad(async (signal) => {
    const response = await messagesApi.tickets({ status, page, limit: PAGE_SIZE }, signal);
    return { rows: listOf<Dict>(response, ['tickets']), total: toNumber(response.total), stats: (response.stats || {}) as Dict<number> };
  }, [status, page], active);
  const after = () => { reload(); refreshQueue(); };

  return (
    <Section title="Support inbox" icon="fa-headset" note="Replying moves a ticket to “In progress” and notifies the user." actions={<RefreshButton onClick={after} busy={loading} />}>
      <Chips<Filter> label="Ticket status" active={status} onChange={setStatus} items={[
        { id: 'open', label: 'Open', count: data?.stats.open }, { id: 'in_progress', label: 'In progress', count: data?.stats.in_progress },
        { id: 'resolved', label: 'Resolved', count: data?.stats.resolved }, { id: 'closed', label: 'Closed' }, { id: '', label: 'All' },
      ]} />
      <Live loading={loading} error={error} onRetry={reload} label="Loading tickets…" hasData={!!data}>
        {data?.rows.length ? (
          <div class="ticket-list">
            {data.rows.map((row) => (
              <button key={ticketId(row)} type="button" class="support-ticket" onClick={() => setOpenId(ticketId(row))}>
                <span class="support-ticket__main">
                  <strong>{text(row, ['subject', 'reason'], 'Support ticket')}</strong>
                  <span class="ticket-from">{text(row, ['user_name', 'name', 'email'], 'Unknown sender')} <RoleBadge role={row.user_role} /></span>
                  {pick(row, ['message', 'description']) ? <span class="support-ticket__last">{String(pick(row, ['message', 'description'])).slice(0, 140)}</span> : null}
                </span>
                <span class="support-ticket__side"><StatusBadge value={row.status} /><span class="support-ticket__time">{timeAgo(pick(row, ['last_reply_at', 'updated_at', 'created_at']))}</span></span>
              </button>
            ))}
          </div>
        ) : <EmptyState icon="fa-circle-check" title={status ? `No ${human(status).toLowerCase()} tickets` : 'No support tickets yet'} />}
        <Pager page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPage={setPage} busy={loading} />
      </Live>
      {openId ? <TicketDialog id={openId} onClose={() => setOpenId(null)} onChanged={after} /> : null}
    </Section>
  );
}
