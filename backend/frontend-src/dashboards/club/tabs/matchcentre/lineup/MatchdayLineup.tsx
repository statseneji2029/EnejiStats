// @ts-nocheck — ported from the original EnejiStats matchday lineup manager; logic preserved line for line.
/**
 * MatchdayLineup — squad list, formation, starting XI, bench and captain for one registered fixture.
 * Formerly a separate page loaded in an iframe; now a native view of the club Match Centre.
 *
 * Endpoints (matchday_lineup_routes.py / club_dashboard_routes.py):
 *   GET /api/club/{uid}/matchday-fixtures          GET /api/club/{uid}/squad
 *   GET|PUT /api/club/{uid}/matchday-squads/{id}   GET|PUT /api/club/{uid}/matchday-lineups/{id}
 */
import { useState, useEffect, useMemo, useRef } from 'preact/hooks';
import { apiCall } from '../../../api';
import { useLiveRefresh } from '../../../lib/live';
import './lineup.css';
import Countdown from '../../../components/Countdown';

/* The signed-in club. Set by <MatchdayLineup> before anything renders; one club per session. */
let clubId = '';

/* ═══════════ COMPETITION RULES (IFAB Law 3 / FIFA standard) ═══════════
   League, cup and tournament matches: 11 starters + max 9 named substitutes = 20 matchday players.
   Friendlies: unlimited squad and substitutions. Edit maxBench here if a competition uses a different number. */
const RULES = {
  friendly: { label: 'Friendly', maxBench: Infinity, text: 'Open squad & substitutions' },
  league:   { label: 'League',   maxBench: 9, text: '11 starters + max 9 substitutes (20 players)' },
  cup:      { label: 'Cup / Knockout', maxBench: 9, text: '11 starters + max 9 substitutes (20 players)' },
  tournament: { label: 'Tournament', maxBench: 9, text: '11 starters + max 9 substitutes (20 players)' },
};
const detectType = (f) => {
  if (!f) return 'league';
  const s = [f.match_type, f.fixture_type, f.competition_type, f.type, f.competition_name, f.competition, f.stage, f.round].filter(Boolean).join(' ').toLowerCase();
  if (/friendl/.test(s)) return 'friendly';
  if (/tournament|championship/.test(s)) return 'tournament';
  if (/cup|knock|play-?off|final|semi|quarter|round of|shield|trophy/.test(s)) return 'cup';
  return 'league';
};

/* ═══════════ FORMATIONS ═══════════ */
const FORMATIONS = {
  '4-3-3':   [['FWD', ['LW', 'ST', 'RW'], 30], ['MID', ['LCM', 'CM', 'RCM'], 25], ['DEF', ['LB', 'LCB', 'RCB', 'RB'], 22], ['GK', ['GK'], 0]],
  '4-4-2':   [['FWD', ['LS', 'RS'], 30], ['MID', ['LM', 'LCM', 'RCM', 'RM'], 22], ['DEF', ['LB', 'LCB', 'RCB', 'RB'], 22], ['GK', ['GK'], 0]],
  '4-2-3-1': [['FWD', ['ST'], 0], ['MID', ['LW', 'CAM', 'RW'], 30], ['MID', ['LDM', 'RDM'], 20], ['DEF', ['LB', 'LCB', 'RCB', 'RB'], 22], ['GK', ['GK'], 0]],
  '3-5-2':   [['FWD', ['LS', 'RS'], 30], ['MID', ['LWB', 'LCM', ['CDM', 6], 'RCM', 'RWB'], 19], ['DEF', ['LCB', 'CB', 'RCB'], 21], ['GK', ['GK'], 0]],
  '3-4-3':   [['FWD', ['LW', 'ST', 'RW'], 30], ['MID', ['LM', 'LCM', 'RCM', 'RM'], 22], ['DEF', ['LCB', 'CB', 'RCB'], 21], ['GK', ['GK'], 0]],
  '4-1-4-1': [['FWD', ['ST'], 0], ['MID', ['LM', 'LCM', 'RCM', 'RM'], 22], ['MID', ['CDM'], 0], ['DEF', ['LB', 'LCB', 'RCB', 'RB'], 22], ['GK', ['GK'], 0]],
  '5-3-2':   [['FWD', ['LS', 'RS'], 30], ['MID', ['LCM', 'CM', 'RCM'], 25], ['DEF', ['LWB', 'LCB', 'CB', 'RCB', 'RWB'], 20], ['GK', ['GK'], 0]],
  '4-5-1':   [['FWD', ['ST'], 0], ['MID', ['LM', 'LCM', 'CM', 'RCM', 'RM'], 19], ['DEF', ['LB', 'LCB', 'RCB', 'RB'], 22], ['GK', ['GK'], 0]],
};
const GROUPS = { GK: 'Goalkeeper', DEF: 'Defence', MID: 'Midfield', FWD: 'Attack' };
const GROUP_ORDER = ['GK', 'DEF', 'MID', 'FWD'];
function layout(name) {
  const rows = FORMATIONS[name] || FORMATIONS['4-3-3'], lines = rows.length - 1, out = [];
  let idx = 0;
  rows.forEach((row, r) => {
    const [grp, list, gap] = row;
    const y = r === lines ? 90 : 15 + (71 - 15) * r / Math.max(1, lines - 1);
    list.forEach((s, i) => {
      const [pos, dy] = Array.isArray(s) ? s : [s, 0];
      out.push({ key: pos + '-' + idx, pos, grp, idx, x: +(50 + (i - (list.length - 1) / 2) * gap).toFixed(2), y: +(y + dy).toFixed(2) });
      idx++;
    });
  });
  return out;
}

