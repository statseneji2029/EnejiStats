// @ts-nocheck — ported from the original EnejiStats club Match Centre; logic preserved line for line.
/** Stats Tracking — request club and player match statistics, match-bound squad requests, player-requested match alerts and request history. */
import { useState, useEffect, useMemo, useRef, useCallback } from 'preact/hooks';
import { apiCall } from '../../api';
import { useLiveRefresh } from '../../lib/live';
import { positionCode } from '../../lib/positions';
import {
  DEFAULT_REGION_LABEL, DEFAULT_SUBREGION_LABEL, GEO_DEFAULT, MATCH_TYPES, STATS_TRACKING_OPTIONS, asList, clsx, dedupeBy, fmtDate, jsonBody, normPhone, normStatus, onInvalidField, pidOf, playerRows, properCase, slotMs, todayStr, useForm, useTrackingQuote,
} from './logic';
import {
  Badge, ClubInput, CoverageFields, EmptyState, Field, Input, KvGrid, LocationFields, Modal, ReadOnlyField, Select, Tabs, Textarea, TokenBox, VENUE_RESET, VenueInput, stripLocal,
} from './ui';
import Countdown from '../../components/Countdown';

/* ═══════════════════════════════════════════════════════════
   OPERATIONS: STATS TRACKING
═══════════════════════════════════════════════════════════ */
export const needsPlayers = (type) => type === 'club_and_players' || type === 'player_only';

export const makeStatsForm = (clubName, clubId) => ({
  match_date: '', match_time: '', match_id: '', match_timezone: 'Africa/Lagos',
  match_type: 'League', club_role: 'home', home_team: clubName || '', away_team: '',
  home_club_id: clubId || '', away_club_id: '', opposition_club_id: '',
  ...VENUE_RESET, venue_country: GEO_DEFAULT.venue_country, venue_country_code: GEO_DEFAULT.venue_country_code,
  jersey_color: '', tracking_type: 'club_and_players',
  contact_phone: '', notes: '', player_ids: [], heatmap: false,
});

export function StepBar({ steps }) {
  return (<div class="steps">
      {steps.map((s, i) => (<div key={s.label} class={clsx('step', (s.done || s.active) && 'on')}>
          <div class="step-dot">{s.done ? (<i class="fas fa-check" style="font-size:0.6rem;"></i>) : i + 1}</div>
          <div class="step-label">{s.label}</div>
        </div>))}
    </div>);
}

export function PlayerPicker({ squad, selected, onChange }) {
  const toggle = (pid, on) => onChange(on ? [...new Set([...selected, pid])] : selected.filter((id) => id !== pid));
  return (<div class="picker">
      <div style="font-size:0.82rem;font-weight:800;margin-bottom:0.45rem;"><i class="fas fa-users"></i> Select players to track</div>
      <div class="fhint" style="margin-bottom:0.5rem;">Choose one or more squad members. The selected player requests are submitted together.</div>
      <div class="picker-list">
        {squad.length === 0
          ? (<div class="fhint">No squad players available.</div>)
          : squad.map((p, i) => {
              const pid = pidOf(p, i);
              const name = p.name || [p.firstName, p.lastName].filter(Boolean).join(' ') || 'Player';
              return (<label key={pid} class="picker-item">
                  <input type="checkbox" checked={selected.includes(pid)} onChange={(e) => toggle(pid, e.target.checked)} />
                  <span>{name}{p.position ? (<>{' '}<small style="color:var(--text-light);">({p.position})</small></>) : null}</span>
                </label>);
            })}
      </div>
      {selected.length === 0 ? (<div class="fhint" style="color:#b45309;margin-top:0.45rem;"><i class="fas fa-info-circle"></i> Select at least one player for this request type.</div>) : null}
    </div>);
}

