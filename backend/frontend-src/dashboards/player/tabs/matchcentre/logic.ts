// @ts-nocheck — ported from the original EnejiStats dashboard; logic preserved line for line.
/**
 * Match Centre — pure logic: configuration, kickoff/timezone and request-window rules,
 * the canonical club/venue directory, fixture identity and the stats-request form model.
 * The request window mirrors the server rule in submit_stats_request (24h to 3h before kickoff).
 */
import { directoryApi } from '../../api';
import { POSITION_CODES, positionCode, positionName, profilePositions } from '../../lib/positions';

/* ═══════════════════════════════════════════════════════════
   CONFIG
═══════════════════════════════════════════════════════════ */
export const API_BASE = '/api';
export const RESULTS_PER_PAGE = 20;
export const DEFAULT_TZ = 'Africa/Lagos';
export const DEFAULT_COUNTRY = { name: 'Nigeria', code: 'NG' };
export const DEFAULT_REGION_LABEL = 'State / Region';
export const DEFAULT_SUBREGION_LABEL = 'LGA / District';
/* The server accepts player stats requests only this many hours before kickoff (see submit_stats_request). */
export const WINDOW_MIN_H = 3;
export const WINDOW_MAX_H = 24;
/* 080xxxxxxxx / 2348xxxxxxxxx, or any international number in E.164 form. */
export const PHONE_RE = /^(0[7-9][0-1][0-9]{8}|[1-9][0-9]{7,14})$/;
export const PHONE_INPUT_PATTERN = '^[+0-9][0-9 \\-]{9,19}$';
export const DISMISS_KEY = 'enejistats-dismissed-matchday-selections';
export const PREFILL_KEY = 'enejistats-player-stats-prefill';
export const UNATTACHED = ['', 'unattached', 'none', 'n/a', 'free agent', 'free-agent'];
export const DEAD_SELECTION_STATUSES = ['withdrawn', 'unpublished', 'cancelled', 'canceled', 'draft', 'archived', 'deleted', 'expired', 'revoked'];
export const DEAD_REQUEST_STATUSES = ['cancelled', 'rejected'];
export const PENDING_REQUEST_STATUSES = ['pending', 'submitted', 'under review', 'under_review', 'assigned'];

export const MATCH_TYPES = [['League', 'League Match'], ['Cup', 'Cup Match'], ['Friendly', 'Friendly'], ['Playoff', 'Playoff'], ['Tournament', 'Tournament']];
/** Position codes offered for "position in this match" (lib/positions.ts): LB, LCB, CM, ST … grouped Goalkeeper → Attacker. */
export const POSITIONS = POSITION_CODES.map((code) => [code, `${code} — ${positionName(code)}`]);
export const SQUAD_ROLES = [['starter', 'Starting XI'], ['substitute', 'Substitute'], ['tbc', 'To be confirmed']];
export const TIMEZONES = [
  ['Africa/Lagos', 'West Africa (Lagos)'], ['Africa/Accra', 'Ghana (Accra)'], ['Africa/Abidjan', 'Côte d’Ivoire (Abidjan)'],
  ['Africa/Nairobi', 'East Africa (Nairobi)'], ['Africa/Johannesburg', 'South Africa (Johannesburg)'], ['Africa/Cairo', 'Egypt (Cairo)'],
  ['Africa/Casablanca', 'Morocco (Casablanca)'], ['Europe/London', 'United Kingdom (London)'], ['Europe/Paris', 'Central Europe (Paris)'],
  ['America/New_York', 'US Eastern (New York)'], ['Asia/Dubai', 'Gulf (Dubai)'],
];
export const COUNTRY_TZ = { NG: 'Africa/Lagos', GH: 'Africa/Accra', CI: 'Africa/Abidjan', KE: 'Africa/Nairobi', ZA: 'Africa/Johannesburg', EG: 'Africa/Cairo', MA: 'Africa/Casablanca', GB: 'Europe/London', FR: 'Europe/Paris', US: 'America/New_York', AE: 'Asia/Dubai' };
export const STATUS_BADGES = { approved: 'green', completed: 'green', accepted: 'green', rejected: 'red', cancelled: 'red', assigned: 'blue', modified: 'blue' };

