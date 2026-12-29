/**
 * Match Centre — the register of matches. Schedule a match, move it through
 * its lifecycle (scheduled → live → completed, or postponed / cancelled),
 * manage its supervisors, dispatch field staff and read its audit trail.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { matchApi, messageOf, opsApi } from '../api';
import EmptyState from '../components/EmptyState';
import ModalDrawer from '../components/ModalDrawer';
import { Busy, Chips, CopyText, Field, KeyValues, Live, Pager, RefreshButton, Section, StatusBadge } from '../components/ui';
import { fmtCount, fmtDate, fmtDateTime, human, listOf, personName, pick, toNumber } from '../lib/format';
import { useAction, useAdmin, useDebounced, useLoad } from '../state/useAdmin';
import type { Dict } from '../types';
import CreateMatch, { MAX_SUPERVISORS } from './matchcentre/CreateMatch';

type Filter = '' | 'scheduled' | 'live' | 'postponed' | 'completed' | 'cancelled';
const PAGE_SIZE = 20;
/** Same lifecycle the server enforces (match_lifecycle_service.TRANSITIONS). */
const NEXT: Record<string, string[]> = { scheduled: ['live', 'postponed', 'cancelled'], live: ['completed', 'postponed', 'cancelled'], postponed: ['scheduled', 'cancelled'], completed: [], cancelled: [] };
const TRACKING_LABEL: Record<string, string> = { no_tracking: 'No tracking', club_only: 'Club stats', club_and_players: 'Club + players', player_only: 'Players only', required: 'Tracking required' };
const matchId = (row: Dict) => String(pick(row, ['match_id', 'id', '_id']));
const supId = (row: Dict) => String(pick(row, ['id', 'supervisor_id', 'user_id', '_id']));
const tracked = (row: Dict) => String(row.tracking_agreement || '') !== 'no_tracking';

