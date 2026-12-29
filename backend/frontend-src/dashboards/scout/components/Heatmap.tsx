/**
 * Heatmap — where a player's recorded actions happened, for one match or a whole season.
 *
 * Self-contained: this file and heatmap.css are this dashboard's own copy and import nothing else
 * from the dashboard. Every point comes from a tracker event that carries a pitch location; there
 * is no estimation and nothing is drawn when no location was recorded.
 *
 * All actions are turned to one attacking direction (left → right), so two halves, home and away
 * matches and a full season can be laid on the same pitch. Views: Overview (three upright pitches —
 * minutes by position, heat map and one group of actions with its area of activity), Heatmap
 * (density), Actions (each action by type and outcome), Zones (18-zone grid with shares) and
 * Timeline. Filters: position played, action type and half.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import './heatmap.css';

type Dict = Record<string, any>;
type View = 'report' | 'heat' | 'actions' | 'zones' | 'timeline';
type Family = 'attack' | 'passing' | 'defence' | 'goalkeeping' | 'discipline';
interface Point { x: number; y: number; }
export interface HeatEvent {
  id: string; metric: string; valueType: string; success: boolean | null; period: 1 | 2; seconds: number | null; position: string;
  location: Point | null; matchLabel: string; family: Family;
}
export interface HeatmapProps {
  /** Match records as the stats endpoints return them (events, heatmap_events, action_timeline …). */
  matches: Dict[];
  title?: string;
  /** Shown as the heading of the Overview board. */
  playerName?: string;
  /** Show which match an action belongs to (season view). */
  showMatch?: boolean;
  defaultOpen?: boolean;
}

/* ── Reading events ─────────────────────────────────────────────────────── */
const FAMILY: Record<string, Family> = {
  goals: 'attack', assists: 'attack', shots: 'attack', key_passes: 'attack', big_chances: 'attack', crosses: 'attack', dribbles: 'attack', carries: 'attack', fouls_won: 'attack',
  passes: 'passing', distribution: 'passing',
  tackles: 'defence', interceptions: 'defence', clearances: 'defence', blocks: 'defence', recoveries: 'defence', duels: 'defence', pressure_actions: 'defence',
  saves: 'goalkeeping', punches: 'goalkeeping', claims: 'goalkeeping', shots_faced: 'goalkeeping',
  fouls_committed: 'discipline', possession_losses: 'discipline', defensive_errors: 'discipline', offsides: 'discipline', cards: 'discipline',
};
const FAMILY_LABEL: Record<Family, string> = { attack: 'Attacking', passing: 'Passing', defence: 'Defending', goalkeeping: 'Goalkeeping', discipline: 'Losses & fouls' };
const SINGULAR: Record<string, string> = { goal: 'goals', assist: 'assists', shot: 'shots', pass: 'passes', dribble: 'dribbles', cross: 'crosses', foul_won: 'fouls_won', foul_committed: 'fouls_committed', duel: 'duels', tackle: 'tackles', interception: 'interceptions', clearance: 'clearances', key_pass: 'key_passes', carry: 'carries', block: 'blocks', recovery: 'recoveries', defensive_error: 'defensive_errors', pressure_action: 'pressure_actions', save: 'saves', punch: 'punches', card: 'cards', offside: 'offsides', big_chance: 'big_chances', possession_loss: 'possession_losses', shot_faced: 'shots_faced', claim: 'claims' };
const GOOD = new Set(['success', 'successful', 'won', 'on_target', 'saved', 'goal', 'completed', 'accepted']);
const BAD = new Set(['failure', 'failed', 'unsuccessful', 'lost', 'off_target', 'blocked', 'missed', 'conceded']);

const words = (value: unknown): string => String(value ?? '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim();
const first = (source: Dict | null | undefined, keys: string[]): any => { for (const key of keys) { const value = source?.[key]; if (value !== undefined && value !== null && value !== '') return value; } return undefined; };

function rawLocation(event: Dict): Point | null {
  const source = (event.location && typeof event.location === 'object' ? event.location : null) ?? (event.coordinates && typeof event.coordinates === 'object' ? event.coordinates : null) ?? event;
  let x = Number(source.x), y = Number(source.y);
  if (source.x === undefined || source.x === null || source.x === '' || source.y === undefined || source.y === null || source.y === '' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x > 1 || y > 1) { x /= 100; y /= 100; }
  return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y };
}
/** The tracker's zone weight for a location when attacking left → right (playerEngine.zoneMultiplier). */
const zoneWeight = (x: number, y: number): number => (x > 0.843 && Math.abs(y - 0.5) < 0.298 ? 3 : x > 0.667 ? 2 : x > 0.333 ? 1.5 : 1);
/**
 * Which way the player was attacking when an action was recorded. New events carry it; for older
 * ones it is read back from the stored zone weight, which only fits one of the two directions.
 */