/* ═══════════════════════════════════════════════════════════
   GENERIC HELPERS
═══════════════════════════════════════════════════════════ */
export const lc = (v) => String(v || '').trim().toLowerCase();
export const clsx = (...parts) => parts.filter(Boolean).join(' ');
export const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
export const uniq = (list) => list.filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
export const asList = (data, ...keys) => {
  if (Array.isArray(data)) return data;
  for (const k of keys) if (Array.isArray(data?.[k])) return data[k];
  return [];
};
export const titleCase = (s) => String(s || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
export const statusBadgeClass = (s) => `badge badge-${STATUS_BADGES[lc(s)] || 'yellow'}`;
export const fmtDate = (d) => {
  if (!d) return '—';
  try { return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); } catch (e) { return d; }
};
export const fmtWhen = (ms) => {
  try { return new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
};
export const fmtDuration = (ms) => {
  const mins = Math.max(0, Math.floor(ms / 60000));
  const d = Math.floor(mins / 1440), hr = Math.floor((mins % 1440) / 60), mn = mins % 60;
  return d > 0 ? `${d}d ${hr}h` : hr > 0 ? `${hr}h ${mn}m` : `${mn}m`;
};
export const todayStr = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
/** Keeps one entry per key; `prefer(a, b)` true keeps a, otherwise the later entry wins. */
export const dedupeBy = (list, keyFn, prefer) => {
  const map = new Map();
  (list || []).forEach((x, i) => {
    const k = keyFn(x); const key = k == null || k === '' ? `__${i}` : k; const prev = map.get(key);
    map.set(key, prev && prefer && !prefer(x, prev) ? prev : x);
  });
  return [...map.values()];
};
export const normalizePhone = (v) => {
  let s = String(v || '').trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('+')) s = s.slice(1); else if (s.startsWith('00')) s = s.slice(2);
  if (s.startsWith('2340')) s = `234${s.slice(4)}`;
  return s;
};

/* ═══════════════════════════════════════════════════════════
   PLAYER IDENTITY
═══════════════════════════════════════════════════════════ */
export const playerClubName = (p) => { const n = String(p?.current_club || p?.club_name || p?.club || '').trim(); return UNATTACHED.includes(n.toLowerCase()) ? '' : n; };
export const playerClubId = (p) => String(p?.club_id || p?.current_club_id || '');
/* Must match the server (_player_pricing_level): playing_category, then category, then player_level, defaulting to "local". */
export const playerLevelOf = (p) => lc(p?.playing_category || p?.category || p?.player_level) || 'local';
export const playerFullName = (p) => `${p?.firstName || p?.first_name || ''} ${p?.lastName || p?.last_name || ''}`.trim();

/* ═══════════════════════════════════════════════════════════
   KICKOFF, TIMEZONE & REQUEST-WINDOW LOGIC
   Kickoff is read in the match's own timezone (the server's rule), never the browser's.
═══════════════════════════════════════════════════════════ */
export const tzOffsetMs = (utcMs, tz) => {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const p = Object.fromEntries(dtf.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(utcMs / 1000) * 1000;
  } catch (e) { return null; }
};
export const zonedToUtcMs = (dateStr, timeStr, tz) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || '').trim());
  const t = /^(\d{1,2}):(\d{2})/.exec(String(timeStr || '00:00').trim());
  if (!m || !t) return NaN;
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2], 0);
  const zone = String(tz || DEFAULT_TZ).trim() || DEFAULT_TZ;
  const off = tzOffsetMs(naive, zone) ?? tzOffsetMs(naive, DEFAULT_TZ) ?? 3600000;
  const guess = naive - off;
  return naive - (tzOffsetMs(guess, zone) ?? off);
};
/** Kickoff instant in ms. A fixture with no time stays "live" until the end of its date in the match timezone. */
export const kickoffMs = (date, time, tz) => (time ? zonedToUtcMs(date, time, tz) : zonedToUtcMs(date, '23:59', tz) + 59999);
/** open | early | closed | past | unknown — mirrors validate_stats_window(…, 3, 24) on the server. */
export const windowState = (date, time, tz, now = Date.now()) => {
  if (!date || !time) return { state: 'unknown' };
  const ko = zonedToUtcMs(date, time, tz);
  if (!Number.isFinite(ko)) return { state: 'unknown' };
  const hrs = (ko - now) / 36e5;
  if (hrs <= 0) return { state: 'past', ko };
  if (hrs > WINDOW_MAX_H) return { state: 'early', ko, opensAt: ko - WINDOW_MAX_H * 36e5 };
  if (hrs < WINDOW_MIN_H) return { state: 'closed', ko };
  return { state: 'open', ko, closesAt: ko - WINDOW_MIN_H * 36e5 };
};
/** Full sentence for the request form. */
export const windowMessage = (w, now) => ({
  open: { tone: 'green', icon: 'fa-circle-check', text: `Request window is open — it closes in ${fmtDuration(w.closesAt - now)} (${fmtWhen(w.closesAt)}).` },
  early: { tone: 'amber', icon: 'fa-hourglass-half', text: `Too early to submit. Player stats requests open ${WINDOW_MAX_H} hours before kickoff — in ${fmtDuration(w.opensAt - now)} (${fmtWhen(w.opensAt)}).` },
  closed: { tone: 'red', icon: 'fa-lock', text: `The request window has closed. Requests must be made at least ${WINDOW_MIN_H} hours before kickoff.` },
  past: { tone: 'red', icon: 'fa-ban', text: 'This match has already kicked off, so a stats request can no longer be made for it.' },
}[w.state] || { tone: 'blue', icon: 'fa-clock', text: `Player stats requests are accepted from ${WINDOW_MAX_H} down to ${WINDOW_MIN_H} hours before kickoff. Pick the match date and time to check the window.` });
/** Short chip for list cards. */
export const windowChip = (w, now) => ({
  open: { tone: 'green', icon: 'fa-circle-check', text: `Request window open · closes in ${fmtDuration(w.closesAt - now)}` },
  early: { tone: 'amber', icon: 'fa-hourglass-half', text: `Requests open in ${fmtDuration(w.opensAt - now)}` },
  closed: { tone: 'red', icon: 'fa-lock', text: 'Request window closed' },
  past: { tone: 'red', icon: 'fa-ban', text: 'Match already started' },
}[w.state] || { tone: 'grey', icon: 'fa-clock', text: 'Kickoff time to be confirmed' });

