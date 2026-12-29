/** My Officers — the team, each officer's live presence, workload and review record. */
import { useState } from 'preact/hooks';
import { teamApi } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import { Avatar, Contacts, PresenceLabel, SectionHead, Stale, Tag } from '../components/Shared';
import { errorText, fixtureName, formatDate, formatDateTime, formatTime, place, plural } from '../lib/format';
import { useLoad } from '../state/useLoad';
import { useNow, useSupervisor } from '../state/useSupervisor';
import type { TeamOfficer } from '../types';

export default function TeamTab({ active }: { active: boolean }) {
  const { uid, versions, toast, refresh, goTab } = useSupervisor();
  const team = useLoad((signal) => teamApi.list(uid, signal), [uid, versions.team, versions.monitoring, versions.assignments, versions.reviews], active);
  const [email, setEmail] = useState('');
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<TeamOfficer | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(10000, active);

  const add = async (event: Event) => {
    event.preventDefault();
    setAdding(true);
    try {
      await teamApi.add(uid, email.trim());
      toast('Officer added to your team', 'success');
      setEmail('');
      team.reload();
      refresh(['monitoring', 'messages']);
    } catch (error) {
      toast(errorText(error), 'error', 7000);
    } finally {
      setAdding(false);
    }
  };
  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await teamApi.remove(uid, removing.id);
      toast(`${removing.name} removed from your team`, 'success');
    } catch (error) {
      toast(errorText(error), 'error', 7000);
    } finally {
      setBusy(false);
      setRemoving(null);
      team.reload();
      refresh(['monitoring', 'messages']);
    }
  };

  if (!team.data) {
    if (team.error) return <div class="card"><EmptyState tone="error" title="Your officers could not be loaded" hint={team.error} onRetry={team.reload} /></div>;
    return <EnejiLoader label="Loading your officers…" />;
  }

  return (
    <>
      {team.error ? <Stale error={team.error} onRetry={team.reload} /> : null}
      <div class="card">
        <SectionHead icon="fa-users" title="My officers" note={`${team.data.length} of 11 places used`} />
        <form class="sv-inline-form" onSubmit={add}>
          <label class="sr-only" for="sv-add-dco">Officer email</label>
          <input id="sv-add-dco" type="email" required placeholder="Officer's registered email" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} />
          <button type="submit" class="btn btn-primary btn-sm" disabled={adding || team.data.length >= 11}><i class="fas fa-user-plus" aria-hidden="true"></i> {adding ? 'Adding…' : 'Add officer'}</button>
        </form>
      </div>

      {team.data.length === 0 ? (
        <div class="card"><EmptyState icon="fa-user-group" title="No officers on your team yet" hint="Add an officer with the email they registered with." /></div>
      ) : (
        <div class="sv-team-grid">
          {team.data.map((officer) => (
            <article class="card sv-teamcard" key={officer.id}>
              <header>
                <Avatar name={officer.name} photo={officer.photo} presence={officer.presence} size={54} />
                <div class="sv-row__main">
                  <strong>{officer.name}</strong>
                  <PresenceLabel presence={officer.presence} now={now} />
                  <span class="sv-muted sv-mono">{officer.id}</span>
                </div>
              </header>
              <div class="sv-chips">
                <Tag>Tier {officer.tier || '1'}</Tag>
                {officer.active === false ? <Tag tone="red">Account inactive</Tag> : officer.available === false ? <Tag tone="amber">Unavailable</Tag> : <Tag tone="green">Available</Tag>}
                {place(officer.city, officer.lga, officer.state, officer.country) ? <Tag icon="fa-location-dot">{place(officer.city, officer.lga, officer.state, officer.country)}</Tag> : null}
              </div>
              <dl class="sv-facts">
                <div><dt>Open</dt><dd>{officer.open}</dd></div>
                <div><dt>Approved work</dt><dd>{officer.completed}</dd></div>
                <div><dt>Submissions</dt><dd>{officer.submissions}</dd></div>
                <div><dt>Sent back</dt><dd>{officer.returned}</dd></div>
                <div><dt>Declined</dt><dd>{officer.declined}</dd></div>
                <div><dt>Approval rate</dt><dd>{officer.approval_rate === null ? '—' : `${officer.approval_rate}%`}</dd></div>
              </dl>
              <p class="sv-muted">
                {officer.next ? <>Next: <strong>{fixtureName(officer.next)}</strong>, {formatDate(officer.next.match_date)} {formatTime(officer.next.match_time)}</> : 'No upcoming match'}
                <br />{officer.last_submission ? `Last submission ${formatDateTime(officer.last_submission)}` : 'No submissions yet'}
              </p>
              <footer class="sv-actions">
                <Contacts officer={officer} />
                <button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('messages', `chat:${officer.id}`)}><i class="fas fa-comment" aria-hidden="true"></i> Message</button>
                <button type="button" class="btn btn-warn-outline btn-sm" onClick={() => setRemoving(officer)}>Remove</button>
              </footer>
            </article>
          ))}
        </div>
      )}
      {removing ? (
        <ConfirmDialog title="Remove officer" danger busy={busy} icon="fa-user-minus" confirmLabel="Remove"
          message={`Remove ${removing.name} from your team?${removing.open ? ` They still have ${plural(removing.open, 'open assignment')}.` : ''}`}
          onCancel={() => setRemoving(null)} onConfirm={() => { void remove(); }} />
      ) : null}
    </>
  );
}
