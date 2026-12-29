// @ts-nocheck — ported from the original EnejiStats club Match Centre; logic preserved line for line.
/** Club Match Centre logic — schema, negotiation and canonical-match helpers, pricing quote, directory search and geography hooks. */
import { useState, useEffect } from 'preact/hooks';
import { apiCall } from '../../api';

/* ═══════════════════════════════════════════════════════════
   CONFIG & STATIC SCHEMA
═══════════════════════════════════════════════════════════ */
export const CLUBS_PER_PAGE = 12;
export const PHONE_PATTERN = '^(0[7-9][0-1][0-9]{8}|234[7-9][0-1][0-9]{8})$';
export const DEFAULT_REGION_LABEL = 'State / Region';
export const DEFAULT_SUBREGION_LABEL = 'LGA / Local Area';
export const GEO_DEFAULT = { venue_country: 'Nigeria', venue_country_code: 'NG', venue_state: '', venue_lga: '', venue_city: '' };

// Operations is the main page; Competitions lives beside the other operations sub-tabs.
export const OPS_TABS = [
  ['stats-tracking', 'Stats Tracking', 'fa-satellite-dish'],
  ['match-requests', 'Match Requests', 'fa-handshake'],
  ['matchday-lineup', 'Matchday Lineup', 'fa-people-group'],
  ['competitions', 'Competitions', 'fa-trophy'],
];
export const OPS_KEYS = OPS_TABS.map(([k]) => k);

export const STATS_TRACKING_OPTIONS = [
  ['club_only', 'Club-level Stats Only'], ['club_and_players', 'Club + Selected Players'],
  ['player_only', 'Selected Players Only'],
];
export const MATCH_REQUEST_TRACKING_OPTIONS = [
  ['club_and_players', 'Club + Players Stats Tracking'], ['club_only', 'Club Stats Only'], ['no_tracking', 'No Tracking'],
];
export const MATCH_TYPES = [['League', 'League Match'], ['Cup', 'Cup Match'], ['Friendly', 'Friendly'], ['Playoff', 'Playoff'], ['Tournament', 'Tournament']];
export const CLUB_CATEGORIES = [
  ['Professional', 'Professional'], ['Semi-Professional', 'Semi-Professional'], ['Academy', 'Academy'],
  ['University', 'University'], ['Local', 'Local Teams'],
];
export const CLUB_METRICS = [
  ['possession', 'Possession (%)', 100], ['short_passes', 'Short passes', 1000], ['long_passes', 'Long passes', 1000],
  ['goals_scored', 'Goals scored', 20], ['goals_conceded', 'Goals conceded', 20], ['win_rate', 'Win rate (%)', 100],
];
export const emptyMetricFilters = () => Object.fromEntries(CLUB_METRICS.flatMap(([k]) => [[`${k}_min`, ''], [`${k}_max`, '']]));

/* ── Club card numbers: whatever is being filtered is always shown first ── */
const pctText = (v) => `${Math.round(v * 10) / 10}%`;
const numText = (v) => String(Math.round(v * 100) / 100);
/** Short label and formatter for each number a club card can show. Unknown keys still render with a readable label. */
export const CARD_METRIC_VIEW = {
  matches_played: ['Played', (v) => String(Math.round(v))],
  win_rate: ['Win rate', pctText],
  goals_scored: ['Scored', numText],
  goals_conceded: ['Conceded', numText],
  possession: ['Possession', pctText],
  short_passes: ['Short passes', numText],
  long_passes: ['Long passes', numText],
};
export const CARD_DEFAULT_METRICS = ['matches_played', 'win_rate', 'goals_scored', 'goals_conceded'];
export const CARD_MIN_CELLS = 4;
/** A club's value for one metric, or null when nothing has been recorded. */
export const metricOf = (club, key) => {
  const raw = club?.metrics?.[key];
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};
/** Metric keys that currently have a minimum or maximum set, in the order of the filter panel. */
export const activeMetricKeys = (filters) => uniq(Object.keys(filters || {})
  .filter((k) => /_(min|max)$/.test(k) && filters[k] !== '' && filters[k] != null)
  .map((k) => k.replace(/_(min|max)$/, '')));