export function StatsRequestHistory({ requests: rawRequests, onReusePlayerRequest, onCancelRequest }) {
  const requests = useMemo(() => dedupeBy(rawRequests, (r) => r.reference_id), [rawRequests]);
  const [dismissed, setDismissed] = useState([]);
  const visibleRequests = requests.filter((r, i) => !dismissed.includes(String(r.reference_id || r.match_id || i)));
  return (<div class="card">
      <div class="card-title"><span><i class="fas fa-history"></i> Request History</span></div>
      {visibleRequests.length === 0
        ? (<EmptyState icon="fa-satellite-dish" text="No tracking requests to display" />)
        : visibleRequests.map((r, i) => {
            const fromPlayer = r.request_origin === 'player' || r.submitted_by_role === 'player';
            // The server enforces the same rule: the club's own Pending request with no work started.
            // Mirrors cancel_own_stats_request: Pending, nothing assigned, started or settled.
            const hasDco = (x) => !!(x.assigned_dco_id || x.dco_id || x.assigned_scout_id);
            const cancellable = !fromPlayer && r.source !== 'match_centre' && !!r.reference_id
              && normStatus(r.status) === 'pending' && !r.token_settled && !r.team_completed_at && !r.kickoff_refund && !hasDco(r)
              && !playerRows(r).some((p) => hasDco(p) || !['pending', 'cancelled', 'rejected'].includes(normStatus(p.status)));
            return (<div key={r.reference_id || i} class="item-card">
                <div class="row-between">
                  <div class="item-title">{r.home_team || r.homeTeam || '—'} vs {r.away_team || r.awayTeam || '—'}</div>
                  <Badge status={r.status}>{r.status || 'Pending'}</Badge>
                </div>
                <KvGrid items={[
                  ['Date', fmtDate(r.match_date || r.matchDate || r.submitted_at)],
                  ['Kick-Off', r.match_time || r.matchTime],
                  ['Timezone', r.match_timezone],
                  ['Ref ID', r.reference_id, { mono: true }],
                  ['Match ID', r.match_id, { mono: true }],
                  ['Tracking', properCase(r.tracking_type || r.trackingType)],
                  ['Match Type', properCase(r.match_type || r.matchType)],
                  ['Home Team', properCase(r.home_team || r.homeTeam)],
                  ['Away Team', properCase(r.away_team || r.awayTeam)],
                  ['Club Name', properCase(r.club_name)],
                  ['Club Role', properCase(r.club_role)],
                  ['Jersey Color', properCase(r.jersey_color)],
                  ['Heatmap', r.heatmap ? 'Yes' : 'No'],
                  ['Venue', properCase(r.venue_name)],
                  ['Detailed Address', properCase(r.venue_detailed_address || r.venue_address)],
                  ['Country', properCase(r.venue_country || r.country)],
                  ['State / Region', properCase(r.venue_state || r.state || r.venue_region || r.venue_province || r.venue_county)],
                  ['LGA / Subregion', properCase(r.venue_lga || r.lga || r.venue_subregion)],
                  ['City / Town', properCase(r.venue_city || r.city)],
                  ['Contact Phone', r.contact_phone],
                  ['Assigned DCO', properCase(r.assigned_dco_name) || 'Not Assigned'],
                  ['Assigned Supervisor', properCase(r.assigned_supervisor_name) || 'Not Assigned'],
                  ['Submitted', fmtDate(r.submitted_at || r.created_at)],
                  ['Origin', fromPlayer ? 'Player Request' : 'Club Request'],
                  ...(fromPlayer ? [['Player', properCase(r.player_name) || r.player_id], ['Position In This Match', positionCode(r.match_position || r.player_position)], ['Registered Position', r.registered_position_display || r.registered_position],
                    ['Player Category', properCase(r.player_category)], ['Jersey Number', r.jersey_number]] : []),
                  ...(!fromPlayer ? (r.player_requests || []).map((p, n) => [`Player ${n + 1}`,
                    [properCase(p.player_name) || p.player_id, positionCode(p.match_position || p.player_position), properCase(p.status)].filter(Boolean).join(', ')]) : []),
                  ['Notes', properCase(r.notes)],
                ].map(([label, value, opts]) => [label, value || 'Not Provided', opts])} />
                {cancellable ? (<div class="row" style="margin-top:.75rem;">
                    <button type="button" class="btn btn-outline btn-sm" onClick={() => onCancelRequest(r)}>
                      <i class="fas fa-times"></i> Cancel request
                    </button>
                  </div>) : null}
                {fromPlayer ? (<div class="row" style="margin-top:.75rem;justify-content:space-between;">
                    <button type="button" class="btn btn-primary btn-sm" onClick={() => onReusePlayerRequest && onReusePlayerRequest(r)}>
                      <i class="fas fa-link"></i> Create club stats request using this match
                    </button>
                    <button type="button" class="btn btn-outline btn-sm" title="Dismiss this card" onClick={() => setDismissed((items) => [...items, String(r.reference_id || r.match_id || i)])}>
                      <i class="fas fa-xmark"></i> Dismiss
                    </button>
                  </div>) : null}
              </div>);
          })}
    </div>);
}

