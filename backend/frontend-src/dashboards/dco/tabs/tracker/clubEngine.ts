/**
 * Club tracker engine — pure functions over the event stream.
 *
 * The event list is the single source of truth. The score, the team counters on every button,
 * who is on the field, who is on the bench and each player's goals, assists and cards are all
 * derived from it, so one recorded action can never be counted twice and undoing an action
 * undoes all of its effects.
 */
import { clock as formatClock, uid } from '../../lib/format';
import type { Assignment, ClubEvent, Dict, LineupPlayer, Lineups, PossessionSwitch, Side, TrackingContext } from '../../types';
import { CLUB_FAILURES, CLUB_METRICS, label, outcomeTone } from './metrics';
import { matchSeconds, periodOf, secondsOf, type ClockSnapshot } from './useMatchClock';

export const SIDES: Side[] = ['home', 'away'];
export const other = (side: Side): Side => (side === 'home' ? 'away' : 'home');
const byTime = (a: ClubEvent, b: ClubEvent) => a.absoluteMatchTime - b.absoluteMatchTime || a.recordedAt.localeCompare(b.recordedAt);

/* ── Roster: who is on the field right now ──────────────────── */
export interface OffPlayer extends LineupPlayer { reason: 'substituted' | 'sent_off'; minute: number; }
export interface RosterSide { hasLineup: boolean; complete: boolean; onField: LineupPlayer[]; bench: LineupPlayer[]; off: OffPlayer[]; }
export type Roster = Record<Side, RosterSide>;

export function rosterState(lineups: Lineups, events: ClubEvent[]): Roster {
  const roster = {} as Roster;
  for (const side of SIDES) {
    const lineup = lineups[side];
    roster[side] = { hasLineup: !!lineup, complete: !!lineup?.complete, onField: [...(lineup?.starters ?? [])], bench: [...(lineup?.substitutes ?? [])], off: [] };
  }
  for (const event of [...events].sort(byTime)) {
    const team = roster[event.team];
    const minute = Math.floor(event.absoluteMatchTime / 60) + 1;
    if (event.key === 'substitutions') {
      const outIndex = team.onField.findIndex((p) => p.player_id === event.player_off_id);
      const inIndex = team.bench.findIndex((p) => p.player_id === event.player_on_id);
      if (outIndex < 0 || inIndex < 0) continue;
      const [incoming] = team.bench.splice(inIndex, 1);
      const [outgoing] = team.onField.splice(outIndex, 1, incoming);
      team.off.push({ ...outgoing, reason: 'substituted', minute });
    } else if (event.key === 'cards' && (event.type === 'red' || event.type === 'second_yellow')) {
      for (const list of [team.onField, team.bench]) {
        const index = list.findIndex((p) => p.player_id === event.player_id);
        if (index >= 0) team.off.push({ ...list.splice(index, 1)[0], reason: 'sent_off', minute });
      }
    }
  }
  return roster;
}

/* ── Counters ───────────────────────────────────────────────── */
export type TeamCounts = Record<Side, Record<string, number>>;
export function teamCounts(events: ClubEvent[]): TeamCounts {
  const counts: TeamCounts = { home: {}, away: {} };
  for (const event of events) counts[event.team][event.key] = (counts[event.team][event.key] || 0) + 1;
  return counts;
}
/** Successes (green tick) and failures (red cross) per team and metric, for the buttons that have an outcome. */
export type OutcomeCounts = Record<Side, Record<string, { ok: number; bad: number }>>;
export function outcomeCounts(events: ClubEvent[]): OutcomeCounts {
  const counts: OutcomeCounts = { home: {}, away: {} };
  for (const event of events) {
    const tone = outcomeTone(event.key, event.outcome);
    if (tone === 'neutral') continue;
    const cell = counts[event.team][event.key] ?? (counts[event.team][event.key] = { ok: 0, bad: 0 });
    cell[tone] += 1;
  }
  return counts;
}
export const scoreOf = (events: ClubEvent[]): Record<Side, number> => ({
  home: events.filter((e) => e.key === 'goals' && e.team === 'home').length,
  away: events.filter((e) => e.key === 'goals' && e.team === 'away').length,
});

