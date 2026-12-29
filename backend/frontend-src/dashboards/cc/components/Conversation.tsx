/** Conversation — the message thread of one ticket, refreshed every few seconds, with the reply box. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { careApi, isAbortError } from '../api';
import { onLive } from '../lib/live';
import { errorText, formatDate, parse } from '../lib/format';
import type { ChatMessage, Ticket } from '../types';
import EmptyState from './EmptyState';
import EnejiLoader from './EnejiLoader';

const QUICK = [
  'Hello, thank you for contacting EnejiStats support. How can I help you today?',
  'Thank you. I am looking into this for you now.',
  'Could you share a little more detail, such as the date and the reference shown on your dashboard?',
  'This has been sorted. Is there anything else I can help you with?',
];
const clockTime = (value: string | null) => parse(value)?.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) ?? '';

export default function Conversation({ ticket, readOnly, onSent }: { ticket: Ticket; readOnly?: boolean; onSent?: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const log = useRef<HTMLDivElement>(null);
  const count = useRef(0);

  useEffect(() => {
    setMessages(null); setError(''); setDraft(''); count.current = 0;
    let controller = new AbortController();
    const load = () => {
      controller = new AbortController();
      careApi.messages(ticket.ticket_id, controller.signal)
        .then((data) => { setMessages(data.messages); setError(''); })
        .catch((failure) => { if (!isAbortError(failure)) setError(errorText(failure, 'Messages could not be refreshed.')); });
    };
    load();
    const timer = readOnly ? 0 : window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 5000);
    // A reply appears the moment it is stored; the timer above is the fallback while the connection is down.
    let lastLive = 0;
    const off = readOnly ? () => undefined : onLive(() => {
      if (document.visibilityState !== 'visible' || Date.now() - lastLive < 800) return;
      lastLive = Date.now();
      controller.abort();
      load();
    });
    return () => { off(); controller.abort(); if (timer) window.clearInterval(timer); };
  }, [ticket.ticket_id, readOnly, attempt]);

  // Stay at the newest message when one arrives.
  useEffect(() => {
    const total = messages?.length ?? 0;
    if (total !== count.current && log.current) log.current.scrollTop = log.current.scrollHeight;
    count.current = total;
  }, [messages]);

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const result = await careApi.send(ticket.ticket_id, text);
      setMessages((current) => [...(current ?? []), result.message]);
      setDraft('');
      setError('');
      onSent?.();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSending(false);
    }
  };

  let lastDay = '';
  return (
    <>
      <div class="cc-log" ref={log} role="log" aria-live="polite" aria-label={`Conversation with ${ticket.user_name || 'the customer'}`} tabIndex={0}>
        {messages === null ? (
          error ? <EmptyState compact tone="error" title="The conversation could not be loaded" hint={error} onRetry={() => setAttempt((n) => n + 1)} /> : <EnejiLoader variant="inline" label="Loading conversation…" />
        ) : !messages.length ? (
          <EmptyState compact icon="fa-comment-dots" title="No messages yet" hint={ticket.reason ? `The customer wrote: “${ticket.reason}”` : 'Say hello to start the conversation.'} />
        ) : messages.map((message) => {
          const day = formatDate(message.created_at);
          const divider = day && day !== lastDay ? <span class="cc-day" key={`d-${message.id}`}>{day}</span> : null;
          lastDay = day || lastDay;
          return [divider, (
            <div key={message.id} class={`cc-bubble ${message.from === 'me' ? 'cc-bubble--me' : message.from === 'staff' ? 'cc-bubble--staff' : ''}`}>
              {message.text}
              <small>{message.from === 'me' ? 'You' : message.from === 'staff' ? message.sender_name || 'Support' : ticket.user_name || 'Customer'} · {clockTime(message.created_at)}</small>
            </div>
          )];
        })}
      </div>
      {messages !== null && error ? <p class="cc-reason" role="alert">{error}</p> : null}
      {readOnly ? null : (
        <>
          <div class="cc-quick" aria-label="Quick replies">
            {QUICK.map((reply, index) => <button key={index} type="button" onClick={() => setDraft(reply)} title={reply}>{reply.length > 34 ? `${reply.slice(0, 34)}…` : reply}</button>)}
          </div>
          <form class="cc-compose" onSubmit={(event) => { event.preventDefault(); void send(); }}>
            <label class="sr-only" for={`cc-reply-${ticket.ticket_id}`}>Your reply</label>
            <textarea id={`cc-reply-${ticket.ticket_id}`} rows={2} maxLength={4000} value={draft} placeholder="Write a reply. Enter sends, Shift+Enter adds a line."
              onInput={(event) => setDraft(event.currentTarget.value)}
              onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); } }}></textarea>
            <button type="submit" class="btn btn-primary" disabled={sending || !draft.trim()} aria-label="Send reply"><i class={`fas ${sending ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`} aria-hidden="true"></i> <span class="cc-hide-sm">Send</span></button>
          </form>
        </>
      )}
    </>
  );
}
