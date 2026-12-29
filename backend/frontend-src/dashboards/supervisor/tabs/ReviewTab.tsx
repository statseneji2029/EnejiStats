/** Review — submissions waiting for a decision and the history of past decisions. */
import { useEffect, useState } from 'preact/hooks';
import { reviewApi } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import ModalDrawer from '../components/ModalDrawer';
import { SectionHead, Stale, Tag } from '../components/Shared';
import SubTabs from '../components/SubTabs';
import { errorText, fixtureName, formatDate, formatDateTime, formatTime, place, plural, titleCase } from '../lib/format';
import { useLoad } from '../state/useLoad';
import { useSupervisor } from '../state/useSupervisor';
import type { Dict, Submission } from '../types';

type View = 'pending' | 'history';

const decided = (status: string) => ['approved', 'verified', 'completed', 'paid'].includes(status) ? 'approved' : status === 'rejected' ? 'rejected' : 'waiting';
function Verdict({ status }: { status: string }) {
  const value = decided(status);
  return value === 'approved' ? <Tag tone="green" icon="fa-check-double">Approved</Tag>
    : value === 'rejected' ? <Tag tone="red" icon="fa-rotate-left">Sent back</Tag>
      : <Tag tone="violet" icon="fa-clipboard-check">Awaiting review</Tag>;
}
const kindLabel = (s: Submission) => s.kind === 'team' ? 'Team statistics' : s.kind === 'not_tracked' ? 'Match not tracked' : plural(s.players.length, 'player');
const after = (minutes: number | null) => minutes === null ? '' : minutes < 0 ? `${Math.abs(minutes)} min before kickoff` : minutes < 180 ? `${minutes} min after kickoff` : `${Math.round(minutes / 60)} h after kickoff`;

/** Team totals arrive as {home:{…}, away:{…}} or {metric:{home,away}}; both are shown as one table. */
function TeamTotals({ totals }: { totals: Dict }) {
  const sided = totals.home && totals.away && typeof totals.home === 'object';
  const keys = sided ? Array.from(new Set([...Object.keys(totals.home), ...Object.keys(totals.away)])) : Object.keys(totals);
  const value = (key: string, side: 'home' | 'away') => {
    const raw = sided ? totals[side]?.[key] : totals[key]?.[side];
    return raw !== null && typeof raw === 'object' ? Object.entries(raw).map(([k, v]) => `${titleCase(k)} ${v}`).join(', ') : raw ?? 0;
  };
  if (!keys.length) return <p class="sv-muted">No team events were recorded.</p>;
  return (
    <div class="table-scroll"><table class="sv-table">
      <caption class="sr-only">Team statistics</caption>
      <thead><tr><th scope="col">Statistic</th><th scope="col">Home</th><th scope="col">Away</th></tr></thead>
      <tbody>{keys.map((key) => <tr key={key}><th scope="row">{titleCase(key)}</th><td>{value(key, 'home')}</td><td>{value(key, 'away')}</td></tr>)}</tbody>
    </table></div>
  );
}

