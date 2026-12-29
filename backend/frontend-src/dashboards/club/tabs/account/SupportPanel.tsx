/**
 * SupportPanel — opens a support ticket and exchanges messages with the
 * EnejiStats support team. Everything shown is stored on the server
 * (POST /support/tickets, GET/POST /support/chat/{ticket_id}); replies are
 * fetched every 15 seconds while the conversation is open.
 */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { ApiError, supportApi } from '../../api';
import EmptyState from '../../components/EmptyState';
import EnejiLoader from '../../components/EnejiLoader';
import { fmtDateTime, timeAgo } from '../../lib/format';
import { useLiveRefresh } from '../../lib/live';
import { useDashboard } from '../../state/useClubDashboard';
import type { SupportMessage, SupportTicket } from '../../types';

const REASONS: Array<[value: string, label: string]> = [
  ['profile_issue', 'Club Profile Issue'], ['stats_issue', 'Match Stats Issue'], ['match_request', 'Match Request Issue'],
  ['technical', 'Technical Problem'], ['account', 'Account & Access'], ['billing', 'Billing / Tokens'], ['other', 'Other'],
];
const reasonLabel = (value?: string) => REASONS.find(([key]) => key === value)?.[1] || String(value || 'Support request').replace(/_/g, ' ');
const isClosed = (ticket?: SupportTicket | null) => ['resolved', 'closed'].includes(String(ticket?.status || '').toLowerCase());

