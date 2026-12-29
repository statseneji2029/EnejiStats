// @ts-nocheck — built on the Match Centre form modules shared in spirit with the player dashboard (logic.ts, hooks.ts, ui.tsx).
/**
 * Match Centre — "Request match statistics for my players".
 *
 * The fixture, venue, contact and request-window behaviour is the player dashboard's
 * own form: the player's registered club is locked on their side, the opposition
 * comes from the club directory, the home ground fills the venue, a registered venue
 * locks its location fields and the timezone follows the venue country.
 * One fixture can be submitted for several players of the same club; jersey number,
 * position, squad role and heatmap are set per player and each player's own wallet pays.
 * The server creates every request through the player stats-request channel.
 */
import { useState, useEffect, useMemo, useRef } from 'preact/hooks';
import CataloguePicker from '../../components/CataloguePicker';
import { cmApi } from '../../api';
import Avatar from '../../components/Avatar';
import EmptyState from '../../components/EmptyState';
import {
  PHONE_RE, PHONE_INPUT_PATTERN, MATCH_TYPES, POSITIONS, SQUAD_ROLES, TIMEZONES, lc, clsx, titleCase, plural, todayStr, normalizePhone,
  playerClubName, playerClubId, playerLevelOf, clubKeyOf, windowState, windowMessage, refOf, findPlayerRequest, makeForm, makePlayerOptions,
  prefillPatch, cardsFromPatch, buildPayload, venuePatchFromRow, VENUE_BLANK,
} from './logic';
import { useForm, useLevelQuotes, useHomeVenue } from './hooks';
import { Field, Input, Textarea, ReadOnlyField, Select, Section, ClubInput, VenueSection } from './ui';
import Countdown from '../../components/Countdown';

const PICKER_SEARCH_FROM = 9;