/** The cells a club card shows: every filtered metric first, then the usual ones up to the minimum number of cells. */
export const cardMetricCells = (club, filters) => {
  const active = activeMetricKeys(filters);
  const keys = [...active, ...CARD_DEFAULT_METRICS.filter((k) => !active.includes(k))].slice(0, Math.max(CARD_MIN_CELLS, active.length));
  return keys.map((key) => {
    const [label, format] = CARD_METRIC_VIEW[key] || [cap(humanize(key)), numText];
    const value = metricOf(club, key);
    const min = filters?.[`${key}_min`], max = filters?.[`${key}_max`];
    const filtered = active.includes(key);
    const range = !filtered ? '' : min !== '' && max !== '' ? `${min} to ${max}` : min !== '' ? `${min} or more` : `${max} or less`;
    return { key, label, text: value == null ? '—' : format(value), empty: value == null, filtered, range };
  });
};

export const REQUEST_FILTERS = [['all', 'All'], ['your_turn', 'Your turn'], ['waiting', 'Waiting'], ['accepted', 'Accepted'], ['closed', 'Declined / cancelled']];
export const STATUS_BADGES = { approved: 'green', completed: 'green', accepted: 'green', rejected: 'red', cancelled: 'red', modified: 'blue' };

/* ═══════════════════════════════════════════════════════════
   HELPERS
═══════════════════════════════════════════════════════════ */
export const clsx = (...parts) => parts.filter(Boolean).join(' ');
export const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
export const idOf = (o) => o?._id || o?.id;
export const refOf = (r) => r?.reference_id || r?.request_id || r?.id || r?._id;
export const normStatus = (s) => { const v = String(s || 'pending').toLowerCase(); return v === 'declined' ? 'rejected' : v === 'canceled' ? 'cancelled' : v; };
export const playerRows = (r) => (r?.player_requests?.length ? r.player_requests : r?.player_request_states) || [];
export const clubIdOf = (c) => c?.club_id || c?.user_id || c?._id;
export const asList = (data, key) => (Array.isArray(data) ? data : (data && data[key]) || []);
export const hideOnError = (e) => { e.target.style.display = 'none'; };
export const humanize = (s) => (s || '—').replace(/_/g, ' ');
export const statusBadgeClass = (s) => `badge badge-${STATUS_BADGES[String(s || '').toLowerCase()] || 'yellow'}`;
export const uniq = (list) => list.filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
export const fmtDate = (d) => {
  if (!d) return '—';
  try { return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); } catch (e) { return d; }
};

