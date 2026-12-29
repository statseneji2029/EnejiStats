/**
 * Stats requests — the data-collection queue. Player and club requests are
 * reviewed, assigned to an available DCO and/or supervisor, completed or
 * rejected here; requests flagged for a token review are settled here too.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { ApiError, messageOf, opsApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import { positionCode } from '../../lib/positions';
import EmptyState from '../../components/EmptyState';
import EnejiLoader from '../../components/EnejiLoader';
import ModalDrawer from '../../components/ModalDrawer';
import { Busy, Chips, CopyText, Field, KeyValues, Kpi, Live, Pager, RefreshButton, Section, StatusBadge } from '../../components/ui';
import { downloadCsv, fmtCount, fmtDate, fmtDateTime, human, listOf, personName, pick, timeAgo, toNumber } from '../../lib/format';
import { useAction, useAdmin, useDebounced, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';
import { actionsFor, entityName, groupOf, isPlayerRow, isUrgent, kickoffMs, matchesSearch, needsTokenReview, requestId, statusOf, venueLine, type StatsGroup } from './statsLogic';
import Countdown, { kickoffInstant } from '../../components/Countdown';

const PAGE_SIZE = 100;
type Sort = 'match' | 'newest' | 'oldest';
type Kind = 'all' | 'player' | 'club';

interface Candidate extends Dict { conflict_reason?: string; }
const candidateId = (row: Candidate, role: 'dco' | 'supervisor') => String(pick(row, role === 'dco' ? ['dco_id', 'user_id', '_id'] : ['supervisor_id', 'user_id', '_id']));

/** Assignment dialog: loads who is available for the match and lets the admin pick a DCO and/or a supervisor. */
function AssignDialog({ rows, onClose, onDone }: { rows: Dict[]; onClose: () => void; onDone: () => void }) {
  const { toast } = useAdmin();
  const first = rows[0];
  const [dco, setDco] = useState('');
  const [supervisor, setSupervisor] = useState('');
  const [notes, setNotes] = useState('');
  const [widen, setWiden] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data, loading, error, reload } = useLoad(async (signal) => {
    const where = { country: pick(first, ['venue_country', 'country']), state: widen ? '' : pick(first, ['venue_state', 'state']), lga: widen ? '' : pick(first, ['venue_lga', 'lga']), match_date: String(first.match_date || '').slice(0, 10), match_time: String(first.match_time || '').slice(0, 5), match_id: first.match_id, limit: 50 };
    const [dcos, supervisors] = await Promise.all([opsApi.available({ ...where, role: 'dco' }, signal), opsApi.available({ ...where, role: 'supervisor' }, signal)]);
    return { dcos: listOf<Candidate>(dcos, ['dcos', 'users']), supervisors: listOf<Candidate>(supervisors, ['supervisors', 'users']) };
  }, [requestId(first), widen]);

  const submit = async (event: Event) => {
    event.preventDefault();
    if (!dco && !supervisor) { toast('Choose a DCO and/or a supervisor.', 'warning'); return; }
    setBusy(true);
    try {
      if (rows.length === 1) await opsApi.assignStats(requestId(first), { assignee_id: dco || undefined, supervisor_id: supervisor || undefined, notes: notes.trim() });
      else await opsApi.bulkAssignStats(rows.map((row) => ({ request_id: requestId(row), dco_id: dco || undefined, supervisor_id: supervisor || undefined })), notes.trim());
      toast(rows.length === 1 ? 'Request assigned. The field staff have been notified.' : `${rows.length} requests assigned. The field staff have been notified.`, 'success');
      onDone();
    } catch (failure) {
      const blocked = failure instanceof ApiError ? listOf<Dict>(failure.data?.detail, ['blocked']) : [];
      toast(blocked.length ? `${messageOf(failure)} (${blocked.length} blocked)` : messageOf(failure), 'error', 9000);
    } finally { setBusy(false); }
  };

  const option = (row: Candidate, role: 'dco' | 'supervisor') => {
    const id = candidateId(row, role);
    const picked = role === 'dco' ? dco === id : supervisor === id;
    const blocked = !!row.conflict_reason;
    return (
      <label key={id} class={`choice${picked ? ' choice--on' : ''}${blocked ? ' choice--off' : ''}`}>
        <input type="radio" name={`assign-${role}`} checked={picked} disabled={blocked} onChange={() => (role === 'dco' ? setDco(id) : setSupervisor(id))} />
        <span class="choice__text">
          <strong>{personName(row, id)}</strong>
          <small>{[row.lga || row.city, row.state].filter(Boolean).join(', ') || 'Location not set'}{row.tier ? ` · Tier ${row.tier}` : ''}</small>
        </span>
        {blocked ? <span class="pill pill-red">{row.conflict_reason}</span> : <span class="pill pill-green">Available</span>}
      </label>
    );
  };

  return (
    <ModalDrawer title={<><i class="fas fa-user-plus" aria-hidden="true"></i> Assign {rows.length === 1 ? 'request' : `${rows.length} requests`}</>} onClose={onClose} width={720} dismissOnBackdrop={false}>
      <form onSubmit={submit}>
        <div class="info-note">
          <strong>{rows.length === 1 ? entityName(first) : `${rows.length} player requests`}</strong> · {[first.home_team, first.away_team].filter(Boolean).join(' vs ') || 'Match not set'} · {fmtDate(first.match_date)} {String(first.match_time || '').slice(0, 5)} · {venueLine(first) || 'Venue not set'}
        </div>
        {loading && !data ? <EnejiLoader variant="inline" label="Checking who is available…" /> : error && !data ? <EmptyState tone="error" compact title="Availability could not be loaded" hint={error} onRetry={reload} /> : data ? (
          <div class="grid-2 grid-2--tight">
            <fieldset class="choices">
              <legend>DCO ({data.dcos.length})</legend>
              <label class={`choice${!dco ? ' choice--on' : ''}`}><input type="radio" name="assign-dco" checked={!dco} onChange={() => setDco('')} /><span class="choice__text"><strong>No DCO</strong><small>Assign a supervisor only</small></span></label>
              {data.dcos.map((row) => option(row, 'dco'))}
              {!data.dcos.length ? <p class="ad-muted">No DCO is registered for this area.</p> : null}
            </fieldset>
            <fieldset class="choices">
              <legend>Supervisor ({data.supervisors.length})</legend>
              <label class={`choice${!supervisor ? ' choice--on' : ''}`}><input type="radio" name="assign-supervisor" checked={!supervisor} onChange={() => setSupervisor('')} /><span class="choice__text"><strong>No supervisor</strong><small>The DCO submits directly</small></span></label>
              {data.supervisors.map((row) => option(row, 'supervisor'))}
              {!data.supervisors.length ? <p class="ad-muted">No supervisor is registered for this area.</p> : null}
            </fieldset>
          </div>
        ) : null}
        <label class="check"><input type="checkbox" checked={widen} onChange={(event) => setWiden(event.currentTarget.checked)} /> Search the whole country instead of the venue's state and LGA</label>
        <Field id="as-notes" label="Notes for the field staff" value={notes} onChange={setNotes} rows={2} maxLength={500} />
        <div class="btn-row btn-row--end">
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" class="btn btn-primary" disabled={busy || (!dco && !supervisor)}><Busy busy={busy} idle={<><i class="fas fa-check" aria-hidden="true"></i> Assign</>}>Assigning…</Busy></button>
        </div>
      </form>
    </ModalDrawer>
  );
}