/* ═══════════ POSITION INTELLIGENCE ═══════════ */
const CODES = { gk: 'GK', gkp: 'GK', cb: 'CB', lcb: 'CB', rcb: 'CB', sw: 'CB', lb: 'LB', rb: 'RB', lwb: 'LWB', rwb: 'RWB', cdm: 'DM', dm: 'DM', dmf: 'DM', ldm: 'DM', rdm: 'DM', cm: 'CM', cmf: 'CM', lcm: 'CM', rcm: 'CM', cam: 'AM', am: 'AM', amf: 'AM', lm: 'LM', lmf: 'LM', rm: 'RM', rmf: 'RM', lw: 'LW', lwf: 'LW', rw: 'RW', rwf: 'RW', st: 'ST', cf: 'ST', ls: 'ST', rs: 'ST', ss: 'ST', fw: 'FWD', fwd: 'FWD', df: 'DEF', def: 'DEF', mf: 'MID', mid: 'MID' };
const LINE = { GK: 'GK', CB: 'DEF', LB: 'DEF', RB: 'DEF', LWB: 'DEF', RWB: 'DEF', DEF: 'DEF', FB: 'DEF', DM: 'MID', CM: 'MID', AM: 'MID', LM: 'MID', RM: 'MID', MID: 'MID', LW: 'FWD', RW: 'FWD', W: 'FWD', ST: 'FWD', FWD: 'FWD' };
const PAIRS = new Set(['LB-LWB', 'RB-RWB', 'LWB-LM', 'RWB-RM', 'LM-LW', 'RM-RW', 'DM-CM', 'CM-AM', 'AM-LW', 'AM-RW', 'AM-ST', 'ST-LW', 'ST-RW']);
function roleOf(raw) {
  const s = String(raw || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (CODES[s.replace(/ /g, '')]) return CODES[s.replace(/ /g, '')];
  const L = /\bleft\b/.test(s), R = /\bright\b/.test(s);
  if (/keeper|goalie/.test(s)) return 'GK';
  if (/wing.?back/.test(s)) return L ? 'LWB' : R ? 'RWB' : 'FB';
  if (/full.?back/.test(s)) return L ? 'LB' : R ? 'RB' : 'FB';
  if (/back/.test(s)) return L ? 'LB' : R ? 'RB' : 'CB';
  if (/winger|wing/.test(s)) return L ? 'LW' : R ? 'RW' : 'W';
  if (/midfield/.test(s)) return /defens|holding/.test(s) ? 'DM' : /attack/.test(s) ? 'AM' : L ? 'LM' : R ? 'RM' : /centr|center/.test(s) ? 'CM' : 'MID';
  if (/striker|centre forward|center forward/.test(s)) return 'ST';
  if (/forward|attacker/.test(s)) return 'FWD';
  if (/defen/.test(s)) return 'DEF';
  return null;
}
const slotRole = (pos) => CODES[pos.toLowerCase()] || pos;
function fit(role, slotPos) {
  const s = slotRole(slotPos);
  if (!role) return 0;
  if (role === 'GK' || s === 'GK') return role === s ? 3 : 0;
  if (role === s) return 3;
  if (role === 'W') return s === 'LW' || s === 'RW' ? 3 : s === 'LM' || s === 'RM' ? 2 : LINE[s] === 'FWD' ? 1 : 0;
  if (role === 'FB') return /^(LB|RB|LWB|RWB)$/.test(s) ? 2 : LINE[s] === 'DEF' ? 1 : 0;
  if (role === 'DEF' || role === 'MID' || role === 'FWD') return LINE[s] === role ? 2 : 0;
  if (PAIRS.has(role + '-' + s) || PAIRS.has(s + '-' + role)) return 2;
  return LINE[role] && LINE[role] === LINE[s] ? 1 : 0;
}

/* ═══════════ PURE LINEUP LOGIC (state = { squad:[ids], starters:{slotKey:id} }; bench = squad − starters) ═══════════ */
const slotIndex = (st) => { const m = {}; Object.keys(st.starters).forEach((k) => { m[st.starters[k]] = k; }); return m; };
const benchOf = (st) => { const m = slotIndex(st); return st.squad.filter((id) => !m[id]); };
const maxSquadOf = (x) => (x.maxBench === Infinity ? Infinity : 11 + x.maxBench);
function guard(next, prev, x) {
  if (next.squad.length > maxSquadOf(x) && next.squad.length > prev.squad.length) return 'Squad limit reached (' + maxSquadOf(x) + ' players for this match type).';
  if (benchOf(next).length > x.maxBench && benchOf(next).length > benchOf(prev).length) return 'Substitute bench is full (' + x.maxBench + '). Place a player on the pitch or remove a substitute first.';
  return '';
}
const bestSlot = (st, id, x, min) => {
  const role = roleOf((x.byId[id] || {}).position); let best = null, bs = min - 1;
  x.slots.forEach((sl) => { if (st.starters[sl.key]) return; const f = fit(role, sl.pos); if (f > bs) { bs = f; best = sl; } });
  return best;
};
function addPlayer(st, id, x, opt) {
  if (st.squad.includes(id)) return { s: st };
  let next = { squad: st.squad.concat(id), starters: st.starters };
  if (!(opt && opt.bench)) {
    const sl = bestSlot(st, id, x, 2) || (benchOf(next).length > x.maxBench ? bestSlot(st, id, x, 0) : null);
    if (sl) next = { squad: next.squad, starters: Object.assign({}, st.starters, { [sl.key]: id }) };
  }
  const err = guard(next, st, x); return err ? { s: st, err } : { s: next };
}
function placePlayer(st, id, key, x) {
  let base = st;
  if (!st.squad.includes(id)) base = { squad: st.squad.concat(id), starters: st.starters };
  const occ = base.starters[key], cur = slotIndex(base)[id];
  if (occ === id) return { s: st };
  const starters = Object.assign({}, base.starters);
  if (cur) { if (occ) starters[cur] = occ; else delete starters[cur]; }
  starters[key] = id;
  const next = { squad: base.squad, starters }, err = guard(next, st, x);
  return err ? { s: st, err } : { s: next };
}
function unplace(st, id, x) {
  const cur = slotIndex(st)[id]; if (!cur) return { s: st };
  const starters = Object.assign({}, st.starters); delete starters[cur];
  const next = { squad: st.squad, starters }, err = guard(next, st, x);
  return err ? { s: st, err } : { s: next };
}
function removePlayer(st, id) {
  const starters = {}; Object.keys(st.starters).forEach((k) => { if (st.starters[k] !== id) starters[k] = st.starters[k]; });
  return { squad: st.squad.filter((p) => p !== id), starters };
}
function autoArrange(st, x) {
  const starters = Object.assign({}, st.starters), taken = new Set(Object.values(starters)); let placed = 0;
  [2, 1].forEach((min) => {
    const c = [];
    benchOf({ squad: st.squad, starters }).forEach((id) => { const role = roleOf((x.byId[id] || {}).position); x.slots.forEach((sl) => { if (!starters[sl.key]) { const f = fit(role, sl.pos); if (f >= min) c.push({ id, key: sl.key, f, i: sl.idx }); } }); });
    c.sort((a, b) => b.f - a.f || a.i - b.i);
    c.forEach((m) => { if (!starters[m.key] && !taken.has(m.id)) { starters[m.key] = m.id; taken.add(m.id); placed++; } });
  });
  return { s: { squad: st.squad, starters }, placed };
}
function reformation(st, oldSlots, newSlots, x) {
  const starters = {}, used = new Set(), oldBy = {}; oldSlots.forEach((s) => { oldBy[s.key] = s; });
  const prev = Object.keys(st.starters).map((k) => ({ id: st.starters[k], pos: oldBy[k] ? oldBy[k].pos : '' })).filter((p) => p.id);
  newSlots.forEach((sl) => { const m = prev.find((p) => !used.has(p.id) && p.pos === sl.pos); if (m) { starters[sl.key] = m.id; used.add(m.id); } });
  prev.filter((p) => !used.has(p.id)).forEach((p) => {
    const role = roleOf((x.byId[p.id] || {}).position); let best = null, bs = -1;
    newSlots.forEach((sl) => { if (!starters[sl.key]) { const f = fit(role, sl.pos); if (f > bs) { bs = f; best = sl; } } });
    if (best) { starters[best.key] = p.id; used.add(p.id); }
  });
  return { squad: st.squad, starters };
}

/* ═══════════ HELPERS ═══════════ */
const pid = (p) => String(p.player_id || p._id || p.id || '');
const pname = (p) => p.full_name || p.name || p.player_name || 'Unnamed player';
const shirt = (p) => p.jersey_number || p.shirt_number || '';
const surname = (p) => { const t = pname(p).trim().split(/\s+/); return t[t.length - 1]; };
const snapOf = (p) => ({ player_id: pid(p), full_name: p.player_name || p.full_name || p.name, position: p.position, jersey_number: p.jersey_number });
const entry = (p, id) => ({ player_id: id, player_name: pname(p), position: p.position || '', jersey_number: shirt(p) });
const matches = (p, line, q) => (line === 'ALL' || LINE[roleOf(p.position)] === line) && (!q || (pname(p) + ' ' + (p.position || '') + ' ' + shirt(p)).toLowerCase().includes(q.toLowerCase()));
const apiPath = (kind, fid) => '/club/' + encodeURIComponent(clubId) + '/' + kind + (fid ? '/' + encodeURIComponent(fid) : '');
const fixtureId = (f) => String(f.match_id || f.fixture_id || f._id || '');
const BLOCKED = ['inactive', 'suspended', 'released', 'deleted', 'blocked', 'archived'];
const api = (url, opts) => apiCall(url, opts);

/* ═══════════ MATCHDAY SUBMISSION WINDOW ═══════════
   Squad, starting XI and substitutes remain editable until the scheduled
   kickoff. The server independently enforces the same cutoff. */
const SQUAD_MIN = 11, SQUAD_POOL_MAX = 25;
const zoned = (wall, tz) => {
  try { const u = Date.parse(wall + 'Z'), p = new Intl.DateTimeFormat('sv-SE', { timeZone: tz, dateStyle: 'short', timeStyle: 'medium' }).format(u); return u - (Date.parse(p.replace(' ', 'T') + 'Z') - u); } catch (e) { return NaN; }
};
const instantOf = (f) => f.kickoff_at || f.kickoff_utc || (!(f.match_time || f.time) && /T.*(Z|[+-]\d\d:?\d\d)$/.test(String(f.match_date || f.date)) ? f.match_date || f.date : '');
const kickoffOf = (f) => {
  if (!f) return NaN;
  if (instantOf(f)) return Date.parse(instantOf(f));
  const d = f.match_date || f.date; if (!d) return NaN;
  const wall = String(d).slice(0, 10) + 'T' + String(f.match_time || f.time || '00:00').slice(0, 5) + ':00';
  const z = f.timezone ? zoned(wall, f.timezone) : NaN;
  return Number.isFinite(z) ? z : new Date(wall).getTime();
};
const whenOf = (f) => {
  if (instantOf(f)) return new Date(instantOf(f)).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) + ' (your local time)';
  const d = f.match_date || f.date;
  return d ? String(d).slice(0, 10) + ' ' + (String(f.match_time || f.time || '').slice(0, 5) || 'time TBC') + (f.timezone ? ' (' + f.timezone + ')' : '') : 'Date TBC';
};
const venueOf = (f) => (f.venue && f.venue.name) || f.venue_name || f.venue || 'Venue TBC';
const teamsOf = (f) => (f.home_team || 'Home') + ' vs ' + (f.away_team || 'Away');
const sideOf = (f, apiSide) => apiSide || f.side || f.club_side || (f.is_home === true ? 'home' : f.is_home === false ? 'away' : String(f.home_club_id || f.home_uid || '') === clubId ? 'home' : String(f.away_club_id || f.away_uid || '') === clubId ? 'away' : '');
/* Server status closes a match; editable/can_edit/locked flags are honoured when supplied. */
const closedBy = (o) => {
  if (!o) return '';
  const m = String(o.match_status || '').toLowerCase().match(/cancel|postpon|abandon|suspend|complet|finished|played|reject|declin|withdr|pending/);
  if (m) return 'This match is ' + String(o.match_status).toLowerCase() + '.';
  return o.editable === false || o.can_edit === false || o.locked === true ? 'The server has closed editing for this match.' : '';
};
const STATES = { not_started: 'Not started', draft: 'Draft', submitted: 'Submitted', updated: 'Updated', locked: 'Locked' };
const stateText = (v) => STATES[String(v || '').toLowerCase()] || '';   // whitelist: opponent details can never leak
const isSent = (v) => v === 'submitted' || v === 'updated';
const isUnavail = (p) => ['injured', 'unavailable'].includes(String(p.status || p.availability || '').toLowerCase());
const sameSet = (a, b) => a.length === b.length && a.every((v) => b.includes(v));
function useNow(ms) { const [n, setN] = useState(Date.now()); useEffect(() => { const t = setInterval(() => setN(Date.now()), ms); return () => clearInterval(t); }, [ms]); return n; }

