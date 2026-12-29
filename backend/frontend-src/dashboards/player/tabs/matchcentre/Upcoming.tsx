// @ts-nocheck — ported from the original EnejiStats dashboard; logic preserved line for line.
/** Match Centre — upcoming matches, published squads and pending stats requests. */
import { useState, useMemo } from 'preact/hooks';
import {
  DEFAULT_REGION_LABEL, DEFAULT_SUBREGION_LABEL, lc, plural, fmtDate, windowState, windowChip, teamsKey, refOf, reqStatus, fixtureStatus, fixtureVenue, fixtureLocation,
} from './logic';
import { Badge, KvGrid } from './ui';
import { positionCode } from '../../lib/positions';
import EmptyState from '../../components/EmptyState';
import Countdown from '../../components/Countdown';

/* ═══════════════════════════════════════════════════════════
   UPCOMING MATCHES — fixtures, club squads and stats requests in ONE list
═══════════════════════════════════════════════════════════ */
// Capitalises each word's first letter without lowering acronyms.
export const properCase = (v) => String(v ?? '').replace(/_/g, ' ').replace(/(^|[\s\-\/(])([a-zà-ÿ])/g, (m, gap, ch) => gap + ch.toUpperCase());

export function UpcomingItem({ item, now, onCancel, onRequest }) {
  const [open, setOpen] = useState(false);
  const { fx, request, selection, live } = item;
  const st = fixtureStatus(fx);
  const venue = fixtureVenue(fx);
  const location = fixtureLocation(fx);
  const w = windowState(fx.match_date, fx.match_time, fx.match_timezone, now);
  const chip = windowChip(w, now);
  const blocked = st === 'cancelled' || ['closed', 'past'].includes(w.state);
  const refId = request ? refOf(request) : null;
  const rStatus = request ? (request.status || 'Pending') : '';
  const isPending = live && reqStatus(request) === 'pending';
  // A club's payment can only be cancelled by the club; assigned work cannot be cancelled at all.
  const clubPaid = request?.source === 'match_centre' || (request?.submitted_by_role === 'club' && request?.token_deducted !== true);
  const workStarted = !!(request?.assigned_dco_id || request?.dco_id || request?.assigned_scout_id || request?.team_completed_at || request?.kickoff_refund);
  const dco = request?.dco?.name ? request.dco : null;
  const cost = request?.token_cost ?? null;
  const badge = request ? { status: rStatus, text: rStatus } : { status: st === 'cancelled' ? 'cancelled' : st === 'scheduled' ? 'assigned' : 'pending', text: fx.status || fx.match_status || 'Scheduled' };
  const role = fx.player_represents || fx.player_role;

  return <div class="fixture-card">
      <div class="fixture-card-header">
        <span class="fixture-teams">{fx.match || `${fx.home_team || 'TBD'} vs ${fx.away_team || 'TBD'}`}</span>
        <Badge status={badge.status}>{badge.text}</Badge>
      </div>
      <div class="fixture-meta">
        <span><i class="fas fa-calendar"></i> {fmtDate(fx.match_date)}</span>
        {fx.match_time ? <span><i class="fas fa-clock"></i> {fx.match_time}</span> : null}
        {fx.competition ? <span><i class="fas fa-trophy"></i> {fx.competition}</span> : null}
        {role ? <span><i class="fas fa-shirt"></i> Player role: {role}</span> : null}
        {selection ? <span class="chip chip-blue"><i class="fas fa-people-group"></i> Matchday squad</span> : null}
        {venue ? <span class="fixture-line"><i class="fas fa-map-pin"></i> <strong>Venue:</strong> {venue}{fx.venue_status || fx.venue_confirmation_status ? <> · <span class={`badge ${lc(fx.venue_status || fx.venue_confirmation_status).includes('change') ? 'badge-yellow' : 'badge-gray'}`}>{fx.venue_status || fx.venue_confirmation_status}</span></> : null}</span> : null}
        {location ? <span class="fixture-line"><i class="fas fa-earth-africa"></i> {location}</span> : null}
      </div>

      <div class="countdown-row">
        {!request && w.state === 'open' ? <Countdown to={w.closesAt} label="Request window closes in" doneLabel="Request window closed" title="The request window" detail="After this the request window closes: an officer has to be assigned and answer before kick-off, so tracking can no longer be requested for this match." /> : null}
        {!request && w.state === 'early' ? <Countdown to={w.opensAt} label="Requests open in" doneLabel="Request window open" title="The request window" detail="Stats tracking can only be requested inside the request window before kick-off. The form unlocks by itself when the window opens." /> : null}
        {live && Number.isFinite(w.ko) && w.ko > now ? <Countdown to={w.ko} label={workStarted ? 'Kick-off in' : 'An officer must be assigned within'} doneLabel="Kick-off reached" title={workStarted ? 'Kick-off' : 'Waiting for an officer'} detail={workStarted ? 'An officer has your request. They track you from kick-off and submit your stats within 5 hours of it.' : 'Your request is with the admin. If no officer is assigned by kick-off, the request is cancelled and your tokens are refunded.'} /> : null}
        {live && !workStarted && Number.isFinite(w.ko) && w.ko > now ? <span class="countdown-row__note">With no officer at kick-off the request is cancelled and your tokens are returned.</span> : null}
      </div>

      {live ? <>
        {dco ? <div class="dco-box on">
            <div class="dco-avatar">DCO</div>
            <div style="flex:1;min-width:0;"><div style="font-size:.78rem;font-weight:700;color:#166534;">{dco.name}</div><div style="font-size:.68rem;color:#16a34a;">{dco.id || ''}</div></div>
            <div style="text-align:right;"><div style="font-size:.65rem;font-weight:700;color:#16a34a;text-transform:uppercase;"><i class="fas fa-circle-check"></i> DCO Assigned</div>{dco.assigned_at ? <div style="font-size:.62rem;color:#16a34a;">{fmtDate(dco.assigned_at)}</div> : null}</div>
          </div> : isPending ? <div class="dco-box"><div class="dco-avatar">DCO</div><div><div style="font-size:.75rem;font-weight:600;color:var(--text-light);">Awaiting DCO Assignment</div><div style="font-size:.68rem;color:var(--text-faint);">A Data Collection Officer will be assigned to your match shortly</div></div></div> : null}
        {open ? <KvGrid items={[
          ['Ref ID', refId, true], ['Match ID', request.match_id, true],
          ['Status', properCase(request.status || 'Pending')], ['Tracking', 'Player Only'],
          ['Heatmap', request.heatmap ? 'Yes' : 'No'], ['Player Name', properCase(request.player_name)],
          ['Club Name', properCase(request.club_name)],
          ['Playing For', request.player_represents ? `${properCase(request.player_represents)} Team` : ''],
          ['Home Team', properCase(request.home_team)], ['Away Team', properCase(request.away_team)],
          ['Match Date', fmtDate(request.match_date)], ['Kick-Off', request.match_time],
          ['Match Type', properCase(request.match_type || request.matchType)], ['Timezone', request.match_timezone],
          ['Jersey Number', request.jersey_number],
          ['Position In This Match', positionCode(request.match_position || request.player_position)], ['Registered Position', request.registered_position_display || request.registered_position],
          ['Player Category', properCase(request.player_category)], ['Squad Role', properCase(request.squad_role)],
          ['Venue', properCase(request.venue_name)],
          ['Detailed Address', properCase(request.venue_detailed_address || request.venue_address)],
          ['Country', properCase(request.venue_country || request.country)],
          [properCase(request.venue_region_label || DEFAULT_REGION_LABEL), properCase(request.venue_state || request.venue_region || request.venue_province || request.venue_county)],
          [properCase(request.venue_subregion_label || DEFAULT_SUBREGION_LABEL), properCase(request.venue_lga || request.venue_subregion)],
          ['City / Town', properCase(request.venue_city)], ['Contact Phone', request.contact_phone],
          ['Assigned DCO', properCase(request.assigned_dco_name) || 'Not Assigned'],
          ['Assigned Supervisor', properCase(request.assigned_supervisor_name) || 'Not Assigned'],
          ['Tokens', cost != null ? plural(cost, 'token') : ''], ['Submitted', fmtDate(request.submitted_at || request.created_at)],
          ['Notes', properCase(request.notes)],
        ].map(([label, value, mono]) => [label, value || 'Not Provided', mono])} /> : null}
        </> : null}

      <div class="fixture-actions">
        {live
          ? <><span class="chip chip-green"><i class="fas fa-circle-check"></i> Stats requested · {rStatus}</span>
              <span class="row">
                <button type="button" class="btn btn-outline btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}><i class={`fas ${open ? 'fa-chevron-up' : 'fa-chevron-down'}`}></i> {open ? 'Hide details' : 'Request details'}</button>
                {isPending && clubPaid ? <span class="chip chip-blue" title="Only your club can cancel this request"><i class="fas fa-shield-halved"></i> Paid by your club</span> : null}
                {isPending && !clubPaid && !workStarted ? <button type="button" class="btn btn-outline btn-sm danger" onClick={() => onCancel(refId, cost)}><i class="fas fa-times"></i> Cancel</button> : null}
              </span></>
          : <><span class={`chip chip-${st === 'cancelled' ? 'red' : chip.tone}`}><i class={`fas ${chip.icon}`}></i> {st === 'cancelled' ? 'Fixture cancelled' : chip.text}</span>
              <button type="button" class="btn btn-primary btn-sm" disabled={blocked} onClick={() => onRequest(item)}>
                <i class={`fas ${blocked ? 'fa-lock' : 'fa-paper-plane'}`}></i> {w.state === 'early' ? 'Prepare request' : 'Request stats'}</button></>}
      </div>
    </div>;
}

export function UpcomingCard({ items, now, onRequest, onCancel }) {
  const [filter, setFilter] = useState({ search: '', view: 'all' });
  /* The "Matchday squad" view only exists once the club has actually selected this player for a match. */
  const UPCOMING_VIEWS = [['all', 'All matches'], ['open', 'Not yet requested'], ['requested', 'Stats requested'], ...(items.some((it) => it.selection) ? [['squad', 'Matchday squad']] : [])];
  const shown = useMemo(() => items.filter((it) => {
    const f = it.fx;
    const q = lc(filter.search);
    if (q && ![f.home_team, f.away_team, f.match, f.competition, fixtureVenue(f), fixtureLocation(f)].some((x) => lc(x).includes(q))) return false;
    return { all: true, open: !it.live, requested: it.live, squad: it.selection }[filter.view];
  }), [items, filter]);
  return <section id="mc-card-upcoming" class="card" aria-labelledby="mc-title-upcoming">
      <div class="card-title"><span id="mc-title-upcoming"><i class="fas fa-calendar-days"></i> Upcoming Matches</span><span class="count-pill">{shown.length}</span></div>
      {items.length ? <div class="mc-filter-grid">
        <input class="mc-search" type="search" aria-label="Search upcoming matches" placeholder="Search teams, competition, stadium or location…" value={filter.search} onInput={(e) => setFilter((p) => ({ ...p, search: e.target.value }))} />
        <select aria-label="Filter upcoming matches" value={filter.view} onChange={(e) => setFilter((p) => ({ ...p, view: e.target.value }))}>{UPCOMING_VIEWS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <button type="button" onClick={() => setFilter({ search: '', view: 'all' })}>Reset</button>
      </div> : null}
      {shown.length === 0
        ? <EmptyState icon="fa-calendar-xmark" title={items.length ? 'No matches fit these filters' : 'No upcoming matches'} hint={items.length ? 'Try a different search or reset the filters.' : 'Fixtures, matchday squads and your stats requests will appear here automatically.'} />
        : shown.map((it) => <UpcomingItem key={it.fx.match_id || refOf(it.request) || `${it.fx.match_date}|${teamsKey(it.fx)}`} item={it} now={now} onRequest={onRequest} onCancel={onCancel} />)}
    </section>;
}