export const slotMs = (d, t) => (d ? new Date(`${String(d).slice(0, 10)}T${String(t || '00:00').slice(0, 5)}:00`).getTime() : NaN);
export const todayStr = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
export const kickoffOf = (o) => slotMs(o?.date || o?.match_date || o?.matchDate, o?.time || o?.match_time || o?.matchTime);
export const isPast = (o, now = Date.now()) => { const k = kickoffOf(o); return Number.isFinite(k) && k <= now; };
export const koNum = (o) => { const k = kickoffOf(o); return Number.isFinite(k) ? k : 0; };
/** Keeps one entry per key; `prefer(a, b)` true keeps a. Without it the later entry wins. */
export const dedupeBy = (list, keyFn, prefer) => {
  const map = new Map();
  (list || []).forEach((x, i) => {
    const k = keyFn(x); const key = k == null || k === '' ? `__${i}` : k; const prev = map.get(key);
    map.set(key, prev && prefer && !prefer(x, prev) ? prev : x);
  });
  return [...map.values()];
};
export function useNow(ms = 30000) {
  const [n, setN] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setN(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return n;
}

/* ═══ NEGOTIATION HELPERS ═══ */
export const NEG_KEYS = ['match_date', 'match_time', 'venue_country_code', 'venue_country', 'venue_state', 'venue_region', 'venue_province', 'venue_county', 'venue_lga', 'venue_subregion', 'venue_city', 'venue_address', 'venue_detailed_address', 'team_position', 'notes'];
export const flip = (p) => (p === 'home' ? 'away' : p === 'away' ? 'home' : p);
export const posLabel = (p) => (p === 'home' ? 'Home Team' : p === 'away' ? 'Away Team' : '—');
export const termsOf = (r) => ({
  match_date: String(r.match_date || r.matchDate || '').slice(0, 10), match_time: String(r.match_time || r.matchTime || '').slice(0, 5),
  venue_country_code: r.venue_country_code || '', venue_country: r.venue_country || '',
  venue_state: r.venue_state || r.state || '', venue_region: r.venue_region || r.region || '', venue_region_label: r.venue_region_label || r.region_label || DEFAULT_REGION_LABEL,
  venue_province: r.venue_province || r.province || '', venue_county: r.venue_county || r.county || '',
  venue_lga: r.venue_lga || r.lga || r.local_area || '', venue_subregion: r.venue_subregion || r.subregion || '', venue_subregion_label: r.venue_subregion_label || r.subregion_label || DEFAULT_SUBREGION_LABEL,
  venue_city: r.venue_city || r.city || '', venue_address: r.venue_address || '', venue_detailed_address: r.venue_detailed_address || '', team_position: r.team_position || '', notes: r.notes || '',
});
export const diffTerms = (a, b) => NEG_KEYS.filter((k) => String(a[k] || '').trim() !== String(b[k] || '').trim());
export const changedKeys = (r) => (Array.isArray(r.changed_fields) ? r.changed_fields : r.previous_terms ? diffTerms(termsOf(r), termsOf(r.previous_terms)) : []);
export const iRequested = (r, clubId, mode) => (r.requesting_club_id ? String(r.requesting_club_id) === String(clubId) : mode === 'sent');
export const oppIdOf = (r, mine) => (mine ? r.requested_club_id : r.requesting_club_id);
export const oppNameOf = (r, mine) => (mine ? r.opponent_club_name || r.requested_club_name : r.requesting_club_name || r.requestingClub) || 'Opponent';
export const detailKeys = (mine) => (mine ? ['jersey_color', 'contact_phone'] : ['opponent_jersey_color', 'opponent_contact_phone']);
export const sideView = (r, mine) => {
  const req = { jersey: r.jersey_color, phone: r.contact_phone }, opp = { jersey: r.opponent_jersey_color, phone: r.opponent_contact_phone };
  return mine ? { me: req, them: opp } : { me: opp, them: req };
};
/** Whose move it is. Server `awaiting_club_id` wins; legacy fallback keeps older records working. */
export const isMyTurn = (r, clubId, mode) => {
  const s = normStatus(r.status);
  if (!['pending', 'modified'].includes(s)) return false;
  if (r.awaiting_club_id) return String(r.awaiting_club_id) === String(clubId);
  return mode === 'received' ? s === 'pending' : s === 'modified';
};
export const isOpenThread = (r) => ['pending', 'modified'].includes(normStatus(r.status));
export const isAccepted = (r) => ['accepted', 'approved', 'confirmed', 'completed', 'match_created'].includes(normStatus(r.status));
export const isClosed = (r) => ['rejected', 'cancelled'].includes(normStatus(r.status));

/* ═══ CANONICAL MATCH HELPERS ═══ */
/** A response, error body or request record, plus the wrappers the API may nest its fields in. */
export const boxesOf = (d) => [d, d?.data, d?.detail, d?.request, d?.match_request].filter((x) => x && typeof x === 'object');
export const matchOf = (d) => {
  let id = '', details = {};
  boxesOf(d).forEach((b) => {
    const m = [b.match, b.canonical_match, b.match_details].find((x) => x && typeof x === 'object');
    if (m) details = { ...m, ...details };
    id = id || b.match_id || b.canonical_match_id || m?.match_id || m?._id || m?.id || '';
  });
  return { id: String(id), details };
};
export const saysAlreadyAccepted = (d, message) => boxesOf(d).some((b) => b.already_accepted || /already.{0,20}accepted/i.test(`${b.code || ''} ${b.message || ''}`.replace(/_/g, ' ')))
  || /already.{0,20}accepted/i.test(message || '');
/** Error text when a 2xx response still reports that no match was created; otherwise ''. */
export const matchFailureOf = (d) => {
  const boxes = boxesOf(d);
  const pick = (keys) => boxes.flatMap((b) => keys.map((k) => b[k])).find((v) => typeof v === 'string' && v);
  const failed = boxes.some((b) => b.match_created === false || b.match_error || b.materialisation_error || b.materialization_error || b.materialisation_failed || b.materialization_failed)
    || (boxes.some((b) => b.success === false) && !(saysAlreadyAccepted(d) && matchOf(d).id));
  if (!failed) return '';
  return pick(['match_error', 'materialisation_error', 'materialization_error', 'message', 'detail', 'error']) || 'The match could not be created. Please try again.';
};
/** Declined / cancelled / expired / past-kickoff threads never reach the UI; one card per reference and per opponent+slot. */
export const cleanThreads = (list, now, clubId, mode) => {
  const live = (list || []).filter((r) => normStatus(r.status) !== 'expired' && !isPast(r, now));
  const rev = (a, b) => (+a.revision || 0) >= (+b.revision || 0);
  const byRef = dedupeBy(live, (r) => refOf(r), rev);
  const slotKey = (r) => { const t = termsOf(r); return `${oppIdOf(r, iRequested(r, clubId, mode))}|${t.match_date}|${t.match_time}`; };
  return dedupeBy(byRef.filter(isOpenThread), slotKey, rev).concat(byRef.filter((r) => !isOpenThread(r))).sort((a, b) => koNum(a) - koNum(b));
};

// Capitalises each word's first letter without lowering acronyms.
export const properCase = (v) => String(v ?? '').replace(/_/g, ' ').replace(/(^|[\s\-\/(])([a-zà-ÿ])/g, (m, gap, ch) => gap + ch.toUpperCase());
export const normPhone = (v) => String(v || '').replace(/[\s()-]/g, '').replace(/^\+/, '');
export const onInvalidField = (toast) => (e) => {
  const label = e.target.closest('label, .field, .form-group')?.textContent?.trim().split('\n')[0] || e.target.placeholder || 'a required field';
  toast(`Please check ${label.slice(0, 60)}: ${e.target.validationMessage}`, 'error');
};
export const jsonBody = (method, data) => ({ method, body: JSON.stringify(data) });

export const pidOf = (p, i) => p._id || p.player_id || p.id || i;
export const playerLevelOf = (p) => p?.level || p?.player_level || p?.category || p?.player_category || '';
export const clubLevelOf = (c) => c?.club_category || c?.club_level || c?.category || c?.level || '';

/** Token cost comes entirely from the backend pricing module (full price, no discount). */
export function useTrackingQuote({ enabled, clubId, trackingType, playerIds = [], playerCount = 0, heatmap = false, matchId = '' }) {
  const key = JSON.stringify([trackingType, playerIds, playerCount, heatmap, matchId]);
  const [state, setState] = useState({ ready: false, error: '', cost: 0, lines: [], notice: '', key: '' });
  useEffect(() => {
    if (!enabled || !trackingType) { setState({ ready: false, error: '', cost: 0, lines: [], notice: '', key }); return undefined; }
    let alive = true;
    setState((st) => ({ ...st, ready: false, error: '' }));
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ tracking_type: trackingType, player_count: playerCount, player_ids: playerIds.join(','), heatmap });
        // With the match named, the server credits player places already paid for with the match request.
        if (matchId) params.set('match_id', matchId);
        const d = await apiCall(`/club/${clubId}/tracking-quote?${params}`);
        if (alive) setState({ ready: true, error: '', cost: Number(d.total) || 0, lines: d.lines || [], notice: d.notice || '', key });
      } catch (e) {
        if (alive) setState({ ready: false, error: e?.message || 'Could not load token cost', cost: 0, lines: [], notice: '', key });
      }
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [key, enabled]);
  const fresh = state.key === key;
  return { ready: fresh && state.ready, error: fresh ? state.error : '', cost: fresh ? state.cost : 0, lines: fresh ? state.lines : [], notice: fresh ? state.notice : '' };
}