function directionOf(event: Dict, location: Point): 'ltr' | 'rtl' | null {
  const stated = String(event.metadata?.attackingDirection ?? event.metadata?.attacking_direction ?? event.attacking_direction ?? '').toLowerCase();
  if (stated.startsWith('right')) return 'rtl';
  if (stated.startsWith('left')) return 'ltr';
  const weight = Number(event.multiplier);
  if (!Number.isFinite(weight) || weight <= 0) return null;
  const forward = zoneWeight(location.x, location.y) === weight, backward = zoneWeight(1 - location.x, 1 - location.y) === weight;
  return forward === backward ? null : forward ? 'ltr' : 'rtl';
}

function eventsOf(match: Dict, index: number): HeatEvent[] {
  const lists: unknown[] = [match.events, match.heatmap_events, match.action_timeline, match.actionTimeline, match.stat_events, match.heatmap_data, match.heatmapData, match.stats?.events];
  const seen = new Set<string>();
  const rows: { event: Dict; id: string; location: Point | null; direction: 'ltr' | 'rtl' | null; period: 1 | 2 }[] = [];
  lists.forEach((list) => {
    if (!Array.isArray(list)) return;
    list.forEach((event: Dict, n) => {
      if (!event || typeof event !== 'object') return;
      const id = String(first(event, ['event_id', 'eventId', 'id', 'client_event_id']) ?? `${index}-${n}`);
      if (seen.has(id)) return;
      seen.add(id);
      const location = rawLocation(event);
      rows.push({ event, id, location, direction: location ? directionOf(event, location) : null, period: Number(first(event, ['period', 'half']) ?? event.clock?.period) === 2 ? 2 : 1 });
    });
  });
  // An action in the middle third fits both directions: it takes the direction of its own half.
  const fallback = String(match.attacking_direction ?? match.attackingDirection ?? '').toLowerCase().startsWith('right') ? 'rtl' : 'ltr';
  const halfDirection = ([1, 2] as const).map((period) => {
    const known = rows.filter((row) => row.period === period && row.direction);
    const rtl = known.filter((row) => row.direction === 'rtl').length;
    return known.length ? (rtl * 2 > known.length ? 'rtl' : 'ltr') : null;
  });
  const home = String(match.home_team || match.home_team_name || ''), away = String(match.away_team || match.away_team_name || '');
  const matchLabel = [home && away ? `${home} v ${away}` : home || away, String(match.match_date || match.date || '').slice(0, 10)].filter(Boolean).join(' · ');
  const fallbackPosition = String(match.final_position || match.position || match.start_position || match.player_position || '').trim();
  return rows.map(({ event, id, location, direction, period }) => {
    const metricRaw = String(first(event, ['metric', 'metric_key', 'action', 'event_type', 'eventType', 'type']) ?? 'action').trim();
    const metric = SINGULAR[metricRaw] ?? (metricRaw === 'substitution' ? 'substitutions' : metricRaw);
    const outcome = String(first(event, ['outcome_detail', 'outcomeDetail', 'outcome', 'result']) ?? '').toLowerCase();
    const basic = String(event.outcome ?? '').toLowerCase();
    const facing = direction ?? halfDirection[period - 1] ?? fallback;
    const seconds = Number(first(event, ['elapsed_seconds', 'elapsedSeconds']) ?? event.clock?.elapsedSeconds);
    return {
      id: `${index}:${id}`, metric, valueType: String(first(event, ['value_type', 'valueType']) ?? ''),
      success: BAD.has(outcome) || BAD.has(basic) ? false : GOOD.has(outcome) || GOOD.has(basic) ? true : null,
      period, seconds: Number.isFinite(seconds) ? seconds : null,
      position: String(typeof event.position === 'string' ? event.position : '').trim().toUpperCase() || fallbackPosition.toUpperCase(),
      location: location ? (facing === 'rtl' ? { x: 1 - location.x, y: 1 - location.y } : location) : null,
      matchLabel, family: FAMILY[metric] ?? 'attack',
    };
  }).sort((a, b) => a.period - b.period || (a.seconds ?? 0) - (b.seconds ?? 0));
}

/* ── Geometry ───────────────────────────────────────────────────────────── */
const W = 105, H = 68, GX = 42, GY = 27;
const THIRDS = ['Defensive third', 'Middle third', 'Attacking third'];
const CHANNELS = ['Left channel', 'Centre', 'Right channel'];
const inBox = (p: Point): boolean => p.x >= 1 - 16.5 / W && Math.abs(p.y - 0.5) <= 20.16 / H;
const share = (part: number, whole: number): number => (whole ? Math.round((part / whole) * 100) : 0);

