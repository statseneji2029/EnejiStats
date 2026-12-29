/**
 * Rules of the DCO player tracker engine. Run from backend/ with:  bun test tests/frontend
 * (not part of the dashboard build; the engine files are plain TypeScript with no browser calls).
 */
import { describe, expect, test } from 'bun:test';
import { needsLocation, outcomeTone, sectionsFor } from '../../frontend-src/dashboards/dco/tabs/tracker/metrics';
import {
  additionStepFor, applyStepToPlayers, applyStepToScore, buildPlayerEvent, countOf, failureOf, lastStepIndex, leavingReason, scoreChangeOf,
  setRole, snapshotOf, successOf, type Step,
} from '../../frontend-src/dashboards/dco/tabs/tracker/playerEngine';
import { assignmentStage, respondDeadline } from '../../frontend-src/dashboards/dco/tabs/assignments/logic';
import type { Assignment, TrackedPlayer } from '../../frontend-src/dashboards/dco/types';

const CLOCK = { phase: 'first_half' as const, base: 600, startedAt: null, firstHalfSeconds: 0 };
const player = (over: Partial<TrackedPlayer> = {}): TrackedPlayer => ({
  assignmentId: 'a1', playerId: 'p1', name: 'Ada Obi', club: 'Home FC', team: 'home', position: 'CM', mainPosition: 'CM', registeredPosition: 'CM',
  positionSource: 'profile', lineupRole: 'starter', positionLog: [{ position: 'CM', period: 1, matchSeconds: 0 }], jerseyNumber: '8', category: 'professional',
  level: 'Professional', requiresHeatmap: true, attackingDirection: 'left-to-right', events: [], participation: [0, 0], onField: true, ...over,
});
const record = (p: TrackedPlayer, metric: string, outcome: string | null, type: string, location: { x: number; y: number } | null, after: Partial<TrackedPlayer> = {}): Step => ({
  id: `${metric}-${p.events.length}-${Math.random()}`, assignmentId: p.assignmentId, label: metric,
  added: [buildPlayerEvent(p, { metric, outcome, type, location }, CLOCK, !!location)], removed: [],
  before: snapshotOf(p), after: snapshotOf({ ...p, ...after }), score: scoreChangeOf(p, metric, outcome, p.position),
});

describe('undo and redo', () => {
  test('undoing a pass removes its count and its heatmap point together', () => {
    const start = player();
    const step = record(start, 'passes', 'successful', 'short_medium', { x: 0.4, y: 0.6 });
    const [after] = applyStepToPlayers([start], step, 'redo');
    expect(countOf(after, 'passes')).toBe(1);
    expect(after.events.filter((e) => e.location).length).toBe(1);

    const [undone] = applyStepToPlayers([after], step, 'undo');
    expect(countOf(undone, 'passes')).toBe(0);
    expect(undone.events.filter((e) => e.location).length).toBe(0);
  });

  test('redo brings the action back with the same pitch location and match time', () => {
    const start = player();
    const step = record(start, 'passes', 'unsuccessful', 'long', { x: 0.7, y: 0.2 });
    const [undone] = applyStepToPlayers(applyStepToPlayers([start], step, 'redo'), step, 'undo');
    const [again] = applyStepToPlayers([undone], step, 'redo');
    expect(again.events).toHaveLength(1);
    expect(again.events[0].location).toEqual({ x: 0.7, y: 0.2 });
    expect(again.events[0].clock).toEqual({ period: 1, elapsedSeconds: 600 });
    expect(failureOf(again, 'passes')).toBe(1);
  });

  test('undoing a substitution puts the player back on the field', () => {
    const start = player();
    const step = record(start, 'substitutions', null, 'off', null, { onField: false });
    const [off] = applyStepToPlayers([start], step, 'redo');
    expect(off.onField).toBe(false);
    expect(applyStepToPlayers([off], step, 'undo')[0].onField).toBe(true);
  });

  test('undo only touches the player the step belongs to', () => {
    const one = player(), two = player({ assignmentId: 'a2', playerId: 'p2', name: 'Bola' });
    const step = record(two, 'tackles', 'won', 'standing', { x: 0.3, y: 0.5 });
    const [a, b] = applyStepToPlayers([one, two], step, 'redo');
    expect(a.events).toHaveLength(0);
    expect(b.events).toHaveLength(1);
    expect(lastStepIndex([step], 'a1')).toBe(-1);
    expect(lastStepIndex([step], 'a2')).toBe(0);
  });

  test('tracking restored from a draft can still be undone, event by event', () => {
    const start = player();
    const [withPass] = applyStepToPlayers([start], record(start, 'passes', 'successful', 'long', { x: 0.5, y: 0.5 }), 'redo');
    const rebuilt = additionStepFor(withPass, withPass.events[0], 's', 'Passes', true);
    expect(applyStepToPlayers([withPass], rebuilt, 'undo')[0].events).toHaveLength(0);
  });
});

describe('score', () => {
  test("a goal by an outfield player counts for the player's team", () => {
    const step = record(player({ team: 'away' }), 'goals', null, 'open_play', null);
    expect(applyStepToScore({ home: 0, away: 0 }, step, 'redo')).toEqual({ home: 0, away: 1 });
  });
  test('a goal conceded by a goalkeeper counts for the opposition', () => {
    const keeper = player({ position: 'GK', mainPosition: 'GK', team: 'home' });
    const step = record(keeper, 'shots_faced', 'goal', 'open_play', null);
    expect(applyStepToScore({ home: 0, away: 0 }, step, 'redo')).toEqual({ home: 0, away: 1 });
  });
  test('a save or a missed shot does not change the score', () => {
    const keeper = player({ position: 'GK', mainPosition: 'GK' });
    expect(scoreChangeOf(keeper, 'shots_faced', 'saved', 'GK')).toBeNull();
    expect(scoreChangeOf(keeper, 'shots_faced', 'off_target', 'GK')).toBeNull();
  });
  test('undoing a goal takes it off the scoreboard, never below zero', () => {
    const step = record(player(), 'goals', null, 'penalty', null);
    expect(applyStepToScore({ home: 2, away: 1 }, step, 'undo')).toEqual({ home: 1, away: 1 });
    expect(applyStepToScore({ home: 0, away: 1 }, step, 'undo')).toEqual({ home: 0, away: 1 });
  });
});

