/** My Conversations — reply to customers, keep internal notes, then resolve, escalate or hand back a ticket. */
import { useEffect, useState } from 'preact/hooks';
import { careApi } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import Conversation from '../components/Conversation';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import ModalDrawer from '../components/ModalDrawer';
import { Avatar, BusyButton, Field, KV, Stale, Tag } from '../components/ui';
import { errorText, formatDateTime, timeAgo, titleCase } from '../lib/format';
import { useDash } from '../state/useDash';
import { useDesk } from '../state/useDesk';
import type { Ticket } from '../types';

function EndModal({ ticket, onClose, onDone }: { ticket: Ticket; onClose: () => void; onDone: () => void }) {
  const { toast } = useDash();
  const [outcome, setOutcome] = useState<'resolved' | 'escalated'>('resolved');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const short = notes.trim().length < 10;
  const submit = async (event: Event) => {
    event.preventDefault();
    if (short || busy) return;
    setBusy(true);
    setError('');
    try {
      await careApi.end(ticket.ticket_id, outcome, notes.trim());
      toast(outcome === 'resolved' ? 'Ticket resolved. The customer has been told.' : 'Ticket escalated to the administrators.', 'success');
      onDone();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ModalDrawer title={<><i class="fas fa-flag-checkered" aria-hidden="true"></i> Close ticket {ticket.ticket_id}</>} onClose={onClose} width={500} labelId="cc-end">
      <form onSubmit={submit} noValidate>
        <div class="cc-choice" role="radiogroup" aria-label="Outcome">
          <button type="button" role="radio" aria-checked={outcome === 'resolved'} class={outcome === 'resolved' ? 'on' : ''} onClick={() => setOutcome('resolved')}><strong><i class="fas fa-circle-check" aria-hidden="true"></i> Resolved</strong><span>The customer's issue is sorted.</span></button>
          <button type="button" role="radio" aria-checked={outcome === 'escalated'} class={outcome === 'escalated' ? 'on' : ''} onClick={() => setOutcome('escalated')}><strong><i class="fas fa-arrow-up-right-dots" aria-hidden="true"></i> Escalate</strong><span>An administrator needs to act.</span></button>
        </div>
        <Field label={outcome === 'resolved' ? 'What was done' : 'What the administrators need to do'} value={notes} onInput={setNotes} rows={4} maxLength={2000} required
          hint={short ? `At least 10 characters (${notes.trim().length}/10).` : 'Kept on the ticket for the team.'} />
        {error ? <p class="cc-reason" role="alert">{error}</p> : null}
        <div class="btn-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <BusyButton type="submit" busy={busy} disabled={short} busyLabel="Closing…">{outcome === 'resolved' ? 'Resolve ticket' : 'Escalate ticket'}</BusyButton>
        </div>
      </form>
    </ModalDrawer>
  );
}

export default function ChatsTab() {
  const { toast, requested, goTab } = useDash();
  const { chats, error, reload } = useDesk();
  const [selected, setSelected] = useState('');
  const [ending, setEnding] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [releaseBusy, setReleaseBusy] = useState(false);
  const [note, setNote] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);
  const [extraNotes, setExtraNotes] = useState<Record<string, { note: string; by: string; at: string | null }[]>>({});

  useEffect(() => { if (requested?.tab === 'chats' && requested.view) setSelected(requested.view); }, [requested]);
  // Keep a valid selection as conversations open and close.
  useEffect(() => {
    if (!chats) return;
    if (!chats.some((ticket) => ticket.ticket_id === selected)) setSelected(chats[0]?.ticket_id ?? '');
  }, [chats, selected]);

  if (!chats) return error ? <div class="card"><EmptyState tone="error" title="Your conversations could not be loaded" hint={error} onRetry={reload} /></div> : <EnejiLoader label="Loading your conversations…" />;
  if (!chats.length) {
    return (
      <div class="card"><EmptyState icon="fa-comments" title="You have no open conversations" hint="Take a ticket from the queue to start helping a customer.">
        <button type="button" class="btn btn-primary btn-sm" style="margin-top:.6rem;" onClick={() => goTab('queue')}>Open the queue</button>
      </EmptyState></div>
    );
  }
  const ticket = chats.find((item) => item.ticket_id === selected) ?? chats[0];
  const customer = ticket.customer;
  const notes = [...ticket.internal_notes, ...(extraNotes[ticket.ticket_id] ?? []).filter((added) => !ticket.internal_notes.some((saved) => saved.note === added.note && saved.at === added.at))];

  const addNote = async (event: Event) => {
    event.preventDefault();
    if (note.trim().length < 3 || noteBusy) return;
    setNoteBusy(true);
    try {
      const result = await careApi.note(ticket.ticket_id, note.trim());
      setExtraNotes((current) => ({ ...current, [ticket.ticket_id]: [...(current[ticket.ticket_id] ?? []), result.note] }));
      setNote('');
    } catch (failure) {
      toast(errorText(failure), 'error');
    } finally {
      setNoteBusy(false);
    }
  };
  const release = async () => {
    setReleaseBusy(true);
    try {
      await careApi.release(ticket.ticket_id);
      toast('The ticket is back in the queue.', 'info');
      setReleasing(false);
      reload();
    } catch (failure) {
      toast(errorText(failure), 'error');
    } finally {
      setReleaseBusy(false);
    }
  };

  return (
    <>
      {error ? <Stale error={error} onRetry={reload} /> : null}
      <div class="cc-work">
        <nav class="card cc-threads" aria-label="Open conversations">
          {chats.map((item) => (
            <button key={item.ticket_id} type="button" class="cc-thread" aria-current={item.ticket_id === ticket.ticket_id ? 'true' : undefined} onClick={() => setSelected(item.ticket_id)}>
              <Avatar name={item.user_name || 'Customer'} photo={item.customer?.photo} size={36} />
              <span class="cc-thread__main"><strong>{item.user_name || 'Customer'}</strong><span>{item.last_message || item.topic}</span></span>
              <span class="cc-muted">{timeAgo(item.updated_at)}</span>
            </button>
          ))}
        </nav>

        <section class="card cc-chat" aria-label="Conversation">
          <div class="cc-chat__head">
            <Avatar name={ticket.user_name || 'Customer'} photo={customer?.photo} size={44} />
            <div>
              <strong>{ticket.user_name || 'Customer'}</strong>
              <div class="cc-muted">{titleCase(ticket.user_type) || 'Account'} · <span class="cc-mono">{ticket.ticket_id}</span> · {ticket.topic}</div>
            </div>
            <div class="btn-row">
              <button type="button" class="btn btn-ghost btn-sm" onClick={() => setReleasing(true)}><i class="fas fa-rotate-left" aria-hidden="true"></i> Hand back</button>
              <button type="button" class="btn btn-primary btn-sm" onClick={() => setEnding(true)}><i class="fas fa-flag-checkered" aria-hidden="true"></i> Close ticket</button>
            </div>
          </div>
          <Conversation key={ticket.ticket_id} ticket={ticket} onSent={reload} />
        </section>

        <aside class="card cc-side" aria-label="Customer and notes">
          <h3 class="cc-sub" style="margin-top:0;">Customer</h3>
          <KV rows={[
            ['Name', customer?.name || ticket.user_name], ['Account', titleCase(ticket.user_type)], ['ID', customer?.id ? <span class="cc-mono">{customer.id}</span> : ''],
            ['Email', customer?.email ? <a href={`mailto:${customer.email}`}>{customer.email}</a> : ''], ['Phone', customer?.phone ? <a href={`tel:${customer.phone}`}>{customer.phone}</a> : ''],
            ['Location', [customer?.state, customer?.country].filter(Boolean).join(', ')],
            ['Opened', formatDateTime(ticket.opened_at)], ['Taken', formatDateTime(ticket.accepted_at)],
          ]} />
          <p class="cc-muted" style="margin:.5rem 0;"><Tag tone="blue">{ticket.topic}</Tag></p>
          {ticket.reason ? <p class="cc-prose" style="font-size:.8rem;">{ticket.reason}</p> : null}
          <h3 class="cc-sub">Internal notes</h3>
          {notes.length ? (
            <ul class="cc-notes">{notes.map((item, index) => <li key={index}>{item.note}<small>{item.by} · {formatDateTime(item.at)}</small></li>)}</ul>
          ) : <p class="cc-muted" style="margin-bottom:.5rem;">No notes yet. Notes are never shown to the customer.</p>}
          <form onSubmit={addNote}>
            <label class="sr-only" for="cc-note">Add an internal note</label>
            <textarea id="cc-note" rows={2} maxLength={2000} value={note} placeholder="Add a note for the team" style="width:100%;padding:.5rem .65rem;border:1.5px solid var(--border);border-radius:8px;font-size:.82rem;resize:vertical;" onInput={(event) => setNote(event.currentTarget.value)}></textarea>
            <BusyButton type="submit" busy={noteBusy} disabled={note.trim().length < 3} class="btn btn-outline btn-sm" busyLabel="Saving…">Save note</BusyButton>
          </form>
        </aside>
      </div>
      {ending ? <EndModal ticket={ticket} onClose={() => setEnding(false)} onDone={() => { setEnding(false); reload(); }} /> : null}
      {releasing ? (
        <ConfirmDialog title="Hand this ticket back?" icon="fa-rotate-left" busy={releaseBusy} confirmLabel="Return to queue"
          message="The ticket returns to the queue for another agent. The conversation so far stays on it." onConfirm={release} onCancel={() => setReleasing(false)} />
      ) : null}
    </>
  );
}