function ManageMatch({ match, supervisors, onClose, onChanged }: { match: Dict; supervisors: Dict[]; onClose: () => void; onChanged: () => void }) {
  const { toast } = useAdmin();
  const id = matchId(match);
  const status = String(match.status || 'scheduled');
  const [panel, setPanel] = useState<'details' | 'status' | 'staff' | 'history'>('details');
  const [next, setNext] = useState(NEXT[status]?.[0] ?? '');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [roster, setRoster] = useState<string[]>(() => listOf<string>(match.supervisor_ids, []).map(String));
  const [dco, setDco] = useState('');
  const [dispatchSup, setDispatchSup] = useState('');
  const { busy, run } = useAction(toast);
  const audit = useLoad<Dict[]>(async (signal) => listOf<Dict>(await matchApi.audit(id, signal), ['events']), [id], panel === 'history');
  const dcos = useLoad<Dict[]>(async (signal) => listOf<Dict>(await opsApi.available({ role: 'dco', country: pick(match, ['venue_country', 'country']), state: pick(match, ['venue_state', 'state']), match_date: match.match_date, match_time: match.match_time, match_id: id, limit: 50 }, signal), ['dcos', 'users']), [id], panel === 'staff' && tracked(match));
  const nameOf = (sid: string) => { const found = supervisors.find((row) => supId(row) === sid); return found ? personName(found, sid) : sid; };
  const reschedule = status === 'postponed' && next === 'scheduled';

  const changeStatus = async (event: Event) => {
    event.preventDefault();
    if (!next) return;
    if (reschedule && (!date || !time)) { toast('Enter the new date and kickoff time.', 'warning'); return; }
    if ((next === 'cancelled' || next === 'postponed') && !reason.trim()) { toast('Give a reason; both clubs are told why.', 'warning'); return; }
    const ok = await run('status', () => matchApi.setStatus(id, { status: next, reason: reason.trim() || undefined, ...(reschedule ? { match_date: date, match_time: time, match_timezone: match.match_timezone || 'Africa/Lagos' } : {}) }), `Match is now ${human(next).toLowerCase()}. Participants have been notified.`);
    if (ok) { onChanged(); onClose(); }
  };
  const saveRoster = async () => {
    if (await run('roster', () => matchApi.setSupervisors(id, roster), 'Supervisor roster updated. Supervisors have been notified.')) onChanged();
  };
  const dispatch = async (event: Event) => {
    event.preventDefault();
    if (!dco && !dispatchSup) { toast('Choose a DCO and/or a supervisor.', 'warning'); return; }
    try {
      if (await run('dispatch', () => matchApi.dispatch(id, { dco_id: dco || undefined, supervisor_id: dispatchSup || undefined }), 'Field staff assigned to this match and notified.')) { onChanged(); onClose(); }
    } catch (error) { toast(messageOf(error), 'error'); }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-futbol" aria-hidden="true"></i> {match.home_team} vs {match.away_team}</>} onClose={onClose} width={760}>
      <Chips label="Match panel" active={panel} onChange={setPanel} items={[{ id: 'details', label: 'Details' }, { id: 'status', label: 'Change status' }, { id: 'staff', label: 'Field staff' }, { id: 'history', label: 'History' }]} />

      {panel === 'details' ? (
        <KeyValues items={[
          ['Match ID', <CopyText value={id} label="Copy match ID" />], ['Status', <StatusBadge value={status} />],
          ['Date', fmtDate(match.match_date)], ['Kickoff', `${match.match_time || '—'} (${match.match_timezone || 'Africa/Lagos'})`],
          ['Venue', match.venue], ['Competition', match.competition], ['Category', human(match.category)],
          ['Tracking', TRACKING_LABEL[String(match.tracking_agreement)] || human(match.tracking_agreement)],
          ['Supervisors', roster.length ? roster.map(nameOf).join(', ') : 'None'], ['Assigned DCO', match.assigned_dco_id], ['Tracking status', human(match.tracking_status)],
          ['Home lineup', human(match.home_lineup_status)], ['Away lineup', human(match.away_lineup_status)],
          ['Home squad', human(match.home_squad_status)], ['Away squad', human(match.away_squad_status)],
          ['Source request', match.source_request_id], ['Created', match.created_at ? fmtDateTime(match.created_at) : ''],
        ]} />
      ) : null}

      {panel === 'status' ? (NEXT[status]?.length ? (
        <form onSubmit={changeStatus}>
          <p class="confirm-dialog__message">This match is <strong>{human(status).toLowerCase()}</strong>. Every change is recorded in the match history and both clubs and the assigned staff are notified.</p>
          <Field id="mm-next" label="New status" value={next} onChange={setNext} options={NEXT[status].map((value) => ({ value, label: value === 'scheduled' ? 'Reschedule' : human(value) }))} />
          {reschedule ? <div class="form-row"><Field id="mm-date" label="New date" type="date" value={date} onChange={setDate} required /><Field id="mm-time" label="New kickoff" type="time" value={time} onChange={setTime} required /></div> : null}
          <Field id="mm-reason" label="Reason" value={reason} onChange={setReason} rows={2} maxLength={1000} required={next === 'cancelled' || next === 'postponed'} />
          {next === 'cancelled' ? <div class="info-note info-note--bad">Cancelling closes the match's open stats requests and returns their reserved tokens. A cancelled match cannot be reopened.</div> : null}
          <div class="btn-row btn-row--end"><button type="submit" class={`btn ${next === 'cancelled' ? 'btn-danger' : 'btn-primary'}`} disabled={busy === 'status'}><Busy busy={busy === 'status'} idle={`Set to ${next === 'scheduled' ? 'rescheduled' : human(next).toLowerCase()}`} /></button></div>
        </form>
      ) : <EmptyState compact icon="fa-lock" title={`A ${human(status).toLowerCase()} match is final`} hint="Its status can no longer be changed." />) : null}

      {panel === 'staff' ? (tracked(match) ? (
        <div class="stack">
          <fieldset class="checks">
            <legend>Supervisor roster ({roster.length} of {MAX_SUPERVISORS})</legend>
            {supervisors.length ? supervisors.map((row) => {
              const sid = supId(row);
              const on = roster.includes(sid);
              return <label key={sid} class="check"><input type="checkbox" checked={on} disabled={!on && roster.length >= MAX_SUPERVISORS} onChange={() => setRoster((list) => (on ? list.filter((item) => item !== sid) : [...list, sid]))} /> {personName(row, sid)}{row.state ? <small> · {row.state}</small> : null}</label>;
            }) : <span class="ad-muted">No active supervisors are registered.</span>}
          </fieldset>
          <div class="btn-row"><button type="button" class="btn btn-outline btn-sm" disabled={busy === 'roster'} onClick={saveRoster}><Busy busy={busy === 'roster'} idle="Save roster" /></button></div>

          <form class="panel" onSubmit={dispatch}>
            <h4 class="panel__title">Assign field staff to this match</h4>
            <div class="form-row">
              <div class="form-group">
                <label for="mm-dco">DCO</label>
                <select id="mm-dco" value={dco} onChange={(event) => setDco(event.currentTarget.value)} disabled={dcos.loading}>
                  <option value="">{dcos.loading ? 'Checking availability…' : dcos.error ? 'Could not load DCOs' : 'No DCO'}</option>
                  {(dcos.data ?? []).map((row) => { const value = String(pick(row, ['dco_id', 'user_id', '_id'])); return <option key={value} value={value} disabled={!!row.conflict_reason}>{personName(row, value)}{row.conflict_reason ? ` — ${row.conflict_reason}` : ''}</option>; })}
                </select>
              </div>
              <div class="form-group">
                <label for="mm-sup">Supervisor</label>
                <select id="mm-sup" value={dispatchSup} onChange={(event) => setDispatchSup(event.currentTarget.value)}>
                  <option value="">No supervisor</option>
                  {supervisors.map((row) => <option key={supId(row)} value={supId(row)}>{personName(row, supId(row))}</option>)}
                </select>
              </div>
            </div>
            <div class="btn-row"><button type="submit" class="btn btn-primary btn-sm" disabled={busy === 'dispatch' || (!dco && !dispatchSup)}><Busy busy={busy === 'dispatch'} idle={<><i class="fas fa-paper-plane" aria-hidden="true"></i> Assign and notify</>} /></button></div>
          </form>
        </div>
      ) : <EmptyState compact icon="fa-ban" title="Stats tracking was not requested for this match" hint="Field staff can only be assigned to tracked matches." />) : null}

      {panel === 'history' ? (
        <Live loading={audit.loading} error={audit.error} onRetry={audit.reload} label="Loading history…" hasData={!!audit.data}>
          {audit.data?.length ? (
            <ol class="timeline">
              {audit.data.map((event, index) => (
                <li key={String(event._id || index)}><span class="timeline__when">{fmtDateTime(event.created_at)}</span><strong>{human(pick(event, ['type', 'action'], 'Event'))}</strong><p>{String(event.description || '')}</p></li>
              ))}
            </ol>
          ) : <EmptyState compact title="No history has been recorded for this match" />}
        </Live>
      ) : null}
    </ModalDrawer>
  );
}

export default function MatchCentreTab({ active }: { active: boolean }) {
  const [status, setStatus] = useState<Filter>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState<Dict | null>(null);
  const term = useDebounced(search.trim());
  useEffect(() => { setPage(1); }, [status, term]);
  const { data, loading, error, reload } = useLoad(async (signal) => {
    const response = await matchApi.matches({ status, q: term, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }, signal);
    return { rows: listOf<Dict>(response, ['matches']), total: toNumber(response.total) };
  }, [status, term, page], active);
  const supervisors = useLoad<Dict[]>(async (signal) => listOf<Dict>(await matchApi.supervisors(signal), ['supervisors']), [], active);
  const names = useMemo(() => new Map((supervisors.data ?? []).map((row) => [supId(row), personName(row, supId(row))])), [supervisors.data]);

  return (
    <Section title="Match Centre" icon="fa-futbol" note={data ? `${fmtCount(data.total)} ${data.total === 1 ? 'match' : 'matches'} in this view` : 'Every match on the platform'}
      actions={<><RefreshButton onClick={reload} busy={loading} /><button type="button" class="btn btn-primary btn-sm" onClick={() => setCreating(true)}><i class="fas fa-calendar-plus" aria-hidden="true"></i> Schedule a match</button></>}>
      <Chips<Filter> label="Match status" active={status} onChange={setStatus} items={[{ id: '', label: 'All' }, { id: 'scheduled', label: 'Scheduled' }, { id: 'live', label: 'Live' }, { id: 'postponed', label: 'Postponed' }, { id: 'completed', label: 'Completed' }, { id: 'cancelled', label: 'Cancelled' }]} />
      <div class="toolbar">
        <div class="toolbar__search">
          <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
          <input type="search" value={search} placeholder="Search by club, venue, competition or match ID" aria-label="Search matches" onInput={(event) => setSearch(event.currentTarget.value)} />
        </div>
      </div>
      <Live loading={loading} error={error} onRetry={reload} label="Loading matches…" hasData={!!data}>
        {data?.rows.length ? (
          <div class="card-grid card-grid--wide">
            {data.rows.map((match) => {
              const roster = listOf<string>(match.supervisor_ids, []).map(String);
              return (
                <article key={matchId(match)} class={`match match--${match.status || 'scheduled'}`}>
                  <header class="match__head">
                    <span class="match__when"><i class="fas fa-calendar" aria-hidden="true"></i> {fmtDate(match.match_date)} · {match.match_time || 'Time not set'}</span>
                    <StatusBadge value={match.status || 'scheduled'} />
                  </header>
                  <div class="match__teams"><strong>{match.home_team || '—'}</strong><span>vs</span><strong>{match.away_team || '—'}</strong></div>
                  <KeyValues items={[
                    ['Venue', match.venue], ['Competition', match.competition || human(match.category)],
                    ['Tracking', TRACKING_LABEL[String(match.tracking_agreement)] || human(match.tracking_agreement)],
                    ['Supervisors', roster.length ? roster.map((sid) => names.get(sid) || sid).join(', ') : tracked(match) ? 'None assigned' : ''],
                    ['DCO', match.assigned_dco_id ? String(match.assigned_dco_id) : tracked(match) ? 'Not assigned' : ''],
                    ['Lineups', [match.home_lineup_status, match.away_lineup_status].some(Boolean) ? `Home ${human(match.home_lineup_status || 'missing').toLowerCase()} · Away ${human(match.away_lineup_status || 'missing').toLowerCase()}` : ''],
                  ]} />
                  <footer class="match__foot">
                    <span class="ad-mono">{matchId(match)}</span>
                    <button type="button" class="btn btn-outline btn-sm" onClick={() => setManaging(match)}><i class="fas fa-gear" aria-hidden="true"></i> Manage</button>
                  </footer>
                </article>
              );
            })}
          </div>
        ) : <EmptyState icon="fa-futbol" title="No matches in this view" hint="Schedule a match, or change the status filter and search." />}
        <Pager page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPage={setPage} busy={loading} />
      </Live>
      {creating ? <CreateMatch onClose={() => setCreating(false)} onCreated={() => { setCreating(false); reload(); }} /> : null}
      {managing ? <ManageMatch match={managing} supervisors={supervisors.data ?? []} onClose={() => setManaging(null)} onChanged={reload} /> : null}
    </Section>
  );
}