/* ═══ MATCH-BOUND STATS REQUESTS (squad + lineup) ═══ */
export const STATS_MIN_H = 6, STATS_MAX_H = 48;
export const hoursLeft = (m) => (Date.parse(m.kickoff_at) - Date.now()) / 36e5;
export const windowText = (m) => {
  const h = hoursLeft(m);
  if (h > STATS_MAX_H) return `Request window opens in ${Math.ceil(h - STATS_MAX_H)}h`;
  return h >= STATS_MIN_H ? 'Request window open' : 'Request window closed';
};
/** Live countdown to the moment the request window opens or closes for a match. */
export const WindowCountdown = ({ m }) => {
  const ko = Date.parse(m?.kickoff_at);
  if (!Number.isFinite(ko)) return null;
  const h = (ko - Date.now()) / 36e5;
  if (h > STATS_MAX_H) return <Countdown to={ko - STATS_MAX_H * 36e5} label="Request window opens in" doneLabel="Request window open" title="The request window" detail="Stats tracking can only be requested inside the request window before kick-off. The form unlocks by itself when the window opens." />;
  if (h >= STATS_MIN_H) return <Countdown to={ko - STATS_MIN_H * 36e5} label="Request window closes in" doneLabel="Request window closed" title="The request window" detail="After this the request window closes: an officer has to be assigned and answer before kick-off, so tracking can no longer be requested for this match." />;
  return h > 0 ? <Countdown to={ko} label="Kick-off in" doneLabel="Kick-off reached" title="Kick-off" detail="The request window has closed. The matchday lineup can still be changed until kick-off." /> : null;
};
export const matchLabel = (m) => `${m.match_date} ${m.match_time} · ${m.home_team} vs ${m.away_team} · ${m.players.length} selected`;
export const openPlayers = (m) => m.players.filter((p) => !p.requested).map((p) => p.player_id);

export function SquadStatsPanel({ ctx, matchId }) {
  const [chosen, setChosen] = useState(matchId || '');
  const [picked, setPicked] = useState([]);
  const m = ctx.statsMatches.find((x) => x.match_id === chosen) || ctx.statsMatches[0];
  useEffect(() => { setPicked([]); }, [m?.match_id]);
  const lineup = !!m?.players.some((p) => p.squad_role);
  const groups = !m ? [] : (lineup
    ? [['Starting XI', m.players.filter((p) => p.squad_role === 'starter')], ['Substitutes', m.players.filter((p) => p.squad_role === 'substitute')]]
    : [['Matchday squad', m.players]]).filter(([, list]) => list.length);
  const closed = !m || hoursLeft(m) < STATS_MIN_H;
  const open = m ? openPlayers(m) : [];
  const ids = picked.filter((id) => open.includes(id));
  const mark = (list, on) => setPicked(on ? [...new Set([...ids, ...list])] : ids.filter((i) => !list.includes(i)));
  return (<div class="card">
      <div class="card-title"><span><i class="fas fa-chart-line"></i> Player stats requests</span>
        <button type="button" class="btn btn-outline btn-sm" title="Refresh" aria-label="Refresh" onClick={ctx.reloadStatsMatches}><i class="fas fa-rotate-right"></i></button></div>
      {!m ? (<div class="fhint">{ctx.statsMatchesError || 'No upcoming matches yet.'}</div>) : (<>              <Select value={m.match_id} options={ctx.statsMatches.map((x) => [x.match_id, matchLabel(x)])} onChange={setChosen} />
        <div class="fhint" style="margin:.5rem 0;">{groups.length ? (lineup ? 'From the submitted lineup' : 'From the matchday squad') : 'Save the squad or submit the lineup below, then refresh'} · {windowText(m)}</div>
        <div class="countdown-row"><WindowCountdown m={m} /></div>
        {groups.map(([title, list]) => {
          const free = list.filter((p) => !p.requested).map((p) => p.player_id);
          const all = free.length > 0 && free.every((i) => ids.includes(i));
          return (<div key={title} style="margin-top:.75rem;">
              <div class="row-between"><strong style="font-size:.82rem;">{title} ({list.length})</strong>
                <button type="button" class="btn btn-outline btn-sm" disabled={closed || !free.length} onClick={() => mark(free, !all)}>{all ? 'Unmark all' : 'Mark all'}</button></div>
              <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:.4rem;margin-top:.4rem;">
                {list.map((p) => {
                  const on = ids.includes(p.player_id);
                  return (<button type="button" key={p.player_id} aria-pressed={on} disabled={p.requested || closed} onClick={() => mark([p.player_id], !on)}
                      style={`text-align:left;padding:.45rem .6rem;border-radius:8px;cursor:pointer;border:1px solid ${on ? 'var(--primary)' : 'var(--border)'};background:${on ? '#eff6ff' : '#fff'};opacity:${p.requested ? '.55' : '1'};`}>
                      <div style="font-size:.82rem;font-weight:700;"><i class={`fas ${p.requested ? 'fa-lock' : on ? 'fa-circle-check' : 'fa-circle'}`} style={`color:${on ? 'var(--primary)' : '#cbd5e1'};`}></i> {p.name}</div>
                      <small style="color:var(--text-light);">{p.requested ? p.request_status || 'Requested' : p.position || 'Player'}</small>
                    </button>);
                })}
              </div>
            </div>);
        })}
        {groups.length ? (<div class="row-between" style="margin-top:.9rem;border-top:1px solid var(--border);padding-top:.7rem;">
            <span class="fhint">{ids.length} of {open.length} marked</span>
            <button type="button" class="btn btn-primary btn-sm" disabled={closed || !ids.length} onClick={() => ctx.requestStats(m, ids)}><i class="fas fa-paper-plane"></i> Request stats ({ids.length})</button>
          </div>) : null}</>)}
    </div>);
}