/* ── Match-request stats: each club chooses and pays for its own stats request ── */
export const MATCH_STATS_DEFAULTS = {
  options: [
    { value: 'club_and_players', label: 'Club + Players', description: 'Team statistics and individual player statistics.', needs_players: true },
    { value: 'player_only', label: 'Players Only', description: 'Individual player statistics, no team statistics.', needs_players: true },
    { value: 'club_only', label: 'Club Only', description: 'Team statistics only.', needs_players: false },
    { value: 'no_tracking', label: 'No Stats', description: 'No statistics for your team. No stats charge.', needs_players: false },
  ],
  min_players: 6,
  max_players: 26,
};
let statsOptionsCache = null;
/** The stats choices and player limits, read once from the server (built-in values are used until it answers). */
export function useMatchStatsOptions(clubId) {
  const [config, setConfig] = useState(statsOptionsCache || MATCH_STATS_DEFAULTS);
  useEffect(() => {
    if (statsOptionsCache || !clubId) return undefined;
    let alive = true;
    apiCall(`/club/${clubId}/match-requests/stats-options`).then((d) => {
      if (!Array.isArray(d?.options) || !d.options.length) return;
      statsOptionsCache = { options: d.options, min_players: +d.min_players || MATCH_STATS_DEFAULTS.min_players, max_players: +d.max_players || MATCH_STATS_DEFAULTS.max_players };
      if (alive) setConfig(statsOptionsCache);
    }).catch(() => {});
    return () => { alive = false; };
  }, [clubId]);
  return config;
}
export const statsNeedsPlayers = (config, kind) => !!(config.options.find((o) => o.value === kind) || {}).needs_players;
/** '' when the choice is complete, otherwise what is still missing. */
export const statsChoiceProblem = (config, kind, count) => {
  if (!kind) return 'Choose your stats request (or No Stats).';
  if (!statsNeedsPlayers(config, kind)) return '';
  const n = Number(count);
  if (!Number.isInteger(n) || n < config.min_players || n > config.max_players) return `Choose between ${config.min_players} and ${config.max_players} players to be tracked.`;
  return '';
};
/** "Club + Players · 11 players" for one side's stored choice. */
export const statsChoiceLabel = (config, choice, pending = 'Not chosen yet') => {
  if (!choice || !choice.chosen) return pending;
  const kind = choice.tracking_type === 'none' ? 'no_tracking' : choice.tracking_type;
  const label = (config.options.find((o) => o.value === kind) || {}).label || cap(String(kind || '').replace(/_/g, ' '));
  return +choice.player_count ? `${label} · ${choice.player_count} players` : label;
};
/** Each side's stats choice as this club sees it. Older rows only carry the requester's tracking type. */
export const statsOf = (r, mine) => {
  if (r?.stats?.mine) return r.stats;
  const req = { chosen: r?.tracking_type != null && r.tracking_type !== '', tracking_type: r?.tracking_type || 'no_tracking', player_count: +r?.player_count || 0 };
  const opp = { chosen: r?.opponent_tracking_type != null && r.opponent_tracking_type !== '', tracking_type: r?.opponent_tracking_type || 'no_tracking', player_count: +r?.opponent_player_count || 0 };
  return mine ? { mine: req, theirs: opp } : { mine: opp, theirs: req };
};

