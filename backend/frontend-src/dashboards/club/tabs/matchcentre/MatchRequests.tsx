// @ts-nocheck — ported from the original EnejiStats club Match Centre; logic preserved line for line.
/** Match Requests — find clubs, send a request, negotiate terms (accept / counter / decline / withdraw) and open the created match. */
import { useLevelNames } from '../../components/CataloguePicker';
import { useState, useEffect, useMemo, useRef } from 'preact/hooks';
import { apiCall } from '../../api';
import {
  CLUBS_PER_PAGE, CLUB_CATEGORIES, CLUB_METRICS, DEFAULT_REGION_LABEL, DEFAULT_SUBREGION_LABEL, GEO_DEFAULT, PHONE_PATTERN, REQUEST_FILTERS, asList, boxesOf, cap, changedKeys, cleanThreads, clsx, clubIdOf, dedupeBy, detailKeys, diffTerms, emptyMetricFilters, flip, fmtDate, activeMetricKeys, hideOnError, humanize, iRequested, isAccepted, isClosed, isMyTurn, isOpenThread, isPast, jsonBody, matchFailureOf, matchOf, normStatus, onInvalidField, oppIdOf, oppNameOf, posLabel, refOf, saysAlreadyAccepted, sideView, slotMs, statsChoiceLabel, statsChoiceProblem, statsNeedsPlayers, statsOf, termsOf, todayStr, uniq, useForm, useGeo, useMatchFormDefaults, useMatchRequestQuote, useMatchStatsOptions, venueToForm, placeLine, normPhone, useNow, useTrackingQuote,
} from './logic';
import {
  EmptyState, Field, FilterBar, Input, KvGrid, LocationFields, Modal, Pagination, QuoteBox, ReadOnlyField, Select, StatsChoiceFields, Tabs, Textarea, TokenBox, VENUE_RESET, VenueInput, stripLocal,
} from './ui';
import ClubCard, { ClubBadge, Matchup, clubCategoryOf } from './ClubCard';

/* ═══════════════════════════════════════════════════════════
   OPERATIONS: MATCH REQUESTS
═══════════════════════════════════════════════════════════ */
export function FindClubs({ ctx, onSelect }) {
  const levelNames = useLevelNames('club');
  const { countries } = ctx;
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [country, setCountry] = useState('');
  const [region, setRegion] = useState('');
  const [lga, setLga] = useState('');
  const [metrics, setMetrics] = useState(emptyMetricFilters());
  const [clubs, setClubs] = useState([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [rawCount, setRawCount] = useState(0);
  const [error, setError] = useState('');
  const reqSeq = useRef(0);
  const geo = useGeo(country, region);
  const countryOptions = useMemo(() => countries.map((c) => [String(c.code).toUpperCase(), c.name]), [countries]);
  const countryName = (countryOptions.find(([code]) => code === country) || [])[1];

  // Lenient comparison so "Plateau" matches "Plateau State" and "Local" matches "Local Teams"
  const like = (a, b) => { const x = String(a).trim().toLowerCase(); const y = String(b).trim().toLowerCase(); return x.includes(y) || y.includes(x); };
  const has = (a, b) => String(a).toLowerCase().includes(String(b).trim().toLowerCase());
  // Safety net: even if the API ignores a parameter, the list never shows clubs that contradict a chosen filter
  const matchesFilters = (c) => {
    const name = c.club_name || c.name;
    if (query.trim() && !(name && has(name, query))) return false;
    const cat = c.club_category || c.category || c.club_level;
    if (category && cat && !like(cat, category)) return false;
    if (country) {
      const cc = c.country_code || c.country;
      if (cc && !like(cc, country) && !(countryName && like(cc, countryName))) return false;
    }
    if (region && c.state && !like(c.state, region)) return false;
    if (lga && c.lga && !like(c.lga, lga)) return false;
    return true;
  };

  const search = async (targetPage = 1) => {
    const seq = ++reqSeq.current; // ignore out-of-order responses
    setLoading(true);
    setError('');
    setPage(targetPage);
    try {
      const params = new URLSearchParams({ limit: CLUBS_PER_PAGE, page: targetPage });
      Object.entries({ category, country, state: region, lga, q: query.trim(), ...metrics }).forEach(([k, v]) => v !== '' && params.append(k, v));
      const list = asList(await apiCall(`/clubs/search?${params}`), 'clubs');
      if (seq !== reqSeq.current) return;
      setRawCount(list.length);
      setClubs(list.filter((c) => String(clubIdOf(c)) !== String(ctx.clubId)).filter(matchesFilters));
    } catch (e) {
      if (seq !== reqSeq.current) return;
      setRawCount(0);
      setClubs([]);
      setError(e?.message || 'Could not load clubs');
    }
    if (seq !== reqSeq.current) return;
    setSearched(true);
    setLoading(false);
  };

  // Filters (and the name box) apply as soon as they change, debounced; this also loads the initial list.
  const filtersKey = JSON.stringify([category, country, region, lga, metrics]);
  useEffect(() => {
    const t = setTimeout(() => search(1), 400);
    return () => clearTimeout(t);
  }, [filtersKey, query]);

  const activeMetrics = activeMetricKeys(metrics);

  const clearAll = () => {
    setQuery(''); setCategory(''); setCountry(''); setRegion(''); setLga(''); setMetrics(emptyMetricFilters());
  };

  return (<div>
      <div class="card">
        <div class="card-title"><span><i class="fas fa-search"></i> Find Clubs for Match Request</span></div>
        <div class="g2">
          <Field label="Search by Name">
            <Input value={query} placeholder="Club name..." onChange={setQuery} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(1); } }} />
          </Field>
          <Field label="Category"><Select value={category} options={levelNames.names.length ? levelNames.names.map((name) => [name, name]) : CLUB_CATEGORIES} placeholder="All Categories" onChange={setCategory} /></Field>
        </div>

        <details class="metric-panel">
          <summary><i class="fas fa-sliders"></i> Advanced performance filters</summary>
          <div class="metric-grid">
            {CLUB_METRICS.map(([key, label, max]) => (<div key={key} class="metric-row">
                <label>{label}</label>
                <input class="fc" type="number" min="0" max={max} placeholder="Min" value={metrics[`${key}_min`]} onInput={(e) => setMetrics((m) => ({ ...m, [`${key}_min`]: e.target.value }))} />
                <span style="color:var(--text-light);">to</span>
                <input class="fc" type="number" min="0" max={max} placeholder="Max" value={metrics[`${key}_max`]} onInput={(e) => setMetrics((m) => ({ ...m, [`${key}_max`]: e.target.value }))} />
              </div>))}
          </div>
          <button type="button" class="btn btn-sm btn-outline" style="margin:0 0.7rem 0.7rem;" onClick={() => setMetrics(emptyMetricFilters())}>
            <i class="fas fa-rotate-left"></i> Reset performance filters
          </button>
        </details>

        <div class="g3">
          <Field label="Country">
            <Select value={country} options={countryOptions} placeholder="All Countries" onChange={(v) => { setCountry(v); setRegion(''); setLga(''); }} />
          </Field>
          <Field label={geo.regionLabel}>
            <Select value={region} options={geo.regions} placeholder={`All ${geo.regionLabel}s`} disabled={!country} onChange={(v) => { setRegion(v); setLga(''); }} />
          </Field>
          <Field label={geo.subregionLabel}>
            <Select value={lga} options={geo.subregions} placeholder={`All ${geo.subregionLabel}s`} disabled={!region} onChange={setLga} />
          </Field>
        </div>
        {error ? (<div class="note note-red" style="margin-bottom:0.6rem;"><i class="fas fa-exclamation-circle"></i> {error}</div>) : null}
        <div class="row">
          <button type="button" class="btn btn-primary" style="flex:1;" onClick={() => search(1)} disabled={loading}>
            {loading ? (<><i class="fas fa-spinner fa-spin"></i> Searching...</>) : (<><i class="fas fa-search"></i> Search Clubs</>)}
          </button>
          <button type="button" class="btn btn-outline" onClick={clearAll} disabled={loading}><i class="fas fa-rotate-left"></i> Clear all</button>
        </div>
      </div>

      {activeMetrics.length && clubs.length ? (<div class="mcx-chips" aria-label="Performance filters in use">
          {activeMetrics.map((key) => { const [, label] = CLUB_METRICS.find(([k]) => k === key) || [key, cap(humanize(key))]; return (<span key={key} class="mcx-chip"><i class="fas fa-filter" aria-hidden="true"></i> {label}: {metrics[`${key}_min`] || '0'} – {metrics[`${key}_max`] || 'any'}</span>); })}
        </div>) : null}
      {clubs.length ? (<div class="mcx-grid">
          {clubs.map((c, i) => (<ClubCard key={c._id || c.club_id || i} club={c} filters={metrics} onSelect={onSelect} />))}
        </div>) : null}
      {clubs.length === 0 && !loading ? (<div class="card"><EmptyState icon="fa-search" text={searched ? 'No clubs found' : 'Search for clubs to send a match request'} /></div>) : null}
      {clubs.length > 0 || page > 1 ? (<Pagination page={page} hasNext={rawCount >= CLUBS_PER_PAGE} onChange={search} />) : null}
    </div>);
}