/* ═══════════ COMPONENTS ═══════════ */
function Avatar({ p }) {
  const src = p.photo_url || p.profile_image;
  return (<div class="av">{shirt(p) || (pname(p)[0] || '?').toUpperCase()}{src ? (<img src={src} alt="" loading="lazy" onError={(e) => { e.target.style.display = 'none'; }} />) : null}</div>);
}

function PitchSvg() {
  const bands = []; for (let i = 0; i < 10; i++) bands.push((<rect key={i} x="20" y={20 + i * 101} width="640" height="101" fill={i % 2 ? '#2a6e46' : '#276a43'} />));
  return (<svg viewBox="0 0 680 1050" aria-hidden="true">
    <rect width="680" height="1050" fill="#24633f" />{bands}
    <g fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="4">
      <rect x="20" y="20" width="640" height="1010" /><path d="M20 525H660" /><circle cx="340" cy="525" r="86" />
      <rect x="151" y="20" width="378" height="155" /><rect x="254" y="20" width="172" height="52" /><path d="M271.5 175A86 86 0 0 0 408.5 175" />
      <rect x="151" y="875" width="378" height="155" /><rect x="254" y="978" width="172" height="52" /><path d="M271.5 875A86 86 0 0 1 408.5 875" />
    </g>
    <g fill="#fff" fill-opacity=".8"><circle cx="340" cy="525" r="5" /><circle cx="340" cy="123" r="5" /><circle cx="340" cy="927" r="5" /></g>
  </svg>);
}

function PitchNode({ sl, p, captain, sel, over, off, onTap, onDrop, onOver, onLeave, onDragStart }) {
  const filled = !!p;
  return (<div class="node" style={'left:' + sl.x + '%;top:' + sl.y + '%'}
      onDragOver={(e) => { e.preventDefault(); onOver(sl.key); }} onDragLeave={onLeave} onDrop={(e) => onDrop(e, sl.key)}>
    <button type="button" class={'disk' + (filled ? '' : ' empty-slot') + (sl.pos === 'GK' ? ' gk' : '') + (sel ? ' sel' : '') + (over ? ' over' : '') + (off ? ' off' : '')}
      aria-label={filled ? pname(p) + ', ' + sl.pos : 'Empty position ' + sl.pos} draggable={filled ? 'true' : 'false'}
      onClick={() => onTap(sl.key)} onDragStart={(e) => filled && onDragStart(e, pid(p), 'slot')}>
      {filled ? (shirt(p) || (pname(p)[0] || '?').toUpperCase()) : sl.pos}
      {filled && captain ? (<span class="cap">C</span>) : null}{filled && off ? (<span class="warn">!</span>) : null}
    </button>
    <div class="plabel">{filled ? (<b>{surname(p)}</b>) : null}</div>
  </div>);
}

const LineFilter = ({ value, onPick }) => (<div class="row" style="margin:.4rem 0">{['ALL'].concat(GROUP_ORDER).map((g) => (<button type="button" key={g} class={'filter-btn' + (value === g ? ' active' : '')} onClick={() => onPick(g)}>{g === 'ALL' ? 'All' : GROUPS[g]}</button>))}</div>);
const PlayerRow = ({ p, label, extra, children, attrs }) => (<div class="prow" {...attrs || {}}><Avatar p={p} /><div class="pinfo"><div class="pname">{pname(p)}{label}</div><div class="pmeta"><span>{p.position || 'Position not set'}</span>{extra}</div></div>{children}</div>);

function BenchRow({ p, captain, armed, onArm, onRemove, onCaptain, onDragStart }) {
  const id = pid(p);
  return (<div class={'prow' + (armed ? ' armed' : '')} draggable="true" onDragStart={(e) => onDragStart(e, id, 'squad')} onClick={() => onArm(id)}>
    <Avatar p={p} />
    <div class="pinfo"><div class="pname">{pname(p)}{captain ? (<span class="cbadge">C</span>) : null}</div><div class="pmeta"><span>{p.position || 'Position not set'}</span></div></div>
    <button type="button" class={'ib' + (captain ? ' on' : '')} title="Captain" aria-label="Toggle captain" onClick={(e) => { e.stopPropagation(); onCaptain(id); }}>C</button>
    <button type="button" class="ib" title="Remove from matchday squad" aria-label="Remove from squad" onClick={(e) => { e.stopPropagation(); onRemove(id); }}><i class="fas fa-xmark"></i></button>
  </div>);
}