export interface PlayerLine { player: LineupPlayer; goals: number; assists: number; yellow: number; red: number; on: number | null; off: number | null; state: 'field' | 'bench' | 'off'; }
/** Every squad player with what the tracker has credited to them. Team totals are the sum of these lines. */
export function playerLines(lineups: Lineups, events: ClubEvent[], roster: Roster): Record<Side, PlayerLine[]> {
  const result = { home: [], away: [] } as Record<Side, PlayerLine[]>;
  for (const side of SIDES) {
    const lineup = lineups[side];
    if (!lineup) continue;
    const field = new Set(roster[side].onField.map((p) => p.player_id));
    const bench = new Set(roster[side].bench.map((p) => p.player_id));
    result[side] = [...lineup.starters, ...lineup.substitutes].map((player) => {
      const mine = events.filter((e) => e.team === side);
      const cards = mine.filter((e) => e.key === 'cards' && e.player_id === player.player_id);
      const minute = (e?: ClubEvent) => (e ? Math.floor(e.absoluteMatchTime / 60) + 1 : null);
      return {
        player,
        goals: mine.filter((e) => e.key === 'goals' && e.player_id === player.player_id).length,
        assists: mine.filter((e) => e.key === 'assists' && e.player_id === player.player_id).length,
        yellow: cards.filter((e) => e.type === 'yellow' || e.type === 'second_yellow').length,
        red: cards.filter((e) => e.type === 'red' || e.type === 'second_yellow').length,
        on: minute(mine.find((e) => e.key === 'substitutions' && e.player_on_id === player.player_id)),
        off: minute(mine.find((e) => e.key === 'substitutions' && e.player_off_id === player.player_id)),
        state: field.has(player.player_id) ? 'field' : bench.has(player.player_id) ? 'bench' : 'off',
      };
    });
  }
  return result;
}
export const yellowsOf = (events: ClubEvent[], side: Side, playerId: string): number =>
  events.filter((e) => e.team === side && e.key === 'cards' && e.player_id === playerId && e.type !== 'red').length;

/* ── Possession ─────────────────────────────────────────────── */
export interface Possession { home: number; away: number; currentTeam: Side | null; switches: PossessionSwitch[]; }
const holderAfter = (event: ClubEvent): Side => {
  const lost = event.key === 'goals' || event.key === 'fouls_committed' || event.key === 'offsides' || CLUB_FAILURES.has(event.outcome ?? '')
    || (event.key === 'shots' && event.outcome === 'on_target');
  return lost ? other(event.team) : event.team;
};
/** Share of match time each team held the ball: a team holds it from its action (or a manual switch) until the next change. */
export function possessionOf(events: ClubEvent[], switches: PossessionSwitch[], nowMatchSeconds: number): Possession {
  const timeline = [
    ...events.filter((e) => e.key !== 'substitutions' && e.key !== 'cards').map((e) => ({ time: e.absoluteMatchTime, team: holderAfter(e) })),
    ...switches.map((s) => ({ time: s.absoluteMatchTime, team: s.team })),
  ].sort((a, b) => a.time - b.time);
  const held = { home: 0, away: 0 };
  let current: Side | null = null;
  let since = 0;
  for (const point of timeline) {
    if (current) held[current] += Math.max(0, point.time - since);
    current = point.team;
    since = point.time;
  }
  if (current) held[current] += Math.max(0, nowMatchSeconds - since);
  const total = held.home + held.away;
  const home = total > 0 ? Math.round((held.home / total) * 100) : 50;
  return { home, away: 100 - home, currentTeam: current, switches };
}

/* ── Recording ──────────────────────────────────────────────── */
export interface EventInput {
  team: Side; key: string; type: string | null; outcome: string | null;
  player?: LineupPlayer | null; playerOn?: LineupPlayer | null; playerOff?: LineupPlayer | null;
}
export function buildEvent(input: EventInput, teamName: string, snapshot: ClockSnapshot): ClubEvent {
  const period = periodOf(snapshot.phase);
  const periodSeconds = secondsOf(snapshot);
  const absolute = matchSeconds(period, periodSeconds);
  const metric = CLUB_METRICS[input.key];
  return {
    id: `club-${uid()}`, team: input.team, teamName, key: input.key, metricLabel: metric?.label ?? label(input.key),
    outcome: input.outcome, outcomeLabel: input.outcome ? label(input.outcome) : '', type: input.type, typeLabel: input.type ? (metric?.types.find(([k]) => k === input.type)?.[1] ?? label(input.type)) : '',
    player_id: input.player?.player_id ?? null, player_name: input.player?.player_name ?? null,
    ...(input.key === 'substitutions' ? {
      player_on_id: input.playerOn?.player_id ?? null, player_on_name: input.playerOn?.player_name ?? null,
      player_off_id: input.playerOff?.player_id ?? null, player_off_name: input.playerOff?.player_name ?? null,
    } : {}),
    period, periodSeconds, matchTime: absolute, absoluteMatchTime: absolute, matchClock: formatClock(periodSeconds), recordedAt: new Date().toISOString(),
  };
}

/**
 * Why an action must not be recorded, or '' when it may.
 * Guards against double taps and against actions the laws of the game make impossible.
 */