/** Token review: decide how many reserved tokens each paying club gets back; the rest is consumed. */
function ResolveDialog({ row, onClose, onDone }: { row: Dict; onClose: () => void; onDone: () => void }) {
  const { toast } = useAdmin();
  const holders = (row.token_review_holders || {}) as Dict<number>;
  const clubs = Object.keys(holders);
  const [refunds, setRefunds] = useState<Dict<string>>(() => Object.fromEntries(clubs.map((club) => [club, '0'])));
  const [reason, setReason] = useState('');
  const { busy, run } = useAction(toast);
  const submit = async (event: Event) => {
    event.preventDefault();
    const refund: Dict<number> = {};
    for (const club of clubs) {
      const value = Number(refunds[club]);
      if (!Number.isInteger(value) || value < 0 || value > toNumber(holders[club])) { toast(`Refund for ${club} must be a whole number from 0 to ${holders[club]}.`, 'warning'); return; }
      refund[club] = value;
    }
    if (await run('resolve', () => opsApi.resolveTokens(requestId(row), clubs.length ? refund : 0, reason.trim() || 'Token review resolved'), 'Token review settled.')) onDone();
  };
  return (
    <ModalDrawer title={<><i class="fas fa-scale-balanced" aria-hidden="true"></i> Resolve token review</>} onClose={onClose} width={520}>
      <form onSubmit={submit}>
        <p class="confirm-dialog__message">Decide how many reserved tokens go back to each paying club for <strong>{entityName(row)}</strong>. Tokens that are not refunded are consumed and the request is closed.</p>
        {clubs.length ? clubs.map((club) => (
          <Field key={club} id={`rs-${club}`} label={`Refund to ${club} (reserved: ${holders[club]})`} type="number" min={0} max={toNumber(holders[club])} step={1} inputMode="numeric" value={refunds[club]} onChange={(value) => setRefunds({ ...refunds, [club]: value })} />
        )) : <div class="info-note">No tokens are still reserved on this request; resolving closes it without a refund.</div>}
        <Field id="rs-reason" label="Reason (kept in the ledger)" value={reason} onChange={setReason} maxLength={200} />
        <div class="btn-row btn-row--end">
          <button type="button" class="btn btn-outline" onClick={onClose}>Cancel</button>
          <button type="submit" class="btn btn-primary" disabled={busy === 'resolve'}><Busy busy={busy === 'resolve'} idle="Settle tokens" /></button>
        </div>
      </form>
    </ModalDrawer>
  );
}