export function PlayerMatchAlerts({ ctx }) {
  const [alerts, setAlerts] = useState([]);
  const [later, setLater] = useState([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    if (ctx.clubId) apiCall(`/club/${ctx.clubId}/player-match-alerts`).then((d) => setAlerts(asList(d, 'alerts'))).catch(() => {});
  }, [ctx.clubId]);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  useLiveRefresh(() => { load(); }, { enabled: !!ctx.clubId, minGapMs: 2500, whileEditing: true });
  const a = alerts.find((x) => !later.includes(x.match_id));
  if (!a) return alerts.length ? (<button type="button" class="btn btn-outline btn-sm" onClick={() => setLater([])}><i class="fas fa-bell"></i> {alerts.length} player-requested match(es) awaiting confirmation</button>) : null;
  const canRequest = hoursLeft(a) >= STATS_MIN_H && hoursLeft(a) <= STATS_MAX_H;
  const confirmMatch = async (next) => {
    setBusy(true);
    try {
      const r = await apiCall(`/club/${ctx.clubId}/player-match-alerts/${encodeURIComponent(a.match_id)}/confirm`, jsonBody('POST', {}));
      setAlerts((list) => list.filter((x) => x.match_id !== a.match_id));
      ctx.toast('Match confirmed and registered.', 'success');
      const list = asList(await apiCall(`/club/${ctx.clubId}/stats-request-matches`), 'matches');
      ctx.reloadStatsMatches();
      const match = list.find((x) => x.match_id === r.match_id);
      if (next === 'stats' && match) ctx.requestStats(match, null);
      else ctx.openLineup(r.match_id);
    } catch (e) { ctx.toast(e?.message || 'Could not confirm the match', 'error'); }
    finally { setBusy(false); }
  };
  return (<Modal title="A player requested stats for your match" icon="fa-bell" onClose={() => setLater((l) => [...l, a.match_id])}>
      <KvGrid items={[['Match', `${a.home_team} vs ${a.away_team}`], ['Date', fmtDate(a.match_date)],
        ['Kick-off', `${a.match_time} (${a.match_timezone})`], ['Venue', a.venue_name || a.venue_address],
        ['Requested by', a.players.join(', ')], ['Match ID', a.match_id, { mono: true }]]} />
      <div class="fhint" style="margin:.75rem 0;">This match is not registered yet. Confirm only if the details are correct: it will appear for both clubs.
        {canRequest ? '' : ` Club stats requests are accepted from ${STATS_MAX_H} to ${STATS_MIN_H} hours before kickoff.`}</div>
      <div class="row" style="gap:.5rem;">
        <button type="button" class="btn btn-primary btn-sm" disabled={busy || !canRequest} onClick={() => confirmMatch('stats')}>Confirm & request stats</button>
        <button type="button" class="btn btn-primary btn-sm" disabled={busy} onClick={() => confirmMatch('lineup')}>Confirm & set squad/lineup</button>
        <button type="button" class="btn btn-outline btn-sm" onClick={() => setLater((l) => [...l, a.match_id])}>Later</button>
      </div>
    </Modal>);
}