/**
 * What sending, accepting or changing a match request costs this club, priced by the server:
 * the request / acceptance fee plus its own stats choice, less whatever it has already reserved.
 */
export function useMatchRequestQuote({ enabled, clubId, trackingType, playerCount = 0, requestId = '' }) {
  const key = JSON.stringify([trackingType, playerCount, requestId]);
  const blank = { ready: false, error: '', total: 0, due: 0, released: 0, reserved: 0, balance: 0, balanceAfter: 0, sufficient: true, shortfall: 0, lines: [], key: '' };
  const [state, setState] = useState(blank);
  useEffect(() => {
    if (!enabled || !trackingType) { setState({ ...blank, key }); return undefined; }
    let alive = true;
    setState((st) => ({ ...st, ready: false, error: '' }));
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ tracking_type: trackingType, player_count: String(playerCount || 0) });
        if (requestId) params.set('request_id', requestId);
        const d = await apiCall(`/club/${clubId}/match-requests/quote?${params}`);
        if (alive) setState({
          ready: true, error: '', total: +d.total || 0, due: +d.due || 0, released: +d.released || 0, reserved: +d.reserved || 0,
          balance: +d.balance || 0, balanceAfter: +d.balance_after || 0, sufficient: d.sufficient !== false, shortfall: +d.shortfall || 0, lines: d.lines || [], key,
        });
      } catch (e) {
        if (alive) setState({ ...blank, error: e?.message || 'Could not load token cost', key });
      }
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [key, enabled]);
  return state.key === key ? state : { ...blank, key };
}

