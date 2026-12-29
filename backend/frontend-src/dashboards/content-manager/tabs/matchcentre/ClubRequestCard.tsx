// @ts-nocheck — built on the Match Centre form modules (logic.ts, hooks.ts, ui.tsx); mirrors the club dashboard's Stats Tracking form.
/**
 * Match Centre — "Request club statistics".
 *
 * Follows the club dashboard's own request: choose one of the club's registered
 * matches (its date, teams, venue and kit then come from the match and are locked)
 * or enter the fixture, pick the coverage (team, team + players, players only) and
 * see the club price before submitting. The price, the wallet check, the 48h–6h
 * window and the duplicate rules all come from the club stats-request channel on
 * the server; the club's own wallet pays and the club is notified.
 */
import { useState, useEffect, useMemo, useRef, useCallback } from 'preact/hooks';
import { cmApi } from '../../api';
import Avatar from '../../components/Avatar';
import EmptyState from '../../components/EmptyState';
import EnejiLoader from '../../components/EnejiLoader';
import {
  CLUB_WINDOW_MAX_H, CLUB_WINDOW_MIN_H, DEFAULT_COUNTRY, DEFAULT_TZ, MATCH_TYPES, PHONE_INPUT_PATTERN, PHONE_RE, TIMEZONES, VENUE_BLANK, VENUE_FIELDS_BLANK,
  clsx, findClubRequest, findPlayerRequest, lc, normalizePhone, plural, refOf, todayStr, venuePatchFromRow, windowMessage, windowState,
} from './logic';
import { useForm, useHomeVenue } from './hooks';
import { ClubInput, Field, Input, ReadOnlyField, Section, Select, Textarea, VenueSection } from './ui';
import Countdown from '../../components/Countdown';

export const TRACKING_OPTIONS = [
  ['club_only', 'Club-level stats only'], ['club_and_players', 'Club + selected players'], ['player_only', 'Selected players only'],
];
const needsPlayers = (type) => type === 'club_and_players' || type === 'player_only';

const makeClubForm = (club, manager, keep = {}) => ({
  match_id: '', match_date: '', match_time: '', match_timezone: DEFAULT_TZ, match_type: 'League', club_role: 'home',
  home_team: club?.club_name || '', away_team: '', home_club_id: club?.club_id || '', away_club_id: '', opposition_club_id: '',
  ...VENUE_BLANK, venue_mode: 'auto', venue_source_key: '',
  jersey_color: club?.jersey_color || '', tracking_type: 'club_only', player_ids: [], heatmap: false,
  contact_phone: keep.contact_phone || normalizePhone(manager?.phone), notes: '',
});
const matchLabel = (m) => `${m.match_date} ${m.match_time} · ${m.home_team} vs ${m.away_team}${m.players?.length ? ` · ${m.players.length} selected` : ''}`;
const openPlayers = (m) => (m.players || []).filter((p) => !p.requested).map((p) => String(p.player_id));

/** The club price and wallet check, from the club channel's own quote. */
function useClubQuote({ clubId, trackingType, playerIds, heatmap, matchId }) {
  const key = JSON.stringify([clubId, trackingType, playerIds, heatmap, matchId]);
  const [state, setState] = useState({ key: '', ready: false, error: '', data: null });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!clubId || !trackingType || (needsPlayers(trackingType) && !playerIds.length)) { setState({ key, ready: false, error: '', data: null }); return undefined; }
    const controller = new AbortController();
    setState((s) => ({ ...s, key, ready: false, error: '' }));
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ tracking_type: trackingType, player_count: '0', player_ids: playerIds.join(','), heatmap: String(!!heatmap) });
      // With the match named, the server credits player places already paid for with the match request.
      if (matchId) params.set('match_id', matchId);
      cmApi.clubQuote(clubId, params, controller.signal)
        .then((d) => setState({ key, ready: true, error: '', data: d }))
        .catch((e) => { if (!controller.signal.aborted) setState({ key, ready: false, error: e?.message || 'Could not load the token cost', data: null }); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [key, nonce]);
  const fresh = state.key === key;
  const d = fresh ? state.data : null;
  return {
    ready: fresh && state.ready, error: fresh ? state.error : '', retry: () => setNonce((n) => n + 1),
    cost: Number(d?.total) || 0, lines: d?.lines || [], notice: d?.notice || '',
    balance: Number(d?.balance) || 0, sufficient: d ? d.sufficient !== false : true, shortfall: Number(d?.shortfall) || 0,
  };
}