export function StatsTrackingTab({ ctx }) {
  const { club, clubId, countries, squad, availableTokens, toast, confirm } = ctx;
  const ownName = club?.club_name || club?.name || '';
  const [subTab, setSubTab] = useState('request');
  const [form, set, setForm] = useForm(() => makeStatsForm(ownName, clubId));
  const [oppCard, setOppCard] = useState(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  // The club may arrive after first render; keep its own side filled in.
  useEffect(() => {
    if (!ownName) return;
    const key = form.club_role === 'home' ? 'home_team' : 'away_team';
    const idKey = form.club_role === 'home' ? 'home_club_id' : 'away_club_id';
    if (form[key] !== ownName || String(form[idKey] || '') !== String(clubId || '')) set({ [key]: ownName, [idKey]: clubId || '' });
  }, [ownName, clubId, form.club_role]);

  // Contact number and kit colour come from the club profile; both stay editable unless the match fixes them.
  const profilePhone = normPhone(club?.phone || club?.club_phone || club?.contact_phone), profileJersey = club?.jersey_color || '';
  useEffect(() => {
    const fill = {};
    if (!form.contact_phone && profilePhone) fill.contact_phone = profilePhone;
    if (!form.jersey_color && profileJersey) fill.jersey_color = profileJersey;
    if (Object.keys(fill).length) set(fill);
  }, [profilePhone, profileJersey, form.match_id]);

  const bound = ctx.statsMatches.find((m) => m.match_id === form.match_id) || null;
  const pool = bound ? bound.players.filter((p) => !p.requested) : squad;
  const applyMatch = (m, ids) => {
    const players = ids || openPlayers(m);
    const other = m.club_role === 'home' ? 'away' : 'home';
    const { kickoff_at, players: _p, club_covered, club_jersey_color, ...details } = m;
    setOppCard(null);
    set({
      ...VENUE_RESET, ...details,
      venue_country: m.venue_country || GEO_DEFAULT.venue_country,
      venue_country_code: m.venue_country_code || (m.venue_country ? '' : GEO_DEFAULT.venue_country_code),
      venue_region: m.venue_region || m.venue_state, venue_subregion: m.venue_lga,
      venue_locked: !!(m.venue_id && (m.venue_region || m.venue_state)),
      opposition_club_id: m[`${other}_club_id`], player_ids: players,
      tracking_type: m.club_covered || ids ? 'player_only' : players.length ? 'club_and_players' : 'club_only',
      contact_phone: normPhone(form.contact_phone || club?.phone || club?.contact_phone),
      jersey_color: club_jersey_color || club?.jersey_color || '',
    });
  };
  const chooseMatch = (id) => {
    const m = ctx.statsMatches.find((x) => x.match_id === id);
    if (m) applyMatch(m);
    else { setForm({ ...makeStatsForm(ownName, clubId), contact_phone: profilePhone, jersey_color: profileJersey }); setOppCard(null); }
  };
  useEffect(() => {
    if (!ctx.statsIntent) return;
    setSubTab('request');
    applyMatch(ctx.statsIntent.match, ctx.statsIntent.ids);
  }, [ctx.statsIntent]);

  const withPlayers = needsPlayers(form.tracking_type);
  const trackedPlayers = withPlayers ? pool.map((p, i) => [pidOf(p, i), p]).filter(([id]) => form.player_ids.includes(id)).map(([, p]) => p) : [];
  const quote = useTrackingQuote({
    enabled: !!clubId, clubId, trackingType: form.tracking_type,
    playerIds: withPlayers ? form.player_ids : [],
    heatmap: withPlayers && form.heatmap,
    matchId: form.match_id || '',
  });
  const cost = quote.cost;
  const insufficient = quote.ready && cost > 0 && availableTokens < cost;

  const step1 = !!(form.match_date && form.match_time && form.home_team && form.away_team && form.match_type);
  const step2 = !!(form.venue_country && (form.venue_region || form.venue_state || form.venue_province || form.venue_county) && form.venue_address);
  const step3 = !!(form.tracking_type && form.jersey_color && form.contact_phone);
  const steps = [
    { label: 'Match Details', done: step1, active: !step1 },
    { label: 'Location', done: step1 && step2, active: step1 && !step2 },
    { label: 'Coverage', done: step3, active: step1 && step2 },
  ];

  const inWindow = !bound || (hoursLeft(bound) >= STATS_MIN_H && hoursLeft(bound) <= STATS_MAX_H);
  const canSubmit = !busy;

  const send = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      // Values that came from the selected match are sent exactly as the match holds them.
      const fromMatch = bound ? Object.fromEntries(Object.entries(bound).filter(([k, v]) => k.startsWith('venue_') && v)) : {};
      if (bound?.club_jersey_color) fromMatch.jersey_color = bound.club_jersey_color;
      const numbers = Object.fromEntries(['venue_capacity', 'venue_gps_lat', 'venue_gps_lng'].map((k) => [k, Number(fromMatch[k] ?? form[k]) || null]));
      const payload = { ...stripLocal(form), ...fromMatch, ...numbers, match_id: form.match_id || undefined, player_ids: withPlayers ? form.player_ids : [] };
      const r = await apiCall(`/club/${clubId}/stats-request`, jsonBody('POST', payload));
      if (!(r?.request_id || r?.reference_id || r?.status === 'SUBMITTED')) throw new Error(r?.detail || 'Request failed');
      toast(`Stats tracking requested!${cost > 0 ? ` ${cost} tokens reserved.` : ''}`, 'success');
      ctx.refresh(['tokens', 'statsRequests']);
      setTimeout(ctx.reloadStatsMatches, 300);
      ctx.addStatsRequest({ ...payload, reference_id: r.reference_id || r.request_id, status: 'Pending', submitted_at: new Date().toISOString() });
      setForm({ ...makeStatsForm(ownName, clubId), contact_phone: profilePhone, jersey_color: profileJersey });
      setOppCard(null);
      setSubTab('history');
      ctx.scrollTop();
    } catch (err) {
      toast(err?.message || 'Request failed', 'error');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const cancelStatsRequest = (r) => {
    if (busyRef.current) return;
    ctx.ask({
      title: 'Cancel this stats request?', message: 'Reserved tokens go back to your wallet.', confirmLabel: 'Yes, Cancel Request', danger: true, icon: 'fa-triangle-exclamation',
      onConfirm: () => { ctx.ask(null); doCancelStatsRequest(r); },
    });
  };
  const doCancelStatsRequest = async (r) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const res = await apiCall(`/club/${clubId}/stats-requests/${encodeURIComponent(r.reference_id)}/cancel`, { method: 'POST' });
      const back = +res?.tokens_refunded || 0;
      ctx.markStatsCancelled(r.reference_id);
      toast(back > 0 ? `Request cancelled. ${back} tokens returned.` : 'Request cancelled.', 'success');
    } catch (err) {
      toast(err?.message || 'Could not cancel the request', 'error');
    } finally {
      busyRef.current = false;
      ctx.refresh(['tokens', 'statsRequests']);
      ctx.reloadStatsMatches();
    }
  };

  const reusePlayerRequest = (r) => {
    const ownId = String(clubId || '');
    const isHome = String(r.home_club_id || '') === ownId || String(r.home_team || '').trim().toLowerCase() === ownName.trim().toLowerCase();
    const role = isHome ? 'home' : 'away';
    const oppId = isHome ? (r.away_club_id || '') : (r.home_club_id || '');
    const locked = !!(r.venue_id && (r.venue_city || r.city));
    setOppCard(null);
    set({
      match_id: String(r.match_id || ''),
      match_date: String(r.match_date || '').slice(0, 10),
      match_time: String(r.match_time || '').slice(0, 5),
      match_timezone: r.match_timezone || 'Africa/Lagos',
      match_type: r.match_type || 'League',
      home_team: r.home_team || '',
      away_team: r.away_team || '',
      home_club_id: r.home_club_id || (isHome ? ownId : ''),
      away_club_id: r.away_club_id || (!isHome ? ownId : ''),
      opposition_club_id: oppId,
      club_role: role,
      venue_locked: locked,
      venue_id: r.venue_id || '',
      venue_name: r.venue_name || r.venue_address || '',
      venue_address: r.venue_address || r.venue_detailed_address || '',
      venue_detailed_address: r.venue_detailed_address || r.venue_address || '',
      venue_country: r.venue_country || 'Nigeria',
      venue_country_code: r.venue_country_code || '',
      venue_state: r.venue_state || r.state || '',
      venue_lga: r.venue_lga || r.lga || r.local_area || '',
      venue_city: r.venue_city || r.city || '',
      venue_region: r.venue_region || r.region || r.state || '',
      venue_subregion: r.venue_subregion || r.subregion || '',
      venue_region_label: r.venue_region_label || r.region_label || DEFAULT_REGION_LABEL,
      venue_subregion_label: r.venue_subregion_label || r.subregion_label || DEFAULT_SUBREGION_LABEL,
      venue_province: r.venue_province || r.province || '',
      venue_county: r.venue_county || r.county || '',
      venue_capacity: r.venue_capacity ?? null,
      venue_type: r.venue_type || '',
      venue_gps_lat: r.venue_gps_lat ?? null,
      venue_gps_lng: r.venue_gps_lng ?? null,
      contact_phone: normPhone(club?.phone || club?.contact_phone),
      jersey_color: club?.jersey_color || '',
      tracking_type: 'club_only',
      notes: `Created in response to player stats request ${r.reference_id || ''}. Reusing canonical match ${r.match_id || ''}.`,
    });
    setSubTab('request');
    toast('Player fixture details loaded. The canonical match ID will be reused for the club request.', 'success');
  };

  const onSubmit = (e) => {
    e.preventDefault();
    if (busyRef.current) return;
    const missing = [!step1 && 'match details', !step2 && 'venue, country and state/region', !step3 && 'jersey colour, phone and tracking type',
      withPlayers && !form.player_ids.length && 'at least one player'].filter(Boolean);
    if (missing.length) { toast(`Please complete: ${missing.join('; ')}.`, 'error'); return; }
    if (!(slotMs(form.match_date, form.match_time) > Date.now())) { toast('Match date and time must be in the future.', 'error'); return; }
    if (form.home_team.trim().toLowerCase() === form.away_team.trim().toLowerCase()) { toast('Home and away teams must be different.', 'error'); return; }
    // Cancelled or rejected coverage (team or single player) can be requested again.
    const coversTeam = (r) => r.entity_type !== 'player' && r.tracking_type !== 'player_only' && r.source !== 'match_centre' && !r.team_cancelled_at;
    const released = (r) => new Set(playerRows(r).filter((p) => ['cancelled', 'rejected'].includes(normStatus(p.status))).map((p) => String(p.player_id)));
    const overlaps = (r) => {
      const gone = released(r);
      return (form.tracking_type !== 'player_only' && coversTeam(r))
        || (withPlayers && (r.player_ids || []).some((id) => !gone.has(String(id)) && form.player_ids.includes(id)));
    };
    const sameSlot = (r) => overlaps(r) && r.submitted_by_role !== 'player' && r.request_origin !== 'player' && !['rejected', 'cancelled'].includes(normStatus(r.status)) && String(r.match_date || r.matchDate || '').slice(0, 10) === form.match_date && String(r.match_time || r.matchTime || '').slice(0, 5) === form.match_time
      && String(r.home_team || r.homeTeam || '').trim().toLowerCase() === form.home_team.trim().toLowerCase() && String(r.away_team || r.awayTeam || '').trim().toLowerCase() === form.away_team.trim().toLowerCase();
    if (!inWindow) { toast(`Stats requests are accepted from ${STATS_MAX_H} down to ${STATS_MIN_H} hours before kickoff.`, 'error'); return; }
    if (bound?.club_covered && form.tracking_type !== 'player_only') { toast('Club coverage already exists. Choose Selected Players Only.', 'error'); return; }
    if (!bound && ctx.statsRequests.some(sameSlot)) { toast('Your club has already requested this team or one of these players for this match.', 'error'); return; }
    if (!quote.ready) { toast(quote.error || 'Token cost is still loading. Try again in a moment.', 'error'); return; }
    if (insufficient) { toast('Insufficient tokens', 'error'); return; }
    if (cost > 0) {
      confirm({
        title: 'Stats tracking request', cost, available: availableTokens,
        details: form.tracking_type === 'club_only' ? 'Club coverage only.' : 'Club coverage + player coverage.',
        onConfirm: () => { confirm(null); send(); },
      });
      return;
    }
    send();
  };

  const onRole = (role) => {
    const oppName = form.club_role === 'home' ? form.away_team : form.home_team;
    const oppId = form.opposition_club_id || '';
    set({
      club_role: role,
      home_team: role === 'home' ? ownName : oppName, away_team: role === 'home' ? oppName : ownName,
      home_club_id: role === 'home' ? clubId || '' : oppId, away_club_id: role === 'home' ? oppId : clubId || '',
    });
  };

  const oppKey = form.club_role === 'home' ? 'away_team' : 'home_team';
  const oppIdKey = form.club_role === 'home' ? 'away_club_id' : 'home_club_id';
  const teamField = (key, label) => (key === oppKey
    ? (<ClubInput key={key} label={label} value={form[key]} card={oppCard} excludeId={clubId}
        onText={(v) => set({ [key]: v, [oppIdKey]: '', opposition_club_id: '' })}
        onPick={(c) => { setOppCard(c); set({ [key]: c.name, [oppIdKey]: c.id, opposition_club_id: c.id }); }}
        onClear={() => { setOppCard(null); set({ [key]: '', [oppIdKey]: '', opposition_club_id: '' }); }} />)
    : (<ReadOnlyField key={key} label={`${label} (your club)`} value={ownName} />));

  return (<div>
      <div class="card banner">
        <div class="banner-title"><i class="fas fa-satellite-dish"></i> Stats Tracking</div>
        <div class="banner-text">Request professional match statistics coverage for your club and players.</div>
      </div>
      <Tabs tabs={[['request', 'New Request', 'fa-plus-circle'], ['history', 'Request History', 'fa-history']]} active={subTab} onChange={setSubTab} />

      {subTab === 'history' ? (<StatsRequestHistory requests={ctx.statsRequests} onReusePlayerRequest={reusePlayerRequest} onCancelRequest={cancelStatsRequest} />) : (<div class="card">
          <div class="card-title"><span><i class="fas fa-clipboard-list"></i> Request Club Stats Tracking</span></div>
          <StepBar steps={steps} />

          {quote.error ? (<div class="note note-red" style="margin-bottom:0.75rem;"><i class="fas fa-exclamation-circle"></i> Could not load the token cost: {quote.error}</div>) : null}
          {quote.ready && quote.notice ? (<div class="note note-green" style="margin-bottom:0.75rem;"><i class="fas fa-circle-info"></i> {quote.notice}</div>) : null}
          {quote.ready && cost > 0 ? (<TokenBox title="Token Cost Breakdown" totalLabel="Total Reserved" total={`${cost} tokens`}
              lines={quote.lines.map((l) => [l.label, `${l.amount} tokens`])}
              footer={(<>Available balance: <strong>{availableTokens} tokens</strong></>)} />) : null}

          <form onSubmit={onSubmit} onInvalidCapture={onInvalidField(toast)}>
            <Field label="Select match" hint={bound ? `${windowText(bound)} · Match ID ${bound.match_id}` : ctx.statsMatchesError || 'Choose a match to fill the form automatically.'}>
              <Select value={bound ? bound.match_id : ''} options={[['', 'Enter details manually'], ...ctx.statsMatches.map((m) => [m.match_id, matchLabel(m)])]} onChange={chooseMatch} />
            </Field>
            {bound ? <div class="countdown-row"><WindowCountdown m={bound} /></div> : null}
            <fieldset disabled={!!bound} style="border:0;padding:0;margin:0;min-width:0;">
            <div class="g2">
              <Field label="Match Date" required><Input type="date" min={todayStr()} value={form.match_date} required onChange={(v) => set({ match_date: v })} /></Field>
              <Field label="Match Time" required><Input type="time" value={form.match_time} required onChange={(v) => set({ match_time: v })} /></Field>
              <Field label="Match Type"><Select value={form.match_type} options={MATCH_TYPES} onChange={(v) => set({ match_type: v })} /></Field>
              <Field label="Your Club's Role">
                <Select value={form.club_role} options={[['home', 'Home Team'], ['away', 'Away Team']]} onChange={onRole} />
              </Field>
              {teamField('home_team', 'Home Team')}
              {teamField('away_team', 'Away Team')}
            </div>
            </fieldset>

            <fieldset disabled={!!(bound?.venue_name || bound?.venue_address)} style="border:0;padding:0;margin:0;min-width:0;">
              <VenueInput form={form} set={set} countries={countries} />
            </fieldset>
            <LocationFields form={form} set={set} countries={countries} fixed={bound || {}} />

            {withPlayers ? (<Field label="Heatmap" hint="Adds a positional heatmap for each selected player, at the player heatmap token price.">
              <div style="display:flex;flex-wrap:wrap;gap:.4rem;">
                {[[true, 'Yes, Include Heatmap'], [false, 'No Heatmap']].map(([value, label]) => (<button type="button" key={label} aria-pressed={form.heatmap === value} class={`btn btn-sm ${form.heatmap === value ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => set({ heatmap: value })}>{label}</button>))}
              </div>
            </Field>) : null}
            <CoverageFields form={form} set={set} trackingOptions={STATS_TRACKING_OPTIONS} fixedJersey={bound?.club_jersey_color}>
              {form.tracking_type === 'club_and_players' ? (<div class="note note-green"><i class="fas fa-check-circle"></i> Full match statistics for the team and all selected players. Best value for comprehensive analysis.</div>) : null}
              {form.tracking_type === 'club_only' ? (<div class="note note-amber"><i class="fas fa-info-circle"></i> Team-level stats only. Player-level statistics will not be captured.</div>) : null}
            </CoverageFields>

            {withPlayers ? (<PlayerPicker squad={pool} selected={form.player_ids} onChange={(ids) => set({ player_ids: ids })} />) : null}

            <Field label="Additional Notes (optional)">
              <Textarea rows="3" value={form.notes} placeholder="Any special instructions, opponent details, or additional notes for the data scout..." onChange={(v) => set({ notes: v })} />
            </Field>

            {insufficient ? (<div class="note note-red" style="margin-bottom:0.75rem;"><i class="fas fa-exclamation-circle"></i> Insufficient tokens. You need {cost} tokens but have {availableTokens} available. <button type="button" class="btn btn-primary btn-sm" style="margin-left:0.4rem;" onClick={ctx.topUp}><i class="fas fa-plus"></i> Top up tokens</button></div>) : null}

            <button type="submit" class="btn btn-primary btn-block" disabled={!canSubmit}>
              {busy ? (<><i class="fas fa-spinner fa-spin"></i> Submitting...</>) : (<><i class="fas fa-paper-plane"></i> Submit Stats Tracking Request</>)}
            </button>
          </form>
        </div>)}
    </div>);
}