/** Smoothed density on a 2.5 m grid, scaled so the busiest cell is 1. */
function density(points: Point[]): number[] {
  const grid = new Array<number>(GX * GY).fill(0);
  const sigma = 2.3, reach = 6;
  points.forEach(({ x, y }) => {
    const cx = x * GX - 0.5, cy = y * GY - 0.5;
    for (let gy = Math.max(0, Math.floor(cy - reach)); gy <= Math.min(GY - 1, Math.ceil(cy + reach)); gy += 1) {
      for (let gx = Math.max(0, Math.floor(cx - reach)); gx <= Math.min(GX - 1, Math.ceil(cx + reach)); gx += 1) {
        const d2 = (gx - cx) ** 2 + (gy - cy) ** 2;
        grid[gy * GX + gx] += Math.exp(-d2 / (2 * sigma * sigma));
      }
    }
  });
  const peak = Math.max(...grid, 0);
  return peak > 0 ? grid.map((value) => value / peak) : grid;
}
const RAMP: [number, [number, number, number], number][] = [
  [0.06, [45, 212, 191], 0.0], [0.2, [52, 211, 153], 0.42], [0.4, [163, 230, 53], 0.6], [0.6, [250, 204, 21], 0.74], [0.8, [249, 115, 22], 0.84], [1, [220, 38, 38], 0.93],
];
function heatColour(value: number): string | null {
  if (value < RAMP[0][0]) return null;
  for (let i = 1; i < RAMP.length; i += 1) {
    if (value <= RAMP[i][0]) {
      const [v0, c0, a0] = RAMP[i - 1], [v1, c1, a1] = RAMP[i];
      const t = (value - v0) / (v1 - v0), mix = (a: number, b: number) => a + (b - a) * t;
      return `rgba(${Math.round(mix(c0[0], c1[0]))},${Math.round(mix(c0[1], c1[1]))},${Math.round(mix(c0[2], c1[2]))},${mix(a0, a1).toFixed(2)})`;
    }
  }
  return 'rgba(220,38,38,.93)';
}
const POSITION_TINTS = ['#ffffff', '#fde047', '#7dd3fc', '#f9a8d4', '#c4b5fd', '#fdba74'];
const clock = (event: HeatEvent): string => (event.seconds === null ? '—' : `${(event.period === 2 ? 45 : 0) + Math.floor(event.seconds / 60) + 1}'`);
const zoneName = (p: Point): string => `${CHANNELS[Math.min(2, Math.floor(p.y * 3))]} · ${THIRDS[Math.min(2, Math.floor(p.x * 3))].toLowerCase()}`;

function PitchLines() {
  return (
    <g fill="none" stroke="rgba(255,255,255,.82)" stroke-width=".38">
      <rect x=".5" y=".5" width={W - 1} height={H - 1} rx=".3" />
      <line x1={W / 2} y1=".5" x2={W / 2} y2={H - 0.5} />
      <circle cx={W / 2} cy={H / 2} r="9.15" />
      <circle cx={W / 2} cy={H / 2} r=".55" fill="rgba(255,255,255,.9)" stroke="none" />
      <rect x=".5" y={H / 2 - 20.16} width="16.5" height="40.32" /><rect x=".5" y={H / 2 - 9.16} width="5.5" height="18.32" />
      <rect x={W - 17} y={H / 2 - 20.16} width="16.5" height="40.32" /><rect x={W - 6} y={H / 2 - 9.16} width="5.5" height="18.32" />
      <circle cx="11.5" cy={H / 2} r=".5" fill="rgba(255,255,255,.9)" stroke="none" /><circle cx={W - 11.5} cy={H / 2} r=".5" fill="rgba(255,255,255,.9)" stroke="none" />
      <path d={`M17 ${H / 2 - 7.3} A9.15 9.15 0 0 1 17 ${H / 2 + 7.3}`} /><path d={`M${W - 17} ${H / 2 - 7.3} A9.15 9.15 0 0 0 ${W - 17} ${H / 2 + 7.3}`} />
      <path d={`M.5 2 A1.5 1.5 0 0 0 2 .5 M${W - 2} .5 A1.5 1.5 0 0 0 ${W - 0.5} 2 M.5 ${H - 2} A1.5 1.5 0 0 1 2 ${H - 0.5} M${W - 2} ${H - 0.5} A1.5 1.5 0 0 1 ${W - 0.5} ${H - 2}`} />
      <rect x="-1.2" y={H / 2 - 3.66} width="1.7" height="7.32" stroke-width=".3" /><rect x={W - 0.5} y={H / 2 - 3.66} width="1.7" height="7.32" stroke-width=".3" />
    </g>
  );
}