/** One negotiation thread. Terms are shared and negotiable; the other club's details are read-only. */
export function NegotiationCard({ request: r, mode, clubId, clubName, busy, error, known, actions }) {
  const [open, setOpen] = useState(false);
  const statsConfig = useMatchStatsOptions(clubId);
  const status = normStatus(r.status), accepted = isAccepted(r), closed = isClosed(r), open_ = isOpenThread(r);
  const mine = iRequested(r, clubId, mode), myTurn = isMyTurn(r, clubId, mode);
  const opp = oppNameOf(r, mine), t = termsOf(r), changed = new Set(changedKeys(r)), side = sideView(r, mine);
  const myPos = mine ? t.team_position : flip(t.team_position);
  // A stats change belongs to whoever made the last move: the other club when it is now our turn.
  const statsMineChanged = changed.has('stats_request') && !myTurn, statsTheirsChanged = changed.has('stats_request') && myTurn;
  const hist = Array.isArray(r.history) ? r.history : [];
  const oppClub = r.opponent_club || {};
  const venueName = r.venue_name || t.venue_address;
  const homeName = myPos === 'home' ? clubName : opp, awayName = myPos === 'home' ? opp : clubName;
  const cell = (k, label, v) => (<div key={label} class={clsx('neg-cell', changed.has(k) && 'changed')}><span class="kv-k">{label}{changed.has(k) ? (<em class="chg">updated</em>) : null}</span><span class="kv-v">{v || '—'}</span></div>);
  const lock = (label, v) => (<div key={label} class="neg-cell ro"><span class="kv-k"><i class="fas fa-lock"></i> {label}</span><span class="kv-v">{v || 'Not provided yet'}</span></div>);
  const own = matchOf(r);
  const match = { id: own.id || known?.id || '', details: { ...known?.details, ...own.details } };
  const created = accepted && !!(match.id || known);
  const d = match.details;
  const stateLabel = status === 'rejected' ? 'Declined' : cap(humanize(status));
  const chip = created ? ['green', 'Match created'] : accepted ? ['amber', 'Accepted · match unconfirmed']
    : closed ? ['red', stateLabel] : !open_ ? ['grey', stateLabel] : myTurn ? ['blue', 'Awaiting your club'] : ['amber', 'Awaiting other club'];

  return (<div class="item-card">
      <div class="row-between" style="margin-bottom:0.3rem;">
        <div class="mcx-opp">
          <ClubBadge club={{ ...oppClub, club_name: opp }} size={42} />
          <div><div class="item-title">{mine ? 'To' : 'From'}: {opp}</div>
            <small>{placeLine(clubCategoryOf(oppClub), oppClub.city, oppClub.state, oppClub.country) || 'Registered club'}</small></div>
        </div>
        <span class={`chip chip-${chip[0]}`}>{chip[1]}</span>
      </div>
      <div class="item-meta"><span style="font-family:var(--mono);">{refOf(r) || '—'}</span><span><i class="fas fa-rotate"></i> Round {(+r.revision || 0) + 1}</span><span><i class="fas fa-clock"></i> {fmtDate(r.updated_at || r.created_at || r.submitted_at)}</span></div>

      <div class="neg-sec">
        <div class="neg-sec-title"><span><i class="fas fa-pen-ruler"></i> {accepted ? 'Agreed terms' : open_ ? 'Proposed terms · negotiable' : 'Proposed terms'}</span></div>
        <div class="neg-grid">
          {cell('match_date', 'Date', fmtDate(t.match_date))}
          {cell('match_time', 'Kick-off', t.match_time)}
          {cell('team_position', 'Home vs away', `${homeName} vs ${awayName}`)}
          {cell('team_position', 'Your Position', posLabel(myPos))}
          {cell('venue_address', 'Venue', venueName)}
          {cell('venue_country', 'Country', t.venue_country)}
          {cell('venue_state', 'State / Region / Province / County', uniq([t.venue_state, t.venue_region, t.venue_province, t.venue_county]).join(' · '))}
          {cell('venue_lga', 'LGA / Subregion', uniq([t.venue_lga, t.venue_subregion]).join(' · '))}
          {cell('venue_city', 'City', t.venue_city)}
          {cell('venue_detailed_address', 'Detailed address', t.venue_detailed_address)}
          {r.venue_type ? cell('venue_type', 'Pitch type', r.venue_type) : null}
          {r.venue_capacity ? cell('venue_capacity', 'Capacity', Number(r.venue_capacity).toLocaleString()) : null}
        </div>
        {t.notes ? (<div class={clsx('item-note', changed.has('notes') && 'neg-cell changed')}><strong>{mine ? 'Your' : 'Their'} note:</strong> {t.notes}</div>) : null}
      </div>

      <div class="neg-sec">
        <div class="neg-sec-title"><span><i class="fas fa-shirt"></i> Club details</span></div>
        <div class="neg-grid">
          <div class="neg-cell"><span class="kv-k">Your jersey</span><span class="kv-v" style="color:var(--primary);">{side.me.jersey || '—'}</span></div>
          <div class="neg-cell"><span class="kv-k">Your phone</span><span class="kv-v">{side.me.phone || '—'}</span></div>
          {lock('Their jersey', side.them.jersey)}
          <div class="neg-cell ro"><span class="kv-k"><i class="fas fa-lock"></i> Their phone</span><span class="kv-v">{side.them.phone || 'Not provided yet'}
            {r.phone_can_reveal ? (<button type="button" class="btn btn-sm btn-outline" style="margin-left:0.5rem;" disabled={busy} aria-label={`Show ${opp}'s phone number`} onClick={() => actions.revealPhone(r, mode)}><i class="fas fa-eye"></i> Show number</button>) : null}</span></div>
          <div class={clsx('neg-cell', statsMineChanged && 'changed')}><span class="kv-k">Your stats request{statsMineChanged ? (<em class="chg">updated</em>) : null}</span><span class="kv-v" style="color:var(--primary);">{statsChoiceLabel(statsConfig, statsOf(r, mine).mine, open_ ? 'Choose when you respond' : 'No Stats')}</span></div>
          <div class={clsx('neg-cell ro', statsTheirsChanged && 'changed')}><span class="kv-k"><i class="fas fa-lock"></i> Their stats request{statsTheirsChanged ? (<em class="chg">updated</em>) : null}</span><span class="kv-v">{statsChoiceLabel(statsConfig, statsOf(r, mine).theirs, open_ ? 'Not chosen yet' : 'No Stats')}</span></div>
        </div>
      </div>

      {created ? (<div class="neg-sec">
          <div class="neg-sec-title"><span><i class="fas fa-futbol"></i> Match</span></div>
          <div class="neg-grid">
            <div class="neg-cell"><span class="kv-k">Match ID</span><span class="kv-v mono">{match.id || 'Not provided'}</span></div>
            <div class="neg-cell"><span class="kv-k">Teams</span><span class="kv-v">{d.home_team || d.home_club_name || homeName} vs {d.away_team || d.away_club_name || awayName}</span></div>
            <div class="neg-cell"><span class="kv-k">Kick-off</span><span class="kv-v">{fmtDate(d.match_date || t.match_date)} {String(d.match_time || t.match_time).slice(0, 5)}</span></div>
            <div class="neg-cell"><span class="kv-k">Venue</span><span class="kv-v">{d.venue_name || d.venue_address || t.venue_address || '—'}</span></div>
          </div>
        </div>) : null}

      <div class={clsx('turn', created ? 'turn-done' : open_ && myTurn ? 'turn-you' : 'turn-wait')}>
        {created ? (<><i class="fas fa-circle-check"></i> Match created. Each club submits its own squad and lineup against this same fixture.</>)
          : accepted ? (<><i class="fas fa-triangle-exclamation"></i> Request accepted, but no match has been confirmed yet. Refresh the status before submitting a lineup.</>)
          : closed ? (<><i class="fas fa-ban"></i> Request {stateLabel.toLowerCase()}. No match was created from it.</>)
          : !open_ ? (<><i class="fas fa-circle-info"></i> Request status: {stateLabel}.</>)
          : myTurn ? (<><i class="fas fa-bolt"></i> Your move: accept these terms, counter-propose changes, or decline.</>)
          : (<><i class="fas fa-hourglass-half"></i> Waiting for {opp} to accept, counter or decline. Editing is locked until they respond.</>)}
      </div>
      {error && !created ? (<div class="note note-red" role="alert">{error}</div>) : null}
      {accepted ? (<div class="row" style="margin-top:0.6rem;">
          {created ? (<><button type="button" class="btn btn-sm btn-primary" aria-label={`Open squad and lineup for the match against ${opp}`} onClick={() => actions.openLineup(match.id)}><i class="fas fa-people-group"></i> Open squad & lineup</button>
            <button type="button" class="btn btn-sm btn-outline" onClick={() => actions.requestStats(match.id)}><i class="fas fa-chart-line"></i> Request match stats</button></>)
            : (<button type="button" class="btn btn-sm btn-outline" onClick={actions.refreshStatus}><i class="fas fa-rotate"></i> Refresh status</button>)}
        </div>) : null}

      {hist.length ? (<>              <button type="button" class="btn btn-sm btn-outline" style="margin-top:0.5rem;" onClick={() => setOpen(!open)}><i class={`fas ${open ? 'fa-chevron-up' : 'fa-clock-rotate-left'}`}></i> Negotiation history ({hist.length})</button>
        {open ? (<div class="timeline">{hist.map((hh, i) => (<div key={i}><strong>{hh.by_club_name || 'Club'}</strong> {String(hh.action || 'updated').replace(/_/g, ' ')}{Array.isArray(hh.changed_fields) && hh.changed_fields.length ? ` — ${hh.changed_fields.join(', ').replace(/_/g, ' ')}` : ''}{hh.reason ? ` · “${hh.reason}”` : ''}<div style="color:var(--text-faint);">{fmtDate(hh.at)}</div></div>))}</div>) : null}</>) : null}

      {open_ ? (<div class="row" style="margin-top:0.6rem;" aria-busy={busy}>
          {busy ? (<span class="fhint" role="status"><i class="fas fa-spinner fa-spin"></i> Working…</span>) : null}
          {myTurn ? (<>                  <button type="button" class="btn btn-sm btn-primary" aria-label={`Accept request from ${opp}`} disabled={busy} onClick={() => actions.openAccept(r, mode)}><i class="fas fa-check"></i> Accept</button>
            <button type="button" class="btn btn-sm btn-outline" aria-label={`Counter-propose to ${opp}`} disabled={busy} onClick={() => actions.counter(r, mode)}><i class="fas fa-right-left"></i> Counter-propose</button>
            <button type="button" class="btn btn-sm btn-danger" aria-label={`Decline request from ${opp}`} disabled={busy} onClick={() => actions.openDecline(r, mode)}><i class="fas fa-times"></i> Decline</button></>)
            : (<button type="button" class="btn btn-sm btn-danger" aria-label={`Withdraw request to ${opp}`} disabled={busy} onClick={() => actions.withdraw(r)}><i class="fas fa-ban"></i> Withdraw</button>)}
        </div>) : null}
    </div>);
}

