/** Broadcasts — send one announcement to a group of users (dashboard notification + email) and see what was sent before. */
import { useState } from 'preact/hooks';
import { messagesApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import EmptyState from '../../components/EmptyState';
import { Busy, Field, Live, RefreshButton, Section } from '../../components/ui';
import { fmtDateTime, human, listOf, pick } from '../../lib/format';
import { useAction, useAdmin, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

const TARGETS = [
  { value: 'all', label: 'Everyone' }, { value: 'players', label: 'Players' }, { value: 'clubs', label: 'Clubs' }, { value: 'scouts', label: 'Scouts' },
  { value: 'agents', label: 'Agents' }, { value: 'dcos', label: 'DCOs' }, { value: 'supervisors', label: 'Supervisors' },
];
const targetLabel = (value: unknown) => TARGETS.find((item) => item.value === value)?.label ?? human(value);

export default function Broadcasts({ active }: { active: boolean }) {
  const { toast } = useAdmin();
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [target, setTarget] = useState('all');
  const [confirming, setConfirming] = useState(false);
  const { busy, run } = useAction(toast);
  const { data, loading, error, reload } = useLoad<Dict[]>(async (signal) => listOf<Dict>(await messagesApi.history(100, signal), ['messages']), [], active);

  const ready = title.trim().length > 0 && message.trim().length > 0;
  const send = async () => {
    if (await run('send', () => messagesApi.send({ title: title.trim(), message: message.trim(), target_group: target }), `Broadcast sent to ${targetLabel(target).toLowerCase()}. Emails are being delivered.`)) {
      setConfirming(false); setTitle(''); setMessage(''); reload();
    }
  };

  return (
    <div class="grid-2 grid-2--form">
      <Section title="New broadcast" icon="fa-bullhorn" note="Recipients get a notification in their dashboard and an email.">
        <form onSubmit={(event) => { event.preventDefault(); if (ready) setConfirming(true); }}>
          <Field id="bc-target" label="Send to" value={target} onChange={setTarget} options={TARGETS} />
          <Field id="bc-title" label="Title" value={title} onChange={setTitle} required maxLength={140} />
          <Field id="bc-message" label="Message" value={message} onChange={setMessage} rows={7} required maxLength={4000} hint={`${message.length} / 4000 characters`} />
          {ready ? (
            <div class="preview" aria-label="Preview">
              <div class="preview__label">Preview</div>
              <strong>{title}</strong>
              <p>{message}</p>
            </div>
          ) : null}
          <div class="btn-row btn-row--end"><button type="submit" class="btn btn-primary" disabled={!ready || busy === 'send'}><Busy busy={busy === 'send'} idle={<><i class="fas fa-paper-plane" aria-hidden="true"></i> Review and send</>}>Sending…</Busy></button></div>
        </form>
      </Section>

      <Section title="Sent broadcasts" icon="fa-clock-rotate-left" actions={<RefreshButton onClick={reload} busy={loading} />}>
        <Live loading={loading} error={error} onRetry={reload} label="Loading broadcasts…" hasData={!!data}>
          {data?.length ? (
            <ul class="feed">
              {data.map((row, index) => (
                <li key={String(row._id || index)} class="feed__item">
                  <div class="feed__head"><strong>{String(pick(row, ['title', 'subject'], 'Untitled'))}</strong><span class="pill pill-role">{targetLabel(pick(row, ['target', 'recipient_type'], 'all'))}</span></div>
                  <p>{String(pick(row, ['message', 'content'], ''))}</p>
                  <small>{fmtDateTime(pick(row, ['sent_at', 'created_at']))}{row.recipient_count !== undefined ? ` · ${row.recipient_count} recipients` : ''}</small>
                </li>
              ))}
            </ul>
          ) : <EmptyState icon="fa-bullhorn" title="No broadcasts have been sent yet" />}
        </Live>
      </Section>

      {confirming ? (
        <ConfirmDialog title="Send broadcast" icon="fa-bullhorn" message={`“${title.trim()}” will be sent to ${targetLabel(target).toLowerCase()} as a dashboard notification and an email. A broadcast cannot be recalled.`}
          confirmLabel="Send now" busy={busy === 'send'} onConfirm={send} onCancel={() => setConfirming(false)} />
      ) : null}
    </div>
  );
}