export default function StatsRequests({ active }: { active: boolean }) {
  const { toast } = useAdmin();
  const [group, setGroup] = useState<StatsGroup>('pending');
  const [kind, setKind] = useState<Kind>('all');
  const [sort, setSort] = useState<Sort>('match');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [assigning, setAssigning] = useState<Dict[] | null>(null);
  const [rejecting, setRejecting] = useState<Dict | null>(null);
  const [completing, setCompleting] = useState<Dict | null>(null);
  const [resolving, setResolving] = useState<Dict | null>(null);
  const term = useDebounced(search.trim());
  const { busy, run } = useAction(toast);
  const { data, loading, error, reload } = useLoad(async (signal) => {
    const response = await opsApi.statsRequests(page, PAGE_SIZE, signal);
    return { rows: listOf<Dict>(response, ['requests', 'stats_requests']), total: toNumber(response.total) };
  }, [page], active);
  useEffect(() => { setSelected([]); }, [group, kind, term, page]);

  const all = data?.rows ?? [];
  const counts = useMemo(() => {
    const out = { pending: 0, assigned: 0, completed: 0, closed: 0, review: 0, urgent: 0 };
    all.forEach((row) => { out[groupOf(row)] += 1; if (needsTokenReview(row)) out.review += 1; if (isUrgent(row)) out.urgent += 1; });
    return out;
  }, [all]);
  const rows = useMemo(() => {
    const filtered = all.filter((row) => (group === 'all' || (group === 'review' ? needsTokenReview(row) : groupOf(row) === group))
      && (kind === 'all' || (kind === 'player') === isPlayerRow(row)) && matchesSearch(row, term));
    const created = (row: Dict) => new Date(pick(row, ['created_at', 'submitted_at'], 0)).getTime() || 0;
    return filtered.sort((a, b) => (sort === 'match' ? kickoffMs(a) - kickoffMs(b) : sort === 'newest' ? created(b) - created(a) : created(a) - created(b)));
  }, [all, group, kind, term, sort]);

  const selectable = rows.filter((row) => isPlayerRow(row) && actionsFor(row).assign);
  const toggle = (id: string) => setSelected((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]));
  const done = () => { setAssigning(null); setResolving(null); setSelected([]); reload(); };
  const reject = async (reason: string) => {
    if (!rejecting) return;
    if (await run('reject', () => opsApi.rejectStats(requestId(rejecting), reason), 'Request rejected. Reserved tokens were returned and the requester was notified.')) { setRejecting(null); reload(); }
  };
  const complete = async () => {
    if (!completing) return;
    if (await run('complete', () => opsApi.completeStats(requestId(completing)), 'Request marked complete.')) { setCompleting(null); reload(); }
  };
  const exportCsv = () => downloadCsv(`stats-requests-${new Date().toISOString().slice(0, 10)}.csv`, [
    ['Request ID', requestId], ['Type', (row) => (isPlayerRow(row) ? 'Player' : 'Club')], ['Requested for', entityName], ['Status', statusOf],
    ['Home', (row) => row.home_team], ['Away', (row) => row.away_team], ['Match date', (row) => row.match_date], ['Match time', (row) => row.match_time],
    ['Venue', venueLine], ['DCO', (row) => row.assigned_dco_name || row.assigned_dco_id], ['Supervisor', (row) => row.assigned_supervisor_name || row.assigned_supervisor_id],
    ['Tokens', (row) => row.token_cost], ['Created', (row) => row.created_at],
  ], rows);

  return (
    <div class="stack">
      <div class="kpi-grid">
        <Kpi label="Pending" value={fmtCount(counts.pending)} icon="fa-inbox" tone="amber" hint={counts.urgent ? `${counts.urgent} kick off within 24h` : 'Need assignment'} onClick={() => setGroup('pending')} />
        <Kpi label="In collection" value={fmtCount(counts.assigned)} icon="fa-person-walking" tone="blue" hint="Assigned to field staff" onClick={() => setGroup('assigned')} />
        <Kpi label="Completed" value={fmtCount(counts.completed)} icon="fa-circle-check" tone="green" onClick={() => setGroup('completed')} />
        <Kpi label="Token review" value={fmtCount(counts.review)} icon="fa-scale-balanced" tone="red" hint="Need a refund decision" onClick={() => setGroup('review')} />
      </div>

      <Section title="Stats requests" icon="fa-chart-bar" note={data ? `${fmtCount(all.length)} loaded of ${fmtCount(data.total)} stored requests (players inside a club request are listed individually)` : undefined}
        actions={<><RefreshButton onClick={reload} busy={loading} /><button type="button" class="btn btn-outline btn-sm" disabled={!rows.length} onClick={exportCsv}><i class="fas fa-file-csv" aria-hidden="true"></i> Export CSV</button></>}>
        <Chips<StatsGroup> label="Request status" active={group} onChange={setGroup} items={[
          { id: 'pending', label: 'Pending', count: counts.pending }, { id: 'assigned', label: 'In collection', count: counts.assigned }, { id: 'completed', label: 'Completed', count: counts.completed },
          { id: 'closed', label: 'Rejected / cancelled', count: counts.closed }, { id: 'review', label: 'Token review', count: counts.review }, { id: 'all', label: 'All', count: all.length },
        ]} />
        <div class="toolbar">
          <div class="toolbar__search">
            <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
            <input type="search" value={search} placeholder="Search player, club, match, venue or reference" aria-label="Search stats requests" onInput={(event) => setSearch(event.currentTarget.value)} />
          </div>
          <select class="ad-select" aria-label="Request type" value={kind} onChange={(event) => setKind(event.currentTarget.value as Kind)}>
            <option value="all">Players and clubs</option><option value="player">Player requests</option><option value="club">Club requests</option>
          </select>
          <select class="ad-select" aria-label="Sort" value={sort} onChange={(event) => setSort(event.currentTarget.value as Sort)}>
            <option value="match">Match date (soonest first)</option><option value="newest">Newest request</option><option value="oldest">Oldest request</option>
          </select>
        </div>

        {selectable.length > 1 ? (
          <div class="bulk">
            <label class="check"><input type="checkbox" checked={selectable.every((row) => selected.includes(requestId(row)))} onChange={(event) => setSelected(event.currentTarget.checked ? selectable.map(requestId) : [])} /> Select all {selectable.length} pending player requests shown</label>
            <button type="button" class="btn btn-primary btn-sm" disabled={!selected.length} onClick={() => setAssigning(rows.filter((row) => selected.includes(requestId(row))))}><i class="fas fa-users" aria-hidden="true"></i> Assign selected ({selected.length})</button>
          </div>
        ) : null}

        <Live loading={loading} error={error} onRetry={reload} label="Loading stats requests…" hasData={!!data}>
          {rows.length ? (
            <div class="sreq-list">
              {rows.map((row) => {
                const id = requestId(row);
                const player = isPlayerRow(row);
                const actions = actionsFor(row);
                const expanded = open.includes(id);
                const urgent = isUrgent(row);
                return (
                  <article key={id} class={`sreq sreq--${groupOf(row)}${needsTokenReview(row) ? ' sreq--flag' : ''}`}>
                    <div class="sreq__head">
                      {player && actions.assign ? <input type="checkbox" class="sreq__check" aria-label={`Select ${entityName(row)}`} checked={selected.includes(id)} onChange={() => toggle(id)} /> : <span class="sreq__check-space" aria-hidden="true"></span>}
                      <button type="button" class="sreq__main" aria-expanded={expanded} onClick={() => setOpen((list) => (expanded ? list.filter((item) => item !== id) : [...list, id]))}>
                        <span class="sreq__title">
                          <span class={`pill ${player ? 'pill-blue' : 'pill-role'}`}>{player ? 'Player' : 'Club'}</span>
                          <strong>{entityName(row)}</strong>
                          {urgent ? <span class="pill pill-red">Within 24h</span> : null}
                          {actions.assign && kickoffInstant(row.match_date || row.event_date, row.match_time, row.match_timezone) !== null && kickoffMs(row) > Date.now()
                            ? <Countdown compact to={kickoffInstant(row.match_date || row.event_date, row.match_time, row.match_timezone)} label="Assign within" doneLabel="Kick-off reached" title="This request has no officer" detail="Assign an officer as early as possible: they must accept at least 2 hours before kick-off. A request with no officer at kick-off is cancelled and its tokens are refunded." /> : null}
                          {needsTokenReview(row) ? <span class="pill pill-red">Token review</span> : null}
                          {row.awaiting_players ? <span class="pill pill-yellow">Players still open</span> : null}
                        </span>
                        <span class="sreq__meta">
                          <span><i class="fas fa-futbol" aria-hidden="true"></i> {[row.home_team, row.away_team].filter(Boolean).join(' vs ') || 'Match not set'}</span>
                          <span><i class="fas fa-calendar" aria-hidden="true"></i> {fmtDate(row.match_date)} {String(row.match_time || '').slice(0, 5)}</span>
                          {venueLine(row) ? <span><i class="fas fa-location-dot" aria-hidden="true"></i> {venueLine(row)}</span> : null}
                          {row.assigned_dco_name || row.assigned_dco_id ? <span><i class="fas fa-user" aria-hidden="true"></i> {row.assigned_dco_name || row.assigned_dco_id}</span> : null}
                        </span>
                      </button>
                      <span class="sreq__side"><StatusBadge value={row.status || 'pending'} /><small>{timeAgo(pick(row, ['created_at', 'submitted_at']))}</small><i class={`fas fa-chevron-${expanded ? 'up' : 'down'}`} aria-hidden="true"></i></span>
                    </div>
                    {expanded ? (
                      <div class="sreq__body">
                        <KeyValues columns={3} items={[
                          ['Reference', <CopyText value={String(pick(row, ['reference_id', 'request_id']))} label="Copy reference" />],
                          [player ? 'Player ID' : 'Club ID', player ? row.player_id : row.club_id],
                          ['Requested by', [row.requested_by_name, row.requested_by_type ? `(${human(row.requested_by_type)})` : ''].filter(Boolean).join(' ')],
                          ['Match ID', row.match_id], ['Match type', human(row.match_type)], ['Tracking', human(row.tracking_type)],
                          ...(player ? [['Jersey number', row.jersey_number], ['Position in this match', positionCode(pick(row, ['match_position', 'player_position', 'position']))], ['Registered position', pick(row, ['registered_position_display', 'registered_position'])], ['Represents', pick(row, ['player_represents', 'club_name'])], ['Heatmap', row.heatmap === true || row.heatmap === 'true' ? 'Yes' : row.heatmap === false ? 'No' : '']] as [string, any][]
                            : [['Club role', human(row.club_role)], ['Jersey colour', row.jersey_color]] as [string, any][]),
                          ['Tokens reserved', row.token_cost !== undefined ? fmtCount(row.token_cost) : ''], ['Tokens settled', row.token_settled ? 'Yes' : ''],
                          ['Contact phone', row.contact_phone], ['Venue address', pick(row, ['venue_detailed_address', 'venue_address'])],
                          ['Assigned DCO', row.assigned_dco_name || row.assigned_dco_id], ['Supervisor', row.assigned_supervisor_name || row.assigned_supervisor_id],
                          ['Assigned', row.assigned_at ? fmtDateTime(row.assigned_at) : ''], ['Submitted', fmtDateTime(pick(row, ['created_at', 'submitted_at']))],
                          ['Rejection reason', pick(row, ['rejection_reason', 'reject_reason', 'cancel_reason'])],
                        ]} />
                        {pick(row, ['notes', 'additional_notes', 'additionalNotes']) ? <div class="info-note"><strong>Requester's notes:</strong> {String(pick(row, ['notes', 'additional_notes', 'additionalNotes']))}</div> : null}
                        {actions.assign || actions.reject || actions.complete || actions.resolve ? (
                          <div class="btn-row">
                            {actions.assign ? <button type="button" class="btn btn-primary btn-sm" disabled={!!busy} onClick={() => setAssigning([row])}><i class="fas fa-user-plus" aria-hidden="true"></i> Assign</button> : null}
                            {actions.complete ? <button type="button" class="btn btn-success btn-sm" disabled={!!busy} onClick={() => setCompleting(row)}><i class="fas fa-check" aria-hidden="true"></i> Mark complete</button> : null}
                            {actions.resolve ? <button type="button" class="btn btn-primary btn-sm" disabled={!!busy} onClick={() => setResolving(row)}><i class="fas fa-scale-balanced" aria-hidden="true"></i> Resolve tokens</button> : null}
                            {actions.reject ? <button type="button" class="btn btn-danger btn-sm" disabled={!!busy} onClick={() => setRejecting(row)}><i class="fas fa-xmark" aria-hidden="true"></i> Reject</button> : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          ) : <EmptyState icon="fa-chart-bar" title="No stats requests match these filters" hint="Change the status, type or search." />}
          <Pager page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPage={setPage} busy={loading} />
        </Live>
      </Section>

      {assigning ? <AssignDialog rows={assigning} onClose={() => setAssigning(null)} onDone={done} /> : null}
      {resolving ? <ResolveDialog row={resolving} onClose={() => setResolving(null)} onDone={done} /> : null}
      {rejecting ? <ConfirmDialog title="Reject stats request" icon="fa-circle-xmark" danger message={`Reject the request for ${entityName(rejecting)}. Reserved tokens are returned and the requester is told why.`} confirmLabel="Reject request" reasonLabel="Reason shown to the requester" reasonRequired busy={busy === 'reject'} onConfirm={reject} onCancel={() => setRejecting(null)} /> : null}
      {completing ? <ConfirmDialog title="Mark request complete" icon="fa-circle-check" message={`Close the request for ${entityName(completing)} as completed. Reserved tokens are consumed.`} confirmLabel="Mark complete" busy={busy === 'complete'} onConfirm={complete} onCancel={() => setCompleting(null)} /> : null}
    </div>
  );
}