export function rejectReason(events: ClubEvent[], roster: Roster, candidate: ClubEvent): string {
  const team = roster[candidate.team];
  const same = (e: ClubEvent) => e.team === candidate.team && e.key === candidate.key && e.type === candidate.type && e.outcome === candidate.outcome
    && e.player_id === candidate.player_id && (e.player_on_id ?? null) === (candidate.player_on_id ?? null);
  const twin = [...events].reverse().find(same);
  if (twin && Math.abs(Date.parse(candidate.recordedAt) - Date.parse(twin.recordedAt)) < 1500) return 'That action was just recorded — the second tap was ignored.';
  if (candidate.key === 'substitutions') {
    if (!team.onField.some((p) => p.player_id === candidate.player_off_id)) return 'The player going off is not on the field.';
    if (!team.bench.some((p) => p.player_id === candidate.player_on_id)) return 'The player coming on is not an available substitute.';
  }
  if (team.hasLineup && (candidate.key === 'goals' || candidate.key === 'assists') && !team.onField.some((p) => p.player_id === candidate.player_id)) return 'Choose a player who is on the field.';
  if (candidate.key === 'goals' && candidate.player_id && events.some((e) => e.key === 'goals' && e.team === candidate.team && e.player_id === candidate.player_id && e.absoluteMatchTime === candidate.absoluteMatchTime)) return 'This goal is already recorded for that player at this moment.';
  if (candidate.key === 'cards' && candidate.player_id && team.off.some((p) => p.player_id === candidate.player_id && p.reason === 'sent_off')) return 'That player has already been sent off.';
  return '';
}

/* ── Payloads ───────────────────────────────────────────────── */
export interface ClubState { events: ClubEvent[]; switches: PossessionSwitch[]; clock: ClockSnapshot; }

const matchBlock = (ctx: TrackingContext, a: Assignment, state: ClubState, finished: boolean): Dict => {
  const score = scoreOf(state.events);
  const period = periodOf(state.clock.phase);
  return {
    id: ctx.match_id, match_id: ctx.match_id, homeTeam: ctx.match.home_team || a.homeTeam, awayTeam: ctx.match.away_team || a.awayTeam,
    teams: { homeId: ctx.match.home_club_id || null, awayId: ctx.match.away_club_id || null },
    score, clock: { period, elapsedSeconds: secondsOf(state.clock) }, period, elapsed_seconds: secondsOf(state.clock),
    details: {
      matchDate: ctx.match.match_date || a.matchDate || null, matchTime: ctx.match.match_time || a.matchTime || null, competition: ctx.match.competition || a.competition || null,
      matchType: a.matchType || null, matchCategory: a.category || null, venue: ctx.match.venue || a.venue || null, venueStadium: ctx.match.venue || a.venue || null,
      venueAddress: a.venueAddress || null, venueLGA: a.venueLga || null, venueState: a.venueState || null, venueCountry: a.venueCountry || null,
    },
    status: finished ? 'completed' : 'live',
  };
};

export function clubPayload(mode: 'draft' | 'submit', uidValue: string, ctx: TrackingContext, a: Assignment, state: ClubState, geo: Dict = {}): Dict {
  const nowSeconds = matchSeconds(periodOf(state.clock.phase), secondsOf(state.clock));
  const possession = possessionOf(state.events, state.switches, nowSeconds);
  const score = scoreOf(state.events);
  return {
    schemaVersion: 2, mode, dcoId: uidValue, assignmentId: a.id, assignmentIds: [a.id], supervisorId: a.supervisorId || null, matchId: ctx.match_id,
    tracking_type: 'club', submission_trigger: mode === 'submit' ? 'match_end' : 'autosave',
    homeTeam: ctx.match.home_team || a.homeTeam, awayTeam: ctx.match.away_team || a.awayTeam, homeTeamId: ctx.match.home_club_id || null, awayTeamId: ctx.match.away_club_id || null,
    scoreA: score.home, scoreB: score.away, ...geo,
    match: matchBlock(ctx, a, state, mode === 'submit'),
    clubTracking: {
      events: state.events, possession: { home: possession.home, away: possession.away, switches: state.switches },
      stats: teamCounts(state.events), clock: state.clock,
    },
  };
}

export function livePayload(ctx: TrackingContext, a: Assignment, state: ClubState): Dict {
  const { phase } = state.clock;
  const period = periodOf(phase);
  const possession = possessionOf(state.events, state.switches, matchSeconds(period, secondsOf(state.clock)));
  return {
    assignmentId: a.id, matchId: ctx.match_id, homeTeam: ctx.match.home_team || a.homeTeam, awayTeam: ctx.match.away_team || a.awayTeam,
    status: phase === 'pre' ? 'scheduled' : phase === 'half_time' ? 'half_time' : phase === 'full_time' ? 'finished' : 'live',
    period, elapsedSeconds: secondsOf(state.clock), running: state.clock.startedAt !== null,
    score: scoreOf(state.events), events: state.events, possession: { home: possession.home, away: possession.away },
  };
}