/* ── Overview board: three upright pitches, attacking upwards ────────────── */
const VW = 68, VH = 105;
/** A pitch point (x along the length, y across) on the upright pitch: own goal at the bottom. */
const up = (p: Point): Point => ({ x: p.y * VW, y: (1 - p.x) * VH });
/** Where each position stands, attacking left → right (x along the length, y from the left touchline). */
const POSITION_SPOTS: Record<string, [number, number]> = {
  GK: [0.06, 0.5], SW: [0.14, 0.5], CB: [0.21, 0.5], LCB: [0.21, 0.34], RCB: [0.21, 0.66], LB: [0.25, 0.12], RB: [0.25, 0.88], LWB: [0.37, 0.1], RWB: [0.37, 0.9],
  DM: [0.32, 0.5], CDM: [0.38, 0.5], LDM: [0.38, 0.33], RDM: [0.38, 0.67], CM: [0.5, 0.5], LCM: [0.5, 0.32], RCM: [0.5, 0.68], LM: [0.53, 0.11], RM: [0.53, 0.89],
  AM: [0.61, 0.5], CAM: [0.68, 0.5], LW: [0.77, 0.12], RW: [0.77, 0.88], SS: [0.77, 0.5], CF: [0.84, 0.5], ST: [0.91, 0.5], LS: [0.89, 0.33], RS: [0.89, 0.67],
};
const SKY_RAMP: [number, [number, number, number], number][] = [
  [0.07, [96, 122, 214], 0], [0.22, [58, 84, 190], 0.5], [0.45, [18, 38, 142], 0.9], [0.7, [128, 22, 96], 0.95], [0.88, [226, 20, 44], 0.98], [1, [255, 16, 24], 1],
];
function skyColour(value: number): string | null {
  if (value < SKY_RAMP[0][0]) return null;
  for (let i = 1; i < SKY_RAMP.length; i += 1) {
    if (value <= SKY_RAMP[i][0]) {
      const [v0, c0, a0] = SKY_RAMP[i - 1], [v1, c1, a1] = SKY_RAMP[i];
      const t = (value - v0) / (v1 - v0), mix = (a: number, b: number) => a + (b - a) * t;
      return `rgba(${Math.round(mix(c0[0], c1[0]))},${Math.round(mix(c0[1], c1[1]))},${Math.round(mix(c0[2], c1[2]))},${mix(a0, a1).toFixed(2)})`;
    }
  }
  return 'rgba(255,16,24,1)';
}
/** Minutes at each position over the given matches: the per-position split when a match has one, else the start position. */
function minutesByPosition(matches: Dict[]): [string, number][] {
  const totals = new Map<string, number>();
  const add = (code: unknown, minutes: unknown) => {
    const key = String(code ?? '').trim().toUpperCase(), value = Number(minutes);
    if (key && Number.isFinite(value) && value > 0) totals.set(key, (totals.get(key) ?? 0) + value);
  };
  (Array.isArray(matches) ? matches : []).forEach((match) => {
    const split = match?.position_minutes ?? match?.positionMinutes;
    if (split && typeof split === 'object' && !Array.isArray(split) && Object.keys(split).length) Object.entries(split).forEach(([code, minutes]) => add(code, minutes));
    else add(match?.start_position || match?.main_position || match?.position || match?.player_position, first(match, ['minutes_played', 'minutesPlayed', 'minutes']) ?? match?.stats?.minutes_played);
  });
  return [...totals.entries()].map(([code, minutes]) => [code, Math.round(minutes)] as [string, number]).sort((a, b) => b[1] - a[1]);
}
/** Outline around where most of the actions happened: the hull of the 85% of points nearest their centre. */
function activityArea(points: Point[]): Point[] {
  if (points.length < 4) return [];
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length, cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  const core = [...points].sort((a, b) => ((a.x - cx) ** 2 + (a.y - cy) ** 2) - ((b.x - cx) ** 2 + (b.y - cy) ** 2)).slice(0, Math.max(3, Math.ceil(points.length * 0.85)));
  const sorted = core.sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [], upper: Point[] = [];
  sorted.forEach((p) => { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); });
  [...sorted].reverse().forEach((p) => { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); });
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  return hull.length >= 3 ? hull : [];
}

function UprightPitch({ label, children }: { label: string; children?: preact.ComponentChildren }) {
  return (
    <svg class="ehm-up" viewBox={`-1 -1 ${VW + 2} ${VH + 2}`} role="img" aria-label={label}>
      {children}
      <g fill="none" class="ehm-up__lines">
        <rect x="0" y="0" width={VW} height={VH} />
        <line x1="0" y1={VH / 2} x2={VW} y2={VH / 2} />
        <circle cx={VW / 2} cy={VH / 2} r="9.15" />
        <rect x={VW / 2 - 20.16} y="0" width="40.32" height="16.5" /><rect x={VW / 2 - 9.16} y="0" width="18.32" height="5.5" />
        <rect x={VW / 2 - 20.16} y={VH - 16.5} width="40.32" height="16.5" /><rect x={VW / 2 - 9.16} y={VH - 5.5} width="18.32" height="5.5" />
        <path d={`M${VW / 2 - 7.3} 16.5 A9.15 9.15 0 0 0 ${VW / 2 + 7.3} 16.5`} /><path d={`M${VW / 2 - 7.3} ${VH - 16.5} A9.15 9.15 0 0 1 ${VW / 2 + 7.3} ${VH - 16.5}`} />
      </g>
    </svg>
  );
}