/* ═══════════════════════════════════════════════════════════
   CANONICAL DIRECTORY — clubs, venues and locations from the public FastAPI directory
═══════════════════════════════════════════════════════════ */
export const Dir = (() => {
  const svc = () => directoryApi;
  const names = (list, keys) => asList(list).map((x) => (typeof x === 'string' ? x : keys.map((k) => x?.[k]).find(Boolean) || '')).map((x) => String(x).trim()).filter(Boolean);
  return {
    countries: async () => asList(await svc().countries(), 'countries', 'data')
      .map((c) => ({ code: String(c.code || c.v || c.value || c.id || '').toUpperCase(), name: c.name || c.l || c.label || c.code || '' }))
      .filter((c) => c.code && c.name),
    regions: async (code) => {
      const d = await svc().regions(code);
      return { regions: names(asList(d, 'regions', 'states', 'data'), ['name', 'state', 'region', 'label']), label: d?.region_label || DEFAULT_REGION_LABEL };
    },
    subregions: async (code, region) => {
      const d = await svc().subregions(code, region);
      return { subregions: names(asList(d, 'subregions', 'lgas', 'data'), ['name', 'lga', 'subregion', 'label']), label: d?.subregion_label || DEFAULT_SUBREGION_LABEL };
    },
    // Both parameter names are sent: the venue directory reads `search`, the club directory reads `q`.
    venues: (q, limit = 30) => svc().venues({ search: q, q, limit }),
    clubs: (q, limit = 30) => svc().clubs({ search: q, q, limit }),
  };
})();