describe('metrics', () => {
  test('a goalkeeper has Distribution and no Passes button', () => {
    const keys = sectionsFor('GK', 'professional').flatMap((s) => s.metrics.map((m) => m.key));
    expect(keys).toContain('distribution');
    expect(keys).not.toContain('passes');
    expect(needsLocation('distribution', 'GK')).toBe(true);
  });
  test('an outfield player keeps Passes and has no goalkeeping buttons', () => {
    const keys = sectionsFor('CM', 'professional').flatMap((s) => s.metrics.map((m) => m.key));
    expect(keys).toContain('passes');
    expect(keys).not.toContain('distribution');
  });
  test('successes are green ticks and failures red crosses', () => {
    expect(outcomeTone('passes', 'successful')).toBe('ok');
    expect(outcomeTone('passes', 'unsuccessful')).toBe('bad');
    expect(outcomeTone('shots_faced', 'goal')).toBe('bad');
    expect(outcomeTone('shots_faced', 'off_target')).toBe('neutral');
    const start = player();
    const [p] = applyStepToPlayers([start], record(start, 'tackles', 'foul', 'sliding', null), 'redo');
    expect([successOf(p, 'tackles'), failureOf(p, 'tackles')]).toEqual([0, 1]);
  });
});

describe('starting, substitution and sending off', () => {
  test('a substitute is off the field with no position spell until they come on', () => {
    const bench = setRole(player({ lineupRole: '' }), 'substitute');
    expect([bench.onField, bench.positionLog.length, bench.lineupRole]).toEqual([false, 0, 'substitute']);
    const starter = setRole(bench, 'starter');
    expect([starter.onField, starter.positionLog.length]).toEqual([true, 1]);
  });
  test('the starting status cannot be changed once an action is recorded', () => {
    const start = player();
    const [busy] = applyStepToPlayers([start], record(start, 'passes', 'successful', 'long', null), 'redo');
    expect(setRole(busy, 'substitute')).toBe(busy);
  });
  test("going off, a second yellow and a straight red end the player's match", () => {
    const p = player();
    expect(leavingReason(buildPlayerEvent(p, { metric: 'substitutions', outcome: null, type: 'off' }, CLOCK, false))).toBe('substituted');
    expect(leavingReason(buildPlayerEvent(p, { metric: 'cards', outcome: null, type: 'second_yellow' }, CLOCK, false))).toBe('second_yellow');
    expect(leavingReason(buildPlayerEvent(p, { metric: 'cards', outcome: null, type: 'red' }, CLOCK, false))).toBe('red');
    expect(leavingReason(buildPlayerEvent(p, { metric: 'cards', outcome: null, type: 'yellow' }, CLOCK, false))).toBe('');
    expect(leavingReason(buildPlayerEvent(p, { metric: 'substitutions', outcome: null, type: 'on' }, CLOCK, false))).toBe('');
  });
});

describe('assignment timetable', () => {
  const HOUR = 3_600_000, MIN = 60_000;
  const kickoff = Date.UTC(2026, 2, 14, 15, 0);
  const assignment = (over: Partial<Assignment>): Assignment => ({
    kind: 'player', playerName: 'Ada Obi', venue: 'City Stadium', status: 'accepted', kickoffAt: kickoff, respondBy: kickoff - 2 * HOUR, atVenue: false, ...over,
  } as Assignment);

  test('the time to accept or decline ends two hours before kick-off', () => {
    expect(respondDeadline(kickoff, kickoff - 48 * HOUR)).toBe(kickoff - 2 * HOUR);
    expect(respondDeadline(kickoff, kickoff - 90 * MIN)).toBe(kickoff - 60 * MIN);
    expect(respondDeadline(kickoff, kickoff - 10 * MIN)).toBe(kickoff);
  });
  test('one stage at a time: respond, arrive, kick-off, submit', () => {
    expect(assignmentStage(assignment({ status: 'assigned' }), false, kickoff - 5 * HOUR)?.key).toBe('respond');
    expect(assignmentStage(assignment({ status: 'assigned' }), false, kickoff - 1 * HOUR)).toBeNull();
    expect(assignmentStage(assignment({}), false, kickoff - 5 * HOUR)?.key).toBe('arrive');
    expect(assignmentStage(assignment({}), false, kickoff - 5 * HOUR)?.at).toBe(kickoff - 30 * MIN);
    expect(assignmentStage(assignment({ atVenue: true }), false, kickoff - 50 * MIN)?.key).toBe('kickoff');
    expect(assignmentStage(assignment({}), true, kickoff - 10 * MIN)?.key).toBe('kickoff');
    expect(assignmentStage(assignment({ status: 'in_progress' }), true, kickoff + 20 * MIN)?.key).toBe('submit');
    expect(assignmentStage(assignment({ status: 'in_progress' }), true, kickoff + 20 * MIN)?.at).toBe(kickoff + 5 * HOUR);
    expect(assignmentStage(assignment({}), false, kickoff + 6 * HOUR)).toBeNull();
  });
});