export function RequestList({ title, icon, requests, mode, clubId, clubName, busyMap, errors, matches, actions }) {
  const [filter, setFilter] = useState('all');
  const visible = requests.filter((r) => (filter === 'closed' ? isClosed(r)
    : filter === 'accepted' ? isAccepted(r)
    : filter === 'your_turn' ? isMyTurn(r, clubId, mode)
    : filter === 'waiting' ? isOpenThread(r) && !isMyTurn(r, clubId, mode) : !isClosed(r)));
  return (<div class="card">
      <div class="card-title">
        <span><i class={`fas ${icon}`}></i> {title}</span>
        <FilterBar options={REQUEST_FILTERS} value={filter} onChange={setFilter} />
      </div>
      {visible.length === 0
        ? (<EmptyState icon={icon} text={`No ${filter === 'all' ? 'active ' : filter === 'closed' ? 'declined or cancelled ' : 'matching '}${mode} requests`} sub="Past requests are cleared automatically" />)
        : visible.map((r) => (<NegotiationCard key={refOf(r)} request={r} mode={mode} clubId={clubId} clubName={clubName} busy={!!busyMap[refOf(r)]} error={errors[refOf(r)]} known={matches[refOf(r)]} actions={actions} />))}
    </div>);
}

const clubNameOfSide = (c) => c?.club_name || c?.name || '';