/* ═══════════════════════════════════════════════════════════
   CANONICAL DIRECTORY (built in — countries, regions, subregions, venues, clubs)
   Read-only public APIs. Geography is cached; searches are always live.
═══════════════════════════════════════════════════════════ */
export const Dir = (function () {
  const cache = new Map();
  const up = (c) => String(c || '').toUpperCase();
  const fetchJson = async (url) => {
    const r = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`Directory request failed (${r.status})`);
    return r.json();
  };
  const cached = async (url) => {
    if (cache.has(url)) return cache.get(url);
    const p = fetchJson(url);
    cache.set(url, p);
    try { return await p; } catch (e) { cache.delete(url); throw e; }
  };
  return {
    countries: () => cached('/api/public/countries'),
    regions: (code) => cached(`/api/public/countries/${encodeURIComponent(up(code))}/regions`),
    subregions: (code, region) => cached(`/api/public/countries/${encodeURIComponent(up(code))}/regions/${encodeURIComponent(region)}/subregions`),
    venues: (q, limit = 30) => fetchJson(`/api/public/venues?${new URLSearchParams({ search: q, limit })}`),
    // The club directory filters on `q`; `search` is kept for older deployments.
    clubs: (q, limit = 30) => fetchJson(`/api/public/clubs?${new URLSearchParams({ q, search: q, limit })}`),
  };
})();