export function ClubRequestCard({ ctx }) {
  const { clubs, manager, countries, requests, toast, confirm, now } = ctx;
  const [clubId, setClubId] = useState('');
  const club = clubs.find((c) => c.club_id === clubId) || null;
  const [matches, setMatches] = useState({ status: 'idle', rows: [], window: null });
  const [form, set, setForm] = useForm(() => makeClubForm(null, manager));
  const [oppCard, setOppCard] = useState(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  /* One club: it is chosen for the manager. */
  useEffect(() => { if (!clubId && clubs.length === 1) setClubId(clubs[0].club_id); }, [clubs, clubId]);
  useEffect(() => { if (clubId && !clubs.some((c) => c.club_id === clubId)) setClubId(''); }, [clubs]);

  const loadMatches = useCallback(() => {
    if (!clubId) { setMatches({ status: 'idle', rows: [], window: null }); return; }
    setMatches((m) => ({ ...m, status: m.rows.length ? 'ready' : 'loading' }));
    cmApi.clubMatches(clubId)
      .then((d) => setMatches({ status: 'ready', rows: Array.isArray(d?.matches) ? d.matches : [], window: d?.window || null }))
      .catch(() => setMatches((m) => ({ ...m, status: 'error' })));
  }, [clubId]);

  /* A different club starts the form again for that club. */
  useEffect(() => {
    setForm((f) => makeClubForm(club, manager, f));
    setOppCard(null);
    setMatches({ status: 'idle', rows: [], window: null });
    loadMatches();
  }, [clubId]);

  const ownName = club?.club_name || '';
  /* The club always sits on its own side. */
  useEffect(() => {
    if (!ownName) return;
    const key = form.club_role === 'home' ? 'home_team' : 'away_team';
    const idKey = form.club_role === 'home' ? 'home_club_id' : 'away_club_id';
    if (form[key] !== ownName || String(form[idKey] || '') !== clubId) set({ [key]: ownName, [idKey]: clubId });
  }, [ownName, clubId, form.club_role]);

  const minH = matches.window?.min_hours ?? CLUB_WINDOW_MIN_H, maxH = matches.window?.max_hours ?? CLUB_WINDOW_MAX_H;
  const bound = matches.rows.find((m) => m.match_id === form.match_id) || null;
  const pool = useMemo(() => (bound
    ? (bound.players || []).filter((p) => !p.requested).map((p) => ({ player_id: String(p.player_id), name: p.name, position: p.position, photo_url: p.photo_url, squad_role: p.squad_role }))
    : (club?.players || []).map((p) => ({ ...p, player_id: String(p.player_id) }))), [bound, club]);

  const applyMatch = (m) => {
    const players = openPlayers(m);
    const other = m.club_role === 'home' ? 'away' : 'home';
    const { kickoff_at, players: _p, club_covered, club_jersey_color, ...details } = m;
    setOppCard(null);
    set({
      ...VENUE_FIELDS_BLANK, ...details,
      venue_country: m.venue_country || DEFAULT_COUNTRY.name,
      venue_country_code: m.venue_country_code || (m.venue_country ? '' : DEFAULT_COUNTRY.code),
      venue_region: m.venue_region || m.venue_state, venue_subregion: m.venue_lga,
      venue_locked: !!(m.venue_id && (m.venue_region || m.venue_state)), venue_mode: 'custom', venue_source_key: '',
      opposition_club_id: m[`${other}_club_id`], player_ids: players,
      tracking_type: m.club_covered ? 'player_only' : players.length ? 'club_and_players' : 'club_only',
      jersey_color: club_jersey_color || club?.jersey_color || form.jersey_color,
    });
  };
  const chooseMatch = (id) => {
    const m = matches.rows.find((x) => x.match_id === id);
    if (m) applyMatch(m);
    else { setForm((f) => makeClubForm(club, manager, f)); setOppCard(null); }
  };

  const withPlayers = needsPlayers(form.tracking_type);
  const playerIds = withPlayers ? form.player_ids.filter((id) => pool.some((p) => p.player_id === id)) : [];
  const quote = useClubQuote({ clubId, trackingType: form.tracking_type, playerIds, heatmap: withPlayers && form.heatmap, matchId: form.match_id || '' });

  /* Home-team venue: the home side's registered ground fills the venue by default (manual fixtures only). */
  const hvLive = useHomeVenue(bound ? { name: '', id: '' } : { name: form.home_team, id: form.home_club_id });
  const hv = bound ? { key: '', status: 'idle', venue: null } : hvLive;
  useEffect(() => {
    if (bound || form.venue_mode === 'custom') return;
    if (hv.status === 'found' && hv.venue) {
      if (form.venue_source_key !== hv.key) set({ ...venuePatchFromRow(hv.venue, countries), venue_mode: 'auto', venue_source_key: hv.key });
    } else if (['none', 'idle'].includes(hv.status) && form.venue_source_key) {
      set({ ...VENUE_BLANK, venue_mode: 'auto', venue_source_key: '' });
    }
  }, [hv.status, hv.key, form.venue_mode, form.venue_source_key, countries, bound]);
  const usingHome = !bound && form.venue_mode !== 'custom' && !!form.venue_source_key;
  const homeDiffers = !bound && hv.status === 'found' && !!hv.venue && form.venue_mode === 'custom' && lc(form.venue_name || form.venue_address) !== lc(hv.venue.name);

  const win = windowState(form.match_date, form.match_time, form.match_timezone, now, minH, maxH);
  const wmsg = windowMessage(win, now, 'Club');
  const phoneOk = PHONE_RE.test(normalizePhone(form.contact_phone));
  const step1 = !!(form.match_date && form.match_time && form.home_team && form.away_team && form.match_type);
  const step2 = !!(form.venue_country && (form.venue_region || form.venue_state || form.venue_province || form.venue_county) && form.venue_address);
  const step3 = !!(form.tracking_type && form.jersey_color && phoneOk);
  const missing = [!step1 && 'match details', !step2 && 'venue, country and state/region', !step3 && 'jersey colour, a valid phone and tracking type',
    withPlayers && !playerIds.length && 'at least one player'].filter(Boolean);
  const teamCovered = !!bound?.club_covered || (!bound && step1 && !!findClubRequest(requests, clubId, form));
  const coveredPlayers = !bound && step1 ? playerIds.map((id) => [pool.find((p) => p.player_id === id), findPlayerRequest(requests, id, form)]).filter(([, r]) => r) : [];
  const duplicate = (teamCovered && form.tracking_type !== 'player_only') || coveredPlayers.length > 0;
  const canSubmit = !!club && !missing.length && !busy && quote.ready && quote.sufficient && !duplicate && win.state === 'open';

  const send = async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const { venue_locked, venue_mode, venue_source_key, venue_region_label, venue_subregion_label, ...clean } = form;
      // Values that came from the selected match are sent exactly as the match holds them.
      const fromMatch = bound ? Object.fromEntries(Object.entries(bound).filter(([k, v]) => k.startsWith('venue_') && v)) : {};
      if (bound?.club_jersey_color) fromMatch.jersey_color = bound.club_jersey_color;
      const numbers = Object.fromEntries(['venue_capacity', 'venue_gps_lat', 'venue_gps_lng'].map((k) => [k, Number(fromMatch[k] ?? form[k]) || null]));
      if (numbers.venue_capacity) numbers.venue_capacity = Math.round(numbers.venue_capacity);
      const payload = {
        ...clean, ...fromMatch, ...numbers, match_id: form.match_id || undefined,
        contact_phone: normalizePhone(form.contact_phone), venue_name: form.venue_name || form.venue_address,
        player_ids: playerIds, heatmap: withPlayers && !!form.heatmap,
      };
      const r = await cmApi.submitClubRequest(clubId, payload);
      if (!(r?.request_id || r?.reference_id || r?.status === 'SUBMITTED')) throw new Error(r?.detail || 'Request failed');
      const reserved = Number(r.tokens_locked ?? quote.cost) || 0;
      toast(`Club stats request ${r.reference_id || ''} submitted for ${ownName}.${reserved > 0 ? ` ${plural(reserved, 'token')} reserved from the club's wallet.` : ''} The club has been notified.`, 'success', 7000);
      setForm((f) => makeClubForm(club, manager, f)); setOppCard(null);
      loadMatches();
      ctx.afterSubmit(true);
    } catch (err) {
      toast(err?.message || 'The request could not be submitted.', 'error', 8000);
      ctx.refresh(); loadMatches();
    } finally { busyRef.current = false; setBusy(false); }
  };

  const onSubmit = (e) => {
    e.preventDefault();
    if (busyRef.current || !club) return;
    if (missing.length) { toast(`Please complete: ${missing.join('; ')}.`, 'error'); return; }
    if (lc(form.home_team) === lc(form.away_team)) { toast('Home and away teams must be different.', 'error'); return; }
    if (win.state !== 'open') { toast(wmsg.text, 'error'); return; }
    if (teamCovered && form.tracking_type !== 'player_only') { toast('Team statistics for this match are already covered. Choose “Selected players only”.', 'error', 6000); return; }
    if (coveredPlayers.length) { toast(`A stats request for this match already exists for ${coveredPlayers.map(([p]) => p?.name).join(', ')}.`, 'error', 6000); return; }
    if (!quote.ready) { toast(quote.error || 'Token cost is still loading. Try again in a moment.', 'error'); return; }
    if (!quote.sufficient) { toast('The club does not have enough tokens for this request.', 'error'); return; }
    confirm({
      title: `Club stats request — ${ownName}`,
      details: form.tracking_type === 'club_only' ? 'Team statistics only.' : form.tracking_type === 'player_only' ? `Statistics for ${plural(playerIds.length, 'selected player')}.` : `Team statistics plus ${plural(playerIds.length, 'selected player')}.`,
      lines: quote.lines.map((l) => [l.label, plural(l.amount, 'token')]),
      cost: quote.cost, totalLabel: 'Reserved from the club wallet',
      footer: <>These tokens are reserved from <strong>{ownName}'s own wallet</strong> — nothing is charged to you. {ownName} is notified and can cancel the request while it is pending.</>,
      onConfirm: () => { confirm(null); send(); },
    });
  };

  const onRole = (role) => {
    const oppName = form.club_role === 'home' ? form.away_team : form.home_team;
    const oppId = form.opposition_club_id || '';
    set({
      club_role: role, match_id: '',
      home_team: role === 'home' ? ownName : oppName, away_team: role === 'home' ? oppName : ownName,
      home_club_id: role === 'home' ? clubId : oppId, away_club_id: role === 'home' ? oppId : clubId,
    });
  };
  const oppKey = form.club_role === 'home' ? 'away_team' : 'home_team';
  const oppIdKey = form.club_role === 'home' ? 'away_club_id' : 'home_club_id';
  const teamField = (key, label) => (key === oppKey
    ? <ClubInput key={key} label={label} value={form[key]} card={oppCard} excludeId={clubId}
        onText={(v) => set({ [key]: v, [oppIdKey]: '', opposition_club_id: '', match_id: '' })}
        onPick={(c) => { setOppCard(c); set({ [key]: c.name, [oppIdKey]: c.id, opposition_club_id: c.id, match_id: '' }); }}
        onClear={() => { setOppCard(null); set({ [key]: '', [oppIdKey]: '', opposition_club_id: '', match_id: '' }); }} />
    : <ReadOnlyField key={key} label={`${label} (the club)`} value={ownName} />);
  const togglePlayer = (id) => set({ player_ids: form.player_ids.includes(id) ? form.player_ids.filter((x) => x !== id) : [...form.player_ids, id] });

  if (!clubs.length) {
    return <section class="card">
        <div class="card-title"><span><i class="fas fa-shield-halved"></i> Request Club Statistics</span></div>
        {ctx.clubsFailed
          ? <EmptyState tone="error" icon="fa-cloud-bolt" title="Clubs could not be loaded" hint="Check your connection and try again." onRetry={ctx.refresh} />
          : <EmptyState icon="fa-shield-halved" title="No club is available for a club request" hint="Send a registered club an agreement under Agreements → Clubs. The club appears here once it accepts." />}
      </section>;
  }

  return <section id="cm-club-request-card" class="card" aria-labelledby="cm-title-club-request">
      <div class="card-title"><span id="cm-title-club-request"><i class="fas fa-shield-halved"></i> Request Club Statistics</span></div>
      <div class="mc-sub">Request team statistics (and player statistics) for every registered club you have an agreement with. The club's category sets the price and the club's own wallet pays.</div>

      <form onSubmit={onSubmit}>
        <Section icon="fa-shield-halved" title="Club & match">
          <div class="mc-grid">
            <Field label="Club" required hint="Registered clubs with an active agreement with you.">
              <Select value={clubId} options={clubs.map((c) => [c.club_id, c.club_name])} placeholder={clubs.length > 1 ? 'Select a club' : undefined} required onChange={setClubId} />
            </Field>
            <div class="mc-span-2">
              <Field label="Select match" hint={!club ? 'Choose a club first.' : matches.status === 'loading' ? 'Loading the club’s registered matches…'
                : matches.status === 'error' ? <>The club’s matches could not be loaded. <button type="button" class="mc-link" onClick={loadMatches}>Retry</button> You can still enter the details below.</>
                : bound ? `Match ID ${bound.match_id} — date, teams, venue and kit come from the registered match and are locked.`
                : matches.rows.length ? 'Choose a registered match to fill the form automatically, or enter the details below.' : 'This club has no upcoming registered match. Enter the details below.'}>
                <Select value={bound ? bound.match_id : ''} disabled={!club} options={[['', 'Enter details manually'], ...matches.rows.map((m) => [m.match_id, matchLabel(m)])]} onChange={chooseMatch} />
              </Field>
            </div>
          </div>
        </Section>

        {club ? <>
        <Section icon="fa-calendar-days" title="Match details">
          <fieldset disabled={!!bound} class="cm-fieldset">
            <div class="mc-grid">
              <Field label="Match date" required><Input type="date" min={todayStr()} value={form.match_date} required onChange={(v) => set({ match_date: v, match_id: '' })} /></Field>
              <Field label="Kick-off time" required><Input type="time" value={form.match_time} required onChange={(v) => set({ match_time: v })} /></Field>
              <Field label="Kick-off timezone" required hint="Set automatically from the venue country."><Select value={form.match_timezone} options={TIMEZONES} onChange={(v) => set({ match_timezone: v })} /></Field>
              <Field label="Match type"><Select value={form.match_type} options={MATCH_TYPES} onChange={(v) => set({ match_type: v })} /></Field>
              <Field label="The club's role"><Select value={form.club_role} options={[['home', 'Home team'], ['away', 'Away team']]} onChange={onRole} /></Field>
              <div></div>
              {teamField('home_team', 'Home team')}
              {teamField('away_team', 'Away team')}
            </div>
          </fieldset>
        </Section>

        <Section icon="fa-location-dot" title="Venue & location">
          <fieldset disabled={!!(bound?.venue_name || bound?.venue_address)} class="cm-fieldset">
            <VenueSection form={form} set={set} countries={countries} hv={hv} usingHome={usingHome} homeDiffers={homeDiffers} />
          </fieldset>
        </Section>

        <Section icon="fa-satellite-dish" title="Coverage">
          <div class="mc-grid">
            {bound?.club_jersey_color
              ? <ReadOnlyField label="Club jersey colour" value={bound.club_jersey_color} />
              : <Field label="Club jersey colour" required><Input value={form.jersey_color} placeholder="e.g. Blue and White" required onChange={(v) => set({ jersey_color: v })} /></Field>}
            <Field label="Contact phone" required hint="Who the data officer should call on matchday.">
              <Input type="tel" value={form.contact_phone} placeholder="080xxxxxxxx" pattern={PHONE_INPUT_PATTERN} required
                onChange={(v) => set({ contact_phone: v })} onBlur={() => set({ contact_phone: normalizePhone(form.contact_phone) })} />
            </Field>
            <Field label="Stats tracking type" required><Select value={form.tracking_type} options={TRACKING_OPTIONS} required onChange={(v) => set({ tracking_type: v })} /></Field>
            <div class="mc-span-3">
              {form.tracking_type === 'club_and_players' ? <div class="note note-green"><i class="fas fa-check-circle"></i> Full match statistics for the team and every selected player.</div> : null}
              {form.tracking_type === 'club_only' ? <div class="note note-amber"><i class="fas fa-info-circle"></i> Team-level statistics only. Player-level statistics will not be captured.</div> : null}
              {form.tracking_type === 'player_only' ? <div class="note note-blue"><i class="fas fa-info-circle"></i> Statistics for the selected players only, requested and paid for by the club.</div> : null}
              {teamCovered && form.tracking_type !== 'player_only' ? <div class="note note-red"><i class="fas fa-ban"></i> Team statistics for this match are already covered by an existing request. Choose “Selected players only”.</div> : null}
            </div>
          </div>

          {withPlayers ? <div class="cm-picker">
            <div class="cm-picker__title"><i class="fas fa-users"></i> Players to track <span class="count-pill">{playerIds.length}</span></div>
            <div class="fhint" style="margin-bottom:.5rem;">{bound ? 'From the match’s submitted lineup (or its matchday squad). Players already requested are not listed.' : 'All players registered with this club. The club pays for every player you select.'}</div>
            {pool.length ? <div class="cm-pick-grid" role="group" aria-label="Players to track">
              {pool.map((p) => {
                const on = form.player_ids.includes(p.player_id);
                return <button type="button" key={p.player_id} class={clsx('cm-pick', on && 'on')} aria-pressed={on} onClick={() => togglePlayer(p.player_id)}>
                    <Avatar name={p.name} src={p.photo_url} size={34} />
                    <span class="cm-pick__text"><strong>{p.name}</strong><small>{[p.position, club?.players.some((c) => c.managed && String(c.player_id) === p.player_id) ? 'You manage' : '', p.squad_role === 'starter' ? 'Starting XI' : p.squad_role === 'substitute' ? 'Substitute' : ''].filter(Boolean).join(' · ') || 'Player'}</small></span>
                    <i class={`fas ${on ? 'fa-circle-check' : 'fa-circle-plus'}`} aria-hidden="true"></i>
                  </button>;
              })}
            </div> : <div class="note note-amber"><i class="fas fa-info-circle"></i> {bound ? (bound.players?.length ? 'Every player selected for this match has already been requested.' : 'The club has not saved a matchday squad or lineup for this match yet. Its players can be chosen once it has.') : 'This club has no registered players yet.'}</div>}
            {coveredPlayers.map(([p, r]) => <div key={p?.player_id} class="note note-red" style="margin-top:.5rem;"><i class="fas fa-ban"></i> A stats request for this match already exists for {p?.name}{refOf(r) ? <> (Ref <strong>{refOf(r)}</strong>)</> : null}. Unselect this player to continue.</div>)}
            <div class="cm-heat-choice">
              <span class="fl">Heatmap</span>
              {[[true, 'Yes, include heatmap'], [false, 'No heatmap']].map(([value, label]) => <button type="button" key={label} aria-pressed={form.heatmap === value} class={`btn btn-sm ${form.heatmap === value ? 'btn-primary' : 'btn-outline'}`} onClick={() => set({ heatmap: value })}>{label}</button>)}
              <span class="fhint">Adds a positional heatmap for each selected player, at the player heatmap token price.</span>
            </div>
          </div> : null}

          <Field label="Additional notes (optional)">
            <Textarea rows="2" value={form.notes} placeholder="Any special instructions for the data officer…" onChange={(v) => set({ notes: v })} />
          </Field>
        </Section>

        <div class={`note note-${wmsg.tone}`}><i class={`fas ${wmsg.icon}`}></i> {wmsg.text}</div>
        {win.state === 'open' ? <div class="countdown-row"><Countdown to={win.closesAt} label="Submit within" doneLabel="Request window closed" title="The request window" detail="After this the request window closes: an officer has to be assigned and answer before kick-off, so tracking can no longer be requested for this match." /></div> : null}
        {win.state === 'early' ? <div class="countdown-row"><Countdown to={win.opensAt} label="You can submit in" doneLabel="Request window open" title="The request window" detail="Stats tracking can only be requested inside the request window before kick-off. The form unlocks by itself when the window opens." /></div> : null}
        {form.match_id ? <div class="note note-blue" style="margin-top:.6rem;"><i class="fas fa-link"></i> This request is linked to match <strong>{form.match_id}</strong> — the same match reference the club and player dashboards use.</div> : null}

        <div class={clsx('mc-rate', quote.ready && !quote.sufficient && 'bad')}>
          <div>
            <div class="mc-rate-title">CLUB RATE · RESERVED FROM {ownName.toUpperCase()}'S WALLET</div>
            <small>{quote.error ? <>Could not load the token cost: {quote.error} <button type="button" class="mc-link" onClick={quote.retry}>Retry</button></>
              : withPlayers && !playerIds.length ? 'Select players to see the token cost.'
              : !quote.ready ? 'Working out the token cost…'
              : quote.lines.length ? quote.lines.map((l) => `${l.label}: ${plural(l.amount, 'token')}`).join(' · ') : 'No tokens are needed for this request.'}</small>
            {quote.ready && quote.notice ? <small style="display:block;margin-top:.2rem;"><i class="fas fa-circle-info"></i> {quote.notice}</small> : null}
          </div>
          <div class="mc-rate-total"><strong>{quote.ready ? plural(quote.cost, 'token') : '— tokens'}</strong>{quote.ready ? <small>Club wallet: {quote.balance}</small> : null}</div>
        </div>
        {quote.ready && !quote.sufficient ? <div class="note note-red"><i class="fas fa-exclamation-circle"></i> {ownName} needs {plural(quote.cost, 'token')} but has {quote.balance} available ({plural(quote.shortfall, 'token')} short). Only the club can top up its wallet.</div> : null}

        <div class="mc-submit-row">
          <button type="submit" class="btn btn-primary mc-submit" disabled={!canSubmit}>{busy ? <><i class="fas fa-spinner fa-spin"></i> Submitting...</> : 'Submit Club Stats Request'}</button>
          {!canSubmit && !busy && missing.length ? <span class="mc-submit-status">Still needed: {missing.join(', ')}.</span> : null}
        </div>
        {busy ? <div class="fhint" role="status" style="margin-top:.5rem;"><i class="fas fa-lock"></i> Sending the request securely… please do not close this page.</div> : null}
        </> : (clubs.length > 1 ? <div class="note note-blue"><i class="fas fa-hand-pointer"></i> Select the club this request is for.</div> : <EnejiLoader variant="inline" label="Loading club…" />)}
      </form>
    </section>;
}