export const makeRequestForm = (base = {}) => {
  const form = {
    match_date: '', match_time: '', team_position: '', ...GEO_DEFAULT, venue_address: '',
    venue_id: '', venue_name: '', venue_region: '', venue_province: '', venue_county: '', venue_subregion: '',
    venue_region_label: DEFAULT_REGION_LABEL, venue_subregion_label: DEFAULT_SUBREGION_LABEL,
    venue_detailed_address: '', venue_type: '', venue_capacity: null, venue_gps_lat: null, venue_gps_lng: null,
    venue_locked: false,
    jersey_color: '', tracking_type: '', player_count: '', contact_phone: '', notes: '',
  };
  // Only known form fields are copied, so server fields (ids, status, timestamps) never leak into the payload
  Object.keys(form).forEach((k) => { if (k !== 'venue_locked' && base[k] != null && base[k] !== '') form[k] = base[k]; });
  form.venue_locked = !!(form.venue_id && form.venue_name);
  form.match_date = String(form.match_date).slice(0, 10);
  form.match_time = String(form.match_time).slice(0, 5);
  return form;
};

/** Accept / decline confirmation. Accepting shows the final agreed terms; a receiver must supply their own jersey + phone. */
export function ResponseModal({ kind, request: r, mode, clubId, error, onClose, onSubmit, onTopUp }) {
  const mine = iRequested(r, clubId, mode), me = sideView(r, mine).me, t = termsOf(r), accept = kind === 'accept';
  const [jersey, setJersey] = useState(me.jersey || ''), [phone, setPhone] = useState(me.phone || ''), [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const defaults = useMatchFormDefaults(clubId);
  useEffect(() => {
    if (!defaults) return;
    setJersey((v) => v || defaults.jersey_color || '');
    setPhone((v) => v || defaults.contact_phone || '');
  }, [defaults]);
  // The accepting club settles its own stats request here; the other club's choice is shown read-only.
  const statsConfig = useMatchStatsOptions(clubId);
  const own = statsOf(r, mine).mine, their = statsOf(r, mine).theirs;
  const [stats, setStats] = useState({ tracking_type: own.chosen ? own.tracking_type : '', player_count: own.chosen && own.player_count ? String(own.player_count) : '' });
  const statsProblem = accept ? statsChoiceProblem(statsConfig, stats.tracking_type, stats.player_count) : '';
  const quote = useMatchRequestQuote({ enabled: accept && !statsProblem, clubId, trackingType: stats.tracking_type, playerCount: +stats.player_count || 0, requestId: refOf(r) });
  const [problem, setProblem] = useState('');
  const close = () => { if (!sendingRef.current) onClose(); };
  const submit = async (e) => {
    e.preventDefault();
    if (sendingRef.current) return;
    if (accept) {
      const issue = statsProblem || (!quote.ready ? quote.error || 'The token cost is still loading. Try again in a moment.' : '')
        || (!quote.sufficient ? `Insufficient tokens: ${quote.due} needed, ${quote.balance} available.` : '');
      setProblem(issue);
      if (issue) return;
    }
    sendingRef.current = true;
    setSending(true);
    const ok = await onSubmit(accept ? { jersey, phone, tracking_type: stats.tracking_type, player_count: +stats.player_count || 0 } : { reason });
    if (!ok) { sendingRef.current = false; setSending(false); }
  };
  return (<Modal title={accept ? 'Accept match request' : 'Decline match request'} icon={accept ? 'fa-check-circle' : 'fa-circle-xmark'} maxWidth={520} onClose={close}>
      <form onSubmit={submit}>
        <div class={clsx('note', accept ? 'note-green' : 'note-red')} style="margin-bottom:0.7rem;">
          {accept ? 'Accepting is final. One match is then created automatically for both clubs, and each submits its own squad and lineup.' : 'Declining ends this negotiation for both clubs.'}
        </div>
        <KvGrid items={[['Opponent', oppNameOf(r, mine)], ['Date', fmtDate(t.match_date)], ['Kick-off', t.match_time], ['Your position', posLabel(mine ? t.team_position : flip(t.team_position))], ['Venue', t.venue_address], ['Country', t.venue_country], ['State / Region', uniq([t.venue_state, t.venue_region, t.venue_province, t.venue_county]).join(' · ')], ['LGA / Subregion', uniq([t.venue_lga, t.venue_subregion]).join(' · ')], ['City', t.venue_city], ['Detailed address', t.venue_detailed_address], ['Their stats request', statsChoiceLabel(statsConfig, their, 'Not chosen yet')]]} />
        {accept && (!me.jersey || !me.phone) ? (<div style="margin-top:0.8rem;" class="g2">
            <Field label="Your Jersey Color" required hint={defaults?.jersey_color ? 'Filled from your club profile. You can change it.' : ''}><Input value={jersey} required placeholder="e.g. Blue and White" onChange={setJersey} /></Field>
            <Field label="Contact Phone" required hint={defaults?.contact_phone ? 'Filled from your club profile. You can change it.' : ''}><Input type="tel" value={phone} required pattern={PHONE_PATTERN} placeholder="080xxxxxxxx" onChange={setPhone} /></Field>
          </div>) : null}
        {accept ? (<div style="margin-top:0.8rem;">
            <StatsChoiceFields config={statsConfig} kind={stats.tracking_type} count={stats.player_count} onChange={(v) => { setStats(v); setProblem(''); }}
              hint="Each club chooses and pays for its own stats. Choose No Stats if you do not want any." />
            {!statsProblem ? (<QuoteBox quote={quote} title="Cost of accepting" />) : null}
            {quote.ready && !quote.sufficient ? (<div class="note note-red" style="margin-bottom:0.75rem;"><i class="fas fa-exclamation-circle"></i> Insufficient tokens: {quote.due} needed, {quote.balance} available. <button type="button" class="btn btn-primary btn-sm" style="margin-left:0.4rem;" onClick={onTopUp}><i class="fas fa-plus"></i> Top up tokens</button></div>) : null}
          </div>) : null}
        {!accept ? (<div style="margin-top:0.8rem;"><Field label="Reason (optional, shared with the other club)"><Textarea rows="2" value={reason} onChange={setReason} /></Field></div>) : null}
        {problem ? (<div class="note note-red" role="alert">{problem}</div>) : null}
        {error ? (<div class="note note-red" role="alert">{error}</div>) : null}
        <div class="row" style="margin-top:0.8rem;">
          <button type="submit" class={`btn ${accept ? 'btn-primary' : 'btn-danger'}`} style="flex:1;" disabled={sending || (accept && !statsProblem && !quote.ready && !quote.error)} aria-busy={sending}>{sending ? (<><i class="fas fa-spinner fa-spin"></i> Working...</>) : accept ? 'Confirm & Accept' : 'Confirm Decline'}</button>
          <button type="button" class="btn btn-outline" disabled={sending} onClick={close}>Back</button>
        </div>
      </form>
    </Modal>);
}

/** New request OR counter-proposal. In counter mode only the shared terms and the club's own details are editable. */
export function MatchRequestModal({ ctx, club, editing, mode, onClose, onDone }) {
  const { clubId, availableTokens, toast, confirm } = ctx;
  const counter = !!editing;
  const mine = counter ? iRequested(editing, clubId, mode) : true;
  const theirs = counter ? sideView(editing, mine).them : null;
  const statsConfig = useMatchStatsOptions(clubId);
  const ownStats = counter ? statsOf(editing, mine).mine : { chosen: false };
  const theirStats = counter ? statsOf(editing, mine).theirs : null;
  const [form, set] = useForm(() => {
    if (!counter) return makeRequestForm({});
    const t = termsOf(editing), me = sideView(editing, mine).me;
    return makeRequestForm({ ...t, venue_id: editing.venue_id, venue_name: editing.venue_name, venue_type: editing.venue_type, venue_capacity: editing.venue_capacity, venue_country_code: t.venue_country_code || undefined, venue_country: editing.venue_country, team_position: mine ? t.team_position : flip(t.team_position), jersey_color: me.jersey, contact_phone: me.phone, tracking_type: ownStats.chosen ? ownStats.tracking_type : '', player_count: ownStats.chosen && ownStats.player_count ? String(ownStats.player_count) : '' });
  });
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const token = useRef(`${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const editRef = refOf(editing);
  const statsProblem = statsChoiceProblem(statsConfig, form.tracking_type, form.player_count);
  const playerCount = statsNeedsPlayers(statsConfig, form.tracking_type) ? +form.player_count || 0 : 0;
  // The server prices the request fee plus this club's own stats choice, less anything already reserved.
  const quote = useMatchRequestQuote({ enabled: !statsProblem, clubId, trackingType: form.tracking_type, playerCount, requestId: counter ? editRef : '' });
  const cost = quote.due;
  const chargeable = cost;
  const insufficient = quote.ready && !quote.sufficient;
  const quotePending = !quote.ready;
  const statsChanged = counter && (!ownStats.chosen || ownStats.tracking_type !== form.tracking_type || (+ownStats.player_count || 0) !== playerCount);
  const clubName = club.club_name || club.name;
  const oppId = club.club_id || club._id;
  const reqPos = mine ? form.team_position : flip(form.team_position);

  /* ── Filled in automatically, the same way the stats request form does it ── */
  const defaults = useMatchFormDefaults(clubId);
  const ownCard = { ...(defaults || {}), club_name: ctx.club?.club_name || ctx.club?.name || defaults?.club_name || 'Your club', photo_url: defaults?.photo_url || ctx.club?.photo_url || ctx.club?.badge_url || ctx.club?.logo || '' };
  const ownName = ownCard.club_name;
  const homeCard = form.team_position === 'away' ? club : ownCard, awayCard = form.team_position === 'away' ? ownCard : club;
  // Which club's ground was filled in automatically ('' once the venue is chosen by hand).
  const [autoVenue, setAutoVenue] = useState('');
  const groundOf = (pos) => { const v = pos === 'home' ? defaults?.venue : club; return v && v.venue_name ? v : null; };
  const applyGround = (pos, force) => {
    if (counter || !pos) return;
    const manual = !autoVenue && (form.venue_id || form.venue_address || form.venue_name);
    if (manual && !force) return;
    const ground = groundOf(pos);
    if (ground) { set(venueToForm(ground)); setAutoVenue(pos); }
    else if (autoVenue) { set({ ...VENUE_RESET, ...GEO_DEFAULT }); setAutoVenue(''); }
  };
  const onPosition = (pos) => { set({ team_position: pos }); applyGround(pos); };
  const setVenueByHand = (changes) => { setAutoVenue(''); set(changes); };
  // The club's own details can arrive after the form opens: own kit colour, number and home ground are filled in then.
  useEffect(() => {
    if (!defaults) return;
    const fill = {};
    if (!form.jersey_color && defaults.jersey_color) fill.jersey_color = defaults.jersey_color;
    if (!form.contact_phone && (defaults.contact_phone || ctx.club?.phone)) fill.contact_phone = normPhone(defaults.contact_phone || ctx.club?.phone);
    if (Object.keys(fill).length) set(fill);
    if (form.team_position === 'home') applyGround('home');
  }, [defaults]);
  const autoNote = !autoVenue ? '' : groundOf(autoVenue)?.venue_registered
    ? `Filled in from ${autoVenue === 'home' ? ownName : clubName}'s registered home ground, because ${autoVenue === 'home' ? 'your club is' : 'they are'} the home team. Tap Change to use another venue.`
    : `Filled in from ${autoVenue === 'home' ? ownName : clubName}'s home ground. You can edit any of these details.`;

  const openThread = () => !counter && [...(ctx.matchRequests?.sent || []), ...(ctx.matchRequests?.received || [])]
    .some((x) => isOpenThread(x) && !isPast(x) && [x.requested_club_id, x.requesting_club_id].map(String).includes(String(oppId)));

  const validate = () => {
    if (!(slotMs(form.match_date, form.match_time) > Date.now())) return 'Match date and time must be in the future.';
    if (openThread()) return `You already have an open negotiation with ${clubName}. Use it instead of creating a duplicate.`;
    if (statsProblem) return statsProblem;
    if (quotePending) return quote.error || 'Token cost is still loading. Try again in a moment.';
    if (insufficient) return `Insufficient tokens: ${cost} needed, ${quote.balance} available.`;
    if (counter && !statsChanged && !diffTerms(termsOf({ ...form, team_position: reqPos }), termsOf(editing)).length) return 'Change at least one term (date, time, venue, position or note) or your stats request to counter-propose, or accept the current terms instead.';
    return '';
  };

  const send = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const { jersey_color, contact_phone, ...rest } = stripLocal(form);
      const [jk, pk] = detailKeys(mine);
      const payload = { ...rest, team_position: reqPos, [jk]: jersey_color, [pk]: contact_phone, player_count: playerCount };
      let r, ref;
      if (counter) {
        payload.revision = +editing.revision || 0;
        payload.proposed_by_club_id = clubId;
        payload.changed_fields = diffTerms(termsOf(payload), termsOf(editing));
        if (!payload.changed_fields.length) delete payload.changed_fields; // stats-only change: the server records it
        r = await apiCall(`/club/${clubId}/match-requests/${editRef}/modify`, jsonBody('PUT', payload));
        ref = r?.reference_id || r?.request_id || editRef;
      } else {
        Object.assign(payload, { requested_club_id: oppId, requested_club_name: clubName, client_token: token.current, revision: 0 });
        r = await apiCall(`/club/${clubId}/match-requests`, jsonBody('POST', payload));
        ref = r?.reference_id || r?.request_id;
      }
      if (!ref) throw new Error(r?.detail || 'Request failed');
      toast(counter ? 'Counter-proposal sent. Waiting for their reply.' : 'Match request sent!', 'success');
      ctx.refresh(['matchRequests', 'tokens']);
      const nowIso = new Date().toISOString();
      const myStats = { chosen: true, tracking_type: form.tracking_type, player_count: playerCount };
      ctx.setMatchRequests((p) => {
        if (!counter) return { ...p, sent: dedupeBy([{ ...payload, reference_id: ref, status: 'pending', revision: 0, stats: { mine: myStats, theirs: { chosen: false, tracking_type: 'no_tracking', player_count: 0 } }, requesting_club_id: clubId, requesting_club_name: ctx.club?.club_name, opponent_club_name: clubName, awaiting_club_id: oppId, created_at: nowIso }, ...p.sent], refOf) };
        const upd = (l) => l.map((x) => (refOf(x) === editRef ? { ...x, ...payload, stats: { mine: myStats, theirs: statsOf(x, mine).theirs }, status: 'modified', revision: (+x.revision || 0) + 1, awaiting_club_id: oppIdOf(x, mine), previous_terms: termsOf(x), updated_at: nowIso, history: [...(x.history || []), { by_club_id: clubId, by_club_name: ctx.club?.club_name, action: 'countered', changed_fields: [...(payload.changed_fields || []), ...(statsChanged ? ['stats_request'] : [])], at: nowIso }] } : x));
        return { sent: upd(p.sent), received: upd(p.received) };
      });
      onDone();
    } catch (err) {
      if (err?.status === 409) { toast('The other club updated this request first. Loading the latest version…', 'error'); ctx.refresh(['matchRequests']); onClose(); return; }
      toast(err?.message || 'Request failed', 'error');
      busyRef.current = false;
      setBusy(false);
    }
  };

  const onSubmit = (e) => {
    e.preventDefault();
    if (busyRef.current) return;
    const problem = validate();
    if (problem) { toast(problem, 'error'); return; }
    if (chargeable > 0) {
      const label = statsChoiceLabel(statsConfig, { chosen: true, tracking_type: form.tracking_type, player_count: playerCount });
      confirm({
        title: counter ? 'Counter-proposal' : 'New match request', cost, available: quote.balance,
        details: `${quote.lines.map((l) => `${l.label}: ${l.amount}`).join(' · ') || label}. Tokens are reserved now and returned if no match is agreed.`,
        onConfirm: () => { if (busyRef.current) return; confirm(null); send(); },
      });
      return;
    }
    send();
  };

  return (<Modal title={counter ? `Counter-propose to ${clubName}` : `Send Match Request to ${clubName}`} icon={counter ? 'fa-right-left' : 'fa-handshake'} maxWidth={600} onClose={onClose}>
      <form onSubmit={onSubmit} onInvalidCapture={onInvalidField(toast)}>
        {counter ? (<div class="note" style="background:#f0f9ff;border-color:#bae6fd;color:#0369a1;margin-bottom:0.75rem;"><i class="fas fa-info-circle"></i> Edit the shared terms below. Their jersey, phone and stats request are read-only; you can change your own stats request. They will see what you changed.</div>) : null}
        <Matchup home={homeCard} away={awayCard} pending={!form.team_position} />
        <div class="g2">
          <Field label="Match Date" required><Input type="date" min={todayStr()} value={form.match_date} required onChange={(v) => set({ match_date: v })} /></Field>
          <Field label="Match Time" required><Input type="time" value={form.match_time} required onChange={(v) => set({ match_time: v })} /></Field>
        </div>
        <Field label="Your Team Position" required>
          <Select value={form.team_position} options={[['home', 'Home Team'], ['away', 'Away Team']]} placeholder="Select..." required onChange={onPosition} />
        </Field>
        <div class="g2">
          <ReadOnlyField label="Home Team" value={form.team_position ? clubNameOfSide(homeCard) : ''} empty="Choose your team position" />
          <ReadOnlyField label="Away Team" value={form.team_position ? clubNameOfSide(awayCard) : ''} empty="Choose your team position" />
        </div>
        <VenueInput form={form} set={setVenueByHand} countries={ctx.countries} note={autoNote} />
        <LocationFields form={form} set={set} countries={ctx.countries} />
        {counter ? (<>                <div class="g2">
            <Field label="Your Jersey Color" required hint={defaults?.jersey_color ? 'Filled from your club profile. You can change it.' : ''}><Input value={form.jersey_color} required placeholder="e.g. Blue and White" onChange={(v) => set({ jersey_color: v })} /></Field>
            <Field label="Your Contact Phone" required hint={defaults?.contact_phone ? 'Filled from your club profile. You can change it.' : ''}><Input type="tel" value={form.contact_phone} required pattern={PHONE_PATTERN} placeholder="080xxxxxxxx" onChange={(v) => set({ contact_phone: v })} /></Field>
            <ReadOnlyField label="Their Jersey Color" value={theirs.jersey} />
            <ReadOnlyField label="Their Contact Phone" value={theirs.phone} />
          </div>
          <ReadOnlyField label="Their Stats Request" value={statsChoiceLabel(statsConfig, theirStats, 'Not chosen yet')} hint="Each club chooses and pays for its own stats." /></>)
          : (<div class="g2">
            <Field label="Your Jersey Color" required hint={defaults?.jersey_color ? 'Filled from your club profile. You can change it.' : ''}><Input value={form.jersey_color} placeholder="e.g. Blue and White" required onChange={(v) => set({ jersey_color: v })} /></Field>
            <Field label="Contact Phone" required hint={`${defaults?.contact_phone ? 'Filled from your club profile. ' : ''}Nigerian format: 080xxxxxxxx or 2348xxxxxxxxx`}><Input type="tel" value={form.contact_phone} placeholder="080xxxxxxxx" pattern={PHONE_PATTERN} required onChange={(v) => set({ contact_phone: v })} /></Field>
          </div>)}
        <StatsChoiceFields config={statsConfig} kind={form.tracking_type} count={form.player_count} onChange={set}
          hint="Each club chooses and pays for its own stats. The other club makes its own choice when it responds." />
        {!statsProblem ? (<QuoteBox quote={quote} title={counter ? 'Cost of this change' : 'Request cost'} />) : null}
        <Field label={counter ? 'Message to the other club (optional)' : 'Additional Notes (optional)'}>
          <Textarea rows="2" value={form.notes} placeholder="Any additional information..." onChange={(v) => set({ notes: v })} />
        </Field>
        {insufficient ? (<div class="note note-red" style="margin-bottom:0.75rem;"><i class="fas fa-exclamation-circle"></i> Insufficient tokens: {cost} needed, {quote.balance} available. <button type="button" class="btn btn-primary btn-sm" style="margin-left:0.4rem;" onClick={ctx.topUp}><i class="fas fa-plus"></i> Top up tokens</button></div>) : null}
        <div class="row">
          <button type="submit" class="btn btn-primary" style="flex:1;" disabled={busy}>
            {busy ? (<><i class="fas fa-spinner fa-spin"></i> Sending...</>) : (<><i class="fas fa-paper-plane"></i> {counter ? 'Send Counter-Proposal' : 'Send Match Request'}</>)}
          </button>
          <button type="button" class="btn btn-outline" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>);
}

