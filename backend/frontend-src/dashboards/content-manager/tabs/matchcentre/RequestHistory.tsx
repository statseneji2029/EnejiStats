// @ts-nocheck — reads stats_requests documents, whose shape varies by who created them.
/**
 * Match Centre — request history: every stats request for a managed player (whoever
 * submitted it) and every club request this manager submitted, with the canonical
 * match reference, the assigned data officer and the tokens paid.
 */
import { useMemo, useState } from 'preact/hooks';
import Avatar from '../../components/Avatar';
import EmptyState from '../../components/EmptyState';
import { DEFAULT_REGION_LABEL, DEFAULT_SUBREGION_LABEL, fmtDate, lc, playerRows, plural, refOf, reqStatus, statusBadgeClass } from './logic';
import { KvGrid } from './ui';
import { positionCode } from '../../lib/positions';

const PAGE = 8;
// Capitalises each word's first letter without lowering acronyms.
const properCase = (v) => String(v ?? '').replace(/_/g, ' ').replace(/(^|[\s\-\/(])([a-zà-ÿ])/g, (m, gap, ch) => gap + ch.toUpperCase());
const TRACKING = { club_only: 'Club only', club_and_players: 'Club + players', player_only: 'Players only' };
const OPEN = ['pending', 'submitted', 'under review', 'under_review', 'assigned', 'in progress', 'in_progress'];
const DONE = ['completed', 'verified', 'approved'];
const hasDco = (x) => !!(x.assigned_dco_id || x.dco_id || x.assigned_scout_id);

/** Mirrors the server: only a Pending request with no work started, cancelled by the side that paid for it. */
export const canCancel = (r) => {
  if (reqStatus(r) !== 'pending' || !refOf(r)) return false;
  if (r.request_kind === 'club') {
    // The club's request: only when this manager submitted it (cancel_club_stats_request_for).
    return !!r.submitted_by_manager && r.source !== 'match_centre' && !r.token_settled && !r.team_completed_at && !r.kickoff_refund && !hasDco(r)
      && !playerRows(r).some((p) => hasDco(p) || !['pending', 'cancelled', 'rejected'].includes(reqStatus(p)));
  }
  // The player's own request, paid from the player's wallet (cancel_player_stats_request).
  return !hasDco(r) && !r.team_completed_at && !r.kickoff_refund;
};

const submittedBy = (r) => {
  if (r.submitted_by_manager) return 'You';
  if (r.manager_id || r.submitted_by_role === 'content_manager') return 'Content manager';
  if (r.request_kind === 'club') return r.club_name ? `${r.club_name} (club)` : 'The club';
  return 'The player';
};

function RequestItem({ r, onCancel }) {
  const [open, setOpen] = useState(false);
  const ref = refOf(r);
  const club = r.request_kind === 'club';
  const dco = r.dco?.name ? r.dco : null;
  const names = playerRows(r).map((p) => properCase(p.player_name) || p.player_id).filter(Boolean);
  const who = club ? (r.club_name || 'Club') : (r.player_name || r.player_id || 'Player');
  const pending = reqStatus(r) === 'pending';
  return <div class="fixture-card cm-request">
      <div class="fixture-card-header">
        <span class="fixture-teams">{r.home_team || 'TBD'} vs {r.away_team || 'TBD'}</span>
        <span class={statusBadgeClass(r.status)}>{r.status || 'Pending'}</span>
      </div>
      <div class="cm-request__who">
        {club ? <span class="cm-request__crest" aria-hidden="true"><i class="fas fa-shield-halved"></i></span> : <Avatar name={who} src={r.player_photo} size={34} />}
        <span><strong>{who}</strong>
          <small>{club ? `Club request · ${TRACKING[r.tracking_type] || 'Club stats'}${names.length ? ` · ${plural(names.length, 'player')}` : ''}` : `Player request${r.heatmap ? ' · with heatmap' : ''}`}</small></span>
        <span class={`chip chip-${r.submitted_by_manager ? 'blue' : 'grey'}`}><i class={`fas ${r.submitted_by_manager ? 'fa-user-check' : 'fa-user'}`} aria-hidden="true"></i> Submitted by {submittedBy(r)}</span>
      </div>
      <div class="fixture-meta">
        <span><i class="fas fa-calendar"></i> {fmtDate(r.match_date)}</span>
        {r.match_time ? <span><i class="fas fa-clock"></i> {r.match_time}</span> : null}
        {r.match_type ? <span><i class="fas fa-trophy"></i> {properCase(r.match_type)}</span> : null}
        <span><i class="fas fa-coins"></i> {plural(Number(r.token_cost) || 0, 'token')}</span>
        {r.venue_name || r.venue_address ? <span class="fixture-line"><i class="fas fa-map-pin"></i> <strong>Venue:</strong> {r.venue_name || r.venue_address}</span> : null}
      </div>

      {dco ? <div class="dco-box on">
          <div class="dco-avatar">DCO</div>
          <div style="flex:1;min-width:0;"><div style="font-size:.78rem;font-weight:700;color:#166534;">{dco.name}</div><div style="font-size:.68rem;color:#16a34a;">{dco.id || ''}</div></div>
          <div style="text-align:right;"><div style="font-size:.65rem;font-weight:700;color:#16a34a;text-transform:uppercase;"><i class="fas fa-circle-check"></i> DCO Assigned</div>{dco.assigned_at ? <div style="font-size:.62rem;color:#16a34a;">{fmtDate(dco.assigned_at)}</div> : null}</div>
        </div> : pending ? <div class="dco-box"><div class="dco-avatar">DCO</div><div><div style="font-size:.75rem;font-weight:600;color:var(--text-light);">Awaiting DCO assignment</div><div style="font-size:.68rem;color:var(--text-faint);">A Data Collection Officer will be assigned to this match shortly</div></div></div> : null}

      {open ? <KvGrid items={[
        ['Ref ID', ref, true], ['Match ID', r.match_id, true],
        ['Status', properCase(r.status || 'Pending')], ['Tracking', club ? TRACKING[r.tracking_type] || properCase(r.tracking_type) : 'Player Only'],
        ['Heatmap', r.heatmap ? 'Yes' : 'No'], ['Submitted By', submittedBy(r)],
        ...(club
          ? [['Club Name', properCase(r.club_name)], ['Club Role', properCase(r.club_role)], ['Jersey Colour', properCase(r.jersey_color)],
             ...playerRows(r).map((p, n) => [`Player ${n + 1}`, [properCase(p.player_name) || p.player_id, positionCode(p.match_position || p.player_position), properCase(p.status)].filter(Boolean).join(', ')])]
          : [['Player Name', properCase(r.player_name)], ['Club Name', properCase(r.club_name || r.player_club)],
             ['Playing For', r.player_represents ? `${properCase(r.player_represents)} Team` : ''], ['Jersey Number', r.jersey_number],
             ['Position In This Match', positionCode(r.match_position || r.player_position)], ['Registered Position', r.registered_position_display || r.registered_position], ['Player Category', properCase(r.player_category)], ['Squad Role', properCase(r.squad_role)]]),
        ['Home Team', properCase(r.home_team)], ['Away Team', properCase(r.away_team)],
        ['Match Date', fmtDate(r.match_date)], ['Kick-Off', r.match_time],
        ['Match Type', properCase(r.match_type)], ['Timezone', r.match_timezone],
        ['Venue', properCase(r.venue_name)], ['Detailed Address', properCase(r.venue_detailed_address || r.venue_address)],
        ['Country', properCase(r.venue_country)],
        [properCase(r.venue_region_label || DEFAULT_REGION_LABEL), properCase(r.venue_state || r.venue_region || r.venue_province || r.venue_county)],
        [properCase(r.venue_subregion_label || DEFAULT_SUBREGION_LABEL), properCase(r.venue_lga || r.venue_subregion)],
        ['City / Town', properCase(r.venue_city)], ['Contact Phone', r.contact_phone],
        ['Assigned DCO', properCase(r.assigned_dco_name) || 'Not Assigned'], ['Assigned Supervisor', properCase(r.assigned_supervisor_name) || 'Not Assigned'],
        ['Tokens', plural(Number(r.token_cost) || 0, 'token')], ['Paid From', club ? "The club's wallet" : (r.submitted_by_role === 'club' ? "The club's wallet" : "The player's wallet")],
        ['Submitted', fmtDate(r.submitted_at || r.created_at)], ['Notes', properCase(r.notes)],
      ].map(([label, value, mono]) => [label, value || 'Not Provided', mono])} /> : null}

      <div class="fixture-actions">
        <span class="cm-linked__ref" title="The match reference every dashboard uses for this fixture"><i class="fas fa-link" aria-hidden="true"></i> {r.match_id || 'No match reference'}</span>
        <span class="row">
          <button type="button" class="btn btn-outline btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}><i class={`fas ${open ? 'fa-chevron-up' : 'fa-chevron-down'}`}></i> {open ? 'Hide details' : 'Request details'}</button>
          {canCancel(r) ? <button type="button" class="btn btn-outline btn-sm danger" onClick={() => onCancel(r)}><i class="fas fa-times"></i> Cancel</button> : null}
          {pending && !canCancel(r) && !club && r.submitted_by_role === 'club' ? <span class="chip chip-blue" title="Only the club can cancel this request"><i class="fas fa-shield-halved"></i> Paid by the club</span> : null}
        </span>
      </div>
    </div>;
}

export function RequestHistory({ requests, failed, onRetry, onCancel, onNew }) {
  const [filter, setFilter] = useState({ search: '', kind: 'all', status: 'all' });
  const [shown, setShown] = useState(PAGE);
  const rows = useMemo(() => requests.filter((r) => {
    const q = lc(filter.search);
    if (q && ![r.home_team, r.away_team, r.player_name, r.club_name, r.reference_id, r.match_id, r.venue_name].some((x) => lc(x).includes(q))) return false;
    if (filter.kind !== 'all' && r.request_kind !== filter.kind) return false;
    const st = reqStatus(r);
    return { all: true, open: OPEN.includes(st), done: DONE.includes(st), closed: ['cancelled', 'rejected'].includes(st) }[filter.status];
  }), [requests, filter]);
  const update = (patch) => { setFilter((f) => ({ ...f, ...patch })); setShown(PAGE); };
  return <section class="card" aria-labelledby="cm-title-history">
      <div class="card-title"><span id="cm-title-history"><i class="fas fa-clock-rotate-left"></i> Request History</span><span class="count-pill">{rows.length}</span></div>
      {failed ? <div class="note note-amber"><i class="fas fa-triangle-exclamation"></i> The latest requests could not be loaded. <button type="button" class="mc-link" onClick={onRetry}>Try again</button></div> : null}
      {requests.length ? <div class="mc-filter-grid cm-filter-4">
        <input class="mc-search" type="search" aria-label="Search requests" placeholder="Search player, club, team, reference or match ID…" value={filter.search} onInput={(e) => update({ search: e.target.value })} />
        <select aria-label="Filter by request type" value={filter.kind} onChange={(e) => update({ kind: e.target.value })}><option value="all">All requests</option><option value="player">Player requests</option><option value="club">Club requests</option></select>
        <select aria-label="Filter by status" value={filter.status} onChange={(e) => update({ status: e.target.value })}><option value="all">Any status</option><option value="open">Open</option><option value="done">Completed</option><option value="closed">Cancelled / rejected</option></select>
        <button type="button" onClick={() => update({ search: '', kind: 'all', status: 'all' })}>Reset</button>
      </div> : null}
      {rows.length === 0
        ? <EmptyState icon="fa-satellite-dish" title={requests.length ? 'No requests fit these filters' : 'No stats requests yet'}
            hint={requests.length ? 'Try a different search or reset the filters.' : 'Requests you submit, and requests your players submit themselves, appear here.'}>
            {!requests.length ? <button type="button" class="btn btn-primary btn-sm" style="margin-top:.6rem;" onClick={onNew}><i class="fas fa-plus"></i> New stats request</button> : null}
          </EmptyState>
        : rows.slice(0, shown).map((r, i) => <RequestItem key={refOf(r) || i} r={r} onCancel={onCancel} />)}
      {rows.length > shown ? <div style="text-align:center;margin-top:.75rem;"><button type="button" class="btn btn-outline btn-sm" onClick={() => setShown((n) => n + PAGE)}><i class="fas fa-chevron-down"></i> Show {Math.min(PAGE, rows.length - shown)} more</button></div> : null}
    </section>;
}