function Board({ minutes, cells, located, families, playerName, caption }: { minutes: [string, number][]; cells: number[]; located: (HeatEvent & { location: Point })[]; families: Family[]; playerName?: string; caption: string }) {
  const [family, setFamily] = useState<Family>('defence');
  const chosen: Family | null = families.includes(family) ? family : families[0] ?? null;
  const marks = useMemo(() => located.filter((e) => e.family === chosen).map((e) => ({ id: e.id, ...up(e.location) })), [located, chosen]);
  const area = useMemo(() => activityArea(marks), [marks]);
  const placed = minutes.filter(([code]) => POSITION_SPOTS[code]);
  const unplaced = minutes.filter(([code]) => !POSITION_SPOTS[code]);
  const most = Math.max(...placed.map(([, value]) => value), 1);
  // Bubbles for neighbouring positions (CM and CDM, say) are eased apart so every number and code stays readable.
  const bubbles = useMemo(() => {
    const rows = placed.map(([code, value]) => ({ code, value, r: 3.3 + 3.4 * Math.sqrt(value / most), ...up({ x: POSITION_SPOTS[code][0], y: POSITION_SPOTS[code][1] }) }));
    for (let pass = 0; pass < 24; pass += 1) {
      for (let i = 0; i < rows.length; i += 1) for (let j = i + 1; j < rows.length; j += 1) {
        const a = rows[i], b = rows[j], dx = b.x - a.x, dy = b.y - a.y, gap = Math.hypot(dx, dy) || 0.01;
        const need = a.r + b.r + (Math.abs(dx) < a.r + b.r ? 3.6 : 0.8);   // room for the code under the upper bubble
        if (gap >= need) continue;
        const push = (need - gap) / 2, ux = gap > 0.02 ? dx / gap : 0, uy = gap > 0.02 ? dy / gap : 1;
        a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
      }
      rows.forEach((row) => { row.x = Math.min(VW - row.r - 0.5, Math.max(row.r + 0.5, row.x)); row.y = Math.min(VH - row.r - 4, Math.max(row.r + 0.5, row.y)); });
    }
    return rows;
  }, [minutes]);
  const actionsTitle = chosen === 'defence' ? 'Defensive actions' : chosen ? `${FAMILY_LABEL[chosen]} actions`.replace('Losses & fouls actions', 'Losses & fouls') : 'Actions';
  return (
    <div class="ehm-board">
      {playerName || caption ? <header class="ehm-board__head">{playerName ? <h4>{playerName}</h4> : null}{caption ? <p>{caption}</p> : null}</header> : null}
      <div class="ehm-board__grid">
        <figure>
          <figcaption>Minutes by position</figcaption>
          <UprightPitch label={placed.length ? `Minutes by position: ${minutes.map(([code, value]) => `${code} ${value}`).join(', ')}` : 'No minutes by position recorded'}>
            {bubbles.map(({ code, value, r, ...spot }) => {
              return (
                <g key={code} class="ehm-bubble">
                  <circle cx={spot.x} cy={spot.y} r={r} />
                  <text x={spot.x} y={spot.y + r * 0.2} font-size={(r * 0.74).toFixed(2)}>{value}</text>
                  <text class="ehm-bubble__code" x={spot.x} y={spot.y + r + 3.1}>{code}</text>
                  <title>{`${code}: ${value} minute${value === 1 ? '' : 's'}`}</title>
                </g>
              );
            })}
          </UprightPitch>
          <p class="ehm-board__note">{placed.length ? `${minutes.reduce((sum, [, value]) => sum + value, 0)} minutes in ${minutes.length} position${minutes.length === 1 ? '' : 's'}${unplaced.length ? ` · also ${unplaced.map(([code, value]) => `${code} ${value}'`).join(', ')}` : ''}` : 'No minutes recorded yet'}</p>
        </figure>
        <figure>
          <figcaption>Heat map</figcaption>
          <UprightPitch label={`Heat map of ${located.length} located action${located.length === 1 ? '' : 's'}, attacking upwards`}>
            <defs><filter id="ehm-up-blur" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1.9" /></filter><clipPath id="ehm-up-clip"><rect x="0" y="0" width={VW} height={VH} /></clipPath></defs>
            <g clip-path="url(#ehm-up-clip)" filter="url(#ehm-up-blur)">
              {cells.map((value, index) => { const fill = skyColour(value); return fill ? <rect key={index} x={Math.floor(index / GX) * (VW / GY)} y={(GX - 1 - (index % GX)) * (VH / GX)} width={VW / GY + 0.06} height={VH / GX + 0.06} fill={fill} /> : null; })}
            </g>
          </UprightPitch>
          <p class="ehm-board__note">{located.length ? <><i class="fas fa-arrow-up-long" aria-hidden="true"></i> Attacking direction · {located.length} located action{located.length === 1 ? '' : 's'}</> : 'No pitch locations recorded'}</p>
        </figure>
        <figure>
          <figcaption>
            {families.length > 1 ? (
              <select class="ehm-board__pick" aria-label="Group of actions to plot" value={chosen ?? ''} onChange={(event) => setFamily(event.currentTarget.value as Family)}>
                {families.map((key) => <option key={key} value={key}>{key === 'defence' ? 'Defensive actions' : key === 'discipline' ? FAMILY_LABEL[key] : `${FAMILY_LABEL[key]} actions`}</option>)}
              </select>
            ) : actionsTitle}
          </figcaption>
          <UprightPitch label={`${actionsTitle}: ${marks.length} plotted`}>
            {area.length ? <polygon class="ehm-area" points={area.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')} /> : null}
            {marks.map((mark) => <circle key={mark.id} class="ehm-pin" cx={mark.x} cy={mark.y} r=".62" />)}
          </UprightPitch>
          <p class="ehm-board__note">{marks.length ? `${marks.length} action${marks.length === 1 ? '' : 's'}${area.length ? ' · shaded: main area of activity' : ''}` : 'No actions of this kind recorded'}</p>
        </figure>
      </div>
    </div>
  );
}

function Bar({ label, parts }: { label: string; parts: [string, number][] }) {
  const total = parts.reduce((sum, [, value]) => sum + value, 0);
  return (
    <div class="ehm-bar">
      <div class="ehm-bar__label">{label}</div>
      <div class="ehm-bar__track" role="img" aria-label={`${label}: ${parts.map(([name, value]) => `${name} ${share(value, total)}%`).join(', ')}`}>
        {parts.map(([name, value], index) => (share(value, total) ? <span key={name} class={`ehm-bar__part ehm-bar__part--${index}`} style={`flex:${value} 1 0`}>{share(value, total)}%</span> : null))}
      </div>
      <div class="ehm-bar__keys">{parts.map(([name], index) => <span key={name}><i class={`ehm-bar__dot ehm-bar__part--${index}`}></i>{name}</span>)}</div>
    </div>
  );
}

export default function Heatmap({ matches, title = 'Heatmap & Actions', playerName, showMatch = false, defaultOpen = true }: HeatmapProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [printing, setPrinting] = useState(false);
  const [view, setView] = useState<View>('report');
  const [position, setPosition] = useState('all');
  const [metric, setMetric] = useState('all');
  const [half, setHalf] = useState<'all' | '1' | '2'>('all');
  useEffect(() => {
    const before = () => setPrinting(true), after = () => setPrinting(false);
    window.addEventListener('beforeprint', before); window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, []);

  const events = useMemo(() => (Array.isArray(matches) ? matches : []).flatMap((match, index) => eventsOf(match ?? {}, index)), [matches]);
  const positions = useMemo(() => [...new Set(events.map((e) => e.position).filter(Boolean))], [events]);
  const metrics = useMemo(() => [...new Set(events.map((e) => e.metric).filter((m) => m && m !== 'substitutions'))].sort(), [events]);
  useEffect(() => { if (position !== 'all' && !positions.includes(position)) setPosition('all'); }, [positions, position]);
  useEffect(() => { if (metric !== 'all' && !metrics.includes(metric)) setMetric('all'); }, [metrics, metric]);

  const shown = useMemo(() => events.filter((e) => e.metric !== 'substitutions' && (position === 'all' || e.position === position) && (metric === 'all' || e.metric === metric) && (half === 'all' || String(e.period) === half)), [events, position, metric, half]);
  const located = useMemo(() => shown.filter((e): e is HeatEvent & { location: Point } => !!e.location), [shown]);
  const cells = useMemo(() => density(located.map((e) => e.location)), [located]);
  const zones = useMemo(() => { const grid = new Array<number>(18).fill(0); located.forEach(({ location }) => { grid[Math.min(2, Math.floor(location.y * 3)) * 6 + Math.min(5, Math.floor(location.x * 6))] += 1; }); return grid; }, [located]);
  const thirds = [0, 1, 2].map((third) => located.filter((e) => Math.min(2, Math.floor(e.location.x * 3)) === third).length);
  const channels = [0, 1, 2].map((channel) => located.filter((e) => Math.min(2, Math.floor(e.location.y * 3)) === channel).length);
  const boxCount = located.filter((e) => inBox(e.location)).length;
  const oppositionHalf = located.filter((e) => e.location.x >= 0.5).length;
  const busiest = zones.reduce((best, count, index) => (count > zones[best] ? index : best), 0);
  const averages = useMemo(() => positions.map((code, index) => {
    const own = located.filter((e) => e.position === code);
    return own.length ? { code, count: own.length, tint: POSITION_TINTS[index % POSITION_TINTS.length], x: own.reduce((s, e) => s + e.location.x, 0) / own.length, y: own.reduce((s, e) => s + e.location.y, 0) / own.length } : null;
  }).filter((row): row is { code: string; count: number; tint: string; x: number; y: number } => !!row), [positions, located]);
  const families = useMemo(() => (Object.keys(FAMILY_LABEL) as Family[]).filter((family) => located.some((e) => e.family === family)), [located]);
  const minutes = useMemo(() => minutesByPosition(matches), [matches]);
  const caption = useMemo(() => {
    const list = Array.isArray(matches) ? matches : [];
    const names = [...new Set(list.map((m) => String(m?.competition || m?.competition_name || '').trim()).filter(Boolean))];
    if (list.length === 1) return [events[0]?.matchLabel, names[0]].filter(Boolean).join(' · ');
    return [names.length === 1 ? names[0] : '', `${list.length} matches`].filter(Boolean).join(' · ');
  }, [matches, events]);
  const filtered = position !== 'all' || metric !== 'all' || half !== 'all';
  const visible = open || printing;
  const hasLocations = events.some((e) => e.location);

  return (
    <section class="ehm" aria-label={title}>
      <button type="button" class="ehm-head" aria-expanded={visible} onClick={() => setOpen((value) => !value)}>
        <span class="ehm-head__icon"><i class="fas fa-fire" aria-hidden="true"></i></span>
        <span class="ehm-head__copy">
          <span class="ehm-head__title">{title}</span>
          <span class="ehm-head__meta">{events.length ? `${events.filter((e) => e.location).length} located of ${events.length} recorded action${events.length === 1 ? '' : 's'}${positions.length ? ` · played at ${positions.join(', ')}` : ''}` : 'No recorded actions yet'}</span>
        </span>
        <i class={`fas fa-chevron-${visible ? 'up' : 'down'} ehm-head__chevron`} aria-hidden="true"></i>
      </button>

      {visible ? (
        <div class="ehm-body">
          {events.length === 0 ? <p class="ehm-empty"><i class="fas fa-location-crosshairs" aria-hidden="true"></i> No actions have been recorded yet.</p> : (
            <>
              <div class="ehm-controls">
                <div class="ehm-tabs" role="tablist" aria-label="Heatmap view">
                  {([['report', 'Overview', 'fa-table-columns'], ['heat', 'Heatmap', 'fa-fire'], ['actions', 'Actions', 'fa-crosshairs'], ['zones', 'Zones', 'fa-table-cells'], ['timeline', 'Timeline', 'fa-list-ol']] as [View, string, string][]).map(([id, label, icon]) => (
                    <button type="button" key={id} role="tab" aria-selected={view === id} class={view === id ? 'is-active' : ''} onClick={() => setView(id)}><i class={`fas ${icon}`} aria-hidden="true"></i> {label}</button>
                  ))}
                </div>
                <div class="ehm-filters">
                  {positions.length > 1 ? (
                    <div class="ehm-chips" role="group" aria-label="Position played">
                      <button type="button" class={position === 'all' ? 'is-on' : ''} aria-pressed={position === 'all'} onClick={() => setPosition('all')}>All positions</button>
                      {positions.map((code) => <button type="button" key={code} class={position === code ? 'is-on' : ''} aria-pressed={position === code} onClick={() => setPosition(code)}>{code}</button>)}
                    </div>
                  ) : null}
                  <select aria-label="Action type" value={metric} onChange={(event) => setMetric(event.currentTarget.value)}>
                    <option value="all">All actions</option>{metrics.map((key) => <option key={key} value={key}>{words(key)}</option>)}
                  </select>
                  <select aria-label="Half" value={half} onChange={(event) => setHalf(event.currentTarget.value as 'all' | '1' | '2')}>
                    <option value="all">Both halves</option><option value="1">First half</option><option value="2">Second half</option>
                  </select>
                  {filtered ? <button type="button" class="ehm-reset" onClick={() => { setPosition('all'); setMetric('all'); setHalf('all'); }}>Clear filters</button> : null}
                </div>
              </div>

              {view === 'timeline' ? (
                <ol class="ehm-timeline">
                  {shown.length === 0 ? <li class="ehm-empty">No actions match these filters.</li> : shown.map((event) => (
                    <li key={event.id}>
                      <span class="ehm-timeline__min">{clock(event)}</span>
                      <span class={`ehm-dot ehm-dot--${event.family} ${event.success === false ? 'is-miss' : ''}`} aria-hidden="true"></span>
                      <span class="ehm-timeline__what"><strong>{words(event.metric)}</strong>{event.valueType && event.valueType !== event.metric ? ` · ${words(event.valueType)}` : ''}{event.success === false ? ' · unsuccessful' : ''}{showMatch && event.matchLabel ? <small>{event.matchLabel}</small> : null}</span>
                      {event.position ? <span class="ehm-timeline__pos">{event.position}</span> : null}
                      <span class="ehm-timeline__zone">{event.location ? zoneName(event.location) : 'No location'}</span>
                    </li>
                  ))}
                </ol>
              ) : view === 'report' ? (
                <Board minutes={position === 'all' ? minutes : minutes.filter(([code]) => code === position)} cells={cells} located={located} families={families} playerName={playerName} caption={caption} />
              ) : (
                <div class="ehm-stage">
                  <figure class="ehm-pitch">
                    <svg viewBox={`-2 -2 ${W + 4} ${H + 4}`} role="img" aria-label={`${located.length} located actions. ${THIRDS.map((name, i) => `${name} ${share(thirds[i], located.length)}%`).join(', ')}. Attacking left to right.`}>
                      <defs>
                        <linearGradient id="ehm-grass" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#1b6a41" /><stop offset="1" stop-color="#14532d" /></linearGradient>
                        <filter id="ehm-blur" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1.6" /></filter>
                        <clipPath id="ehm-clip"><rect x="0" y="0" width={W} height={H} /></clipPath>
                      </defs>
                      <rect x="-2" y="-2" width={W + 4} height={H + 4} fill="#0f3d24" rx="1.4" />
                      <rect x="0" y="0" width={W} height={H} fill="url(#ehm-grass)" />
                      {[0, 2, 4, 6, 8, 10].map((stripe) => <rect key={stripe} x={(stripe * W) / 12} y="0" width={W / 12} height={H} fill="rgba(255,255,255,.045)" />)}

                      {view === 'heat' ? (
                        <g clip-path="url(#ehm-clip)" filter="url(#ehm-blur)">
                          {cells.map((value, index) => { const fill = heatColour(value); return fill ? <rect key={index} x={(index % GX) * (W / GX)} y={Math.floor(index / GX) * (H / GY)} width={W / GX + 0.05} height={H / GY + 0.05} fill={fill} /> : null; })}
                        </g>
                      ) : null}

                      {view === 'zones' ? (
                        <g>
                          {zones.map((count, index) => {
                            const col = index % 6, row = Math.floor(index / 6), peak = Math.max(...zones, 1);
                            return (
                              <g key={index}>
                                <rect x={(col * W) / 6} y={(row * H) / 3} width={W / 6} height={H / 3} fill={count ? `rgba(250,204,21,${(0.12 + 0.68 * (count / peak)).toFixed(2)})` : 'rgba(255,255,255,0)'} stroke="rgba(255,255,255,.28)" stroke-width=".2" stroke-dasharray="1 1" />
                                {count ? <><text x={(col * W) / 6 + W / 12} y={(row * H) / 3 + H / 6 - 0.6} class="ehm-zone__pct">{share(count, located.length)}%</text><text x={(col * W) / 6 + W / 12} y={(row * H) / 3 + H / 6 + 4.2} class="ehm-zone__n">{count}</text></> : null}
                              </g>
                            );
                          })}
                        </g>
                      ) : null}

                      <PitchLines />

                      {view === 'actions' ? located.map((event) => (
                        <circle key={event.id} cx={event.location.x * W} cy={event.location.y * H} r={event.metric === 'goals' ? 1.9 : 1.25} class={`ehm-mark ehm-mark--${event.family} ${event.success === false ? 'is-miss' : ''} ${event.metric === 'goals' ? 'is-goal' : ''}`}>
                          <title>{`${words(event.metric)}${event.valueType ? ` · ${words(event.valueType)}` : ''}${event.success === false ? ' · unsuccessful' : ''} · ${clock(event)}${event.position ? ` · ${event.position}` : ''}`}</title>
                        </circle>
                      )) : null}

                      {view !== 'zones' ? averages.filter((row) => position === 'all' || row.code === position).map((row) => (
                        <g key={row.code} class="ehm-avg">
                          <circle cx={row.x * W} cy={row.y * H} r="3.4" fill="rgba(15,23,42,.82)" stroke={row.tint} stroke-width=".6" />
                          <text x={row.x * W} y={row.y * H + 0.95} fill={row.tint}>{row.code}</text>
                          <title>{`Average position while playing ${row.code} (${row.count} located action${row.count === 1 ? '' : 's'})`}</title>
                        </g>
                      )) : null}
                    </svg>
                    <figcaption class="ehm-direction"><span>Own goal</span><span class="ehm-direction__arrow"><i class="fas fa-arrow-right-long" aria-hidden="true"></i> Attacking direction</span><span>Opposition goal</span></figcaption>
                    {located.length === 0 ? <p class="ehm-overlay">{hasLocations ? 'No located actions match these filters.' : 'No pitch locations were recorded — a heatmap was not requested for this match.'}</p> : null}
                  </figure>

                  <aside class="ehm-side">
                    <div class="ehm-kpis">
                      <div><strong>{located.length}</strong><span>Located actions</span></div>
                      <div><strong>{share(oppositionHalf, located.length)}%</strong><span>In opposition half</span></div>
                      <div><strong>{boxCount}</strong><span>In opposition box</span></div>
                      <div><strong>{located.length ? `${CHANNELS[Math.floor(busiest / 6)].replace(' channel', '')} · ${THIRDS[Math.floor((busiest % 6) / 2)].replace(' third', '')}` : '—'}</strong><span>Busiest area</span></div>
                    </div>
                    {located.length ? <><Bar label="Thirds of the pitch" parts={THIRDS.map((name, i) => [name.replace(' third', ''), thirds[i]] as [string, number])} /><Bar label="Channels" parts={CHANNELS.map((name, i) => [name.replace(' channel', ''), channels[i]] as [string, number])} /></> : null}
                    {view === 'heat' ? <div class="ehm-legend"><span>Less active</span><i class="ehm-legend__ramp" aria-hidden="true"></i><span>More active</span></div> : null}
                    {view === 'actions' && families.length ? <div class="ehm-legend ehm-legend--marks">{families.map((family) => <span key={family}><i class={`ehm-dot ehm-dot--${family}`} aria-hidden="true"></i>{FAMILY_LABEL[family]}</span>)}<span><i class="ehm-dot ehm-dot--attack is-miss" aria-hidden="true"></i>Hollow = unsuccessful</span></div> : null}
                    {averages.length ? <div class="ehm-legend ehm-legend--marks">{averages.map((row) => <span key={row.code}><i class="ehm-avgkey" style={`border-color:${row.tint}`} aria-hidden="true"></i>{row.code} average position · {row.count}</span>)}</div> : null}
                  </aside>
                </div>
              )}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
