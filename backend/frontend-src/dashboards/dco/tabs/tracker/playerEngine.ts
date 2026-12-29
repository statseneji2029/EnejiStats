/** Player tracker engine — builds, counts and serialises the events recorded for mounted players. */
import { uid } from '../../lib/format';
import { canonicalPosition, formatPositions, positionCode, uniquePositions } from '../../lib/positions';
import type { Assignment, Dict, PlayerEvent, PositionSpell, Side, TrackedPlayer, TrackingContext } from '../../types';
import { EVENT_TYPE, PLAYER_METRICS, derivedContributions, playerCategory } from './metrics';
import { matchSeconds, periodOf, secondsOf, type ClockSnapshot } from './useMatchClock';

const same = (a: string, b: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Which side the assigned player plays for, from the request ("represents") or the club name. */
export function sideOf(a: Assignment, home: string, away: string): Side {
  const represents = a.represents.toLowerCase();
  if (represents.includes('away')) return 'away';
  if (represents.includes('home')) return 'home';
  if (same(a.clubName, home) || same(a.represents, home)) return 'home';
  if (same(a.clubName, away) || same(a.represents, away)) return 'away';
  return 'home';
}

/** Where the club's submitted lineup places a player: the formation slot for a starter, the bench for a substitute. */
export interface LineupSpot { role: 'starter' | 'substitute'; position: string; jerseyNumber: string; team: Side; }
export function lineupSpot(ctx: TrackingContext, playerId: string): LineupSpot | null {
  if (!playerId) return null;
  for (const team of ['home', 'away'] as Side[]) {
    const lineup = ctx.lineups?.[team];
    if (!lineup) continue;
    const starter = lineup.starters.find((p) => p.player_id === playerId);
    if (starter) return { role: 'starter', position: canonicalPosition(starter.position), jerseyNumber: starter.jersey_number, team };
    const substitute = lineup.substitutes.find((p) => p.player_id === playerId);
    if (substitute) return { role: 'substitute', position: '', jerseyNumber: substitute.jersey_number, team };
  }
  return null;
}

const KICKOFF: Pick<PositionSpell, 'period' | 'matchSeconds'> = { period: 1, matchSeconds: 0 };

/**
 * The player as the tracker mounts them. The match position comes from the club's lineup, not from
 * the registered profile: a registered midfielder named at left back is tracked as a left back.
 * A named substitute starts off the field and has no position until the officer brings them on.
 */
export function playerFrom(a: Assignment, ctx: TrackingContext): TrackedPlayer {
  const spot = lineupSpot(ctx, a.playerId);
  const team = spot?.team ?? sideOf(a, ctx.match.home_team || a.homeTeam, ctx.match.away_team || a.awayTeam);
  const registered = a.registeredPosition || (a.matchPositionSource === 'profile' ? a.position : '');
  const position = (spot?.role === 'starter' && spot.position) || a.position || registered || 'CM';
  const benched = spot?.role === 'substitute';
  return {
    assignmentId: a.id, playerId: a.playerId, name: a.playerName, club: a.clubName || (team === 'home' ? ctx.match.home_team : ctx.match.away_team) || '',
    team, position, mainPosition: position, registeredPosition: registered,
    positionSource: spot?.role === 'starter' && spot.position ? 'lineup' : a.matchPositionSource === 'lineup' ? 'request' : a.matchPositionSource,
    lineupRole: spot?.role ?? a.lineupRole, positionLog: benched ? [] : [{ position, ...KICKOFF }],
    jerseyNumber: spot?.jerseyNumber || a.jerseyNumber, category: playerCategory(a.playerLevel || a.category),
    level: a.playerLevel || a.category, requiresHeatmap: a.heatmap === true, attackingDirection: team === 'away' ? 'right-to-left' : 'left-to-right',
    events: [], participation: [0, 0], onField: !benched,
  };
}

/** Tracking saved before position spells existed (or restored from a server draft) gets a complete record. */
export function withPositions(player: TrackedPlayer, fallback?: TrackedPlayer): TrackedPlayer {
  const position = positionCode(player.position) || fallback?.position || 'CM';
  const log = Array.isArray(player.positionLog) ? player.positionLog.filter((spell) => spell && spell.position) : null;
  const start = positionCode(player.mainPosition) || position;
  return {
    ...player, position, mainPosition: log?.[0]?.position || start,
    registeredPosition: player.registeredPosition ?? fallback?.registeredPosition ?? '',
    positionSource: player.positionSource ?? fallback?.positionSource ?? 'profile', lineupRole: player.lineupRole ?? fallback?.lineupRole ?? '',
    positionLog: log ?? (start !== position ? [{ position: start, ...KICKOFF }, { position, ...KICKOFF }] : [{ position, ...KICKOFF }]),
  };
}

/** Before kickoff the lineup can still be submitted or revised: adopt it while nothing is recorded. */
export function adoptLineup(player: TrackedPlayer, ctx: TrackingContext): TrackedPlayer {
  const spot = lineupSpot(ctx, player.playerId);
  if (!spot || player.events.length) return player;
  if (spot.role === 'substitute') return player.lineupRole === 'substitute' ? player : { ...player, lineupRole: 'substitute', onField: false, positionLog: [], team: spot.team };
  if (!spot.position || (player.positionSource === 'lineup' && player.mainPosition === spot.position && player.lineupRole === 'starter')) return player;
  return { ...player, lineupRole: 'starter', positionSource: 'lineup', position: spot.position, mainPosition: spot.position, onField: true, team: spot.team,
    jerseyNumber: spot.jerseyNumber || player.jerseyNumber, positionLog: [{ position: spot.position, ...KICKOFF }] };
}

/**
 * Move a player to another position. Before kickoff (or while they are off the field) this corrects
 * where they will start; during play it opens a new spell at the current match time, so the report
 * shows the start position outside the bracket and the change inside: "LB (CM)".
 */
export function changePosition(player: TrackedPlayer, to: string, snapshot: ClockSnapshot): TrackedPlayer {
  const position = positionCode(to);
  if (!position || position === player.position) return player;
  const live = snapshot.phase !== 'pre' && player.onField && player.positionLog.length > 0;
  if (!live) return { ...player, position, mainPosition: player.positionLog.length <= 1 ? position : player.mainPosition, positionLog: player.positionLog.length === 1 ? [{ ...player.positionLog[0], position }] : player.positionLog };
  const period = periodOf(snapshot.phase);
  const at = matchSeconds(period, secondsOf(snapshot));
  const last = player.positionLog[player.positionLog.length - 1];
  // A slip corrected within ten seconds replaces the spell instead of adding one.
  const log = at - last.matchSeconds < 10 && player.positionLog.length > 1 ? player.positionLog.slice(0, -1) : player.positionLog;
  const previous = log[log.length - 1];
  return { ...player, position, positionLog: previous?.position === position ? log : [...log, { position, period, matchSeconds: at }] };
}
/** Take back the latest position change. */
export function undoPositionChange(player: TrackedPlayer): TrackedPlayer {
  if (player.positionLog.length < 2) return player;
  const log = player.positionLog.slice(0, -1);
  return { ...player, positionLog: log, position: log[log.length - 1].position };
}
/** A substitute comes on: their first spell starts now, in the position the officer has set. */
export function enterField(player: TrackedPlayer, snapshot: ClockSnapshot): TrackedPlayer {
  if (player.positionLog.length) return player;
  const period = periodOf(snapshot.phase);
  return { ...player, mainPosition: player.position, positionLog: [{ position: player.position, period, matchSeconds: matchSeconds(period, secondsOf(snapshot)) }] };
}
export const positionsPlayed = (player: TrackedPlayer): string[] => uniquePositions([player.mainPosition, ...player.positionLog.map((spell) => spell.position), player.position]);
/** "LB (CM)" — start position outside the bracket, positions moved to inside. */
export const positionDisplay = (player: TrackedPlayer): string => { const played = positionsPlayed(player); return formatPositions(played[0], played.slice(1)); };

/** Value of a location: actions closer to the opponent's goal weigh more on the heatmap. */
export function zoneMultiplier(x: number, y: number, direction: TrackedPlayer['attackingDirection']): number {
  const ax = direction === 'right-to-left' ? 1 - x : x;
  if (ax > 0.843 && Math.abs(y - 0.5) < 0.298) return 3;
  if (ax > 0.667) return 2;
  if (ax > 0.333) return 1.5;
  return 1;
}

export interface ActionInput { metric: string; outcome: string | null; type: string; reason?: string | null; location?: { x: number; y: number } | null; }
export function buildPlayerEvent(player: TrackedPlayer, input: ActionInput, snapshot: ClockSnapshot, heatmapRequired: boolean): PlayerEvent {
  const id = uid();
  return {
    eventId: id, clientEventId: id, metric: input.metric, type: EVENT_TYPE[input.metric] ?? input.metric, valueType: input.type, subKey: `${input.metric}_${input.type}`,
    outcome: input.outcome, clock: { period: periodOf(snapshot.phase), elapsedSeconds: secondsOf(snapshot) }, location: input.location ?? null,
    multiplier: input.location ? zoneMultiplier(input.location.x, input.location.y, player.attackingDirection) : 1, recordedAt: new Date().toISOString(),
    heatmapRequired, heatmapRecorded: !!input.location, attributes: input.reason ? { reason: input.reason } : {},
    derivedContributions: derivedContributions(input.metric, input.outcome, input.type), position: player.position,
    // Kept with the location so a heatmap can turn both halves to one attacking direction.
    ...(input.location ? { metadata: { attackingDirection: player.attackingDirection } } : {}),
  };
}

export const countOf = (player: TrackedPlayer, metric: string): number => player.events.filter((e) => e.metric === metric).length;
export const successOf = (player: TrackedPlayer, metric: string): number => player.events.filter((e) => e.metric === metric && ['successful', 'won', 'on_target', 'saved'].includes(e.outcome ?? '')).length;
export const minutesOf = (player: TrackedPlayer): number => Math.floor((player.participation[0] + player.participation[1]) / 60);
export const sentOff = (player: TrackedPlayer): boolean => player.events.some((e) => e.metric === 'cards' && e.valueType !== 'yellow');

const playerBlock = (player: TrackedPlayer, ctx: TrackingContext): Dict => ({
  playerId: player.playerId || null, assignmentId: player.assignmentId, name: player.name, club: player.club, teamSide: player.team,
  teamName: player.team === 'home' ? ctx.match.home_team : ctx.match.away_team, homeTeam: ctx.match.home_team, awayTeam: ctx.match.away_team,
  position: player.position, mainPosition: player.mainPosition, startPosition: player.mainPosition, registeredPosition: player.registeredPosition || null,
  positionChanged: positionsPlayed(player).length > 1, positionOptions: positionsPlayed(player), positionTimeline: player.positionLog,
  positionDisplay: positionDisplay(player), positionSource: player.positionSource, lineupRole: player.lineupRole || null,
  jerseyNumber: player.jerseyNumber || null, status: player.lineupRole === 'substitute' ? 'substitute' : player.onField ? 'starting' : 'substituted', attackingDirection: player.attackingDirection,
  heatmap: { required: player.requiresHeatmap }, playerCategory: player.category, playerLevel: player.level || null,
  participationSecondsByPeriod: player.participation,
  events: player.events.map((e) => ({ ...e, playerId: player.playerId || null, assignmentId: player.assignmentId, position: e.position || player.position, period: e.clock.period, elapsedSeconds: e.clock.elapsedSeconds })),
});

export interface PlayerState { players: TrackedPlayer[]; clock: ClockSnapshot; score: Record<Side, number>; }

export function playerPayload(mode: 'draft' | 'submit', uidValue: string, ctx: TrackingContext, lead: Assignment, players: TrackedPlayer[], state: PlayerState, trigger: 'individual' | 'match_end' | 'autosave', geo: Dict = {}): Dict {
  const period = periodOf(state.clock.phase);
  return {
    schemaVersion: 2, mode, dcoId: uidValue, assignmentId: players[0]?.assignmentId ?? lead.id, assignmentIds: players.map((p) => p.assignmentId), supervisorId: lead.supervisorId || null,
    matchId: ctx.match_id, tracking_type: 'full', submission_trigger: trigger, homeTeam: ctx.match.home_team || lead.homeTeam, awayTeam: ctx.match.away_team || lead.awayTeam,
    homeTeamId: ctx.match.home_club_id || null, awayTeamId: ctx.match.away_club_id || null, scoreA: state.score.home, scoreB: state.score.away, ...geo,
    match: {
      id: ctx.match_id, match_id: ctx.match_id, homeTeam: ctx.match.home_team || lead.homeTeam, awayTeam: ctx.match.away_team || lead.awayTeam,
      teams: { homeId: ctx.match.home_club_id || null, awayId: ctx.match.away_club_id || null }, score: state.score, clock: { period, elapsedSeconds: secondsOf(state.clock) },
      details: {
        matchDate: ctx.match.match_date || lead.matchDate || null, matchTime: ctx.match.match_time || lead.matchTime || null, competition: ctx.match.competition || lead.competition || null,
        matchType: lead.matchType || null, matchCategory: lead.category || null, playerLevel: lead.playerLevel || null, venue: ctx.match.venue || lead.venue || null,
        venueStadium: ctx.match.venue || lead.venue || null, venueAddress: lead.venueAddress || null, venueLGA: lead.venueLga || null, venueState: lead.venueState || null, venueCountry: lead.venueCountry || null,
      },
      status: trigger === 'match_end' ? 'completed' : 'live',
    },
    players: players.map((p) => playerBlock(p, ctx)),
  };
}

/** Events saved in a server draft, back in the shape the tracker records them. */
export function eventsFromDraft(row: Dict): PlayerEvent[] {
  return (Array.isArray(row.events) ? row.events : []).filter((e: Dict) => e && PLAYER_METRICS[e.metric === 'substitution' ? 'substitutions' : e.metric]).map((e: Dict) => {
    const metric = e.metric === 'substitution' ? 'substitutions' : e.metric;
    return {
      eventId: String(e.event_id), clientEventId: String(e.client_event_id || e.event_id), metric, type: EVENT_TYPE[metric] ?? metric,
      valueType: String(e.value_type || ''), subKey: String(e.sub_key || ''), outcome: e.outcome_detail || null,
      clock: { period: Number(e.period) === 2 ? 2 : 1, elapsedSeconds: Number(e.elapsed_seconds) || 0 }, location: e.location ?? null, multiplier: Number(e.multiplier) || 1,
      recordedAt: String(e.recorded_at || ''), heatmapRequired: !!e.heatmap_required, heatmapRecorded: !!e.heatmap_recorded, attributes: e.attributes ?? {},
      derivedContributions: e.derived_contributions ?? {}, position: e.position ? String(e.position) : undefined, ...(e.metadata ? { metadata: e.metadata } : {}),
    } as PlayerEvent;
  });
}

/** Position spells saved in a server draft, back in the tracker's shape. */
export function positionLogFromDraft(row: Dict): PositionSpell[] | null {
  const spells = Array.isArray(row.position_timeline) ? row.position_timeline : null;
  if (!spells) return null;
  return spells.filter((s: Dict) => s && s.position).map((s: Dict) => ({ position: positionCode(s.position), period: Number(s.period) === 2 ? 2 : 1, matchSeconds: Number(s.match_seconds ?? s.matchSeconds) || 0 }));
}