function Detail({ row, onClose, onDecide }: { row: Submission; onClose: () => void; onDecide: (kind: 'approve' | 'reject') => void }) {
  const { uid } = useSupervisor();
  const full = useLoad((signal) => reviewApi.detail(uid, row.id, signal), [uid, row.id, row.status], true);
  const s = full.data ?? row;
  const waiting = decided(s.status) === 'waiting';
  return (
    <ModalDrawer title={fixtureName(s)} onClose={onClose} width={820}>
      <div class="sv-chips">
        <Verdict status={s.status} /><Tag>{kindLabel(s)}</Tag>
        {s.home_score !== null && s.home_score !== undefined ? <Tag tone="blue">Score {s.home_score} – {s.away_score ?? 0}</Tag> : null}
      </div>
      <dl class="kv-grid sv-kv">
        <dt class="kv-k">Officer</dt><dd class="kv-v">{s.dco_name || 'Not recorded'}</dd>
        <dt class="kv-k">Kickoff</dt><dd class="kv-v">{formatDate(s.match_date)} {formatTime(s.match_time)}</dd>
        <dt class="kv-k">Venue</dt><dd class="kv-v">{place(s.venue, s.venue_address, s.venue_lga, s.venue_state, s.venue_country) || 'Not recorded'}</dd>
        {s.competition ? <><dt class="kv-k">Competition</dt><dd class="kv-v">{s.competition}</dd></> : null}
        <dt class="kv-k">Submitted</dt><dd class="kv-v">{formatDateTime(s.submitted_at)}{s.minutes_after_kickoff !== null ? ` · ${after(s.minutes_after_kickoff)}` : ''}</dd>
        <dt class="kv-k">Events recorded</dt><dd class="kv-v">{s.event_count}</dd>
        <dt class="kv-k">Location check</dt><dd class="kv-v">{s.gps.summary || titleCase(s.gps.status) || 'No location evidence recorded'}</dd>
        {s.reason ? <><dt class="kv-k">Officer's reason</dt><dd class="kv-v">{s.reason}</dd></> : null}
        {s.supervisor_notes ? <><dt class="kv-k">Review notes</dt><dd class="kv-v">{s.supervisor_notes}</dd></> : null}
        {s.reviewed_at ? <><dt class="kv-k">Decided</dt><dd class="kv-v">{formatDateTime(s.reviewed_at)}</dd></> : null}
      </dl>

      {s.players.map((player) => (
        <section class="sv-player" key={player.player_id || player.name}>
          <h3>{player.jersey_number ? <span class="sv-shirt">{player.jersey_number}</span> : null} {player.name}</h3>
          <p class="sv-muted">{[player.position, player.club, player.level ? titleCase(player.level) : '', player.minutes !== null ? `${player.minutes} minutes played` : ''].filter(Boolean).join(' · ')}</p>
          {Object.keys(player.metrics).length === 0 ? <p class="sv-muted">No statistics recorded for this player.</p> : (
            <dl class="sv-facts sv-facts--metrics">{Object.entries(player.metrics).map(([key, value]) => <div key={key}><dt>{titleCase(key)}</dt><dd>{value}</dd></div>)}</dl>
          )}
        </section>
      ))}

      {full.error ? <Stale error={full.error} onRetry={full.reload} /> : null}
      {!full.data && full.loading ? <EnejiLoader variant="inline" label="Loading the event record…" /> : null}
      {s.kind === 'team' && s.team_totals ? <><h3 class="sv-sub">Team statistics</h3><TeamTotals totals={s.team_totals} /></> : null}
      {s.timeline && s.timeline.length ? (
        <>
          <h3 class="sv-sub">Event record ({s.timeline.length})</h3>
          <ol class="sv-events sv-events--scroll">
            {s.timeline.map((e, i) => <li key={i}><span class="sv-events__min">{e.minute}'</span><span><strong>{e.label}</strong>{e.detail ? ` · ${e.detail}` : ''}{e.who ? ` · ${e.who}` : ''}{e.team ? <em> ({e.team})</em> : null}</span></li>)}
          </ol>
        </>
      ) : null}

      {waiting ? (
        <div class="sv-actions sv-actions--sticky">
          <button type="button" class="btn btn-primary" onClick={() => onDecide('approve')}><i class="fas fa-check" aria-hidden="true"></i> Approve</button>
          <button type="button" class="btn btn-danger" onClick={() => onDecide('reject')}><i class="fas fa-rotate-left" aria-hidden="true"></i> Send back</button>
        </div>
      ) : null}
    </ModalDrawer>
  );
}

export default function ReviewTab({ active }: { active: boolean }) {
  const { uid, versions, requested, toast, refresh } = useSupervisor();
  const [view, setView] = useState<View>('pending');
  const [status, setStatus] = useState('');
  const [openId, setOpenId] = useState('');
  const [decision, setDecision] = useState<{ kind: 'approve' | 'reject'; row: Submission } | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useLoad((signal) => reviewApi.pending(uid, signal), [uid, versions.reviews], active);
  const history = useLoad((signal) => reviewApi.history(uid, status, signal), [uid, versions.reviews, status], active && view === 'history');

  useEffect(() => {
    if (requested?.tab === 'review' && (requested.view === 'pending' || requested.view === 'history')) setView(requested.view);
  }, [requested?.nonce]);

  const source = view === 'pending' ? pending : history;
  const rows = source.data ?? [];
  const opened = [...(pending.data ?? []), ...(history.data ?? [])].find((r) => r.id === openId) ?? null;

  const decide = async (notes: string) => {
    if (!decision) return;
    setBusy(true);
    try {
      if (decision.kind === 'approve') await reviewApi.approve(uid, decision.row.id, notes.trim());
      else await reviewApi.reject(uid, decision.row.id, notes.trim());
      toast(decision.kind === 'approve' ? 'Submission approved' : 'Sent back to the officer', 'success');
      setOpenId('');
    } catch (error) {
      toast(errorText(error), 'error', 7000);
    } finally {
      setBusy(false);
      setDecision(null);
      refresh(['reviews', 'earnings', 'assignments', 'monitoring']);
    }
  };

  return (
    <>
      <SectionHead icon="fa-clipboard-check" title="Review" note="Statistics are approved as recorded, or sent back to the officer to correct" />
      <SubTabs<View> label="Review view" active={view} onChange={setView} items={[
        { id: 'pending', label: 'Awaiting review', icon: 'fa-hourglass-half', badge: pending.data?.length || 0 },
        { id: 'history', label: 'History', icon: 'fa-clock-rotate-left' },
      ]} />
      {view === 'history' ? (
        <div class="sv-filters">
          <select class="sv-select" aria-label="Filter by decision" value={status} onChange={(e) => setStatus((e.target as HTMLSelectElement).value)}>
            <option value="">All submissions</option><option value="approved">Approved</option><option value="rejected">Sent back</option>
          </select>
        </div>
      ) : null}

      {source.error ? <Stale error={source.error} onRetry={source.reload} /> : null}
      {!source.data ? (source.error ? null : <EnejiLoader label="Loading submissions…" />) : rows.length === 0 ? (
        <div class="card"><EmptyState icon={view === 'pending' ? 'fa-circle-check' : 'fa-folder-open'} title={view === 'pending' ? 'Nothing is waiting for review' : 'No submissions found'}
          hint={view === 'pending' ? 'New submissions from your officers appear here as soon as they are sent.' : undefined} /></div>
      ) : (
        <div class="sv-match-grid">
          {rows.map((row) => (
            <article class="card sv-sub-card" key={row.id}>
              <span class="sv-match__top"><Verdict status={row.status} /><span>{formatDateTime(row.submitted_at)}</span></span>
              <strong class="sv-match__name">{fixtureName(row)}</strong>
              <span class="sv-muted">{formatDate(row.match_date)} {formatTime(row.match_time)}{row.venue ? ` · ${row.venue}` : ''}</span>
              <span><i class="fas fa-user" aria-hidden="true"></i> {row.dco_name || 'Officer not recorded'}</span>
              <span class="sv-chips">
                <Tag tone="blue">{kindLabel(row)}</Tag>
                <Tag>{plural(row.event_count, 'event')}</Tag>
                {row.home_score !== null && row.home_score !== undefined ? <Tag>Score {row.home_score} – {row.away_score ?? 0}</Tag> : null}
              </span>
              {row.players.length ? <span class="sv-muted">{row.players.map((p) => p.name).join(', ')}</span> : null}
              {row.kind === 'not_tracked' && row.reason ? <span class="sv-reason">{row.reason}</span> : null}
              <div class="sv-actions">
                <button type="button" class="btn btn-outline btn-sm" onClick={() => setOpenId(row.id)}><i class="fas fa-eye" aria-hidden="true"></i> Open</button>
                {decided(row.status) === 'waiting' ? (
                  <>
                    <button type="button" class="btn btn-primary btn-sm" onClick={() => setDecision({ kind: 'approve', row })}>Approve</button>
                    <button type="button" class="btn btn-warn-outline btn-sm" onClick={() => setDecision({ kind: 'reject', row })}>Send back</button>
                  </>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}

      {opened ? <Detail row={opened} onClose={() => setOpenId('')} onDecide={(kind) => setDecision({ kind, row: opened })} /> : null}
      {decision ? (
        <ConfirmDialog busy={busy} danger={decision.kind === 'reject'}
          icon={decision.kind === 'approve' ? 'fa-check' : 'fa-rotate-left'}
          title={decision.kind === 'approve' ? 'Approve submission' : 'Send back to officer'}
          message={decision.kind === 'approve'
            ? `${fixtureName(decision.row)} by ${decision.row.dco_name}. Approval publishes the statistics and counts them for payment. It cannot be undone here.`
            : `${decision.row.dco_name} will see your reason and can submit again.`}
          confirmLabel={decision.kind === 'approve' ? 'Approve' : 'Send back'}
          reasonLabel={decision.kind === 'approve' ? 'Notes (optional)' : 'What needs to be corrected'}
          reasonRequired={decision.kind === 'reject'} reasonMinLength={decision.kind === 'reject' ? 5 : 0}
          onCancel={() => setDecision(null)} onConfirm={(notes) => { void decide(notes); }} />
      ) : null}
    </>
  );
}