export const dirNorm = (v) => String(v || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const dirLocation = (r) => uniq([r.city, r.lga || r.subregion, r.state || r.region || r.province || r.county, r.country]).join(' · ');
/** Maps a raw venue/club directory record to one predictable shape. */
export const normalizeDirRow = (kind) => (raw) => {
  const r = raw || {};
  const base = {
    kind, raw: r,
    country: r.country || r.country_name || r.venue_country || '', country_code: r.country_code || r.country_iso || r.venue_country_code || '',
    state: r.state || '', region: r.region || r.state || r.province || r.county || '', province: r.province || '', county: r.county || '',
    lga: r.lga || r.local_area || '', subregion: r.subregion || r.district || '', city: r.city || r.town || '',
    region_label: r.region_label || r.venue_region_label || '', subregion_label: r.subregion_label || r.venue_subregion_label || '',
  };
  return kind === 'venue'
    ? { ...base, id: r.venue_id || r.id || r._id || '', name: r.venue_name || r.name || r.stadium_name || r.stadium || '',
        address: r.full_address || r.detailed_address || r.venue_detailed_address || r.address || r.venue_address || '',
        type: r.venue_type || r.field_type || r.pitch_type || '', capacity: r.capacity ?? r.venue_capacity ?? null,
        lat: r.gps_lat ?? r.latitude ?? null, lng: r.gps_lng ?? r.longitude ?? null }
    : { ...base, id: r.club_id || r.id || r._id || '', name: r.club_name || r.name || r.team_name || '',
        category: r.club_category || r.category || r.club_level || r.level || '', ground: r.home_ground || r.venue_name || r.stadium || '',
        address: r.detailed_address || r.address || '' };
};
/** Keeps rows whose name (or location/address) contains the typed text; best matches first. */
export const searchRows = (list, kind, q, excludeId) => {
  const nq = dirNorm(q);
  if (!nq) return [];
  return (list || []).map(normalizeDirRow(kind))
    .filter((r) => r.name && (!excludeId || String(r.id) !== String(excludeId)))
    .map((r) => {
      const nn = dirNorm(r.name);
      const others = [r.city, r.lga, r.subregion, r.state, r.region, r.province, r.county, r.country, r.address, r.type, r.ground, r.category];
      return { r, score: nn.startsWith(nq) ? 0 : nn.includes(nq) ? 1 : others.some((f) => dirNorm(f).includes(nq)) ? 2 : -1 };
    })
    .filter((x) => x.score >= 0)
    .sort((a, b) => a.score - b.score || a.r.name.localeCompare(b.r.name))
    .map((x) => x.r);
};
export const fetchDirRows = async (kind, q) => {
  const data = await (kind === 'venue' ? Dir.venues(q) : Dir.clubs(q));
  return asList(data, kind === 'venue' ? 'venues' : 'clubs', 'results');
};

/* ═══════════════════════════════════════════════════════════
   FIXTURE IDENTITY, REQUESTS & MATCHDAY SELECTIONS
═══════════════════════════════════════════════════════════ */
/** One canonical shape for fixtures, selections and requests so they can be merged into a single match list. */
export const asFixture = (r) => ({
  ...r,
  match_id: String(r?.match_id || ''),
  match_date: String(r?.match_date || r?.matchDate || r?.date || '').slice(0, 10),
  match_time: String(r?.match_time || r?.matchTime || r?.time || '').slice(0, 5),
  match_timezone: r?.match_timezone || r?.timezone || DEFAULT_TZ,
  home_team: r?.home_team || r?.homeTeam || '',
  away_team: r?.away_team || r?.awayTeam || '',
});
export const teamsKey = (r) => [lc(r.home_team), lc(r.away_team)].sort().join('|');
export const sameMatch = (a, b) => (a.match_id && b.match_id && a.match_id === b.match_id)
  || (!!a.match_date && a.match_date === b.match_date && teamsKey(a) === teamsKey(b) && teamsKey(a) !== '|');
export const koOf = (r) => kickoffMs(r.match_date, r.match_time, r.match_timezone);

export const refOf = (r) => r?.reference_id || r?.request_id || r?._id || r?.id;
export const reqStatus = (r) => { const v = lc(r?.status || 'pending'); return v === 'declined' ? 'rejected' : v === 'canceled' ? 'cancelled' : v; };
export const isLiveRequest = (r) => !DEAD_REQUEST_STATUSES.includes(reqStatus(r));
export const findLiveRequest = (requests, probe) => { const p = asFixture(probe); return (requests || []).find((r) => isLiveRequest(r) && sameMatch(asFixture(r), p)); };

export const fixtureStatus = (f) => lc(f.status || f.match_status || 'scheduled').replace(/[_-]+/g, ' ');
export const fixtureVenue = (f) => f.actual_venue || f.venue_name || f.venue || f.venue_address || f.stadium || '';
export const fixtureLocation = (f) => [f.venue_city || f.city, f.venue_state || f.state, f.venue_country || f.country].filter(Boolean).join(', ');

/** Fixtures, club-published squads and stats requests describe the same matches; this folds them into one list. */
export function buildUpcoming(fixtures, selections, requests, now) {
  const items = [];
  const place = (rec, apply) => {
    const fx = asFixture(rec);
    const hit = items.find((it) => sameMatch(it.fx, fx));
    if (hit) {
      Object.entries(fx).forEach(([k, v]) => { if (hit.fx[k] == null || hit.fx[k] === '') hit.fx[k] = v; });
      apply(hit);
    } else {
      const it = { fx, selection: false, request: null };
      apply(it);
      items.push(it);
    }
  };
  fixtures.forEach((f) => { const fx = asFixture(f); const ko = koOf(fx); if (!(Number.isFinite(ko) && ko <= now && fixtureStatus(f) !== 'in progress')) place(f, () => {}); });
  selections.forEach((s) => place(s, (it) => { it.selection = true; }));
  [...requests]
    .filter((r) => {
      const st = reqStatus(r);
      if (st === 'completed') return false;
      if (!isLiveRequest(r)) { const ko = koOf(asFixture(r)); return Number.isFinite(ko) && ko > now; }
      return true;
    })
    .sort((a, b) => String(a.submitted_at || a.created_at || '').localeCompare(String(b.submitted_at || b.created_at || '')))
    .forEach((r) => place(r, (it) => { it.request = r; }));
  return items
    .map((it) => ({ ...it, ko: koOf(it.fx), live: !!it.request && isLiveRequest(it.request) }))
    .sort((a, b) => (Number.isFinite(a.ko) ? a.ko : Infinity) - (Number.isFinite(b.ko) ? b.ko : Infinity));
}

export const normalizeSelections = (data) => {
  const rows = asList(data, 'selections').filter((r) => r && r.match_id && !DEAD_SELECTION_STATUSES.includes(lc(r.status)));
  return dedupeBy(rows, (r) => String(r.match_id), (a, b) => String(a.published_at || '') >= String(b.published_at || ''));
};
/** Loads the club-published matchday squads that include this player; refreshes on focus and every 5 minutes. */

/* ═══════════════════════════════════════════════════════════
   REQUEST FORM MODEL
═══════════════════════════════════════════════════════════ */
export const VENUE_FIELDS_BLANK = {
  venue_locked: false, venue_id: '', venue_name: '', venue_address: '', venue_detailed_address: '',
  venue_state: '', venue_region: '', venue_province: '', venue_county: '', venue_lga: '', venue_subregion: '', venue_city: '',
  venue_type: '', venue_capacity: null, venue_gps_lat: null, venue_gps_lng: null,
  venue_region_label: DEFAULT_REGION_LABEL, venue_subregion_label: DEFAULT_SUBREGION_LABEL,
};
/** An empty venue that keeps the default country so the region list still loads. */
export const VENUE_BLANK = { ...VENUE_FIELDS_BLANK, venue_country: DEFAULT_COUNTRY.name, venue_country_code: DEFAULT_COUNTRY.code };
export const tzPatch = (code) => (COUNTRY_TZ[String(code || '').toUpperCase()] ? { match_timezone: COUNTRY_TZ[String(code).toUpperCase()] } : {});
export const composeAddress = (r) => uniq([r.name, r.city, r.lga || r.subregion, r.state || r.region || r.province || r.county, r.country]).join(', ');

export const makeForm = (player) => {
  const own = playerClubName(player);
  return {
    match_id: '', match_date: '', match_time: '', match_timezone: DEFAULT_TZ, match_type: 'League', competition: '',
    player_represents: 'home', home_team: own, away_team: '', home_club_id: own ? playerClubId(player) : '', away_club_id: '', opposition_club_id: '',
    ...VENUE_BLANK, venue_mode: 'auto', venue_source_key: '',
    jersey_number: String(player?.jersey_number || player?.jerseyNumber || ''),
    player_position: profilePositions(player).primary, squad_role: '',
    tracking_type: 'player_stats', contact_phone: normalizePhone(player?.phone || player?.contact_phone), notes: '',
  };
};
/** Directory venue row (or a club's home ground) → form values. A registered venue fills and locks every location field. */
export const venuePatchFromRow = (r, countries) => {
  const code = String(r.country_code || (countries.find((c) => dirNorm(c.name) === dirNorm(r.country)) || {}).code || '').toUpperCase();
  const region = r.region || r.state || r.province || r.county || '';
  return {
    venue_locked: r.registered !== false, venue_id: r.id || '', venue_name: r.name, venue_address: r.name,
    venue_detailed_address: r.address || composeAddress(r),
    venue_country: r.country || '', venue_country_code: code,
    venue_state: r.state || region, venue_region: region, venue_province: r.province || '', venue_county: r.county || '',
    venue_lga: r.lga || '', venue_subregion: r.subregion || r.lga || '', venue_city: r.city || '',
    venue_type: r.type || '', venue_capacity: r.capacity ?? null, venue_gps_lat: r.lat ?? null, venue_gps_lng: r.lng ?? null,
    venue_region_label: r.region_label || DEFAULT_REGION_LABEL, venue_subregion_label: r.subregion_label || DEFAULT_SUBREGION_LABEL,
    ...tzPatch(code),
  };
};
/** Selection / fixture / saved dashboard prefill → form values. */
export const prefillPatch = (p, player) => {
  const own = playerClubName(player), ownId = playerClubId(player);
  const role = lc(p.player_represents) === 'away' ? 'away' : 'home';
  const homeId = String(p.home_club_id || ''), awayId = String(p.away_club_id || '');
  const city = p.venue_city || p.city || '';
  const region = p.venue_region || p.region || p.venue_state || p.state || '';
  const sub = p.venue_subregion || p.subregion || p.venue_lga || p.lga || p.local_area || '';
  const hasVenue = !!(p.venue_id || p.venue_name || p.venue_address);
  const patch = {
    match_id: String(p.match_id || ''), match_date: String(p.match_date || p.date || '').slice(0, 10), match_time: String(p.match_time || p.time || '').slice(0, 5),
    match_timezone: p.match_timezone || p.timezone || DEFAULT_TZ, match_type: p.match_type || 'League', competition: String(p.competition || ''),
    player_represents: role, home_team: String(p.home_team || ''), away_team: String(p.away_team || ''),
    home_club_id: homeId || (role === 'home' ? ownId : ''), away_club_id: awayId || (role === 'away' ? ownId : ''), opposition_club_id: role === 'home' ? awayId : homeId,
    ...VENUE_FIELDS_BLANK,
    venue_locked: !!(p.venue_id && city), venue_id: p.venue_id || '',
    venue_name: p.venue_name || p.venue_address || '', venue_address: p.venue_name || p.venue_address || p.venue_detailed_address || '',
    venue_detailed_address: p.venue_detailed_address || p.venue_address || '',
    venue_country: p.venue_country || p.country || DEFAULT_COUNTRY.name,
    venue_country_code: String(p.venue_country_code || (p.venue_country || p.country ? '' : DEFAULT_COUNTRY.code)).toUpperCase(),
    venue_state: p.venue_state || p.state || '', venue_lga: p.venue_lga || p.lga || p.local_area || '', venue_city: city,
    venue_region: region, venue_subregion: sub, venue_province: p.venue_province || p.province || '', venue_county: p.venue_county || p.county || '',
    venue_region_label: p.venue_region_label || p.region_label || DEFAULT_REGION_LABEL, venue_subregion_label: p.venue_subregion_label || p.subregion_label || DEFAULT_SUBREGION_LABEL,
    venue_capacity: p.venue_capacity ?? null, venue_type: p.venue_type || '', venue_gps_lat: p.venue_gps_lat ?? null, venue_gps_lng: p.venue_gps_lng ?? null,
    /* A venue that came with the fixture is respected; otherwise the home team's ground fills in automatically. */
    venue_mode: hasVenue ? 'custom' : 'auto', venue_source_key: '',
    jersey_number: String(p.jersey_number || player?.jersey_number || player?.jerseyNumber || ''),
    // The club's lineup position when it has been submitted, otherwise the registered primary position.
    player_position: positionCode(p.match_position || p.player_position) || profilePositions(player).primary, squad_role: String(p.squad_role || ''),
    contact_phone: normalizePhone(p.contact_phone || player?.phone || ''),
  };
  if (own) patch[role === 'home' ? 'home_team' : 'away_team'] = own;
  return patch;
};
export const cardsFromPatch = (patch, hasClub) => {
  const mk = (name, id) => (id ? { name, id, category: '', ground: '' } : null);
  return {
    home: hasClub && patch.player_represents === 'home' ? null : mk(patch.home_team, patch.home_club_id),
    away: hasClub && patch.player_represents === 'away' ? null : mk(patch.away_team, patch.away_club_id),
  };
};
export const buildPayload = (f) => {
  const { venue_locked, venue_mode, venue_source_key, tracking_type, player_position, squad_role, ...rest } = f;
  const payload = {
    ...rest, match_id: f.match_id || undefined,
    home_team: String(f.home_team || '').trim(), away_team: String(f.away_team || '').trim(),
    heatmap: tracking_type === 'player_stats_heatmap',
    jersey_number: String(f.jersey_number || '').trim(), contact_phone: normalizePhone(f.contact_phone),
    venue_name: f.venue_name || f.venue_address,
  };
  if (player_position) payload.player_position = player_position;
  if (squad_role) payload.squad_role = squad_role;
  return payload;
};