/* ── Local safety copy (instant restore after a reload) ─────── */
export const storageKey = (uidValue: string, mode: string, ids: string[]) => `eneji-dco-tracker:v1:${uidValue}:${mode}:${[...ids].sort().join(',')}`;
export function loadLocal<T>(key: string): T | null {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
}
export function saveLocal(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or unavailable: the server draft still exists */ }
}
export function clearLocal(key: string): void {
  try { localStorage.removeItem(key); } catch { /* nothing to clear */ }
}

/** Best-effort GPS fix in the shape the submit and presence routes read. */
export function readGps(timeoutMs = 8000): Promise<Dict | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) { resolve(null); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ geoStatus: 'granted', geoLat: p.coords.latitude, geoLon: p.coords.longitude, geo_lat: p.coords.latitude, geo_lon: p.coords.longitude, geo_accuracy: p.coords.accuracy, geo_captured_at: p.timestamp }),
      () => resolve(null), { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 15000 });
  });
}

/**
 * Replays the event stream and returns the first player-attributed action that could not have
 * happened (for example a goal by a substitute whose substitution was removed), or ''.
 */
export function firstConflict(lineups: Lineups, events: ClubEvent[]): string {
  const field = { home: new Set((lineups.home?.starters ?? []).map((p) => p.player_id)), away: new Set((lineups.away?.starters ?? []).map((p) => p.player_id)) };
  const bench = { home: new Set((lineups.home?.substitutes ?? []).map((p) => p.player_id)), away: new Set((lineups.away?.substitutes ?? []).map((p) => p.player_id)) };
  for (const event of [...events].sort(byTime)) {
    if (!lineups[event.team]) continue;
    const on = field[event.team];
    if (event.key === 'substitutions') {
      if (!on.has(event.player_off_id ?? '') || !bench[event.team].has(event.player_on_id ?? '')) return `${event.player_on_name} for ${event.player_off_name} (${event.matchClock})`;
      on.delete(event.player_off_id!); bench[event.team].delete(event.player_on_id!); on.add(event.player_on_id!);
    } else if ((event.key === 'goals' || event.key === 'assists') && event.player_id && !on.has(event.player_id)) {
      return `${event.metricLabel} by ${event.player_name} (${event.matchClock})`;
    } else if (event.key === 'cards' && (event.type === 'red' || event.type === 'second_yellow') && event.player_id) {
      on.delete(event.player_id);
    }
  }
  return '';
}

/** Rebuild tracker state from a server draft (GET /api/dco/{id}/widget/draft). */
export function stateFromDraft(draft: Dict | null): ClubState | null {
  const tracking = draft?.club_tracking as Dict | undefined;
  if (!tracking || !Array.isArray(tracking.events)) return null;
  const events: ClubEvent[] = tracking.events.filter((e: Dict) => e && (e.team === 'home' || e.team === 'away') && e.key).map((e: Dict) => ({
    id: String(e.id || e.event_id), team: e.team, teamName: e.teamName || e.team_name || '', key: e.key, metricLabel: e.metricLabel || e.metric_label || label(e.key),
    outcome: e.outcome || null, outcomeLabel: e.outcomeLabel || e.outcome_label || '', type: e.type || null, typeLabel: e.typeLabel || e.type_label || '',
    player_id: e.player_id || null, player_name: e.player_name || null, player_on_id: e.player_on_id || null, player_on_name: e.player_on_name || null,
    player_off_id: e.player_off_id || null, player_off_name: e.player_off_name || null, period: Number(e.period) === 2 ? 2 : 1,
    periodSeconds: Number(e.periodSeconds ?? e.period_seconds) || 0, matchTime: Number(e.absoluteMatchTime ?? e.absolute_match_time) || 0,
    absoluteMatchTime: Number(e.absoluteMatchTime ?? e.absolute_match_time) || 0, matchClock: e.matchClock || formatClock(Number(e.periodSeconds ?? e.period_seconds) || 0),
    recordedAt: String(e.recordedAt || e.recorded_at || new Date().toISOString()),
  }));
  const clock = tracking.clock && typeof tracking.clock === 'object' && tracking.clock.phase ? (tracking.clock as ClockSnapshot) : null;
  if (!clock) return null;
  return { events, switches: Array.isArray(tracking.possession?.switches) ? tracking.possession.switches : [], clock };
}