export const dirNorm = (v) => String(v || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Maps a raw venue/club record from the directory to one predictable shape. */
export const normalizeDirRow = (kind) => (raw) => {
  const r = raw || {};
  const region = r.region || r.state || r.province || r.county || '';
  const base = {
    kind, raw: r,
    country: r.country || r.country_name || r.venue_country || '',
    country_code: r.country_code || r.country_iso || r.venue_country_code || '',
    state: r.state || '', region, province: r.province || '', county: r.county || '',
    lga: r.lga || r.local_area || '', subregion: r.subregion || r.district || '',
    city: r.city || r.town || '',
    region_label: r.region_label || r.venue_region_label || '', subregion_label: r.subregion_label || r.venue_subregion_label || '',
  };
  if (kind === 'venue') {
    return {
      ...base,
      id: r.venue_id || r.id || r._id || '',
      name: r.venue_name || r.name || r.stadium_name || r.stadium || '',
      address: r.full_address || r.detailed_address || r.venue_detailed_address || r.address || r.venue_address || '',
      type: r.venue_type || r.field_type || r.pitch_type || '',
      capacity: r.capacity ?? r.venue_capacity ?? null,
      lat: r.gps_lat ?? r.latitude ?? null, lng: r.gps_lng ?? r.longitude ?? null,
    };
  }
  return {
    ...base,
    id: r.club_id || r.id || r._id || '',
    name: r.club_name || r.name || r.team_name || '',
    category: r.club_category || r.category || r.club_level || r.level || '',
    ground: r.home_ground || r.venue_name || r.stadium || '',
    address: r.detailed_address || r.address || '',
  };
};
export const dirLocation = (r) => uniq([r.city, r.lga || r.subregion, r.state || r.region || r.province || r.county, r.country]).join(' · ');

/** Keeps only rows whose name (or location/address) contains the typed text; best matches first. */
export const searchRows = (list, kind, q, excludeId) => {
  const nq = dirNorm(q);
  if (!nq) return [];
  return (list || []).map(normalizeDirRow(kind))
    .filter((r) => r.name && (!excludeId || String(r.id) !== String(excludeId)))
    .map((r) => {
      const nn = dirNorm(r.name);
      const others = [r.city, r.lga, r.subregion, r.state, r.region, r.province, r.county, r.country, r.address, r.type, r.ground, r.category];
      const score = nn.startsWith(nq) ? 0 : nn.includes(nq) ? 1 : others.some((f) => dirNorm(f).includes(nq)) ? 2 : -1;
      return { r, score };
    })
    .filter((x) => x.score >= 0)
    .sort((a, b) => a.score - b.score || a.r.name.localeCompare(b.r.name))
    .map((x) => x.r);
};

/** Loads regions/subregions for a country (and region) with stale-response protection. */
export function useGeo(countryCode, region) {
  const [geo, setGeo] = useState({ regions: [], regionLabel: DEFAULT_REGION_LABEL, subregions: [], subregionLabel: DEFAULT_SUBREGION_LABEL });

  useEffect(() => {
    if (!countryCode) { setGeo((g) => ({ ...g, regions: [], regionLabel: DEFAULT_REGION_LABEL })); return undefined; }
    let alive = true;
    Dir.regions(countryCode)
      .then((d) => alive && setGeo((g) => ({ ...g, regions: d.regions || [], regionLabel: d.region_label || DEFAULT_REGION_LABEL })))
      .catch(() => alive && setGeo((g) => ({ ...g, regions: [] })));
    return () => { alive = false; };
  }, [countryCode]);

  useEffect(() => {
    if (!countryCode || !region) { setGeo((g) => ({ ...g, subregions: [], subregionLabel: DEFAULT_SUBREGION_LABEL })); return undefined; }
    let alive = true;
    Dir.subregions(countryCode, region)
      .then((d) => alive && setGeo((g) => ({ ...g, subregions: d.subregions || [], subregionLabel: d.subregion_label || DEFAULT_SUBREGION_LABEL })))
      .catch(() => alive && setGeo((g) => ({ ...g, subregions: [] })));
    return () => { alive = false; };
  }, [countryCode, region]);

  return geo;
}

/** Form state helper: returns [form, patch, reset]. */
export function useForm(initial) {
  const [form, setForm] = useState(initial);
  const patch = (changes) => setForm((f) => ({ ...f, ...changes }));
  return [form, patch, setForm];
}

/* ── Match request form: what is filled in automatically ── */
/** A club's home ground (from the club search or the form defaults) as venue_* form values. Registered grounds lock the location fields. */
export const venueToForm = (v) => {
  const region = v.venue_region || v.venue_state || v.venue_province || '';
  const registered = !!(v.venue_registered && v.venue_id);
  return {
    venue_locked: registered, venue_id: registered ? v.venue_id : '',
    venue_name: v.venue_name || '', venue_address: v.venue_name || '', venue_detailed_address: v.venue_detailed_address || '',
    venue_country: v.venue_country || '', venue_country_code: String(v.venue_country_code || '').toUpperCase(),
    venue_state: v.venue_state || region, venue_region: region, venue_province: v.venue_province || '', venue_county: '',
    venue_lga: v.venue_lga || '', venue_subregion: v.venue_lga || '', venue_city: v.venue_city || '',
    venue_type: v.venue_type || '', venue_capacity: v.venue_capacity ?? null, venue_gps_lat: null, venue_gps_lng: null,
    venue_region_label: DEFAULT_REGION_LABEL, venue_subregion_label: DEFAULT_SUBREGION_LABEL,
  };
};
/** Location of a club or venue as one line, most local first. */
export const placeLine = (...parts) => uniq(parts.map((p) => String(p || '').trim())).join(', ');

const formDefaultsCache = new Map();
/** This club's own identity, kit colour, contact number and home ground, read once per session for the match request forms. */
export function useMatchFormDefaults(clubId) {
  const [value, setValue] = useState(null);
  useEffect(() => {
    if (!clubId) return undefined;
    let alive = true;
    if (!formDefaultsCache.has(clubId)) {
      const pending = apiCall(`/club/${clubId}/match-requests/form-defaults`);
      formDefaultsCache.set(clubId, pending);
      pending.catch(() => formDefaultsCache.delete(clubId));
    }
    formDefaultsCache.get(clubId).then((d) => { if (alive) setValue(d || null); }).catch(() => {});
    return () => { alive = false; };
  }, [clubId]);
  return value;
}