export function PlayerRequestCard({ ctx }) {
  const { players, manager, countries, requests, toast, confirm, now, intent } = ctx;
  const byId = useMemo(() => new Map(players.map((p) => [String(p.player_id), p])), [players]);
  const [selected, setSelected] = useState([]);
  const [options, setOptions] = useState({});
  const [search, setSearch] = useState('');
  const [form, set, setForm] = useForm(() => makeForm(null, manager));
  const [cards, setCards] = useState({ home: null, away: null });
  const [problems, setProblems] = useState([]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const chosen = selected.map((id) => byId.get(id)).filter(Boolean);
  const anchor = chosen[0] || null;
  const anchorClub = anchor ? clubKeyOf(anchor) : '';
  const ownName = playerClubName(anchor), ownId = playerClubId(anchor), hasClub = !!ownName;

  /* A different club on the "own" side starts the fixture again for that club. */
  const lastClub = useRef('');
  useEffect(() => {
    if (lastClub.current === anchorClub) return;
    lastClub.current = anchorClub;
    setForm((f) => ({
      ...makeForm(anchor, manager), match_date: f.match_date, match_time: f.match_time, match_timezone: f.match_timezone,
      match_type: f.match_type, competition: f.competition, notes: f.notes,
      contact_phone: f.contact_phone || normalizePhone(manager?.phone || anchor?.phone),
    }));
    setCards({ home: null, away: null });
  }, [anchorClub]);

  /* The players' own registered club always sits on the side they play for. */
  useEffect(() => {
    if (!ownName) return;
    const key = form.player_represents === 'home' ? 'home_team' : 'away_team';
    const idKey = form.player_represents === 'home' ? 'home_club_id' : 'away_club_id';
    if (form[key] !== ownName || String(form[idKey] || '') !== ownId) set({ [key]: ownName, [idKey]: ownId });
  }, [ownName, ownId, form.player_represents]);

  /* A linked match, a portfolio selection or a "request again" loads straight into this form. */
  const lastIntent = useRef(0);
  useEffect(() => {
    if (!intent || intent.nonce === lastIntent.current || !players.length) return;
    lastIntent.current = intent.nonce;
    const wanted = intent.playerIds.map(String).filter((id) => byId.has(id));
    if (!wanted.length) { toast('Those players are no longer in your portfolio.', 'warning'); return; }
    const first = byId.get(wanted[0]);
    const ids = wanted.filter((id) => clubKeyOf(byId.get(id)) === clubKeyOf(first));
    const presets = Object.fromEntries((intent.match?.players || []).map((p) => [String(p.player_id), p]));
    lastClub.current = clubKeyOf(first);
    setSelected(ids);
    setOptions(Object.fromEntries(ids.map((id) => [id, makePlayerOptions(byId.get(id), presets[id])])));
    if (intent.match) {
      const patch = prefillPatch(intent.match, first, manager);
      setForm({ ...makeForm(first, manager), ...patch });
      setCards(cardsFromPatch(patch, !!playerClubName(first)));
    } else {
      setForm(makeForm(first, manager));
      setCards({ home: null, away: null });
    }
    setProblems([]);
    if (ids.length < wanted.length) toast('Only players of the same club can share one request. The others were left out — request them separately.', 'warning', 7000);
    else if (intent.message) toast(intent.message, 'success');
    ctx.scrollToCard('cm-request-card');
  }, [intent, players.length]);

  /* Players removed from the portfolio leave the selection. */
  useEffect(() => { if (selected.some((id) => !byId.has(id))) setSelected((ids) => ids.filter((id) => byId.has(id))); }, [byId]);

  const toggle = (player) => {
    const id = String(player.player_id);
    setProblems([]);
    if (selected.includes(id)) { setSelected((ids) => ids.filter((x) => x !== id)); return; }
    if (anchor && clubKeyOf(player) !== anchorClub) { toast(`${player.name} plays for a different club. One request covers players of the same club — submit theirs separately.`, 'error', 6000); return; }
    setOptions((o) => ({ ...o, [id]: o[id] || makePlayerOptions(player) }));
    setSelected((ids) => [...ids, id]);
  };
  const setOption = (id, patch) => setOptions((o) => ({ ...o, [id]: { ...(o[id] || {}), ...patch } }));

  /* Token pricing (central pricing module) & request window */
  const quotes = useLevelQuotes(chosen.map(playerLevelOf));
  const fixtureKnown = !!(form.match_date && form.home_team && form.away_team);
  const rows = chosen.map((p) => {
    const id = String(p.player_id);
    const o = options[id] || makePlayerOptions(p);
    const price = quotes.prices[playerLevelOf(p)];
    const cost = price ? (o.heatmap ? price.heat : price.base) : 0;
    const jersey = String(o.jersey_number ?? '').trim();
    return {
      id, player: p, options: o, cost, heatAddOn: price ? Math.max(0, price.heat - price.base) : 0,
      available: Number(p.token_available) || 0,
      short: quotes.ready && cost > (Number(p.token_available) || 0),
      jerseyOk: jersey === '' || (/^\d{1,2}$/.test(jersey) && Number(jersey) >= 1),
      existing: fixtureKnown ? findPlayerRequest(requests, id, form) : null,
      problem: problems.find((f) => String(f.player_id) === id) || null,
    };
  });
  const total = rows.reduce((n, r) => n + r.cost, 0);
  const win = windowState(form.match_date, form.match_time, form.match_timezone, now);
  const wmsg = windowMessage(win, now, 'Player');
  const phoneOk = PHONE_RE.test(normalizePhone(form.contact_phone));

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
    'at least one player': rows.length > 0,
    'match details': !!(form.match_date && form.match_time && form.home_team && form.away_team && form.match_type),
    'venue & location': !!(form.venue_country && (form.venue_region || form.venue_state || form.venue_province || form.venue_county) && form.venue_address),
    'a valid contact phone': phoneOk,
    'jersey numbers between 1 and 99': rows.every((r) => r.jerseyOk),
  };
  const missing = Object.keys(complete).filter((k) => !complete[k]);
  const blocked = rows.filter((r) => r.existing);
  const short = rows.filter((r) => r.short);
  const canSubmit = !missing.length && quotes.ready && !busy && !blocked.length && !short.length && win.state === 'open';

  const send = async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const r = await cmApi.submitPlayerRequests(buildPayload(form, rows.map((row) => ({ player_id: row.id, options: row.options }))));
      const failed = Array.isArray(r?.failed) ? r.failed : [];
      toast(r?.message || 'Stats request submitted.', failed.length ? 'warning' : 'success', 7000);
      if (failed.length) {
        // The players that were not submitted stay in the form with the reason.
        setProblems(failed);
        setSelected((ids) => ids.filter((id) => failed.some((f) => String(f.player_id) === id)));
      } else {
        setProblems([]); setSelected([]); setOptions({}); lastClub.current = '';
        setForm(makeForm(null, manager)); setCards({ home: null, away: null });
      }
      ctx.afterSubmit(!failed.length);
    } catch (err) {
      setProblems(Array.isArray(err?.detail?.failed) ? err.detail.failed : []);
      toast(err?.message || 'The request could not be submitted.', 'error', 8000);
      ctx.refresh();   // a refusal usually means something changed on the server
    } finally { busyRef.current = false; setBusy(false); }
  };

  const onSubmit = (e) => {
    e.preventDefault();
    if (busyRef.current) return;
    if (!rows.length) { toast('Select at least one player.', 'error'); return; }
    if (win.state !== 'open') { toast(wmsg.text, 'error'); return; }
    if (lc(form.home_team) === lc(form.away_team)) { toast('Home and away teams must be different.', 'error'); return; }
    if (!phoneOk) { toast('Enter a valid contact phone number, e.g. 080xxxxxxxx or 2348xxxxxxxxx.', 'error'); return; }
    if (!rows.every((r) => r.jerseyOk)) { toast('Jersey numbers must be whole numbers between 1 and 99.', 'error'); return; }
    if (blocked.length) { toast(`A stats request for this match already exists for ${blocked.map((r) => r.player.name).join(', ')}. Remove ${blocked.length === 1 ? 'that player' : 'those players'} to continue.`, 'error', 7000); return; }
    if (!quotes.ready) { toast(quotes.error || 'Token cost is still loading. Try again in a moment.', 'error'); return; }
    if (short.length) { toast(`Insufficient tokens for ${short.map((r) => r.player.name).join(', ')}.`, 'error'); return; }
    confirm({
      title: `Match statistics request — ${form.home_team} vs ${form.away_team}`,
      lines: rows.map((r) => [`${r.player.name} · ${r.options.heatmap ? 'stats + heatmap' : 'stats'}`, plural(r.cost, 'token')]),
      cost: total, totalLabel: `Total across ${plural(rows.length, 'player')}`,
      footer: <>Each amount is deducted from <strong>that player's own wallet</strong>. Nothing is charged to you, and every player is notified.</>,
      onConfirm: () => { confirm(null); send(); },
    });
  };

  /* Switching sides swaps which team field holds the players' own club. */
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
    ? [<ReadOnlyField key="own" label="Registered club (your players' team)" value={ownName} />, clubField(form.player_represents === 'home' ? 'away' : 'home', 'Opposition club')]
    : [clubField('home', 'Home team'), clubField('away', 'Away team')];

  const q = lc(search);
  const pickable = players.filter((p) => !q || [p.name, p.club, p.position, p.player_id].some((x) => lc(x).includes(q)));

  if (!players.length) {
    return <section id="cm-request-card" class="card">
        <div class="card-title"><span><i class="fas fa-chart-line"></i> Request Match Statistics</span></div>
        <EmptyState icon="fa-users-slash" title="You have no managed players yet" hint="A player joins your portfolio when they accept your content management agreement.">
          <button type="button" class="btn btn-primary btn-sm" style="margin-top:.6rem;" onClick={ctx.findPlayers}><i class="fas fa-compass"></i> Find players</button>
        </EmptyState>
      </section>;
  }

  return <section id="cm-request-card" class="card" aria-labelledby="cm-title-request">
      <div class="card-title"><span id="cm-title-request"><i class="fas fa-chart-line"></i> Request Match Statistics for My Players</span>{rows.length ? <span class="count-pill">{plural(rows.length, 'player')}</span> : null}</div>
      <div class="mc-sub">Submit one match for one or more players of the same club. Each player's own category sets their token price, and each player's own wallet pays.</div>

      <form onSubmit={onSubmit}>
        <Section icon="fa-users" title="Players">
          {players.length >= PICKER_SEARCH_FROM ? <input class="mc-search cm-pick-search" type="search" aria-label="Search your players" placeholder="Search your players by name, club or position…" value={search} onInput={(e) => setSearch(e.target.value)} /> : null}
          <div class="cm-pick-grid" role="group" aria-label="Choose players">
            {pickable.map((p) => {
              const id = String(p.player_id);
              const on = selected.includes(id);
              const other = !!anchor && !on && clubKeyOf(p) !== anchorClub;
              return <button type="button" key={id} class={clsx('cm-pick', on && 'on', other && 'off')} aria-pressed={on} onClick={() => toggle(p)}
                  title={other ? `Plays for a different club than ${anchor.name}` : undefined}>
                  <Avatar name={p.name} src={p.photo_url} size={36} />
                  <span class="cm-pick__text"><strong>{p.name}</strong><small>{playerClubName(p) || 'No registered club'} · {plural(Number(p.token_available) || 0, 'token')}</small></span>
                  <i class={`fas ${on ? 'fa-circle-check' : other ? 'fa-ban' : 'fa-circle-plus'}`} aria-hidden="true"></i>
                </button>;
            })}
            {!pickable.length ? <div class="fhint">No player matches “{search}”.</div> : null}
          </div>

          {rows.length ? <div class="cm-prows">
            {rows.map((r) => <div key={r.id} class={clsx('cm-prow', (r.existing || r.short || r.problem) && 'bad')}>
                <div class="cm-prow__who">
                  <Avatar name={r.player.name} src={r.player.photo_url} size={40} />
                  <div><strong>{r.player.name}</strong>
                    <small><i class="fas fa-lock" aria-hidden="true"></i> {titleCase(playerLevelOf(r.player))} rate · Wallet: {plural(r.available, 'token')} available</small></div>
                </div>
                <Field label="Jersey number"><Input type="number" min="1" max="99" value={r.options.jersey_number} placeholder="e.g. 10" aria-label={`Jersey number for ${r.player.name}`} onChange={(v) => setOption(r.id, { jersey_number: v })} /></Field>
                <Field label="Position in this match" hint="The club's matchday lineup replaces it once submitted."><Select value={r.options.player_position} options={POSITIONS} placeholder="Select position" aria-label={`Position in this match for ${r.player.name}`} onChange={(v) => setOption(r.id, { player_position: v })} /></Field>
                <Field label="Squad role"><Select value={r.options.squad_role} options={SQUAD_ROLES} placeholder="Select role" aria-label={`Squad role for ${r.player.name}`} onChange={(v) => setOption(r.id, { squad_role: v })} /></Field>
                <label class="mc-heat cm-prow__heat">
                  <input type="checkbox" checked={!!r.options.heatmap} onChange={(e) => setOption(r.id, { heatmap: e.target.checked })} />
                  <span>Heatmap{r.heatAddOn > 0 ? <small>(+{plural(r.heatAddOn, 'token')})</small> : null}</span>
                </label>
                <div class="cm-prow__cost"><strong>{quotes.ready ? plural(r.cost, 'token') : '—'}</strong><small>from their wallet</small></div>
                <button type="button" class="cm-prow__remove" aria-label={`Remove ${r.player.name}`} title="Remove from this request" onClick={() => toggle(r.player)}><i class="fas fa-xmark" aria-hidden="true"></i></button>
                {r.existing ? <div class="note note-red cm-prow__note"><i class="fas fa-ban"></i> A stats request for this match already exists for {r.player.name}{refOf(r.existing) ? <> (Ref <strong>{refOf(r.existing)}</strong>, {r.existing.status || 'Pending'})</> : null}. Remove this player to continue.</div> : null}
                {!r.existing && r.short ? <div class="note note-red cm-prow__note"><i class="fas fa-exclamation-circle"></i> {r.player.name} needs {plural(r.cost, 'token')} but has {r.available} available. Only the player can top up their wallet.</div> : null}
                {!r.existing && r.problem ? <div class="note note-red cm-prow__note"><i class="fas fa-circle-exclamation"></i> {r.problem.message}</div> : null}
              </div>)}
          </div> : <div class="note note-blue" style="margin-top:.75rem;"><i class="fas fa-hand-pointer"></i> Choose the players this match is for. Their club, jersey numbers and contact details fill in automatically.</div>}
        </Section>

        <Section icon="fa-calendar-days" title="Match details">
          <div class="mc-grid">
            <Field label="Match date" required><Input type="date" min={todayStr()} value={form.match_date} required onChange={(v) => set({ match_date: v, match_id: '' })} /></Field>
            <Field label="Kick-off time" required><Input type="time" value={form.match_time} required onChange={(v) => set({ match_time: v })} /></Field>
            <Field label="Kick-off timezone" required hint="Set automatically from the venue country."><Select value={form.match_timezone} options={TIMEZONES} onChange={(v) => set({ match_timezone: v })} /></Field>
            <Field label="Match type" required><Select value={form.match_type} options={MATCH_TYPES} onChange={(v) => set({ match_type: v })} /></Field>
            <div class="mc-span-2"><CataloguePicker kind="competition" id="mc-competition" label="Competition / league (optional)" value={form.competition || ''} hint="Choose from the registered competitions. Leave empty for a match outside a competition." onPick={(name, entry) => set({ competition: name, competition_id: entry?.canonical_id || '' })} /></div>
          </div>
        </Section>

        <Section icon="fa-shirt" title="Teams & side">
          <div class="mc-grid">
            <Field label="Their team plays" required><Select value={form.player_represents} options={[['home', 'At home'], ['away', 'Away']]} onChange={onRole} /></Field>
            {teamCells[0]}
            {teamCells[1]}
          </div>
        </Section>

        <Section icon="fa-location-dot" title="Venue & location">
          <VenueSection form={form} set={set} countries={countries} hv={hv} usingHome={usingHome} homeDiffers={homeDiffers} />
        </Section>

        <Section icon="fa-satellite-dish" title="Contact & notes">
          <div class="mc-grid">
            <Field label="Contact phone" required hint="Who the data officer should call on matchday.">
              <Input type="tel" value={form.contact_phone} placeholder="080xxxxxxxx" pattern={PHONE_INPUT_PATTERN} required
                onChange={(v) => set({ contact_phone: v })} onBlur={() => set({ contact_phone: normalizePhone(form.contact_phone) })} />
            </Field>
            <div class="mc-span-2">
              <Field label="Additional notes (optional)"><Textarea rows="2" value={form.notes} placeholder="Anything the data officer should know — kit colours, position changes, etc." onChange={(v) => set({ notes: v })} /></Field>
            </div>
          </div>
        </Section>

        <div class={`note note-${wmsg.tone}`}><i class={`fas ${wmsg.icon}`}></i> {wmsg.text}</div>
        {win.state === 'open' ? <div class="countdown-row"><Countdown to={win.closesAt} label="Submit within" doneLabel="Request window closed" title="The request window" detail="After this the request window closes: an officer has to be assigned and answer before kick-off, so tracking can no longer be requested for this match." /></div> : null}
        {win.state === 'early' ? <div class="countdown-row"><Countdown to={win.opensAt} label="You can submit in" doneLabel="Request window open" title="The request window" detail="Stats tracking can only be requested inside the request window before kick-off. The form unlocks by itself when the window opens." /></div> : null}
        {form.match_id ? <div class="note note-blue" style="margin-top:.6rem;"><i class="fas fa-link"></i> This request is linked to match <strong>{form.match_id}</strong> — the same match reference the player and club dashboards use. Changing the date, side or opposition unlinks it.</div> : null}

        <div class={clsx('mc-rate', short.length && 'bad')}>
          <div>
            <div class="mc-rate-title">PLAYER RATES · PAID FROM EACH PLAYER'S WALLET</div>
            <small>{quotes.error ? <>Could not load pricing: {quotes.error} <button type="button" class="mc-link" onClick={quotes.retry}>Retry</button></>
              : !rows.length ? 'Select players to see the token cost.'
              : !quotes.ready ? 'Loading category pricing…'
              : rows.map((r) => `${r.player.name}: ${plural(r.cost, 'token')}`).join(' · ')}</small>
          </div>
          <div class="mc-rate-total"><strong>{quotes.ready && rows.length ? plural(total, 'token') : '— tokens'}</strong><small>{plural(rows.length, 'player')}</small></div>
        </div>

        <div class="mc-submit-row">
          <button type="submit" class="btn btn-primary mc-submit" disabled={!canSubmit}>{busy ? <><i class="fas fa-spinner fa-spin"></i> Submitting...</> : `Submit Stats Request${rows.length > 1 ? 's' : ''}`}</button>
          {!canSubmit && !busy && missing.length ? <span class="mc-submit-status">Still needed: {missing.join(', ')}.</span> : null}
        </div>
        {busy ? <div class="fhint" role="status" style="margin-top:.5rem;"><i class="fas fa-lock"></i> Sending your request securely… please do not close this page.</div> : null}
      </form>
    </section>;
}