export function MatchRequestsTab({ ctx }) {
  const levelNames = useLevelNames('club');
  const { clubId, toast, matchRequests, setMatchRequests } = ctx;
  const now = useNow();
  const [subTab, setSubTab] = useState('find');
  const [modal, setModal] = useState(null);
  const [busyMap, setBusyMap] = useState({});
  const inflight = useRef(new Set());
  const [errors, setErrors] = useState({});
  const clubName = ctx.club?.club_name || ctx.club?.name || 'Your club';

  const { sent, received } = useMemo(() => {
    const s = cleanThreads(matchRequests.sent, now, clubId, 'sent');
    const seen = new Set(s.map(refOf));
    return { sent: s, received: cleanThreads(matchRequests.received.filter((r) => !seen.has(refOf(r))), now, clubId, 'received') };
  }, [matchRequests, now, clubId]);
  const waitingOnMe = sent.filter((r) => isMyTurn(r, clubId, 'sent')).length + received.filter((r) => isMyTurn(r, clubId, 'received')).length;

  const patch = (ref, changes) => setMatchRequests((p) => {
    const f = (l) => l.map((r) => (refOf(r) === ref ? { ...r, ...changes } : r));
    return { sent: f(p.sent), received: f(p.received) };
  });

  /** Single-flight guard per reference: a request can never be actioned twice. */
  const run = async (ref, fn) => {
    if (!ref) { toast('This request has no reference ID. Refresh and try again.', 'error'); return false; }
    if (inflight.current.has(ref)) return false;
    inflight.current.add(ref);
    setErrors((m) => ({ ...m, [ref]: '' }));
    setBusyMap((m) => ({ ...m, [ref]: 1 }));
    try { await fn(); return true; } catch (err) {
      const own = err?.message && !/^(HTTP \d+|Request failed \(HTTP \d+\))$/.test(err.message) ? err.message : '';
      const message = own || (err?.status === 409 ? 'The other club just updated this request. Loading the latest version…'
        : err?.status === 404 || err?.status === 410 ? 'This request is no longer available.' : 'Action failed. Please try again.');
      setErrors((m) => ({ ...m, [ref]: message }));
      toast(message, 'error');
      if ([404, 409, 410].includes(err?.status)) ctx.refresh(['matchRequests']);
      return false;
    } finally {
      inflight.current.delete(ref);
      setBusyMap((m) => { const n = { ...m }; delete n[ref]; return n; });
    }
  };

  const accept = (r, mode, d) => run(refOf(r), async () => {
    const [jk, pk] = detailKeys(iRequested(r, clubId, mode));
    const body = { revision: +r.revision || 0 };
    if (d?.jersey) body[jk] = d.jersey;
    if (d?.phone) body[pk] = d.phone;
    if (d?.tracking_type) { body.tracking_type = d.tracking_type; body.player_count = +d.player_count || 0; }
    let res, already = false;
    try {
      res = await apiCall(`/club/${clubId}/match-requests/${refOf(r)}/accept`, jsonBody('PATCH', body));
    } catch (err) {
      // "Already accepted" with a canonical match is a success; anything else is a real failure.
      if (matchOf(err.data).id && saysAlreadyAccepted(err.data, err.message)) { res = err.data; already = true; }
      else { ctx.refresh(['matchRequests']); throw err; }
    }
    const failure = already ? '' : matchFailureOf(res);
    if (failure) { ctx.refresh(['matchRequests', 'tokens']); throw new Error(failure); }
    const match = matchOf(res);
    const reported = normStatus(boxesOf(res).map((x) => x.status || x.request_status).find(Boolean));
    const created = !!match.id || boxesOf(res).some((x) => x.match_created === true);
    already = already || saysAlreadyAccepted(res);
    // A reply that is still pending without a match is not a final acceptance.
    if (!created && reported === 'modified') {
      toast('This request is not final yet. Loading the latest version…', 'info');
    } else {
      if (created) ctx.rememberMatch(refOf(r), match);
      patch(refOf(r), { status: 'accepted', awaiting_club_id: null, ...body, ...(match.id ? { match_id: match.id } : {}) });
      const label = match.id ? `Match ID ${match.id}` : 'The match';
      if (created) toast(`${already ? 'Already accepted. ' : 'Match created. '}${label} is ready for squad and lineup submission.`, 'success');
      else toast('Request accepted, but the server has not confirmed a match yet. Check its status before submitting a lineup.', 'info');
    }
    ctx.refresh(['matchRequests', 'fixtures', 'matches', 'tokens']);
  });
  const decline = (r, d) => run(refOf(r), async () => {
    await apiCall(`/club/${clubId}/match-requests/${refOf(r)}/decline`, jsonBody('PATCH', { revision: +r.revision || 0, reason: d?.reason || '' }));
    patch(refOf(r), { status: 'rejected' });
    toast('Request declined.', 'info');
    ctx.refresh(['matchRequests', 'tokens']);
  });
  /** Showing the other club's number is recorded and cannot be undone, so it is confirmed first. */
  const revealPhone = (r, mode) => {
    ctx.ask({
      title: 'Show their phone number?', message: 'The full number is shown to your club for this accepted match. This is recorded and stays visible afterwards.', confirmLabel: 'Show Number', icon: 'fa-phone',
      onConfirm: () => { ctx.ask(null); run(refOf(r), async () => {
        const res = await apiCall(`/club/${clubId}/match-requests/${refOf(r)}/reveal-phone`, jsonBody('POST', {}));
        const key = iRequested(r, clubId, mode) ? 'opponent_contact_phone' : 'contact_phone';
        patch(refOf(r), { [key]: res?.phone || '', phone_revealed: true, phone_can_reveal: false });
      }); },
    });
  };
  const withdraw = (r) => {
    ctx.ask({
      title: 'Withdraw this match request?', message: 'The negotiation will end for both clubs.', confirmLabel: 'Withdraw Request', danger: true, icon: 'fa-triangle-exclamation',
      onConfirm: () => { ctx.ask(null); run(refOf(r), async () => {
      await apiCall(`/club/${clubId}/match-requests/${refOf(r)}/cancel`, jsonBody('PUT', { revision: +r.revision || 0 }));
      patch(refOf(r), { status: 'cancelled' });
      toast('Match request withdrawn.', 'info');
      ctx.refresh(['matchRequests', 'tokens']);
    }); },
    });
  };
  const counter = (r, mode) => {
    if (!refOf(r)) { toast('This request has no reference ID, so it cannot be modified.', 'error'); return; }
    const mine = iRequested(r, clubId, mode);
    setModal({ type: 'form', editing: r, mode, club: { ...(r.opponent_club || {}), club_name: oppNameOf(r, mine), club_id: oppIdOf(r, mine) } });
  };
  const requestStats = (id) => {
    const m = ctx.statsMatches.find((x) => x.match_id === id);
    if (m) ctx.requestStats(m, null);
    else { ctx.reloadStatsMatches(); ctx.toast('This match is not open for stats requests yet. Please try again shortly.', 'info'); }
  };
  const actions = { counter, withdraw, revealPhone, openLineup: ctx.openLineup, requestStats, refreshStatus: () => ctx.refresh(['matchRequests', 'fixtures', 'matches']), openAccept: (r, mode) => setModal({ type: 'accept', request: r, mode }), openDecline: (r, mode) => setModal({ type: 'decline', request: r, mode }) };

  const onSelectClub = (c) => {
    const cid = String(c.club_id || c._id || '');
    const open = [...sent.map((r) => [r, 'sent']), ...received.map((r) => [r, 'received'])]
      .find(([r]) => isOpenThread(r) && [r.requested_club_id, r.requesting_club_id].map(String).includes(cid));
    if (open) { toast(`You already have an open negotiation with ${c.club_name || c.name}. Opening it instead of creating a duplicate.`, 'info'); setSubTab(open[1]); ctx.scrollTop(); return; }
    setModal({ type: 'form', club: c, editing: null });
  };

  const list = (title, icon, mode, requests) => (<RequestList title={title} icon={icon} mode={mode} requests={requests} clubId={clubId} clubName={clubName} busyMap={busyMap} errors={errors} matches={ctx.createdMatches} actions={actions} />);
  const m = modal;

  return (<div>
      <Tabs tabs={[['find', 'Find Clubs', 'fa-search'], ['sent', `Sent (${sent.filter((r) => !isClosed(r)).length})`, 'fa-paper-plane'], ['received', `Received (${received.filter((r) => !isClosed(r)).length})`, 'fa-inbox']]} active={subTab} onChange={setSubTab} />
      {waitingOnMe > 0 && subTab === 'find' ? (<div class="note" style="background:#eff6ff;border-color:#bfdbfe;color:#1e40af;margin-bottom:0.75rem;"><i class="fas fa-bolt"></i> {waitingOnMe} negotiation{waitingOnMe > 1 ? 's need' : ' needs'} your response. Check Sent and Received.</div>) : null}
      <div hidden={subTab !== 'find'}><FindClubs ctx={ctx} onSelect={onSelectClub} /></div>
      {subTab === 'sent' ? list('Sent Match Requests', 'fa-paper-plane', 'sent', sent) : null}
      {subTab === 'received' ? list('Received Match Requests', 'fa-inbox', 'received', received) : null}
      {m?.type === 'form' ? (<MatchRequestModal key={`${refOf(m.editing) || 'new'}-${m.editing?.revision || 0}`} ctx={ctx} club={m.club} editing={m.editing} mode={m.mode}
        onClose={() => setModal(null)} onDone={() => { setModal(null); if (!m.editing) setSubTab('sent'); ctx.scrollTop(); }} />) : null}
      {m?.type === 'accept' || m?.type === 'decline' ? (<ResponseModal key={refOf(m.request)} kind={m.type} request={m.request} mode={m.mode} clubId={clubId} error={errors[refOf(m.request)]}
        onClose={() => setModal(null)} onTopUp={ctx.topUp}
        onSubmit={async (d) => { const ok = m.type === 'accept' ? await accept(m.request, m.mode, d) : await decline(m.request, d); if (ok) setModal(null); return ok; }} />) : null}
    </div>);
}