export default function SupportPanel({ active }: { active: boolean }) {
  const { toast } = useDashboard();
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<SupportMessage[] | null>(null);
  const [reason, setReason] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const windowRef = useRef<HTMLDivElement>(null);

  const loadTickets = useCallback(async () => {
    setLoadError(false);
    try { setTickets((await supportApi.tickets()).tickets || []); }
    catch { setLoadError(true); setTickets([]); }
  }, []);
  useEffect(() => { if (active && tickets === null) void loadTickets(); }, [active, tickets, loadTickets]);

  const ticketId = ticket?.ticket_id || '';
  const loadMessages = useCallback(async (silent?: boolean) => {
    if (!ticketId) return;
    try {
      const result = await supportApi.messages(ticketId);
      setMessages(result.messages || []);
      if (result.ticket) setTicket((current) => (current && current.ticket_id === ticketId ? { ...current, ...result.ticket } : current));
    } catch (error) {
      if (!silent) { setMessages([]); toast(error instanceof ApiError ? error.message : 'The conversation could not be loaded.', 'error'); }
    }
  }, [ticketId, toast]);

  useEffect(() => {
    if (!ticketId) { setMessages(null); return undefined; }
    void loadMessages();
    if (!active) return undefined;
    const timer = window.setInterval(() => { if (!document.hidden) void loadMessages(true); }, 15000);
    return () => window.clearInterval(timer);
  }, [ticketId, active, loadMessages]);
  // A reply from customer care appears the moment it is stored.
  useLiveRefresh(() => { void loadMessages(true); }, { enabled: !!ticketId && active, minGapMs: 1000, whileEditing: true, only: ['support_messages', 'support_tickets', 'notification'] });

  useEffect(() => { const box = windowRef.current; if (box) box.scrollTop = box.scrollHeight; }, [messages]);

  const open = async (event: Event) => {
    event.preventDefault();
    if (!reason || busy) return;
    setBusy(true);
    try {
      const result = await supportApi.open(reason);
      const created: SupportTicket = { ticket_id: result.ticket_id, reason, status: 'open', created_at: new Date().toISOString() };
      setTickets((current) => [created, ...(current || [])]);
      setTicket(created);
      setReason('');
      toast(`Ticket ${result.ticket_id} opened. Describe the problem and our team will reply here.`, 'success', 6000);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'The ticket could not be opened. Please try again.', 'error');
    } finally { setBusy(false); }
  };

  const send = async (event: Event) => {
    event.preventDefault();
    const value = text.trim();
    if (!value || busy || !ticketId) return;
    setBusy(true);
    try {
      await supportApi.send(ticketId, value);
      setText('');
      await loadMessages(true);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Your message could not be sent. Please try again.', 'error');
    } finally { setBusy(false); }
  };

  return (
    <div>
      <div class="card">
        <div class="card-title" style="justify-content:space-between;">
          <span><i class="fas fa-headset" aria-hidden="true"></i> Club Support</span>
          {ticket ? <button type="button" class="btn btn-sm btn-outline" onClick={() => setTicket(null)}><i class="fas fa-arrow-left" aria-hidden="true"></i> All tickets</button> : null}
        </div>

        {!ticket ? (
          <>
            <form class="support-open" onSubmit={open}>
              <div class="support-open__icon"><i class="fas fa-comments" aria-hidden="true"></i></div>
              <div class="support-open__title">Need Help?</div>
              <div class="support-open__text">Open a support ticket and chat with our team.</div>
              <div style="max-width:320px;margin:0 auto;">
                <label for="cd-support-reason" class="support-open__label">Reason for contacting support</label>
                <select id="cd-support-reason" class="ticket-reason-select" value={reason} onChange={(event) => setReason(event.currentTarget.value)}>
                  <option value="">Select a reason...</option>
                  {REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <button type="submit" class="ticket-start-btn" disabled={!reason || busy}>
                  {busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Opening…</> : <><i class="fas fa-comments" aria-hidden="true"></i> Start Support Chat</>}
                </button>
              </div>
            </form>

            <div class="sub-label" style="margin:1rem 0 .5rem;">Your tickets</div>
            {tickets === null ? <EnejiLoader variant="inline" label="Loading your tickets…" />
              : loadError ? <EmptyState tone="error" compact title="Your tickets could not be loaded" onRetry={() => { void loadTickets(); }} />
              : tickets.length === 0 ? <EmptyState compact icon="fa-ticket" title="No support tickets yet" />
              : tickets.map((item) => (
                <button type="button" key={item.ticket_id} class="support-ticket" onClick={() => setTicket(item)}>
                  <span class="support-ticket__main">
                    <strong>{reasonLabel(item.reason)}</strong>
                    <span class="cd-mono">{item.ticket_id}</span>
                    {item.last_message ? <span class="support-ticket__last">{item.last_message}</span> : null}
                  </span>
                  <span class="support-ticket__side">
                    <span class={`badge ${isClosed(item) ? 'badge-green' : item.status === 'in_progress' ? 'badge-blue' : 'badge-yellow'}`}>{String(item.status || 'open').replace(/_/g, ' ')}</span>
                    <span class="support-ticket__time">{timeAgo(item.updated_at || item.created_at)}</span>
                  </span>
                </button>
              ))}
          </>
        ) : (
          <div>
            <div class="support-ticket-head"><i class="fas fa-circle-check" aria-hidden="true"></i> Ticket #{ticket.ticket_id} — {reasonLabel(ticket.reason)}
              <span class={`badge ${isClosed(ticket) ? 'badge-green' : ticket.status === 'in_progress' ? 'badge-blue' : 'badge-yellow'}`} style="margin-left:.5rem;">{String(ticket.status || 'open').replace(/_/g, ' ')}</span>
            </div>
            <div class="chat-window" ref={windowRef} role="log" aria-live="polite" aria-label="Support conversation">
              {messages === null ? <EnejiLoader variant="inline" label="Loading conversation…" />
                : messages.length === 0 ? <div class="chat-system">Ticket opened {fmtDateTime(ticket.created_at)}. Tell us what happened — a support agent will reply here.</div>
                : messages.map((message) => (
                  <div key={message.id} class={`chat-msg ${message.sender === 'me' ? 'sent' : 'received'}`}>
                    <div class="chat-msg-bubble">{message.text}</div>
                    <div class="chat-msg-meta">{message.sender === 'me' ? 'You' : message.sender_name || 'Support Agent'} · {timeAgo(message.created_at)}</div>
                  </div>
                ))}
            </div>
            {isClosed(ticket) ? <div class="info-note" style="margin-top:.75rem;">This ticket has been resolved. Open a new ticket if you still need help.</div> : (
              <form class="chat-input-row" onSubmit={send}>
                <input class="chat-input" aria-label="Message to support" placeholder="Type your message..." maxLength={2000} value={text} onInput={(event) => setText(event.currentTarget.value)} />
                <button type="submit" class="chat-send-btn" aria-label="Send" disabled={!text.trim() || busy}><i class={`fas ${busy ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`} aria-hidden="true"></i></button>
              </form>
            )}
          </div>
        )}
      </div>

      <div class="card">
        <div class="card-title"><i class="fas fa-phone" aria-hidden="true"></i> Direct Contact</div>
        <div class="account-lines" style="color:#374151;">
          <div><i class="fas fa-envelope" style="color:var(--primary);width:18px;" aria-hidden="true"></i> <strong>Email:</strong> <a href="mailto:enejistats@gmail.com">enejistats@gmail.com</a></div>
          <div><i class="fas fa-phone" style="color:var(--primary);width:18px;" aria-hidden="true"></i> <strong>Phone:</strong> <a href="tel:+2348083940039">+234 808 394 0039</a></div>
          <div><i class="fab fa-whatsapp" style="color:#25d366;width:18px;" aria-hidden="true"></i> <strong>WhatsApp:</strong> <a href="https://wa.me/2347065556569" target="_blank" rel="noopener noreferrer">+234 706 555 6569</a></div>
        </div>
      </div>
    </div>
  );
}