function App({ wantedMatch, toast }) {
  const [fixtures, setFixtures] = useState([]), [list, setList] = useState('loading'), [load, setLoad] = useState({ id: '', state: 'idle' }), [meta, setMeta] = useState({}), seq = useRef(0), lock = useRef(false), [roster, setRoster] = useState([]), [fixture, setFixture] = useState('');
  const [formation, setFormation] = useState('4-3-3'), [lineup, setLineup] = useState({ squad: [], starters: {} });
  const [snap, setSnap] = useState({}), [captain, setCaptain] = useState(''), [notes, setNotes] = useState('');
  const [status, setStatus] = useState('draft'), [revision, setRevision] = useState(0), [history, setHistory] = useState([]);
  const [side, setSide] = useState(''), [busy, setBusy] = useState(false), [note, setNote] = useState(null);
  const [typeOverride, setTypeOverride] = useState(''), [selected, setSelected] = useState(''), [armed, setArmed] = useState('');
  const [over, setOver] = useState(''), [benchOver, setBenchOver] = useState(false);
  const [q, setQ] = useState(''), [lineFilter, setLineFilter] = useState('ALL'), [showHist, setShowHist] = useState(false);
  const [pool, setPool] = useState([]), [savedPool, setSavedPool] = useState([]), [poolRev, setPoolRev] = useState(0), [activity, setActivity] = useState([]);
  const [savedLine, setSavedLine] = useState({ xi: [], bench: [] }), [rq, setRq] = useState(''), [rFilter, setRFilter] = useState('ALL');
  const now = useNow(15000);

  const liveFixtures = useMemo(() => {
    const seen = new Set();
    return fixtures.filter((f) => { const id = fixtureId(f); if (!id || seen.has(id)) return false; seen.add(id); return true; }).sort((a, b) => (kickoffOf(a) || 0) - (kickoffOf(b) || 0));
  }, [fixtures]);
  const currentFixture = liveFixtures.find((f) => fixtureId(f) === fixture);
  const matchType = typeOverride || detectType(currentFixture), rules = RULES[matchType];
  const slots = useMemo(() => layout(formation), [formation]);
  const slotMap = useMemo(() => Object.fromEntries(slots.map((s) => [s.key, s])), [slots]);
  const byId = useMemo(() => Object.assign({}, snap, Object.fromEntries(roster.map((p) => [pid(p), p]))), [roster, snap]);
  const x = { slots, byId, maxBench: rules.maxBench };
  const ko = kickoffOf(currentFixture);
  const ready = !!fixture && load.id === fixture && load.state === 'ready';
  const kickedOff = now >= ko;
  const closedMsg = !currentFixture ? 'Select a fixture first.' : closedBy(Object.assign({}, currentFixture, { match_status: currentFixture.match_status || currentFixture.status })) || closedBy(meta.squad) || closedBy(meta.lineup) || (!Number.isFinite(ko) ? 'Kick-off date is not confirmed, so editing is closed.' : kickedOff ? 'The match has started. Squad and lineup submissions are closed.' : '');
  const canEdit = ready && !closedMsg;
  const poolMax = rules.maxBench === Infinity ? Infinity : SQUAD_POOL_MAX;
  const canLineup = canEdit && savedPool.length >= SQUAD_MIN;
  const poolDirty = !sameSet(pool, savedPool);
  const deny = () => notify(closedMsg || 'Save a squad list of at least ' + SQUAD_MIN + ' players first. Only squad-list players can be placed in the lineup or bench.', 'amber');
  const bench = benchOf(lineup), starterIds = Object.values(lineup.starters);
  const getP = (id) => byId[id] || { player_id: id, full_name: 'Unknown player' };
  const xi = slots.filter((s) => lineup.starters[s.key]);
  const notify = (t, l) => { setNote({ t, l }); };
  const commit = (r, ok) => { if (!canLineup) { deny(); return false; } if (r.err) { notify(r.err, 'amber'); return false; } setLineup(r.s); setNote(ok ? { t: ok, l: 'green' } : null); return true; };

  useEffect(() => {
    if (!clubId) { notify('Club ID is missing. Open this manager from your authenticated Club Dashboard.', 'red'); return; }
    loadFixtures();
  }, []);
  function loadFixtures() {
    setList('loading');
    Promise.all([api(apiPath('squad') + '?include_stats=false'), api(apiPath('matchday-fixtures'))]).then(([s, f]) => {
      setRoster((s.squad || s.players || []).filter((p) => !BLOCKED.includes(String(p.status || 'active').toLowerCase())));
      const rows = Array.isArray(f) ? f : (f.fixtures || []);
      setFixtures(rows); setList('ready');
      if (wantedMatch && rows.some((x) => String(x.match_id) === wantedMatch)) setFixture(wantedMatch);   // deep link
    }).catch((e) => { setList('error'); notify(e.message, 'red'); });
  }
  /* A match opened from a notification, the request list or the stats panel after this manager was already on screen. */
  useEffect(() => {
    if (wantedMatch && list === 'ready' && liveFixtures.some((f) => fixtureId(f) === wantedMatch)) { setFixture(wantedMatch); setNote(null); }
  }, [wantedMatch, list]);
  const refreshFixtures = () => api(apiPath('matchday-fixtures')).then((f) => setFixtures(Array.isArray(f) ? f : (f.fixtures || []))).catch(() => {});
  /* New, moved or cancelled fixtures appear on focus and every 30 s while the page is visible. */
  useEffect(() => {
    if (!clubId) return undefined;
    const tick = () => { if (!document.hidden) refreshFixtures(); };
    const t = setInterval(tick, 30000);
    window.addEventListener('focus', tick); document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); window.removeEventListener('focus', tick); document.removeEventListener('visibilitychange', tick); };
  }, []);
  /* The list of fixtures also follows the server's live updates; the line-up being edited is never replaced. */
  useLiveRefresh(() => { refreshFixtures(); }, { enabled: !!clubId, minGapMs: 2500, only: ['matches', 'match_requests', 'match_fixtures', 'stats_requests', 'dco_assignments'] });
  function resetLineup() { setLineup({ squad: [], starters: {} }); setCaptain(''); setNotes(''); setStatus('draft'); setRevision(0); setHistory([]); setSide(''); setFormation('4-3-3'); }
  function parseLineup(d) {
    const l = d.lineup || {}, data = l.lineup || l, f = FORMATIONS[data.formation || l.formation] ? (data.formation || l.formation) : '4-3-3', sl = layout(f), keys = new Set(sl.map((s) => s.key));
    const starters = {}, squad = [], sn = {};
    (data.starters || []).forEach((p, i) => {
      const id = pid(p) || String(p.player_id || ''); if (!id) return;
      sn[id] = snapOf(p);
      const k = p.slot_id || p.position_slot || ('slot-' + i);
      const key = keys.has(k) ? k : (sl.find((s) => s.pos === p.position && !starters[s.key]) || {}).key;
      if (key && !starters[key]) starters[key] = id; squad.push(id);
    });
    (data.substitutes || []).forEach((p) => { const id = pid(p); if (!id) return; sn[id] = snapOf(p); if (!squad.includes(id)) squad.push(id); });
    return { side: d.side || '', f, starters, squad, sn, captain: data.captain_id || '', notes: data.notes || '', status: l.status === 'resubmission_required' ? 'draft' : (l.status || 'draft'), resubmit: l.status === 'resubmission_required', revision: l.revision || 0, history: l.revision_history || [] };
  }
  function clearView() {
    setTypeOverride(''); setSelected(''); setArmed(''); setOver(''); setBenchOver(false); setQ(''); setRq(''); setLineFilter('ALL'); setRFilter('ALL'); setShowHist(false);
    setSnap({}); setPool([]); setSavedPool([]); setPoolRev(0); setActivity([]); setSavedLine({ xi: [], bench: [] }); setMeta({}); resetLineup();
  }
  async function loadFixture(fid, message) {
    const run = ++seq.current;
    setLoad({ id: fid, state: 'loading' });
    const [sr, lr] = await Promise.allSettled([api(apiPath('matchday-squads', fid)), api(apiPath('matchday-lineups', fid))]);
    if (run !== seq.current) return;   // a newer fixture or reload has taken over
    const missing = (r) => r.reason.status === 404 || /not found/i.test(r.reason.message);
    const failed = [sr, lr].find((r) => r.status === 'rejected' && !missing(r));
    if (failed) { clearView(); setLoad({ id: fid, state: 'error' }); notify(failed.reason.message, 'red'); return; }
    const info = { squad: null, lineup: null, squadState: '', lineupState: '', opponent: null };
    let L = null, ids = [], rev = 0, act = [], sn = {};
    if (lr.status === 'fulfilled') {
      const v = lr.value; L = parseLineup(v); info.lineup = v; info.opponent = v.opponent_status;
      const saved = v.lineup && (L.revision || L.squad.length);
      info.lineupState = !saved ? '' : L.status === 'submitted' && L.history.some((h) => h.status === 'submitted') ? 'updated' : L.status;
    }
    if (sr.status === 'fulfilled') {
      const s = sr.value.squad || sr.value;
      (s.players || []).forEach((p) => { const i = pid(p); if (i) { ids.push(i); sn[i] = snapOf(p); } });
      (s.player_ids || []).forEach((i) => { i = String(i); if (!ids.includes(i)) ids.push(i); });
      rev = s.revision || 0; act = s.activity || []; info.squad = sr.value; info.opponent = info.opponent || sr.value.opponent_status;
      info.squadState = !(rev || ids.length) ? '' : s.status === 'submitted' || s.status === 'published' || s.status === 'accepted' ? 'submitted' : s.status === 'updated' ? 'updated' : 'draft';
    }
    clearView();
    if (L) {
      setSide(L.side); setFormation(L.f); setLineup({ squad: L.squad, starters: L.starters }); setCaptain(L.captain); setNotes(L.notes); setStatus(L.status); setRevision(L.revision); setHistory(L.history);
      if (L.resubmit) notify('This match was rescheduled. Check your lineup and submit it again.', 'amber');
      L.squad.forEach((i) => { if (!ids.includes(i)) ids.push(i); });   // legacy lineups: their players count as squad-list members
      sn = Object.assign({}, sn, L.sn);
    }
    const xi = L ? Object.values(L.starters) : [];
    setSavedLine(L && isSent(L.status) ? { xi, bench: L.squad.filter((i) => !xi.includes(i)) } : { xi: [], bench: [] });
    setSnap(sn); setSavedPool(ids); setPool(ids.slice()); setPoolRev(rev); setActivity(act);
    setMeta(info); setLoad({ id: fid, state: 'ready' });
    if (message) notify(message, 'amber'); else setNote(null);
  }
  useEffect(() => {
    clearView();
    if (fixture) loadFixture(fixture); else { seq.current++; setLoad({ id: '', state: 'idle' }); }
  }, [fixture]);
  useEffect(() => { if (captain && !lineup.squad.includes(captain)) setCaptain(''); }, [lineup.squad, captain]);

  /* ── actions ── */
  function assign(id, key) { if (key && !lineup.squad.includes(id) && !savedPool.includes(id)) { notify('Only players in your saved squad list can be selected.', 'amber'); return; } setArmed(''); setSelected(''); commit(key ? placePlayer(lineup, id, key, x) : unplace(lineup, id, x)); }
  function addFromRoster(id) { if (selected) assign(id, selected); else commit(addPlayer(lineup, id, x)); }
  function removeFromSquad(id) { if (!canLineup) { deny(); return; } setLineup(removePlayer(lineup, id)); setArmed(''); setSelected(''); setNote(null); }
  function slotTap(key) {
    if (armed) { assign(armed, key); return; }
    if (selected && selected !== key && lineup.starters[selected]) { assign(lineup.starters[selected], key); return; }
    setSelected(selected === key ? '' : key);
  }
  function armPlayer(id) { if (selected) assign(id, selected); else setArmed(armed === id ? '' : id); }
  function changeFormation(v) { if (!canLineup) { deny(); return; } setLineup(reformation(lineup, slots, layout(v), x)); setFormation(v); setSelected(''); setArmed(''); }
  function arrange() { if (!canLineup) { deny(); return; } const r = autoArrange(lineup, x); setLineup(r.s); notify(r.placed ? r.placed + ' player' + (r.placed === 1 ? '' : 's') + ' placed by best position fit.' : 'No open position matches a player on the bench.', r.placed ? 'green' : 'amber'); }
  function clearAll() { if (!canLineup) { deny(); return; } setLineup({ squad: [], starters: {} }); setCaptain(''); setSelected(''); setArmed(''); setNote(null); }
  const toggleCaptain = (i) => { if (!canLineup) { deny(); return; } setCaptain(captain === i ? '' : i); };
  const dragStart = (e, id, from) => { e.dataTransfer.setData('text/plain', JSON.stringify({ id, from })); e.dataTransfer.effectAllowed = 'move'; };
  const readDrag = (e) => { try { return JSON.parse(e.dataTransfer.getData('text/plain')); } catch (err) { return null; } };
  const dropSlot = (e, key) => { e.preventDefault(); setOver(''); const d = readDrag(e); if (d && d.id) assign(d.id, key); };
  const dropBench = (e) => { e.preventDefault(); setBenchOver(false); const d = readDrag(e); if (!d || !d.id) return; if (!lineup.squad.includes(d.id) && !savedPool.includes(d.id)) { notify('Only players in your saved squad list can be selected.', 'amber'); return; } commit(lineup.squad.includes(d.id) ? unplace(lineup, d.id, x) : addPlayer(lineup, d.id, x, { bench: true })); };

  /* ── validation ── */
  const gkId = lineup.starters[(slots.find((s) => s.pos === 'GK') || {}).key];
  const offCount = xi.filter((s) => fit(roleOf(getP(lineup.starters[s.key]).position), s.pos) < 2).length;
  const benchGK = bench.some((id) => roleOf(getP(id).position) === 'GK');
  const checks = [
    { l: fixture ? 'ok' : 'no', t: fixture ? 'Fixture selected' : 'Select a registered fixture' },
    { l: savedPool.length >= SQUAD_MIN ? 'ok' : 'no', t: 'Squad list saved ' + savedPool.length + '/' + (poolMax === Infinity ? 'open' : poolMax) },
    { l: starterIds.length === 11 ? 'ok' : 'no', t: 'Starting XI ' + starterIds.length + '/11' },
    { l: !gkId ? 'no' : roleOf(getP(gkId).position) === 'GK' ? 'ok' : 'wn', t: !gkId ? 'No goalkeeper in goal' : roleOf(getP(gkId).position) === 'GK' ? 'Goalkeeper in goal' : 'Goal player is not listed as a goalkeeper' },
    { l: bench.length <= rules.maxBench ? 'ok' : 'no', t: 'Substitutes ' + bench.length + (rules.maxBench === Infinity ? ' (open)' : '/' + rules.maxBench) },
    { l: captain ? 'ok' : 'wn', t: captain ? 'Captain named' : 'No captain named' },
    { l: matchType === 'friendly' || benchGK ? 'ok' : 'wn', t: matchType === 'friendly' || benchGK ? 'Bench goalkeeper cover' : 'No goalkeeper on the bench' },
  ];
  if (offCount) checks.push({ l: 'wn', t: offCount + ' player' + (offCount === 1 ? '' : 's') + ' out of natural position' });
  const outside = lineup.squad.filter((i) => !savedPool.includes(i)).length;
  if (outside) checks.push({ l: 'no', t: outside + ' selected player(s) not in the saved squad list' });
  const blocked = checks.some((c) => c.l === 'no');

  function payload(nextStatus) {
    return {
      formation,
      starters: slots.filter((s) => lineup.starters[s.key]).map((s) => { const p = getP(lineup.starters[s.key]); return { slot_id: s.key, position: s.pos, player_id: lineup.starters[s.key], player_name: pname(p), jersey_number: shirt(p) }; }),
      substitutes: bench.map((id) => { const p = getP(id); return entry(p, id); }),
      captain_id: captain, goalkeeper_id: gkId, notes, status: nextStatus, expected_revision: revision,
    };
  }
  const nm = (ids) => ids.map((i) => pname(getP(i))).join(', ');
  const logAct = (items) => setActivity((a) => items.map((t) => ({ at: new Date().toISOString(), text: t })).concat(a));

  function failSave(e, what) {
    if ([403, 409, 423].includes(e.status)) {
      refreshFixtures();
      const m = e.status === 409 ? 'The ' + what + ' was updated elsewhere. The latest version is loaded; unsaved changes were discarded.' : e.message;
      toast(m, 'error'); return loadFixture(fixture, m);
    }
    notify(e.message, 'red'); toast(e.message, 'error');
  }
  const begin = () => { if (lock.current) return false; if (!canEdit || Date.now() >= ko) { notify(closedMsg || 'The match has started. Submissions are closed.', 'amber'); return false; } return true; };
  const hold = (v) => { lock.current = v; setBusy(v); };
  async function save(nextStatus) {
    if (!begin()) return;
    if (!canLineup) { deny(); return; }
    if (nextStatus === 'submitted' && blocked) { notify('Resolve the red items in the checklist before submitting.', 'amber'); return; }
    const submitted = nextStatus === 'submitted', xiNow = Object.values(lineup.starters), benchNow = bench.slice();
    const prev = new Set(savedLine.xi.concat(savedLine.bench)), cur = new Set(xiNow.concat(benchNow));
    const dropped = [...prev].filter((i) => !cur.has(i)), changed = [...cur].filter((i) => !prev.has(i) || xiNow.includes(i) !== savedLine.xi.includes(i));
    hold(true); notify('Saving lineup…', 'blue');
    try {
      const d = await api(apiPath('matchday-lineups', fixture), { method: 'PUT', body: JSON.stringify(Object.assign(payload(nextStatus), { dropped_ids: dropped, changed_ids: changed, notify_players: submitted })) });
      setRevision(d.revision || revision); setStatus(d.status || nextStatus);
      setMeta((v) => Object.assign({}, v, { lineupState: d.status === 'updated' || (submitted && (isSent(v.lineupState) || history.some((h) => h.status === 'submitted'))) ? 'updated' : d.status || nextStatus }));
      api(apiPath('matchday-lineups', fixture)).then((r) => setHistory((r.lineup && r.lineup.revision_history) || [])).catch(() => {});   // history refresh must not report a saved lineup as failed
      if (submitted) {
        setSavedLine({ xi: xiNow, bench: benchNow });
        logAct([changed.length && 'Lineup updated: ' + nm(changed) + '. Players notified.', dropped.length && 'Dropped from lineup/bench: ' + nm(dropped) + '. Players notified.', !changed.length && !dropped.length && 'Lineup re-submitted with no player changes.'].filter(Boolean));
      } else logAct(['Draft saved. Players are not notified until you submit.']);
      const m = d.message || (submitted ? 'Lineup submitted. Players notified.' : 'Draft saved.'); notify(m, 'green'); toast(m, 'success');
    } catch (e) { await failSave(e, 'lineup'); }
    finally { hold(false); }
  }

  function poolAdd(id) {
    if (!canEdit) { deny(); return; }
    const p = getP(id);
    if (isUnavail(p)) { notify(pname(p) + ' is ' + String(p.status || p.availability).toLowerCase() + ' and cannot be added.', 'amber'); return; }
    if (pool.length >= poolMax) { notify('Squad list is limited to ' + poolMax + ' players for this match type.', 'amber'); return; }
    setPool(pool.concat(id)); setNote(null);
  }
  function poolRemove(id) {
    if (!canEdit) { deny(); return; }
    setPool(pool.filter((i) => i !== id)); setNote(null);
  }
  async function saveSquad() {
    if (!begin()) return;
    if (pool.length > poolMax) { notify('Reduce the squad list to ' + poolMax + ' players.', 'amber'); return; }
    const added = pool.filter((i) => !savedPool.includes(i)), removed = savedPool.filter((i) => !pool.includes(i));
    if (!added.length && !removed.length) { notify('No squad list changes to save.', 'blue'); return; }
    const stripped = removed.filter((i) => lineup.squad.includes(i));
    if (stripped.length && !window.confirm(nm(stripped) + (stripped.length > 1 ? ' are' : ' is') + ' in your lineup/bench and will be removed from it. Continue?')) return;
    hold(true); notify('Saving squad list…', 'blue');
    try {
      const d = await api(apiPath('matchday-squads', fixture), { method: 'PUT', body: JSON.stringify({
        player_ids: pool, players: pool.map((i) => entry(getP(i), i)),
        added_ids: added, removed_ids: removed, expected_revision: poolRev, notify_players: true }) });
      setSavedPool(pool.slice()); setPoolRev(d.revision || poolRev + 1);
      setMeta((v) => Object.assign({}, v, { squadState: v.squadState ? 'updated' : 'draft' }));
      if (stripped.length) {   // server removes them from the saved lineup too; mirror it locally
        let st = lineup; stripped.forEach((i) => { st = removePlayer(st, i); }); setLineup(st);
        setSavedLine((l) => ({ xi: l.xi.filter((i) => !stripped.includes(i)), bench: l.bench.filter((i) => !stripped.includes(i)) }));
        if (d.lineup_revision) setRevision(d.lineup_revision);
      }
      logAct([added.length && 'Added to squad list: ' + nm(added) + '. Player notifications sent where delivery succeeded.', removed.length && 'Removed from squad list: ' + nm(removed) + '.', stripped.length && 'Also removed from lineup/bench: ' + nm(stripped) + '.'].filter(Boolean));
      const m = d.message || 'Squad list saved · ' + added.length + ' added, ' + removed.length + ' removed. Player notifications are sent once per selected player.'; notify(m, 'green'); toast(m, 'success');
    } catch (e) { await failSave(e, 'squad list'); }
    finally { hold(false); }
  }

  /* Available = roster players not yet in the matchday squad (no duplicate listing of selected players) */
  const available = savedPool.filter((i) => !lineup.squad.includes(i)).map(getP);
  const rosterView = available.filter((p) => matches(p, lineFilter, q));
  const benchLimit = rules.maxBench === Infinity ? 'open' : rules.maxBench;
  const squadLimit = rules.maxBench === Infinity ? '' : '/' + (11 + rules.maxBench);

  const selSlot = selected ? slotMap[selected] : null, selId = selected ? lineup.starters[selected] : '', selP = selId ? getP(selId) : null;
  const groups = GROUP_ORDER.map((g) => ({ g, list: slots.filter((s) => s.grp === g) })).filter((o) => o.list.length);

  const rosterForPool = roster.filter((p) => !pool.includes(pid(p)) && matches(p, rFilter, rq));
  const stateOf = (v, dirty) => (closedMsg ? (kickedOff ? 'Locked after kick-off' : 'Locked') + ' · ' : '') + (stateText(v) || 'Not started') + (dirty && !closedMsg ? ' · unsaved changes' : '');
  const opp = meta.opponent || (currentFixture && currentFixture.opponent_status);
  const oppText = opp && typeof opp === 'object' ? ['squad', 'lineup'].filter((k) => stateText(opp[k])).map((k) => k + ': ' + stateText(opp[k])).join(', ') : stateText(opp);
  const phasesEl = (<div class="phases">
    <div class={'phase ' + (canEdit ? 'open' : 'locked')}><b>1 · Your squad list</b><span>{stateOf(meta.squadState, poolDirty)}</span><small>{savedPool.length} saved</small></div>
    <div class={'phase ' + (!canEdit ? 'locked' : canLineup ? 'open' : 'wait')}><b>2 · Your lineup and bench</b><span>{stateOf(meta.lineupState)}</span><small>{canEdit && !canLineup ? 'Waiting for a saved squad of ' + SQUAD_MIN + '+ players' : 'Revision ' + revision}</small></div>
  </div>);
  const squadEl = ready ? (<section class="card">
    <div class="card-title"><span>Squad list · {pool.length}{poolMax === Infinity ? '' : '/' + poolMax} <span class={'badge ' + (canEdit ? 'badge-green' : 'badge-grey')}>{canEdit ? 'Open' : 'Locked'}</span></span>
      <button class="btn btn-primary btn-sm" disabled={busy || !canEdit || !poolDirty} onClick={saveSquad}>{busy ? 'Saving…' : 'Save squad list'}</button></div>
    <div class="two">
      <div>
        <label class="fl">Club roster</label>
        <input class="fc" placeholder="Search name, position, #" value={rq} onInput={(e) => setRq(e.target.value)} />
        <LineFilter value={rFilter} onPick={setRFilter} />
        <div class="rlist">{rosterForPool.map((p) => { const id = pid(p); return (<PlayerRow key={id} p={p} attrs={{ onClick: () => poolAdd(id) }} extra={isUnavail(p) ? (<span class="badge badge-red">{String(p.status || p.availability)}</span>) : null}>
          <button type="button" class="btn btn-outline btn-sm" disabled={!canEdit || isUnavail(p)} aria-label={'Add ' + pname(p)} onClick={(e) => { e.stopPropagation(); poolAdd(id); }}><i class="fas fa-plus"></i> Add</button></PlayerRow>); })}</div>
        {!rosterForPool.length ? (<div class="empty">{roster.length ? 'No roster players match, or all are already in the squad list.' : 'No registered players available for selection.'}</div>) : null}
      </div>
      <div>
        <label class="fl">Squad list for this match</label>
        <div class="rlist">{pool.map((id) => { const p = getP(id); return (<PlayerRow key={id} p={p} label={savedPool.includes(id) ? '' : ' · unsaved'}>
          <button type="button" class="ib" title="Remove from squad list" aria-label={'Remove ' + pname(p)} disabled={!canEdit} onClick={() => poolRemove(id)}><i class="fas fa-xmark"></i></button></PlayerRow>); })}</div>
        {!pool.length ? (<div class="empty">Add players from the club roster. You can update the squad list until the scheduled kick-off.</div>) : null}
      </div>
    </div>
    {poolDirty ? (<div class="hint"><i class="fas fa-bell"></i> Unsaved: {pool.filter((i) => !savedPool.includes(i)).length} to add, {savedPool.filter((i) => !pool.includes(i)).length} to remove. Affected players are notified when you save.</div>) : null}
  </section>) : null;
  const activityEl = ready ? (<section class="card">
    <div class="card-title"><span>Notifications & activity</span></div>
    {activity.length ? activity.slice(0, 12).map((a, i) => (<div key={i} class="act"><time>{a.at ? new Date(a.at).toLocaleString() : ''}</time><span>{a.text || a.message}</span></div>)) : (<div class="empty">Squad and lineup changes, and the players notified about them, appear here.</div>)}
  </section>) : null;

  return (<div>
    <div class="topbar">
      <div><h1>Matchday Team Sheet</h1><p>Select players from the club roster, set positions on the pitch and submit the official matchday squad.</p></div>
      <span class="badge badge-dark">{!currentFixture ? 'No fixture' : sideOf(currentFixture, side) ? sideOf(currentFixture, side) + ' club' : 'Your club'}</span>
    </div>
    {note ? (<div class={'note note-' + note.l}>{note.t}</div>) : null}

    <div class="card">
      <div class="toolbar">
        <div><label class="fl">Registered fixture</label><select class="fc" value={fixture} disabled={busy || list !== 'ready'} onChange={(e) => { setFixture(e.target.value); setNote(null); }}><option value="">{list === 'loading' ? 'Loading fixtures…' : 'Choose a fixture…'}</option>{liveFixtures.map((f) => (<option key={fixtureId(f)} value={fixtureId(f)}>{teamsOf(f)} · {whenOf(f)}</option>))}</select></div>
        <div><label class="fl">Match type</label><select class="fc" value={typeOverride} onChange={(e) => setTypeOverride(e.target.value)}><option value="">Auto · {RULES[detectType(currentFixture)].label}</option>{Object.keys(RULES).map((k) => (<option key={k} value={k}>{RULES[k].label}</option>))}</select></div>
        <div><label class="fl">Formation</label><select class="fc" value={formation} disabled={!canLineup} onChange={(e) => changeFormation(e.target.value)}>{Object.keys(FORMATIONS).map((f) => (<option key={f} value={f}>{f}</option>))}</select></div>
        <div><label class="fl">Captain</label><select class="fc" value={captain} disabled={!canLineup} onChange={(e) => setCaptain(e.target.value)}><option value="">Select captain</option>{lineup.squad.map((id) => (<option key={id} value={id}>{pname(getP(id))}</option>))}</select></div>
      </div>
      <div class="fixture-strip">
        <div>{currentFixture ? (<><b>{teamsOf(currentFixture)}</b><br />{whenOf(currentFixture)} · {venueOf(currentFixture)}<br />Your side: {sideOf(currentFixture, side).toUpperCase() || 'not supplied'}</>) : 'No fixture selected'}</div>
        <div><span class={'badge ' + (matchType === 'friendly' ? 'badge-green' : 'badge-blue')}>{rules.label}</span> {rules.text}</div>
      </div>
    </div>

    {list === 'error' || load.state === 'error' ? (<div class="card"><div class="empty">Could not load matchday data.<br /><button class="btn btn-outline btn-sm" onClick={() => { if (list === 'error') loadFixtures(); else { refreshFixtures(); loadFixture(fixture); } }}>Try again</button></div></div>) : null}
    {list === 'ready' && !liveFixtures.length ? (<div class="card"><div class="empty">No accepted matches yet. A fixture appears here automatically after both clubs accept a match request.</div></div>) : null}
    {fixture && load.state === 'loading' ? (<div class="card"><div class="empty">Loading your squad and lineup…</div></div>) : null}
    {ready ? (<div>
    <div class="note note-blue">You are submitting for your club only. Your opponent submits its own squad and lineup separately.{oppText ? ' Opponent status: ' + oppText + '.' : ''}</div>
    {closedMsg ? (<div class="note note-amber">{closedMsg}</div>) : null}
    {phasesEl}{squadEl}
    <div class="workspace">
      <div>
        <section class="card">
          <div class="card-title"><span>Starting XI {starterIds.length}/11 · {formation}</span>
            <span class="row"><button class="btn btn-outline btn-sm" onClick={arrange} disabled={!canLineup || !bench.length}>Auto-arrange</button><button class="btn btn-ghost btn-sm" onClick={clearAll} disabled={!canLineup || !lineup.squad.length}>Clear all</button></span></div>
          <div class="pitch-bench-grid">
            <div class="pitch-col">
              <div class="pitch"><PitchSvg />
                {slots.map((sl) => { const id = lineup.starters[sl.key], p = id ? getP(id) : null; return (<PitchNode key={sl.key} sl={sl} p={p} captain={id && id === captain} sel={selected === sl.key} over={over === sl.key} off={!!p && fit(roleOf(p.position), sl.pos) < 2}
                  onTap={slotTap} onDrop={dropSlot} onOver={(k) => over !== k && setOver(k)} onLeave={() => setOver('')} onDragStart={dragStart} />); })}
              </div>
              {selSlot ? (<div class="selbar">
                {selP ? (<><div class="nm"><span>{pname(selP)} · {selSlot.pos}</span><button type="button" class="ib" aria-label="Close" onClick={() => setSelected('')}><i class="fas fa-xmark"></i></button></div>
                  <select aria-label="Move to position" value={selected} onChange={(e) => assign(selId, e.target.value)}>
                    <option value="">Move to substitute bench</option>
                    {groups.map((gr) => (<optgroup key={gr.g} label={GROUPS[gr.g]}>{gr.list.map((s) => (<option key={s.key} value={s.key}>{s.pos} · {lineup.starters[s.key] === selId ? 'current' : lineup.starters[s.key] ? pname(getP(lineup.starters[s.key])) : 'open'}</option>))}</optgroup>))}
                  </select>
                  <div class="row"><button type="button" class={'btn btn-sm ' + (captain === selId ? 'btn-primary' : 'btn-outline')} onClick={() => toggleCaptain(selId)}>Captain</button><button type="button" class="btn btn-outline btn-sm" onClick={() => assign(selId, '')}>To bench</button><button type="button" class="btn btn-ghost btn-sm" onClick={() => removeFromSquad(selId)}>Remove</button></div></>)
                : (<><div class="nm"><span>Open position · {selSlot.pos}</span><button type="button" class="ib" aria-label="Close" onClick={() => setSelected('')}><i class="fas fa-xmark"></i></button></div><div>Tap a substitute or an available player to fill this position.</div></>)}
              </div>) : (<div class="hint">Drag players onto the pitch, or tap a position, then a player. Tap a player on the pitch to edit or swap.</div>)}
            </div>

            <div class="bench-panel">
              <div class="card-title"><span>Substitutes</span><span class={'badge ' + (bench.length > rules.maxBench ? 'badge-red' : 'badge-blue')}>{bench.length}/{benchLimit}</span></div>
              <div class={'drop plist' + (benchOver ? ' over' : '')} onDragOver={(e) => { e.preventDefault(); if (!benchOver) setBenchOver(true); }} onDragLeave={() => setBenchOver(false)} onDrop={dropBench}>
                {bench.map((id) => (<BenchRow key={id} p={getP(id)} captain={id === captain} armed={armed === id} onArm={armPlayer} onRemove={removeFromSquad} onCaptain={toggleCaptain} onDragStart={dragStart} />))}
                {!bench.length ? (<div class="empty">Players not in the starting XI appear here. Drop a player to bench them.</div>) : null}
              </div>
              <div class="hint">Matchday squad {lineup.squad.length}{squadLimit}</div>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-title"><span>Submission</span><button class="linkbtn" onClick={() => setShowHist(!showHist)} disabled={!history.length}>{history.length ? (showHist ? 'Hide' : 'Show') + ' revision history (' + history.length + ')' : 'No revision history yet'}</button></div>
          <div class="checks">{checks.map((c, i) => (<div key={i}><i class={'fas ' + (c.l === 'ok' ? 'fa-circle-check ok' : c.l === 'wn' ? 'fa-triangle-exclamation wn' : 'fa-circle-xmark no')}></i><span>{c.t}</span></div>))}</div>
          <label class="fl">Team / DCO notes</label><input class="fc" value={notes} onInput={(e) => setNotes(e.target.value)} disabled={!canLineup} placeholder="Optional tactical or matchday notes" />
          <div class="actions"><span class="grow"></span>
            <button class="btn btn-outline" disabled={busy || !canLineup} onClick={() => save('draft')}>Save draft</button>
            <button class="btn btn-primary" disabled={busy || blocked || !canLineup} onClick={() => save('submitted')}>{busy ? 'Saving…' : 'Submit / Update lineup'}</button>
          </div>
          <div class="hint">Squad, starting XI and substitutes can be submitted or updated until the scheduled kick-off. Editing closes when the match begins.</div>
          {Number.isFinite(ko) && canLineup ? <div class="countdown-row"><Countdown to={ko} label="Lineup closes in" doneLabel="Lineup closed" title="Matchday lineup" detail="The lineup can be submitted or changed until kick-off. The officer tracking the match takes every starting position and substitute from it." /></div> : null}
          {showHist && history.length ? (<div class="hist">{history.slice().reverse().map((it, i) => (<div key={i}><b>Revision {it.revision || '—'} · {String(it.status || 'draft').toUpperCase()}</b><span>{it.saved_at ? new Date(it.saved_at).toLocaleString() : 'Previous saved version'}</span></div>))}</div>) : null}
        </section>
      </div>

      <section class="card">
        <div class="card-title"><span>Squad list · available for lineup {available.length}</span><input class="fc" style="width:170px" placeholder="Search name, position, #" value={q} onInput={(e) => setQ(e.target.value)} /></div>
        <LineFilter value={lineFilter} onPick={setLineFilter} />
        <div class="rlist">{rosterView.map((p) => { const id = pid(p); return (<PlayerRow key={id} p={p} attrs={{ draggable: true, onDragStart: (e) => dragStart(e, id, 'roster'), onClick: () => addFromRoster(id) }}>
            <button type="button" class="btn btn-outline btn-sm" aria-label={'Add ' + pname(p)} onClick={(e) => { e.stopPropagation(); addFromRoster(id); }}><i class="fas fa-plus"></i> Add</button></PlayerRow>); })}</div>
        {!rosterView.length ? (<div class="empty">{savedPool.length ? (available.length ? 'No players match this filter.' : 'Every squad-list player is already in the lineup or on the bench.') : 'Save your squad list first. Only squad-list players can be placed in the lineup or bench.'}</div>) : null}
      </section>
    </div>
    {activityEl}
    </div>) : null}
  </div>);
}

/** Native entry point used by the Match Centre. */
export default function MatchdayLineup({ clubId: id, matchId, toast }) {
  clubId = String(id || '');
  return (
    <div class="cd-lineup">
      <div class="cd-root"><App key={clubId} wantedMatch={matchId || ''} toast={toast} /></div>
    </div>
  );
}
