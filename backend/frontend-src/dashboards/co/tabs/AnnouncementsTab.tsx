/** Announcements — write a message, choose who receives it, confirm, and review what was sent before. */
import { useState } from 'preact/hooks';
import { announcementApi } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import { BusyButton, Field, Loadable, SectionHead, Tag } from '../components/ui';
import { errorText } from '../lib/format';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';

const TARGETS = ['All Users', 'All Players', 'All Clubs', 'All Agents', 'All Scouts', 'All Data Scouts'];
const TYPES = ['General', 'Competition Announcement', 'Platform News', 'Maintenance Notice', 'Policy Update'];

export default function AnnouncementsTab({ active }: { active: boolean }) {
  const { toast, version, refresh } = useDash();
  const history = useLoad((signal) => announcementApi.list(signal), [version], active);
  const [form, setForm] = useState({ title: '', body: '', target: TARGETS[0], type: TYPES[0] });
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const valid = form.title.trim().length >= 3 && form.body.trim().length >= 10;

  const send = async () => {
    setBusy(true);
    try {
      const result = await announcementApi.send({ ...form, title: form.title.trim(), body: form.body.trim() });
      const count = Number(result.announcement?.sent_count ?? result.announcement?.sentCount ?? 0);
      toast(`Announcement sent${count ? ` to ${count.toLocaleString()} account${count === 1 ? '' : 's'}` : ''}.`, 'success');
      setForm({ title: '', body: '', target: TARGETS[0], type: TYPES[0] });
      setConfirm(false);
      refresh();
    } catch (failure) {
      toast(errorText(failure), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="co-columns">
      <form class="card" onSubmit={(event) => { event.preventDefault(); if (valid) setConfirm(true); }} noValidate>
        <SectionHead title="New announcement" icon="fa-bullhorn" note="Recipients get a notification in their dashboard." />
        <div class="form-row">
          <Field label="Audience" value={form.target} onInput={set('target')} options={TARGETS} />
          <Field label="Type" value={form.type} onInput={set('type')} options={TYPES} />
        </div>
        <Field label="Title" value={form.title} onInput={set('title')} required maxLength={140} error={form.title && form.title.trim().length < 3 ? 'Use at least 3 characters.' : undefined} />
        <Field label="Message" value={form.body} onInput={set('body')} required rows={7} maxLength={3000} hint={`${form.body.length}/3000`} error={form.body && form.body.trim().length < 10 ? 'Write at least 10 characters.' : undefined} />
        {form.title || form.body ? (
          <div class="co-preview" aria-label="Preview">
            <span class="co-muted">Preview</span>
            <h4>{form.title || 'Title'}</h4>
            <p class="co-prose">{form.body || 'Message'}</p>
          </div>
        ) : null}
        <div class="btn-row" style="justify-content:flex-end;margin-top:.75rem;">
          <BusyButton type="submit" busy={busy} disabled={!valid} busyLabel="Sending…"><i class="fas fa-paper-plane" aria-hidden="true"></i> Review and send</BusyButton>
        </div>
      </form>
      <div class="card">
        <SectionHead title="Sent announcements" icon="fa-clock-rotate-left" />
        <Loadable state={history} label="Announcements">
          {(data) => (data.announcements.length ? (
            <ul class="co-notices">
              {data.announcements.map((item) => (
                <li key={item.id} class="co-notice">
                  <div class="co-notice__main">
                    <span class="co-notice__title">{item.title} <Tag tone="blue">{item.type || 'General'}</Tag></span>
                    <span class="co-prose">{item.body}</span>
                    <span class="co-muted">{item.target} · {item.dateSent}{Number(item.sentCount) ? ` · ${Number(item.sentCount).toLocaleString()} recipients` : ''}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : <EmptyState compact icon="fa-bullhorn" title="Nothing sent yet" hint="Announcements you send are kept here." />)}
        </Loadable>
      </div>
      {confirm ? (
        <ConfirmDialog title="Send this announcement?" icon="fa-paper-plane" busy={busy} confirmLabel="Send now"
          message={`“${form.title.trim()}” will be sent to ${form.target.toLowerCase()}. It cannot be recalled once sent.`} onConfirm={send} onCancel={() => setConfirm(false)} />
      ) : null}
    </div>
  );
}
