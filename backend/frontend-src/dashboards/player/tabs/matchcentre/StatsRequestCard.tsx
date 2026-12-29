// @ts-nocheck — ported from the original EnejiStats dashboard; logic preserved line for line.
/** Match Centre — "Request match statistics" form: fixture, venue, contact, live token quote and submission. */
import { useState, useEffect, useRef } from 'preact/hooks';
import CataloguePicker from '../../components/CataloguePicker';
import { apiCall, jsonBody } from '../../api';
import {
  PHONE_RE, PHONE_INPUT_PATTERN, MATCH_TYPES, POSITIONS, SQUAD_ROLES, TIMEZONES, lc, clsx, titleCase, plural, todayStr, normalizePhone, playerClubName, playerClubId, playerLevelOf, windowState, windowMessage, refOf, findLiveRequest, makeForm, cardsFromPatch, buildPayload,
  venuePatchFromRow, VENUE_BLANK,
} from './logic';
import {
  useForm, usePlayerQuotes, useHomeVenue,
} from './hooks';
import {
  Field, Input, Textarea, ReadOnlyField, Select, Section, ClubInput, VenueSection,
} from './ui';
import Countdown from '../../components/Countdown';

/* ═══════════════════════════════════════════════════════════
   REQUEST MATCH STATISTICS
═══════════════════════════════════════════════════════════ */
export function StatsRequestCard({ ctx }) {
  const { player, countries, availableTokens, toast, confirm, now } = ctx;
  const ownName = playerClubName(player), ownId = playerClubId(player), hasClub = !!ownName;
  const [form, set, setForm] = useForm(() => makeForm(player));
  const [cards, setCards] = useState({ home: null, away: null });
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  /* The player's own registered club always sits on the side they play for. */
  useEffect(() => {
    if (!ownName) return;
    const key = form.player_represents === 'home' ? 'home_team' : 'away_team';
    const idKey = form.player_represents === 'home' ? 'home_club_id' : 'away_club_id';
    if (form[key] !== ownName || String(form[idKey] || '') !== ownId) set({ [key]: ownName, [idKey]: ownId });
  }, [ownName, ownId, form.player_represents]);

  /* A fixture, squad selection or saved dashboard prefill loads straight into this form. */
  const lastPrefill = useRef(0);
  useEffect(() => {
    const pf = ctx.prefill;
    if (!pf || pf.nonce === lastPrefill.current) return;
    lastPrefill.current = pf.nonce;
    setForm({ ...makeForm(player), ...pf.patch });
    setCards(cardsFromPatch(pf.patch, hasClub));
  }, [ctx.prefill]);

  /* Token pricing & request window */
  const heatmap = form.tracking_type === 'player_stats_heatmap';
  const quotes = usePlayerQuotes(playerLevelOf(player));
  const cost = heatmap ? quotes.heat : quotes.base;
  const heatAddOn = quotes.ready ? Math.max(0, quotes.heat - quotes.base) : 0;
  const insufficient = quotes.ready && cost > 0 && availableTokens < cost;
  const win = windowState(form.match_date, form.match_time, form.match_timezone, now);
  const wmsg = windowMessage(win, now);
  const phoneOk = PHONE_RE.test(normalizePhone(form.contact_phone));
  const jerseyOk = form.jersey_number === '' || (/^\d{1,2}$/.test(String(form.jersey_number).trim()) && Number(form.jersey_number) >= 1);

  /* Home-team venue: the home side's registered ground fills the venue by default. */
  const hv = useHomeVenue({ name: form.home_team, id: form.home_club_id });
  useEffect(() => {
    if (form.venue_mode === 'custom') return;
    if (hv.status === 'found' && hv.venue) {
      if (form.venue_source_key !== hv.key) set({ ...venuePatchFromRow(hv.venue, countries), venue_mode: 'auto', venue_source_key: hv.key });
    } else if (['none', 'idle'].includes(hv.status) && form.venue_source_key) {
      set({ ...VENUE_BLANK, venue_mode: 'auto', venue_source_key: '' });
    }
  }, [hv.status, hv.key, form.venue_mode, form.venue_source_key, countries]);
  const usingHome = form.venue_mode !== 'custom' && !!form.venue_source_key;
  const homeDiffers = hv.status === 'found' && !!hv.venue && form.venue_mode === 'custom' && lc(form.venue_name || form.venue_address) !== lc(hv.venue.name);

  const complete = {
    'match details': !!(form.match_date && form.match_time && form.home_team && form.away_team && form.match_type),
    'venue & location': !!(form.venue_country && (form.venue_region || form.venue_state || form.venue_province || form.venue_county) && form.venue_address),
    'a valid contact phone': phoneOk,
    'a jersey number between 1 and 99': jerseyOk,
  };
  const missing = Object.keys(complete).filter((k) => !complete[k]);
  const canSubmit = !missing.length && quotes.ready && !busy && !insufficient && win.state === 'open';

  const send = async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const payload = buildPayload(form);
      const r = await apiCall(`/player/${encodeURIComponent(ctx.uid)}/stats/requests`, jsonBody('POST', payload));
      const ref = r?.reference_id || r?.request_id || r?.ref;
      if (!ref) throw new Error(r?.detail?.message || r?.detail || r?.message || 'Request failed');
      toast(`Stats request submitted!${cost > 0 ? ` ${r.token_cost ?? cost} token(s) deducted from your wallet.` : ''}`, 'success');
      ctx.addStatsRequest({ ...payload, reference_id: ref, token_cost: r.token_cost ?? cost, status: r.status || 'Pending', submitted_at: r.submitted_at || new Date().toISOString() });
      ctx.refresh(['tokens', 'requests', 'fixtures', 'selections']);
      setForm(makeForm(player)); setCards({ home: null, away: null });
      ctx.scrollToCard('mc-card-upcoming');
    } catch (err) {
      toast(err?.message || 'Request failed', 'error');
    } finally { busyRef.current = false; setBusy(false); }
  };

  const onSubmit = (e) => {
    e.preventDefault();
    if (busyRef.current) return;
    if (win.state !== 'open') { toast(wmsg.text, 'error'); return; }
    if (lc(form.home_team) === lc(form.away_team)) { toast('Home and away teams must be different.', 'error'); return; }
    if (!phoneOk) { toast('Enter a valid contact phone number, e.g. 080xxxxxxxx or 2348xxxxxxxxx.', 'error'); return; }
    if (!jerseyOk) { toast('Jersey number must be a whole number between 1 and 99.', 'error'); return; }
    const existing = findLiveRequest(ctx.statsRequests, form);
    if (existing) { toast(`A stats request for this match already exists${refOf(existing) ? ` (Ref ${refOf(existing)}, ${existing.status || 'Pending'})` : ''}.`, 'error'); return; }
    if (!quotes.ready) { toast(quotes.error || 'Token cost is still loading. Try again in a moment.', 'error'); return; }
    if (insufficient) { toast('Insufficient tokens', 'error'); return; }
    if (cost > 0) {
      confirm({ title: 'Match statistics request', cost, available: availableTokens, details: heatmap ? 'Player stats coverage plus heatmap tracking.' : 'Player stats coverage.', onConfirm: () => { confirm(null); send(); } });
      return;
    }
    send();
  };

  /* Switching sides swaps which team field holds the player's own club. */
  const onRole = (role) => {
    if (!hasClub) { set({ player_represents: role, match_id: '' }); return; }
    const mine = form.player_represents;
    const oppName = mine === 'home' ? form.away_team : form.home_team;
    const oppId = form.opposition_club_id || '';
    const oppCard = mine === 'home' ? cards.away : cards.home;
    setCards(role === 'home' ? { home: null, away: oppCard } : { home: oppCard, away: null });
    set({
      player_represents: role, match_id: '',
      home_team: role === 'home' ? ownName : oppName, away_team: role === 'home' ? oppName : ownName,
      home_club_id: role === 'home' ? ownId : oppId, away_club_id: role === 'home' ? oppId : ownId,
    });
  };
  const clubField = (side, label) => {
    const key = `${side}_team`, idKey = `${side}_club_id`;
    const exclude = hasClub ? ownId : form[`${side === 'home' ? 'away' : 'home'}_club_id`];
    const oppPatch = (id) => (hasClub ? { opposition_club_id: id } : {});
    return <ClubInput key={key} label={label} value={form[key]} card={cards[side]} excludeId={exclude}
      onText={(v) => set({ [key]: v, [idKey]: '', ...oppPatch(''), match_id: '' })}
      onPick={(c) => { setCards((x) => ({ ...x, [side]: c })); set({ [key]: c.name, [idKey]: c.id, ...oppPatch(c.id), match_id: '' }); }}
      onClear={() => { setCards((x) => ({ ...x, [side]: null })); set({ [key]: '', [idKey]: '', ...oppPatch(''), match_id: '' }); }} />;
  };
  /* With a registered club: own club (locked) + one opposition field. Without one: both teams come from the directory. */
  const teamCells = hasClub
    ? [<ReadOnlyField key="own" label="Registered club (your team)" value={ownName} />, clubField(form.player_represents === 'home' ? 'away' : 'home', 'Opposition club')]
    : [clubField('home', 'Home team'), clubField('away', 'Away team')];

  return <section id="mc-request-card" class="card" aria-labelledby="mc-title-request">
      <div class="card-title"><span id="mc-title-request"><i class="fas fa-chart-line"></i> Request Match Statistics</span></div>
      <div class="mc-sub">Submit a match for player performance tracking. Your account category determines the token price shown below.</div>

      <form onSubmit={onSubmit}>
        <Section icon="fa-calendar-days" title="Match details">
          <div class="mc-grid">
            <Field label="Match date" required><Input type="date" min={todayStr()} value={form.match_date} required onChange={(v) => set({ match_date: v, match_id: '' })} /></Field>
            <Field label="Kick-off time" required><Input type="time" value={form.match_time} required onChange={(v) => set({ match_time: v })} /></Field>
            <Field label="Kick-off timezone" required hint="Set automatically from the venue country."><Select value={form.match_timezone} options={TIMEZONES} onChange={(v) => set({ match_timezone: v })} /></Field>
            <Field label="Match type" required><Select value={form.match_type} options={MATCH_TYPES} onChange={(v) => set({ match_type: v })} /></Field>
            <div class="mc-span-2"><CataloguePicker kind="competition" id="mc-competition" label="Competition / league (optional)" value={form.competition || ''} hint="Choose from the registered competitions. Leave empty for a match outside a competition." onPick={(name, entry) => set({ competition: name, competition_id: entry?.canonical_id || '' })} /></div>
          </div>
        </Section>

        <Section icon="fa-shirt" title="Teams & your role">
          <div class="mc-grid">
            <Field label="My team plays" required><Select value={form.player_represents} options={[['home', 'At home'], ['away', 'Away']]} onChange={onRole} /></Field>
            {teamCells[0]}
            {teamCells[1]}
            <Field label="Jersey number"><Input type="number" min="1" max="99" value={form.jersey_number} placeholder="e.g. 10" onChange={(v) => set({ jersey_number: v })} /></Field>
            <Field label="Position in this match" hint="Where you are playing in this match. Your club's matchday lineup replaces it once submitted."><Select value={form.player_position} options={POSITIONS} placeholder="Select position" onChange={(v) => set({ player_position: v })} /></Field>
            <Field label="Squad role"><Select value={form.squad_role} options={SQUAD_ROLES} placeholder="Select role" onChange={(v) => set({ squad_role: v })} /></Field>
          </div>
        </Section>

        <Section icon="fa-location-dot" title="Venue & location">
          <VenueSection form={form} set={set} countries={countries} hv={hv} usingHome={usingHome} homeDiffers={homeDiffers} />
        </Section>

        <Section icon="fa-satellite-dish" title="Contact & tracking">
          <div class="mc-grid">
            <Field label="Contact phone" required>
              <Input type="tel" value={form.contact_phone} placeholder="080xxxxxxxx" pattern={PHONE_INPUT_PATTERN} required
                onChange={(v) => set({ contact_phone: v })} onBlur={() => set({ contact_phone: normalizePhone(form.contact_phone) })} />
            </Field>
            <div class="mc-span-2">
              <label class="mc-heat">
                <input type="checkbox" checked={heatmap} onChange={(e) => set({ tracking_type: e.target.checked ? 'player_stats_heatmap' : 'player_stats' })} />
                <span>Include player heatmap{heatAddOn > 0 ? <small>(+{plural(heatAddOn, 'token')})</small> : null}</span>
              </label>
              {heatmap ? <div class="fhint" style="margin-left:1.55rem;">Full individual statistics plus a heatmap of your positional movement through the match.</div> : null}
            </div>
            <div class="mc-span-3">
              <Field label="Additional notes (optional)"><Textarea rows="2" value={form.notes} placeholder="Anything the scout should know — kit colours, position changes, etc." onChange={(v) => set({ notes: v })} /></Field>
            </div>
          </div>
        </Section>

        <div class={`note note-${wmsg.tone}`}><i class={`fas ${wmsg.icon}`}></i> {wmsg.text}</div>
        {win.state === 'open' ? <div class="countdown-row"><Countdown to={win.closesAt} label="Submit within" doneLabel="Request window closed" title="The request window" detail="After this the request window closes: an officer has to be assigned and answer before kick-off, so tracking can no longer be requested for this match." /></div> : null}
        {win.state === 'early' ? <div class="countdown-row"><Countdown to={win.opensAt} label="You can submit in" doneLabel="Request window open" title="The request window" detail="Stats tracking can only be requested inside the request window before kick-off. The form unlocks by itself when the window opens." /></div> : null}
        {form.match_id ? <div class="note note-blue" style="margin-top:.6rem;"><i class="fas fa-link"></i> This request is linked to fixture <strong>{form.match_id}</strong>. Changing the date, side or opposition unlinks it.</div> : null}

        <div class={clsx('mc-rate', insufficient && 'bad')}>
          <div>
            <div class="mc-rate-title">{titleCase(playerLevelOf(player)).toUpperCase()} PLAYER RATE</div>
            <small>{quotes.error ? <>Could not load pricing: {quotes.error} <button type="button" class="mc-link" onClick={quotes.retry}>Retry</button></>
              : !quotes.ready ? 'Loading category pricing…'
              : `Player stats tracking: ${plural(quotes.base, 'token')}${heatmap ? ` · Heatmap add-on: ${plural(heatAddOn, 'token')}` : ''}`}</small>
          </div>
          <div class="mc-rate-total"><strong>{quotes.ready ? plural(cost, 'token') : '— tokens'}</strong><small>Available: {availableTokens}</small></div>
        </div>
        {insufficient ? <div class="note note-red"><i class="fas fa-exclamation-circle"></i> Insufficient tokens. You need {cost} tokens but have {availableTokens} available. <button type="button" class="btn btn-primary btn-sm" style="margin-left:.4rem;" onClick={ctx.topUp}><i class="fas fa-plus"></i> Top up tokens</button></div> : null}

        <div class="mc-submit-row">
          <button type="submit" class="btn btn-primary mc-submit" disabled={!canSubmit}>{busy ? <><i class="fas fa-spinner fa-spin"></i> Submitting...</> : 'Submit Stats Request'}</button>
          {!canSubmit && !busy && missing.length ? <span class="mc-submit-status">Still needed: {missing.join(', ')}.</span> : null}
        </div>
        {busy ? <div class="fhint" role="status" style="margin-top:.5rem;"><i class="fas fa-lock"></i> Sending your request securely… please do not close this page.</div> : null}
      </form>
    </section>;
}
